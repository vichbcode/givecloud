// ════════════════════════════════════════════════════════════════
// VSlide — interface : menus, barre d'outils, filmstrip, canvas
// ════════════════════════════════════════════════════════════════
(function () {
  'use strict';
  var VS = window.VS;
  var U = VS.util, M = VS.M, R = VS.R;
  var $ = U.$, esc = U.esc, ic = VS.icone;

  function action(cmd, arg) { return function () { VS.commande(cmd, arg); }; }
  function selTexte() {
    var e = VS.elementSelectionne();
    return e && (e.type === 'text' || e.type === 'shape');
  }
  function selImages() { return VS.elementsSelectionnes().filter(function (e) { return e.type === 'image'; }); }
  function selTable() { return VS.elementSelectionne() && VS.elementSelectionne().type === 'table' ? VS.elementSelectionne() : null; }
  function selLigne() { var e = VS.elementSelectionne(); return e && e.type === 'line' ? e : null; }
  function selChart() { var e = VS.elementSelectionne(); return e && e.type === 'chart' ? e : null; }
  function selDiagram() { var e = VS.elementSelectionne(); return e && e.type === 'diagram' ? e : null; }

  // ── Définition des menus ────────────────────────────────────
  function itemsMenu(nom) {
    var etat = VS.etat, pres = etat.pres, ro = etat.readOnly;
    var e = VS.elementSelectionne();
    var slides = pres ? pres.slides.length : 0;
    var idx = VS.indexSlideCourante();
    var slide = VS.slideCourante();
    var aSel = etat.selection.length > 0;
    if (nom === 'fichier') {
      return [
        { label: 'Nouvelle présentation', icone: 'slideNew', action: action('nouvelle') },
        { label: 'Nouveau', sousMenu: [
          { label: 'Présentation vierge', action: action('nouvelle') },
          { label: 'Modèle scolaire', action: action('nouveauModele', 'scolaire') },
          { label: 'Modèle pitch professionnel', action: action('nouveauModele', 'pitch') }
        ] },
        { label: 'Ouvrir…', icone: 'folderOpen', raccourci: 'Ctrl+O', action: action('bibliotheque') },
        { label: 'Importer…', icone: 'upload', action: action('importer') },
        { label: 'Importer des diapositives…', action: action('importerDiapositives') },
        '-',
        { label: 'Enregistrer', icone: 'save', raccourci: 'Ctrl+S', desactive: ro, action: action('enregistrer') },
        { label: 'Créer une copie', action: action('dupliquerPresentation') },
        { label: 'Enregistrer une version', desactive: ro, action: action('enregistrerVersion') },
        { label: 'Historique des versions', icone: 'clock', action: action('historiqueVersions') },
        { label: 'Renommer…', action: action('renommerPresentation') },
        '-',
        { label: 'Télécharger', icone: 'download', sousMenu: [
          { label: 'Microsoft PowerPoint (.pptx)', action: action('exporter', 'pptx') },
          { label: 'OpenDocument (.odp)', action: action('exporter', 'odp') },
          { label: 'Document PDF (.pdf)', action: action('exporter', 'pdf') },
          { label: 'Image PNG (.png)', action: action('exporter', 'png') },
          { label: 'Image JPEG (.jpg)', action: action('exporter', 'jpg') },
          { label: 'Image vectorielle SVG (.svg)', action: action('exporter', 'svg') },
          { label: 'Page web (.html)', action: action('exporter', 'html') },
          { label: 'Texte brut (.txt)', action: action('exporter', 'txt') },
          { label: 'Format VSlide (.vslide.json)', action: action('exporter', 'json') }
        ] },
        { label: 'Imprimer', icone: 'print', raccourci: 'Ctrl+P', action: action('imprimer') },
        '-',
        { label: 'Préférences…', icone: 'settings', action: action('preferences') },
        { label: 'Fermer', action: action('fermerFenetre') }
      ];
    }
    if (nom === 'edition') {
      return [
        { label: 'Annuler', icone: 'undo', raccourci: 'Ctrl+Z', desactive: ro || !etat.historique.undo.length, action: action('annuler') },
        { label: 'Rétablir', icone: 'redo', raccourci: 'Ctrl+Y', desactive: ro || !etat.historique.redo.length, action: action('retablir') },
        '-',
        { label: 'Couper', raccourci: 'Ctrl+X', desactive: ro || !aSel, action: action('couper') },
        { label: 'Copier', raccourci: 'Ctrl+C', desactive: !aSel, action: action('copier') },
        { label: 'Coller', raccourci: 'Ctrl+V', desactive: ro || !etat.clipboard, action: action('coller') },
        { label: 'Dupliquer', raccourci: 'Ctrl+D', desactive: ro || !aSel, action: action('dupliquerSelection') },
        { label: 'Supprimer', icone: 'trash', raccourci: 'Suppr', desactive: ro || !aSel, action: action('supprimerSelection') },
        '-',
        { label: 'Tout sélectionner', raccourci: 'Ctrl+A', action: action('toutSelectionner') },
        { label: 'Tout sélectionner dans la diapositive', desactive: !slide || !slide.elements.length, action: action('toutSelectionnerDiapo') },
        '-',
        { label: 'Rechercher et remplacer', icone: 'replace', raccourci: 'Ctrl+H', action: action('rechercherRemplacer') }
      ];
    }
    if (nom === 'affichage') {
      return [
        { label: 'Lancer la présentation', icone: 'play', raccourci: 'Ctrl+F5', action: action('presenter', 'debut') },
        { label: 'Mode présentateur', icone: 'present', action: action('presenter', 'presentateur') },
        { label: 'Depuis la diapositive actuelle', action: action('presenter', 'courante') },
        '-',
        { label: 'Volet des diapositives', coche: etat.filmstripVisible, action: action('basculerFilmstrip') },
        { label: 'Inspecteur de format', coche: etat.inspecteurVisible, action: action('basculerInspecteur') },
        '-',
        { label: 'Afficher la grille', coche: Boolean(pres && pres.settings.showGrid), action: action('basculerReglage', 'showGrid') },
        { label: 'Aligner sur la grille', coche: Boolean(pres && pres.settings.snapGrid), action: action('basculerReglage', 'snapGrid') },
        { label: 'Afficher les guides', coche: Boolean(pres && pres.settings.showGuides), action: action('basculerReglage', 'showGuides') },
        '-',
        { label: 'Zoom', icone: 'search', sousMenu: [
          { label: 'Ajuster à la fenêtre', raccourci: 'Ctrl+0', coche: etat.zoom === 'auto', action: action('zoom', 'auto') },
          { label: '50 %', coche: etat.zoom === 50, action: action('zoom', 50) },
          { label: '75 %', coche: etat.zoom === 75, action: action('zoom', 75) },
          { label: '100 %', coche: etat.zoom === 100, action: action('zoom', 100) },
          { label: '125 %', coche: etat.zoom === 125, action: action('zoom', 125) },
          { label: '150 %', coche: etat.zoom === 150, action: action('zoom', 150) },
          { label: '200 %', coche: etat.zoom === 200, action: action('zoom', 200) }
        ] }
      ];
    }
    if (nom === 'insertion') {
      var layouts = M.LAYOUTS.map(function (l) {
        return { label: l.nom, action: action('nouvelleDiapoLayout', l.id) };
      });
      return [
        { label: 'Nouvelle diapositive', icone: 'slideNew', raccourci: 'Ctrl+M', desactive: ro, action: action('nouvelleDiapo') },
        { label: 'Nouvelle diapositive avec disposition', sousMenu: layouts },
        { label: 'Modèle de diapositive', sousMenu: M.MODELES.map(function (m) {
            return { label: m.nom, action: action('insererModeleDiapo', m.id) };
          }) },
        { label: 'Composant', sousMenu: M.COMPOSANTS.map(function (c) {
            return { label: c.nom, action: action('insererComposant', c.id) };
          }) },
        '-',
        { label: 'Zone de texte', icone: 'text', raccourci: 'T', desactive: ro, action: action('insererTexte') },
        { label: 'Image', icone: 'image', sousMenu: [
          { label: 'Importer une image…', action: action('insererImageFichier') },
          { label: 'Par URL…', action: action('insererImageUrl') },
          { label: 'Définir comme arrière-plan…', action: action('imageArrierePlan') }
        ] },
        { label: 'Forme', icone: 'shape', sousMenu: [
          { label: 'Formes…', action: action('ouvrirFormes') }
        ] },
        { label: 'Ligne', icone: 'line', sousMenu: [
          { label: 'Ligne', action: action('insererLigne', 'line') },
          { label: 'Flèche', action: action('insererFleche') },
          { label: 'Connecteur droit', action: action('insererLigne', 'connector') },
          { label: 'Connecteur coudé', action: action('insererLigne', 'elbow') },
          { label: 'Connecteur courbe', action: action('insererLigne', 'curved') },
          { label: 'Courbe', action: action('insererLigne', 'curve') },
          { label: 'Gribouillage', action: action('insererLigne', 'freehand') }
        ] },
        { label: 'Tableau', icone: 'table', action: action('ouvrirTableau') },
        { label: 'Graphique', icone: 'chart', sousMenu: [
          { label: 'Colonnes', action: action('insererGraphique', 'column') },
          { label: 'Barres', action: action('insererGraphique', 'bar') },
          { label: 'Courbes', action: action('insererGraphique', 'line') },
          { label: 'Aires', action: action('insererGraphique', 'area') },
          { label: 'Secteurs', action: action('insererGraphique', 'pie') },
          { label: 'Anneau', action: action('insererGraphique', 'doughnut') },
          { label: 'Nuage de points', action: action('insererGraphique', 'scatter') }
        ] },
        { label: 'Diagramme', icone: 'diagram', sousMenu: [
          { label: 'Processus', action: action('insererDiagramme', 'process') },
          { label: 'Cycle', action: action('insererDiagramme', 'cycle') },
          { label: 'Hiérarchie', action: action('insererDiagramme', 'hierarchy') },
          { label: 'Relation', action: action('insererDiagramme', 'relation') },
          { label: 'Chronologie', action: action('insererDiagramme', 'timeline') },
          { label: 'Grille', action: action('insererDiagramme', 'grid') }
        ] },
        { label: 'Vidéo', icone: 'video', sousMenu: [
          { label: 'Rechercher une vidéo (URL)…', action: action('insererVideoUrl') },
          { label: 'Importer une vidéo…', action: action('insererMediaFichier', 'video') }
        ] },
        { label: 'Audio', icone: 'audio', sousMenu: [
          { label: 'URL audio…', action: action('insererAudioUrl') },
          { label: 'Importer un audio…', action: action('insererMediaFichier', 'audio') }
        ] },
        { label: 'Caméra', icone: 'camera', action: action('insererCamera') },
        '-',
        { label: 'Commentaire', icone: 'comment', action: action('ajouterCommentaire') },
        { label: 'Caractères spéciaux', action: action('caracteresSpeciaux') }
      ];
    }
    if (nom === 'format') {
      var style = e || {};
      var txt = selTexte();
      return [
        { label: 'Texte', sousMenu: [
          { label: 'Gras', raccourci: 'Ctrl+B', coche: Boolean(txt && e.bold), desactive: ro || !txt, action: action('styleTexte', 'bold') },
          { label: 'Italique', raccourci: 'Ctrl+I', coche: Boolean(txt && e.italic), desactive: ro || !txt, action: action('styleTexte', 'italic') },
          { label: 'Souligné', raccourci: 'Ctrl+U', coche: Boolean(txt && e.underline), desactive: ro || !txt, action: action('styleTexte', 'underline') },
          { label: 'Barré', coche: Boolean(txt && e.strike), desactive: ro || !txt, action: action('styleTexte', 'strike') },
          { label: 'Exposant', coche: Boolean(txt && e.superscript), desactive: ro || !txt, action: action('styleTexte', 'superscript') },
          { label: 'Indice', coche: Boolean(txt && e.subscript), desactive: ro || !txt, action: action('styleTexte', 'subscript') },
          '-',
          { label: 'Couleur du texte…', desactive: ro || !txt, action: action('menuCouleurTexte') },
          { label: 'Surlignage…', desactive: ro || !txt, action: action('menuSurlignage') },
          '-',
          { label: 'Liste à puces', coche: Boolean(txt && e.bullet), desactive: ro || !txt, action: action('liste', 'ul') },
          { label: 'Liste numérotée', desactive: ro || !txt, action: action('liste', 'ol') },
          { label: 'Retirer les puces', desactive: ro || !txt, action: action('liste', 'none') },
          '-',
          { label: 'Interligne 1,0', action: action('interligne', 1) },
          { label: 'Interligne 1,15', action: action('interligne', 1.15) },
          { label: 'Interligne 1,5', action: action('interligne', 1.5) },
          { label: 'Interligne 2,0', action: action('interligne', 2) }
        ] },
        { label: 'Alignement', sousMenu: [
          { label: 'Aligner à gauche', coche: Boolean(txt && e.align === 'left'), desactive: ro || !txt, action: action('alignementTexte', 'left') },
          { label: 'Centrer', coche: Boolean(txt && e.align === 'center'), desactive: ro || !txt, action: action('alignementTexte', 'center') },
          { label: 'Aligner à droite', coche: Boolean(txt && e.align === 'right'), desactive: ro || !txt, action: action('alignementTexte', 'right') },
          { label: 'Justifier', coche: Boolean(txt && e.align === 'justify'), desactive: ro || !txt, action: action('alignementTexte', 'justify') },
          '-',
          { label: 'Haut', coche: Boolean(txt && e.valign === 'top'), desactive: ro || !txt, action: action('alignementVertical', 'top') },
          { label: 'Milieu', coche: Boolean(txt && e.valign === 'middle'), desactive: ro || !txt, action: action('alignementVertical', 'middle') },
          { label: 'Bas', coche: Boolean(txt && e.valign === 'bottom'), desactive: ro || !txt, action: action('alignementVertical', 'bottom') }
        ] },
        { label: 'Styles Word Art', sousMenu: [
          { label: 'Aucun', action: action('wordArt', '') },
          { label: 'Ombre', action: action('wordArt', 'ombre') },
          { label: 'Néon', action: action('wordArt', 'neon') },
          { label: 'Doré', action: action('wordArt', 'dore') },
          { label: 'Contour', action: action('wordArt', 'contour') },
          { label: 'Dégradé', action: action('wordArt', 'degrade') }
        ] },
        '-',
        { label: 'Remplissage…', icone: 'paint', desactive: ro || !aSel, action: action('menuRemplissage') },
        { label: 'Bordure…', desactive: ro || !aSel, action: action('menuBordure') },
        { label: 'Ajouter / modifier un lien…', icone: 'link', desactive: ro || !aSel, action: action('modifierLien') },
        '-',
        { label: 'Format de l’élément', desactive: !aSel, action: action('ongletInspecteur', 'format') },
        { label: 'Position et taille', desactive: !aSel, action: action('ongletInspecteur', 'position') },
        { label: 'Animation', action: action('ongletInspecteur', 'animation') },
        { label: 'Effacer la mise en forme', desactive: ro || !aSel, action: action('effacerMiseEnForme') }
      ];
    }
    if (nom === 'diapositive') {
      return [
        { label: 'Nouvelle diapositive', icone: 'slideNew', raccourci: 'Ctrl+M', desactive: ro, action: action('nouvelleDiapo') },
        { label: 'Dupliquer la diapositive', icone: 'duplicate', desactive: ro || !slide, action: action('dupliquerDiapo') },
        { label: 'Supprimer la diapositive', icone: 'trash', desactive: ro || slides <= 1, action: action('supprimerDiapo') },
        { label: 'Ignorer la diapositive', coche: Boolean(slide && slide.ignore), desactive: ro || !slide, action: action('basculerIgnoreDiapo') },
        '-',
        { label: 'Déplacer', sousMenu: [
          { label: 'Vers le haut', icone: 'up', desactive: ro || idx <= 0, action: action('deplacerDiapo', 'haut') },
          { label: 'Vers le bas', icone: 'down', desactive: ro || idx >= slides - 1, action: action('deplacerDiapo', 'bas') },
          { label: 'Au début', icone: 'first', desactive: ro || idx <= 0, action: action('deplacerDiapo', 'debut') },
          { label: 'À la fin', icone: 'last', desactive: ro || idx >= slides - 1, action: action('deplacerDiapo', 'fin') }
        ] },
        { label: 'Appliquer une disposition', icone: 'layout', desactive: ro, sousMenu: M.LAYOUTS.map(function (l) {
            return { label: l.nom, coche: Boolean(slide && slide.layout === l.id), action: action('appliquerDisposition', l.id) };
          }) },
        { label: 'Changer le thème', icone: 'theme', action: action('ongletInspecteur', 'theme') },
        { label: 'Arrière-plan', desactive: ro, action: action('ongletInspecteur', 'fond') },
        '-',
        { label: 'Modifier la transition', icone: 'transition', action: action('ongletInspecteur', 'transition') },
        { label: 'Animer', icone: 'animation', action: action('ongletInspecteur', 'animation') },
        '-',
        { label: 'Section', sousMenu: [
          { label: 'Définir le début d’une section…', desactive: ro, action: action('definirSection') },
          { label: 'Retirer la section', desactive: ro || !(slide && slide.section), action: action('retirerSection') }
        ] },
        '-',
        { label: 'Lancer la présentation', icone: 'play', action: action('presenter', 'debut') },
        { label: 'Présenter à partir de cette diapositive', action: action('presenter', 'courante') }
      ];
    }
    if (nom === 'organiser') {
      var multi = VS.elementsSelectionnes().length > 1;
      return [
        { label: 'Grouper', icone: 'group', raccourci: 'Ctrl+Alt+G', desactive: ro || !multi, action: action('grouper') },
        { label: 'Dissocier', icone: 'ungroup', raccourci: 'Ctrl+Alt+Maj+G', desactive: ro || !VS.elementsSelectionnes().some(function (x) { return x.groupId; }), action: action('dissocier') },
        '-',
        { label: 'Ordre', sousMenu: [
          { label: 'Mettre au premier plan', icone: 'bringFront', desactive: ro || !aSel, action: action('ordre', 'premier') },
          { label: 'Avancer', icone: 'forward', desactive: ro || !aSel, action: action('ordre', 'avancer') },
          { label: 'Reculer', icone: 'backward', desactive: ro || !aSel, action: action('ordre', 'reculer') },
          { label: 'Mettre en arrière-plan', icone: 'sendBack', desactive: ro || !aSel, action: action('ordre', 'arriere') }
        ] },
        { label: 'Aligner', sousMenu: [
          { label: 'À gauche', action: action('aligner', 'gauche') },
          { label: 'Au centre (horizontal)', action: action('aligner', 'centreH') },
          { label: 'À droite', action: action('aligner', 'droite') },
          { label: 'En haut', action: action('aligner', 'haut') },
          { label: 'Au milieu (vertical)', action: action('aligner', 'centreV') },
          { label: 'En bas', action: action('aligner', 'bas') },
          '-',
          { label: 'Au centre de la diapositive', action: action('aligner', 'centreDiapo') }
        ] },
        { label: 'Répartir', sousMenu: [
          { label: 'Horizontalement', action: action('repartir', 'h') },
          { label: 'Verticalement', action: action('repartir', 'v') }
        ] },
        { label: 'Faire pivoter', icone: 'rotate', sousMenu: [
          { label: '90° dans le sens horaire', action: action('pivoter', 90) },
          { label: '90° dans le sens antihoraire', action: action('pivoter', -90) },
          { label: '180°', action: action('pivoter', 180) },
          { label: 'Retourner horizontalement', action: action('retourner', 'h') },
          { label: 'Retourner verticalement', action: action('retourner', 'v') }
        ] },
        '-',
        { label: 'Verrouiller', icone: 'lock', desactive: ro || !aSel, action: action('verrouiller', true) },
        { label: 'Déverrouiller', icone: 'unlock', desactive: ro || !VS.elementsSelectionnes().some(function (x) { return x.locked; }), action: action('verrouiller', false) },
        { label: 'Afficher / masquer', icone: 'eye', desactive: ro || !aSel, action: action('basculerVisible') }
      ];
    }
    if (nom === 'outils') {
      return [
        { label: 'Vérifier l’orthographe', icone: 'spell', action: action('verifierOrthographe') },
        { label: 'Nombre de mots', icone: 'wordcount', action: action('nombreDeMots') },
        { label: 'Rechercher et remplacer', icone: 'replace', raccourci: 'Ctrl+H', action: action('rechercherRemplacer') },
        '-',
        { label: 'Préférences…', icone: 'settings', action: action('preferences') },
        { label: 'Raccourcis clavier', icone: 'help', raccourci: 'Ctrl+/', action: action('raccourcis') }
      ];
    }
    if (nom === 'aide') {
      return [
        { label: 'Raccourcis clavier', icone: 'help', action: action('raccourcis') },
        { label: 'À propos de VSlide', action: action('aPropos') },
        { label: 'Guide d’utilisation', action: action('guide') }
      ];
    }
    return [];
  }
  var MENUS = [
    { id: 'fichier', label: 'Fichier' },
    { id: 'edition', label: 'Édition' },
    { id: 'affichage', label: 'Affichage' },
    { id: 'insertion', label: 'Insertion' },
    { id: 'format', label: 'Format' },
    { id: 'diapositive', label: 'Diapositive' },
    { id: 'organiser', label: 'Organiser' },
    { id: 'outils', label: 'Outils' },
    { id: 'aide', label: 'Aide' }
  ];
  function rendreMenus() {
    var nav = $('vs-menus');
    if (!nav) return;
    nav.innerHTML = '';
    MENUS.forEach(function (m) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'vs-menu-btn'; b.textContent = m.label;
      b.dataset.menu = m.id;
      b.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var etaitOuvert = b.classList.contains('ouvert');
        VS.fermerMenus();
        if (etaitOuvert) return;
        VS.ouvrirMenu(b, itemsMenu(m.id), { enDessous: true, focus: true });
        b.classList.add('ouvert');
      });
      nav.appendChild(b);
    });
  }
  VS.rendreMenus = rendreMenus;
  VS.itemsMenu = itemsMenu;

  // ── Menus de couleurs ───────────────────────────────────────
  function ouvrirMenuCouleur(ancre, opts) {
    opts = opts || {};
    var items = [];
    if (opts.aucun) {
      items.push({ label: opts.aucun, icone: 'close', action: function () { opts.surChoix('none'); } });
      items.push('-');
    }
    var wrap = VS.nuancier(opts.valeur || '#000000', function (c) {
      VS.fermerMenus();
      opts.surChoix(c);
    });
    items.push({ html: '<div class="vs-menu-titre" style="padding-top:6px">' + esc(opts.titre || 'Couleurs') + '</div>' });
    items.push({ element: wrap });
    VS.ouvrirMenu(ancre, items, { enDessous: true });
    var pop = document.querySelector('.vs-menu-popup');
    if (pop) pop.style.minWidth = '236px';
  }
  VS.ouvrirMenuCouleur = ouvrirMenuCouleur;

  // ── Barre d'outils ──────────────────────────────────────────
  function btnOutil(attrs, icone, titre, extraClasse) {
    var a = Object.keys(attrs).map(function (k) { return ' data-' + k + '="' + esc(attrs[k]) + '"'; }).join('');
    return '<button type="button" class="vs-outil' + (extraClasse ? ' ' + extraClasse : '') + '" title="' + esc(titre) + '" aria-label="' + esc(titre) + '"' + a + '>' +
      (typeof icone === 'string' && icone.indexOf('<svg') === 0 ? icone : ic(icone)) + '</button>';
  }
  function selectOutil(attrs, options, titre) {
    var a = Object.keys(attrs).map(function (k) { return ' data-' + k + '="' + esc(attrs[k]) + '"'; }).join('');
    return '<select class="vs-toolbar-select" title="' + esc(titre || '') + '"' + a + '>' +
      options.map(function (o) { return '<option value="' + esc(o.v) + '"' + (o.sel ? ' selected' : '') + '>' + esc(o.t) + '</option>'; }).join('') + '</select>';
  }
  function rendreBarreOutils() {
    var bar = $('vs-barre-outils');
    if (!bar) return;
    var etat = VS.etat, ro = etat.readOnly;
    var sel = VS.elementsSelectionnes();
    var e = VS.elementSelectionne();
    var html = '';
    html += btnOutil({ action: 'annuler' }, 'undo', 'Annuler (Ctrl+Z)');
    html += btnOutil({ action: 'retablir' }, 'redo', 'Rétablir (Ctrl+Y)');
    html += btnOutil({ action: 'imprimer' }, 'print', 'Imprimer (Ctrl+P)');
    html += btnOutil({ action: 'peindre' }, 'paint', 'Reproduire la mise en forme');
    html += '<span class="vs-sep"></span>';
    html += btnOutil({ action: 'select' }, 'cursor', 'Sélectionner (Esc)', etat.outil === 'select' ? 'actif' : '');
    html += btnOutil({ action: 'insererTexte' }, 'text', 'Zone de texte (T)', etat.outil === 'text' ? 'actif' : '');
    html += btnOutil({ action: 'insererImageFichier' }, 'image', 'Insérer une image');
    html += btnOutil({ action: 'ouvrirFormes', menu: '1' }, 'shape' + '<svg class="chevron" viewBox="0 0 24 24" fill="currentColor"><path d="M7 10l5 5 5-5z"/></svg>', 'Forme');
    html += btnOutil({ action: 'menuLigne', menu: '1' }, 'line' + '<svg class="chevron" viewBox="0 0 24 24" fill="currentColor"><path d="M7 10l5 5 5-5z"/></svg>', 'Ligne');
    html += btnOutil({ action: 'ajouterCommentaire' }, 'comment', 'Ajouter un commentaire');
    html += '<span class="vs-sep"></span>';

    var txt = selTexte();
    if (txt || (etat.editing && VS.elementParId(etat.editing.id))) {
      var te = e || VS.elementParId(etat.editing.id);
      if (!te) te = {};
      var polices = M.cataloguePolices().map(function (p) {
        return { v: p.nom, t: p.nom, sel: (te.fontFamily || 'Roboto') === p.nom };
      });
      html += selectOutil({ 'select-action': 'fontFamily' }, polices, 'Police');
      html += '<input type="number" class="vs-toolbar-input" data-select-action="fontSize" min="6" max="500" step="1" value="' + Math.round(U.num(te.fontSize, 18)) + '" title="Taille de police" aria-label="Taille de police">';
      html += btnOutil({ action: 'styleTexte', arg: 'bold' }, 'bold', 'Gras (Ctrl+B)', te.bold ? 'actif' : '');
      html += btnOutil({ action: 'styleTexte', arg: 'italic' }, 'italic', 'Italique (Ctrl+I)', te.italic ? 'actif' : '');
      html += btnOutil({ action: 'styleTexte', arg: 'underline' }, 'underline', 'Souligné (Ctrl+U)', te.underline ? 'actif' : '');
      html += btnOutil({ action: 'menuCouleurTexte' }, 'colorText' + '<svg class="chevron" viewBox="0 0 24 24" fill="currentColor"><path d="M7 10l5 5 5-5z"/></svg>', 'Couleur du texte');
      html += btnOutil({ action: 'menuSurlignage' }, 'highlight' + '<svg class="chevron" viewBox="0 0 24 24" fill="currentColor"><path d="M7 10l5 5 5-5z"/></svg>', 'Surlignage');
      html += btnOutil({ action: 'menuAlignement', menu: '1' }, 'alignLeft' + '<svg class="chevron" viewBox="0 0 24 24" fill="currentColor"><path d="M7 10l5 5 5-5z"/></svg>', 'Alignement');
      html += btnOutil({ action: 'liste', arg: 'ul' }, 'listBullet', 'Liste à puces');
      html += btnOutil({ action: 'menuInterligne', menu: '1' }, 'lineSpacing' + '<svg class="chevron" viewBox="0 0 24 24" fill="currentColor"><path d="M7 10l5 5 5-5z"/></svg>', 'Interligne');
      html += '<span class="vs-sep"></span>';
    }
    if (e && e.type === 'shape') {
      html += btnOutil({ action: 'menuRemplissage' }, 'paint' + '<svg class="chevron" viewBox="0 0 24 24" fill="currentColor"><path d="M7 10l5 5 5-5z"/></svg>', 'Remplissage');
      html += btnOutil({ action: 'menuBordure' }, 'format' + '<svg class="chevron" viewBox="0 0 24 24" fill="currentColor"><path d="M7 10l5 5 5-5z"/></svg>', 'Bordure');
      html += '<span class="vs-sep"></span>';
    }
    if (e && e.type === 'line') {
      html += btnOutil({ action: 'menuBordure' }, 'line' + '<svg class="chevron" viewBox="0 0 24 24" fill="currentColor"><path d="M7 10l5 5 5-5z"/></svg>', 'Couleur et épaisseur du trait');
      html += '<span class="vs-sep"></span>';
    }
    if (e && e.type === 'image') {
      html += btnOutil({ action: 'remplacerImage' }, 'image', 'Remplacer l’image');
      html += btnOutil({ action: 'menuMasqueImage', menu: '1' }, 'crop', 'Masque / recadrer');
      html += btnOutil({ action: 'menuRemplissage' }, 'paint' + '<svg class="chevron" viewBox="0 0 24 24" fill="currentColor"><path d="M7 10l5 5 5-5z"/></svg>', 'Remplissage');
      html += '<span class="vs-sep"></span>';
    }
    if (e && e.type === 'table') {
      html += btnOutil({ action: 'tableauLigne', arg: 'ajouter' }, 'plus', 'Ajouter une ligne');
      html += btnOutil({ action: 'tableauColonne', arg: 'ajouter' }, 'table', 'Ajouter une colonne');
      html += btnOutil({ action: 'tableauLigne', arg: 'supprimer' }, 'minus', 'Supprimer la ligne');
      html += btnOutil({ action: 'menuTableau', menu: '1' }, 'more', 'Plus d’options de tableau');
      html += '<span class="vs-sep"></span>';
    }
    if (e && (e.type === 'chart' || e.type === 'diagram' || e.type === 'video' || e.type === 'audio' || e.type === 'camera')) {
      html += btnOutil({ action: 'ongletInspecteur', arg: 'format' }, 'settings', 'Modifier les données');
      html += '<span class="vs-sep"></span>';
    }
    html += '<span class="vs-toolbar-pousse"></span>';
    html += btnOutil({ action: 'annulerZoom' }, 'minus', 'Zoom arrière');
    var zooms = [
      { v: 'auto', t: 'Ajuster', sel: etat.zoom === 'auto' },
      { v: '50', t: '50 %', sel: etat.zoom === 50 },
      { v: '75', t: '75 %', sel: etat.zoom === 75 },
      { v: '100', t: '100 %', sel: etat.zoom === 100 },
      { v: '125', t: '125 %', sel: etat.zoom === 125 },
      { v: '150', t: '150 %', sel: etat.zoom === 150 },
      { v: '200', t: '200 %', sel: etat.zoom === 200 }
    ];
    html += selectOutil({ 'select-action': 'zoom' }, zooms, 'Zoom');
    html += btnOutil({ action: 'zoomPlus' }, 'plus', 'Zoom avant');
    bar.innerHTML = html;
    VS.majBoutonsHistorique();
    if (ro) {
      Array.prototype.forEach.call(bar.querySelectorAll('[data-action="annuler"],[data-action="retablir"]'), function (b) { b.disabled = true; });
    }
    Array.prototype.forEach.call(bar.querySelectorAll('button'), function (b) {
      b.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
    });
  }
  VS.rendreBarreOutils = rendreBarreOutils;

  // ── Filmstrip ───────────────────────────────────────────────
  function rendreFilmstrip() {
    var liste = $('vs-filmstrip-liste');
    if (!liste) return;
    var etat = VS.etat, pres = etat.pres;
    if (!pres) return;
    var W = pres.width, H = pres.height;
    var largeurVignette = 150;
    var echelle = largeurVignette / W;
    liste.innerHTML = '';
    pres.slides.forEach(function (slide, i) {
      if (slide.section) {
        var sec = document.createElement('div');
        sec.className = 'vs-section-titre';
        sec.textContent = slide.section;
        sec.title = 'Section : ' + slide.section;
        liste.appendChild(sec);
      }
      var v = document.createElement('div');
      v.className = 'vs-vignette' + (slide.id === etat.slideId ? ' active' : '') + (slide.ignore ? ' vs-vignette-ignoree' : '');
      v.dataset.index = String(i);
      v.draggable = !etat.readOnly;
      var num = document.createElement('div');
      num.className = 'vs-vignette-num';
      num.textContent = String(i + 1);
      v.appendChild(num);
      var cadre = document.createElement('div');
      cadre.className = 'vs-vignette-cadre';
      cadre.style.aspectRatio = W + ' / ' + H;
      try {
        var dia = R.rendreDiapositive(slide, pres, { mode: 'vignette', vignette: true });
        dia.style.transform = 'scale(' + echelle + ')';
        cadre.appendChild(dia);
      } catch (err) { cadre.textContent = 'Diapositive ' + (i + 1); }
      var actions = document.createElement('div');
      actions.className = 'vs-vignette-actions';
      if (!etat.readOnly) {
        var bd = document.createElement('button');
        bd.type = 'button'; bd.title = 'Dupliquer la diapositive'; bd.innerHTML = ic('duplicate', 13);
        bd.addEventListener('click', function (ev) { ev.stopPropagation(); VS.commande('dupliquerDiapo', i); });
        var bx = document.createElement('button');
        bx.type = 'button'; bx.title = 'Supprimer la diapositive'; bx.innerHTML = ic('trash', 13);
        bx.addEventListener('click', function (ev) { ev.stopPropagation(); VS.commande('supprimerDiapo', i); });
        if (pres.slides.length > 1) actions.appendChild(bx);
        actions.appendChild(bd);
      }
      cadre.appendChild(actions);
      v.appendChild(cadre);
      v.addEventListener('click', function () { VS.allerDiapo(slide.id); });
      v.addEventListener('contextmenu', function (ev) {
        ev.preventDefault();
        if (etat.slideId !== slide.id) VS.allerDiapo(slide.id);
        ouvrirMenuContexteDiapo(ev.clientX, ev.clientY, i);
      });
      v.addEventListener('dragstart', function (ev) {
        if (etat.readOnly) { ev.preventDefault(); return; }
        ev.dataTransfer.effectAllowed = 'move';
        ev.dataTransfer.setData('text/vslide-slide', String(i));
        v.classList.add('vs-vignette-glisser');
      });
      v.addEventListener('dragend', function () { v.classList.remove('vs-vignette-glisser'); });
      v.addEventListener('dragover', function (ev) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; v.classList.add('vs-vignette-cible'); });
      v.addEventListener('dragleave', function () { v.classList.remove('vs-vignette-cible'); });
      v.addEventListener('drop', function (ev) {
        ev.preventDefault(); v.classList.remove('vs-vignette-cible');
        var de = parseInt(ev.dataTransfer.getData('text/vslide-slide'), 10);
        if (!isFinite(de) || de === i || etat.readOnly) return;
        VS.commande('deplacerDiapoVers', { de: de, vers: i });
      });
      liste.appendChild(v);
    });
    if (!etat.readOnly) {
      var aj = document.createElement('button');
      aj.type = 'button'; aj.className = 'vs-ajouter-diapo';
      aj.innerHTML = ic('plus', 16) + ' Nouvelle diapositive';
      aj.addEventListener('click', function () { VS.commande('nouvelleDiapo'); });
      liste.appendChild(aj);
    }
    // Masquer le bouton d'ajout en lecture seule ? On le laisse hors zone utile.
    var entete = $('vs-filmstrip-titre');
    if (entete) entete.textContent = 'Diapositives (' + pres.slides.length + ')';
    var actif = liste.querySelector('.vs-vignette.active');
    if (actif && actif.scrollIntoView) {
      try { actif.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {}
    }
  }
  VS.rendreFilmstrip = rendreFilmstrip;

  function ouvrirMenuContexteDiapo(x, y, index) {
    var etat = VS.etat, slide = VS.slideCourante(), ro = etat.readOnly;
    var idx = VS.indexSlideCourante(), n = etat.pres.slides.length;
    var items = [
      { label: 'Nouvelle diapositive', icone: 'slideNew', desactive: ro, action: action('nouvelleDiapo') },
      { label: 'Dupliquer la diapositive', icone: 'duplicate', desactive: ro, action: action('dupliquerDiapo', index) },
      { label: 'Supprimer la diapositive', icone: 'trash', desactive: ro || n <= 1, action: action('supprimerDiapo', index) },
      { label: slide && slide.ignore ? 'Afficher la diapositive' : 'Ignorer la diapositive', icone: 'eyeOff', desactive: ro, action: action('basculerIgnoreDiapo') },
      '-',
      { label: 'Copier la diapositive', action: action('copierDiapo') },
      { label: 'Coller la diapositive', desactive: ro || !etat.clipboardDiapo, action: action('collerDiapo') },
      '-',
      { label: 'Déplacer', sousMenu: [
        { label: 'Vers le haut', desactive: ro || idx <= 0, action: action('deplacerDiapo', 'haut') },
        { label: 'Vers le bas', desactive: ro || idx >= n - 1, action: action('deplacerDiapo', 'bas') },
        { label: 'Au début', desactive: ro || idx <= 0, action: action('deplacerDiapo', 'debut') },
        { label: 'À la fin', desactive: ro || idx >= n - 1, action: action('deplacerDiapo', 'fin') }
      ] },
      { label: 'Appliquer une disposition', icone: 'layout', desactive: ro, sousMenu: M.LAYOUTS.map(function (l) {
          return { label: l.nom, coche: Boolean(slide && slide.layout === l.id), action: action('appliquerDisposition', l.id) };
        }) },
      { label: 'Définir le début d’une section…', desactive: ro, action: action('definirSection') },
      { label: 'Transition…', action: action('ongletInspecteur', 'transition') },
      { label: 'Présenter à partir de cette diapositive', action: action('presenter', 'courante') }
    ];
    VS.ouvrirMenu(null, items, { contexte: true, x: x, y: y });
  }

  // ── Canvas / diapositive active ─────────────────────────────
  function calculerZoom() {
    var etat = VS.etat, pres = etat.pres;
    if (!pres) return 1;
    if (etat.zoom !== 'auto') return Math.max(0.1, U.num(etat.zoom, 100) / 100);
    var zone = $('vs-zone-canvas');
    if (!zone) return 1;
    var dispoW = Math.max(120, zone.clientWidth - 72);
    var dispoH = Math.max(90, zone.clientHeight - 64);
    var z = Math.min(dispoW / pres.width, dispoH / pres.height);
    return Math.max(0.1, Math.min(2, z));
  }

  function rendreCanvas(opts) {
    opts = opts || {};
    var etat = VS.etat, pres = etat.pres;
    if (!pres) return;
    var scene = $('vs-scene'), hote = $('vs-diapositive-active');
    if (!scene || !hote) return;
    var slide = VS.slideCourante();
    if (!slide) return;
    var zoom = calculerZoom();
    etat.fitZoom = etat.zoom === 'auto' ? zoom : etat.fitZoom;
    etat.zoomActuel = zoom;
    var W = pres.width, H = pres.height;
    hote.style.width = Math.round(W * zoom) + 'px';
    hote.style.height = Math.round(H * zoom) + 'px';
    hote.innerHTML = '';
    var optsRendu = { mode: 'edition' };
    if (etat.editing) {
      optsRendu.editingId = etat.editing.id;
      if (etat.editing.cell) optsRendu.editingCell = etat.editing.id + ':' + etat.editing.cell;
    }
    var dia;
    try { dia = R.rendreDiapositive(slide, pres, optsRendu); }
    catch (err) { dia = document.createElement('div'); dia.textContent = 'Erreur de rendu : ' + (err && err.message); }
    dia.style.position = 'absolute';
    dia.style.left = '0'; dia.style.top = '0';
    dia.style.transformOrigin = '0 0';
    dia.style.transform = 'scale(' + zoom + ')';
    dia.style.pointerEvents = 'none';
    hote.appendChild(dia);
    // Les éléments redeviennent interactifs via un calque de capture transparent
    // (le rendu DOM reste cliquable pour l'édition de texte).
    dia.style.pointerEvents = '';
    dia.style.cursor = 'default';
    // Grille
    if (pres.settings && pres.settings.showGrid) {
      var grille = document.createElement('div');
      grille.className = 'vs-grille';
      var pas = Math.max(4, U.num(pres.settings.gridSize, 10) * zoom);
      grille.style.position = 'absolute'; grille.style.inset = '0'; grille.style.pointerEvents = 'none';
      grille.style.zIndex = '25';
      grille.style.backgroundImage = 'linear-gradient(to right, rgba(26,115,232,.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(26,115,232,.16) 1px, transparent 1px)';
      grille.style.backgroundSize = pas + 'px ' + pas + 'px';
      hote.appendChild(grille);
    }
    // Surbrillance des éléments animés / commentés ? overlay de sélection
    dessinerSelection(hote, slide, zoom);
    // Notes
    var notes = $('vs-notes-champ');
    if (notes && document.activeElement !== notes) notes.value = slide.notes || '';
    if (notes) notes.readOnly = etat.readOnly;
    // Compteur
    var compteur = $('vs-compteur');
    if (compteur) compteur.textContent = (VS.indexSlideCourante() + 1) + ' / ' + pres.slides.length;
    // Zoom select barre d'outils
    var zsel = document.querySelector('#vs-barre-outils select[data-select-action="zoom"]');
    if (zsel) zsel.value = etat.zoom === 'auto' ? 'auto' : String(etat.zoom);
    if (opts.focusEdition && etat.editing) focusEdition();
  }

  function boiteSelection(slide, ids) {
    var l = ids.map(function (id) { return VS.elementParId(id, slide); }).filter(Boolean);
    if (!l.length) return null;
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    l.forEach(function (e) {
      var r = rectangleElement(e);
      minX = Math.min(minX, r.x); minY = Math.min(minY, r.y);
      maxX = Math.max(maxX, r.x + r.w); maxY = Math.max(maxY, r.y + r.h);
    });
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY, elements: l };
  }
  function rectangleElement(e) {
    // rectangle englobant non tourné approximatif : pour un seul élément tourné on garde x/y/w/h et rotation
    return { x: U.num(e.x), y: U.num(e.y), w: Math.max(1, U.num(e.w)), h: Math.max(1, U.num(e.h)) };
  }
  VS.boiteSelection = boiteSelection;

  function dessinerSelection(hote, slide, zoom) {
    var etat = VS.etat;
    var ancien = hote.querySelector('.vs-selection');
    if (ancien) ancien.remove();
    if (!etat.selection.length) return;
    var sel = VS.elementsSelectionnes();
    if (!sel.length) return;
    var unique = sel.length === 1;
    var e = unique ? sel[0] : null;
    var boite = boiteSelection(slide, etat.selection);
    if (!boite) return;
    var box = document.createElement('div');
    var enEdition = Boolean(etat.editing && etat.selection.length === 1 && etat.selection[0] === etat.editing.id);
    box.className = 'vs-selection' + (!unique ? ' multi' : '') + (e && e.type === 'line' ? ' ligne' : '') + (enEdition ? ' edition' : '') + (e && e.locked ? ' verrouille' : '');
    box.style.left = (boite.x * zoom) + 'px';
    box.style.top = (boite.y * zoom) + 'px';
    box.style.width = (boite.w * zoom) + 'px';
    box.style.height = (boite.h * zoom) + 'px';
    if (e && e.rotation) box.style.transform = 'rotate(' + U.num(e.rotation) + 'deg)';
    if (enEdition) box.style.borderStyle = 'solid';
    if (e && e.locked) box.style.borderColor = '#9aa0a6';
    if (unique && !enEdition && !(e && e.locked)) {
      if (e.type === 'line') {
        ['nw', 'ne', 'se', 'sw'].forEach(function (h) {
          var p = document.createElement('div');
          p.className = 'vs-poignee ' + h; p.dataset.poignee = h;
          box.appendChild(p);
        });
      } else {
        ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].forEach(function (h) {
          var p = document.createElement('div');
          p.className = 'vs-poignee ' + h; p.dataset.poignee = h;
          box.appendChild(p);
        });
        var rot = document.createElement('div');
        rot.className = 'vs-poignee-rotation'; rot.dataset.poignee = 'rotation';
        rot.title = 'Faire pivoter';
        box.appendChild(rot);
      }
    }
    if (etat.outil && etat.outil !== 'select') box.style.pointerEvents = 'none';
    hote.appendChild(box);
  }
  VS.dessinerSelection = dessinerSelection;
  VS.calculerZoom = calculerZoom;

  function focusEdition() {
    var etat = VS.etat;
    if (!etat.editing) return;
    var hote = $('vs-diapositive-active');
    if (!hote) return;
    var cible;
    if (etat.editing.cell) {
      cible = hote.querySelector('.el[data-id="' + cssEchappe(etat.editing.id) + '"] td.cellule-edition');
    } else {
      cible = hote.querySelector('.el[data-id="' + cssEchappe(etat.editing.id) + '"] .en-edition');
    }
    if (!cible) return;
    try {
      cible.focus({ preventScroll: true });
      var range = document.createRange();
      range.selectNodeContents(cible);
      range.collapse(false);
      var s = window.getSelection();
      s.removeAllRanges(); s.addRange(range);
      if (cible.classList.contains('indice-placeholder')) {
        range.selectNodeContents(cible); s.removeAllRanges(); s.addRange(range);
      }
    } catch (err) {}
  }
  function cssEchappe(s) {
    if (window.CSS && CSS.escape) return CSS.escape(String(s));
    return String(s).replace(/["\\]/g, '\\$&');
  }
  VS.cssEchappe = cssEchappe;
  VS.focusEdition = focusEdition;
  VS.rendreCanvas = rendreCanvas;

  // ── Rendu global ────────────────────────────────────────────
  function rendreTout() {
    var etat = VS.etat;
    if (!etat.pres) return;
    VS.fermerMenus();
    var champTitre = $('vs-titre');
    if (champTitre && document.activeElement !== champTitre) champTitre.value = etat.pres.title || '';
    if (champTitre) champTitre.readOnly = etat.readOnly;
    var film = $('vs-filmstrip'), insp = $('vs-inspecteur');
    if (film) film.classList.toggle('replie', !etat.filmstripVisible);
    if (insp) insp.classList.toggle('replie', !etat.inspecteurVisible);
    var bandeau = $('vs-bandeau-lecture');
    if (bandeau) {
      if (etat.readOnly) {
        bandeau.hidden = false;
        bandeau.innerHTML = ic('lock', 15) + '<span>' + esc(etat.messageLecture || 'Lecture seule — la modification est désactivée. Vous pouvez présenter, imprimer et exporter la présentation.') + '</span>';
      } else {
        bandeau.hidden = true;
      }
    }
    var btnEnr = $('vs-btn-enregistrer');
    if (btnEnr) btnEnr.hidden = etat.readOnly;
    var etatTexte = $('vs-etat-texte');
    if (etatTexte && etat.mode === 'givecloud' && etat.readOnly) etatTexte.textContent = 'Lecture seule';
    rendreMenus();
    rendreBarreOutils();
    rendreFilmstrip();
    rendreCanvas();
    if (VS.rendreInspecteur) VS.rendreInspecteur();
    VS.majEtatEntete();
  }
  VS.rafraichirSelection = function () {
    var etat = VS.etat;
    if (!etat.pres) return;
    rendreBarreOutils();
    rendreCanvas();
    if (VS.rendreInspecteur) VS.rendreInspecteur();
    if (VS.majBoutonsHistorique) VS.majBoutonsHistorique();
  };
  VS.rendreTout = rendreTout;

  // ── Gestion clics/évolutions de la barre d'outils ──────────
  function menuLigne() {
    var menus = VS.itemsMenu('insertion').filter(function (i) { return i && i.label === 'Ligne'; })[0];
    VS.ouvrirMenu(null, menus ? menus.sousMenu : [], { contexte: true, x: 180, y: 110 });
  }
  function gererClicBarreOutils(ev) {
    var cible = ev.target.closest('[data-action], [data-menu-tb]');
    if (!cible || !cible.closest('#vs-barre-outils')) return;
    var btn = ev.target.closest('button');
    if (!btn || btn.disabled) return;
    var a = btn.dataset.action;
    if (!a) return;
    var etat = VS.etat;
    if (a === 'select') { etat.outil = 'select'; rendreBarreOutils(); return; }
    if (a === 'annuler') { VS.commande('annuler'); return; }
    if (a === 'retablir') { VS.commande('retablir'); return; }
    if (a === 'imprimer') { VS.commande('imprimer'); return; }
    if (a === 'peindre') { VS.commande('peindre'); return; }
    if (a === 'insererTexte') { VS.commande('insererTexte'); return; }
    if (a === 'insererImageFichier') { VS.commande('insererImageFichier'); return; }
    if (a === 'ouvrirFormes') { VS.commande('ouvrirFormes'); return; }
    if (a === 'menuLigne') { VS.commande('menuLigne'); return; }
    if (a === 'ajouterCommentaire') { VS.commande('ajouterCommentaire'); return; }
    if (a === 'styleTexte') { VS.commande('styleTexte', btn.dataset.arg); return; }
    if (a === 'menuCouleurTexte') { VS.ouvrirMenuCouleur(btn, { titre: 'Couleur du texte', valeur: (VS.elementSelectionne() || {}).color || '#202124', surChoix: function (c) { VS.commande('couleurTexte', c); } }); return; }
    if (a === 'menuSurlignage') { VS.ouvrirMenuCouleur(btn, { titre: 'Surlignage', valeur: (VS.elementSelectionne() || {}).highlight || '#ffff00', aucun: 'Aucun surlignage', surChoix: function (c) { VS.commande('surlignage', c === 'none' ? 'transparent' : c); } }); return; }
    if (a === 'menuAlignement') {
      var e = VS.elementSelectionne();
      VS.ouvrirMenu(btn, [
        { label: 'Aligner à gauche', coche: e && e.align === 'left', action: action('alignementTexte', 'left') },
        { label: 'Centrer', coche: e && e.align === 'center', action: action('alignementTexte', 'center') },
        { label: 'Aligner à droite', coche: e && e.align === 'right', action: action('alignementTexte', 'right') },
        { label: 'Justifier', coche: e && e.align === 'justify', action: action('alignementTexte', 'justify') },
        '-',
        { label: 'Aligner en haut', coche: e && e.valign === 'top', action: action('alignementVertical', 'top') },
        { label: 'Aligner au milieu', coche: e && e.valign === 'middle', action: action('alignementVertical', 'middle') },
        { label: 'Aligner en bas', coche: e && e.valign === 'bottom', action: action('alignementVertical', 'bottom') }
      ], { enDessous: true }); return;
    }
    if (a === 'menuInterligne') {
      VS.ouvrirMenu(btn, [
        { label: '1,0', action: action('interligne', 1) },
        { label: '1,15', action: action('interligne', 1.15) },
        { label: '1,5', action: action('interligne', 1.5) },
        { label: '2,0', action: action('interligne', 2) }
      ], { enDessous: true }); return;
    }
    if (a === 'liste') { VS.commande('liste', btn.dataset.arg); return; }
    if (a === 'menuRemplissage') { VS.commande('menuRemplissage', btn); return; }
    if (a === 'menuBordure') { VS.commande('menuBordure', btn); return; }
    if (a === 'menuMasqueImage') {
      var im = VS.elementSelectionne();
      VS.ouvrirMenu(btn, [
        { label: 'Aucun', coche: im && im.mask === 'none', action: action('masqueImage', 'none') },
        { label: 'Cercle', coche: im && im.mask === 'circle', action: action('masqueImage', 'circle') },
        { label: 'Ellipse', coche: im && im.mask === 'ellipse', action: action('masqueImage', 'ellipse') },
        { label: 'Rectangle arrondi', coche: im && im.mask === 'roundRect', action: action('masqueImage', 'roundRect') },
        { label: 'Étoile', action: action('masqueImage', 'star') },
        { label: 'Losange', action: action('masqueImage', 'diamond') },
        { label: 'Hexagone', action: action('masqueImage', 'hexagon') },
        { label: 'Triangle', action: action('masqueImage', 'triangle') },
        '-',
        { label: 'Recadrer l’image', action: action('ongletInspecteur', 'format') }
      ], { enDessous: true }); return;
    }
    if (a === 'remplacerImage') { VS.commande('remplacerImage'); return; }
    if (a === 'tableauLigne') { VS.commande('tableauLigne', btn.dataset.arg); return; }
    if (a === 'tableauColonne') { VS.commande('tableauColonne', btn.dataset.arg); return; }
    if (a === 'menuTableau') {
      VS.ouvrirMenu(btn, [
        { label: 'Ajouter une ligne', action: action('tableauLigne', 'ajouter') },
        { label: 'Supprimer la ligne', action: action('tableauLigne', 'supprimer') },
        { label: 'Ajouter une colonne', action: action('tableauColonne', 'ajouter') },
        { label: 'Supprimer la colonne', action: action('tableauColonne', 'supprimer') },
        '-',
        { label: 'Répartir uniformément les lignes', action: action('tableauRepartir', 'lignes') },
        { label: 'Répartir uniformément les colonnes', action: action('tableauRepartir', 'colonnes') }
      ], { enDessous: true }); return;
    }
    if (a === 'ongletInspecteur') { VS.commande('ongletInspecteur', btn.dataset.arg); return; }
    if (a === 'annulerZoom') { VS.commande('zoomPas', -1); return; }
    if (a === 'zoomPlus') { VS.commande('zoomPas', 1); return; }
  }
  function gererChangeBarreOutils(ev) {
    var cible = ev.target;
    if (!cible.closest || !cible.closest('#vs-barre-outils')) return;
    var act = cible.dataset ? cible.dataset.selectAction : null;
    if (!act) return;
    if (act === 'zoom') {
      VS.commande('zoom', cible.value === 'auto' ? 'auto' : U.num(cible.value, 100));
      return;
    }
    if (act === 'fontFamily') { VS.commande('police', cible.value); return; }
    if (act === 'fontSize') { VS.commande('tailleTexte', U.num(cible.value, 18)); return; }
  }
  VS.gererClicBarreOutils = gererClicBarreOutils;
  VS.gererChangeBarreOutils = gererChangeBarreOutils;
})();
