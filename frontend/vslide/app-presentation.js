// ════════════════════════════════════════════════════════════════
// VSlide — mode présentation : plein écran, transitions, animations,
// pointeur/stylo, notes, chronomètre, aperçu suivant, caméra
// ════════════════════════════════════════════════════════════════
(function () {
  'use strict';
  var VS = window.VS;
  var U = VS.util, R = VS.R;
  var $ = U.$, esc = U.esc, ic = VS.icone;

  var session = null;

  function slidesVisibles(pres) {
    var v = (pres.slides || []).filter(function (s) { return !s.ignore; });
    if (!v.length) v = (pres.slides || []).slice(0, 1);
    return v;
  }

  function classeTransition(type) {
    switch (String(type || '').toLowerCase()) {
      case 'fondu': return 'vs-trans-fondu';
      case 'glisser':
      case 'pousserGauche':
      case 'poussergauche': return 'vs-trans-glisser';
      case 'pousserHaut':
      case 'pousserhaut': return 'vs-trans-lever';
      case 'zoom': return 'vs-trans-zoom';
      case 'voile':
      case 'decoupage':
      case 'découpage': return 'vs-trans-volet';
      case 'fonduNoir':
      case 'fondunoir': return 'vs-trans-fondu';
      default: return '';
    }
  }

  function classeAnimation(type) {
    switch (String(type || '').toLowerCase()) {
      case 'apparition': return 'vs-anim-apparition';
      case 'fondu': return 'vs-anim-apparition';
      case 'zoom': return 'vs-anim-zoom';
      case 'glisserGauche':
      case 'glissergauche':
      case 'glisserDroite':
      case 'glisserdroite': return 'vs-anim-glisser';
      case 'glisserHaut':
      case 'glisserhaut':
      case 'glisserBas':
      case 'glisserbas': return 'vs-anim-haut';
      case 'rotation':
      case 'rebond':
      case 'pulse': return 'vs-anim-zoom';
      default: return 'vs-anim-apparition';
    }
  }

  function fermerPresentation(opts) {
    opts = opts || {};
    if (!session) return;
    var s = session;
    session = null;
    try { clearTimeout(s.timerAuto); } catch (e) {}
    try { clearInterval(s.timerInterval); } catch (e) {}
    if (s.surTouche) document.removeEventListener('keydown', s.surTouche, true);
    if (s.surSouris) document.removeEventListener('mousemove', s.surSouris);
    if (s.surRedim) window.removeEventListener('resize', s.surRedim);
    if (s.surPleinEcran) document.removeEventListener('fullscreenchange', s.surPleinEcran);
    try { if (s.pointeur && s.pointeur.parentNode) s.pointeur.remove(); } catch (e) {}
    try { if (s.root && s.root.parentNode) s.root.remove(); } catch (e) {}
    try { document.body.style.overflow = ''; } catch (e) {}
    if (document.fullscreenElement === s.root) {
      try { document.exitFullscreen(); } catch (e) {}
    }
    if (s.onFermer) { try { s.onFermer(); } catch (e) {} }
  }

  function ouvrirPresentation(opts) {
    opts = opts || {};
    var etat = VS.etat, pres = etat.pres;
    if (!pres) return;
    if (session) fermerPresentation();
    var slides = slidesVisibles(pres);
    if (!slides.length) { VS.toast('Aucune diapositive à présenter.', 'erreur'); return; }
    var mode = opts.mode || 'debut';
    var index = 0;
    if (mode === 'courante' || mode === 'presentateur') {
      var courante = VS.slideCourante();
      var i = slides.indexOf(courante);
      index = i >= 0 ? i : 0;
    }
    var W = U.num(pres.width, 960), H = U.num(pres.height, 540);

    var root = document.createElement('div');
    root.className = 'vs-presentateur';
    root.tabIndex = -1;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Présentation');

    var scene = document.createElement('div');
    scene.className = 'vs-presentateur-scene';

    var calque = document.createElement('canvas');
    calque.className = 'vs-presentateur-calque';
    scene.appendChild(calque);

    var apercu = document.createElement('div');
    apercu.className = 'vs-presentateur-apercu-suivante';
    if (mode !== 'presentateur') apercu.hidden = true;

    var notes = document.createElement('div');
    notes.className = 'vs-presentateur-notes';
    notes.innerHTML = '<strong>Notes du présentateur</strong><div class="notes-texte"></div>';
    notes.hidden = true;

    var aide = document.createElement('div');
    aide.className = 'vs-presentateur-aide';
    aide.textContent = '← → naviguer · Échap quitter · B écran noir · L pointeur · S stylo · N notes';

    var barre = document.createElement('div');
    barre.className = 'vs-presentateur-barre';
    function boutonPres(action, icone, titre) {
      return '<button type="button" data-pres-action="' + action + '" title="' + esc(titre) + '" aria-label="' + esc(titre) + '">' + ic(icone, 20) + '</button>';
    }
    barre.innerHTML =
      boutonPres('precedent', 'arrowLeft', 'Diapositive précédente (←)') +
      '<span class="num vs-pres-compteur">1 / ' + slides.length + '</span>' +
      boutonPres('suivant', 'arrowRight', 'Diapositive suivante (→)') +
      '<span class="sep"></span>' +
      boutonPres('pointeur', 'pointer', 'Pointeur laser (L)') +
      boutonPres('stylo', 'pen', 'Stylo / annotations (S)') +
      boutonPres('effacer', 'trash', 'Effacer les annotations (C)') +
      '<span class="sep"></span>' +
      boutonPres('notes', 'notes', 'Notes du présentateur (N)') +
      boutonPres('apercu', 'present', 'Aperçu de la diapositive suivante') +
      boutonPres('ecranNoir', 'eyeOff', 'Écran noir (B)') +
      boutonPres('minuteur', 'timer', 'Pause / reprise du chronomètre') +
      '<span class="num vs-pres-chrono" title="Chronomètre">00:00</span>' +
      '<span class="sep"></span>' +
      boutonPres('pleinEcran', 'fullscreen', 'Plein écran') +
      boutonPres('quitter', 'close', 'Quitter la présentation (Échap)');

    var quitter = document.createElement('button');
    quitter.type = 'button';
    quitter.className = 'vs-presentateur-quitter';
    quitter.title = 'Quitter la présentation (Échap)';
    quitter.setAttribute('aria-label', 'Quitter la présentation');
    quitter.innerHTML = ic('close', 20);

    root.appendChild(scene);
    root.appendChild(apercu);
    root.appendChild(notes);
    root.appendChild(aide);
    root.appendChild(barre);
    root.appendChild(quitter);
    document.body.appendChild(root);
    try { document.body.style.overflow = 'hidden'; } catch (e) {}

    var s = session = {
      root: root, scene: scene, calque: calque, apercu: apercu, notes: notes,
      barre: barre, aide: aide, slides: slides, index: index, mode: mode,
      pres: pres, W: W, H: H, scale: 1, cadre: null, dia: null,
      anims: [], animIndex: 0, jeton: 0, timerAuto: null,
      pointeurActif: false, styloActif: false, ecranNoir: false,
      dessinEnCours: false, dernierPoint: null, pointeur: null,
      chronoDebut: Date.now(), chronoPause: 0, chronoEnPause: false, chronoEcoule: 0,
      timerInterval: null, surTouche: null, surSouris: null, surRedim: null,
      ctx2d: null, onFermer: opts.onFermer || null, masquerAide: null
    };

    // ── Échelle / dimensions ───────────────────────────────────
    function ajusterEchelle() {
      if (!session) return;
      var r = scene.getBoundingClientRect();
      var dispoW = Math.max(120, r.width - 32);
      var dispoH = Math.max(90, r.height - 96);
      var sc = Math.min(dispoW / W, dispoH / H);
      sc = Math.max(0.05, sc);
      s.scale = sc;
      if (s.cadre) {
        s.cadre.style.transform = 'scale(' + sc + ')';
        s.cadre.style.marginLeft = '0';
        s.cadre.style.marginTop = '0';
      }
      var lw = Math.round(r.width), lh = Math.round(r.height);
      if (lw > 0 && lh > 0 && (calque.width !== lw || calque.height !== lh)) {
        calque.width = lw; calque.height = lh;
        s.ctx2d = null;
      }
    }
    s.surRedim = ajusterEchelle;

    // ── Annotations (stylo) ───────────────────────────────────
    function contexte2d() {
      if (!s.ctx2d) {
        try { s.ctx2d = calque.getContext('2d'); } catch (e) { s.ctx2d = null; }
        if (s.ctx2d) { s.ctx2d.lineCap = 'round'; s.ctx2d.lineJoin = 'round'; s.ctx2d.strokeStyle = '#ea4335'; s.ctx2d.lineWidth = 3; }
      }
      return s.ctx2d;
    }
    function effacerAnnotations() {
      var ctx = contexte2d();
      if (ctx) ctx.clearRect(0, 0, calque.width, calque.height);
    }
    function pointCalque(ev) {
      var r = calque.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    }
    calque.addEventListener('pointerdown', function (ev) {
      if (!session || !s.styloActif) return;
      ev.preventDefault();
      var ctx = contexte2d();
      if (!ctx) return;
      var p = pointCalque(ev);
      s.dessinEnCours = true; s.dernierPoint = p;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + 0.1, p.y + 0.1); ctx.stroke();
      try { calque.setPointerCapture(ev.pointerId); } catch (e) {}
    });
    calque.addEventListener('pointermove', function (ev) {
      if (!session || !s.styloActif || !s.dessinEnCours) return;
      var ctx = contexte2d();
      if (!ctx) return;
      var p = pointCalque(ev);
      ctx.beginPath();
      ctx.moveTo(s.dernierPoint.x, s.dernierPoint.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      s.dernierPoint = p;
    });
    function finTrait() { s.dessinEnCours = false; s.dernierPoint = null; }
    calque.addEventListener('pointerup', finTrait);
    calque.addEventListener('pointercancel', finTrait);

    function majModes() {
      if (!session) return;
      calque.classList.toggle('actif', Boolean(s.styloActif));
      var bp = barre.querySelector('[data-pres-action="pointeur"]');
      var bs = barre.querySelector('[data-pres-action="stylo"]');
      if (bp) bp.classList.toggle('actif', Boolean(s.pointeurActif));
      if (bs) bs.classList.toggle('actif', Boolean(s.styloActif));
      if (s.pointeurActif) {
        if (!s.pointeur) {
          s.pointeur = document.createElement('div');
          s.pointeur.className = 'vs-pointeur';
          document.body.appendChild(s.pointeur);
        }
        s.pointeur.style.display = '';
      } else if (s.pointeur) {
        s.pointeur.style.display = 'none';
      }
      root.style.cursor = s.pointeurActif ? 'none' : (s.styloActif ? 'crosshair' : '');
    }
    s.surSouris = function (ev) {
      if (!session || !s.pointeurActif || !s.pointeur) return;
      s.pointeur.style.left = ev.clientX + 'px';
      s.pointeur.style.top = ev.clientY + 'px';
    };
    document.addEventListener('mousemove', s.surSouris);

    // ── Chronomètre ───────────────────────────────────────────
    function secondesChrono() {
      if (!session) return 0;
      if (s.chronoEnPause) return s.chronoEcoule;
      return s.chronoEcoule + Math.floor((Date.now() - s.chronoDebut) / 1000);
    }
    function majChrono() {
      if (!session) return;
      var span = barre.querySelector('.vs-pres-chrono');
      if (span) span.textContent = U.formaterDuree(secondesChrono());
    }
    s.timerInterval = setInterval(majChrono, 500);
    majChrono();

    // ── Animations ────────────────────────────────────────────
    function jouerAnim(a) {
      if (!session || !s.dia) return;
      var el = null;
      try { el = s.dia.querySelector('.el[data-id="' + String(a.elementId).replace(/["\\]/g, '\\$&') + '"]'); } catch (e) { el = null; }
      if (!el) {
        var tous = s.dia.querySelectorAll('.el[data-id]');
        for (var i = 0; i < tous.length; i++) if (tous[i].dataset.id === a.elementId) { el = tous[i]; break; }
      }
      if (!el) return;
      var cls = classeAnimation(a.type);
      el.classList.remove('vs-anim-cache');
      el.classList.remove('vs-anim-apparition', 'vs-anim-glisser', 'vs-anim-zoom', 'vs-anim-haut');
      // Force le redémarrage de l'animation
      void el.offsetWidth;
      var duree = U.borner(U.num(a.duree, 0.5), 0.1, 30);
      var delai = U.borner(U.num(a.delai, 0), 0, 30);
      el.style.animationDuration = duree + 's';
      el.style.animationDelay = delai + 's';
      el.classList.add(cls);
    }
    function preparerAnimations(slide) {
      s.anims = (slide && Array.isArray(slide.animations) ? slide.animations : []).filter(function (a) {
        return a && a.elementId;
      });
      s.animIndex = 0;
      if (!s.dia) return;
      var parId = {};
      s.anims.forEach(function (a) { parId[a.elementId] = true; });
      Array.prototype.forEach.call(s.dia.querySelectorAll('.el[data-id]'), function (node) {
        if (parId[node.dataset.id]) {
          node.classList.add('vs-anim-cache');
          node.classList.remove('vs-anim-apparition', 'vs-anim-glisser', 'vs-anim-zoom', 'vs-anim-haut');
        }
      });
    }
    function enchainerAuto() {
      if (!session) return;
      if (s.animIndex >= s.anims.length) return;
      var a = s.anims[s.animIndex];
      if (a.declencheur === 'clic') return;
      var jeton = s.jeton;
      jouerAnim(a);
      s.animIndex++;
      var dureeA = U.borner(U.num(a.duree, 0.5), 0.1, 30);
      var delaiA = U.borner(U.num(a.delai, 0), 0, 30);
      if (s.animIndex < s.anims.length) {
        var suivante = s.anims[s.animIndex];
        if (suivante.declencheur === 'avec') {
          enchainerAuto();
        } else if (suivante.declencheur === 'apres') {
          setTimeout(function () { if (session && s.jeton === jeton) enchainerAuto(); }, Math.round((dureeA + delaiA) * 1000));
        }
      }
    }

    // ── Affichage des diapositives ─────────────────────────────
    function afficherApercuSuivante() {
      if (!session) return;
      apercu.innerHTML = '';
      var suivante = slides[s.index + 1];
      if (!suivante || apercu.hidden) return;
      try {
        var dia = R.rendreDiapositive(suivante, pres, { mode: 'presentation' });
        var largeur = 120;
        var sc = largeur / W;
        dia.style.transform = 'scale(' + sc + ')';
        dia.style.position = 'absolute';
        dia.style.left = '0'; dia.style.top = '0';
        dia.style.transformOrigin = '0 0';
        apercu.style.height = Math.round(H * sc) + 'px';
        apercu.style.aspectRatio = 'auto';
        apercu.appendChild(dia);
      } catch (e) {}
    }

    function afficherNotes(slide) {
      var zone = notes.querySelector('.notes-texte');
      if (zone) zone.textContent = (slide && slide.notes ? String(slide.notes) : '') || 'Aucune note pour cette diapositive.';
    }

    function afficherSlide(nouveauIndex, optsAffiche) {
      optsAffiche = optsAffiche || {};
      if (!session) return;
      var n = slides.length;
      var idx = ((nouveauIndex % n) + n) % n;
      var premier = s.dia === null;
      s.index = idx;
      var slide = slides[idx];
      s.jeton++;
      try { clearTimeout(s.timerAuto); } catch (e) { s.timerAuto = null; }
      effacerAnnotations();
      s.dessinEnCours = false;

      // Construire le cadre et la diapositive
      if (s.cadre && s.cadre.parentNode) s.cadre.remove();
      var cadre = document.createElement('div');
      cadre.className = 'vs-presentateur-cadre';
      cadre.style.width = W + 'px';
      cadre.style.height = H + 'px';
      cadre.style.transformOrigin = 'center center';
      var dia;
      try { dia = R.rendreDiapositive(slide, pres, { mode: 'presentation' }); }
      catch (err) {
        dia = document.createElement('div');
        dia.className = 'diapositive';
        dia.style.width = W + 'px'; dia.style.height = H + 'px';
        dia.textContent = 'Diapositive illisible : ' + (err && err.message ? err.message : '');
      }
      dia.classList.remove('vs-trans-fondu', 'vs-trans-glisser', 'vs-trans-zoom', 'vs-trans-volet', 'vs-trans-lever', 'vs-trans-cube');
      var tr = slide.transition || {};
      var clsTr = classeTransition(tr.type);
      if (clsTr && !premier && !optsAffiche.sansTransition) {
        var dureeTr = U.borner(U.num(tr.duration, 0.6), 0.1, 10);
        dia.style.setProperty('--vs-duree', dureeTr + 's');
        dia.classList.add(clsTr);
      }
      cadre.appendChild(dia);
      // Insérer le cadre avant le calque pour conserver le calque au-dessus
      scene.insertBefore(cadre, calque);
      s.cadre = cadre;
      s.dia = dia;

      // Compteur
      var compteur = barre.querySelector('.vs-pres-compteur');
      if (compteur) compteur.textContent = (idx + 1) + ' / ' + n;

      // Notes & aperçu
      afficherNotes(slide);
      afficherApercuSuivante();

      // Animations
      preparerAnimations(slide);
      // Lancer les animations automatiques de début (après / avec)
      enchainerAuto();

      // Échelle
      ajusterEchelle();

      // Minutage automatique
      if (U.num(slide.autoAdvance, 0) > 0) {
        var jeton = s.jeton;
        var delaiMs = Math.max(1, U.num(slide.autoAdvance, 0)) * 1000;
        s.timerAuto = setTimeout(function () {
          if (session && s.jeton === jeton && slides.length > 1) afficherSlide(s.index + 1);
        }, delaiMs);
      }
    }

    function avancer() {
      if (!session) return;
      if (s.ecranNoir) { basculerEcranNoir(); return; }
      if (s.animIndex < s.anims.length) {
        var a = s.anims[s.animIndex];
        if (a.declencheur === 'clic') {
          jouerAnim(a);
          s.animIndex++;
          enchainerAuto();
          return;
        }
        // Animations automatiques en attente : les jouer puis réessayer
        enchainerAuto();
        if (s.animIndex < s.anims.length && s.anims[s.animIndex].declencheur === 'clic') {
          jouerAnim(s.anims[s.animIndex]);
          s.animIndex++;
          enchainerAuto();
          return;
        }
        if (s.animIndex < s.anims.length) return;
      }
      afficherSlide(s.index + 1);
    }
    function reculer() {
      if (!session) return;
      if (s.ecranNoir) { basculerEcranNoir(); return; }
      if (s.animIndex > 0) {
        // Revenir au début de la diapositive pour rejouer les animations
        afficherSlide(s.index, { sansTransition: true });
        return;
      }
      afficherSlide(s.index - 1);
    }

    function basculerEcranNoir() {
      if (!session) return;
      s.ecranNoir = !s.ecranNoir;
      root.classList.toggle('sans-ecran', s.ecranNoir);
      var b = barre.querySelector('[data-pres-action="ecranNoir"]');
      if (b) b.classList.toggle('actif', s.ecranNoir);
    }
    function basculerPointeur() {
      s.pointeurActif = !s.pointeurActif;
      if (s.pointeurActif) s.styloActif = false;
      majModes();
    }
    function basculerStylo() {
      s.styloActif = !s.styloActif;
      if (s.styloActif) s.pointeurActif = false;
      majModes();
    }
    function basculerNotes() {
      notes.hidden = !notes.hidden;
      var b = barre.querySelector('[data-pres-action="notes"]');
      if (b) b.classList.toggle('actif', !notes.hidden);
    }
    function basculerApercu() {
      apercu.hidden = !apercu.hidden;
      if (!apercu.hidden) afficherApercuSuivante(); else apercu.innerHTML = '';
      var b = barre.querySelector('[data-pres-action="apercu"]');
      if (b) b.classList.toggle('actif', !apercu.hidden);
    }
    function basculerMinuteur() {
      if (s.chronoEnPause) {
        s.chronoEnPause = false;
        s.chronoDebut = Date.now();
      } else {
        s.chronoEcoule = secondesChrono();
        s.chronoEnPause = true;
      }
      majChrono();
    }
    function demanderPleinEcran() {
      try {
        if (root.requestFullscreen) root.requestFullscreen().catch(function () {});
        else if (root.webkitRequestFullscreen) root.webkitRequestFullscreen();
      } catch (e) {}
    }

    // ── Événements ────────────────────────────────────────────
    s.surTouche = function (ev) {
      if (!session) return;
      var k = ev.key;
      var touche = k.length === 1 ? k.toLowerCase() : k;
      // Ne pas intercepter les combinaisons avec Ctrl/Alt/Meta (sauf Échap)
      if ((ev.ctrlKey || ev.altKey || ev.metaKey) && touche !== 'Escape') return;
      if (touche === 'Escape') {
        ev.preventDefault(); ev.stopPropagation();
        fermerPresentation();
        return;
      }
      if (touche === 'ArrowRight' || touche === 'ArrowDown' || touche === 'PageDown' || touche === ' ' || touche === 'Spacebar' || touche === 'Enter') {
        if (ev.shiftKey && touche === ' ') { ev.preventDefault(); reculer(); return; }
        ev.preventDefault(); avancer(); return;
      }
      if (touche === 'ArrowLeft' || touche === 'ArrowUp' || touche === 'PageUp' || touche === 'Backspace') {
        ev.preventDefault(); reculer(); return;
      }
      if (touche === 'Home') { ev.preventDefault(); afficherSlide(0); return; }
      if (touche === 'End') { ev.preventDefault(); afficherSlide(slides.length - 1); return; }
      if (touche === 'b' || touche === '.') { ev.preventDefault(); basculerEcranNoir(); return; }
      if (touche === 'l') { ev.preventDefault(); basculerPointeur(); return; }
      if (touche === 's' || touche === 'p') { ev.preventDefault(); basculerStylo(); return; }
      if (touche === 'c') { ev.preventDefault(); effacerAnnotations(); return; }
      if (touche === 'n') { ev.preventDefault(); basculerNotes(); return; }
      if (touche === 't') { ev.preventDefault(); basculerMinuteur(); return; }
      if (touche === 'f') { ev.preventDefault(); demanderPleinEcran(); return; }
      if (touche === 'v') { ev.preventDefault(); basculerApercu(); return; }
      if (touche === '?') { ev.preventDefault(); aide.classList.toggle('invisible'); return; }
    };
    document.addEventListener('keydown', s.surTouche, true);

    root.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-pres-action]');
      if (!btn) return;
      ev.stopPropagation();
      var act = btn.dataset.presAction;
      if (act === 'precedent') reculer();
      else if (act === 'suivant') avancer();
      else if (act === 'pointeur') basculerPointeur();
      else if (act === 'stylo') basculerStylo();
      else if (act === 'effacer') effacerAnnotations();
      else if (act === 'notes') basculerNotes();
      else if (act === 'apercu') basculerApercu();
      else if (act === 'ecranNoir') basculerEcranNoir();
      else if (act === 'minuteur') basculerMinuteur();
      else if (act === 'pleinEcran') demanderPleinEcran();
      else if (act === 'quitter') fermerPresentation();
    });
    scene.addEventListener('click', function (ev) {
      if (s.styloActif) return;
      if (ev.target.closest('.vs-presentateur-barre') || ev.target.closest('.vs-presentateur-notes')) return;
      if (ev.target.closest('.vs-presentateur-apercu-suivante')) return;
      if (ev.button !== 0) return;
      avancer();
    });
    scene.addEventListener('contextmenu', function (ev) {
      ev.preventDefault();
      if (s.animIndex < s.anims.length) return;
      reculer();
    });
    quitter.addEventListener('click', function (ev) { ev.stopPropagation(); fermerPresentation(); });
    root.addEventListener('mousemove', function () {
      if (!session) return;
      barre.classList.remove('invisible');
      aide.classList.remove('invisible');
      clearTimeout(s.masquerAide);
      s.masquerAide = setTimeout(function () {
        if (!session) return;
        barre.classList.add('invisible');
        aide.classList.add('invisible');
      }, 2600);
    });
    window.addEventListener('resize', s.surRedim);
    s.surPleinEcran = function () { if (session) ajusterEchelle(); };
    document.addEventListener('fullscreenchange', s.surPleinEcran);

    // Premier affichage
    afficherSlide(index, { sansTransition: true });
    majModes();
    if (mode === 'presentateur') {
      notes.hidden = false;
      var bn = barre.querySelector('[data-pres-action="notes"]');
      if (bn) bn.classList.add('actif');
      apercu.hidden = false;
      var ba = barre.querySelector('[data-pres-action="apercu"]');
      if (ba) ba.classList.add('actif');
      afficherApercuSuivante();
    }
    setTimeout(function () {
      if (!session) return;
      try { root.focus({ preventScroll: true }); } catch (e) {}
      demanderPleinEcran();
      // Masquer la barre après un court instant si la souris ne bouge pas
      s.masquerAide = setTimeout(function () {
        if (!session) return;
        barre.classList.add('invisible');
        aide.classList.add('invisible');
      }, 3200);
    }, 60);
  }

  VS.ouvrirPresentation = ouvrirPresentation;
  VS.fermerPresentation = fermerPresentation;
  VS.apercuAnimations = function () {
    if (!VS.etat.pres) return;
    ouvrirPresentation({ mode: 'courante' });
  };
})();
