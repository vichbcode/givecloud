// ════════════════════════════════════════════════════════════════
// VSlide — commandes : toutes les actions de l'éditeur
// ════════════════════════════════════════════════════════════════
(function () {
  'use strict';
  var VS = window.VS;
  var U = VS.util, M = VS.M, R = VS.R, P = VS.P;
  var $ = U.$, esc = U.esc, ic = VS.icone, num = U.num, clone = U.clone;

  function etat() { return VS.etat; }
  function slide() { return VS.slideCourante(); }
  function sel() { return VS.elementsSelectionnes(); }
  function un() { return VS.elementSelectionne(); }
  function theme() { return etat().pres.theme; }
  function modifiable() { return Boolean(etat().pres) && !etat().readOnly; }
  function centre(w, h) {
    var p = etat().pres;
    return { x: Math.round((p.width - w) / 2), y: Math.round((p.height - h) / 2) };
  }
  function rendreToutOuSelection() {
    if (VS.rendreTout) VS.rendreTout(); else if (VS.rafraichirSelection) VS.rafraichirSelection();
  }

  // ── Chargement d'une présentation dans l'éditeur ────────────
  function chargerPresentation(pres, opts) {
    opts = opts || {};
    var mode = opts.mode || 'local';
    var gc = opts.gc || (mode === 'givecloud' ? etat().gc : { id: '', name: '', fileId: '', pendingSaves: {} });
    VS.initialiserEtat(pres, { mode: mode, readOnly: Boolean(opts.readOnly), gc: gc });
    var e = etat();
    e.messageLecture = opts.messageLecture || '';
    e.outil = 'select';
    e.peinture = null;
    if (opts.fileName) { e.gc.name = opts.fileName; if (!e.pres.title || e.pres.title === 'Présentation sans titre') e.pres.title = String(opts.fileName).replace(/\.(pptx?m?|odp|json|vslide)$/i, ''); }
    if (VS.fermerMenus) VS.fermerMenus();
    if (VS.rendreTout) VS.rendreTout();
    document.title = (etat().pres.title || 'Présentation') + ' — VSlide';
  }
  VS.chargerPresentation = chargerPresentation;

  async function confirmerPerte() {
    if (!etat().dirty || etat().readOnly) return true;
    return VS.confirmer('La présentation actuelle contient des modifications non enregistrées. Voulez-vous continuer ?',
      { titre: 'Modifications non enregistrées', valider: 'Continuer', danger: true });
  }

  // ── Choix de fichiers ───────────────────────────────────────
  function choisirFichier(accept, multiple) {
    return new Promise(function (resolve) {
      var inp = document.createElement('input');
      inp.type = 'file';
      if (accept) inp.accept = accept;
      if (multiple) inp.multiple = true;
      inp.style.position = 'fixed'; inp.style.left = '-10000px'; inp.style.top = '-10000px';
      document.body.appendChild(inp);
      var termine = false;
      function fin(fichiers) { if (termine) return; termine = true; try { inp.remove(); } catch (e) {} resolve(fichiers || []); }
      inp.addEventListener('change', function () { fin(Array.prototype.slice.call(inp.files || [])); });
      inp.addEventListener('cancel', function () { fin([]); });
      inp.click();
      setTimeout(function () { if (!termine && !inp.files) { /* l'utilisateur peut encore choisir */ } }, 0);
    });
  }
  VS.choisirFichier = choisirFichier;

  function lireImageDimensions(src) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { resolve({ w: img.naturalWidth || 400, h: img.naturalHeight || 300 }); };
      img.onerror = function () { resolve({ w: 400, h: 300 }); };
      img.src = src;
    });
  }

  // ── Ajout d'éléments ────────────────────────────────────────
  function reinitialiserElementIds(liste) {
    var map = {};
    liste.forEach(function (e) {
      var ancien = e.id;
      e.id = M.uid(e.type || 'el');
      map[ancien] = e.id;
    });
    var groupes = {};
    liste.forEach(function (e) {
      if (e.groupId) {
        if (!groupes[e.groupId]) groupes[e.groupId] = M.uid('group');
        e.groupId = groupes[e.groupId];
      }
    });
    return map;
  }

  function ajouterElements(elements, opts) {
    opts = opts || {};
    if (!modifiable() || !slide()) return [];
    elements = (elements || []).filter(Boolean);
    if (!elements.length) return [];
    var decalage = opts.decalage != null ? opts.decalage : 0;
    var copies = elements.map(function (e) { return clone(e); });
    var map = reinitialiserElementIds(copies);
    if (decalage) copies.forEach(function (e) { e.x = num(e.x) + decalage; e.y = num(e.y) + decalage; });
    var s = slide();
    VS.muter(function () {
      copies.forEach(function (e) { s.elements.push(e); });
      // Mettre à jour les animations copiées si demandé
      if (opts.animations && opts.animations.length) {
        s.animations = s.animations || [];
        opts.animations.forEach(function (a) {
          if (!map[a.elementId]) return;
          s.animations.push(Object.assign({}, clone(a), { id: M.uid('anim'), elementId: map[a.elementId] }));
        });
      }
    }, { cle: opts.cle || 'ajout-elements' });
    if (opts.selection !== false) {
      etat().selection = copies.map(function (e) { return e.id; });
      etat().editing = null;
      etat().inspecteurOnglet = null;
    }
    VS.marquerModifie();
    if (opts.rendre !== false) rendreToutOuSelection();
    if (VS.rendreFilmstrip && (opts.rendre !== false)) VS.rendreFilmstrip();
    return copies;
  }

  function prochainePosition(w, h) {
    var s = slide();
    var n = s ? s.elements.length : 0;
    var p = etat().pres;
    var x = Math.round((p.width - w) / 2) + (n % 6) * 16;
    var y = Math.round((p.height - h) / 2) + (n % 6) * 16;
    x = U.borner(x, 10, Math.max(10, p.width - w - 10));
    y = U.borner(y, 10, Math.max(10, p.height - h - 10));
    return { x: x, y: y };
  }

  // ── Export / téléchargement ─────────────────────────────────
  function nomFichier(ext) {
    return U.slug(etat().pres && etat().pres.title || 'presentation') + '.' + ext;
  }
  function octetsBase64(dataUrl) {
    return U.base64VersOctets(String(dataUrl).split(',')[1] || '');
  }
  function genererPdf(jpegs, largeurPx, hauteurPx) {
    var W = 720, H = 405;
    var morceaux = [], offsets = [], longueur = 0;
    function ajouterStr(s) { var b = s; morceaux.push(b); longueur += b.length; }
    function ajouterBin(u8) { morceaux.push(u8); longueur += u8.length; }
    function objet(id, contenu) { offsets[id] = longueur; ajouterStr(id + ' 0 obj\n' + contenu + '\nendobj\n'); }
    ajouterStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    var nb = jpegs.length;
    var kids = [];
    for (var i = 0; i < nb; i++) kids.push((3 + i * 3) + ' 0 R');
    objet(1, '<< /Type /Catalog /Pages 2 0 R >>');
    objet(2, '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + nb + ' >>');
    for (var j = 0; j < nb; j++) {
      var idPage = 3 + j * 3, idContenu = idPage + 1, idImage = idPage + 2;
      var jpg = jpegs[j];
      objet(idPage, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /XObject << /Im0 ' + idImage + ' 0 R >> >> /Contents ' + idContenu + ' 0 R >>');
      var flux = 'q ' + W + ' 0 0 ' + H + ' 0 0 cm /Im0 Do Q\n';
      objet(idContenu, '<< /Length ' + flux.length + ' >>\nstream\n' + flux + 'endstream');
      offsets[idImage] = longueur;
      ajouterStr(idImage + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + largeurPx + ' /Height ' + hauteurPx +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpg.length + ' >>\nstream\n');
      ajouterBin(jpg);
      ajouterStr('\nendstream\nendobj\n');
    }
    var nbObjets = 2 + nb * 3;
    var posXref = longueur;
    ajouterStr('xref\n0 ' + (nbObjets + 1) + '\n0000000000 65535 f \n');
    for (var k = 1; k <= nbObjets; k++) {
      var off = offsets[k] || 0;
      ajouterStr(('0000000000' + off).slice(-10) + ' 00000 n \n');
    }
    ajouterStr('trailer\n<< /Size ' + (nbObjets + 1) + ' /Root 1 0 R >>\nstartxref\n' + posXref + '\n%%EOF');
    return new Blob(morceaux, { type: 'application/pdf' });
  }
  function htmlExport(pres) {
    var pages = pres.slides.map(function (s, i) {
      var svg = R.svgDiapositive(s, pres);
      return '<section class="page" id="diapo-' + (i + 1) + '">' + svg + '</section>';
    }).join('\n');
    return '<!DOCTYPE html>\n<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>' + esc(pres.title || 'Présentation') + '</title>' +
      '<style>body{margin:0;background:#202124;font-family:Roboto,Arial,sans-serif}.page{max-width:960px;margin:24px auto;background:#fff;box-shadow:0 4px 18px rgba(0,0,0,.4)}.page svg{display:block;width:100%;height:auto}</style>' +
      '</head><body>\n' + pages + '\n</body></html>';
  }

  async function exporter(format) {
    var pres = etat().pres;
    if (!pres) return;
    format = format || 'pptx';
    var e = etat();
    var nom = nomFichier(format === 'json' ? 'vslide.json' : format);
    try {
      if (format === 'pptx') {
        if (!P || !P.exporterPptx) { VS.toast('Export PowerPoint indisponible.', 'erreur'); return; }
        VS.toast('Génération du fichier PowerPoint…');
        var octets = await P.exporterPptx(pres);
        U.telecharger(new Blob([octets], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }), nom);
      } else if (format === 'odp') {
        VS.toast('Génération du fichier OpenDocument…');
        var octetsOdp = await P.exporterOdp(pres);
        U.telecharger(new Blob([octetsOdp], { type: 'application/vnd.oasis.opendocument.presentation' }), nom);
      } else if (format === 'txt') {
        var txt = P.exporterTxt(pres);
        U.telecharger(new Blob([txt], { type: 'text/plain;charset=utf-8' }), nom);
      } else if (format === 'json') {
        var json = JSON.stringify(pres, null, 2);
        U.telecharger(new Blob([json], { type: 'application/json' }), nom);
      } else if (format === 'svg' || format === 'png' || format === 'jpg') {
        var mime = format === 'svg' ? 'image/svg+xml' : (format === 'jpg' ? 'image/jpeg' : 'image/png');
        var ext = format === 'jpg' ? 'jpg' : format;
        if (pres.slides.length === 1) {
          var svg1 = R.svgDiapositive(pres.slides[0], pres);
          if (format === 'svg') U.telecharger(new Blob([svg1], { type: mime }), nomFichier('svg'));
          else { var durl = await R.svgVersDataUrl(svg1, mime); U.telecharger(U.dataUrlVersBlob(durl), nomFichier(ext)); }
        } else {
          if (!window.JSZip) { VS.toast('Export multiple indisponible.', 'erreur'); return; }
          VS.toast('Génération des images…');
          var zip = new window.JSZip();
          for (var i = 0; i < pres.slides.length; i++) {
            var svg = R.svgDiapositive(pres.slides[i], pres);
            if (format === 'svg') zip.file('diapositive-' + (i + 1) + '.svg', svg);
            else { var du = await R.svgVersDataUrl(svg, mime); zip.file('diapositive-' + (i + 1) + '.' + ext, du.split(',')[1], { base64: true }); }
          }
          var contenuZip = await zip.generateAsync({ type: 'blob' });
          U.telecharger(contenuZip, nomFichier(ext + '.zip'));
        }
      } else if (format === 'pdf') {
        if (!window.JSZip && false) return;
        VS.toast('Génération du PDF…');
        var jpegs = [];
        for (var j = 0; j < pres.slides.length; j++) {
          var svgP = R.svgDiapositive(pres.slides[j], pres);
          var dataJpg = await R.svgVersDataUrl(svgP, 'image/jpeg');
          jpegs.push(octetsBase64(dataJpg));
        }
        var pdf = genererPdf(jpegs, Math.round(pres.width), Math.round(pres.height));
        U.telecharger(pdf, nomFichier('pdf'));
      } else if (format === 'html') {
        U.telecharger(new Blob([htmlExport(pres)], { type: 'text/html;charset=utf-8' }), nomFichier('html'));
      } else {
        VS.toast('Format d’export inconnu.', 'erreur'); return;
      }
      VS.toast('Export terminé.', 'succes');
    } catch (err) {
      VS.toast('Export impossible : ' + (err && err.message ? err.message : 'erreur inconnue'), 'erreur');
    }
  }

  // ── Impression ──────────────────────────────────────────────
  function ouvrirModaleImpression() {
    var pres = etat().pres;
    if (!pres) return;
    var wrap = document.createElement('div');
    wrap.innerHTML =
      '<div class="vs-form-ligne"><label>Diapositives à imprimer</label>' +
      '<select id="vs-imp-portee"><option value="toutes">Toutes les diapositives (' + pres.slides.length + ')</option>' +
      '<option value="courante">Diapositive actuelle (' + (VS.indexSlideCourante() + 1) + ')</option></select></div>' +
      '<div class="vs-form-ligne"><label>Mise en page</label>' +
      '<select id="vs-imp-mode"><option value="diapositives">Diapositives (une par page)</option>' +
      '<option value="plan">Plan avec lignes de notes</option></select></div>' +
      '<label class="vs-case"><input type="checkbox" id="vs-imp-notes"><span>Inclure les notes du présentateur sous chaque diapositive</span></label>';
    VS.modale({
      titre: 'Imprimer', largeur: 'moyen', contenu: wrap,
      boutons: [
        { label: 'Annuler' },
        { label: 'Imprimer', classe: 'vs-btn-bleu', action: function () {
            var portee = wrap.querySelector('#vs-imp-portee').value;
            var mode = wrap.querySelector('#vs-imp-mode').value;
            var notes = wrap.querySelector('#vs-imp-notes').checked;
            imprimer(portee, mode, notes);
          } }
      ]
    });
  }
  function imprimer(portee, mode, notes) {
    var pres = etat().pres;
    var zone = $('vs-impression');
    if (!pres || !zone) return;
    var slides = portee === 'courante' ? [slide()] : pres.slides.filter(function (s) { return !s.ignore; });
    if (!slides.length) slides = [slide()];
    var indexParSlide = {};
    pres.slides.forEach(function (s, i) { indexParSlide[s.id] = i + 1; });
    if (mode === 'plan') {
      zone.innerHTML = slides.map(function (s) {
        var numS = indexParSlide[s.id] || '';
        var lignes = String(s.notes || '').split(/\r?\n/).map(function (l) { return '<div class="vs-plan-ligne"></div>'; }).join('');
        var titre = '';
        var elements = (s.elements || []).filter(function (e) { return !e.hidden && (e.type === 'text' || e.type === 'shape') && e.html; });
        if (elements.length) titre = R.texteDeHtml(elements[0].html || '').trim();
        return '<div class="vs-page-impression vs-plan-page"><div class="vs-plan-entete"><strong>Diapositive ' + numS + '</strong>' +
          '<span>' + esc(titre) + '</span></div><div class="vs-plan-notes-lignes">' + (s.notes ? '<div class="vs-plan-notes">' + esc(s.notes).replace(/\n/g, '<br>') + '</div>' : '') +
          '<div class="vs-plan-lignes">' + new Array(8).join('<div class="vs-plan-ligne"></div>') + '</div></div></div>';
      }).join('');
    } else {
      zone.innerHTML = slides.map(function (s) {
        var svg = R.svgDiapositive(s, pres);
        return '<div class="vs-page-impression">' + svg +
          ((notes && s.notes) ? '<div class="vs-page-notes"><strong>Notes :</strong> ' + esc(s.notes).replace(/\n/g, '<br>') + '</div>' : '') + '</div>';
      }).join('');
    }
    setTimeout(function () {
      try { window.print(); } catch (err) { VS.toast('Impression impossible.', 'erreur'); }
    }, 60);
  }

  // ── Import de présentations ─────────────────────────────────
  function presentationDepuisTexte(txt, nom) {
    var pres = M.nouvellePresentation(String(nom || 'Document importé').replace(/\.[^.]+$/, ''), 'moderne');
    var lignes = String(txt || '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    if (!lignes.length) return pres;
    pres.slides = lignes.map(function (l, i) {
      return M.nouvelleDiapositive(pres, 'vide', {
        elements: [M.creerTexte(esc(l), {
          x: 70, y: i === 0 ? 180 : 80, w: pres.width - 140, h: i === 0 ? 160 : 360,
          fontSize: i === 0 ? 38 : 24, bold: i === 0, align: i === 0 ? 'center' : 'left',
          valign: i === 0 ? 'middle' : 'top', color: pres.theme.couleurs.texte,
          fontFamily: i === 0 ? pres.theme.polices.titre : pres.theme.polices.corps, lineHeight: 1.4
        })]
      });
    });
    return pres;
  }
  async function lirePresentationFichier(file) {
    var nom = file && file.name || '';
    var type = file && file.type || '';
    if (/\.json$|\.vslide$/i.test(nom) || type === 'application/json') {
      var texte = await U.lireTexte(file);
      var obj = JSON.parse(texte);
      if (!obj || typeof obj !== 'object' || !Array.isArray(obj.slides)) throw new Error('Fichier VSlide invalide.');
      var pres = M.normaliserPresentation(obj);
      pres.id = M.uid('pres');
      return pres;
    }
    if (/\.pptx?m?$/i.test(nom) || /presentationml/i.test(type)) {
      var octets = new Uint8Array(await U.lireFichier(file));
      var p = await P.importerPptx(octets, nom);
      if (!p || !p.slides || !p.slides.length) throw new Error('Aucune diapositive trouvée dans le fichier.');
      p.id = M.uid('pres');
      return M.normaliserPresentation(p);
    }
    if (/\.odp$/i.test(nom) || /opendocument\.presentation/i.test(type)) {
      throw new Error('L’import des fichiers OpenDocument (.odp) n’est pas pris en charge. Convertissez-le en PowerPoint (.pptx).');
    }
    if (/\.txt$/i.test(nom) || /^text\/plain/.test(type)) {
      var txt = await U.lireTexte(file);
      var pt = presentationDepuisTexte(txt, nom);
      pt.id = M.uid('pres');
      return pt;
    }
    throw new Error('Format de fichier non reconnu. Formats acceptés : .pptx, .vslide.json, .txt.');
  }
  async function importerFichier(arg) {
    var file = arg;
    if (!file || !(file instanceof Blob)) {
      var l = await choisirFichier('.pptx,.pptm,.odp,.txt,.json,.vslide,application/vnd.openxmlformats-officedocument.presentationml.presentation');
      file = l[0];
    }
    if (!file) return;
    try {
      VS.toast('Import en cours…');
      var pres = await lirePresentationFichier(file);
      if (!(await confirmerPerte())) return;
      if (!pres.title || pres.title === 'Présentation sans titre') pres.title = String(file.name || 'Présentation').replace(/\.[^.]+$/, '');
      chargerPresentation(pres, { mode: 'local', fileName: file.name });
      VS.biblio.ecrireDoc(etat().pres, true);
      etat().dirty = false;
      VS.majEtatEntete();
      if (VS.rendreTout) VS.rendreTout();
      VS.toast('Présentation importée (' + etat().pres.slides.length + ' diapositive' + (etat().pres.slides.length > 1 ? 's' : '') + ').', 'succes');
    } catch (err) {
      VS.toast('Import impossible : ' + (err && err.message ? err.message : 'erreur inconnue'), 'erreur');
    }
  }

  function reinitialiserDiapositive(s, pres) {
    var copie = clone(s);
    copie.id = M.uid('slide');
    copie.elements = copie.elements || [];
    var map = reinitialiserElementIds(copie.elements);
    copie.animations = (copie.animations || []).map(function (a) {
      return Object.assign({}, clone(a), { id: M.uid('anim'), elementId: map[a.elementId] || a.elementId });
    }).filter(function (a) { return a.elementId && a.elementId !== undefined; });
    copie.comments = (copie.comments || []).map(function (c) { return Object.assign({}, clone(c), { id: M.uid('comment') }); });
    copie.linkedFrom = null;
    if (!copie.background) copie.background = M.fondDiapositive(pres);
    if (!copie.transition) copie.transition = { type: 'aucune', duration: 0.6 };
    if (!Array.isArray(copie.notes)) copie.notes = copie.notes || '';
    return copie;
  }

  async function importerDiapositives(arg) {
    if (!modifiable()) return;
    var fichiers = [];
    if (arg && arg instanceof Blob) fichiers = [arg];
    else if (Array.isArray(arg) && arg.length) fichiers = arg;
    else fichiers = await choisirFichier('.pptx,.pptm,.txt,application/vnd.openxmlformats-officedocument.presentationml.presentation', true);
    if (!fichiers.length) return;
    var total = 0, premiereId = null;
    try {
      for (var i = 0; i < fichiers.length; i++) {
        VS.toast('Import des diapositives…');
        var presImport = await lirePresentationFichier(fichiers[i]);
        var pres = etat().pres;
        var copies = presImport.slides.map(function (s) { return reinitialiserDiapositive(s, pres); });
        var idx = VS.indexSlideCourante();
        VS.muter(function () {
          if (premiereId === null && copies[0]) premiereId = copies[0].id;
          Array.prototype.splice.apply(pres.slides, [idx + 1 + total, 0].concat(copies));
        }, { cle: 'import-diapos' });
        total += copies.length;
        VS.marquerModifie();
      }
      if (premiereId) VS.allerDiapo(premiereId);
      VS.rendreTout();
      VS.toast(total + ' diapositive' + (total > 1 ? 's' : '') + ' importée' + (total > 1 ? 's' : '') + '.', 'succes');
    } catch (err) {
      VS.toast('Import impossible : ' + (err && err.message ? err.message : 'erreur inconnue'), 'erreur');
    }
  }

  // ── Images / médias ─────────────────────────────────────────
  async function insererImageSrc(src, alt) {
    if (!modifiable()) return;
    var dim = await lireImageDimensions(src);
    var p = etat().pres;
    var maxW = Math.min(520, Math.max(180, p.width - 120)), maxH = Math.min(390, Math.max(140, p.height - 120));
    var ratio = (dim.w / dim.h) || 1;
    var w = maxW, h = w / ratio;
    if (h > maxH) { h = maxH; w = h * ratio; }
    w = Math.round(w); h = Math.round(h);
    var pos = prochainePosition(w, h);
    var e = M.creerImage(src, { x: pos.x, y: pos.y, w: w, h: h, alt: alt || '' });
    ajouterElements([e], { selection: true, cle: 'insertion-image' });
    VS.toast('Image insérée.');
  }
  async function insererImageFichier(arg) {
    if (!modifiable()) return;
    var file = arg;
    if (!file || !(file instanceof Blob)) {
      var l = await choisirFichier('image/*');
      file = l[0];
    }
    if (!file) return;
    try {
      var data = await U.lireDataUrl(file);
      await insererImageSrc(data, file.name || 'Image');
    } catch (err) { VS.toast('Image impossible à lire.', 'erreur'); }
  }
  async function insererImageUrl() {
    if (!modifiable()) return;
    var url = await VS.promptTexte('Insérer une image', 'Adresse (URL) de l’image :', 'https://', { label: 'URL de l’image', valider: 'Insérer' });
    if (!url) return;
    url = String(url).trim();
    if (!/^(https?:\/\/|data:image\/)/i.test(url)) { VS.toast('URL d’image invalide.', 'erreur'); return; }
    await insererImageSrc(url, 'Image');
  }

  async function insererFichierMedia(arg) {
    if (!modifiable()) return;
    var file, type;
    if (arg && arg instanceof Blob) { file = arg; type = /^video\//.test(file.type || '') ? 'video' : 'audio'; }
    else if (arg && arg.fichier) { file = arg.fichier; type = arg.type || (/^video\//.test(file.type || '') ? 'video' : 'audio'); }
    if (!file) return;
    try {
      var data = await U.lireDataUrl(file);
      var e;
      if (type === 'video') {
        var pos = prochainePosition(480, 270);
        e = M.creerVideo(data, { x: pos.x, y: pos.y, w: 480, h: 270, autoplay: false });
      } else {
        e = M.creerAudio(data, { x: 60, y: etat().pres.height - 90, w: 110, h: 54 });
      }
      e.name = file.name || '';
      ajouterElements([e], { selection: true, cle: 'insertion-media' });
      VS.toast(type === 'video' ? 'Vidéo insérée.' : 'Audio inséré.');
    } catch (err) { VS.toast('Média impossible à lire.', 'erreur'); }
  }
  async function insererMediaFichier(type) {
    if (!modifiable()) return;
    type = type === 'audio' ? 'audio' : 'video';
    var l = await choisirFichier(type === 'video' ? 'video/*' : 'audio/*');
    if (!l[0]) return;
    await insererFichierMedia({ fichier: l[0], type: type });
  }
  async function insererVideoUrl() {
    if (!modifiable()) return;
    var url = await VS.promptTexte('Insérer une vidéo', 'Collez un lien YouTube, Vimeo, Google Drive ou l’URL directe d’une vidéo :', 'https://', { label: 'URL de la vidéo', valider: 'Insérer' });
    if (!url) return;
    url = String(url).trim();
    if (!/^(https?:\/\/|data:video\/)/i.test(url)) { VS.toast('URL de vidéo invalide.', 'erreur'); return; }
    var pos = prochainePosition(480, 270);
    var e = M.creerVideo(url, { x: pos.x, y: pos.y, w: 480, h: 270, autoplay: false });
    ajouterElements([e], { selection: true, cle: 'insertion-video' });
    VS.toast('Vidéo insérée.');
  }
  async function insererAudioUrl() {
    if (!modifiable()) return;
    var url = await VS.promptTexte('Insérer un audio', 'Adresse (URL) du fichier audio :', 'https://', { label: 'URL du fichier audio', valider: 'Insérer' });
    if (!url) return;
    url = String(url).trim();
    if (!/^(https?:\/\/|data:audio\/)/i.test(url)) { VS.toast('URL audio invalide.', 'erreur'); return; }
    var e = M.creerAudio(url, { x: 60, y: etat().pres.height - 90, w: 110, h: 54 });
    ajouterElements([e], { selection: true, cle: 'insertion-audio' });
    VS.toast('Audio inséré.');
  }

  function appliquerImageArrierePlan(src) {
    if (!modifiable() || !slide()) return;
    VS.muter(function () {
      var bg = slide().background || {};
      slide().background = Object.assign({}, M.fondDiapositive(etat().pres), bg, { type: 'image', image: src, fit: 'cover', color: bg.color || etat().pres.theme.couleurs.fond || '#ffffff' });
    }, { cle: 'fond-image' });
    VS.marquerModifie();
    if (VS.rendreTout) VS.rendreTout();
    VS.toast('Image définie comme arrière-plan.');
  }
  async function imageArrierePlan() {
    if (!modifiable()) return;
    var e = un();
    if (e && e.type === 'image' && e.src) { appliquerImageArrierePlan(e.src); return; }
    var l = await choisirFichier('image/*');
    if (!l[0]) return;
    try { appliquerImageArrierePlan(await U.lireDataUrl(l[0])); }
    catch (err) { VS.toast('Image impossible à lire.', 'erreur'); }
  }
  async function fondImageFichier() {
    if (!modifiable()) return;
    var l = await choisirFichier('image/*');
    if (!l[0]) return;
    try { appliquerImageArrierePlan(await U.lireDataUrl(l[0])); }
    catch (err) { VS.toast('Image impossible à lire.', 'erreur'); }
  }
  function fondRetirerImage() {
    if (!modifiable()) return;
    VS.appliquerFondProp('image', '');
    VS.appliquerFondProp('type', 'solid');
  }

  async function remplacerImage(cible) {
    if (!modifiable()) return;
    var e = cible && typeof cible === 'object' ? cible : (cible ? VS.elementParId(cible) : null);
    if (!e) { var s = un(); if (s && s.type === 'image') e = s; }
    if (!e) { var liste = sel().filter(function (x) { return x.type === 'image'; }); if (liste.length) e = liste[0]; }
    if (!e || e.type !== 'image') { VS.toast('Sélectionnez une image à remplacer.'); return; }
    var l = await choisirFichier('image/*');
    if (!l[0]) return;
    try {
      var data = await U.lireDataUrl(l[0]);
      VS.muter(function () {
        e.src = data;
        e.placeholder = false;
        if (!e.alt) e.alt = l[0].name || 'Image';
      }, { cle: 'remplacer-image' });
      VS.marquerModifie();
      if (VS.rendreTout) VS.rendreTout(); else if (VS.rafraichirSelection) VS.rafraichirSelection();
      VS.toast('Image remplacée.');
    } catch (err) { VS.toast('Image impossible à lire.', 'erreur'); }
  }
  function reinitialiserImage() {
    if (!modifiable()) return;
    var cibles = sel().filter(function (e) { return e.type === 'image'; });
    if (!cibles.length) return;
    VS.muter(function () {
      cibles.forEach(function (e) {
        e.crop = { top: 0, right: 0, bottom: 0, left: 0 };
        e.mask = 'none'; e.radius = 0;
        e.brightness = 100; e.contrast = 100; e.saturation = 100;
        e.grayscale = 0; e.sepia = 0; e.hue = 0; e.recolor = 'none';
        e.transparency = 0; e.reflection = false;
      });
    }, { cle: 'reset-image' });
    VS.marquerModifie();
    if (VS.rafraichirSelection) VS.rafraichirSelection(); else if (VS.rendreTout) VS.rendreTout();
    VS.toast('Réglages d’image réinitialisés.');
  }
  function masqueImage(masque) {
    if (!modifiable()) return;
    var cibles = sel().filter(function (e) { return e.type === 'image'; });
    if (!cibles.length) return;
    VS.muter(function () { cibles.forEach(function (e) { e.mask = masque || 'none'; }); }, { cle: 'masque-image' });
    VS.marquerModifie();
    if (VS.rafraichirSelection) VS.rafraichirSelection();
  }

  // ── Formes / tableaux / graphiques / diagrammes ─────────────
  function ouvrirModaleFormes() {
    if (!modifiable()) return;
    var wrap = document.createElement('div');
    wrap.innerHTML = '<div class="vs-grille-formes">' + M.FORMES.map(function (f) {
      return '<button type="button" class="vs-forme-choix" data-forme="' + esc(f.id) + '" title="' + esc(f.nom) + '">' +
        '<svg viewBox="0 0 100 100" aria-hidden="true"><path d="' + esc(R.cheminForme(f.id, 0.2)) + '"></path></svg>' +
        '<span>' + esc(f.nom) + '</span></button>';
    }).join('') + '</div>';
    var api = VS.modale({ titre: 'Formes', largeur: 'large', contenu: wrap });
    wrap.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-forme]');
      if (!b) return;
      var id = b.dataset.forme;
      var p = etat().pres;
      var w = 220, h = 150, pos = prochainePosition(w, h);
      var c1 = (theme().couleurs && theme().couleurs.accent1) || '#1a73e8';
      var e = M.creerForme(id, {
        x: pos.x, y: pos.y, w: w, h: h,
        fill: { type: 'solid', color: c1, color2: '#ffffff', angle: 90, opacity: 1 },
        stroke: { color: '#ffffff', width: 0, style: 'solid', startArrow: false, endArrow: false },
        color: '#ffffff', fontSize: 20, align: 'center', valign: 'middle'
      });
      api.fermer();
      ajouterElements([e], { selection: true, cle: 'insertion-forme' });
    });
  }

  function ouvrirModaleTableau() {
    if (!modifiable()) return;
    var wrap = document.createElement('div');
    wrap.innerHTML =
      '<div class="vs-form-ligne"><label>Nombre de lignes</label><input type="number" id="vs-tab-rows" min="1" max="30" step="1" value="3"></div>' +
      '<div class="vs-form-ligne"><label>Nombre de colonnes</label><input type="number" id="vs-tab-cols" min="1" max="20" step="1" value="3"></div>';
    VS.modale({
      titre: 'Insérer un tableau', largeur: 'etroit', contenu: wrap,
      boutons: [
        { label: 'Annuler' },
        { label: 'Insérer', classe: 'vs-btn-bleu', action: function () {
            var rows = U.borner(Math.round(num(wrap.querySelector('#vs-tab-rows').value, 3)), 1, 30);
            var cols = U.borner(Math.round(num(wrap.querySelector('#vs-tab-cols').value, 3)), 1, 20);
            var p = etat().pres;
            var w = Math.min(p.width - 120, Math.max(280, cols * 170));
            var h = Math.min(p.height - 120, Math.max(140, rows * 54 + 30));
            var pos = prochainePosition(w, h);
            var e = M.creerTable(rows, cols, { x: pos.x, y: pos.y, w: w, h: h, fontFamily: theme().polices.corps || 'Roboto', fontSize: 14 });
            ajouterElements([e], { selection: true, cle: 'insertion-tableau' });
            VS.toast('Tableau inséré.');
          } }
      ]
    });
  }

  function insererLigne(type) {
    if (!modifiable()) return;
    type = type || 'line';
    if (type === 'freehand') {
      etat().outil = 'freehand';
      if (VS.rendreBarreOutils) VS.rendreBarreOutils();
      VS.toast('Cliquez-glissez sur la diapositive pour dessiner.');
      return;
    }
    var p = etat().pres, pos;
    var opts = { x: 0, y: 0, w: 320, h: 0, color: theme().couleurs.texte || '#202124', width: 2 };
    if (type === 'fleche') { opts.endArrow = true; opts.lineType = 'line'; }
    else if (type === 'arrow') { opts.endArrow = true; opts.lineType = 'line'; }
    else if (type === 'connector') { opts.lineType = 'elbow'; }
    else if (type === 'elbow' || type === 'curved' || type === 'curve') { opts.lineType = type; opts.h = type === 'curve' ? 80 : 60; }
    else opts.lineType = 'line';
    var w = 320, h = opts.h || 0;
    pos = prochainePosition(w, Math.max(h, 20));
    opts.x = pos.x; opts.y = pos.y;
    if (type === 'connector' || type === 'elbow') { opts.w = 240; opts.h = 120; }
    var e = M.creerLigne(opts);
    ajouterElements([e], { selection: true, cle: 'insertion-ligne' });
  }

  function insererGraphique(kind) {
    if (!modifiable()) return;
    var w = 520, h = 330, pos = prochainePosition(w, h);
    var e = M.creerGraphique(kind || 'column', { x: pos.x, y: pos.y, w: w, h: h });
    e.palette = [theme().couleurs.accent1, theme().couleurs.accent2, theme().couleurs.accent3, theme().couleurs.accent4, theme().couleurs.accent5, theme().couleurs.accent6];
    ajouterElements([e], { selection: true, cle: 'insertion-graphique' });
    etat().inspecteurOnglet = 'format';
    if (VS.rendreInspecteur) VS.rendreInspecteur();
  }
  function insererDiagramme(kind) {
    if (!modifiable()) return;
    var w = 660, h = 340, pos = prochainePosition(w, h);
    var e = M.creerDiagramme(kind || 'process', { x: pos.x, y: pos.y, w: w, h: h });
    var couleurs = [theme().couleurs.accent1, theme().couleurs.accent2, theme().couleurs.accent3, theme().couleurs.accent4, theme().couleurs.accent5, theme().couleurs.accent6];
    (e.items || []).forEach(function (it, i) { if (it) it.color = couleurs[i % couleurs.length]; });
    ajouterElements([e], { selection: true, cle: 'insertion-diagramme' });
    etat().inspecteurOnglet = 'format';
    if (VS.rendreInspecteur) VS.rendreInspecteur();
  }
  function insererCamera() {
    if (!modifiable()) return;
    var w = 240, h = 170, pos = prochainePosition(w, h);
    var e = M.creerCamera({ x: pos.x, y: pos.y, w: w, h: h });
    ajouterElements([e], { selection: true, cle: 'insertion-camera' });
    if (VS.demarrerCamera) {
      try { VS.demarrerCamera(); } catch (err) {}
    }
    VS.toast('Caméra insérée — autorisez l’accès à la caméra si demandé.');
  }

  // ── Bibliothèque locale ─────────────────────────────────────
  function ouvrirBibliotheque() {
    var wrap = document.createElement('div');
    wrap.className = 'vs-biblio';
    wrap.innerHTML =
      '<div class="vs-biblio-nav">' +
      '<button type="button" data-nav="nouvelle" class="actif">' + ic('slideNew', 16) + ' Nouvelle présentation</button>' +
      '<button type="button" data-nav="scolaire">' + ic('page', 16) + ' Modèle scolaire</button>' +
      '<button type="button" data-nav="pitch">' + ic('present', 16) + ' Modèle pitch</button>' +
      '<button type="button" data-nav="importer">' + ic('upload', 16) + ' Importer un fichier…</button>' +
      '</div><div class="vs-biblio-liste" id="vs-biblio-liste"></div>';
    var api = VS.modale({ titre: 'Ouvrir une présentation', largeur: 'large', contenu: wrap, boutons: [{ label: 'Fermer' }] });
    var liste = wrap.querySelector('#vs-biblio-liste');
    function rendreListe() {
      VS.biblio.charger();
      var docs = (etat().biblio || []).filter(function (d) { return !d.trashed; });
      if (!docs.length) {
        liste.innerHTML = '<div class="vs-biblio-vide"><p>Aucune présentation enregistrée dans ce navigateur.</p>' +
          '<p class="vs-aide">Créez une nouvelle présentation ou importez un fichier PowerPoint (.pptx).</p></div>';
        return;
      }
      liste.innerHTML = docs.map(function (d) {
        var doc = null;
        try { doc = VS.biblio.lireDoc(d.id); } catch (err) {}
        var dia = '';
        if (doc && doc.slides && doc.slides[0]) {
          try {
            var node = R.rendreDiapositive(doc.slides[0], doc, { mode: 'vignette', vignette: true });
            node.style.transform = 'scale(' + (76 / (doc.width || 960)) + ')';
            dia = node.outerHTML;
          } catch (err) { dia = ''; }
        }
        return '<div class="vs-biblio-ligne" data-id="' + esc(d.id) + '">' +
          '<div class="vs-biblio-mini" data-ouvrir="' + esc(d.id) + '">' + dia + '</div>' +
          '<div class="vs-biblio-nom" data-ouvrir="' + esc(d.id) + '"><strong>' + esc(d.title || 'Présentation sans titre') + '</strong>' +
          '<span>' + esc(d.slides || 0) + ' diapositive' + ((d.slides || 0) > 1 ? 's' : '') + ' · ' + esc(U.formaterDate(d.updatedAt)) + '</span></div>' +
          '<div class="vs-biblio-actions">' +
          '<button type="button" data-dupliquer="' + esc(d.id) + '" title="Créer une copie">' + ic('duplicate', 16) + '</button>' +
          '<button type="button" data-supprimer="' + esc(d.id) + '" title="Supprimer">' + ic('trash', 16) + '</button>' +
          '</div></div>';
      }).join('');
    }
    rendreListe();
    wrap.addEventListener('click', async function (ev) {
      var nav = ev.target.closest('[data-nav]');
      if (nav) {
        var n = nav.dataset.nav;
        if (n === 'importer') { api.fermer(); importerFichier(); return; }
        if (!(await confirmerPerte())) return;
        api.fermer();
        if (n === 'nouvelle') chargerPresentation(M.nouvellePresentation('Présentation sans titre', 'moderne'));
        else chargerPresentation(M.creerPresentationModele(n));
        return;
      }
      var ouvrir = ev.target.closest('[data-ouvrir]');
      if (ouvrir) {
        var id = ouvrir.dataset.ouvrir;
        var doc = VS.biblio.lireDoc(id);
        if (!doc) { VS.toast('Présentation introuvable.', 'erreur'); rendreListe(); return; }
        if (!(await confirmerPerte())) return;
        api.fermer();
        chargerPresentation(doc, { mode: 'local' });
        return;
      }
      var dup = ev.target.closest('[data-dupliquer]');
      if (dup) {
        var copie = VS.biblio.dupliquer(dup.dataset.dupliquer);
        if (copie) { VS.toast('Copie créée : ' + copie.title, 'succes'); rendreListe(); }
        return;
      }
      var sup = ev.target.closest('[data-supprimer]');
      if (sup) {
        var docSup = VS.biblio.entree(sup.dataset.supprimer);
        var ok = await VS.confirmer('Supprimer définitivement « ' + (docSup ? docSup.title : 'cette présentation') + ' » ? Cette action est irréversible.',
          { titre: 'Supprimer la présentation', valider: 'Supprimer', danger: true });
        if (ok) { VS.biblio.supprimerDoc(sup.dataset.supprimer); rendreListe(); VS.toast('Présentation supprimée.'); }
      }
    });
  }

  // ── Historique des versions ─────────────────────────────────
  function ouvrirHistoriqueVersions() {
    var pres = etat().pres;
    if (!pres) return;
    var versions = VS.biblio.versions(pres.id);
    var indexSel = versions.length ? 0 : -1;
    var wrap = document.createElement('div');
    var api = VS.modale({
      titre: 'Historique des versions', largeur: 'large', contenu: wrap,
      boutons: [
        { label: 'Supprimer', classe: 'vs-btn-danger', gauche: true, action: function () {
            if (indexSel < 0 || !versions[indexSel]) return false;
            if (!window.confirm('Supprimer cette version ?')) return false;
            var restantes = versions.filter(function (_, i) { return i !== indexSel; });
            U.ecrireLS('vslide.versions.v1.' + pres.id, restantes);
            versions = restantes;
            indexSel = versions.length ? 0 : -1;
            rendre();
            return false;
          } },
        { label: 'Enregistrer une version', action: function () {
            var v = VS.biblio.creerVersion(pres, 'Version manuelle');
            if (v) { versions = VS.biblio.versions(pres.id); indexSel = 0; rendre(); VS.toast('Version enregistrée.', 'succes'); }
            return false;
          } },
        { label: 'Restaurer', classe: 'vs-btn-bleu', action: function () {
            if (indexSel < 0 || !versions[indexSel]) return;
            var v = versions[indexSel];
            async function restaurer() {
              var ok = await VS.confirmer('Restaurer la version « ' + v.label + ' » du ' + U.formaterDate(v.date) + ' ? La présentation actuelle sera remplacée (les modifications non enregistrées seront perdues).',
                { titre: 'Restaurer une version', valider: 'Restaurer', danger: true });
              if (!ok) return;
              var courantId = etat().pres.id;
              VS.historiquePousser('restauration de version');
              var restored = M.normaliserPresentation(clone(v.data));
              restored.id = courantId;
              etat().pres = restored;
              if (!restored.slides.some(function (s) { return s.id === etat().slideId; })) {
                etat().slideId = restored.slides[0] ? restored.slides[0].id : null;
              }
              etat().selection = []; etat().editing = null; etat().inspecteurOnglet = null;
              VS.marquerModifie();
              if (VS.rendreTout) VS.rendreTout();
              api.fermer();
              VS.toast('Version restaurée.', 'succes');
            }
            restaurer();
          } },
        { label: 'Fermer' }
      ]
    });
    function rendre() {
      if (!versions.length) {
        wrap.innerHTML = '<div class="vs-biblio-vide"><p>Aucune version enregistrée pour cette présentation.</p>' +
          '<p class="vs-aide">Utilisez « Enregistrer une version » pour créer un instantané restaurable (10 versions maximum, stockées dans ce navigateur).</p></div>';
        return;
      }
      if (indexSel < 0 || indexSel >= versions.length) indexSel = 0;
      var html = '<div class="vs-versions"><div class="vs-versions-liste">' + versions.map(function (v, i) {
        return '<button type="button" class="vs-version-ligne' + (i === indexSel ? ' actif' : '') + '" data-version="' + i + '">' +
          esc(v.label || 'Version') + '<small>' + esc(U.formaterDate(v.date)) + ' · ' + esc(v.slides || 0) + ' diapositives</small></button>';
      }).join('') + '</div><div class="vs-version-apercu" id="vs-version-apercu"></div></div>';
      wrap.innerHTML = html;
      var apercu = wrap.querySelector('#vs-version-apercu');
      var v = versions[indexSel];
      if (v && v.data && v.data.slides && v.data.slides[0]) {
        try {
          var node = R.rendreDiapositive(v.data.slides[0], v.data, { mode: 'presentation' });
          var largeur = Math.max(360, Math.min(540, (apercu.clientWidth || 560) - 40));
          var echelle = largeur / (v.data.width || 960);
          node.style.transformOrigin = 'top left';
          node.style.transform = 'scale(' + echelle + ')';
          var cadre = document.createElement('div');
          cadre.style.width = Math.round((v.data.width || 960) * echelle) + 'px';
          cadre.style.height = Math.round((v.data.height || 540) * echelle) + 'px';
          cadre.appendChild(node);
          apercu.appendChild(cadre);
        } catch (err) { apercu.textContent = 'Aperçu indisponible'; }
      }
      Array.prototype.forEach.call(wrap.querySelectorAll('[data-version]'), function (b) {
        b.addEventListener('click', function () { indexSel = parseInt(b.dataset.version, 10) || 0; rendre(); });
      });
    }
    rendre();
  }

  // ── Caractères spéciaux ─────────────────────────────────────
  var CARACTERES_SPECIAUX = [
    '«', '»', '‹', '›', '“', '”', '‘', '’', '…', '—', '–', '•', '·', '°', '±', '×', '÷', '≠', '≈', '≤', '≥', '∞', '√', '∑', '∏',
    'π', 'µ', 'Ω', '€', '£', '$', '¥', '¢', '©', '®', '™', '§', '¶', '†', '‡', '←', '→', '↑', '↓', '↔', '⇒', '⇔', '✓', '✔',
    '✗', '✘', '★', '☆', '♥', '♦', '♣', '♠', '♪', '♫', '☀', '☁', '☂', '☎', '☑', '☒', '✉', '✏', '✂', '⌘', '⌥', '⇧', '↵', '⌫',
    '½', '¼', '¾', '⅓', '⅔', '¹', '²', '³', 'α', 'β', 'γ', 'δ', 'λ', 'θ', 'Σ', 'Δ', '∫', '∂', '∅', '∈', '∉', '∩', '∪', '⊂', '⊃'
  ];
  function copierTexte(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).catch(function () {});
      return;
    }
    try {
      var ta = document.createElement('textarea');
      ta.value = txt; ta.style.position = 'fixed'; ta.style.left = '-9999px';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    } catch (err) {}
  }
  function ouvrirCaracteresSpeciaux() {
    var wrap = document.createElement('div');
    wrap.innerHTML = '<div class="vs-grille-speciaux">' + CARACTERES_SPECIAUX.map(function (c) {
      return '<button type="button" data-car="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('') + '</div><p class="vs-aide">Cliquez sur un caractère pour l’insérer dans le texte en cours d’édition, ou le copier dans le presse-papiers.</p>';
    VS.modale({ titre: 'Caractères spéciaux', largeur: 'moyen', contenu: wrap, boutons: [{ label: 'Fermer' }] });
    wrap.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-car]');
      if (!b) return;
      var ch = b.dataset.car;
      if (etat().editing) {
        try { document.execCommand('insertText', false, ch); } catch (err) {}
        VS.toast('Caractère inséré.');
      } else {
        copierTexte(ch);
        VS.toast('Caractère « ' + ch + ' » copié dans le presse-papiers.');
      }
    });
  }

  // ── Préférences ─────────────────────────────────────────────
  function ouvrirPreferences() {
    var p = etat().prefs || VS.prefs.charger();
    var wrap = document.createElement('div');
    wrap.innerHTML =
      '<label class="vs-case"><input type="checkbox" id="vs-pref-autosave"' + (p.autosave !== false ? ' checked' : '') + '><span>Enregistrement automatique dans le navigateur (mode local)</span></label>' +
      '<label class="vs-case"><input type="checkbox" id="vs-pref-verif"' + (p.verificationAuto ? ' checked' : '') + '><span>Vérifier l’orthographe automatiquement à l’ouverture des outils</span></label>' +
      '<label class="vs-case"><input type="checkbox" id="vs-pref-film"' + (p.vueFilmstrip !== false ? ' checked' : '') + '><span>Afficher le volet des diapositives</span></label>' +
      '<label class="vs-case"><input type="checkbox" id="vs-pref-insp"' + (p.vueInspecteur !== false ? ' checked' : '') + '><span>Afficher l’inspecteur de format</span></label>' +
      '<div class="vs-form-ligne" style="margin-top:12px"><label>Pas de la grille (px)</label><input type="number" id="vs-pref-grid" min="2" max="100" step="1" value="' + esc(U.num(p.gridSize, 10)) + '"></div>';
    VS.modale({
      titre: 'Préférences', largeur: 'etroit', contenu: wrap,
      boutons: [
        { label: 'Annuler' },
        { label: 'Enregistrer', classe: 'vs-btn-bleu', action: function () {
            p = etat().prefs || VS.prefs.defaut();
            p.autosave = wrap.querySelector('#vs-pref-autosave').checked;
            p.verificationAuto = wrap.querySelector('#vs-pref-verif').checked;
            p.vueFilmstrip = wrap.querySelector('#vs-pref-film').checked;
            p.vueInspecteur = wrap.querySelector('#vs-pref-insp').checked;
            p.gridSize = U.borner(Math.round(num(wrap.querySelector('#vs-pref-grid').value, 10)), 2, 100);
            etat().prefs = p;
            VS.prefs.sauver();
            etat().filmstripVisible = p.vueFilmstrip;
            etat().inspecteurVisible = p.vueInspecteur;
            if (etat().pres) { etat().pres.settings.gridSize = p.gridSize; }
            if (VS.rendreTout) VS.rendreTout();
            VS.toast('Préférences enregistrées.', 'succes');
          } }
      ]
    });
  }

  // ── Rechercher et remplacer ─────────────────────────────────
  function echapperRegex(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function remplacerDansHtml(html, q, remplacement, sensibleCasse, tous) {
    if (!q) return { html: html, n: 0, remplaces: 0 };
    var re = new RegExp(echapperRegex(q), sensibleCasse ? 'g' : 'gi');
    var n = 0, remplaces = 0;
    var src = String(html == null ? '' : html);
    var out = src.replace(/(<[^>]*>)|([^<]+)/g, function (m, tag, texte) {
      if (tag) return tag;
      return texte.replace(re, function (trouve) {
        n++;
        if (tous || remplaces === 0) { remplaces++; return remplacement; }
        return trouve;
      });
    });
    return { html: out, n: n, remplaces: remplaces };
  }
  function champsRecherche(portee) {
    var pres = etat().pres, out = [];
    var slides = portee === 'courante' ? [slide()] : pres.slides;
    slides.forEach(function (s) {
      (s.elements || []).forEach(function (e) {
        if (e.type === 'table') {
          (e.cells || []).forEach(function (cel, idx) {
            if (cel && typeof cel === 'object' && cel.html) out.push({
              slideId: s.id, elId: e.id, cellIdx: idx, kind: 'cell',
              get: function () { return cel.html || ''; }, set: function (v) { cel.html = v; }
            });
          });
        } else if (e.type === 'text' || e.type === 'shape') {
          out.push({ slideId: s.id, elId: e.id, cellIdx: -1, kind: 'elem', get: function () { return e.html || ''; }, set: function (v) { e.html = v; } });
        } else if (e.type === 'chart') {
          (e.data || []).forEach(function (d) {
            if (d && d.label) out.push({ slideId: s.id, elId: e.id, cellIdx: -1, kind: 'chart', get: function () { return String(d.label); }, set: function (v) { d.label = v; } });
          });
        }
      });
      if (s.notes) out.push({ slideId: s.id, elId: null, cellIdx: -1, kind: 'notes', get: function () { return String(s.notes); }, set: function (v) { s.notes = v; } });
    });
    return out;
  }
  function ouvrirRechercherRemplacer() {
    if (!etat().pres) return;
    var wrap = document.createElement('div');
    wrap.innerHTML =
      '<div class="vs-form-ligne"><label>Rechercher</label><input type="text" id="vs-fr-q" placeholder="Texte à rechercher…"></div>' +
      '<div class="vs-form-ligne"><label>Remplacer par</label><input type="text" id="vs-fr-r" placeholder="Nouveau texte"></div>' +
      '<div class="vs-form-ligne"><label>Portée</label><select id="vs-fr-portee"><option value="toutes">Toutes les diapositives</option><option value="courante">Diapositive actuelle</option></select></div>' +
      '<label class="vs-case"><input type="checkbox" id="vs-fr-casse"><span>Respecter la casse</span></label>' +
      '<p class="vs-fr-info" id="vs-fr-info">Saisissez un texte à rechercher.</p>';
    var index = 0;
    var api = VS.modale({
      titre: 'Rechercher et remplacer', largeur: 'moyen', contenu: wrap,
      boutons: [
        { label: 'Tout remplacer', action: function () { toutRemplacer(); return false; } },
        { label: 'Remplacer', action: function () { remplacer(); return false; } },
        { label: 'Suivant', classe: 'vs-btn-bleu', action: function () { suivant(); return false; } },
        { label: 'Fermer' }
      ]
    });
    var qEl = wrap.querySelector('#vs-fr-q'), rEl = wrap.querySelector('#vs-fr-r');
    var porteeEl = wrap.querySelector('#vs-fr-portee'), casseEl = wrap.querySelector('#vs-fr-casse'), info = wrap.querySelector('#vs-fr-info');
    function parametres() { return { q: qEl.value, remp: rEl.value, sensible: casseEl.checked, portee: porteeEl.value }; }
    function analyser() {
      var p = parametres();
      if (!p.q) { info.textContent = 'Saisissez un texte à rechercher.'; return { champs: [], total: 0, p: p }; }
      var champs = champsRecherche(p.portee);
      var re = new RegExp(echapperRegex(p.q), p.sensible ? 'g' : 'gi');
      var total = 0;
      var avec = champs.map(function (c) {
        var m = c.get().match(re);
        var n = m ? m.length : 0;
        total += n;
        return { c: c, n: n };
      }).filter(function (x) { return x.n > 0; });
      return { champs: avec, total: total, p: p };
    }
    function majInfo(msg) {
      var a = analyser();
      if (!a.p.q) { info.textContent = 'Saisissez un texte à rechercher.'; return a; }
      info.textContent = msg || (a.total ? (a.total + ' occurrence' + (a.total > 1 ? 's' : '') + ' trouvée' + (a.total > 1 ? 's' : '') + ' dans ' + a.champs.length + ' zone' + (a.champs.length > 1 ? 's' : '') + '.') : 'Aucune occurrence trouvée.');
      return a;
    }
    function selectionnerChamp(x) {
      if (!x) return;
      var s = VS.slideParId(x.c.slideId);
      if (s && etat().slideId !== x.c.slideId) VS.allerDiapo(x.c.slideId, { force: true });
      if (x.c.elId) {
        try { VS.selectionner([x.c.elId]); } catch (err) {}
      }
    }
    function suivant() {
      var a = majInfo();
      if (!a.total) return;
      if (index >= a.champs.length) index = 0;
      selectionnerChamp(a.champs[index]);
      info.textContent = 'Occurrence ' + (index + 1) + ' sur ' + a.champs.length + ' : diapositive ' + (VS.indexSlideCourante() + 1) + '.';
      index = (index + 1) % a.champs.length;
    }
    function remplacer() {
      var p = parametres();
      var a = majInfo();
      if (!p.q || !a.total) return;
      var champ = a.champs[index >= a.champs.length ? 0 : index];
      if (!champ) champ = a.champs[0];
      var res = remplacerDansHtml(champ.c.get(), p.q, p.remp, p.sensible, false);
      if (!res.remplaces) return;
      VS.muter(function () { champ.c.set(res.html); }, { cle: 'rechercher-remplacer' });
      VS.marquerModifie();
      if (VS.rendreTout) VS.rendreTout(); else if (VS.rafraichirSelection) VS.rafraichirSelection();
      selectionnerChamp(champ);
      majInfo('1 occurrence remplacée.');
    }
    function toutRemplacer() {
      var p = parametres();
      if (!p.q) return;
      var champs = champsRecherche(p.portee);
      var total = 0;
      VS.muter(function () {
        champs.forEach(function (c) {
          var res = remplacerDansHtml(c.get(), p.q, p.remp, p.sensible, true);
          if (res.remplaces) { c.set(res.html); total += res.remplaces; }
        });
      }, { cle: 'tout-remplacer' });
      if (total) { VS.marquerModifie(); if (VS.rendreTout) VS.rendreTout(); }
      majInfo(total ? (total + ' occurrence' + (total > 1 ? 's' : '') + ' remplacée' + (total > 1 ? 's' : '') + '.') : 'Aucune occurrence trouvée.');
      index = 0;
    }
    qEl.addEventListener('input', function () { index = 0; majInfo(); });
    porteeEl.addEventListener('change', function () { index = 0; majInfo(); });
    casseEl.addEventListener('change', function () { index = 0; majInfo(); });
    qEl.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); suivant(); } });
  }

  // ── Orthographe ─────────────────────────────────────────────
  var CLE_DICO_PERSO = 'vslide.dictionnaire.v1';
  function dictionnairePerso() {
    var l = U.chargerLS(CLE_DICO_PERSO, []);
    return Array.isArray(l) ? l : [];
  }
  function verifierOrthographe() {
    var pres = etat().pres;
    if (!pres) return;
    var perso = {};
    dictionnairePerso().forEach(function (m) { perso[String(m).toLowerCase()] = true; });
    var inconnus = {};
    var reMot = /[A-Za-zÀ-ÖØ-öø-ÿŒœ]{3,}/g;
    function analyserTexte(txt, numSlide) {
      var mots = String(txt || '').match(reMot) || [];
      mots.forEach(function (mot) {
        if (/^[A-ZÀ-ÖØ-Þ]{2,}$/.test(mot)) return; // sigles
        var cle = mot.toLowerCase();
        if (M.DICTIONNAIRE[cle] || perso[cle]) return;
        if (!inconnus[cle]) inconnus[cle] = { mot: mot, slides: {}, n: 0 };
        inconnus[cle].slides[numSlide] = true;
        inconnus[cle].n++;
      });
    }
    pres.slides.forEach(function (s, i) {
      (s.elements || []).forEach(function (e) {
        if (e.hidden) return;
        if (e.type === 'table') (e.cells || []).forEach(function (c) { if (c && c.html) analyserTexte(R.texteDeHtml(c.html), i + 1); });
        else if (e.type === 'text' || e.type === 'shape') analyserTexte(R.texteDeHtml(e.html || ''), i + 1);
        else if (e.type === 'chart') { analyserTexte(e.title || '', i + 1); (e.data || []).forEach(function (d) { analyserTexte(d && d.label, i + 1); }); }
        else if (e.type === 'diagram') { analyserTexte(e.title || '', i + 1); (e.items || []).forEach(function (it) { analyserTexte(it && it.label, i + 1); analyserTexte(it && it.description, i + 1); }); }
      });
      analyserTexte(s.notes || '', i + 1);
    });
    var liste = Object.keys(inconnus).sort().map(function (k) { return inconnus[k]; });
    var wrap = document.createElement('div');
    if (!liste.length) {
      wrap.innerHTML = '<div class="vs-biblio-vide"><p>Aucune faute d’orthographe détectée.</p><p class="vs-aide">Le dictionnaire intégré couvre les mots français et anglais les plus courants, ainsi que votre dictionnaire personnel.</p></div>';
      VS.modale({ titre: 'Vérifier l’orthographe', largeur: 'moyen', contenu: wrap, boutons: [{ label: 'Fermer' }] });
      return;
    }
    wrap.innerHTML = '<p>' + liste.length + ' mot' + (liste.length > 1 ? 's' : '') + ' inconnu' + (liste.length > 1 ? 's' : '') + ' du dictionnaire :</p>' +
      '<div class="vs-ortho-liste">' + liste.map(function (x) {
        var nums = Object.keys(x.slides).join(', ');
        return '<div class="vs-ortho-ligne"><strong>' + esc(x.mot) + '</strong><span>diapositive' + (Object.keys(x.slides).length > 1 ? 's' : '') + ' ' + esc(nums) + ' · ' + x.n + ' occurrence' + (x.n > 1 ? 's' : '') + '</span></div>';
      }).join('') + '</div>';
    VS.modale({
      titre: 'Vérifier l’orthographe', largeur: 'moyen', contenu: wrap,
      boutons: [
        { label: 'Ajouter au dictionnaire personnel', action: function () {
            var l = dictionnairePerso().concat(liste.map(function (x) { return x.mot.toLowerCase(); }));
            U.ecrireLS(CLE_DICO_PERSO, l.slice(-500));
            VS.toast('Mots ajoutés au dictionnaire personnel.', 'succes');
          } },
        { label: 'Fermer', classe: 'vs-btn-bleu' }
      ]
    });
  }

  // ── Nombre de mots ──────────────────────────────────────────
  function nombreDeMots() {
    var pres = etat().pres;
    if (!pres) return;
    var mots = 0, carAvec = 0, carSans = 0;
    function compter(txt) {
      var t = String(txt || '');
      var m = t.match(/[A-Za-zÀ-ÖØ-öø-ÿŒœ0-9]+(?:['’\-][A-Za-zÀ-ÖØ-öø-ÿŒœ0-9]+)*/g);
      mots += m ? m.length : 0;
      carAvec += t.length;
      carSans += t.replace(/\s/g, '').length;
    }
    pres.slides.forEach(function (s) {
      (s.elements || []).forEach(function (e) {
        if (e.hidden) return;
        if (e.type === 'table') (e.cells || []).forEach(function (c) { if (c && c.html) compter(R.texteDeHtml(c.html)); });
        else if (e.type === 'chart') { compter(e.title || ''); (e.data || []).forEach(function (d) { if (d) { compter(d.label); compter(d.value); } }); }
        else if (e.type === 'diagram') { compter(e.title || ''); (e.items || []).forEach(function (it) { if (it) { compter(it.label); compter(it.description); } }); }
        else if (e.html) compter(R.texteDeHtml(e.html));
      });
      compter(s.notes || '');
    });
    var minutes = Math.max(1, Math.round(mots / 200));
    var wrap = document.createElement('div');
    wrap.innerHTML = '<div class="vs-stats"><div class="vs-stat"><strong>' + pres.slides.length + '</strong><span>Diapositives</span></div>' +
      '<div class="vs-stat"><strong>' + mots + '</strong><span>Mots</span></div>' +
      '<div class="vs-stat"><strong>' + carAvec + '</strong><span>Caractères (espaces inclus)</span></div>' +
      '<div class="vs-stat"><strong>' + carSans + '</strong><span>Caractères (sans espaces)</span></div>' +
      '<div class="vs-stat"><strong>~' + minutes + ' min</strong><span>Temps de lecture estimé</span></div></div>';
    VS.modale({ titre: 'Nombre de mots', largeur: 'moyen', contenu: wrap, boutons: [{ label: 'Fermer', classe: 'vs-btn-bleu' }] });
  }

  // ── Éditeur de données graphique / diagramme ────────────────
  function ouvrirEditeurDonnees(e) {
    if (!e || !modifiable()) return;
    if (e.type === 'chart') {
      var wrap = document.createElement('div');
      var lignes = (e.data || [{ label: '', value: 0 }]).map(function (d, i) {
        return '<div class="vs-ligne-donnee" data-row="' + i + '"><input type="text" class="ed-label" value="' + esc(d.label || '') + '" placeholder="Libellé">' +
          '<input type="number" class="ed-value" value="' + esc(num(d.value, 0)) + '" placeholder="Valeur">' +
          '<button type="button" class="vs-bouton-icone ed-suppr" title="Supprimer la ligne">' + ic('close', 16) + '</button></div>';
      }).join('');
      wrap.innerHTML = '<div class="vs-form-ligne"><label>Titre du graphique</label><input type="text" id="vs-ed-titre" value="' + esc(e.title || '') + '"></div>' +
        '<div class="vs-form-ligne"><label>Données</label><div id="vs-ed-lignes">' + lignes + '</div>' +
        '<div><button type="button" class="vs-btn vs-btn-petit" id="vs-ed-ajouter">' + ic('plus', 14) + ' Ajouter une ligne</button></div></div>';
      var api = VS.modale({
        titre: 'Modifier les données du graphique', largeur: 'moyen', contenu: wrap,
        boutons: [
          { label: 'Annuler' },
          { label: 'Appliquer', classe: 'vs-btn-bleu', action: function () {
              var titre = wrap.querySelector('#vs-ed-titre').value;
              var data = [];
              Array.prototype.forEach.call(wrap.querySelectorAll('#vs-ed-lignes .vs-ligne-donnee'), function (row) {
                data.push({ label: row.querySelector('.ed-label').value, value: num(row.querySelector('.ed-value').value, 0) });
              });
              if (!data.length) data.push({ label: 'Série 1', value: 0 });
              VS.muter(function () { e.title = titre; e.data = data; }, { cle: 'chart-donnees' });
              VS.marquerModifie();
              if (VS.rendreTout) VS.rendreTout();
            } }
        ]
      });
      wrap.addEventListener('click', function (ev) {
        var sup = ev.target.closest('.ed-suppr');
        if (sup) {
          var row = sup.closest('.vs-ligne-donnee');
          if (wrap.querySelectorAll('#vs-ed-lignes .vs-ligne-donnee').length <= 1) { VS.toast('Au moins une ligne est nécessaire.'); return; }
          row.remove();
          return;
        }
        if (ev.target.closest('#vs-ed-ajouter')) {
          var n = wrap.querySelectorAll('#vs-ed-lignes .vs-ligne-donnee').length;
          var div = document.createElement('div');
          div.className = 'vs-ligne-donnee';
          div.innerHTML = '<input type="text" class="ed-label" value="Série ' + (n + 1) + '" placeholder="Libellé">' +
            '<input type="number" class="ed-value" value="0" placeholder="Valeur">' +
            '<button type="button" class="vs-bouton-icone ed-suppr" title="Supprimer la ligne">' + ic('close', 16) + '</button>';
          wrap.querySelector('#vs-ed-lignes').appendChild(div);
        }
      });
      return;
    }
    if (e.type === 'diagram') {
      var wrapD = document.createElement('div');
      var items = (e.items || []).map(function (it, i) {
        return '<div class="vs-item-diagramme" data-row="' + i + '">' +
          '<input type="text" class="ed-label" value="' + esc(it.label || '') + '" placeholder="Libellé">' +
          '<input type="text" class="ed-desc" value="' + esc(it.description || '') + '" placeholder="Description">' +
          '<input type="color" class="ed-color" value="' + esc(it.color || '#4285f4') + '" title="Couleur">' +
          '<button type="button" class="vs-bouton-icone ed-suppr" title="Supprimer">' + ic('close', 16) + '</button></div>';
      }).join('');
      wrapD.innerHTML = '<div class="vs-form-ligne"><label>Titre du diagramme</label><input type="text" id="vs-ed-titre" value="' + esc(e.title || '') + '"></div>' +
        '<div class="vs-form-ligne"><label>Éléments</label><div id="vs-ed-items">' + items + '</div>' +
        '<div><button type="button" class="vs-btn vs-btn-petit" id="vs-ed-ajouter">' + ic('plus', 14) + ' Ajouter un élément</button></div></div>';
      VS.modale({
        titre: 'Modifier les données du diagramme', largeur: 'moyen', contenu: wrapD,
        boutons: [
          { label: 'Annuler' },
          { label: 'Appliquer', classe: 'vs-btn-bleu', action: function () {
              var titre = wrapD.querySelector('#vs-ed-titre').value;
              var arr = [];
              Array.prototype.forEach.call(wrapD.querySelectorAll('#vs-ed-items .vs-item-diagramme'), function (row) {
                arr.push({ label: row.querySelector('.ed-label').value, description: row.querySelector('.ed-desc').value, color: row.querySelector('.ed-color').value });
              });
              if (!arr.length) arr.push({ label: 'Élément 1', description: '', color: '#4285f4' });
              VS.muter(function () { e.title = titre; e.items = arr; }, { cle: 'diagram-donnees' });
              VS.marquerModifie();
              if (VS.rendreTout) VS.rendreTout();
            } }
        ]
      });
      wrapD.addEventListener('click', function (ev) {
        var sup = ev.target.closest('.ed-suppr');
        if (sup) {
          var row = sup.closest('.vs-item-diagramme');
          if (wrapD.querySelectorAll('#vs-ed-items .vs-item-diagramme').length <= 1) { VS.toast('Au moins un élément est nécessaire.'); return; }
          row.remove();
          return;
        }
        if (ev.target.closest('#vs-ed-ajouter')) {
          var n = wrapD.querySelectorAll('#vs-ed-items .vs-item-diagramme').length;
          var div = document.createElement('div');
          div.className = 'vs-item-diagramme';
          div.innerHTML = '<input type="text" class="ed-label" value="Élément ' + (n + 1) + '" placeholder="Libellé">' +
            '<input type="text" class="ed-desc" value="" placeholder="Description">' +
            '<input type="color" class="ed-color" value="#4285f4" title="Couleur">' +
            '<button type="button" class="vs-bouton-icone ed-suppr" title="Supprimer">' + ic('close', 16) + '</button>';
          wrapD.querySelector('#vs-ed-items').appendChild(div);
        }
      });
      return;
    }
    etat().inspecteurOnglet = 'format';
    if (VS.rendreInspecteur) VS.rendreInspecteur();
  }
  VS.ouvrirEditeurDonnees = ouvrirEditeurDonnees;

  // ── Helpers d'édition ───────────────────────────────────────
  function elementsModifiables() {
    return sel().filter(function (e) { return e && !e.locked; });
  }
  function rafraichir(opts) {
    opts = opts || {};
    if (opts.tout) { if (VS.rendreTout) VS.rendreTout(); return; }
    if (VS.rafraichirSelection) VS.rafraichirSelection();
    if (opts.filmstrip !== false && VS.rendreFilmstrip) VS.rendreFilmstrip();
  }
  function appliquerSelection(fn, cle, opts) {
    opts = opts || {};
    if (!modifiable()) return [];
    var cibles = elementsModifiables();
    if (!cibles.length) return [];
    VS.muter(function () { cibles.forEach(fn); }, { cle: cle });
    rafraichir(opts);
    return cibles;
  }
  function editeurActif() {
    var h = $('vs-diapositive-active');
    if (!h) return null;
    var a = document.activeElement;
    if (a && a.closest && a.closest('#vs-diapositive-active') &&
        (a.classList.contains('en-edition') || a.classList.contains('cellule-edition'))) return a;
    return h.querySelector('.cellule-edition') || h.querySelector('.en-edition');
  }
  function synchroniserEdition(node) {
    if (!node) return;
    var e = un();
    if (!e) return;
    if (node.classList.contains('cellule-edition')) {
      var td = node.closest('td[data-cellule]');
      if (td && e.cells) {
        var p = String(td.dataset.cellule).split(':');
        var idx = num(p[0]) * num(e.cols, 1) + num(p[1]);
        if (e.cells[idx]) e.cells[idx].html = node.innerHTML;
      }
    } else if (e.type === 'text' || e.type === 'shape') {
      e.html = node.innerHTML;
    }
    VS.marquerModifie();
  }
  function ancreMenu(nom) {
    return document.querySelector('#vs-barre-outils [data-action="' + nom + '"]') ||
      document.querySelector('#vs-menus .vs-menu-btn') ||
      document.getElementById('vs-barre-outils') ||
      document.getElementById('vs-entete') ||
      document.body;
  }
  function texteSimpleDeSelection() {
    var e = un();
    if (!e) return '';
    return R.texteDeHtml(e.html || '');
  }

  // ── Presse-papiers / édition ────────────────────────────────
  function copierSelection() {
    var cibles = sel();
    if (!cibles.length) return;
    etat().clipboard = { type: 'elements', elements: clone(cibles) };
    if (VS.rendreBarreOutils) VS.rendreBarreOutils();
    VS.toast(cibles.length + ' élément' + (cibles.length > 1 ? 's' : '') + ' copié' + (cibles.length > 1 ? 's' : '') + '.');
  }
  function couperSelection() {
    if (!modifiable()) return;
    var cibles = elementsModifiables();
    if (!cibles.length) return;
    etat().clipboard = { type: 'elements', elements: clone(cibles) };
    supprimerSelection();
  }
  function collerElements() {
    if (!modifiable()) return;
    if (!etat().clipboard || etat().clipboard.type !== 'elements') return;
    ajouterElements(etat().clipboard.elements, { decalage: 16, cle: 'coller' });
  }
  function collerTexte(txt) {
    if (!modifiable()) return;
    var s = String(txt == null ? '' : txt);
    if (etat().editing) {
      try { document.execCommand('insertText', false, s); } catch (err) {}
      var node = editeurActif();
      if (node) synchroniserEdition(node);
      return;
    }
    var lignes = s.replace(/\r\n?/g, '\n').split('\n');
    var html = lignes.map(function (l) { return esc(l); }).join('<br>');
    var w = Math.min(600, Math.max(240, Math.max.apply(null, lignes.map(function (l) { return l.length; })) * 11 + 24));
    var h = Math.max(56, lignes.length * 30 + 16);
    var pos = prochainePosition(w, h);
    var p = etat().pres;
    var e = M.creerTexte(html, {
      x: pos.x, y: pos.y, w: w, h: h, fontSize: 20,
      fontFamily: p.theme.polices.corps || 'Roboto', color: p.theme.couleurs.texte || '#202124', valign: 'top'
    });
    e.padding = 4;
    ajouterElements([e], { selection: true, cle: 'coller-texte' });
  }
  function supprimerSelection() {
    if (!modifiable()) return;
    var cibles = elementsModifiables();
    if (!cibles.length) return;
    var ids = {};
    cibles.forEach(function (e) { ids[e.id] = true; });
    var s = slide();
    VS.muter(function () {
      s.elements = s.elements.filter(function (e) { return !ids[e.id]; });
      if (Array.isArray(s.animations)) s.animations = s.animations.filter(function (a) { return !ids[a.elementId]; });
    }, { cle: 'supprimer' });
    etat().selection = etat().selection.filter(function (id) { return !ids[id]; });
    etat().editing = null;
    if (VS.rendreTout) VS.rendreTout();
  }
  function dupliquerSelection() {
    if (!modifiable()) return;
    var cibles = sel();
    if (!cibles.length) return;
    ajouterElements(cibles, { decalage: 16, cle: 'dupliquer' });
    VS.toast('Élément' + (cibles.length > 1 ? 's' : '') + ' dupliqué' + (cibles.length > 1 ? 's' : '') + '.');
  }
  function toutSelectionner() {
    var s = slide();
    if (!s) return;
    var ids = (s.elements || []).filter(function (e) { return !e.hidden; }).map(function (e) { return e.id; });
    if (!ids.length) return;
    VS.selectionner(ids);
  }
  function deplacerSelection(delta) {
    if (!modifiable() || !delta) return;
    var cibles = elementsModifiables();
    if (!cibles.length) return;
    var dx = num(delta.dx), dy = num(delta.dy);
    VS.muter(function () {
      cibles.forEach(function (e) {
        e.x = Math.round((num(e.x) + dx) * 100) / 100;
        e.y = Math.round((num(e.y) + dy) * 100) / 100;
      });
    }, { cle: 'deplacer-selection' });
    if (VS.rafraichirSelection) VS.rafraichirSelection();
  }

  // ── Style de texte ──────────────────────────────────────────
  function styleTexte(prop) {
    if (!modifiable()) return;
    var etatCourant = etat();
    if (etatCourant.editing) {
      var node = editeurActif();
      var cmds = { bold: 'bold', italic: 'italic', underline: 'underline', strike: 'strikeThrough', superscript: 'superscript', subscript: 'subscript' };
      if (node && cmds[prop]) {
        try {
          if (VS.restaurerSelectionEdition) VS.restaurerSelectionEdition(node);
          if (document.execCommand(cmds[prop], false, null)) {
            synchroniserEdition(node);
            if (VS.rendreBarreOutils) VS.rendreBarreOutils();
            if (VS.rendreInspecteur) VS.rendreInspecteur();
            return;
          }
        } catch (err) {}
      }
    }
    if (etatCourant.editing && etatCourant.editing.cell) {
      var te = un();
      if (te && te.type === 'table') {
        var pp = String(etatCourant.editing.cell).split(':');
        var idx = num(pp[0]) * num(te.cols, 1) + num(pp[1]);
        var cel = te.cells && te.cells[idx];
        if (cel && (prop === 'bold' || prop === 'italic' || prop === 'underline' || prop === 'strike')) {
          VS.appliquerCellule(prop, !cel[prop]);
          return;
        }
      }
    }
    var propBool = { bold: true, italic: true, underline: true, strike: true, superscript: true, subscript: true };
    if (propBool[prop]) {
      var cssProp = {
        bold: ['font-weight'], italic: ['font-style'],
        underline: ['text-decoration', 'text-decoration-line'], strike: ['text-decoration', 'text-decoration-line'],
        superscript: ['vertical-align'], subscript: ['vertical-align']
      }[prop];
      appliquerSelection(function (e) {
        if (e.type !== 'text' && e.type !== 'shape') return;
        if (prop === 'superscript' && !e.superscript) e.subscript = false;
        if (prop === 'subscript' && !e.subscript) e.superscript = false;
        e[prop] = !e[prop];
        if (e.html && cssProp && VS.R && VS.R.retirerStylesHtml) e.html = VS.R.retirerStylesHtml(e.html, cssProp);
      }, 'style:' + prop, { filmstrip: false });
    }
  }
  function appliquerTypo(prop, valeur, opts) {
    if (!modifiable()) return;
    if (etat().editing && etat().editing.cell) {
      var te = un();
      if (te && te.type === 'table') {
        var pp = String(etat().editing.cell).split(':');
        var idx = num(pp[0]) * num(te.cols, 1) + num(pp[1]);
        var cel = te.cells && te.cells[idx];
        if (cel && ['color', 'highlight', 'fontSize', 'fontFamily', 'italic', 'bold', 'underline', 'strike'].indexOf(prop) >= 0) {
          var mapProp = prop === 'highlight' ? 'fill' : null;
          if (mapProp) return;
          VS.appliquerCellule(prop, valeur);
          return;
        }
      }
    }
    VS.appliquerPropElement(prop, valeur);
  }
  function liste(arg) {
    if (!modifiable()) return;
    var mode = arg === 'ol' ? 'ol' : (arg === 'ul' ? 'ul' : 'none');
    var etaitEdition = etat().editing;
    var modifie = false;
    VS.muter(function () {
      sel().forEach(function (e) {
        if (e.locked) return;
        if (e.type !== 'text' && e.type !== 'shape') return;
        var lignes = R.texteDeHtml(e.html || '').replace(/\r\n?/g, '\n').split('\n');
        if (!lignes.length) lignes = [''];
        if (mode === 'none') {
          e.html = lignes.map(function (l) { return esc(l); }).join('<br>');
          e.bullet = null;
        } else {
          var contenu = lignes.filter(function (l, i, arr) { return l.length || arr.length === 1; });
          if (!contenu.length) contenu = [''];
          e.html = '<' + mode + '>' + contenu.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</' + mode + '>';
          e.bullet = mode;
        }
        modifie = true;
      });
    }, { cle: 'liste' });
    if (!modifie) return;
    if (VS.rendreCanvas) VS.rendreCanvas({ focusEdition: Boolean(etaitEdition) });
    if (VS.rendreInspecteur) VS.rendreInspecteur();
    if (VS.rendreBarreOutils) VS.rendreBarreOutils();
    if (VS.rendreFilmstrip) VS.rendreFilmstrip();
  }
  function effacerMiseEnForme() {
    if (!modifiable()) return;
    var p = etat().pres, t = p.theme;
    appliquerSelection(function (e) {
      e.shadow = { on: false, color: '#000000', blur: 12, offsetX: 2, offsetY: 4, opacity: 0.3 };
      e.link = null;
      e.wordArt = null;
      if (e.type === 'shape') {
        e.fill = { type: 'none', color: '#ffffff', color2: '#ffffff', angle: 90, opacity: 1 };
        e.stroke = { color: '#202124', width: 0, style: 'solid', startArrow: false, endArrow: false };
        e.color = t.couleurs.texte || '#202124';
        e.fontFamily = t.polices.corps || 'Roboto';
        e.fontSize = 20; e.bold = false; e.italic = false; e.underline = false; e.strike = false;
        e.highlight = 'transparent'; e.align = 'center'; e.valign = 'middle'; e.lineHeight = 1.2;
      } else if (e.type === 'text') {
        e.color = t.couleurs.texte || '#202124';
        e.fontFamily = t.polices.corps || 'Roboto';
        e.fontSize = 20; e.bold = false; e.italic = false; e.underline = false; e.strike = false;
        e.superscript = false; e.subscript = false;
        e.highlight = 'transparent'; e.align = 'left'; e.valign = 'top'; e.lineHeight = 1.25;
        e.bullet = null;
      } else if (e.type === 'line') {
        e.stroke = { color: '#202124', width: 2, style: 'solid', startArrow: false, endArrow: false };
      } else {
        e.fill = { type: 'none', color: '#ffffff', color2: '#ffffff', angle: 90, opacity: 1 };
        e.stroke = { color: '#202124', width: 0, style: 'solid', startArrow: false, endArrow: false };
      }
    }, { cle: 'effacer-format' }, { filmstrip: false });
  }
  function modifierLien() {
    if (!modifiable()) return;
    var e = un();
    if (!e) { VS.toast('Sélectionnez un élément pour lui ajouter un lien.'); return; }
    VS.promptTexte('Lien', 'Adresse du lien (https://…, mailto:…, #diapo):', (e.link && e.link.url) || e.link || '', { label: 'Lien', valider: 'Appliquer' }).then(function (val) {
      if (val === null || val === undefined) return;
      val = String(val).trim();
      if (val && !/^(https?:\/\/|mailto:|tel:|#)/i.test(val)) {
        VS.toast('Adresse invalide : utilisez https://, mailto: ou #.', 'erreur');
        return;
      }
      appliquerSelection(function (x) { x.link = val || null; }, 'lien', { filmstrip: false });
      VS.toast(val ? 'Lien appliqué.' : 'Lien supprimé.');
    });
  }
  function wordArt(type) {
    if (!modifiable()) return;
    var cibles = appliquerSelection(function (e) {
      if (e.type !== 'text' && e.type !== 'shape') return;
      e.wordArt = type ? Object.assign({}, e.wordArt || {}, { type: type }) : null;
    }, 'wordart', { filmstrip: false });
    if (!cibles.length) VS.toast('Sélectionnez un texte pour appliquer un style Word Art.');
  }
  function menuCouleurTexte(ancre) {
    var a = ancre && ancre.getBoundingClientRect ? ancre : ancreMenu('menuCouleurTexte');
    var e = un();
    var val = e ? e.color : '#202124';
    VS.ouvrirMenuCouleur(a, {
      titre: 'Couleur du texte', valeur: val || '#202124',
      surChoix: function (c) { couleurTexte(c); }
    });
  }
  function couleurTexte(c) {
    if (!modifiable()) return;
    if (etat().editing) {
      var node = editeurActif();
      if (node) {
        try {
          if (VS.restaurerSelectionEdition) VS.restaurerSelectionEdition(node);
          if (document.execCommand('foreColor', false, c)) {
            synchroniserEdition(node);
            if (VS.rendreBarreOutils) VS.rendreBarreOutils();
            if (VS.rendreInspecteur) VS.rendreInspecteur();
            return;
          }
        } catch (err) {}
      }
    }
    appliquerTypo('color', c);
  }
  function menuSurlignage(ancre) {
    var a = ancre && ancre.getBoundingClientRect ? ancre : ancreMenu('menuSurlignage');
    var e = un();
    VS.ouvrirMenuCouleur(a, {
      titre: 'Surlignage', valeur: (e && e.highlight && e.highlight !== 'transparent') ? e.highlight : '#ffff00',
      aucun: 'Aucun surlignage',
      surChoix: function (c) { surlignage(c === 'none' ? 'transparent' : c); }
    });
  }
  function surlignage(c) {
    if (!modifiable()) return;
    if (etat().editing) {
      var node = editeurActif();
      if (node) {
        try {
          if (VS.restaurerSelectionEdition) VS.restaurerSelectionEdition(node);
          var cmd = c === 'transparent' ? 'hiliteColor' : 'hiliteColor';
          if (document.execCommand(cmd, false, c === 'transparent' ? 'transparent' : c)) {
            synchroniserEdition(node);
            if (VS.rendreInspecteur) VS.rendreInspecteur();
            return;
          }
        } catch (err) {}
      }
    }
    appliquerTypo('highlight', c);
  }
  function menuRemplissage(ancre) {
    if (!modifiable()) return;
    var a = ancre && ancre.getBoundingClientRect ? ancre : ancreMenu('menuRemplissage');
    var e = un();
    var couleur = (e && e.fill && e.fill.color) || '#4285f4';
    function setFill(fn) { appliquerSelection(fn, 'remplissage', { filmstrip: false }); }
    VS.ouvrirMenu(a, [
      { label: 'Aucun remplissage', icone: 'close', action: function () { setFill(function (x) { if (!x.fill) x.fill = {}; x.fill.type = 'none'; }); } },
      { label: 'Couleur unie…', action: function () {
          VS.ouvrirMenuCouleur(a, { titre: 'Couleur de remplissage', valeur: couleur, surChoix: function (c) {
            setFill(function (x) {
              if (!x.fill) x.fill = {};
              x.fill.type = 'solid'; x.fill.color = c;
              if (x.fill.opacity == null) x.fill.opacity = 1;
              if (x.type === 'shape') x.bordureAuto = false;
            });
          } });
        } },
      { label: 'Dégradé…', action: function () {
          setFill(function (x) {
            if (!x.fill) x.fill = {};
            x.fill.type = 'gradient';
            x.fill.color = x.fill.color && x.fill.color !== '#ffffff' ? x.fill.color : '#4285f4';
            x.fill.color2 = x.fill.color2 && x.fill.color2 !== '#ffffff' ? x.fill.color2 : '#ffffff';
            x.fill.angle = 135; x.fill.opacity = 1;
          });
        } },
      '-',
      { label: 'Opacité', sousMenu: [0.25, 0.5, 0.75, 1].map(function (o) {
          return { label: Math.round(o * 100) + ' %', action: function () { setFill(function (x) { if (!x.fill) x.fill = {}; x.fill.opacity = o; }); } };
        }) }
    ], { enDessous: true });
  }
  function menuBordure(ancre) {
    if (!modifiable()) return;
    var a = ancre && ancre.getBoundingClientRect ? ancre : ancreMenu('menuBordure');
    var e = un();
    var estLigne = e && e.type === 'line';
    var couleur = (e && e.stroke && e.stroke.color) || '#202124';
    function setStroke(fn) { appliquerSelection(fn, 'bordure', { filmstrip: false }); }
    var items = [
      { label: 'Aucune bordure', icone: 'close', action: function () { setStroke(function (x) { if (!x.stroke) x.stroke = {}; x.stroke.width = 0; }); } },
      { label: 'Couleur de la bordure…', action: function () {
          VS.ouvrirMenuCouleur(a, { titre: 'Couleur de la bordure', valeur: couleur, surChoix: function (c) {
            setStroke(function (x) {
              if (!x.stroke) x.stroke = {};
              x.stroke.color = c;
              if (!num(x.stroke.width, 0)) x.stroke.width = x.type === 'line' ? 2 : 1;
            });
          } });
        } },
      { label: 'Épaisseur', sousMenu: [0.5, 1, 2, 3, 4, 6, 10].map(function (w) {
          return { label: w + ' px', action: function () { setStroke(function (x) { if (!x.stroke) x.stroke = {}; x.stroke.width = w; }); } };
        }) },
      { label: 'Style de trait', sousMenu: [
          { label: 'Continu', action: function () { setStroke(function (x) { if (!x.stroke) x.stroke = {}; x.stroke.style = 'solid'; }); } },
          { label: 'Tirets', action: function () { setStroke(function (x) { if (!x.stroke) x.stroke = {}; x.stroke.style = 'dash'; }); } },
          { label: 'Pointillés', action: function () { setStroke(function (x) { if (!x.stroke) x.stroke = {}; x.stroke.style = 'dot'; }); } }
        ] }
    ];
    if (estLigne) {
      items.push('-');
      items.push({ label: 'Flèche au début', coche: Boolean(e.stroke && e.stroke.startArrow), action: function () {
          appliquerSelection(function (x) { if (!x.stroke) x.stroke = {}; x.stroke.startArrow = !(x.stroke.startArrow); }, 'bordure-fleche', { filmstrip: false });
        } });
      items.push({ label: 'Flèche à la fin', coche: Boolean(e.stroke && e.stroke.endArrow), action: function () {
          appliquerSelection(function (x) { if (!x.stroke) x.stroke = {}; x.stroke.endArrow = !(x.stroke.endArrow); }, 'bordure-fleche', { filmstrip: false });
        } });
    }
    VS.ouvrirMenu(a, items, { enDessous: true });
  }
  function menuLigne(ancre) {
    var a = ancre && ancre.getBoundingClientRect ? ancre : ancreMenu('menuLigne');
    VS.ouvrirMenu(a, [
      { label: 'Ligne', action: function () { insererLigne('line'); } },
      { label: 'Flèche', action: function () { insererLigne('fleche'); } },
      { label: 'Connecteur droit', action: function () { insererLigne('connector'); } },
      { label: 'Connecteur coudé', action: function () { insererLigne('elbow'); } },
      { label: 'Connecteur courbe', action: function () { insererLigne('curved'); } },
      { label: 'Courbe', action: function () { insererLigne('curve'); } },
      { label: 'Gribouillage', action: function () { insererLigne('freehand'); } }
    ], { enDessous: true });
  }

  // ── Peindre (reproduire la mise en forme) ───────────────────
  function peindre() {
    if (!modifiable()) return;
    var etatCourant = etat();
    if (!etatCourant.peinture) {
      var src = un();
      if (!src) { VS.toast('Sélectionnez d\'abord un élément dont reproduire la mise en forme.'); return; }
      var style = {};
      ['fill', 'stroke', 'shadow', 'fontFamily', 'fontSize', 'color', 'bold', 'italic', 'underline', 'strike', 'highlight', 'align', 'valign', 'lineHeight', 'padding', 'opacity', 'wordArt'].forEach(function (k) {
        if (src[k] !== undefined) style[k] = clone(src[k]);
      });
      etatCourant.peinture = { style: style, type: src.type };
      if (VS.rendreBarreOutils) VS.rendreBarreOutils();
      var b = document.querySelector('#vs-barre-outils [data-action="peindre"]');
      if (b) b.classList.add('actif');
      VS.toast('Cliquez sur un ou plusieurs éléments pour appliquer la mise en forme. Échap pour annuler.');
      return;
    }
    var cibles = elementsModifiables();
    if (!cibles.length) {
      etatCourant.peinture = null;
      if (VS.rendreBarreOutils) VS.rendreBarreOutils();
      return;
    }
    var p = etatCourant.peinture;
    VS.muter(function () {
      cibles.forEach(function (e) {
        var s = p.style;
        if (s.fill) e.fill = clone(s.fill);
        if (s.stroke) e.stroke = clone(s.stroke);
        if (s.shadow) e.shadow = clone(s.shadow);
        if (s.opacity != null) e.opacity = s.opacity;
        if (e.type === 'text' || e.type === 'shape') {
          ['fontFamily', 'fontSize', 'color', 'bold', 'italic', 'underline', 'strike', 'highlight', 'align', 'valign', 'lineHeight', 'padding'].forEach(function (k) {
            if (s[k] !== undefined) e[k] = s[k];
          });
          if (s.wordArt !== undefined) e.wordArt = clone(s.wordArt);
        }
      });
    }, { cle: 'peindre' });
    etatCourant.peinture = null;
    rafraichir({});
    VS.toast('Mise en forme appliquée.');
  }

  // ── Diapositives ────────────────────────────────────────────
  function insererDiapositive(layoutId, slideData, opts) {
    if (!modifiable()) return null;
    opts = opts || {};
    var pres = etat().pres;
    if (!M.layoutParId(layoutId) || M.layoutParId(layoutId).id !== layoutId) {
      if (layoutId !== 'vide') layoutId = 'titreEtCorps';
    }
    var idx = VS.indexSlideCourante();
    var nouvelle = M.nouvelleDiapositive(pres, layoutId, slideData);
    if (slideData && Array.isArray(slideData.elements)) {
      reinitialiserElementIds(nouvelle.elements);
      nouvelle.elements.forEach(function (e) {
        if (!e.fill) e.fill = { type: 'none', color: '#ffffff', color2: '#ffffff', angle: 90, opacity: 1 };
        if (!e.stroke) e.stroke = { color: '#202124', width: 0, style: 'solid', startArrow: false, endArrow: false };
        if (!e.shadow) e.shadow = { on: false, color: '#000000', blur: 12, offsetX: 2, offsetY: 4, opacity: 0.3 };
        if (e.opacity == null) e.opacity = 1;
        if (e.rotation == null) e.rotation = 0;
      });
    }
    VS.muter(function () {
      pres.slides.splice(idx + 1, 0, nouvelle);
    }, { cle: 'nouvelle-diapo' });
    etat().slideId = nouvelle.id;
    etat().selection = [];
    etat().editing = null;
    etat().inspecteurOnglet = null;
    if (VS.rendreTout) VS.rendreTout();
    return nouvelle;
  }
  function nouvelleDiapo(layoutId) {
    if (!modifiable()) return;
    var s = slide();
    var layout = layoutId;
    if (!layout) {
      layout = s && s.layout && M.layoutParId(s.layout).id === s.layout ? s.layout : 'titreEtCorps';
    }
    insererDiapositive(layout);
  }
  function insererModeleDiapo(id) {
    if (!modifiable()) return;
    var pres = etat().pres;
    var elements = M.modeleDiapositive(id, pres);
    insererDiapositive('vide', { layout: 'vide', elements: elements });
    VS.toast('Modèle de diapositive inséré.');
  }
  function insererComposant(id) {
    if (!modifiable()) return;
    var elements = M.composant(id, etat().pres);
    if (!elements || !elements.length) return;
    ajouterElements(elements, { selection: true, cle: 'composant' });
  }
  function dupliquerDiapo(index) {
    if (!modifiable()) return;
    var pres = etat().pres;
    var idx = (typeof index === 'number' && isFinite(index)) ? index : VS.indexSlideCourante();
    var src = pres.slides[idx];
    if (!src) return;
    var copie = reinitialiserDiapositive(src, pres);
    delete copie.section;
    VS.muter(function () { pres.slides.splice(idx + 1, 0, copie); }, { cle: 'dupliquer-diapo' });
    etat().slideId = copie.id;
    etat().selection = [];
    etat().editing = null;
    etat().inspecteurOnglet = null;
    if (VS.rendreTout) VS.rendreTout();
    VS.toast('Diapositive dupliquée.');
  }
  function supprimerDiapo(index) {
    if (!modifiable()) return;
    var pres = etat().pres;
    if (pres.slides.length <= 1) { VS.toast('Une présentation doit contenir au moins une diapositive.'); return; }
    var idx = (typeof index === 'number' && isFinite(index)) ? index : VS.indexSlideCourante();
    if (!pres.slides[idx]) return;
    var etaitCourante = pres.slides[idx].id === etat().slideId;
    VS.muter(function () { pres.slides.splice(idx, 1); }, { cle: 'supprimer-diapo' });
    if (etaitCourante || !VS.slideParId(etat().slideId)) {
      var next = pres.slides[Math.min(idx, pres.slides.length - 1)];
      etat().slideId = next ? next.id : null;
      etat().selection = [];
      etat().editing = null;
      etat().inspecteurOnglet = null;
    }
    if (VS.rendreTout) VS.rendreTout();
    VS.toast('Diapositive supprimée.');
  }
  function basculerIgnoreDiapo() {
    if (!modifiable()) return;
    var s = slide();
    if (!s) return;
    VS.muter(function () { s.ignore = !s.ignore; }, { cle: 'ignorer-diapo' });
    if (VS.rendreTout) VS.rendreTout();
    VS.toast(s.ignore ? 'Diapositive ignorée pendant la présentation.' : 'Diapositive réaffichée pendant la présentation.');
  }
  function deplacerDiapoVers(de, vers) {
    if (!modifiable()) return;
    var pres = etat().pres;
    var n = pres.slides.length;
    de = parseInt(de, 10); vers = parseInt(vers, 10);
    if (!isFinite(de) || !isFinite(vers) || de < 0 || de >= n || vers < 0 || vers >= n || de === vers) return;
    VS.muter(function () {
      var s = pres.slides.splice(de, 1)[0];
      pres.slides.splice(vers, 0, s);
    }, { cle: 'deplacer-diapo' });
    if (VS.rendreTout) VS.rendreTout();
  }
  function deplacerDiapo(dir) {
    if (!modifiable()) return;
    var pres = etat().pres;
    var i = VS.indexSlideCourante(), n = pres.slides.length;
    var cible = i;
    if (dir === 'haut') cible = i - 1;
    else if (dir === 'bas') cible = i + 1;
    else if (dir === 'debut') cible = 0;
    else if (dir === 'fin') cible = n - 1;
    if (cible < 0 || cible >= n || cible === i) return;
    deplacerDiapoVers(i, cible);
  }
  function appliquerDisposition(layoutId) {
    if (!modifiable()) return;
    var s = slide(), pres = etat().pres;
    if (!s) return;
    var layout = M.layoutParId(layoutId);
    if (!layout || layout.id !== layoutId) layout = M.layoutParId('titreEtCorps');
    var modele = M.nouvelleDiapositive(pres, layout.id);
    VS.muter(function () {
      // On conserve les objets créés par l'utilisateur et on remplace les zones de substitution
      var conserves = (s.elements || []).filter(function (e) { return !e.placeholder; });
      s.layout = layout.id;
      s.elements = conserves.concat(modele.elements);
    }, { cle: 'disposition' });
    etat().selection = [];
    etat().editing = null;
    if (VS.rendreTout) VS.rendreTout();
    VS.toast('Disposition « ' + layout.nom + ' » appliquée.');
  }
  function definirSection() {
    if (!modifiable()) return;
    var s = slide();
    if (!s) return;
    VS.promptTexte('Section', 'Nom de la section (le début de section commence à cette diapositive) :', s.section || '', { label: 'Nom de la section', valider: 'Définir' }).then(function (val) {
      if (val === null || val === undefined) return;
      val = String(val).trim();
      VS.muter(function () {
        if (val) s.section = val; else delete s.section;
      }, { cle: 'section' });
      if (VS.rendreTout) VS.rendreTout();
      VS.toast(val ? 'Section « ' + val + ' » définie.' : 'Section retirée.');
    });
  }
  function retirerSection() {
    if (!modifiable()) return;
    var s = slide();
    if (!s || !s.section) return;
    VS.muter(function () { delete s.section; }, { cle: 'section' });
    if (VS.rendreTout) VS.rendreTout();
    VS.toast('Section retirée.');
  }
  function copierDiapo() {
    var s = slide();
    if (!s) return;
    etat().clipboardDiapo = clone(s);
    VS.toast('Diapositive copiée.');
  }
  function collerDiapo() {
    if (!modifiable()) return;
    var src = etat().clipboardDiapo;
    if (!src) return;
    var pres = etat().pres;
    var copie = reinitialiserDiapositive(src, pres);
    var idx = VS.indexSlideCourante();
    VS.muter(function () { pres.slides.splice(idx + 1, 0, copie); }, { cle: 'coller-diapo' });
    etat().slideId = copie.id;
    etat().selection = [];
    etat().editing = null;
    etat().inspecteurOnglet = null;
    if (VS.rendreTout) VS.rendreTout();
    VS.toast('Diapositive collée.');
  }

  // ── Organisation des éléments ───────────────────────────────
  function reordonner(ou) {
    if (!modifiable()) return;
    var cibles = elementsModifiables();
    if (!cibles.length) return;
    var s = slide();
    var ids = {};
    cibles.forEach(function (e) { ids[e.id] = true; });
    var elements = s.elements || [];
    var selection = elements.filter(function (e) { return ids[e.id]; });
    var autres = elements.filter(function (e) { return !ids[e.id]; });
    var nouveaux;
    if (ou === 'premier') nouveaux = autres.concat(selection);
    else if (ou === 'arriere') nouveaux = selection.concat(autres);
    else if (ou === 'avancer') {
      nouveaux = elements.slice();
      for (var i = nouveaux.length - 2; i >= 0; i--) {
        if (ids[nouveaux[i].id] && !ids[nouveaux[i + 1].id]) {
          var tmp = nouveaux[i]; nouveaux[i] = nouveaux[i + 1]; nouveaux[i + 1] = tmp;
        }
      }
    } else if (ou === 'reculer') {
      nouveaux = elements.slice();
      for (var j = 1; j < nouveaux.length; j++) {
        if (ids[nouveaux[j].id] && !ids[nouveaux[j - 1].id]) {
          var tmp2 = nouveaux[j]; nouveaux[j] = nouveaux[j - 1]; nouveaux[j - 1] = tmp2;
        }
      }
    } else return;
    VS.muter(function () { s.elements = nouveaux; }, { cle: 'ordre' });
    if (VS.rafraichirSelection) VS.rafraichirSelection();
    if (VS.rendreFilmstrip) VS.rendreFilmstrip();
  }
  function boiteCibles(cibles) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    cibles.forEach(function (e) {
      var x = num(e.x), y = num(e.y), w = Math.max(1, num(e.w)), h = Math.max(1, num(e.h));
      minX = Math.min(minX, x); minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + w); maxY = Math.max(maxY, y + h);
    });
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }
  function aligner(mode) {
    if (!modifiable()) return;
    var cibles = elementsModifiables();
    if (!cibles.length) return;
    var p = etat().pres;
    var multi = cibles.length > 1;
    var box = boiteCibles(cibles);
    VS.muter(function () {
      if (mode === 'centreDiapo') {
        if (!multi) {
          cibles[0].x = Math.round((p.width - num(cibles[0].w)) / 2);
          cibles[0].y = Math.round((p.height - num(cibles[0].h)) / 2);
        } else {
          var dx = (p.width - box.w) / 2 - box.x, dy = (p.height - box.h) / 2 - box.y;
          cibles.forEach(function (e) { e.x = Math.round((num(e.x) + dx) * 100) / 100; e.y = Math.round((num(e.y) + dy) * 100) / 100; });
        }
        return;
      }
      if (!multi) {
        var e0 = cibles[0];
        if (mode === 'gauche') e0.x = 0;
        else if (mode === 'centreH') e0.x = Math.round((p.width - num(e0.w)) / 2);
        else if (mode === 'droite') e0.x = Math.round(p.width - num(e0.w));
        else if (mode === 'haut') e0.y = 0;
        else if (mode === 'centreV') e0.y = Math.round((p.height - num(e0.h)) / 2);
        else if (mode === 'bas') e0.y = Math.round(p.height - num(e0.h));
        return;
      }
      cibles.forEach(function (e) {
        if (mode === 'gauche') e.x = box.x;
        else if (mode === 'centreH') e.x = box.x + (box.w - num(e.w)) / 2;
        else if (mode === 'droite') e.x = box.x + box.w - num(e.w);
        else if (mode === 'haut') e.y = box.y;
        else if (mode === 'centreV') e.y = box.y + (box.h - num(e.h)) / 2;
        else if (mode === 'bas') e.y = box.y + box.h - num(e.h);
        e.x = Math.round(num(e.x) * 100) / 100;
        e.y = Math.round(num(e.y) * 100) / 100;
      });
    }, { cle: 'aligner:' + mode });
    if (VS.rafraichirSelection) VS.rafraichirSelection();
  }
  function repartir(axe) {
    if (!modifiable()) return;
    var cibles = elementsModifiables();
    if (cibles.length < 3) { VS.toast('Sélectionnez au moins trois éléments pour les répartir.'); return; }
    var horiz = axe !== 'v';
    var tries = cibles.slice().sort(function (a, b) {
      return (num(a.x) + num(a.w) / 2) - (num(b.x) + num(b.w) / 2);
    });
    if (!horiz) {
      tries.sort(function (a, b) {
        return (num(a.y) + num(a.h) / 2) - (num(b.y) + num(b.h) / 2);
      });
    }
    var premier = tries[0], dernier = tries[tries.length - 1];
    var debut = horiz ? num(premier.x) : num(premier.y);
    var fin = horiz ? num(dernier.x) + num(dernier.w) : num(dernier.y) + num(dernier.h);
    var totalTailles = 0;
    tries.forEach(function (e) { totalTailles += horiz ? num(e.w) : num(e.h); });
    var espace = (fin - debut - totalTailles) / (tries.length - 1);
    var curseur = debut;
    VS.muter(function () {
      tries.forEach(function (e) {
        if (horiz) { e.x = Math.round(curseur * 100) / 100; curseur += num(e.w) + espace; }
        else { e.y = Math.round(curseur * 100) / 100; curseur += num(e.h) + espace; }
      });
    }, { cle: 'repartir:' + (horiz ? 'h' : 'v') });
    if (VS.rafraichirSelection) VS.rafraichirSelection();
  }
  function grouper() {
    if (!modifiable()) return;
    var cibles = elementsModifiables();
    if (cibles.length < 2) { VS.toast('Sélectionnez au moins deux éléments à grouper.'); return; }
    var gid = M.uid('group');
    VS.muter(function () { cibles.forEach(function (e) { e.groupId = gid; }); }, { cle: 'grouper' });
    if (VS.rafraichirSelection) VS.rafraichirSelection();
    VS.toast('Éléments groupés.');
  }
  function dissocier() {
    if (!modifiable()) return;
    var s = slide();
    var groupes = {};
    sel().forEach(function (e) { if (e.groupId) groupes[e.groupId] = true; });
    if (!Object.keys(groupes).length) return;
    var ids = [];
    VS.muter(function () {
      s.elements.forEach(function (e) {
        if (e.groupId && groupes[e.groupId]) { delete e.groupId; ids.push(e.id); }
      });
    }, { cle: 'dissocier' });
    etat().selection = ids;
    if (VS.rafraichirSelection) VS.rafraichirSelection();
    VS.toast('Groupe dissocié.');
  }
  function pivoter(deg) {
    if (!modifiable()) return;
    deg = num(deg, 90);
    appliquerSelection(function (e) {
      var cx = num(e.x) + num(e.w) / 2, cy = num(e.y) + num(e.h) / 2;
      e.rotation = ((num(e.rotation) + deg) % 360 + 360) % 360;
      if (Math.abs(deg) % 180 === 90 && e.type !== 'line' && e.type !== 'connector') {
        var ow = e.w; e.w = e.h; e.h = ow;
        e.x = Math.round((cx - num(e.w) / 2) * 100) / 100;
        e.y = Math.round((cy - num(e.h) / 2) * 100) / 100;
      }
    }, 'pivoter', { filmstrip: false });
  }
  function retourner(axe) {
    if (!modifiable()) return;
    appliquerSelection(function (e) {
      if (axe === 'v') e.flipV = !e.flipV; else e.flipH = !e.flipH;
    }, 'retourner', { filmstrip: false });
  }
  function verrouiller(valeur) {
    if (!modifiable()) return;
    var verrou = valeur === true || valeur === 'true';
    var cibles = sel();
    if (!cibles.length) return;
    var modifie = false;
    VS.muter(function () {
      cibles.forEach(function (e) {
        if (Boolean(e.locked) !== verrou) { e.locked = verrou; modifie = true; }
      });
    }, { cle: 'verrouiller' });
    if (!modifie) return;
    if (verrou) etat().selection = [];
    if (VS.rafraichirSelection) VS.rafraichirSelection();
    if (VS.rendreFilmstrip) VS.rendreFilmstrip();
    VS.toast(verrou ? 'Élément' + (cibles.length > 1 ? 's' : '') + ' verrouillé' + (cibles.length > 1 ? 's' : '') + '.' : 'Élément' + (cibles.length > 1 ? 's' : '') + ' déverrouillé' + (cibles.length > 1 ? 's' : '') + '.');
  }
  function basculerVisible() {
    if (!modifiable()) return;
    var cibles = sel();
    if (!cibles.length) return;
    var cacher = !cibles[0].hidden;
    appliquerSelection(function (e) { e.hidden = cacher; }, 'visibilite', { filmstrip: true });
    if (cacher) etat().selection = [];
    if (VS.rafraichirSelection) VS.rafraichirSelection();
    VS.toast(cacher ? 'Élément masqué.' : 'Élément affiché.');
  }

  // ── Tableaux ────────────────────────────────────────────────
  function tableauCible() {
    var e = un();
    if (e && e.type === 'table') return e;
    var l = sel().filter(function (x) { return x.type === 'table'; });
    return l.length ? l[0] : null;
  }
  function celluleActive() {
    var et = etat();
    if (!et.editing || !et.editing.cell) return null;
    var p = String(et.editing.cell).split(':');
    return { r: num(p[0], -1), c: num(p[1], -1) };
  }
  function celluleModele(e, modele) {
    var c = modele ? clone(modele) : {};
    c.html = ''; c.rowSpan = 1; c.colSpan = 1;
    if (!c.fill) c.fill = '#ffffff';
    if (!c.color) c.color = '#202124';
    if (c.align == null) c.align = 'left';
    if (c.valign == null) c.valign = 'middle';
    if (c.bold == null) c.bold = false;
    if (c.italic == null) c.italic = false;
    if (c.fontSize == null) c.fontSize = e.fontSize || 14;
    if (!c.borderColor) c.borderColor = e.borderColor || '#c9d1e0';
    if (c.borderWidth == null) c.borderWidth = e.borderWidth != null ? e.borderWidth : 1;
    return c;
  }
  function tableauLigne(arg) {
    if (!modifiable()) return;
    var e = tableauCible();
    if (!e) return;
    var rows = Math.max(1, num(e.rows, 1)), cols = Math.max(1, num(e.cols, 1));
    if (!Array.isArray(e.cells)) e.cells = [];
    if (arg === 'supprimer') {
      if (rows <= 1) { VS.toast('Impossible de supprimer la seule ligne du tableau.'); return; }
      var act = celluleActive();
      var r = act && act.r >= 0 && act.r < rows ? act.r : rows - 1;
      VS.muter(function () {
        e.cells.splice(r * cols, cols);
        e.rows = rows - 1;
        e.rowHeights = null;
      }, { cle: 'tableau-ligne-suppr' });
      etat().editing = null;
      rafraichir({});
      return;
    }
    var act2 = celluleActive();
    var apres = act2 && act2.r >= 0 && act2.r < rows ? act2.r : rows - 1;
    VS.muter(function () {
      var modele = e.cells[apres * cols];
      var nouvelle = [];
      for (var c = 0; c < cols; c++) {
        var src = e.cells[apres * cols + c] || modele;
        var cel = celluleModele(e, src);
        if (r0Entete(e, apres)) { cel.fill = e.cells[cols + c] ? e.cells[cols + c].fill : (cel.fill || '#ffffff'); cel.bold = false; }
        nouvelle.push(cel);
      }
      Array.prototype.splice.apply(e.cells, [apres * cols + cols, 0].concat(nouvelle));
      e.rows = rows + 1;
      e.rowHeights = null;
    }, { cle: 'tableau-ligne-ajout' });
    etat().editing = null;
    rafraichir({});
  }
  function r0Entete(e, r) {
    // true si la ligne ajoutée est la première ligne de contenu après l'en-tête
    return Boolean(e.headerRow && r === 0);
  }
  function tableauColonne(arg) {
    if (!modifiable()) return;
    var e = tableauCible();
    if (!e) return;
    var rows = Math.max(1, num(e.rows, 1)), cols = Math.max(1, num(e.cols, 1));
    if (!Array.isArray(e.cells)) e.cells = [];
    if (arg === 'supprimer') {
      if (cols <= 1) { VS.toast('Impossible de supprimer la seule colonne du tableau.'); return; }
      var act = celluleActive();
      var c = act && act.c >= 0 && act.c < cols ? act.c : cols - 1;
      VS.muter(function () {
        for (var r = rows - 1; r >= 0; r--) e.cells.splice(r * cols + c, 1);
        e.cols = cols - 1;
        e.colWidths = null;
      }, { cle: 'tableau-colonne-suppr' });
      etat().editing = null;
      rafraichir({});
      return;
    }
    var act2 = celluleActive();
    var apres = act2 && act2.c >= 0 && act2.c < cols ? act2.c : cols - 1;
    VS.muter(function () {
      for (var r = rows - 1; r >= 0; r--) {
        var src = e.cells[r * cols + apres];
        var cel = celluleModele(e, src);
        if (e.headerRow && r === 0) cel.bold = true;
        e.cells.splice(r * cols + apres + 1, 0, cel);
      }
      e.cols = cols + 1;
      e.colWidths = null;
    }, { cle: 'tableau-colonne-ajout' });
    etat().editing = null;
    rafraichir({});
  }
  function tableauRepartir(arg) {
    if (!modifiable()) return;
    var e = tableauCible();
    if (!e) return;
    VS.muter(function () {
      if (arg === 'colonnes') e.colWidths = null; else e.rowHeights = null;
    }, { cle: 'tableau-repartir' });
    rafraichir({});
  }

  // ── Commentaires ────────────────────────────────────────────
  function ajouterCommentaire() {
    if (!modifiable()) return;
    var s = slide(), e = un();
    VS.promptTexte('Ajouter un commentaire', e ? 'Commentaire sur l\'élément sélectionné :' : 'Commentaire sur la diapositive :', '', { label: 'Commentaire', valider: 'Ajouter' }).then(function (txt) {
      if (txt === null || txt === undefined) return;
      txt = String(txt).trim();
      if (!txt) return;
      var cible = e || s;
      if (!cible) return;
      if (!Array.isArray(cible.comments)) cible.comments = [];
      VS.muter(function () {
        cible.comments.push({ id: M.uid('comment'), auteur: 'Moi', date: new Date().toISOString(), texte: txt });
      }, { cle: 'commentaire-ajout' });
      etat().inspecteurVisible = true;
      if (e) etat().inspecteurOnglet = 'format'; else etat().inspecteurOnglet = 'diapositive';
      if (VS.rendreTout) VS.rendreTout();
      VS.toast('Commentaire ajouté.');
    });
  }

  // ── Présentation / affichage ────────────────────────────────
  function presenter(mode) {
    if (!etat().pres) return;
    if (VS.ouvrirPresentation) VS.ouvrirPresentation({ mode: mode || 'debut' });
    else VS.toast('Le mode présentation est indisponible.', 'erreur');
  }
  function animationLire() {
    if (!etat().pres) return;
    if (VS.apercuAnimations) { VS.apercuAnimations(); return; }
    if (VS.ouvrirPresentation) VS.ouvrirPresentation({ mode: 'courante' });
  }
  function basculerFilmstrip() {
    if (!etat().pres) return;
    etat().filmstripVisible = !etat().filmstripVisible;
    if (VS.rendreTout) VS.rendreTout();
  }
  function basculerInspecteur() {
    if (!etat().pres) return;
    etat().inspecteurVisible = !etat().inspecteurVisible;
    if (VS.rendreTout) VS.rendreTout();
  }
  function basculerReglage(cle) {
    if (!modifiable() || !cle) return;
    var pres = etat().pres;
    if (!pres.settings) pres.settings = {};
    VS.muter(function () { pres.settings[cle] = !pres.settings[cle]; }, { cle: 'reglage:' + cle });
    if (VS.rendreTout) VS.rendreTout();
  }
  function appliquerZoom(val) {
    if (val === 'auto') etat().zoom = 'auto';
    else etat().zoom = U.borner(Math.round(num(val, 100)), 10, 400);
    if (VS.rendreCanvas) VS.rendreCanvas();
    if (VS.rendreBarreOutils) VS.rendreBarreOutils();
  }
  function zoomPas(dir) {
    var etatCourant = etat();
    var pas = [25, 50, 75, 100, 125, 150, 200, 300, 400];
    var actuel = etatCourant.zoom === 'auto' ? Math.round((etatCourant.fitZoom || 1) * 100) : Math.round(num(etatCourant.zoom, 100));
    if (dir > 0) {
      var sup = pas.filter(function (p) { return p > actuel + 1; });
      appliquerZoom(sup.length ? sup[0] : Math.min(400, actuel + 25));
    } else {
      var inf = pas.filter(function (p) { return p < actuel - 1; });
      appliquerZoom(inf.length ? inf[inf.length - 1] : Math.max(10, actuel - 25));
    }
  }
  function ongletInspecteur(onglet) {
    if (!onglet) return;
    etat().inspecteurVisible = true;
    if (['diapositive', 'fond', 'theme', 'transition'].indexOf(onglet) >= 0) {
      etat().selection = [];
      etat().editing = null;
    }
    etat().inspecteurOnglet = onglet;
    if (VS.rendreTout) VS.rendreTout();
  }

  // ── Fichier / présentation ──────────────────────────────────
  async function nouvellePresentationVide() {
    if (etat().readOnly) { VS.toast('Lecture seule : action désactivée.'); return; }
    if (!(await confirmerPerte())) return;
    chargerPresentation(M.nouvellePresentation('Présentation sans titre', 'moderne'), { mode: 'local' });
    VS.biblio.ecrireDoc(etat().pres, true);
    etat().dirty = false;
    VS.majEtatEntete();
    if (VS.rendreTout) VS.rendreTout();
  }
  async function nouveauModele(id) {
    if (etat().readOnly) { VS.toast('Lecture seule : action désactivée.'); return; }
    if (!(await confirmerPerte())) return;
    chargerPresentation(M.creerPresentationModele(id), { mode: 'local' });
    VS.biblio.ecrireDoc(etat().pres, true);
    etat().dirty = false;
    VS.majEtatEntete();
    if (VS.rendreTout) VS.rendreTout();
  }
  function dupliquerPresentation() {
    var pres = etat().pres;
    if (!pres) return;
    var copie = clone(pres);
    copie.id = M.uid('pres');
    copie.title = (pres.title || 'Présentation') + ' (copie)';
    copie.meta = Object.assign({}, copie.meta, { createdAt: new Date().toISOString(), modifiedAt: new Date().toISOString(), trashed: false });
    VS.biblio.ecrireDoc(copie, true);
    chargerPresentation(copie, { mode: 'local' });
    etat().dirty = false;
    VS.majEtatEntete();
    if (VS.rendreTout) VS.rendreTout();
    VS.toast('Copie créée : « ' + copie.title + ' ».', 'succes');
  }
  function enregistrerVersion() {
    if (etat().readOnly) { VS.toast('Lecture seule : action désactivée.'); return; }
    if (!etat().pres) return;
    var defaut = 'Version du ' + new Date().toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
    VS.promptTexte('Enregistrer une version', 'Donnez un nom à cette version (elle sera conservée dans l\'historique local) :', defaut, { label: 'Nom de la version', valider: 'Enregistrer' }).then(function (val) {
      if (val === null || val === undefined) return;
      var v = VS.biblio.creerVersion(etat().pres, String(val).trim() || defaut);
      if (v) VS.toast('Version enregistrée.', 'succes');
    });
  }
  function renommerPresentation() {
    if (etat().readOnly) { VS.toast('Lecture seule : action désactivée.'); return; }
    if (!etat().pres) return;
    VS.promptTexte('Renommer la présentation', 'Nouveau titre :', etat().pres.title || '', { label: 'Titre', valider: 'Renommer' }).then(function (val) {
      if (val === null || val === undefined) return;
      val = String(val).trim();
      if (!val) { VS.toast('Le titre ne peut pas être vide.'); return; }
      VS.muter(function () { etat().pres.title = val; }, { cle: 'renommer' });
      document.title = val + ' — VSlide';
      var champ = $('vs-titre'); if (champ) champ.value = val;
      if (VS.rendreFilmstrip) VS.rendreFilmstrip();
      VS.majEtatEntete();
      VS.toast('Présentation renommée.');
    });
  }
  async function fermerFenetre() {
    var e = etat();
    if (e.dirty && !e.readOnly) {
      try { await VS.sauvegarderMaintenant({ silencieux: true }); } catch (err) {}
    }
    try { window.close(); } catch (err) {}
    setTimeout(function () {
      if (!window.closed) VS.toast('Fermez cet onglet pour quitter VSlide.');
    }, 200);
  }
  function menuExporter(ancre) {
    var a = ancre && ancre.getBoundingClientRect ? ancre : ancreMenu('menuExporter');
    var formats = [
      { label: 'Microsoft PowerPoint (.pptx)', v: 'pptx' },
      { label: 'OpenDocument (.odp)', v: 'odp' },
      { label: 'Document PDF (.pdf)', v: 'pdf' },
      { label: 'Image PNG (.png)', v: 'png' },
      { label: 'Image JPEG (.jpg)', v: 'jpg' },
      { label: 'Image vectorielle SVG (.svg)', v: 'svg' },
      { label: 'Page web (.html)', v: 'html' },
      { label: 'Texte brut (.txt)', v: 'txt' },
      { label: 'Format VSlide (.vslide.json)', v: 'json' }
    ];
    VS.ouvrirMenu(a, formats.map(function (f) {
      return { label: f.label, action: function () { exporter(f.v); } };
    }), { enDessous: true });
  }

  // ── Fenêtres d'aide ─────────────────────────────────────────
  function modaleAide(titre, html) {
    var wrap = document.createElement('div');
    wrap.className = 'vs-aide-modale';
    wrap.innerHTML = html;
    VS.modale({ titre: titre, largeur: 'moyen', contenu: wrap, boutons: [{ label: 'Fermer', classe: 'vs-btn-bleu' }] });
  }
  function raccourcis() {
    var lignes = [
      ['Ctrl+S', 'Enregistrer'], ['Ctrl+O', 'Ouvrir (bibliothèque)'], ['Ctrl+P', 'Imprimer'],
      ['Ctrl+Z / Ctrl+Y', 'Annuler / Rétablir'], ['Ctrl+X / C / V', 'Couper / Copier / Coller'],
      ['Ctrl+D', 'Dupliquer la sélection (ou la diapositive)'], ['Suppr / Retour arrière', 'Supprimer la sélection'],
      ['Ctrl+A', 'Tout sélectionner sur la diapositive'], ['Ctrl+M', 'Nouvelle diapositive'],
      ['Ctrl+Maj+M', 'Dupliquer la diapositive'], ['Ctrl+F5 / F5', 'Lancer la présentation'],
      ['Ctrl+Maj+F5', 'Présenter depuis la diapositive actuelle'], ['Ctrl+B / I / U', 'Gras / Italique / Souligné'],
      ['Ctrl+0', 'Ajuster le zoom à la fenêtre'], ['Ctrl+= / Ctrl+-', 'Zoom avant / arrière'],
      ['Ctrl+H', 'Rechercher et remplacer'], ['Ctrl+Alt+G', 'Grouper'], ['Ctrl+Alt+Maj+G', 'Dissocier'],
      ['Ctrl+/', 'Afficher cette aide'], ['Flèches', 'Déplacer la sélection (Maj : 10 px)'],
      ['Flèches (sans sélection)', 'Diapositive précédente / suivante'], ['Échap', 'Quitter l\'édition / annuler l\'outil'],
      ['Entrée / F2', 'Modifier le texte ou l\'objet sélectionné'], ['T', 'Insérer une zone de texte'],
      ['Tab / Maj+Tab', 'Cellule suivante / précédente dans un tableau']
    ];
    var html = '<table class="vs-raccourcis-table">' + lignes.map(function (l) {
      return '<tr><td><kbd>' + esc(l[0]) + '</kbd></td><td>' + esc(l[1]) + '</td></tr>';
    }).join('') + '</table>';
    modaleAide('Raccourcis clavier', html);
  }
  function aPropos() {
    modaleAide('À propos de VSlide',
      '<div class="vs-aide-bloc"><div class="vs-logo" style="margin:0 auto 12px">V</div>' +
      '<h3 style="text-align:center;margin:0 0 6px">VSlide</h3>' +
      '<p style="text-align:center;color:#5f6368;margin:0 0 16px">Éditeur de diaporama intégré à GiveCloud — version 1.0</p>' +
      '<p>VSlide permet de créer, modifier, importer et exporter des présentations directement dans GiveCloud :</p>' +
      '<ul><li>Création et mise en forme de diapositives, textes, formes, images, tableaux, graphiques et diagrammes ;</li>' +
      '<li>Import et export PowerPoint (.pptx), export PDF, images, SVG, HTML et texte ;</li>' +
      '<li>Thèmes, dispositions, transitions, animations, mode présentateur avec notes ;</li>' +
      '<li>Enregistrement automatique local et synchronisation avec les fichiers GiveCloud.</li></ul>' +
      '<p class="vs-aide">VSlide fonctionne dans votre navigateur. Les présentations locales sont stockées dans ce navigateur ; les fichiers ouverts depuis GiveCloud sont enregistrés dans GiveCloud.</p></div>');
  }
  function guide() {
    modaleAide('Guide d\'utilisation',
      '<div class="vs-aide-bloc">' +
      '<h4>Créer et organiser</h4><p>Ajoutez des diapositives depuis le volet de gauche ou le menu <strong>Diapositive</strong>. Choisissez une disposition (titre, deux colonnes, section…) et appliquez un thème depuis l\'inspecteur. Glissez-déposez les vignettes pour réordonner, créez des sections pour structurer la présentation.</p>' +
      '<h4>Insérer et mettre en forme</h4><p>Utilisez le menu <strong>Insertion</strong> pour ajouter des zones de texte, images, formes, lignes et connecteurs, tableaux, graphiques, diagrammes, vidéos, audios ou une caméra. Sélectionnez un objet pour ajuster ses propriétés dans l\'inspecteur : remplissage, bordure, ombre, position, taille, rotation, typographie et animations.</p>' +
      '<h4>Édition</h4><p>Double-cliquez sur un texte, une forme ou une cellule de tableau pour le modifier. Les raccourcis clavier habituels (copier, coller, annuler, rétablir, dupliquer) fonctionnent. Les guides magnétiques et la grille facilitent l\'alignement ; les commandes <strong>Organiser</strong> permettent de grouper, aligner, répartir et changer l\'ordre des objets.</p>' +
      '<h4>Présenter</h4><p>Lancez la présentation avec <kbd>F5</kbd> ou <kbd>Ctrl+F5</kbd>. Naviguez avec les flèches, la barre d\'espace, Page précédente/suivante ou Échap. Le mode présentateur affiche la diapositive en cours, l\'aperçu de la suivante, le chronomètre et les notes. Les transitions et animations configurées sont jouées automatiquement.</p>' +
      '<h4>Importer, exporter, imprimer</h4><p>Le menu <strong>Fichier</strong> permet d\'importer un fichier PowerPoint (.pptx) ou texte, d\'exporter en PPTX, ODP, PDF, images, SVG, HTML, texte ou format VSlide, et d\'imprimer les diapositives ou un plan avec lignes de notes.</p>' +
      '<h4>GiveCloud</h4><p>Lorsqu\'une présentation est ouverte depuis GiveCloud, le bouton <strong>Enregistrer</strong> met à jour le fichier PowerPoint d\'origine. Les fichiers partagés publiquement ou synchronisés depuis Google Slides s\'ouvrent en lecture seule : vous pouvez les présenter, les imprimer et les exporter.</p>' +
      '<p class="vs-aide">Astuce : vérifiez l\'orthographe et le nombre de mots depuis le menu <strong>Outils</strong>.</p></div>');
  }

  // ── Insertion de texte / style de cellule ───────────────────
  function insererTexte() {
    if (!modifiable()) return;
    var p = etat().pres, t = p.theme;
    var w = 360, h = 64, pos = prochainePosition(w, h);
    var e = M.creerTexte('', {
      x: pos.x, y: pos.y, w: w, h: h, fontSize: 24,
      fontFamily: (t.polices && t.polices.corps) || 'Roboto',
      color: (t.couleurs && t.couleurs.texte) || '#202124',
      align: 'left', valign: 'middle'
    });
    e.padding = 4;
    var copies = ajouterElements([e], { selection: true, cle: 'insertion-texte', rendre: false });
    if (VS.rendreTout) VS.rendreTout();
    if (copies[0] && VS.entrerEdition) VS.entrerEdition(copies[0]);
  }
  function styleCellule(prop) {
    if (!modifiable()) return;
    if (etat().editing && etat().editing.cell) {
      var e = un();
      if (e && e.type === 'table') {
        if (prop === 'bold' || prop === 'italic' || prop === 'underline' || prop === 'strike') {
          styleTexte(prop);
          return;
        }
      }
    }
    if (prop) styleTexte(prop);
  }

  // ── Dispatch général ────────────────────────────────────────
  function commande(cmd, arg) {
    switch (cmd) {
      // Fichier
      case 'nouvelle': nouvellePresentationVide(); break;
      case 'nouveauModele': nouveauModele(arg); break;
      case 'importer': importerFichier(arg); break;
      case 'importerFichier': importerFichier(arg); break;
      case 'importerDiapositives': importerDiapositives(arg); break;
      case 'enregistrer': if (etat().readOnly) VS.toast('Lecture seule : enregistrement désactivé.'); else VS.sauvegarderMaintenant(); break;
      case 'dupliquerPresentation': dupliquerPresentation(); break;
      case 'enregistrerVersion': enregistrerVersion(); break;
      case 'historiqueVersions': ouvrirHistoriqueVersions(); break;
      case 'renommerPresentation': renommerPresentation(); break;
      case 'exporter': exporter(arg); break;
      case 'menuExporter': menuExporter(arg); break;
      case 'imprimer': ouvrirModaleImpression(); break;
      case 'preferences': ouvrirPreferences(); break;
      case 'fermerFenetre': fermerFenetre(); break;
      case 'bibliotheque': ouvrirBibliotheque(); break;
      // Édition
      case 'annuler': VS.annuler(); break;
      case 'retablir': VS.retablir(); break;
      case 'copier': copierSelection(); break;
      case 'couper': couperSelection(); break;
      case 'coller': collerElements(); break;
      case 'collerTexte': collerTexte(arg); break;
      case 'dupliquerSelection': dupliquerSelection(); break;
      case 'supprimerSelection': supprimerSelection(); break;
      case 'toutSelectionner': toutSelectionner(); break;
      case 'toutSelectionnerDiapo': toutSelectionner(); break;
      case 'deplacerSelection': deplacerSelection(arg); break;
      case 'rechercherRemplacer': ouvrirRechercherRemplacer(); break;
      case 'effacerMiseEnForme': effacerMiseEnForme(); break;
      case 'peindre': peindre(); break;
      // Présentation / affichage
      case 'presenter': presenter(arg); break;
      case 'animationLire': animationLire(); break;
      case 'basculerFilmstrip': basculerFilmstrip(); break;
      case 'basculerInspecteur': basculerInspecteur(); break;
      case 'basculerReglage': basculerReglage(arg); break;
      case 'zoom': appliquerZoom(arg); break;
      case 'zoomPas': zoomPas(num(arg, 1)); break;
      case 'annulerZoom': zoomPas(-1); break;
      case 'select': etat().outil = 'select'; etat().peinture = null; if (VS.rendreBarreOutils) VS.rendreBarreOutils(); if (VS.rendreCanvas) VS.rendreCanvas(); break;
      case 'ongletInspecteur': ongletInspecteur(arg); break;
      // Diapositives
      case 'nouvelleDiapo': nouvelleDiapo(); break;
      case 'nouvelleDiapoLayout': nouvelleDiapo(arg); break;
      case 'insererModeleDiapo': insererModeleDiapo(arg); break;
      case 'insererComposant': insererComposant(arg); break;
      case 'dupliquerDiapo': dupliquerDiapo(arg); break;
      case 'supprimerDiapo': supprimerDiapo(arg); break;
      case 'basculerIgnoreDiapo': basculerIgnoreDiapo(); break;
      case 'deplacerDiapo': deplacerDiapo(arg); break;
      case 'deplacerDiapoVers': if (arg) deplacerDiapoVers(arg.de, arg.vers); break;
      case 'appliquerDisposition': appliquerDisposition(arg); break;
      case 'definirSection': definirSection(); break;
      case 'retirerSection': retirerSection(); break;
      case 'copierDiapo': copierDiapo(); break;
      case 'collerDiapo': collerDiapo(); break;
      // Insertion
      case 'insererTexte': insererTexte(); break;
      case 'insererImageFichier': case 'insererFichierImage': insererImageFichier(arg); break;
      case 'insererImageUrl': insererImageUrl(); break;
      case 'imageArrierePlan': imageArrierePlan(); break;
      case 'ouvrirFormes': ouvrirModaleFormes(); break;
      case 'ouvrirTableau': ouvrirModaleTableau(); break;
      case 'insererLigne': insererLigne(arg); break;
      case 'insererFleche': insererLigne('fleche'); break;
      case 'menuLigne': menuLigne(arg); break;
      case 'insererGraphique': insererGraphique(arg); break;
      case 'insererDiagramme': insererDiagramme(arg); break;
      case 'insererVideoUrl': insererVideoUrl(); break;
      case 'insererAudioUrl': insererAudioUrl(); break;
      case 'insererMediaFichier': insererMediaFichier(arg); break;
      case 'insererFichierMedia': insererFichierMedia(arg); break;
      case 'insererCamera': insererCamera(); break;
      case 'ajouterCommentaire': ajouterCommentaire(); break;
      case 'caracteresSpeciaux': ouvrirCaracteresSpeciaux(); break;
      // Format
      case 'styleTexte': styleTexte(arg); break;
      case 'styleCellule': styleCellule(arg); break;
      case 'couleurTexte': couleurTexte(arg); break;
      case 'surlignage': surlignage(arg); break;
      case 'menuCouleurTexte': menuCouleurTexte(arg); break;
      case 'menuSurlignage': menuSurlignage(arg); break;
      case 'menuRemplissage': menuRemplissage(arg); break;
      case 'menuBordure': menuBordure(arg); break;
      case 'liste': liste(arg); break;
      case 'interligne': appliquerTypo('lineHeight', U.borner(num(arg, 1.25), 0.5, 5)); break;
      case 'alignementTexte': appliquerTypo('align', arg || 'left'); break;
      case 'alignementVertical': appliquerTypo('valign', arg || 'middle'); break;
      case 'police': appliquerTypo('fontFamily', arg || 'Roboto'); break;
      case 'tailleTexte': appliquerTypo('fontSize', num(arg, 18)); break;
      case 'wordArt': wordArt(arg); break;
      case 'modifierLien': modifierLien(); break;
      case 'remplacerImage': remplacerImage(arg); break;
      case 'reinitialiserImage': reinitialiserImage(); break;
      case 'masqueImage': masqueImage(arg); break;
      // Fond / thème / transition
      case 'fondImageFichier': fondImageFichier(); break;
      case 'fondRetirerImage': fondRetirerImage(); break;
      case 'fondReinitialiser': if (VS.fond) VS.fond.reinitialiser(); break;
      case 'fondAppliquerToutes': if (VS.fond) VS.fond.appliquerToutes(); break;
      case 'themeAppliquer': if (VS.appliquerTheme) VS.appliquerTheme(arg); break;
      case 'transitionAppliquerToutes': {
        if (!modifiable()) break;
        var sl = slide();
        if (!sl) break;
        VS.muter(function () {
          var tr = clone(sl.transition || { type: 'aucune', duration: 0.6 });
          etat().pres.slides.forEach(function (s2) { if (s2.id !== sl.id) s2.transition = clone(tr); });
        }, { cle: 'transition-toutes' });
        VS.toast('Transition appliquée à toutes les diapositives.');
        break;
      }
      // Organiser
      case 'grouper': grouper(); break;
      case 'dissocier': dissocier(); break;
      case 'ordre': reordonner(arg); break;
      case 'aligner': aligner(arg); break;
      case 'repartir': repartir(arg); break;
      case 'pivoter': pivoter(arg); break;
      case 'retourner': retourner(arg); break;
      case 'verrouiller': verrouiller(arg); break;
      case 'basculerVisible': basculerVisible(); break;
      // Tableau
      case 'tableauLigne': tableauLigne(arg); break;
      case 'tableauColonne': tableauColonne(arg); break;
      case 'tableauRepartir': tableauRepartir(arg); break;
      // Graphiques / diagrammes / animations
      case 'chartDataAjouter': if (VS.donneesGraphique) VS.donneesGraphique.ajouter(); break;
      case 'chartDataSupprimer': if (VS.donneesGraphique) VS.donneesGraphique.supprimer(num(arg)); break;
      case 'diagramItemAjouter': if (VS.donneesDiagramme) VS.donneesDiagramme.ajouter(); break;
      case 'diagramItemSupprimer': if (VS.donneesDiagramme) VS.donneesDiagramme.supprimer(num(arg)); break;
      case 'diagramItemMonter': if (VS.donneesDiagramme) VS.donneesDiagramme.deplacer(num(arg), -1); break;
      case 'animationAjouter': if (VS.animations) VS.animations.ajouter(arg); break;
      case 'animationSupprimer': if (VS.animations) VS.animations.supprimer(num(arg)); break;
      case 'animationMonter': if (VS.animations) VS.animations.deplacer(num(arg), -1); break;
      case 'animationDescendre': if (VS.animations) VS.animations.deplacer(num(arg), 1); break;
      case 'animationToutSupprimer': if (VS.animations) VS.animations.toutSupprimer(); break;
      // Outils / aide
      case 'verifierOrthographe': verifierOrthographe(); break;
      case 'nombreDeMots': nombreDeMots(); break;
      case 'raccourcis': raccourcis(); break;
      case 'aPropos': aPropos(); break;
      case 'guide': guide(); break;
      default:
        if (window.console && console.warn) console.warn('VSlide : commande inconnue « ' + cmd + ' ».');
    }
  }
  VS.commande = commande;
})();
