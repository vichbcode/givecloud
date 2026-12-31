// ════════════════════════════════════════════════════════════════
// VSlide — amorçage, écouteurs UI, handshake GiveCloud, caméra
// ════════════════════════════════════════════════════════════════
(function () {
  'use strict';
  var VS = window.VS;
  var U = VS.util, M = VS.M, P = VS.P;
  var $ = U.$, esc = U.esc;

  var CLE_DERNIER = 'vslide.dernier.v1';
  var DELAI_OUVERTURE_GC = 10000;
  var DELAI_SAUVEGARDE_GC = 60000;
  var attentesSauvegarde = {};
  var fileSauvegarde = Promise.resolve();
  var chargementEnCours = false;
  var ouvertDepuisGC = false;

  function etat() { return VS.etat; }
  function cibleParent() {
    try { if (window.opener && !window.opener.closed) return window.opener; } catch (e) {}
    try { if (window.parent && window.parent !== window) return window.parent; } catch (e2) {}
    return null;
  }
  var origineParent = (function () {
    try { if (document.referrer) return new URL(document.referrer).origin; } catch (e) {}
    return window.location.origin;
  })();
  function envoyerParent(message) {
    var cible = cibleParent();
    if (!cible) return false;
    try { cible.postMessage(message, origineParent); return true; }
    catch (e) {
      try { cible.postMessage(message, '*'); return true; } catch (e2) { return false; }
    }
  }

  // ── Caméra ────────────────────────────────────────────────
  function demarrerCamera() {
    var e = etat();
    if (e.fluxCamera) return Promise.resolve(e.fluxCamera);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      VS.toast('La caméra n’est pas disponible dans ce navigateur.', 'erreur');
      return Promise.resolve(null);
    }
    return navigator.mediaDevices.getUserMedia({ video: true, audio: false }).then(function (flux) {
      e.fluxCamera = flux;
      VS.toast('Caméra activée.', 'succes');
      if (VS.rendreCanvas) VS.rendreCanvas();
      return flux;
    }).catch(function () {
      VS.toast('Accès à la caméra refusé ou indisponible.', 'erreur');
      return null;
    });
  }
  VS.demarrerCamera = demarrerCamera;
  window.VSlideApp = window.VSlideApp || {};
  window.VSlideApp.obtenirFluxCamera = function () { return etat().fluxCamera || null; };
  window.VSlideApp.demarrerCamera = demarrerCamera;
  window.VSlideApp.etat = function () { return etat(); };

  // ── Overlay de chargement ─────────────────────────────────
  var overlay = null;
  function afficherChargement(texte) {
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'vs-chargement';
      overlay.id = 'vs-chargement';
      overlay.innerHTML = '<div class="vs-chargement-boite"><div class="vs-spinner"></div><div class="vs-chargement-texte">Chargement de la présentation…</div></div>';
      document.body.appendChild(overlay);
    }
    var t = overlay.querySelector('.vs-chargement-texte');
    if (t && texte) t.textContent = texte;
    overlay.hidden = false;
  }
  function masquerChargement() {
    if (overlay) overlay.hidden = true;
  }

  // ── Chargement local / GiveCloud ──────────────────────────
  function chargerPresentationLocale() {
    if (chargementEnCours) return;
    chargementEnCours = true;
    var doc = null;
    try {
      var dernierId = U.chargerLS(CLE_DERNIER, null);
      if (dernierId) doc = VS.biblio.lireDoc(dernierId);
      if (!doc) {
        var biblio = VS.etat.biblio || [];
        for (var i = 0; i < biblio.length && !doc; i++) {
          if (biblio[i] && biblio[i].id) doc = VS.biblio.lireDoc(biblio[i].id);
        }
      }
    } catch (e) { doc = null; }
    var nouveau = false;
    if (!doc) {
      doc = M.nouvellePresentation('Présentation sans titre', 'moderne');
      nouveau = true;
    }
    VS.chargerPresentation(doc, { mode: 'local' });
    if (nouveau) {
      try { VS.biblio.ecrireDoc(etat().pres, true); } catch (e) {}
      etat().dirty = false;
      VS.majEtatEntete();
      if (VS.rendreTout) VS.rendreTout();
    }
    chargementEnCours = false;
  }

  function presentationDepuisCharge(d) {
    return new Promise(function (resolve, reject) {
      try {
        var data = d.data;
        var format = String(d.format || '').toLowerCase();
        if (data && typeof data === 'object' && !(data instanceof Uint8Array) && !(data instanceof ArrayBuffer) && Array.isArray(data.slides)) {
          resolve(M.normaliserPresentation(data));
          return;
        }
        if (Array.isArray(data)) {
          var octetsTab = new Uint8Array(data);
          P.importerPptx(octetsTab, d.name || 'presentation.pptx').then(resolve, reject);
          return;
        }
        if (data instanceof Uint8Array) {
          P.importerPptx(data, d.name || 'presentation.pptx').then(resolve, reject);
          return;
        }
        if (data instanceof ArrayBuffer) {
          P.importerPptx(new Uint8Array(data), d.name || 'presentation.pptx').then(resolve, reject);
          return;
        }
        if (typeof data === 'string') {
          var texte = data;
          var debut = texte.slice(0, 64);
          if (format === 'json' || format === 'vslide' || format === 'vslide.json' || /^\s*\{/.test(texte)) {
            var essaiJson = texte;
            if (/^\s*data:/i.test(texte)) {
              var bin = U.base64VersOctets(texte);
              var sjson = '';
              for (var i = 0; i < bin.length; i++) sjson += String.fromCharCode(bin[i]);
              try { sjson = decodeURIComponent(escape(sjson)); } catch (e) { sjson = atob(String(texte).split(',')[1] || ''); }
              essaiJson = sjson;
            }
            var obj = JSON.parse(essaiJson);
            if (!obj || !Array.isArray(obj.slides)) throw new Error('Fichier VSlide invalide.');
            resolve(M.normaliserPresentation(obj));
            return;
          }
          if (format === 'pptx' || format === 'pptm' || format === 'pptx-base64' || /^[A-Za-z0-9+/=\s]+$/.test(texte.slice(0, 200)) || /^data:/.test(debut)) {
            var octets = U.base64VersOctets(texte);
            P.importerPptx(octets, d.name || 'presentation.pptx').then(resolve, reject);
            return;
          }
          try {
            var obj2 = JSON.parse(texte);
            if (obj2 && Array.isArray(obj2.slides)) { resolve(M.normaliserPresentation(obj2)); return; }
          } catch (e2) {}
          var octets2 = U.base64VersOctets(texte);
          P.importerPptx(octets2, d.name || 'presentation.pptx').then(resolve, reject);
          return;
        }
        reject(new Error('Données de présentation absentes ou invalides.'));
      } catch (err) { reject(err); }
    });
  }

  function chargerDepuisGiveCloud(d) {
    afficherChargement('Ouverture de la présentation PowerPoint…');
    return presentationDepuisCharge(d).then(function (pres) {
      if (!pres || !pres.slides || !pres.slides.length) throw new Error('Le fichier ne contient aucune diapositive.');
      if (d.title) pres.title = String(d.title);
      else if (d.name && (!pres.title || pres.title === 'Présentation sans titre')) {
        pres.title = String(d.name).replace(/\.(pptx?m?|odp|json|vslide)$/i, '');
      }
      var gc = { id: d.id || d.fileId || '', name: d.name || d.title || '', fileId: d.fileId || d.id || '', pendingSaves: {} };
      ouvertDepuisGC = true;
      chargementEnCours = true;
      VS.chargerPresentation(pres, {
        mode: 'givecloud',
        readOnly: Boolean(d.readOnly),
        gc: gc,
        fileName: d.name || d.title || '',
        title: pres.title,
        messageLecture: d.readOnly ? 'Lecture seule — ce fichier ne peut pas être modifié. Vous pouvez le présenter, l’imprimer et l’exporter.' : ''
      });
      chargementEnCours = false;
      masquerChargement();
      envoyerParent({ type: 'vslide:presentation-loaded', app: 'vslide', ok: true, slides: pres.slides.length, id: gc.id });
      if (d.readOnly) VS.toast('Présentation ouverte en lecture seule.');
      else VS.toast('Présentation ouverte depuis GiveCloud.');
    }).catch(function (err) {
      chargementEnCours = false;
      masquerChargement();
      VS.toast('Ouverture impossible : ' + (err && err.message ? err.message : 'erreur inconnue'), 'erreur');
      envoyerParent({ type: 'vslide:presentation-loaded', app: 'vslide', ok: false, error: (err && err.message) || 'Ouverture impossible.' });
      if (!etat().pres) chargerPresentationLocale();
    });
  }

  // ── Sauvegarde GiveCloud ──────────────────────────────────
  function enregistrerBrouillonGC(cle, pres) {
    try {
      var zone = VS.biblio && VS.biblio.CLE_GC_DRAFT ? VS.biblio.CLE_GC_DRAFT : 'vslide.brouillon.gc.v1.';
      U.ecrireLS(zone + (cle || 'inconnu'), { date: new Date().toISOString(), title: pres && pres.title || '', pres: pres });
    } catch (e) {}
  }

  function executerSauvegardeGC(opts) {
    opts = opts || {};
    var e = etat(), pres = e.pres;
    if (!pres) return Promise.resolve(false);
    if (e.readOnly) { VS.toast('Lecture seule : enregistrement désactivé.'); return Promise.resolve(false); }
    var cible = cibleParent();
    if (!cible) {
      VS.toast('GiveCloud n’est pas connecté : impossible d’enregistrer le fichier.', 'erreur');
      return Promise.resolve(false);
    }
    var id = e.gc.id || e.gc.fileId || pres.id;
    var requestId = M.uid('save');
    var texteEtat = $('vs-etat-texte');
    if (texteEtat) texteEtat.textContent = 'Enregistrement dans GiveCloud…';
    if (!opts.silencieux) VS.toast('Enregistrement dans GiveCloud…');
    return Promise.resolve().then(function () {
      if (!P || !P.exporterPptx) throw new Error('Export PowerPoint indisponible.');
      return P.exporterPptx(pres);
    }).then(function (octets) {
      var base64 = U.octetsVersBase64(octets);
      return new Promise(function (resolve, reject) {
        var minuteur = setTimeout(function () {
          delete attentesSauvegarde[id];
          delete attentesSauvegarde[requestId];
          reject(new Error('GiveCloud n’a pas confirmé l’enregistrement (délai dépassé).'));
        }, DELAI_SAUVEGARDE_GC);
        var entree = {
          resolve: function (v) {
            clearTimeout(minuteur);
            delete attentesSauvegarde[id];
            delete attentesSauvegarde[requestId];
            resolve(v);
          },
          reject: function (err) {
            clearTimeout(minuteur);
            delete attentesSauvegarde[id];
            delete attentesSauvegarde[requestId];
            reject(err);
          }
        };
        attentesSauvegarde[id] = entree;
        attentesSauvegarde[requestId] = entree;
        var titre = String(pres.title || '').trim();
        var ext = '.pptx';
        if (e.gc.name) {
          var mExt = String(e.gc.name).match(/\.[a-z0-9]+$/i);
          if (mExt) ext = mExt[0];
        }
        var baseNom = titre.replace(/\.(pptx?m?|odp|ppsx?m?|json|vslide)$/i, '').trim() || 'presentation';
        var message = {
          type: 'givecloud:save-presentation',
          app: 'vslide',
          id: id,
          requestId: requestId,
          format: 'pptx',
          data: base64,
          title: titre,
          name: baseNom + ext,
          taille: octets.length
        };
        var ok = envoyerParent(message);
        if (!ok) entree.reject(new Error('Impossible de contacter GiveCloud.'));
      });
    }).then(function (reponse) {
      e.dirty = false;
      e.lastSaveError = '';
      if (reponse && reponse.fichier && reponse.fichier.nom) e.gc.name = reponse.fichier.nom;
      VS.majEtatEntete();
      if (VS.rendreCanvas) VS.rendreCanvas();
      if (!opts.silencieux) VS.toast('Présentation enregistrée dans GiveCloud.', 'succes');
      return reponse && reponse.ok !== undefined ? reponse : true;
    }).catch(function (err) {
      var message = (err && err.message) || 'Enregistrement dans GiveCloud impossible.';
      e.lastSaveError = message;
      enregistrerBrouillonGC(id, pres);
      if (texteEtat) texteEtat.textContent = 'Échec de l’enregistrement — brouillon conservé localement';
      VS.toast(message + ' Un brouillon a été conservé dans ce navigateur.', 'erreur');
      throw err;
    });
  }

  VS.gcSauvegarder = function (opts) {
    opts = opts || {};
    var tache = fileSauvegarde.then(function () { return executerSauvegardeGC(opts); });
    fileSauvegarde = tache.catch(function () {});
    return tache;
  };

  // ── Messages GiveCloud ────────────────────────────────────
  function surMessageGiveCloud(ev) {
    var cible = cibleParent();
    if (!cible) return;
    if (ev.source !== cible) return;
    if (origineParent && ev.origin && ev.origin !== 'null' && ev.origin !== origineParent) return;
    var d = ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.app && d.app !== 'vslide' && d.app !== 'marian-space') return;
    if (d.type === 'givecloud:open-presentation') {
      if (d.app && d.app !== 'vslide') return;
      clearTimeout(minuteurAttenteGC);
      chargerDepuisGiveCloud(d);
      return;
    }
    if (d.type === 'givecloud:save-result') {
      if (d.app && d.app !== 'vslide') return;
      var cle = d.requestId || d.id || '';
      var entree = (d.requestId && attentesSauvegarde[d.requestId]) || (d.id && attentesSauvegarde[d.id]) || (cle && attentesSauvegarde[cle]);
      if (!entree) {
        // Si un seul enregistrement est en attente et que l'identifiant diffère
        var cles = Object.keys(attentesSauvegarde);
        if (cles.length) entree = attentesSauvegarde[cles[0]];
      }
      if (!entree) return;
      if (d.ok === false || d.ok === 'false') entree.reject(new Error(d.error || 'GiveCloud a refusé l’enregistrement.'));
      else entree.resolve(d);
    }
  }
  window.addEventListener('message', surMessageGiveCloud);

  // ── Chargement initial ────────────────────────────────────
  var minuteurAttenteGC = null;
  function demarrer() {
    VS.prefs.charger();
    VS.biblio.charger();
    VS.installerEvenementsInspecteur();
    VS.initialiserInteractionsCanvas();

    var aUnParent = Boolean(cibleParent());
    if (aUnParent) {
      chiffrerDemarrage();
    } else {
      chargerPresentationLocale();
    }

    // Signale à GiveCloud que VSlide est prêt
    envoyerParent({ type: 'vslide:ready', app: 'vslide' });
  }

  function chiffrerDemarrage() {
    afficherChargement('Connexion à GiveCloud…');
    minuteurAttenteGC = setTimeout(function () {
      if (!ouvertDepuisGC) {
        masquerChargement();
        chargerPresentationLocale();
      }
    }, DELAI_OUVERTURE_GC);
  }

  // ── Écouteurs d'interface ─────────────────────────────────
  function brancherInterface() {
    var barre = $('vs-barre-outils');
    if (barre) {
      barre.addEventListener('click', VS.gererClicBarreOutils);
      barre.addEventListener('change', VS.gererChangeBarreOutils);
    }

    var champTitre = $('vs-titre');
    if (champTitre) {
      champTitre.addEventListener('input', function () {
        var e = etat();
        if (!e.pres || e.readOnly) return;
        e.pres.title = champTitre.value;
        VS.marquerModifie();
        document.title = (e.pres.title || 'Présentation') + ' — VSlide';
      });
      champTitre.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); champTitre.blur(); }
      });
      champTitre.addEventListener('blur', function () {
        var e = etat();
        if (!e.pres || e.readOnly) return;
        if (!champTitre.value.trim()) {
          champTitre.value = 'Présentation sans titre';
          e.pres.title = champTitre.value;
          VS.marquerModifie();
        }
      });
    }

    var notes = $('vs-notes-champ');
    if (notes) {
      notes.addEventListener('input', function () {
        var e = etat();
        if (!e.pres || e.readOnly) return;
        var s = VS.slideCourante();
        if (!s) return;
        var val = notes.value;
        if (s.notes === val) return;
        VS.muter(function () { s.notes = val; }, { cle: 'notes' });
      });
    }

    var btnEnregistrer = $('vs-btn-enregistrer');
    if (btnEnregistrer) btnEnregistrer.addEventListener('click', function () { VS.commande('enregistrer'); });

    var btnPresenter = $('vs-btn-presenter');
    if (btnPresenter) {
      btnPresenter.addEventListener('click', function (ev) {
        ev.stopPropagation();
        VS.ouvrirMenu(btnPresenter, [
          { label: 'Lancer la présentation depuis le début', icone: 'play', raccourci: 'F5', action: function () { VS.commande('presenter', 'debut'); } },
          { label: 'Présenter depuis la diapositive actuelle', icone: 'present', raccourci: 'Ctrl+F5', action: function () { VS.commande('presenter', 'courante'); } },
          { label: 'Mode présentateur', icone: 'present', action: function () { VS.commande('presenter', 'presentateur'); } },
          '-',
          { label: 'Imprimer avec notes…', icone: 'print', action: function () { VS.commande('imprimer'); } }
        ], { enDessous: true, focus: true });
      });
    }

    var btnExporter = $('vs-btn-partager');
    if (btnExporter) {
      btnExporter.addEventListener('click', function (ev) {
        ev.stopPropagation();
        VS.commande('menuExporter', btnExporter);
      });
    }

    var avatar = $('vs-avatar');
    if (avatar) {
      avatar.addEventListener('click', function (ev) {
        ev.stopPropagation();
        VS.ouvrirMenu(avatar, [
          { label: 'Préférences…', icone: 'settings', action: function () { VS.commande('preferences'); } },
          { label: 'Raccourcis clavier', icone: 'help', action: function () { VS.commande('raccourcis'); } },
          { label: 'Guide d’utilisation', icone: 'help', action: function () { VS.commande('guide'); } },
          '-',
          { label: 'À propos de VSlide', action: function () { VS.commande('aPropos'); } }
        ], { aDroite: true });
      });
    }

    function lier(id, fn) {
      var el = $(id);
      if (el) el.addEventListener('click', fn);
    }
    lier('vs-filmstrip-fermer', function () { VS.commande('basculerFilmstrip'); });
    lier('vs-filmstrip-ouvrir', function () { VS.commande('basculerFilmstrip'); });
    lier('vs-inspecteur-fermer', function () { VS.commande('basculerInspecteur'); });
    lier('vs-inspecteur-ouvrir', function () { VS.commande('basculerInspecteur'); });
    lier('vs-zoom-moins', function () { VS.commande('zoomPas', -1); });
    lier('vs-zoom-plus', function () { VS.commande('zoomPas', 1); });

    // Inputs fichiers cachés (compatibilité)
    var inpImage = $('vs-fichier-image');
    if (inpImage) inpImage.addEventListener('change', function () {
      var f = inpImage.files && inpImage.files[0];
      inpImage.value = '';
      if (f) VS.commande('insererFichierImage', f);
    });
    var inpImport = $('vs-fichier-import');
    if (inpImport) inpImport.addEventListener('change', function () {
      var f = inpImport.files && inpImport.files[0];
      inpImport.value = '';
      if (f) VS.commande('importerFichier', f);
    });
    var inpMedia = $('vs-fichier-media');
    if (inpMedia) inpMedia.addEventListener('change', function () {
      var f = inpMedia.files && inpMedia.files[0];
      inpMedia.value = '';
      if (f) VS.commande('insererFichierMedia', { fichier: f, type: /^video\//.test(f.type || '') ? 'video' : 'audio' });
    });

    // Peinture : appliquer la mise en forme en cliquant directement un élément
    var hote = $('vs-diapositive-active');
    if (hote) {
      hote.addEventListener('click', function (ev) {
        if (!etat().peinture || etat().readOnly) return;
        if (ev.target.closest && ev.target.closest('.el')) {
          VS.commande('peindre');
        }
      });
    }

    // Annulation de la peinture avec Échap
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      if (document.querySelector('.vs-presentateur')) return;
      if (!etat().peinture) return;
      etat().peinture = null;
      var b = document.querySelector('#vs-barre-outils [data-action="peindre"]');
      if (b) b.classList.remove('actif');
      VS.toast('Reproduction de mise en forme annulée.');
    }, true);

    // Redimensionnement de la fenêtre
    var timerRedim = null;
    window.addEventListener('resize', function () {
      clearTimeout(timerRedim);
      timerRedim = setTimeout(function () {
        if (!etat().pres || document.querySelector('.vs-presentateur')) return;
        if (VS.rendreCanvas) VS.rendreCanvas();
      }, 80);
    });

    // Sauvegarde locale avant fermeture
    window.addEventListener('beforeunload', function () {
      var e = etat();
      if (e.pres && e.mode === 'local' && e.dirty && !e.readOnly) {
        try { VS.biblio.ecrireDoc(e.pres, true); } catch (err) {}
      }
    });
  }

  // ── Démarrage ─────────────────────────────────────────────
  function init() {
    try {
      brancherInterface();
      demarrer();
    } catch (err) {
      if (window.console && console.error) console.error('VSlide : erreur au démarrage', err);
      try { VS.toast('Erreur au démarrage de VSlide : ' + (err && err.message ? err.message : err), 'erreur'); } catch (e) {}
      masquerChargement();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
