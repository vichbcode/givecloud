// ════════════════════════════════════════════════════════════════
// VSlide — inspecteur de format (onglets, contrôles)
// ════════════════════════════════════════════════════════════════
(function () {
  'use strict';
  var VS = window.VS;
  var U = VS.util, M = VS.M;
  var $ = U.$, esc = U.esc, ic = VS.icone, num = U.num;

  function getPath(obj, chemin) {
    if (!obj) return undefined;
    var p = String(chemin).split('.');
    var cur = obj;
    for (var i = 0; i < p.length; i++) {
      if (cur == null) return undefined;
      cur = cur[p[i]];
    }
    return cur;
  }
  function setPath(obj, chemin, val) {
    var p = String(chemin).split('.');
    var cur = obj;
    for (var i = 0; i < p.length - 1; i++) {
      if (cur[p[i]] == null || typeof cur[p[i]] !== 'object') cur[p[i]] = {};
      cur = cur[p[i]];
    }
    cur[p[p.length - 1]] = val;
  }

  function inputCouleur(prop, val, attrName) {
    var a = attrName || 'data-el-prop';
    return '<input type="color" class="vs-insp-couleur" value="' + esc(val || '#000000') + '" ' + a + '="' + esc(prop) + '">';
  }
  function inputNombre(prop, val, min, max, step, attrName) {
    var a = attrName || 'data-el-prop';
    return '<input type="number" value="' + esc(val) + '" ' + a + '="' + esc(prop) + '"' +
      (min != null ? ' min="' + min + '"' : '') + (max != null ? ' max="' + max + '"' : '') +
      (step != null ? ' step="' + step + '"' : '') + '>';
  }
  function inputRange(prop, val, min, max, step, attrName) {
    var a = attrName || 'data-el-prop';
    return '<div class="vs-glissiere-insp"><input type="range" value="' + esc(val) + '" ' + a + '="' + esc(prop) + '" min="' + min + '" max="' + max + '" step="' + step + '"><span class="val">' + esc(val) + '</span></div>';
  }
  function selectProp(prop, val, options, attrName) {
    var a = attrName || 'data-el-prop';
    return '<select ' + a + '="' + esc(prop) + '">' + options.map(function (o) {
      var v = typeof o === 'string' ? o : o.v, t = typeof o === 'string' ? o : o.t;
      return '<option value="' + esc(v) + '"' + (String(val == null ? '' : val) === String(v) ? ' selected' : '') + '>' + esc(t) + '</option>';
    }).join('') + '</select>';
  }
  function caseProp(prop, val, label, attrName) {
    var a = attrName || 'data-el-prop';
    return '<label class="vs-case"><input type="checkbox" ' + a + '="' + esc(prop) + '"' + (val ? ' checked' : '') + '><span>' + esc(label) + '</span></label>';
  }
  function sec(titre, contenu, extra) {
    return '<div class="vs-section"' + (extra || '') + '><h4>' + esc(titre) + '</h4>' + contenu + '</div>';
  }
  function champ(label, contenu, classe) {
    return '<div class="vs-champ' + (classe ? ' ' + classe : '') + '"><label>' + esc(label) + '</label>' + contenu + '</div>';
  }
  function btnInsp(act, arg, label, icone, actif) {
    return '<button type="button" class="vs-btn vs-btn-petit vs-btn-plat' + (actif ? ' actif' : '') + '" data-act="' + esc(act) + '"' + (arg != null ? ' data-arg="' + esc(arg) + '"' : '') + '>' +
      (icone ? ic(icone, 15) : '') + (label ? '<span>' + esc(label) + '</span>' : '') + '</button>';
  }
  function btnIcone(act, arg, icone, titre, actif) {
    return '<button type="button" class="vs-bouton-icone' + (actif ? ' actif' : '') + '" data-act="' + esc(act) + '"' + (arg != null ? ' data-arg="' + esc(arg) + '"' : '') + '" title="' + esc(titre || '') + '" aria-label="' + esc(titre || '') + '">' + ic(icone, 17) + '</button>';
  }
  function texteStyleControles(e) {
    var polices = M.cataloguePolices().map(function (p) { return { v: p.nom, t: p.nom }; });
    var html = '';
    html += '<div class="vs-champ-deux">' +
      '<div class="vs-champ"><label>Police</label>' + selectProp('fontFamily', e.fontFamily || 'Roboto', polices) + '</div>' +
      '<div class="vs-champ"><label>Taille</label>' + inputNombre('fontSize', e.fontSize || 18, 6, 500, 1) + '</div></div>';
    html += '<div class="vs-groupe-btns" style="margin-bottom:8px">' +
      btnIcone('styleTexte', 'bold', 'bold', 'Gras', e.bold) +
      btnIcone('styleTexte', 'italic', 'italic', 'Italique', e.italic) +
      btnIcone('styleTexte', 'underline', 'underline', 'Souligné', e.underline) +
      btnIcone('styleTexte', 'strike', 'strike', 'Barré', e.strike) +
      btnIcone('styleTexte', 'superscript', 'text', 'Exposant', e.superscript) +
      btnIcone('styleTexte', 'subscript', 'text', 'Indice', e.subscript) +
      '</div>';
    html += '<div class="vs-champ-deux">' +
      '<div class="vs-champ"><label>Couleur</label>' + inputCouleur('color', e.color || '#202124') + '</div>' +
      '<div class="vs-champ"><label>Surlignage</label><input type="color" class="vs-insp-couleur" value="' + esc(e.highlight && e.highlight !== 'transparent' ? e.highlight : '#ffff00') + '" data-el-prop="highlight"></div>' +
      '</div>';
    html += '<div class="vs-groupe-btns" style="margin-bottom:8px">' +
      btnIcone('alignementTexte', 'left', 'alignLeft', 'Aligner à gauche', e.align === 'left') +
      btnIcone('alignementTexte', 'center', 'alignCenter', 'Centrer', e.align === 'center') +
      btnIcone('alignementTexte', 'right', 'alignRight', 'Aligner à droite', e.align === 'right') +
      btnIcone('alignementTexte', 'justify', 'alignJustify', 'Justifier', e.align === 'justify') +
      '<span style="width:4px"></span>' +
      btnIcone('alignementVertical', 'top', 'valignTop', 'Haut', e.valign === 'top') +
      btnIcone('alignementVertical', 'middle', 'valignMiddle', 'Milieu', e.valign === 'middle') +
      btnIcone('alignementVertical', 'bottom', 'valignBottom', 'Bas', e.valign === 'bottom') +
      '</div>';
    html += '<div class="vs-champ-deux">' +
      '<div class="vs-champ"><label>Interligne</label>' + inputNombre('lineHeight', U.num(e.lineHeight, 1.25), 0.5, 4, 0.05) + '</div>' +
      '<div class="vs-champ"><label>Marges</label>' + inputNombre('padding', U.num(e.padding, 6), 0, 100, 1) + '</div>' +
      '</div>';
    html += '<div class="vs-groupe-btns" style="margin-bottom:6px">' +
      btnIcone('liste', 'ul', 'listBullet', 'Liste à puces', e.bullet === 'ul') +
      btnIcone('liste', 'ol', 'listNumber', 'Liste numérotée', e.bullet === 'ol') +
      btnIcone('liste', 'none', 'close', 'Retirer les puces') +
      '<span style="width:4px"></span>' +
      btnIcone('modifierLien', null, 'link', e.link ? 'Modifier le lien (' + e.link + ')' : 'Ajouter un lien', Boolean(e.link)) +
      '</div>';
    return html;
  }
  function remplissageControles(e) {
    var f = e.fill || {};
    var html = '';
    html += champ('Type', selectProp('fill.type', f.type || 'none', [
      { v: 'none', t: 'Aucun' }, { v: 'solid', t: 'Couleur unie' }, { v: 'gradient', t: 'Dégradé' }
    ]));
    html += '<div class="vs-champ-deux">' +
      '<div class="vs-champ"><label>Couleur</label>' + inputCouleur('fill.color', f.color || '#ffffff') + '</div>' +
      '<div class="vs-champ"><label>Opacité</label>' + inputNombre('fill.opacity', U.num(f.opacity, 1), 0, 1, 0.05) + '</div></div>';
    html += '<div class="vs-champ-deux">' +
      '<div class="vs-champ"><label>Couleur 2</label>' + inputCouleur('fill.color2', f.color2 || '#dfe3ff') + '</div>' +
      '<div class="vs-champ"><label>Angle</label>' + inputNombre('fill.angle', U.num(f.angle, 90), 0, 360, 1) + '</div></div>';
    return html;
  }
  function bordureControles(e) {
    var s = e.stroke || {};
    var html = '';
    html += '<div class="vs-champ-deux">' +
      '<div class="vs-champ"><label>Couleur</label>' + inputCouleur('stroke.color', s.color || '#202124') + '</div>' +
      '<div class="vs-champ"><label>Épaisseur</label>' + inputNombre('stroke.width', U.num(s.width, e.type === 'line' ? 2 : 0), 0, 60, 0.5) + '</div></div>';
    html += champ('Style', selectProp('stroke.style', s.style || 'solid', [
      { v: 'solid', t: 'Continu' }, { v: 'dash', t: 'Tirets' }, { v: 'dot', t: 'Pointillés' }
    ]));
    if (e.type === 'line') {
      html += '<div class="vs-groupe-btns">' +
        '<label class="vs-case"><input type="checkbox" data-el-prop="stroke.startArrow"' + (s.startArrow ? ' checked' : '') + '><span>Début</span></label>' +
        '<label class="vs-case"><input type="checkbox" data-el-prop="stroke.endArrow"' + (s.endArrow ? ' checked' : '') + '><span>Fin</span></label></div>';
    }
    return html;
  }
  function ombreControles(e) {
    var sh = e.shadow || {};
    var html = caseProp('shadow.on', sh.on, 'Ombre portée');
    html += '<div class="vs-champ-deux">' +
      '<div class="vs-champ"><label>Couleur</label>' + inputCouleur('shadow.color', sh.color || '#000000') + '</div>' +
      '<div class="vs-champ"><label>Opacité</label>' + inputNombre('shadow.opacity', U.num(sh.opacity, 0.3), 0, 1, 0.05) + '</div></div>';
    html += '<div class="vs-champ-deux">' +
      '<div class="vs-champ"><label>Flou</label>' + inputNombre('shadow.blur', U.num(sh.blur, 8), 0, 80, 1) + '</div>' +
      '<div class="vs-champ"><label>Décalage X</label>' + inputNombre('shadow.offsetX', U.num(sh.offsetX, 2), -60, 60, 1) + '</div></div>';
    html += champ('Décalage Y', inputNombre('shadow.offsetY', U.num(sh.offsetY, 4), -60, 60, 1));
    return html;
  }
  function commentairesHtml(liste, cible) {
    if (!liste || !liste.length) return '';
    return '<div class="vs-commentaires-liste">' + liste.map(function (c, i) {
      return '<div class="vs-commentaire-item"><div><strong>' + esc(c.auteur || 'Moi') + '</strong><span>' + esc(U.formaterDate(c.date)) + '</span></div>' +
        '<p>' + esc(c.texte || '') + '</p>' +
        (VS.etat.readOnly ? '' : '<button type="button" class="vs-lien-danger" data-act="supprimerCommentaire" data-arg="' + i + '" data-cible="' + esc(cible || 'element') + '">Supprimer</button>') +
        '</div>';
    }).join('') + '</div>';
  }

  function panneauElement(e) {
    var etat = VS.etat, html = '';
    if (etat.selection.length > 1) {
      var l = VS.elementsSelectionnes();
      html += '<p class="vs-aide">' + l.length + ' éléments sélectionnés.</p>';
      html += '<div class="vs-section"><h4>Organiser</h4><div class="vs-groupe-btns">' +
        btnInsp('grouper', null, 'Grouper', 'group') +
        btnInsp('dissocier', null, 'Dissocier', 'ungroup') +
        btnInsp('dupliquerSelection', null, 'Dupliquer', 'duplicate') +
        btnInsp('supprimerSelection', null, 'Supprimer', 'trash') +
        '</div></div>';
      html += '<div class="vs-section"><h4>Aligner</h4><div class="vs-groupe-btns">' +
        btnIcone('aligner', 'gauche', 'alignLeft', 'Aligner à gauche') +
        btnIcone('aligner', 'centreH', 'alignCenter', 'Centrer horizontalement') +
        btnIcone('aligner', 'droite', 'alignRight', 'Aligner à droite') +
        btnIcone('aligner', 'haut', 'valignTop', 'Aligner en haut') +
        btnIcone('aligner', 'centreV', 'valignMiddle', 'Centrer verticalement') +
        btnIcone('aligner', 'bas', 'valignBottom', 'Aligner en bas') +
        '</div><div class="vs-groupe-btns" style="margin-top:6px">' +
        btnInsp('repartir', 'h', 'Répartir H', 'swap') +
        btnInsp('repartir', 'v', 'Répartir V', 'swap') +
        '</div></div>';
      html += '<div class="vs-section"><h4>Apparence</h4>' + caseProp('shadow.on', l.every(function (x) { return x.shadow && x.shadow.on; }), 'Ombre portée') + '</div>';
      return html;
    }
    if (!e) return html;
    if (e.type === 'text' || e.type === 'shape') {
      html += sec(e.type === 'text' ? 'Texte' : 'Texte de la forme', texteStyleControles(e));
      if (e.type === 'shape') {
        var formes = M.FORMES.map(function (f) { return { v: f.id, t: f.nom }; });
        html += sec('Forme', champ('Forme', selectProp('shape', e.shape, formes)) +
          (e.shape === 'roundRect' || e.shape === 'callout' || e.shape === 'arrowRight' || e.shape === 'chevron' ? champ('Arrondi', inputNombre('adjust', U.num(e.adjust, 0.2), 0, 1, 0.02)) : ''));
        html += sec('Remplissage', remplissageControles(e));
        html += sec('Bordure', bordureControles(e));
      } else {
        html += sec('Remplissage', remplissageControles(e));
      }
      if (!e.bullet && (e.type === 'text')) {
        var wa = (e.wordArt && e.wordArt.type) || '';
        html += sec('Word Art', champ('Style', selectProp('wordArt.type', wa, [
          { v: '', t: 'Aucun' }, { v: 'ombre', t: 'Ombre' }, { v: 'neon', t: 'Néon' },
          { v: 'dore', t: 'Doré' }, { v: 'contour', t: 'Contour' }, { v: 'degrade', t: 'Dégradé' }
        ])));
      }
      html += sec('Ombre', ombreControles(e));
    } else if (e.type === 'line') {
      html += sec('Ligne', champ('Type', selectProp('lineType', e.lineType || 'line', [
        { v: 'line', t: 'Ligne droite' }, { v: 'elbow', t: 'Coudée' }, { v: 'curved', t: 'Courbe' },
        { v: 'curve', t: 'Arc' }, { v: 'freehand', t: 'Gribouillage' }
      ])));
      html += sec('Trait', bordureControles(e));
      html += sec('Ombre', ombreControles(e));
    } else if (e.type === 'image') {
      html += sec('Image', 
        '<div class="vs-groupe-btns" style="margin-bottom:8px">' +
        btnInsp('remplacerImage', null, 'Remplacer', 'image') +
        btnInsp('reinitialiserImage', null, 'Réinitialiser', 'refresh') +
        '</div>' +
        champ('Texte alternatif', '<input type="text" data-el-prop="alt" value="' + esc(e.alt || '') + '">'));
      var crop = e.crop || { top: 0, right: 0, bottom: 0, left: 0 };
      html += sec('Recadrer', '<div class="vs-champ-deux">' +
        '<div class="vs-champ"><label>Haut</label>' + inputNombre('crop.top', crop.top, 0, 90, 1) + '</div>' +
        '<div class="vs-champ"><label>Bas</label>' + inputNombre('crop.bottom', crop.bottom, 0, 90, 1) + '</div></div>' +
        '<div class="vs-champ-deux">' +
        '<div class="vs-champ"><label>Gauche</label>' + inputNombre('crop.left', crop.left, 0, 90, 1) + '</div>' +
        '<div class="vs-champ"><label>Droite</label>' + inputNombre('crop.right', crop.right, 0, 90, 1) + '</div></div>' +
        champ('Masque', selectProp('mask', e.mask || 'none', [
          { v: 'none', t: 'Aucun' }, { v: 'circle', t: 'Cercle' }, { v: 'ellipse', t: 'Ellipse' },
          { v: 'roundRect', t: 'Rectangle arrondi' }, { v: 'triangle', t: 'Triangle' }, { v: 'diamond', t: 'Losange' },
          { v: 'hexagon', t: 'Hexagone' }, { v: 'star', t: 'Étoile' }, { v: 'parallelogram', t: 'Parallélogramme' }, { v: 'chevron', t: 'Chevron' }
        ])));
      html += sec('Filtres et réglages',
        '<div class="vs-champ-deux">' +
        '<div class="vs-champ"><label>Luminosité</label>' + inputNombre('brightness', U.num(e.brightness, 100), 0, 200, 1) + '</div>' +
        '<div class="vs-champ"><label>Contraste</label>' + inputNombre('contrast', U.num(e.contrast, 100), 0, 200, 1) + '</div></div>' +
        '<div class="vs-champ-deux">' +
        '<div class="vs-champ"><label>Saturation</label>' + inputNombre('saturation', U.num(e.saturation, 100), 0, 200, 1) + '</div>' +
        '<div class="vs-champ"><label>Niveaux gris</label>' + inputNombre('grayscale', U.num(e.grayscale, 0), 0, 100, 1) + '</div></div>' +
        '<div class="vs-champ-deux">' +
        '<div class="vs-champ"><label>Sépia</label>' + inputNombre('sepia', U.num(e.sepia, 0), 0, 100, 1) + '</div>' +
        '<div class="vs-champ"><label>Teinte</label>' + inputNombre('hue', U.num(e.hue, 0), -180, 180, 1) + '</div></div>' +
        '<div class="vs-champ-deux">' +
        '<div class="vs-champ"><label>Transparence</label>' + inputNombre('transparency', U.num(e.transparency, 0), 0, 100, 1) + '</div>' +
        '<div class="vs-champ"><label>Teinte</label>' + selectProp('recolor', e.recolor || 'none', [
          { v: 'none', t: 'Aucune' }, { v: '#1a73e8', t: 'Bleu' }, { v: '#188038', t: 'Vert' }, { v: '#d93025', t: 'Rouge' },
          { v: '#f9ab00', t: 'Jaune' }, { v: '#9334e6', t: 'Violet' }, { v: '#202124', t: 'Noir' }
        ]) + '</div></div>' +
        champ('Bordure', '<div style="display:flex;gap:6px;flex:1">' + inputCouleur('borderColor', e.borderColor || '#ffffff') +
          inputNombre('borderWidth', U.num(e.borderWidth, 0), 0, 40, 1) + '</div>') +
        caseProp('reflection', e.reflection, 'Reflet sous l’image') +
        caseProp('lockRatio', e.lockRatio, 'Conserver les proportions'));
      html += sec('Ombre', ombreControles(e));
    } else if (e.type === 'table') {
      var cellInfo = '';
      var cel = null, cellIdx = -1;
      if (VS.etat.editing && VS.etat.editing.id === e.id && VS.etat.editing.cell) {
        var pp = VS.etat.editing.cell.split(':');
        cellIdx = num(pp[0]) * num(e.cols, 1) + num(pp[1]);
        cel = e.cells && e.cells[cellIdx];
      }
      html += sec('Tableau', '<div class="vs-groupe-btns">' +
        btnInsp('tableauLigne', 'ajouter', 'Ligne +', 'plus') +
        btnInsp('tableauLigne', 'supprimer', 'Ligne −', 'minus') +
        btnInsp('tableauColonne', 'ajouter', 'Colonne +', 'plus') +
        btnInsp('tableauColonne', 'supprimer', 'Colonne −', 'minus') +
        '</div><div class="vs-champ-deux" style="margin-top:8px">' +
        '<div class="vs-champ"><label>Lignes</label>' + inputNombre('rows', e.rows, 1, 50, 1) + '</div>' +
        '<div class="vs-champ"><label>Colonnes</label>' + inputNombre('cols', e.cols, 1, 50, 1) + '</div></div>' +
        '<div class="vs-champ-deux">' +
        '<div class="vs-champ"><label>Police</label>' + selectProp('fontFamily', e.fontFamily || 'Roboto', M.cataloguePolices().map(function (p) { return { v: p.nom, t: p.nom }; })) + '</div>' +
        '<div class="vs-champ"><label>Taille</label>' + inputNombre('fontSize', e.fontSize || 14, 6, 120, 1) + '</div></div>' +
        '<div class="vs-champ-deux">' +
        '<div class="vs-champ"><label>Marge cell.</label>' + inputNombre('cellPadding', U.num(e.cellPadding, 8), 0, 60, 1) + '</div>' +
        '<div class="vs-champ"><label>Bordure</label>' + inputNombre('borderWidth', U.num(e.borderWidth, 1), 0, 20, 1) + '</div></div>' +
        champ('Couleur bord.', inputCouleur('borderColor', e.borderColor || '#c9d1e0')) +
        '<div class="vs-groupe-btns">' +
        '<label class="vs-case"><input type="checkbox" data-act-case="tableauEntete" data-arg="ligne"' + (e.headerRow ? ' checked' : '') + '><span>Ligne d’en-tête</span></label>' +
        '<label class="vs-case"><input type="checkbox" data-act-case="tableauEntete" data-arg="colonne"' + (e.headerCol ? ' checked' : '') + '><span>Colonne d’en-tête</span></label>' +
        '</div>');
      if (cel) {
        html += sec('Cellule active (' + VS.etat.editing.cell.replace(':', ' ; ') + ')',
          '<div class="vs-groupe-btns" style="margin-bottom:8px">' +
          btnIcone('styleCellule', 'bold', 'bold', 'Gras', cel.bold) +
          btnIcone('styleCellule', 'italic', 'italic', 'Italique', cel.italic) +
          '</div>' +
          '<div class="vs-champ-deux">' +
          '<div class="vs-champ"><label>Fond</label><input type="color" class="vs-insp-couleur" value="' + esc(cel.fill || '#ffffff') + '" data-cell-prop="fill"></div>' +
          '<div class="vs-champ"><label>Texte</label><input type="color" class="vs-insp-couleur" value="' + esc(cel.color || '#202124') + '" data-cell-prop="color"></div></div>' +
          '<div class="vs-champ-deux">' +
          '<div class="vs-champ"><label>Taille</label><input type="number" value="' + esc(cel.fontSize || e.fontSize || 14) + '" data-cell-prop="fontSize" min="6" max="120"></div>' +
          '<div class="vs-champ"><label>Align.</label>' + selectProp('align', cel.align || 'left', [{ v: 'left', t: 'Gauche' }, { v: 'center', t: 'Centre' }, { v: 'right', t: 'Droite' }], 'data-cell-prop') + '</div></div>' +
          champ('Vertical', selectProp('valign', cel.valign || 'middle', [{ v: 'top', t: 'Haut' }, { v: 'middle', t: 'Milieu' }, { v: 'bottom', t: 'Bas' }], 'data-cell-prop')));
      } else {
        html += '<p class="vs-aide">Double-cliquez dans une cellule pour la modifier et accéder à sa mise en forme.</p>';
      }
    } else if (e.type === 'chart') {
      var kinds = [
        { v: 'column', t: 'Colonnes' }, { v: 'bar', t: 'Barres' }, { v: 'line', t: 'Courbes' },
        { v: 'area', t: 'Aires' }, { v: 'pie', t: 'Secteurs' }, { v: 'doughnut', t: 'Anneau' }, { v: 'scatter', t: 'Nuage de points' }
      ];
      html += sec('Graphique', champ('Type', selectProp('chartKind', e.chartKind || 'column', kinds)) +
        champ('Titre', '<input type="text" data-el-prop="title" value="' + esc(e.title || '') + '">') +
        '<div class="vs-groupe-btns">' +
        '<label class="vs-case"><input type="checkbox" data-el-prop="showLegend"' + (e.showLegend ? ' checked' : '') + '><span>Légende</span></label>' +
        '<label class="vs-case"><input type="checkbox" data-el-prop="showValues"' + (e.showValues ? ' checked' : '') + '><span>Valeurs</span></label>' +
        '<label class="vs-case"><input type="checkbox" data-el-prop="showGrid"' + (e.showGrid ? ' checked' : '') + '><span>Grille</span></label>' +
        '</div>');
      html += sec('Données', '<div class="vs-donnees-graphique">' +
        (e.data || []).map(function (d, i) {
          return '<div class="vs-ligne-donnee"><input type="text" data-chart-key="label" data-index="' + i + '" value="' + esc(d.label || '') + '" placeholder="Libellé">' +
            '<input type="number" data-chart-key="value" data-index="' + i + '" value="' + esc(d.value) + '" placeholder="Valeur">' +
            btnIcone('chartDataSupprimer', i, 'close', 'Supprimer la ligne') + '</div>';
        }).join('') + '</div>' + btnInsp('chartDataAjouter', null, 'Ajouter une ligne', 'plus'));
    } else if (e.type === 'diagram') {
      html += sec('Diagramme', champ('Type', selectProp('diagramKind', e.diagramKind || 'process', [
        { v: 'process', t: 'Processus' }, { v: 'cycle', t: 'Cycle' }, { v: 'hierarchy', t: 'Hiérarchie' },
        { v: 'relation', t: 'Relation' }, { v: 'timeline', t: 'Chronologie' }, { v: 'grid', t: 'Grille' }
      ])) +
        champ('Titre', '<input type="text" data-el-prop="title" value="' + esc(e.title || '') + '">') +
        '<div class="vs-champ-deux">' +
        '<div class="vs-champ"><label>Taille</label>' + inputNombre('fontSize', e.fontSize || 14, 6, 60, 1) + '</div>' +
        '<div class="vs-champ"><label>Texte</label>' + inputCouleur('textColor', e.textColor || '#ffffff') + '</div></div>');
      html += sec('Éléments', (e.items || []).map(function (it, i) {
        return '<div class="vs-item-diagramme"><div class="vs-ligne-donnee">' +
          '<input type="color" class="vs-insp-couleur" data-diag-prop="color" data-index="' + i + '" value="' + esc(it.color || '#4285f4') + '">' +
          '<input type="text" data-diag-prop="label" data-index="' + i + '" value="' + esc(it.label || '') + '" placeholder="Libellé">' +
          btnIcone('diagramItemMonter', i, 'up', 'Monter') +
          btnIcone('diagramItemSupprimer', i, 'trash', 'Supprimer') +
          '</div><input type="text" data-diag-prop="description" data-index="' + i + '" value="' + esc(it.description || '') + '" placeholder="Description"></div>';
      }).join('') + btnInsp('diagramItemAjouter', null, 'Ajouter un élément', 'plus'));
    } else if (e.type === 'video') {
      html += sec('Vidéo', champ('URL', '<input type="text" data-el-prop="src" value="' + esc(e.src || '') + '" placeholder="https://…">') +
        champ('Source', (function () { var s = M.sourceVideo(e.src || ''); return selectProp('source', s, [{ v: 'youtube', t: 'YouTube' }, { v: 'vimeo', t: 'Vimeo' }, { v: 'drive', t: 'Google Drive' }, { v: 'url', t: 'Fichier / URL directe' }]); })()) +
        '<div class="vs-champ-deux">' +
        '<div class="vs-champ"><label>Début (s)</label>' + inputNombre('start', U.num(e.start, 0), 0, 99999, 1) + '</div>' +
        '<div class="vs-champ"><label>Fin (s)</label>' + inputNombre('end', e.end == null ? '' : e.end, 0, 99999, 1) + '</div></div>' +
        '<div class="vs-groupe-btns">' +
        '<label class="vs-case"><input type="checkbox" data-el-prop="autoplay"' + (e.autoplay ? ' checked' : '') + '><span>Lecture auto</span></label>' +
        '<label class="vs-case"><input type="checkbox" data-el-prop="mute"' + (e.mute ? ' checked' : '') + '><span>Muet</span></label>' +
        '<label class="vs-case"><input type="checkbox" data-el-prop="loop"' + (e.loop ? ' checked' : '') + '><span>Boucle</span></label>' +
        '</div>' +
        '<div class="vs-champ-deux" style="margin-top:6px">' +
        '<div class="vs-champ"><label>Bordure</label>' + inputCouleur('borderColor', e.borderColor || '#000000') + '</div>' +
        '<div class="vs-champ"><label>Épaisseur</label>' + inputNombre('borderWidth', U.num(e.borderWidth, 0), 0, 30, 1) + '</div></div>');
      html += sec('Ombre', ombreControles(e));
    } else if (e.type === 'audio') {
      html += sec('Audio', champ('URL', '<input type="text" data-el-prop="src" value="' + esc(e.src || '') + '" placeholder="https://…">') +
        champ('Volume', inputRange('volume', U.num(e.volume, 100), 0, 100, 1)) +
        '<div class="vs-groupe-btns">' +
        '<label class="vs-case"><input type="checkbox" data-el-prop="autoplay"' + (e.autoplay ? ' checked' : '') + '><span>Lecture auto</span></label>' +
        '<label class="vs-case"><input type="checkbox" data-el-prop="loop"' + (e.loop ? ' checked' : '') + '><span>Boucle</span></label>' +
        '<label class="vs-case"><input type="checkbox" data-el-prop="hideIcon"' + (e.hideIcon ? ' checked' : '') + '><span>Masquer l’icône</span></label>' +
        '</div>' +
        '<div class="vs-groupe-btns" style="margin-top:6px">' +
        '<label class="vs-case"><input type="checkbox" data-el-prop="stopOnSlide"' + (e.stopOnSlide !== false ? ' checked' : '') + '><span>Arrêter au changement de diapo</span></label>' +
        '</div>' +
        champ('Couleur', inputCouleur('color', e.color || '#4285f4')));
    } else if (e.type === 'camera') {
      html += sec('Caméra', '<p class="vs-aide">Flux caméra du présentateur. L’autorisation est demandée à l’insertion ou au lancement de la présentation.</p>' +
        champ('Périphérique', '<select data-el-prop="deviceId"><option value="">Caméra par défaut</option></select>') +
        caseProp('mirrored', e.mirrored, 'Effet miroir') +
        caseProp('rounded', e.rounded, 'Coins arrondis') +
        '<div class="vs-champ-deux">' +
        '<div class="vs-champ"><label>Bordure</label>' + inputCouleur('stroke.color', (e.stroke && e.stroke.color) || '#ffffff') + '</div>' +
        '<div class="vs-champ"><label>Épaisseur</label>' + inputNombre('stroke.width', U.num(e.stroke && e.stroke.width, 2), 0, 30, 1) + '</div></div>');
    }
    if (e.type !== 'table' && e.type !== 'chart' && e.type !== 'diagram' && e.type !== 'video' && e.type !== 'audio' && e.type !== 'camera') {
      html += sec('Élément', '<div class="vs-champ-deux">' +
        '<div class="vs-champ"><label>Opacité</label>' + inputNombre('opacity', U.num(e.opacity, 1), 0, 1, 0.05) + '</div>' +
        '<div class="vs-champ"><label>Rotation</label>' + inputNombre('rotation', U.num(e.rotation, 0), -360, 360, 1) + '</div></div>' +
        '<div class="vs-groupe-btns">' +
        btnIcone('retourner', 'h', 'flipH', 'Retourner horizontalement') +
        btnIcone('retourner', 'v', 'flipV', 'Retourner verticalement') +
        btnIcone('modifierLien', null, 'link', e.link ? 'Modifier le lien' : 'Ajouter un lien', Boolean(e.link)) +
        btnIcone('dupliquerSelection', null, 'duplicate', 'Dupliquer') +
        btnIcone('supprimerSelection', null, 'trash', 'Supprimer') +
        '</div>');
    }
    html += sec('Commentaires', commentairesHtml(e.comments, 'element') +
      (VS.etat.readOnly ? '' : btnInsp('ajouterCommentaire', null, 'Ajouter un commentaire', 'comment')));
    return html;
  }

  function panneauPosition() {
    var etat = VS.etat, sel = VS.elementsSelectionnes();
    var html = '';
    if (!sel.length) return '<p class="vs-aide">Sélectionnez un élément pour afficher sa position.</p>';
    if (sel.length === 1) {
      var e = sel[0];
      html += '<div class="vs-section"><h4>Taille et position</h4>' +
        '<div class="vs-champ-deux">' +
        '<div class="vs-champ"><label>X</label>' + inputNombre('x', Math.round(U.num(e.x)), -10000, 10000, 1) + '</div>' +
        '<div class="vs-champ"><label>Y</label>' + inputNombre('y', Math.round(U.num(e.y)), -10000, 10000, 1) + '</div></div>' +
        '<div class="vs-champ-deux">' +
        '<div class="vs-champ"><label>Largeur</label>' + inputNombre('w', Math.round(U.num(e.w)), 1, 10000, 1) + '</div>' +
        '<div class="vs-champ"><label>Hauteur</label>' + inputNombre('h', Math.round(U.num(e.h)), 1, 10000, 1) + '</div></div>' +
        '<div class="vs-champ-deux">' +
        '<div class="vs-champ"><label>Rotation</label>' + inputNombre('rotation', U.num(e.rotation, 0), -360, 360, 1) + '</div>' +
        '<div class="vs-champ"><label>Opacité</label>' + inputNombre('opacity', U.num(e.opacity, 1), 0, 1, 0.05) + '</div></div>' +
        caseProp('lockRatio', e.lockRatio, 'Conserver les proportions') +
        '</div>';
    } else {
      html += '<div class="vs-section"><h4>Position</h4><p class="vs-aide">' + sel.length + ' éléments sélectionnés — utilisez les commandes d’alignement et de répartition.</p></div>';
    }
    html += '<div class="vs-section"><h4>Aligner</h4><div class="vs-groupe-btns">' +
      btnIcone('aligner', 'gauche', 'alignLeft', 'Aligner à gauche') +
      btnIcone('aligner', 'centreH', 'alignCenter', 'Centrer horizontalement') +
      btnIcone('aligner', 'droite', 'alignRight', 'Aligner à droite') +
      btnIcone('aligner', 'haut', 'valignTop', 'Aligner en haut') +
      btnIcone('aligner', 'centreV', 'valignMiddle', 'Centrer verticalement') +
      btnIcone('aligner', 'bas', 'valignBottom', 'Aligner en bas') +
      '</div><div class="vs-groupe-btns" style="margin-top:6px">' +
      btnInsp('aligner', 'centreDiapo', 'Centrer sur la diapositive', null) +
      btnInsp('repartir', 'h', 'Répartir H', null) +
      btnInsp('repartir', 'v', 'Répartir V', null) +
      '</div></div>';
    html += '<div class="vs-section"><h4>Ordre et organisation</h4><div class="vs-groupe-btns">' +
      btnIcone('ordre', 'premier', 'bringFront', 'Mettre au premier plan') +
      btnIcone('ordre', 'avancer', 'forward', 'Avancer') +
      btnIcone('ordre', 'reculer', 'backward', 'Reculer') +
      btnIcone('ordre', 'arriere', 'sendBack', 'Mettre en arrière-plan') +
      '</div><div class="vs-groupe-btns" style="margin-top:6px">' +
      btnIcone('pivoter', 90, 'rotate', 'Pivoter 90°') +
      btnIcone('retourner', 'h', 'flipH', 'Retourner horizontalement') +
      btnIcone('retourner', 'v', 'flipV', 'Retourner verticalement') +
      btnIcone('verrouiller', 'true', 'lock', 'Verrouiller') +
      btnIcone('verrouiller', 'false', 'unlock', 'Déverrouiller') +
      btnIcone('basculerVisible', null, 'eye', 'Afficher / masquer') +
      '</div><div class="vs-groupe-btns" style="margin-top:6px">' +
      btnInsp('grouper', null, 'Grouper', 'group') +
      btnInsp('dissocier', null, 'Dissocier', 'ungroup') +
      btnInsp('dupliquerSelection', null, 'Dupliquer', 'duplicate') +
      btnInsp('supprimerSelection', null, 'Supprimer', 'trash') +
      '</div></div>';
    return html;
  }

  // ── Panneau diapositive ─────────────────────────────────────
  function panneauDiapositive() {
    var etat = VS.etat, slide = VS.slideCourante(), pres = etat.pres;
    if (!slide) return '';
    var idx = VS.indexSlideCourante();
    var layouts = M.LAYOUTS.map(function (l) { return { v: l.id, t: l.nom }; });
    var html = '';
    html += sec('Diapositive ' + (idx + 1) + ' sur ' + pres.slides.length,
      champ('Disposition', '<select data-slide-prop="layout">' + layouts.map(function (l) {
        return '<option value="' + esc(l.v) + '"' + (slide.layout === l.v ? ' selected' : '') + '>' + esc(l.t) + '</option>';
      }).join('') + '</select>') +
      champ('Nom de section', '<input type="text" data-slide-prop="section" value="' + esc(slide.section || '') + '" placeholder="Aucune section">') +
      '<div class="vs-groupe-btns" style="margin:8px 0">' +
      btnInsp('nouvelleDiapo', null, 'Nouvelle', 'plus') +
      btnInsp('dupliquerDiapo', null, 'Dupliquer', 'duplicate') +
      btnInsp('supprimerDiapo', null, 'Supprimer', 'trash') +
      '</div>' +
      '<div class="vs-groupe-btns">' +
      btnIcone('deplacerDiapo', 'haut', 'up', 'Monter la diapositive') +
      btnIcone('deplacerDiapo', 'bas', 'down', 'Descendre la diapositive') +
      '</div>' +
      '<label class="vs-case" style="margin-top:8px"><input type="checkbox" data-slide-prop="ignore"' + (slide.ignore ? ' checked' : '') + '><span>Ignorer la diapositive (masquée à la présentation)</span></label>');
    html += sec('Minutage',
      champ('Avance automatique (secondes)', '<input type="number" data-slide-prop="autoAdvance" value="' + esc(slide.autoAdvance || 0) + '" min="0" max="3600" step="1">') +
      '<p class="vs-aide">0 = avance manuelle au clic.</p>' +
      '<div class="vs-groupe-btns" style="margin-top:6px">' +
      btnInsp('ongletInspecteur', 'transition', 'Transition…', 'transition') +
      btnInsp('ongletInspecteur', 'fond', 'Arrière-plan…', 'paint') +
      '</div>');
    var cs = slide.comments || [];
    html += sec('Commentaires de la diapositive', commentairesHtml(cs, 'slide') +
      (etat.readOnly ? '' : btnInsp('ajouterCommentaire', null, 'Ajouter un commentaire', 'comment')));
    return html;
  }

  // ── Panneau fond ────────────────────────────────────────────
  function panneauFond() {
    var slide = VS.slideCourante();
    if (!slide) return '';
    var bg = slide.background || { type: 'solid', color: '#ffffff', color2: '#ffffff', angle: 135, opacity: 1, image: '', fit: 'cover' };
    var html = '';
    html += sec('Arrière-plan de la diapositive',
      champ('Type', selectProp('type', bg.type || 'solid', [
        { v: 'none', t: 'Aucun (blanc)' }, { v: 'solid', t: 'Couleur unie' },
        { v: 'gradient', t: 'Dégradé' }, { v: 'image', t: 'Image' }
      ], 'data-bg-prop')) +
      '<div class="vs-champ-deux">' +
      '<div class="vs-champ"><label>Couleur</label><input type="color" class="vs-insp-couleur" value="' + esc(bg.color || '#ffffff') + '" data-bg-prop="color"></div>' +
      '<div class="vs-champ"><label>Opacité</label><input type="number" value="' + esc(U.num(bg.opacity, 1)) + '" data-bg-prop="opacity" min="0" max="1" step="0.05"></div>' +
      '</div>' +
      '<div class="vs-champ-deux">' +
      '<div class="vs-champ"><label>Couleur 2</label><input type="color" class="vs-insp-couleur" value="' + esc(bg.color2 || '#ffffff') + '" data-bg-prop="color2"></div>' +
      '<div class="vs-champ"><label>Angle</label><input type="number" value="' + esc(U.num(bg.angle, 135)) + '" data-bg-prop="angle" min="0" max="360" step="1"></div>' +
      '</div>' +
      champ('Image', '<input type="text" data-bg-prop="image" value="' + esc(bg.image || '') + '" placeholder="URL d’image ou fichier importé">') +
      '<div class="vs-groupe-btns" style="margin:6px 0">' +
      btnInsp('fondImageFichier', null, 'Choisir une image…', 'image') +
      btnInsp('fondRetirerImage', null, 'Retirer l’image', 'trash') +
      '</div>' +
      champ('Ajustement', selectProp('fit', bg.fit || 'cover', [
        { v: 'cover', t: 'Remplir le cadre' }, { v: 'contain', t: 'Ajuster' }, { v: 'stretch', t: 'Étirer' },
        { v: 'tile', t: 'Mosaïque' }
      ], 'data-bg-prop')) +
      '<div class="vs-groupe-btns" style="margin-top:8px">' +
      btnInsp('fondReinitialiser', null, 'Réinitialiser au thème', 'refresh') +
      btnInsp('fondAppliquerToutes', null, 'Appliquer à toutes', 'copy') +
      '</div>');
    return html;
  }

  // ── Panneau thème ───────────────────────────────────────────
  function panneauTheme() {
    var pres = VS.etat.pres;
    if (!pres) return '';
    var theme = pres.theme || {};
    var html = '';
    html += sec('Thèmes', '<div class="vs-themes-grille">' + M.THEMES.map(function (t, i) {
      var actif = theme.id === t.id;
      var sw = [t.couleurs.fond, t.couleurs.texte, t.couleurs.accent1, t.couleurs.accent2, t.couleurs.accent4].map(function (c) {
        return '<span style="background:' + esc(c) + '"></span>';
      }).join('');
      return '<button type="button" class="vs-theme-carte' + (actif ? ' actif' : '') + '" data-act="themeAppliquer" data-arg="' + esc(t.id) + '" title="' + esc(t.nom) + '">' +
        '<div class="vs-theme-nuancier">' + sw + '</div><span>' + esc(t.nom) + '</span></button>';
    }).join('') + '</div>');
    var c = theme.couleurs || {};
    html += sec('Couleurs du thème',
      '<div class="vs-champ-deux">' +
      '<div class="vs-champ"><label>Fond</label><input type="color" class="vs-insp-couleur" value="' + esc(c.fond || '#ffffff') + '" data-theme-color="fond"></div>' +
      '<div class="vs-champ"><label>Texte</label><input type="color" class="vs-insp-couleur" value="' + esc(c.texte || '#202124') + '" data-theme-color="texte"></div></div>' +
      '<div class="vs-champ-deux">' +
      '<div class="vs-champ"><label>Accent 1</label><input type="color" class="vs-insp-couleur" value="' + esc(c.accent1 || '#4285f4') + '" data-theme-color="accent1"></div>' +
      '<div class="vs-champ"><label>Accent 2</label><input type="color" class="vs-insp-couleur" value="' + esc(c.accent2 || '#ea4335') + '" data-theme-color="accent2"></div></div>' +
      '<div class="vs-champ-deux">' +
      '<div class="vs-champ"><label>Accent 3</label><input type="color" class="vs-insp-couleur" value="' + esc(c.accent3 || '#fbbc04') + '" data-theme-color="accent3"></div>' +
      '<div class="vs-champ"><label>Accent 4</label><input type="color" class="vs-insp-couleur" value="' + esc(c.accent4 || '#34a853') + '" data-theme-color="accent4"></div></div>' +
      '<div class="vs-champ-deux">' +
      '<div class="vs-champ"><label>Accent 5</label><input type="color" class="vs-insp-couleur" value="' + esc(c.accent5 || '#673ab7') + '" data-theme-color="accent5"></div>' +
      '<div class="vs-champ"><label>Accent 6</label><input type="color" class="vs-insp-couleur" value="' + esc(c.accent6 || '#00acc1') + '" data-theme-color="accent6"></div></div>');
    var polices = M.cataloguePolices().map(function (p) { return { v: p.nom, t: p.nom }; });
    var pol = theme.polices || {};
    html += sec('Polices du thème',
      champ('Titres', '<select data-theme-font="titre">' + polices.map(function (p) {
        return '<option value="' + esc(p.v) + '"' + (pol.titre === p.v ? ' selected' : '') + '>' + esc(p.t) + '</option>';
      }).join('') + '</select>') +
      champ('Corps de texte', '<select data-theme-font="corps">' + polices.map(function (p) {
        return '<option value="' + esc(p.v) + '"' + (pol.corps === p.v ? ' selected' : '') + '>' + esc(p.t) + '</option>';
      }).join('') + '</select>') +
      '<p class="vs-aide">Les modifications de thème mettent à jour les couleurs et polices des éléments.</p>');
    return html;
  }

  // ── Panneau transition ──────────────────────────────────────
  var TRANSITIONS = [
    { v: 'aucune', t: 'Aucune' }, { v: 'fondu', t: 'Fondu' }, { v: 'pousserGauche', t: 'Pousser vers la gauche' },
    { v: 'pousserHaut', t: 'Pousser vers le haut' }, { v: 'glisser', t: 'Glisser' }, { v: 'zoom', t: 'Zoom' },
    { v: 'voile', t: 'Voile' }, { v: 'decoupage', t: 'Découpage' }, { v: 'fonduNoir', t: 'Fondu au noir' }
  ];
  function panneauTransition() {
    var slide = VS.slideCourante();
    if (!slide) return '';
    var tr = slide.transition || { type: 'aucune', duration: 0.6 };
    var html = '';
    html += sec('Transition de la diapositive',
      champ('Type', selectProp('type', tr.type || 'aucune', TRANSITIONS, 'data-trans-prop')) +
      champ('Durée (secondes)', inputRange('duration', U.num(tr.duration, 0.6), 0.1, 5, 0.1, 'data-trans-prop')) +
      '<div class="vs-groupe-btns" style="margin-top:8px">' +
      btnInsp('transitionAppliquerToutes', null, 'Appliquer à toutes les diapositives', 'copy') +
      btnInsp('presenter', 'courante', 'Aperçu en présentation', 'play') +
      '</div>');
    html += sec('Minutage',
      champ('Avance automatique (secondes)', '<input type="number" value="' + esc(slide.autoAdvance || 0) + '" min="0" max="3600" step="1" data-slide-prop="autoAdvance">') +
      '<p class="vs-aide">À 0, la diapositive attend un clic.</p>');
    return html;
  }

  // ── Panneau animations ──────────────────────────────────────
  var ANIMATIONS = [
    { v: 'apparition', t: 'Apparaître' }, { v: 'fondu', t: 'Fondu' }, { v: 'zoom', t: 'Zoom' },
    { v: 'glisserGauche', t: 'Glisser depuis la gauche' }, { v: 'glisserDroite', t: 'Glisser depuis la droite' },
    { v: 'glisserHaut', t: 'Glisser depuis le haut' }, { v: 'glisserBas', t: 'Glisser depuis le bas' },
    { v: 'rotation', t: 'Rotation' }, { v: 'rebond', t: 'Rebond' }, { v: 'pulse', t: 'Pulsation' }
  ];
  var DECLENCHEURS = [
    { v: 'clic', t: 'Au clic' }, { v: 'apres', t: 'Après la précédente' }, { v: 'avec', t: 'Avec la précédente' }
  ];
  function libelleElement(e) {
    if (!e) return 'Élément supprimé';
    var txt = (e.html || e.title || e.alt || (e.data && e.data[0] && e.data[0].label) || e.shape || e.type || '').toString().replace(/<[^>]*>/g, '').trim();
    var noms = { text: 'Texte', shape: 'Forme', image: 'Image', table: 'Tableau', chart: 'Graphique', diagram: 'Diagramme', video: 'Vidéo', audio: 'Audio', camera: 'Caméra', line: 'Ligne' };
    return (noms[e.type] || e.type) + (txt ? ' — ' + txt.slice(0, 28) : '');
  }
  function panneauAnimations() {
    var etat = VS.etat, slide = VS.slideCourante();
    if (!slide) return '';
    var anims = slide.animations || [];
    var sel = etat.selection.length === 1 ? VS.elementSelectionne() : null;
    var html = '';
    html += sec('Ajouter une animation',
      sel ? '<p class="vs-aide">Élément sélectionné : <strong>' + esc(libelleElement(sel)) + '</strong></p>' +
        '<div class="vs-groupe-btns">' +
        btnInsp('animationAjouter', 'fondu', 'Fondu', 'animation') +
        btnInsp('animationAjouter', 'apparition', 'Apparaître', 'eye') +
        btnInsp('animationAjouter', 'glisserBas', 'Glisser', 'down') +
        btnInsp('animationAjouter', 'zoom', 'Zoom', 'search') +
        '</div>'
        : '<p class="vs-aide">Sélectionnez un élément sur la diapositive pour l’animer (plusieurs éléments : sélectionnez-les un par un).</p>');
    html += sec('Animations de la diapositive (' + anims.length + ')',
      anims.length ? '<div class="vs-anims-liste">' + anims.map(function (a, i) {
        var el = VS.elementParId(a.elementId, slide);
        return '<div class="vs-anim-item" data-anim-item="' + i + '">' +
          '<div class="vs-anim-entete"><span class="vs-anim-num">' + (i + 1) + '</span><span class="vs-anim-nom" title="' + esc(libelleElement(el)) + '">' + esc(libelleElement(el)) + '</span>' +
          '<span class="vs-anim-actions">' +
          btnIcone('animationMonter', i, 'up', 'Monter') +
          btnIcone('animationDescendre', i, 'down', 'Descendre') +
          btnIcone('animationSupprimer', i, 'trash', 'Supprimer') + '</span></div>' +
          '<select data-anim-index="' + i + '" data-anim-prop="type">' + ANIMATIONS.map(function (o) {
            return '<option value="' + o.v + '"' + (a.type === o.v ? ' selected' : '') + '>' + esc(o.t) + '</option>';
          }).join('') + '</select>' +
          '<div class="vs-champ-deux">' +
          '<div class="vs-champ"><label>Déclencheur</label><select data-anim-index="' + i + '" data-anim-prop="declencheur">' + DECLENCHEURS.map(function (o) {
            return '<option value="' + o.v + '"' + (a.declencheur === o.v ? ' selected' : '') + '>' + esc(o.t) + '</option>';
          }).join('') + '</select></div>' +
          '<div class="vs-champ"><label>Durée (s)</label><input type="number" data-anim-index="' + i + '" data-anim-prop="duree" value="' + esc(U.num(a.duree, 0.5)) + '" min="0.1" max="10" step="0.1"></div></div>' +
          '<div class="vs-champ"><label>Délai (s)</label><input type="number" data-anim-index="' + i + '" data-anim-prop="delai" value="' + esc(U.num(a.delai, 0)) + '" min="0" max="10" step="0.1"></div>' +
          '</div>';
      }).join('') + '</div>' +
        '<div class="vs-groupe-btns" style="margin-top:8px">' +
        btnInsp('animationLire', null, 'Lire l’aperçu', 'play') +
        btnInsp('animationToutSupprimer', null, 'Tout supprimer', 'trash') +
        '</div>'
        : '<p class="vs-aide">Aucune animation. Sélectionnez un élément puis choisissez une animation ci-dessus.</p>');
    return html;
  }

  // ── Rendu de l'inspecteur ───────────────────────────────────
  var DERNIER_ONGLET = '';
  function rendreInspecteur() {
    var etat = VS.etat, pres = etat.pres;
    var zoneOnglets = $('vs-onglets'), corps = $('vs-inspecteur-corps'), titre = $('vs-inspecteur-titre');
    if (!zoneOnglets || !corps || !pres) return;
    var sel = VS.elementsSelectionnes();
    var onglets = sel.length
      ? [{ id: 'format', label: 'Format' }, { id: 'position', label: 'Position' }, { id: 'animation', label: 'Animation' }]
      : [{ id: 'diapositive', label: 'Diapositive' }, { id: 'fond', label: 'Fond' }, { id: 'theme', label: 'Thème' }, { id: 'transition', label: 'Transition' }, { id: 'animation', label: 'Animation' }];
    var onglet = etat.inspecteurOnglet;
    if (!onglet || !onglets.some(function (o) { return o.id === onglet; })) {
      onglet = sel.length ? 'format' : 'diapositive';
      etat.inspecteurOnglet = onglet;
    }
    zoneOnglets.innerHTML = onglets.map(function (o) {
      return '<button type="button" class="vs-onglet' + (o.id === onglet ? ' actif' : '') + '" data-onglet="' + o.id + '" role="tab" aria-selected="' + (o.id === onglet ? 'true' : 'false') + '">' + esc(o.label) + '</button>';
    }).join('');
    var html = '';
    if (onglet === 'format') {
      if (sel.length === 1) html = panneauElement(sel[0]);
      else html = panneauElement(null);
      if (titre) titre.textContent = sel.length === 1 ? 'Format de l’élément' : (sel.length > 1 ? 'Format de la sélection' : 'Format');
    } else if (onglet === 'position') {
      html = panneauPosition();
      if (titre) titre.textContent = 'Position et taille';
    } else if (onglet === 'diapositive') {
      html = panneauDiapositive();
      if (titre) titre.textContent = 'Format de la diapositive';
    } else if (onglet === 'fond') {
      html = panneauFond();
      if (titre) titre.textContent = 'Arrière-plan';
    } else if (onglet === 'theme') {
      html = panneauTheme();
      if (titre) titre.textContent = 'Thème';
    } else if (onglet === 'transition') {
      html = panneauTransition();
      if (titre) titre.textContent = 'Transition';
    } else if (onglet === 'animation') {
      html = panneauAnimations();
      if (titre) titre.textContent = 'Animations';
    }
    // Préserver le défilement lors d'un simple changement de propriété
    var memeOnglet = DERNIER_ONGLET === onglet;
    var defil = corps.scrollTop;
    corps.innerHTML = html;
    if (memeOnglet) corps.scrollTop = defil; else corps.scrollTop = 0;
    DERNIER_ONGLET = onglet;
    if (etat.readOnly) {
      Array.prototype.forEach.call(corps.querySelectorAll('input, select, textarea, [data-act]'), function (n) {
        if (n.closest('.vs-bandeau-lecture')) return;
        if (n.dataset.act && /^(presenter|ongletInspecteur|animationLire)$/.test(n.dataset.act)) return;
        n.disabled = true;
      });
    }
    installerEvenements();
  }
  VS.rendreInspecteur = rendreInspecteur;

  // ── Application des propriétés ──────────────────────────────
  function valeurChamp(input) {
    if (!input) return undefined;
    if (input.type === 'checkbox') return input.checked;
    if (input.type === 'number' || input.type === 'range') {
      var n = Number(input.value);
      return isFinite(n) ? n : 0;
    }
    return input.value;
  }
  function rafraichirApresProp(e, opts) {
    opts = opts || {};
    if (opts.sansCanvas) return;
    if (opts.sansInspecteur) {
      if (VS.rendreCanvas) VS.rendreCanvas();
      if (VS.rendreBarreOutils) VS.rendreBarreOutils();
    } else {
      if (VS.rafraichirSelection) VS.rafraichirSelection();
      if (VS.rendreFilmstrip) VS.rendreFilmstrip();
    }
  }
  var CSS_STYLE_TEXTE = {
    color: ['color'],
    highlight: ['background-color'],
    fontFamily: ['font-family'],
    fontSize: ['font-size'],
    bold: ['font-weight'],
    italic: ['font-style'],
    underline: ['text-decoration', 'text-decoration-line'],
    strike: ['text-decoration', 'text-decoration-line'],
    superscript: ['vertical-align'],
    subscript: ['vertical-align']
  };
  function retirerStyleTexteHtml(html, prop) {
    var css = CSS_STYLE_TEXTE[prop];
    if (!css || !VS.R || !VS.R.retirerStylesHtml) return html;
    return VS.R.retirerStylesHtml(html, css);
  }
  function preparerChamps(e, prop) {
    if (prop.indexOf('fill.') === 0) {
      if (!e.fill) e.fill = { type: 'solid', color: '#ffffff', color2: '#ffffff', angle: 135, opacity: 1 };
    } else if (prop.indexOf('stroke.') === 0) {
      if (!e.stroke) e.stroke = { color: '#202124', width: e.type === 'line' ? 2 : 1, style: 'solid', startArrow: false, endArrow: false };
    } else if (prop.indexOf('shadow.') === 0) {
      if (!e.shadow) e.shadow = { on: false, color: '#000000', opacity: 0.3, blur: 8, offsetX: 2, offsetY: 4 };
    } else if (prop.indexOf('crop.') === 0) {
      if (!e.crop) e.crop = { top: 0, right: 0, bottom: 0, left: 0 };
    } else if (prop.indexOf('wordArt.') === 0) {
      if (!e.wordArt) e.wordArt = { type: 'ombre' };
    }
  }
  function redimensionnerTableau(e, rows, cols) {
    rows = U.borner(Math.round(U.num(rows, e.rows || 1)), 1, 60);
    cols = U.borner(Math.round(U.num(cols, e.cols || 1)), 1, 60);
    var anciens = Array.isArray(e.cells) ? e.cells : [];
    var anciensCols = Math.max(1, U.num(e.cols, cols));
    var anciensRows = Math.max(1, U.num(e.rows, rows));
    var nouveaux = [];
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        if (r < anciensRows && c < anciensCols && anciens[r * anciensCols + c]) nouveaux.push(anciens[r * anciensCols + c]);
        else nouveaux.push({
          html: '', rowSpan: 1, colSpan: 1,
          fill: (e.headerRow && r === 0) ? '#e8f0fe' : '#ffffff',
          color: '#202124', align: 'left', valign: 'middle', bold: Boolean(e.headerRow && r === 0), italic: false,
          fontSize: e.fontSize || 14, borderColor: e.borderColor || '#c9d1e0', borderWidth: e.borderWidth != null ? e.borderWidth : 1
        });
      }
    }
    e.rows = rows; e.cols = cols; e.cells = nouveaux;
    e.colWidths = null; e.rowHeights = null;
  }
  VS.appliquerPropElement = function (prop, valeur, opts) {
    opts = opts || {};
    var etat = VS.etat, slide = VS.slideCourante();
    if (!slide || etat.readOnly) return;
    var cibles = VS.elementsSelectionnes();
    if (!cibles.length) return;
    var modifie = false;
    VS.muter(function () {
      cibles.forEach(function (e) {
        if (e.locked) return;
        if ((prop === 'rows' || prop === 'cols') && e.type === 'table') {
          redimensionnerTableau(e, prop === 'rows' ? valeur : e.rows, prop === 'cols' ? valeur : e.cols);
          modifie = true;
          return;
        }
        preparerChamps(e, prop);
        setPath(e, prop, valeur);
        if ((e.type === 'text' || e.type === 'shape') && CSS_STYLE_TEXTE[prop] && e.html) {
          e.html = retirerStyleTexteHtml(e.html, prop);
        }
        if (prop === 'fill.type') {
          if (!e.fill) e.fill = {};
          if (e.fill.color == null) e.fill.color = '#ffffff';
          if (e.fill.color2 == null) e.fill.color2 = '#dfe3ff';
          if (e.fill.opacity == null) e.fill.opacity = 1;
          if (e.fill.angle == null) e.fill.angle = 135;
        }
        if (prop === 'fontSize') e.fontSize = U.borner(Math.round(valeur || 12), 6, 500);
        if (prop === 'padding') e.padding = U.borner(U.num(valeur, 0), 0, 200);
        if (prop === 'lineHeight') e.lineHeight = U.borner(U.num(valeur, 1.25), 0.5, 5);
        if (prop === 'opacity' || prop === 'fill.opacity' || prop === 'shadow.opacity') setPath(e, prop, U.borner(U.num(valeur, 1), 0, 1));
        if (prop === 'rotation') e.rotation = U.num(valeur, 0);
        if (prop === 'adjust') e.adjust = U.borner(U.num(valeur, 0.2), 0, 1);
        if (prop === 'wordArt.type') { if (!valeur) e.wordArt = null; else e.wordArt = Object.assign({}, e.wordArt || {}, { type: valeur }); }
        if (prop === 'lineType' && valeur === 'freehand' && (!e.points || !e.points.length)) {
          e.points = [{ x: U.num(e.x), y: U.num(e.y) }, { x: U.num(e.x) + U.num(e.w), y: U.num(e.y) + U.num(e.h) }];
        }
        if ((prop === 'src' || prop === 'source') && e.type === 'video') e.source = M.sourceVideo(e.src || '');
        if ((prop === 'src' || prop === 'source') && e.type === 'audio') e.source = /^data:/.test(e.src || '') ? 'data' : 'url';
        if (prop === 'fill.color' || prop === 'fill.type') { if (e.type === 'shape') e.bordureAuto = false; }
        modifie = true;
      });
    }, { cle: 'prop:' + prop });
    if (!modifie) return;
    VS.marquerModifie();
    if (opts.sansCanvas) return;
    rafraichirApresProp(cibles[0], opts);
    if (!opts.sansInspecteur && etat.editing && VS.focusEdition) {
      setTimeout(function () { try { VS.focusEdition(); } catch (e) {} }, 0);
    }
  };

  VS.appliquerCellule = function (prop, valeur, opts) {
    opts = opts || {};
    var etat = VS.etat;
    var e = VS.elementSelectionne();
    if (!e || e.type !== 'table' || etat.readOnly) return;
    if (!etat.editing || etat.editing.id !== e.id || !etat.editing.cell) return;
    var pp = String(etat.editing.cell).split(':');
    var r = U.num(pp[0]), c = U.num(pp[1]);
    var idx = r * U.num(e.cols, 1) + c;
    VS.muter(function () {
      if (!Array.isArray(e.cells)) e.cells = [];
      if (!e.cells[idx]) e.cells[idx] = { html: '' };
      e.cells[idx][prop] = valeur;
      if (e.cells[idx].html && CSS_STYLE_TEXTE[prop]) {
        e.cells[idx].html = retirerStyleTexteHtml(e.cells[idx].html, prop);
      }
      if (prop === 'fontSize') e.cells[idx].fontSize = U.borner(U.num(valeur, 14), 6, 200);
      if (prop === 'borderWidth') e.cells[idx].borderWidth = U.borner(U.num(valeur, 1), 0, 40);
    }, { cle: 'cell:' + prop });
    VS.marquerModifie();
    rafraichirApresProp(e, opts);
    if (!opts.sansInspecteur && VS.focusEdition) {
      setTimeout(function () { try { VS.focusEdition(); } catch (err) {} }, 0);
    }
  };

  function collecterElements(slide) {
    var out = [];
    (slide.elements || []).forEach(function (e) {
      out.push(e);
      if (e.type === 'table') {
        (e.cells || []).forEach(function (cel) {
          if (!cel || typeof cel !== 'object') return;
          var pseudo = { color: cel.color, fill: { type: 'solid', color: cel.fill }, fontSize: cel.fontSize, borderColor: cel.borderColor };
          out.push(pseudo);
        });
      }
    });
    return out;
  }
  function remplacerValeurCouleur(obj, cle, map) {
    if (!obj || typeof obj[cle] !== 'string') return false;
    var v = obj[cle].toLowerCase();
    if (map[v]) { obj[cle] = map[v]; return true; }
    return false;
  }
  function appliquerMapCouleurs(slide, map, nouveau) {
    if (!slide) return;
    var bg = slide.background;
    if (bg && typeof bg === 'object') {
      if (bg.type === 'solid' || bg.type === 'gradient' || !bg.type) {
        if (typeof bg.color === 'string' && map[bg.color.toLowerCase()]) bg.color = map[bg.color.toLowerCase()];
        if (typeof bg.color2 === 'string' && map[bg.color2.toLowerCase()]) bg.color2 = map[bg.color2.toLowerCase()];
      }
    }
    (slide.elements || []).forEach(function (e) {
      ['color', 'borderColor', 'textColor', 'highlight'].forEach(function (k) { remplacerValeurCouleur(e, k, map); });
      if (e.fill) { remplacerValeurCouleur(e.fill, 'color', map); remplacerValeurCouleur(e.fill, 'color2', map); }
      if (e.stroke) remplacerValeurCouleur(e.stroke, 'color', map);
      if (e.type === 'table' && Array.isArray(e.cells)) {
        e.cells.forEach(function (cel) {
          if (!cel || typeof cel !== 'object') return;
          remplacerValeurCouleur(cel, 'color', map);
          remplacerValeurCouleur(cel, 'fill', map);
          remplacerValeurCouleur(cel, 'borderColor', map);
        });
      }
      if (e.type === 'chart' && Array.isArray(e.palette) && nouveau && nouveau.couleurs) {
        e.palette = [nouveau.couleurs.accent1, nouveau.couleurs.accent2, nouveau.couleurs.accent3, nouveau.couleurs.accent4, nouveau.couleurs.accent5, nouveau.couleurs.accent6];
      }
      if (e.type === 'diagram' && Array.isArray(e.items)) {
        e.items.forEach(function (it) { if (it) remplacerValeurCouleur(it, 'color', map); });
      }
    });
  }
  function appliquerPolicesTheme(e, theme) {
    if (!e || !theme || !theme.polices) return;
    var titre = /^(titre|grandTitre|grandNombre)$/.test(e.role || '');
    var corps = /^(sousTitre|corps|texte)$/.test(e.role || '');
    if (e.type === 'text' && (titre || corps)) e.fontFamily = titre ? theme.polices.titre : theme.polices.corps;
    if (e.type === 'chart') e.fontFamily = theme.polices.corps;
    if (e.type === 'diagram') e.fontFamily = theme.polices.corps;
    if (e.type === 'table') e.fontFamily = theme.polices.corps;
  }
  VS.appliquerTheme = function (idOuTheme, opts) {
    opts = opts || {};
    var etat = VS.etat, pres = etat.pres;
    if (!pres || etat.readOnly) return;
    VS.muter(function () {
      var ancien = U.clone(pres.theme || {});
      var nouveau = typeof idOuTheme === 'string' ? U.clone(M.themeParId(idOuTheme)) : U.clone(idOuTheme || {});
      if (!nouveau.couleurs) nouveau.couleurs = U.clone(ancien.couleurs || M.themeParId('moderne').couleurs);
      if (!nouveau.polices) nouveau.polices = U.clone(ancien.polices || M.themeParId('moderne').polices);
      if (!nouveau.fond) nouveau.fond = nouveau.couleurs.fond || '#ffffff';
      var map = {};
      if (ancien && ancien.couleurs) {
        Object.keys(ancien.couleurs).forEach(function (k) {
          if (k === 'fond') return;
          if (nouveau.couleurs[k] && ancien.couleurs[k]) map[String(ancien.couleurs[k]).toLowerCase()] = nouveau.couleurs[k];
        });
      }
      pres.theme = nouveau;
      pres.slides.forEach(function (slide, i) {
        if (!opts.sansFond) {
          var bg = slide.background;
          if (!bg || !bg.type || bg.type === 'solid' || bg.type === 'gradient') {
            var recol = false;
            if (bg && typeof bg === 'object') {
              if (bg.type === 'gradient' && ancien.couleurs) {
                if (String(bg.color).toLowerCase() === String(ancien.couleurs.fond).toLowerCase()) bg.color = nouveau.couleurs.fond;
                if (String(bg.color2).toLowerCase() === String(ancien.couleurs.fond).toLowerCase()) bg.color2 = nouveau.couleurs.fond;
              }
              if (!bg.color || String(bg.color).toLowerCase() === String((ancien.couleurs || {}).fond || '').toLowerCase() ||
                  String(bg.color).toLowerCase() === '#ffffff' || !bg.color) {
                if (bg.type !== 'gradient' || String(bg.color).toLowerCase() === String((ancien.couleurs || {}).fond || '').toLowerCase()) recol = true;
              }
            }
            if (recol) slide.background = M.fondDiapositive(pres);
          }
        }
        appliquerMapCouleurs(slide, map, nouveau);
        slide.elements.forEach(function (e) { appliquerPolicesTheme(e, nouveau); });
      });
    }, { cle: 'theme' });
    VS.marquerModifie();
    if (VS.rendreTout) VS.rendreTout();
  };

  // ── Fond ────────────────────────────────────────────────────
  VS.appliquerFondProp = function (prop, valeur, opts) {
    opts = opts || {};
    var etat = VS.etat, slide = VS.slideCourante();
    if (!slide || etat.readOnly) return;
    VS.muter(function () {
      if (!slide.background || typeof slide.background !== 'object') slide.background = M.fondDiapositive(etat.pres);
      if (!slide.background.image && slide.background.type) slide.background.image = '';
      if (prop === 'type' && valeur === 'gradient') {
        if (!slide.background.color) slide.background.color = (etat.pres.theme.couleurs.accent1 || '#4285f4');
        if (!slide.background.color2) slide.background.color2 = '#ffffff';
        if (slide.background.angle == null) slide.background.angle = 135;
      }
      if (prop === 'type' && valeur === 'image' && !slide.background.image) {
        // L'image sera choisie via le bouton dédié.
      }
      slide.background[prop] = valeur;
      if (prop === 'opacity') slide.background.opacity = U.borner(U.num(valeur, 1), 0, 1);
      if (prop === 'angle') slide.background.angle = U.num(valeur, 135);
    }, { cle: 'fond:' + prop });
    VS.marquerModifie();
    if (opts.sansInspecteur) { if (VS.rendreCanvas) VS.rendreCanvas(); }
    else { if (VS.rafraichirSelection) VS.rafraichirSelection(); if (VS.rendreFilmstrip) VS.rendreFilmstrip(); }
  };
  VS.fond = {
    type: function (v) { return v; },
    appliquerToutes: function () {
      var etat = VS.etat, slide = VS.slideCourante();
      if (!slide || etat.readOnly) return;
      VS.muter(function () {
        var copie = U.clone(slide.background);
        etat.pres.slides.forEach(function (s) { if (s.id !== slide.id) s.background = U.clone(copie); });
      }, { cle: 'fond-toutes' });
      VS.marquerModifie();
      if (VS.rendreTout) VS.rendreTout();
      VS.toast('Arrière-plan appliqué à toutes les diapositives.');
    },
    reinitialiser: function () {
      var etat = VS.etat, slide = VS.slideCourante();
      if (!slide || etat.readOnly) return;
      VS.muter(function () { slide.background = M.fondDiapositive(etat.pres); }, { cle: 'fond-reset' });
      VS.marquerModifie();
      if (VS.rendreTout) VS.rendreTout();
    }
  };

  // ── Transition / minutage / proposition ─────────────────────
  VS.appliquerTransitionProp = function (prop, valeur) {
    var etat = VS.etat, slide = VS.slideCourante();
    if (!slide || etat.readOnly) return;
    VS.muter(function () {
      if (!slide.transition) slide.transition = { type: 'aucune', duration: 0.6 };
      if (prop === 'duration') slide.transition.duration = U.borner(U.num(valeur, 0.6), 0.1, 10);
      else slide.transition[prop] = valeur;
    }, { cle: 'transition:' + prop });
    VS.marquerModifie();
    if (VS.rendreCanvas) VS.rendreCanvas();
  };
  VS.appliquerSlideProp = function (prop, valeur) {
    var etat = VS.etat, slide = VS.slideCourante();
    if (!slide || etat.readOnly) return;
    if (prop === 'layout') {
      if (VS.commande) VS.commande('appliquerDisposition', valeur);
      return;
    }
    VS.muter(function () {
      if (prop === 'autoAdvance') slide.autoAdvance = U.borner(U.num(valeur, 0), 0, 3600);
      else if (prop === 'ignore') slide.ignore = Boolean(valeur);
      else slide[prop] = valeur;
    }, { cle: 'slide:' + prop });
    VS.marquerModifie();
    if (VS.rendreCanvas) VS.rendreCanvas();
    if (VS.rendreFilmstrip) VS.rendreFilmstrip();
    if (VS.rendreInspecteur && prop === 'ignore') VS.rendreInspecteur();
  };

  // ── Animations ──────────────────────────────────────────────
  VS.animations = {
    ajouter: function (type) {
      var etat = VS.etat, slide = VS.slideCourante();
      if (!slide || etat.readOnly) return;
      var e = VS.elementSelectionne();
      if (!e) { VS.toast('Sélectionnez d’abord un élément à animer.'); return; }
      var anims = slide.animations = slide.animations || [];
      var decl = 'clic';
      if (anims.length) {
        var prec = anims[anims.length - 1];
        decl = prec.declencheur === 'avec' ? 'avec' : 'apres';
      }
      VS.muter(function () {
        anims.push({ id: M.uid('anim'), elementId: e.id, type: type || 'fondu', declencheur: decl, duree: 0.5, delai: 0 });
      }, { cle: 'anim-ajout' });
      VS.marquerModifie();
      if (VS.rendreInspecteur) VS.rendreInspecteur();
      VS.toast('Animation ajoutée.');
    },
    modifier: function (index, prop, valeur) {
      var etat = VS.etat, slide = VS.slideCourante();
      if (!slide || etat.readOnly || !slide.animations || !slide.animations[index]) return;
      VS.muter(function () {
        var a = slide.animations[index];
        if (prop === 'duree') a.duree = U.borner(U.num(valeur, 0.5), 0.1, 10);
        else if (prop === 'delai') a.delai = U.borner(U.num(valeur, 0), 0, 10);
        else a[prop] = valeur;
      }, { cle: 'anim:' + index + ':' + prop });
      VS.marquerModifie();
      if (VS.rendreInspecteur) VS.rendreInspecteur();
    },
    supprimer: function (index) {
      var etat = VS.etat, slide = VS.slideCourante();
      if (!slide || etat.readOnly || !slide.animations) return;
      VS.muter(function () { slide.animations.splice(index, 1); }, { cle: 'anim-suppr' });
      VS.marquerModifie();
      if (VS.rendreInspecteur) VS.rendreInspecteur();
    },
    deplacer: function (index, dir) {
      var etat = VS.etat, slide = VS.slideCourante();
      if (!slide || etat.readOnly || !slide.animations) return;
      var j = index + dir;
      if (j < 0 || j >= slide.animations.length) return;
      VS.muter(function () {
        var tmp = slide.animations[index];
        slide.animations[index] = slide.animations[j];
        slide.animations[j] = tmp;
      }, { cle: 'anim-depl' });
      VS.marquerModifie();
      if (VS.rendreInspecteur) VS.rendreInspecteur();
    },
    toutSupprimer: function () {
      var etat = VS.etat, slide = VS.slideCourante();
      if (!slide || etat.readOnly || !slide.animations || !slide.animations.length) return;
      VS.muter(function () { slide.animations = []; }, { cle: 'anim-vide' });
      VS.marquerModifie();
      if (VS.rendreInspecteur) VS.rendreInspecteur();
    }
  };

  // ── Données graphique / diagramme ───────────────────────────
  VS.donneesGraphique = {
    modifier: function (index, cle, valeur) {
      var etat = VS.etat, e = VS.elementSelectionne();
      if (!e || e.type !== 'chart' || etat.readOnly || !e.data || !e.data[index]) return;
      VS.muter(function () {
        if (cle === 'value') e.data[index].value = U.num(valeur, 0);
        else e.data[index].label = valeur;
      }, { cle: 'chart:' + cle + ':' + index });
      VS.marquerModifie();
      if (VS.rendreCanvas) VS.rendreCanvas();
      if (VS.rendreFilmstrip) VS.rendreFilmstrip();
    },
    ajouter: function () {
      var etat = VS.etat, e = VS.elementSelectionne();
      if (!e || e.type !== 'chart' || etat.readOnly) return;
      VS.muter(function () {
        if (!Array.isArray(e.data)) e.data = [];
        e.data.push({ label: 'Série ' + (e.data.length + 1), value: Math.round(Math.random() * 50 + 20) });
      }, { cle: 'chart-ajout' });
      VS.marquerModifie();
      if (VS.rendreInspecteur) VS.rendreInspecteur();
      if (VS.rendreCanvas) VS.rendreCanvas();
    },
    supprimer: function (index) {
      var etat = VS.etat, e = VS.elementSelectionne();
      if (!e || e.type !== 'chart' || etat.readOnly || !Array.isArray(e.data) || e.data.length <= 1) return;
      VS.muter(function () { e.data.splice(index, 1); }, { cle: 'chart-suppr' });
      VS.marquerModifie();
      if (VS.rendreInspecteur) VS.rendreInspecteur();
      if (VS.rendreCanvas) VS.rendreCanvas();
    }
  };
  VS.donneesDiagramme = {
    modifier: function (index, cle, valeur) {
      var etat = VS.etat, e = VS.elementSelectionne();
      if (!e || e.type !== 'diagram' || etat.readOnly || !e.items || !e.items[index]) return;
      VS.muter(function () { e.items[index][cle] = valeur; }, { cle: 'diag:' + cle + ':' + index });
      VS.marquerModifie();
      if (VS.rendreCanvas) VS.rendreCanvas();
      if (VS.rendreFilmstrip) VS.rendreFilmstrip();
    },
    ajouter: function () {
      var etat = VS.etat, e = VS.elementSelectionne();
      if (!e || e.type !== 'diagram' || etat.readOnly) return;
      var palette = ['#4285f4', '#ea4335', '#fbbc04', '#34a853', '#673ab7', '#00acc1'];
      VS.muter(function () {
        if (!Array.isArray(e.items)) e.items = [];
        var i = e.items.length;
        e.items.push({ label: 'Élément ' + (i + 1), description: '', color: palette[i % palette.length] });
      }, { cle: 'diag-ajout' });
      VS.marquerModifie();
      if (VS.rendreInspecteur) VS.rendreInspecteur();
      if (VS.rendreCanvas) VS.rendreCanvas();
    },
    supprimer: function (index) {
      var etat = VS.etat, e = VS.elementSelectionne();
      if (!e || e.type !== 'diagram' || etat.readOnly || !Array.isArray(e.items) || e.items.length <= 1) return;
      VS.muter(function () { e.items.splice(index, 1); }, { cle: 'diag-suppr' });
      VS.marquerModifie();
      if (VS.rendreInspecteur) VS.rendreInspecteur();
      if (VS.rendreCanvas) VS.rendreCanvas();
    },
    deplacer: function (index, dir) {
      var etat = VS.etat, e = VS.elementSelectionne();
      if (!e || e.type !== 'diagram' || etat.readOnly || !Array.isArray(e.items)) return;
      var j = index + dir;
      if (j < 0 || j >= e.items.length) return;
      VS.muter(function () {
        var tmp = e.items[index]; e.items[index] = e.items[j]; e.items[j] = tmp;
      }, { cle: 'diag-depl' });
      VS.marquerModifie();
      if (VS.rendreInspecteur) VS.rendreInspecteur();
      if (VS.rendreCanvas) VS.rendreCanvas();
    }
  };

  // ── Événements inspecteur (délégation) ──────────────────────
  var evenementsInstalles = false;
  function installerEvenements() {
    if (evenementsInstalles) return;
    var insp = $('vs-inspecteur');
    if (!insp) return;
    evenementsInstalles = true;

    insp.addEventListener('click', function (ev) {
      var ong = ev.target.closest('[data-onglet]');
      if (ong) {
        VS.etat.inspecteurOnglet = ong.dataset.onglet;
        rendreInspecteur();
        return;
      }
      var btn = ev.target.closest('[data-act]');
      if (!btn || btn.disabled) return;
      var act = btn.dataset.act, arg = btn.dataset.arg;
      // Actions traitées localement dans l'inspecteur
      if (act === 'styleCellule') {
        var e = VS.elementSelectionne();
        if (!e || e.type !== 'table' || !VS.etat.editing || !VS.etat.editing.cell) return;
        var pp = VS.etat.editing.cell.split(':');
        var idx = U.num(pp[0]) * U.num(e.cols, 1) + U.num(pp[1]);
        var cel = e.cells && e.cells[idx];
        if (!cel) return;
        VS.appliquerCellule(arg, !cel[arg]);
        return;
      }
      if (act === 'supprimerCommentaire') {
        var i = parseInt(arg, 10);
        var cible = btn.dataset.cible;
        var slide = VS.slideCourante();
        if (!slide || VS.etat.readOnly) return;
        VS.muter(function () {
          if (cible === 'slide') {
            if (Array.isArray(slide.comments)) slide.comments.splice(i, 1);
          } else {
            var el = VS.elementSelectionne();
            if (el && Array.isArray(el.comments)) el.comments.splice(i, 1);
          }
        }, { cle: 'commentaire-suppr' });
        VS.marquerModifie();
        if (VS.rendreInspecteur) VS.rendreInspecteur();
        if (VS.rendreCanvas) VS.rendreCanvas();
        return;
      }
      if (act === 'chartDataAjouter') { VS.donneesGraphique.ajouter(); return; }
      if (act === 'chartDataSupprimer') { VS.donneesGraphique.supprimer(parseInt(arg, 10)); return; }
      if (act === 'diagramItemAjouter') { VS.donneesDiagramme.ajouter(); return; }
      if (act === 'diagramItemSupprimer') { VS.donneesDiagramme.supprimer(parseInt(arg, 10)); return; }
      if (act === 'diagramItemMonter') { VS.donneesDiagramme.deplacer(parseInt(arg, 10), -1); return; }
      if (act === 'animationAjouter') { VS.animations.ajouter(arg || 'fondu'); return; }
      if (act === 'animationSupprimer') { VS.animations.supprimer(parseInt(arg, 10)); return; }
      if (act === 'animationMonter') { VS.animations.deplacer(parseInt(arg, 10), -1); return; }
      if (act === 'animationDescendre') { VS.animations.deplacer(parseInt(arg, 10), 1); return; }
      if (act === 'animationToutSupprimer') { VS.animations.toutSupprimer(); return; }
      if (act === 'animationLire') { if (VS.commande) VS.commande('animationLire'); return; }
      if (act === 'themeAppliquer') { VS.appliquerTheme(arg); return; }
      if (act === 'fondAppliquerToutes') { VS.fond.appliquerToutes(); return; }
      if (act === 'fondReinitialiser') { VS.fond.reinitialiser(); return; }
      if (act === 'fondRetirerImage') {
        VS.appliquerFondProp('image', '');
        VS.appliquerFondProp('type', 'solid');
        return;
      }
      if (act === 'transitionAppliquerToutes') {
        var sl = VS.slideCourante();
        if (!sl || VS.etat.readOnly) return;
        VS.muter(function () {
          var tr = U.clone(sl.transition || { type: 'aucune', duration: 0.6 });
          VS.etat.pres.slides.forEach(function (s) { if (s.id !== sl.id) s.transition = U.clone(tr); });
        }, { cle: 'transition-toutes' });
        VS.marquerModifie();
        VS.toast('Transition appliquée à toutes les diapositives.');
        return;
      }
      if (act === 'tableauEntete') {
        var tb = VS.elementSelectionne();
        if (!tb || tb.type !== 'table' || VS.etat.readOnly) return;
        var prop = arg === 'colonne' ? 'headerCol' : 'headerRow';
        VS.appliquerPropElement(prop, !tb[prop]);
        return;
      }
      if (VS.commande) VS.commande(act, arg);
    });

    insp.addEventListener('change', function (ev) {
      var t = ev.target;
      if (!t) return;
      if (t.dataset.onglet) return;
      if (t.dataset.elProp != null) {
        var val = valeurChamp(t);
        var prop = t.dataset.elProp;
        VS.appliquerPropElement(prop, val);
        return;
      }
      if (t.dataset.cellProp != null) {
        VS.appliquerCellule(t.dataset.cellProp, valeurChamp(t));
        return;
      }
      if (t.dataset.chartKey != null) {
        VS.donneesGraphique.modifier(parseInt(t.dataset.index, 10), t.dataset.chartKey, valeurChamp(t));
        return;
      }
      if (t.dataset.diagProp != null) {
        VS.donneesDiagramme.modifier(parseInt(t.dataset.index, 10), t.dataset.diagProp, valeurChamp(t));
        return;
      }
      if (t.dataset.bgProp != null) {
        VS.appliquerFondProp(t.dataset.bgProp, valeurChamp(t));
        return;
      }
      if (t.dataset.transProp != null) {
        VS.appliquerTransitionProp(t.dataset.transProp, valeurChamp(t));
        if (t.dataset.transProp === 'type') { if (VS.rendreInspecteur) VS.rendreInspecteur(); }
        return;
      }
      if (t.dataset.slideProp != null) {
        VS.appliquerSlideProp(t.dataset.slideProp, valeurChamp(t));
        return;
      }
      if (t.dataset.themeColor != null) {
        var pres = VS.etat.pres;
        if (!pres || VS.etat.readOnly) return;
        var theme = U.clone(pres.theme);
        var ancienne = theme.couleurs[t.dataset.themeColor];
        var nouvelle = t.value;
        if (t.dataset.themeColor === 'fond') theme.fond = nouvelle;
        theme.couleurs[t.dataset.themeColor] = nouvelle;
        if (t.dataset.themeColor === 'texte') {
          // rien de plus
        }
        if (ancienne && ancienne.toLowerCase() !== nouvelle.toLowerCase()) {
          VS.appliquerTheme(theme, { sansFond: t.dataset.themeColor !== 'fond' });
        } else {
          pres.theme = theme;
          VS.marquerModifie();
          if (VS.rendreCanvas) VS.rendreCanvas();
        }
        return;
      }
      if (t.dataset.themeFont != null) {
        var pres2 = VS.etat.pres;
        if (!pres2 || VS.etat.readOnly) return;
        var theme2 = U.clone(pres2.theme);
        theme2.polices[t.dataset.themeFont] = t.value;
        VS.appliquerTheme(theme2, { sansFond: true });
        return;
      }
      if (t.dataset.animIndex != null) {
        VS.animations.modifier(parseInt(t.dataset.animIndex, 10), t.dataset.animProp, valeurChamp(t));
        return;
      }
    });

    // Curseurs : mise à jour en direct sans reconstruire l'inspecteur
    insp.addEventListener('input', function (ev) {
      var t = ev.target;
      if (!t || t.type !== 'range') return;
      // met à jour l'indicateur de valeur
      var span = t.parentNode && t.parentNode.querySelector('.val');
      if (span) span.textContent = t.value;
      if (t.dataset.elProp != null) {
        VS.appliquerPropElement(t.dataset.elProp, valeurChamp(t), { sansInspecteur: true });
      } else if (t.dataset.cellProp != null) {
        VS.appliquerCellule(t.dataset.cellProp, valeurChamp(t), { sansInspecteur: true });
      } else if (t.dataset.transProp != null) {
        VS.appliquerTransitionProp(t.dataset.transProp, valeurChamp(t));
      }
    });
  }
  VS.installerEvenementsInspecteur = installerEvenements;
})();
