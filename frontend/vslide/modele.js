// ════════════════════════════════════════════════════════════════
// VSlide — modèle de présentation, thèmes, mises en page, modèles
// ════════════════════════════════════════════════════════════════
(function () {
  'use strict';

  var compteur = 0;
  function uid(prefixe) {
    compteur++;
    return (prefixe || 'el') + '-' + Date.now().toString(36) + '-' + compteur.toString(36) + '-' +
      Math.floor(Math.random() * 1e6).toString(36);
  }

  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  function echapper(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  var POLICES_SYSTEME = [
    { nom: 'Roboto', valeur: "'Roboto', sans-serif" },
    { nom: 'Inter', valeur: "'Inter', sans-serif" },
    { nom: 'Open Sans', valeur: "'Open Sans', sans-serif" },
    { nom: 'Montserrat', valeur: "'Montserrat', sans-serif" },
    { nom: 'Lato', valeur: "'Lato', sans-serif" },
    { nom: 'Poppins', valeur: "'Poppins', sans-serif" },
    { nom: 'Space Grotesk', valeur: "'Space Grotesk', sans-serif" },
    { nom: 'Arial', valeur: "Arial, Helvetica, sans-serif" },
    { nom: 'Georgia', valeur: "Georgia, serif" },
    { nom: 'Times New Roman', valeur: "'Times New Roman', serif" },
    { nom: 'Verdana', valeur: "Verdana, Geneva, sans-serif" },
    { nom: 'Courier New', valeur: "'Courier New', monospace" }
  ];

  function cataloguePolices() {
    var source = (typeof window !== 'undefined' && Array.isArray(window.MARIANSPACE_FONTES))
      ? window.MARIANSPACE_FONTES : [];
    var vues = {}, out = [];
    source.concat(POLICES_SYSTEME).forEach(function (p) {
      if (!p || !p.nom || vues[p.nom]) return;
      vues[p.nom] = true;
      var valeur = p.valeur || ("'" + p.nom + "', sans-serif");
      if (p.nom === 'Roboto') valeur = "'Roboto', sans-serif";
      out.push({ nom: p.nom, valeur: valeur, categorie: p.categorie || 'Sans-serif', systeme: Boolean(p.systeme) });
    });
    return out;
  }

  function policeCss(nom) {
    var liste = cataloguePolices();
    for (var i = 0; i < liste.length; i++) if (liste[i].nom === nom) return liste[i].valeur;
    if (!nom) return "'Roboto', sans-serif";
    return "'" + String(nom).replace(/'/g, '') + "', sans-serif";
  }

  var THEMES = [
    {
      id: 'classique', nom: 'Classique', fond: '#ffffff',
      couleurs: { fond: '#ffffff', texte: '#202124', accent1: '#4285f4', accent2: '#ea4335', accent3: '#fbbc04', accent4: '#34a853', accent5: '#673ab7', accent6: '#00acc1' },
      polices: { titre: 'Montserrat', corps: 'Roboto' }
    },
    {
      id: 'moderne', nom: 'Moderne', fond: '#f8f9ff',
      couleurs: { fond: '#f8f9ff', texte: '#17172b', accent1: '#0000f2', accent2: '#ff4d6d', accent3: '#ffb703', accent4: '#00b894', accent5: '#7c4dff', accent6: '#00acc1' },
      polices: { titre: 'Space Grotesk', corps: 'Inter' }
    },
    {
      id: 'minimal', nom: 'Minimal', fond: '#ffffff',
      couleurs: { fond: '#ffffff', texte: '#111111', accent1: '#111111', accent2: '#666666', accent3: '#999999', accent4: '#cccccc', accent5: '#333333', accent6: '#555555' },
      polices: { titre: 'Inter', corps: 'Inter' }
    },
    {
      id: 'sombre', nom: 'Sombre', fond: '#12121f',
      couleurs: { fond: '#12121f', texte: '#f6f6ff', accent1: '#7c9cff', accent2: '#ff6584', accent3: '#ffd166', accent4: '#4cd9a4', accent5: '#b388ff', accent6: '#4dd0e1' },
      polices: { titre: 'Space Grotesk', corps: 'Inter' }
    },
    {
      id: 'pastel', nom: 'Pastel', fond: '#fff8f2',
      couleurs: { fond: '#fff8f2', texte: '#463f57', accent1: '#f28f8f', accent2: '#f6bd60', accent3: '#84a59d', accent4: '#b8c0ff', accent5: '#cdb4db', accent6: '#90dbf4' },
      polices: { titre: 'Poppins', corps: 'Lato' }
    },
    {
      id: 'elegance', nom: 'Élégance', fond: '#fbf9f4',
      couleurs: { fond: '#fbf9f4', texte: '#2b2b2b', accent1: '#8c1c13', accent2: '#bf4342', accent3: '#c9a227', accent4: '#5b6c5d', accent5: '#3d405b', accent6: '#8d6e63' },
      polices: { titre: 'Playfair Display', corps: 'Lato' }
    },
    {
      id: 'nature', nom: 'Nature', fond: '#f4f8f2',
      couleurs: { fond: '#f4f8f2', texte: '#1f3322', accent1: '#2d6a4f', accent2: '#40916c', accent3: '#95d5b2', accent4: '#d8f3dc', accent5: '#b7791f', accent6: '#588157' },
      polices: { titre: 'Merriweather', corps: 'Open Sans' }
    },
    {
      id: 'tech', nom: 'Tech', fond: '#0b1020',
      couleurs: { fond: '#0b1020', texte: '#e6edf7', accent1: '#38bdf8', accent2: '#818cf8', accent3: '#22d3ee', accent4: '#34d399', accent5: '#f472b6', accent6: '#fbbf24' },
      polices: { titre: 'Orbitron', corps: 'Inter' }
    },
    {
      id: 'universite', nom: 'Université', fond: '#ffffff',
      couleurs: { fond: '#ffffff', texte: '#1b1b2f', accent1: '#1d4ed8', accent2: '#b91c1c', accent3: '#d97706', accent4: '#047857', accent5: '#6d28d9', accent6: '#0e7490' },
      polices: { titre: 'Merriweather', corps: 'Source Sans 3' }
    },
    {
      id: 'entreprise', nom: 'Entreprise', fond: '#ffffff',
      couleurs: { fond: '#ffffff', texte: '#1f2937', accent1: '#0f4c81', accent2: '#f59e0b', accent3: '#10b981', accent4: '#ef4444', accent5: '#6366f1', accent6: '#64748b' },
      polices: { titre: 'Montserrat', corps: 'Roboto' }
    }
  ];

  function themeParId(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return clone(THEMES[i]);
    return clone(THEMES[0]);
  }

  var DIMENSIONS = {
    '16:9': { w: 960, h: 540, nom: 'Standard 16:9 (écran large)' },
    '16:10': { w: 960, h: 600, nom: 'Écran large 16:10' },
    '4:3': { w: 720, h: 540, nom: 'Standard 4:3' }
  };

  function styleTexteDefaut(pres, role) {
    var t = pres.theme || THEMES[0];
    if (role === 'titre') return { fontFamily: t.polices.titre, fontSize: 36, color: t.couleurs.texte, bold: true, align: 'left', valign: 'middle' };
    if (role === 'sousTitre') return { fontFamily: t.polices.corps, fontSize: 20, color: t.couleurs.texte, bold: false, align: 'left', valign: 'middle' };
    if (role === 'grandTitre') return { fontFamily: t.polices.titre, fontSize: 48, color: t.couleurs.texte, bold: true, align: 'center', valign: 'middle' };
    if (role === 'grandNombre') return { fontFamily: t.polices.titre, fontSize: 92, color: t.couleurs.accent1, bold: true, align: 'center', valign: 'middle' };
    return { fontFamily: t.polices.corps, fontSize: 18, color: t.couleurs.texte, bold: false, align: 'left', valign: 'top' };
  }

  function baseElement(type, props) {
    var e = {
      id: uid(type), type: type,
      x: 60, y: 60, w: 300, h: 80, rotation: 0, opacity: 1,
      locked: false, lockRatio: false, hidden: false,
      fill: { type: 'none', color: '#ffffff', color2: '#dfe3ff', angle: 90, opacity: 1 },
      stroke: { color: '#202124', width: 0, style: 'solid', startArrow: false, endArrow: false },
      shadow: { on: false, color: '#000000', blur: 12, offsetX: 2, offsetY: 4, opacity: 0.3 },
      link: null, comments: []
    };
    Object.keys(props || {}).forEach(function (k) { e[k] = props[k]; });
    return e;
  }

  function creerTexte(html, opts) {
    opts = opts || {};
    var e = baseElement('text', {
      x: opts.x != null ? opts.x : 60, y: opts.y != null ? opts.y : 60,
      w: opts.w != null ? opts.w : 420, h: opts.h != null ? opts.h : 90,
      html: html == null ? 'Texte' : html,
      fontFamily: opts.fontFamily || 'Roboto',
      fontSize: opts.fontSize || 24,
      color: opts.color || '#202124',
      bold: Boolean(opts.bold), italic: Boolean(opts.italic), underline: false, strike: false,
      highlight: 'transparent', superscript: false, subscript: false,
      align: opts.align || 'left', valign: opts.valign || 'top',
      lineHeight: opts.lineHeight || 1.25, spaceBefore: 0, spaceAfter: 0,
      indent: 0, direction: 'ltr', columns: 1,
      padding: opts.padding != null ? opts.padding : 6,
      autoFit: 'none', wordArt: null, bullet: null, placeholder: Boolean(opts.placeholder),
      role: opts.role || null, link: opts.link || null
    });
    if (opts.fill) e.fill = opts.fill;
    if (opts.stroke) e.stroke = opts.stroke;
    return e;
  }

  var FORMES = [
    { id: 'rect', nom: 'Rectangle' },
    { id: 'roundRect', nom: 'Rectangle arrondi' },
    { id: 'ellipse', nom: 'Ellipse' },
    { id: 'triangle', nom: 'Triangle' },
    { id: 'rightTriangle', nom: 'Triangle rectangle' },
    { id: 'diamond', nom: 'Losange' },
    { id: 'pentagon', nom: 'Pentagone' },
    { id: 'hexagon', nom: 'Hexagone' },
    { id: 'octagon', nom: 'Octogone' },
    { id: 'star5', nom: 'Étoile' },
    { id: 'star6', nom: 'Étoile à 6 branches' },
    { id: 'arrowRight', nom: 'Flèche droite' },
    { id: 'arrowLeft', nom: 'Flèche gauche' },
    { id: 'arrowUp', nom: 'Flèche haut' },
    { id: 'arrowDown', nom: 'Flèche bas' },
    { id: 'doubleArrow', nom: 'Double flèche' },
    { id: 'callout', nom: 'Bulle d’appel' },
    { id: 'cloud', nom: 'Nuage' },
    { id: 'heart', nom: 'Cœur' },
    { id: 'plus', nom: 'Croix' },
    { id: 'minus', nom: 'Trait épais' },
    { id: 'chevron', nom: 'Chevron' },
    { id: 'parallelogram', nom: 'Parallélogramme' },
    { id: 'trapezoid', nom: 'Trapèze' },
    { id: 'can', nom: 'Cylindre' },
    { id: 'cube', nom: 'Cube' },
    { id: 'smiley', nom: 'Sourire' },
    { id: 'flowchart', nom: 'Organigramme' },
    { id: 'bracket', nom: 'Accolade' },
    { id: 'equation', nom: 'Symbole d’équation' }
  ];

  function creerForme(forme, opts) {
    opts = opts || {};
    var e = baseElement('shape', {
      shape: forme || 'rect',
      x: opts.x != null ? opts.x : 120, y: opts.y != null ? opts.y : 120,
      w: opts.w != null ? opts.w : 220, h: opts.h != null ? opts.h : 140,
      adjust: opts.adjust != null ? opts.adjust : 0.2,
      html: opts.html || '',
      fontFamily: opts.fontFamily || 'Roboto', fontSize: opts.fontSize || 20,
      color: opts.color || '#202124', bold: Boolean(opts.bold), italic: false,
      underline: false, strike: false, highlight: 'transparent',
      align: opts.align || 'center', valign: opts.valign || 'middle',
      lineHeight: 1.2, spaceBefore: 0, spaceAfter: 0, indent: 0,
      direction: 'ltr', columns: 1, padding: 8, autoFit: 'none',
      placeholder: Boolean(opts.placeholder), role: opts.role || null
    });
    e.fill = opts.fill || { type: 'solid', color: '#dbe4ff', color2: '#ffffff', angle: 90, opacity: 1 };
    e.stroke = opts.stroke || { color: '#202124', width: 0, style: 'solid', startArrow: false, endArrow: false };
    if (opts.rotation) e.rotation = opts.rotation;
    return e;
  }

  function creerLigne(opts) {
    opts = opts || {};
    var e = baseElement('line', {
      x: opts.x != null ? opts.x : 100, y: opts.y != null ? opts.y : 200,
      w: opts.w != null ? opts.w : 300, h: opts.h != null ? opts.h : 0,
      lineType: opts.lineType || 'line',
      points: opts.points || null,
      startConnector: opts.startConnector || null,
      endConnector: opts.endConnector || null,
      flipH: Boolean(opts.flipH), flipV: Boolean(opts.flipV)
    });
    e.fill = { type: 'none', color: '#ffffff', color2: '#ffffff', angle: 90, opacity: 1 };
    e.stroke = {
      color: opts.color || '#202124', width: opts.width != null ? opts.width : 2,
      style: opts.style || 'solid', startArrow: Boolean(opts.startArrow), endArrow: Boolean(opts.endArrow)
    };
    return e;
  }

  function creerImage(src, opts) {
    opts = opts || {};
    var e = baseElement('image', {
      src: src || '', alt: opts.alt || '',
      x: opts.x != null ? opts.x : 180, y: opts.y != null ? opts.y : 110,
      w: opts.w != null ? opts.w : 320, h: opts.h != null ? opts.h : 200,
      crop: { top: 0, right: 0, bottom: 0, left: 0 },
      mask: 'none', radius: 0,
      brightness: 100, contrast: 100, saturation: 100, grayscale: 0, sepia: 0, hue: 0,
      recolor: 'none', transparency: 0,
      borderColor: '#ffffff', borderWidth: 0,
      reflection: false, placeholder: Boolean(opts.placeholder), role: opts.role || null
    });
    e.shadow = { on: Boolean(opts.shadow), color: '#000000', blur: 14, offsetX: 2, offsetY: 5, opacity: 0.28 };
    return e;
  }

  function creerTable(rows, cols, opts) {
    opts = opts || {};
    rows = Math.max(1, rows || 3); cols = Math.max(1, cols || 3);
    var cellules = [];
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        cellules.push({
          html: r === 0 ? ('Titre ' + (c + 1)) : '',
          rowSpan: 1, colSpan: 1, fill: r === 0 ? '#e8f0fe' : '#ffffff',
          color: '#202124', align: 'left', valign: 'middle', bold: r === 0, italic: false, fontSize: 14,
          borderColor: '#c9d1e0', borderWidth: 1
        });
      }
    }
    var e = baseElement('table', {
      x: opts.x != null ? opts.x : 120, y: opts.y != null ? opts.y : 140,
      w: opts.w != null ? opts.w : 600, h: opts.h != null ? opts.h : 240,
      rows: rows, cols: cols, cells: cellules,
      cellPadding: 8, borderColor: '#c9d1e0', borderWidth: 1,
      fontFamily: opts.fontFamily || 'Roboto', fontSize: opts.fontSize || 14,
      colWidths: null, rowHeights: null,
      headerRow: true, headerCol: false
    });
    e.fill = { type: 'none', color: '#ffffff', color2: '#ffffff', angle: 90, opacity: 1 };
    return e;
  }

  function creerGraphique(kind, opts) {
    opts = opts || {};
    var donnees = opts.data || [
      { label: 'Jan', value: 42 }, { label: 'Fév', value: 58 },
      { label: 'Mar', value: 35 }, { label: 'Avr', value: 71 }
    ];
    var e = baseElement('chart', {
      x: opts.x != null ? opts.x : 140, y: opts.y != null ? opts.y : 120,
      w: opts.w != null ? opts.w : 520, h: opts.h != null ? opts.h : 320,
      chartKind: kind || 'column',
      data: clone(donnees),
      title: opts.title != null ? opts.title : 'Titre du graphique',
      showLegend: true, showValues: true, showGrid: true,
      linkedSheet: false, sheetRef: '',
      palette: ['#4285f4', '#ea4335', '#fbbc04', '#34a853', '#673ab7', '#00acc1']
    });
    e.fill = { type: 'solid', color: '#ffffff', color2: '#ffffff', angle: 90, opacity: 1 };
    return e;
  }

  function creerDiagramme(kind, opts) {
    opts = opts || {};
    var defauts = {
      grid: ['Idée 1', 'Idée 2', 'Idée 3', 'Idée 4', 'Idée 5', 'Idée 6'],
      hierarchy: ['Direction', 'Équipe A', 'Équipe B', 'Projet 1', 'Projet 2'],
      timeline: ['2024', '2025', '2026', '2027'],
      process: ['Analyser', 'Concevoir', 'Réaliser', 'Tester', 'Livrer'],
      relation: ['Objectif', 'Moyens', 'Résultats', 'Contraintes'],
      cycle: ['Planifier', 'Faire', 'Vérifier', 'Agir']
    };
    var items = opts.items || (defauts[kind] || defauts.process).map(function (t, i) {
      return { label: t, description: '' , color: ['#4285f4', '#ea4335', '#fbbc04', '#34a853', '#673ab7', '#00acc1'][i % 6] };
    });
    var e = baseElement('diagram', {
      x: opts.x != null ? opts.x : 120, y: opts.y != null ? opts.y : 120,
      w: opts.w != null ? opts.w : 680, h: opts.h != null ? opts.h : 340,
      diagramKind: kind || 'process',
      title: opts.title != null ? opts.title : '',
      items: clone(items),
      fontFamily: 'Roboto', fontSize: 14, textColor: '#ffffff'
    });
    e.fill = { type: 'none', color: '#ffffff', color2: '#ffffff', angle: 90, opacity: 1 };
    return e;
  }

  function creerVideo(url, opts) {
    opts = opts || {};
    var e = baseElement('video', {
      x: opts.x != null ? opts.x : 180, y: opts.y != null ? opts.y : 100,
      w: opts.w != null ? opts.w : 480, h: opts.h != null ? opts.h : 270,
      src: url || '',
      source: sourceVideo(url || ''),
      start: 0, end: null, mute: false,
      autoplay: Boolean(opts.autoplay), clickToPlay: !opts.autoplay, loop: Boolean(opts.loop),
      controls: true, borderColor: '#000000', borderWidth: 0
    });
    e.shadow = { on: Boolean(opts.shadow), color: '#000000', blur: 14, offsetX: 0, offsetY: 5, opacity: 0.3 };
    return e;
  }

  function creerAudio(url, opts) {
    opts = opts || {};
    var e = baseElement('audio', {
      x: opts.x != null ? opts.x : 80, y: opts.y != null ? opts.y : 420,
      w: opts.w != null ? opts.w : 90, h: opts.h != null ? opts.h : 60,
      src: url || '', autoplay: Boolean(opts.autoplay), loop: Boolean(opts.loop),
      volume: 100, hideIcon: Boolean(opts.hideIcon), stopOnSlide: true, clickToPlay: !opts.autoplay,
      color: '#4285f4'
    });
    e.fill = { type: 'solid', color: '#eef3ff', color2: '#ffffff', angle: 90, opacity: 1 };
    e.stroke = { color: '#4285f4', width: 1, style: 'solid', startArrow: false, endArrow: false };
    return e;
  }

  function creerCamera(opts) {
    opts = opts || {};
    var e = baseElement('camera', {
      x: opts.x != null ? opts.x : 60, y: opts.y != null ? opts.y : 300,
      w: opts.w != null ? opts.w : 220, h: opts.h != null ? opts.h : 160,
      deviceId: '', mirrored: true, rounded: true
    });
    e.fill = { type: 'solid', color: '#202124', color2: '#202124', angle: 90, opacity: 1 };
    e.stroke = { color: '#ffffff', width: 2, style: 'solid', startArrow: false, endArrow: false };
    return e;
  }

  function sourceVideo(url) {
    var u = String(url || '');
    if (/youtu\.?be\.com|youtu\.be/i.test(u)) return 'youtube';
    if (/drive\.google\.com/i.test(u)) return 'drive';
    if (/vimeo\.com/i.test(u)) return 'vimeo';
    return 'url';
  }

  // ── Mises en page ───────────────────────────────────────────
  function placer(e, x, y, w, h) { e.x = x; e.y = y; e.w = w; e.h = h; return e; }
  function avecTheme(e, pres) {
    if (e.placeholder) {
      var st = styleTexteDefaut(pres, e.role);
      e.fontFamily = st.fontFamily; e.fontSize = st.fontSize; e.color = st.color;
      e.bold = st.bold; e.align = st.align; e.valign = st.valign;
    }
    return e;
  }

  var LAYOUTS = [
    {
      id: 'titre', nom: 'Titre de diapositive',
      creer: function (pres) {
        var W = pres.width, H = pres.height, t = pres.theme;
        return [
          avecTheme(creerTexte('Cliquez pour ajouter un titre', { x: W * 0.08, y: H * 0.28, w: W * 0.84, h: H * 0.2, fontSize: Math.round(H * 0.08), bold: true, align: 'center', valign: 'middle', placeholder: true, role: 'titre', fontFamily: t.polices.titre, color: t.couleurs.texte }), pres),
          avecTheme(creerTexte('Cliquez pour ajouter un sous-titre', { x: W * 0.15, y: H * 0.52, w: W * 0.7, h: H * 0.12, fontSize: Math.round(H * 0.037), align: 'center', valign: 'middle', placeholder: true, role: 'sousTitre', color: t.couleurs.texte, fontFamily: t.polices.corps }), pres)
        ];
      }
    },
    {
      id: 'titreSection', nom: 'Titre de section',
      creer: function (pres) {
        var W = pres.width, H = pres.height, t = pres.theme;
        var bande = creerForme('rect', { x: 0, y: 0, w: W * 0.045, h: H, fill: { type: 'solid', color: t.couleurs.accent1, color2: '#fff', angle: 90, opacity: 1 } });
        return [
          bande,
          avecTheme(creerTexte('Titre de section', { x: W * 0.12, y: H * 0.32, w: W * 0.76, h: H * 0.2, fontSize: Math.round(H * 0.085), bold: true, align: 'left', valign: 'middle', placeholder: true, role: 'titre', fontFamily: t.polices.titre, color: t.couleurs.texte }), pres),
          avecTheme(creerTexte('Description de la section', { x: W * 0.12, y: H * 0.54, w: W * 0.7, h: H * 0.1, fontSize: Math.round(H * 0.035), align: 'left', valign: 'middle', placeholder: true, role: 'sousTitre', color: t.couleurs.accent1, fontFamily: t.polices.corps }), pres)
        ];
      }
    },
    {
      id: 'titreEtCorps', nom: 'Titre et corps',
      creer: function (pres) {
        var W = pres.width, H = pres.height, t = pres.theme;
        return [
          avecTheme(creerTexte('Cliquez pour ajouter un titre', { x: W * 0.06, y: H * 0.06, w: W * 0.88, h: H * 0.14, fontSize: Math.round(H * 0.062), bold: true, valign: 'middle', placeholder: true, role: 'titre', fontFamily: t.polices.titre, color: t.couleurs.texte }), pres),
          avecTheme(creerTexte('Cliquez pour ajouter du texte', { x: W * 0.06, y: H * 0.24, w: W * 0.88, h: H * 0.66, fontSize: Math.round(H * 0.036), valign: 'top', placeholder: true, role: 'corps', fontFamily: t.polices.corps, color: t.couleurs.texte }), pres)
        ];
      }
    },
    {
      id: 'deuxColonnes', nom: 'Titre et deux colonnes',
      creer: function (pres) {
        var W = pres.width, H = pres.height, t = pres.theme;
        return [
          avecTheme(creerTexte('Titre de la diapositive', { x: W * 0.06, y: H * 0.06, w: W * 0.88, h: H * 0.14, fontSize: Math.round(H * 0.06), bold: true, valign: 'middle', placeholder: true, role: 'titre', fontFamily: t.polices.titre, color: t.couleurs.texte }), pres),
          avecTheme(creerTexte('Colonne de gauche', { x: W * 0.06, y: H * 0.24, w: W * 0.42, h: H * 0.66, fontSize: Math.round(H * 0.034), valign: 'top', placeholder: true, role: 'corps', fontFamily: t.polices.corps, color: t.couleurs.texte }), pres),
          avecTheme(creerTexte('Colonne de droite', { x: W * 0.52, y: H * 0.24, w: W * 0.42, h: H * 0.66, fontSize: Math.round(H * 0.034), valign: 'top', placeholder: true, role: 'corps', fontFamily: t.polices.corps, color: t.couleurs.texte }), pres)
        ];
      }
    },
    {
      id: 'titreSeul', nom: 'Titre seul',
      creer: function (pres) {
        var W = pres.width, H = pres.height, t = pres.theme;
        return [
          avecTheme(creerTexte('Titre de la diapositive', { x: W * 0.08, y: H * 0.38, w: W * 0.84, h: H * 0.24, fontSize: Math.round(H * 0.085), bold: true, align: 'center', valign: 'middle', placeholder: true, role: 'titre', fontFamily: t.polices.titre, color: t.couleurs.texte }), pres)
        ];
      }
    },
    {
      id: 'uneColonne', nom: 'Une colonne de texte',
      creer: function (pres) {
        var W = pres.width, H = pres.height, t = pres.theme;
        return [
          avecTheme(creerTexte('Titre de la diapositive', { x: W * 0.1, y: H * 0.08, w: W * 0.8, h: H * 0.16, fontSize: Math.round(H * 0.064), bold: true, align: 'center', valign: 'middle', placeholder: true, role: 'titre', fontFamily: t.polices.titre, color: t.couleurs.texte }), pres),
          avecTheme(creerTexte('Cliquez pour ajouter du texte', { x: W * 0.14, y: H * 0.28, w: W * 0.72, h: H * 0.62, fontSize: Math.round(H * 0.038), valign: 'top', placeholder: true, role: 'corps', fontFamily: t.polices.corps, color: t.couleurs.texte }), pres)
        ];
      }
    },
    {
      id: 'ideePrincipale', nom: 'Idée principale',
      creer: function (pres) {
        var W = pres.width, H = pres.height, t = pres.theme;
        var e = avecTheme(creerTexte('« Votre idée principale ici »', { x: W * 0.08, y: H * 0.18, w: W * 0.84, h: H * 0.38, fontSize: Math.round(H * 0.085), bold: true, align: 'center', valign: 'middle', placeholder: true, role: 'titre', fontFamily: t.polices.titre, color: t.couleurs.accent1 }), pres);
        e.lineHeight = 1.1;
        return [
          e,
          avecTheme(creerTexte('Ajoutez une description pour développer votre idée', { x: W * 0.18, y: H * 0.62, w: W * 0.64, h: H * 0.16, fontSize: Math.round(H * 0.034), align: 'center', valign: 'top', placeholder: true, role: 'corps', fontFamily: t.polices.corps, color: t.couleurs.texte }), pres)
        ];
      }
    },
    {
      id: 'sectionDescription', nom: 'Section et description',
      creer: function (pres) {
        var W = pres.width, H = pres.height, t = pres.theme;
        return [
          avecTheme(creerTexte('01', { x: W * 0.07, y: H * 0.14, w: W * 0.25, h: H * 0.24, fontSize: Math.round(H * 0.13), bold: true, valign: 'middle', placeholder: true, role: 'grandNombre', fontFamily: t.polices.titre, color: t.couleurs.accent1 }), pres),
          avecTheme(creerTexte('Titre de la section', { x: W * 0.07, y: H * 0.44, w: W * 0.86, h: H * 0.16, fontSize: Math.round(H * 0.07), bold: true, valign: 'middle', placeholder: true, role: 'titre', fontFamily: t.polices.titre, color: t.couleurs.texte }), pres),
          avecTheme(creerTexte('Description de la section', { x: W * 0.07, y: H * 0.62, w: W * 0.78, h: H * 0.24, fontSize: Math.round(H * 0.034), valign: 'top', placeholder: true, role: 'corps', fontFamily: t.polices.corps, color: t.couleurs.texte }), pres)
        ];
      }
    },
    {
      id: 'legende', nom: 'Légende',
      creer: function (pres) {
        var W = pres.width, H = pres.height, t = pres.theme;
        return [
          avecTheme(creerTexte('Titre de la diapositive', { x: W * 0.06, y: H * 0.05, w: W * 0.88, h: H * 0.12, fontSize: Math.round(H * 0.056), bold: true, valign: 'middle', placeholder: true, role: 'titre', fontFamily: t.polices.titre, color: t.couleurs.texte }), pres),
          avecTheme(creerImage('', { x: W * 0.2, y: H * 0.19, w: W * 0.6, h: H * 0.59, placeholder: true, role: 'image', alt: 'Image de la légende' }), pres),
          avecTheme(creerTexte('Légende de l’image', { x: W * 0.2, y: H * 0.81, w: W * 0.6, h: H * 0.09, fontSize: Math.round(H * 0.028), align: 'center', valign: 'top', placeholder: true, role: 'corps', fontFamily: t.polices.corps, color: t.couleurs.texte }), pres)
        ];
      }
    },
    {
      id: 'grandNombre', nom: 'Grand nombre',
      creer: function (pres) {
        var W = pres.width, H = pres.height, t = pres.theme;
        return [
          avecTheme(creerTexte('42 %', { x: W * 0.1, y: H * 0.18, w: W * 0.8, h: H * 0.38, fontSize: Math.round(H * 0.19), bold: true, align: 'center', valign: 'middle', placeholder: true, role: 'grandNombre', fontFamily: t.polices.titre, color: t.couleurs.accent1 }), pres),
          avecTheme(creerTexte('Un chiffre marquant', { x: W * 0.15, y: H * 0.6, w: W * 0.7, h: H * 0.12, fontSize: Math.round(H * 0.055), bold: true, align: 'center', valign: 'middle', placeholder: true, role: 'titre', fontFamily: t.polices.titre, color: t.couleurs.texte }), pres),
          avecTheme(creerTexte('Expliquez ce que représente ce nombre', { x: W * 0.2, y: H * 0.74, w: W * 0.6, h: H * 0.1, fontSize: Math.round(H * 0.03), align: 'center', valign: 'top', placeholder: true, role: 'corps', fontFamily: t.polices.corps, color: t.couleurs.texte }), pres)
        ];
      }
    },
    { id: 'vide', nom: 'Vide', creer: function () { return []; } }
  ];

  function layoutParId(id) {
    for (var i = 0; i < LAYOUTS.length; i++) if (LAYOUTS[i].id === id) return LAYOUTS[i];
    return LAYOUTS[0];
  }

  function fondDiapositive(pres) {
    return { type: 'solid', color: (pres.theme && pres.theme.couleurs && pres.theme.couleurs.fond) || '#ffffff', color2: '#ffffff', angle: 135, image: '', opacity: 1, fit: 'cover', reset: false };
  }

  function nouvelleDiapositive(pres, layoutId, slideData) {
    var s = {
      id: uid('slide'),
      layout: layoutId || 'titreEtCorps',
      background: fondDiapositive(pres),
      elements: [],
      notes: '',
      ignore: false,
      transition: { type: 'aucune', duration: 0.6 },
      autoAdvance: 0,
      animations: [],
      comments: [],
      linkedFrom: null
    };
    if (slideData) Object.keys(slideData).forEach(function (k) { s[k] = slideData[k]; });
    if (!slideData || !slideData.elements) {
      s.elements = layoutParId(s.layout).creer(pres).map(function (e) { return avecTheme(e, pres); });
    }
    return s;
  }

  function nouvellePresentation(titre, themeId) {
    var theme = themeParId(themeId || 'moderne');
    var pres = {
      version: 1,
      id: uid('pres'),
      title: titre || 'Présentation sans titre',
      lang: 'fr',
      width: 960, height: 540,
      theme: theme,
      slides: [],
      meta: {
        createdAt: new Date().toISOString(), modifiedAt: new Date().toISOString(),
        owner: 'Moi', folder: '/', favourite: false, trashed: false,
        shortcutUrl: '', approval: { status: 'aucune', note: '', par: '' },
        offline: true, commentsView: 'cache'
      },
      guides: { h: [], v: [] },
      settings: { showGrid: false, snapGrid: true, showRulers: false, showGuides: true, compactMenu: false, gridSize: 10 }
    };
    pres.slides.push(nouvelleDiapositive(pres, 'titre'));
    return pres;
  }

  function normaliserPresentation(p) {
    if (!p || typeof p !== 'object') return nouvellePresentation();
    if (!p.id) p.id = uid('pres');
    if (!p.title) p.title = 'Présentation sans titre';
    if (!p.width) p.width = 960;
    if (!p.height) p.height = 540;
    if (!p.theme) p.theme = themeParId('moderne');
    if (!p.theme.couleurs) p.theme.couleurs = themeParId('classique').couleurs;
    if (!p.theme.polices) p.theme.polices = { titre: 'Montserrat', corps: 'Roboto' };
    if (!Array.isArray(p.slides) || !p.slides.length) p.slides = [nouvelleDiapositive(p, 'titre')];
    if (!p.meta) p.meta = {};
    var metaDefauts = nouvellePresentation().meta;
    Object.keys(metaDefauts).forEach(function (k) { if (p.meta[k] === undefined) p.meta[k] = metaDefauts[k]; });
    if (!p.guides) p.guides = { h: [], v: [] };
    if (!p.settings) p.settings = nouvellePresentation().settings;
    p.slides.forEach(function (s) {
      if (!s.id) s.id = uid('slide');
      if (!s.layout) s.layout = 'titreEtCorps';
      if (!s.background) s.background = fondDiapositive(p);
      if (!Array.isArray(s.elements)) s.elements = [];
      if (!s.transition) s.transition = { type: 'aucune', duration: 0.6 };
      if (!Array.isArray(s.animations)) s.animations = [];
      if (s.notes == null) s.notes = '';
      s.elements.forEach(function (e) {
        if (!e.id) e.id = uid(e.type || 'el');
        if (!e.fill) e.fill = { type: 'none', color: '#ffffff', color2: '#ffffff', angle: 90, opacity: 1 };
        if (!e.stroke) e.stroke = { color: '#202124', width: 0, style: 'solid', startArrow: false, endArrow: false };
        if (!e.shadow) e.shadow = { on: false, color: '#000000', blur: 12, offsetX: 2, offsetY: 4, opacity: 0.3 };
        if (e.opacity == null) e.opacity = 1;
        if (e.rotation == null) e.rotation = 0;
      });
    });
    return p;
  }

  // ── Galerie de modèles de diapositives ──────────────────────
  function modeleDiapositive(id, pres) {
    var W = pres.width, H = pres.height, t = pres.theme;
    var c1 = t.couleurs.accent1, c2 = t.couleurs.accent2, txt = t.couleurs.texte, fond = t.couleurs.fond;
    var elements = function (arr) { return arr.map(function (e) { return e; }); };
    if (id === 'agenda') {
      return elements([
        avecTheme(creerTexte('Programme', { x: 60, y: 36, w: 500, h: 64, fontSize: 38, bold: true, valign: 'middle', fontFamily: t.polices.titre, color: txt }), pres),
        avecTheme(creerTexte('<ol style="margin:0;padding-left:1.2em"><li>Introduction</li><li>Contexte &amp; enjeux</li><li>Proposition</li><li>Feuille de route</li><li>Questions</li></ol>', { x: 80, y: 130, w: W - 160, h: H - 190, fontSize: 24, valign: 'top', lineHeight: 1.65, fontFamily: t.polices.corps, color: txt }), pres)
      ]);
    }
    if (id === 'kpi') {
      return elements([
        creerForme('roundRect', { x: 0, y: 0, w: W, h: 110, fill: { type: 'solid', color: c1, color2: '#fff', angle: 90, opacity: 1 } }),
        avecTheme(creerTexte('Indicateurs clés', { x: 50, y: 28, w: W - 100, h: 54, fontSize: 34, bold: true, color: '#ffffff', valign: 'middle', fontFamily: t.polices.titre }), pres),
        creerForme('roundRect', { x: 50, y: 150, w: 260, h: 300, fill: { type: 'solid', color: '#ffffff', color2: '#fff', angle: 90, opacity: 1 }, stroke: { color: '#e1e5f0', width: 1, style: 'solid', startArrow: false, endArrow: false } }),
        creerForme('roundRect', { x: 350, y: 150, w: 260, h: 300, fill: { type: 'solid', color: '#ffffff', color2: '#fff', angle: 90, opacity: 1 }, stroke: { color: '#e1e5f0', width: 1, style: 'solid', startArrow: false, endArrow: false } }),
        creerForme('roundRect', { x: 650, y: 150, w: 260, h: 300, fill: { type: 'solid', color: '#ffffff', color2: '#fff', angle: 90, opacity: 1 }, stroke: { color: '#e1e5f0', width: 1, style: 'solid', startArrow: false, endArrow: false } }),
        avecTheme(creerTexte('<b style="font-size:52px;color:' + c1 + '">+42 %</b><br>Croissance annuelle', { x: 75, y: 190, w: 210, h: 220, fontSize: 20, align: 'center', valign: 'middle', color: txt, fontFamily: t.polices.corps }), pres),
        avecTheme(creerTexte('<b style="font-size:52px;color:' + c2 + '">1,2 M</b><br>Utilisateurs actifs', { x: 375, y: 190, w: 210, h: 220, fontSize: 20, align: 'center', valign: 'middle', color: txt, fontFamily: t.polices.corps }), pres),
        avecTheme(creerTexte('<b style="font-size:52px;color:' + t.couleurs.accent4 + '">98 %</b><br>Satisfaction client', { x: 675, y: 190, w: 210, h: 220, fontSize: 20, align: 'center', valign: 'middle', color: txt, fontFamily: t.polices.corps }), pres)
      ]);
    }
    if (id === 'citation') {
      return elements([
        creerForme('rect', { x: 70, y: 90, w: 8, h: 360, fill: { type: 'solid', color: c1, color2: '#fff', angle: 90, opacity: 1 } }),
        avecTheme(creerTexte('« La créativité, c’est l’intelligence qui s’amuse. »', { x: 120, y: 140, w: W - 200, h: 210, fontSize: 40, italic: true, valign: 'middle', lineHeight: 1.25, fontFamily: t.polices.titre, color: txt }), pres),
        avecTheme(creerTexte('— Auteur, fonction', { x: 120, y: 370, w: W - 200, h: 50, fontSize: 22, color: c1, fontFamily: t.polices.corps }), pres)
      ]);
    }
    if (id === 'chronologie') {
      var arr = [
        creerForme('rect', { x: 70, y: 290, w: W - 140, h: 4, fill: { type: 'solid', color: c1, color2: '#fff', angle: 90, opacity: 1 } }),
        avecTheme(creerTexte('Notre feuille de route', { x: 60, y: 40, w: 500, h: 60, fontSize: 36, bold: true, fontFamily: t.polices.titre, color: txt }), pres)
      ];
      var etapes = ['Q1 · Lancement', 'Q2 · Croissance', 'Q3 · Expansion', 'Q4 · International'];
      etapes.forEach(function (lab, i) {
        var cx = 70 + ((W - 140) / (etapes.length - 1)) * i;
        arr.push(creerForme('ellipse', { x: cx - 16, y: 276, w: 32, h: 32, fill: { type: 'solid', color: c1, color2: '#fff', angle: 90, opacity: 1 }, stroke: { color: '#ffffff', width: 4, style: 'solid', startArrow: false, endArrow: false } }));
        arr.push(avecTheme(creerTexte(lab, { x: cx - 90, y: i % 2 === 0 ? 190 : 330, w: 180, h: 56, fontSize: 18, bold: true, align: 'center', valign: 'middle', color: txt, fontFamily: t.polices.corps }), pres));
      });
      return arr;
    }
    if (id === 'comparaison') {
      return elements([
        avecTheme(creerTexte('Avant / Après', { x: 60, y: 36, w: 500, h: 60, fontSize: 36, bold: true, fontFamily: t.polices.titre, color: txt }), pres),
        creerForme('roundRect', { x: 60, y: 120, w: 400, h: 350, fill: { type: 'solid', color: '#f1f3f8', color2: '#fff', angle: 90, opacity: 1 } }),
        creerForme('roundRect', { x: 500, y: 120, w: 400, h: 350, fill: { type: 'solid', color: '#e8f0fe', color2: '#fff', angle: 90, opacity: 1 } }),
        avecTheme(creerTexte('Avant', { x: 90, y: 140, w: 340, h: 46, fontSize: 26, bold: true, color: txt, fontFamily: t.polices.corps }), pres),
        avecTheme(creerTexte('• Point clé<br>• Point clé<br>• Point clé', { x: 90, y: 200, w: 340, h: 240, fontSize: 20, valign: 'top', lineHeight: 1.6, color: txt, fontFamily: t.polices.corps }), pres),
        avecTheme(creerTexte('Après', { x: 530, y: 140, w: 340, h: 46, fontSize: 26, bold: true, color: c1, fontFamily: t.polices.corps }), pres),
        avecTheme(creerTexte('• Point clé<br>• Point clé<br>• Point clé', { x: 530, y: 200, w: 340, h: 240, fontSize: 20, valign: 'top', lineHeight: 1.6, color: txt, fontFamily: t.polices.corps }), pres)
      ]);
    }
    if (id === 'equipe') {
      return elements([
        avecTheme(creerTexte('Notre équipe', { x: 60, y: 36, w: 500, h: 60, fontSize: 36, bold: true, fontFamily: t.polices.titre, color: txt }), pres),
        creerForme('ellipse', { x: 150, y: 140, w: 140, h: 140, fill: { type: 'solid', color: c1, color2: '#fff', angle: 90, opacity: 1 } }),
        creerForme('ellipse', { x: 410, y: 140, w: 140, h: 140, fill: { type: 'solid', color: c2, color2: '#fff', angle: 90, opacity: 1 } }),
        creerForme('ellipse', { x: 670, y: 140, w: 140, h: 140, fill: { type: 'solid', color: t.couleurs.accent4, color2: '#fff', angle: 90, opacity: 1 } }),
        avecTheme(creerTexte('Prénom Nom<br><span style="font-size:16px">Fonction</span>', { x: 130, y: 300, w: 180, h: 80, fontSize: 22, bold: true, align: 'center', color: txt, fontFamily: t.polices.corps }), pres),
        avecTheme(creerTexte('Prénom Nom<br><span style="font-size:16px">Fonction</span>', { x: 390, y: 300, w: 180, h: 80, fontSize: 22, bold: true, align: 'center', color: txt, fontFamily: t.polices.corps }), pres),
        avecTheme(creerTexte('Prénom Nom<br><span style="font-size:16px">Fonction</span>', { x: 650, y: 300, w: 180, h: 80, fontSize: 22, bold: true, align: 'center', color: txt, fontFamily: t.polices.corps }), pres)
      ]);
    }
    // Modèle fiche de révision / plan
    return elements([
      avecTheme(creerTexte('Titre du sujet', { x: 50, y: 32, w: W - 100, h: 60, fontSize: 34, bold: true, fontFamily: t.polices.titre, color: c1 }), pres),
      creerForme('rect', { x: 50, y: 100, w: W - 100, h: 3, fill: { type: 'solid', color: c1, color2: '#fff', angle: 90, opacity: 1 } }),
      avecTheme(creerTexte('Points essentiels<br>• Idée n°1<br>• Idée n°2<br>• Idée n°3', { x: 60, y: 130, w: 400, h: 330, fontSize: 20, valign: 'top', lineHeight: 1.5, color: txt, fontFamily: t.polices.corps }), pres),
      avecTheme(creerTexte('À retenir<br>Résumé clé à compléter…', { x: 500, y: 130, w: W - 560, h: 330, fontSize: 20, valign: 'top', lineHeight: 1.5, color: txt, fontFamily: t.polices.corps }), pres),
      avecTheme(creerTexte('Nom · Date · Matière', { x: 50, y: H - 56, w: W - 100, h: 30, fontSize: 14, align: 'right', color: t.couleurs.accent6 || c1, fontFamily: t.polices.corps }), pres)
    ]);
  }

  var MODELES = [
    { id: 'agenda', nom: 'Programme', categorie: 'professionnel' },
    { id: 'kpi', nom: 'Indicateurs clés', categorie: 'professionnel' },
    { id: 'citation', nom: 'Citation', categorie: 'personnel' },
    { id: 'chronologie', nom: 'Chronologie', categorie: 'professionnel' },
    { id: 'comparaison', nom: 'Avant / Après', categorie: 'scolaire' },
    { id: 'equipe', nom: 'Équipe', categorie: 'professionnel' },
    { id: 'fiche', nom: 'Fiche de révision', categorie: 'scolaire' }
  ];

  // ── Composants prêts à insérer ──────────────────────────────
  function composant(id, pres) {
    var W = pres.width, H = pres.height, t = pres.theme, c1 = t.couleurs.accent1, txt = t.couleurs.texte;
    if (id === 'titreContenu') {
      return [
        creerTexte('Titre', { x: 60, y: 40, w: W - 120, h: 64, fontSize: 36, bold: true, fontFamily: t.polices.titre, color: txt }),
        creerTexte('Ajoutez votre contenu ici', { x: 60, y: 130, w: W - 120, h: 320, fontSize: 22, fontFamily: t.polices.corps, color: txt })
      ];
    }
    if (id === 'cartes') {
      var out = [];
      for (var i = 0; i < 3; i++) {
        out.push(creerForme('roundRect', { x: 50 + i * 300, y: 160, w: 260, h: 240, fill: { type: 'solid', color: i === 1 ? c1 : '#ffffff', color2: '#fff', angle: 90, opacity: 1 }, stroke: { color: '#d9dfec', width: 1, style: 'solid', startArrow: false, endArrow: false }, shadow: { on: true, color: '#000000', blur: 10, offsetX: 0, offsetY: 4, opacity: 0.12 } }));
        out.push(creerTexte('Titre ' + (i + 1) + '<br><span style="font-size:16px">Description courte</span>', { x: 70 + i * 300, y: 200, w: 220, h: 150, fontSize: 24, bold: true, align: 'center', valign: 'middle', color: i === 1 ? '#ffffff' : txt, fontFamily: t.polices.corps }));
      }
      return out;
    }
    if (id === 'etapes') {
      var arr = [];
      var noms = ['Étape 1', 'Étape 2', 'Étape 3'];
      for (var j = 0; j < 3; j++) {
        arr.push(creerForme('ellipse', { x: 120 + j * 280, y: 200, w: 110, h: 110, fill: { type: 'solid', color: t.couleurs['accent' + (j + 1)] || c1, color2: '#fff', angle: 90, opacity: 1 }, html: String(j + 1), fontSize: 42, bold: true, color: '#ffffff', align: 'center', valign: 'middle' }));
        arr.push(creerTexte(noms[j], { x: 70 + j * 280, y: 330, w: 210, h: 40, fontSize: 20, bold: true, align: 'center', color: txt, fontFamily: t.polices.corps }));
      }
      return arr;
    }
    if (id === 'citation') {
      return [
        creerForme('rect', { x: 90, y: 150, w: 6, h: 220, fill: { type: 'solid', color: c1, color2: '#fff', angle: 90, opacity: 1 } }),
        creerTexte('« Votre citation inspirante ici »', { x: 130, y: 160, w: W - 240, h: 150, fontSize: 34, italic: true, valign: 'middle', fontFamily: t.polices.titre, color: txt }),
        creerTexte('— Auteur', { x: 130, y: 320, w: W - 240, h: 40, fontSize: 18, color: c1, fontFamily: t.polices.corps })
      ];
    }
    if (id === 'imageTexte') {
      return [
        creerImage('', { x: 60, y: 110, w: 380, h: 320, placeholder: true, alt: 'Image' }),
        creerTexte('Titre', { x: 490, y: 120, w: W - 550, h: 60, fontSize: 32, bold: true, fontFamily: t.polices.titre, color: txt }),
        creerTexte('Texte descriptif à compléter.', { x: 490, y: 200, w: W - 550, h: 220, fontSize: 20, fontFamily: t.polices.corps, color: txt })
      ];
    }
    if (id === 'tableauComparatif') {
      return [creerTable(4, 3, { x: 100, y: 120, w: W - 200, h: 300 })];
    }
    return [];
  }

  var COMPOSANTS = [
    { id: 'titreContenu', nom: 'Titre + contenu' },
    { id: 'cartes', nom: 'Trois cartes' },
    { id: 'etapes', nom: 'Trois étapes' },
    { id: 'citation', nom: 'Citation' },
    { id: 'imageTexte', nom: 'Image + texte' },
    { id: 'tableauComparatif', nom: 'Tableau comparatif' }
  ];

  // ── Modèles de présentation complets (galerie) ───────────────
  function creerPresentationModele(id) {
    var pres;
    if (id === 'scolaire') {
      pres = nouvellePresentation('Exposé scolaire', 'universite');
      pres.slides = [
        nouvelleDiapositive(pres, 'titre', { elements: [
          creerForme('rect', { x: 0, y: 0, w: 960, h: 540, fill: { type: 'gradient', color: '#1d4ed8', color2: '#60a5fa', angle: 135, opacity: 1 } }),
          creerTexte('Titre de l’exposé', { x: 80, y: 190, w: 800, h: 90, fontSize: 52, bold: true, align: 'center', valign: 'middle', color: '#ffffff', fontFamily: 'Merriweather' }),
          creerTexte('Nom · Classe · Date', { x: 80, y: 300, w: 800, h: 44, fontSize: 22, align: 'center', color: '#e0e7ff', fontFamily: 'Source Sans 3' })
        ] }),
        nouvelleDiapositive(pres, 'titreEtCorps', { elements: [
          creerTexte('Introduction', { x: 60, y: 40, w: 840, h: 70, fontSize: 38, bold: true, color: '#1d4ed8', fontFamily: 'Merriweather' }),
          creerTexte('• Présentez le sujet<br>• Annoncez votre problématique<br>• Donnez le plan de l’exposé', { x: 60, y: 150, w: 840, h: 300, fontSize: 26, lineHeight: 1.6, fontFamily: 'Source Sans 3' })
        ] }),
        nouvelleDiapositive(pres, 'deuxColonnes', { elements: [
          creerTexte('Développement', { x: 60, y: 40, w: 840, h: 70, fontSize: 38, bold: true, color: '#1d4ed8', fontFamily: 'Merriweather' }),
          creerTexte('Partie 1<br><br>Vos arguments et exemples…', { x: 60, y: 150, w: 400, h: 300, fontSize: 24, lineHeight: 1.5, fontFamily: 'Source Sans 3' }),
          creerTexte('Partie 2<br><br>Vos arguments et exemples…', { x: 500, y: 150, w: 400, h: 300, fontSize: 24, lineHeight: 1.5, fontFamily: 'Source Sans 3' })
        ] }),
        nouvelleDiapositive(pres, 'titreSeul', { elements: [
          creerTexte('Conclusion', { x: 100, y: 200, w: 760, h: 140, fontSize: 60, bold: true, align: 'center', valign: 'middle', color: '#1d4ed8', fontFamily: 'Merriweather' }),
          creerTexte('Merci de votre attention', { x: 200, y: 340, w: 560, h: 50, fontSize: 24, align: 'center', color: '#334155', fontFamily: 'Source Sans 3' })
        ] })
      ];
    } else if (id === 'pitch') {
      pres = nouvellePresentation('Pitch professionnel', 'entreprise');
      pres.slides = [
        nouvelleDiapositive(pres, 'titre', { elements: [
          creerForme('rect', { x: 0, y: 0, w: 960, h: 540, fill: { type: 'solid', color: '#0f4c81', color2: '#fff', angle: 90, opacity: 1 } }),
          creerTexte('Votre entreprise', { x: 80, y: 180, w: 800, h: 90, fontSize: 54, bold: true, align: 'center', color: '#ffffff', fontFamily: 'Montserrat' }),
          creerTexte('La solution qui change tout', { x: 80, y: 290, w: 800, h: 46, fontSize: 24, align: 'center', color: '#fbbf24', fontFamily: 'Roboto' })
        ] }),
        nouvelleDiapositive(pres, 'titreEtCorps', { elements: [
          creerTexte('Le problème', { x: 60, y: 40, w: 840, h: 70, fontSize: 38, bold: true, color: '#0f4c81', fontFamily: 'Montserrat' }),
          creerTexte('• Décrivez le problème client<br>• Chiffrez l’enjeu<br>• Expliquez pourquoi c’est urgent', { x: 60, y: 150, w: 840, h: 300, fontSize: 26, lineHeight: 1.6 })
        ] }),
        nouvelleDiapositive(pres, 'titreEtCorps', { elements: [
          creerTexte('Notre solution', { x: 60, y: 40, w: 840, h: 70, fontSize: 38, bold: true, color: '#0f4c81', fontFamily: 'Montserrat' }),
          creerTexte('• Proposition de valeur unique<br>• Comment ça marche<br>• Ce qui nous différencie', { x: 60, y: 150, w: 840, h: 300, fontSize: 26, lineHeight: 1.6 })
        ] }),
        nouvelleDiapositive(pres, 'rien', { elements: [
          creerTexte('Merci !', { x: 100, y: 190, w: 760, h: 110, fontSize: 64, bold: true, align: 'center', color: '#0f4c81', fontFamily: 'Montserrat' }),
          creerTexte('contact@exemple.fr · www.exemple.fr', { x: 100, y: 330, w: 760, h: 50, fontSize: 22, align: 'center', color: '#475569' })
        ] })
      ];
    } else {
      pres = nouvellePresentation('Présentation vierge', 'moderne');
      pres.slides = [nouvelleDiapositive(pres, 'titre'), nouvelleDiapositive(pres, 'titreEtCorps')];
    }
    return pres;
  }

  function creerDiaporamaVierge(titre) { return nouvellePresentation(titre || 'Présentation sans titre', 'moderne'); }

  // Dictionnaire orthographique intégré compact (mots fréquents FR + EN)
  var DICTIONNAIRE = {};
  ('le la les des de du un une et en à a au aux ce cet cette ces je tu il elle nous vous ils elles on ne pas ' +
   'que qui quoi dont où est sont était être avoir ai as avons avez ont fait faire peut peuvent doit doivent ' +
   'dans sur pour par avec sans sous entre vers chez comme plus moins très tout tous toute toutes autre autres ' +
   'même aussi mais ou donc car si alors quand comment pourquoi présentation diapositive diapositives slide ' +
   'titre texte image forme tableau graphique animation transition thème contenu projet équipe résultat ' +
   'objectif plan action analyse contexte solution exemple introduction conclusion section partie étape ' +
   'the and for that with this from have will your you are not can but all any our out use new more one two ' +
   'slide presentation title text image shape table chart animation transition theme content project team result ' +
   'goal plan action analysis context solution example introduction conclusion section step').split(/\s+/).forEach(function (m) {
    DICTIONNAIRE[m.toLowerCase()] = true;
  });

  window.VSlideModele = {
    uid: uid, clone: clone, echapper: echapper,
    THEMES: THEMES, themeParId: themeParId, DIMENSIONS: DIMENSIONS,
    LAYOUTS: LAYOUTS, layoutParId: layoutParId,
    FORMES: FORMES, MODELES: MODELES, COMPOSANTS: COMPOSANTS,
    cataloguePolices: cataloguePolices, policeCss: policeCss,
    styleTexteDefaut: styleTexteDefaut,
    creerTexte: creerTexte, creerForme: creerForme, creerLigne: creerLigne,
    creerImage: creerImage, creerTable: creerTable, creerGraphique: creerGraphique,
    creerDiagramme: creerDiagramme, creerVideo: creerVideo, creerAudio: creerAudio,
    creerCamera: creerCamera, sourceVideo: sourceVideo,
    fondDiapositive: fondDiapositive,
    nouvelleDiapositive: nouvelleDiapositive, nouvellePresentation: nouvellePresentation,
    normaliserPresentation: normaliserPresentation,
    modeleDiapositive: modeleDiapositive, composant: composant,
    creerPresentationModele: creerPresentationModele,
    creerDiaporamaVierge: creerDiaporamaVierge,
    DICTIONNAIRE: DICTIONNAIRE
  };
})();
