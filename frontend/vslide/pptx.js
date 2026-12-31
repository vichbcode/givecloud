// ════════════════════════════════════════════════════════════════
// VSlide — import / export PPTX, ODP, TXT
// ════════════════════════════════════════════════════════════════
(function () {
  'use strict';

  var M = window.VSlideModele;
  var R = window.VSlideRendu;
  function esc(s) { return M.echapper(s); }
  function num(v, d) { v = Number(v); return isFinite(v) ? v : (d || 0); }

  function chargerJSZip() {
    if (window.JSZip) return Promise.resolve(window.JSZip);
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = '/vendor/doc/jszip.min.js';
      s.onload = function () { window.JSZip ? resolve(window.JSZip) : reject(new Error('JSZip indisponible.')); };
      s.onerror = function () { reject(new Error('Impossible de charger JSZip.')); };
      document.head.appendChild(s);
    });
  }

  // ── Utilitaires XML ──────────────────────────────────────────
  function parseXml(texte) {
    var doc = new DOMParser().parseFromString(texte, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) return null;
    return doc.documentElement;
  }
  function local(n) { return (n.localName || n.nodeName || '').replace(/^.*:/, ''); }
  function enfants(node, nom) {
    var out = [];
    if (!node || !node.childNodes) return out;
    for (var i = 0; i < node.childNodes.length; i++) {
      var c = node.childNodes[i];
      if (c.nodeType === 1 && (!nom || local(c) === nom)) out.push(c);
    }
    return out;
  }
  function premier(node, nom) { return enfants(node, nom)[0] || null; }
  function tous(node, nom) {
    if (!node) return [];
    var out = [];
    var liste = node.getElementsByTagName('*');
    for (var i = 0; i < liste.length; i++) if (local(liste[i]) === nom) out.push(liste[i]);
    return out;
  }
  function attr(node, nom) {
    if (!node) return '';
    if (node.hasAttribute && node.hasAttribute(nom)) return node.getAttribute(nom);
    var attrs = node.attributes || [];
    for (var i = 0; i < attrs.length; i++) if (local(attrs[i]) === nom) return attrs[i].value;
    return '';
  }
  function attrRelId(node) {
    if (!node || !node.attributes) return '';
    for (var i = 0; i < node.attributes.length; i++) {
      var a = node.attributes[i];
      if (local(a) !== 'id') continue;
      if (a.name === 'r:id' || a.prefix === 'r' || a.namespaceURI === 'http://schemas.openxmlformats.org/officeDocument/2006/relationships') return a.value;
    }
    return '';
  }
  function cheminZip(base, cible) {
    if (!cible) return '';
    if (cible.charAt(0) === '/') return cible.slice(1);
    var morceaux = (base + '/' + cible).split('/');
    var pile = [];
    morceaux.forEach(function (m) {
      if (!m || m === '.') return;
      if (m === '..') pile.pop(); else pile.push(m);
    });
    return pile.join('/');
  }
  function dossierDe(p) { var i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); }
  function relsDe(p) { var d = dossierDe(p), f = p.slice(p.lastIndexOf('/') + 1); return (d ? d + '/' : '') + '_rels/' + f + '.rels'; }

  async function lireRels(zip, cheminPart) {
    var f = zip.file(relsDe(cheminPart));
    var map = {};
    if (!f) return map;
    var xml = parseXml(await f.async('string'));
    if (!xml) return map;
    var base = dossierDe(cheminPart);
    Array.prototype.forEach.call(xml.getElementsByTagName('*'), function (n) {
      if (local(n) !== 'Relationship') return;
      map[attr(n, 'Id')] = {
        target: cheminZip(base, attr(n, 'Target')),
        type: attr(n, 'Type'),
        externe: /External/i.test(attr(n, 'TargetMode'))
      };
    });
    return map;
  }

  var MIME_EXT = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp', emf: 'image/emf', wmf: 'image/wmf', tif: 'image/tiff', tiff: 'image/tiff' };
  function extFichier(p) { var m = String(p || '').match(/\.([a-z0-9]+)$/i); return m ? m[1].toLowerCase() : ''; }
  async function lireImageDataUrl(zip, chemin) {
    var f = zip.file(chemin);
    if (!f) return '';
    var ext = extFichier(chemin);
    var mime = MIME_EXT[ext] || 'image/png';
    var b64 = await f.async('base64');
    return 'data:' + mime + ';base64,' + b64;
  }
  function base64Octets(b64) {
    var bin = atob(b64);
    var u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  // ── Couleurs PPTX ────────────────────────────────────────────
  function couleurDeNoeud(n) {
    if (!n) return '';
    var val = attr(n, 'val'), last = attr(n, 'lastClr');
    var hex = /^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(val) ? val : (/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(last) ? last : '');
    if (hex) return '#' + hex.slice(0, 6);
    if (/^[0-9a-f]{3}$/i.test(val)) return '#' + val[0] + val[0] + val[1] + val[1] + val[2] + val[2];
    return '';
  }
  function resoudreCouleur(noeud, theme) {
    if (!noeud) return '';
    var enfantsC = enfants(noeud);
    for (var i = 0; i < enfantsC.length; i++) {
      var c = enfantsC[i], nom = local(c);
      var col = '';
      if (nom === 'srgbClr') col = couleurDeNoeud(c);
      else if (nom === 'sysClr') col = couleurDeNoeud(c) || '#000000';
      else if (nom === 'schemeClr') {
        var v = attr(c, 'val') || 'tx1';
        var map = { tx1: theme.texte, dk1: theme.texte, tx2: theme.texte2, lt1: theme.fond, bg1: theme.fond, bg2: theme.fond, dk2: theme.texte2, accent1: theme.accent1, accent2: theme.accent2, accent3: theme.accent3, accent4: theme.accent4, accent5: theme.accent5, accent6: theme.accent6, hlink: theme.accent1, folHlink: theme.accent5 };
        col = map[v] || theme.accent1;
      } else if (nom === 'prstClr') {
        var p = attr(c, 'val');
        var pre = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', gray: '#808080', orange: '#ffa500', purple: '#800080' };
        col = pre[p] || '#000000';
      }
      if (col) {
        var mod = premier(c, 'lumMod') || premier(c, 'lumOff') || premier(c, 'tint') || premier(c, 'shade');
        // Applique une légère modulation de luminosité si présente
        if (mod && /^#/.test(col)) {
          var pct = num(attr(mod, 'val'), 100000) / 100000;
          col = modulerCouleur(col, local(mod) === 'lumMod' ? pct : (local(mod) === 'shade' ? -pct : pct));
        }
        return col;
      }
    }
    return '';
  }
  function modulerCouleur(hex, facteur) {
    var h = hex.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    function clamp(x) { return Math.max(0, Math.min(255, Math.round(x))); }
    if (facteur > 0) { r = clamp(r + (255 - r) * facteur); g = clamp(g + (255 - g) * facteur); b = clamp(b + (255 - b) * facteur); }
    else { r = clamp(r * (1 + facteur)); g = clamp(g * (1 + facteur)); b = clamp(b * (1 + facteur)); }
    return '#' + [r, g, b].map(function (x) { return x.toString(16).padStart(2, '0'); }).join('');
  }
  function lireFill(parent, theme) {
    if (!parent) return null;
    var liste = enfants(parent);
    for (var i = 0; i < liste.length; i++) {
      var c = liste[i], nom = local(c);
      if (nom === 'noFill') return { type: 'none', color: '#ffffff', color2: '#ffffff', angle: 90, opacity: 1 };
      if (nom === 'solidFill') {
        var col = resoudreCouleur(c, theme) || '#ffffff';
        var alpha = premier(c, 'alpha');
        var op = alpha ? num(attr(alpha, 'val'), 100000) / 100000 : 1;
        return { type: 'solid', color: col, color2: '#ffffff', angle: 90, opacity: op };
      }
      if (nom === 'gradFill') {
        var gs = enfants(premier(c, 'gsLst'), 'gs');
        var c1 = gs[0] ? resoudreCouleur(gs[0], theme) || '#ffffff' : '#ffffff';
        var c2 = gs[gs.length - 1] ? resoudreCouleur(gs[gs.length - 1], theme) || '#dbe4ff' : '#dbe4ff';
        var lin = premier(c, 'lin');
        var ang = lin ? Math.round(num(attr(lin, 'ang'), 0) / 60000 % 360) : 90;
        return { type: 'gradient', color: c1, color2: c2, angle: ang || 90, opacity: 1 };
      }
      if (nom === 'pattFill' || nom === 'blipFill') return null;
    }
    return null;
  }
  function lireLigne(spPr, theme) {
    var ln = premier(spPr, 'ln');
    if (!ln) return { color: '#202124', width: 0, style: 'solid', startArrow: false, endArrow: false };
    var w = num(attr(ln, 'w'), 0) / 9525;
    var fill = lireFill(ln, theme);
    var col = fill && fill.color ? fill.color : '#202124';
    var dashEl = premier(ln, 'prstDash');
    var dash = dashEl ? attr(dashEl, 'val') : 'solid';
    var style = /dash|dot/i.test(dash) ? (/dot/i.test(dash) ? 'dot' : 'dash') : 'solid';
    var head = premier(ln, 'headEnd'), tail = premier(ln, 'tailEnd');
    return {
      color: col, width: w,
      style: style,
      startArrow: Boolean(head && attr(head, 'type') && attr(head, 'type') !== 'none'),
      endArrow: Boolean(tail && attr(tail, 'type') && attr(tail, 'type') !== 'none')
    };
  }

  // ── Import PPTX ──────────────────────────────────────────────
  var MAP_FORMES = {
    rect: 'rect', roundRect: 'roundRect', ellipse: 'ellipse', triangle: 'triangle', rtTriangle: 'rightTriangle',
    diamond: 'diamond', pentagon: 'pentagon', hexagon: 'hexagon', octagon: 'octagon',
    star5: 'star5', star6: 'star6', star10: 'star5', rightArrow: 'arrowRight', leftArrow: 'arrowLeft',
    upArrow: 'arrowUp', downArrow: 'arrowDown', leftRightArrow: 'doubleArrow', leftRightArrowCallout: 'doubleArrow',
    wedgeRectCallout: 'callout', wedgeRoundRectCallout: 'callout', cloudCallout: 'callout', cloud: 'cloud',
    heart: 'heart', mathPlus: 'plus', cross: 'plus', mathMinus: 'minus', chevron: 'chevron',
    parallelogram: 'parallelogram', trapezoid: 'trapezoid', can: 'can', cube: 'cube', smileyFace: 'smiley',
    flowChartProcess: 'flowchart', flowChartAlternateProcess: 'flowchart', leftBrace: 'bracket', rightBrace: 'bracket',
    mathEquation: 'equation', plus: 'plus', line: 'line', straightConnector1: 'line'
  };

  function styleRun(rPr, defauts, theme) {
    var st = {
      bold: defauts.bold, italic: defauts.italic, underline: defauts.underline, strike: defauts.strike,
      color: defauts.color, fontSize: defauts.fontSize, fontFamily: defauts.fontFamily,
      highlight: defauts.highlight || null
    };
    if (!rPr) return st;
    if (attr(rPr, 'b') === '1' || attr(rPr, 'b') === 'true') st.bold = true;
    if (attr(rPr, 'i') === '1' || attr(rPr, 'i') === 'true') st.italic = true;
    if (attr(rPr, 'u') && attr(rPr, 'u') !== 'none') st.underline = true;
    if (attr(rPr, 'strike') && attr(rPr, 'strike') !== 'noStrike') st.strike = true;
    var sz = num(attr(rPr, 'sz'), 0);
    if (sz > 0) st.fontSize = Math.round(sz / 100 * 4 / 3 * 10) / 10;
    var latin = premier(rPr, 'latin');
    if (latin && attr(latin, 'typeface')) st.fontFamily = attr(latin, 'typeface');
    var th = theme || window.__pptTheme || {};
    var col = resoudreCouleur(premier(rPr, 'solidFill'), th);
    if (col) st.color = col;
    var hl = resoudreCouleur(premier(rPr, 'highlight'), th);
    if (hl) st.highlight = hl;
    return st;
  }

  function htmlDeTxBody(txBody, theme, defauts) {
    if (!txBody) return { html: '', align: 'left', alignExplicite: false, hasText: false, bullet: false };
    var paragraphes = enfants(txBody, 'p');
    var html = '';
    var align = 'left';
    var alignExplicite = false;
    var hasText = false;
    var premierPar = true;
    var bullet = false;
    paragraphes.forEach(function (p) {
      var pPr = premier(p, 'pPr');
      var pAlign = pPr ? attr(pPr, 'algn') : '';
      var al = pAlign === 'ctr' ? 'center' : (pAlign === 'r' ? 'right' : (pAlign === 'just' || pAlign === 'dist' ? 'justify' : 'left'));
      if (premierPar) { align = al; alignExplicite = Boolean(pAlign); premierPar = false; }
      var pu = pPr ? premier(pPr, 'buChar') : null;
      var pn = pPr ? premier(pPr, 'buAutoNum') : null;
      var pNone = pPr ? premier(pPr, 'buNone') : null;
      if (pu || pn) bullet = true;
      var runs = [];
      var listeEnf = enfants(p);
      var numAuto = 1;
      listeEnf.forEach(function (n) {
        var nom = local(n);
        if (nom === 'r' || nom === 'fld') {
          var texte = (premier(n, 't') && premier(n, 't').textContent) || '';
          if (!texte) return;
          hasText = true;
          var st = styleRun(premier(n, 'rPr'), defauts, theme);
          var styles = [];
          if (st.bold) styles.push('font-weight:700');
          if (st.italic) styles.push('font-style:italic');
          var deco = [];
          if (st.underline) deco.push('underline');
          if (st.strike) deco.push('line-through');
          if (deco.length) styles.push('text-decoration:' + deco.join(' '));
          if (st.color) styles.push('color:' + st.color);
          if (st.fontSize) styles.push('font-size:' + st.fontSize + 'px');
          if (st.highlight) styles.push('background-color:' + st.highlight);
          runs.push('<span style="' + esc(styles.join(';')) + '">' + esc(texte) + '</span>');
        } else if (nom === 'br') {
          runs.push('<br>');
          hasText = true;
        }
      });
      var prefixe = '';
      if (pu) prefixe = esc(attr(pu, 'char') || '•') + ' ';
      else if (pn) { prefixe = (numAuto++) + '. '; }
      var contenu = prefixe + runs.join('');
      if (contenu) {
        if (html) html += '<div>';
        html += contenu;
        if (html.indexOf('<div>') >= 0) html += '</div>';
      }
    });
    return { html: html, align: align, alignExplicite: alignExplicite, hasText: hasText, bullet: bullet };
  }

  function transformerXfrm(xfrm) {
    var off = premier(xfrm, 'off'), ext = premier(xfrm, 'ext');
    var x = off ? num(attr(off, 'x')) / 9525 : 0;
    var y = off ? num(attr(off, 'y')) / 9525 : 0;
    var w = ext ? num(attr(ext, 'cx')) / 9525 : 100;
    var h = ext ? num(attr(ext, 'cy')) / 9525 : 100;
    var rot = num(attr(xfrm, 'rot')) / 60000;
    return { x: x, y: y, w: Math.abs(w), h: Math.abs(h), rotation: rot, flipH: attr(xfrm, 'flipH') === '1', flipV: attr(xfrm, 'flipV') === '1' };
  }

  async function importerPptx(octets, nomFichier) {
    var JSZip = await chargerJSZip();
    var zip;
    try { zip = await JSZip.loadAsync(octets); } catch (e) { throw new Error('Fichier PowerPoint illisible (archive ZIP invalide).'); }
    if (!zip.file('ppt/presentation.xml')) throw new Error('Présentation PowerPoint invalide : ppt/presentation.xml manquant.');
    var presXml = parseXml(await zip.file('ppt/presentation.xml').async('string'));
    if (!presXml) throw new Error('Présentation PowerPoint invalide (XML illisible).');
    var relsPres = await lireRels(zip, 'ppt/presentation.xml');

    // Thème
    var theme = {
      id: 'importe', nom: 'Thème importé', fond: '#ffffff',
      couleurs: { fond: '#ffffff', texte: '#202124', accent1: '#4285f4', accent2: '#ea4335', accent3: '#fbbc04', accent4: '#34a853', accent5: '#673ab7', accent6: '#00acc1' },
      polices: { titre: 'Montserrat', corps: 'Roboto' }
    };
    var themeR = {
      fond: '#ffffff', texte: '#202124', texte2: '#333333',
      accent1: '#4285f4', accent2: '#ea4335', accent3: '#fbbc04',
      accent4: '#34a853', accent5: '#673ab7', accent6: '#00acc1'
    };
    var cheminTheme = '';
    for (var rid in relsPres) if (/theme$/i.test(relsPres[rid].type)) { cheminTheme = relsPres[rid].target; break; }
    if (!cheminTheme) cheminTheme = 'ppt/theme/theme1.xml';
    var fTheme = zip.file(cheminTheme);
    if (fTheme) {
      var tx = parseXml(await fTheme.async('string'));
      if (tx) {
        var clr = tous(tx, 'clrScheme')[0] || premier(tx, 'clrScheme');
        if (clr) {
          var mapC = {};
          enfants(clr).forEach(function (c) { mapC[local(c)] = resoudreCouleur(c, themeR) || ''; });
          theme.couleurs = {
            fond: mapC.lt1 || '#ffffff', texte: mapC.dk1 || '#202124', texte2: mapC.dk2 || '#333333',
            accent1: mapC.accent1 || '#4285f4', accent2: mapC.accent2 || '#ea4335', accent3: mapC.accent3 || '#fbbc04',
            accent4: mapC.accent4 || '#34a853', accent5: mapC.accent5 || '#673ab7', accent6: mapC.accent6 || '#00acc1'
          };
        }
        var majeur = tous(tx, 'majorFont')[0] || premier(tx, 'majorFont');
        var mineur = tous(tx, 'minorFont')[0] || premier(tx, 'minorFont');
        if (majeur && premier(majeur, 'latin') && attr(premier(majeur, 'latin'), 'typeface')) theme.polices.titre = attr(premier(majeur, 'latin'), 'typeface');
        if (mineur && premier(mineur, 'latin') && attr(premier(mineur, 'latin'), 'typeface')) theme.polices.corps = attr(premier(mineur, 'latin'), 'typeface');
        theme.fond = theme.couleurs.fond;
        themeR = {
          fond: theme.couleurs.fond, texte: theme.couleurs.texte, texte2: theme.couleurs.texte2 || '#333333',
          accent1: theme.couleurs.accent1, accent2: theme.couleurs.accent2, accent3: theme.couleurs.accent3,
          accent4: theme.couleurs.accent4, accent5: theme.couleurs.accent5, accent6: theme.couleurs.accent6
        };
      }
    }
    window.__pptTheme = themeR;

    var sldSz = premier(presXml, 'sldSz');
    var largeur = sldSz ? Math.round(num(attr(sldSz, 'cx'), 9144000) / 9525) : 960;
    var hauteur = sldSz ? Math.round(num(attr(sldSz, 'cy'), 5143500) / 9525) : 540;
    if (largeur < 200 || hauteur < 100) { largeur = 960; hauteur = 540; }

    var pres = M.nouvellePresentation((nomFichier || 'Présentation').replace(/\.[^.]+$/, '') || 'Présentation', 'moderne');
    pres.width = largeur; pres.height = hauteur;
    pres.theme = theme;
    pres.slides = [];

    var sldIdLst = premier(presXml, 'sldIdLst');
    var sldIds = enfants(sldIdLst, 'sldId');
    for (var si = 0; si < sldIds.length; si++) {
      var rid = attrRelId(sldIds[si]);
      var rel = rid ? relsPres[rid] : null;
      if (!rel || !rel.target || !zip.file(rel.target)) continue;
      var slide = await lireDiapositivePptx(zip, rel.target, pres, themeR);
      if (slide) pres.slides.push(slide);
    }
    if (!pres.slides.length) {
      // Fallback : parcourt ppt/slides/slide*.xml dans l'ordre
      var noms = Object.keys(zip.files).filter(function (f) { return /^ppt\/slides\/slide\d+\.xml$/.test(f); }).sort(function (a, b) {
        return parseInt(a.match(/(\d+)\.xml$/)[1], 10) - parseInt(b.match(/(\d+)\.xml$/)[1], 10);
      });
      for (var j = 0; j < noms.length; j++) {
        var s = await lireDiapositivePptx(zip, noms[j], pres, themeR);
        if (s) pres.slides.push(s);
      }
    }
    if (!pres.slides.length) pres.slides.push(M.nouvelleDiapositive(pres, 'titre'));
    return M.normaliserPresentation(pres);
  }

  async function extraireFondPptx(bg, zip, rels, theme) {
    if (!bg) return null;
    var bgPr = premier(bg, 'bgPr');
    var fillBg = bgPr ? lireFill(bgPr, theme) : null;
    var blipFill = bgPr ? premier(bgPr, 'blipFill') : premier(bg, 'blipFill');
    if (blipFill) {
      var blip = premier(blipFill, 'blip');
      var ridBg = blip ? (attr(blip, 'embed') || attr(blip, 'link')) : '';
      var relBg = rels[ridBg];
      if (relBg) {
        var srcBg = relBg.externe ? relBg.target : await lireImageDataUrl(zip, relBg.target);
        if (srcBg) return { type: 'image', image: srcBg, color: theme.fond, color2: '#ffffff', angle: 90, opacity: 1, fit: 'cover' };
      }
    }
    if (fillBg) return fillBg;
    var bgRef = premier(bg, 'bgRef');
    if (bgRef) {
      var colRef = resoudreCouleur(bgRef, theme);
      if (colRef) return { type: 'solid', color: colRef, color2: '#ffffff', angle: 90, opacity: 1 };
    }
    return null;
  }

  function collecterPlaceholders(root) {
    var map = {};
    if (!root) return map;
    var cSld = premier(root, 'cSld');
    var spTree = cSld ? premier(cSld, 'spTree') : null;
    if (!spTree) return map;
    enfants(spTree).forEach(function (n) {
      if (local(n) !== 'sp') return;
      var nv = premier(n, 'nvSpPr');
      var ph = nv ? premier(premier(nv, 'nvPr'), 'ph') : null;
      if (!ph) return;
      var spPr = premier(n, 'spPr');
      var xfrm = spPr ? premier(spPr, 'xfrm') : null;
      var txBody = premier(n, 'txBody');
      var bodyPr = txBody ? premier(txBody, 'bodyPr') : null;
      var lstStyle = txBody ? premier(txBody, 'lstStyle') : null;
      var lvl1 = lstStyle ? premier(lstStyle, 'lvl1pPr') : null;
      var defRPr = lvl1 ? premier(lvl1, 'defRPr') : null;
      var info = {
        xfrm: xfrm,
        anchor: bodyPr ? attr(bodyPr, 'anchor') : '',
        align: lvl1 ? attr(lvl1, 'algn') : '',
        fontSize: defRPr && attr(defRPr, 'sz') ? Math.round(num(attr(defRPr, 'sz')) / 100 * 4 / 3 * 10) / 10 : 0
      };
      function poser(cle) {
        if (!cle) return;
        if (!map[cle]) map[cle] = info;
      }
      var idx = attr(ph, 'idx');
      var type = attr(ph, 'type');
      if (idx !== '') poser('idx:' + idx);
      if (type) poser('type:' + type);
      var canon = type === 'ctrTitle' ? 'title' : (type === 'subTitle' ? 'subTitle' : type);
      if (!canon && idx === '1') canon = 'body';
      poser('type:' + canon);
    });
    return map;
  }

  function lireStylesMaitre(masterXml) {
    var styles = { titre: { align: '', fontSize: 0 }, corps: {} };
    var txStyles = masterXml ? premier(masterXml, 'txStyles') : null;
    if (!txStyles) return styles;
    function convertirAlign(a) {
      return a === 'ctr' ? 'center' : (a === 'r' ? 'right' : (a === 'just' || a === 'dist' ? 'justify' : (a === 'l' ? 'left' : '')));
    }
    var titleStyle = premier(txStyles, 'titleStyle');
    var t1 = titleStyle ? premier(titleStyle, 'lvl1pPr') : null;
    if (t1) {
      styles.titre.align = convertirAlign(attr(t1, 'algn'));
      var dt = premier(t1, 'defRPr');
      if (dt && attr(dt, 'sz')) styles.titre.fontSize = Math.round(num(attr(dt, 'sz')) / 100 * 4 / 3 * 10) / 10;
    }
    var bodyStyle = premier(txStyles, 'bodyStyle');
    if (bodyStyle) {
      for (var lvl = 1; lvl <= 5; lvl++) {
        var lp = premier(bodyStyle, 'lvl' + lvl + 'pPr');
        if (!lp) continue;
        var db = premier(lp, 'defRPr');
        styles.corps['niveau' + lvl] = {
          align: convertirAlign(attr(lp, 'algn')),
          fontSize: db && attr(db, 'sz') ? Math.round(num(attr(db, 'sz')) / 100 * 4 / 3 * 10) / 10 : 0
        };
      }
    }
    return styles;
  }

  async function lireFormesFondPptx(root, zip, rels, pres, theme) {
    var out = [];
    if (!root) return out;
    var cSld = premier(root, 'cSld');
    var spTree = cSld ? premier(cSld, 'spTree') : null;
    if (!spTree) return out;
    var liste = enfants(spTree);
    for (var i = 0; i < liste.length; i++) {
      var n = liste[i], nom = local(n);
      if (nom === 'nvGrpSpPr' || nom === 'grpSpPr') continue;
      if (nom === 'sp') {
        var nv = premier(n, 'nvSpPr');
        if (nv && premier(premier(nv, 'nvPr'), 'ph')) continue;
      }
      var els = await lireNoeudPptx(n, zip, rels, pres, theme, null, {});
      els.forEach(function (e) { if (e) out.push(e); });
    }
    return out;
  }

  async function chargerHeritageDiapositive(zip, relsSlide, pres, theme) {
    var placeholders = {};
    var fond = null;
    var formes = [];
    var stylesMaitre = { titre: { align: '', fontSize: 0 }, corps: {} };
    var relLayout = null, relMaster = null;
    for (var r in relsSlide) {
      if (/slideLayout$/i.test(relsSlide[r].type) && !relsSlide[r].externe && zip.file(relsSlide[r].target)) { relLayout = relsSlide[r]; break; }
    }
    if (relLayout) {
      var layoutXml = parseXml(await zip.file(relLayout.target).async('string'));
      if (layoutXml) {
        var relsLayout = await lireRels(zip, relLayout.target);
        var mapL = collecterPlaceholders(layoutXml);
        for (var k in mapL) placeholders[k] = mapL[k];
        for (var rm in relsLayout) {
          if (/slideMaster$/i.test(relsLayout[rm].type) && !relsLayout[rm].externe && zip.file(relsLayout[rm].target)) { relMaster = relsLayout[rm]; break; }
        }
        var bgL = premier(premier(layoutXml, 'cSld'), 'bg');
        if (bgL) fond = await extraireFondPptx(bgL, zip, relsLayout, theme);
        formes = formes.concat(await lireFormesFondPptx(layoutXml, zip, relsLayout, pres, theme));
      }
    }
    if (relMaster) {
      var masterXml = parseXml(await zip.file(relMaster.target).async('string'));
      if (masterXml) {
        var relsMaster = await lireRels(zip, relMaster.target);
        var mapM = collecterPlaceholders(masterXml);
        for (var km in mapM) {
          if (!placeholders[km]) placeholders[km] = mapM[km];
          else {
            var dst = placeholders[km], src = mapM[km];
            if (!dst.xfrm && src.xfrm) dst.xfrm = src.xfrm;
            if (!dst.anchor && src.anchor) dst.anchor = src.anchor;
            if (!dst.align && src.align) dst.align = src.align;
            if (!dst.fontSize && src.fontSize) dst.fontSize = src.fontSize;
          }
        }
        stylesMaitre = lireStylesMaitre(masterXml);
        if (!fond) {
          var bgM = premier(premier(masterXml, 'cSld'), 'bg');
          if (bgM) fond = await extraireFondPptx(bgM, zip, relsMaster, theme);
        }
        var formesM = await lireFormesFondPptx(masterXml, zip, relsMaster, pres, theme);
        formes = formesM.concat(formes);
      }
    }
    placeholders.styles = stylesMaitre;
    return { placeholders: placeholders, fond: fond, formes: formes, styles: stylesMaitre };
  }

  async function lireDiapositivePptx(zip, chemin, pres, theme) {
    var f = zip.file(chemin);
    if (!f) return null;
    var xml = parseXml(await f.async('string'));
    if (!xml) return null;
    var rels = await lireRels(zip, chemin);
    var heritage = await chargerHeritageDiapositive(zip, rels, pres, theme);
    var slide = {
      id: M.uid('slide'), layout: 'vide',
      background: M.fondDiapositive(pres),
      elements: [], notes: '', ignore: false,
      transition: { type: 'aucune', duration: 0.6 }, autoAdvance: 0, animations: [], comments: []
    };
    var cSld = premier(xml, 'cSld');
    var bg = cSld ? premier(cSld, 'bg') : null;
    if (bg) {
      var fondSlide = await extraireFondPptx(bg, zip, rels, theme);
      if (fondSlide) slide.background = Object.assign(M.fondDiapositive(pres), fondSlide);
    } else if (heritage.fond) {
      slide.background = Object.assign(M.fondDiapositive(pres), heritage.fond);
    }
    heritage.formes.forEach(function (e) { if (e) slide.elements.push(e); });
    var spTree = cSld ? premier(cSld, 'spTree') : null;
    if (spTree) {
      var enfantsTree = enfants(spTree);
      for (var i = 0; i < enfantsTree.length; i++) {
        var n = enfantsTree[i];
        var nom = local(n);
        if (nom === 'nvGrpSpPr' || nom === 'grpSpPr') continue;
        var els = await lireNoeudPptx(n, zip, rels, pres, theme, null, heritage.placeholders);
        els.forEach(function (e) { if (e) slide.elements.push(e); });
      }
    }
    // Notes
    for (var r in rels) {
      if (/notesSlide$/i.test(rels[r].type) && !rels[r].externe) {
        var fn = zip.file(rels[r].target);
        if (fn) {
          var nx = parseXml(await fn.async('string'));
          if (nx) {
            var textes = tous(nx, 't').map(function (t) { return t.textContent || ''; }).filter(function (t) { return t.trim(); });
            slide.notes = textes.join('\n');
          }
        }
      }
    }
    return slide;
  }

  function composerTransformation(parent, xfrmG) {
    var base = transformerXfrm(xfrmG);
    var chOff = premier(xfrmG, 'chOff'), chExt = premier(xfrmG, 'chExt');
    var chX = chOff ? num(attr(chOff, 'x')) / 9525 : 0;
    var chY = chOff ? num(attr(chOff, 'y')) / 9525 : 0;
    var chW = chExt ? num(attr(chExt, 'cx')) / 9525 : 0;
    var chH = chExt ? num(attr(chExt, 'cy')) / 9525 : 0;
    var sx = chW > 0 ? base.w / chW : 1;
    var sy = chH > 0 ? base.h / chH : 1;
    if (!isFinite(sx) || !sx) sx = 1;
    if (!isFinite(sy) || !sy) sy = 1;
    var dx = base.x - chX * sx;
    var dy = base.y - chY * sy;
    if (parent) {
      return { dx: parent.sx * dx + parent.dx, dy: parent.sy * dy + parent.dy, sx: parent.sx * sx, sy: parent.sy * sy };
    }
    return { dx: dx, dy: dy, sx: sx, sy: sy };
  }

  async function lireNoeudPptx(n, zip, rels, pres, theme, transformation, placeholders) {
    placeholders = placeholders || {};
    var nom = local(n);
    if (nom === 'grpSp') {
      // Groupe : lit xfrm/chOff/chExt pour convertir les coordonnées enfants
      var grpSpPr = premier(n, 'grpSpPr');
      var xfrmG = grpSpPr ? premier(grpSpPr, 'xfrm') : null;
      var transG = transformation;
      if (xfrmG) transG = composerTransformation(transformation, xfrmG);
      var out = [];
      var enfantsG = enfants(n);
      for (var gi = 0; gi < enfantsG.length; gi++) {
        var gn = local(enfantsG[gi]);
        if (gn === 'nvGrpSpPr' || gn === 'grpSpPr') continue;
        var sous = await lireNoeudPptx(enfantsG[gi], zip, rels, pres, theme, transG, placeholders);
        sous.forEach(function (e) { if (e) out.push(e); });
      }
      return out;
    }
    if (nom === 'sp' || nom === 'cxnSp') {
      var e = await lireSpPptx(n, zip, rels, pres, theme, nom === 'cxnSp', transformation, placeholders);
      return e ? [e] : [];
    }
    if (nom === 'pic') {
      var img = await lirePicPptx(n, zip, rels, pres, theme, transformation);
      return img ? [img] : [];
    }
    if (nom === 'graphicFrame') {
      var gf = await lireGraphicFramePptx(n, zip, rels, pres, theme, transformation);
      return gf ? [gf] : [];
    }
    if (nom === 'AlternateContent') {
      var choix = premier(n, 'Choice') || premier(n, 'Fallback');
      if (choix) {
        var out2 = [];
        var enf = enfants(choix);
        for (var k = 0; k < enf.length; k++) {
          var res = await lireNoeudPptx(enf[k], zip, rels, pres, theme, transformation, placeholders);
          res.forEach(function (x) { if (x) out2.push(x); });
        }
        return out2;
      }
    }
    return [];
  }

  function appliquerTransformation(xf, tr) {
    if (!tr) return xf;
    return { x: xf.x * tr.sx + tr.dx, y: xf.y * tr.sy + tr.dy, w: xf.w * tr.sx, h: xf.h * tr.sy, rotation: xf.rotation, flipH: xf.flipH, flipV: xf.flipV };
  }

  async function lireSpPptx(n, zip, rels, pres, theme, estConnexion, transformation, placeholders) {
    placeholders = placeholders || {};
    var spPr = premier(n, 'spPr');
    var nv = premier(n, 'nvSpPr') || premier(n, 'nvCxnSpPr');
    var cNv = nv ? premier(nv, 'cNvPr') : null;
    var cNvSpPr = nv ? premier(nv, 'cNvSpPr') : null;
    var estTextBox = cNvSpPr ? (attr(cNvSpPr, 'txBox') === '1' || attr(cNvSpPr, 'txBox') === 'true') : false;
    var nomForme = cNv ? attr(cNv, 'name') : '';
    var descr = cNv ? attr(cNv, 'descr') : '';
    var txBody = premier(n, 'txBody');
    var ph = nv ? premier(premier(nv, 'nvPr'), 'ph') : null;
    var idxPh = ph ? attr(ph, 'idx') : '';
    var typePhBrut = ph ? attr(ph, 'type') : '';
    var role = null;
    if (ph) {
      var typePh = typePhBrut || 'body';
      if (/title|ctrTitle/i.test(typePh)) role = 'titre';
      else if (/subTitle/i.test(typePh)) role = 'sousTitre';
      else role = 'corps';
    }
    var infoPh = null;
    if (ph) {
      if (idxPh !== '' && placeholders['idx:' + idxPh]) infoPh = placeholders['idx:' + idxPh];
      else if (typePhBrut && placeholders['type:' + typePhBrut]) infoPh = placeholders['type:' + typePhBrut];
      else if (typePhBrut && /title/i.test(typePhBrut) && placeholders['type:title']) infoPh = placeholders['type:title'];
      else if (placeholders['type:body']) infoPh = placeholders['type:body'];
    }
    var xfrm = spPr ? (premier(spPr, 'xfrm') || premier(spPr, 'a:xfrm')) : null;
    if (!xfrm) xfrm = premier(n, 'xfrm');
    if (!xfrm && infoPh && infoPh.xfrm) xfrm = infoPh.xfrm;
    var xf;
    if (xfrm) xf = transformerXfrm(xfrm);
    else {
      var W = pres.width || 960, H = pres.height || 540;
      if (role === 'titre') xf = { x: Math.round(W * 0.06), y: Math.round(H * 0.06), w: Math.round(W * 0.88), h: Math.round(H * 0.2), rotation: 0 };
      else if (role === 'sousTitre') xf = { x: Math.round(W * 0.12), y: Math.round(H * 0.34), w: Math.round(W * 0.76), h: Math.round(H * 0.18), rotation: 0 };
      else if (role === 'corps') xf = { x: Math.round(W * 0.06), y: Math.round(H * 0.3), w: Math.round(W * 0.88), h: Math.round(H * 0.55), rotation: 0 };
      else xf = { x: 60, y: 60, w: 400, h: 80, rotation: 0 };
    }
    if (transformation) xf = appliquerTransformation(xf, transformation);
    var prstGeom = spPr ? premier(spPr, 'prstGeom') : null;
    var prst = prstGeom ? attr(prstGeom, 'prst') : (estConnexion ? 'line' : 'rect');
    var bodyPr = txBody ? premier(txBody, 'bodyPr') : null;
    var anchor = bodyPr ? attr(bodyPr, 'anchor') : '';
    if (!anchor && infoPh && infoPh.anchor) anchor = infoPh.anchor;
    var parDefaut = (ph || estTextBox || prst === 'textBox' || prst === 'verticalText') ? 'top' : 'middle';
    var valign = anchor === 't' ? 'top' : (anchor === 'b' ? 'bottom' : (anchor === 'ctr' ? 'middle' : parDefaut));
    var style = premier(n, 'style');
    var fillRef = style ? premier(style, 'fillRef') : null;
    var lnRef = style ? premier(style, 'lnRef') : null;
    var fontRef = style ? premier(style, 'fontRef') : null;
    var couleurTexte = (fontRef ? resoudreCouleur(fontRef, theme) : '') || theme.texte;
    var familleTexte = role === 'titre' ? pres.theme.polices.titre : pres.theme.polices.corps;
    if (fontRef && attr(fontRef, 'idx') === 'major') familleTexte = pres.theme.polices.titre;
    else if (fontRef && attr(fontRef, 'idx') === 'minor') familleTexte = pres.theme.polices.corps;
    var stylesM = placeholders.styles || {};
    var lvl1Style = stylesM.corps ? (stylesM.corps.niveau1 || {}) : {};
    var alignCandidat = infoPh ? infoPh.align : '';
    if (!alignCandidat && role === 'titre' && stylesM.titre) alignCandidat = stylesM.titre.align;
    if (!alignCandidat && (role === 'corps' || role === 'sousTitre')) alignCandidat = lvl1Style.align;
    var alignHerite = '';
    if (/^(ctr|center)$/.test(alignCandidat)) alignHerite = 'center';
    else if (/^(r|right)$/.test(alignCandidat)) alignHerite = 'right';
    else if (/^(just|dist|justify)$/.test(alignCandidat)) alignHerite = 'justify';
    else if (/^(l|left)$/.test(alignCandidat)) alignHerite = 'left';
    var tailleHeritee = infoPh && infoPh.fontSize ? infoPh.fontSize : 0;
    if (!tailleHeritee && role === 'titre' && stylesM.titre) tailleHeritee = stylesM.titre.fontSize || 0;
    if (!tailleHeritee && (role === 'corps' || role === 'sousTitre')) tailleHeritee = lvl1Style.fontSize || 0;
    var tailleParDefaut = role === 'titre' ? Math.round(36 * pres.height / 540) : (role === 'sousTitre' ? Math.round(22 * pres.height / 540) : Math.round(18 * pres.height / 540));
    var tailleTexte = tailleHeritee || tailleParDefaut;
    var ligne = estConnexion || /^(line|straightConnector\d*|bentConnector\d*|curvedConnector\d*)$/i.test(prst);
    if (ligne) {
      var elL = M.creerLigne({ x: xf.x, y: xf.y, w: xf.w, h: xf.h });
      var typeL = /bentConnector/i.test(prst) ? 'elbow' : (/curvedConnector/i.test(prst) ? 'curved' : 'line');
      if (xf.h < 1 && xf.w < 1) xf.w = 80;
      elL.lineType = typeL; elL.x = xf.x; elL.y = xf.y; elL.w = xf.w; elL.h = Math.abs(xf.h);
      elL.flipH = xf.flipH; elL.flipV = xf.flipV;
      var stL = lireLigne(spPr, theme);
      if ((!stL.width || stL.width <= 0) && lnRef && attr(lnRef, 'idx') !== '0') {
        var colL = resoudreCouleur(lnRef, theme);
        if (colL) { stL.color = colL; stL.width = 1.5; }
      }
      elL.stroke = stL;
      if (!elL.stroke.width) elL.stroke.width = 2;
      return elL;
    }
    var fill = spPr ? lireFill(spPr, theme) : null;
    if (!fill && fillRef && attr(fillRef, 'idx') !== '0') {
      var colF = resoudreCouleur(fillRef, theme);
      if (colF) fill = { type: 'solid', color: colF, color2: '#ffffff', angle: 90, opacity: 1 };
    }
    var stroke = spPr ? lireLigne(spPr, theme) : null;
    if (stroke && (!stroke.width || stroke.width <= 0) && lnRef && attr(lnRef, 'idx') !== '0') {
      var colL2 = resoudreCouleur(lnRef, theme);
      if (colL2) { stroke.color = colL2; stroke.width = 1.5; }
    }
    var htmlInfo = htmlDeTxBody(txBody, theme, {
      bold: false, italic: false, underline: false, strike: false,
      color: couleurTexte, fontSize: tailleTexte,
      fontFamily: familleTexte
    });
    if (!htmlInfo.hasText && (!fill || fill.type === 'none') && (!stroke || stroke.width === 0)) return null;
    var alignTexte = htmlInfo.alignExplicite ? htmlInfo.align : (alignHerite || ((ph || estTextBox || prst === 'textBox' || prst === 'verticalText') ? 'left' : 'center'));
    var estTexte = !estConnexion && prst === 'rect' && (!fill || fill.type === 'none') && (!stroke || stroke.width === 0) && htmlInfo.hasText;
    if (estTexte) {
      var et = M.creerTexte(htmlInfo.html, {
        x: xf.x, y: xf.y, w: xf.w, h: xf.h,
        fontSize: tailleTexte,
        fontFamily: familleTexte,
        color: couleurTexte, align: alignTexte, valign: valign, padding: 4,
        placeholder: Boolean(ph), role: role
      });
      if (xf.rotation) et.rotation = xf.rotation;
      if (descr) et.alt = descr;
      return et;
    }
    var forme = MAP_FORMES[prst] || 'rect';
    if (prst === 'verticalText' || prst === 'textBox') forme = 'rect';
    var es = M.creerForme(forme === 'line' ? 'rect' : forme, {
      x: xf.x, y: xf.y, w: xf.w, h: xf.h,
      html: htmlInfo.html, align: alignTexte,
      fontFamily: familleTexte,
      fontSize: role === 'titre' ? Math.round(32 * pres.height / 540) : Math.round(18 * pres.height / 540),
      color: couleurTexte, valign: valign, padding: 8,
      fill: fill || { type: 'none', color: '#ffffff', color2: '#dbe4ff', angle: 90, opacity: 1 },
      stroke: stroke || { color: theme.texte, width: 0, style: 'solid', startArrow: false, endArrow: false },
      placeholder: Boolean(ph), role: role
    });
    if (xf.rotation) es.rotation = xf.rotation;
    if (descr) es.alt = descr;
    if (prst && /roundRect/i.test(prst)) es.adjust = 0.15;
    return es;
  }

  async function lirePicPptx(n, zip, rels, pres, theme, trans) {
    var spPr = premier(n, 'spPr');
    var xfrm = spPr ? premier(spPr, 'xfrm') : null;
    if (!xfrm) return null;
    var xf = transformerXfrm(xfrm);
    if (trans) xf = appliquerTransformation(xf, trans);
    var blipFill = premier(n, 'blipFill');
    var blip = blipFill ? premier(blipFill, 'blip') : null;
    if (!blip) return null;
    var rid = attr(blip, 'embed') || attr(blip, 'link');
    var rel = rels[rid];
    var src = '';
    if (rel) {
      if (rel.externe) src = rel.target;
      else src = await lireImageDataUrl(zip, rel.target);
    }
    if (!src) return null;
    var nv = premier(n, 'nvPicPr');
    var cNv = nv ? premier(nv, 'cNvPr') : null;
    var cropEl = blipFill ? premier(blipFill, 'srcRect') : null;
    var e = M.creerImage(src, {
      x: xf.x, y: xf.y, w: xf.w, h: xf.h,
      alt: cNv ? attr(cNv, 'descr') : ''
    });
    if (xf.rotation) e.rotation = xf.rotation;
    if (cropEl) {
      e.crop = {
        left: num(attr(cropEl, 'l')) / 1000,
        top: num(attr(cropEl, 't')) / 1000,
        right: num(attr(cropEl, 'r')) / 1000,
        bottom: num(attr(cropEl, 'b')) / 1000
      };
    }
    var prstGeom = spPr ? premier(spPr, 'prstGeom') : null;
    if (prstGeom && /ellipse/i.test(attr(prstGeom, 'prst'))) e.mask = 'circle';
    return e;
  }

  async function lireGraphicFramePptx(n, zip, rels, pres, theme, trans) {
    var xfrm = premier(n, 'xfrm');
    if (!xfrm) return null;
    var xf = transformerXfrm(xfrm);
    if (trans) xf = appliquerTransformation(xf, trans);
    var graphic = premier(n, 'graphic');
    var gd = graphic ? premier(graphic, 'graphicData') : null;
    if (!gd) return null;
    var uri = attr(gd, 'uri') || '';
    if (/table/i.test(uri)) {
      var tbl = premier(gd, 'tbl');
      if (!tbl) return null;
      var grid = premier(tbl, 'tblGrid');
      var gridCols = enfants(grid, 'gridCol');
      var cols = Math.max(1, gridCols.length);
      var trs = enfants(tbl, 'tr');
      var rows = Math.max(1, trs.length);
      var cells = [];
      for (var r = 0; r < rows; r++) {
        var tcs = enfants(trs[r], 'tc');
        for (var c = 0; c < cols; c++) {
          var tc = tcs[c] || null;
          var htmlC = '';
          var fillC = '#ffffff', alignC = 'left', boldC = false, colorC = theme.texte;
          if (tc) {
            var txb = premier(tc, 'txBody');
            var info = htmlDeTxBody(txb, theme, { bold: false, italic: false, underline: false, strike: false, color: theme.texte, fontSize: 14, fontFamily: pres.theme.polices.corps });
            htmlC = info.html;
            alignC = info.align;
            var tcPr = premier(tc, 'tcPr');
            if (tcPr) {
              var fTc = lireFill(tcPr, theme);
              if (fTc && fTc.color) fillC = fTc.color;
              var rPr = premier(txb, 'r') ? premier(premier(txb, 'r'), 'rPr') : null;
              if (rPr && (attr(rPr, 'b') === '1' || attr(rPr, 'b') === 'true')) boldC = true;
            }
          }
          cells.push({
            html: htmlC, rowSpan: tc ? Math.max(1, num(attr(tc, 'rowSpan'), 1)) : 1,
            colSpan: tc ? Math.max(1, num(attr(tc, 'gridSpan'), 1)) : 1,
            fill: fillC, color: colorC, align: alignC, valign: 'middle', bold: boldC, italic: false,
            fontSize: 14, borderColor: '#c9d1e0', borderWidth: 1
          });
        }
      }
      var et = M.creerTable(rows, cols, { x: xf.x, y: xf.y, w: xf.w, h: xf.h });
      et.cells = cells;
      et.fontFamily = pres.theme.polices.corps;
      return et;
    }
    if (/chart/i.test(uri)) {
      var ridChart = '';
      var listeRefs = tous(gd, 'chart');
      if (listeRefs.length) ridChart = attr(listeRefs[0], 'id');
      var relC = rels[ridChart];
      var typeC = 'column', dataC = [], titreC = '';
      if (relC && !relC.externe && zip.file(relC.target)) {
        var cx = parseXml(await zip.file(relC.target).async('string'));
        if (cx) {
          if (tous(cx, 'barChart').length) {
            var barDir = premier(cx, 'barDir');
            typeC = barDir && attr(barDir, 'val') === 'bar' ? 'bar' : 'column';
          } else if (tous(cx, 'lineChart').length) typeC = 'line';
          else if (tous(cx, 'pieChart').length || tous(cx, 'doughnutChart').length) typeC = 'pie';
          var titreNode = premier(premier(premier(cx, 'chart'), 'title'), 'tx');
          if (titreNode) titreC = tous(titreNode, 't').map(function (t) { return t.textContent; }).join('');
          var serie = tous(cx, 'ser')[0];
          if (serie) {
            var categories = [];
            var catNode = premier(serie, 'cat');
            if (catNode) {
              var pts = tous(catNode, 'pt');
              pts.forEach(function (pt) {
                var vNode = premier(pt, 'v');
                categories[parseInt(attr(pt, 'idx'), 10)] = vNode ? vNode.textContent : '';
              });
              if (!pts.length) tous(catNode, 'pt').forEach(function () {});
              if (!categories.length) categories = tous(catNode, 'v').map(function (v) { return v.textContent; });
            }
            var vals = [];
            var valNode = premier(serie, 'val');
            if (valNode) {
              vals = tous(valNode, 'v').map(function (v) { return Number(v.textContent) || 0; });
            }
            for (var i = 0; i < Math.max(vals.length, categories.length); i++) {
              dataC.push({ label: String(categories[i] != null ? categories[i] : ('Élément ' + (i + 1))), value: vals[i] != null ? vals[i] : 0 });
            }
          }
        }
      }
      if (!dataC.length) dataC = [{ label: 'A', value: 40 }, { label: 'B', value: 60 }, { label: 'C', value: 30 }, { label: 'D', value: 80 }];
      return M.creerGraphique(typeC, { x: xf.x, y: xf.y, w: xf.w, h: xf.h, data: dataC, title: titreC });
    }
    return null;
  }

  // ── Export PPTX ──────────────────────────────────────────────
  function hex6(c) {
    var s = String(c || '#000000').replace('#', '').trim();
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    if (!/^[0-9a-f]{6}$/i.test(s)) s = '000000';
    return s.toUpperCase();
  }
  function emu(px) { return Math.round(num(px) * 9525); }
  function xmlClr(c, alpha) {
    return '<a:srgbClr val="' + hex6(c) + '">' + (alpha != null && alpha < 1 ? '<a:alpha val="' + Math.round(alpha * 100000) + '"/>' : '') + '</a:srgbClr>';
  }
  function xmlFill(fill) {
    if (!fill || fill.type === 'none') return '<a:noFill/>';
    if (fill.type === 'gradient') {
      return '<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0">' + xmlClr(fill.color) + '</a:gs><a:gs pos="100000">' + xmlClr(fill.color2 || '#ffffff') + '</a:gs></a:gsLst><a:lin ang="' + Math.round(num(fill.angle, 90) * 60000) + '" scaled="0"/></a:gradFill>';
    }
    return '<a:solidFill>' + xmlClr(fill.color || '#ffffff', fill.opacity != null ? fill.opacity : 1) + '</a:solidFill>';
  }
  function xmlLn(stroke) {
    if (!stroke || num(stroke.width) <= 0) return '<a:ln><a:noFill/></a:ln>';
    var w = Math.max(1, Math.round(num(stroke.width) * 9525));
    var dash = stroke.style === 'dash' ? '<a:prstDash val="dash"/>' : (stroke.style === 'dot' ? '<a:prstDash val="sysDot"/>' : '');
    var head = stroke.startArrow ? '<a:headEnd type="triangle" w="med" len="med"/>' : '';
    var tail = stroke.endArrow ? '<a:tailEnd type="triangle" w="med" len="med"/>' : '';
    return '<a:ln w="' + w + '"><a:solidFill>' + xmlClr(stroke.color || '#202124') + '</a:solidFill>' + dash + '<a:round/>' + head + tail + '</a:ln>';
  }
  function xmlXfrm(e, w, h) {
    var lw = Math.max(1, emu(w != null ? w : e.w));
    var lh = Math.max(1, emu(h != null ? h : e.h));
    var rot = e.rotation ? ' rot="' + Math.round(num(e.rotation) * 60000) + '"' : '';
    var flip = (e.flipH ? ' flipH="1"' : '') + (e.flipV ? ' flipV="1"' : '');
    return '<a:xfrm' + rot + flip + '><a:off x="' + emu(e.x) + '" y="' + emu(e.y) + '"/><a:ext cx="' + lw + '" cy="' + lh + '"/></a:xfrm>';
  }
  function xmlTag(name, attrs, contenu) {
    var a = '';
    if (attrs) Object.keys(attrs).forEach(function (k) { if (attrs[k] != null) a += ' ' + k + '="' + esc(attrs[k]) + '"'; });
    return contenu == null ? '<' + name + a + '/>' : '<' + name + a + '>' + contenu + '</' + name + '>';
  }
  function mapPreset(forme) {
    var map = {
      rect: 'rect', roundRect: 'roundRect', ellipse: 'ellipse', triangle: 'triangle', rightTriangle: 'rtTriangle',
      diamond: 'diamond', pentagon: 'pentagon', hexagon: 'hexagon', octagon: 'octagon',
      star5: 'star5', star6: 'star6', arrowRight: 'rightArrow', arrowLeft: 'leftArrow', arrowUp: 'upArrow', arrowDown: 'downArrow',
      doubleArrow: 'leftRightArrow', callout: 'wedgeRectCallout', cloud: 'cloud', heart: 'heart', plus: 'mathPlus',
      minus: 'mathMinus', chevron: 'chevron', parallelogram: 'parallelogram', trapezoid: 'trapezoid',
      can: 'can', cube: 'cube', smiley: 'smileyFace', flowchart: 'flowChartProcess', bracket: 'leftBrace', equation: 'mathPlus'
    };
    return map[forme] || 'rect';
  }

  function parseHtmlEnParagraphes(html, defauts) {
    var doc = new DOMParser().parseFromString('<div>' + (html || '') + '</div>', 'text/html');
    var racine = doc.body.firstChild;
    var paragraphes = [];
    var courant = { runs: [], bullets: null, level: 0 };
    function pousserRun(txt, st) {
      if (!txt) return;
      courant.runs.push({ text: txt.replace(/\u00a0/g, ' '), style: st });
    }
    function styleDepuisElement(el, parent) {
      var st = Object.assign({}, parent);
      if (!el || el.nodeType !== 1) return st;
      var tag = el.tagName;
      if (tag === 'B' || tag === 'STRONG') st.bold = true;
      if (tag === 'I' || tag === 'EM') st.italic = true;
      if (tag === 'U') st.underline = true;
      if (tag === 'S' || tag === 'STRIKE') st.strike = true;
      if (tag === 'SUP') st.superscript = true;
      if (tag === 'SUB') st.subscript = true;
      var style = el.getAttribute('style') || '';
      style.split(';').forEach(function (p) {
        var i = p.indexOf(':');
        if (i < 0) return;
        var k = p.slice(0, i).trim().toLowerCase(), v = p.slice(i + 1).trim();
        if (k === 'font-weight' && (v === 'bold' || parseInt(v, 10) >= 600)) st.bold = true;
        if (k === 'font-style' && v === 'italic') st.italic = true;
        if (k === 'text-decoration' || k === 'text-decoration-line') {
          if (/underline/.test(v)) st.underline = true;
          if (/line-through/.test(v)) st.strike = true;
        }
        if (k === 'color' && /^#|rgb/i.test(v)) st.color = v;
        if (k === 'background-color' && /^#|rgb/i.test(v)) st.highlight = v;
        if (k === 'font-size') { var m = String(v).match(/^([\d.]+)px$/); if (m) st.fontSize = parseFloat(m[1]); }
        if (k === 'font-family') st.fontFamily = v.replace(/['"]/g, '').split(',')[0].trim();
      });
      if (el.getAttribute('color')) {
        var cv = String(el.getAttribute('color')).trim();
        if (/^[0-9a-f]{3,8}$/i.test(cv)) cv = '#' + cv;
        if (/^#/.test(cv)) st.color = cv;
      }
      return st;
    }
    function parcourir(noeud, st, profondeur) {
      if (noeud.nodeType === 3) { pousserRun(noeud.nodeValue || '', st); return; }
      if (noeud.nodeType !== 1) return;
      var tag = noeud.tagName;
      if (tag === 'BR') { paragraphes.push(courant); courant = { runs: [], bullets: courant.bullets, level: courant.level }; return; }
      if (tag === 'UL' || tag === 'OL') {
        Array.prototype.forEach.call(noeud.children, function (li) { parcourir(li, st, profondeur + 1); });
        return;
      }
      if (tag === 'LI') {
        if (courant.runs.length) { paragraphes.push(courant); courant = { runs: [], bullets: null, level: 0 }; }
        courant.bullets = noeud.parentNode && noeud.parentNode.tagName === 'OL' ? 'num' : 'char';
        courant.level = Math.max(0, profondeur - 1);
      }
      if (tag === 'P' || tag === 'DIV' || tag === 'H1' || tag === 'H2' || tag === 'H3' || tag === 'LI') {
        if (courant.runs.length && !courant.bullets) { paragraphes.push(courant); courant = { runs: [], bullets: null, level: 0 }; }
      }
      var st2 = styleDepuisElement(noeud, st);
      Array.prototype.forEach.call(noeud.childNodes, function (c) { parcourir(c, st2, profondeur); });
      if (tag === 'P' || tag === 'DIV' || tag === 'H1' || tag === 'H2' || tag === 'H3' || tag === 'LI') {
        if (courant.runs.length) { paragraphes.push(courant); courant = { runs: [], bullets: null, level: 0 }; }
      }
    }
    var stBase = {
      bold: Boolean(defauts.bold), italic: Boolean(defauts.italic), underline: Boolean(defauts.underline), strike: Boolean(defauts.strike),
      color: defauts.color || '#202124', fontSize: defauts.fontSize || 20, fontFamily: defauts.fontFamily || 'Arial',
      superscript: Boolean(defauts.superscript), subscript: Boolean(defauts.subscript)
    };
    Array.prototype.forEach.call(racine.childNodes, function (c) { parcourir(c, stBase, 0); });
    if (courant.runs.length || !paragraphes.length) paragraphes.push(courant);
    return paragraphes;
  }

  function xmlTxBody(e, pres) {
    var paragraphes = parseHtmlEnParagraphes(e.html || '', {
      bold: e.bold, italic: e.italic, underline: e.underline, strike: e.strike,
      color: e.color || '#202124', fontSize: num(e.fontSize, 20), fontFamily: e.fontFamily || 'Roboto',
      superscript: e.superscript, subscript: e.subscript
    });
    if (!paragraphes.length) paragraphes.push({ runs: [], bullets: null, level: 0 });
    var pad = emu(num(e.padding, 6));
    var anchor = e.valign === 'middle' ? 'ctr' : (e.valign === 'bottom' ? 'b' : 't');
    var body = '<a:bodyPr wrap="square" lIns="' + pad + '" tIns="' + pad + '" rIns="' + pad + '" bIns="' + pad + '" anchor="' + anchor + '" anchorCtr="0"><a:spAutoFit/></a:bodyPr><a:lstStyle/>';
    var paras = '';
    paragraphes.forEach(function (p) {
      var align = e.align === 'center' ? 'ctr' : (e.align === 'right' ? 'r' : (e.align === 'justify' ? 'just' : 'l'));
      var pPr = '<a:pPr algn="' + align + '" marL="' + (p.level ? p.level * 342900 : 0) + '" indent="' + (p.bullets ? -285750 : 0) + '">';
      pPr += '<a:lnSpc><a:spcPct val="' + Math.round(num(e.lineHeight, 1.25) * 100000) + '"/></a:lnSpc>';
      if (num(e.spaceBefore) > 0) pPr += '<a:spcBef><a:spcPts val="' + Math.round(num(e.spaceBefore) * 75) + '"/></a:spcBef>';
      if (num(e.spaceAfter) > 0) pPr += '<a:spcAft><a:spcPts val="' + Math.round(num(e.spaceAfter) * 75) + '"/></a:spcAft>';
      if (p.bullets === 'num') pPr += '<a:buAutoNum type="arabicPeriod"/>';
      else if (p.bullets === 'char') pPr += '<a:buChar char="•"/>';
      else pPr += '<a:buNone/>';
      pPr += '</a:pPr>';
      var runs = '';
      if (!p.runs.length) {
        runs = '<a:endParaRPr lang="' + esc(pres.lang || 'fr-FR') + '" sz="' + Math.round(num(e.fontSize, 20) * 75) + '"/>';
      } else {
        p.runs.forEach(function (r) {
          var st = r.style;
          var sz = Math.max(1, Math.round(num(st.fontSize, 20) * 75));
          var rPr = '<a:rPr lang="' + esc(pres.lang === 'en' ? 'en-US' : 'fr-FR') + '" sz="' + sz + '"' +
            (st.bold ? ' b="1"' : '') + (st.italic ? ' i="1"' : '') + (st.underline ? ' u="sng"' : '') + (st.strike ? ' strike="sngStrike"' : '') +
            (st.superscript ? ' baseline="30000"' : '') + (st.subscript ? ' baseline="-25000"' : '') + ' dirty="0">';
          rPr += '<a:solidFill>' + xmlClr(st.color || '#202124') + '</a:solidFill>';
          if (st.highlight && st.highlight !== 'transparent') {
            try { rPr = rPr.replace('<a:solidFill>', '<a:highlight><a:srgbClr val="' + hex6(st.highlight) + '"/></a:highlight><a:solidFill>'); } catch (e) {}
          }
          var police = esc(String(st.fontFamily || 'Roboto').replace(/["']/g, ''));
          rPr += '<a:latin typeface="' + police + '"/><a:ea typeface="' + police + '"/><a:cs typeface="' + police + '"/></a:rPr>';
          runs += '<a:r>' + rPr + '<a:t>' + esc(r.text) + '</a:t></a:r>';
        });
      }
      paras += '<a:p>' + pPr + runs + '</a:p>';
    });
    return '<p:txBody>' + body + paras + '</p:txBody>';
  }

  async function dataUrlVersMedia(src) {
    var m = String(src || '').match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
    if (!m) return null;
    var mime = m[1] || 'image/png';
    var ext = mime.split('/')[1] || 'png';
    ext = ext.replace('jpeg', 'jpg').replace('svg+xml', 'svg').replace('x-icon', 'ico');
    var octets;
    if (m[2]) octets = base64Octets(m[3]);
    else octets = new TextEncoder().encode(decodeURIComponent(m[3]));
    return { ext: ext, mime: mime, octets: octets };
  }

  async function svgVersPngDataUrl(svg) {
    try { return await R.svgVersDataUrl(svg, 'image/png'); } catch (e) { return ''; }
  }

  async function construireSlideXml(slide, pres, index, ctx) {
    var defs = [];
    var shapes = '';
    var idShape = 2;
    var elements = (slide.elements || []).filter(function (e) { return !e.hidden; });
    async function ajouterImage(src, e, alt) {
      var srcStr = String(src || '');
      if (srcStr.indexOf('data:') === 0) {
        var med = await dataUrlVersMedia(srcStr);
        if (!med) return '';
        var nom = 'image' + (++ctx.compteurImages) + '.' + med.ext;
        ctx.medias.push({ nom: nom, octets: med.octets });
        var rid = 'rId' + (++ctx.compteurRels);
        ctx.relsImages.push({ id: rid, cible: '../media/' + nom });
        return '<p:pic><p:nvPicPr><p:cNvPr id="' + (idShape++) + '" name="Image ' + idShape + '"' + (alt ? ' descr="' + esc(alt) + '"' : '') + '/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="' + rid + '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>' + xmlXfrm(e) + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
      }
      if (/^https?:\/\//i.test(srcStr)) {
        var rid2 = 'rId' + (++ctx.compteurRels);
        ctx.relsImages.push({ id: rid2, cible: srcStr, externe: true });
        return '<p:pic><p:nvPicPr><p:cNvPr id="' + (idShape++) + '" name="Image ' + idShape + '"' + (alt ? ' descr="' + esc(alt) + '"' : '') + '/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:link="' + rid2 + '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>' + xmlXfrm(e) + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
      }
      return '';
    }
    for (var i = 0; i < elements.length; i++) {
      var e = elements[i];
      if (e.type === 'text') {
        var tx = '<p:sp><p:nvSpPr><p:cNvPr id="' + (idShape++) + '" name="' + esc('Texte ' + i) + '"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>' + xmlXfrm(e) + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr>' + xmlTxBody(e, pres) + '</p:sp>';
        shapes += tx;
      } else if (e.type === 'shape') {
        var sp = '<p:sp><p:nvSpPr><p:cNvPr id="' + (idShape++) + '" name="' + esc('Forme ' + i) + '"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>' + xmlXfrm(e) +
          '<a:prstGeom prst="' + mapPreset(e.shape) + '"><a:avLst>' + (e.shape === 'roundRect' ? '<a:gd name="adj" fmla="val ' + Math.round(num(e.adjust, 0.2) * 50000) + '"/>' : '') + '</a:avLst></a:prstGeom>' +
          xmlFill(e.fill) + xmlLn(e.stroke) + '</p:spPr>' + (e.html ? xmlTxBody(e, pres) : '') + '</p:sp>';
        shapes += sp;
      } else if (e.type === 'line') {
        var prstL = e.lineType === 'elbow' ? 'bentConnector3' : (e.lineType === 'curved' || e.lineType === 'curve' ? 'curvedConnector3' : 'straightConnector1');
        var cx = '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="' + (idShape++) + '" name="' + esc('Ligne ' + i) + '"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>' + xmlXfrm(e, Math.max(1, e.w), Math.max(1, e.h)).replace('<a:xfrm', '<a:xfrm' + (e.flipH ? '' : '')) +
          '<a:prstGeom prst="' + prstL + '"><a:avLst/></a:prstGeom><a:noFill/>' + xmlLn(e.stroke) + '</p:spPr></p:cxnSp>';
        shapes += cx;
      } else if (e.type === 'image') {
        var pic = await ajouterImage(e.src, e, e.alt);
        shapes += pic;
      } else if (e.type === 'chart' || e.type === 'diagram' || e.type === 'video' || e.type === 'audio' || e.type === 'camera') {
        var svgInner = '';
        if (e.type === 'chart') svgInner = R.svgGraphique(e);
        else if (e.type === 'diagram') svgInner = R.svgDiagramme(e);
        else {
          svgInner = '<svg xmlns="http://www.w3.org/2000/svg" width="' + num(e.w, 320) + '" height="' + num(e.h, 180) + '" viewBox="0 0 ' + num(e.w, 320) + ' ' + num(e.h, 180) + '"><rect width="100%" height="100%" rx="10" fill="' + (e.type === 'audio' ? '#eef3ff' : '#111827') + '"/>' +
            '<text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="' + (e.type === 'audio' ? '#4285f4' : '#ffffff') + '" font-family="Arial" font-size="20">' + (e.type === 'video' ? '▶ Vidéo' : (e.type === 'audio' ? '♪ Audio' : 'Caméra')) + '</text></svg>';
        }
        svgInner = svgInner.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="' + num(e.w, 320) + '" height="' + num(e.h, 180) + '" ');
        var png = await svgVersPngDataUrl(svgInner);
        if (png) {
          var eImg = Object.assign({}, e, { src: png });
          shapes += await ajouterImage(png, eImg, e.alt || (e.type === 'video' ? 'Vidéo : ' + (e.src || '') : (e.type === 'audio' ? 'Audio : ' + (e.src || '') : '')));
        }
      } else if (e.type === 'table') {
        var rows = num(e.rows, 1), cols = num(e.cols, 1);
        var cw = emu(num(e.w) / cols), rh = emu(num(e.h) / rows);
        var tbl = '<a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid>';
        for (var c = 0; c < cols; c++) tbl += '<a:gridCol w="' + Math.round(cw) + '"/>';
        tbl += '</a:tblGrid>';
        var couvertes = {};
        for (var r = 0; r < rows; r++) {
          tbl += '<a:tr h="' + Math.round(rh) + '">';
          for (var cc = 0; cc < cols; cc++) {
            if (couvertes[r + ':' + cc]) continue;
            var cel = (e.cells && e.cells[r * cols + cc]) || {};
            var cs = Math.max(1, num(cel.colSpan, 1)), rs = Math.max(1, num(cel.rowSpan, 1));
            if (r + rs > rows) rs = rows - r;
            if (cc + cs > cols) cs = cols - cc;
            for (var rr = r; rr < r + rs; rr++) for (var kk = cc; kk < cc + cs; kk++) if (!(rr === r && kk === cc)) couvertes[rr + ':' + kk] = true;
            var attrsTc = '';
            if (cs > 1) attrsTc += ' gridSpan="' + cs + '"';
            if (rs > 1) attrsTc += ' rowSpan="' + rs + '"';
            var celEl = {
              html: cel.html || '', bold: cel.bold, italic: cel.italic, underline: false, strike: false,
              color: cel.color || '#202124', fontSize: num(cel.fontSize, num(e.fontSize, 14)),
              fontFamily: e.fontFamily || 'Roboto', align: cel.align || 'left',
              valign: cel.valign || 'middle', padding: num(e.cellPadding, 8), lineHeight: 1.15
            };
            var txbCell = xmlTxBody(celEl, pres);
            var bord = '<a:lnL w="' + Math.round(num(e.borderWidth, 1) * 9525) + '"><a:solidFill>' + xmlClr(e.borderColor || '#c9d1e0') + '</a:solidFill></a:lnL>' +
              '<a:lnR w="' + Math.round(num(e.borderWidth, 1) * 9525) + '"><a:solidFill>' + xmlClr(e.borderColor || '#c9d1e0') + '</a:solidFill></a:lnR>' +
              '<a:lnT w="' + Math.round(num(e.borderWidth, 1) * 9525) + '"><a:solidFill>' + xmlClr(e.borderColor || '#c9d1e0') + '</a:solidFill></a:lnT>' +
              '<a:lnB w="' + Math.round(num(e.borderWidth, 1) * 9525) + '"><a:solidFill>' + xmlClr(e.borderColor || '#c9d1e0') + '</a:solidFill></a:lnB>';
            var fillCell = '<a:solidFill>' + xmlClr(cel.fill || '#ffffff') + '</a:solidFill>';
            tbl += '<a:tc' + attrsTc + '>' + txbCell + '<a:tcPr anchor="' + (cel.valign === 'top' ? 't' : (cel.valign === 'bottom' ? 'b' : 'ctr')) + '" marL="' + emu(num(e.cellPadding, 8)) + '" marR="' + emu(num(e.cellPadding, 8)) + '" marT="' + emu(4) + '" marB="' + emu(4) + '">' + bord + fillCell + '</a:tcPr></a:tc>';
          }
          tbl += '</a:tr>';
        }
        tbl += '</a:tbl>';
        shapes += '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="' + (idShape++) + '" name="' + esc('Tableau ' + i) + '"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="' + emu(e.x) + '" y="' + emu(e.y) + '"/><a:ext cx="' + emu(e.w) + '" cy="' + emu(e.h) + '"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">' + tbl + '</a:graphicData></a:graphic></p:graphicFrame>';
      }
    }
    var bg = slide.background || M.fondDiapositive(pres);
    var bgXml = '<p:bg><p:bgPr>' + (bg.type === 'image' && bg.image ? '<a:solidFill>' + xmlClr(bg.color || '#ffffff') + '</a:solidFill>' : xmlFill(bg)) + '<a:effectLst/></p:bgPr></p:bg>';
    var xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:cSld>' + bgXml + '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' + shapes + '</p:spTree></p:cSld>' +
      '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';
    return xml;
  }

  function themeXml(pres) {
    var t = pres.theme || {};
    var c = t.couleurs || {};
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="' + esc(t.nom || 'VSlide') + '">' +
      '<a:themeElements><a:clrScheme name="VSlide">' +
      '<a:dk1><a:srgbClr val="' + hex6(c.texte || '#202124') + '"/></a:dk1>' +
      '<a:lt1><a:srgbClr val="' + hex6(c.fond || '#ffffff') + '"/></a:lt1>' +
      '<a:dk2><a:srgbClr val="' + hex6(c.texte || '#202124') + '"/></a:dk2>' +
      '<a:lt2><a:srgbClr val="' + hex6(c.fond || '#ffffff') + '"/></a:lt2>' +
      '<a:accent1><a:srgbClr val="' + hex6(c.accent1 || '#4285f4') + '"/></a:accent1>' +
      '<a:accent2><a:srgbClr val="' + hex6(c.accent2 || '#ea4335') + '"/></a:accent2>' +
      '<a:accent3><a:srgbClr val="' + hex6(c.accent3 || '#fbbc04') + '"/></a:accent3>' +
      '<a:accent4><a:srgbClr val="' + hex6(c.accent4 || '#34a853') + '"/></a:accent4>' +
      '<a:accent5><a:srgbClr val="' + hex6(c.accent5 || '#673ab7') + '"/></a:accent5>' +
      '<a:accent6><a:srgbClr val="' + hex6(c.accent6 || '#00acc1') + '"/></a:accent6>' +
      '<a:hlink><a:srgbClr val="' + hex6(c.accent1 || '#4285f4') + '"/></a:hlink>' +
      '<a:folHlink><a:srgbClr val="' + hex6(c.accent5 || '#673ab7') + '"/></a:folHlink>' +
      '</a:clrScheme>' +
      '<a:fontScheme name="VSlide"><a:majorFont><a:latin typeface="' + esc((t.polices && t.polices.titre) || 'Calibri') + '"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>' +
      '<a:minorFont><a:latin typeface="' + esc((t.polices && t.polices.corps) || 'Calibri') + '"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>' +
      '<a:fmtScheme name="VSlide"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:schemeClr val="phClr"><a:tint val="50000"/><a:satMod val="300000"/></a:schemeClr></a:gs><a:gs pos="100000"><a:schemeClr val="phClr"><a:shade val="100000"/><a:satMod val="200000"/></a:schemeClr></a:gs></a:gsLst><a:lin ang="16200000" scaled="1"/></a:gradFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>' +
      '<a:lnStyleLst><a:ln w="9525" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln><a:ln w="19050" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln><a:ln w="28575" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln></a:lnStyleLst>' +
      '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
      '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>' +
      '</a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>';
  }

  async function exporterPptx(pres) {
    var JSZip = await chargerJSZip();
    var zip = new JSZip();
    var ctx = { compteurImages: 0, compteurRels: 0, medias: [], relsImages: [] };
    var slidesXml = [];
    for (var i = 0; i < pres.slides.length; i++) {
      ctx.relsImages = [];
      ctx.compteurRels = 0;
      var xml = await construireSlideXml(pres.slides[i], pres, i, ctx);
      slidesXml.push({ xml: xml, rels: ctx.relsImages.slice(), index: i + 1 });
    }
    // [Content_Types].xml
    var types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="jpeg" ContentType="image/jpeg"/>' +
      '<Default Extension="gif" ContentType="image/gif"/><Default Extension="svg" ContentType="image/svg+xml"/><Default Extension="webp" ContentType="image/webp"/>' +
      '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
      '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>' +
      '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>' +
      '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
      '<Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>' +
      '<Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>' +
      '<Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>';
    slidesXml.forEach(function (s) {
      types += '<Override PartName="/ppt/slides/slide' + s.index + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>';
    });
    types += '</Types>';
    zip.file('[Content_Types].xml', types);

    zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
      '</Relationships>');

    var dateIso = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    zip.file('docProps/core.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>' + esc(pres.title || 'Présentation') + '</dc:title><dc:creator>VSlide</dc:creator><cp:lastModifiedBy>VSlide</cp:lastModifiedBy>' +
      '<dcterms:created xsi:type="dcterms:W3CDTF">' + dateIso + '</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">' + dateIso + '</dcterms:modified></cp:coreProperties>');
    zip.file('docProps/app.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
      '<Application>VSlide</Application><PresentationFormat>Écran large</PresentationFormat><Slides>' + pres.slides.length + '</Slides><Company></Company><AppVersion>1.0</AppVersion></Properties>');

    // presentation.xml
    var presRels = '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps" Target="presProps.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps" Target="viewProps.xml"/>' +
      '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles" Target="tableStyles.xml"/>';
    var slideIdsXml = '';
    var firstSlideRid = 5;
    slidesXml.forEach(function (s, idx) {
      var rid = 'rId' + (firstSlideRid + idx);
      slideIdsXml += '<p:sldId id="' + (256 + idx) + '" r:id="' + rid + '"/>';
      presRels += '<Relationship Id="' + rid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide' + s.index + '.xml"/>';
    });
    zip.file('ppt/_rels/presentation.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + presRels + '</Relationships>');
    zip.file('ppt/presentation.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1">' +
      '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
      '<p:sldIdLst>' + slideIdsXml + '</p:sldIdLst>' +
      '<p:sldSz cx="' + emu(pres.width) + '" cy="' + emu(pres.height) + '" type="screen16x9"/>' +
      '<p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle/></p:presentation>');

    zip.file('ppt/presProps.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentationPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>');
    zip.file('ppt/viewProps.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:viewPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:normalViewPr/><p:slideViewPr/><p:notesTextViewPr/><p:gridSpacing cx="72008" cy="72008"/></p:viewPr>');
    zip.file('ppt/tableStyles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>');

    zip.file('ppt/theme/theme1.xml', themeXml(pres));
    zip.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>' +
      '</Relationships>');
    zip.file('ppt/slideMasters/slideMaster1.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>' +
      '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
      '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>' +
      '<p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>');
    zip.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>' +
      '</Relationships>');
    zip.file('ppt/slideLayouts/slideLayout1.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">' +
      '<p:cSld name="Vide"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>' +
      '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>');

    slidesXml.forEach(function (s) {
      zip.file('ppt/slides/slide' + s.index + '.xml', s.xml);
      var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>';
      s.rels.forEach(function (r) {
        rels += '<Relationship Id="' + r.id + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="' + esc(r.cible) + '"' + (r.externe ? ' TargetMode="External"' : '') + '/>';
      });
      rels += '</Relationships>';
      zip.file('ppt/slides/_rels/slide' + s.index + '.xml.rels', rels);
    });
    ctx.medias.forEach(function (m) {
      zip.file('ppt/media/' + m.nom, m.octets, { binary: true });
    });
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  }

  // ── Export ODP ───────────────────────────────────────────────
  function styleTextOdp(e) {
    var st = 'fo:color="' + esc(e.color || '#202124') + '" fo:font-size="' + Math.round(num(e.fontSize, 20) * 0.75) + 'pt" fo:font-family="' + esc(e.fontFamily || 'Roboto') + '"';
    if (e.bold) st += ' fo:font-weight="bold"';
    if (e.italic) st += ' fo:font-style="italic"';
    if (e.underline) st += ' fo:text-decoration="underline"';
    st += ' fo:text-align="' + (e.align === 'center' ? 'center' : (e.align === 'right' ? 'end' : 'start')) + '"';
    return st;
  }
  function texteOdp(html) {
    return R.texteDeHtml(html || '');
  }
  async function exporterOdp(pres) {
    var JSZip = await chargerJSZip();
    var zip = new JSZip();
    var images = [];
    var pages = '';
    var presW = (pres.width / 96) + 'in', presH = (pres.height / 96) + 'in';
    for (var si = 0; si < pres.slides.length; si++) {
      var slide = pres.slides[si];
      var bg = slide.background || M.fondDiapositive(pres);
      var bgColor = bg.type === 'gradient' ? bg.color : (bg.type === 'image' ? (bg.color || '#ffffff') : (bg.color || '#ffffff'));
      var contenu = '<draw:page draw:name="' + esc(pres.title + ' ' + (si + 1)) + '" draw:style-name="dp1" draw:master-page-name="Default">';
      contenu += '<draw:rect svg:x="0in" svg:y="0in" svg:width="' + presW + '" svg:height="' + presH + '" draw:style-name="bg" draw:layer="layout"/>';
      for (var i = 0; i < slide.elements.length; i++) {
        var e = slide.elements[i];
        if (e.hidden) continue;
        var x = (num(e.x) / 96) + 'in', y = (num(e.y) / 96) + 'in', w = (num(e.w) / 96) + 'in', h = (num(e.h) / 96) + 'in';
        if (e.type === 'image' && e.src) {
          var src = String(e.src);
          if (src.indexOf('data:') === 0) {
            var med = await dataUrlVersMedia(src);
            if (med) {
              var nom = 'Pictures/image' + (images.length + 1) + '.' + med.ext;
              images.push({ nom: nom, octets: med.octets });
              contenu += '<draw:frame draw:style-name="gr1" svg:x="' + x + '" svg:y="' + y + '" svg:width="' + w + '" svg:height="' + h + '"><draw:image xlink:href="' + nom + '" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>';
              continue;
            }
          }
        }
        if (e.type === 'line') {
          var x2 = ((num(e.x) + num(e.w)) / 96) + 'in', y2 = ((num(e.y) + num(e.h)) / 96) + 'in';
          contenu += '<draw:line draw:style-name="ln1" svg:x1="' + x + '" svg:y1="' + y + '" svg:x2="' + x2 + '" svg:y2="' + y2 + '"><text:p/></draw:line>';
          continue;
        }
        if (e.type === 'shape' || e.type === 'text' || e.type === 'table' || e.type === 'chart' || e.type === 'diagram' || e.type === 'video' || e.type === 'audio' || e.type === 'camera') {
          var txt = e.type === 'table' ? (e.cells || []).map(function (c) { return texteOdp(c.html); }).filter(Boolean).join(' | ') : (e.type === 'chart' ? (e.data || []).map(function (d) { return d.label + ': ' + d.value; }).join(', ') : (e.type === 'diagram' ? (e.items || []).map(function (d) { return d.label; }).join(' → ') : texteOdp(e.html)));
          if (e.type === 'shape') contenu += '<draw:rect draw:style-name="bg" svg:x="' + x + '" svg:y="' + y + '" svg:width="' + w + '" svg:height="' + h + '"/>';
          if (txt) contenu += '<draw:frame draw:style-name="gr1" svg:x="' + x + '" svg:y="' + y + '" svg:width="' + w + '" svg:height="' + h + '"><draw:text-box><text:p text:style-name="Ptext" ' + styleTextOdp(e) + '>' + esc(txt) + '</text:p></draw:text-box></draw:frame>';
        }
      }
      contenu += '</draw:page>';
      pages += contenu;
      void bgColor;
    }
    zip.file('mimetype', 'application/vnd.oasis.opendocument.presentation', { compression: 'STORE' });
    zip.file('META-INF/manifest.xml', '<?xml version="1.0" encoding="UTF-8"?>' +
      '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">' +
      '<manifest:file-entry manifest:media-type="application/vnd.oasis.opendocument.presentation" manifest:full-path="/"/>' +
      '<manifest:file-entry manifest:media-type="text/xml" manifest:full-path="content.xml"/>' +
      '<manifest:file-entry manifest:media-type="text/xml" manifest:full-path="styles.xml"/>' +
      '<manifest:file-entry manifest:media-type="text/xml" manifest:full-path="meta.xml"/>' +
      images.map(function (im) { return '<manifest:file-entry manifest:media-type="image/png" manifest:full-path="' + im.nom + '"/>'; }).join('') +
      '</manifest:manifest>');
    zip.file('meta.xml', '<?xml version="1.0" encoding="UTF-8"?><office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0"><office:meta><dc:title>' + esc(pres.title) + '</dc:title><meta:generator>VSlide</meta:generator></office:meta></office:document-meta>');
    zip.file('styles.xml', '<?xml version="1.0" encoding="UTF-8"?>' +
      '<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0" office:version="1.2">' +
      '<office:styles/><office:automatic-styles>' +
      '<style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="' + presW + '" fo:page-height="' + presH + '" style:orientation="landscape" style:print-orientation="landscape"/></style:page-layout>' +
      '</office:automatic-styles><office:master-styles><style:master-page style:name="Default" style:page-layout-name="pm1"/></office:master-styles></office:document-styles>');
    zip.file('content.xml', '<?xml version="1.0" encoding="UTF-8"?>' +
      '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0" office:version="1.2">' +
      '<office:automatic-styles><style:style style:name="dp1" style:family="drawing-page"><style:drawing-page-properties presentation:background-visible="true" presentation:background-objects-visible="true"/></style:style>' +
      '<style:style style:name="bg" style:family="graphic"><style:graphic-properties draw:fill="solid" draw:fill-color="#ffffff" draw:stroke="none"/></style:style>' +
      '<style:style style:name="gr1" style:family="graphic"><style:graphic-properties draw:stroke="none" draw:fill="none"/></style:style>' +
      '<style:style style:name="ln1" style:family="graphic"><style:graphic-properties draw:stroke="solid" svg:stroke-color="#202124" svg:stroke-width="0.03in" draw:fill="none"/></style:style>' +
      '<style:style style:name="Ptext" style:family="paragraph"/></office:automatic-styles>' +
      '<office:body><office:presentation>' + pages + '</office:presentation></office:body></office:document-content>');
    images.forEach(function (im) { zip.file(im.nom, im.octets, { binary: true }); });
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }

  function exporterTxt(pres) {
    return pres.slides.map(function (s, i) {
      var morceaux = [];
      s.elements.forEach(function (e) {
        if (e.hidden) return;
        if (e.type === 'table') (e.cells || []).forEach(function (c) { var t = R.texteDeHtml(c.html || '').trim(); if (t) morceaux.push(t); });
        else if (e.type === 'chart') (e.data || []).forEach(function (d) { morceaux.push(d.label + ': ' + d.value); });
        else if (e.type === 'diagram') (e.items || []).forEach(function (d) { morceaux.push(String(d.label || '')); });
        else if (e.html) { var t = R.texteDeHtml(e.html).trim(); if (t) morceaux.push(t); }
      });
      return '--- Diapositive ' + (i + 1) + ' ---\n' + morceaux.join('\n');
    }).join('\n\n');
  }

  window.VSlidePptx = {
    importerPptx: importerPptx,
    exporterPptx: exporterPptx,
    exporterOdp: exporterOdp,
    exporterTxt: exporterTxt
  };
})();
