// ════════════════════════════════════════════════════════════════
// VSlide — interactions canvas : sélection, déplacement, poignées,
// édition de texte/tableau, lasso, guides, raccourcis clavier
// ════════════════════════════════════════════════════════════════
(function () {
  'use strict';
  var VS = window.VS;
  var U = VS.util, M = VS.M;
  var $ = U.$, num = U.num, borner = U.borner, arrondi = U.arrondi;

  var geste = null;
  var selectionEdition = null;
  var TEXTE_INDICE = /^(Cliquez pour ajouter un titre|Cliquez pour ajouter un sous-titre|Cliquez pour ajouter du texte|Titre de section|Description de la section|Titre de la diapositive|Colonne de gauche|Colonne de droite|« Votre idée principale ici »|Ajoutez une description pour développer votre idée|42 %|Un chiffre marquant|Expliquez ce que représente ce nombre|01|Légende de l’image|Texte|Titre|Sous-titre)$/;

  function hote() { return $('vs-diapositive-active'); }
  function pointDiapo(ev) {
    var h = hote();
    if (!h) return { x: 0, y: 0 };
    var r = h.getBoundingClientRect();
    var z = VS.etat.zoomActuel || 1;
    return { x: (ev.clientX - r.left) / z, y: (ev.clientY - r.top) / z };
  }
  function trouverElementCible(ev) {
    var t = ev.target;
    var node = t && t.closest ? t.closest('.el') : null;
    if (!node || !hote().contains(node)) {
      var sous = document.elementFromPoint(ev.clientX, ev.clientY);
      node = sous && sous.closest ? sous.closest('.el') : null;
    }
    if (!node || !hote().contains(node)) return null;
    return { node: node, id: node.dataset.id, el: VS.elementParId(node.dataset.id) };
  }

  // ── Édition de texte / tableau ──────────────────────────────
  function entrerEdition(e, ev) {
    var etat = VS.etat;
    if (!e || etat.readOnly) return;
    if (e.type === 'image') {
      VS.commande('remplacerImage', e.id);
      return;
    }
    if (e.locked) return;
    if (e.type === 'chart' || e.type === 'diagram' || e.type === 'video' || e.type === 'audio' || e.type === 'camera') {
      VS.selectionner([e.id], { sansRendu: false });
      if (VS.ouvrirEditeurDonnees) VS.ouvrirEditeurDonnees(e);
      return;
    }
    if (e.type !== 'text' && e.type !== 'shape' && e.type !== 'table') return;
    var cell = null;
    if (e.type === 'table' && ev && ev.target && ev.target.closest) {
      var td = ev.target.closest('td[data-cellule]');
      if (td) cell = td.dataset.cellule;
      if (!cell) {
        var pos = pointDiapo(ev);
        var cols = Math.max(1, num(e.cols, 1)), rows = Math.max(1, num(e.rows, 1));
        var cx = borner(Math.floor((pos.x - num(e.x)) / (num(e.w) / cols)), 0, cols - 1);
        var cy = borner(Math.floor((pos.y - num(e.y)) / (num(e.h) / rows)), 0, rows - 1);
        cell = cy + ':' + cx;
      }
    }
    selectionEdition = null;
    VS.historiquePousser('modification du texte');
    if (e.placeholder) {
      // Un texte de substitution disparaît dès qu'on commence à le modifier.
      if (e.type === 'text' && e.html && TEXTE_INDICE.test(String(e.html).replace(/<[^>]*>/g, '').trim())) e.html = '';
      if (e.type === 'text' && e.html && /^(Cliquez pour ajouter|Titre de la diapositive|Colonne de |Titre de section|Description de la section|Légende de l.image|Sous-titre)/.test(String(e.html).replace(/<[^>]*>/g, '').trim())) e.html = '';
      e.placeholder = false;
    }
    if (e.type === 'shape' && e.html == null) e.html = '';
    etat.selection = [e.id];
    etat.editing = { id: e.id, cell: cell };
    etat.inspecteurOnglet = 'format';
    VS.etat.outil = 'select';
    if (VS.rendreBarreOutils) VS.rendreBarreOutils();
    if (VS.rendreInspecteur) VS.rendreInspecteur();
    if (VS.rendreCanvas) VS.rendreCanvas({ focusEdition: true });
    if (cell) mettreEnEvidenceCellule(e, cell);
  }
  VS.entrerEdition = entrerEdition;

  function mettreEnEvidenceCellule(e, cell) {
    var h = hote();
    if (!h) return;
    var td = h.querySelector('.el[data-id="' + VS.cssEchappe(e.id) + '"] td.cellule-edition');
    if (td) td.focus();
  }

  function memoriserSelectionEdition() {
    if (!VS.etat.editing) { selectionEdition = null; return; }
    var h = hote();
    if (!h) return;
    var node = h.querySelector('.cellule-edition') || h.querySelector('.en-edition');
    if (!node) return;
    var s = window.getSelection();
    if (!s || !s.rangeCount) return;
    var r = s.getRangeAt(0);
    if (!node.contains(r.startContainer) || !node.contains(r.endContainer)) return;
    selectionEdition = r.cloneRange();
  }
  function restaurerSelectionEdition(node) {
    if (!node) return;
    var s = window.getSelection();
    if (s && s.rangeCount) {
      var r = s.getRangeAt(0);
      if (node.contains(r.startContainer) && node.contains(r.endContainer)) return;
    }
    try { node.focus({ preventScroll: true }); } catch (e) { try { node.focus(); } catch (e2) {} }
    if (selectionEdition && node.contains(selectionEdition.startContainer) && node.contains(selectionEdition.endContainer)) {
      try {
        s.removeAllRanges();
        s.addRange(selectionEdition.cloneRange());
      } catch (e) {}
    }
  }
  VS.restaurerSelectionEdition = restaurerSelectionEdition;

  function sortirEdition(opts) {
    var etat = VS.etat;
    if (!etat.editing) return;
    opts = opts || {};
    etat.editing = null;
    selectionEdition = null;
    if (VS.rendreTout) VS.rendreTout();
  }
  VS.sortirEdition = sortirEdition;

  function surInputEdition(ev) {
    var etat = VS.etat;
    if (!etat.editing || etat.readOnly) return;
    var cible = ev.target;
    if (!cible || !cible.closest || !cible.closest('#vs-diapositive-active')) return;
    var e = VS.elementParId(etat.editing.id);
    if (!e) return;
    if (cible.classList.contains('cellule-edition')) {
      var td = cible.closest('td[data-cellule]');
      if (!td) return;
      var parts = td.dataset.cellule.split(':');
      var idx = num(parts[0]) * num(e.cols, 1) + num(parts[1]);
      if (e.cells && e.cells[idx]) {
        e.cells[idx].html = cible.innerHTML;
        VS.marquerModifie();
      }
      return;
    }
    if (cible.classList.contains('en-edition') || cible.isContentEditable) {
      e.html = cible.innerHTML;
      VS.marquerModifie();
    }
  }

  function deplacerCellule(e, dr, dc) {
    var etat = VS.etat;
    if (!etat.editing || !etat.editing.cell) return;
    var parts = etat.editing.cell.split(':');
    var r = num(parts[0]), c = num(parts[1]);
    var rows = Math.max(1, num(e.rows, 1)), cols = Math.max(1, num(e.cols, 1));
    r = (r + dr + rows) % rows;
    c = (c + dc + cols) % cols;
    etat.editing.cell = r + ':' + c;
    if (VS.rendreCanvas) VS.rendreCanvas({ focusEdition: true });
  }

  function surKeydownEdition(ev) {
    var etat = VS.etat;
    if (!etat.editing) return;
    if (ev.key === 'Escape') {
      ev.preventDefault(); ev.stopPropagation();
      sortirEdition();
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && (ev.key.toLowerCase() === 'z' || ev.key.toLowerCase() === 'y')) {
      return; // laisse le raccourci global gérer
    }
    var e = VS.elementParId(etat.editing.id);
    if (!e) return;
    if (ev.key === 'Tab' && etat.editing.cell) {
      ev.preventDefault();
      deplacerCellule(e, 0, ev.shiftKey ? -1 : 1);
      return;
    }
    if (ev.key === 'Tab' && !etat.editing.cell && e.type === 'table') {
      ev.preventDefault();
      deplacerCellule(e, 0, ev.shiftKey ? -1 : 1);
      return;
    }
    if (ev.key === 'Enter' && etat.editing.cell) {
      ev.preventDefault();
      deplacerCellule(e, ev.shiftKey ? -1 : 1, 0);
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
      ev.preventDefault(); VS.commande('enregistrer');
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'b') {
      ev.preventDefault(); VS.commande('styleTexte', 'bold'); return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'i') {
      ev.preventDefault(); VS.commande('styleTexte', 'italic'); return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'u') {
      ev.preventDefault(); VS.commande('styleTexte', 'underline'); return;
    }
  }

  function surPasteEdition(ev) {
    var etat = VS.etat;
    if (!etat.editing) return;
    var cible = ev.target;
    if (!cible || !cible.isContentEditable) return;
    var txt = (ev.clipboardData || window.clipboardData).getData('text/plain');
    if (txt == null) return;
    ev.preventDefault();
    // Insère en texte brut pour éviter toute injection HTML.
    try { document.execCommand('insertText', false, txt.replace(/\r\n?/g, '\n')); }
    catch (e) {
      var sel = window.getSelection();
      if (sel && sel.rangeCount) {
        var r = sel.getRangeAt(0); r.deleteContents();
        r.insertNode(document.createTextNode(txt)); r.collapse(false);
        sel.removeAllRanges(); sel.addRange(r);
      }
    }
    surInputEdition({ target: cible });
  }

  // ── Géométrie / DOM live ────────────────────────────────────
  function transformElement(e) {
    var tf = [];
    if (e.flipH && e.type !== 'line' && e.type !== 'connector') tf.push('scaleX(-1)');
    if (e.flipV && e.type !== 'line' && e.type !== 'connector') tf.push('scaleY(-1)');
    if (e.rotation) tf.push('rotate(' + num(e.rotation) + 'deg)');
    return tf.join(' ');
  }
  function majElementDom(e) {
    var h = hote();
    if (!h) return;
    var node = h.querySelector('.el[data-id="' + VS.cssEchappe(e.id) + '"]');
    if (!node) return;
    node.style.left = num(e.x) + 'px';
    node.style.top = num(e.y) + 'px';
    node.style.width = num(e.w) + 'px';
    node.style.height = num(e.h) + 'px';
    node.style.transform = transformElement(e);
  }
  function majOverlay() {
    var etat = VS.etat, slide = VS.slideCourante();
    var h = hote();
    if (!h || !slide) return;
    var box = h.querySelector('.vs-selection');
    if (!box) return;
    var z = etat.zoomActuel || 1;
    var sel = VS.elementsSelectionnes();
    if (!sel.length) return;
    var boite = VS.boiteSelection(slide, etat.selection);
    if (!boite) return;
    box.style.left = (boite.x * z) + 'px';
    box.style.top = (boite.y * z) + 'px';
    box.style.width = (boite.w * z) + 'px';
    box.style.height = (boite.h * z) + 'px';
    if (sel.length === 1) box.style.transform = sel[0].rotation ? 'rotate(' + num(sel[0].rotation) + 'deg)' : '';
  }

  // ── Guides magnétiques ──────────────────────────────────────
  var calqueGuides = null;
  function afficherGuides(guides) {
    var h = hote();
    if (!h) return;
    if (calqueGuides) { calqueGuides.remove(); calqueGuides = null; }
    if (!guides || !guides.length) return;
    var z = VS.etat.zoomActuel || 1;
    calqueGuides = document.createElement('div');
    calqueGuides.className = 'vs-calque-guides';
    guides.forEach(function (g) {
      var l = document.createElement('div');
      l.className = 'guide guide-magnet ' + (g.axe === 'v' ? 'guide-v' : 'guide-h');
      if (g.axe === 'v') l.style.left = (g.pos * z) + 'px'; else l.style.top = (g.pos * z) + 'px';
      calqueGuides.appendChild(l);
    });
    calqueGuides.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:35;';
    h.appendChild(calqueGuides);
  }
  function effacerGuides() { if (calqueGuides) { calqueGuides.remove(); calqueGuides = null; } }

  function aimanter(e, x, y, deplacementMultiple) {
    var etat = VS.etat, pres = etat.pres, slide = VS.slideCourante();
    var snap = pres.settings && pres.settings.snapGrid;
    var pas = Math.max(1, num(pres.settings && pres.settings.gridSize, 10));
    var z = etat.zoomActuel || 1;
    var seuil = 6 / z;
    var guides = [];
    if (deplacementMultiple || !e) {
      if (snap) { x = Math.round(x / pas) * pas; y = Math.round(y / pas) * pas; }
      return { x: x, y: y, guides: guides };
    }
    var w = num(e.w), h = num(e.h);
    var cx = [x, x + w / 2, x + w];
    var cy = [y, y + h / 2, y + h];
    var ciblesX = [0, pres.width / 2, pres.width];
    var ciblesY = [0, pres.height / 2, pres.height];
    var ids = {};
    etat.selection.forEach(function (id) { ids[id] = true; });
    slide.elements.forEach(function (o) {
      if (ids[o.id] || o.hidden) return;
      ciblesX.push(num(o.x), num(o.x) + num(o.w) / 2, num(o.x) + num(o.w));
      ciblesY.push(num(o.y), num(o.y) + num(o.h) / 2, num(o.y) + num(o.h));
    });
    var meilleurX = null, meilleurY = null;
    cx.forEach(function (vx, i) {
      ciblesX.forEach(function (c) {
        var diff = c - vx;
        if (Math.abs(diff) <= seuil && (!meilleurX || Math.abs(diff) < Math.abs(meilleurX.diff))) meilleurX = { diff: diff, pos: c, index: i };
      });
    });
    cy.forEach(function (vy, i) {
      ciblesY.forEach(function (c) {
        var diff = c - vy;
        if (Math.abs(diff) <= seuil && (!meilleurY || Math.abs(diff) < Math.abs(meilleurY.diff))) meilleurY = { diff: diff, pos: c, index: i };
      });
    });
    if (meilleurX) { x += meilleurX.diff; guides.push({ axe: 'v', pos: meilleurX.pos }); }
    else if (snap) x = Math.round(x / pas) * pas;
    if (meilleurY) { y += meilleurY.diff; guides.push({ axe: 'h', pos: meilleurY.pos }); }
    else if (snap) y = Math.round(y / pas) * pas;
    return { x: x, y: y, guides: guides };
  }

  // ── Appui long sur une zone de texte → déplacement ──────────
  var appuiLong = null;
  var DELAI_APPUI_LONG = 450;
  var SEUIL_APPUI_LONG = 8;

  function annulerAppuiLong() {
    var a = appuiLong;
    if (!a) return;
    appuiLong = null;
    if (a.timer) clearTimeout(a.timer);
    document.removeEventListener('pointermove', a.surMove);
    document.removeEventListener('pointerup', a.surUp);
    document.removeEventListener('pointercancel', a.surCancel);
  }

  function retirerClasseAppuiLong() {
    var noeuds = document.querySelectorAll('.vs-appui-long');
    for (var i = 0; i < noeuds.length; i++) noeuds[i].classList.remove('vs-appui-long');
  }

  function demarrerAppuiLong(ev, el, dejaSelectionne) {
    annulerAppuiLong();
    var depart = { x: ev.clientX, y: ev.clientY };
    var dernier = ev;
    var appui = {
      el: el, dejaSelectionne: dejaSelectionne, pointerId: ev.pointerId,
      timer: null, surMove: null, surUp: null, surCancel: null
    };
    appui.surMove = function (e) {
      if (!appuiLong || e.pointerId !== appui.pointerId) return;
      var dist = Math.hypot(e.clientX - depart.x, e.clientY - depart.y);
      if (dist > SEUIL_APPUI_LONG) {
        // Mouvement avant la fin du délai : déplacement direct classique.
        annulerAppuiLong();
        if (!VS.etat.readOnly && !el.locked) demarrerDeplacement(e, el);
      } else {
        dernier = e;
      }
    };
    appui.surUp = function (e) {
      if (!appuiLong || e.pointerId !== appui.pointerId) return;
      var deja = appui.dejaSelectionne;
      annulerAppuiLong();
      // Clic court sur un texte déjà sélectionné : édition comme avant.
      if (deja && !VS.etat.readOnly && !el.locked && VS.elementParId(el.id)) {
        entrerEdition(el, e);
      }
    };
    appui.surCancel = function (e) {
      if (!appuiLong || e.pointerId !== appui.pointerId) return;
      annulerAppuiLong();
    };
    appui.timer = setTimeout(function () {
      if (appuiLong !== appui) return;
      if (geste) { annulerAppuiLong(); return; }
      var etat = VS.etat;
      if (etat.readOnly || el.locked || !VS.elementParId(el.id)) { annulerAppuiLong(); return; }
      var ev0 = dernier;
      annulerAppuiLong();
      var h = hote();
      var node = h && h.querySelector('.el[data-id="' + VS.cssEchappe(el.id) + '"]');
      if (node) node.classList.add('vs-appui-long');
      try { if (navigator.vibrate) navigator.vibrate(15); } catch (e) {}
      if (VS.toast) VS.toast('Déplacement activé — faites glisser la zone de texte.');
      demarrerDeplacement(ev0, el, { appuiLong: true });
    }, DELAI_APPUI_LONG);
    appuiLong = appui;
    document.addEventListener('pointermove', appui.surMove);
    document.addEventListener('pointerup', appui.surUp);
    document.addEventListener('pointercancel', appui.surCancel);
  }

  // ── Gestion pointeur ────────────────────────────────────────
  function surPointerDown(ev) {
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;
    var etat = VS.etat;
    if (!etat.pres) return;
    var h = hote();
    if (!h) return;
    // Poignées
    var poignee = ev.target.closest ? ev.target.closest('[data-poignee]') : null;
    if (poignee && etat.selection.length === 1 && !etat.readOnly) {
      var e = VS.elementParId(etat.selection[0]);
      if (!e || e.locked) return;
      ev.preventDefault();
      demarrerPoignee(ev, e, poignee.dataset.poignee);
      return;
    }
    // Gribouillage
    if (etat.outil === 'freehand' && !etat.readOnly) {
      ev.preventDefault();
      demarrerGribouillage(ev);
      return;
    }
    // Édition en cours : clic dans la zone éditable → laisser le navigateur
    if (etat.editing) {
      var cibleEdition = ev.target.closest && ev.target.closest('.en-edition, .cellule-edition');
      if (cibleEdition && h.contains(cibleEdition)) return;
      sortirEdition();
      if (!VS.slideCourante()) return;
      // le DOM vient d'être re-rendu, on retrouve la cible après le rendu
      var r = h.getBoundingClientRect();
      var z = etat.zoomActuel || 1;
      var idApres = h.querySelector('.el[data-id]');
      // On poursuit avec l'élément sous le pointeur dans le nouveau DOM
      // (on recalcule la cible plus bas).
      ev = ev;
    }
    var cible = trouverElementCible(ev);
    if (!cible) {
      // Clic dans le vide : lasso / désélection
      demarrerLasso(ev);
      return;
    }
    var el = cible.el;
    if (!el) return;
    if (etat.readOnly) {
      etat.selection = [el.id];
      if (VS.rafraichirSelection) VS.rafraichirSelection();
      return;
    }
    // Clic sur un placeholder image → ouvrir le sélecteur
    if (el.type === 'image' && !el.src && cible.node.querySelector('.image-placeholder')) {
      ev.preventDefault();
      VS.selectionner([el.id]);
      VS.commande('remplacerImage', el.id);
      return;
    }
    var dejaSelectionne = etat.selection.length === 1 && etat.selection[0] === el.id;
    var cibleDom = (ev.target && cible.node.contains(ev.target)) ? ev.target : document.elementFromPoint(ev.clientX, ev.clientY);
    var cibleTexte = cibleDom && cibleDom.closest ? cibleDom.closest('.texte-interieur') : null;
    var cibleCellule = cibleDom && cibleDom.closest ? cibleDom.closest('td') : null;
    var zoneTexte = ((el.type === 'text' || el.type === 'shape') && cibleTexte) ||
      (el.type === 'table' && cibleCellule);
    if (ev.shiftKey || ev.ctrlKey || ev.metaKey) {
      if (etat.selection.indexOf(el.id) >= 0) {
        var groupe = el.groupId ? VS.slideCourante().elements.filter(function (x) { return x.groupId === el.groupId; }).map(function (x) { return x.id; }) : [el.id];
        etat.selection = etat.selection.filter(function (id) { return groupe.indexOf(id) < 0; });
        if (VS.rafraichirSelection) VS.rafraichirSelection();
        return;
      }
      VS.selectionner([el.id], { ajouter: true, majInspecteur: false, sansRendu: true });
    } else if (etat.selection.indexOf(el.id) < 0) {
      VS.selectionner([el.id], { sansRendu: true });
    }
    if (el.locked) {
      if (VS.rafraichirSelection) VS.rafraichirSelection();
      return;
    }
    ev.preventDefault();
    // Sur une zone de texte : appui long (ou glisser) pour déplacer,
    // clic court sur un texte déjà sélectionné pour éditer.
    if (zoneTexte && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey) {
      demarrerAppuiLong(ev, el, dejaSelectionne);
      return;
    }
    demarrerDeplacement(ev, el);
  }

  function demarrerDeplacement(ev, elPrincipal, opts) {
    var etat = VS.etat, slide = VS.slideCourante();
    var depart = pointDiapo(ev);
    var sel = VS.elementsSelectionnes().filter(function (e) { return !e.locked; });
    if (!sel.length) return;
    var positions = {};
    sel.forEach(function (e) { positions[e.id] = { x: num(e.x), y: num(e.y) }; });
    if (VS.rafraichirSelection) VS.rafraichirSelection();
    geste = {
      type: 'deplacement', depart: depart, sel: sel, positions: positions,
      dx: 0, dy: 0, bouge: false, historiquePousse: false,
      appuiLong: Boolean(opts && opts.appuiLong),
      principal: elPrincipal, departPrincipal: { x: num(elPrincipal.x), y: num(elPrincipal.y) }
    };
    document.addEventListener('pointermove', surPointerMove);
    document.addEventListener('pointerup', surPointerUp);
    document.addEventListener('pointercancel', surPointerUp);
    try { ev.target.setPointerCapture && ev.target.setPointerCapture(ev.pointerId); } catch (e) {}
  }
  function demarrerPoignee(ev, e, poignee) {
    var etat = VS.etat, slide = VS.slideCourante();
    var depart = pointDiapo(ev);
    var centre = { x: num(e.x) + num(e.w) / 2, y: num(e.y) + num(e.h) / 2 };
    var angleDepart = Math.atan2(depart.y - centre.y, depart.x - centre.x) * 180 / Math.PI;
    geste = {
      type: poignee === 'rotation' ? 'rotation' : 'redimension',
      poignee: poignee, depart: depart, e: e, centre: centre, angleDepart: angleDepart,
      x0: num(e.x), y0: num(e.y), w0: Math.max(1, num(e.w)), h0: Math.max(1, num(e.h)),
      rot0: num(e.rotation), bouge: false, historiquePousse: false
    };
    document.addEventListener('pointermove', surPointerMove);
    document.addEventListener('pointerup', surPointerUp);
    try { ev.target.setPointerCapture && ev.target.setPointerCapture(ev.pointerId); } catch (err) {}
  }
  function demarrerLasso(ev) {
    var etat = VS.etat, h = hote();
    var depart = pointDiapo(ev);
    if (etat.editing) sortirEdition();
    geste = { type: 'lasso', depart: depart, bouge: false, additif: ev.shiftKey, baseSelection: etat.selection.slice() };
    var box = document.createElement('div');
    box.className = 'vs-marquee';
    h.appendChild(box);
    geste.box = box;
    document.addEventListener('pointermove', surPointerMove);
    document.addEventListener('pointerup', surPointerUp);
  }
  function demarrerGribouillage(ev) {
    var etat = VS.etat;
    var depart = pointDiapo(ev);
    var h = hote();
    var z = etat.zoomActuel || 1;
    var svgNS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + etat.pres.width + ' ' + etat.pres.height);
    svg.setAttribute('class', 'vs-trace-gribouillage');
    svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:38;';
    var chemin = document.createElementNS(svgNS, 'path');
    chemin.setAttribute('fill', 'none'); chemin.setAttribute('stroke', '#202124'); chemin.setAttribute('stroke-width', '2');
    chemin.setAttribute('stroke-linecap', 'round'); chemin.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(chemin); h.appendChild(svg);
    geste = { type: 'gribouillage', points: [depart], svg: svg, chemin: chemin, bouge: false, historiquePousse: false };
    document.addEventListener('pointermove', surPointerMove);
    document.addEventListener('pointerup', surPointerUp);
  }

  function surPointerMove(ev) {
    if (!geste) return;
    var etat = VS.etat;
    if (geste.type === 'deplacement') {
      var p = pointDiapo(ev);
      var dx = p.x - geste.depart.x, dy = p.y - geste.depart.y;
      if (Math.abs(dx) + Math.abs(dy) < 1 && !geste.bouge) return;
      if (ev.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0;
      }
      var principal = geste.principal;
      var pos = { x: geste.departPrincipal.x + dx, y: geste.departPrincipal.y + dy };
      var aim = afficherGuides;
      // aimantation
      var guides = [];
      if (geste.sel.length === 1) {
        var res = aimanter(principal, pos.x, pos.y, false);
        pos.x = res.x; pos.y = res.y; guides = res.guides;
        dx = pos.x - geste.departPrincipal.x; dy = pos.y - geste.departPrincipal.y;
      } else {
        var pres = etat.pres;
        if (pres.settings && pres.settings.snapGrid) {
          var pas = Math.max(1, num(pres.settings.gridSize, 10));
          dx = Math.round(dx / pas) * pas; dy = Math.round(dy / pas) * pas;
        }
      }
      if (!geste.bouge) {
        geste.bouge = true;
        VS.historiquePousser('déplacement');
        geste.historiquePousse = true;
      }
      afficherGuides(guides);
      geste.sel.forEach(function (e) {
        var pos0 = geste.positions[e.id];
        e.x = pos0.x + dx; e.y = pos0.y + dy;
        if ((e.type === 'line') && (e.startConnector || e.endConnector)) {
          // déplacer une ligne connectée la détache
          e.startConnector = null; e.endConnector = null;
        }
        majElementDom(e);
      });
      majOverlay();
      geste.dx = dx; geste.dy = dy;
      return;
    }
    if (geste.type === 'rotation') {
      var pr = pointDiapo(ev);
      var angle = Math.atan2(pr.y - geste.centre.y, pr.x - geste.centre.x) * 180 / Math.PI;
      var rot = geste.rot0 + (angle - geste.angleDepart);
      if (ev.shiftKey) rot = Math.round(rot / 15) * 15;
      rot = Math.round(rot * 10) / 10;
      if (!geste.bouge) { geste.bouge = true; VS.historiquePousser('rotation'); geste.historiquePousse = true; }
      geste.e.rotation = rot;
      majElementDom(geste.e);
      majOverlay();
      return;
    }
    if (geste.type === 'redimension') {
      var pm = pointDiapo(ev);
      var dxr = pm.x - geste.depart.x, dyr = pm.y - geste.depart.y;
      if (!geste.bouge) {
        if (Math.abs(dxr) + Math.abs(dyr) < 1) return;
        geste.bouge = true;
        VS.historiquePousser('redimensionnement');
        geste.historiquePousse = true;
      }
      var e = geste.e;
      var rad = geste.rot0 * Math.PI / 180;
      var cos = Math.cos(rad), sin = Math.sin(rad);
      // delta en repère local (tourné de -rot)
      var ldx = dxr * cos + dyr * sin;
      var ldy = -dxr * sin + dyr * cos;
      var w = geste.w0, h = geste.h0;
      var left = -w / 2, right = w / 2, top = -h / 2, bottom = h / 2;
      var hd = geste.poignee;
      if (hd.indexOf('w') >= 0) left += ldx;
      if (hd.indexOf('e') >= 0) right += ldx;
      if (hd.indexOf('n') >= 0) top += ldy;
      if (hd.indexOf('s') >= 0) bottom += ldy;
      var minT = 8;
      if (right - left < minT) {
        if (hd.indexOf('w') >= 0) left = right - minT; else right = left + minT;
      }
      if (bottom - top < minT) {
        if (hd.indexOf('n') >= 0) top = bottom - minT; else bottom = top + minT;
      }
      var nw = right - left, nh = bottom - top;
      if (hd.length === 2 && (ev.shiftKey || e.lockRatio) && w > 0 && h > 0) {
        var ratio = w / h;
        if (nw / nh > ratio) nw = nh * ratio; else nh = nw / ratio;
        if (hd.indexOf('w') >= 0) left = right - nw; else right = left + nw;
        if (hd.indexOf('n') >= 0) top = bottom - nh; else bottom = top + nh;
      }
      var lcx = (left + right) / 2, lcy = (top + bottom) / 2;
      var gcx = geste.centre.x + lcx * cos - lcy * sin;
      var gcy = geste.centre.y + lcx * sin + lcy * cos;
      e.w = Math.max(1, arrondi(nw, 2));
      e.h = Math.max(1, arrondi(nh, 2));
      e.x = arrondi(gcx - e.w / 2, 2);
      e.y = arrondi(gcy - e.h / 2, 2);
      majElementDom(e);
      majOverlay();
      return;
    }
    if (geste.type === 'lasso') {
      var pl = pointDiapo(ev);
      var x1 = Math.min(pl.x, geste.depart.x), y1 = Math.min(pl.y, geste.depart.y);
      var x2 = Math.max(pl.x, geste.depart.x), y2 = Math.max(pl.y, geste.depart.y);
      if (Math.abs(x2 - x1) + Math.abs(y2 - y1) < 2) return;
      geste.bouge = true;
      var z = etat.zoomActuel || 1;
      geste.box.style.left = (x1 * z) + 'px';
      geste.box.style.top = (y1 * z) + 'px';
      geste.box.style.width = ((x2 - x1) * z) + 'px';
      geste.box.style.height = ((y2 - y1) * z) + 'px';
      geste.rect = { x1: x1, y1: y1, x2: x2, y2: y2 };
      return;
    }
    if (geste.type === 'gribouillage') {
      var pg = pointDiapo(ev);
      var dernier = geste.points[geste.points.length - 1];
      if (Math.hypot(pg.x - dernier.x, pg.y - dernier.y) < 1.5) return;
      geste.points.push(pg);
      geste.bouge = true;
      var d = 'M' + geste.points.map(function (pt) { return arrondi(pt.x, 1) + ' ' + arrondi(pt.y, 1); }).join(' L');
      geste.chemin.setAttribute('d', d);
      return;
    }
  }

  function surPointerUp(ev) {
    if (!geste) return;
    document.removeEventListener('pointermove', surPointerMove);
    document.removeEventListener('pointerup', surPointerUp);
    document.removeEventListener('pointercancel', surPointerUp);
    var g = geste;
    geste = null;
    var etat = VS.etat;
    effacerGuides();
    if (g.type === 'deplacement') {
      if (g.appuiLong) retirerClasseAppuiLong();
      if (g.bouge) {
        // Arrondir les positions finales
        g.sel.forEach(function (e) { e.x = arrondi(e.x, 1); e.y = arrondi(e.y, 1); });
        VS.marquerModifie();
        if (VS.rafraichirSelection) VS.rafraichirSelection();
        if (VS.rendreFilmstrip) VS.rendreFilmstrip();
      }
      return;
    }
    if (g.type === 'rotation' || g.type === 'redimension') {
      if (g.bouge) {
        VS.marquerModifie();
        if (VS.rafraichirSelection) VS.rafraichirSelection();
        if (VS.rendreFilmstrip) VS.rendreFilmstrip();
      }
      return;
    }
    if (g.type === 'lasso') {
      if (g.box) g.box.remove();
      if (!g.bouge) {
        if (!g.additif) VS.deselectionner();
        return;
      }
      var slide = VS.slideCourante();
      if (!slide) return;
      var ids = [];
      slide.elements.forEach(function (e) {
        if (e.hidden || e.locked) return;
        var r = { x: num(e.x), y: num(e.y), w: num(e.w), h: num(e.h) };
        if (r.x < g.rect.x2 && r.x + r.w > g.rect.x1 && r.y < g.rect.y2 && r.y + r.h > g.rect.y1) ids.push(e.id);
      });
      var base = g.additif ? g.baseSelection : [];
      ids.forEach(function (id) { if (base.indexOf(id) < 0) base.push(id); });
      VS.selectionner(base);
      return;
    }
    if (g.type === 'gribouillage') {
      if (g.svg) g.svg.remove();
      if (g.bouge && g.points.length > 1 && !etat.readOnly) {
        var xs = g.points.map(function (p) { return p.x; }), ys = g.points.map(function (p) { return p.y; });
        var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
        var minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
        VS.historiquePousser('gribouillage');
        var ligne = M.creerLigne({
          x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY),
          lineType: 'freehand', points: g.points.map(function (p) { return { x: arrondi(p.x, 1), y: arrondi(p.y, 1) }; }),
          color: '#202124', width: 2
        });
        VS.slideCourante().elements.push(ligne);
        etat.outil = 'select';
        etat.selection = [ligne.id];
        VS.marquerModifie();
        if (VS.rendreTout) VS.rendreTout();
      } else {
        etat.outil = 'select';
        if (VS.rendreBarreOutils) VS.rendreBarreOutils();
      }
      return;
    }
  }

  // ── Double clic ─────────────────────────────────────────────
  function surDoubleClic(ev) {
    var etat = VS.etat;
    if (!etat.pres) return;
    if (etat.editing) return;
    var cible = trouverElementCible(ev);
    if (cible && cible.el) {
      ev.preventDefault();
      if (etat.readOnly) return;
      entrerEdition(cible.el, ev);
      return;
    }
    if (etat.readOnly) return;
    // Double-clic dans le vide : zone de texte à cet endroit
    var p = pointDiapo(ev);
    var slide = VS.slideCourante();
    if (!slide) return;
    var largeur = Math.min(420, Math.max(180, etat.pres.width - p.x - 20));
    var e = M.creerTexte('', {
      x: Math.max(0, p.x), y: Math.max(0, p.y), w: largeur, h: 60, fontSize: 24,
      fontFamily: etat.pres.theme.polices.corps || 'Roboto', color: etat.pres.theme.couleurs.texte || '#202124'
    });
    e.padding = 4;
    VS.historiquePousser('insertion de texte');
    slide.elements.push(e);
    etat.selection = [e.id];
    VS.marquerModifie();
    entrerEdition(e, null);
  }

  function surContextMenu(ev) {
    var etat = VS.etat;
    if (!etat.pres) return;
    // Un appui long sur une zone de texte ne doit pas ouvrir le menu contextuel.
    if (appuiLong || (geste && geste.appuiLong)) { ev.preventDefault(); return; }
    var cible = trouverElementCible(ev);
    if (cible && cible.el) {
      ev.preventDefault();
      if (etat.selection.indexOf(cible.el.id) < 0) VS.selectionner([cible.el.id], { sansRendu: false });
      menuContexteElement(ev.clientX, ev.clientY, cible.el);
    } else {
      ev.preventDefault();
      menuContexteVide(ev.clientX, ev.clientY);
    }
  }
  function menuContexteElement(x, y, e) {
    var etat = VS.etat, ro = etat.readOnly;
    var multi = etat.selection.length > 1;
    var items = [
      { label: 'Couper', raccourci: 'Ctrl+X', desactive: ro, action: function () { VS.commande('couper'); } },
      { label: 'Copier', raccourci: 'Ctrl+C', action: function () { VS.commande('copier'); } },
      { label: 'Coller', raccourci: 'Ctrl+V', desactive: ro || !etat.clipboard, action: function () { VS.commande('coller'); } },
      { label: 'Dupliquer', raccourci: 'Ctrl+D', desactive: ro, action: function () { VS.commande('dupliquerSelection'); } },
      { label: 'Supprimer', icone: 'trash', raccourci: 'Suppr', desactive: ro, action: function () { VS.commande('supprimerSelection'); } },
      '-',
      { label: 'Ordre', sousMenu: [
        { label: 'Mettre au premier plan', action: function () { VS.commande('ordre', 'premier'); } },
        { label: 'Avancer', action: function () { VS.commande('ordre', 'avancer'); } },
        { label: 'Reculer', action: function () { VS.commande('ordre', 'reculer'); } },
        { label: 'Mettre en arrière-plan', action: function () { VS.commande('ordre', 'arriere'); } }
      ] },
      { label: multi ? 'Grouper' : 'Grouper (sélection multiple)', desactive: ro || !multi, action: function () { VS.commande('grouper'); } },
      { label: 'Dissocier', desactive: ro || !e.groupId, action: function () { VS.commande('dissocier'); } },
      {
        label: e.locked ? 'Déverrouiller' : 'Verrouiller', icone: e.locked ? 'unlock' : 'lock', desactive: ro,
        action: function () { VS.commande('verrouiller', !e.locked); }
      },
      { label: e.hidden ? 'Afficher' : 'Masquer', icone: e.hidden ? 'eye' : 'eyeOff', desactive: ro, action: function () { VS.commande('basculerVisible'); } },
      '-',
      { label: 'Ajouter un commentaire', icone: 'comment', action: function () { VS.commande('ajouterCommentaire'); } },
      { label: 'Animer', icone: 'animation', action: function () { VS.commande('ongletInspecteur', 'animation'); } },
      { label: 'Ajouter / modifier un lien…', icone: 'link', desactive: ro, action: function () { VS.commande('modifierLien'); } }
    ];
    if (e.type === 'image') {
      items.splice(2, 0, { label: 'Remplacer l’image…', desactive: ro, action: function () { VS.commande('remplacerImage'); } });
      items.splice(3, 0, { label: 'Définir comme arrière-plan', desactive: ro, action: function () { VS.commande('imageArrierePlan'); } });
    }
    VS.ouvrirMenu(null, items, { contexte: true, x: x, y: y });
  }
  function menuContexteVide(x, y) {
    var etat = VS.etat, ro = etat.readOnly;
    var items = [
      { label: 'Coller', raccourci: 'Ctrl+V', desactive: ro || !etat.clipboard, action: function () { VS.commande('coller'); } },
      { label: 'Tout sélectionner', raccourci: 'Ctrl+A', action: function () { VS.commande('toutSelectionnerDiapo'); } },
      '-',
      { label: 'Nouvelle diapositive', icone: 'slideNew', desactive: ro, action: function () { VS.commande('nouvelleDiapo'); } },
      { label: 'Arrière-plan…', desactive: ro, action: function () { VS.commande('ongletInspecteur', 'fond'); } },
      { label: 'Modifier la transition…', action: function () { VS.commande('ongletInspecteur', 'transition'); } },
      '-',
      { label: 'Insérer une zone de texte', desactive: ro, action: function () { VS.commande('insererTexte'); } },
      { label: 'Insérer une image…', desactive: ro, action: function () { VS.commande('insererImageFichier'); } }
    ];
    VS.ouvrirMenu(null, items, { contexte: true, x: x, y: y });
  }

  // ── Raccourcis clavier ──────────────────────────────────────
  function estChampSaisie(t) {
    if (!t || !t.tagName) return false;
    var tag = t.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable;
  }
  function surKeydownGlobal(ev) {
    var etat = VS.etat;
    if (!etat.pres) return;
    if (document.querySelector('.vs-modale-fond')) return;
    if (document.querySelector('.vs-presentateur')) return;
    if (etat.editing) {
      if (ev.key === 'Escape' || (ev.ctrlKey && ev.key.toLowerCase() === 's')) surKeydownEdition(ev);
      return;
    }
    var cible = ev.target;
    var dansChamp = estChampSaisie(cible);
    var ctrl = ev.ctrlKey || ev.metaKey;
    var k = ev.key.toLowerCase();

    if (ctrl && k === 's') { ev.preventDefault(); VS.commande('enregistrer'); return; }
    if (ctrl && k === 'o') { ev.preventDefault(); VS.commande('bibliotheque'); return; }
    if (ctrl && k === 'p') { ev.preventDefault(); VS.commande('imprimer'); return; }
    if (ctrl && k === 'h') { ev.preventDefault(); VS.commande('rechercherRemplacer'); return; }
    if (ctrl && k === 'f') { ev.preventDefault(); VS.commande('rechercherRemplacer'); return; }
    if (ctrl && k === '/') { ev.preventDefault(); VS.commande('raccourcis'); return; }
    if (ev.key === 'F5') { ev.preventDefault(); VS.commande('presenter', ev.ctrlKey || ev.shiftKey ? 'courante' : 'debut'); return; }
    if (dansChamp) return;

    if (ctrl && k === 'z') { ev.preventDefault(); if (ev.shiftKey) VS.commande('retablir'); else VS.commande('annuler'); return; }
    if (ctrl && k === 'y') { ev.preventDefault(); VS.commande('retablir'); return; }
    if (ctrl && k === 'c') { if (!etat.selection.length) return; ev.preventDefault(); VS.commande('copier'); return; }
    if (ctrl && k === 'x') { if (!etat.selection.length) return; ev.preventDefault(); VS.commande('couper'); return; }
    if (ctrl && k === 'v') {
      if (etat.clipboard) { ev.preventDefault(); VS.commande('coller'); }
      return;
    }
    if (ctrl && k === 'd') { ev.preventDefault(); VS.commande(etat.selection.length ? 'dupliquerSelection' : 'dupliquerDiapo'); return; }
    if (ctrl && k === 'a') { ev.preventDefault(); VS.commande('toutSelectionnerDiapo'); return; }
    if (ctrl && k === 'm') { ev.preventDefault(); if (ev.shiftKey) VS.commande('dupliquerDiapo'); else VS.commande('nouvelleDiapo'); return; }
    if (ctrl && k === '0') { ev.preventDefault(); VS.commande('zoom', 'auto'); return; }
    if (ctrl && (k === '=' || k === '+')) { ev.preventDefault(); VS.commande('zoomPas', 1); return; }
    if (ctrl && (k === '-' || k === '_')) { ev.preventDefault(); VS.commande('zoomPas', -1); return; }
    if (ctrl && ev.altKey && k === 'g') { ev.preventDefault(); VS.commande(ev.shiftKey ? 'dissocier' : 'grouper'); return; }
    if (ctrl && (k === 'b' || k === 'i' || k === 'u')) {
      ev.preventDefault();
      VS.commande('styleTexte', k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'underline');
      return;
    }
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      if (etat.selection.length && !etat.readOnly) { ev.preventDefault(); VS.commande('supprimerSelection'); }
      return;
    }
    if (ev.key === 'Escape') {
      if (etat.outil && etat.outil !== 'select') { etat.outil = 'select'; if (VS.rendreBarreOutils) VS.rendreBarreOutils(); return; }
      if (etat.selection.length) { VS.deselectionner(); return; }
      return;
    }
    if ((ev.key === 'ArrowUp' || ev.key === 'ArrowDown' || ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
      if (etat.selection.length && !etat.readOnly) {
        ev.preventDefault();
        var pas = ev.shiftKey ? 10 : 1;
        if (ev.altKey) pas = 1;
        var dx = ev.key === 'ArrowLeft' ? -pas : ev.key === 'ArrowRight' ? pas : 0;
        var dy = ev.key === 'ArrowUp' ? -pas : ev.key === 'ArrowDown' ? pas : 0;
        VS.commande('deplacerSelection', { dx: dx, dy: dy });
      } else if (!etat.selection.length) {
        if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') { ev.preventDefault(); VS.allerDiapo(VS.indexSlideCourante() + 1); }
        if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') { ev.preventDefault(); VS.allerDiapo(VS.indexSlideCourante() - 1); }
      }
      return;
    }
    if (ev.key === 'PageDown') { ev.preventDefault(); VS.allerDiapo(VS.indexSlideCourante() + 1); return; }
    if (ev.key === 'PageUp') { ev.preventDefault(); VS.allerDiapo(VS.indexSlideCourante() - 1); return; }
    if (ev.key === 'Home' && !etat.selection.length) { ev.preventDefault(); VS.allerDiapo(0); return; }
    if (ev.key === 'End' && !etat.selection.length) { ev.preventDefault(); VS.allerDiapo(etat.pres.slides.length - 1); return; }
    if (ev.key === 'Enter' && etat.selection.length === 1 && !etat.readOnly) {
      var seul = VS.elementSelectionne();
      if (seul && (seul.type === 'text' || seul.type === 'shape' || seul.type === 'table')) {
        ev.preventDefault(); entrerEdition(seul);
      }
      return;
    }
    if (ev.key === 'F2' && etat.selection.length === 1 && !etat.readOnly) {
      ev.preventDefault();
      var e2 = VS.elementSelectionne();
      if (e2) entrerEdition(e2);
      return;
    }
    if ((k === 't') && !ctrl && !ev.altKey && !etat.readOnly) {
      ev.preventDefault(); VS.commande('insererTexte'); return;
    }
  }

  // ── Collage système (images / texte) ────────────────────────
  function surPasteDocument(ev) {
    var etat = VS.etat;
    if (!etat.pres || etat.editing || etat.readOnly) return;
    if (document.querySelector('.vs-modale-fond')) return;
    if (estChampSaisie(ev.target)) return;
    var cd = ev.clipboardData;
    if (!cd) return;
    if (etat.clipboard && etat.clipboard.type) return; // géré par raccourci interne
    var fichiers = cd.files;
    if (fichiers && fichiers.length) {
      ev.preventDefault();
      Array.prototype.forEach.call(fichiers, function (f) {
        if (/^image\//.test(f.type)) VS.commande('insererFichierImage', f);
        else if (/^video\//.test(f.type)) VS.commande('insererFichierMedia', { fichier: f, type: 'video' });
        else if (/^audio\//.test(f.type)) VS.commande('insererFichierMedia', { fichier: f, type: 'audio' });
      });
      return;
    }
    var txt = cd.getData('text/plain');
    if (txt) {
      ev.preventDefault();
      VS.commande('collerTexte', txt);
    }
  }

  // ── Glisser-déposer de fichiers sur le canvas ───────────────
  function surDragOver(ev) {
    if (!VS.etat.pres) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'copy';
  }
  function surDrop(ev) {
    if (!VS.etat.pres || VS.etat.readOnly) return;
    ev.preventDefault();
    var fichiers = Array.prototype.slice.call(ev.dataTransfer.files || []);
    if (!fichiers.length) return;
    fichiers.forEach(function (f) {
      if (/^image\//.test(f.type)) VS.commande('insererFichierImage', f);
      else if (/^video\//.test(f.type)) VS.commande('insererFichierMedia', { fichier: f, type: 'video' });
      else if (/^audio\//.test(f.type)) VS.commande('insererFichierMedia', { fichier: f, type: 'audio' });
      else if (/\.pptx?m?$|\.odp$/i.test(f.name)) VS.commande('importerFichier', f);
    });
  }

  // ── Initialisation des écouteurs ────────────────────────────
  VS.initialiserInteractionsCanvas = function () {
    var h = hote();
    if (h && !h.dataset.ecouteurs) {
      h.dataset.ecouteurs = '1';
      h.addEventListener('pointerdown', surPointerDown);
      h.addEventListener('dblclick', surDoubleClic);
      h.addEventListener('contextmenu', surContextMenu);
      h.addEventListener('input', surInputEdition);
      h.addEventListener('keydown', surKeydownEdition);
      h.addEventListener('paste', surPasteEdition);
    }
    var zone = $('vs-zone-canvas');
    if (zone && !zone.dataset.ecouteurs) {
      zone.dataset.ecouteurs = '1';
      zone.addEventListener('dragover', surDragOver);
      zone.addEventListener('drop', surDrop);
    }
    if (!window.__vsEcouteursGlobaux) {
      window.__vsEcouteursGlobaux = true;
      document.addEventListener('keydown', surKeydownGlobal);
      document.addEventListener('paste', surPasteDocument);
      document.addEventListener('selectionchange', memoriserSelectionEdition);
      document.addEventListener('mousedown', function (ev) {
        if (!VS.etat.editing) return;
        if (!ev.target.closest) return;
        if (ev.target.closest('#vs-diapositive-active')) {
          // clic sur un autre élément / vide : géré par pointerdown
          return;
        }
        if (ev.target.closest('#vs-barre-outils') || ev.target.closest('#vs-inspecteur') ||
            ev.target.closest('.vs-menu-popup') || ev.target.closest('.vs-modale-fond') ||
            ev.target.closest('#vs-menus') || ev.target.closest('#vs-notes-champ')) return;
        sortirEdition();
      }, true);
    }
  };
  VS.mettreAJourOverlay = majOverlay;
})();
