// GiveCloud — interactions des pages publiques modifiables
(function () {
  'use strict';

  var racine = document.getElementById('gc-partage') || document.getElementById('gc-envoi');
  if (!racine) return;

  var EXT_TEXTE = {};
  ('txt log md markdown csv tsv json jsonc json5 xml yaml yml ini conf cfg toml env sql graphql gql ' +
   'sh bash zsh bat ps1 py pyw rb php pl lua r go rs java kt kts scala swift c h cpp hpp cc hh cs ' +
   'js mjs cjs jsx ts tsx vue svelte html htm css scss sass less styl srt vtt rst adoc tex bib diff patch ' +
   'dockerfile makefile properties gradle').split(' ').forEach(function (e) { EXT_TEXTE[e] = true; });

  var EXT_MEDIA_IMG = { png: 1, jpg: 1, jpeg: 1, gif: 1, webp: 1, bmp: 1, avif: 1, svg: 1 };
  var EXT_MEDIA_VID = { mp4: 1, m4v: 1, webm: 1, mov: 1, ogv: 1, mkv: 1 };
  var EXT_MEDIA_AUD = { mp3: 1, wav: 1, ogg: 1, oga: 1, flac: 1, m4a: 1, aac: 1, opus: 1 };

  function creer(tag, className, texte) {
    var n = document.createElement(tag);
    if (className) n.className = className;
    if (texte !== undefined && texte !== null) n.textContent = texte;
    return n;
  }
  function extension(nom) {
    var n = String(nom || '').toLowerCase();
    var i = n.lastIndexOf('.');
    return i > 0 ? n.slice(i + 1) : '';
  }
  function estTexte(nom, mime) {
    var t = String(mime || '').toLowerCase();
    if (t.indexOf('text/') === 0) return true;
    if (/^application\/(json|xml|javascript|x-yaml|x-sh|x-httpd-php|x-python)/.test(t)) return true;
    return Boolean(EXT_TEXTE[extension(nom)]);
  }
  function definirStatut(texte) {
    var s = document.getElementById('gc-etat');
    if (s) s.textContent = texte || '';
  }
  function afficherErreur(zone, texte) {
    zone.textContent = '';
    zone.appendChild(creer('p', 'gc-message-chargement', texte || 'Une erreur est survenue.'));
  }

  async function initDossier() {
    var zone = document.getElementById('gc-envoi');
    if (!zone) return;
    var input = document.getElementById('gc-fichiers');
    var bouton = document.getElementById('gc-envoyer');
    var etat = document.getElementById('gc-etat-envoi');
    if (!input || !bouton) return;
    var token = zone.dataset.token || '';
    var chemin = zone.dataset.chemin || '/';
    bouton.addEventListener('click', async function () {
      var fichiers = Array.prototype.slice.call(input.files || []);
      if (!fichiers.length) {
        if (etat) etat.textContent = 'Choisissez au moins un fichier.';
        return;
      }
      bouton.disabled = true;
      var ok = 0;
      var dernierErreur = '';
      for (var i = 0; i < fichiers.length; i++) {
        var f = fichiers[i];
        if (etat) etat.textContent = 'Envoi de « ' + f.name + ' » (' + (i + 1) + '/' + fichiers.length + ')…';
        try {
          var params = new URLSearchParams();
          params.set('chemin', chemin);
          params.set('nom', f.name);
          params.set('type', f.type || '');
          var rep = await fetch('/api/s/' + encodeURIComponent(token) + '/upload?' + params.toString(), {
            method: 'PUT',
            headers: { 'Content-Type': f.type || 'application/octet-stream' },
            body: f
          });
          var data = await rep.json().catch(function () { return {}; });
          if (!rep.ok) throw new Error(data.error || ('Échec de l’envoi (' + rep.status + ').'));
          ok++;
        } catch (err) {
          dernierErreur = err.message || ('Échec de l’envoi de ' + f.name);
        }
      }
      if (ok > 0) {
        if (etat) etat.textContent = ok + '/' + fichiers.length + ' fichier(s) envoyé(s).';
        setTimeout(function () { window.location.reload(); }, 450);
      } else {
        if (etat) etat.textContent = dernierErreur || 'Aucun fichier envoyé.';
        bouton.disabled = false;
      }
    });
  }

  function ajouterBoutonMarianSpace(nom, mime, octets, definirStatut, boutonEnregistrer, enregistrerOctets, lectureSeule) {
    if (!window.GC_Documents || !window.GC_Documents.appMarianSpace) return false;
    var app = window.GC_Documents.appMarianSpace(nom, mime);
    if (!app) return false;
    if (document.getElementById('gc-marian-btn')) return true;
    var libelle = window.GC_Documents.nomMarianSpace(app);
    var boutonM = creer('button', 'gc-bouton', 'Ouvrir dans ' + libelle);
    boutonM.type = 'button';
    boutonM.id = 'gc-marian-btn';
    boutonM.addEventListener('click', function () {
      var options = { lectureSeule: Boolean(lectureSeule) };
      if (typeof enregistrerOctets === 'function') {
        options.onEnregistrer = function (donnees) {
          definirStatut('Enregistrement…');
          return enregistrerOctets(donnees).then(function (reponse) {
            definirStatut('Enregistré depuis ' + libelle + '.');
            return reponse;
          }).catch(function (err) {
            definirStatut((err && err.message) || 'Enregistrement impossible.');
            throw err;
          });
        };
      }
      var session = window.GC_Documents.ouvrirMarianSpace(nom, mime, options);
      if (!session || !session.fenetre) {
        definirStatut('Fenêtre bloquée — autorisez les pop-ups pour ouvrir dans ' + libelle + '.');
        return;
      }
      boutonM.disabled = true;
      definirStatut('Ouverture dans ' + libelle + '…');
      session.envoyer(octets, nom, mime).then(function () {
        definirStatut('Ouvert dans ' + libelle + '.');
      }).catch(function (err) {
        definirStatut((err && err.message) || 'Ouverture dans MarianSpace impossible.');
      }).then(function () {
        boutonM.disabled = false;
      });
    });
    var barre = boutonEnregistrer && boutonEnregistrer.parentNode
      ? boutonEnregistrer.parentNode
      : document.querySelector('.gc-barre');
    if (!barre) return false;
    barre.insertBefore(boutonM, boutonEnregistrer || barre.firstChild);
    return true;
  }

  async function initEditeur() {
    var zone = document.getElementById('gc-editeur');
    var bouton = document.getElementById('gc-enregistrer');
    if (!zone) return;
    var lectureSeule = racine.dataset.mode === 'lecteur';
    var token = racine.dataset.token || '';
    var id = racine.dataset.id || '';
    var nom = racine.dataset.nom || 'fichier';
    var mime = racine.dataset.type || '';
    var urlFichier = '/api/s/' + encodeURIComponent(token) + '/file/' + encodeURIComponent(id);
    var urlContenu = urlFichier + '/content';
    var urlLecture = lectureSeule ? urlFichier : urlContenu;
    var editeur = null;
    var zoneTexte = null;
    var texteInitial = '';
    var enCours = false;

    function majBouton(estModifie) {
      if (!bouton) return;
      bouton.disabled = !estModifie;
      if (estModifie) definirStatut('Modifié — non enregistré.');
      else definirStatut('');
    }

    function enregistrerOctets(octets) {
      return fetch(urlContenu, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: octets
      }).then(function (rep) {
        return rep.json().catch(function () { return {}; }).then(function (data) {
          if (!rep.ok) throw new Error(data.error || 'Enregistrement impossible.');
          return data;
        });
      });
    }

    if (bouton) bouton.addEventListener('click', async function () {
      if (enCours) return;
      enCours = true;
      bouton.disabled = true;
      var donnees = null;
      try {
        if (editeur) {
          definirStatut('Préparation du document…');
          donnees = await editeur.obtenirOctets();
        } else if (zoneTexte) {
          donnees = new TextEncoder().encode(zoneTexte.value);
        } else {
          return;
        }
        definirStatut('Enregistrement…');
        var rep = await fetch(urlContenu, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: donnees
        });
        var data = await rep.json().catch(function () { return {}; });
        if (!rep.ok) throw new Error(data.error || 'Enregistrement impossible.');
        if (editeur) await editeur.marquerEnregistre();
        if (zoneTexte) texteInitial = zoneTexte.value;
        definirStatut('Enregistré.');
        bouton.disabled = true;
      } catch (err) {
        definirStatut(err.message || 'Enregistrement impossible.');
        var encoreModifie = (editeur && editeur.estModifie())
          || (zoneTexte && zoneTexte.value !== texteInitial);
        if (encoreModifie) bouton.disabled = false;
      } finally {
        enCours = false;
        var resteModifie = (editeur && editeur.estModifie())
          || (zoneTexte && zoneTexte.value !== texteInitial);
        if (resteModifie) bouton.disabled = false;
      }
    });

    try {
      var rep = await fetch(urlLecture);
      if (!rep.ok) {
        var errData = await rep.json().catch(function () { return {}; });
        throw new Error(errData.error || 'Lecture impossible.');
      }
      var octets = new Uint8Array(await rep.arrayBuffer());
      var typeDoc = window.GC_Documents ? window.GC_Documents.typeDocument(nom, mime) : null;
      if (typeDoc && window.GC_Documents) {
        ajouterBoutonMarianSpace(
          nom,
          mime,
          octets,
          definirStatut,
          bouton,
          lectureSeule ? null : enregistrerOctets,
          lectureSeule
        );
        var powerpointLectureSeule = typeDoc === 'powerpoint';
        if (powerpointLectureSeule && bouton) bouton.hidden = true;
        if (powerpointLectureSeule && !lectureSeule) {
          var sousTitre = document.querySelector('.gc-sous-titre');
          if (sousTitre) sousTitre.textContent = 'Fichier partagé — lecture seule (aperçu des diapositives)';
        }
        if (powerpointLectureSeule) {
          definirStatut('Lecture seule — aperçu des diapositives.');
        } else if (lectureSeule) {
          definirStatut('Lecture seule — consultation uniquement.');
        }
        var optionsEditeur = {
          conteneur: zone,
          nom: nom,
          mime: mime,
          octets: octets,
          lectureSeule: lectureSeule || powerpointLectureSeule,
          onModification: function (est) {
            if (lectureSeule || powerpointLectureSeule) return;
            if (!enCours) majBouton(est);
          }
        };
        if (!lectureSeule) optionsEditeur.onEnregistrer = enregistrerOctets;
        editeur = window.GC_Documents.creerEditeur(optionsEditeur);
        return;
      }
      if (estTexte(nom, mime)) {
        zone.textContent = '';
        var ta = document.createElement('textarea');
        ta.className = 'gc-texte-editeur';
        ta.spellcheck = false;
        ta.readOnly = lectureSeule;
        var texte = new TextDecoder('utf-8').decode(octets);
        ta.value = texte;
        texteInitial = texte;
        if (lectureSeule) {
          definirStatut('Lecture seule — consultation uniquement.');
        } else {
          ta.addEventListener('input', function () {
            var modifie = ta.value !== texteInitial;
            majBouton(modifie);
          });
        }
        zoneTexte = ta;
        zone.appendChild(ta);
        return;
      }
      var ext = extension(nom);
      var t = String(mime || '').toLowerCase();
      var blobUrl = URL.createObjectURL(new Blob([octets], { type: mime || 'application/octet-stream' }));
      var media = null;
      if (t.indexOf('image/') === 0 || EXT_MEDIA_IMG[ext]) {
        media = document.createElement('img');
        media.className = 'gc-apercu-media';
        media.alt = 'Aperçu de ' + nom;
      } else if (t.indexOf('video/') === 0 || EXT_MEDIA_VID[ext]) {
        media = document.createElement('video');
        media.className = 'gc-apercu-media';
        media.controls = true;
      } else if (t.indexOf('audio/') === 0 || EXT_MEDIA_AUD[ext]) {
        media = document.createElement('audio');
        media.className = 'gc-apercu-audio';
        media.controls = true;
      }
      zone.textContent = '';
      if (media) {
        media.src = blobUrl;
        zone.appendChild(media);
        definirStatut(lectureSeule
          ? 'Lecture seule — aperçu du fichier.'
          : 'Aperçu seul — ce type de fichier ne peut pas être modifié dans le navigateur.');
      } else {
        URL.revokeObjectURL(blobUrl);
        var note = creer('p', 'gc-message-chargement',
          lectureSeule
            ? 'Aperçu indisponible pour ce type de fichier. Utilisez « Télécharger ».'
            : 'Ce type de fichier ne peut pas être modifié dans le navigateur. Utilisez « Télécharger ».');
        zone.appendChild(note);
      }
    } catch (err) {
      afficherErreur(zone, err.message);
    }
  }

  if (racine.dataset.mode === 'dossier' || racine.id === 'gc-envoi') initDossier();
  else if (racine.dataset.mode === 'editeur' || racine.dataset.mode === 'lecteur') initEditeur();
})();
