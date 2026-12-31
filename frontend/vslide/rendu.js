// ════════════════════════════════════════════════════════════════
// VSlide — rendu DOM/SVG des diapositives et éléments
// ════════════════════════════════════════════════════════════════
(function () {
  'use strict';

  var M = window.VSlideModele;
  function esc(s) { return M.echapper(s); }
  function num(v, d) { v = Number(v); return isFinite(v) ? v : (d || 0); }

  function nettoyerHtml(html) {
    if (!html) return '';
    var brut = String(html);
    if (!/[<>&]/.test(brut)) return esc(brut);
    var doc = new DOMParser().parseFromString('<div>' + brut + '</div>', 'text/html');
    var racine = doc.body.firstChild;
    if (!racine) return '';
    var autorises = { B: 1, STRONG: 1, I: 1, EM: 1, U: 1, S: 1, STRIKE: 1, SPAN: 1, BR: 1, DIV: 1, P: 1, UL: 1, OL: 1, LI: 1, A: 1, SUB: 1, SUP: 1, MARK: 1, FONT: 1, H1: 1, H2: 1, H3: 1 };
    var stylesAutorises = { color: 1, 'background-color': 1, 'font-size': 1, 'font-family': 1, 'font-weight': 1, 'font-style': 1, 'text-decoration': 1, 'text-decoration-line': 1, 'vertical-align': 1 };
    function traiter(noeud) {
      if (noeud.nodeType === 3) return esc(noeud.nodeValue || '');
      if (noeud.nodeType !== 1) return '';
      var tag = noeud.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'OBJECT' || tag === 'EMBED') return '';
      var contenu = '';
      for (var i = 0; i < noeud.childNodes.length; i++) contenu += traiter(noeud.childNodes[i]);
      if (!autorises[tag]) return contenu;
      var attrs = '';
      if (tag === 'A') {
        var href = String(noeud.getAttribute('href') || '').trim();
        if (/^(https?:|mailto:|#)/i.test(href)) attrs += ' href="' + esc(href) + '" target="_blank" rel="noopener noreferrer"';
        else return contenu;
      }
      if (tag === 'FONT' && noeud.getAttribute('color')) {
        var c = String(noeud.getAttribute('color')).trim();
        if (/^#[0-9a-f]{3,8}$/i.test(c)) attrs += ' style="color:' + c + '"';
      }
      var st = noeud.getAttribute && noeud.getAttribute('style');
      if (st) {
        var morceaux = [];
        st.split(';').forEach(function (p) {
          var i = p.indexOf(':');
          if (i < 0) return;
          var k = p.slice(0, i).trim().toLowerCase();
          var v = p.slice(i + 1).trim();
          if (!stylesAutorises[k]) return;
          if (/expression|url\s*\(|javascript:/i.test(v)) return;
          morceaux.push(k + ':' + v);
        });
        if (morceaux.length) attrs += ' style="' + esc(morceaux.join(';')) + '"';
      }
      var bas = tag.toLowerCase();
      if (tag === 'BR') return '<br>';
      return '<' + bas + attrs + '>' + contenu + '</' + bas + '>';
    }
    var out = '';
    for (var i = 0; i < racine.childNodes.length; i++) out += traiter(racine.childNodes[i]);
    return out;
  }

  // Retire des déclarations CSS inline (ex. color d'un run PPTX) pour qu'un
  // style appliqué à l'élément ne soit plus masqué par les spans importés.
  function retirerStylesHtml(html, proprietes) {
    if (!html) return html;
    var interdits = {};
    (proprietes || []).forEach(function (p) { interdits[String(p).toLowerCase()] = true; });
    if (!Object.keys(interdits).length) return html;
    var doc = new DOMParser().parseFromString('<div>' + String(html) + '</div>', 'text/html');
    var racine = doc.body.firstChild;
    if (!racine) return html;
    var modifie = false;
    var noeuds = [racine].concat(Array.prototype.slice.call(racine.querySelectorAll('[style], font[color]')));
    noeuds.forEach(function (el) {
      if (!el || el.nodeType !== 1) return;
      var st = el.getAttribute && el.getAttribute('style');
      if (st) {
        var morceaux = [], change = false;
        st.split(';').forEach(function (p) {
          var i = p.indexOf(':');
          if (i < 0) { if (p.trim()) morceaux.push(p.trim()); return; }
          var k = p.slice(0, i).trim().toLowerCase();
          if (interdits[k]) { change = true; return; }
          morceaux.push(p.trim());
        });
        if (change) {
          modifie = true;
          if (morceaux.length) el.setAttribute('style', morceaux.join(';'));
          else el.removeAttribute('style');
        }
      }
      if ((interdits.color || interdits['background-color']) && el.tagName === 'FONT' && el.hasAttribute('color')) {
        el.removeAttribute('color');
        modifie = true;
      }
    });
    return modifie ? racine.innerHTML : html;
  }

  function texteDeHtml(html) {
    var d = document.createElement('div');
    d.innerHTML = nettoyerHtml(html || '');
    d.querySelectorAll('br').forEach(function (br) { br.replaceWith('\n'); });
    // Un saut de ligne entre blocs
    var blocs = d.querySelectorAll('p,div,li,h1,h2,h3');
    var txt = d.textContent || '';
    if (blocs.length > 1) {
      var morceaux = [];
      Array.prototype.forEach.call(d.childNodes, function (n) { morceaux.push(n.textContent || (n.nodeName === 'BR' ? '\n' : '')); });
      txt = morceaux.join('\n');
    }
    return txt.replace(/\u00a0/g, ' ');
  }

  // ── Formes ───────────────────────────────────────────────────
  function cheminForme(forme, adjust) {
    var a = Math.max(0.02, Math.min(0.5, Number(adjust) || 0.2));
    switch (forme) {
      case 'rect': return 'M0 0 H100 V100 H0 Z';
      case 'roundRect': {
        var r = Math.max(2, a * 100);
        return 'M' + r + ' 0 H' + (100 - r) + ' Q100 0 100 ' + r + ' V' + (100 - r) + ' Q100 100 ' + (100 - r) + ' 100 H' + r + ' Q0 100 0 ' + (100 - r) + ' V' + r + ' Q0 0 ' + r + ' 0 Z';
      }
      case 'ellipse': return 'M50 0 A50 50 0 1 1 49.99 0 Z';
      case 'triangle': return 'M50 2 L98 96 L2 96 Z';
      case 'rightTriangle': return 'M4 4 L4 96 L96 96 Z';
      case 'diamond': return 'M50 0 L100 50 L50 100 L0 50 Z';
      case 'pentagon': return 'M50 2 L98 38 L80 96 L20 96 L2 38 Z';
      case 'hexagon': return 'M25 2 H75 L98 50 L75 98 H25 L2 50 Z';
      case 'octagon': return 'M30 2 H70 L98 30 V70 L70 98 H30 L2 70 V30 Z';
      case 'star5': return etoile(5, 50);
      case 'star6': return etoile(6, 50);
      case 'arrowRight': return 'M2 30 H64 V8 L98 50 L64 92 V70 H2 Z';
      case 'arrowLeft': return 'M98 30 H36 V8 L2 50 L36 92 V70 H98 Z';
      case 'arrowUp': return 'M30 98 V36 H8 L50 2 L92 36 H70 V98 Z';
      case 'arrowDown': return 'M30 2 V64 H8 L50 98 L92 64 H70 V2 Z';
      case 'doubleArrow': return 'M2 50 L24 16 V34 H76 V16 L98 50 L76 84 V66 H24 V84 Z';
      case 'callout': return 'M4 4 H96 V72 H54 L34 96 L38 72 H4 Z';
      case 'cloud': return 'M22 78 C6 78 2 58 16 48 C12 28 36 18 48 32 C60 12 90 20 88 42 C102 50 98 78 78 78 Z';
      case 'heart': return 'M50 92 C10 64 2 38 18 22 C30 10 46 18 50 30 C54 18 70 10 82 22 C98 38 90 64 50 92 Z';
      case 'plus': return 'M36 4 H64 V36 H96 V64 H64 V96 H36 V64 H4 V36 H36 Z';
      case 'minus': return 'M4 38 H96 V62 H4 Z';
      case 'chevron': return 'M2 4 L40 4 L98 50 L40 96 L2 96 L60 50 Z';
      case 'parallelogram': return 'M20 4 H98 L80 96 H2 Z';
      case 'trapezoid': return 'M22 4 H78 L98 96 H2 Z';
      case 'can': return 'M8 18 C8 6 92 6 92 18 V82 C92 92 8 92 8 82 Z';
      case 'cube': return 'M20 18 L50 4 L82 18 V78 L50 96 L20 82 Z';
      case 'smiley': return 'M50 2 A48 48 0 1 1 49.9 2 Z';
      case 'flowchart': return 'M20 4 H80 L96 20 V80 L80 96 H20 L4 80 V20 Z';
      case 'bracket': return 'M82 4 C42 4 42 40 20 50 C42 60 42 96 82 96 L82 84 C58 84 58 62 40 50 C58 38 58 16 82 16 Z';
      case 'equation': return 'M4 20 L50 4 L96 20 V80 L50 96 L4 80 Z';
      default: return 'M0 0 H100 V100 H0 Z';
    }
  }

  function etoile(branches, rayonInt) {
    var pts = [];
    for (var i = 0; i < branches * 2; i++) {
      var r = i % 2 === 0 ? 48 : (rayonInt || 50) * 0.46;
      var ang = (Math.PI / branches) * i - Math.PI / 2;
      pts.push((50 + Math.cos(ang) * r).toFixed(2) + ' ' + (52 + Math.sin(ang) * r).toFixed(2));
    }
    return 'M' + pts.join(' L') + ' Z';
  }

  function styleFond(bg, pres) {
    if (!bg) return '#ffffff';
    if (bg.type === 'image' && bg.image) {
      return { backgroundImage: 'url("' + String(bg.image).replace(/"/g, '%22') + '")', backgroundSize: bg.fit === 'contain' ? 'contain' : (bg.fit === 'repeat' ? 'auto' : 'cover'), backgroundPosition: 'center', backgroundRepeat: bg.fit === 'repeat' ? 'repeat' : 'no-repeat', opacity: num(bg.opacity, 1) };
    }
    if (bg.type === 'gradient') {
      var a = num(bg.angle, 135);
      return 'linear-gradient(' + a + 'deg, ' + (bg.color || '#ffffff') + ', ' + (bg.color2 || '#dbe4ff') + ')';
    }
    if (bg.type === 'none') return 'transparent';
    return bg.color || '#ffffff';
  }

  function appliquerFond(el, slide, pres) {
    var bg = slide.background || M.fondDiapositive(pres);
    if (bg.type === 'image' && bg.image) {
      el.style.backgroundImage = 'url("' + bg.image.replace(/"/g, '%22') + '")';
      el.style.backgroundSize = bg.fit === 'contain' ? 'contain' : (bg.fit === 'repeat' ? 'auto' : 'cover');
      el.style.backgroundPosition = 'center';
      el.style.backgroundRepeat = bg.fit === 'repeat' ? 'repeat' : 'no-repeat';
      el.style.backgroundColor = bg.color || 'transparent';
      el.style.opacity = '';
    } else {
      el.style.background = styleFond(bg, pres);
    }
  }

  // ── Graphiques ───────────────────────────────────────────────
  function svgGraphique(e) {
    var w = Math.max(80, num(e.w, 520)), h = Math.max(60, num(e.h, 320));
    var data = Array.isArray(e.data) ? e.data.filter(function (d) { return d && d.label != null; }) : [];
    var palette = e.palette && e.palette.length ? e.palette : ['#4285f4', '#ea4335', '#fbbc04', '#34a853', '#673ab7', '#00acc1'];
    var maxV = 0;
    data.forEach(function (d) { maxV = Math.max(maxV, Math.abs(Number(d.value) || 0)); });
    if (maxV <= 0) maxV = 1;
    var out = '<svg class="svg-graphique" viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet">';
    out += '<rect x="0" y="0" width="' + w + '" height="' + h + '" fill="' + esc((e.fill && e.fill.color) || '#ffffff') + '"/>';
    var titreH = e.title ? 34 : 8;
    if (e.title) out += '<text x="' + (w / 2) + '" y="24" text-anchor="middle" font-family="Roboto, Arial, sans-serif" font-size="16" font-weight="700" fill="#202124">' + esc(e.title) + '</text>';
    if (!data.length) {
      out += '<text x="' + (w / 2) + '" y="' + (h / 2) + '" text-anchor="middle" font-size="14" fill="#888">Aucune donnée</text></svg>';
      return out;
    }
    var kind = e.chartKind || 'column';
    if (kind === 'pie') {
      var total = data.reduce(function (s, d) { return s + Math.max(0, Number(d.value) || 0); }, 0) || 1;
      var cx = w * 0.38, cy = h / 2 + titreH / 3, r = Math.min(w * 0.3, (h - titreH) * 0.4);
      var angle = -Math.PI / 2;
      data.forEach(function (d, i) {
        var part = Math.max(0, Number(d.value) || 0) / total;
        var a2 = angle + part * Math.PI * 2;
        var x1 = cx + Math.cos(angle) * r, y1 = cy + Math.sin(angle) * r;
        var x2 = cx + Math.cos(a2) * r, y2 = cy + Math.sin(a2) * r;
        var large = part > 0.5 ? 1 : 0;
        var dpath = part >= 0.9999
          ? 'M' + cx + ' ' + (cy - r) + ' A' + r + ' ' + r + ' 0 1 1 ' + (cx - 0.01) + ' ' + (cy - r) + ' Z'
          : 'M' + cx + ' ' + cy + ' L' + x1.toFixed(2) + ' ' + y1.toFixed(2) + ' A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + x2.toFixed(2) + ' ' + y2.toFixed(2) + ' Z';
        out += '<path d="' + dpath + '" fill="' + palette[i % palette.length] + '" stroke="#ffffff" stroke-width="2"/>';
        if (part > 0.04) {
          var am = (angle + a2) / 2;
          out += '<text x="' + (cx + Math.cos(am) * r * 0.62).toFixed(1) + '" y="' + (cy + Math.sin(am) * r * 0.62 + 4).toFixed(1) + '" text-anchor="middle" font-size="12" font-weight="700" fill="#ffffff">' + Math.round(part * 100) + '%</text>';
        }
        angle = a2;
      });
      if (e.showLegend !== false) {
        var lx = w * 0.72, ly = Math.max(54, cy - data.length * 11);
        data.forEach(function (d, i) {
          out += '<rect x="' + lx + '" y="' + (ly + i * 22 - 10) + '" width="12" height="12" rx="2" fill="' + palette[i % palette.length] + '"/>';
          out += '<text x="' + (lx + 18) + '" y="' + (ly + i * 22) + '" font-size="12" fill="#333">' + esc(String(d.label).slice(0, 22)) + '</text>';
        });
      }
      out += '</svg>';
      return out;
    }
    var gauche = 46, droite = 18, haut = titreH + 10, bas = 34;
    var zoneW = Math.max(20, w - gauche - droite), zoneH = Math.max(20, h - haut - bas);
    if (e.showGrid !== false) {
      for (var g = 0; g <= 4; g++) {
        var gy = haut + zoneH - (zoneH * g / 4);
        out += '<line x1="' + gauche + '" y1="' + gy.toFixed(1) + '" x2="' + (w - droite) + '" y2="' + gy.toFixed(1) + '" stroke="#e5e8ee" stroke-width="1"/>';
        out += '<text x="' + (gauche - 6) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#777">' + Math.round(maxV * g / 4) + '</text>';
      }
    }
    if (kind === 'bar') {
      var bh = zoneH / data.length;
      data.forEach(function (d, i) {
        var v = Math.max(0, Number(d.value) || 0);
        var bw = zoneW * (v / maxV);
        var y = haut + i * bh + bh * 0.16;
        out += '<rect x="' + gauche + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (bh * 0.68).toFixed(1) + '" rx="3" fill="' + palette[i % palette.length] + '"/>';
        out += '<text x="' + (gauche - 6) + '" y="' + (y + bh * 0.34 + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="#333">' + esc(String(d.label).slice(0, 12)) + '</text>';
        if (e.showValues !== false) out += '<text x="' + (gauche + bw + 5).toFixed(1) + '" y="' + (y + bh * 0.34 + 4).toFixed(1) + '" font-size="11" fill="#444">' + esc(String(d.value)) + '</text>';
      });
    } else if (kind === 'line') {
      var pts = [], ptsBas = [];
      data.forEach(function (d, i) {
        var x = gauche + (data.length === 1 ? zoneW / 2 : zoneW * i / (data.length - 1));
        var y = haut + zoneH - zoneH * (Math.max(0, Number(d.value) || 0) / maxV);
        pts.push(x.toFixed(1) + ',' + y.toFixed(1));
        ptsBas.push(x.toFixed(1));
        out += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="4" fill="' + palette[0] + '"/>';
        if (e.showValues !== false) out += '<text x="' + x.toFixed(1) + '" y="' + (y - 8).toFixed(1) + '" text-anchor="middle" font-size="11" fill="#333">' + esc(String(d.value)) + '</text>';
        out += '<text x="' + x.toFixed(1) + '" y="' + (h - 10) + '" text-anchor="middle" font-size="11" fill="#444">' + esc(String(d.label).slice(0, 14)) + '</text>';
      });
      out += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + palette[0] + '" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>';
      if (pts.length > 1) {
        var area = 'M' + pts[0].split(',')[0] + ' ' + (haut + zoneH) + ' L' + pts.join(' L') + ' L' + pts[pts.length - 1].split(',')[0] + ' ' + (haut + zoneH) + ' Z';
        out += '<path d="' + area + '" fill="' + palette[0] + '" opacity="0.10"/>';
      }
    } else {
      var bw2 = zoneW / data.length;
      data.forEach(function (d, i) {
        var v = Math.max(0, Number(d.value) || 0);
        var hb = zoneH * (v / maxV);
        var x = gauche + i * bw2 + bw2 * 0.16;
        var y = haut + zoneH - hb;
        out += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + (bw2 * 0.68).toFixed(1) + '" height="' + hb.toFixed(1) + '" rx="3" fill="' + palette[i % palette.length] + '"/>';
        if (e.showValues !== false) out += '<text x="' + (x + bw2 * 0.34).toFixed(1) + '" y="' + (y - 5).toFixed(1) + '" text-anchor="middle" font-size="11" fill="#333">' + esc(String(d.value)) + '</text>';
        out += '<text x="' + (x + bw2 * 0.34).toFixed(1) + '" y="' + (h - 10) + '" text-anchor="middle" font-size="11" fill="#444">' + esc(String(d.label).slice(0, 14)) + '</text>';
      });
    }
    out += '</svg>';
    return out;
  }

  // ── Diagrammes ───────────────────────────────────────────────
  function svgDiagramme(e) {
    var w = Math.max(120, num(e.w, 680)), h = Math.max(90, num(e.h, 340));
    var items = Array.isArray(e.items) && e.items.length ? e.items : [{ label: 'Élément' }];
    var col = e.textColor || '#ffffff';
    var out = '<svg class="svg-diagramme" viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet">';
    var titreH = e.title ? 30 : 0;
    if (e.title) out += '<text x="' + (w / 2) + '" y="20" text-anchor="middle" font-size="16" font-weight="700" fill="#202124" font-family="Roboto, Arial, sans-serif">' + esc(e.title) + '</text>';
    var H = h - titreH;
    function boite(x, y, bw, bh, item, i, radius) {
      var fill = item.color || ['#4285f4', '#ea4335', '#fbbc04', '#34a853', '#673ab7', '#00acc1'][i % 6];
      var s = '<rect x="' + x.toFixed(1) + '" y="' + (y + titreH).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="' + (radius == null ? 8 : radius) + '" fill="' + esc(fill) + '"/>';
      var label = String(item.label || '');
      var fs = Math.max(10, Math.min(16, bw / Math.max(6, label.length) * 1.4));
      s += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (y + titreH + bh / 2 + (item.description ? -4 : 4)).toFixed(1) + '" text-anchor="middle" font-size="' + fs.toFixed(1) + '" font-weight="600" fill="' + esc(col) + '" font-family="Roboto, Arial, sans-serif">' + esc(label) + '</text>';
      if (item.description) s += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (y + titreH + bh / 2 + 14).toFixed(1) + '" text-anchor="middle" font-size="11" fill="' + esc(col) + '" opacity="0.9" font-family="Roboto, Arial, sans-serif">' + esc(String(item.description).slice(0, 28)) + '</text>';
      return s;
    }
    var kind = e.diagramKind || 'process';
    if (kind === 'grid') {
      var cols = Math.ceil(Math.sqrt(items.length));
      var rows = Math.ceil(items.length / cols);
      var gx = 14, gy = 12;
      var cw = (w - gx * (cols + 1)) / cols, ch = (H - gy * (rows + 1)) / rows;
      items.forEach(function (it, i) {
        var r = Math.floor(i / cols), c = i % cols;
        out += boite(gx + c * (cw + gx), gy + r * (ch + gy), cw, ch, it, i, 8);
      });
    } else if (kind === 'hierarchy') {
      var n1 = items.length;
      var racine = items[0];
      var bwR = Math.min(200, w * 0.32), bhR = Math.min(64, H * 0.24);
      var xR = (w - bwR) / 2, yR = 14 + titreH;
      out += boite(xR, yR - titreH, bwR, bhR, racine, 0, 8);
      var enfants = items.slice(1);
      if (enfants.length) {
        var n = enfants.length;
        var bwE = Math.min(150, (w - 24 - 12 * (n - 1)) / n), bhE = Math.min(56, H * 0.22);
        var totalW = n * bwE + (n - 1) * 12;
        var x0 = (w - totalW) / 2;
        var yE = Math.max(yR + bhR + 46, H * 0.42) + titreH;
        out += '<line x1="' + (xR + bwR / 2) + '" y1="' + (yR + bhR) + '" x2="' + (xR + bwR / 2) + '" y2="' + ((yR + bhR + yE - titreH) / 2 + titreH) + '" stroke="#9aa4b5" stroke-width="2"/>';
        out += '<line x1="' + (x0 + bwE / 2) + '" y1="' + ((yR + bhR + yE - titreH) / 2 + titreH) + '" x2="' + (x0 + totalW - bwE / 2) + '" y2="' + ((yR + bhR + yE - titreH) / 2 + titreH) + '" stroke="#9aa4b5" stroke-width="2"/>';
        enfants.forEach(function (it, i) {
          var x = x0 + i * (bwE + 12);
          out += '<line x1="' + (x + bwE / 2) + '" y1="' + ((yR + bhR + yE - titreH) / 2 + titreH) + '" x2="' + (x + bwE / 2) + '" y2="' + (yE - titreH) + '" stroke="#9aa4b5" stroke-width="2"/>';
          out += boite(x, yE - titreH, bwE, bhE, it, i + 1, 8);
        });
      }
    } else if (kind === 'timeline') {
      var yL = titreH + H * 0.5;
      out += '<line x1="20" y1="' + yL + '" x2="' + (w - 20) + '" y2="' + yL + '" stroke="#7b8798" stroke-width="4" stroke-linecap="round"/>';
      var step = items.length > 1 ? (w - 80) / (items.length - 1) : 0;
      items.forEach(function (it, i) {
        var x = items.length === 1 ? w / 2 : 40 + i * step;
        var color = it.color || ['#4285f4', '#ea4335', '#fbbc04', '#34a853', '#673ab7', '#00acc1'][i % 6];
        out += '<circle cx="' + x.toFixed(1) + '" cy="' + yL + '" r="12" fill="' + color + '" stroke="#fff" stroke-width="3"/>';
        var haut = i % 2 === 0;
        var bw = Math.min(150, w / items.length - 10);
        var bx = Math.max(6, Math.min(w - bw - 6, x - bw / 2));
        var by = haut ? yL - 92 : yL + 28;
        var bySvg = by;
        out += '<line x1="' + x + '" y1="' + yL + '" x2="' + x + '" y2="' + (haut ? bySvg + 48 : bySvg) + '" stroke="' + color + '" stroke-width="2"/>';
        out += boite(bx, bySvg - titreH, bw, 48, it, i, 8);
      });
    } else if (kind === 'cycle') {
      var nC = items.length;
      var cx = w / 2, cy = titreH + H / 2, rad = Math.min(w, H) * 0.32;
      var bwC = Math.min(150, w / 3), bhC = Math.min(56, H / 3.4);
      out += '<circle cx="' + cx + '" cy="' + cy + '" r="' + rad + '" fill="none" stroke="#c7d0dd" stroke-width="3" stroke-dasharray="6 6"/>';
      items.forEach(function (it, i) {
        var ang = -Math.PI / 2 + i * Math.PI * 2 / nC;
        var x = cx + Math.cos(ang) * rad - bwC / 2;
        var y = cy + Math.sin(ang) * rad - bhC / 2;
        out += boite(x, y - titreH, bwC, bhC, it, i, 10);
      });
      out += '<text x="' + cx + '" y="' + (cy + 5) + '" text-anchor="middle" font-size="14" font-weight="600" fill="#6b7280">Cycle</text>';
    } else if (kind === 'relation') {
      var nR = items.length;
      var cR = Math.min(w, H) * 0.12;
      var cxR = w / 2, cyR = titreH + H / 2;
      out += '<circle cx="' + cxR + '" cy="' + cyR + '" r="' + cR + '" fill="#eef3ff" stroke="#9aa4b5" stroke-width="2"/>';
      out += '<text x="' + cxR + '" y="' + (cyR + 4) + '" text-anchor="middle" font-size="12" font-weight="600" fill="#46536b">Sujet</text>';
      var radR = Math.min(w, H) * 0.33;
      var bwR2 = Math.min(140, w / 3.2), bhR2 = Math.min(52, H / 3.6);
      items.forEach(function (it, i) {
        var ang = -Math.PI / 2 + i * Math.PI * 2 / nR;
        var px = cxR + Math.cos(ang) * radR, py = cyR + Math.sin(ang) * radR;
        var bx = Math.max(4, Math.min(w - bwR2 - 4, px - bwR2 / 2));
        var by = Math.max(titreH + 2, Math.min(h - bhR2 - 2, py - bhR2 / 2));
        out += '<line x1="' + cxR + '" y1="' + cyR + '" x2="' + (bx + bwR2 / 2) + '" y2="' + (by + bhR2 / 2) + '" stroke="#9aa4b5" stroke-width="2"/>';
        out += boite(bx, by - titreH, bwR2, bhR2, it, i, 8);
      });
    } else {
      // process
      var nP = items.length;
      var gap = 16;
      var bwP = (w - 24 - gap * (nP - 1)) / nP;
      var bhP = Math.min(90, H * 0.42);
      var yP = titreH + (H - bhP) / 2;
      items.forEach(function (it, i) {
        var x = 12 + i * (bwP + gap);
        out += boite(x, yP - titreH, bwP, bhP, it, i, 10);
        if (i < nP - 1) {
          var ax = x + bwP + 3, ay = yP + bhP / 2;
          out += '<path d="M' + ax + ' ' + (ay - 6) + ' L' + (ax + 9) + ' ' + ay + ' L' + ax + ' ' + (ay + 6) + ' Z" fill="#8a94a6"/>';
        }
      });
    }
    out += '</svg>';
    return out;
  }

  // ── Éléments DOM ─────────────────────────────────────────────
  function styleTexte(e) {
    var st = {
      fontFamily: M.policeCss(e.fontFamily || 'Roboto'),
      fontSize: num(e.fontSize, 20) + 'px',
      color: e.color || '#202124',
      fontWeight: e.bold ? '700' : '400',
      fontStyle: e.italic ? 'italic' : 'normal',
      textDecoration: (e.underline ? 'underline ' : '') + (e.strike ? 'line-through' : '') || 'none',
      textAlign: e.align || 'left',
      lineHeight: String(num(e.lineHeight, 1.25)),
      direction: e.direction || 'ltr',
      padding: num(e.padding, 6) + 'px',
      whiteSpace: 'pre-wrap',
      wordBreak: 'break-word',
      overflow: 'hidden'
    };
    if (e.letterSpacing) st.letterSpacing = e.letterSpacing + 'px';
    if (e.highlight && e.highlight !== 'transparent') st.backgroundColor = e.highlight;
    if (e.superscript) { st.verticalAlign = 'super'; st.fontSize = (num(e.fontSize, 20) * 0.7) + 'px'; }
    if (e.subscript) { st.verticalAlign = 'sub'; st.fontSize = (num(e.fontSize, 20) * 0.7) + 'px'; }
    if (e.columns && e.columns > 1) { st.columnCount = String(e.columns); st.columnGap = '16px'; }
    return st;
  }

  function appliquerStyle(el, st) { Object.keys(st).forEach(function (k) { el.style[k] = st[k]; }); }

  function rendreElement(e, slide, pres, opts) {
    opts = opts || {};
    var div = document.createElement('div');
    div.className = 'el el-' + e.type + (e.placeholder ? ' placeholder' : '');
    div.dataset.id = e.id;
    div.style.left = num(e.x) + 'px';
    div.style.top = num(e.y) + 'px';
    div.style.width = num(e.w) + 'px';
    div.style.height = num(e.h) + 'px';
    var _tf = [];
    if (e.flipH && e.type !== 'line' && e.type !== 'connector') _tf.push('scaleX(-1)');
    if (e.flipV && e.type !== 'line' && e.type !== 'connector') _tf.push('scaleY(-1)');
    if (e.rotation) _tf.push('rotate(' + num(e.rotation) + 'deg)');
    if (_tf.length) div.style.transform = _tf.join(' ');
    if (e.opacity != null && e.opacity < 1) div.style.opacity = String(e.opacity);
    if (e.locked) div.classList.add('verrouille');
    if (e.hidden) div.classList.add('masque');
    if (e.groupId) div.dataset.group = e.groupId;
    if (e.link) div.dataset.lien = '1';
    if (e.fill && e.fill.opacity != null && e.fill.opacity < 1 && e.type !== 'text') div.style.opacity = String(num(e.opacity, 1) * num(e.fill.opacity, 1));
    if (e.shadow && e.shadow.on) {
      div.style.filter = 'drop-shadow(' + num(e.shadow.offsetX, 0) + 'px ' + num(e.shadow.offsetY, 2) + 'px ' + num(e.shadow.blur, 8) + 'px rgba(0,0,0,' + num(e.shadow.opacity, 0.3) + '))';
    }
    var edition = opts.mode === 'edition';
    var presentation = opts.mode === 'presentation';

    if (e.type === 'text') {
      appliquerStyle(div, styleTexte(e));
      div.style.display = 'flex';
      div.style.flexDirection = 'column';
      div.style.justifyContent = e.valign === 'middle' ? 'center' : (e.valign === 'bottom' ? 'flex-end' : 'flex-start');
      div.style.lineHeight = '';
      div.style.padding = '0';
      var inner = document.createElement('div');
      inner.className = 'texte-interieur';
      appliquerStyle(inner, styleTexte(e));
      inner.style.width = '100%';
      inner.style.flex = e.valign === 'middle' || e.valign === 'bottom' ? '0 0 auto' : '1 1 auto';
      if (opts.editingId === e.id) {
        inner.contentEditable = 'true';
        inner.classList.add('en-edition');
      } else if (edition) {
        inner.contentEditable = 'false';
      }
      var htmlNettoye = nettoyerHtml(e.html || '');
      if (!htmlNettoye) {
        if (e.placeholder && opts.editingId !== e.id) inner.innerHTML = '<span class="indice-placeholder">Cliquez pour ajouter du texte</span>';
        else inner.innerHTML = '<br>';
      } else {
        inner.innerHTML = htmlNettoye;
      }
      if (e.wordArt) appliquerWordArt(inner, e.wordArt);
      div.appendChild(inner);
    } else if (e.type === 'shape') {
      var svgNS = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', '0 0 100 100');
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.setAttribute('class', 'forme-svg');
      var gradId = 'grad-' + e.id.replace(/[^a-z0-9]/gi, '');
      var defs = document.createElementNS(svgNS, 'defs');
      if (e.fill && e.fill.type === 'gradient') {
        var lg = document.createElementNS(svgNS, 'linearGradient');
        lg.setAttribute('id', gradId);
        var ang = (num(e.fill.angle, 90) - 90) * Math.PI / 180;
        lg.setAttribute('x1', String(50 - Math.cos(ang) * 50) + '%');
        lg.setAttribute('y1', String(50 - Math.sin(ang) * 50) + '%');
        lg.setAttribute('x2', String(50 + Math.cos(ang) * 50) + '%');
        lg.setAttribute('y2', String(50 + Math.sin(ang) * 50) + '%');
        [e.fill.color || '#fff', e.fill.color2 || '#dbe4ff'].forEach(function (c, i) {
          var stop = document.createElementNS(svgNS, 'stop');
          stop.setAttribute('offset', i ? '100%' : '0%');
          stop.setAttribute('stop-color', c);
          lg.appendChild(stop);
        });
        defs.appendChild(lg);
        svg.appendChild(defs);
      }
      var path = document.createElementNS(svgNS, 'path');
      path.setAttribute('d', cheminForme(e.shape, e.adjust));
      path.setAttribute('vector-effect', 'non-scaling-stroke');
      if (e.fill && e.fill.type === 'gradient') path.setAttribute('fill', 'url(#' + gradId + ')');
      else if (e.fill && e.fill.type === 'solid') path.setAttribute('fill', e.fill.color || '#dbe4ff');
      else path.setAttribute('fill', e.shape === 'smiley' ? 'none' : 'transparent');
      if (e.shape === 'smiley') {
        path.setAttribute('fill', e.fill && e.fill.color ? e.fill.color : '#fbbc04');
      }
      if (e.stroke && num(e.stroke.width) > 0) {
        path.setAttribute('stroke', e.stroke.color || '#202124');
        path.setAttribute('stroke-width', String(num(e.stroke.width, 1)));
        if (e.stroke.style === 'dash') path.setAttribute('stroke-dasharray', '8 5');
        else if (e.stroke.style === 'dot') path.setAttribute('stroke-dasharray', '2 5');
        path.setAttribute('stroke-linejoin', 'round');
      } else path.setAttribute('stroke', 'none');
      svg.appendChild(path);
      if (e.shape === 'smiley') {
        var yeux = document.createElementNS(svgNS, 'g');
        yeux.setAttribute('fill', '#202124');
        [34, 66].forEach(function (cx) { var c = document.createElementNS(svgNS, 'circle'); c.setAttribute('cx', cx); c.setAttribute('cy', 38); c.setAttribute('r', 5); yeux.appendChild(c); });
        var bouche = document.createElementNS(svgNS, 'path');
        bouche.setAttribute('d', 'M28 58 Q50 82 72 58'); bouche.setAttribute('stroke', '#202124'); bouche.setAttribute('stroke-width', '4'); bouche.setAttribute('fill', 'none'); bouche.setAttribute('stroke-linecap', 'round');
        yeux.appendChild(bouche); svg.appendChild(yeux);
      }
      if (e.shape === 'equation') {
        var eq = document.createElementNS(svgNS, 'text');
        eq.setAttribute('x', '50'); eq.setAttribute('y', '62'); eq.setAttribute('text-anchor', 'middle'); eq.setAttribute('font-size', '48'); eq.setAttribute('fill', e.color || '#202124');
        eq.textContent = '∑'; svg.appendChild(eq);
      }
      div.appendChild(svg);
      if (e.html || opts.editingId === e.id) {
        var boiteTxt = document.createElement('div');
        boiteTxt.className = 'texte-forme texte-interieur';
        appliquerStyle(boiteTxt, styleTexte(e));
        boiteTxt.style.position = 'absolute';
        boiteTxt.style.inset = '0';
        boiteTxt.style.display = 'flex';
        boiteTxt.style.flexDirection = 'column';
        boiteTxt.style.justifyContent = e.valign === 'top' ? 'flex-start' : (e.valign === 'bottom' ? 'flex-end' : 'center');
        boiteTxt.style.background = 'transparent';
        if (opts.editingId === e.id) { boiteTxt.contentEditable = 'true'; boiteTxt.classList.add('en-edition'); }
        var htmlForme = nettoyerHtml(e.html || '');
        boiteTxt.innerHTML = htmlForme || '<br>';
        div.appendChild(boiteTxt);
      }
    } else if (e.type === 'line') {
      var svgL = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svgL.setAttribute('class', 'ligne-svg');
      svgL.setAttribute('width', '100%'); svgL.setAttribute('height', '100%');
      svgL.setAttribute('viewBox', '0 0 ' + Math.max(1, num(e.w, 1)) + ' ' + Math.max(1, num(e.h, 1)));
      svgL.setAttribute('preserveAspectRatio', 'none');
      div.style.overflow = 'visible';
      var sw = Math.max(1, num(e.stroke && e.stroke.width, 2));
      var couleur = (e.stroke && e.stroke.color) || '#202124';
      var dash = e.stroke && e.stroke.style === 'dash' ? '8 5' : (e.stroke && e.stroke.style === 'dot' ? '2 5' : '');
      var wL = Math.max(1, num(e.w, 1)), hL = Math.max(1, num(e.h, 1));
      var dL = '';
      if (e.lineType === 'freehand' && Array.isArray(e.points) && e.points.length) {
        dL = 'M' + e.points.map(function (p) { return (num(p.x) - num(e.x)) + ' ' + (num(p.y) - num(e.y)); }).join(' L');
      } else if (e.lineType === 'elbow') {
        dL = 'M0 0 L' + (wL / 2) + ' 0 L' + (wL / 2) + ' ' + hL + ' L' + wL + ' ' + hL;
      } else if (e.lineType === 'curved') {
        dL = 'M0 0 Q' + (wL / 2) + ' 0 ' + (wL / 2) + ' ' + (hL / 2) + ' T' + wL + ' ' + hL;
      } else if (e.lineType === 'curve') {
        dL = 'M0 ' + hL + ' C' + (wL * 0.35) + ' 0 ' + (wL * 0.65) + ' 0 ' + wL + ' ' + hL;
      } else {
        var x1 = e.flipH ? wL : 0, y1 = e.flipV ? hL : 0, x2 = e.flipH ? 0 : wL, y2 = e.flipV ? 0 : hL;
        dL = 'M' + x1 + ' ' + y1 + ' L' + x2 + ' ' + y2;
      }
      var pL = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      pL.setAttribute('d', dL); pL.setAttribute('fill', 'none'); pL.setAttribute('stroke', couleur);
      pL.setAttribute('stroke-width', String(sw)); pL.setAttribute('stroke-linecap', 'round'); pL.setAttribute('stroke-linejoin', 'round');
      if (dash) pL.setAttribute('stroke-dasharray', dash);
      if (e.stroke && e.stroke.endArrow) pL.setAttribute('marker-end', 'url(#arrow-' + e.id.replace(/[^a-z0-9]/gi, '') + ')');
      if (e.stroke && e.stroke.startArrow) pL.setAttribute('marker-start', 'url(#arrowD-' + e.id.replace(/[^a-z0-9]/gi, '') + ')');
      var defsL = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
      function marqueur(id, debut) {
        var m = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
        m.setAttribute('id', id); m.setAttribute('viewBox', '0 0 10 10'); m.setAttribute('refX', debut ? '1' : '9'); m.setAttribute('refY', '5');
        m.setAttribute('markerWidth', '6'); m.setAttribute('markerHeight', '6'); m.setAttribute('orient', 'auto-start-reverse');
        var mp = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        mp.setAttribute('d', debut ? 'M9 1 L1 5 L9 9' : 'M1 1 L9 5 L1 9');
        mp.setAttribute('fill', 'none'); mp.setAttribute('stroke', couleur); mp.setAttribute('stroke-width', '2');
        m.appendChild(mp); defsL.appendChild(m); return m;
      }
      if (e.stroke && e.stroke.endArrow) marqueur('arrow-' + e.id.replace(/[^a-z0-9]/gi, ''), false);
      if (e.stroke && e.stroke.startArrow) marqueur('arrowD-' + e.id.replace(/[^a-z0-9]/gi, ''), true);
      svgL.appendChild(defsL); svgL.appendChild(pL);
      div.appendChild(svgL);
    } else if (e.type === 'image') {
      var cadre = document.createElement('div');
      cadre.className = 'image-cadre';
      cadre.style.width = '100%'; cadre.style.height = '100%';
      cadre.style.overflow = 'hidden';
      cadre.style.position = 'relative';
      if (e.mask === 'circle' || e.mask === 'ellipse') cadre.style.borderRadius = '50%';
      else if (e.mask === 'roundRect') cadre.style.borderRadius = '12%';
      else if (e.mask === 'triangle') cadre.style.clipPath = 'polygon(50% 0,100% 100%,0 100%)';
      else if (e.mask === 'diamond') cadre.style.clipPath = 'polygon(50% 0,100% 50%,50% 100%,0 50%)';
      else if (e.mask === 'hexagon') cadre.style.clipPath = 'polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%)';
      else if (e.mask === 'star') cadre.style.clipPath = 'polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%)';
      else if (e.mask === 'parallelogram') cadre.style.clipPath = 'polygon(20% 0,100% 0,80% 100%,0 100%)';
      else if (e.mask === 'chevron') cadre.style.clipPath = 'polygon(0 0,75% 0,100% 50%,75% 100%,0 100%,25% 50%)';
      if (num(e.borderWidth) > 0) { cadre.style.outline = num(e.borderWidth) + 'px solid ' + (e.borderColor || '#fff'); cadre.style.outlineOffset = '-' + num(e.borderWidth) + 'px'; }
      if (e.reflection) {
        cadre.style.webkitBoxReflect = 'below 4px linear-gradient(transparent 55%, rgba(0,0,0,.25))';
      }
      if (e.src) {
        var img = document.createElement('img');
        img.src = e.src;
        img.alt = e.alt || '';
        img.draggable = false;
        var crop = e.crop || { top: 0, right: 0, bottom: 0, left: 0 };
        var cl = num(crop.left) / 100, cr = num(crop.right) / 100, ct = num(crop.top) / 100, cb = num(crop.bottom) / 100;
        var resteW = Math.max(0.05, 1 - cl - cr), resteH = Math.max(0.05, 1 - ct - cb);
        img.style.position = 'absolute';
        img.style.width = (100 / resteW) + '%';
        img.style.height = (100 / resteH) + '%';
        img.style.left = (-cl / resteW * 100) + '%';
        img.style.top = (-ct / resteH * 100) + '%';
        img.style.maxWidth = 'none';
        img.style.objectFit = 'fill';
        var filtres = [];
        if (num(e.brightness, 100) !== 100) filtres.push('brightness(' + num(e.brightness, 100) + '%)');
        if (num(e.contrast, 100) !== 100) filtres.push('contrast(' + num(e.contrast, 100) + '%)');
        if (num(e.saturation, 100) !== 100) filtres.push('saturate(' + num(e.saturation, 100) + '%)');
        if (num(e.grayscale) > 0) filtres.push('grayscale(' + num(e.grayscale) + '%)');
        if (num(e.sepia) > 0) filtres.push('sepia(' + num(e.sepia) + '%)');
        if (num(e.hue) !== 0) filtres.push('hue-rotate(' + num(e.hue) + 'deg)');
        img.style.filter = filtres.join(' ') || 'none';
        if (num(e.transparency) > 0) img.style.opacity = String(1 - num(e.transparency) / 100);
        img.style.pointerEvents = 'none';
        cadre.appendChild(img);
        if (e.recolor && e.recolor !== 'none') {
          var teint = document.createElement('div');
          teint.style.position = 'absolute'; teint.style.inset = '0';
          teint.style.mixBlendMode = 'color'; teint.style.background = e.recolor;
          teint.style.pointerEvents = 'none';
          cadre.appendChild(teint);
        }
      } else {
        var ph = document.createElement('div');
        ph.className = 'image-placeholder';
        ph.innerHTML = '<svg viewBox="0 0 24 24" width="42" height="42" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg><span>' + esc(e.alt || 'Image') + '</span>';
        cadre.appendChild(ph);
      }
      if (e.alt) div.title = e.alt;
      div.appendChild(cadre);
    } else if (e.type === 'table') {
      var tab = construireTable(e, opts);
      div.appendChild(tab);
    } else if (e.type === 'chart') {
      div.innerHTML = svgGraphique(e);
    } else if (e.type === 'diagram') {
      div.innerHTML = svgDiagramme(e);
    } else if (e.type === 'video') {
      div.appendChild(rendreVideo(e, opts));
    } else if (e.type === 'audio') {
      div.appendChild(rendreAudio(e, opts));
    } else if (e.type === 'camera') {
      var cam = document.createElement('div');
      cam.className = 'camera-apercu';
      if (presentation && window.VSlideApp && window.VSlideApp.obtenirFluxCamera) {
        var flux = window.VSlideApp.obtenirFluxCamera();
        if (flux) {
          var vcam = document.createElement('video');
          vcam.autoplay = true; vcam.muted = true; vcam.playsInline = true; vcam.srcObject = flux;
          if (e.mirrored) vcam.style.transform = 'scaleX(-1)';
          vcam.style.width = '100%'; vcam.style.height = '100%'; vcam.style.objectFit = 'cover';
          cam.appendChild(vcam);
        } else cam.textContent = 'Caméra du présentateur';
      } else cam.innerHTML = '<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M15 10l5-3v10l-5-3"/><rect x="3" y="6" width="12" height="12" rx="2"/></svg><span>Incrustation caméra</span>';
      div.appendChild(cam);
    }
    if (e.comments && e.comments.length) {
      var pastille = document.createElement('span');
      pastille.className = 'pastille-commentaire';
      pastille.textContent = String(e.comments.length);
      pastille.title = e.comments.map(function (c) { return c.auteur + ': ' + c.texte; }).join('\n');
      div.appendChild(pastille);
    }
    return div;
  }

  function appliquerWordArt(el, wa) {
    if (!wa) return;
    if (wa.type === 'ombre') el.style.textShadow = '3px 3px 0 ' + (wa.couleur || '#c7cbe0');
    else if (wa.type === 'neon') el.style.textShadow = '0 0 6px ' + (wa.couleur || '#4285f4') + ', 0 0 18px ' + (wa.couleur || '#4285f4');
    else if (wa.type === 'dore') {
      el.style.background = 'linear-gradient(180deg,#f9e79f,#b7950b)';
      el.style.webkitBackgroundClip = 'text'; el.style.backgroundClip = 'text'; el.style.color = 'transparent';
    } else if (wa.type === 'contour') {
      el.style.webkitTextStroke = '1.5px ' + (wa.couleur || '#202124');
      el.style.color = 'transparent';
    } else if (wa.type === 'degrade') {
      el.style.background = 'linear-gradient(90deg,' + (wa.couleur || '#4285f4') + ',#ea4335)';
      el.style.webkitBackgroundClip = 'text'; el.style.backgroundClip = 'text'; el.style.color = 'transparent';
    }
  }

  function construireTable(e, opts) {
    var tab = document.createElement('table');
    tab.className = 'table-el'; tab.style.width = '100%'; tab.style.height = '100%';
    tab.style.borderCollapse = 'collapse'; tab.style.tableLayout = 'fixed';
    tab.style.fontFamily = M.policeCss(e.fontFamily || 'Roboto');
    tab.style.fontSize = num(e.fontSize, 14) + 'px';
    tab.style.color = '#202124';
    var rows = num(e.rows, 1), cols = num(e.cols, 1);
    var cg = document.createElement('colgroup');
    for (var c = 0; c < cols; c++) {
      var col = document.createElement('col');
      col.style.width = (100 / cols) + '%';
      cg.appendChild(col);
    }
    tab.appendChild(cg);
    var tbody = document.createElement('tbody');
    var masquees = {};
    for (var r = 0; r < rows; r++) {
      var tr = document.createElement('tr');
      tr.style.height = (100 / rows) + '%';
      for (var cc = 0; cc < cols; cc++) {
        if (masquees[r + ':' + cc]) continue;
        var idx = r * cols + cc;
        var cel = (e.cells && e.cells[idx]) || {};
        var td = document.createElement('td');
        td.dataset.cellule = r + ':' + cc;
        var rs = Math.max(1, num(cel.rowSpan, 1)), cs = Math.max(1, num(cel.colSpan, 1));
        if (r + rs > rows) rs = rows - r;
        if (cc + cs > cols) cs = cols - cc;
        if (rs > 1) td.rowSpan = rs;
        if (cs > 1) td.colSpan = cs;
        for (var rr = r; rr < r + rs; rr++) for (var k = cc; k < cc + cs; k++) if (!(rr === r && k === cc)) masquees[rr + ':' + k] = true;
        td.style.background = cel.fill || '#ffffff';
        td.style.color = cel.color || '#202124';
        td.style.textAlign = cel.align || 'left';
        td.style.verticalAlign = cel.valign || 'middle';
        td.style.fontWeight = cel.bold ? '700' : '400';
        td.style.fontStyle = cel.italic ? 'italic' : 'normal';
        td.style.fontSize = num(cel.fontSize, num(e.fontSize, 14)) + 'px';
        td.style.padding = num(e.cellPadding, 8) + 'px';
        td.style.border = num(cel.borderWidth != null ? cel.borderWidth : e.borderWidth, 1) + 'px solid ' + (cel.borderColor || e.borderColor || '#c9d1e0');
        td.style.overflow = 'hidden';
        td.style.wordBreak = 'break-word';
        td.innerHTML = nettoyerHtml(cel.html || '');
        if (nettoyerHtml(cel.html || '') === '') td.innerHTML = '<br>';
        if (opts && opts.mode === 'edition' && opts.editingCell === e.id + ':' + r + ':' + cc) {
          td.contentEditable = 'true';
          td.classList.add('cellule-edition');
        }
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    tab.appendChild(tbody);
    return tab;
  }

  function rendreVideo(e, opts) {
    var box = document.createElement('div');
    box.className = 'video-boite';
    box.style.width = '100%'; box.style.height = '100%';
    box.style.position = 'relative'; box.style.overflow = 'hidden';
    box.style.background = '#000';
    if (num(e.borderWidth) > 0) box.style.border = num(e.borderWidth) + 'px solid ' + (e.borderColor || '#000');
    if (!e.src) {
      box.innerHTML = '<div class="media-placeholder">▶ Vidéo</div>';
      return box;
    }
    var presentation = opts && opts.mode === 'presentation';
    if (!presentation) {
      var ap = document.createElement('div');
      ap.className = 'media-placeholder';
      var src = M.sourceVideo(e.source || e.src);
      ap.innerHTML = '<svg viewBox="0 0 24 24" width="40" height="40" fill="currentColor"><path d="M8 5v14l11-7z"/></svg><span>' +
        (e.source === 'youtube' || src === 'youtube' ? 'Vidéo YouTube' : (e.source === 'drive' ? 'Vidéo Google Drive' : 'Vidéo')) + '</span>';
      box.appendChild(ap);
      return box;
    }
    var source = e.source || M.sourceVideo(e.src);
    if (source === 'youtube') {
      var id = extraireYoutubeId(e.src);
      var iframe = document.createElement('iframe');
      var params = new URLSearchParams();
      if (e.autoplay) { params.set('autoplay', '1'); if (e.mute) params.set('mute', '1'); }
      if (e.start) params.set('start', String(Math.round(num(e.start))));
      if (e.end) params.set('end', String(Math.round(num(e.end))));
      params.set('rel', '0');
      iframe.src = 'https://www.youtube.com/embed/' + encodeURIComponent(id || '') + '?' + params.toString();
      iframe.style.width = '100%'; iframe.style.height = '100%'; iframe.style.border = '0';
      iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      iframe.allowFullscreen = true;
      iframe.title = 'Vidéo YouTube';
      box.appendChild(iframe);
    } else if (source === 'vimeo') {
      var vid = (String(e.src).match(/vimeo\.com\/(?:video\/)?(\d+)/) || [])[1] || '';
      var ifV = document.createElement('iframe');
      ifV.src = 'https://player.vimeo.com/video/' + encodeURIComponent(vid) + (e.autoplay ? '?autoplay=1' + (e.mute ? '&muted=1' : '') : '');
      ifV.style.width = '100%'; ifV.style.height = '100%'; ifV.style.border = '0'; ifV.allow = 'autoplay; fullscreen';
      box.appendChild(ifV);
    } else if (source === 'drive') {
      var did = (String(e.src).match(/\/d\/([^/]+)/) || [])[1] || '';
      var ifD = document.createElement('iframe');
      ifD.src = 'https://drive.google.com/file/d/' + encodeURIComponent(did) + '/preview';
      ifD.style.width = '100%'; ifD.style.height = '100%'; ifD.style.border = '0';
      ifD.allow = 'autoplay; fullscreen';
      box.appendChild(ifD);
    } else {
      var v = document.createElement('video');
      v.src = e.src; v.style.width = '100%'; v.style.height = '100%'; v.objectFit = 'contain'; v.controls = e.controls !== false;
      v.playsInline = true;
      v.muted = Boolean(e.mute); v.loop = Boolean(e.loop); v.autoplay = Boolean(e.autoplay);
      v.dataset.videoId = e.id;
      box.appendChild(v);
    }
    return box;
  }

  function extraireYoutubeId(url) {
    var m = String(url || '').match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([A-Za-z0-9_-]{6,})/);
    return m ? m[1] : String(url || '');
  }

  function rendreAudio(e, opts) {
    var box = document.createElement('div');
    box.className = 'audio-boite' + (e.hideIcon ? ' audio-masque' : '');
    box.style.width = '100%'; box.style.height = '100%';
    if (opts && opts.mode === 'presentation') {
      var audio = document.createElement('audio');
      audio.src = e.src || '';
      audio.loop = Boolean(e.loop);
      audio.volume = Math.max(0, Math.min(1, num(e.volume, 100) / 100));
      audio.autoplay = Boolean(e.autoplay);
      audio.dataset.audioId = e.id;
      audio.style.display = 'none';
      box.appendChild(audio);
      if (!e.hideIcon) {
        var btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'audio-bouton'; btn.title = 'Lecture / pause';
        btn.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          if (audio.paused) audio.play().catch(function () {}); else audio.pause();
        });
        box.appendChild(btn);
      }
      if (e.hideIcon) box.style.background = 'transparent';
      return box;
    }
    box.innerHTML = '<div class="audio-apercu"><svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M12 3v10.55A4 4 0 1014 17V7h4V3h-6z"/></svg></div>';
    return box;
  }

  function rendreDiapositive(slide, pres, opts) {
    opts = opts || {};
    var wrap = document.createElement('div');
    wrap.className = 'diapositive' + (opts.mode ? ' mode-' + opts.mode : '');
    wrap.style.width = num(pres.width, 960) + 'px';
    wrap.style.height = num(pres.height, 540) + 'px';
    wrap.style.position = 'relative';
    wrap.style.overflow = 'hidden';
    wrap.dataset.slideId = slide.id;
    var fond = document.createElement('div');
    fond.className = 'fond-diapositive';
    fond.style.position = 'absolute'; fond.style.inset = '0';
    appliquerFond(fond, slide, pres);
    wrap.appendChild(fond);
    var calque = document.createElement('div');
    calque.className = 'calque-elements';
    calque.style.position = 'absolute'; calque.style.inset = '0';
    var elements = slide.elements || [];
    var parId = {};
    elements.forEach(function (e) { parId[e.id] = e; });
    // Lignes connectées : recalcul visuel des extrémités
    elements.forEach(function (e) {
      var ec = e;
      if ((e.type === 'line' || e.type === 'connector') && (e.startConnector || e.endConnector)) {
        ec = M.clone(e);
        var g = geometrieConnecteur(ec, parId);
        if (g) { ec.x = g.x; ec.y = g.y; ec.w = g.w; ec.h = g.h; ec.flipH = g.flipH; ec.flipV = g.flipV; }
      }
      if (ec.hidden && opts.mode !== 'edition') return;
      var node = rendreElement(ec, slide, pres, opts);
      if (opts.vignette) {
        node.classList.add('vignette-el');
      }
      calque.appendChild(node);
    });
    wrap.appendChild(calque);
    if (opts.showGuides && pres.settings && pres.settings.showGuides) {
      (pres.guides && pres.guides.h || []).forEach(function (y) {
        var l = document.createElement('div'); l.className = 'guide guide-h'; l.style.top = y + 'px'; wrap.appendChild(l);
      });
      (pres.guides && pres.guides.v || []).forEach(function (x) {
        var l = document.createElement('div'); l.className = 'guide guide-v'; l.style.left = x + 'px'; wrap.appendChild(l);
      });
    }
    if (slide.ignore && opts.mode === 'edition') {
      var badge = document.createElement('div'); badge.className = 'badge-ignore'; badge.textContent = 'Ignorée'; wrap.appendChild(badge);
    }
    return wrap;
  }

  function geometrieConnecteur(e, parId) {
    function port(el, cote) {
      if (!el) return null;
      var cx = num(el.x) + num(el.w) / 2, cy = num(el.y) + num(el.h) / 2;
      if (cote === 'top') return { x: cx, y: num(el.y) };
      if (cote === 'bottom') return { x: cx, y: num(el.y) + num(el.h) };
      if (cote === 'left') return { x: num(el.x), y: cy };
      if (cote === 'right') return { x: num(el.x) + num(el.w), y: cy };
      return { x: cx, y: cy };
    }
    var a = e.startConnector ? port(parId[e.startConnector.id], e.startConnector.port) : { x: num(e.x), y: num(e.y) };
    var b = e.endConnector ? port(parId[e.endConnector.id], e.endConnector.port) : { x: num(e.x) + num(e.w), y: num(e.y) + num(e.h) };
    if (!a || !b) return null;
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y), flipH: b.x < a.x, flipV: b.y < a.y };
  }

  // ── Rendu SVG (export) ───────────────────────────────────────
  function svgFondDefs(bg, id) {
    if (bg.type === 'gradient') {
      var ang = (num(bg.angle, 135) - 90) * Math.PI / 180;
      return '<defs><linearGradient id="' + id + '" x1="' + (50 - Math.cos(ang) * 50) + '%" y1="' + (50 - Math.sin(ang) * 50) + '%" x2="' + (50 + Math.cos(ang) * 50) + '%" y2="' + (50 + Math.sin(ang) * 50) + '%"><stop offset="0%" stop-color="' + esc(bg.color || '#fff') + '"/><stop offset="100%" stop-color="' + esc(bg.color2 || '#dbe4ff') + '"/></linearGradient></defs>';
    }
    return '';
  }

  function elementVersSvg(e, pres, idx, defs) {
    var t = 'translate(' + num(e.x) + ' ' + num(e.y) + ')' + (e.rotation ? ' rotate(' + num(e.rotation) + ' ' + (num(e.w) / 2) + ' ' + (num(e.h) / 2) + ')' : '');
    var opacity = num(e.opacity, 1);
    var s = '<g transform="' + t + '" opacity="' + opacity + '">';
    if (e.type === 'text' || (e.type === 'shape' && e.html)) {
      if (e.type === 'shape') {
        var fill = e.fill && e.fill.type === 'solid' ? (e.fill.color || '#dbe4ff') : (e.fill && e.fill.type === 'gradient' ? 'url(#g' + idx + ')' : 'none');
        if (e.fill && e.fill.type === 'gradient') defs.push('<linearGradient id="g' + idx + '" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="' + esc(e.fill.color || '#fff') + '"/><stop offset="100%" stop-color="' + esc(e.fill.color2 || '#dbe4ff') + '"/></linearGradient>');
        var stroke = e.stroke && num(e.stroke.width) > 0 ? ' stroke="' + esc(e.stroke.color || '#202124') + '" stroke-width="' + num(e.stroke.width) + '"' : '';
        s += '<g transform="scale(' + (num(e.w) / 100) + ' ' + (num(e.h) / 100) + ')"><path d="' + cheminForme(e.shape, e.adjust) + '" fill="' + fill + '"' + stroke + '/></g>';
      }
      var st = styleTexte(e);
      var pad = num(e.padding, 6);
      var lignes = [];
      var tmp = document.createElement('div'); tmp.innerHTML = nettoyerHtml(e.html || '');
      function extraire(noeud) {
        Array.prototype.forEach.call(noeud.childNodes, function (n) {
          if (n.nodeType === 3) lignes.push(n.nodeValue);
          else if (n.nodeName === 'BR') lignes.push('\n');
          else if (/^(DIV|P|LI|H1|H2|H3)$/.test(n.nodeName)) { lignes.push('\n'); extraire(n); }
          else extraire(n);
        });
      }
      extraire(tmp);
      var lignesTxt = lignes.join('').replace(/\n+/g, '\n').split('\n');
      var fs = num(e.fontSize, 20);
      var lh = fs * num(e.lineHeight, 1.25);
      var maxL = Math.max(1, Math.floor((num(e.w) - pad * 2) / (fs * 0.52)));
      var lignesFinales = [];
      lignesTxt.forEach(function (l) {
        if (!l.length) { lignesFinales.push(''); return; }
        while (l.length > maxL) { lignesFinales.push(l.slice(0, maxL)); l = l.slice(maxL); }
        lignesFinales.push(l);
      });
      var totalH = lignesFinales.length * lh;
      var y0 = pad + fs * 0.85;
      if (e.valign === 'middle') y0 = (num(e.h) - totalH) / 2 + fs * 0.85;
      else if (e.valign === 'bottom') y0 = num(e.h) - totalH + fs * 0.85;
      var anchor = e.align === 'center' ? 'middle' : (e.align === 'right' ? 'end' : 'start');
      var tx = e.align === 'center' ? num(e.w) / 2 : (e.align === 'right' ? num(e.w) - pad : pad);
      s += '<g font-family="' + esc(String(M.policeCss(e.fontFamily || 'Roboto')).replace(/"/g, "'")) + '" font-size="' + fs + '" font-weight="' + (e.bold ? '700' : '400') + '" font-style="' + (e.italic ? 'italic' : 'normal') + '" fill="' + esc(e.color || '#202124') + '" text-anchor="' + anchor + '">';
      lignesFinales.forEach(function (l, i) {
        s += '<text x="' + tx + '" y="' + (y0 + i * lh) + '">' + esc(l) + '</text>';
      });
      s += '</g>';
    } else if (e.type === 'shape') {
      var f2 = e.fill && e.fill.type === 'solid' ? (e.fill.color || '#dbe4ff') : (e.fill && e.fill.type === 'gradient' ? 'url(#g' + idx + ')' : 'none');
      if (e.fill && e.fill.type === 'gradient') defs.push('<linearGradient id="g' + idx + '" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="' + esc(e.fill.color || '#fff') + '"/><stop offset="100%" stop-color="' + esc(e.fill.color2 || '#dbe4ff') + '"/></linearGradient>');
      var st2 = e.stroke && num(e.stroke.width) > 0 ? ' stroke="' + esc(e.stroke.color || '#202124') + '" stroke-width="' + num(e.stroke.width) + '"' : '';
      s += '<g transform="scale(' + (num(e.w) / 100) + ' ' + (num(e.h) / 100) + ')"><path d="' + cheminForme(e.shape, e.adjust) + '" fill="' + f2 + '"' + st2 + '/></g>';
    } else if (e.type === 'line') {
      var wL = Math.max(1, num(e.w, 1)), hL = Math.max(1, num(e.h, 1));
      var dL = '';
      if (e.lineType === 'freehand' && e.points && e.points.length) dL = 'M' + e.points.map(function (p) { return (num(p.x) - num(e.x)) + ' ' + (num(p.y) - num(e.y)); }).join(' L');
      else if (e.lineType === 'elbow') dL = 'M0 0 L' + (wL / 2) + ' 0 L' + (wL / 2) + ' ' + hL + ' L' + wL + ' ' + hL;
      else if (e.lineType === 'curved') dL = 'M0 0 Q' + (wL / 2) + ' 0 ' + (wL / 2) + ' ' + (hL / 2) + ' T' + wL + ' ' + hL;
      else if (e.lineType === 'curve') dL = 'M0 ' + hL + ' C' + (wL * 0.35) + ' 0 ' + (wL * 0.65) + ' 0 ' + wL + ' ' + hL;
      else dL = 'M' + (e.flipH ? wL : 0) + ' ' + (e.flipV ? hL : 0) + ' L' + (e.flipH ? 0 : wL) + ' ' + (e.flipV ? 0 : hL);
      s += '<path d="' + dL + '" fill="none" stroke="' + esc((e.stroke && e.stroke.color) || '#202124') + '" stroke-width="' + Math.max(1, num(e.stroke && e.stroke.width, 2)) + '" stroke-linecap="round" stroke-linejoin="round"/>';
    } else if (e.type === 'image' && e.src) {
      var clip = '';
      if (e.mask === 'circle' || e.mask === 'ellipse') {
        defs.push('<clipPath id="c' + idx + '"><ellipse cx="' + (num(e.w) / 2) + '" cy="' + (num(e.h) / 2) + '" rx="' + (num(e.w) / 2) + '" ry="' + (num(e.h) / 2) + '"/></clipPath>');
        clip = ' clip-path="url(#c' + idx + ')"';
      }
      s += '<image href="' + esc(e.src) + '" x="0" y="0" width="' + num(e.w) + '" height="' + num(e.h) + '" preserveAspectRatio="xMidYMid slice"' + clip + '/>';
    } else if (e.type === 'chart') {
      var inner = svgGraphique(e).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
      var vb = '0 0 ' + num(e.w) + ' ' + num(e.h);
      s += '<svg x="0" y="0" width="' + num(e.w) + '" height="' + num(e.h) + '" viewBox="' + vb + '">' + inner + '</svg>';
    } else if (e.type === 'diagram') {
      var innerD = svgDiagramme(e).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
      s += '<svg x="0" y="0" width="' + num(e.w) + '" height="' + num(e.h) + '" viewBox="0 0 ' + num(e.w) + ' ' + num(e.h) + '">' + innerD + '</svg>';
    } else if (e.type === 'table') {
      var rows = num(e.rows, 1), cols = num(e.cols, 1);
      var cw = num(e.w) / cols, ch = num(e.h) / rows;
      for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
        var cel = (e.cells && e.cells[r * cols + c]) || {};
        s += '<rect x="' + (c * cw) + '" y="' + (r * ch) + '" width="' + cw + '" height="' + ch + '" fill="' + esc(cel.fill || '#ffffff') + '" stroke="' + esc(cel.borderColor || e.borderColor || '#c9d1e0') + '" stroke-width="1"/>';
        var txtC = (cel.html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '');
        s += '<text x="' + (c * cw + 6) + '" y="' + (r * ch + ch / 2 + 4) + '" font-size="' + num(cel.fontSize, num(e.fontSize, 14)) + '" font-family="Roboto, Arial, sans-serif" font-weight="' + (cel.bold ? '700' : '400') + '" fill="' + esc(cel.color || '#202124') + '">' + esc(txtC.slice(0, 40)) + '</text>';
      }
    } else if (e.type === 'video') {
      s += '<rect x="0" y="0" width="' + num(e.w) + '" height="' + num(e.h) + '" rx="6" fill="#111827"/>';
      s += '<text x="' + num(e.w) / 2 + '" y="' + num(e.h) / 2 + '" text-anchor="middle" font-size="16" fill="#ffffff" font-family="Arial">▶ ' + esc(e.src ? 'Vidéo' : 'Vidéo') + '</text>';
    } else if (e.type === 'audio') {
      s += '<rect x="0" y="0" width="' + num(e.w) + '" height="' + num(e.h) + '" rx="10" fill="#eef3ff" stroke="#4285f4"/>';
      s += '<text x="' + num(e.w) / 2 + '" y="' + (num(e.h) / 2 + 5) + '" text-anchor="middle" font-size="20" fill="#4285f4">♪</text>';
    } else if (e.type === 'camera') {
      s += '<rect x="0" y="0" width="' + num(e.w) + '" height="' + num(e.h) + '" rx="10" fill="#202124"/>';
      s += '<text x="' + num(e.w) / 2 + '" y="' + num(e.h) / 2 + '" text-anchor="middle" font-size="13" fill="#ffffff" font-family="Arial">Caméra</text>';
    }
    s += '</g>';
    return s;
  }

  function svgDiapositive(slide, pres, opts) {
    opts = opts || {};
    var w = num(pres.width, 960), h = num(pres.height, 540);
    var defs = [];
    var bg = slide.background || M.fondDiapositive(pres);
    var out = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '">';
    if (bg.type === 'gradient') {
      var ang = (num(bg.angle, 135) - 90) * Math.PI / 180;
      defs.push('<linearGradient id="bg" x1="' + (50 - Math.cos(ang) * 50) + '%" y1="' + (50 - Math.sin(ang) * 50) + '%" x2="' + (50 + Math.cos(ang) * 50) + '%" y2="' + (50 + Math.sin(ang) * 50) + '%"><stop offset="0%" stop-color="' + esc(bg.color || '#ffffff') + '"/><stop offset="100%" stop-color="' + esc(bg.color2 || '#dbe4ff') + '"/></linearGradient>');
      out += '<rect width="' + w + '" height="' + h + '" fill="url(#bg)"/>';
    } else if (bg.type === 'image' && bg.image) {
      out += '<rect width="' + w + '" height="' + h + '" fill="' + esc(bg.color || '#ffffff') + '"/>';
      out += '<image href="' + esc(bg.image) + '" width="' + w + '" height="' + h + '" preserveAspectRatio="xMidYMid slice"/>';
    } else {
      out += '<rect width="' + w + '" height="' + h + '" fill="' + esc(bg.color || '#ffffff') + '"/>';
    }
    var elements = slide.elements || [];
    var parId = {};
    elements.forEach(function (e) { parId[e.id] = e; });
    elements.forEach(function (e, idx) {
      if (e.hidden) return;
      var ec = e;
      if ((e.type === 'line' || e.type === 'connector') && (e.startConnector || e.endConnector)) {
        ec = M.clone(e);
        var g = geometrieConnecteur(ec, parId);
        if (g) { ec.x = g.x; ec.y = g.y; ec.w = g.w; ec.h = g.h; ec.flipH = g.flipH; ec.flipV = g.flipV; }
      }
      out += elementVersSvg(ec, pres, idx, defs);
    });
    if (defs.length) out = out.replace('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '">', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '">' + '<defs>' + defs.join('') + '</defs>');
    out += '</svg>';
    return out;
  }

  function svgElementVersPng(svg, mime) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      img.onload = function () {
        try {
          var w = img.naturalWidth || 960, h = img.naturalHeight || 540;
          var canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          var ctx = canvas.getContext('2d');
          if (mime === 'image/jpeg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); }
          ctx.drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(url);
          var dataUrl = canvas.toDataURL(mime || 'image/png', 0.92);
          resolve(dataUrl);
        } catch (err) { URL.revokeObjectURL(url); reject(err); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Rendu de la diapositive impossible.')); };
      img.src = url;
    });
  }

  window.VSlideRendu = {
    nettoyerHtml: nettoyerHtml, retirerStylesHtml: retirerStylesHtml, texteDeHtml: texteDeHtml,
    cheminForme: cheminForme, styleFond: styleFond, appliquerFond: appliquerFond,
    svgGraphique: svgGraphique, svgDiagramme: svgDiagramme,
    rendreElement: rendreElement, rendreDiapositive: rendreDiapositive,
    extraireYoutubeId: extraireYoutubeId,
    svgDiapositive: svgDiapositive, svgVersDataUrl: svgElementVersPng,
    construireTable: construireTable
  };
})();
