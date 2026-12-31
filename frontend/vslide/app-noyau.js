// ════════════════════════════════════════════════════════════════
// VSlide — noyau : utilitaires, icônes, toasts, modales, menus
// ════════════════════════════════════════════════════════════════
(function () {
  'use strict';

  var VS = window.VS = window.VS || {};
  VS.M = window.VSlideModele;
  VS.R = window.VSlideRendu;
  VS.P = window.VSlidePptx;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return VS.M.echapper(s); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function uid(p) { return VS.M.uid(p); }
  function num(v, d) { v = Number(v); return isFinite(v) ? v : (d || 0); }
  function arrondi(v, d) { var f = Math.pow(10, d == null ? 0 : d); return Math.round(v * f) / f; }
  function borner(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function maintenant() { return new Date().toISOString(); }
  function formaterDate(iso) {
    if (!iso) return '';
    try { return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }); }
    catch (e) { return String(iso); }
  }
  function formaterDuree(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    var m = Math.floor(sec / 60), s = sec % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function chargerLS(cle, defaut) {
    try { var t = localStorage.getItem(cle); return t ? JSON.parse(t) : defaut; } catch (e) { return defaut; }
  }
  function ecrireLS(cle, val) {
    try { localStorage.setItem(cle, JSON.stringify(val)); return true; } catch (e) { return false; }
  }
  function supprimerLS(cle) { try { localStorage.removeItem(cle); } catch (e) {} }
  function slug(s) {
    return String(s || 'presentation').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'presentation';
  }
  function lireFichier(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(new Error('Lecture du fichier impossible.')); };
      fr.readAsArrayBuffer(blob);
    });
  }
  function lireDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(new Error('Lecture du fichier impossible.')); };
      fr.readAsDataURL(blob);
    });
  }
  function lireTexte(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(new Error('Lecture du fichier impossible.')); };
      fr.readAsText(blob);
    });
  }
  function octetsVersBase64(u8) {
    var bytes = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8);
    var morceaux = [], taille = 0x8000;
    for (var i = 0; i < bytes.length; i += taille) {
      morceaux.push(String.fromCharCode.apply(null, bytes.subarray(i, i + taille)));
    }
    return btoa(morceaux.join(''));
  }
  function base64VersOctets(b64) {
    var s = String(b64 || '').replace(/^data:[^,]*,/, '');
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function telecharger(blob, nom) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = nom; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function dataUrlVersBlob(dataUrl) {
    var p = String(dataUrl || '').split(',');
    var mime = (p[0].match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
    var binaire = p[0].indexOf('base64') >= 0 ? atob(p[1] || '') : decodeURIComponent(p[1] || '');
    var u8 = new Uint8Array(binaire.length);
    for (var i = 0; i < binaire.length; i++) u8[i] = binaire.charCodeAt(i);
    return new Blob([u8], { type: mime });
  }
  function attendre(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function frame() { return new Promise(function (r) { requestAnimationFrame(function () { r(); }); }); }

  // ── Icônes SVG (aucun script inline, CSP strict) ────────────
  var P = {
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 000 12h3"/>',
    print: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
    cursor: '<path d="M5 3l14 8-6 2-2 6z"/>',
    text: '<path d="M5 5V3h14v2M12 3v18M9 21h6"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-9 9"/>',
    shape: '<rect x="3" y="4" width="9" height="9" rx="1"/><circle cx="16" cy="16" r="5"/>',
    line: '<path d="M4 20L20 4"/><path d="M14 4h6v6"/>',
    table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    diagram: '<rect x="8" y="3" width="8" height="5" rx="1"/><rect x="2" y="16" width="7" height="5" rx="1"/><rect x="15" y="16" width="7" height="5" rx="1"/><path d="M12 8v4M5.5 16v-2h13v2"/>',
    video: '<rect x="3" y="5" width="14" height="14" rx="2"/><path d="M17 10l4-3v10l-4-3"/>',
    audio: '<path d="M9 18V5l10-2v13"/><circle cx="7" cy="18" r="2.5"/><circle cx="17" cy="16" r="2.5"/>',
    camera: '<path d="M15 10l5-3v10l-5-3"/><rect x="3" y="6" width="12" height="12" rx="2"/>',
    comment: '<path d="M21 12a8 8 0 01-8 8H4l2-4a8 8 0 1115-4z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"/>',
    clipboard: '<path d="M9 4h6v3H9z"/><path d="M7 5H5a2 2 0 00-2 2v12a2 2 0 002 2h14a2 2 0 002-2V7a2 2 0 00-2-2h-2"/>',
    paint: '<path d="M5 21c2 0 3-1 3-3 0-1-.5-2-1.5-2.5C5.5 15 4 16 4 18c0 2 1 3 1 3z"/><path d="M9 15L20 4l-2-2L7 13"/>',
    bold: '<path d="M7 4h6a4 4 0 010 8H7zM7 12h7a4 4 0 010 8H7z"/>',
    italic: '<path d="M19 4h-9M14 20H5M15 4L9 20"/>',
    underline: '<path d="M6 3v7a6 6 0 0012 0V3M4 21h16"/>',
    strike: '<path d="M5 12h14M16 6C15 4.5 13.5 4 12 4c-2.2 0-4 1.3-4 3 0 3.5 8 2 8 5.5 0 1.8-1.8 3-4 3-1.8 0-3.4-.8-4-2"/>',
    alignLeft: '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>',
    alignCenter: '<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>',
    alignRight: '<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>',
    alignJustify: '<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>',
    valignTop: '<path d="M4 4h16M12 8v11M8 11l4-4 4 4"/>',
    valignMiddle: '<path d="M4 12h16M12 3v7M12 14v7M8 6l4-4 4 4M8 18l4 4 4-4"/>',
    valignBottom: '<path d="M4 20h16M12 16V5M8 13l4 4 4-4"/>',
    listBullet: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2" fill="currentColor"/><circle cx="4.5" cy="12" r="1.2" fill="currentColor"/><circle cx="4.5" cy="18" r="1.2" fill="currentColor"/>',
    listNumber: '<path d="M10 6h10M10 12h10M10 18h10M4 5h1v4M3.5 9h2M3 14.5h2l-2 2.5h2"/>',
    lineSpacing: '<path d="M4 6h16M4 12h16M4 18h16M2 6l1-1 1 1M2 18l1 1 1-1"/>',
    colorText: '<path d="M6 17L12 4l6 13M8 13h8"/><rect x="4" y="20" width="16" height="3" rx="1" fill="currentColor" stroke="none"/>',
    colorFill: '<path d="M5 16L14 7l4 4-9 9H5z"/><path d="M16 4l3 3"/><path d="M19 15c0 1.5 1 2.5 2 2.5"/>',
    highlight: '<path d="M9 14l7-7 3 3-7 7z"/><path d="M4 20h8"/>',
    link: '<path d="M10 13a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1"/><path d="M14 11a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>',
    unlock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 017-2.5"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M3 3l18 18M10.6 10.6A3 3 0 0012 15a3 3 0 002.4-1.2M6.5 6.6C3.8 8.3 2 12 2 12s4 7 10 7c1.8 0 3.4-.5 4.8-1.2M9.9 5.1C10.6 5 11.3 5 12 5c6 0 10 7 10 7s-1 1.8-2.8 3.7"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    first: '<path d="M19 19L8 12l11-7zM5 5v14"/>',
    last: '<path d="M5 5l11 7-11 7zM19 5v14"/>',
    play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    pointer: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8"/>',
    pen: '<path d="M4 20l4-1L20 7l-3-3L5 16z"/><path d="M14 6l4 4"/>',
    notes: '<path d="M5 4h14v16H5z"/><path d="M9 9h6M9 13h6M9 17h4"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>',
    grid: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
    magnet: '<path d="M6 3v8a6 6 0 0012 0V3h-4v8a2 2 0 01-4 0V3z"/>',
    ruler: '<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    replace: '<path d="M4 7h12l-3-3M20 17H8l3 3"/><path d="M17 3l3 4-3 4M7 13l-3 4 3 4"/>',
    spell: '<path d="M4 18L9 5l5 13M6 13h6"/><path d="M16 16l2 2 4-5"/>',
    wordcount: '<path d="M4 6h16M4 10h16M4 14h10M4 18h7"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.9l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.9-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1-1.6 1.7 1.7 0 00-1.9.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.9 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.6-1 1.7 1.7 0 00-.3-1.9l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.9.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.9-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.9V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.7 2.7 0 115 1.5c-1 .8-2 1.2-2 2.5M12 17h.01"/>',
    folder: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
    star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
    folderOpen: '<path d="M3 6a2 2 0 012-2h4l2 2h7a2 2 0 012 2v2H3z"/><path d="M3 10h18l-2 9H5z"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5M4 21h16"/>',
    close: '<path d="M18 6L6 18M6 6l12 12"/>',
    check: '<path d="M4 12l5 5L20 6"/>',
    chevronDown: '<path d="M6 9l6 6 6-6"/>',
    chevronRight: '<path d="M9 6l6 6-6 6"/>',
    chevronLeft: '<path d="M15 6l-6 6 6 6"/>',
    more: '<circle cx="5" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="19" cy="12" r="1.5" fill="currentColor"/>',
    group: '<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="13" width="8" height="8" rx="1"/><path d="M3 15v6h6M21 9V3h-6" stroke-dasharray="2 2"/>',
    ungroup: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
    bringFront: '<rect x="3" y="8" width="12" height="12" rx="1"/><path d="M8 3h13v13" fill="none"/>',
    sendBack: '<rect x="9" y="4" width="12" height="12" rx="1"/><path d="M4 9v11h11"/>',
    forward: '<rect x="4" y="9" width="12" height="12" rx="1"/><path d="M9 4h11v11"/>',
    backward: '<rect x="9" y="4" width="12" height="12" rx="1"/><path d="M4 9v11h11"/>',
    rotate: '<path d="M4 12a8 8 0 0114-5.3L21 9M21 4v5h-5"/><path d="M20 12a8 8 0 01-14 5.3L3 15M3 20v-5h5"/>',
    flipH: '<path d="M12 3v18M8 7L3 12l5 5zM16 7l5 5-5 5z"/>',
    flipV: '<path d="M3 12h18M7 8l5-5 5 5zM7 16l5 5 5-5z"/>',
    transition: '<rect x="3" y="5" width="12" height="14" rx="2"/><path d="M18 8l3 4-3 4"/>',
    animation: '<path d="M12 3l2.5 5.5L20 10l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-1.5z"/>',
    theme: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 000 18c1.5 0 2-1 2-2s-1-1-1-2 1-2 2-2h2c2 0 4-1 4-4 0-5-4-8-9-8z"/><circle cx="8" cy="10" r="1" fill="currentColor"/><circle cx="12" cy="7" r="1" fill="currentColor"/><circle cx="16" cy="10" r="1" fill="currentColor"/>',
    layout: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11"/>',
    fullscreen: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    arrowLeft: '<path d="M19 12H5M11 18l-6-6 6-6"/>',
    arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    slideNew: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M12 9v6M9 12h6"/>',
    duplicate: '<rect x="8" y="4" width="12" height="14" rx="2"/><path d="M16 18v2H4V8h2"/>',
    section: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    crop: '<path d="M6 2v16h16M2 6h16v16"/>',
    refresh: '<path d="M20 11a8 8 0 10-2.3 5.7L20 14M20 20v-6h-6"/>',
    cloud: '<path d="M7 18a5 5 0 01-.5-10 6 6 0 0111.5 1.5A4.5 4.5 0 0117 18z"/>',
    save: '<path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
    format: '<path d="M4 7h16M4 12h10M4 17h16"/>',
    swap: '<path d="M7 4v13M4 14l3 3 3-3M17 20V7M14 10l3-3 3 3"/>',
    page: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
    cameraSwitch: '<path d="M4 8h4l2-2h4l2 2h4v10H4z"/><circle cx="12" cy="13" r="3"/><path d="M20 5l-2 2"/>',
    present: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21l4-4 4 4M12 17v-4"/>'
  };

  function icone(nom, taille) {
    var p = P[nom] || P.file;
    var t = taille ? ' width="' + taille + '" height="' + taille + '"' : '';
    return '<svg viewBox="0 0 24 24"' + t + ' fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
  }

  // ── Toasts ──────────────────────────────────────────────────
  function toast(message, type) {
    var zone = $('vs-toasts');
    if (!zone) return;
    var n = document.createElement('div');
    n.className = 'vs-toast' + (type ? ' ' + type : '');
    n.textContent = message;
    zone.appendChild(n);
    setTimeout(function () {
      n.style.transition = 'opacity .25s';
      n.style.opacity = '0';
      setTimeout(function () { n.remove(); }, 280);
    }, type === 'erreur' ? 5200 : 3200);
  }

  // ── Modales ─────────────────────────────────────────────────
  var modalesOuvertes = [];
  function modale(opts) {
    opts = opts || {};
    var fond = document.createElement('div');
    fond.className = 'vs-modale-fond';
    fond.setAttribute('role', 'dialog');
    fond.setAttribute('aria-modal', 'true');
    var boite = document.createElement('div');
    boite.className = 'vs-modale' + (opts.largeur ? ' ' + opts.largeur : '');
    var entete = document.createElement('div');
    entete.className = 'vs-modale-entete';
    var h = document.createElement('h2');
    h.textContent = opts.titre || '';
    var x = document.createElement('button');
    x.type = 'button'; x.title = 'Fermer'; x.setAttribute('aria-label', 'Fermer');
    x.innerHTML = icone('close', 18);
    x.addEventListener('click', fermer);
    entete.appendChild(h); entete.appendChild(x);
    var corps = document.createElement('div');
    corps.className = 'vs-modale-corps';
    if (opts.contenu instanceof Node) corps.appendChild(opts.contenu);
    else if (typeof opts.contenu === 'string') corps.innerHTML = opts.contenu;
    boite.appendChild(entete); boite.appendChild(corps);
    var pied;
    if (opts.boutons && opts.boutons.length) {
      pied = document.createElement('div');
      pied.className = 'vs-modale-pied';
      opts.boutons.forEach(function (b) {
        if (!b) return;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'vs-btn vs-btn-petit' + (b.classe ? ' ' + b.classe : '') + (b.gauche ? ' gauche' : '');
        btn.textContent = b.label;
        if (b.id) btn.id = b.id;
        if (b.desactive) btn.disabled = true;
        btn.addEventListener('click', function () {
          var r = b.action ? b.action(api) : undefined;
          if (r !== false && b.fermer !== false && r !== 'garder') fermer();
        });
        if (b.gauche) pied.insertBefore(btn, pied.firstChild);
        else pied.appendChild(btn);
      });
      boite.appendChild(pied);
    }
    fond.appendChild(boite);
    fond.addEventListener('mousedown', function (ev) { if (ev.target === fond) fermer(); });
    var api = {
      element: boite, corps: corps, pied: pied, fond: fond,
      fermer: fermer,
      modifier: function (fn) { if (typeof fn === 'function') fn(api); }
    };
    var surTouche = function (ev) {
      if (ev.key === 'Escape' && modalesOuvertes.length && modalesOuvertes[modalesOuvertes.length - 1] === api) {
        ev.stopPropagation(); ev.preventDefault(); fermer();
      }
    };
    function fermer() {
      if (!fond.parentNode) return;
      fond.remove();
      var idx = modalesOuvertes.indexOf(api);
      if (idx >= 0) modalesOuvertes.splice(idx, 1);
      document.removeEventListener('keydown', surTouche, true);
      if (opts.surFermer) try { opts.surFermer(); } catch (e) {}
    }
    modalesOuvertes.push(api);
    document.addEventListener('keydown', surTouche, true);
    $('vs-modales').appendChild(fond);
    setTimeout(function () {
      var focus = boite.querySelector('[autofocus], input, select, textarea, button.vs-btn-bleu');
      if (focus) try { focus.focus(); } catch (e) {}
    }, 30);
    return api;
  }

  function confirmer(message, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var rep = false;
      modale({
        titre: opts.titre || 'Confirmation',
        largeur: 'etroit',
        contenu: '<p>' + esc(message) + '</p>',
        boutons: [
          { label: opts.annuler || 'Annuler', action: function () { rep = false; } },
          { label: opts.valider || 'OK', classe: opts.danger ? 'vs-btn-danger' : 'vs-btn-bleu', action: function () { rep = true; } }
        ],
        surFermer: function () { resolve(rep); }
      });
    });
  }

  function promptTexte(titre, message, defaut, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var rep = null;
      var wrap = document.createElement('div');
      wrap.innerHTML = '<p>' + esc(message) + '</p>' +
        '<div class="vs-form-ligne"><label>' + esc(opts.label || 'Valeur') + '</label>' +
        '<input type="text" id="vs-prompt-champ" value="' + esc(defaut || '') + '"></div>';
      function valider() {
        rep = wrap.querySelector('#vs-prompt-champ').value;
        var m = wrap.closest('.vs-modale-fond');
        if (m) m.remove();
      }
      var api = modale({
        titre: titre || 'Saisie', largeur: 'etroit', contenu: wrap,
        boutons: [
          { label: 'Annuler', action: function () { rep = null; } },
          { label: opts.valider || 'OK', classe: 'vs-btn-bleu', action: function () {
              rep = wrap.querySelector('#vs-prompt-champ').value;
            } }
        ],
        surFermer: function () { resolve(rep); }
      });
      var champ = wrap.querySelector('#vs-prompt-champ');
      champ.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); rep = champ.value; api.fermer(); }
      });
    });
  }

  // ── Menus déroulants / contextuels ──────────────────────────
  var menuCourant = null;
  function fermerMenus() {
    if (menuCourant) {
      menuCourant.forEach(function (n) { if (n.parentNode) n.remove(); });
      menuCourant = null;
    }
    var ouverts = document.querySelectorAll('.vs-menu-btn.ouvert, .vs-outil.ouvert');
    Array.prototype.forEach.call(ouverts, function (b) { b.classList.remove('ouvert'); });
  }
  function positionnerMenu(pop, x, y, ancre) {
    document.body.appendChild(pop);
    var r = pop.getBoundingClientRect();
    var lx = x, ly = y;
    if (lx + r.width > window.innerWidth - 8) lx = Math.max(8, window.innerWidth - r.width - 8);
    if (ly + r.height > window.innerHeight - 8) ly = Math.max(8, y - r.height - (ancre ? ancre.offsetHeight : 0) - 2);
    pop.style.left = Math.max(8, lx) + 'px';
    pop.style.top = Math.max(8, ly) + 'px';
  }
  function construirePopup(items, niveau) {
    var pop = document.createElement('div');
    pop.className = 'vs-menu-popup';
    if (niveau) pop.style.zIndex = String(1200 + niveau * 10);
    items.forEach(function (it) {
      if (!it) return;
      if (it === '-') { var sep = document.createElement('div'); sep.className = 'vs-menu-sep'; pop.appendChild(sep); return; }
      if (it.titre) {
        var ti = document.createElement('div'); ti.className = 'vs-menu-titre'; ti.textContent = it.titre; pop.appendChild(ti);
        if (it.recherche) {
          var rw = document.createElement('div'); rw.className = 'vs-menu-recherche';
          var inp = document.createElement('input'); inp.type = 'text'; inp.placeholder = it.recherche;
          inp.addEventListener('input', function () {
            var q = inp.value.toLowerCase();
            Array.prototype.forEach.call(pop.querySelectorAll('.vs-menu-item'), function (b) {
              if (b.dataset.filtre === undefined) return;
              b.style.display = b.dataset.filtre.toLowerCase().indexOf(q) >= 0 ? '' : 'none';
            });
          });
          rw.appendChild(inp); pop.appendChild(rw);
          setTimeout(function () { try { inp.focus(); } catch (e) {} }, 30);
        }
        return;
      }
      if (it.html) { var hw = document.createElement('div'); hw.innerHTML = it.html; pop.appendChild(hw); return; }
      if (it.element instanceof Node) { pop.appendChild(it.element); return; }
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'vs-menu-item' + (it.sousMenu ? ' sous-menu' : '');
      if (it.desactive) b.disabled = true;
      b.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
      var coche = document.createElement('span'); coche.className = 'coche';
      if (it.coche) coche.innerHTML = icone('check', 16);
      b.appendChild(coche);
      var ic = document.createElement('span'); ic.className = 'icone-menu';
      if (it.icone) ic.innerHTML = icone(it.icone, 17);
      b.appendChild(ic);
      var lab = document.createElement('span'); lab.textContent = it.label || '';
      b.appendChild(lab);
      if (it.raccourci) { var rc = document.createElement('span'); rc.className = 'raccourci'; rc.textContent = it.raccourci; b.appendChild(rc); }
      if (it.filtre !== undefined) b.dataset.filtre = it.filtre;
      if (it.sousMenu) {
        var sous = null;
        b.addEventListener('mouseenter', function () {
          Array.prototype.forEach.call(pop.querySelectorAll('.vs-menu-item.survol'), function (n) { n.classList.remove('survol'); });
          b.classList.add('survol');
          if (sous) { sous.remove(); sous = null; }
          sous = construirePopup(typeof it.sousMenu === 'function' ? it.sousMenu() : it.sousMenu, (niveau || 0) + 1);
          var r = b.getBoundingClientRect();
          var a = menuCourant; menuCourant = a ? a.concat([sous]) : [sous];
          positionnerMenu(sous, r.right - 2, r.top - 6, null);
          if (sous.getBoundingClientRect().right > window.innerWidth - 6) {
            sous.style.left = Math.max(6, r.left - sous.getBoundingClientRect().width + 2) + 'px';
          }
        });
      } else {
        b.addEventListener('mouseenter', function () {
          Array.prototype.forEach.call(pop.querySelectorAll('.vs-menu-item.survol'), function (n) { n.classList.remove('survol'); });
          if (b.parentNode === pop) {
            var tous = document.querySelectorAll('.vs-menu-popup');
            Array.prototype.forEach.call(tous, function (p) {
              if (p === pop) return;
              var z = parseInt(p.style.zIndex || '1000', 10);
              if (z > parseInt(pop.style.zIndex || '1000', 10)) p.remove();
            });
          }
        });
        b.addEventListener('click', function (ev) {
          if (b.disabled) return;
          ev.stopPropagation();
          fermerMenus();
          if (it.action) it.action();
        });
      }
      pop.appendChild(b);
    });
    // Navigation clavier simple
    pop.addEventListener('keydown', function (ev) {
      var items = Array.prototype.slice.call(pop.querySelectorAll('.vs-menu-item:not(:disabled)'));
      var idx = items.indexOf(document.activeElement);
      if (ev.key === 'ArrowDown') { ev.preventDefault(); (items[idx + 1] || items[0]).focus(); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); (items[idx - 1] || items[items.length - 1]).focus(); }
      else if (ev.key === 'Escape') { ev.preventDefault(); fermerMenus(); }
    });
    return pop;
  }
  function ouvrirMenu(ancre, items, opts) {
    opts = opts || {};
    fermerMenus();
    var pop = construirePopup(items, 0);
    menuCourant = [pop];
    if (opts.contexte) {
      positionnerMenu(pop, opts.x, opts.y, null);
    } else {
      var r = ancre.getBoundingClientRect();
      if (opts.aDroite) positionnerMenu(pop, r.left - 4, r.bottom + 4, ancre);
      else if (opts.enDessous) positionnerMenu(pop, r.left, r.bottom + 4, ancre);
      else positionnerMenu(pop, r.left, r.bottom + 4, ancre);
      if (ancre && ancre.classList) ancre.classList.add('ouvert');
    }
    var premier = pop.querySelector('.vs-menu-item:not(:disabled)');
    if (opts.focus && premier) setTimeout(function () { try { premier.focus(); } catch (e) {} }, 20);
    return pop;
  }
  document.addEventListener('mousedown', function (ev) {
    if (!menuCourant) return;
    if (ev.target.closest('.vs-menu-popup')) return;
    if (ev.target.closest('[data-menu-declencheur], .vs-outil[data-menu], #vs-barre-outils')) {
      // les boutons gèrent leur propre clic
    }
    if (menuCourant.some(function (n) { return n.contains(ev.target); })) return;
    if (ev.target.closest('.vs-menu-btn') || ev.target.closest('[data-menu]')) return;
    fermerMenus();
  }, true);
  window.addEventListener('resize', fermerMenus);
  window.addEventListener('blur', fermerMenus);

  // Couleurs prédéfinies type Google
  var PALETTE = [
    '#000000', '#434343', '#666666', '#999999', '#b7b7b7', '#cccccc', '#d9d9d9', '#efefef', '#f3f3f3', '#ffffff',
    '#980000', '#ff0000', '#ff9900', '#ffff00', '#00ff00', '#00ffff', '#4a86e8', '#0000ff', '#9900ff', '#ff00ff',
    '#e6b8af', '#f4cccc', '#fce5cd', '#fff2cc', '#d9ead3', '#d0e0e3', '#c9daf8', '#cfe2f3', '#d9d2e9', '#ead1dc',
    '#dd7e6b', '#ea9999', '#f9cb9c', '#ffe599', '#b6d7a8', '#a2c4c9', '#a4c2f4', '#9fc5e8', '#b4a7d6', '#d5a6bd',
    '#cc4125', '#e06666', '#f6b26b', '#ffd966', '#93c47d', '#76a5af', '#6d9eeb', '#6fa8dc', '#8e7cc3', '#c27ba0',
    '#a61c00', '#cc0000', '#e69138', '#f1c232', '#6aa84f', '#45818e', '#3c78d8', '#3d85c6', '#674ea7', '#a64d79',
    '#85200c', '#990000', '#b45f06', '#bf9000', '#38761d', '#134f5c', '#1155cc', '#0b5394', '#351c75', '#741b47',
    '#5b0f00', '#660000', '#783f04', '#7f6000', '#274e13', '#0c343d', '#1c4587', '#073763', '#20124d', '#4c1130',
    '#1a73e8', '#e8710a', '#188038', '#d93025', '#f9ab00', '#9334e6', '#12b5cb', '#e52592'
  ];
  function nuancier(valeur, surChoix) {
    var wrap = document.createElement('div');
    wrap.className = 'vs-nuancier';
    PALETTE.forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button'; b.style.background = c; b.title = c;
      b.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
      b.addEventListener('click', function () { surChoix(c); });
      wrap.appendChild(b);
    });
    var ligne = document.createElement('div');
    ligne.className = 'vs-champ';
    var inp = document.createElement('input');
    inp.type = 'color'; inp.value = valeur || '#000000';
    var lab = document.createElement('input'); lab.type = 'text'; lab.value = valeur || '#000000'; lab.style.width = '90px';
    lab.addEventListener('change', function () { inp.value = lab.value; surChoix(lab.value); });
    inp.addEventListener('input', function () { lab.value = inp.value; surChoix(inp.value); });
    var lbl = document.createElement('label'); lbl.textContent = 'Couleur';
    ligne.appendChild(lbl); ligne.appendChild(inp); ligne.appendChild(lab);
    wrap.appendChild(ligne);
    return wrap;
  }

  VS.util = {
    $: $, esc: esc, clone: clone, uid: uid, num: num, arrondi: arrondi, borner: borner,
    maintenant: maintenant, formaterDate: formaterDate, formaterDuree: formaterDuree,
    chargerLS: chargerLS, ecrireLS: ecrireLS, supprimerLS: supprimerLS, slug: slug,
    lireFichier: lireFichier, lireDataUrl: lireDataUrl, lireTexte: lireTexte,
    octetsVersBase64: octetsVersBase64, base64VersOctets: base64VersOctets,
    telecharger: telecharger, dataUrlVersBlob: dataUrlVersBlob, attendre: attendre, frame: frame
  };
  VS.icone = icone;
  VS.icones = P;
  VS.toast = toast;
  VS.modale = modale;
  VS.confirmer = confirmer;
  VS.promptTexte = promptTexte;
  VS.ouvrirMenu = ouvrirMenu;
  VS.fermerMenus = fermerMenus;
  VS.PALETTE = PALETTE;
  VS.nuancier = nuancier;
})();
