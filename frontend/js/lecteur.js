// ═══════════════════════════════════════════════════════════════
// GiveCloud — lecteur multimédia « type VLC »
//   • lecture native d'abord ; si le navigateur ne décode pas le format
//     (MKV, HEVC, AC3…), préparation serveur avec ffmpeg + cache ;
//   • pistes audio et sous-titres intégrés (texte) sélectionnables ;
//   • ajout de sous-titres externes .srt/.vtt/.ass et de pistes audio externes ;
//   • fenêtre pistes/sous-titres, plein écran avec barre escamotable (E/R) ;
//   • adapté tactile / téléphone (toucher l'écran, glisser la barre).
// Règle d'or : AUCUNE donnée utilisateur en innerHTML.
// ═══════════════════════════════════════════════════════════════
(function () {
  'use strict';

  function el(tag, classe, texte) {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texte !== undefined) e.textContent = texte;
    return e;
  }
  function vider(e) { while (e.firstChild) e.removeChild(e.firstChild); }
  function formaterTemps(s) {
    if (!isFinite(s) || s < 0) s = 0;
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    const h = Math.floor(m / 60);
    const mm = h > 0 ? String(m % 60).padStart(2, '0') : String(m);
    return (h > 0 ? h + ':' : '') + mm + ':' + String(sec).padStart(2, '0');
  }

  // ── Sous-titres : analyse .srt / .vtt / .ass (best effort) ──
  function analyserTimestamp(s) {
    const m = String(s).trim().match(/(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/);
    if (!m) return NaN;
    const h = m[1] ? parseInt(m[1], 10) : 0;
    return h * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10) +
      parseInt(String(m[4]).padEnd(3, '0'), 10) / 1000;
  }

  function analyserSousTitres(texte) {
    const t = String(texte).replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
    const cues = [];
    if (/^\s*\[Script Info\]/im.test(t) || /^\s*Dialogue:/im.test(t)) {
      t.split('\n').forEach(function (ligne) {
        const m = ligne.match(/^\s*Dialogue:[^,]*,\s*([^,]+),\s*([^,]+),([^,]*),([^,]*),([^,]*),([^,]*),([^,]*),(.*)$/);
        if (!m) return;
        const debut = analyserTimestamp(m[1]);
        const fin = analyserTimestamp(m[2]);
        if (isNaN(debut) || isNaN(fin)) return;
        const txt = m[8].replace(/\\N/gi, '\n').replace(/\{[^}]*\}/g, '');
        cues.push({ debut: debut, fin: fin, texte: txt });
      });
      cues.sort(function (a, b) { return a.debut - b.debut; });
      return cues;
    }
    t.split(/\n{2,}/).forEach(function (bloc) {
      const lignes = bloc.split('\n').filter(function (l) { return l.trim() !== ''; });
      if (!lignes.length) return;
      let i = /^\d+$/.test(lignes[0].trim()) ? 1 : 0;
      if (lignes[i] && /^WEBVTT/i.test(lignes[i].trim())) return;
      const ligneTemps = lignes[i];
      if (!ligneTemps || ligneTemps.indexOf('-->') === -1) return;
      const parts = ligneTemps.split('-->');
      const debut = analyserTimestamp(parts[0]);
      const fin = analyserTimestamp(parts[1]);
      if (isNaN(debut) || isNaN(fin)) return;
      cues.push({ debut: debut, fin: fin, texte: lignes.slice(i + 1).join('\n') });
    });
    cues.sort(function (a, b) { return a.debut - b.debut; });
    return cues;
  }

  function afficherSousTitre(cible, texte) {
    vider(cible);
    String(texte).split('\n').forEach(function (l, idx) {
      const propre = l.replace(/<[^>]*>/g, '').replace(/\{[^}]*\}/g, '');
      if (idx > 0) cible.appendChild(document.createElement('br'));
      cible.appendChild(document.createTextNode(propre));
    });
  }

  function langueLisible(piste) {
    const lang = String(piste && piste.lang || '').trim();
    const titre = String(piste && piste.titre || '').trim();
    if (titre && lang) return titre + ' (' + lang + ')';
    if (titre) return titre;
    if (lang) return lang;
    return 'Piste ' + (Number(piste && piste.index) + 1);
  }

  // ═════════ Création d'un lecteur ═════════
  // options : { mediaUrl, streamUrl, prepareUrl, statusUrl, subtitleUrl }
  let compteurLecteur = 0;
  function creer(type, url, nom, options) {
    options = options || {};
    const estVideo = type === 'video';
    const utiliserPlyr = estVideo && typeof window.Plyr === 'function';
    const racine = el('div', 'gc-lecteur ' + (estVideo ? 'gc-lecteur-video' : 'gc-lecteur-audio'));
    racine.id = 'gc-lecteur-' + (++compteurLecteur);
    racine.tabIndex = 0;
    if (utiliserPlyr) racine.classList.add('gc-plyr');

    const media = document.createElement(estVideo ? 'video' : 'audio');
    media.className = 'gc-media';
    media.setAttribute('playsinline', '');
    media.preload = 'metadata';
    media.src = url;

    if (!estVideo) {
      const visuel = el('div', 'gc-audio-visuel');
      visuel.appendChild(el('span', 'gc-audio-ico', '🎵'));
      visuel.appendChild(el('span', 'gc-audio-nom', nom || ''));
      racine.appendChild(visuel);
    }
    racine.appendChild(media);

    const calque = el('div', 'gc-sous-titres');
    calque.setAttribute('aria-live', 'off');
    racine.appendChild(calque);

    const etat = el('div', 'gc-etat');
    etat.hidden = true;
    racine.appendChild(etat);

    const barre = el('div', 'gc-barre');
    racine.appendChild(barre);

    const poignee = el('div', 'gc-barre-poignee');
    poignee.setAttribute('aria-hidden', 'true');
    poignee.title = 'Glisser vers le bas ou toucher pour masquer la barre';
    barre.appendChild(poignee);

    const aideMasquee = el('div', 'gc-aide-masquee');
    aideMasquee.hidden = true;
    aideMasquee.setAttribute('aria-live', 'polite');
    racine.appendChild(aideMasquee);

    function bouton(sym, titre) {
      const b = el('button', 'gc-btn', sym);
      b.type = 'button';
      b.title = titre;
      b.setAttribute('aria-label', titre);
      return b;
    }

    const btnPlay = bouton('▶', 'Lecture / pause');
    const temps = el('span', 'gc-temps', '0:00 / 0:00');

    const seek = el('input', 'gc-seek');
    seek.type = 'range';
    seek.min = '0';
    seek.max = '1000';
    seek.value = '0';
    seek.step = '1';
    seek.setAttribute('aria-label', 'Position de lecture');
    seek.disabled = true;

    const volume = el('input', 'gc-volume-range');
    volume.type = 'range';
    volume.min = '0';
    volume.max = '1';
    volume.step = '0.02';
    volume.value = '1';
    volume.setAttribute('aria-label', 'Volume');

    const btnVolume = bouton('🔊', 'Couper / réactiver le son');

    const vitesse = el('select', 'gc-vitesse');
    vitesse.setAttribute('aria-label', 'Vitesse de lecture');
    [['0.25', '0.25×'], ['0.5', '0.5×'], ['0.75', '0.75×'], ['1', '1×'],
     ['1.25', '1.25×'], ['1.5', '1.5×'], ['1.75', '1.75×'], ['2', '2×']].forEach(function (v) {
      const o = el('option', null, v[1]);
      o.value = v[0];
      if (v[0] === '1') o.selected = true;
      vitesse.appendChild(o);
    });

    const btnSt = bouton('CC', 'Pistes audio et sous-titres');

    let btnPip = null;
    if (estVideo && document.pictureInPictureEnabled) {
      btnPip = bouton('⧉', 'Image dans l’image');
    }
    const btnFull = estVideo ? bouton('⛶', 'Plein écran (F)') : null;
    const btnMasquer = estVideo ? bouton('▾', 'Masquer la barre (E)') : null;
    if (btnMasquer) btnMasquer.setAttribute('aria-keyshortcuts', 'E');
    let btnPanneauFlottant = null;
    if (utiliserPlyr) {
      btnPanneauFlottant = bouton('CC', 'Pistes audio et sous-titres');
      btnPanneauFlottant.classList.add('gc-btn-panneau');
      racine.appendChild(btnPanneauFlottant);
    }

    barre.appendChild(btnPlay);
    barre.appendChild(temps);
    barre.appendChild(seek);
    barre.appendChild(btnVolume);
    barre.appendChild(volume);
    barre.appendChild(vitesse);
    barre.appendChild(btnSt);
    if (btnPip) barre.appendChild(btnPip);
    if (btnMasquer) barre.appendChild(btnMasquer);
    if (btnFull) barre.appendChild(btnFull);

    const aide = el('div', 'gc-aide');
    aide.appendChild(el('span', 'gc-aide-pc', 'E : masquer la barre · R : afficher · Échap : quitter le plein écran'));
    aide.appendChild(el('span', 'gc-aide-mobile', 'Touchez l’écran pour afficher · touchez la barre pour la ranger'));
    barre.appendChild(aide);

    // ── Fenêtre pistes + sous-titres ──
    const fondPanneau = el('div', 'gc-panneau-fond');
    fondPanneau.hidden = true;
    const panneau = el('div', 'gc-panneau');
    panneau.hidden = true;
    panneau.setAttribute('role', 'dialog');
    panneau.setAttribute('aria-modal', 'true');
    panneau.setAttribute('aria-label', 'Pistes audio et sous-titres');
    const titrePanneau = el('div', 'gc-panneau-titre', 'Pistes et sous-titres');
    const sectionAudio = el('div', 'gc-panneau-section');
    const titreAudio = el('div', 'gc-panneau-sous-titre', 'Audio');
    const listeAudio = el('div', 'gc-pistes');
    sectionAudio.appendChild(titreAudio);
    sectionAudio.appendChild(listeAudio);

    const inputAudio = document.createElement('input');
    inputAudio.type = 'file';
    inputAudio.id = 'gc-audio-externe';
    inputAudio.accept = 'audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac,.ac3,.eac3,.dts,.mka';
    inputAudio.className = 'sr-only';
    const btnAudioFichier = el('button', 'btn btn-bleu btn-petit', 'Ajouter une piste audio');
    btnAudioFichier.type = 'button';
    const infoAudio = el('span', 'gc-st-info', 'Pistes intégrées détectées automatiquement.');
    const ligneAudio = el('div', 'gc-panneau-ligne');
    ligneAudio.appendChild(btnAudioFichier);
    ligneAudio.appendChild(infoAudio);
    sectionAudio.appendChild(ligneAudio);
    sectionAudio.appendChild(inputAudio);
    if (!estVideo) {
      ligneAudio.hidden = true;
      inputAudio.hidden = true;
    }

    const sectionSt = el('div', 'gc-panneau-section');
    const titreSt = el('div', 'gc-panneau-sous-titre', 'Sous-titres');
    const listeSt = el('div', 'gc-pistes');
    sectionSt.appendChild(titreSt);
    sectionSt.appendChild(listeSt);

    const inputSt = document.createElement('input');
    inputSt.type = 'file';
    inputSt.accept = '.srt,.vtt,.ass,.ssa,.sub,text/vtt';
    inputSt.className = 'sr-only';
    const btnStFichier = el('button', 'btn btn-bleu btn-petit', 'Ajouter un sous-titre');
    btnStFichier.type = 'button';
    const infoSt = el('span', 'gc-st-info', 'Aucun sous-titre chargé.');
    const ligneFichier = el('div', 'gc-panneau-ligne');
    ligneFichier.appendChild(btnStFichier);
    ligneFichier.appendChild(infoSt);

    const offsetWrap = el('div', 'gc-panneau-ligne');
    const offsetLabel = el('span', 'gc-st-info', 'Décalage :');
    const offsetMoins = el('button', 'gc-btn', '−');
    offsetMoins.type = 'button';
    offsetMoins.title = 'Avancer les sous-titres de 0,5 s';
    const offsetValeur = el('span', 'gc-st-info', '0,0 s');
    const offsetPlus = el('button', 'gc-btn', '+');
    offsetPlus.type = 'button';
    offsetPlus.title = 'Retarder les sous-titres de 0,5 s';
    offsetWrap.appendChild(offsetLabel);
    offsetWrap.appendChild(offsetMoins);
    offsetWrap.appendChild(offsetValeur);
    offsetWrap.appendChild(offsetPlus);

    const entetePanneau = el('div', 'gc-panneau-entete');
    const btnFermerPanneau = el('button', 'gc-btn gc-panneau-fermer', '✕');
    btnFermerPanneau.type = 'button';
    btnFermerPanneau.title = 'Fermer les pistes';
    btnFermerPanneau.setAttribute('aria-label', 'Fermer les pistes');
    btnFermerPanneau.addEventListener('click', function () {
      fermerPanneau();
    });
    entetePanneau.appendChild(titrePanneau);
    entetePanneau.appendChild(btnFermerPanneau);
    panneau.appendChild(entetePanneau);
    panneau.appendChild(sectionAudio);
    panneau.appendChild(sectionSt);
    panneau.appendChild(ligneFichier);
    panneau.appendChild(inputSt);
    panneau.appendChild(offsetWrap);
    racine.appendChild(fondPanneau);
    racine.appendChild(panneau);

    function panneauEstOuvert() {
      return !panneau.hidden;
    }
    function ouvrirPanneau() {
      panneau.hidden = false;
      fondPanneau.hidden = false;
      montrerControles();
    }
    function fermerPanneau() {
      panneau.hidden = true;
      fondPanneau.hidden = true;
      montrerControles();
    }

    // ── État ──
    const st = {
      cues: [],
      actif: false,
      offset: 0,
      nom: null,
      audioTracks: [],
      audioExternes: [],
      audioExterneIndex: null,
      sousTitres: [],
      audioIndex: null,
      sousTitreIndex: null,
      duree: 0,
      srcServeur: false,
      preparation: false,
      autoPrepare: false,
      detruit: false
    };
    let audioExt = null;
    let plyr = null;

    function majBoutonPlay() {
      btnPlay.textContent = media.paused ? '▶' : '❚❚';
    }

    function majTemps() {
      temps.textContent = formaterTemps(media.currentTime) + ' / ' + formaterTemps(media.duration);
      if (isFinite(media.duration) && media.duration > 0) {
        seek.disabled = false;
        seek.value = String(Math.round((media.currentTime / media.duration) * 1000));
      }
    }

    function majSousTitreAffiche() {
      if (!st.actif || !st.cues.length) { vider(calque); return; }
      const t = media.currentTime - st.offset;
      let cue = null;
      for (let i = 0; i < st.cues.length; i++) {
        const c = st.cues[i];
        if (c.debut > t) break;
        if (t >= c.debut && t <= c.fin) { cue = c; break; }
      }
      if (cue) afficherSousTitre(calque, cue.texte);
      else vider(calque);
    }

    function majInfoSt() {
      if (st.cues.length) {
        infoSt.textContent = (st.nom || 'Sous-titres') + ' — ' + st.cues.length + ' réplique(s)';
      } else {
        infoSt.textContent = 'Aucun sous-titre chargé.';
      }
    }

    function majOffset() {
      offsetValeur.textContent = (st.offset > 0 ? '+' : '') + st.offset.toFixed(1).replace('.', ',') + ' s';
      majSousTitreAffiche();
    }

    // ── Panneau : construction / sélection ──
    function boutonPiste(texte, actif, action, desactive) {
      const b = el('button', 'gc-piste' + (actif ? ' actif' : ''), texte);
      b.type = 'button';
      b.setAttribute('aria-pressed', actif ? 'true' : 'false');
      if (desactive) b.disabled = true;
      else b.addEventListener('click', action);
      return b;
    }

    function construirePistes() {
      vider(listeAudio);
      vider(listeSt);
      if (!st.audioTracks.length && !st.audioExternes.length) {
        listeAudio.appendChild(el('span', 'gc-st-info', 'Aucune piste audio détectée.'));
      } else {
        st.audioTracks.forEach(function (p) {
          listeAudio.appendChild(boutonPiste(
            langueLisible(p) + ' · ' + p.codec + (p.canaux ? ' · ' + p.canaux + ' canaux' : ''),
            st.audioExterneIndex == null && p.index === st.audioIndex,
            function () { choisirAudio(p.index); }
          ));
        });
        st.audioExternes.forEach(function (p, i) {
          listeAudio.appendChild(boutonPiste(
            p.nom + ' (externe)',
            st.audioExterneIndex === i,
            function () { choisirAudioExterne(i); }
          ));
        });
      }
      if (st.audioExterneIndex != null && st.audioExternes[st.audioExterneIndex]) {
        infoAudio.textContent = 'Piste externe : ' + st.audioExternes[st.audioExterneIndex].nom;
      } else if (st.audioTracks.length) {
        infoAudio.textContent = 'Pistes intégrées détectées automatiquement.';
      } else {
        infoAudio.textContent = 'Aucune piste intégrée — ajoute un fichier audio.';
      }
      listeSt.appendChild(boutonPiste(
        'Désactivé',
        st.sousTitreIndex == null,
        function () { choisirSousTitre(null); }
      ));
      if (!st.sousTitres.length) {
        listeSt.appendChild(el('span', 'gc-st-info', 'Aucune piste intégrée.'));
      } else {
        st.sousTitres.forEach(function (p) {
          const texte = langueLisible(p) + ' · ' + p.codec
            + (p.image ? ' (image, non supporté)' : '');
          listeSt.appendChild(boutonPiste(
            texte,
            p.index === st.sousTitreIndex,
            function () { choisirSousTitre(p.index); },
            p.image
          ));
        });
      }
    }

    function majPistes() {
      construirePistes();
    }

    function majIconeVolume() {
      if (st.audioExterneIndex != null && audioExt) {
        btnVolume.textContent = audioExt.muted || audioExt.volume === 0 ? '🔇' : '🔊';
      } else {
        btnVolume.textContent = media.muted || media.volume === 0 ? '🔇' : '🔊';
      }
    }

    function syncAudioExterne(force) {
      if (st.audioExterneIndex == null || !audioExt) return;
      if (media.paused) {
        if (!audioExt.paused) audioExt.pause();
        return;
      }
      const cible = Number(media.currentTime) || 0;
      if (force || Math.abs((audioExt.currentTime || 0) - cible) > 0.35) {
        try { audioExt.currentTime = cible; } catch { /* piste plus courte */ }
      }
      audioExt.playbackRate = media.playbackRate || 1;
      audioExt.volume = media.volume;
      if (audioExt.paused) {
        const lecture = audioExt.play();
        if (lecture && lecture.catch) lecture.catch(function () {});
      }
    }

    function desactiverAudioExterne() {
      if (audioExt) {
        try { audioExt.pause(); } catch { /* ignore */ }
        audioExt.removeAttribute('src');
        try { audioExt.load(); } catch { /* ignore */ }
      }
      st.audioExterneIndex = null;
      racine.classList.remove('gc-audio-externe-actif');
      media.muted = false;
      majIconeVolume();
    }

    function choisirAudioExterne(index) {
      const piste = st.audioExternes[index];
      if (!piste) return;
      if (!audioExt) {
        audioExt = document.createElement('audio');
        audioExt.preload = 'auto';
        audioExt.style.display = 'none';
        racine.appendChild(audioExt);
      }
      audioExt.pause();
      audioExt.src = piste.url;
      audioExt.load();
      st.audioExterneIndex = index;
      racine.classList.add('gc-audio-externe-actif');
      media.muted = true;
      audioExt.muted = false;
      audioExt.volume = media.volume > 0 ? media.volume : 1;
      majIconeVolume();
      majPistes();
      fermerPanneau();
      syncAudioExterne(true);
    }

    function ajouterAudioExterne(fichier) {
      if (!fichier) return;
      const url = URL.createObjectURL(fichier);
      st.audioExternes.push({ nom: fichier.name, url: url });
      choisirAudioExterne(st.audioExternes.length - 1);
    }

    async function chargerInfosMedia() {
      if (!options.mediaUrl) return;
      try {
        const r = await fetch(options.mediaUrl, { credentials: 'same-origin' });
        if (!r.ok) return;
        const data = await r.json();
        st.audioTracks = Array.isArray(data.audio) ? data.audio : [];
        st.sousTitres = Array.isArray(data.sousTitres) ? data.sousTitres : [];
        st.duree = Number(data.duree) || 0;
        const defaut = st.audioTracks.find(function (p) { return p.defaut; })
          || st.audioTracks[0]
          || null;
        st.audioIndex = defaut ? defaut.index : null;
        majPistes();
      } catch { /* infos facultatives */ }
    }

    // ── Préparation serveur ──
    function afficherPreparation(texte, progression) {
      etat.hidden = false;
      vider(etat);
      const p = el('p', 'gc-etat-texte', texte);
      const bar = document.createElement('progress');
      bar.className = 'gc-progress';
      bar.max = 100;
      bar.value = Math.max(0, Math.min(100, Number(progression) || 0));
      etat.appendChild(p);
      etat.appendChild(bar);
      return { p: p, bar: bar };
    }

    function afficherErreur(message, avecBouton) {
      etat.hidden = false;
      vider(etat);
      etat.appendChild(el('p', 'gc-etat-texte', message));
      if (avecBouton && options.prepareUrl && !st.srcServeur) {
        const b = el('button', 'btn btn-bleu btn-petit', 'Préparer la lecture');
        b.type = 'button';
        b.addEventListener('click', function () { preparerServeur({ audio: st.audioIndex }); });
        etat.appendChild(b);
      }
    }

    async function suivrePreparation(q) {
      const sortie = afficherPreparation('Préparation de la lecture…', 0);
      for (;;) {
        if (st.detruit) throw new Error('LECTEUR_FERME');
        const r = await fetch(options.statusUrl + q, { credentials: 'same-origin' });
        const data = await r.json().catch(function () { return {}; });
        if (!r.ok) throw new Error(data.error || 'Préparation impossible.');
        if (data.etat === 'pret') return;
        if (data.etat === 'erreur') throw new Error(data.erreur || 'Conversion impossible.');
        if (data.etat === 'absent') throw new Error('La préparation a été interrompue. Réessaie.');
        const pct = Number(data.progression) || 0;
        sortie.p.textContent = data.etat === 'en_attente'
          ? 'En attente d’un créneau de conversion…'
          : 'Préparation de la lecture… ' + pct + ' %';
        sortie.bar.value = pct;
        await new Promise(function (resolve) { setTimeout(resolve, 900); });
      }
    }

    async function preparerServeur(params) {
      if (!options.prepareUrl || !options.streamUrl) {
        afficherErreur('Ce format n’est pas lisible et la préparation serveur n’est pas disponible.');
        return false;
      }
      if (st.preparation) return false;
      st.preparation = true;
      btnPlay.disabled = true;
      const q = params && params.audio != null ? '?audio=' + encodeURIComponent(params.audio) : '';
      try {
        const r = await fetch(options.prepareUrl + q, {
          method: 'POST',
          credentials: 'same-origin'
        });
        const data = await r.json().catch(function () { return {}; });
        if (!r.ok) throw new Error(data.error || 'Préparation impossible.');
        if (data.etat !== 'pret') await suivrePreparation(q);

        const ancienTemps = Number(media.currentTime) || 0;
        st.srcServeur = true;
        media.addEventListener('loadedmetadata', function uneFois() {
          media.removeEventListener('loadedmetadata', uneFois);
          if (ancienTemps > 0 && isFinite(media.duration)) {
            try { media.currentTime = Math.min(ancienTemps, Math.max(0, media.duration - 0.1)); } catch { /* ignore */ }
          }
        });
        media.src = options.streamUrl + q;
        media.load();
        etat.hidden = true;
        btnPlay.disabled = false;
        try { await media.play(); } catch { /* autoplay refusé */ }
        return true;
      } catch (err) {
        if (!st.detruit) afficherErreur(err && err.message ? err.message : 'Préparation impossible.', true);
        return false;
      } finally {
        st.preparation = false;
        btnPlay.disabled = false;
      }
    }

    // ── Changement de piste audio / sous-titres ──
    async function choisirAudio(index) {
      if (st.audioExterneIndex != null) desactiverAudioExterne();
      if (st.audioIndex === index && st.srcServeur) {
        majPistes();
        fermerPanneau();
        return;
      }
      st.audioIndex = index;
      majPistes();
      fermerPanneau();
      await preparerServeur({ audio: index });
    }

    async function choisirSousTitre(index) {
      if (index == null) {
        st.cues = [];
        st.actif = false;
        st.nom = null;
        st.sousTitreIndex = null;
        majInfoSt();
        majSousTitreAffiche();
        majPistes();
        return;
      }
      if (!options.subtitleUrl) {
        infoSt.textContent = 'Sous-titres intégrés indisponibles.';
        return;
      }
      try {
        infoSt.textContent = 'Chargement du sous-titre…';
        const r = await fetch(options.subtitleUrl + index, { credentials: 'same-origin' });
        if (!r.ok) {
          const data = await r.json().catch(function () { return {}; });
          throw new Error(data.error || 'Sous-titre indisponible.');
        }
        const cues = analyserSousTitres(await r.text());
        if (!cues.length) throw new Error('Aucune réplique reconnue.');
        const piste = st.sousTitres.find(function (p) { return p.index === index; });
        st.cues = cues;
        st.nom = piste ? langueLisible(piste) : 'Sous-titres';
        st.sousTitreIndex = index;
        st.actif = true;
        st.offset = 0;
        majOffset();
        majInfoSt();
        majSousTitreAffiche();
        majPistes();
      } catch (err) {
        infoSt.textContent = err && err.message ? err.message : 'Sous-titre indisponible.';
      }
    }

    // ── Plein écran + barre escamotable ──
    let minuteurMasquage = null;
    let minuteurAide = null;
    let pleinEcranSimule = false;
    function estPleinEcranReel() {
      const element = document.fullscreenElement || document.webkitFullscreenElement;
      return element === racine
        || (element && typeof element.contains === 'function' && element.contains(racine));
    }
    function estPleinEcran() {
      return pleinEcranSimule || estPleinEcranReel();
    }
    function majClassePleinEcran() {
      const plein = estPleinEcran();
      racine.classList.toggle('gc-plein-ecran', plein);
      document.body.classList.toggle('gc-corps-plein-ecran', plein);
    }
    function estTactile() {
      return window.matchMedia('(hover: none)').matches;
    }
    function estChampDeSaisie(cible) {
      if (!cible) return false;
      if (cible.isContentEditable) return true;
      if (cible.tagName === 'TEXTAREA' || cible.tagName === 'SELECT') return true;
      if (cible.tagName !== 'INPUT') return false;
      return ['text', 'search', 'email', 'url', 'tel', 'password', 'number',
        'date', 'datetime-local', 'month', 'week', 'time'].indexOf((cible.type || 'text').toLowerCase()) !== -1;
    }
    function majBoutonFull() {
      if (!btnFull) return;
      const plein = estPleinEcran();
      btnFull.textContent = plein ? '⤢' : '⛶';
      btnFull.title = plein ? 'Quitter le plein écran' : 'Plein écran (F)';
      btnFull.setAttribute('aria-label', btnFull.title);
      if (btnMasquer) btnMasquer.hidden = !plein;
    }
    function montrerAideMasquee() {
      if (!estPleinEcran()) return;
      clearTimeout(minuteurAide);
      aideMasquee.textContent = estTactile()
        ? 'Touchez l’écran pour afficher la barre'
        : 'R : afficher la barre';
      aideMasquee.hidden = false;
      requestAnimationFrame(function () {
        aideMasquee.classList.add('gc-aide-visible');
      });
      minuteurAide = setTimeout(function () {
        aideMasquee.classList.remove('gc-aide-visible');
        setTimeout(function () {
          if (!aideMasquee.classList.contains('gc-aide-visible')) aideMasquee.hidden = true;
        }, 250);
      }, 2800);
    }
    function cacherAideMasquee() {
      clearTimeout(minuteurAide);
      aideMasquee.classList.remove('gc-aide-visible');
      aideMasquee.hidden = true;
    }
    function masquerControles(avecIndice) {
      if (!estPleinEcran()) return;
      clearTimeout(minuteurMasquage);
      racine.classList.add('gc-controles-masquees');
      if (avecIndice) montrerAideMasquee();
    }
    function programmerMasquage() {
      clearTimeout(minuteurMasquage);
      if (!estPleinEcran() || media.paused || panneauEstOuvert()) return;
      minuteurMasquage = setTimeout(function () {
        if (estPleinEcran() && !media.paused && !panneauEstOuvert()) {
          masquerControles(false);
        }
      }, 2600);
    }
    function montrerControles() {
      racine.classList.remove('gc-controles-masquees');
      cacherAideMasquee();
      programmerMasquage();
    }
    function activerPleinEcranSimule() {
      pleinEcranSimule = true;
      majClassePleinEcran();
      majBoutonFull();
      montrerControles();
    }
    function desactiverPleinEcranSimule() {
      pleinEcranSimule = false;
      majClassePleinEcran();
      majBoutonFull();
      racine.classList.remove('gc-controles-masquees');
      clearTimeout(minuteurMasquage);
      cacherAideMasquee();
    }
    function sortirPleinEcran() {
      if (pleinEcranSimule) {
        desactiverPleinEcranSimule();
        return;
      }
      try {
        if (document.exitFullscreen) {
          document.exitFullscreen().catch(desactiverPleinEcranSimule);
        } else if (document.webkitExitFullscreen) {
          document.webkitExitFullscreen();
        } else {
          desactiverPleinEcranSimule();
        }
      } catch {
        desactiverPleinEcranSimule();
      }
    }
    function demanderPleinEcran() {
      if (estPleinEcran()) {
        sortirPleinEcran();
        return;
      }
      try {
        if (racine.requestFullscreen) {
          const demande = racine.requestFullscreen();
          if (demande && demande.catch) demande.catch(activerPleinEcranSimule);
          return;
        }
        if (racine.webkitRequestFullscreen) {
          racine.webkitRequestFullscreen();
          return;
        }
      } catch {
        /* le mode simulé prend le relais */
      }
      activerPleinEcranSimule();
    }
    function surChangementPleinEcran() {
      if (utiliserPlyr) return;
      majClassePleinEcran();
      majBoutonFull();
      if (estPleinEcran()) {
        montrerControles();
      } else {
        racine.classList.remove('gc-controles-masquees');
        clearTimeout(minuteurMasquage);
        cacherAideMasquee();
      }
    }

    // ── Événements média ──
    media.addEventListener('loadedmetadata', function () {
      majTemps();
      st.duree = Number(media.duration) || st.duree;
      syncAudioExterne(true);
    });
    media.addEventListener('durationchange', majTemps);
    media.addEventListener('timeupdate', function () {
      majTemps();
      majSousTitreAffiche();
      syncAudioExterne(false);
    });
    media.addEventListener('play', function () {
      majBoutonPlay();
      montrerControles();
      syncAudioExterne(true);
    });
    media.addEventListener('pause', function () {
      majBoutonPlay();
      montrerControles();
      if (audioExt && !audioExt.paused) audioExt.pause();
    });
    media.addEventListener('ended', function () {
      majBoutonPlay();
      montrerControles();
      if (audioExt) audioExt.pause();
    });
    media.addEventListener('seeking', function () { syncAudioExterne(true); });
    media.addEventListener('seeked', function () { syncAudioExterne(true); });
    media.addEventListener('waiting', function () { if (audioExt && !audioExt.paused) audioExt.pause(); });
    media.addEventListener('playing', function () { syncAudioExterne(true); });
    media.addEventListener('ratechange', function () {
      if (audioExt) audioExt.playbackRate = media.playbackRate || 1;
    });
    media.addEventListener('volumechange', function () {
      if (audioExt && st.audioExterneIndex != null) {
        audioExt.volume = media.volume;
        if (!media.muted) {
          setTimeout(function () {
            if (st.audioExterneIndex != null) media.muted = true;
          }, 0);
        }
      }
      majIconeVolume();
    });
    media.addEventListener('error', function () {
      if (st.detruit) return;
      if (st.srcServeur) {
        afficherErreur('La lecture de la version préparée a échoué.');
        return;
      }
      if (options.prepareUrl && !st.autoPrepare) {
        st.autoPrepare = true;
        preparerServeur({ audio: st.audioIndex });
      } else {
        afficherErreur('Lecture impossible pour ce fichier.', true);
      }
    });

    btnPlay.addEventListener('click', function () {
      if (media.paused) media.play().catch(function () { preparerServeur({ audio: st.audioIndex }); });
      else media.pause();
    });

    seek.addEventListener('input', function () {
      if (isFinite(media.duration)) media.currentTime = (Number(seek.value) / 1000) * media.duration;
    });

    volume.addEventListener('input', function () {
      media.volume = Number(volume.value);
      if (audioExt && st.audioExterneIndex != null) {
        audioExt.volume = media.volume;
        audioExt.muted = media.volume === 0;
      } else {
        media.muted = media.volume === 0;
      }
      majIconeVolume();
    });

    btnVolume.addEventListener('click', function () {
      if (audioExt && st.audioExterneIndex != null) {
        audioExt.muted = !audioExt.muted;
        if (!audioExt.muted && audioExt.volume === 0) {
          audioExt.volume = 1;
          media.volume = 1;
          volume.value = '1';
        }
      } else {
        media.muted = !media.muted;
        if (!media.muted && media.volume === 0) { media.volume = 1; volume.value = '1'; }
      }
      majIconeVolume();
    });

    vitesse.addEventListener('change', function () { media.playbackRate = Number(vitesse.value); });

    if (btnPip) {
      btnPip.addEventListener('click', function () {
        try {
          if (document.pictureInPictureElement) document.exitPictureInPicture();
          else media.requestPictureInPicture();
        } catch { /* non supporté */ }
      });
    }
    if (btnFull) btnFull.addEventListener('click', demanderPleinEcran);
    if (btnMasquer) {
      btnMasquer.addEventListener('click', function (e) {
        e.stopPropagation();
        masquerControles(true);
      });
    }

    btnSt.addEventListener('click', function (e) {
      e.stopPropagation();
      if (panneauEstOuvert()) fermerPanneau();
      else ouvrirPanneau();
    });
    if (btnPanneauFlottant) {
      btnPanneauFlottant.addEventListener('click', function (e) {
        e.stopPropagation();
        if (panneauEstOuvert()) fermerPanneau();
        else ouvrirPanneau();
      });
    }
    fondPanneau.addEventListener('click', function (e) {
      e.stopPropagation();
      fermerPanneau();
    });
    panneau.addEventListener('click', function (e) { e.stopPropagation(); });

    btnAudioFichier.addEventListener('click', function () { inputAudio.click(); });
    inputAudio.addEventListener('change', function () {
      const f = inputAudio.files && inputAudio.files[0];
      inputAudio.value = '';
      if (f) ajouterAudioExterne(f);
    });

    btnStFichier.addEventListener('click', function () { inputSt.click(); });
    inputSt.addEventListener('change', async function () {
      const f = inputSt.files && inputSt.files[0];
      inputSt.value = '';
      if (!f) return;
      try {
        const cues = analyserSousTitres(await f.text());
        if (!cues.length) {
          infoSt.textContent = 'Aucune piste reconnue dans ce fichier.';
          return;
        }
        st.cues = cues;
        st.nom = f.name;
        st.sousTitreIndex = -1;
        st.actif = true;
        st.offset = 0;
        majOffset();
        majInfoSt();
        majSousTitreAffiche();
        majPistes();
      } catch {
        infoSt.textContent = 'Lecture du fichier impossible.';
      }
    });

    offsetMoins.addEventListener('click', function () { st.offset -= 0.5; majOffset(); });
    offsetPlus.addEventListener('click', function () { st.offset += 0.5; majOffset(); });

    // ── Souris / tactile / clavier ──
    racine.addEventListener('mousemove', function (e) {
      if (utiliserPlyr) return;
      montrerControles();
      if (e.clientY > racine.getBoundingClientRect().bottom - 90) montrerControles();
    });
    racine.addEventListener('mouseleave', function () {
      if (utiliserPlyr) return;
      if (estPleinEcran() && !media.paused) masquerControles(false);
    });
    racine.addEventListener('click', function (e) {
      if (utiliserPlyr) return;
      if (e.target.closest('.gc-barre, .gc-panneau, .gc-etat')) return;
      if (estTactile()) {
        if (racine.classList.contains('gc-controles-masquees')) montrerControles();
        else if (!panneauEstOuvert()) masquerControles(true);
      } else if (media.paused) {
        media.play().catch(function () { preparerServeur({ audio: st.audioIndex }); });
      } else {
        media.pause();
      }
    });
    barre.addEventListener('click', function (e) {
      if (utiliserPlyr) return;
      if (!estPleinEcran() || !estTactile()) return;
      if (e.target.closest('button, input, select, label, .gc-barre-poignee')) return;
      masquerControles(true);
    });
    racine.addEventListener('dblclick', function (e) {
      if (utiliserPlyr) return;
      if (e.target.closest('.gc-barre, .gc-panneau, .gc-etat')) return;
      if (btnFull) demanderPleinEcran();
    });

    let departGlisse = null;
    let glisseEnCours = false;
    function reinitialiserGlisse() {
      departGlisse = null;
      glisseEnCours = false;
      barre.classList.remove('gc-barre-glisse');
      barre.style.transform = '';
      barre.style.opacity = '';
    }
    poignee.addEventListener('pointerdown', function (e) {
      if (utiliserPlyr || !estPleinEcran()) return;
      departGlisse = e.clientY;
      glisseEnCours = false;
      barre.classList.add('gc-barre-glisse');
      try { poignee.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      e.preventDefault();
    });
    poignee.addEventListener('pointermove', function (e) {
      if (departGlisse == null) return;
      const dy = e.clientY - departGlisse;
      if (Math.abs(dy) > 4) glisseEnCours = true;
      if (dy > 0) {
        const limite = Math.min(dy, 110);
        barre.style.transform = 'translateY(' + limite + 'px)';
        barre.style.opacity = String(Math.max(0.12, 1 - limite / 130));
      }
    });
    poignee.addEventListener('pointerup', function (e) {
      if (departGlisse == null) return;
      const dy = e.clientY - departGlisse;
      const tap = !glisseEnCours;
      reinitialiserGlisse();
      if (dy > 32 || tap) masquerControles(true);
      else montrerControles();
    });
    poignee.addEventListener('pointercancel', reinitialiserGlisse);

    function surToucheGlobale(e) {
      if (e.key === 'Escape' && panneauEstOuvert()) {
        fermerPanneau();
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (utiliserPlyr) return;
      if (e.key === 'Escape') {
        if (estPleinEcran()) {
          e.preventDefault();
          e.stopPropagation();
          sortirPleinEcran();
        }
        return;
      }
      if (!estPleinEcran() || panneauEstOuvert()) return;
      if (estChampDeSaisie(e.target)) return;
      if (e.key === 'e' || e.key === 'E' || e.code === 'KeyE') {
        e.preventDefault();
        masquerControles(true);
      } else if (e.key === 'r' || e.key === 'R' || e.code === 'KeyR') {
        e.preventDefault();
        montrerControles();
      }
    }
    document.addEventListener('keydown', surToucheGlobale, true);
    document.addEventListener('fullscreenchange', surChangementPleinEcran);
    document.addEventListener('webkitfullscreenchange', surChangementPleinEcran);

    racine.addEventListener('keydown', function (e) {
      if (utiliserPlyr) return;
      if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      switch (e.key) {
        case ' ': case 'k': e.preventDefault(); btnPlay.click(); break;
        case 'ArrowRight': e.preventDefault(); media.currentTime = Math.min((media.duration || 0), media.currentTime + 5); break;
        case 'ArrowLeft': e.preventDefault(); media.currentTime = Math.max(0, media.currentTime - 5); break;
        case 'ArrowUp': e.preventDefault(); media.volume = Math.min(1, media.volume + 0.05); volume.value = String(media.volume); break;
        case 'ArrowDown': e.preventDefault(); media.volume = Math.max(0, media.volume - 0.05); volume.value = String(media.volume); break;
        case 'm':
          if (audioExt && st.audioExterneIndex != null) audioExt.muted = !audioExt.muted;
          else media.muted = !media.muted;
          majIconeVolume();
          break;
        case 'f': if (btnFull) demanderPleinEcran(); break;
        case 'c': st.actif = !st.actif; majInfoSt(); majSousTitreAffiche(); break;
      }
    });

    function initialiserPlyr() {
      if (!utiliserPlyr || st.detruit) return;
      if (!window.Plyr) {
        racine.classList.remove('gc-plyr');
        if (btnPanneauFlottant) btnPanneauFlottant.hidden = true;
        return;
      }
      try {
        plyr = new window.Plyr(media, {
          controls: ['play-large', 'restart', 'play', 'progress', 'current-time',
            'duration', 'mute', 'volume', 'settings', 'pip', 'fullscreen'],
          settings: ['speed', 'loop'],
          speed: { selected: 1, options: [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] },
          seekTime: 5,
          title: nom || '',
          iconUrl: 'vendor/plyr/plyr.svg',
          storage: { enabled: false },
          autoplay: false,
          clickToPlay: true,
          hideControls: true,
          resetOnEnd: false,
          playsinline: true,
          keyboard: { focused: true, global: false },
          tooltips: { controls: true, seek: true },
          fullscreen: {
            enabled: true,
            fallback: true,
            iosNative: false,
            container: '#' + racine.id
          },
          i18n: {
            restart: 'Recommencer',
            rewind: 'Reculer de {seektime} s',
            play: 'Lecture',
            pause: 'Pause',
            fastForward: 'Avancer de {seektime} s',
            seek: 'Position',
            played: 'Lu',
            buffered: 'Tampon',
            currentTime: 'Temps actuel',
            duration: 'Durée',
            volume: 'Volume',
            mute: 'Couper le son',
            unmute: 'Rétablir le son',
            enterFullscreen: 'Plein écran',
            exitFullscreen: 'Quitter le plein écran',
            frameTitle: 'Lecteur pour {title}',
            captions: 'Sous-titres',
            settings: 'Réglages',
            speed: 'Vitesse',
            normal: 'Normal',
            quality: 'Qualité',
            loop: 'Boucle',
            start: 'Début',
            end: 'Fin',
            all: 'Tout',
            reset: 'Réinitialiser',
            disabled: 'Désactivé',
            advertisement: 'Publicité'
          }
        });
      } catch (err) {
        racine.classList.remove('gc-plyr');
        if (btnPanneauFlottant) btnPanneauFlottant.hidden = true;
        plyr = null;
      }
    }

    racine.gcDetruire = function () {
      st.detruit = true;
      if (plyr) {
        try { plyr.destroy(); } catch { /* ignore */ }
        plyr = null;
      }
      clearTimeout(minuteurMasquage);
      clearTimeout(minuteurAide);
      cacherAideMasquee();
      document.removeEventListener('keydown', surToucheGlobale, true);
      document.removeEventListener('fullscreenchange', surChangementPleinEcran);
      document.removeEventListener('webkitfullscreenchange', surChangementPleinEcran);
      if (estPleinEcran()) sortirPleinEcran();
      document.body.classList.remove('gc-corps-plein-ecran');
      try { media.pause(); } catch { /* ignore */ }
      try { media.removeAttribute('src'); media.load(); } catch { /* ignore */ }
      if (audioExt) {
        try { audioExt.pause(); } catch { /* ignore */ }
        audioExt.removeAttribute('src');
        try { audioExt.load(); } catch { /* ignore */ }
      }
      st.audioExternes.forEach(function (p) {
        try { URL.revokeObjectURL(p.url); } catch { /* ignore */ }
      });
    };

    construirePistes();
    chargerInfosMedia();
    majBoutonFull();
    montrerControles();
    if (utiliserPlyr) requestAnimationFrame(initialiserPlyr);
    return racine;
  }

  window.GC_lecteur = { creer: creer, analyserSousTitres: analyserSousTitres };
})();
