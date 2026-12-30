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

  // ── PowerPoint : visionneuse de diapositives en lecture seule ──
  var R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  var MIME_IMAGES_PPT = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon'
  };
  var COULEURS_PRESET_PPT = {
    black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF',
    yellow: 'FFFF00', gray: '808080', grey: '808080', orange: 'FFA500', purple: '800080'
  };

  function enfantsNom(noeud, nom) {
    var out = [];
    if (!noeud) return out;
    var liste = noeud.childNodes || [];
    for (var i = 0; i < liste.length; i++) {
      var c = liste[i];
      if (c.nodeType === 1 && (!nom || c.localName === nom)) out.push(c);
    }
    return out;
  }
  function premierNom(noeud, nom) {
    if (!noeud) return null;
    var liste = noeud.childNodes || [];
    for (var i = 0; i < liste.length; i++) {
      if (liste[i].nodeType === 1 && liste[i].localName === nom) return liste[i];
    }
    return null;
  }
  function cheminNom(noeud, noms) {
    var cur = noeud;
    for (var i = 0; i < noms.length && cur; i++) cur = premierNom(cur, noms[i]);
    return cur;
  }
  function trouverDescendant(racine, nom) {
    if (!racine) return null;
    if (racine.nodeType === 1 && racine.localName === nom) return racine;
    var kids = enfantsNom(racine);
    for (var i = 0; i < kids.length; i++) {
      var r = trouverDescendant(kids[i], nom);
      if (r) return r;
    }
    return null;
  }
  function nombreAttr(noeud, nom, defaut) {
    if (!noeud) return defaut;
    var v = noeud.getAttribute(nom);
    if (v === null || v === '') return defaut;
    var n = Number(v);
    return isFinite(n) ? n : defaut;
  }
  function boolAttr(noeud, nom) {
    if (!noeud || !noeud.hasAttribute(nom)) return false;
    var v = String(noeud.getAttribute(nom) || '').toLowerCase();
    return v !== '0' && v !== 'false';
  }
  function boolHerite(pr, def, nom) {
    if (pr && pr.hasAttribute(nom)) return boolAttr(pr, nom);
    if (def) return boolAttr(def, nom);
    return false;
  }
  function attrRel(noeud, localName) {
    if (!noeud) return '';
    if (noeud.hasAttributeNS(R_NS, localName)) return noeud.getAttributeNS(R_NS, localName);
    var attrs = noeud.attributes || [];
    for (var i = 0; i < attrs.length; i++) {
      if (attrs[i].localName === localName && attrs[i].namespaceURI) return attrs[i].value;
    }
    return '';
  }
  function parserXmlSure(texte) {
    var doc = new DOMParser().parseFromString(texte, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('XML illisible.');
    return doc;
  }
  function dossierZip(chemin) {
    var i = chemin.lastIndexOf('/');
    return i >= 0 ? chemin.slice(0, i + 1) : '';
  }
  function normaliserCheminZip(chemin) {
    var out = [];
    String(chemin || '').replace(/\\/g, '/').split('/').forEach(function (part) {
      if (!part || part === '.') return;
      if (part === '..') out.pop();
      else out.push(part);
    });
    return out.join('/');
  }
  function cheminRelsZip(chemin) {
    var i = chemin.lastIndexOf('/');
    var dossier = i >= 0 ? chemin.slice(0, i + 1) : '';
    var base = i >= 0 ? chemin.slice(i + 1) : chemin;
    return dossier + '_rels/' + base + '.rels';
  }
  function lireRels(zip, chemin) {
    var f = zip.file(cheminRelsZip(chemin));
    if (!f) return Promise.resolve({});
    return f.async('string').then(function (xml) {
      var doc = parserXmlSure(xml);
      var map = {};
      var all = doc.getElementsByTagName('*');
      for (var i = 0; i < all.length; i++) {
        var el = all[i];
        if (el.localName !== 'Relationship') continue;
        var id = el.getAttribute('Id') || el.getAttribute('id');
        if (!id) continue;
        var cible = el.getAttribute('Target') || '';
        var externe = String(el.getAttribute('TargetMode') || '').toLowerCase() === 'external';
        var type = el.getAttribute('Type') || '';
        var cibleN = cible;
        if (!externe) {
          try { cibleN = decodeURIComponent(cible); } catch (e) { /* conserve */ }
          cibleN = cible.charAt(0) === '/'
            ? normaliserCheminZip(cibleN.slice(1))
            : normaliserCheminZip(dossierZip(chemin) + cibleN);
        }
        map[id] = { cible: cibleN, type: type, externe: externe };
      }
      return map;
    });
  }
  function couleurDe(noeud, theme) {
    if (!noeud) return null;
    var ln = noeud.localName;
    if (ln === 'srgbClr') {
      var val = String(noeud.getAttribute('val') || '').trim();
      return /^[0-9a-fA-F]{6}$/.test(val) ? '#' + val : null;
    }
    if (ln === 'sysClr') {
      var last = String(noeud.getAttribute('lastClr') || '').trim();
      return /^[0-9a-fA-F]{6}$/.test(last) ? '#' + last : null;
    }
    if (ln === 'prstClr') {
      var p = COULEURS_PRESET_PPT[String(noeud.getAttribute('val') || '').toLowerCase()];
      return p ? '#' + p : null;
    }
    if (ln === 'schemeClr') {
      var v = String(noeud.getAttribute('val') || '');
      if (!v || v === 'phClr') return null;
      return (theme && theme[v]) || null;
    }
    var kids = enfantsNom(noeud);
    for (var i = 0; i < kids.length; i++) {
      var c = couleurDe(kids[i], theme);
      if (c) return c;
    }
    return null;
  }
  function extraireTheme(doc) {
    var map = {};
    if (!doc) return map;
    var all = doc.getElementsByTagName('*');
    var scheme = null;
    for (var i = 0; i < all.length; i++) {
      if (all[i].localName === 'clrScheme') { scheme = all[i]; break; }
    }
    if (!scheme) return map;
    enfantsNom(scheme).forEach(function (slot) {
      var noeudCouleur = null;
      (function trouver(n) {
        if (noeudCouleur) return;
        var kids = enfantsNom(n);
        for (var j = 0; j < kids.length; j++) {
          var ln = kids[j].localName;
          if (ln === 'srgbClr' || ln === 'sysClr' || ln === 'prstClr') { noeudCouleur = kids[j]; return; }
          trouver(kids[j]);
          if (noeudCouleur) return;
        }
      })(slot);
      if (noeudCouleur) {
        var c = couleurDe(noeudCouleur, {});
        if (c) map[slot.localName] = c;
      }
    });
    map.tx1 = map.dk1; map.bg1 = map.lt1; map.tx2 = map.dk2; map.bg2 = map.lt2;
    return map;
  }
  function remplissageDe(proprietes, theme, style) {
    if (proprietes) {
      if (premierNom(proprietes, 'noFill')) return null;
      var solid = premierNom(proprietes, 'solidFill');
      if (solid) return couleurDe(solid, theme);
      var grad = premierNom(proprietes, 'gradFill');
      if (grad) {
        var gsList = premierNom(grad, 'gsList');
        var stops = gsList ? enfantsNom(gsList, 'gs') : [];
        if (stops.length) return couleurDe(stops[0], theme);
      }
      var patt = premierNom(proprietes, 'pattFill');
      if (patt) {
        var fg = premierNom(patt, 'fgClr');
        return couleurDe(fg || patt, theme);
      }
    }
    if (style && style.localName === 'style') {
      var fillRef = premierNom(style, 'fillRef');
      if (fillRef && nombreAttr(fillRef, 'idx', 0) !== 0) {
        var c = couleurDe(fillRef, theme);
        if (c) return c;
      }
    }
    return null;
  }
  function bordureDe(spPr, theme, emParEmu) {
    if (!spPr) return null;
    var ln = premierNom(spPr, 'ln');
    if (!ln || premierNom(ln, 'noFill')) return null;
    var solid = premierNom(ln, 'solidFill');
    var c = solid ? couleurDe(solid, theme) : null;
    if (!c) return null;
    var wEmu = nombreAttr(ln, 'w', 12700);
    return { couleur: c, largeur: Math.max(wEmu * emParEmu, 0.05) };
  }
  function extraireFond(doc, theme) {
    var racine = doc && (doc.documentElement || doc);
    var cSld = premierNom(racine, 'cSld');
    if (!cSld) return null;
    var bg = premierNom(cSld, 'bg');
    if (!bg) return null;
    var bgPr = premierNom(bg, 'bgPr');
    if (bgPr) {
      if (premierNom(bgPr, 'noFill')) return null;
      var solid = premierNom(bgPr, 'solidFill');
      if (solid) return couleurDe(solid, theme);
      var grad = premierNom(bgPr, 'gradFill');
      if (grad) {
        var gsList = premierNom(grad, 'gsList');
        var stops = gsList ? enfantsNom(gsList, 'gs') : [];
        if (stops.length) return couleurDe(stops[0], theme);
      }
    }
    var bgRef = premierNom(bg, 'bgRef');
    if (bgRef) {
      var c = couleurDe(bgRef, theme);
      if (c) return c;
    }
    return null;
  }
  function extraireXfrm(forme) {
    var xfrm = null;
    var tag = forme.localName;
    if (tag === 'sp' || tag === 'pic' || tag === 'cxnSp') {
      var pr = premierNom(forme, 'spPr');
      xfrm = pr ? premierNom(pr, 'xfrm') : null;
    } else if (tag === 'graphicFrame') {
      xfrm = premierNom(forme, 'xfrm');
    } else if (tag === 'grpSp') {
      var gpr = premierNom(forme, 'grpSpPr');
      xfrm = gpr ? premierNom(gpr, 'xfrm') : null;
    }
    if (!xfrm) xfrm = premierNom(forme, 'xfrm');
    if (!xfrm) return null;
    var off = premierNom(xfrm, 'off');
    var ext = premierNom(xfrm, 'ext');
    if (!off || !ext) return null;
    var res = {
      x: nombreAttr(off, 'x', 0), y: nombreAttr(off, 'y', 0),
      cx: nombreAttr(ext, 'cx', 0), cy: nombreAttr(ext, 'cy', 0),
      rot: nombreAttr(xfrm, 'rot', 0) / 60000,
      flipH: boolAttr(xfrm, 'flipH'), flipV: boolAttr(xfrm, 'flipV')
    };
    var chOff = premierNom(xfrm, 'chOff');
    var chExt = premierNom(xfrm, 'chExt');
    if (chOff && chExt) {
      res.chX = nombreAttr(chOff, 'x', 0); res.chY = nombreAttr(chOff, 'y', 0);
      res.chCx = nombreAttr(chExt, 'cx', 0); res.chCy = nombreAttr(chExt, 'cy', 0);
    }
    return res;
  }
  function placeholderDe(forme) {
    var kids = enfantsNom(forme);
    for (var i = 0; i < kids.length; i++) {
      var nvPr = premierNom(kids[i], 'nvPr');
      if (nvPr) {
        var ph = premierNom(nvPr, 'ph');
        if (ph) return ph;
      }
    }
    return null;
  }
  function collecterPlaceholders(doc) {
    var map = { parIdx: {}, parType: {} };
    var arbre = trouverDescendant(doc.documentElement || doc, 'spTree');
    if (!arbre) return map;
    enfantsNom(arbre).forEach(function (forme) {
      if (['sp', 'pic', 'graphicFrame'].indexOf(forme.localName) === -1) return;
      var ph = placeholderDe(forme);
      if (!ph) return;
      var xfrm = extraireXfrm(forme);
      var taille = 0;
      var lstStyle = cheminNom(forme, ['txBody', 'lstStyle']);
      if (lstStyle) {
        var lvl1 = premierNom(lstStyle, 'lvl1pPr');
        var defRPr = lvl1 ? premierNom(lvl1, 'defRPr') : null;
        var sz = defRPr ? defRPr.getAttribute('sz') : null;
        if (sz) {
          var pt = Number(sz) / 100;
          if (isFinite(pt) && pt > 0) taille = pt;
        }
      }
      if (!xfrm && !taille) return;
      var entree = { xfrm: xfrm, taille: taille };
      var idx = ph.getAttribute('idx') || '';
      var type = ph.getAttribute('type') || 'body';
      if (idx !== '') map.parIdx[idx] = entree;
      if (!map.parType[type]) map.parType[type] = entree;
    });
    return map;
  }
  function chercherPlaceholder(placeholders, forme) {
    if (!placeholders) return null;
    var ph = placeholderDe(forme);
    if (!ph) return null;
    var idx = ph.getAttribute('idx') || '';
    var type = ph.getAttribute('type') || 'body';
    if (idx !== '' && placeholders.parIdx[idx]) return placeholders.parIdx[idx];
    return placeholders.parType[type] || null;
  }
  function extraireStylesMaster(doc) {
    var styles = { title: 0, body: 0 };
    var txStyles = trouverDescendant(doc.documentElement || doc, 'txStyles');
    if (!txStyles) return styles;
    function tailleStyle(style) {
      if (!style) return 0;
      var lvl = premierNom(style, 'lvl1pPr') || trouverDescendant(style, 'lvl1pPr');
      var def = lvl ? premierNom(lvl, 'defRPr') : null;
      var sz = def ? def.getAttribute('sz') : null;
      var pt = sz ? Number(sz) / 100 : 0;
      return isFinite(pt) && pt > 0 ? pt : 0;
    }
    styles.title = tailleStyle(premierNom(txStyles, 'titleStyle'));
    styles.body = tailleStyle(premierNom(txStyles, 'bodyStyle'));
    return styles;
  }
  function lirePresentation(zip) {
    var presFile = zip.file('ppt/presentation.xml');
    var presPromise = presFile ? presFile.async('string') : Promise.resolve(null);
    return Promise.all([presPromise, lireRels(zip, 'ppt/presentation.xml')]).then(function (res) {
      var xml = res[0], rels = res[1];
      var taille = { cx: 12192000, cy: 6858000 };
      var chemins = [];
      if (xml) {
        var doc = parserXmlSure(xml);
        var root = doc.documentElement;
        var sldSz = trouverDescendant(root, 'sldSz');
        if (sldSz) {
          var cx = nombreAttr(sldSz, 'cx', 0), cy = nombreAttr(sldSz, 'cy', 0);
          if (cx > 0 && cy > 0) taille = { cx: cx, cy: cy };
        }
        var sldIdLst = trouverDescendant(root, 'sldIdLst');
        if (sldIdLst) {
          enfantsNom(sldIdLst, 'sldId').forEach(function (sldId) {
            var rid = attrRel(sldId, 'id');
            var rel = rid ? rels[rid] : null;
            if (rel && !rel.externe && zip.file(rel.cible) && chemins.indexOf(rel.cible) === -1) chemins.push(rel.cible);
          });
        }
      }
      if (!chemins.length) {
        var trouves = [];
        zip.forEach(function (chemin) {
          if (/^ppt\/slides\/slide\d+\.xml$/.test(chemin)) trouves.push(chemin);
        });
        trouves.sort(function (a, b) {
          var na = Number((a.match(/slide(\d+)\.xml$/) || [])[1]) || 0;
          var nb = Number((b.match(/slide(\d+)\.xml$/) || [])[1]) || 0;
          return na - nb;
        });
        chemins = trouves;
      }
      var themePath = null;
      Object.keys(rels).forEach(function (id) {
        if (themePath) return;
        var rel = rels[id];
        if (rel && !rel.externe && /\/theme$/.test(rel.type) && zip.file(rel.cible)) themePath = rel.cible;
      });
      if (!themePath) {
        zip.forEach(function (chemin) {
          if (!themePath && /^ppt\/theme\/theme\d+\.xml$/.test(chemin)) themePath = chemin;
        });
      }
      return { taille: taille, chemins: chemins, themePath: themePath };
    });
  }
  function chargerMaster(zip, chemin, caches) {
    if (caches.masters[chemin]) return caches.masters[chemin];
    caches.masters[chemin] = zip.file(chemin).async('string').then(function (xml) {
      var doc = parserXmlSure(xml);
      return { fond: extraireFond(doc, caches.theme), styles: extraireStylesMaster(doc) };
    });
    return caches.masters[chemin];
  }
  function chargerLayout(zip, chemin, caches) {
    if (caches.layouts[chemin]) return caches.layouts[chemin];
    caches.layouts[chemin] = zip.file(chemin).async('string').then(function (xml) {
      var doc = parserXmlSure(xml);
      var fond = extraireFond(doc, caches.theme);
      var placeholders = collecterPlaceholders(doc);
      return lireRels(zip, chemin).then(function (rels) {
        var masterCible = '';
        Object.keys(rels).forEach(function (id) {
          if (!masterCible && rels[id] && !rels[id].externe && /slideMaster$/.test(rels[id].type)) masterCible = rels[id].cible;
        });
        if (!masterCible || !zip.file(masterCible)) {
          return { fond: fond, fondMaster: null, placeholders: placeholders, styles: { title: 0, body: 0 } };
        }
        return chargerMaster(zip, masterCible, caches).then(function (master) {
          return { fond: fond, fondMaster: master.fond, placeholders: placeholders, styles: master.styles };
        });
      });
    });
    return caches.layouts[chemin];
  }
  function chargerContexteDiapositive(zip, chemin, caches) {
    return lireRels(zip, chemin).then(function (rels) {
      var layoutCible = '';
      Object.keys(rels).forEach(function (id) {
        if (!layoutCible && rels[id] && !rels[id].externe && /slideLayout$/.test(rels[id].type)) layoutCible = rels[id].cible;
      });
      if (!layoutCible || !zip.file(layoutCible)) {
        return { rels: rels, placeholders: null, fondLayout: null, fondMaster: null, styles: { title: 0, body: 0 } };
      }
      return chargerLayout(zip, layoutCible, caches).then(function (layout) {
        return {
          rels: rels,
          placeholders: layout.placeholders,
          fondLayout: layout.fond,
          fondMaster: layout.fondMaster,
          styles: layout.styles || { title: 0, body: 0 }
        };
      });
    }).catch(function () {
      return { rels: {}, placeholders: null, fondLayout: null, fondMaster: null, styles: { title: 0, body: 0 } };
    });
  }
  function rendreTextePpt(txBody, theme, options) {
    options = options || {};
    var defautPt = options.defautPt || 18;
    var pxParPoint = options.pxParPoint || 1;
    var emParEmu = options.emParEmu || 0;
    var sansPadding = Boolean(options.sansPadding);
    var wrap = creer('div', 'gc-ppt-texte' + (sansPadding ? ' gc-ppt-texte-table' : ''));
    if (!txBody) return wrap;
    var bodyPr = premierNom(txBody, 'bodyPr');
    if (!sansPadding) {
      var lIns = Math.max(0, nombreAttr(bodyPr, 'lIns', 91440));
      var tIns = Math.max(0, nombreAttr(bodyPr, 'tIns', 45720));
      var rIns = Math.max(0, nombreAttr(bodyPr, 'rIns', 91440));
      var bIns = Math.max(0, nombreAttr(bodyPr, 'bIns', 45720));
      wrap.style.padding = (tIns * emParEmu) + 'em ' + (rIns * emParEmu) + 'em ' + (bIns * emParEmu) + 'em ' + (lIns * emParEmu) + 'em';
    }
    var anchor = bodyPr ? (bodyPr.getAttribute('anchor') || 't') : 't';
    wrap.style.justifyContent = anchor === 'ctr' ? 'center' : (anchor === 'b' ? 'flex-end' : 'flex-start');

    function stylerRun(span, rPr, defRPr) {
      var sz = rPr && rPr.getAttribute('sz');
      if (!sz && defRPr) sz = defRPr.getAttribute('sz');
      var pt = sz ? Number(sz) / 100 : defautPt;
      if (!isFinite(pt) || pt <= 0) pt = defautPt;
      span.style.fontSize = (pt * pxParPoint / 16) + 'em';
      if (boolHerite(rPr, defRPr, 'b')) span.style.fontWeight = '700';
      if (boolHerite(rPr, defRPr, 'i')) span.style.fontStyle = 'italic';
      var u = (rPr && rPr.getAttribute('u')) || (defRPr && defRPr.getAttribute('u'));
      if (u && u !== 'none') span.style.textDecoration = 'underline';
      var c = null;
      var sf = rPr ? premierNom(rPr, 'solidFill') : null;
      if (sf) c = couleurDe(sf, theme);
      if (!c && defRPr) {
        var sf2 = premierNom(defRPr, 'solidFill');
        if (sf2) c = couleurDe(sf2, theme);
      }
      if (c) span.style.color = c;
      var latin = premierNom(rPr, 'latin') || premierNom(defRPr, 'latin');
      if (latin) {
        var tf = latin.getAttribute('typeface');
        if (tf && tf.charAt(0) !== '+') span.style.fontFamily = '"' + tf.replace(/"/g, '') + '", "Segoe UI", Calibri, Arial, sans-serif';
      }
    }

    var paragraphes = enfantsNom(txBody, 'p');
    paragraphes.forEach(function (p) {
      var pEl = creer('div', 'gc-ppt-paragraphe');
      var pPr = premierNom(p, 'pPr');
      var defRPr = premierNom(pPr, 'defRPr') || premierNom(p, 'endParaRPr');
      var algn = pPr ? pPr.getAttribute('algn') : '';
      pEl.style.textAlign = algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : (algn === 'just' || algn === 'dist') ? 'justify' : 'left';
      var lvl = nombreAttr(pPr, 'lvl', 0);
      if (lvl > 0) pEl.style.marginLeft = (lvl * 1.2) + 'em';
      var puce = null;
      if (pPr && !premierNom(pPr, 'buNone')) {
        var buChar = premierNom(pPr, 'buChar');
        if (buChar) puce = buChar.getAttribute('char') || '•';
        else if (premierNom(pPr, 'buAutoNum')) puce = '•';
        else if (premierNom(pPr, 'buBlip')) puce = '•';
      }
      if (puce) pEl.appendChild(creer('span', 'gc-ppt-puce', puce + ' '));
      var nbRuns = 0;
      enfantsNom(p).forEach(function (run) {
        var ln = run.localName;
        if (ln === 'br') { pEl.appendChild(document.createElement('br')); return; }
        if (ln !== 'r' && ln !== 'fld') return;
        var rPr = premierNom(run, 'rPr');
        var t = premierNom(run, 't');
        var texte = t ? (t.textContent || '') : '';
        if (ln === 'fld' && !texte) return;
        var span = creer('span', 'gc-ppt-run', texte);
        stylerRun(span, rPr, defRPr);
        pEl.appendChild(span);
        nbRuns++;
      });
      if (!nbRuns) {
        var spanVide = creer('span', 'gc-ppt-run', '\u00a0');
        stylerRun(spanVide, null, defRPr);
        pEl.appendChild(spanVide);
      }
      wrap.appendChild(pEl);
    });
    if (!paragraphes.length) wrap.appendChild(creer('div', 'gc-ppt-paragraphe', '\u00a0'));
    return wrap;
  }
  function rendreTablePpt(tbl, theme, pxParPoint, emParEmu) {
    var table = creer('table', 'gc-ppt-table');
    var grid = premierNom(tbl, 'tblGrid');
    var cols = grid ? enfantsNom(grid, 'gridCol') : [];
    var largeurs = cols.map(function (c) { return Math.max(0, nombreAttr(c, 'w', 0)); });
    var total = largeurs.reduce(function (a, v) { return a + v; }, 0);
    if (total > 0) {
      var colgroup = document.createElement('colgroup');
      largeurs.forEach(function (w) {
        var col = document.createElement('col');
        col.style.width = (w / total * 100) + '%';
        colgroup.appendChild(col);
      });
      table.appendChild(colgroup);
    }
    var tbody = document.createElement('tbody');
    enfantsNom(tbl, 'tr').forEach(function (tr) {
      var trEl = document.createElement('tr');
      enfantsNom(tr, 'tc').forEach(function (tc) {
        var tcPr = premierNom(tc, 'tcPr');
        if (tcPr && (boolAttr(tcPr, 'hMerge') || boolAttr(tcPr, 'vMerge'))) return;
        var td = document.createElement('td');
        if (tcPr) {
          var colspan = nombreAttr(tcPr, 'gridSpan', 1);
          if (colspan > 1) td.colSpan = Math.min(colspan, 1000);
          var rowspan = nombreAttr(tcPr, 'rowSpan', 1);
          if (rowspan > 1) td.rowSpan = Math.min(rowspan, 1000);
          var fill = remplissageDe(tcPr, theme, null);
          if (fill) td.style.background = fill;
        }
        var txBody = premierNom(tc, 'txBody');
        if (txBody) {
          td.appendChild(rendreTextePpt(txBody, theme, {
            defautPt: 12, pxParPoint: pxParPoint, emParEmu: emParEmu, sansPadding: true
          }));
        }
        trEl.appendChild(td);
      });
      tbody.appendChild(trEl);
    });
    table.appendChild(tbody);
    return table;
  }
  function rendreDiapositivePpt(doc, ctxDiapo, theme, taille, zip, urls, etat, promessesImages) {
    var LARGEUR_VIRTUELLE = 960;
    var pxParEmu = LARGEUR_VIRTUELLE / taille.cx;
    var pxParPoint = pxParEmu * 12700;
    var emParEmu = pxParEmu / 16;
    var cadre = creer('div', 'gc-ppt-cadre');
    var diapo = creer('div', 'gc-ppt-diapo');
    cadre.appendChild(diapo);
    diapo.style.aspectRatio = String(taille.cx) + ' / ' + String(taille.cy);
    diapo.style.background = extraireFond(doc, theme) || ctxDiapo.fondLayout || ctxDiapo.fondMaster || '#ffffff';
    var arbre = trouverDescendant(doc.documentElement || doc, 'spTree');
    if (!arbre) return cadre;
    var nbElements = 0;
    var rels = ctxDiapo.rels || {};
    var ctxBase = { ox: 0, oy: 0, sx: 1, sy: 1 };

    function positionner(el, b) {
      el.style.left = (b.x / taille.cx * 100) + '%';
      el.style.top = (b.y / taille.cy * 100) + '%';
      el.style.width = (Math.max(b.cx, 0) / taille.cx * 100) + '%';
      el.style.height = (Math.max(b.cy, 0) / taille.cy * 100) + '%';
      var tr = [];
      if (b.rot) tr.push('rotate(' + b.rot + 'deg)');
      if (b.flipH) tr.push('scaleX(-1)');
      if (b.flipV) tr.push('scaleY(-1)');
      if (tr.length) el.style.transform = tr.join(' ');
    }
    function boiteDepuisXfrm(xfrm, ctx) {
      return {
        x: ctx.ox + xfrm.x * ctx.sx,
        y: ctx.oy + xfrm.y * ctx.sy,
        cx: xfrm.cx * ctx.sx,
        cy: xfrm.cy * ctx.sy,
        rot: xfrm.rot || 0,
        flipH: xfrm.flipH, flipV: xfrm.flipV
      };
    }
    function tailleDefaut(entreePh, ctxDiapo, typePh) {
      if (entreePh && entreePh.taille) return entreePh.taille;
      var styles = ctxDiapo.styles || {};
      if (typePh && /title/i.test(typePh) && styles.title) return styles.title;
      if (styles.body && (!typePh || /body|subtitle|obj|^$/i.test(typePh))) return styles.body;
      return 18;
    }
    function rendreImage(forme, b) {
      var boite = creer('div', 'gc-ppt-forme');
      positionner(boite, b);
      diapo.appendChild(boite);
      var blipFill = premierNom(forme, 'blipFill');
      var blip = blipFill ? premierNom(blipFill, 'blip') : null;
      var rid = attrRel(blip, 'embed');
      var rel = rid ? rels[rid] : null;
      if (!rel || rel.externe || !zip.file(rel.cible)) return;
      var mime = MIME_IMAGES_PPT[extension(rel.cible)];
      if (!mime) return;
      var img = document.createElement('img');
      img.className = 'gc-ppt-image';
      img.alt = '';
      img.draggable = false;
      boite.appendChild(img);
      var chargement = zip.file(rel.cible).async('uint8array').then(function (bytes) {
        if (etat.detruit) return;
        var url = URL.createObjectURL(new Blob([bytes], { type: mime }));
        urls.push(url);
        img.src = url;
      }).catch(function () {});
      promessesImages.push(chargement);
    }
    function rendreGraphicFrame(forme, b) {
      var graphicData = cheminNom(forme, ['graphic', 'graphicData']);
      var tbl = graphicData ? premierNom(graphicData, 'tbl') : null;
      var boite = creer('div', 'gc-ppt-forme');
      positionner(boite, b);
      if (tbl) {
        boite.classList.add('gc-ppt-forme-table');
        boite.appendChild(rendreTablePpt(tbl, theme, pxParPoint, emParEmu));
      } else {
        var textes = [];
        var all = forme.getElementsByTagName('*');
        for (var i = 0; i < all.length; i++) {
          if (all[i].localName === 't' && all[i].textContent) textes.push(all[i].textContent);
        }
        if (textes.join('').trim()) {
          boite.appendChild(creer('div', 'gc-ppt-texte', textes.join('\n')));
        } else {
          var uri = graphicData ? (graphicData.getAttribute('uri') || '') : '';
          var libelle = /chart/.test(uri) ? 'Graphique' : /diagram/.test(uri) ? 'Schéma' : 'Objet intégré';
          boite.classList.add('gc-ppt-objet');
          boite.appendChild(creer('span', 'gc-ppt-objet-texte', libelle));
        }
      }
      diapo.appendChild(boite);
    }
    function rendreForme(forme, ctx) {
      var tag = forme.localName;
      if (tag === 'grpSp') {
        var gx = extraireXfrm(forme);
        var nctx = ctx;
        if (gx && gx.cx > 0 && gx.cy > 0 && gx.chCx > 0 && gx.chCy > 0) {
          var rx = gx.cx / gx.chCx, ry = gx.cy / gx.chCy;
          nctx = {
            ox: ctx.ox + (gx.x - gx.chX * rx) * ctx.sx,
            oy: ctx.oy + (gx.y - gx.chY * ry) * ctx.sy,
            sx: rx * ctx.sx,
            sy: ry * ctx.sy
          };
        } else if (gx) {
          nctx = { ox: ctx.ox + gx.x * ctx.sx, oy: ctx.oy + gx.y * ctx.sy, sx: ctx.sx, sy: ctx.sy };
        }
        enfantsNom(forme).forEach(function (enfant) {
          if (['sp', 'pic', 'graphicFrame', 'grpSp', 'cxnSp'].indexOf(enfant.localName) !== -1) rendreForme(enfant, nctx);
        });
        return;
      }
      if (['sp', 'pic', 'graphicFrame', 'cxnSp'].indexOf(tag) === -1) return;
      var entreePh = chercherPlaceholder(ctxDiapo.placeholders, forme);
      var xfrm = extraireXfrm(forme) || (entreePh && entreePh.xfrm);
      if (!xfrm) return;
      var b = boiteDepuisXfrm(xfrm, ctx);
      if (b.cx <= 0 || b.cy <= 0) return;
      if (tag === 'pic') { rendreImage(forme, b); nbElements++; return; }
      if (tag === 'graphicFrame') { rendreGraphicFrame(forme, b); nbElements++; return; }
      if (tag === 'cxnSp') return;
      var spPr = premierNom(forme, 'spPr');
      var style = premierNom(forme, 'style');
      var fill = remplissageDe(spPr, theme, style);
      var bord = bordureDe(spPr, theme, emParEmu);
      var txBody = premierNom(forme, 'txBody');
      var aTexte = false;
      if (txBody) {
        var ts = txBody.getElementsByTagName('*');
        for (var i = 0; i < ts.length; i++) {
          if (ts[i].localName === 't' && (ts[i].textContent || '').trim()) { aTexte = true; break; }
        }
      }
      if (!fill && !bord && !aTexte) return;
      var boite = creer('div', 'gc-ppt-forme');
      positionner(boite, b);
      if (fill) boite.style.background = fill;
      if (bord) boite.style.border = bord.largeur + 'em solid ' + bord.couleur;
      var prstGeom = spPr ? premierNom(spPr, 'prstGeom') : null;
      var prst = prstGeom ? (prstGeom.getAttribute('prst') || '') : '';
      if (prst === 'ellipse' || prst === 'circle') boite.style.borderRadius = '50%';
      else if (prst === 'roundRect' || prst === 'round2SameRect') boite.style.borderRadius = '0.6em';
      if (txBody) {
        var ph = placeholderDe(forme);
        var typePh = ph ? (ph.getAttribute('type') || 'body') : '';
        boite.appendChild(rendreTextePpt(txBody, theme, {
          defautPt: tailleDefaut(entreePh, ctxDiapo, typePh),
          pxParPoint: pxParPoint,
          emParEmu: emParEmu
        }));
      }
      diapo.appendChild(boite);
      nbElements++;
    }

    enfantsNom(arbre).forEach(function (forme) {
      if (['sp', 'pic', 'graphicFrame', 'grpSp', 'cxnSp'].indexOf(forme.localName) !== -1) rendreForme(forme, ctxBase);
    });
    if (!nbElements) {
      diapo.appendChild(creer('div', 'gc-ppt-diapo-vide', 'Diapositive sans contenu détecté.'));
    }
    return cadre;
  }
  function editeurPowerPoint(conteneur, octets, nom, lectureSeule, signaler) {
    var enregistreOctets = octets;
    var detruit = false;
    var urls = [];
    var etat = { detruit: false };
    var zone = creer('div', 'gc-doc gc-doc-ppt');
    conteneur.textContent = '';
    conteneur.appendChild(zone);
    var barre = creer('div', 'gc-ppt-barre');
    var info = creer('span', 'gc-ppt-info', 'Lecture seule — chargement des diapositives…');
    var aide = creer('span', 'gc-ppt-aide', 'Cliquez sur la diapositive ou utilisez les flèches du clavier');
    barre.appendChild(info);
    barre.appendChild(aide);
    var liste = creer('div', 'gc-ppt-liste');
    var nav = creer('div', 'gc-ppt-nav');
    nav.hidden = true;
    nav.setAttribute('role', 'group');
    nav.setAttribute('aria-label', 'Navigation des diapositives');
    var btnPrec = creer('button', 'gc-ppt-btn', '‹ Précédente');
    btnPrec.type = 'button';
    btnPrec.setAttribute('aria-label', 'Diapositive précédente');
    var compteur = creer('span', 'gc-ppt-compteur', '');
    compteur.setAttribute('aria-live', 'polite');
    var btnSuiv = creer('button', 'gc-ppt-btn', 'Suivante ›');
    btnSuiv.type = 'button';
    btnSuiv.setAttribute('aria-label', 'Diapositive suivante');
    nav.appendChild(btnPrec);
    nav.appendChild(compteur);
    nav.appendChild(btnSuiv);
    zone.appendChild(barre);
    zone.appendChild(liste);
    zone.appendChild(nav);
    var sections = [];
    var indexCourant = 0;
    function afficherDiapositive(index) {
      if (!sections.length) return;
      var n = Math.max(0, Math.min(sections.length - 1, index));
      indexCourant = n;
      sections.forEach(function (section, i) {
        var actif = i === n;
        section.hidden = !actif;
        section.classList.toggle('actif', actif);
      });
      compteur.textContent = 'Diapositive ' + (n + 1) + ' / ' + sections.length;
      btnPrec.disabled = n <= 0;
      btnSuiv.disabled = n >= sections.length - 1;
      liste.classList.toggle('gc-ppt-fin', n >= sections.length - 1);
    }
    function diapositiveSuivante() {
      if (indexCourant < sections.length - 1) afficherDiapositive(indexCourant + 1);
    }
    function diapositivePrecedente() {
      if (indexCourant > 0) afficherDiapositive(indexCourant - 1);
    }
    function surTouchePpt(e) {
      if (!sections.length || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      var cible = e.target;
      if (cible && ((cible.closest && cible.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]')) || cible.isContentEditable)) return;
      var touche = e.key;
      var surBouton = cible && cible.closest && cible.closest('button, a');
      if (surBouton && (touche === ' ' || touche === 'Enter')) return;
      if (touche === 'ArrowRight' || touche === 'ArrowDown' || touche === 'PageDown' || touche === ' ' || touche === 'Enter') {
        e.preventDefault();
        diapositiveSuivante();
      } else if (touche === 'ArrowLeft' || touche === 'ArrowUp' || touche === 'PageUp' || touche === 'Backspace') {
        e.preventDefault();
        diapositivePrecedente();
      } else if (touche === 'Home') {
        e.preventDefault();
        afficherDiapositive(0);
      } else if (touche === 'End') {
        e.preventDefault();
        afficherDiapositive(sections.length - 1);
      }
    }
    btnPrec.addEventListener('click', diapositivePrecedente);
    btnSuiv.addEventListener('click', diapositiveSuivante);
    liste.addEventListener('click', function () {
      if (!sections.length) return;
      var selection = '';
      try { selection = window.getSelection ? String(window.getSelection()) : ''; } catch (e) { /* sélection indisponible */ }
      if (selection) return;
      diapositiveSuivante();
    });
    document.addEventListener('keydown', surTouchePpt);
    var ext = extension(nom);
    function libererUrls() {
      urls.forEach(function (u) { try { URL.revokeObjectURL(u); } catch (e) { /* déjà libérée */ } });
      urls = [];
    }
    if (!EXT_PPT[ext]) {
      aide.hidden = true;
      message(zone, 'L’aperçu des diapositives prend en charge les fichiers PowerPoint .pptx. Téléchargez le fichier pour le consulter dans PowerPoint.');
      return {
        type: 'powerpoint',
        estModifie: function () { return false; },
        obtenirOctets: function () { return Promise.resolve(enregistreOctets); },
        marquerEnregistre: function () {},
        detruire: function () {
          detruit = true;
          etat.detruit = true;
          document.removeEventListener('keydown', surTouchePpt);
        }
      };
    }
    var pret = chargerJSZip().then(function (JSZip) {
      return JSZip.loadAsync(enregistreOctets);
    }).then(function (zip) {
      if (etat.detruit) return null;
      return lirePresentation(zip).then(function (pres) {
        if (etat.detruit) return null;
        if (!pres.chemins.length) throw new Error('Présentation PowerPoint invalide (aucune diapositive).');
        var themePromise = pres.themePath && zip.file(pres.themePath)
          ? zip.file(pres.themePath).async('string').then(function (xml) {
              return extraireTheme(parserXmlSure(xml));
            }).catch(function () { return {}; })
          : Promise.resolve({});
        return themePromise.then(function (theme) {
          if (etat.detruit) return null;
          var caches = { theme: theme, layouts: {}, masters: {} };
          info.textContent = 'Lecture seule — ' + pres.chemins.length + ' diapositive' + (pres.chemins.length > 1 ? 's' : '');
          return Promise.all(pres.chemins.map(function (chemin) {
            return Promise.all([
              zip.file(chemin).async('string'),
              chargerContexteDiapositive(zip, chemin, caches)
            ]).then(function (r) {
              return { chemin: chemin, xml: r[0], ctx: r[1] };
            });
          })).then(function (feuilles) {
            if (etat.detruit) return;
            var promessesImages = [];
            sections = feuilles.map(function (feuille, index) {
              var section = creer('section', 'gc-ppt-section');
              section.hidden = index !== 0;
              try {
                var docDiapo = parserXmlSure(feuille.xml);
                section.appendChild(rendreDiapositivePpt(docDiapo, feuille.ctx, theme, pres.taille, zip, urls, etat, promessesImages));
              } catch (e) {
                section.appendChild(creer('div', 'gc-doc-message', 'Diapositive ' + (index + 1) + ' illisible.'));
              }
              liste.appendChild(section);
              return section;
            });
            nav.hidden = false;
            afficherDiapositive(0);
            return Promise.all(promessesImages);
          });
        });
      });
    }).catch(function (err) {
      if (!etat.detruit) message(zone, err.message || 'Impossible de lire cette présentation PowerPoint.');
    });
    return {
      type: 'powerpoint',
      estModifie: function () { return false; },
      obtenirOctets: function () { return Promise.resolve(enregistreOctets); },
      marquerEnregistre: function () {},
      detruire: function () {
        detruit = true;
        etat.detruit = true;
        document.removeEventListener('keydown', surTouchePpt);
        libererUrls();
      }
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
