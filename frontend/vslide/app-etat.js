// ════════════════════════════════════════════════════════════════
// VSlide — état, persistance locale, historique, sélection
// ════════════════════════════════════════════════════════════════
(function () {
  'use strict';
  var VS = window.VS;
  var U = VS.util;
  var M = VS.M;

  var CLE_BIBLIO = 'vslide.biblio.v1';
  var CLE_DOC = 'vslide.doc.v1.';
  var CLE_VERSIONS = 'vslide.versions.v1.';
  var CLE_DERNIER = 'vslide.dernier.v1';
  var CLE_PREFS = 'vslide.prefs.v1';
  var CLE_GC_DRAFT = 'vslide.brouillon.gc.v1.';

  var etat = VS.etat = {
    pres: null,
    slideId: null,
    selection: [],
    editing: null,
    zoom: 'auto',
    fitZoom: 1,
    zoomActuel: 1,
    inspecteurOnglet: null,
    readOnly: false,
    mode: 'local',
    gc: { id: '', name: '', fileId: '', pendingSaves: {} },
    dirty: false,
    historique: { undo: [], redo: [], dernierTemps: 0, derniereCle: '' },
    clipboard: null,
    clipboardDiapo: null,
    biblio: [],
    prefs: null,
    filmstripVisible: true,
    inspecteurVisible: true,
    demarre: false,
    lastSaveError: '',
    timerSauvegarde: null,
    timerAutosave: null,
    fluxCamera: null,
    dispositifCamera: null
  };

  function prefsDefaut() {
    return { autosave: true, verificationAuto: false, gridSize: 10, vueFilmstrip: true, vueInspecteur: true };
  }
  function chargerPrefs() {
    etat.prefs = Object.assign(prefsDefaut(), U.chargerLS(CLE_PREFS, {}));
    return etat.prefs;
  }
  function sauverPrefs() {
    U.ecrireLS(CLE_PREFS, etat.prefs || prefsDefaut());
  }

  // ── Bibliothèque locale ─────────────────────────────────────
  function chargerBiblio() {
    var b = U.chargerLS(CLE_BIBLIO, []);
    etat.biblio = Array.isArray(b) ? b : [];
    return etat.biblio;
  }
  function sauverBiblio() { return U.ecrireLS(CLE_BIBLIO, etat.biblio); }
  function entreeBiblio(id) {
    for (var i = 0; i < etat.biblio.length; i++) if (etat.biblio[i].id === id) return etat.biblio[i];
    return null;
  }
  function mettreAJourBiblio(pres) {
    if (!pres || !pres.id) return;
    var e = entreeBiblio(pres.id);
    var meta = pres.meta || {};
    var infos = {
      id: pres.id,
      title: pres.title || 'Présentation sans titre',
      createdAt: meta.createdAt || new Date().toISOString(),
      updatedAt: meta.modifiedAt || new Date().toISOString(),
      favourite: Boolean(meta.favourite),
      folder: meta.folder || '/',
      trashed: Boolean(meta.trashed),
      slides: (pres.slides || []).length,
      themeId: (pres.theme && pres.theme.id) || '',
      width: pres.width || 960,
      height: pres.height || 540
    };
    if (e) Object.assign(e, infos);
    else etat.biblio.unshift(infos);
    etat.biblio.sort(function (a, b) { return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')); });
  }
  function lireDocLocal(id) {
    var d = U.chargerLS(CLE_DOC + id, null);
    if (!d) return null;
    try { return M.normaliserPresentation(d); } catch (e) { return null; }
  }
  function ecrireDocLocal(pres, silencieux) {
    if (!pres) return false;
    mettreAJourBiblio(pres);
    var ok = U.ecrireLS(CLE_DOC + pres.id, pres);
    if (!ok) {
      // Quota dépassé : on tente d'alléger l'historique de versions
      if (!silencieux) VS.toast('Stockage local saturé : la présentation reste ouverte mais ne sera pas conservée après fermeture. Exportez-la en .pptx pour la sauvegarder.', 'erreur');
      return false;
    }
    ok = sauverBiblio() && ok;
    U.ecrireLS(CLE_DERNIER, pres.id);
    return ok;
  }
  function supprimerDocLocal(id) {
    U.supprimerLS(CLE_DOC + id);
    U.supprimerLS(CLE_VERSIONS + id);
    var i = etat.biblio.findIndex(function (e) { return e.id === id; });
    if (i >= 0) etat.biblio.splice(i, 1);
    sauverBiblio();
  }
  function dupliquerEntreeBiblio(id) {
    var src = lireDocLocal(id);
    if (!src) return null;
    var copie = M.clone(src);
    copie.id = M.uid('pres');
    copie.title = (src.title || 'Présentation') + ' (copie)';
    copie.meta = Object.assign({}, copie.meta, {
      createdAt: new Date().toISOString(), modifiedAt: new Date().toISOString(),
      trashed: false, favourite: false
    });
    ecrireDocLocal(copie, true);
    return copie;
  }

  // ── Versions ────────────────────────────────────────────────
  function lireVersions(id) {
    var v = U.chargerLS(CLE_VERSIONS + id, []);
    return Array.isArray(v) ? v : [];
  }
  function creerVersion(pres, label) {
    if (!pres) return null;
    var versions = lireVersions(pres.id);
    var entree = {
      id: M.uid('ver'),
      date: new Date().toISOString(),
      label: label || 'Version manuelle',
      title: pres.title || '',
      slides: (pres.slides || []).length,
      data: M.clone(pres)
    };
    versions.unshift(entree);
    if (versions.length > 10) versions = versions.slice(0, 10);
    // Tentative d'écriture, purge des plus anciennes si quota
    while (versions.length && !U.ecrireLS(CLE_VERSIONS + pres.id, versions)) versions.pop();
    return entree;
  }

  // ── Préférences / démarrage ─────────────────────────────────
  function initialiserEtat(pres, opts) {
    opts = opts || {};
    etat.pres = M.normaliserPresentation(pres || M.nouvellePresentation());
    etat.mode = opts.mode || 'local';
    etat.readOnly = Boolean(opts.readOnly);
    etat.gc = Object.assign({ id: '', name: '', fileId: '', pendingSaves: {} }, opts.gc || {});
    etat.slideId = etat.pres.slides[0] ? etat.pres.slides[0].id : null;
    if (opts.slideId && etat.pres.slides.some(function (s) { return s.id === opts.slideId; })) etat.slideId = opts.slideId;
    etat.selection = [];
    etat.editing = null;
    etat.dirty = false;
    etat.inspecteurOnglet = null;
    etat.zoom = 'auto';
    etat.historique = { undo: [], redo: [], dernierTemps: 0, derniereCle: '' };
    etat.lastSaveError = '';
    if (!etat.prefs) chargerPrefs();
    chargerBiblio();
    etat.filmstripVisible = etat.prefs.vueFilmstrip !== false;
    etat.inspecteurVisible = etat.prefs.vueInspecteur !== false;
    etat.demarre = true;
  }

  // ── Historique undo/redo ────────────────────────────────────
  function instantane() { return U.clone(etat.pres); }
  function historiquePousser(cle) {
    if (!etat.pres) return;
    var t = Date.now();
    if (cle && cle === etat.historique.derniereCle && t - etat.historique.dernierTemps < 900) {
      etat.historique.dernierTemps = t;
      return;
    }
    if (etat.historique.undo.length && etat.historique.undo[etat.historique.undo.length - 1].data &&
        JSON.stringify(etat.historique.undo[etat.historique.undo.length - 1].data) === JSON.stringify(etat.pres)) {
      return;
    }
    etat.historique.undo.push({ data: instantane(), label: cle || '' });
    if (etat.historique.undo.length > 60) etat.historique.undo.shift();
    etat.historique.redo = [];
    etat.historique.dernierTemps = t;
    etat.historique.derniereCle = cle || '';
    majBoutonsHistorique();
  }
  function majBoutonsHistorique() {
    var u = document.querySelector('[data-action="annuler"]');
    var r = document.querySelector('[data-action="retablir"]');
    if (u) u.disabled = !etat.historique.undo.length || etat.readOnly;
    if (r) r.disabled = !etat.historique.redo.length || etat.readOnly;
  }
  function annuler() {
    if (!etat.historique.undo.length || etat.readOnly) return;
    var entree = etat.historique.undo.pop();
    etat.historique.redo.push({ data: instantane(), label: entree.label });
    restaurerSnapshot(entree.data);
    VS.toast('Annulé' + (entree.label ? ' : ' + entree.label : ''));
  }
  function retablir() {
    if (!etat.historique.redo.length || etat.readOnly) return;
    var entree = etat.historique.redo.pop();
    etat.historique.undo.push({ data: instantane(), label: entree.label });
    restaurerSnapshot(entree.data);
    VS.toast('Rétabli');
  }
  function restaurerSnapshot(data) {
    etat.pres = M.normaliserPresentation(U.clone(data));
    if (!etat.pres.slides.some(function (s) { return s.id === etat.slideId; })) {
      etat.slideId = etat.pres.slides[0] ? etat.pres.slides[0].id : null;
    }
    var ids = {};
    etat.pres.slides.forEach(function (s) { s.elements.forEach(function (e) { ids[e.id] = true; }); });
    etat.selection = etat.selection.filter(function (id) { return ids[id]; });
    etat.editing = null;
    etat.historique.dernierTemps = 0;
    etat.historique.derniereCle = '';
    marquerModifie({ sansHistorique: true });
    if (VS.rendreTout) VS.rendreTout();
  }

  // ── Mutation + sauvegarde ───────────────────────────────────
  var compteurMutation = 0;
  function muter(fn, opts) {
    opts = opts || {};
    if (etat.readOnly && !opts.force) return undefined;
    if (opts.historique !== false) historiquePousser(opts.cle || opts.label);
    var res = fn();
    compteurMutation++;
    if (opts && opts.modifie === false) return res;
    marquerModifie();
    return res;
  }
  function marquerModifie(opts) {
    opts = opts || {};
    if (!etat.pres) return;
    etat.pres.meta = etat.pres.meta || {};
    etat.pres.meta.modifiedAt = U.maintenant();
    if (!opts.sansDirty) etat.dirty = true;
    majEtatEntete();
    if (etat.mode === 'local' && !opts.sansAutosave && etat.prefs && etat.prefs.autosave !== false) {
      programmerAutosave();
    }
  }
  function programmerAutosave() {
    clearTimeout(etat.timerAutosave);
    etat.timerAutosave = setTimeout(function () {
      if (etat.mode === 'local' && etat.pres) {
        var ok = ecrireDocLocal(etat.pres, true);
        if (ok) { etat.dirty = false; majEtatEntete(); }
      }
    }, 700);
  }
  function sauvegarderMaintenant(opts) {
    opts = opts || {};
    if (!etat.pres) return Promise.resolve(false);
    if (etat.mode === 'givecloud') {
      if (etat.readOnly) { VS.toast('Lecture seule : enregistrement désactivé.'); return Promise.resolve(false); }
      if (VS.gcSauvegarder) return VS.gcSauvegarder(opts);
      return Promise.resolve(false);
    }
    var ok = ecrireDocLocal(etat.pres, opts.silencieux);
    if (ok) {
      etat.dirty = false;
      majEtatEntete();
      if (!opts.silencieux) VS.toast('Présentation enregistrée dans le navigateur.', 'succes');
    }
    return Promise.resolve(ok);
  }
  function majEtatEntete() {
    var zone = document.getElementById('vs-sous-titre');
    var texte = document.getElementById('vs-etat-texte');
    if (!zone || !texte) return;
    zone.classList.toggle('modifie', Boolean(etat.dirty));
    if (etat.readOnly) {
      texte.textContent = 'Lecture seule';
      return;
    }
    if (etat.mode === 'givecloud') {
      texte.textContent = etat.dirty ? 'Modifications non enregistrées dans GiveCloud' : 'Enregistré dans GiveCloud';
    } else {
      texte.textContent = etat.dirty ? 'Modifications non enregistrées' : 'Enregistré localement';
    }
  }

  // ── Sélection / navigation ──────────────────────────────────
  function slideParId(id) {
    if (!etat.pres) return null;
    for (var i = 0; i < etat.pres.slides.length; i++) if (etat.pres.slides[i].id === id) return etat.pres.slides[i];
    return null;
  }
  function slideCourante() { return slideParId(etat.slideId) || (etat.pres && etat.pres.slides[0]) || null; }
  function indexSlideCourante() {
    if (!etat.pres) return -1;
    for (var i = 0; i < etat.pres.slides.length; i++) if (etat.pres.slides[i].id === etat.slideId) return i;
    return 0;
  }
  function elementParId(id, slide) {
    slide = slide || slideCourante();
    if (!slide) return null;
    for (var i = 0; i < slide.elements.length; i++) if (slide.elements[i].id === id) return slide.elements[i];
    return null;
  }
  function elementsSelectionnes() {
    var slide = slideCourante();
    if (!slide) return [];
    var out = [];
    etat.selection.forEach(function (id) {
      var e = elementParId(id, slide);
      if (e) out.push(e);
    });
    return out;
  }
  function elementSelectionne() {
    var l = elementsSelectionnes();
    return l.length === 1 ? l[0] : null;
  }
  function selectionner(ids, opts) {
    opts = opts || {};
    var slide = slideCourante();
    if (!slide) { etat.selection = []; return; }
    if (!Array.isArray(ids)) ids = ids ? [ids] : [];
    var vus = {}, out = [];
    ids.forEach(function (id) {
      var e = elementParId(id, slide);
      if (!e) return;
      var membres = e.groupId ? slide.elements.filter(function (x) { return x.groupId === e.groupId; }) : [e];
      membres.forEach(function (m) {
        if (!vus[m.id] && !m.locked) { vus[m.id] = true; out.push(m.id); }
      });
    });
    // Si un élément verrouillé est ciblé, on l'affiche quand même (inspecteur) sans poignées
    if (!out.length && ids.length) {
      ids.forEach(function (id) { var e = elementParId(id, slide); if (e) out.push(e.id); });
    }
    if (!opts.ajouter) etat.selection = out;
    else out.forEach(function (id) { if (etat.selection.indexOf(id) < 0) etat.selection.push(id); });
    if (!opts.garderMontage) {
      if (etat.editing && etat.selection.indexOf(etat.editing.id) < 0) etat.editing = null;
      if (opts.majInspecteur !== false) etat.inspecteurOnglet = null;
    }
    if (VS.rafraichirSelection && !opts.sansRendu) VS.rafraichirSelection();
  }
  function deselectionner(opts) {
    opts = opts || {};
    if (!etat.selection.length && !etat.editing) return;
    etat.selection = [];
    etat.editing = null;
    if (opts.majInspecteur !== false) etat.inspecteurOnglet = null;
    if (VS.rafraichirSelection && !opts.sansRendu) VS.rafraichirSelection();
  }
  function allerDiapo(indexOrId, opts) {
    if (!etat.pres) return;
    opts = opts || {};
    var id = indexOrId;
    if (typeof indexOrId === 'number') {
      var n = etat.pres.slides.length;
      var i = ((indexOrId % n) + n) % n;
      id = etat.pres.slides[i].id;
    }
    if (!slideParId(id)) return;
    if (id === etat.slideId && !opts.force) return;
    etat.slideId = id;
    etat.selection = [];
    etat.editing = null;
    etat.inspecteurOnglet = null;
    if (opts.historique === false) { /* navigation */ }
    if (VS.rendreTout) VS.rendreTout();
  }

  VS.biblio = {
    charger: chargerBiblio, sauver: sauverBiblio, entree: entreeBiblio,
    mettreAJour: mettreAJourBiblio, lireDoc: lireDocLocal, ecrireDoc: ecrireDocLocal,
    supprimerDoc: supprimerDocLocal, dupliquer: dupliquerEntreeBiblio,
    versions: lireVersions, creerVersion: creerVersion, CLE_GC_DRAFT: CLE_GC_DRAFT
  };
  VS.prefs = { charger: chargerPrefs, sauver: sauverPrefs, defaut: prefsDefaut };
  VS.initialiserEtat = initialiserEtat;
  VS.historiquePousser = historiquePousser;
  VS.annuler = annuler;
  VS.retablir = retablir;
  VS.muter = muter;
  VS.marquerModifie = marquerModifie;
  VS.sauvegarderMaintenant = sauvegarderMaintenant;
  VS.majEtatEntete = majEtatEntete;
  VS.programmerAutosave = programmerAutosave;
  VS.slideParId = slideParId;
  VS.slideCourante = slideCourante;
  VS.indexSlideCourante = indexSlideCourante;
  VS.elementParId = elementParId;
  VS.elementsSelectionnes = elementsSelectionnes;
  VS.elementSelectionne = elementSelectionne;
  VS.selectionner = selectionner;
  VS.deselectionner = deselectionner;
  VS.allerDiapo = allerDiapo;
  VS.majBoutonsHistorique = majBoutonsHistorique;
  VS.instantane = instantane;
})();
