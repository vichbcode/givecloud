// GiveCloud — moteur client de lecture/édition des documents (PDF, Word, PowerPoint, Excel).
(function () {
  'use strict';
  var BASE_VENDOR = '/vendor/doc/';
  var promesses = {};
  function chargerScript(fichier, globalNom) {
    if (window[globalNom]) return Promise.resolve(window[globalNom]);
    if (promesses[globalNom]) return promesses[globalNom];
    promesses[globalNom] = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = BASE_VENDOR + fichier;
      s.onload = function () {
        if (window[globalNom]) resolve(window[globalNom]);
        else reject(new Error('Bibliothèque indisponible : ' + globalNom));
      };
      s.onerror = function () { reject(new Error('Impossible de charger ' + fichier)); };
      document.head.appendChild(s);
    });
    return promesses[globalNom];
  }
  function chargerJSZip() { return chargerScript('jszip.min.js', 'JSZip'); }
  function chargerXLSX() { return chargerScript('xlsx.full.min.js', 'XLSX'); }
  function chargerPDFLib() { return chargerScript('pdf-lib.min.js', 'PDFLib'); }
  function extension(nom) {
    var n = String(nom || '').toLowerCase();
    var i = n.lastIndexOf('.');
    return i > 0 ? n.slice(i + 1) : '';
  }
  var EXT_WORD = { docx: 1, docm: 1 };
  var EXT_WORD_CLASS = { docx: 1, docm: 1, doc: 1, odt: 1, rtf: 1 };
  var EXT_PPT = { pptx: 1, pptm: 1 };
  var EXT_PPT_CLASS = { pptx: 1, pptm: 1, ppt: 1, odp: 1 };
  var EXT_EXCEL = { xlsx: 1, xlsm: 1, xls: 1, ods: 1 };
  function typeDocument(nom, mime) {
    var e = extension(nom);
    var t = String(mime || '').toLowerCase();
    if (e === 'pdf' || t === 'application/pdf') return 'pdf';
    if (EXT_WORD_CLASS[e] || /wordprocessingml|msword|opendocument\.text|\brtf\b/.test(t)) return 'word';
    if (EXT_PPT_CLASS[e] || /presentationml|mspowerpoint|ms-powerpoint|opendocument\.presentation/.test(t)) return 'powerpoint';
    if (EXT_EXCEL[e] || /spreadsheetml|ms-excel|opendocument\.spreadsheet/.test(t)) return 'excel';
    if (e === 'gdoc' || e === 'gsheet' || e === 'gslides') return 'google';
    return null;
  }
  function creer(tag, className, texte) {
    var n = document.createElement(tag);
    if (className) n.className = className;
    if (texte !== undefined && texte !== null) n.textContent = texte;
    return n;
  }
  function message(zone, texte) {
    zone.textContent = '';
    var p = creer('p', 'gc-doc-message', texte);
    zone.appendChild(p);
  }
  function serialiserXml(xmlDoc) {
    var s = new XMLSerializer().serializeToString(xmlDoc);
    if (!/^<\?xml/.test(s)) s = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + s;
    return s;
  }
  function creerNoeudXml(xmlDoc, ns, prefixe, nom, texte) {
    var n = xmlDoc.createElementNS(ns, prefixe + ':' + nom);
    if (texte !== undefined && texte !== null) n.textContent = texte;
    return n;
  }
  function setXmlSpace(n) {
    n.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
  }

  var W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  function extraireTexteWord(p) {
    var out = '';
    function visiter(n) {
      if (n.nodeType === 1) {
        var ln = n.localName;
        if (n.namespaceURI === W_NS && ln === 't') { out += n.textContent || ''; return; }
        if (n.namespaceURI === W_NS && ln === 'tab') { out += '\t'; return; }
        if (n.namespaceURI === W_NS && ln === 'br') { out += '\n'; return; }
        if (n.namespaceURI === W_NS && (ln === 'instrText' || ln === 'delText' || ln === 'pPr')) return;
      }
      var enfants = n.childNodes || [];
      for (var i = 0; i < enfants.length; i++) visiter(enfants[i]);
    }
    visiter(p);
    return out;
  }
  function editeurWord(conteneur, octets, nom, lectureSeule, signaler) {
    var modifie = false;
    var enregistreOctets = octets;
    var dernierOctets = null;
    var detruit = false;
    var jszip = null;
    var xmlDoc = null;
    var paragraphes = [];
    var zones = [];
    var textesInitiaux = [];
    var zone = creer('div', 'gc-doc gc-doc-word');
    conteneur.textContent = '';
    conteneur.appendChild(zone);
    zone.appendChild(creer('p', 'gc-doc-aide', lectureSeule
      ? 'Lecture seule.'
      : 'Modifiez le texte des paragraphes puis cliquez sur « Enregistrer ». Les paragraphes non modifiés conservent leur mise en forme.'));
    var liste = creer('div', 'gc-doc-liste');
    zone.appendChild(liste);
    if (!EXT_WORD[extension(nom)]) {
      message(zone, 'L’édition intégrée prend en charge les fichiers Word .docx. Téléchargez le fichier pour le modifier dans Word.');
      return {
        type: 'word',
        estModifie: function () { return false; },
        obtenirOctets: function () { return Promise.resolve(enregistreOctets); },
        marquerEnregistre: function () {},
        detruire: function () { detruit = true; }
      };
    }
    function marquer() {
      if (modifie) return;
      modifie = true;
      if (signaler) signaler(true);
    }
    var pret = chargerJSZip().then(function (JSZip) {
      return JSZip.loadAsync(enregistreOctets).then(function (zip) {
        jszip = zip;
        var f = jszip.file('word/document.xml');
        if (!f) throw new Error('Document Word invalide (word/document.xml absent).');
        return f.async('string');
      });
    }).then(function (texteXml) {
      if (detruit) return;
      xmlDoc = new DOMParser().parseFromString(texteXml, 'application/xml');
      if (xmlDoc.getElementsByTagName('parsererror').length) throw new Error('Document Word illisible.');
      paragraphes = Array.prototype.slice.call(xmlDoc.getElementsByTagNameNS(W_NS, 'p'));
      if (!paragraphes.length) {
        message(zone, 'Aucun paragraphe détecté dans ce document Word.');
        return;
      }
      paragraphes.forEach(function (p, index) {
        var txt = extraireTexteWord(p);
        textesInitiaux.push(txt);
        var bloc = creer('div', 'gc-doc-bloc');
        var etiquette = creer('div', 'gc-doc-num', 'Paragraphe ' + (index + 1));
        var ta = document.createElement('textarea');
        ta.className = 'gc-champ-texte';
        ta.value = txt;
        ta.rows = Math.max(1, Math.min(12, txt.split('\n').length + Math.floor(txt.length / 90)));
        if (lectureSeule) ta.readOnly = true;
        ta.addEventListener('input', function () {
          if (ta.value !== textesInitiaux[index]) ta.classList.add('gc-champ-modifie');
          else ta.classList.remove('gc-champ-modifie');
          if (!lectureSeule) marquer();
        });
        zones.push(ta);
        bloc.appendChild(etiquette);
        bloc.appendChild(ta);
        liste.appendChild(bloc);
      });
    }).catch(function (err) {
      if (!detruit) message(zone, err.message || 'Impossible de lire ce document Word.');
    });
    function construireOctets() {
      paragraphes.forEach(function (p, index) {
        var ta = zones[index];
        if (!ta || ta.value === textesInitiaux[index]) return;
        var pPr = null;
        var rPr = null;
        for (var i = 0; i < p.childNodes.length; i++) {
          var n = p.childNodes[i];
          if (n.nodeType !== 1) continue;
          if (n.localName === 'pPr' && !pPr) pPr = n;
          if (n.localName === 'r') {
            for (var j = 0; j < n.childNodes.length; j++) {
              var rn = n.childNodes[j];
              if (rn.nodeType === 1 && rn.localName === 'rPr' && !rPr) rPr = rn.cloneNode(true);
            }
          }
        }
        while (p.firstChild) p.removeChild(p.firstChild);
        if (pPr) p.appendChild(pPr);
        var lignes = ta.value.split('\n');
        lignes.forEach(function (ligne, li) {
          if (!ligne.length && li === 0 && lignes.length === 1) return;
          var r = creerNoeudXml(xmlDoc, W_NS, 'w', 'r');
          if (rPr) r.appendChild(rPr.cloneNode(true));
          if (li > 0) r.appendChild(creerNoeudXml(xmlDoc, W_NS, 'w', 'br'));
          if (ligne.length) {
            var t = creerNoeudXml(xmlDoc, W_NS, 'w', 't', ligne);
            setXmlSpace(t);
            r.appendChild(t);
          }
          p.appendChild(r);
        });
        if (pPr && pPr.parentNode !== p) p.appendChild(pPr);
      });
      jszip.file('word/document.xml', serialiserXml(xmlDoc));
      return jszip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }).then(function (out) {
        dernierOctets = out;
        return out;
      });
    }
    return {
      type: 'word',
      estModifie: function () { return modifie; },
      obtenirOctets: function () {
        return pret.then(function () {
          if (!modifie) return enregistreOctets;
          return construireOctets();
        });
      },
      marquerEnregistre: function () {
        if (dernierOctets) enregistreOctets = dernierOctets;
        paragraphes.forEach(function (p, index) {
          if (zones[index]) {
            textesInitiaux[index] = zones[index].value;
            zones[index].classList.remove('gc-champ-modifie');
          }
        });
        modifie = false;
        if (signaler) signaler(false);
      },
      detruire: function () { detruit = true; }
    };
  }

  function editeurExcel(conteneur, octets, nom, lectureSeule, signaler) {
    var modifie = false;
    var enregistreOctets = octets;
    var dernierOctets = null;
    var detruit = false;
    var XLSX = null;
    var wb = null;
    var feuilles = [];
    var feuilleActive = '';
    var page = 0;
    var modifs = new Map();
    var PAGE_LIGNES = 100;
    var MAX_COLONNES = 80;
    var zone = creer('div', 'gc-doc gc-doc-xlsx');
    conteneur.textContent = '';
    conteneur.appendChild(zone);
    var aide = creer('p', 'gc-doc-aide', lectureSeule
      ? 'Lecture seule.'
      : 'Cliquez dans une cellule pour la modifier, puis cliquez sur « Enregistrer ».');
    zone.appendChild(aide);
    var onglets = creer('div', 'gc-xlsx-onglets');
    var pagination = creer('div', 'gc-xlsx-pagination');
    var note = creer('p', 'gc-doc-note');
    var tableau = creer('div', 'gc-xlsx-tableau');
    zone.appendChild(onglets);
    zone.appendChild(pagination);
    zone.appendChild(tableau);
    zone.appendChild(note);
    function marquer() {
      if (modifie) return;
      modifie = true;
      if (signaler) signaler(true);
    }
    function cleModif(nomFeuille, r, c) { return JSON.stringify([nomFeuille, r, c]); }
    function texteCellule(ws, r, c) {
      var cle = cleModif(feuilleActive, r, c);
      if (modifs.has(cle)) return modifs.get(cle);
      var addr = XLSX.utils.encode_cell({ r: r, c: c });
      var cell = ws[addr];
      if (!cell) return '';
      if (cell.f) return '=' + cell.f;
      if (cell.v == null) return '';
      if (cell.v instanceof Date) return cell.v.toISOString().slice(0, 10);
      if (cell.t === 'b') return cell.v ? 'TRUE' : 'FALSE';
      return String(cell.v);
    }
    function appliquerCellule(ws, r, c, brut) {
      var addr = XLSX.utils.encode_cell({ r: r, c: c });
      var cell = ws[addr] ? Object.assign({}, ws[addr]) : {};
      var txt = String(brut == null ? '' : brut);
      if (!txt.length) { delete ws[addr]; return; }
      delete cell.w;
      delete cell.f;
      delete cell.v;
      if (txt.charAt(0) === '=') {
        cell.t = 'n';
        cell.f = txt.slice(1);
      } else {
        var tr = txt.trim();
        if (tr === 'TRUE' || tr === 'FALSE') { cell.t = 'b'; cell.v = tr === 'TRUE'; }
        else if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(tr) && isFinite(Number(tr))) { cell.t = 'n'; cell.v = Number(tr); }
        else { cell.t = 's'; cell.v = txt; }
      }
      ws[addr] = cell;
      if (!ws['!ref']) ws['!ref'] = addr + ':' + addr;
      else {
        var range = XLSX.utils.decode_range(ws['!ref']);
        range.s.r = Math.min(range.s.r, r); range.s.c = Math.min(range.s.c, c);
        range.e.r = Math.max(range.e.r, r); range.e.c = Math.max(range.e.c, c);
        ws['!ref'] = XLSX.utils.encode_range(range);
      }
    }
    function rendreOnglets() {
      onglets.textContent = '';
      feuilles.forEach(function (nomF) {
        var b = creer('button', 'gc-xlsx-onglet' + (nomF === feuilleActive ? ' actif' : ''), nomF);
        b.type = 'button';
        b.addEventListener('click', function () { feuilleActive = nomF; page = 0; rendreOnglets(); rendreFeuille(); });
        onglets.appendChild(b);
      });
    }
    function rendreFeuille() {
      tableau.textContent = '';
      pagination.textContent = '';
      note.textContent = '';
      var ws = wb.Sheets[feuilleActive];
      if (!ws) return;
      var ref = ws['!ref'] || 'A1:A1';
      var range = XLSX.utils.decode_range(ref);
      var nbColonnes = Math.min(range.e.c - range.s.c + 1, MAX_COLONNES);
      var totalLignes = range.e.r - range.s.r + 1;
      var nbPages = Math.max(1, Math.ceil(totalLignes / PAGE_LIGNES));
      if (page > nbPages - 1) page = nbPages - 1;
      if (page < 0) page = 0;
      if (range.e.c - range.s.c + 1 > MAX_COLONNES) {
        note.textContent = 'Affichage limité aux ' + MAX_COLONNES + ' premières colonnes (les autres sont conservées).';
      }
      if (nbPages > 1) {
        var prec = creer('button', 'gc-xlsx-page', '← Précédentes');
        prec.type = 'button'; prec.disabled = page === 0 || lectureSeule;
        prec.addEventListener('click', function () { page--; rendreFeuille(); });
        var info = creer('span', 'gc-xlsx-page-info', 'Lignes ' + (range.s.r + page * PAGE_LIGNES + 1) + ' à ' + Math.min(range.e.r + 1, range.s.r + (page + 1) * PAGE_LIGNES) + ' sur ' + totalLignes);
        var suiv = creer('button', 'gc-xlsx-page', 'Suivantes →');
        suiv.type = 'button'; suiv.disabled = page >= nbPages - 1 || lectureSeule;
        suiv.addEventListener('click', function () { page++; rendreFeuille(); });
        pagination.appendChild(prec); pagination.appendChild(info); pagination.appendChild(suiv);
      }
      var table = creer('table', 'gc-xlsx-table');
      var thead = creer('thead');
      var trH = creer('tr');
      trH.appendChild(creer('th', 'gc-xlsx-coord', ''));
      for (var ci = 0; ci < nbColonnes; ci++) {
        trH.appendChild(creer('th', 'gc-xlsx-coord', XLSX.utils.encode_col(range.s.c + ci)));
      }
      thead.appendChild(trH);
      table.appendChild(thead);
      var tbody = creer('tbody');
      var debut = range.s.r + page * PAGE_LIGNES;
      var fin = Math.min(range.e.r, debut + PAGE_LIGNES - 1);
      for (var r = debut; r <= fin; r++) {
        var tr = creer('tr');
        tr.appendChild(creer('th', 'gc-xlsx-coord', String(r + 1)));
        for (var c = range.s.c; c < range.s.c + nbColonnes; c++) {
          var td = creer('td', 'gc-xlsx-case', texteCellule(ws, r, c));
          td.dataset.r = String(r); td.dataset.c = String(c);
          var cle = cleModif(feuilleActive, r, c);
          if (modifs.has(cle)) td.classList.add('gc-xlsx-modifie');
          if (!lectureSeule) td.contentEditable = 'true';
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      tableau.appendChild(table);
    }
    tableau.addEventListener('input', function (e) {
      var td = e.target && e.target.closest ? e.target.closest('td.gc-xlsx-case') : null;
      if (!td || lectureSeule) return;
      var r = Number(td.dataset.r), c = Number(td.dataset.c);
      modifs.set(cleModif(feuilleActive, r, c), td.textContent || '');
      td.classList.add('gc-xlsx-modifie');
      marquer();
    });
    tableau.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target && e.target.classList && e.target.classList.contains('gc-xlsx-case')) {
        e.preventDefault();
        e.target.blur();
      }
    });
    var pret = chargerXLSX().then(function (lib) {
      XLSX = lib;
      wb = XLSX.read(enregistreOctets, { type: 'array', cellDates: true, cellStyles: true });
      feuilles = wb.SheetNames.slice();
      if (!feuilles.length) throw new Error('Classeur vide.');
      feuilleActive = feuilles[0];
      rendreOnglets();
      rendreFeuille();
    }).catch(function (err) {
      if (!detruit) message(zone, err.message || 'Impossible de lire ce classeur.');
    });
    function construireOctets() {
      modifs.forEach(function (valeur, cle) {
        var parts = JSON.parse(cle);
        var ws = wb.Sheets[parts[0]];
        if (ws) appliquerCellule(ws, Number(parts[1]), Number(parts[2]), valeur);
      });
      var ext = extension(nom);
      var bookType = 'xlsx';
      if (ext === 'xls') bookType = 'biff8';
      else if (ext === 'ods') bookType = 'ods';
      var out;
      try {
        out = XLSX.write(wb, { bookType: bookType, type: 'array', cellStyles: true });
      } catch (e) {
        out = XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true });
      }
      var u8 = out instanceof Uint8Array ? out : new Uint8Array(out);
      dernierOctets = u8;
      return u8;
    }
    return {
      type: 'excel',
      estModifie: function () { return modifie; },
      obtenirOctets: function () {
        return pret.then(function () {
          if (!modifie) return enregistreOctets;
          return construireOctets();
        });
      },
      marquerEnregistre: function () {
        if (dernierOctets) enregistreOctets = dernierOctets;
        modifs.clear();
        var cells = tableau.querySelectorAll('td.gc-xlsx-modifie');
        for (var i = 0; i < cells.length; i++) cells[i].classList.remove('gc-xlsx-modifie');
        modifie = false;
        if (signaler) signaler(false);
      },
      detruire: function () { detruit = true; }
    };
  }

  function editeurPdf(conteneur, octets, nom, lectureSeule, signaler) {
    var modifie = false;
    var enregistreOctets = octets;
    var dernierOctets = null;
    var detruit = false;
    var PDFLib = null;
    var pdfDoc = null;
    var police = null;
    var pageCourante = 0;
    var previewUrl = null;
    var octetsGeneres = null;
    var zone = creer('div', 'gc-doc gc-doc-pdf');
    conteneur.textContent = '';
    conteneur.appendChild(zone);
    zone.appendChild(creer('p', 'gc-doc-aide', lectureSeule
      ? 'Lecture seule.'
      : 'Utilisez les outils pour faire pivoter, supprimer ou ajouter des pages, ou insérer du texte, puis cliquez sur « Enregistrer ».'));
    var barre = creer('div', 'gc-pdf-outils');
    var selectPage = document.createElement('select');
    selectPage.className = 'gc-pdf-page';
    selectPage.setAttribute('aria-label', 'Page');
    barre.appendChild(selectPage);
    var btnGauche = creer('button', 'gc-pdf-btn', '⟲ −90°'); btnGauche.type = 'button';
    var btnDroite = creer('button', 'gc-pdf-btn', '⟳ +90°'); btnDroite.type = 'button';
    var btnSuppr = creer('button', 'gc-pdf-btn gc-danger', 'Supprimer la page'); btnSuppr.type = 'button';
    var btnAjoutPage = creer('button', 'gc-pdf-btn', 'Ajouter une page blanche'); btnAjoutPage.type = 'button';
    barre.appendChild(btnGauche); barre.appendChild(btnDroite); barre.appendChild(btnSuppr); barre.appendChild(btnAjoutPage);
    var zoneTexte = creer('div', 'gc-pdf-texte');
    var champTexte = document.createElement('input');
    champTexte.type = 'text'; champTexte.placeholder = 'Texte à ajouter…'; champTexte.className = 'gc-pdf-champ-texte';
    var champX = document.createElement('input'); champX.type = 'number'; champX.value = '40'; champX.step = '1'; champX.title = 'Position X'; champX.className = 'gc-pdf-num';
    var champY = document.createElement('input'); champY.type = 'number'; champY.value = '40'; champY.step = '1'; champY.title = 'Position Y'; champY.className = 'gc-pdf-num';
    var champTaille = document.createElement('input'); champTaille.type = 'number'; champTaille.value = '14'; champTaille.min = '6'; champTaille.max = '144'; champTaille.title = 'Taille'; champTaille.className = 'gc-pdf-num';
    var btnTexte = creer('button', 'gc-pdf-btn', 'Ajouter le texte'); btnTexte.type = 'button';
    zoneTexte.appendChild(champTexte); zoneTexte.appendChild(creer('span', 'gc-pdf-label', 'X')); zoneTexte.appendChild(champX);
    zoneTexte.appendChild(creer('span', 'gc-pdf-label', 'Y')); zoneTexte.appendChild(champY);
    zoneTexte.appendChild(creer('span', 'gc-pdf-label', 'Taille')); zoneTexte.appendChild(champTaille);
    zoneTexte.appendChild(btnTexte);
    var etat = creer('p', 'gc-pdf-etat');
    etat.setAttribute('role', 'status');
    var iframe = document.createElement('iframe');
    iframe.className = 'gc-pdf-apercu';
    iframe.title = 'Aperçu PDF';
    if (lectureSeule) {
      barre.hidden = true;
      zoneTexte.hidden = true;
    } else {
      zone.appendChild(barre);
      zone.appendChild(zoneTexte);
    }
    zone.appendChild(etat);
    zone.appendChild(iframe);
    function marquer() {
      if (modifie) return;
      modifie = true;
      if (signaler) signaler(true);
    }
    function majSelect() {
      selectPage.textContent = '';
      var n = pdfDoc.getPageCount();
      for (var i = 0; i < n; i++) {
        var o = document.createElement('option');
        o.value = String(i);
        o.textContent = 'Page ' + (i + 1) + ' / ' + n;
        selectPage.appendChild(o);
      }
      if (pageCourante >= n) pageCourante = n - 1;
      if (pageCourante < 0) pageCourante = 0;
      selectPage.value = String(pageCourante);
      btnSuppr.disabled = n <= 1;
    }
    function changerApercu(bytes) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      iframe.src = previewUrl;
    }
    function regenerer() {
      return pdfDoc.save().then(function (bytes) {
        octetsGeneres = bytes;
        changerApercu(bytes);
        majSelect();
      });
    }
    function action(fn) {
      if (lectureSeule) return;
      etat.textContent = 'Traitement…';
      Promise.resolve().then(fn).then(function () {
        marquer();
        return regenerer();
      }).then(function () {
        etat.textContent = '';
      }).catch(function (err) {
        etat.textContent = err.message || 'Action impossible.';
      });
    }
    selectPage.addEventListener('change', function () {
      pageCourante = Math.max(0, Number(selectPage.value) || 0);
    });
    btnGauche.addEventListener('click', function () {
      action(function () {
        var p = pdfDoc.getPage(pageCourante);
        var a = (p.getRotation().angle || 0) - 90;
        p.setRotation(PDFLib.degrees(((a % 360) + 360) % 360));
      });
    });
    btnDroite.addEventListener('click', function () {
      action(function () {
        var p = pdfDoc.getPage(pageCourante);
        var a = (p.getRotation().angle || 0) + 90;
        p.setRotation(PDFLib.degrees(((a % 360) + 360) % 360));
      });
    });
    btnSuppr.addEventListener('click', function () {
      action(function () {
        if (pdfDoc.getPageCount() <= 1) throw new Error('Impossible de supprimer la seule page du PDF.');
        pdfDoc.removePage(pageCourante);
        if (pageCourante >= pdfDoc.getPageCount()) pageCourante = pdfDoc.getPageCount() - 1;
      });
    });
    btnAjoutPage.addEventListener('click', function () {
      action(function () {
        var taille = pdfDoc.getPage(pageCourante).getSize();
        pdfDoc.addPage([taille.width, taille.height]);
        pageCourante = pdfDoc.getPageCount() - 1;
      });
    });
    btnTexte.addEventListener('click', function () {
      var texte = champTexte.value;
      if (!texte) { etat.textContent = 'Saisissez un texte à ajouter.'; return; }
      etat.textContent = 'Traitement…';
      Promise.resolve().then(function () {
        if (!police) return pdfDoc.embedFont(PDFLib.StandardFonts.Helvetica).then(function (f) { police = f; });
      }).then(function () {
        var p = pdfDoc.getPage(pageCourante);
        var x = Number(champX.value);
        var y = Number(champY.value);
        var taille = Math.max(6, Math.min(144, Number(champTaille.value) || 14));
        if (!isFinite(x) || !isFinite(y)) throw new Error('Coordonnées invalides.');
        var lignes = texte.split('\n');
        lignes.forEach(function (ligne, li) {
          p.drawText(ligne, { x: x, y: y - li * taille * 1.25, size: taille, font: police, color: PDFLib.rgb(0, 0, 0) });
        });
        marquer();
        return regenerer();
      }).then(function () {
        etat.textContent = 'Texte ajouté.';
      }).catch(function (err) {
        etat.textContent = /WinAnsi|encode/i.test(String(err && err.message))
          ? 'Texte non pris en charge par la police PDF standard (caractères spéciaux).'
          : (err.message || 'Ajout de texte impossible.');
      });
    });
    var pret = chargerPDFLib().then(function (lib) {
      PDFLib = lib;
      return PDFLib.PDFDocument.load(enregistreOctets, { ignoreEncryption: true });
    }).then(function (doc) {
      if (detruit) return;
      pdfDoc = doc;
      changerApercu(enregistreOctets);
      majSelect();
    }).catch(function (err) {
      if (!detruit) message(zone, err.message || 'Impossible de lire ce PDF.');
    });
    return {
      type: 'pdf',
      estModifie: function () { return modifie; },
      obtenirOctets: function () {
        return pret.then(function () {
          if (!modifie) return enregistreOctets;
          if (octetsGeneres) return octetsGeneres;
          return pdfDoc.save().then(function (bytes) { octetsGeneres = bytes; return bytes; });
        });
      },
      marquerEnregistre: function () {
        if (octetsGeneres) enregistreOctets = octetsGeneres;
        modifie = false;
        if (signaler) signaler(false);
      },
      detruire: function () {
        detruit = true;
        if (previewUrl) URL.revokeObjectURL(previewUrl);
      }
    };
  }

  var A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  function extraireTexteDiapo(p) {
    var out = '';
    function visiter(n) {
      if (n.nodeType === 1) {
        var ln = n.localName;
        if (n.namespaceURI === A_NS && ln === 't') { out += n.textContent || ''; return; }
        if (n.namespaceURI === A_NS && ln === 'br') { out += '\n'; return; }
        if (n.namespaceURI === A_NS && (ln === 'pPr' || ln === 'endParaRPr' || ln === 'rPr')) return;
      }
      var enfants = n.childNodes || [];
      for (var i = 0; i < enfants.length; i++) visiter(enfants[i]);
    }
    visiter(p);
    return out;
  }
  function editeurPowerPoint(conteneur, octets, nom, lectureSeule, signaler) {
    var modifie = false;
    var enregistreOctets = octets;
    var dernierOctets = null;
    var detruit = false;
    var jszip = null;
    var paragraphes = [];
    var zones = [];
    var textesInitiaux = [];
    var zone = creer('div', 'gc-doc gc-doc-ppt');
    conteneur.textContent = '';
    conteneur.appendChild(zone);
    zone.appendChild(creer('p', 'gc-doc-aide', lectureSeule
      ? 'Lecture seule.'
      : 'Modifiez le texte des diapositives puis cliquez sur « Enregistrer ». Les formes et la mise en page sont conservées.'));
    var liste = creer('div', 'gc-doc-liste');
    zone.appendChild(liste);
    var ext = extension(nom);
    if (!EXT_PPT[ext]) {
      message(zone, 'L’édition intégrée prend en charge les présentations PowerPoint .pptx. Téléchargez le fichier pour le modifier dans PowerPoint.');
      return {
        type: 'powerpoint',
        estModifie: function () { return false; },
        obtenirOctets: function () { return Promise.resolve(enregistreOctets); },
        marquerEnregistre: function () {},
        detruire: function () { detruit = true; }
      };
    }
    function marquer() {
      if (modifie) return;
      modifie = true;
      if (signaler) signaler(true);
    }
    var pret = chargerJSZip().then(function (JSZip) {
      return JSZip.loadAsync(enregistreOctets).then(function (zip) {
        jszip = zip;
        var chemins = [];
        jszip.forEach(function (chemin) {
          if (/^ppt\/slides\/slide\d+\.xml$/.test(chemin)) chemins.push(chemin);
        });
        chemins.sort(function (a, b) {
          var na = Number((a.match(/slide(\d+)\.xml$/) || [])[1]) || 0;
          var nb = Number((b.match(/slide(\d+)\.xml$/) || [])[1]) || 0;
          return na - nb;
        });
        if (!chemins.length) throw new Error('Présentation PowerPoint invalide (aucune diapositive).');
        return Promise.all(chemins.map(function (chemin) {
          return jszip.file(chemin).async('string').then(function (xml) {
            return { chemin: chemin, xml: xml };
          });
        }));
      });
    }).then(function (feuilles) {
      if (detruit) return;
      feuilles.forEach(function (feuille, indexDiapo) {
        var xmlDoc = new DOMParser().parseFromString(feuille.xml, 'application/xml');
        if (xmlDoc.getElementsByTagName('parsererror').length) {
          throw new Error('Diapositive ' + (indexDiapo + 1) + ' illisible.');
        }
        var ps = Array.prototype.slice.call(xmlDoc.getElementsByTagNameNS(A_NS, 'p'));
        var section = creer('div', 'gc-doc-section');
        section.appendChild(creer('h3', 'gc-doc-titre-section', 'Diapositive ' + (indexDiapo + 1)));
        if (!ps.length) {
          section.appendChild(creer('p', 'gc-doc-vide', 'Aucun texte sur cette diapositive.'));
        }
        ps.forEach(function (p) {
          var txt = extraireTexteDiapo(p);
          var i = paragraphes.length;
          paragraphes.push({ doc: xmlDoc, chemin: feuille.chemin, p: p });
          textesInitiaux.push(txt);
          var bloc = creer('div', 'gc-doc-bloc');
          var etiquette = creer('div', 'gc-doc-num', 'Texte ' + (i + 1));
          var ta = document.createElement('textarea');
          ta.className = 'gc-champ-texte';
          ta.value = txt;
          ta.rows = Math.max(1, Math.min(10, txt.split('\n').length + Math.floor(txt.length / 90)));
          if (lectureSeule) ta.readOnly = true;
          ta.addEventListener('input', function () {
            if (ta.value !== textesInitiaux[i]) ta.classList.add('gc-champ-modifie');
            else ta.classList.remove('gc-champ-modifie');
            if (!lectureSeule) marquer();
          });
          zones.push(ta);
          bloc.appendChild(etiquette);
          bloc.appendChild(ta);
          section.appendChild(bloc);
        });
        liste.appendChild(section);
      });
    }).catch(function (err) {
      if (!detruit) message(zone, err.message || 'Impossible de lire cette présentation PowerPoint.');
    });
    function construireOctets() {
      var docsModifies = new Map();
      paragraphes.forEach(function (entree, index) {
        var ta = zones[index];
        if (!ta || ta.value === textesInitiaux[index]) return;
        var p = entree.p;
        var pPr = null;
        var rPr = null;
        for (var i = 0; i < p.childNodes.length; i++) {
          var n = p.childNodes[i];
          if (n.nodeType !== 1) continue;
          if (n.localName === 'pPr' && !pPr) pPr = n;
          if (n.localName === 'r') {
            for (var j = 0; j < n.childNodes.length; j++) {
              var rn = n.childNodes[j];
              if (rn.nodeType === 1 && rn.localName === 'rPr' && !rPr) rPr = rn.cloneNode(true);
            }
          }
        }
        while (p.firstChild) p.removeChild(p.firstChild);
        if (pPr) p.appendChild(pPr);
        var lignes = ta.value.split('\n');
        lignes.forEach(function (ligne, li) {
          if (li > 0) p.appendChild(creerNoeudXml(entree.doc, A_NS, 'a', 'br'));
          if (!ligne.length) return;
          var r = creerNoeudXml(entree.doc, A_NS, 'a', 'r');
          if (rPr) r.appendChild(rPr.cloneNode(true));
          var t = creerNoeudXml(entree.doc, A_NS, 'a', 't', ligne);
          setXmlSpace(t);
          r.appendChild(t);
          p.appendChild(r);
        });
        if (pPr && pPr.parentNode !== p) p.appendChild(pPr);
        var groupe = docsModifies.get(entree.chemin);
        if (!groupe) { groupe = { doc: entree.doc, modifie: true }; docsModifies.set(entree.chemin, groupe); }
      });
      docsModifies.forEach(function (groupe, chemin) {
        jszip.file(chemin, serialiserXml(groupe.doc));
      });
      return jszip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }).then(function (out) {
        dernierOctets = out;
        return out;
      });
    }
    return {
      type: 'powerpoint',
      estModifie: function () { return modifie; },
      obtenirOctets: function () {
        return pret.then(function () {
          if (!modifie) return enregistreOctets;
          return construireOctets();
        });
      },
      marquerEnregistre: function () {
        if (dernierOctets) enregistreOctets = dernierOctets;
        paragraphes.forEach(function (p, index) {
          if (zones[index]) {
            textesInitiaux[index] = zones[index].value;
            zones[index].classList.remove('gc-champ-modifie');
          }
        });
        modifie = false;
        if (signaler) signaler(false);
      },
      detruire: function () { detruit = true; }
    };
  }

  function creerEditeur(options) {
    var conteneur = options.conteneur;
    var nom = options.nom || 'fichier';
    var brut = options.octets || new Uint8Array(0);
    var octets = brut instanceof Uint8Array ? brut : new Uint8Array(brut);
    var lectureSeule = Boolean(options.lectureSeule);
    var signaler = typeof options.onModification === 'function' ? options.onModification : null;
    var type = options.type || typeDocument(nom, options.mime);
    if (type === 'word') return editeurWord(conteneur, octets, nom, lectureSeule, signaler);
    if (type === 'powerpoint') return editeurPowerPoint(conteneur, octets, nom, lectureSeule, signaler);
    if (type === 'excel') return editeurExcel(conteneur, octets, nom, lectureSeule, signaler);
    if (type === 'pdf') return editeurPdf(conteneur, octets, nom, lectureSeule, signaler);
    conteneur.textContent = '';
    if (type === 'google') {
      message(conteneur, 'Les fichiers .gdoc, .gsheet et .gslides sont des raccourcis Google Drive et ne contiennent pas le document. Exportez-le en .docx, .pptx ou .xlsx pour le lire et le modifier ici.');
    } else {
      message(conteneur, 'Aperçu et édition indisponibles pour ce type de document.');
    }
    return {
      type: type || 'inconnu',
      estModifie: function () { return false; },
      obtenirOctets: function () { return Promise.resolve(octets); },
      marquerEnregistre: function () {},
      detruire: function () {}
    };
  }

  window.GC_Documents = {
    typeDocument: typeDocument,
    estDocument: function (nom, mime) { return Boolean(typeDocument(nom, mime)); },
    creerEditeur: creerEditeur
  };
})();
