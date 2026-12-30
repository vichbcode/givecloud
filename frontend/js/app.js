// ═══════════════════════════════════════════════════════════════
// GiveCloud — application (liste, upload, dossiers, partages,
// paramètres, visionneuse universelle + éditeur de code Monaco).
// Règle d'or : AUCUNE donnée utilisateur en innerHTML.
// Tout le DOM dynamique est construit avec createElement + textContent.
// ═══════════════════════════════════════════════════════════════
(function () {
  'use strict';

  const API = (window.GIVECLOUD_CONFIG && window.GIVECLOUD_CONFIG.API_BASE) || '';
  // Limite d'upload : récupérée sur /api/health au démarrage.
  // Infinity = aucune limite (le serveur renvoie null dans ce cas).
  let MAX_OCTETS = Infinity;
  // Envoi en cours : sert à empêcher un rechargement accidentel de la page.
  let envoiEnCours = false;

  // ── État de l'application ──
  const etat = {
    vue: 'fichiers',          // fichiers | partages | corbeille | stockage | parametres
    chemin: '/',
    fichiers: [],
    tri: 'nom',
    recherche: '',
    fichierCourant: null,
    quota: null,
    moi: null,
    editeur: null,            // instance Monaco courante
    lecteur: null,            // lecteur média (vidéo/audio) courant
    docEditeur: null,         // éditeur de document (PDF/Word/PPT/Excel)
    texteOriginal: null
  };

  // ── Raccourcis DOM ──
  const $ = function (id) { return document.getElementById(id); };
  const conteneurListe = $('conteneur-liste');
  const filAriane = $('fil-ariane');
  const zoneDepot = $('zone-depot-app');
  const inputUpload = $('input-upload');
  const barreOperation = $('barre-operation');
  const barreOperationRemplissage = $('barre-operation-remplissage');
  const barreOperationTexte = $('barre-operation-texte');
  let minuteurOperation = null;
  let minuteurTelechargement = null;

  /** Vide un élément (jamais innerHTML). */
  function vider(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  // ═════════ Utilitaires ═════════

  function formaterTaille(o) {
    if (o === Infinity || !Number.isFinite(o)) return 'illimité';
    if (!o) return '0 o';
    const unites = ['o', 'Ko', 'Mo', 'Go', 'To'];
    let i = 0;
    let n = o;
    while (n >= 1024 && i < unites.length - 1) { n /= 1024; i++; }
    return (i === 0 ? String(Math.round(n)) : n.toFixed(1).replace('.', ',')) + ' ' + unites[i];
  }

  function formaterDate(iso) {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
    } catch { return '—'; }
  }

  function texteZoneDepot() {
    if (!Number.isFinite(MAX_OCTETS)) {
      return 'Glisse tes fichiers ici (sans limite de taille) ou clique sur « Envoyer »';
    }
    return 'Glisse tes fichiers ici (' + formaterTaille(MAX_OCTETS) + ' max par fichier) ou clique sur « Envoyer »';
  }

  /** Le compte « lecteur » ne peut pas modifier le contenu. */
  function estAdmin() {
    return !etat.moi || etat.moi.role !== 'lecteur';
  }

  function appliquerRole(role) {
    const admin = role !== 'lecteur';
    document.body.classList.toggle('mode-lecture', !admin);
    document.querySelectorAll('[data-admin]').forEach(function (el) {
      if (admin) el.removeAttribute('hidden');
      else el.setAttribute('hidden', '');
    });
    if (!admin) {
      const titre = $('titre-apercu');
      if (titre) titre.dataset.lectureSeule = '1';
    }
  }

  // ── Barre de progression globale (envoi, téléchargement, corbeille…) ──
  function operationProgression(pourcentage, texte) {
    clearTimeout(minuteurOperation);
    clearTimeout(minuteurTelechargement);
    const valeur = Math.max(0, Math.min(100, Math.round(Number(pourcentage) || 0)));
    if (barreOperation) {
      barreOperation.hidden = false;
      barreOperation.classList.remove('indetermine');
      if (barreOperationRemplissage) barreOperationRemplissage.style.width = valeur + '%';
      barreOperation.setAttribute('aria-valuenow', String(valeur));
      barreOperation.setAttribute('aria-valuetext', texte || valeur + ' %');
    }
    if (barreOperationTexte) barreOperationTexte.textContent = texte || ('Opération en cours… ' + valeur + ' %');
    if (texte && zoneDepot) zoneDepot.textContent = texte;
  }

  function operationIndeterminee(texte) {
    clearTimeout(minuteurOperation);
    clearTimeout(minuteurTelechargement);
    const libelle = texte || 'Opération en cours…';
    if (barreOperation) {
      barreOperation.hidden = false;
      barreOperation.classList.add('indetermine');
      barreOperation.removeAttribute('aria-valuenow');
      barreOperation.setAttribute('aria-valuetext', libelle);
      if (barreOperationRemplissage) barreOperationRemplissage.style.width = '38%';
    }
    if (barreOperationTexte) barreOperationTexte.textContent = libelle;
    if (texte && zoneDepot) zoneDepot.textContent = texte;
  }

  function operationTerminee() {
    if (!barreOperation) return;
    clearTimeout(minuteurOperation);
    minuteurOperation = setTimeout(function () {
      barreOperation.hidden = true;
      barreOperation.classList.remove('indetermine');
      barreOperation.removeAttribute('aria-valuetext');
      if (barreOperationRemplissage) barreOperationRemplissage.style.width = '0%';
      if (barreOperationTexte) barreOperationTexte.textContent = '';
    }, 350);
  }

  function octetsDe(texte) {
    try { return new TextEncoder().encode(texte).length; } catch { return texte.length; }
  }

  /** Appel API JSON avec gestion 401 (redirection login). */
  async function api(chemin, options) {
    const opts = options || {};
    opts.credentials = API ? 'include' : 'same-origin';
    if (opts.body && typeof opts.body !== 'string' && !(opts.body instanceof FormData)) {
      opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers);
      opts.body = JSON.stringify(opts.body);
    }
    const reponse = await fetch(API + chemin, opts);
    if (reponse.status === 401) {
      window.location.href = 'login.html';
      throw new Error('SESSION_EXPIREE');
    }
    const data = await reponse.json().catch(function () { return {}; });
    if (!reponse.ok) {
      throw new Error(data.error || 'Erreur serveur (' + reponse.status + ').');
    }
    return data;
  }

  function credentials() { return API ? 'include' : 'same-origin'; }

  // Un envoi de plusieurs heures ne doit pas être perdu par un F5 accidentel.
  window.addEventListener('beforeunload', function (e) {
    if (!envoiEnCours) return;
    e.preventDefault();
    e.returnValue = '';
  });

  // ── Modales ──
  function ouvrirModale(id) {
    const m = $(id);
    m.classList.add('visible');
    const premier = m.querySelector('input, select, button');
    if (premier) premier.focus();
  }
  function fermerModale(id) { $(id).classList.remove('visible'); }

  function ajusterTailleApercu(delta) {
    const modale = document.querySelector('#modale-apercu .modale-apercu');
    if (!modale) return;
    const rect = modale.getBoundingClientRect();
    const minimum = Math.min(420, window.innerWidth - 32);
    const maximum = window.innerWidth - 32;
    const pas = Math.max(80, Math.round(rect.width * 0.12));
    const largeur = Math.max(minimum, Math.min(maximum, Math.round(rect.width + delta * pas)));
    modale.style.width = largeur + 'px';
  }
  $('apercu-reduire').addEventListener('click', function () { ajusterTailleApercu(-1); });
  $('apercu-agrandir').addEventListener('click', function () { ajusterTailleApercu(1); });

  document.querySelectorAll('.modale-fond').forEach(function (fond) {
    fond.addEventListener('click', function (e) {
      if (e.target === fond) {
        if (fond.id === 'modale-apercu') { detruireEditeur(); detruireLecteur(); detruireDocument(); }
        fond.classList.remove('visible');
      }
    });
    fond.querySelectorAll('[data-fermer]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (fond.id === 'modale-apercu') { detruireEditeur(); detruireLecteur(); detruireDocument(); }
        fond.classList.remove('visible');
      });
    });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modale-fond.visible').forEach(function (m) {
        if (m.id === 'modale-apercu') { detruireEditeur(); detruireLecteur(); detruireDocument(); }
        m.classList.remove('visible');
      });
    }
  });

  // ── Confirmation générique ──
  let actionConfirmer = null;
  function demanderConfirmation(titre, message, libelle, action) {
    $('titre-confirmer').textContent = titre;
    $('texte-confirmer').textContent = message;
    $('confirmer-ok').textContent = libelle || 'Confirmer';
    actionConfirmer = action;
    ouvrirModale('modale-confirmer');
  }
  $('confirmer-ok').addEventListener('click', async function () {
    const a = actionConfirmer;
    actionConfirmer = null;
    fermerModale('modale-confirmer');
    if (a) await a();
  });
  $('confirmer-annuler').addEventListener('click', function () {
    actionConfirmer = null;
    fermerModale('modale-confirmer');
  });

  // ═════════ Navigation entre vues ═════════

  /** La vue « stockage » n'existe que sur la version mobile (< 900px). */
  function estMobile() {
    try { return window.matchMedia('(max-width: 899px)').matches; }
    catch { return true; }
  }

  function activerVue(vue) {
    if (!estAdmin() && (vue === 'partages' || vue === 'corbeille')) vue = 'fichiers';
    if (vue === 'stockage' && !estMobile()) vue = 'fichiers';
    etat.vue = vue;
    $('vue-fichiers').hidden = vue !== 'fichiers';
    $('vue-partages').hidden = vue !== 'partages';
    $('vue-corbeille').hidden = vue !== 'corbeille';
    const vueStockage = $('vue-stockage');
    if (vueStockage) vueStockage.hidden = vue !== 'stockage';
    $('vue-parametres').hidden = vue !== 'parametres';
    $('outils-fichiers').style.display = vue === 'fichiers' ? '' : 'none';
    filAriane.style.display = vue === 'fichiers' ? '' : 'none';
    document.querySelectorAll('.sidebar-nav button').forEach(function (b) {
      b.classList.toggle('actif', b.dataset.vue === vue);
    });
    if (vue === 'fichiers') chargerFichiers();
    else if (vue === 'partages') chargerPartages();
    else if (vue === 'corbeille') chargerCorbeille();
    else if (vue === 'stockage') chargerQuota();
    else if (vue === 'parametres') chargerParametres();
  }

  document.querySelectorAll('.sidebar-nav button').forEach(function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.vue === 'deconnexion') { deconnecter(); return; }
      activerVue(b.dataset.vue);
    });
  });

  // En revenant sur grand écran, on quitte l'onglet mobile « Stockage ».
  if (window.matchMedia) {
    const mediaMobile = window.matchMedia('(max-width: 899px)');
    const surChangementLargeur = function () {
      if (!mediaMobile.matches && etat.vue === 'stockage') activerVue('fichiers');
    };
    if (mediaMobile.addEventListener) mediaMobile.addEventListener('change', surChangementLargeur);
    else if (mediaMobile.addListener) mediaMobile.addListener(surChangementLargeur);
  }

  // ═════════ Fil d'ariane ═════════

  function rendreFilAriane() {
    vider(filAriane);
    const segments = etat.chemin.split('/').filter(Boolean);
    const btnRacine = document.createElement('button');
    btnRacine.type = 'button';
    btnRacine.textContent = '/ racine';
    btnRacine.addEventListener('click', function () { naviguerVers('/'); });
    filAriane.appendChild(btnRacine);
    let cheminPartiel = '';
    segments.forEach(function (seg, i) {
      const sep = document.createElement('span');
      sep.className = 'sep';
      sep.textContent = '›';
      filAriane.appendChild(sep);
      cheminPartiel += '/' + seg;
      if (i === segments.length - 1) {
        const courant = document.createElement('span');
        courant.className = 'courant';
        courant.textContent = seg;
        filAriane.appendChild(courant);
      } else {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = seg;
        const cible = cheminPartiel;
        btn.addEventListener('click', function () { naviguerVers(cible); });
        filAriane.appendChild(btn);
      }
    });
  }

  function naviguerVers(chemin) {
    etat.chemin = chemin;
    etat.recherche = '';
    $('recherche').value = '';
    rendreFilAriane();
    chargerFichiers();
  }

  // ═════════ Chargement des données ═════════

  async function chargerQuota() {
    try {
      const q = await api('/api/quota');
      etat.quota = q;
      const pourcentage = Math.max(0, Math.min(100, Number(q.pourcentage) || 0));
      const restant = q.disque
        ? (q.restantOctets !== undefined ? q.restantOctets : q.disque.libreOctets)
        : null;
      const detailUtilisation = formaterTaille(q.utiliseOctets) + ' / ' + formaterTaille(q.quotaOctets)
        + ' (' + pourcentage + ' %)';
      const detailReste = q.disque
        ? 'Reste : ' + formaterTaille(restant) + ' libres sur le disque'
        : 'Disque de stockage indisponible';

      // Jauge de la barre latérale (desktop).
      const remplissage = $('jauge-remplissage');
      if (remplissage) {
        const barre = remplissage.parentElement;
        remplissage.style.width = pourcentage + '%';
        remplissage.classList.toggle('attention', pourcentage >= 75 && pourcentage < 95);
        remplissage.classList.toggle('plein', pourcentage >= 95);
        barre.setAttribute('aria-valuenow', String(pourcentage));
        $('jauge-detail').textContent = detailUtilisation;
        // Espace réellement disponible sur le disque (c'est le disque qui limite).
        const detailDisque = $('jauge-disque');
        if (detailDisque) {
          detailDisque.textContent = detailReste;
          if (q.disque) detailDisque.title = q.disque.racine;
        }
      }

      // Jauge dédiée à l'onglet mobile « Stockage ».
      const remplissageMobile = $('jauge-remplissage-mobile');
      if (remplissageMobile) {
        const barreMobile = $('jauge-mobile-barre') || remplissageMobile.parentElement;
        remplissageMobile.style.width = pourcentage + '%';
        remplissageMobile.classList.toggle('attention', pourcentage >= 75 && pourcentage < 95);
        remplissageMobile.classList.toggle('plein', pourcentage >= 95);
        if (barreMobile) barreMobile.setAttribute('aria-valuenow', String(pourcentage));
        const restantMobile = $('stockage-restant-mobile');
        if (restantMobile) {
          restantMobile.textContent = q.disque
            ? 'Reste : ' + formaterTaille(restant) + ' libres'
            : 'Disque de stockage indisponible';
          if (q.disque) restantMobile.title = q.disque.racine;
        }
        const detailMobile = $('stockage-detail-mobile');
        if (detailMobile) detailMobile.textContent = 'Utilisé : ' + detailUtilisation;
        const disqueMobile = $('stockage-disque-mobile');
        if (disqueMobile) {
          disqueMobile.textContent = q.disque
            ? 'Disque : ' + q.disque.racine + ' — ' + formaterTaille(q.disque.totalOctets) + ' au total'
            : 'Disque de stockage indisponible';
        }
      }
    } catch { /* jauge inchangée */ }
  }

  async function chargerFichiers() {
    try {
      const params = new URLSearchParams({ chemin: etat.chemin, tri: etat.tri });
      const data = await api('/api/files?' + params);
      etat.fichiers = data.fichiers;
      rendreListe();
      chargerQuota();
    } catch (err) {
      if (err.message !== 'SESSION_EXPIREE') afficherVide('⚠ ' + err.message);
    }
  }

  async function chargerCorbeille() {
    if (!estAdmin()) return;
    try {
      const data = await api('/api/trash');
      rendreListeCorbeille(data.fichiers);
    } catch (err) {
      if (err.message !== 'SESSION_EXPIREE') $('liste-corbeille').textContent = err.message;
    }
  }

  async function chargerPartages() {
    if (!estAdmin()) return;
    try {
      const data = await api('/api/shares');
      rendreListePartages(data.partages, $('liste-partages-app'));
    } catch (err) {
      if (err.message !== 'SESSION_EXPIREE') $('liste-partages-app').textContent = err.message;
    }
  }

  // ═════════ Classement des fichiers (icône + visionneuse) ═════════

  const EXT_CODE = new Set([
    'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'vue', 'svelte', 'json', 'jsonc', 'json5',
    'html', 'htm', 'xml', 'css', 'scss', 'sass', 'less', 'styl', 'md', 'markdown', 'mdx',
    'txt', 'log', 'csv', 'tsv', 'yml', 'yaml', 'ini', 'env', 'conf', 'cfg', 'toml',
    'sql', 'graphql', 'gql', 'graphqls', 'sh', 'bash', 'zsh', 'bat', 'ps1', 'py', 'pyw', 'rb',
    'php', 'pl', 'lua', 'r', 'go', 'rs', 'java', 'kt', 'kts', 'scala', 'swift',
    'c', 'h', 'cpp', 'hpp', 'cc', 'hh', 'cs', 'm', 'mm', 'dart', 'diff', 'patch',
    'dockerfile', 'makefile', 'cmake', 'meson', 'gradle', 'properties', 'tex', 'bib', 'sty',
    'srt', 'vtt', 'rst', 'adoc', 'asciidoc', 'org', 'wiki', 'rmd',
    'fs', 'fsx', 'fsi', 'ml', 'mli', 'hs', 'lhs', 'erl', 'hrl', 'ex', 'exs',
    'clj', 'cljs', 'cljc', 'edn', 'coffee', 'litcoffee', 'pas', 'pp', 'f', 'f90', 'f95', 'for',
    'asm', 's', 'sol', 'proto', 'thrift', 'hbs', 'handlebars', 'twig', 'liquid', 'mustache',
    'ejs', 'pug', 'jade', 'tcl', 'jl', 'nim', 'cr', 'v', 'sv', 'svh', 'vhd', 'vhdl',
    'abap', 'apex', 'cls', 'd', 'elm', 'flow', 'jsp', 'asp', 'aspx', 'cshtml', 'vbhtml',
    'sas', 'st', 'sml', 'rkt', 'scm', 'lisp', 'el', 'groovy', 'ipynb', 'raml', 'xaml',
    'cake', 'csx', 'fx', 'wxi', 'wxs', 'wxl', 'scheme', 'yaml', 'preset', 'rest'
  ]);

  function extension(nom) {
    const n = String(nom || '').toLowerCase();
    if (n === 'dockerfile' || n === 'makefile') return n;
    const i = n.lastIndexOf('.');
    return i > 0 ? n.slice(i + 1) : '';
  }

  const EXT_VIDEO = new Set([
    'mp4', 'm4v', 'mkv', 'webm', 'mov', 'avi', 'wmv', 'flv', 'f4v', 'mpg', 'mpeg',
    'mpe', 'm2v', 'ts', 'mts', 'm2ts', '3gp', '3g2', 'ogv', 'vob', 'rm', 'rmvb',
    'asf', 'divx', 'mxf', 'ogm'
  ]);
  const EXT_AUDIO = new Set([
    'mp3', 'wav', 'wave', 'flac', 'aac', 'm4a', 'm4b', 'oga', 'ogg', 'opus', 'wma',
    'aiff', 'aif', 'aifc', 'alac', 'ape', 'wv', 'mpc', 'mka', 'ac3', 'eac3', 'dts',
    'amr', 'au', 'mid', 'midi', 'ra', 'caf', '3ga'
  ]);

  function estTexteOuCode(f) {
    const t = f.type || '';
    if (t.startsWith('text/')) return true;
    if (/^application\/(json|xml|javascript|x-yaml|x-sh|x-httpd-php|x-python)/.test(t)) return true;
    return EXT_CODE.has(extension(f.nom));
  }

  function classerFichier(f) {
    const t = f.type || '';
    const ext = extension(f.nom);
    if (t.startsWith('image/')) return 'image';
    if (t.startsWith('video/')) return 'video';
    if (t.startsWith('audio/')) return 'audio';
    if (window.GC_Documents) {
      const doc = window.GC_Documents.typeDocument(f.nom, t);
      if (doc) return doc;
    }
    if (t === 'application/pdf' || ext === 'pdf') return 'pdf';
    // Repli par extension quand le MIME est absent (application/octet-stream).
    if (EXT_VIDEO.has(ext)) return 'video';
    if (EXT_AUDIO.has(ext)) return 'audio';
    if (estTexteOuCode(f)) return 'code';
    return 'autre';
  }

  function iconePour(f) {
    if (f.estDossier) return '📁';
    const c = classerFichier(f);
    if (c === 'image') return '🖼';
    if (c === 'video') return '🎬';
    if (c === 'audio') return '🎵';
    if (c === 'pdf') return '📕';
    if (c === 'word') return '📝';
    if (c === 'powerpoint') return '📽';
    if (c === 'excel') return '📊';
    if (c === 'google') return '🌐';
    if (c === 'code') return '⌨';
    return '📎';
  }

  // ── Monaco (chargé à la demande, depuis un CDN) ──
  const CDN_MONACO = 'https://cdn.jsdelivr.net/npm/monaco-editor@0.52.2/min/vs';
  let promesseMonaco = null;

  function chargerMonaco() {
    if (window.monaco) return Promise.resolve(window.monaco);
    if (promesseMonaco) return promesseMonaco;
    promesseMonaco = new Promise(function (resolve, reject) {
      const s = document.createElement('script');
      s.src = CDN_MONACO + '/loader.js';
      s.onload = function () {
        try {
          window.require.config({ paths: { vs: CDN_MONACO } });
          window.require(['vs/editor/editor.main'], function () { resolve(window.monaco); });
        } catch (e) { reject(e); }
      };
      s.onerror = function () { reject(new Error("Impossible de charger l'éditeur.")); };
      document.head.appendChild(s);
    });
    return promesseMonaco;
  }

  // Langages : la table est construite depuis Monaco lui-même (extensions ET noms
  // de fichiers) pour couvrir TOUS les langages qu'il embarque, sans liste figée.
  let tableLangues = null;

  function construireTableLangues() {
    const parExt = new Map();
    const parNom = new Map();
    if (window.monaco && window.monaco.languages) {
      window.monaco.languages.getLanguages().forEach(function (l) {
        (l.extensions || []).forEach(function (e) {
          parExt.set(String(e).replace(/^\./, '').toLowerCase(), l.id);
        });
        (l.filenames || []).forEach(function (n) { parNom.set(String(n).toLowerCase(), l.id); });
        (l.aliases || []).forEach(function (a) { parNom.set(String(a).toLowerCase(), l.id); });
      });
    }
    return { parExt: parExt, parNom: parNom };
  }

  // Repli minimal tant que Monaco n'est pas chargé (icônes, aperçu de dossier…).
  const LANG_REPLI = {
    js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', tsx: 'typescript',
    json: 'json', html: 'html', htm: 'html', xml: 'xml', svg: 'xml', css: 'css', scss: 'scss',
    less: 'less', md: 'markdown', markdown: 'markdown', yml: 'yaml', yaml: 'yaml', ini: 'ini',
    toml: 'ini', sql: 'sql', graphql: 'graphql', sh: 'shell', bash: 'shell', zsh: 'shell',
    bat: 'bat', ps1: 'powershell', py: 'python', rb: 'ruby', php: 'php', lua: 'lua', r: 'r',
    go: 'go', rs: 'rust', java: 'java', kt: 'kotlin', swift: 'swift', c: 'c', h: 'c',
    cpp: 'cpp', hpp: 'cpp', cs: 'csharp', dart: 'dart', dockerfile: 'dockerfile',
    makefile: 'makefile', txt: 'plaintext', log: 'plaintext', csv: 'plaintext'
  };

  function langueDe(nom) {
    const base = String(nom || '').toLowerCase();
    if (window.monaco && window.monaco.languages) {
      if (!tableLangues) tableLangues = construireTableLangues();
      const parNom = tableLangues.parNom.get(base);
      if (parNom) return parNom;
      const parExt = tableLangues.parExt.get(extension(base));
      if (parExt) return parExt;
    }
    return LANG_REPLI[extension(base)] || 'plaintext';
  }

  function detruireEditeur() {
    if (etat.editeur) {
      try { etat.editeur.dispose(); } catch { /* déjà détruit */ }
      etat.editeur = null;
    }
    etat.texteOriginal = null;
  }

  function detruireLecteur() {
    if (etat.lecteur && typeof etat.lecteur.gcDetruire === 'function') {
      try { etat.lecteur.gcDetruire(); } catch { /* déjà détruit */ }
    }
    etat.lecteur = null;
  }

  function detruireDocument() {
    if (etat.docEditeur && typeof etat.docEditeur.detruire === 'function') {
      try { etat.docEditeur.detruire(); } catch { /* déjà détruit */ }
    }
    etat.docEditeur = null;
  }

  // ═════════ Rendu de la liste ═════════

  function afficherVide(message) {
    vider(conteneurListe);
    const div = document.createElement('div');
    div.className = 'vide';
    const grand = document.createElement('div');
    grand.className = 'grand';
    grand.textContent = '☁';
    const p = document.createElement('p');
    p.textContent = message;
    div.appendChild(grand);
    div.appendChild(p);
    conteneurListe.appendChild(div);
  }

  function rendreListe() {
    const q = etat.recherche.toLowerCase();
    const fichiers = etat.fichiers.filter(function (f) {
      return !q || f.nom.toLowerCase().includes(q);
    });
    fichiers.sort(function (a, b) {
      if (a.estDossier !== b.estDossier) return a.estDossier ? -1 : 1;
      return 0;
    });

    vider(conteneurListe);
    if (fichiers.length === 0) {
      afficherVide(q ? 'Aucun résultat pour « ' + q + ' ».' : 'Ce dossier est vide. Dépose un fichier pour commencer.');
      return;
    }

    const table = document.createElement('table');
    table.className = 'tableau-fichiers';
    const thead = document.createElement('thead');
    const trHead = document.createElement('tr');
    [['Nom', ''], ['Taille', 'col-taille'], ['Type', 'col-type'], ['Date', 'col-date'], ['', '']].forEach(function (c) {
      const th = document.createElement('th');
      th.textContent = c[0];
      if (c[1]) th.className = c[1];
      trHead.appendChild(th);
    });
    thead.appendChild(trHead);
    table.appendChild(thead);
    const tbody = document.createElement('tbody');
    fichiers.forEach(function (f) { tbody.appendChild(ligneFichier(f)); });
    table.appendChild(tbody);
    conteneurListe.appendChild(table);
  }

  function ligneFichier(f) {
    const tr = document.createElement('tr');

    const tdNom = document.createElement('td');
    const wrap = document.createElement('div');
    wrap.className = 'cell-nom';
    const ico = document.createElement('span');
    ico.className = 'ico-type' + (f.estDossier ? ' dossier' : '');
    ico.textContent = iconePour(f);
    ico.setAttribute('aria-hidden', 'true');
    const boutonNom = document.createElement('button');
    boutonNom.type = 'button';
    boutonNom.className = 'nom-texte';
    boutonNom.textContent = f.nom;
    boutonNom.title = f.nom;
    boutonNom.addEventListener('click', function () {
      if (f.estDossier) naviguerVers((f.chemin === '/' ? '' : f.chemin) + '/' + f.nom);
      else ouvrirFichier(f);
    });
    wrap.appendChild(ico);
    wrap.appendChild(boutonNom);
    tdNom.appendChild(wrap);
    tr.appendChild(tdNom);

    const tdTaille = document.createElement('td');
    tdTaille.textContent = f.estDossier ? '—' : formaterTaille(f.taille);
    tr.appendChild(tdTaille);

    const tdType = document.createElement('td');
    tdType.className = 'col-type';
    tdType.textContent = f.estDossier ? 'dossier' : (f.type.split('/').pop() || 'inconnu');
    tr.appendChild(tdType);

    const tdDate = document.createElement('td');
    tdDate.className = 'col-date';
    tdDate.textContent = formaterDate(f.creeLe);
    tr.appendChild(tdDate);

    const tdActions = document.createElement('td');
    const actions = document.createElement('div');
    actions.className = 'actions-ligne';

    if (!f.estDossier) {
      actions.appendChild(btnAction('👀', 'Ouvrir', function () { ouvrirFichier(f); }));
      if (estAdmin()) {
        actions.appendChild(btnAction('⬇', 'Télécharger', function () { telecharger(f); }));
      }
    }
    if (estAdmin()) {
      actions.appendChild(btnAction('🔗', 'Partager', function () { ouvrirPartage(f); }));
      actions.appendChild(btnAction('✏', 'Renommer', function () { ouvrirRenommer(f); }));
      actions.appendChild(btnAction('📦', 'Déplacer', function () { ouvrirDeplacer(f); }));
      actions.appendChild(btnAction('🗑', 'Supprimer', function () { ouvrirSupprimer(f); }, true));
    }

    tdActions.appendChild(actions);
    tr.appendChild(tdActions);
    return tr;
  }

  function btnAction(icone, titre, action, danger) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn-icone' + (danger ? ' danger' : '');
    b.textContent = icone;
    b.title = titre;
    b.setAttribute('aria-label', titre);
    b.addEventListener('click', action);
    return b;
  }

  // ═════════ Upload ═════════

  async function uploaderFichiers(fichiers) {
    if (!estAdmin()) return;
    const liste = Array.from(fichiers);
    if (liste.length === 0) return;
    let succes = 0;
    envoiEnCours = true;
    try {
      for (let i = 0; i < liste.length; i++) {
        const f = liste[i];
        if (f.size > MAX_OCTETS) {
          window.GC_toast('« ' + f.name + ' » dépasse ' + formaterTaille(MAX_OCTETS) + ' — ignoré.', 'erreur');
          continue;
        }
        try {
          await envoyerUnFichier(f, i + 1, liste.length);
          succes++;
        } catch (err) {
          window.GC_toast((err && err.message) || ('Échec de l\'envoi de ' + f.name), 'erreur');
        }
      }
    } finally {
      envoiEnCours = false;
    }
    termineUpload(succes, liste.length);
  }

  /**
   * Envoi en 3 temps :
   * 1) le serveur ouvre une session d'envoi et prépare un fichier sur le disque,
   * 2) le navigateur envoie les octets (avec progression) vers le serveur,
   *    qui les écrit DIRECTEMENT sur le disque,
   * 3) le serveur clôture : le fichier temporaire devient définitif.
   */
  async function envoyerUnFichier(f, numero, nombre) {
    const etiquette = nombre > 1 ? ' (' + numero + '/' + nombre + ')' : '';
    operationProgression(0, 'Envoi de ' + f.name + etiquette + '… 0 %');
    const autorisation = await api('/api/files/upload', {
      method: 'POST',
      body: { nom: f.name, chemin: etat.chemin, taille: f.size, type: f.type }
    });
    const deja = Math.max(0, Math.min(f.size, Number(autorisation.dejaRecu) || 0));
    if (deja > 0) {
      const pct = f.size ? Math.round((deja / f.size) * 100) : 0;
      window.GC_toast('Reprise de l’envoi de « ' + f.name + ' » à ' + pct + ' %.', 'succes');
    }
    await envoyerVersDisque(autorisation.uploadUrl, autorisation.token, f, deja, function (pourcentage) {
      operationProgression(pourcentage, 'Envoi de ' + f.name + etiquette + '… ' + Math.round(pourcentage) + ' %');
    });
    operationProgression(100, 'Finalisation de ' + f.name + '…');
    await api('/api/files/finalize', {
      method: 'POST',
      body: { cle: autorisation.cle, token: autorisation.token }
    });
  }

  // Taille d'un morceau d'envoi. Cloudflare (plans Free/Pro/Business) refuse
  // les requêtes de plus de 100 Mo : on découpe donc systématiquement.
  // 32 Mo = marge confortable, et un envoi interrompu ne perd que 32 Mo.
  const TAILLE_MORCEAU = 32 * 1024 * 1024;

  function pause(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  /** Position réellement acquise sur le serveur (octets écrits sur le disque). */
  async function positionServeur(token) {
    try {
      const etatEnvoi = await api('/api/upload/' + token);
      const recu = Number(etatEnvoi && etatEnvoi.recu);
      return Number.isFinite(recu) ? recu : null;
    } catch {
      return null;
    }
  }

  /**
   * Envoie le fichier sur le disque, morceau par morceau.
   * Chaque morceau est une requête PUT avec un en-tête Content-Range :
   * le serveur les écrit à la suite, dans l'ordre, sur le disque.
   * En cas de coupure, on redemande au serveur la position acquise et on
   * reprend automatiquement (plusieurs tentatives, avec attente croissante).
   */
  async function envoyerVersDisque(url, token, f, debut, onProgress) {
    const total = f.size;
    let position = Math.max(0, Math.min(debut || 0, total));
    if (onProgress && total) onProgress((position / total) * 100);
    let echecs = 0;
    while (position < total) {
      const fin = Math.min(position + TAILLE_MORCEAU, total);
      try {
        await putMorceau(url, f.slice(position, fin), position, total, f, function (charges) {
          if (onProgress && total) {
            const pourcentage = Math.min(100, ((position + charges) / total) * 100);
            onProgress(pourcentage);
          }
        });
        position = fin;
        echecs = 0;
        if (onProgress && total) onProgress((position / total) * 100);
      } catch (err) {
        echecs++;
        const serveur = await positionServeur(token);
        if (serveur !== null && serveur > position) {
          position = Math.min(total, serveur);
          if (onProgress && total) onProgress((position / total) * 100);
        }
        if (echecs >= 12) {
          throw new Error(
            'Connexion instable : l’envoi est en pause à '
            + (total ? Math.round((position / total) * 100) : 0)
            + ' %. Renvoie le même fichier pour reprendre là où il s’est arrêté.'
          );
        }
        await pause(Math.min(1000 * Math.pow(1.6, echecs), 15000));
      }
    }
  }

  function putMorceau(url, morceau, debut, total, f, onProgress) {
    return new Promise(function (resolve, reject) {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url);
      // La session passe par le cookie HttpOnly : on reste sur la même origine.
      xhr.withCredentials = true;
      xhr.setRequestHeader('Content-Type', f.type || 'application/octet-stream');
      if (morceau.size > 0) {
        xhr.setRequestHeader('Content-Range', 'bytes ' + debut + '-' + (debut + morceau.size - 1) + '/' + total);
      }
      xhr.upload.addEventListener('progress', function (e) {
        if (e.lengthComputable && onProgress) onProgress(e.loaded);
      });
      xhr.addEventListener('load', function () {
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else reject(new Error("Échec de l'écriture sur le disque (" + xhr.status + ")."));
      });
      xhr.addEventListener('error', function () {
        reject(new Error('Erreur réseau lors de l\'envoi de ' + f.name));
      });
      xhr.addEventListener('abort', function () {
        reject(new Error('Envoi interrompu (' + f.name + ')'));
      });
      xhr.send(morceau);
    });
  }

  function termineUpload(succes, total) {
    operationTerminee();
    if (zoneDepot) zoneDepot.textContent = texteZoneDepot();
    if (succes > 0) {
      window.GC_toast(succes + '/' + total + ' fichier(s) envoyé(s).', 'succes');
      chargerFichiers();
    }
  }

  $('btn-upload').addEventListener('click', function () {
    if (estAdmin()) inputUpload.click();
  });
  inputUpload.addEventListener('change', function () {
    if (estAdmin()) uploaderFichiers(inputUpload.files);
    inputUpload.value = '';
  });

  ['dragenter', 'dragover'].forEach(function (ev) {
    zoneDepot.addEventListener(ev, function (e) { e.preventDefault(); zoneDepot.classList.add('survol'); });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    zoneDepot.addEventListener(ev, function (e) { e.preventDefault(); zoneDepot.classList.remove('survol'); });
  });
  zoneDepot.addEventListener('drop', function (e) {
    if (estAdmin() && e.dataTransfer && e.dataTransfer.files) uploaderFichiers(e.dataTransfer.files);
  });
  zoneDepot.addEventListener('click', function () {
    if (estAdmin()) inputUpload.click();
  });

  // ═════════ Recherche & tri ═════════

  let minuteurRecherche;
  $('recherche').addEventListener('input', function (e) {
    clearTimeout(minuteurRecherche);
    minuteurRecherche = setTimeout(function () {
      etat.recherche = e.target.value.trim();
      rendreListe();
    }, 180);
  });
  $('tri').addEventListener('change', function (e) {
    etat.tri = e.target.value;
    chargerFichiers();
  });

  // ═════════ Dossier : création ═════════

  $('btn-dossier').addEventListener('click', function () {
    if (!estAdmin()) return;
    $('input-dossier').value = '';
    ouvrirModale('modale-dossier');
  });
  $('confirmer-dossier').addEventListener('click', async function () {
    const nom = $('input-dossier').value.trim();
    if (!nom) return;
    try {
      await api('/api/folders', { method: 'POST', body: { nom: nom, chemin: etat.chemin } });
      fermerModale('modale-dossier');
      window.GC_toast('Dossier créé.', 'succes');
      chargerFichiers();
    } catch (err) {
      window.GC_toast(err.message, 'erreur');
    }
  });

  // ═════════ Renommer ═════════

  function ouvrirRenommer(f) {
    if (!estAdmin()) return;
    etat.fichierCourant = f;
    $('input-renommer').value = f.nom;
    ouvrirModale('modale-renommer');
  }
  $('confirmer-renommer').addEventListener('click', async function () {
    const nom = $('input-renommer').value.trim();
    if (!nom || !etat.fichierCourant) return;
    try {
      await api('/api/files/' + etat.fichierCourant.id, { method: 'PATCH', body: { nom: nom } });
      fermerModale('modale-renommer');
      window.GC_toast('Renommé.', 'succes');
      chargerFichiers();
    } catch (err) {
      window.GC_toast(err.message, 'erreur');
    }
  });

  // ═════════ Déplacer ═════════

  function ouvrirDeplacer(f) {
    if (!estAdmin()) return;
    etat.fichierCourant = f;
    $('input-deplacer').value = f.chemin || '/';
    ouvrirModale('modale-deplacer');
  }
  $('confirmer-deplacer').addEventListener('click', async function () {
    const chemin = $('input-deplacer').value.trim() || '/';
    if (!etat.fichierCourant) return;
    try {
      await api('/api/files/' + etat.fichierCourant.id, { method: 'PATCH', body: { chemin: chemin } });
      fermerModale('modale-deplacer');
      window.GC_toast('Déplacé vers ' + chemin, 'succes');
      chargerFichiers();
    } catch (err) {
      window.GC_toast(err.message, 'erreur');
    }
  });

  // ═════════ Supprimer (corbeille) ═════════

  function ouvrirSupprimer(f) {
    if (!estAdmin()) return;
    etat.fichierCourant = f;
    demanderConfirmation(
      'Mettre à la corbeille ?',
      '« ' + f.nom + ' » sera purgé définitivement après 30 jours. Tu peux le restaurer d\'ici là.',
      'Mettre à la corbeille',
      async function () {
        operationIndeterminee('Mise à la corbeille…');
        try {
          await api('/api/files/' + f.id, { method: 'DELETE' });
          window.GC_toast('Envoyé à la corbeille.', 'succes');
          chargerFichiers();
        } catch (err) {
          window.GC_toast(err.message, 'erreur');
        } finally {
          operationTerminee();
          if (zoneDepot) zoneDepot.textContent = texteZoneDepot();
        }
      }
    );
  }

  // ═════════ Téléchargement ═════════

  function telecharger(f) {
    operationIndeterminee('Téléchargement de ' + f.nom + '…');
    const lien = document.createElement('a');
    lien.href = API + '/api/files/' + f.id + '/download';
    lien.rel = 'noopener';
    document.body.appendChild(lien);
    lien.click();
    lien.remove();
    clearTimeout(minuteurTelechargement);
    minuteurTelechargement = setTimeout(function () {
      operationTerminee();
      if (zoneDepot) zoneDepot.textContent = texteZoneDepot();
    }, 1800);
  }

  // ═════════ Visionneuse universelle + éditeur de code ═════════

  async function enregistrerDepuisMarianSpace(f, octets) {
    if (!estAdmin()) throw new Error('Modification réservée à l’administrateur.');
    const r = await fetch(API + '/api/files/' + f.id + '/document', {
      method: 'PUT',
      credentials: credentials(),
      headers: { 'Content-Type': 'application/octet-stream' },
      body: octets
    });
    const data = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(data.error || 'Enregistrement impossible.');
    if (data.fichier && typeof data.fichier.taille === 'number') f.taille = data.fichier.taille;
    window.GC_toast('« ' + f.nom + ' » enregistré dans GiveCloud.', 'succes');
    if (typeof chargerFichiers === 'function') chargerFichiers();
    return data;
  }

  async function ouvrirDansMarianSpace(f, url, session) {
    if (!session || session.erreur === 'popup' || !session.fenetre) {
      window.GC_toast('Fenêtre bloquée : autorisez les pop-ups pour ouvrir ce document dans MarianSpace.', 'erreur');
      return;
    }
    try {
      const r = await fetch(url, { credentials: credentials() });
      if (!r.ok) {
        const data = await r.json().catch(function () { return {}; });
        throw new Error(data.error || 'Lecture impossible.');
      }
      const octets = new Uint8Array(await r.arrayBuffer());
      await session.envoyer(octets, f.nom, f.type || '');
      window.GC_toast('« ' + f.nom + ' » ouvert dans ' + window.GC_Documents.nomMarianSpace(session.app) + '.', 'succes');
    } catch (err) {
      window.GC_toast((err && err.message) || 'Ouverture dans MarianSpace impossible.', 'erreur');
    }
  }

  function ouvrirFichier(f) {
    const url = API + '/api/files/' + f.id + '/content';
    const kind = classerFichier(f);
    // Word (.docx/.docm) et Excel : ouverture dans MarianSpace, fenêtre ouverte
    // synchroniquement pendant le clic pour ne pas être bloquée par le navigateur.
    if ((kind === 'word' || kind === 'excel') && window.GC_Documents && window.GC_Documents.ouvrirMarianSpace) {
      const session = window.GC_Documents.ouvrirMarianSpace(f.nom, f.type || '', {
        lectureSeule: !estAdmin(),
        onEnregistrer: function (octets) {
          return enregistrerDepuisMarianSpace(f, octets);
        }
      });
      if (session) {
        ouvrirDansMarianSpace(f, url, session);
        return;
      }
    }
    etat.fichierCourant = f;
    $('titre-apercu').textContent = f.nom;
    const zone = $('contenu-apercu');
    vider(zone);
    detruireEditeur();
    detruireLecteur();
    detruireDocument();
    $('apercu-enregistrer').hidden = true;
    $('apercu-enregistrer').disabled = true;
    $('pied-apercu').hidden = true;
    $('pied-apercu').textContent = '';
    $('apercu-telecharger').href = API + '/api/files/' + f.id + '/download';
    $('apercu-telecharger').hidden = !estAdmin();

    const estMedia = kind === 'video' || kind === 'audio';
    $('apercu-reduire').hidden = !estMedia;
    $('apercu-agrandir').hidden = !estMedia;

    if (kind === 'image') {
      const img = document.createElement('img');
      img.src = url;
      img.alt = 'Aperçu de ' + f.nom;
      zone.appendChild(img);
    } else if ((kind === 'video' || kind === 'audio') && window.GC_lecteur) {
      const base = API + '/api/files/' + f.id;
      etat.lecteur = window.GC_lecteur.creer(kind, url, f.nom, {
        mediaUrl: base + '/media',
        streamUrl: base + '/stream',
        prepareUrl: base + '/stream/prepare',
        statusUrl: base + '/stream/status',
        subtitleUrl: base + '/subtitles/'
      });
      zone.appendChild(etat.lecteur);
    } else if (kind === 'video') {
      const v = document.createElement('video');
      v.controls = true;
      v.src = url;
      v.className = 'media-apercu';
      zone.appendChild(v);
    } else if (kind === 'audio') {
      const a = document.createElement('audio');
      a.controls = true;
      a.src = url;
      a.className = 'audio-apercu';
      zone.appendChild(a);
    } else if ((kind === 'pdf' || kind === 'word' || kind === 'powerpoint' || kind === 'excel' || kind === 'google')
      && window.GC_Documents) {
      ouvrirDocument(f, url, kind);
    } else if (kind === 'pdf') {
      const iframe = document.createElement('iframe');
      iframe.src = url;
      iframe.title = 'Aperçu PDF de ' + f.nom;
      zone.appendChild(iframe);
    } else if (kind === 'code') {
      ouvrirEditeur(f, url);
    } else {
      const p = document.createElement('p');
      p.className = 'apercu-indispo';
      p.textContent = "Aperçu non disponible pour ce type de fichier. Utilise « Télécharger ».";
      zone.appendChild(p);
    }
    ouvrirModale('modale-apercu');
  }

  async function ouvrirDocument(f, url, kind) {
    const zone = $('contenu-apercu');
    const pied = $('pied-apercu');
    const btn = $('apercu-enregistrer');
    zone.textContent = 'Chargement du document…';
    pied.hidden = false;
    pied.textContent = 'Chargement…';
    try {
      const r = await fetch(url, { credentials: credentials() });
      if (!r.ok) {
        const data = await r.json().catch(function () { return {}; });
        throw new Error(data.error || 'Lecture impossible.');
      }
      const octets = new Uint8Array(await r.arrayBuffer());
      if (etat.fichierCourant !== f) return;
      vider(zone);
      // PowerPoint est une visionneuse de diapositives : jamais modifiable.
      const estPowerPoint = kind === 'powerpoint';
      const lectureSeule = !estAdmin() || estPowerPoint;
      const editeurDoc = window.GC_Documents.creerEditeur({
        conteneur: zone,
        nom: f.nom,
        mime: f.type || '',
        octets: octets,
        type: kind,
        lectureSeule: lectureSeule,
        onEnregistrer: async function (octets) {
          if (!estAdmin()) throw new Error('Modification réservée à l’administrateur.');
          const data = await enregistrerDepuisMarianSpace(f, octets);
          if (etat.fichierCourant === f) {
            const pied = $('pied-apercu');
            if (pied) pied.textContent = formaterTaille(data && data.fichier ? data.fichier.taille : octets.length) + ' · enregistré';
          }
          return data;
        },
        onModification: function (estModifie) {
          if (estPowerPoint || !estAdmin() || etat.docEditeur !== editeurDoc) return;
          const b = $('apercu-enregistrer');
          b.hidden = false;
          b.disabled = !estModifie;
        }
      });
      etat.docEditeur = editeurDoc;
      if (kind === 'google') {
        btn.hidden = true;
        pied.textContent = 'Raccourci Google Drive — exportez le document en .docx, .pptx ou .xlsx pour l’éditer ici.';
      } else if (estPowerPoint) {
        btn.hidden = true;
        btn.disabled = true;
        pied.textContent = 'Lecture seule — aperçu des diapositives · ' + formaterTaille(octets.length);
      } else if (lectureSeule) {
        btn.hidden = true;
        pied.textContent = 'Lecture seule — ' + formaterTaille(octets.length);
      } else {
        btn.hidden = false;
        btn.disabled = true;
        pied.textContent = formaterTaille(octets.length) + ' · modifiez puis cliquez sur « Enregistrer »';
      }
    } catch (err) {
      if (etat.fichierCourant !== f) return;
      vider(zone);
      const p = document.createElement('p');
      p.className = 'apercu-indispo';
      p.textContent = err.message || 'Aperçu indisponible.';
      zone.appendChild(p);
      pied.hidden = true;
    }
  }

  async function ouvrirEditeur(f, url) {
    const zone = $('contenu-apercu');
    zone.textContent = "Chargement de l'éditeur…";
    try {
      const texte = await fetch(url, { credentials: credentials() }).then(function (r) {
        if (!r.ok) throw new Error('Lecture impossible.');
        return r.text();
      });
      await chargerMonaco();
      vider(zone);
      const hote = document.createElement('div');
      hote.className = 'monaco-hote';
      zone.appendChild(hote);
      const sombre = document.documentElement.getAttribute('data-theme') === 'sombre';
      etat.editeur = window.monaco.editor.create(hote, {
        value: texte,
        language: langueDe(f.nom),
        theme: sombre ? 'vs-dark' : 'vs-light',
        automaticLayout: true,
        fontSize: 14,
        minimap: { enabled: true },
        scrollBeyondLastLine: false,
        tabSize: 2,
        renderWhitespace: 'selection',
        readOnly: !estAdmin()
      });
      etat.texteOriginal = texte;
      const taille = octetsDe(texte);
      const btn = $('apercu-enregistrer');
      const trop = taille > MAX_OCTETS || !estAdmin();
      btn.hidden = trop;
      btn.disabled = true;
      const pied = $('pied-apercu');
      pied.hidden = false;
      pied.textContent = 'Langage : ' + langueDe(f.nom) + ' · ' + formaterTaille(taille) +
        (trop ? ' — lecture seule.' : '');
      etat.editeur.onDidChangeModelContent(function () {
        btn.disabled = etat.editeur.getValue() === etat.texteOriginal;
      });
    } catch (err) {
      zone.textContent = err.message || 'Aperçu indisponible.';
    }
  }

  $('apercu-enregistrer').addEventListener('click', async function () {
    if (!estAdmin() || !etat.fichierCourant) return;
    const btn = $('apercu-enregistrer');

    if (etat.docEditeur) {
      const doc = etat.docEditeur;
      if (!doc.estModifie()) return;
      btn.disabled = true;
      try {
        const octets = await doc.obtenirOctets();
        const data = await enregistrerDepuisMarianSpace(etat.fichierCourant, octets);
        await doc.marquerEnregistre();
        if (data.fichier) etat.fichierCourant.taille = data.fichier.taille;
        const pied = $('pied-apercu');
        if (pied) pied.textContent = formaterTaille(data.fichier ? data.fichier.taille : octets.length) + ' · enregistré';
      } catch (err) {
        btn.disabled = !doc.estModifie();
        window.GC_toast(err.message, 'erreur');
      }
      return;
    }

    if (!etat.editeur) return;
    btn.disabled = true;
    const texte = etat.editeur.getValue();
    try {
      const r = await fetch(API + '/api/files/' + etat.fichierCourant.id + '/content', {
        method: 'PUT',
        credentials: credentials(),
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body: texte
      });
      const data = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(data.error || 'Enregistrement impossible.');
      etat.texteOriginal = texte;
      window.GC_toast('Fichier enregistré.', 'succes');
      chargerFichiers();
    } catch (err) {
      btn.disabled = false;
      window.GC_toast(err.message, 'erreur');
    }
  });

  $('apercu-partager').addEventListener('click', function () {
    if (etat.fichierCourant) ouvrirPartage(etat.fichierCourant);
  });

  // ═════════ Partage ═════════

  function libelleExpiration(p) {
    if (p.revoque) return 'Révoqué';
    if (p.expire) return 'Expiré' + (p.expireLe ? ' — ' + formaterDate(p.expireLe) : '');
    if (!p.expireLe) return "N'expire jamais";
    return 'Expire le ' + formaterDate(p.expireLe);
  }

  function badgeModifiable() {
    const badge = document.createElement('span');
    badge.className = 'badge-modifiable';
    badge.textContent = 'modifiable';
    badge.title = 'Toute personne disposant du lien peut modifier le contenu';
    return badge;
  }

  function ouvrirPartage(f) {
    if (!estAdmin() || !f || f.supprimeLe) return;
    etat.fichierCourant = f;
    $('partager-nom').textContent = (f.estDossier ? 'Dossier : ' : 'Fichier : ') + f.nom;
    $('input-modifiable').checked = false;
    $('partager-cible').textContent = f.estDossier ? 'ce dossier et y envoyer des fichiers' : 'ce fichier';
    $('modifiable-detail').textContent = f.estDossier
      ? 'Le destinataire pourra ouvrir et modifier les fichiers du dossier, et en ajouter.'
      : 'Le destinataire pourra ouvrir et modifier ce fichier ; les modifications sont enregistrées sur le serveur.';
    $('lien-cree').hidden = true;
    ouvrirModale('modale-partager');
    chargerPartagesModale();
  }

  async function chargerPartagesModale() {
    if (!estAdmin() || !etat.fichierCourant) return;
    const zone = $('liste-partages-modale');
    vider(zone);
    try {
      const data = await api('/api/shares');
      const miens = data.partages.filter(function (p) { return p.fileId === etat.fichierCourant.id; });
      if (miens.length === 0) {
        const p = document.createElement('p');
        p.style.color = 'var(--muted)';
        p.textContent = 'Aucun lien actif.';
        zone.appendChild(p);
        return;
      }
      miens.forEach(function (p) {
        const item = document.createElement('div');
        item.className = 'item-partage';
        const texte = document.createElement('span');
        texte.className = p.expire ? 'mort' : '';
        texte.textContent = libelleExpiration(p);
        item.appendChild(texte);
        if (p.modifiable) item.appendChild(badgeModifiable());
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-icone danger';
        btn.textContent = p.expire ? 'Supprimer' : 'Révoquer';
        btn.addEventListener('click', async function () {
          try {
            await api('/api/shares/' + p.id, { method: 'DELETE' });
            window.GC_toast(p.expire ? 'Lien supprimé.' : 'Lien révoqué.', 'succes');
            chargerPartagesModale();
          } catch (err) {
            window.GC_toast(err.message, 'erreur');
          }
        });
        item.appendChild(btn);
        zone.appendChild(item);
      });
    } catch (err) {
      zone.textContent = err.message;
    }
  }

  $('creer-partage').addEventListener('click', async function () {
    if (!estAdmin() || !etat.fichierCourant) return;
    const valeur = $('input-expiration').value;
    const heures = valeur === 'jamais' ? 'jamais' : Number(valeur);
    try {
      const data = await api('/api/shares', {
        method: 'POST',
        body: {
          fileId: etat.fichierCourant.id,
          heures: heures,
          modifiable: $('input-modifiable').checked
        }
      });
      $('texte-lien').textContent = data.partage.url;
      $('lien-cree').hidden = false;
      window.GC_toast('Lien créé.', 'succes');
      chargerPartagesModale();
    } catch (err) {
      window.GC_toast(err.message, 'erreur');
    }
  });

  $('copier-lien').addEventListener('click', async function () {
    const texte = $('texte-lien').textContent;
    try {
      await navigator.clipboard.writeText(texte);
      window.GC_toast('Lien copié.', 'succes');
    } catch {
      window.GC_toast('Copie impossible — sélectionne le lien manuellement.', 'erreur');
    }
  });

  // ═════════ Vues partages / corbeille ═════════

  function rendreListePartages(partages, zone) {
    vider(zone);
    if (partages.length === 0) {
      const p = document.createElement('p');
      p.className = 'vide';
      p.textContent = 'Aucun lien de partage. Utilise 🔗 sur un fichier ou un dossier.';
      zone.appendChild(p);
      return;
    }
    const table = document.createElement('table');
    table.className = 'tableau-fichiers';
    const tbody = document.createElement('tbody');
    partages.forEach(function (p) {
      const tr = document.createElement('tr');
      const tdNom = document.createElement('td');
      tdNom.appendChild(document.createTextNode((p.estDossier ? '📁 ' : '') + p.nom));
      if (p.modifiable) {
        tdNom.appendChild(document.createTextNode(' '));
        tdNom.appendChild(badgeModifiable());
      }
      const tdExpire = document.createElement('td');
      tdExpire.textContent = p.expire ? 'expiré' : (p.expireLe ? formaterDate(p.expireLe) : "n'expire jamais");
      const tdAction = document.createElement('td');
      tdAction.style.textAlign = 'right';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-icone danger';
      btn.textContent = p.expire ? 'Supprimer' : 'Révoquer';
      btn.addEventListener('click', async function () {
        try {
          await api('/api/shares/' + p.id, { method: 'DELETE' });
          window.GC_toast(p.expire ? 'Supprimé.' : 'Révoqué.', 'succes');
          chargerPartages();
        } catch (err) {
          window.GC_toast(err.message, 'erreur');
        }
      });
      tdAction.appendChild(btn);
      tr.appendChild(tdNom);
      tr.appendChild(tdExpire);
      tr.appendChild(tdAction);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    zone.appendChild(table);
  }

  function rendreListeCorbeille(fichiers) {
    const zone = $('liste-corbeille');
    vider(zone);
    $('btn-vider-corbeille').disabled = fichiers.length === 0;
    if (fichiers.length === 0) {
      const p = document.createElement('div');
      p.className = 'vide';
      const grand = document.createElement('div');
      grand.className = 'grand';
      grand.textContent = '🗑';
      const texte = document.createElement('p');
      texte.textContent = 'La corbeille est vide.';
      p.appendChild(grand);
      p.appendChild(texte);
      zone.appendChild(p);
      return;
    }
    const table = document.createElement('table');
    table.className = 'tableau-fichiers';
    const tbody = document.createElement('tbody');
    fichiers.forEach(function (f) {
      const tr = document.createElement('tr');
      const tdNom = document.createElement('td');
      tdNom.textContent = iconePour(f) + ' ' + f.nom;
      const tdDate = document.createElement('td');
      tdDate.textContent = 'supprimé le ' + formaterDate(f.supprimeLe);
      const tdAction = document.createElement('td');
      tdAction.style.textAlign = 'right';
      const groupe = document.createElement('div');
      groupe.className = 'actions-ligne';

      const btnRestaurer = document.createElement('button');
      btnRestaurer.type = 'button';
      btnRestaurer.className = 'btn btn-bleu btn-petit';
      btnRestaurer.textContent = 'Restaurer';
      btnRestaurer.addEventListener('click', async function () {
        operationIndeterminee('Restauration…');
        try {
          await api('/api/files/' + f.id + '/restore', { method: 'POST' });
          window.GC_toast('Restauré.', 'succes');
          chargerCorbeille();
          chargerQuota();
        } catch (err) {
          window.GC_toast(err.message, 'erreur');
        } finally {
          operationTerminee();
          if (zoneDepot) zoneDepot.textContent = texteZoneDepot();
        }
      });

      const btnDefinitif = document.createElement('button');
      btnDefinitif.type = 'button';
      btnDefinitif.className = 'btn btn-danger btn-petit';
      btnDefinitif.textContent = 'Supprimer définitivement';
      btnDefinitif.addEventListener('click', function () {
        demanderConfirmation(
          'Supprimer définitivement ?',
          '« ' + f.nom + ' » sera effacé pour de bon. Cette action est irréversible.',
          'Supprimer pour de bon',
          async function () {
            operationIndeterminee('Suppression définitive…');
            try {
              await api('/api/files/' + f.id + '?definitif=1', { method: 'DELETE' });
              window.GC_toast('Supprimé définitivement.', 'succes');
              chargerCorbeille();
              chargerQuota();
            } catch (err) {
              window.GC_toast(err.message, 'erreur');
            } finally {
              operationTerminee();
              if (zoneDepot) zoneDepot.textContent = texteZoneDepot();
            }
          }
        );
      });

      groupe.appendChild(btnRestaurer);
      groupe.appendChild(btnDefinitif);
      tdAction.appendChild(groupe);
      tr.appendChild(tdNom);
      tr.appendChild(tdDate);
      tr.appendChild(tdAction);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    zone.appendChild(table);
  }

  $('btn-vider-corbeille').addEventListener('click', function () {
    if (!estAdmin()) return;
    demanderConfirmation(
      'Vider la corbeille ?',
      'Tous les éléments de la corbeille seront effacés définitivement. Action irréversible.',
      'Tout supprimer',
      async function () {
        operationIndeterminee('Suppression de la corbeille…');
        try {
          const r = await api('/api/trash/vider', { method: 'POST' });
          window.GC_toast((r.supprimes || 0) + ' élément(s) supprimé(s) définitivement.', 'succes');
          chargerCorbeille();
          chargerQuota();
        } catch (err) {
          window.GC_toast(err.message, 'erreur');
        } finally {
          operationTerminee();
          if (zoneDepot) zoneDepot.textContent = texteZoneDepot();
        }
      }
    );
  });

  // ═════════ Paramètres : profil ═════════

  async function chargerParametres() {
    rafraichirControlesApparence();
    try {
      const me = await api('/api/auth/me');
      etat.moi = me;
      appliquerRole(me.role || 'admin');
      $('param-email').value = me.identifiant || me.email || '';
      const quota = etat.quota || await api('/api/quota');
      etat.quota = quota;
      const ul = $('meta-compte');
      vider(ul);
      [
        ['Rôle', me.role === 'lecteur' ? 'Lecteur (lecture seule)' : 'Administrateur'],
        ['Compte créé le', formaterDate(me.createdAt)],
        ['Identifiant', me.identifiant || me.email || '—'],
        ['Espace utilisé', formaterTaille(quota.utiliseOctets) + ' / ' + formaterTaille(quota.quotaOctets) + ' (' + quota.pourcentage + ' %)'],
        ['Reste sur le disque', quota.disque ? formaterTaille(quota.restantOctets) + ' (' + quota.disque.racine + ')' : 'disque indisponible']
      ].forEach(function (paire) {
        const li = document.createElement('li');
        const fort = document.createElement('strong');
        fort.textContent = paire[0] + ' : ';
        li.appendChild(fort);
        li.appendChild(document.createTextNode(paire[1]));
        ul.appendChild(li);
      });
    } catch (err) {
      if (err.message !== 'SESSION_EXPIREE') window.GC_toast(err.message, 'erreur');
    }
  }

  $('btn-maj-email').addEventListener('click', async function () {
    const identifiant = $('param-email').value.trim();
    if (!identifiant) return;
    try {
      const r = await api('/api/auth/me', { method: 'PATCH', body: { identifiant: identifiant } });
      window.GC_toast('Identifiant mis à jour.', 'succes');
      $('email-user').textContent = r.identifiant;
      chargerParametres();
    } catch (err) {
      window.GC_toast(err.message, 'erreur');
    }
  });

  $('btn-maj-pass').addEventListener('click', async function () {
    const actuel = $('param-pass-actuel').value;
    const nouveau = $('param-pass-nouveau').value;
    if (!actuel || !nouveau) {
      window.GC_toast('Renseigne le mot de passe actuel et le nouveau.', 'erreur');
      return;
    }
    try {
      await api('/api/auth/password', { method: 'POST', body: { actuel: actuel, nouveau: nouveau } });
      $('param-pass-actuel').value = '';
      $('param-pass-nouveau').value = '';
      window.GC_toast('Mot de passe changé.', 'succes');
    } catch (err) {
      window.GC_toast(err.message, 'erreur');
    }
  });

  // ═════════ Paramètres : apparence ═════════

  function rafraichirControlesApparence() {
    const o = window.GC_apparence.lire();
    $('param-mode').value = o.mode;
    $('param-accent').value = o.accent;
    $('param-accent-hex').value = o.accent;
    $('param-fond').value = o.fond;
    $('param-radius').value = o.radius;
    $('param-radius-val').textContent = o.radius;
    construireNuancier();
    majApercuApparence();
  }

  let minuteurApparence;

  /** Sauvegarde le design sur le compte (persiste entre navigateurs/appareils). */
  function sauvegarderApparence() {
    clearTimeout(minuteurApparence);
    minuteurApparence = setTimeout(function () {
      const o = window.GC_apparence.lire();
      api('/api/preferences/apparence', { method: 'PUT', body: o })
        .catch(function () { /* hors ligne : le localStorage reste la copie locale */ });
    }, 400);
  }

  function appliquerApparence(modif) {
    window.GC_apparence.appliquer(modif);
    rafraichirControlesApparence();
    sauvegarderApparence();
    if (etat.editeur) {
      try {
        etat.editeur.updateOptions({ theme: document.documentElement.getAttribute('data-theme') === 'sombre' ? 'vs-dark' : 'vs-light' });
      } catch { /* éditeur fermé */ }
    }
  }

  function construireNuancier() {
    const zone = $('nuancier');
    vider(zone);
    const accent = window.GC_apparence.lire().accent.toLowerCase();
    window.GC_apparence.presets.forEach(function (c) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pastille-couleur' + (c.toLowerCase() === accent ? ' actif' : '');
      b.style.background = c;
      b.title = c;
      b.setAttribute('aria-label', 'Couleur ' + c);
      b.addEventListener('click', function () { appliquerApparence({ accent: c }); });
      zone.appendChild(b);
    });
  }

  function majApercuApparence() {
    const o = window.GC_apparence.lire();
    const zone = $('apercu-apparence');
    if (!zone) return;
    const pastille = zone.querySelector('.pastille');
    if (pastille) pastille.style.background = o.accent;
    const lien = zone.querySelector('.lien-demo');
    if (lien) lien.style.color = o.accent;
  }

  $('param-mode').addEventListener('change', function (e) { appliquerApparence({ mode: e.target.value }); });
  $('param-fond').addEventListener('change', function (e) { appliquerApparence({ fond: e.target.value }); });
  $('param-radius').addEventListener('input', function (e) {
    $('param-radius-val').textContent = e.target.value;
    appliquerApparence({ radius: Number(e.target.value) });
  });
  $('param-accent').addEventListener('input', function (e) { appliquerApparence({ accent: e.target.value }); });
  $('param-accent-hex').addEventListener('change', function (e) {
    let v = e.target.value.trim();
    if (v && v[0] !== '#') v = '#' + v;
    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) appliquerApparence({ accent: v });
    else { e.target.value = window.GC_apparence.lire().accent; window.GC_toast('Couleur invalide (ex. #0000f2).', 'erreur'); }
  });
  $('btn-reset-apparence').addEventListener('click', function () {
    window.GC_apparence.reinitialiser();
    rafraichirControlesApparence();
    sauvegarderApparence();
    window.GC_toast('Design réinitialisé.', 'succes');
  });

  // ═════════ Déconnexion ═════════

  async function deconnecter() {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* on redirige quand même */ }
    window.location.href = 'login.html';
  }
  $('btn-deconnexion').addEventListener('click', deconnecter);
  // La déconnexion mobile est un onglet de la barre de navigation : son clic
  // est géré par l'écouteur global des boutons .sidebar-nav (data-vue="deconnexion").

  // ═════════ Démarrage ═════════

  /** Prévient s'il reste des envois interrompus (reprise possible). */
  async function signalerEnvoisInterrompus() {
    try {
      const r = await api('/api/uploads');
      const envois = (r && r.envois) || [];
      if (!envois.length) return;
      const e = envois[0];
      const pct = e.total ? Math.round((e.recu / e.total) * 100) : 0;
      window.GC_toast(
        'Envoi interrompu : « ' + e.nom + ' » à ' + pct + ' %. Renvoie le même fichier pour reprendre.',
        'erreur'
      );
    } catch { /* silencieux */ }
  }

  (async function demarrer() {
    try {
      const sante = await fetch(API + '/api/health', { credentials: credentials() })
        .then(function (r) { return r.json(); });
      if (sante && Object.prototype.hasOwnProperty.call(sante, 'maxFichierOctets')) {
        // JSON ne sait pas représenter Infinity : null signifie « aucune limite ».
        MAX_OCTETS = sante.maxFichierOctets == null ? Infinity : sante.maxFichierOctets;
      }
    } catch { /* valeur par défaut */ }
    if (zoneDepot) zoneDepot.textContent = texteZoneDepot();
    try {
      const me = await api('/api/auth/me');
      etat.moi = me;
      appliquerRole(me.role || 'admin');
      $('email-user').textContent = me.identifiant || me.email || '';
      if (me.apparence) {
        window.GC_apparence.appliquer(me.apparence);
        rafraichirControlesApparence();
      } else {
        let local = null;
        try { local = localStorage.getItem('gc-apparence') || localStorage.getItem('gc-theme'); } catch { /* mode privé */ }
        if (local) sauvegarderApparence();
      }
    } catch { /* redirection login déjà lancée */ }
    rendreFilAriane();
    activerVue('fichiers');
    signalerEnvoisInterrompus();
  })();
})();
