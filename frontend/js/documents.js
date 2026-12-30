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
        prec.type = 'button'; prec.disabled = page === 0;
        prec.addEventListener('click', function () { page--; rendreFeuille(); });
        var info = creer('span', 'gc-xlsx-page-info', 'Lignes ' + (range.s.r + page * PAGE_LIGNES + 1) + ' à ' + Math.min(range.e.r + 1, range.s.r + (page + 1) * PAGE_LIGNES) + ' sur ' + totalLignes);
        var suiv = creer('button', 'gc-xlsx-page', 'Suivantes →');
        suiv.type = 'button'; suiv.disabled = page >= nbPages - 1;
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

  // ── PDF : lecteur et éditeur EmbedPDF v3 auto-hébergé ──
  var embedpdfPromesse = null;
  function chargerEmbedPDF() {
    if (!embedpdfPromesse) {
      embedpdfPromesse = import('/vendor/embedpdf/embedpdf.js').then(function (mod) {
        if (!mod || !(mod.default || mod.initViewer)) throw new Error('Module EmbedPDF incomplet.');
        return mod;
      }).catch(function (err) {
        embedpdfPromesse = null;
        throw new Error('Impossible de charger le lecteur PDF : ' + ((err && err.message) || 'ressource indisponible'));
      });
    }
    return embedpdfPromesse;
  }

  function editeurPdf(conteneur, octets, nom, lectureSeule, signaler, onEnregistrer) {
    var modifie = false;
    var detruit = false;
    var moduleEmbed = null;
    var elementViewer = null;
    var viewer = null;
    var zone = creer('div', 'gc-doc gc-doc-pdf');
    conteneur.textContent = '';
    conteneur.appendChild(zone);
    zone.appendChild(creer('p', 'gc-doc-aide', lectureSeule
      ? 'Lecture seule — utilisez la barre d’outils pour naviguer, rechercher, sélectionner ou imprimer le PDF.'
      : 'Aperçu et modification du PDF : annotez, remplissez les formulaires, signez ou réorganisez les pages, puis cliquez sur « Enregistrer ».'));
    var etat = creer('p', 'gc-pdf-etat', 'Chargement de l’aperçu PDF…');
    etat.setAttribute('role', 'status');
    var hote = creer('div', 'gc-pdf-embed');
    hote.setAttribute('aria-label', 'Aperçu PDF — ' + nom);
    zone.appendChild(etat);
    zone.appendChild(hote);

    function definirModifie(valeur) {
      var suivant = Boolean(valeur);
      if (modifie === suivant) return;
      modifie = suivant;
      if (signaler) signaler(suivant);
    }

    function erreurLisible(err) {
      var texte = String((err && err.message) || '');
      if (/worker|wasm|Content-Security-Policy|popover/i.test(texte)) {
        return 'Impossible de démarrer le lecteur PDF dans ce navigateur ou avec cette politique de sécurité.';
      }
      return texte || 'Impossible de lire ce PDF.';
    }

    var pret = chargerEmbedPDF().then(function (mod) {
      if (detruit) return null;
      moduleEmbed = mod;
      var EmbedPDF = mod.default || mod;
      var theme = 'system';
      var themePage = document.documentElement && document.documentElement.getAttribute('data-theme');
      if (themePage === 'sombre') theme = 'dark';
      else if (themePage === 'clair') theme = 'light';
      var config = {
        target: hote,
        src: { kind: 'bytes', bytes: octets },
        theme: theme,
        readOnly: Boolean(lectureSeule),
        features: {
          'documents.open': false,
          'documents.tabs': false
        },
        engine: {
          assetsUrl: '/vendor/embedpdf/',
          worker: '/vendor/embedpdf/embedpdf-worker.js',
          encoderWorker: '/vendor/embedpdf/encoder-worker.js'
        },
        saveFile: function (fichier, info) {
          if (info && info.kind === 'document' && !lectureSeule && typeof onEnregistrer === 'function') {
            return fichier.arrayBuffer().then(function (tampon) {
              return onEnregistrer(new Uint8Array(tampon));
            }).then(function () {
              definirModifie(false);
              etat.textContent = 'Enregistré.';
            }).catch(function (err) {
              etat.textContent = (err && err.message) || 'Enregistrement impossible.';
              throw err;
            });
          }
          if (moduleEmbed && typeof moduleEmbed.saveFile === 'function') {
            return moduleEmbed.saveFile(fichier);
          }
        },
        onReady: function (v) {
          if (detruit) return;
          viewer = v;
          etat.textContent = '';
          try {
            v.documents.onUnsavedChangesChanged(function (ev) {
              if (detruit || !ev) return;
              definirModifie(Boolean(ev.hasUnsavedChanges));
              if (ev.hasUnsavedChanges) etat.textContent = 'Modifications non enregistrées.';
              else if (!etat.textContent || etat.textContent === 'Modifications non enregistrées.') etat.textContent = '';
            });
            var etatDoc = v.documents.get();
            if (etatDoc && etatDoc.hasUnsavedChanges) definirModifie(true);
          } catch (e) { /* plugin documents indisponible */ }
        }
      };
      elementViewer = EmbedPDF.init(config);
      if (elementViewer && typeof elementViewer.setAttribute === 'function') {
        elementViewer.setAttribute('aria-label', 'Lecteur PDF — ' + nom);
      }
      return elementViewer;
    }).catch(function (err) {
      if (detruit) return null;
      moduleEmbed = null;
      elementViewer = null;
      viewer = null;
      message(zone, erreurLisible(err));
      return null;
    });

    function serialiser() {
      if (!viewer) return Promise.resolve(octets);
      var id = null;
      try { id = viewer.documents.getActiveId(); } catch (e) { id = null; }
      var p = id ? viewer.documents.download(id) : viewer.documents.download();
      return Promise.resolve(p).then(function (res) {
        if (res instanceof Uint8Array) return res;
        if (res instanceof ArrayBuffer) return new Uint8Array(res);
        if (res && typeof res.arrayBuffer === 'function') {
          return res.arrayBuffer().then(function (tampon) { return new Uint8Array(tampon); });
        }
        return new Uint8Array(res || []);
      });
    }

    return {
      type: 'pdf',
      estModifie: function () { return modifie; },
      obtenirOctets: function () {
        return pret.then(function () {
          if (!modifie || !viewer) return octets;
          return serialiser();
        });
      },
      marquerEnregistre: function () {
        definirModifie(false);
        etat.textContent = '';
        if (!viewer) return Promise.resolve();
        var id = null;
        var etatDoc = null;
        try {
          id = viewer.documents.getActiveId();
          etatDoc = viewer.documents.get();
        } catch (e) { /* ignore */ }
        if (!id || !etatDoc || !etatDoc.hasUnsavedChanges) return Promise.resolve();
        return Promise.resolve(viewer.documents.save(id, { saveFile: function () {} })).catch(function () {});
      },
      detruire: function () {
        detruit = true;
        viewer = null;
        moduleEmbed = null;
        // Retirer l'élément déclenche son disconnectedCallback, qui démonte
        // proprement le viewer et libère le moteur WASM.
        if (elementViewer && elementViewer.parentNode) elementViewer.parentNode.removeChild(elementViewer);
        elementViewer = null;
        if (hote.parentNode) hote.parentNode.removeChild(hote);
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

  // ── Word → HTML et Excel → classeur MarianSpace ──
  // MarianSpace Writer/Data est hébergé localement par GiveCloud : même origine,
  // pas de dépendance externe ni d'attente de déploiement.
  var MARIANSPACE_ORIGIN = window.GC_MARIANSPACE_ORIGIN || window.location.origin;
  var MARIANSPACE_CHEMIN = '/marianspace/';
  var MARIANSPACE_DELAI_MS = 15000;
  var MARIANSPACE_MAX_LIGNES = 500;
  var MARIANSPACE_MAX_COLONNES = 80;

  function echapperHtmlDoc(texte) {
    return String(texte == null ? '' : texte)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function attrWord(noeud, nom) {
    if (!noeud) return '';
    if (noeud.hasAttributeNS(W_NS, nom)) return noeud.getAttributeNS(W_NS, nom) || '';
    var v = noeud.getAttribute('w:' + nom);
    if (v !== null && v !== undefined) return v;
    v = noeud.getAttribute(nom);
    return v === null || v === undefined ? '' : v;
  }
  function boolWord(noeud, nom) {
    if (!noeud) return false;
    var enfant = premierNom(noeud, nom);
    if (!enfant) return false;
    var val = attrWord(enfant, 'val');
    return !(val === '0' || val === 'false' || val === 'off');
  }
  function titreWord(styleId, styles) {
    if (!styleId) return null;
    var info = styles && styles[styleId] ? styles[styleId] : null;
    var nom = info && info.name ? String(info.name) : '';
    var texte = nom + ' ' + String(styleId);
    var m = texte.match(/(?:heading|titre)\s*([1-6])/i);
    if (m) return 'h' + m[1];
    if (/(?:^|\s)(?:title|titre)(?:\s|$)/i.test(nom) || /^(?:title|titre|documenttitle)$/i.test(String(styleId))) return 'h1';
    return null;
  }
  function styleRunWord(rPr) {
    if (!rPr) return '';
    var morceaux = [];
    var rFonts = premierNom(rPr, 'rFonts');
    if (rFonts) {
      var famille = attrWord(rFonts, 'ascii') || attrWord(rFonts, 'hAnsi') || attrWord(rFonts, 'cs');
      famille = String(famille || '').replace(/["'<>]/g, '').trim();
      if (famille) morceaux.push("font-family: '" + famille + "'");
    }
    var sz = premierNom(rPr, 'sz');
    if (sz) {
      var demi = parseInt(attrWord(sz, 'val'), 10);
      if (isFinite(demi) && demi >= 4 && demi <= 400) morceaux.push('font-size: ' + (demi / 2) + 'pt');
    }
    return morceaux.length ? ' style="' + echapperHtmlDoc(morceaux.join('; ')) + '"' : '';
  }
  function rendreRunsWord(noeud, rels) {
    var html = '';
    enfantsNom(noeud).forEach(function (n) {
      var ln = n.localName;
      if (ln === 'r') {
        var rPr = premierNom(n, 'rPr');
        var gras = boolWord(rPr, 'b');
        var italique = boolWord(rPr, 'i');
        var uEl = rPr ? premierNom(rPr, 'u') : null;
        var souligne = Boolean(uEl) && attrWord(uEl, 'val') !== 'none';
        var barre = boolWord(rPr, 'strike') || boolWord(rPr, 'dstrike');
        var morceaux = '';
        enfantsNom(n).forEach(function (c) {
          var lc = c.localName;
          if (lc === 't') morceaux += echapperHtmlDoc(c.textContent || '');
          else if (lc === 'tab') morceaux += '&emsp;';
          else if (lc === 'br' || lc === 'cr') morceaux += '<br>';
          else if (lc === 'noBreakHyphen') morceaux += '-';
          else if (lc === 'softHyphen') morceaux += '&shy;';
        });
        if (!morceaux) return;
        if (barre) morceaux = '<s>' + morceaux + '</s>';
        if (souligne) morceaux = '<u>' + morceaux + '</u>';
        if (italique) morceaux = '<em>' + morceaux + '</em>';
        if (gras) morceaux = '<strong>' + morceaux + '</strong>';
        var styleRun = styleRunWord(rPr);
        if (styleRun) morceaux = '<span' + styleRun + '>' + morceaux + '</span>';
        html += morceaux;
        return;
      }
      if (ln === 'hyperlink') {
        var rid = attrRel(n, 'id');
        var rel = rid ? rels[rid] : null;
        var interieur = rendreRunsWord(n, rels);
        if (rel && rel.externe && /^(https?:\/\/|mailto:)/i.test(rel.cible) && interieur) {
          html += '<a href="' + echapperHtmlDoc(rel.cible) + '">' + interieur + '</a>';
        } else {
          html += interieur;
        }
        return;
      }
      if (ln === 'ins' || ln === 'smartTag' || ln === 'sdt' || ln === 'sdtContent' || ln === 'fldSimple') {
        html += rendreRunsWord(n, rels);
      }
    });
    return html;
  }
  function rendreParagrapheWord(p, styles, rels, forceTag) {
    var pPr = premierNom(p, 'pPr');
    var pStyle = pPr ? premierNom(pPr, 'pStyle') : null;
    var styleId = pStyle ? attrWord(pStyle, 'val') : '';
    var tag = forceTag || titreWord(styleId, styles) || 'p';
    var html = rendreRunsWord(p, rels);
    if (!html) html = '<br>';
    var styleAttr = '';
    var jc = pPr ? premierNom(pPr, 'jc') : null;
    var align = jc ? attrWord(jc, 'val') : '';
    if (align === 'center') styleAttr = ' style="text-align: center"';
    else if (align === 'right' || align === 'end') styleAttr = ' style="text-align: right"';
    else if (align === 'both' || align === 'distribute') styleAttr = ' style="text-align: justify"';
    return '<' + tag + styleAttr + '>' + html + '</' + tag + '>';
  }
  function rendreTableWord(tbl, styles, rels) {
    var lignes = enfantsNom(tbl, 'tr').map(function (tr) {
      var cellules = enfantsNom(tr, 'tc').map(function (tc) {
        var tcPr = premierNom(tc, 'tcPr');
        var colspan = 1;
        if (tcPr) {
          var gs = premierNom(tcPr, 'gridSpan');
          if (gs) colspan = parseInt(attrWord(gs, 'val'), 10) || 1;
        }
        var contenu = [];
        enfantsNom(tc).forEach(function (n) {
          if (n.localName === 'p') contenu.push(rendreParagrapheWord(n, styles, rels));
          else if (n.localName === 'tbl') contenu.push(rendreTableWord(n, styles, rels));
        });
        var attr = colspan > 1 ? ' colspan="' + Math.min(colspan, 100) + '"' : '';
        return '<td' + attr + '>' + (contenu.join('') || '<br>') + '</td>';
      }).join('');
      return '<tr>' + cellules + '</tr>';
    }).join('');
    return '<table><tbody>' + lignes + '</tbody></table>';
  }
  function convertirWordEnHtml(octets, nom) {
    return chargerJSZip().then(function (JSZip) {
      return JSZip.loadAsync(octets);
    }).then(function (zip) {
      var f = zip.file('word/document.xml');
      if (!f) throw new Error('Document Word invalide (word/document.xml absent).');
      var stylesP = zip.file('word/styles.xml')
        ? zip.file('word/styles.xml').async('string').catch(function () { return ''; })
        : Promise.resolve('');
      return Promise.all([f.async('string'), stylesP, lireRels(zip, 'word/document.xml')]);
    }).then(function (res) {
      var xml = res[0], xmlStyles = res[1], rels = res[2] || {};
      var doc = parserXmlSure(xml);
      var styles = {};
      if (xmlStyles) {
        try {
          var sdoc = parserXmlSure(xmlStyles);
          var tous = sdoc.getElementsByTagName('*');
          for (var i = 0; i < tous.length; i++) {
            var st = tous[i];
            if (st.localName !== 'style') continue;
            var id = attrWord(st, 'styleId');
            if (!id) continue;
            var nameEl = premierNom(st, 'name');
            styles[id] = { name: nameEl ? attrWord(nameEl, 'val') : id };
          }
        } catch (e) { /* styles facultatifs */ }
      }
      var body = premierNom(doc.documentElement, 'body') || doc.documentElement;
      var morceaux = [];
      var listeOuverte = null;
      function fermerListe() {
        if (!listeOuverte) return;
        morceaux.push('</' + listeOuverte + '>');
        listeOuverte = null;
      }
      function traiterEnfants(racine) {
        enfantsNom(racine).forEach(function (n) {
          var ln = n.localName;
          if (ln === 'p') {
            var pPr = premierNom(n, 'pPr');
            var estListe = Boolean(pPr && premierNom(pPr, 'numPr'));
            if (estListe) {
              if (!listeOuverte) {
                listeOuverte = 'ul';
                morceaux.push('<ul>');
              }
              morceaux.push(rendreParagrapheWord(n, styles, rels, 'li'));
            } else {
              fermerListe();
              morceaux.push(rendreParagrapheWord(n, styles, rels));
            }
          } else if (ln === 'tbl') {
            fermerListe();
            morceaux.push(rendreTableWord(n, styles, rels));
          } else if (ln === 'sdt') {
            var contenu = premierNom(n, 'sdtContent');
            if (contenu) traiterEnfants(contenu);
          }
        });
      }
      traiterEnfants(body);
      fermerListe();
      var html = morceaux.join('');
      if (!html) html = '<p><br></p>';
      var titre = String(nom || '').replace(/\.[^/.]+$/, '') || 'Document';
      return { html: html, title: titre };
    });
  }
  function styleCelluleExcel(s, wb) {
    if (typeof s === 'number' && wb && wb.Styles && wb.Styles.Cell && wb.Styles.Cell[s]) {
      s = wb.Styles.Cell[s];
    }
    if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
    var font = s.font || {};
    var align = s.alignment || {};
    var h = String(align.horizontal || '').toLowerCase();
    var taille = parseFloat(font.sz);
    return {
      bold: Boolean(font.bold),
      italic: Boolean(font.italic),
      underline: Boolean(font.underline),
      align: (h === 'center' || h === 'centercontinuous') ? 'center' : (h === 'right' ? 'right' : 'left'),
      fontFamily: typeof font.name === 'string' ? font.name : '',
      fontSize: isFinite(taille) && taille > 0 ? taille : 0
    };
  }
  function lireStylesXlsx(zip) {
    if (!zip) return Promise.resolve(null);
    var pStyles = zip.file('xl/styles.xml')
      ? zip.file('xl/styles.xml').async('string').catch(function () { return ''; })
      : Promise.resolve('');
    var pWb = zip.file('xl/workbook.xml')
      ? zip.file('xl/workbook.xml').async('string').catch(function () { return ''; })
      : Promise.resolve('');
    return Promise.all([pStyles, pWb, lireRels(zip, 'xl/workbook.xml')]).then(function (res) {
      var xmlStyles = res[0], xmlWb = res[1], rels = res[2] || {};
      var xfs = [];
      if (xmlStyles) {
        try {
          var sdoc = parserXmlSure(xmlStyles);
          var fontsEl = premierNom(sdoc.documentElement, 'fonts');
          var fonts = (fontsEl ? enfantsNom(fontsEl, 'font') : []).map(function (font) {
            var b = premierNom(font, 'b');
            var i = premierNom(font, 'i');
            var u = premierNom(font, 'u');
            var nameEl = premierNom(font, 'name');
            var szEl = premierNom(font, 'sz');
            var taille = szEl ? parseFloat(szEl.getAttribute('val')) : 0;
            return {
              bold: Boolean(b) && !/^(0|false)$/i.test(b.getAttribute('val') || ''),
              italic: Boolean(i) && !/^(0|false)$/i.test(i.getAttribute('val') || ''),
              underline: Boolean(u) && String(u.getAttribute('val') || 'single').toLowerCase() !== 'none',
              fontFamily: nameEl ? String(nameEl.getAttribute('val') || '') : '',
              fontSize: isFinite(taille) && taille > 0 ? taille : 0
            };
          });
          var xfsEl = premierNom(sdoc.documentElement, 'cellXfs');
          (xfsEl ? enfantsNom(xfsEl, 'xf') : []).forEach(function (xf) {
            var font = fonts[nombreAttr(xf, 'fontId', 0)] || {};
            var al = premierNom(xf, 'alignment');
            var h = al ? String(al.getAttribute('horizontal') || '').toLowerCase() : '';
            xfs.push({
              bold: Boolean(font.bold),
              italic: Boolean(font.italic),
              underline: Boolean(font.underline),
              align: (h === 'center' || h === 'centercontinuous') ? 'center' : (h === 'right' ? 'right' : 'left'),
              fontFamily: font.fontFamily || '',
              fontSize: font.fontSize || 0
            });
          });
        } catch (e) { /* styles facultatifs */ }
      }
      var chemins = {};
      if (xmlWb) {
        try {
          var wdoc = parserXmlSure(xmlWb);
          var sheetsEl = premierNom(wdoc.documentElement, 'sheets');
          enfantsNom(sheetsEl, 'sheet').forEach(function (sh) {
            var nom = sh.getAttribute('name') || '';
            var rid = attrRel(sh, 'id');
            var rel = rid ? rels[rid] : null;
            if (nom && rel && rel.cible) chemins[nom] = rel.cible;
          });
        } catch (e) { /* mapping facultatif */ }
      }
      var cache = {};
      function stylesFeuille(nomFeuille) {
        var chemin = chemins[nomFeuille];
        if (!chemin || !xfs.length) return Promise.resolve({});
        if (cache[nomFeuille]) return cache[nomFeuille];
        var f = zip.file(chemin);
        if (!f) return Promise.resolve({});
        cache[nomFeuille] = f.async('string').then(function (xml) {
          var map = {};
          var doc = parserXmlSure(xml);
          var cells = doc.getElementsByTagName('*');
          for (var k = 0; k < cells.length; k++) {
            var c = cells[k];
            if (c.localName !== 'c') continue;
            var ref = c.getAttribute('r');
            var s = c.getAttribute('s');
            if (!ref || s === null || s === '') continue;
            var idx = parseInt(s, 10);
            if (isFinite(idx) && xfs[idx]) map[ref] = xfs[idx];
          }
          return map;
        }).catch(function () { return {}; });
        return cache[nomFeuille];
      }
      return { stylesFeuille: stylesFeuille };
    });
  }
  function convertirExcelPourMarianSpace(octets, nom) {
    return chargerXLSX().then(function (XLSX) {
      var ext = extension(nom);
      var aStylesZip = (ext === 'xlsx' || ext === 'xlsm' || ext === 'xltx' || ext === 'xltm')
        ? chargerJSZip()
          .then(function (JSZip) { return JSZip.loadAsync(octets); })
          .then(function (zip) { return lireStylesXlsx(zip); })
          .catch(function () { return null; })
        : Promise.resolve(null);
      return aStylesZip.then(function (stylesZip) {
        var wb = XLSX.read(octets, { type: 'array', cellDates: true, cellStyles: true });
        var noms = (wb.SheetNames || []).slice();
        if (!noms.length) throw new Error('Classeur vide.');
        return Promise.all(noms.map(function (nomFeuille, index) {
          var aStyles = stylesZip ? stylesZip.stylesFeuille(nomFeuille) : Promise.resolve({});
          return aStyles.then(function (styleMap) {
            var ws = wb.Sheets[nomFeuille] || {};
            var range = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']) : { s: { r: 0, c: 0 }, e: { r: 0, c: 0 } };
            var nbLignes = Math.min(Math.max(range.e.r + 1, 26), MARIANSPACE_MAX_LIGNES);
            var nbColonnes = Math.min(Math.max(range.e.c + 1, 12), MARIANSPACE_MAX_COLONNES);
            var grid = [];
            for (var r = 0; r < nbLignes; r++) {
              var ligne = [];
              for (var c = 0; c < nbColonnes; c++) {
                var cellule = { value: '', formula: '', bold: false, italic: false, underline: false, align: 'left', fontFamily: '', fontSize: 0 };
                if (r <= range.e.r && c <= range.e.c) {
                  var addr = XLSX.utils.encode_cell({ r: r, c: c });
                  var cell = ws[addr];
                  if (cell) {
                    if (cell.f) {
                      cellule.formula = '=' + cell.f;
                      var cache = cell.w != null ? cell.w : cell.v;
                      if (cache instanceof Date) cache = cache.toISOString().slice(0, 10);
                      cellule.value = cache == null ? '' : String(cache);
                    } else if (cell.v != null) {
                      if (cell.v instanceof Date) cellule.value = cell.v.toISOString().slice(0, 10);
                      else if (cell.t === 'b') cellule.value = cell.v ? 'TRUE' : 'FALSE';
                      else if (cell.t === 'e') cellule.value = cell.w != null ? String(cell.w) : String(cell.v);
                      else cellule.value = String(cell.v);
                    }
                    var st = styleMap[addr] || styleCelluleExcel(cell.s, wb);
                    if (st) {
                      cellule.bold = st.bold;
                      cellule.italic = st.italic;
                      cellule.underline = st.underline;
                      cellule.align = st.align;
                      cellule.fontFamily = st.fontFamily || '';
                      cellule.fontSize = st.fontSize || 0;
                    }
                  }
                }
                ligne.push(cellule);
              }
              grid.push(ligne);
            }
            var nomPropre = String(nomFeuille || ('Sheet' + (index + 1))).trim().slice(0, 80) || ('Sheet' + (index + 1));
            return { name: nomPropre, rows: nbLignes, cols: nbColonnes, data: grid };
          });
        })).then(function (sheets) {
          var baseName = String(nom || 'Classeur').replace(/\.[^/.]+$/, '') || 'Classeur';
          return { version: 2, name: baseName, active: 0, sheets: sheets };
        });
      });
    });
  }

  // ── Retour MarianSpace → GiveCloud : HTML → DOCX et classeur → XLSX ──
  function escXmlDoc(texte) {
    return String(texte == null ? '' : texte)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }
  function couleurHexDoc(valeur) {
    var s = String(valeur || '').trim().toLowerCase();
    if (!s) return '';
    if (COULEURS_PRESET_PPT[s]) return COULEURS_PRESET_PPT[s];
    var m = s.match(/^#([0-9a-f]{3})$/);
    if (m) return (m[1][0] + m[1][0] + m[1][1] + m[1][1] + m[1][2] + m[1][2]).toUpperCase();
    m = s.match(/^#([0-9a-f]{6})$/);
    if (m) return m[1].toUpperCase();
    m = s.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
    if (m) {
      function hx(n) {
        var v = Math.max(0, Math.min(255, parseInt(n, 10) || 0)).toString(16).toUpperCase();
        return v.length < 2 ? '0' + v : v;
      }
      return hx(m[1]) + hx(m[2]) + hx(m[3]);
    }
    return '';
  }
  function styleCssDoc(el) {
    var out = {};
    if (!el || !el.getAttribute) return out;
    var brut = el.getAttribute('style');
    if (!brut) return out;
    String(brut).split(';').forEach(function (declaration) {
      var i = declaration.indexOf(':');
      if (i < 0) return;
      var prop = declaration.slice(0, i).trim().toLowerCase();
      var val = declaration.slice(i + 1).trim();
      if (prop && val) out[prop] = val;
    });
    return out;
  }
  function etatInlineDoc(base) {
    var b = base || {};
    return {
      bold: !!b.bold, italic: !!b.italic, underline: !!b.underline, strike: !!b.strike,
      color: b.color || '', bg: b.bg || '', font: b.font || '', size: b.size || 0,
      vertAlign: b.vertAlign || '', lien: !!b.lien
    };
  }
  function tailleHalfPointsDoc(valeur) {
    var v = String(valeur || '').trim().toLowerCase();
    var motsCles = {
      'xx-small': 6.75, 'x-small': 7.5, 'small': 9.75, 'medium': 12,
      'large': 13.5, 'x-large': 18, 'xx-large': 24, 'xxx-large': 36
    };
    if (motsCles[v] !== undefined) {
      return Math.max(8, Math.min(288, Math.round(motsCles[v] * 2)));
    }
    var m = v.match(/^(\d+(?:\.\d+)?)\s*(pt|px|em|rem|%)?$/);
    if (!m) return 0;
    var n = parseFloat(m[1]);
    if (!isFinite(n) || n <= 0) return 0;
    var u = m[2] || 'px';
    var pt = u === 'px' ? n * 0.75 : (u === 'em' || u === 'rem' ? n * 12 : (u === '%' ? n * 0.12 : n));
    return Math.max(8, Math.min(288, Math.round(pt * 2)));
  }
  function appliquerStyleCssDoc(css, etat) {
    var poids = String(css['font-weight'] || '').trim().toLowerCase();
    if (poids) {
      if (poids === 'bold' || poids === 'bolder') etat.bold = true;
      else if (/^\d+$/.test(poids)) etat.bold = parseInt(poids, 10) >= 600;
      else if (poids === 'normal' || poids === 'lighter') etat.bold = false;
    }
    var stylePolice = String(css['font-style'] || '').trim().toLowerCase();
    if (stylePolice === 'italic' || stylePolice === 'oblique') etat.italic = true;
    else if (stylePolice === 'normal') etat.italic = false;
    var deco = String(css['text-decoration'] || css['text-decoration-line'] || '').toLowerCase();
    if (deco) {
      if (/\bnone\b/.test(deco)) { etat.underline = false; etat.strike = false; }
      if (/\bunderline\b/.test(deco)) etat.underline = true;
      if (/\bline-through\b/.test(deco)) etat.strike = true;
    }
    if (css.color) {
      var couleur = couleurHexDoc(css.color);
      if (couleur) etat.color = couleur;
    }
    if (css['background-color']) {
      if (/transparent/i.test(css['background-color'])) etat.bg = '';
      else {
        var fond = couleurHexDoc(css['background-color']);
        if (fond) etat.bg = fond;
      }
    }
    if (css['font-family']) {
      var famille = css['font-family'].split(',')[0].trim().replace(/^['"]|['"]$/g, '');
      if (famille) etat.font = famille;
    }
    if (css['font-size']) {
      var taille = tailleHalfPointsDoc(css['font-size']);
      if (taille) etat.size = taille;
    }
    var valign = String(css['vertical-align'] || '').trim().toLowerCase();
    if (valign === 'super') etat.vertAlign = 'superscript';
    else if (valign === 'sub') etat.vertAlign = 'subscript';
  }
  function etatElementDoc(el, etat) {
    var tag = el && el.tagName ? String(el.tagName).toUpperCase() : '';
    var suivant = etatInlineDoc(etat);
    if (tag === 'B' || tag === 'STRONG') suivant.bold = true;
    else if (tag === 'I' || tag === 'EM') suivant.italic = true;
    else if (tag === 'U' || tag === 'INS') suivant.underline = true;
    else if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') suivant.strike = true;
    else if (tag === 'SUP') suivant.vertAlign = 'superscript';
    else if (tag === 'SUB') suivant.vertAlign = 'subscript';
    else if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP') suivant.font = 'Consolas';
    if (tag === 'FONT') {
      var face = el.getAttribute('face');
      if (face) suivant.font = face.split(',')[0].trim().replace(/^['"]|['"]$/g, '');
      var tailleFont = parseInt(el.getAttribute('size'), 10);
      if (tailleFont >= 1 && tailleFont <= 7) suivant.size = [16, 20, 24, 28, 36, 48, 72][tailleFont - 1];
    }
    var css = styleCssDoc(el);
    if (css.color || css['font-weight'] || css['font-style'] || css['text-decoration'] || css['background-color'] || css['font-size'] || css['font-family'] || css['vertical-align']) {
      appliquerStyleCssDoc(css, suivant);
    }
    return suivant;
  }
  function alignCssDoc(valeur) {
    var s = String(valeur || '').trim().toLowerCase();
    if (s === 'center') return 'center';
    if (s === 'right' || s === 'end') return 'right';
    if (s === 'justify') return 'both';
    if (s === 'left' || s === 'start') return 'left';
    return '';
  }
  function indentCssDoc(valeur) {
    var m = String(valeur || '').trim().toLowerCase().match(/^(-?\d+(?:\.\d+)?)(px|pt|in|cm|mm|em|rem)?$/);
    if (!m) return 0;
    var n = parseFloat(m[1]);
    if (!isFinite(n) || n <= 0) return 0;
    var u = m[2] || 'px';
    if (u === 'px') return n * 15;
    if (u === 'pt') return n * 20;
    if (u === 'in') return n * 1440;
    if (u === 'cm') return n * 567;
    if (u === 'mm') return n * 56.7;
    if (u === 'em' || u === 'rem') return n * 240;
    return 0;
  }
  function urlLienDocSure(url) {
    var v = String(url || '').trim();
    return /^(https?:\/\/|mailto:)/i.test(v) ? v : '';
  }
  function ajouterRunTexteDoc(items, texte, etat, pre) {
    var t = String(texte == null ? '' : texte);
    if (!t) return;
    if (pre) {
      t = t.replace(/\r\n?/g, '\n');
      t.split('\n').forEach(function (ligne, index) {
        if (index > 0) items.push({ kind: 'run', br: true, style: etat });
        if (ligne) items.push({ kind: 'run', text: ligne, style: etat });
      });
      return;
    }
    t = t.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(/[ \n]+/g, ' ');
    if (t) items.push({ kind: 'run', text: t, style: etat });
  }
  function collecterInlineDoc(noeud, etat, items, gestionRels, pre) {
    if (!noeud) return;
    if (noeud.nodeType === 3) {
      ajouterRunTexteDoc(items, noeud.nodeValue || '', etat, pre);
      return;
    }
    if (noeud.nodeType !== 1) return;
    var tag = noeud.tagName ? String(noeud.tagName).toUpperCase() : '';
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEMPLATE' || tag === 'IFRAME' || tag === 'OBJECT' || tag === 'SVG') return;
    if (tag === 'BR') {
      items.push({ kind: 'run', br: true, style: etatInlineDoc(etat) });
      return;
    }
    var suivant = etatElementDoc(noeud, etat);
    if (tag === 'A') {
      var href = urlLienDocSure(noeud.getAttribute('href'));
      if (href) {
        var rid = gestionRels.ajouter(href);
        var runs = [];
        var etatLien = etatInlineDoc(suivant);
        etatLien.lien = true;
        Array.prototype.slice.call(noeud.childNodes || []).forEach(function (enfant) {
          collecterInlineDoc(enfant, etatLien, runs, gestionRels, pre);
        });
        if (runs.length) items.push({ kind: 'link', rid: rid, runs: runs });
        return;
      }
    }
    Array.prototype.slice.call(noeud.childNodes || []).forEach(function (enfant) {
      collecterInlineDoc(enfant, suivant, items, gestionRels, pre);
    });
  }
  function nettoyerRunsDoc(runs) {
    var out = [];
    (runs || []).forEach(function (r) {
      if (r.br) out.push(r);
      else if (r.text) out.push(r);
    });
    while (out.length && !out[0].br) {
      out[0].text = String(out[0].text || '').replace(/^\s+/, '');
      if (out[0].text) break;
      out.shift();
    }
    while (out.length && !out[out.length - 1].br) {
      var dernier = out[out.length - 1];
      dernier.text = String(dernier.text || '').replace(/\s+$/, '');
      if (dernier.text) break;
      out.pop();
    }
    return out;
  }
  function nettoyerItemsDoc(items) {
    var out = [];
    (items || []).forEach(function (item) {
      if (item.kind === 'link') {
        var runs = nettoyerRunsDoc(item.runs || []);
        if (runs.length) out.push({ kind: 'link', rid: item.rid, runs: runs });
      } else if (item.br) {
        out.push(item);
      } else if (item.text) {
        out.push(item);
      }
    });
    while (out.length) {
      var premier = out[0];
      if (premier.kind === 'link') {
        premier.runs = nettoyerRunsDoc(premier.runs);
        if (premier.runs.length) break;
        out.shift();
      } else {
        if (premier.br) break;
        premier.text = String(premier.text || '').replace(/^\s+/, '');
        if (premier.text) break;
        out.shift();
      }
    }
    while (out.length) {
      var dernier = out[out.length - 1];
      if (dernier.kind === 'link') {
        dernier.runs = nettoyerRunsDoc(dernier.runs);
        if (dernier.runs.length) break;
        out.pop();
      } else {
        if (dernier.br) break;
        dernier.text = String(dernier.text || '').replace(/\s+$/, '');
        if (dernier.text) break;
        out.pop();
      }
    }
    return out;
  }
  function runPropsXmlDoc(style) {
    if (!style) return '';
    var parts = [];
    if (style.lien) parts.push('<w:rStyle w:val="Hyperlink"/>');
    if (style.font) parts.push('<w:rFonts w:ascii="' + escXmlDoc(style.font) + '" w:hAnsi="' + escXmlDoc(style.font) + '"/>');
    if (style.bold) parts.push('<w:b/><w:bCs/>');
    if (style.italic) parts.push('<w:i/><w:iCs/>');
    if (style.strike) parts.push('<w:strike/>');
    if (style.color) parts.push('<w:color w:val="' + escXmlDoc(style.color) + '"/>');
    if (style.size) parts.push('<w:sz w:val="' + style.size + '"/><w:szCs w:val="' + style.size + '"/>');
    if (style.underline) parts.push('<w:u w:val="single"/>');
    if (style.bg) parts.push('<w:shd w:val="clear" w:color="auto" w:fill="' + escXmlDoc(style.bg) + '"/>');
    if (style.vertAlign) parts.push('<w:vertAlign w:val="' + style.vertAlign + '"/>');
    return parts.length ? '<w:rPr>' + parts.join('') + '</w:rPr>' : '';
  }
  function runXmlDoc(run) {
    if (!run) return '';
    if (run.br) return '<w:r>' + runPropsXmlDoc(run.style) + '<w:br/></w:r>';
    var t = String(run.text == null ? '' : run.text);
    if (!t) return '';
    var preserve = /^\s|\s$/.test(t);
    return '<w:r>' + runPropsXmlDoc(run.style) + '<w:t' + (preserve ? ' xml:space="preserve"' : '') + '>' + escXmlDoc(t) + '</w:t></w:r>';
  }
  function runsXmlDoc(runs) {
    return (runs || []).map(runXmlDoc).join('');
  }
  function paragrapheXmlDoc(bloc) {
    var pPr = [];
    if (bloc.styleId) pPr.push('<w:pStyle w:val="' + escXmlDoc(bloc.styleId) + '"/>');
    if (bloc.numId) pPr.push('<w:numPr><w:ilvl w:val="' + (bloc.ilvl || 0) + '"/><w:numId w:val="' + bloc.numId + '"/></w:numPr>');
    if (bloc.borderBottom) pPr.push('<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr>');
    if (bloc.indent > 0) pPr.push('<w:ind w:left="' + Math.round(bloc.indent) + '"/>');
    if (bloc.align === 'center' || bloc.align === 'right' || bloc.align === 'both') pPr.push('<w:jc w:val="' + bloc.align + '"/>');
    var pPrXml = pPr.length ? '<w:pPr>' + pPr.join('') + '</w:pPr>' : '';
    var contenu = '';
    (bloc.items || []).forEach(function (item) {
      if (item.kind === 'link') {
        contenu += '<w:hyperlink r:id="' + escXmlDoc(item.rid) + '">' + runsXmlDoc(item.runs) + '</w:hyperlink>';
      } else {
        contenu += runXmlDoc(item);
      }
    });
    return '<w:p>' + pPrXml + contenu + '</w:p>';
  }
  function blocXmlDoc(bloc) {
    if (!bloc) return '';
    if (bloc.type === 'table') return bloc.xml || '';
    return paragrapheXmlDoc(bloc);
  }
  function xmlStylesDocx() {
    var styles = [
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>',
      '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>',
      '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>'
    ];
    var tailles = [40, 32, 28, 26, 24, 22];
    for (var i = 1; i <= 6; i++) {
      styles.push('<w:style w:type="paragraph" w:styleId="Heading' + i + '"><w:name w:val="heading ' + i + '"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="' + (i - 1) + '"/></w:pPr><w:rPr><w:b/><w:sz w:val="' + tailles[i - 1] + '"/><w:szCs w:val="' + tailles[i - 1] + '"/></w:rPr></w:style>');
    }
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<w:styles xmlns:w="' + W_NS + '">' +
      '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      styles.join('') + '</w:styles>';
  }
  function xmlNumberingDocx() {
    function abstractNum(id, format, textes) {
      var levels = '';
      for (var lvl = 0; lvl < 3; lvl++) {
        var texte = textes[lvl];
        var indent = 720 * (lvl + 1);
        var police = format === 'bullet'
          ? '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:hint="default"/></w:rPr>'
          : '';
        levels += '<w:lvl w:ilvl="' + lvl + '"><w:start w:val="1"/><w:numFmt w:val="' + format + '"/><w:lvlText w:val="' + texte + '"/>' +
          '<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="' + indent + '" w:hanging="360"/></w:pPr>' + police + '</w:lvl>';
      }
      return '<w:abstractNum w:abstractNumId="' + id + '"><w:multiLevelType w:val="hybridMultilevel"/>' + levels + '</w:abstractNum>';
    }
    var tirets = ['\u2022', '\u25E6', '\u25AA'];
    var nombres = ['%1.', '%1.%2.', '%1.%2.%3.'];
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<w:numbering xmlns:w="' + W_NS + '">' +
      abstractNum(0, 'bullet', tirets) +
      abstractNum(1, 'decimal', nombres) +
      '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>' +
      '<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>' +
      '</w:numbering>';
  }
  function creerGestionRelsDoc() {
    return {
      liste: [],
      parCible: {},
      nextId: 3,
      ajouter: function (cible) {
        if (this.parCible[cible]) return this.parCible[cible];
        var id = 'rId' + (this.nextId++);
        this.liste.push({ id: id, cible: cible });
        this.parCible[cible] = id;
        return id;
      }
    };
  }
  function convertirHtmlEnDocx(html, titre) {
    return chargerJSZip().then(function (JSZip) {
      var doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
      var racine = doc.body || doc.documentElement;
      var gestionRels = creerGestionRelsDoc();
      var BALISES_BLOC = {
        P: 1, DIV: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1,
        UL: 1, OL: 1, LI: 1, BLOCKQUOTE: 1, PRE: 1, TABLE: 1, HR: 1,
        SECTION: 1, ARTICLE: 1, MAIN: 1, HEADER: 1, FOOTER: 1, ASIDE: 1,
        NAV: 1, FIGURE: 1, FIGCAPTION: 1, ADDRESS: 1, DETAILS: 1, SUMMARY: 1
      };
      function estBloc(el) {
        return Boolean(el && el.nodeType === 1 && BALISES_BLOC[String(el.tagName || '').toUpperCase()]);
      }
      function contientBloc(el) {
        var enfants = el && el.children ? Array.prototype.slice.call(el.children) : [];
        return enfants.some(estBloc);
      }
      function infosBloc(el, etatBase) {
        var css = styleCssDoc(el);
        var align = alignCssDoc(css['text-align'] || (el.getAttribute && el.getAttribute('align')) || '');
        var indent = indentCssDoc(css['margin-left']) + indentCssDoc(css['padding-left']);
        return { etat: etatElementDoc(el, etatBase), align: align, indent: indent };
      }
      function blocParagraphe(items, styleId, align, indent, borderBottom, liste) {
        return {
          type: 'p', items: nettoyerItemsDoc(items), styleId: styleId || '',
          align: align || '', indent: Math.max(0, indent || 0), borderBottom: !!borderBottom,
          numId: liste ? liste.numId : 0, ilvl: liste ? liste.ilvl : 0
        };
      }
      function collecterEnfantsInline(el, etat, items, pre) {
        Array.prototype.slice.call(el.childNodes || []).forEach(function (enfant) {
          collecterInlineDoc(enfant, etat, items, gestionRels, pre);
        });
      }
      function traiterConteneur(parent, ctx, cible, liste) {
        var items = [];
        function vider() {
          if (!items.length) return;
          var propres = nettoyerItemsDoc(items);
          items = [];
          if (!propres.length) return;
          cible.push(blocParagraphe(propres, '', ctx.align, ctx.indent, false, liste));
        }
        Array.prototype.slice.call(parent.childNodes || []).forEach(function (noeud) {
          if (noeud.nodeType === 3) {
            collecterInlineDoc(noeud, ctx.etat, items, gestionRels, ctx.pre);
            return;
          }
          if (noeud.nodeType !== 1) return;
          var tag = String(noeud.tagName || '').toUpperCase();
          if (!BALISES_BLOC[tag]) {
            collecterInlineDoc(noeud, ctx.etat, items, gestionRels, ctx.pre);
            return;
          }
          vider();
          traiterBloc(noeud, ctx, cible, liste);
        });
        vider();
      }
      function traiterBloc(el, ctx, cible, liste) {
        var tag = String(el.tagName || '').toUpperCase();
        var infos = infosBloc(el, ctx.etat);
        var align = infos.align || ctx.align;
        var indent = ctx.indent + infos.indent;
        var nouveauCtx = { etat: infos.etat, align: align, indent: indent, pre: ctx.pre };
        if (/^H[1-6]$/.test(tag)) {
          var itemsTitre = [];
          collecterEnfantsInline(el, infos.etat, itemsTitre, ctx.pre);
          cible.push(blocParagraphe(itemsTitre, 'Heading' + tag.charAt(1), align, indent, false, liste));
          return;
        }
        if (tag === 'P') {
          var itemsP = [];
          collecterEnfantsInline(el, infos.etat, itemsP, ctx.pre);
          cible.push(blocParagraphe(itemsP, '', align, indent, false, liste));
          return;
        }
        if (tag === 'HR') {
          cible.push(blocParagraphe([], '', align, indent, true, liste));
          return;
        }
        if (tag === 'PRE') {
          var etatPre = etatInlineDoc(infos.etat);
          if (!etatPre.font) etatPre.font = 'Consolas';
          if (!etatPre.bg) etatPre.bg = 'F6F8FA';
          var itemsPre = [];
          collecterEnfantsInline(el, etatPre, itemsPre, true);
          cible.push(blocParagraphe(itemsPre, '', align, indent, false, liste));
          return;
        }
        if (tag === 'BLOCKQUOTE') {
          nouveauCtx.indent = indent + 720;
          traiterConteneur(el, nouveauCtx, cible, liste);
          return;
        }
        if (tag === 'UL' || tag === 'OL') {
          traiterListe(el, ctx, cible, liste ? liste.ilvl + 1 : 0);
          return;
        }
        if (tag === 'TABLE') {
          cible.push({ type: 'table', xml: creerTableXml(el, nouveauCtx) });
          return;
        }
        if (tag === 'LI') {
          traiterItemListe(el, ctx, cible, liste || { numId: 1, ilvl: 0 });
          return;
        }
        if (tag === 'DIV' && !contientBloc(el)) {
          var itemsDiv = [];
          collecterEnfantsInline(el, infos.etat, itemsDiv, ctx.pre);
          cible.push(blocParagraphe(itemsDiv, '', align, indent, false, liste));
          return;
        }
        if (contientBloc(el)) {
          traiterConteneur(el, nouveauCtx, cible, liste);
        } else {
          var itemsBloc = [];
          collecterEnfantsInline(el, infos.etat, itemsBloc, ctx.pre);
          cible.push(blocParagraphe(itemsBloc, '', align, indent, false, liste));
        }
      }
      function traiterListe(listeEl, ctx, cible, niveau) {
        var tag = String(listeEl.tagName || '').toUpperCase();
        var numId = tag === 'OL' ? 2 : 1;
        var infos = infosBloc(listeEl, ctx.etat);
        var ctxListe = {
          etat: infos.etat,
          align: infos.align || ctx.align,
          indent: ctx.indent + infos.indent,
          pre: ctx.pre
        };
        Array.prototype.slice.call(listeEl.childNodes || []).forEach(function (noeud) {
          if (noeud.nodeType === 3) {
            if (String(noeud.nodeValue || '').trim()) {
              var itemsTexte = [];
              ajouterRunTexteDoc(itemsTexte, noeud.nodeValue, ctxListe.etat, false);
              cible.push(blocParagraphe(itemsTexte, '', ctxListe.align, ctxListe.indent, false, { numId: numId, ilvl: niveau }));
            }
            return;
          }
          if (noeud.nodeType !== 1) return;
          var t = String(noeud.tagName || '').toUpperCase();
          if (t === 'LI') traiterItemListe(noeud, ctxListe, cible, { numId: numId, ilvl: niveau });
          else if (t === 'UL' || t === 'OL') traiterListe(noeud, ctxListe, cible, niveau + 1);
          else traiterBloc(noeud, ctxListe, cible, { numId: numId, ilvl: niveau });
        });
      }
      function traiterItemListe(li, ctx, cible, listeInfo) {
        var infos = infosBloc(li, ctx.etat);
        var ctxItem = {
          etat: infos.etat,
          align: infos.align || ctx.align,
          indent: ctx.indent + infos.indent,
          pre: ctx.pre
        };
        var avant = cible.length;
        var items = [];
        function vider() {
          if (!items.length) return;
          var propres = nettoyerItemsDoc(items);
          items = [];
          if (!propres.length) return;
          cible.push(blocParagraphe(propres, '', ctxItem.align, ctxItem.indent, false, listeInfo));
        }
        Array.prototype.slice.call(li.childNodes || []).forEach(function (noeud) {
          if (noeud.nodeType === 3) {
            collecterInlineDoc(noeud, ctxItem.etat, items, gestionRels, ctxItem.pre);
            return;
          }
          if (noeud.nodeType !== 1) return;
          var t = String(noeud.tagName || '').toUpperCase();
          if (!BALISES_BLOC[t]) {
            collecterInlineDoc(noeud, ctxItem.etat, items, gestionRels, ctxItem.pre);
            return;
          }
          vider();
          if (t === 'UL' || t === 'OL') traiterListe(noeud, ctxItem, cible, listeInfo.ilvl + 1);
          else if (t === 'LI') traiterItemListe(noeud, ctxItem, cible, listeInfo);
          else traiterBloc(noeud, ctxItem, cible, listeInfo);
        });
        vider();
        if (cible.length === avant) {
          cible.push(blocParagraphe([], '', ctxItem.align, ctxItem.indent, false, listeInfo));
        }
      }
      function creerTableXml(tableEl, ctx) {
        var trs = [];
        function collecterTr(parent) {
          Array.prototype.slice.call(parent.children || []).forEach(function (enfant) {
            var t = String(enfant.tagName || '').toUpperCase();
            if (t === 'TR') trs.push(enfant);
            else if (t === 'THEAD' || t === 'TBODY' || t === 'TFOOT') collecterTr(enfant);
          });
        }
        collecterTr(tableEl);
        var maxCols = 1;
        var lignes = trs.map(function (tr) {
          var cellules = [];
          Array.prototype.slice.call(tr.children || []).forEach(function (cellEl) {
            var t = String(cellEl.tagName || '').toUpperCase();
            if (t !== 'TD' && t !== 'TH') return;
            var colspan = parseInt(cellEl.getAttribute('colspan'), 10);
            if (!isFinite(colspan) || colspan < 1) colspan = 1;
            colspan = Math.min(colspan, 100);
            var infosCell = infosBloc(cellEl, ctx.etat);
            var etatCell = etatInlineDoc(infosCell.etat);
            if (t === 'TH') etatCell.bold = true;
            var ctxCell = {
              etat: etatCell,
              align: alignCssDoc(styleCssDoc(cellEl)['text-align']) || (t === 'TH' ? 'center' : '') || ctx.align,
              indent: 0, pre: ctx.pre
            };
            var blocsCell = [];
            traiterConteneur(cellEl, ctxCell, blocsCell, null);
            if (!blocsCell.length) blocsCell.push(blocParagraphe([], '', '', 0, false, null));
            cellules.push({ colspan: colspan, blocs: blocsCell, entete: t === 'TH' });
          });
          var total = cellules.reduce(function (somme, cellule) { return somme + cellule.colspan; }, 0);
          if (total > maxCols) maxCols = total;
          return cellules;
        });
        var largeurCol = Math.max(1200, Math.floor(9000 / maxCols));
        var grid = '';
        for (var i = 0; i < maxCols; i++) grid += '<w:gridCol w:w="' + largeurCol + '"/>';
        var xml = '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>' +
          ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(function (cote) {
            return '<w:' + cote + ' w:val="single" w:sz="4" w:space="0" w:color="auto"/>';
          }).join('') + '</w:tblBorders></w:tblPr><w:tblGrid>' + grid + '</w:tblGrid>';
        lignes.forEach(function (cellules) {
          xml += '<w:tr>';
          cellules.forEach(function (cellule) {
            var contenu = cellule.blocs.map(blocXmlDoc).join('');
            if (!contenu) contenu = '<w:p/>';
            xml += '<w:tc><w:tcPr><w:tcW w:w="' + (largeurCol * cellule.colspan) + '" w:type="dxa"/>' +
              (cellule.colspan > 1 ? '<w:gridSpan w:val="' + cellule.colspan + '"/>' : '') +
              (cellule.entete ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : '') +
              '</w:tcPr>' + contenu + '</w:tc>';
          });
          xml += '</w:tr>';
        });
        return xml + '</w:tbl>';
      }
      var blocs = [];
      var etatInitial = etatInlineDoc(null);
      traiterConteneur(racine, { etat: etatInitial, align: '', indent: 0, pre: false }, blocs, null);
      if (!blocs.length) blocs.push(blocParagraphe([], '', '', 0, false, null));
      var corpsXml = blocs.map(blocXmlDoc).join('');
      var documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<w:document xmlns:w="' + W_NS + '" xmlns:r="' + R_NS + '"><w:body>' + corpsXml +
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>' +
        '</w:body></w:document>';
      var relsDoc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' +
        gestionRels.liste.map(function (rel) {
          return '<Relationship Id="' + rel.id + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="' + escXmlDoc(rel.cible) + '" TargetMode="External"/>';
        }).join('') + '</Relationships>';
      var contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
        '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
        '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
        '</Types>';
      var relsRacine = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
        '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
        '</Relationships>';
      var titreDoc = String(titre || 'Document').replace(/\.[^/.]+$/, '') || 'Document';
      var coreXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
        '<dc:title>' + escXmlDoc(titreDoc) + '</dc:title><dc:creator>GiveCloud</dc:creator><cp:lastModifiedBy>GiveCloud</cp:lastModifiedBy></cp:coreProperties>';
      var appXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>GiveCloud</Application></Properties>';
      var zip = new JSZip();
      zip.file('[Content_Types].xml', contentTypes);
      zip.file('_rels/.rels', relsRacine);
      zip.file('word/document.xml', documentXml);
      zip.file('word/styles.xml', xmlStylesDocx());
      zip.file('word/numbering.xml', xmlNumberingDocx());
      zip.file('word/_rels/document.xml.rels', relsDoc);
      zip.file('docProps/core.xml', coreXml);
      zip.file('docProps/app.xml', appXml);
      return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    });
  }
  function nomFeuilleXlsxDoc(nom, index, utilises) {
    var base = String(nom || '').replace(/[\[\]:*?\/\\]/g, ' ').replace(/\s+/g, ' ').trim();
    base = base.replace(/^'+|'+$/g, '').slice(0, 31).trim();
    if (!base) base = 'Sheet' + (index + 1);
    var candidat = base;
    var n = 2;
    while (utilises[candidat.toLowerCase()]) {
      var suffixe = ' (' + n + ')';
      candidat = base.slice(0, Math.max(1, 31 - suffixe.length)) + suffixe;
      n++;
    }
    utilises[candidat.toLowerCase()] = true;
    return candidat;
  }
  function estNombreXlsxDoc(texte) {
    return /^-?(0|[1-9]\d*)(\.\d+)?$/.test(texte) && isFinite(Number(texte));
  }
  function nomPoliceXlsxDoc(valeur) {
    var brut = String(valeur || '').split(',')[0].trim().replace(/^['"]|['"]$/g, '');
    return /^[\w\u00C0-\u017F][\w\u00C0-\u017F .-]{0,60}$/.test(brut) ? brut : '';
  }
  function xmlStylesXlsxDoc(defs) {
    var polices = [{ bold: false, italic: false, underline: false, name: 'Calibri', size: 11 }];
    function clePolice(police) {
      return (police.bold ? '1' : '0') + (police.italic ? '1' : '0') + (police.underline ? '1' : '0') +
        '|' + (police.name || '') + '|' + (police.size || 11);
    }
    var indexPolice = {};
    indexPolice[clePolice(polices[0])] = 0;
    var xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
    defs.forEach(function (def) {
      var taille = parseFloat(def.fontSize);
      var police = {
        bold: !!def.bold,
        italic: !!def.italic,
        underline: !!def.underline,
        name: nomPoliceXlsxDoc(def.fontFamily) || 'Calibri',
        size: isFinite(taille) && taille > 0 ? Math.round(Math.max(6, Math.min(96, taille)) * 10) / 10 : 11
      };
      var cle = clePolice(police);
      if (indexPolice[cle] === undefined) {
        polices.push(police);
        indexPolice[cle] = polices.length - 1;
      }
      var alignXml = (def.align === 'center' || def.align === 'right') ? '<alignment horizontal="' + def.align + '"/>' : '';
      xfs.push('<xf numFmtId="0" fontId="' + indexPolice[cle] + '" fillId="0" borderId="0" xfId="0" applyFont="1"' +
        (alignXml ? ' applyAlignment="1"' : '') + '>' + alignXml + '</xf>');
    });
    var policesXml = polices.map(function (police) {
      var scheme = police.name === 'Calibri' ? '<scheme val="minor"/>' : '';
      return '<font>' + (police.bold ? '<b/>' : '') + (police.italic ? '<i/>' : '') + (police.underline ? '<u/>' : '') +
        '<sz val="' + police.size + '"/><color theme="1"/><name val="' + escXmlDoc(police.name) + '"/><family val="2"/>' + scheme + '</font>';
    }).join('');
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="' + polices.length + '">' + policesXml + '</fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="' + xfs.length + '">' + xfs.join('') + '</cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '<dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium9" defaultPivotStyle="PivotStyleMedium4"/>' +
      '</styleSheet>';
  }
  function decoderRefXlsxDoc(ref) {
    var m = String(ref || '').trim().match(/^\$?([A-Za-z]{1,3})\$?(\d+)$/);
    if (!m) return null;
    var col = 0;
    var lettres = m[1].toUpperCase();
    for (var i = 0; i < lettres.length; i++) col = col * 26 + (lettres.charCodeAt(i) - 64);
    return { r: parseInt(m[2], 10) - 1, c: col - 1 };
  }
  function normaliserNomFeuilleRefXlsx(nom) {
    var s = String(nom == null ? '' : nom).trim();
    if (s.length >= 2 && s.charAt(0) === "'" && s.charAt(s.length - 1) === "'") {
      s = s.slice(1, -1).replace(/''/g, "'");
    }
    return s.trim();
  }
  function resoudreFeuilleRefXlsx(nom, feuilleCourante, feuilles, indexFeuilles) {
    if (!nom) return feuilleCourante;
    var propre = normaliserNomFeuilleRefXlsx(nom);
    if (!propre) return feuilleCourante;
    var idx = indexFeuilles[propre.toLowerCase()];
    return idx === undefined ? null : feuilles[idx];
  }
  function valeurCelluleEvalXlsx(feuille, r, c, feuilles, indexFeuilles, pile) {
    if (!feuille || r < 0 || c < 0) return { ok: true, nombre: null };
    var ligne = feuille.grille[r];
    var cellule = Array.isArray(ligne) ? ligne[c] : null;
    if (!cellule || typeof cellule !== 'object') return { ok: true, nombre: null };
    var f = typeof cellule.formula === 'string' ? cellule.formula.trim() : '';
    if (f && f.charAt(0) === '=') {
      var cle = feuille.index + ':' + r + ':' + c;
      if (pile[cle]) return { ok: false };
      pile[cle] = true;
      var res = evaluerFormuleXlsx(f, feuille, feuilles, indexFeuilles, pile);
      delete pile[cle];
      if (!res.ok) return { ok: false };
      return { ok: true, nombre: res.nombre };
    }
    var brut = cellule.value === undefined || cellule.value === null ? '' : String(cellule.value).trim();
    if (!brut) return { ok: true, nombre: null };
    var num = parseFloat(brut);
    return isFinite(num) ? { ok: true, nombre: num } : { ok: true, nombre: null };
  }
  function evaluerArithmetiqueXlsxDoc(texte) {
    var s = String(texte || '').replace(/\s+/g, '');
    var pos = 0;
    function lireNombre() {
      var debut = pos;
      while (pos < s.length && s.charAt(pos) >= '0' && s.charAt(pos) <= '9') pos++;
      if (pos < s.length && s.charAt(pos) === '.') {
        pos++;
        while (pos < s.length && s.charAt(pos) >= '0' && s.charAt(pos) <= '9') pos++;
      }
      if (pos === debut) return null;
      var n = parseFloat(s.slice(debut, pos));
      return isFinite(n) ? n : null;
    }
    function apres(v) {
      if (v === null) return null;
      while (s.charAt(pos) === '%') { pos++; v /= 100; }
      return v;
    }
    function facteur() {
      var ch = s.charAt(pos);
      if (ch === '+' || ch === '-') {
        pos++;
        var v = facteur();
        if (v === null) return null;
        return ch === '-' ? -v : v;
      }
      if (ch === '(') {
        pos++;
        var interieur = expression();
        if (interieur === null || s.charAt(pos) !== ')') return null;
        pos++;
        return apres(interieur);
      }
      return apres(lireNombre());
    }
    function puissance() {
      var base = facteur();
      if (base === null) return null;
      if (s.charAt(pos) === '^') {
        pos++;
        var exp = puissance();
        if (exp === null) return null;
        var r = Math.pow(base, exp);
        return isFinite(r) ? r : null;
      }
      return base;
    }
    function terme() {
      var v = puissance();
      if (v === null) return null;
      while (s.charAt(pos) === '*' || s.charAt(pos) === '/') {
        var op = s.charAt(pos++);
        var b = puissance();
        if (b === null) return null;
        if (op === '*') v *= b;
        else {
          if (b === 0) return null;
          v /= b;
        }
        if (!isFinite(v)) return null;
      }
      return v;
    }
    function expression() {
      var v = terme();
      if (v === null) return null;
      while (s.charAt(pos) === '+' || s.charAt(pos) === '-') {
        var op = s.charAt(pos++);
        var b = terme();
        if (b === null) return null;
        v = op === '+' ? v + b : v - b;
        if (!isFinite(v)) return null;
      }
      return v;
    }
    if (!s) return null;
    var resultat = expression();
    if (resultat === null || pos !== s.length || !isFinite(resultat)) return null;
    return resultat;
  }
  function evaluerFormuleXlsx(formule, feuilleCourante, feuilles, indexFeuilles, pile) {
    try {
      var expr = String(formule == null ? '' : formule).trim();
      if (expr.charAt(0) === '=') expr = expr.slice(1).trim();
      if (!expr) return { ok: false };
      var echec = false;
      var regexFonction = /\b(SUM|AVERAGE)\s*\(([^()]*)\)/i;
      var tours = 0;
      while (!echec && regexFonction.test(expr) && tours++ < 30) {
        expr = expr.replace(regexFonction, function (tout, nomFonction, args) {
          var total = 0;
          var compte = 0;
          var morceaux = String(args || '').split(',');
          for (var i = 0; i < morceaux.length; i++) {
            var arg = morceaux[i].trim();
            if (!arg) { echec = true; return tout; }
            var mRange = arg.match(/^(?:(?:'((?:[^']|'')+)'|([^!]+))!)?\$?([A-Za-z]{1,3})\$?(\d+):\$?([A-Za-z]{1,3})\$?(\d+)$/);
            if (mRange) {
              var feuilleCible = resoudreFeuilleRefXlsx(mRange[1] !== undefined ? mRange[1] : mRange[2], feuilleCourante, feuilles, indexFeuilles);
              var refDebut = decoderRefXlsxDoc('$' + mRange[3] + '$' + mRange[4]);
              var refFin = decoderRefXlsxDoc('$' + mRange[5] + '$' + mRange[6]);
              if (!feuilleCible || !refDebut || !refFin) { echec = true; return tout; }
              for (var rr = Math.min(refDebut.r, refFin.r); rr <= Math.max(refDebut.r, refFin.r); rr++) {
                for (var cc = Math.min(refDebut.c, refFin.c); cc <= Math.max(refDebut.c, refFin.c); cc++) {
                  var vCell = valeurCelluleEvalXlsx(feuilleCible, rr, cc, feuilles, indexFeuilles, pile);
                  if (!vCell.ok) { echec = true; return tout; }
                  if (vCell.nombre !== null) { total += vCell.nombre; compte++; }
                }
              }
              continue;
            }
            var mCell = arg.match(/^(?:(?:'((?:[^']|'')+)'|([^!]+))!)?(\$?[A-Za-z]{1,3}\$?\d+)$/);
            if (mCell) {
              var feuilleCell = resoudreFeuilleRefXlsx(mCell[1] !== undefined ? mCell[1] : mCell[2], feuilleCourante, feuilles, indexFeuilles);
              var refCell = decoderRefXlsxDoc(mCell[3]);
              if (!feuilleCell || !refCell) { echec = true; return tout; }
              var vCell2 = valeurCelluleEvalXlsx(feuilleCell, refCell.r, refCell.c, feuilles, indexFeuilles, pile);
              if (!vCell2.ok) { echec = true; return tout; }
              if (vCell2.nombre !== null) { total += vCell2.nombre; compte++; }
              continue;
            }
            if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(arg)) {
              total += parseFloat(arg);
              compte++;
              continue;
            }
            echec = true;
            return tout;
          }
          var resultatFonction = /^AVERAGE$/i.test(nomFonction) ? (compte ? total / compte : 0) : total;
          return '(' + String(resultatFonction) + ')';
        });
      }
      if (echec) return { ok: false };
      var regexRefFeuille = /(^|[^A-Za-z0-9_])(?:'((?:[^']|'')+)'|([A-Za-z0-9_.\u00C0-\u017F ]+))!(\$?[A-Za-z]{1,3}\$?\d+)(?![A-Za-z0-9_])/g;
      expr = expr.replace(regexRefFeuille, function (tout, prefixe, nomQuote, nomSimple, ref) {
        if (echec) return tout;
        var feuille = resoudreFeuilleRefXlsx(nomQuote !== undefined ? nomQuote : nomSimple, feuilleCourante, feuilles, indexFeuilles);
        var refCell = decoderRefXlsxDoc(ref);
        if (!feuille || !refCell) { echec = true; return tout; }
        var v = valeurCelluleEvalXlsx(feuille, refCell.r, refCell.c, feuilles, indexFeuilles, pile);
        if (!v.ok) { echec = true; return tout; }
        return prefixe + (v.nombre === null ? '0' : String(v.nombre));
      });
      if (echec) return { ok: false };
      var regexRef = /(^|[^A-Za-z0-9_])(\$?[A-Za-z]{1,3}\$?\d+)(?![A-Za-z0-9_])/g;
      expr = expr.replace(regexRef, function (tout, prefixe, ref) {
        if (echec) return tout;
        var refCell = decoderRefXlsxDoc(ref);
        if (!refCell) { echec = true; return tout; }
        var v = valeurCelluleEvalXlsx(feuilleCourante, refCell.r, refCell.c, feuilles, indexFeuilles, pile);
        if (!v.ok) { echec = true; return tout; }
        return prefixe + (v.nombre === null ? '0' : String(v.nombre));
      });
      if (echec) return { ok: false };
      if (!/^[0-9+\-*/().%\s^]+$/.test(expr)) return { ok: false };
      var resultat = evaluerArithmetiqueXlsxDoc(expr);
      if (resultat === null || !isFinite(resultat)) return { ok: false };
      return { ok: true, nombre: resultat };
    } catch (e) {
      return { ok: false };
    }
  }
  function convertirClasseurEnXlsx(workbook, nom) {
    var source = workbook && typeof workbook === 'object' ? workbook : {};
    var feuillesSource = Array.isArray(source.sheets) && source.sheets.length
      ? source.sheets
      : [{ name: source.name || 'Sheet1', rows: source.rows, cols: source.cols, data: source.data }];
    var feuillesEval = feuillesSource.map(function (feuilleSrc, index) {
      var f = feuilleSrc && typeof feuilleSrc === 'object' ? feuilleSrc : {};
      var grilleEval = Array.isArray(f.data) ? f.data : [];
      var nomEval = String(f.name || ('Sheet' + (index + 1))).trim() || ('Sheet' + (index + 1));
      return { nom: nomEval, grille: grilleEval, index: index };
    });
    var indexFeuillesEval = {};
    feuillesEval.forEach(function (fe) {
      var cle = fe.nom.toLowerCase();
      if (indexFeuillesEval[cle] === undefined) indexFeuillesEval[cle] = fe.index;
    });
    return chargerXLSX().then(function (XLSX) {
      var wb = XLSX.utils.book_new();
      var utilises = {};
      var stylesDefs = [];
      var stylesParCle = {};
      var stylesFeuilles = [];
      var nomsFeuilles = [];
      feuillesSource.forEach(function (feuilleSrc, indexFeuille) {
        var f = feuilleSrc && typeof feuilleSrc === 'object' ? feuilleSrc : {};
        var grille = Array.isArray(f.data) ? f.data : [];
        var ws = {};
        var stylesCellules = {};
        var maxR = -1, maxC = -1;
        for (var r = 0; r < grille.length; r++) {
          var ligne = Array.isArray(grille[r]) ? grille[r] : [];
          for (var c = 0; c < ligne.length; c++) {
            var cellule = ligne[c] && typeof ligne[c] === 'object' ? ligne[c] : {};
            var valeur = cellule.value === undefined || cellule.value === null ? '' : String(cellule.value);
            var formule = typeof cellule.formula === 'string' ? cellule.formula.trim() : '';
            if (!formule && !valeur) continue;
            var addr = XLSX.utils.encode_cell({ r: r, c: c });
            var obj = {};
            if (formule && formule.charAt(0) === '=') {
              var expr = formule.slice(1).trim();
              if (expr) {
                obj.f = expr;
                var pileFormule = {};
                pileFormule[indexFeuille + ':' + r + ':' + c] = true;
                var evalFormule = evaluerFormuleXlsx(formule, feuillesEval[indexFeuille], feuillesEval, indexFeuillesEval, pileFormule);
                if (evalFormule.ok && isFinite(evalFormule.nombre)) {
                  obj.t = 'n';
                  obj.v = evalFormule.nombre;
                } else {
                  var cacheTexte = valeur.trim();
                  if (cacheTexte && cacheTexte !== '#ERR' && estNombreXlsxDoc(cacheTexte)) { obj.t = 'n'; obj.v = Number(cacheTexte); }
                  else if (cacheTexte === 'TRUE' || cacheTexte === 'FALSE') { obj.t = 'b'; obj.v = cacheTexte === 'TRUE'; }
                  else if (cacheTexte && cacheTexte !== '#ERR') { obj.t = 'str'; obj.v = valeur; }
                  else { obj.t = 'str'; obj.v = ''; }
                }
              }
            }
            if (!obj.f) {
              if (valeur === '') continue;
              var texte = valeur.trim();
              if (texte === 'TRUE' || texte === 'FALSE') { obj.t = 'b'; obj.v = texte === 'TRUE'; }
              else if (estNombreXlsxDoc(texte)) { obj.t = 'n'; obj.v = Number(texte); }
              else { obj.t = 's'; obj.v = valeur; }
            }
            ws[addr] = obj;
            if (r > maxR) maxR = r;
            if (c > maxC) maxC = c;
            var align = (cellule.align === 'center' || cellule.align === 'right') ? cellule.align : 'left';
            var gras = !!cellule.bold, italique = !!cellule.italic, souligne = !!cellule.underline;
            var policeCell = typeof cellule.fontFamily === 'string' ? cellule.fontFamily : '';
            var tailleCell = parseFloat(cellule.fontSize);
            if (!isFinite(tailleCell) || tailleCell <= 0) tailleCell = 0;
            if (gras || italique || souligne || align !== 'left' || policeCell || tailleCell) {
              var cleStyle = (gras ? '1' : '0') + (italique ? '1' : '0') + (souligne ? '1' : '0') + '|' + align + '|' + policeCell + '|' + tailleCell;
              if (stylesParCle[cleStyle] === undefined) {
                stylesDefs.push({ bold: gras, italic: italique, underline: souligne, align: align, fontFamily: policeCell, fontSize: tailleCell });
                stylesParCle[cleStyle] = stylesDefs.length;
              }
              stylesCellules[addr] = stylesParCle[cleStyle];
            }
          }
        }
        if (maxR < 0) ws['!ref'] = 'A1:A1';
        else ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: maxR, c: maxC } });
        var nomFeuille = nomFeuilleXlsxDoc(f.name, indexFeuille, utilises);
        XLSX.utils.book_append_sheet(wb, ws, nomFeuille);
        stylesFeuilles.push(stylesCellules);
        nomsFeuilles.push(nomFeuille);
      });
      var actif = parseInt(source.active, 10);
      if (isFinite(actif) && actif >= 0 && actif < nomsFeuilles.length) {
        wb.Workbook = wb.Workbook || {};
        wb.Workbook.Views = [{ activeTab: actif }];
      }
      var brut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      var octetsBrut = brut instanceof Uint8Array ? brut : new Uint8Array(brut);
      if (!stylesDefs.length) return octetsBrut;
      return chargerJSZip().then(function (JSZip) {
        return JSZip.loadAsync(octetsBrut);
      }).then(function (zip) {
        zip.file('xl/styles.xml', xmlStylesXlsxDoc(stylesDefs));
        return Promise.all(stylesFeuilles.map(function (map, index) {
          var chemin = 'xl/worksheets/sheet' + (index + 1) + '.xml';
          var fichier = zip.file(chemin);
          if (!fichier) return Promise.resolve();
          return fichier.async('string').then(function (xml) {
            var patche = xml.replace(/<c r="([A-Z]+\d+)"([^>]*?)(\/?)>/g, function (tout, ref, attrs, fermeture) {
              var idx = map[ref];
              if (idx === undefined) return tout;
              var attrsPropres = attrs.replace(/\s+s="[^"]*"/g, '');
              return '<c r="' + ref + '" s="' + idx + '"' + attrsPropres + fermeture + '>';
            });
            zip.file(chemin, patche);
          });
        })).then(function () {
          return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
        });
      });
    });
  }

  // ── Ouverture dans MarianSpace (handshake postMessage) ──
  function appMarianSpace(nom, mime) {
    var t = typeDocument(nom, mime);
    var ext = extension(nom);
    if (t === 'word' && EXT_WORD[ext]) return 'writer';
    if (t === 'excel') return 'data';
    return null;
  }
  function nomMarianSpace(app) {
    return app === 'writer' ? 'MarianSpace Writer' : 'MarianSpace Data';
  }
  function urlMarianSpace(app) {
    return MARIANSPACE_ORIGIN + MARIANSPACE_CHEMIN + app + '/index.html';
  }
  function attendreMessageMarianSpace(fenetre, app, typeAttendu, messageErreur) {
    return new Promise(function (resolve, reject) {
      var fini = false;
      var minuteur = null;
      var verif = null;
      function terminer() {
        if (minuteur) clearTimeout(minuteur);
        if (verif) clearInterval(verif);
        window.removeEventListener('message', surMessage);
      }
      function echouer(message) {
        if (fini) return;
        fini = true;
        terminer();
        reject(new Error(message));
      }
      function surMessage(event) {
        if (fini) return;
        if (!event || event.origin !== MARIANSPACE_ORIGIN) return;
        if (event.source !== fenetre) return;
        var d = event.data;
        if (!d || typeof d !== 'object' || d.type !== typeAttendu) return;
        if (d.app !== app) return;
        fini = true;
        terminer();
        resolve(d);
      }
      window.addEventListener('message', surMessage);
      minuteur = setTimeout(function () {
        echouer(messageErreur);
      }, MARIANSPACE_DELAI_MS);
      verif = setInterval(function () {
        if (fini) return;
        try {
          if (fenetre.closed) echouer('La fenêtre ' + nomMarianSpace(app) + ' a été fermée.');
        } catch (e) { /* ignore */ }
      }, 500);
    });
  }
  function ouvrirMarianSpace(nom, mime, options) {
    var app = appMarianSpace(nom, mime);
    if (!app) return null;
    var opts = options && typeof options === 'object' ? options : {};
    var fenetre = null;
    try {
      fenetre = window.open(urlMarianSpace(app), '_blank');
    } catch (e) {
      fenetre = null;
    }
    if (!fenetre) {
      return {
        app: app,
        fenetre: null,
        erreur: 'popup',
        envoyer: function () {
          return Promise.reject(new Error('Fenêtre bloquée : autorisez les pop-ups pour ouvrir dans ' + nomMarianSpace(app) + '.'));
        }
      };
    }
    var resultat = { app: app, fenetre: fenetre };
    var pret = attendreMessageMarianSpace(fenetre, app, 'marian-space:ready', nomMarianSpace(app) + ' n’a pas répondu (délai dépassé).');
    var ferme = false;
    var enregistrementEnCours = Promise.resolve();
    function repondreSauvegarde(id, ok, infos) {
      var message = { type: 'givecloud:save-result', app: app, id: id || '', ok: Boolean(ok) };
      if (infos) {
        Object.keys(infos).forEach(function (cle) { message[cle] = infos[cle]; });
      }
      try {
        fenetre.postMessage(message, MARIANSPACE_ORIGIN);
      } catch (e) { /* fenêtre déjà fermée */ }
    }
    function traiterSauvegarde(donnees) {
      if (typeof opts.onEnregistrer !== 'function') {
        repondreSauvegarde(donnees.id, false, { error: 'Enregistrement dans GiveCloud indisponible.' });
        return Promise.resolve();
      }
      var conversion;
      try {
        conversion = app === 'writer'
          ? convertirHtmlEnDocx(donnees.html, donnees.title || nom)
          : convertirClasseurEnXlsx(donnees.workbook, donnees.name || nom);
      } catch (e) {
        repondreSauvegarde(donnees.id, false, { error: (e && e.message) || 'Conversion impossible.' });
        return Promise.resolve();
      }
      return conversion.then(function (octets) {
        return Promise.resolve(opts.onEnregistrer(octets, {
          app: app,
          nom: donnees.name || nom,
          taille: octets.length
        })).then(function (reponse) {
          repondreSauvegarde(donnees.id, true, {
            taille: octets.length,
            fichier: reponse && reponse.fichier ? reponse.fichier : null
          });
        });
      }).catch(function (err) {
        repondreSauvegarde(donnees.id, false, { error: (err && err.message) || 'Enregistrement impossible.' });
      });
    }
    function surMessageSauvegarde(event) {
      if (ferme) return;
      if (!event || event.origin !== MARIANSPACE_ORIGIN) return;
      if (event.source !== fenetre) return;
      var d = event.data;
      if (!d || typeof d !== 'object') return;
      var typeAttendu = app === 'writer' ? 'givecloud:save-document' : 'givecloud:save-data';
      if (d.type !== typeAttendu) return;
      if (d.app && d.app !== app) return;
      enregistrementEnCours = enregistrementEnCours.then(function () {
        return traiterSauvegarde(d);
      });
    }
    var verifFermeture = setInterval(function () {
      var fermee = false;
      try { fermee = fenetre.closed; } catch (e) { fermee = true; }
      if (fermee) nettoyer();
    }, 700);
    function nettoyer() {
      if (ferme) return;
      ferme = true;
      window.removeEventListener('message', surMessageSauvegarde);
      clearInterval(verifFermeture);
    }
    window.addEventListener('message', surMessageSauvegarde);
    resultat.fermer = nettoyer;
    resultat.envoyer = function (octets, nomFichier, mimeFichier) {
      return pret.then(function () {
        var conversion = app === 'writer'
          ? convertirWordEnHtml(octets, nomFichier || nom)
          : convertirExcelPourMarianSpace(octets, nomFichier || nom);
        return conversion.then(function (resultatConversion) {
          var charge;
          if (app === 'writer') {
            charge = {
              type: 'givecloud:open-document',
              app: 'writer',
              readOnly: Boolean(opts.lectureSeule),
              name: nomFichier || nom,
              title: resultatConversion.title,
              html: resultatConversion.html
            };
          } else {
            charge = {
              type: 'givecloud:open-data',
              app: 'data',
              readOnly: Boolean(opts.lectureSeule),
              name: nomFichier || nom,
              workbook: resultatConversion
            };
          }
          var typeAcquittement = app === 'writer' ? 'marian-space:document-loaded' : 'marian-space:data-loaded';
          var attente = attendreMessageMarianSpace(
            fenetre,
            app,
            typeAcquittement,
            nomMarianSpace(app) + ' n’a pas confirmé le chargement.'
          );
          try {
            fenetre.postMessage(charge, MARIANSPACE_ORIGIN);
          } catch (e) {
            return attente.catch(function () {}).then(function () {
              throw new Error('Impossible d’envoyer le document à ' + nomMarianSpace(app) + '.');
            });
          }
          return attente.then(function (d) {
            if (d && d.ok === false) throw new Error(d.error || nomMarianSpace(app) + ' a refusé le document.');
            return d;
          });
        });
      });
    };
    return resultat;
  }

  function creerEditeur(options) {
    var conteneur = options.conteneur;
    var nom = options.nom || 'fichier';
    var brut = options.octets || new Uint8Array(0);
    var octets = brut instanceof Uint8Array ? brut : new Uint8Array(brut);
    var lectureSeule = Boolean(options.lectureSeule);
    var signaler = typeof options.onModification === 'function' ? options.onModification : null;
    var onEnregistrer = typeof options.onEnregistrer === 'function' ? options.onEnregistrer : null;
    var type = options.type || typeDocument(nom, options.mime);
    if (type === 'word') return editeurWord(conteneur, octets, nom, lectureSeule, signaler);
    if (type === 'powerpoint') return editeurPowerPoint(conteneur, octets, nom, lectureSeule, signaler);
    if (type === 'excel') return editeurExcel(conteneur, octets, nom, lectureSeule, signaler);
    if (type === 'pdf') return editeurPdf(conteneur, octets, nom, lectureSeule, signaler, onEnregistrer);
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
    creerEditeur: creerEditeur,
    appMarianSpace: appMarianSpace,
    nomMarianSpace: nomMarianSpace,
    ouvrirMarianSpace: ouvrirMarianSpace,
    convertirWordEnHtml: convertirWordEnHtml,
    convertirExcelPourMarianSpace: convertirExcelPourMarianSpace,
    convertirHtmlEnDocx: convertirHtmlEnDocx,
    convertirClasseurEnXlsx: convertirClasseurEnXlsx
  };
})();
