// ═══════════════════════════════════════════════════════════════
// GiveCloud — logique API (serveur auto-hébergé)
// ═══════════════════════════════════════════════════════════════
// Cible : server.js (Node.js) qui appelle gererRequete(request, config).
// AUCUN service externe : les métadonnées sont dans un fichier SQLite
// local (lib/sqlite.js) et les fichiers sont écrits DIRECTEMENT sur le
// disque dur du serveur (lib/disque.js).
//
// Routes gérées :
//   GET    /api/health              → vérification de vie (+ état du disque)
//   POST   /api/auth/login          → connexion (cookie HttpOnly)
//   POST   /api/auth/logout         → déconnexion
//   GET    /api/auth/me             → profil courant
//   PATCH  /api/auth/me             → changer l'identifiant
//   POST   /api/auth/password       → changer le mot de passe
//   GET    /api/quota               → jauge de stockage (espace réel du disque)
//   GET    /api/files?chemin=/…     → liste des fichiers du dossier courant
//   POST   /api/files/upload        → ouverture d'un envoi (jeton + clé)
//   PUT    /api/upload/:token       → réception des octets (écrits sur le disque)
//   POST   /api/files/finalize      → clôture d'un envoi
//   PATCH  /api/files/:id           → renommer / déplacer
//   DELETE /api/files/:id           → corbeille (supprimeLe = maintenant)
//   DELETE /api/files/:id?definitif=1 → suppression définitive (déjà en corbeille)
//   GET    /api/files/:id/download  → téléchargement (flux depuis le disque)
//   GET    /api/files/:id/preview   → aperçu (flux, inline)
//   GET    /api/files/:id/content   → contenu inline (visionneuse universelle)
//   PUT    /api/files/:id/content   → enregistrer le texte (éditeur de code)
//   PUT    /api/files/:id/document  → remplacer un document binaire (PDF/Office)
//   POST   /api/folders             → créer un dossier
//   GET    /api/trash               → corbeille
//   POST   /api/trash/vider         → vider la corbeille
//   POST   /api/files/:id/restore   → restaurer de la corbeille
//   POST   /api/shares              → créer un lien de partage (heures ou "jamais")
//   GET    /api/shares              → mes partages
//   DELETE /api/shares/:id          → révoquer un partage
//   GET    /api/s/:token            → téléchargement public ou dossier partagé (avec expiration)
//   GET    /api/s/:token/file/:id   → téléchargement d'un fichier du dossier partagé
//   GET    /api/s/:token/edit/:id   → page d'édition publique (partage modifiable)
//   GET/PUT /api/s/:token/file/:id/content → lire/remplacer un fichier partagé modifiable
//   PUT    /api/s/:token/upload     → envoyer un fichier dans un dossier partagé modifiable
// ═══════════════════════════════════════════════════════════════

// ───────────────────────── Dépendances ─────────────────────────

import * as db from './sqlite.js';
import * as stockage from './disque.js';
import * as transcodage from './transcodage.js';
import { Readable } from 'node:stream';
import path from 'node:path';

// ───────────────────────── Constantes ─────────────────────────

// Taille maximale d'un fichier : aucune limite par défaut (infini).
// Le serveur écrit le flux directement sur le disque : pas de limite de
// corps comme sur Vercel.
const MAX_FILE_BYTES_DEFAUT = Infinity;

/** Taille maximale d'un fichier pour cet environnement (octets). */
function maxFichierOctets(env) {
  const mo = Number(env && env.MAX_FICHIER_MO);
  return Number.isFinite(mo) && mo > 0 ? mo * 1024 * 1024 : MAX_FILE_BYTES_DEFAUT;
}

/** Vrai si l'erreur d'écriture vient d'une coupure réseau côté client. */
function estDeconnexionClient(err) {
  if (!err) return false;
  const code = err.code || '';
  const nom = err.name || '';
  const message = String(err.message || '');
  return code === 'ECONNRESET'
    || code === 'ECONNABORTED'
    || code === 'EPIPE'
    || nom === 'AbortError'
    || /^(aborted|premature close)$/i.test(message)
    || /ECONNRESET|aborted|premature close/i.test(message);
}

// PBKDF2 : 600 000 itérations (recommandation OWASP 2023+ pour PBKDF2-SHA256).
// Les anciens hachages (210 000) restent vérifiables et sont rehachés au login.
const PBKDF2_ITERATIONS = 600_000;
const SALT_BYTES = 16;   // sel unique par utilisateur
const HASH_BITS = 256;   // sortie de 32 octets

// Durée de vie du cookie de session (7 jours).
const SESSION_DAYS = 7;
const SESSION_COOKIE = 'gc_session';

// Corbeille : purge physique après 30 jours.
const TRASH_DAYS = 30;

// Quota de stockage du compte unique : 0 = toute la capacité du disque
// (c'est le comportement par défaut : le disque EST la limite).
// (Surchargeable via QUOTA_MO : le compte ne pourra pas dépasser ce quota.)
const QUOTA_MO_DEFAUT = 0;

// Limite d'écriture depuis l'éditeur de code : identique à l'upload.
const MAX_TEXTE_BYTES = 3 * 1024 * 1024;

// Partage : durée maximale autorisée (30 jours). 0 / null / "jamais" = sans expiration.
const SHARE_MAX_HEURES = 24 * 30;

// Rate limiting login/register : 5 tentatives par tranche de 10 minutes et par IP.
const RATE_FENETRE_MS = 10 * 60 * 1000;
const RATE_MAX_TENTATIVES = 5;

// Taille maximale d'un corps JSON de l'API (10 Ko).
const MAX_JSON_BYTES = 10_000;

// Extensions interdites à l'upload : uniquement les exécutables natifs et les
// conteneurs dangereux au double-clic. Les fichiers de code (.js, .py, .html…)
// sont AUTORISÉS : ils ne sont jamais servis ni exécutés comme contenu actif
// (téléchargement = attachment, aperçu = Content-Type + CSP sandbox), donc
// ils peuvent être ouverts et édités en toute sécurité dans l'éditeur Monaco.
const EXT_INTERDITES = new Set([
  '.exe', '.com', '.pif', '.bat', '.cmd', '.scr', '.msi', '.dll', '.hta', '.lnk',
  '.run', '.bin', '.app', '.deb', '.rpm', '.dmg', '.cpl', '.gadget', '.inf', '.reg',
  '.scf', '.vb', '.vxd', '.wsc',
  '.ps1', '.psm1', '.vbs', '.vbe', '.wsf', '.wsh', '.jar', '.jse', '.ws', '.desktop'
]);

// Marqueur interne : un record Files dont "type" vaut ceci est un DOSSIER virtuel.
const TYPE_DOSSIER = 'application/x-givecloud-dossier';

// Extensions reconnues comme média même quand le navigateur envoie un MIME
// générique (application/octet-stream), fréquent pour .mkv et .avi.
const EXT_MEDIA = new Set([
  'mp4', 'm4v', 'mkv', 'webm', 'mov', 'avi', 'wmv', 'flv', 'f4v', 'mpg', 'mpeg',
  'mpe', 'm2v', 'ts', 'mts', 'm2ts', '3gp', '3g2', 'ogv', 'vob', 'rm', 'rmvb',
  'asf', 'divx', 'mxf', 'ogm',
  'mp3', 'wav', 'wave', 'flac', 'aac', 'm4a', 'm4b', 'oga', 'ogg', 'opus', 'wma',
  'aiff', 'aif', 'aifc', 'alac', 'ape', 'wv', 'mpc', 'mka', 'ac3', 'eac3', 'dts',
  'amr', 'au', 'mid', 'midi', 'ra', 'caf', '3ga'
]);

// ───────────────────────── Crypto ─────────────────────────

/** Génère `n` octets aléatoires crypto sûrs, encodés base64. */
function randomB64(n) {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return bytesToB64(bytes);
}

/** Génère un token hex aléatoire (pour les liens de partage). */
function randomHex(nOctets) {
  const bytes = new Uint8Array(nOctets);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** ArrayBuffer/Uint8Array → base64 (par blocs, compatible gros volumes). */
function bytesToB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

/** base64 → Uint8Array. */
function b64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Hachage de mot de passe : PBKDF2-SHA256 via WebCrypto (jamais de lib externe). */
async function hashPassword(motDePasse, selB64, iterations) {
  const enc = new TextEncoder();
  const matiere = await crypto.subtle.importKey(
    'raw', enc.encode(motDePasse), 'PBKDF2', false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: b64ToBytes(selB64), iterations },
    matiere,
    HASH_BITS
  );
  return bytesToB64(new Uint8Array(bits));
}

/** Comparaison de chaînes à temps constant (anti-timing-attack sur les hashs). */
function egalTempsConstant(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** b64url d'un tableau d'octets. */
function b64url(bytes) {
  return bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Signe un JWT HS256 avec WebCrypto. */
async function signerJwt(payload, secret) {
  const enc = new TextEncoder();
  const entete = b64url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const corps = b64url(enc.encode(JSON.stringify(payload)));
  const donnees = `${entete}.${corps}`;
  const cle = await crypto.subtle.importKey(
    'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cle, enc.encode(donnees));
  return `${donnees}.${b64url(new Uint8Array(sig))}`;
}

/** Reconstruit le padding base64 manquant (b64url n'en a pas). */
function completerPadding(b64urlSansPad) {
  const reste = b64urlSansPad.length % 4;
  return reste === 0 ? b64urlSansPad : b64urlSansPad + '='.repeat(4 - reste);
}

/** Vérifie un JWT HS256. Renvoie le payload ou null si invalide/expiré. */
async function verifierJwt(jwt, secret) {
  try {
    if (typeof jwt !== 'string' || jwt.length < 20 || jwt.length > 4096) return null;
    if (typeof secret !== 'string' || secret.length < 16) return null;
    const parts = jwt.split('.');
    if (parts.length !== 3) return null;
    const [entete, corps, sig] = parts;
    // Refus strict de tout ce qui ne ressemble pas à du base64url.
    if (!/^[A-Za-z0-9_-]+$/.test(entete) || !/^[A-Za-z0-9_-]+$/.test(corps)
      || !/^[A-Za-z0-9_-]+$/.test(sig)) return null;
    const decodeSeg = (s) => new TextDecoder().decode(
      b64ToBytes(completerPadding(s.replace(/-/g, '+').replace(/_/g, '/')))
    );
    const header = JSON.parse(decodeSeg(entete));
    if (!header || header.alg !== 'HS256') return null;
    if (header.typ !== undefined && header.typ !== 'JWT') return null;
    if (header.crit !== undefined) return null;
    const enc = new TextEncoder();
    const cle = await crypto.subtle.importKey(
      'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']
    );
    const sigNorm = completerPadding(sig.replace(/-/g, '+').replace(/_/g, '/'));
    const sigBytes = b64ToBytes(sigNorm);
    const ok = await crypto.subtle.verify(
      'HMAC', cle, sigBytes, enc.encode(`${entete}.${corps}`)
    );
    if (!ok) return null;
    const payload = JSON.parse(decodeSeg(corps));
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    const maintenant = Date.now() / 1000;
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) return null;
    if (payload.exp <= maintenant) return null;
    if (payload.exp > maintenant + SESSION_DAYS * 86400 + 300) return null;
    if (typeof payload.nbf === 'number' && payload.nbf > maintenant + 60) return null;
    if (typeof payload.sub !== 'string' || !/^rec[\w]{14,}$/.test(payload.sub)) return null;
    if (typeof payload.sid !== 'string' || !/^[a-f0-9]{32}$/.test(payload.sid)) return null;
    return payload;
  } catch {
    return null;
  }
}

// ───────────────────────── HTTP / sécurité ─────────────────────────

/** En-têtes de sécurité appliqués à TOUTES les réponses de l'API. */
function enTetesSecurite() {
  const h = new Headers();
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'no-referrer');
  h.set('X-Frame-Options', 'DENY');
  h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  h.set('Permissions-Policy', 'accelerometer=(), autoplay=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), serial=(), usb=(), xr-spatial-tracking=()');
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  h.set('X-Permitted-Cross-Domain-Policies', 'none');
  // CSP stricte pour l'API : aucune ressource, aucun frame.
  h.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  return h;
}

/** Origine autorisée explicitement par ALLOWED_ORIGIN (CORS cross-origin). */
function origineAutorisee(request, env) {
  const origine = request.headers.get('Origin');
  return Boolean(origine && env && env.ALLOWED_ORIGIN && origine === env.ALLOWED_ORIGIN);
}

/** Applique le CORS (uniquement si l'origine correspond à ALLOWED_ORIGIN). */
function appliquerCors(request, env, headers) {
  const origine = request.headers.get('Origin');
  if (origine) headers.set('Vary', 'Origin');
  if (origineAutorisee(request, env)) {
    headers.set('Access-Control-Allow-Origin', origine);
    headers.set('Access-Control-Allow-Credentials', 'true');
  }
  return headers;
}

/**
 * Protection CSRF / same-origin : toute requête modificatrice (POST, PUT,
 * PATCH, DELETE) doit venir de la même origine (ou de ALLOWED_ORIGIN).
 * Les navigateurs envoient Origin et/ou Sec-Fetch-Site ; leur absence
 * (outils en ligne de commande, tests) laisse passer, le cookie SameSite=Strict
 * restant la barrière principale.
 */
function verifierMemeOrigine(request, env) {
  const sf = request.headers.get('Sec-Fetch-Site');
  if (sf !== null) {
    const v = sf.trim().toLowerCase();
    if (v !== 'same-origin' && v !== 'none') return false;
  }
  let attendue = '';
  try { attendue = new URL(request.url).origin; } catch { attendue = ''; }
  const origine = request.headers.get('Origin');
  if (origine !== null) {
    if (origine === 'null' || origine === '') return false;
    if (!origineAutorisee(request, env) && origine !== attendue) return false;
  } else {
    const referer = request.headers.get('Referer');
    if (referer) {
      let refOrigine;
      try { refOrigine = new URL(referer).origin; } catch { return false; }
      if (!origineAutorisee(request, env) && refOrigine !== attendue) return false;
    }
  }
  return true;
}

/** Réponse JSON standard (sécurité + CORS inclus). */
function json(request, env, data, status = 200) {
  const headers = enTetesSecurite();
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  appliquerCors(request, env, headers);
  return new Response(JSON.stringify(data), { status, headers });
}

/** Lit un JSON de requête avec un plafond strict (10 Ko), en streaming. */
async function lireJson(request) {
  const ct = String(request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (ct !== 'application/json') throw new Error('TYPE_INVALIDE');
  const len = Number(request.headers.get('Content-Length') || 0);
  if (Number.isFinite(len) && len > MAX_JSON_BYTES) throw new Error('PAYLOAD_TROP_GROS');
  let texte = '';
  if (request.body) {
    const reader = request.body.getReader();
    const decodeur = new TextDecoder('utf-8', { fatal: true });
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_JSON_BYTES) {
          await reader.cancel().catch(() => {});
          throw new Error('PAYLOAD_TROP_GROS');
        }
        texte += decodeur.decode(value, { stream: true });
      }
      texte += decodeur.decode();
    } catch (err) {
      if (err && err.message === 'PAYLOAD_TROP_GROS') throw err;
      throw new Error('JSON_INVALIDE');
    } finally {
      try { reader.releaseLock(); } catch { /* déjà libéré */ }
    }
  }
  if (texte.length > MAX_JSON_BYTES) throw new Error('PAYLOAD_TROP_GROS');
  let objet;
  try { objet = JSON.parse(texte); } catch { throw new Error('JSON_INVALIDE'); }
  if (!objet || typeof objet !== 'object' || Array.isArray(objet)) {
    throw new Error('JSON_INVALIDE');
  }
  return objet;
}

/** Parse l'en-tête Cookie (défensif : taille, nombre et décodage bornés). */
function parseCookies(header) {
  const out = Object.create(null);
  if (!header || typeof header !== 'string' || header.length > 8192) return out;
  let n = 0;
  for (const paire of header.split(';')) {
    if (++n > 32) break;
    const i = paire.indexOf('=');
    if (i <= 0) continue;
    const cle = paire.slice(0, i).trim();
    if (!cle || cle.length > 64) continue;
    const brut = paire.slice(i + 1).trim();
    try { out[cle] = decodeURIComponent(brut); } catch { out[cle] = brut; }
  }
  return out;
}

/**
 * Vrai si la connexion est chiffrée (HTTPS). Le cookie de session ne
 * porte le drapeau "Secure" que si c'est le cas : en HTTP local (accès
 * direct sur le réseau domestique) un cookie "Secure" serait refusé par
 * le navigateur et la connexion serait impossible.
 */
function estSecur(request, env) {
  const reglage = String((env && env.SESSION_COOKIE_SECURE) || '').toLowerCase();
  if (reglage === '1' || reglage === 'true' || reglage === 'oui') return true;
  if (reglage === '0' || reglage === 'false' || reglage === 'non') return false;
  // "auto" (défaut) : on suit le protocole réellement utilisé.
  if (request && request.url && request.url.startsWith('https:')) return true;
  const proto = request && request.headers && request.headers.get('x-forwarded-proto');
  return String(proto || '').toLowerCase() === 'https';
}

/** Construit l'attribut Set-Cookie de session (HttpOnly + Secure + SameSite=Strict). */
function cookieSession(valeur, request, env) {
  // Le jeton n'est JAMAIS accessible en JS : HttpOnly. Secure: HTTPS forcé.
  // SameSite=Strict: aucune requête cross-site ne l'envoie (anti-CSRF).
  const secure = estSecur(request, env) ? '; Secure' : '';
  return `${SESSION_COOKIE}=${valeur}; HttpOnly${secure}; SameSite=Strict; Path=/; Max-Age=${SESSION_DAYS * 86400}`;
}

/** Cookie effacé (déconnexion). */
function cookieSessionVide(request, env) {
  const secure = estSecur(request, env) ? '; Secure' : '';
  return `${SESSION_COOKIE}=; HttpOnly${secure}; SameSite=Strict; Path=/; Max-Age=0`;
}

// ───────────────────────── Rate limiting (en mémoire) ─────────────────────────
// Limite connue : les compteurs vivent dans l'isolate (remis à zéro au cold start).
// Suffisant pour décourager le brute-force basique ; en production : KV/Durable Objects.

const rateLimitCompteurs = new Map();

/** Vérifie et consomme une tentative. Renvoie false si la limite est atteinte. */
function rateLimit(ip, cle) {
  const maintenant = Date.now();
  const cleMap = `${ip}|${cle}`;
  let bucket = rateLimitCompteurs.get(cleMap);
  if (!bucket || maintenant - bucket.debut > RATE_FENETRE_MS) {
    bucket = { debut: maintenant, tentatives: 0 };
    rateLimitCompteurs.set(cleMap, bucket);
  }
  bucket.tentatives += 1;
  // Nettoyage grossier pour éviter une fuite mémoire infinie.
  if (rateLimitCompteurs.size > 10_000) {
    for (const [k, b] of rateLimitCompteurs) {
      if (maintenant - b.debut > RATE_FENETRE_MS) rateLimitCompteurs.delete(k);
    }
  }
  return bucket.tentatives <= RATE_MAX_TENTATIVES;
}

/** Remet à zéro les compteurs d'une clé (après une connexion réussie). */
function reinitialiserRateLimit(ip, cle) {
  rateLimitCompteurs.delete(`${ip}|${cle}`);
}

// ───────────────────────── Erreurs de stockage ─────────────────────────

/** Traduit une erreur du dépôt (D1/stockage) en code HTTP cohérent pour le client. */
function statutDepuisErreur(erreur) {
  if (erreur === 429) return 429;
  if (erreur === 404) return 404;
  if (erreur === 403) return 403;
  if (erreur === 422) return 507; // capacité / contrainte (base pleine, doublon)
  return 502;
}

// ───────────────────────── Validation des fichiers ─────────────────────────

/** Assainit un nom de fichier : supprime chemins, caractères de contrôle, longueur. */
function assainirNom(nom) {
  let n = String(nom || 'fichier')
    .replace(/[\\/]+/g, '_')            // pas de séparateurs de chemin
    .replace(/[\x00-\x1f\x7f]/g, '')    // caractères de contrôle
    .replace(/^\.+/, '')                // pas de fichier caché type ".."
    .trim()
    .slice(0, 200);                     // longueur max
  if (!n) n = 'fichier';
  return n;
}

/** Extension d'un nom de fichier, en minuscules, avec le point (ex. ".png"). */
function extensionDe(nom) {
  const i = nom.lastIndexOf('.');
  return i > 0 ? nom.slice(i).toLowerCase() : '';
}

/** Vrai si l'extension est interdite (exécutable / contenu actif). */
function extensionInterdite(nom) {
  return EXT_INTERDITES.has(extensionDe(nom));
}

// Présentations PowerPoint : aperçu en lecture seule uniquement.
const EXT_PRESENTATION = new Set(['.pptx', '.pptm', '.ppt', '.odp', '.ppsx', '.ppsm', '.pps']);
function estPresentationPowerPoint(nom, type) {
  if (EXT_PRESENTATION.has(extensionDe(String(nom || '')))) return true;
  const t = String(type || '').toLowerCase();
  return /presentationml|mspowerpoint|ms-powerpoint|opendocument\.presentation/.test(t);
}

/** Vrai si le fichier est un média lisible par le lecteur (vidéo/audio). */
function estMedia(fichier) {
  const t = String(fichier.fields.type || '').toLowerCase();
  if (t.startsWith('video/') || t.startsWith('audio/')) return true;
  return EXT_MEDIA.has(extensionDe(fichier.fields.nom || '').slice(1));
}

// Types MIME déduits de l'extension quand le navigateur n'en fournit pas.
// Indispensable pour que la lecture native (vidéo/audio) fonctionne.
const MIME_PAR_EXT = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm',
  '.mov': 'video/quicktime', '.avi': 'video/x-msvideo', '.wmv': 'video/x-ms-wmv',
  '.flv': 'video/x-flv', '.f4v': 'video/mp4', '.mpg': 'video/mpeg', '.mpeg': 'video/mpeg',
  '.m2v': 'video/mpeg', '.ts': 'video/mp2t', '.mts': 'video/mp2t', '.m2ts': 'video/mp2t',
  '.3gp': 'video/3gpp', '.3g2': 'video/3gpp2', '.ogv': 'video/ogg', '.vob': 'video/dvd',
  '.mxf': 'application/mxf', '.asf': 'video/x-ms-asf', '.divx': 'video/x-msvideo',
  '.rm': 'application/vnd.rn-realmedia', '.ogm': 'video/ogg',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.wave': 'audio/wav', '.flac': 'audio/flac',
  '.aac': 'audio/aac', '.m4a': 'audio/mp4', '.m4b': 'audio/mp4', '.oga': 'audio/ogg',
  '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wma': 'audio/x-ms-wma', '.aiff': 'audio/aiff',
  '.aif': 'audio/aiff', '.alac': 'audio/mp4', '.ape': 'audio/x-ape', '.wv': 'audio/x-wavpack',
  '.mpc': 'audio/x-musepack', '.mka': 'audio/x-matroska', '.ac3': 'audio/ac3',
  '.eac3': 'audio/eac3', '.dts': 'audio/vnd.dts', '.amr': 'audio/amr', '.au': 'audio/basic',
  '.mid': 'audio/midi', '.midi': 'audio/midi', '.ra': 'audio/x-realaudio', '.caf': 'audio/x-caf',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.tiff': 'image/tiff',
  '.tif': 'image/tiff', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.docm': 'application/vnd.ms-word.document.macroenabled.12',
  '.doc': 'application/msword',
  '.odt': 'application/vnd.oasis.opendocument.text',
  '.rtf': 'application/rtf',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.pptm': 'application/vnd.ms-powerpoint.presentation.macroenabled.12',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.odp': 'application/vnd.oasis.opendocument.presentation',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xlsm': 'application/vnd.ms-excel.sheet.macroenabled.12',
  '.xls': 'application/vnd.ms-excel',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
  '.csv': 'text/csv',
  '.gdoc': 'application/vnd.google-apps.document',
  '.gsheet': 'application/vnd.google-apps.spreadsheet',
  '.gslides': 'application/vnd.google-apps.presentation'
};

/**
 * Type MIME sûr : l'extension connue est PRIORITAIRE (le type fourni par le
 * client n'est jamais cru sur parole). Pour une extension inconnue, le type
 * fourni est accepté seulement s'il est syntaxiquement valide, sinon binaire.
 */
function mimeDepuisNom(nom, fourni) {
  const parExt = MIME_PAR_EXT[extensionDe(nom)];
  if (parExt) return parExt;
  const t = String(fourni || '').trim().toLowerCase();
  if (/^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/.test(t)) return t;
  return 'application/octet-stream';
}

/** Politique de mot de passe : 8 caractères minimum (accepte zerty95@#). */
function motDePasseValide(mdp) {
  if (typeof mdp !== 'string') return false;
  if (mdp.length < 8 || mdp.length > 200) return false;
  if (!mdp.trim()) return false;
  if (/[\x00-\x1f\x7f]/.test(mdp)) return false;
  return true;
}

/**
 * Normalise un chemin de dossier : "/photos/2026" → segments propres.
 * Interdit "..", le vide, et les caractères dangereux.
 */
function normaliserChemin(input) {
  if (!input) return '/';
  const parties = String(input)
    .replace(/\\/g, '/')
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s && s !== '.' && s !== '..')
    .map((s) => s.replace(/[^\p{L}\p{N}\s.\-()+]/gu, '_').slice(0, 100));
  return '/' + parties.join('/');
}

/** Nombre de Mo → texte lisible ("512 Mo", "23 Go"). */
function formaterMo(mo) {
  const n = Number(mo) || 0;
  if (n >= 1024) {
    const go = n / 1024;
    return (Number.isInteger(go) ? go : go.toFixed(1).replace('.', ',')) + ' Go';
  }
  return Math.round(n) + ' Mo';
}

/** Nombre d'octets → texte lisible ("3 Mo"). */
function formaterOctets(octets) {
  return formaterMo(Number(octets) / (1024 * 1024));
}

// ───────────────────────── Session ─────────────────────────

/** Renvoie l'identifiant de session porté par le cookie (ou null). */
async function sessionIdDepuisCookie(request, env) {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const jwt = cookies[SESSION_COOKIE];
  if (!jwt) return null;
  const payload = await verifierJwt(jwt, env.SESSION_SECRET);
  return payload && payload.sid ? payload.sid : null;
}

/** Renvoie l'utilisateur courant ou null. Re-vérifie à chaque requête. */
async function utilisateurCourant(request, env) {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const jwt = cookies[SESSION_COOKIE];
  if (!jwt) return null;
  const payload = await verifierJwt(jwt, env.SESSION_SECRET);
  if (!payload) return null;
  // La session doit exister côté serveur : une session révoquée (déconnexion,
  // changement de mot de passe) invalide immédiatement le cookie.
  if (!(await db.sessionValide(env, payload.sid, payload.sub))) return null;
  // On relit toujours l'utilisateur : un compte supprimé perd son accès immédiatement.
  const { record, erreur } = await db.lire(env, 'users', payload.sub);
  if (erreur) return null;
  let apparence = null;
  if (record.fields.apparence) {
    try { apparence = JSON.parse(record.fields.apparence); } catch { apparence = null; }
  }
  return {
    id: record.id,
    identifiant: record.fields.username || record.fields.email || '',
    email: record.fields.email || '',
    quotaMo: Number(record.fields.quotaMo) || 0,
    apparence,
    // Fail-closed : seul le rôle explicite « admin » accorde les privilèges.
    role: record.fields.role === 'admin' ? 'admin' : 'lecteur',
    createdAt: record.fields.createdAt
  };
}

/** Vrai si le compte courant peut modifier le contenu (fail-closed). */
function estAdmin(utilisateur) {
  return Boolean(utilisateur && utilisateur.role === 'admin');
}

/**
 * Espace de stockage partagé : tous les comptes travaillent sur l'espace du
 * propriétaire principal (premier admin). Les admins le gèrent (fichiers,
 * dossiers, corbeille, partages) ; les lecteurs le consultent en lecture seule.
 * L'identité réelle du compte reste utilisée pour l'authentification, le
 * profil, le mot de passe et l'apparence.
 */
async function utilisateurEspace(env, utilisateur) {
  const proprietaire = await db.idAdmin(env);
  if (!proprietaire || proprietaire === utilisateur.id) return utilisateur;
  const { record } = await db.lire(env, 'users', proprietaire);
  const quotaMo = record ? (Number(record.fields.quotaMo) || 0) : utilisateur.quotaMo;
  return { ...utilisateur, id: proprietaire, quotaMo };
}

/** Renvoie un fichier SI et seulement SI il appartient à l'utilisateur (anti-IDOR). */
async function fichierProprio(env, utilisateur, id) {
  if (!/^rec[\w]{14,}$/.test(id || '')) return null; // identifiant invalide
  const { record, erreur } = await db.lire(env, 'files', id);
  if (erreur) return null;
  if (record.fields.proprietaire !== utilisateur.id) return null; // IDOR bloqué ici
  return record;
}

/**
 * Fichier accessible en LECTURE. Un administrateur accède à tout l'espace du
 * propriétaire principal (y compris la corbeille) ; un compte « lecteur » voit
 * les fichiers actifs de cet espace, mais jamais la corbeille.
 */
async function fichierLecture(env, utilisateur, id) {
  if (!/^rec[\w]{14,}$/.test(id || '')) return null;
  const { record, erreur } = await db.lire(env, 'files', id);
  if (erreur) return null;
  if (estAdmin(utilisateur)) {
    return record.fields.proprietaire === utilisateur.id ? record : null;
  }
  if (record.fields.supprimeLe) return null;
  const proprietaire = await db.idAdmin(env);
  if (!proprietaire || record.fields.proprietaire !== proprietaire) return null;
  return record;
}

/** Chemin complet d'un élément : "/dossier/nom". */
function cheminComplet(record) {
  const base = (record.fields.chemin || '/') === '/' ? '' : record.fields.chemin;
  return `${base}/${record.fields.nom}`;
}

/**
 * Renvoie un nom libre dans un dossier (base + disque), en ajoutant
 * « (1) », « (2) »… en cas de doublon.
 */
async function nomDisponible(env, utilisateur, chemin, nom, idExclu) {
  const propre = assainirNom(nom);
  const ext = path.extname(propre);
  const base = ext ? propre.slice(0, -ext.length) : propre;
  let candidat = propre;
  for (let i = 1; i <= 9999; i++) {
    const prisDB = await db.elementExistant(env, utilisateur.id, chemin, candidat, idExclu);
    const prisDisque = await stockage.existe(
      stockage.cheminAbsoluDossier(env, chemin, candidat)
    );
    if (!prisDB && !prisDisque) return candidat;
    candidat = `${base} (${i})${ext}`;
  }
  return propre;
}

/** Forme publique d'un fichier (jamais on ne renvoie les champs internes). */
function filePublic(record) {
  const estDossier = record.fields.type === TYPE_DOSSIER;
  return {
    id: record.id,
    nom: record.fields.nom,
    chemin: record.fields.chemin || '/',
    taille: Number(record.fields.taille) || 0,
    type: record.fields.type || 'application/octet-stream',
    supprimeLe: record.fields.supprimeLe || null,
    estDossier,
    aPieceJointe: Boolean(record.fields.cleStockage),
    creeLe: record.createdTime
  };
}

/** Octets déjà utilisés par l'utilisateur (hors corbeille). */
async function calculerQuota(env, utilisateur) {
  return db.tailleUtilisee(env, utilisateur.id);
}

/**
 * Quota effectif du compte, en octets.
 *  - quotaMo > 0 : plafond fixé par l'administrateur (QUOTA_MO) ;
 *  - quotaMo = 0 : aucune limite artificiale → c'est la CAPACITÉ RÉELLE
 *    du disque de stockage qui limite (le disque est la seule limite).
 */
async function quotaOctets(env, utilisateur) {
  const fixe = Number(utilisateur.quotaMo) || 0;
  if (fixe > 0) return fixe * 1024 * 1024;
  const disque = await stockage.infosDisque(env);
  return disque ? disque.totalOctets : 0;
}

/**
 * Stockage : il n'y a qu'un seul fournisseur — le DISQUE du serveur.
 * (Cette fonction est conservée pour la lisibilité du code métier.)
 */
function cfgStockage(env) {
  return { nom: 'disque', racine: stockage.racineStockage(env) };
}

/**
 * Supprime DÉFINITIVEMENT un élément racine de la corbeille :
 * son entrée sur le disque, ses descendants (mis à la corbeille avec lui)
 * et ses partages.
 */
async function supprimerElementCorbeille(env, utilisateur, r) {
  if (r.fields.type === TYPE_DOSSIER) {
    await db.supprimerDescendants(env, utilisateur.id, cheminComplet(r), r.fields.supprimeLe);
  }
  await db.supprimerPartagesFichier(env, r.id);
  if (r.fields.cheminCorbeille) {
    await stockage.supprimerEntreeCorbeille(env, r.fields.cheminCorbeille).catch(() => {});
  }
  return db.supprimer(env, 'files', r.id);
}

/** Purge de la corbeille : supprime physiquement les fichiers de + de 30 jours. */
async function purgerCorbeille(env, utilisateur) {
  const limite = new Date(Date.now() - TRASH_DAYS * 86400_000).toISOString();
  const racines = (await db.corbeilleRacine(env, utilisateur.id))
    .filter((r) => r.fields.supprimeLe && r.fields.supprimeLe < limite);
  for (const r of racines) {
    await supprimerElementCorbeille(env, utilisateur, r);
  }
}

/** Supprime les envois abandonnés (temporaires + sessions) au démarrage. */
export async function purgerEnvoisAbandonnes(env, heures = 24) {
  const limite = new Date(Date.now() - heures * 3600 * 1000).toISOString();
  const sessions = await db.sessionsUploadExpirees(env, limite);
  for (const s of sessions) {
    await stockage.annulerEnvoi(env, s.fields.token).catch(() => {});
    await db.supprimerSessionUpload(env, s.fields.token);
  }
  return sessions.length;
}

// ───────────────────────── Handlers : authentification ─────────────────────────
/**
 * Compte unique du serveur.
 * Au premier démarrage, le compte de l'administrateur est créé à partir
 * des variables d'environnement (COMPTE_IDENTIFIANT / COMPTE_MOT_DE_PASSE).
 * Ensuite, le mot de passe se change depuis les paramètres de l'app :
 * la variable d'environnement n'est plus utilisée (le mot de passe n'est
 * jamais stocké en clair, seulement son hachage PBKDF2).
 */
export async function assurerCompteUnique(env) {
  const identifiant = String(env.COMPTE_IDENTIFIANT || 'VicHB').trim();
  const nombre = await db.nombreUtilisateurs(env);
  const existant = await db.userParIdentifiant(env, identifiant);
  if (nombre === 0) {
    const motDePasse = String(env.COMPTE_MOT_DE_PASSE || '');
    if (!motDePasseValide(motDePasse)) {
      throw new Error(
        'COMPTE_MOT_DE_PASSE_MANQUANT : première utilisation → '
        + 'renseigne COMPTE_MOT_DE_PASSE (8 caractères min) dans le fichier .env.'
      );
    }
    const sel = randomB64(SALT_BYTES);
    const hash = await hashPassword(motDePasse, sel, PBKDF2_ITERATIONS);
    const { record, erreur } = await db.creer(env, 'users', {
      username: identifiant,
      email: null,
      passwordHash: hash,
      salt: sel,
      iterations: PBKDF2_ITERATIONS,
      quotaMo: Number(env.QUOTA_MO) || QUOTA_MO_DEFAUT,
      role: 'admin'
    });
    if (erreur) throw new Error('Impossible de créer le compte unique.');
    return { cree: true, identifiant: record.fields.username };
  }
  return { cree: false, identifiant: existant ? existant.fields.username : null };
}

/**
 * IP de l'appelant : uniquement l'en-tête injecté par server.js à partir de
 * la socket (ou du proxy local de confiance). Les en-têtes fournis par le
 * client (CF-Connecting-IP, X-Forwarded-For, X-Real-IP) ne sont jamais lus ici.
 */
function ipDemandeur(request) {
  return String(request.headers.get('X-GiveCloud-Client-IP') || 'inconnu').slice(0, 100);
}

/**
 * Inscription publique désactivée. L'administrateur crée les comptes
 * secondaires via POST /api/admin/users.
 */
async function handlerRegister(request, env) {
  return json(request, env, {
    error: 'Les inscriptions sont désactivées sur ce serveur.'
  }, 403);
}

/** Création d'un compte secondaire (admin uniquement). */
async function handlerCreerUtilisateur(request, env, utilisateur) {
  if (!estAdmin(utilisateur)) {
    return json(request, env, { error: 'Action réservée à l’administrateur.' }, 403);
  }
  const corps = await lireJson(request);
  const identifiant = String(corps.identifiant || '').trim();
  const motDePasse = String(corps.motDePasse || '');
  const role = corps.role === undefined || corps.role === null || corps.role === ''
    ? 'lecteur'
    : String(corps.role);
  if (role !== 'admin' && role !== 'lecteur') {
    return json(request, env, { error: 'Rôle invalide (admin ou lecteur).' }, 400);
  }
  if (!/^[\p{L}\p{N}._-]{2,64}$/u.test(identifiant)) {
    return json(request, env, { error: 'Identifiant invalide (2 à 64 caractères).' }, 400);
  }
  if (!motDePasseValide(motDePasse)) {
    return json(request, env, { error: 'Mot de passe invalide (8 caractères min).' }, 400);
  }
  const existant = await db.userParIdentifiant(env, identifiant);
  if (existant) {
    return json(request, env, { error: 'Cet identifiant est déjà pris.' }, 409);
  }
  const sel = randomB64(SALT_BYTES);
  const hash = await hashPassword(motDePasse, sel, PBKDF2_ITERATIONS);
  const { record, erreur } = await db.creer(env, 'users', {
    username: identifiant,
    email: null,
    passwordHash: hash,
    salt: sel,
    iterations: PBKDF2_ITERATIONS,
    quotaMo: 0,
    role
  });
  if (erreur) {
    return json(request, env, { error: 'Création du compte impossible.' }, 500);
  }
  return json(request, env, {
    utilisateur: {
      id: record.id,
      identifiant: record.fields.username,
      role: record.fields.role
    }
  }, 201);
}

/** Connexion par identifiant (admin ou lecteur). */
async function handlerLogin(request, env) {
  const ip = ipDemandeur(request);
  if (!rateLimit(ip, 'login')) {
    return json(request, env, { error: 'Trop de tentatives. Réessaie dans quelques minutes.' }, 429);
  }
  const corps = await lireJson(request);
  const identifiant = String(corps.identifiant || corps.email || '').trim();
  const motDePasse = corps.motDePasse;
  if (!identifiant || typeof motDePasse !== 'string' || motDePasse.length > 200) {
    return json(request, env, { error: 'Identifiants invalides.' }, 401);
  }
  // Limite par compte (en plus de l'IP) : bloque le brute-force distribué.
  const cleCompte = 'compte:' + identifiant.toLowerCase();
  if (!rateLimit(cleCompte, 'login')) {
    return json(request, env, { error: 'Trop de tentatives. Réessaie dans quelques minutes.' }, 429);
  }
  const utilisateur = await db.userParIdentifiant(env, identifiant);
  if (!utilisateur) {
    // Hachage factice pour uniformiser le temps de réponse (anti-énumération).
    await hashPassword(motDePasse, randomB64(SALT_BYTES), PBKDF2_ITERATIONS);
    return json(request, env, { error: 'Identifiants invalides.' }, 401);
  }
  const iterations = Number(utilisateur.fields.iterations) || PBKDF2_ITERATIONS;
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 5_000_000) {
    return json(request, env, { error: 'Identifiants invalides.' }, 401);
  }
  const candidat = await hashPassword(motDePasse, utilisateur.fields.salt, iterations);
  if (!egalTempsConstant(candidat, utilisateur.fields.passwordHash)) {
    return json(request, env, { error: 'Identifiants invalides.' }, 401);
  }
  // Rehachage transparent si le compte utilise encore un ancien coût PBKDF2.
  if (iterations < PBKDF2_ITERATIONS) {
    try {
      const sel = randomB64(SALT_BYTES);
      const hash = await hashPassword(motDePasse, sel, PBKDF2_ITERATIONS);
      await db.maj(env, 'users', utilisateur.id, {
        passwordHash: hash,
        salt: sel,
        iterations: PBKDF2_ITERATIONS
      });
    } catch { /* le login reste valide même si le rehachage échoue */ }
  }
  reinitialiserRateLimit(ip, 'login');
  reinitialiserRateLimit(cleCompte, 'login');
  // Session côté serveur : elle seule permet de révoquer le cookie.
  const sid = randomHex(16);
  const expireLe = new Date(Date.now() + SESSION_DAYS * 86400 * 1000).toISOString();
  const session = await db.creerSession(env, sid, utilisateur.id, expireLe);
  if (session.erreur) {
    return json(request, env, { error: 'Connexion impossible. Réessaie.' }, 500);
  }
  const jwt = await signerJwt(
    { sub: utilisateur.id, sid, exp: Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400 },
    env.SESSION_SECRET
  );
  const headers = enTetesSecurite();
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  headers.append('Set-Cookie', cookieSession(jwt, request, env));
  return new Response(JSON.stringify({ identifiant: utilisateur.fields.username }), {
    status: 200,
    headers: appliquerCors(request, env, headers)
  });
}

async function handlerLogout(request, env) {
  // Révocation réelle : la session est supprimée, le cookie devient inutile.
  const sid = await sessionIdDepuisCookie(request, env);
  if (sid) await db.supprimerSession(env, sid);
  const headers = enTetesSecurite();
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  headers.append('Set-Cookie', cookieSessionVide(request, env));
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: appliquerCors(request, env, headers)
  });
}

async function handlerMe(request, env, utilisateur) {
  return json(request, env, {
    identifiant: utilisateur.identifiant,
    email: utilisateur.email,
    quotaMo: utilisateur.quotaMo,
    apparence: utilisateur.apparence || null,
    role: utilisateur.role,
    createdAt: utilisateur.createdAt
  });
}

/** Liste des comptes (admin uniquement) — jamais de hachage ni de sel. */
async function handlerListerUtilisateurs(request, env, utilisateur) {
  if (!estAdmin(utilisateur)) {
    return json(request, env, { error: 'Action réservée à l’administrateur.' }, 403);
  }
  const comptes = await db.listerUtilisateurs(env);
  return json(request, env, {
    total: comptes.length,
    utilisateurs: comptes.map((u) => ({
      id: u.id,
      identifiant: u.fields.username || u.fields.email || '',
      role: u.fields.role === 'admin' ? 'admin' : 'lecteur',
      createdAt: u.fields.createdAt
    }))
  });
}

/** Valide le design personnalisé envoyé par l'interface (jamais de HTML). */
function apparenceValide(a) {
  if (!a || typeof a !== 'object') return null;
  if (!['systeme', 'clair', 'sombre'].includes(a.mode)) return null;
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(a.accent || ''))) return null;
  const radius = Number(a.radius);
  if (!Number.isFinite(radius) || radius < 0 || radius > 26) return null;
  if (!['uni', 'doux', 'degrade'].includes(a.fond)) return null;
  return {
    mode: a.mode,
    accent: String(a.accent),
    radius: Math.round(radius),
    fond: a.fond
  };
}

/** Enregistre le design sur le compte (persiste entre navigateurs/appareils). */
async function handlerEnregistrerApparence(request, env, utilisateur) {
  const apparence = apparenceValide(await lireJson(request));
  if (!apparence) {
    return json(request, env, { error: 'Apparence invalide.' }, 400);
  }
  const { erreur, message } = await db.maj(env, 'users', utilisateur.id, {
    apparence: JSON.stringify(apparence)
  });
  if (erreur) {
    return json(request, env, { error: message || 'Enregistrement impossible.' }, statutDepuisErreur(erreur));
  }
  return json(request, env, { apparence });
}

/** Changement d'identifiant de connexion (uniqueness vérifiée). */
async function handlerMajProfil(request, env, utilisateur) {
  const corps = await lireJson(request);
  const identifiant = String(corps.identifiant || corps.email || '').trim();
  if (!identifiant || identifiant.length > 64 || !/^[\p{L}\p{N}._-]{2,64}$/u.test(identifiant)) {
    return json(request, env, { error: 'Identifiant invalide (2 à 64 caractères).' }, 400);
  }
  if (identifiant === utilisateur.identifiant) {
    return json(request, env, { identifiant });
  }
  const existant = await db.userParIdentifiant(env, identifiant);
  if (existant && existant.id !== utilisateur.id) {
    return json(request, env, { error: 'Cet identifiant est déjà pris.' }, 409);
  }
  const { erreur, message } = await db.maj(env, 'users', utilisateur.id, { username: identifiant });
  if (erreur) {
    return json(request, env, { error: message || 'Modification impossible.' }, statutDepuisErreur(erreur));
  }
  return json(request, env, { identifiant });
}

/** Changement de mot de passe : vérifie l'ancien, puis re-hache (sel neuf). */
async function handlerChangerMotDePasse(request, env, utilisateur) {
  const ip = ipDemandeur(request);
  if (!rateLimit(ip, 'password')) {
    return json(request, env, { error: 'Trop de tentatives. Réessaie dans quelques minutes.' }, 429);
  }
  const { actuel, nouveau } = await lireJson(request);
  if (!motDePasseValide(nouveau)) {
    return json(request, env, { error: 'Nouveau mot de passe invalide (8 caractères min).' }, 400);
  }
  if (nouveau === actuel) {
    return json(request, env, { error: 'Le nouveau mot de passe doit être différent de l’actuel.' }, 400);
  }
  const { record, erreur } = await db.lire(env, 'users', utilisateur.id);
  if (erreur) return json(request, env, { error: 'Compte introuvable.' }, 404);
  const iterations = Number(record.fields.iterations) || PBKDF2_ITERATIONS;
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 5_000_000) {
    return json(request, env, { error: 'Compte introuvable.' }, 404);
  }
  const candidat = await hashPassword(String(actuel || ''), record.fields.salt, iterations);
  if (!egalTempsConstant(candidat, record.fields.passwordHash)) {
    return json(request, env, { error: 'Mot de passe actuel incorrect.' }, 401);
  }
  reinitialiserRateLimit(ip, 'password');
  const sel = randomB64(SALT_BYTES);
  const hash = await hashPassword(nouveau, sel, PBKDF2_ITERATIONS);
  const maj = await db.maj(env, 'users', utilisateur.id, {
    passwordHash: hash,
    salt: sel,
    iterations: PBKDF2_ITERATIONS
  });
  if (maj.erreur) return json(request, env, { error: 'Modification impossible.' }, statutDepuisErreur(maj.erreur));
  // Changement de mot de passe : toutes les AUTRES sessions sont révoquées.
  const sid = await sessionIdDepuisCookie(request, env);
  await db.supprimerSessionsUtilisateur(env, utilisateur.id, sid);
  return json(request, env, { ok: true });
}

// ───────────────────────── Handlers : quota ─────────────────────────

/**
 * Jauge de stockage : ce qui est utilisé, ce qui reste.
 * Le quota vient du disque RÉEL (STATFS) : pas de valeur fictive.
 * Si un plafond est fixé (QUOTA_MO), c'est lui qui limite.
 */
async function handlerQuota(request, env, utilisateur) {
  const utilise = await calculerQuota(env, utilisateur);
  const disque = await stockage.infosDisque(env);
  const plafond = await quotaOctets(env, utilisateur);
  const libreDisque = disque ? disque.libreOctets : 0;
  // Ce qui reste réellement : la plus contraignante des deux limites.
  const restant = Math.max(0, Math.min(plafond - utilise, libreDisque));
  return json(request, env, {
    utiliseOctets: utilise,
    quotaOctets: plafond,
    restantOctets: restant,
    pourcentage: plafond > 0 ? Math.min(100, Math.round((utilise / plafond) * 100)) : 0,
    disque: disque
      ? {
        racine: disque.racine,
        totalOctets: disque.totalOctets,
        libreOctets: disque.libreOctets
      }
      : null
  });
}

// ───────────────────────── Handlers : fichiers ─────────────────────────

async function handlerListerFichiers(request, env, utilisateur, url, ctx) {
  const admin = estAdmin(utilisateur);
  if (admin) await purgerCorbeille(env, utilisateur).catch(() => {});
  const proprietaire = admin ? utilisateur.id : await db.idAdmin(env);
  if (!proprietaire) return json(request, env, { fichiers: [], chemin: '/' });
  const chemin = normaliserChemin(url.searchParams.get('chemin'));
  const triChamp = url.searchParams.get('tri') || 'nom';
  const triSens = url.searchParams.get('sens') === 'desc' ? 'desc' : 'asc';
  const champsTries = new Set(['nom', 'taille', 'type', 'creeLe']);
  const champ = champsTries.has(triChamp) ? triChamp : 'nom';
  const fichiers = (await db.fichiersDossier(env, proprietaire, chemin, champ, triSens)).map(filePublic);
  return json(request, env, { fichiers, chemin });
}

/**
 * Étape 1 de l'upload : ouvre une session d'envoi.
 * Le serveur prépare un fichier temporaire sur le DISQUE et renvoie un
 * jeton + l'URL où le navigateur doit envoyer les octets.
 */
async function handlerDemanderUpload(request, env, utilisateur, url) {
  const { nom: nomBrut, chemin: cheminBrut, taille, type } = await lireJson(request);
  const nom = assainirNom(nomBrut);
  if (extensionInterdite(nom)) {
    return json(request, env, { error: 'Type de fichier non autorisé (exécutables bloqués).' }, 415);
  }
  const mimeType = mimeDepuisNom(nom, type);
  if (mimeType === 'application/x-msdownload') {
    return json(request, env, { error: 'Type de fichier non autorisé.' }, 415);
  }
  const tailleDeclaree = Number(taille) || 0;
  if (tailleDeclaree <= 0) {
    return json(request, env, { error: 'Taille de fichier invalide.' }, 400);
  }
  const max = maxFichierOctets(env);
  if (tailleDeclaree > max) {
    return json(request, env, { error: `Fichier trop volumineux (${formaterOctets(max)} maximum).` }, 413);
  }
  // Le disque doit être là et avoir la place.
  const dispo = await stockage.disqueDisponible(env);
  if (!dispo.ok) {
    return json(request, env, { error: `Stockage indisponible : ${dispo.raison}` }, 507);
  }
  const disque = await stockage.infosDisque(env);
  if (disque && tailleDeclaree > disque.libreOctets) {
    return json(request, env, {
      error: `Disque plein : il reste ${formaterOctets(disque.libreOctets)} libres.`
    }, 507);
  }
  // Quota du compte (surchargeable par QUOTA_MO) — revérifié à la clôture.
  const utilise = await calculerQuota(env, utilisateur);
  const plafond = await quotaOctets(env, utilisateur);
  if (plafond > 0 && utilise + tailleDeclaree > plafond) {
    return json(request, env, {
      error: `Quota dépassé (${formaterOctets(plafond)}). Supprime des fichiers.`
    }, 413);
  }
  // Reprise : un envoi du même fichier (nom + taille + dossier) est encore
  // ouvert → on le réutilise pour repartir de l'octet déjà écrit sur le disque.
  const dejaEnCours = await db.sessionsUploadEnCours(env, utilisateur.id);
  for (const s of dejaEnCours) {
    if (s.fields.nom !== nom
      || Number(s.fields.total) !== tailleDeclaree
      || normaliserChemin(s.fields.chemin) !== normaliserChemin(cheminBrut)) continue;
    const recu = await stockage.tailleEnvoi(env, s.fields.token);
    if (recu === null) {
      // Le temporaire a disparu : la session est morte, on la nettoie.
      await db.supprimerSessionUpload(env, s.fields.token);
      continue;
    }
    // Position confirmée = la plus petite des deux (base / disque).
    const confirme = Math.min(recu, Number(s.fields.taille) || 0);
    await db.majSessionUpload(env, s.fields.token, { taille: confirme, etat: 'en_cours' });
    return json(request, env, {
      uploadUrl: `${url.origin}/api/upload/${s.fields.token}`,
      cle: s.fields.cle,
      token: s.fields.token,
      maxFichierOctets: max,
      nom,
      chemin: normaliserChemin(s.fields.chemin),
      type: s.fields.type,
      dejaRecu: confirme,
      reprise: true
    });
  }
  // Session d'envoi : un fichier temporaire + une ligne en base.
  const token = randomHex(24);
  const fichierId = db.nouvelId();
  const cle = `${utilisateur.id}/${fichierId}`;
  const { record, erreur } = await db.creerSessionUpload(env, {
    token,
    proprietaire: utilisateur.id,
    fichier: fichierId,
    cle,
    nom,
    chemin: normaliserChemin(cheminBrut),
    type: mimeType,
    taille: 0,
    total: tailleDeclaree,
    etat: 'en_cours'
  });
  if (erreur) {
    return json(request, env, { error: 'Envoi impossible. Réessaie.' }, 502);
  }
  try {
    await stockage.preparerEnvoi(env, token);
  } catch (err) {
    await db.supprimerSessionUpload(env, token);
    return json(request, env, { error: 'Stockage indisponible.' }, 507);
  }
  return json(request, env, {
    uploadUrl: `${url.origin}/api/upload/${token}`,
    cle,
    token,
    maxFichierOctets: max,
    nom,
    chemin: normaliserChemin(cheminBrut),
    type: mimeType
  });
}

/**
 * Étape 2 de l'upload : réception des octets, écrits DIRECTEMENT sur le
 * disque. Le corps de la requête est branché sur un flux de fichier :
 * la mémoire du serveur reste constante, quelle que soit la taille.
 * Un envoi par morceaux est accepté (Content-Range) → reprise possible.
 */
async function handlerRecevoirUpload(request, env, utilisateur, token) {
  const session = await db.sessionUpload(env, token);
  if (!session || session.fields.proprietaire !== utilisateur.id) {
    return json(request, env, { error: 'Envoi inconnu ou expiré.' }, 404);
  }
  const jeton = session.fields.token || token;
  if (session.fields.etat === 'termine') {
    return json(request, env, { ok: true, taille: session.fields.total, dejaRecu: true });
  }
  // Reprise d'un envoi par morceaux : "bytes debut-fin/total".
  const entete = request.headers.get('Content-Range') || '';
  const correspondance = entete.match(/^bytes\s+(\d+)-(\d+)\/(\d+)$/i);
  let debut = 0;
  if (correspondance) {
    debut = Number(correspondance[1]) || 0;
    const total = Number(correspondance[3]) || 0;
    if (total > maxFichierOctets(env)) {
      await stockage.annulerEnvoi(env, jeton).catch(() => {});
      await db.supprimerSessionUpload(env, jeton);
      return json(request, env, { error: 'Fichier trop volumineux.' }, 413);
    }
  }
  // Frontière confirmée : la seule position depuis laquelle on peut reprendre
  // sans jamais écrire deux fois les mêmes octets.
  const surDisque = await stockage.tailleEnvoi(env, jeton);
  const attendu = Math.min(
    Number(session.fields.taille) || 0,
    surDisque === null ? Number(session.fields.taille) || 0 : surDisque
  );
  if (debut !== 0) {
    if (surDisque === null) {
      await db.supprimerSessionUpload(env, jeton);
      return json(request, env, { error: 'Envoi introuvable. Reprends depuis le début.', recu: 0 }, 410);
    }
    if (debut !== attendu) {
      await db.majSessionUpload(env, jeton, { taille: attendu, etat: 'en_cours' });
      return json(request, env, { error: 'Envoi désynchronisé.', recu: attendu }, 409);
    }
    // Un morceau entamé (crash, coupure) peut dépasser la frontière : on le retire.
    if (surDisque > attendu) await stockage.tronquerEnvoi(env, jeton, attendu);
  }
  const max = maxFichierOctets(env);
  try {
    const { ecrit } = await stockage.ecrireFluxEnvoi(env, jeton, request.body, {
      debut,
      max
    });
    const nouveauTotal = debut + ecrit;
    const complet = correspondance
      ? nouveauTotal >= (Number(correspondance[3]) || nouveauTotal)
      : true;
    await db.majSessionUpload(env, jeton, {
      taille: nouveauTotal,
      total: complet ? nouveauTotal : Number(session.fields.total) || nouveauTotal,
      etat: complet ? 'termine' : 'en_cours'
    });
    return json(request, env, { ok: true, recu: nouveauTotal, complet });
  } catch (err) {
    const tropGros = err && err.message === 'FICHIER_TROP_GROS';
    if (tropGros) {
      await stockage.annulerEnvoi(env, jeton).catch(() => {});
      await db.supprimerSessionUpload(env, jeton);
      return json(request, env, { error: `Fichier trop volumineux (${formaterOctets(max)} maximum).` }, 413);
    }
    console.error('Erreur écriture sur disque:', err);
    if (estDeconnexionClient(err)) {
      // Coupure réseau : on GARDE la session et le fichier temporaire, remis à
      // la dernière frontière confirmée. Le client peut reprendre plus tard.
      await stockage.tronquerEnvoi(env, jeton, debut);
      await db.majSessionUpload(env, jeton, { taille: debut, etat: 'en_cours' });
      return json(request, env, {
        error: 'Connexion interrompue. L’envoi peut reprendre.',
        recu: debut,
        reprise: true
      }, 503);
    }
    await stockage.annulerEnvoi(env, jeton).catch(() => {});
    await db.supprimerSessionUpload(env, jeton);
    return json(request, env, { error: "Échec de l'écriture sur le disque." }, 500);
  }
}

/** État d'un envoi en cours (pour reprendre après une coupure). */
async function handlerEtatEnvoi(request, env, utilisateur, token) {
  const session = await db.sessionUpload(env, token);
  if (!session || session.fields.proprietaire !== utilisateur.id) {
    return json(request, env, { error: 'Envoi inconnu ou expiré.' }, 404);
  }
  const recu = await stockage.tailleEnvoi(env, token);
  if (recu === null) {
    await db.supprimerSessionUpload(env, token);
    return json(request, env, { error: 'Envoi introuvable.' }, 404);
  }
  return json(request, env, {
    token,
    nom: session.fields.nom,
    chemin: session.fields.chemin,
    recu: Math.min(recu, Number(session.fields.taille) || 0),
    total: Number(session.fields.total) || 0,
    etat: session.fields.etat
  });
}

/** Liste les envois interrompus du compte (reprise après rechargement). */
async function handlerListerEnvois(request, env, utilisateur) {
  const sessions = await db.sessionsUploadEnCours(env, utilisateur.id);
  const envois = [];
  for (const s of sessions) {
    const recu = await stockage.tailleEnvoi(env, s.fields.token);
    if (recu === null) {
      await db.supprimerSessionUpload(env, s.fields.token);
      continue;
    }
    envois.push({
      token: s.fields.token,
      nom: s.fields.nom,
      chemin: s.fields.chemin,
      recu: Math.min(recu, Number(s.fields.taille) || 0),
      total: Number(s.fields.total) || 0,
      creeLe: s.createdTime
    });
  }
  return json(request, env, { envois });
}

/** Abandonne un envoi interrompu (supprime le temporaire + la session). */
async function handlerAnnulerEnvoi(request, env, utilisateur, token) {
  const session = await db.sessionUpload(env, token);
  if (!session || session.fields.proprietaire !== utilisateur.id) {
    return json(request, env, { error: 'Envoi inconnu ou expiré.' }, 404);
  }
  await stockage.annulerEnvoi(env, token).catch(() => {});
  await db.supprimerSessionUpload(env, token);
  return json(request, env, { ok: true });
}

/**
 * Étape 3 de l'upload : clôture. Le fichier temporaire est renommé à sa
 * place définitive, la taille réelle est relevée sur le disque, puis la
 * ligne est créée en base.
 */
async function handlerFinaliserUpload(request, env, utilisateur) {
  const { cle, token: jeton } = await lireJson(request);
  const session = (jeton && await db.sessionUpload(env, jeton))
    || (await db.sessionUploadParCle(env, cle));
  if (!session || session.fields.proprietaire !== utilisateur.id) {
    return json(request, env, { error: "Référence d'envoi invalide." }, 400);
  }
  const jetonSession = session.fields.token || jeton;
  const nomDemande = assainirNom(session.fields.nom || '');
  const chemin = normaliserChemin(session.fields.chemin || '/');
  // Refuse un fichier incomplet (coupure non reprise) : on garde la session
  // pour que le client puisse reprendre, au lieu de créer un fichier tronqué.
  const recu = await stockage.tailleEnvoi(env, jetonSession);
  const attendu = Number(session.fields.total) || 0;
  if (recu === null) {
    await db.supprimerSessionUpload(env, jetonSession);
    return json(request, env, { error: 'Envoi introuvable. Reprends le transfert.' }, 400);
  }
  if (attendu > 0 && recu < attendu) {
    await db.majSessionUpload(env, jetonSession, { taille: recu, etat: 'en_cours' });
    return json(request, env, {
      error: `Envoi incomplet (${formaterOctets(recu)} sur ${formaterOctets(attendu)}). Reprends le transfert.`,
      recu,
      total: attendu
    }, 409);
  }
  // Clôture sur le disque : le temporaire devient le fichier définitif,
  // dans son vrai dossier (nom suffixé si un homonyme existe déjà).
  const finalise = await stockage.finaliserEnvoi(env, jetonSession, chemin, nomDemande);
  if (!finalise) {
    await db.supprimerSessionUpload(env, jetonSession);
    return json(request, env, { error: 'Envoi introuvable. Reprends le transfert.' }, 400);
  }
  // Taille réelle = source de vérité (celle du fichier sur le disque).
  const tailleReelle = finalise.taille;
  const abs = stockage.cheminAbsoluFichier(env, chemin, finalise.nom);
  const max = maxFichierOctets(env);
  if (tailleReelle > max) {
    await stockage.supprimer(abs).catch(() => {});
    await db.supprimerSessionUpload(env, jetonSession);
    return json(request, env, { error: `Fichier trop volumineux (${formaterOctets(max)} maximum).` }, 413);
  }
  // Quota : on revérifie avec la vraie taille.
  const utilise = await calculerQuota(env, utilisateur);
  const plafond = await quotaOctets(env, utilisateur);
  if (plafond > 0 && utilise + tailleReelle > plafond) {
    await stockage.supprimer(abs).catch(() => {});
    await db.supprimerSessionUpload(env, jetonSession);
    return json(request, env, {
      error: `Quota dépassé (${formaterOctets(plafond)}). Supprime des fichiers.`
    }, 413);
  }
  const mimeType = session.fields.type || 'application/octet-stream';
  const { record, erreur, message } = await db.creer(env, 'files', {
    nom: finalise.nom, chemin, taille: tailleReelle, type: mimeType,
    proprietaire: utilisateur.id, cleStockage: 'disque'
  });
  if (erreur) {
    await stockage.supprimer(abs).catch(() => {});
    await db.supprimerSessionUpload(env, jetonSession);
    return json(request, env, { error: message || 'Enregistrement impossible.' }, statutDepuisErreur(erreur));
  }
  await db.supprimerSessionUpload(env, jetonSession);
  return json(request, env, { fichier: filePublic(record) }, 201);
}

async function handlerModifierFichier(request, env, utilisateur, id) {
  const fichier = await fichierProprio(env, utilisateur, id);
  if (!fichier) return json(request, env, { error: 'Fichier introuvable.' }, 404);
  if (fichier.fields.supprimeLe) {
    return json(request, env, { error: "Restaure d'abord cet élément depuis la corbeille." }, 400);
  }
  const { nom, chemin } = await lireJson(request);
  const estDossier = fichier.fields.type === TYPE_DOSSIER;
  const ancienChemin = fichier.fields.chemin || '/';
  const ancienNom = fichier.fields.nom;
  const nomDemande = (typeof nom === 'string' && nom.trim()) ? assainirNom(nom) : ancienNom;
  if (!estDossier && extensionInterdite(nomDemande)) {
    return json(request, env, { error: 'Extension non autorisée.' }, 415);
  }
  const nouveauChemin = typeof chemin === 'string' ? normaliserChemin(chemin) : ancienChemin;
  if (nomDemande === ancienNom && nouveauChemin === ancienChemin) {
    return json(request, env, { fichier: filePublic(fichier) });
  }
  if (estDossier) {
    const ancienPlein = cheminComplet(fichier);
    const nouveauPlein = `${nouveauChemin === '/' ? '' : nouveauChemin}/${nomDemande}`;
    if (nouveauPlein.startsWith(ancienPlein + '/')) {
      return json(request, env, { error: 'Impossible de déplacer un dossier dans lui-même.' }, 400);
    }
  }
  // Nom disponible à la destination (suffixe automatique si doublon).
  const nomFinal = await nomDisponible(env, utilisateur, nouveauChemin, nomDemande, id);
  const source = estDossier
    ? stockage.cheminAbsoluDossier(env, ancienChemin, ancienNom)
    : stockage.cheminAbsoluFichier(env, ancienChemin, ancienNom);
  const dest = estDossier
    ? stockage.cheminAbsoluDossier(env, nouveauChemin, nomFinal)
    : stockage.cheminAbsoluFichier(env, nouveauChemin, nomFinal);
  if (source !== dest) {
    try {
      await stockage.deplacer(source, dest);
    } catch (err) {
      if (estDossier && err.code === 'ENOENT') {
        await stockage.creerDossier(env, nouveauChemin, nomFinal);
      } else {
        console.error('Erreur déplacement disque:', err);
        return json(request, env, { error: 'Déplacement impossible sur le disque.' }, 502);
      }
    }
  }
  const { record, erreur, message } = await db.maj(env, 'files', id, {
    nom: nomFinal,
    chemin: nouveauChemin
  });
  if (erreur) {
    return json(request, env, { error: message || 'Modification impossible.' }, statutDepuisErreur(erreur));
  }
  // Dossier renommé/déplacé : on réécrit le chemin de ses descendants.
  if (estDossier) {
    const ancienPrefixe = `${ancienChemin === '/' ? '' : ancienChemin}/${ancienNom}`;
    const nouveauPrefixe = cheminComplet(record);
    if (ancienPrefixe !== nouveauPrefixe) {
      await db.renommerPrefixe(env, utilisateur.id, ancienPrefixe, nouveauPrefixe);
    }
  }
  return json(request, env, { fichier: filePublic(record) });
}

async function handlerSupprimerFichier(request, env, utilisateur, id, definitif) {
  const fichier = await fichierProprio(env, utilisateur, id);
  if (!fichier) return json(request, env, { error: 'Fichier introuvable.' }, 404);
  const estDossier = fichier.fields.type === TYPE_DOSSIER;
  if (definitif) {
    // Suppression DÉFINITIVE : uniquement pour un élément déjà dans la corbeille.
    if (!fichier.fields.supprimeLe) {
      return json(request, env, { error: "Passe d'abord par la corbeille." }, 400);
    }
    const ok = await supprimerElementCorbeille(env, utilisateur, fichier);
    if (!ok) return json(request, env, { error: 'Suppression impossible.' }, 502);
    await transcodage.supprimerCacheFichier(env, fichier.id).catch(function () {});
    return json(request, env, { ok: true, definitif: true });
  }
  if (fichier.fields.supprimeLe) {
    return json(request, env, { fichier: filePublic(fichier) });
  }
  // Corbeille RÉELLE : l'élément (et tout son contenu pour un dossier) est
  // déplacé dans <racine>/corbeille.
  const iso = new Date().toISOString();
  let cheminCorbeille;
  try {
    ({ cheminCorbeille } = await stockage.deplacerVersCorbeille(
      env, fichier.fields.chemin || '/', fichier.fields.nom, estDossier
    ));
  } catch (err) {
    console.error('Erreur corbeille disque:', err);
    return json(request, env, { error: 'Mise à la corbeille impossible.' }, 502);
  }
  if (estDossier) {
    await db.marquerCorbeilleDescendants(
      env, utilisateur.id, cheminComplet(fichier), iso, cheminCorbeille
    );
  }
  const { record, erreur, message } = await db.maj(env, 'files', id, {
    supprimeLe: iso,
    cheminCorbeille
  });
  if (erreur) {
    return json(request, env, { error: message || 'Suppression impossible.' }, statutDepuisErreur(erreur));
  }
  // Un élément placé dans la corbeille ne peut plus être partagé : on
  // supprime tous les liens existants sur lui et, pour un dossier, sur
  // l'ensemble de son contenu.
  if (estDossier) {
    await db.supprimerPartagesSousChemin(env, utilisateur.id, cheminComplet(fichier));
  }
  await db.supprimerPartagesFichier(env, id);
  return json(request, env, { fichier: filePublic(record) });
}

async function handlerCorbeille(request, env, utilisateur) {
  const fichiers = (await db.corbeilleRacine(env, utilisateur.id)).map(filePublic);
  return json(request, env, { fichiers });
}

async function handlerRestaurer(request, env, utilisateur, id) {
  const fichier = await fichierProprio(env, utilisateur, id);
  if (!fichier) return json(request, env, { error: 'Fichier introuvable.' }, 404);
  if (!fichier.fields.supprimeLe) {
    return json(request, env, { error: "Ce fichier n'est pas dans la corbeille." }, 400);
  }
  const estDossier = fichier.fields.type === TYPE_DOSSIER;
  if (!fichier.fields.cheminCorbeille) {
    return json(request, env, { error: 'Le fichier est introuvable sur le disque.' }, 409);
  }
  let nomFinal = fichier.fields.nom;
  try {
    const restaure = await stockage.restaurerDepuisCorbeille(
      env,
      fichier.fields.cheminCorbeille,
      fichier.fields.chemin || '/',
      fichier.fields.nom,
      estDossier
    );
    nomFinal = restaure.nom;
  } catch (err) {
    console.error('Erreur restauration disque:', err);
    return json(request, env, { error: 'Restauration impossible sur le disque.' }, 502);
  }
  const { record, erreur, message } = await db.maj(env, 'files', id, {
    supprimeLe: null,
    cheminCorbeille: null,
    nom: nomFinal
  });
  if (erreur) {
    return json(request, env, { error: message || 'Restauration impossible.' }, statutDepuisErreur(erreur));
  }
  if (estDossier) {
    const ancienPrefixe = `${fichier.fields.chemin === '/' ? '' : fichier.fields.chemin}/${fichier.fields.nom}`;
    const nouveauPrefixe = cheminComplet(record);
    if (ancienPrefixe !== nouveauPrefixe) {
      await db.renommerPrefixe(
        env, utilisateur.id, ancienPrefixe, nouveauPrefixe, fichier.fields.supprimeLe
      );
    }
    await db.restaurerDescendants(
      env, utilisateur.id, nouveauPrefixe, fichier.fields.supprimeLe
    );
  }
  return json(request, env, { fichier: filePublic(record) });
}

/** Vide entièrement la corbeille de l'utilisateur (suppression définitive). */
async function handlerViderCorbeille(request, env, utilisateur) {
  const racines = await db.corbeilleRacine(env, utilisateur.id);
  let supprimes = 0;
  for (const r of racines) {
    if (await supprimerElementCorbeille(env, utilisateur, r)) {
      supprimes++;
      await transcodage.supprimerCacheFichier(env, r.id).catch(function () {});
    }
  }
  return json(request, env, { supprimes });
}

/**
 * Sert un fichier DEPUIS LE DISQUE, en flux.
 * mode = 'attachment' (téléchargement forcé) ou 'inline' (aperçu).
 * Les requêtes Range sont honorées → lecture vidéo à la seconde près.
 */
async function servirObjet(request, env, fichier, mode) {
  if (fichier.fields.supprimeLe) {
    return json(request, env, { error: 'Fichier introuvable.' }, 404);
  }
  const nom = fichier.fields.nom || 'fichier';
  const abs = stockage.cheminAbsoluFichier(env, fichier.fields.chemin || '/', nom);
  // Le type est toujours re-dérivé du nom de fichier (jamais aveuglément
  // depuis la base) pour éviter qu'un ancien enregistrement piégé serve du HTML.
  const typeBrut = mimeDepuisNom(nom, fichier.fields.type || 'application/octet-stream');
  // Un type « actif » (HTML, SVG, XML, JS…) n'est jamais servi en ligne sur
  // notre origine : on le force au téléchargement (anti-XSS).
  const typeActif = /^(text\/html|application\/xhtml+xml|application\/xhtml|image\/svg\+xml|application\/xml|text\/xml|text\/javascript|application\/javascript|application\/ecmascript)/i.test(typeBrut);
  const type = (mode === 'inline' && !typeActif) ? typeBrut : 'application/octet-stream';

  // Plage demandée (si présente et valide).
  const entete = request.headers.get('Range') || '';
  const correspondance = entete.match(/^bytes=(\d*)-(\d*)$/);
  let debut = 0;
  let fin = null;
  let partiel = false;
  if (correspondance) {
    const debutBrut = correspondance[1];
    const finBrut = correspondance[2];
    if (debutBrut === '' && finBrut === '') {
      return json(request, env, { error: 'Plage invalide.' }, 416);
    }
    if (debutBrut === '') {
      // "bytes=-N" : les N derniers octets.
      fin = null;
      debut = -1; // traité plus bas (taille inconnue ici)
    } else {
      debut = Number(debutBrut) || 0;
      fin = finBrut === '' ? null : Number(finBrut);
      partiel = true;
    }
  }

  let ouvert;
  try {
    if (debut === -1) {
      // On a besoin de la taille : lecture directe sans pré-calcul.
      const taille = await stockage.tailleObjet(abs);
      if (taille === null) return json(request, env, { error: 'Fichier introuvable.' }, 404);
      const nb = Number(correspondance[2]) || 0;
      debut = Math.max(0, taille - nb);
      ouvert = await stockage.ouvrirFlux(abs, { debut, fin: taille - 1 });
    } else {
      ouvert = await stockage.ouvrirFlux(abs, { debut, fin });
    }
  } catch {
    return json(request, env, { error: 'Fichier introuvable.' }, 404);
  }

  const headers = enTetesSecurite();
  headers.set('Content-Type', type);
  headers.set('Content-Length', String(ouvert.fin - ouvert.debut));
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', 'private, no-store');
  if (mode === 'inline') {
    // Défense en profondeur : même servi « inline », le contenu est sandboxé
    // (aucun script, aucune ressource externe, aucun frame).
    headers.set('Content-Security-Policy', "default-src 'none'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'unsafe-inline'; sandbox; frame-ancestors 'none'");
  }
  const disposition = mode === 'attachment' ? 'attachment' : 'inline';
  headers.set('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(nom)}`);
  if (partiel || (ouvert.fin - ouvert.debut) < ouvert.taille) {
    headers.set('Content-Range', `bytes ${ouvert.debut}-${ouvert.fin - 1}/${ouvert.taille}`);
    return new Response(Readable.toWeb(ouvert.flux), { status: 206, headers });
  }
  return new Response(Readable.toWeb(ouvert.flux), { status: 200, headers });
}

/**
 * Sert un chemin disque déjà préparé (cache de conversion, sous-titres VTT).
 * Même logique Range que servirObjet, mais sans recalculer le type.
 */
async function servirChemin(request, env, abs, nom, type, mode) {
  const entete = request.headers.get('Range') || '';
  const correspondance = entete.match(/^bytes=(\d*)-(\d*)$/);
  let debut = 0;
  let fin = null;
  let partiel = false;
  if (correspondance) {
    const debutBrut = correspondance[1];
    const finBrut = correspondance[2];
    if (debutBrut === '' && finBrut === '') {
      return json(request, env, { error: 'Plage invalide.' }, 416);
    }
    if (debutBrut === '') {
      debut = -1;
    } else {
      debut = Number(debutBrut) || 0;
      fin = finBrut === '' ? null : Number(finBrut);
      partiel = true;
    }
  }

  let ouvert;
  try {
    if (debut === -1) {
      const taille = await stockage.tailleObjet(abs);
      if (taille === null) return json(request, env, { error: 'Fichier introuvable.' }, 404);
      const nb = Number(correspondance[2]) || 0;
      debut = Math.max(0, taille - nb);
      ouvert = await stockage.ouvrirFlux(abs, { debut, fin: taille - 1 });
    } else {
      ouvert = await stockage.ouvrirFlux(abs, { debut, fin });
    }
  } catch {
    return json(request, env, { error: 'Fichier introuvable.' }, 404);
  }

  const headers = enTetesSecurite();
  headers.set('Content-Type', type);
  headers.set('Content-Length', String(ouvert.fin - ouvert.debut));
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', 'private, no-store');
  const disposition = mode === 'attachment' ? 'attachment' : 'inline';
  headers.set('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(nom)}`);
  if (partiel || (ouvert.fin - ouvert.debut) < ouvert.taille) {
    headers.set('Content-Range', `bytes ${ouvert.debut}-${ouvert.fin - 1}/${ouvert.taille}`);
    return new Response(Readable.toWeb(ouvert.flux), { status: 206, headers });
  }
  return new Response(Readable.toWeb(ouvert.flux), { status: 200, headers });
}

async function handlerTelecharger(request, env, utilisateur, id) {
  if (!estAdmin(utilisateur)) {
    return json(request, env, { error: 'Téléchargement réservé à l’administrateur.' }, 403);
  }
  const fichier = await fichierLecture(env, utilisateur, id);
  if (!fichier) return json(request, env, { error: 'Fichier introuvable.' }, 404);
  if (fichier.fields.type === TYPE_DOSSIER) {
    return json(request, env, { error: 'Impossible de télécharger un dossier.' }, 400);
  }
  return servirObjet(request, env, fichier, 'attachment');
}

async function handlerApercu(request, env, utilisateur, id) {
  const fichier = await fichierLecture(env, utilisateur, id);
  if (!fichier) return json(request, env, { error: 'Fichier introuvable.' }, 404);
  const t = fichier.fields.type || '';
  const estApercu = t.startsWith('image/') || t === 'application/pdf';
  if (!estApercu) {
    return json(request, env, { error: "Aperçu non disponible pour ce type." }, 415);
  }
  return servirObjet(request, env, fichier, 'inline');
}

/**
 * Contenu brut d'un fichier, servi en ligne (inline) quel que soit son type.
 * Sert à la visionneuse universelle (images, vidéo, audio, PDF) ET à
 * l'éditeur de code (récupéré en texte, puis réenregistré via PUT).
 * Le CSP sandbox + X-Content-Type-Options empêchent toute exécution.
 */
async function handlerContenu(request, env, utilisateur, id) {
  const fichier = await fichierLecture(env, utilisateur, id);
  if (!fichier) return json(request, env, { error: 'Fichier introuvable.' }, 404);
  if (fichier.fields.type === TYPE_DOSSIER) {
    return json(request, env, { error: 'Un dossier n\'a pas de contenu.' }, 400);
  }
  if (fichier.fields.supprimeLe) {
    return json(request, env, { error: 'Fichier introuvable.' }, 404);
  }
  return servirObjet(request, env, fichier, 'inline');
}

/** Fichier média accessible en lecture, ou une erreur normalisée. */
async function fichierMediaLecture(env, utilisateur, id) {
  const fichier = await fichierLecture(env, utilisateur, id);
  if (!fichier) return { erreur: 'Fichier introuvable.', statut: 404 };
  if (fichier.fields.type === TYPE_DOSSIER) {
    return { erreur: "Un dossier n'a pas de contenu.", statut: 400 };
  }
  if (!estMedia(fichier)) {
    return { erreur: 'Ce fichier n’est pas un média lisible.', statut: 415 };
  }
  return { fichier };
}

function erreurTranscodage(request, env, err) {
  const message = String(err && err.message ? err.message : '');
  if (message.includes('FFMPEG_INDISPONIBLE')) {
    return json(request, env, {
      error: 'La préparation vidéo n’est pas disponible sur ce serveur.'
    }, 503);
  }
  if (message.includes('FICHIER_INTROUVABLE')) {
    return json(request, env, { error: 'Fichier introuvable.' }, 404);
  }
  if (message.includes('SOUS_TITRE_INTROUVABLE')) {
    return json(request, env, { error: 'Piste de sous-titres introuvable.' }, 404);
  }
  if (message.includes('SOUS_TITRE_IMAGE')) {
    return json(request, env, {
      error: 'Cette piste est une image (PGS/DVD) : elle ne peut pas être affichée comme du texte.'
    }, 415);
  }
  if (message.includes('SOUS_TITRE_VIDE')) {
    return json(request, env, {
      error: 'Cette piste de sous-titres ne contient aucun texte.'
    }, 415);
  }
  if (message.includes('MÉMOIRE_INSUFFISANTE')) {
    return json(request, env, {
      error: 'Mémoire insuffisante pour convertir cette vidéo sur ce serveur.'
    }, 507);
  }
  if (message.includes('DISQUE_PLEIN')) {
    return json(request, env, {
      error: 'Espace disque insuffisant pour préparer ce média.'
    }, 507);
  }
  if (message.includes('DÉLAI_DÉPASSÉ')) {
    return json(request, env, {
      error: 'Délai dépassé : ce fichier est très volumineux. Relance la préparation.'
    }, 504);
  }
  if (message.includes('VIDÉO_ILLISIBLE') || message.includes('AUCUNE_PISTE_LISIBLE')) {
    return json(request, env, { error: 'Impossible d’analyser ce média.' }, 415);
  }
  console.error('Erreur préparation média:', err);
  return json(request, env, { error: 'Impossible de préparer ce média.' }, 500);
}

/** Liste des pistes audio/sous-titres du fichier. */
async function handlerInfosMedia(request, env, utilisateur, id) {
  const resultat = await fichierMediaLecture(env, utilisateur, id);
  if (!resultat.fichier) {
    return json(request, env, { error: resultat.erreur }, resultat.statut);
  }
  try {
    const infos = await transcodage.analyser(env, resultat.fichier);
    return json(request, env, infos);
  } catch (err) {
    return erreurTranscodage(request, env, err);
  }
}

/** Démarre la conversion d'une piste audio choisie. */
async function handlerPreparerLecture(request, env, utilisateur, id, url) {
  const resultat = await fichierMediaLecture(env, utilisateur, id);
  if (!resultat.fichier) {
    return json(request, env, { error: resultat.erreur }, resultat.statut);
  }
  try {
    const audio = url.searchParams.get('audio');
    const etat = await transcodage.demarrer(env, resultat.fichier, { audio });
    return json(request, env, {
      etat: etat.etat,
      progression: etat.progression,
      erreur: etat.erreur
    }, etat.etat === 'pret' ? 200 : 202);
  } catch (err) {
    return erreurTranscodage(request, env, err);
  }
}

/** Statut de préparation, sans relancer de travail. */
async function handlerEtatLecture(request, env, utilisateur, id, url) {
  const resultat = await fichierMediaLecture(env, utilisateur, id);
  if (!resultat.fichier) {
    return json(request, env, { error: resultat.erreur }, resultat.statut);
  }
  try {
    const audio = url.searchParams.get('audio');
    const etat = await transcodage.etat(env, resultat.fichier, { audio });
    return json(request, env, {
      etat: etat.etat,
      progression: etat.progression,
      erreur: etat.erreur
    });
  } catch (err) {
    return erreurTranscodage(request, env, err);
  }
}

/** Sert la version MP4/M4A préparée, avec support Range. */
async function handlerFluxLecture(request, env, utilisateur, id, url) {
  const resultat = await fichierMediaLecture(env, utilisateur, id);
  if (!resultat.fichier) {
    return json(request, env, { error: resultat.erreur }, resultat.statut);
  }
  try {
    const audio = url.searchParams.get('audio');
    const info = await transcodage.preparer(env, resultat.fichier, { audio });
    return servirChemin(request, env, info.cache, info.nom, info.type, 'inline');
  } catch (err) {
    return erreurTranscodage(request, env, err);
  }
}

/** Extrait une piste de sous-titres intégrée au format WebVTT. */
async function handlerSousTitre(request, env, utilisateur, id, index) {
  const resultat = await fichierMediaLecture(env, utilisateur, id);
  if (!resultat.fichier) {
    return json(request, env, { error: resultat.erreur }, resultat.statut);
  }
  try {
    const piste = await transcodage.extraireSousTitre(env, resultat.fichier, index);
    return servirChemin(request, env, piste.chemin, piste.nom, piste.type, 'inline');
  } catch (err) {
    return erreurTranscodage(request, env, err);
  }
}

/**
 * Enregistre le contenu texte édité (éditeur de code). Le corps est le texte
 * brut. On vide l'ancienne pièce jointe puis on upload le nouveau contenu.
 */
async function handlerEnregistrerContenu(request, env, utilisateur, id) {
  const fichier = await fichierProprio(env, utilisateur, id);
  if (!fichier) return json(request, env, { error: 'Fichier introuvable.' }, 404);
  if (fichier.fields.type === TYPE_DOSSIER) {
    return json(request, env, { error: 'Un dossier n\'a pas de contenu.' }, 400);
  }
  if (fichier.fields.supprimeLe) {
    return json(request, env, { error: 'Fichier introuvable.' }, 404);
  }
  if (estPresentationPowerPoint(fichier.fields.nom, fichier.fields.type)) {
    return json(request, env, { error: 'Les présentations PowerPoint sont en lecture seule et ne peuvent pas être modifiées.' }, 403);
  }
  const nom = fichier.fields.nom;
  if (extensionInterdite(nom)) {
    return json(request, env, { error: 'Extension non autorisée.' }, 415);
  }
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_TEXTE_BYTES + 8192) {
    return json(request, env, { error: `Fichier trop volumineux (${formaterOctets(MAX_TEXTE_BYTES)} maximum).` }, 413);
  }
  const texte = await request.text();
  const octets = new TextEncoder().encode(texte);
  if (octets.length > MAX_TEXTE_BYTES) {
    return json(request, env, { error: `Fichier trop volumineux (${formaterOctets(MAX_TEXTE_BYTES)} maximum).` }, 413);
  }
  // Réécrit le VRAI fichier sur le disque (même chemin, même nom).
  const abs = stockage.cheminAbsoluFichier(env, fichier.fields.chemin || '/', nom);
  try {
    await stockage.ecrireOctets(abs, octets);
  } catch (err) {
    console.error('Erreur écriture contenu:', err);
    return json(request, env, { error: "Échec de l'enregistrement. Réessaie." }, 502);
  }
  const maj = await db.maj(env, 'files', id, { taille: octets.length, cleStockage: 'disque' });
  if (maj.erreur) return json(request, env, { error: 'Enregistrement impossible.' }, statutDepuisErreur(maj.erreur));
  return json(request, env, { fichier: filePublic(maj.record) });
}

/**
 * Remplace le contenu binaire d'un document (PDF, Word, PowerPoint, Excel…).
 * Le corps est un flux écrit atomiquement sur le disque, sans buffer mémoire.
 */
async function handlerEnregistrerDocument(request, env, utilisateur, id) {
  const fichier = await fichierProprio(env, utilisateur, id);
  if (!fichier) return json(request, env, { error: 'Fichier introuvable.' }, 404);
  if (fichier.fields.type === TYPE_DOSSIER) {
    return json(request, env, { error: "Un dossier n'a pas de contenu." }, 400);
  }
  if (fichier.fields.supprimeLe) {
    return json(request, env, { error: 'Fichier introuvable.' }, 404);
  }
  if (estPresentationPowerPoint(fichier.fields.nom, fichier.fields.type)) {
    return json(request, env, { error: 'Les présentations PowerPoint sont en lecture seule et ne peuvent pas être modifiées.' }, 403);
  }
  if (extensionInterdite(fichier.fields.nom)) {
    return json(request, env, { error: 'Extension non autorisée.' }, 415);
  }
  const max = maxFichierOctets(env);
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > max) {
    return json(request, env, { error: `Fichier trop volumineux (${formaterOctets(max)} maximum).` }, 413);
  }
  const abs = stockage.cheminAbsoluFichier(env, fichier.fields.chemin || '/', fichier.fields.nom);
  let resultat;
  try {
    resultat = await stockage.ecrireFluxFichier(abs, request.body, { max });
  } catch (err) {
    if (err && err.message === 'FICHIER_TROP_GROS') {
      return json(request, env, { error: `Fichier trop volumineux (${formaterOctets(max)} maximum).` }, 413);
    }
    console.error('Erreur écriture document:', err);
    return json(request, env, { error: "Échec de l'enregistrement. Réessaie." }, 502);
  }
  const maj = await db.maj(env, 'files', id, {
    taille: resultat.taille,
    cleStockage: 'disque'
  });
  if (maj.erreur) {
    return json(request, env, { error: 'Enregistrement impossible.' }, statutDepuisErreur(maj.erreur));
  }
  await transcodage.supprimerCacheFichier(env, id).catch(() => {});
  return json(request, env, { fichier: filePublic(maj.record) });
}

// ───────────────────────── Handlers : dossiers ─────────────────────────

async function handlerCreerDossier(request, env, utilisateur) {
  const { nom, chemin } = await lireJson(request);
  const nomPropre = assainirNom(nom);
  if (!nomPropre || nom === '.') {
    return json(request, env, { error: 'Nom de dossier invalide.' }, 400);
  }
  const cheminDossier = normaliserChemin(chemin);
  // Nom unique : suffixe automatique si un élément porte déjà ce nom.
  const nomFinal = await nomDisponible(env, utilisateur, cheminDossier, nomPropre);
  try {
    await stockage.creerDossier(env, cheminDossier, nomFinal);
  } catch (err) {
    console.error('Erreur création dossier disque:', err);
    return json(request, env, { error: 'Création du dossier impossible sur le disque.' }, 502);
  }
  const { record, erreur, message } = await db.creer(env, 'files', {
    nom: nomFinal,
    chemin: cheminDossier,
    taille: 0,
    type: TYPE_DOSSIER,
    proprietaire: utilisateur.id
  });
  if (erreur) {
    return json(request, env, { error: message || 'Création impossible.' }, statutDepuisErreur(erreur));
  }
  return json(request, env, { fichier: filePublic(record) }, 201);
}

// ───────────────────────── Handlers : partages ─────────────────────────

async function handlerCreerPartage(request, env, utilisateur, origine) {
  const { fileId, heures, modifiable } = await lireJson(request);
  const fichier = await fichierProprio(env, utilisateur, fileId);
  if (!fichier) return json(request, env, { error: 'Fichier introuvable.' }, 404);
  if (fichier.fields.supprimeLe) {
    return json(request, env, { error: 'Impossible de partager un élément situé dans la corbeille.' }, 400);
  }
  // Durée : nombre d'heures, ou "jamais" (0/null/"jamais"/"infini") = sans expiration.
  const texteDuree = String(heures == null ? '' : heures).trim().toLowerCase();
  const jamais = heures === null || heures === undefined || heures === 0 || heures === '0' ||
    texteDuree === 'jamais' || texteDuree === 'infini' || texteDuree === 'never' || texteDuree === '';
  let expireLe = null;
  if (!jamais) {
    const duree = Math.min(Math.max(Number(heures) || 24, 1), SHARE_MAX_HEURES);
    expireLe = new Date(Date.now() + duree * 3600_000).toISOString();
  }
  const estModifiable = (modifiable === true || modifiable === 1 || modifiable === '1' || modifiable === 'true')
    && !estPresentationPowerPoint(fichier.fields.nom, fichier.fields.type);
  const token = randomHex(24); // 48 caractères hex : devinable impossible
  const champsPartage = { token, fichier: fileId, revoque: false, modifiable: estModifiable };
  if (expireLe) champsPartage.expireLe = expireLe;
  const { record, erreur, message } = await db.creer(env, 'shares', champsPartage);
  if (erreur) {
    return json(request, env, { error: message || 'Partage impossible.' }, statutDepuisErreur(erreur));
  }
  // Origine publique : PUBLIC_URL (tunnel/reverse proxy) prioritaire sur l'hôte de la requête.
  const basePublique = String((env && env.PUBLIC_URL) || origine || '').replace(/\/+$/, '');
  return json(request, env, {
    partage: {
      id: record.id,
      token,
      expireLe,
      modifiable: estModifiable,
      url: `${basePublique}/api/s/${token}`,
      nom: fichier.fields.nom,
      estDossier: fichier.fields.type === TYPE_DOSSIER
    }
  }, 201);
}

async function handlerListerPartages(request, env, utilisateur) {
  const lignes = await db.sharesDeOwner(env, utilisateur.id);
  const partages = lignes.map((l) => ({
    id: l.id,
    token: l.token,
    expireLe: l.expire_le,
    revoque: Boolean(l.revoque),
    modifiable: Boolean(l.modifiable),
    fileId: l.file_id,
    nom: l.nom || '(élément supprimé)',
    estDossier: l.type === TYPE_DOSSIER,
    expire: Boolean(l.expire_le && Date.parse(l.expire_le) < Date.now())
  }));
  return json(request, env, { partages });
}

async function handlerRevoquerPartage(request, env, utilisateur, id) {
  const { record, erreur } = await db.lire(env, 'shares', id);
  if (erreur) return json(request, env, { error: 'Partage introuvable.' }, 404);
  const idFichier = record.fields.fichier;
  // Anti-IDOR : le partage doit pointer vers un fichier de l'utilisateur.
  const fichier = idFichier ? await fichierProprio(env, utilisateur, idFichier) : null;
  if (!fichier) return json(request, env, { error: 'Partage introuvable.' }, 404);
  // Révocation = suppression définitive : le lien n'existe plus.
  const supprime = await db.supprimer(env, 'shares', id);
  if (!supprime) return json(request, env, { error: 'Partage introuvable.' }, 404);
  return json(request, env, { ok: true });
}

/** Échappe une chaîne pour insertion sûre dans du HTML. */
function echapperHtml(valeur) {
  return String(valeur == null ? '' : valeur)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Normalise le paramètre `?chemin=` d'un dossier partagé en chemin relatif.
 * Renvoie null si le chemin contient un segment interdit ("." ou "..").
 */
function cheminRelatifPartage(brut) {
  const morceaux = String(brut == null ? '/' : brut)
    .replace(/\\/g, '/')
    .split('/')
    .filter((s) => s.length > 0);
  for (const morceau of morceaux) {
    if (morceau === '.' || morceau === '..' || /[\x00-\x1f\x7f]/.test(morceau)) return null;
  }
  return morceaux.length ? '/' + morceaux.join('/') : '/';
}

/** Taille lisible pour la page publique d'un dossier. */
function formaterTaillePartage(octets) {
  const n = Math.max(0, Number(octets) || 0);
  if (n < 1024) return `${n} o`;
  const ko = n / 1024;
  if (ko < 1024) return `${ko.toFixed(ko < 10 ? 1 : 0).replace('.', ',')} Ko`;
  const mo = ko / 1024;
  if (mo < 1024) return `${mo.toFixed(mo < 10 ? 1 : 0).replace('.', ',')} Mo`;
  const go = mo / 1024;
  return `${go.toFixed(go < 10 ? 1 : 0).replace('.', ',')} Go`;
}

/** Réponse 404 nue pour un lien de partage inexistant, révoqué ou supprimé. */
function reponse404Publique(request, env) {
  const headers = enTetesSecurite();
  headers.set('Content-Type', 'text/plain; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  appliquerCors(request, env, headers);
  return new Response('404 — introuvable', { status: 404, headers });
}

/** Traduit le statut du contexte de partage en réponse publique. */
function reponseErreurContextePublic(request, env, ctx) {
  if (ctx.status === 404) return reponse404Publique(request, env);
  return json(request, env, { error: ctx.message }, ctx.status);
}

/** Charge un partage public encore actif et son élément cible (fichier ou dossier). */
async function contextePartagePublic(env, token) {
  if (!/^[a-f0-9]{32,64}$/.test(token || '')) {
    return { status: 404 };
  }
  const partage = await db.shareParToken(env, token);
  if (!partage || partage.fields.revoque) {
    return { status: 404 };
  }
  const expireLe = partage.fields.expireLe;
  // expireLe vide = lien sans expiration ("jamais").
  if (expireLe && Date.parse(expireLe) < Date.now()) {
    return { status: 410, message: 'Ce lien a expiré.' };
  }
  const idFichier = partage.fields.fichier;
  if (!idFichier) return { status: 404 };
  const { record: cible, erreur } = await db.lire(env, 'files', idFichier);
  if (erreur || !cible || cible.fields.supprimeLe) {
    return { status: 404 };
  }
  return { partage, cible };
}

/** Vrai si le partage autorise la modification (fichier ou dossier). */
function partageEstModifiable(ctx) {
  return Boolean(ctx && ctx.partage && ctx.partage.fields.modifiable);
}

/**
 * Fichier ciblé par une opération publique, uniquement s'il appartient au
 * partage : le fichier partagé lui-même, ou un fichier strictement contenu
 * dans le dossier partagé (anti-IDOR et anti-traversée).
 */
async function fichierDansPartage(env, ctx, id) {
  if (!/^rec[\w]+$/.test(String(id || ''))) return null;
  const cible = ctx.cible;
  if (cible.fields.type !== TYPE_DOSSIER) {
    return id === cible.id ? cible : null;
  }
  const { record: fichier, erreur } = await db.lire(env, 'files', id);
  if (erreur || !fichier || fichier.fields.supprimeLe) return null;
  if (fichier.fields.proprietaire !== cible.fields.proprietaire
    || fichier.fields.type === TYPE_DOSSIER) return null;
  const racine = cheminComplet(cible);
  const cheminFichier = cheminComplet(fichier);
  if (!cheminFichier.startsWith(racine + '/')) return null;
  return fichier;
}

/** En-têtes d'une page HTML publique (CSP dédiée). */
function enTetesPagePublique(request, env, csp) {
  const headers = enTetesSecurite();
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'private, no-store');
  headers.set('Content-Security-Policy', csp);
  appliquerCors(request, env, headers);
  return headers;
}

const CSP_PAGE_EDITABLE = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; child-src 'self' blob:; frame-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** Accès public par token (aucune session). Vérifie expiration + révocation. */
async function handlerLienPublic(request, env, token, url) {
  const ctx = await contextePartagePublic(env, token);
  if (ctx.status) return reponseErreurContextePublic(request, env, ctx);
  const { cible } = ctx;
  const modifiable = partageEstModifiable(ctx);
  if (cible.fields.type === TYPE_DOSSIER) {
    return pagePubliqueDossier(request, env, token, cible, url, modifiable);
  }
  return pagePubliqueFichier(request, env, token, cible, null, modifiable);
}

/** Page HTML d'édition publique d'un fichier partagé (lien modifiable). */
async function handlerEditionPublique(request, env, token, id) {
  const ctx = await contextePartagePublic(env, token);
  if (ctx.status) return reponseErreurContextePublic(request, env, ctx);
  if (!partageEstModifiable(ctx)) {
    return json(request, env, { error: 'Ce lien ne permet pas la modification.' }, 403);
  }
  const fichier = await fichierDansPartage(env, ctx, id);
  if (!fichier) return reponse404Publique(request, env);
  let retour = null;
  if (ctx.cible.fields.type === TYPE_DOSSIER) {
    const racine = cheminComplet(ctx.cible);
    const parent = fichier.fields.chemin || '/';
    const rel = parent === racine
      ? '/'
      : (parent.startsWith(racine + '/') ? parent.slice(racine.length) : '/');
    retour = `/api/s/${token}?chemin=${encodeURIComponent(rel)}`;
  }
  return pagePubliqueEditeur(request, env, token, fichier, retour);
}

/** Téléchargement public d'un fichier autorisé par le partage. */
async function handlerFichierPublic(request, env, token, id) {
  const ctx = await contextePartagePublic(env, token);
  if (ctx.status) return reponseErreurContextePublic(request, env, ctx);
  const fichier = await fichierDansPartage(env, ctx, id);
  if (!fichier) return reponse404Publique(request, env);
  return servirObjet(request, env, fichier, 'attachment');
}

/** Lecture publique du contenu d'un fichier partagé modifiable. */
async function handlerContenuPublic(request, env, token, id) {
  const ctx = await contextePartagePublic(env, token);
  if (ctx.status) return reponseErreurContextePublic(request, env, ctx);
  if (!partageEstModifiable(ctx)) {
    return json(request, env, { error: 'Ce lien ne permet pas la modification.' }, 403);
  }
  const fichier = await fichierDansPartage(env, ctx, id);
  if (!fichier) return reponse404Publique(request, env);
  return servirObjet(request, env, fichier, 'inline');
}

/** Enregistrement public du contenu d'un fichier partagé modifiable. */
async function handlerEnregistrerContenuPublic(request, env, token, id) {
  const ctx = await contextePartagePublic(env, token);
  if (ctx.status) return reponseErreurContextePublic(request, env, ctx);
  if (!partageEstModifiable(ctx)) {
    return json(request, env, { error: 'Ce lien ne permet pas la modification.' }, 403);
  }
  const fichier = await fichierDansPartage(env, ctx, id);
  if (!fichier) return reponse404Publique(request, env);
  if (estPresentationPowerPoint(fichier.fields.nom, fichier.fields.type)) {
    return json(request, env, { error: 'Les présentations PowerPoint sont en lecture seule et ne peuvent pas être modifiées.' }, 403);
  }
  if (extensionInterdite(fichier.fields.nom)) {
    return json(request, env, { error: 'Extension non autorisée.' }, 415);
  }
  const max = maxFichierOctets(env);
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > max) {
    return json(request, env, { error: `Fichier trop volumineux (${formaterOctets(max)} maximum).` }, 413);
  }
  const abs = stockage.cheminAbsoluFichier(env, fichier.fields.chemin || '/', fichier.fields.nom);
  let resultat;
  try {
    resultat = await stockage.ecrireFluxFichier(abs, request.body, { max });
  } catch (err) {
    if (err && err.message === 'FICHIER_TROP_GROS') {
      return json(request, env, { error: `Fichier trop volumineux (${formaterOctets(max)} maximum).` }, 413);
    }
    console.error('Erreur écriture contenu public:', err);
    return json(request, env, { error: "Échec de l'enregistrement. Réessaie." }, 502);
  }
  const maj = await db.maj(env, 'files', fichier.id, {
    taille: resultat.taille,
    cleStockage: 'disque'
  });
  if (maj.erreur) {
    return json(request, env, { error: 'Enregistrement impossible.' }, statutDepuisErreur(maj.erreur));
  }
  await transcodage.supprimerCacheFichier(env, fichier.id).catch(() => {});
  return json(request, env, { ok: true, fichier: filePublic(maj.record) });
}

/** Page HTML de lecture publique d'un fichier partagé (lecture seule ou modifiable). */
async function handlerVuePublique(request, env, token, id) {
  const ctx = await contextePartagePublic(env, token);
  if (ctx.status) return reponseErreurContextePublic(request, env, ctx);
  const fichier = await fichierDansPartage(env, ctx, id);
  if (!fichier) return reponse404Publique(request, env);
  let retour = null;
  if (ctx.cible.fields.type === TYPE_DOSSIER) {
    const racine = cheminComplet(ctx.cible);
    const parent = fichier.fields.chemin || '/';
    const rel = parent === racine
      ? '/'
      : (parent.startsWith(racine + '/') ? parent.slice(racine.length) : '/');
    retour = `/api/s/${token}?chemin=${encodeURIComponent(rel)}`;
  }
  return pagePubliqueFichier(request, env, token, fichier, retour, partageEstModifiable(ctx));
}

/** Envoi public d'un fichier dans un dossier partagé modifiable. */
async function handlerUploadPublic(request, env, token, url) {
  const ctx = await contextePartagePublic(env, token);
  if (ctx.status) return reponseErreurContextePublic(request, env, ctx);
  if (!partageEstModifiable(ctx)) {
    return json(request, env, { error: 'Ce lien ne permet pas la modification.' }, 403);
  }
  const dossier = ctx.cible;
  if (dossier.fields.type !== TYPE_DOSSIER) {
    return json(request, env, { error: 'Ce partage ne permet pas l’envoi de fichiers.' }, 400);
  }
  const relatif = cheminRelatifPartage(url.searchParams.get('chemin'));
  if (relatif === null) return json(request, env, { error: 'Dossier introuvable.' }, 404);
  const ownerId = dossier.fields.proprietaire;
  const racine = cheminComplet(dossier);
  const cheminCible = relatif === '/' ? racine : `${racine}${relatif}`;
  if (cheminCible !== racine && !cheminCible.startsWith(racine + '/')) {
    return json(request, env, { error: 'Dossier introuvable.' }, 404);
  }
  if (cheminCible !== racine) {
    const sousDossier = await db.dossierParChemin(env, ownerId, cheminCible, TYPE_DOSSIER);
    if (!sousDossier) return json(request, env, { error: 'Dossier introuvable.' }, 404);
  }
  const nomBrut = url.searchParams.get('nom');
  if (!nomBrut || !String(nomBrut).trim()) {
    return json(request, env, { error: 'Nom de fichier manquant.' }, 400);
  }
  const nomPropre = assainirNom(nomBrut);
  if (extensionInterdite(nomPropre)) {
    return json(request, env, { error: 'Extension non autorisée.' }, 415);
  }
  const typeFourni = url.searchParams.get('type') || request.headers.get('Content-Type') || '';
  const type = mimeDepuisNom(nomPropre, typeFourni);
  const nomFinal = await nomDisponible(env, { id: ownerId }, cheminCible, nomPropre);
  const abs = stockage.cheminAbsoluFichier(env, cheminCible, nomFinal);
  const max = maxFichierOctets(env);
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > max) {
    return json(request, env, { error: `Fichier trop volumineux (${formaterOctets(max)} maximum).` }, 413);
  }
  // Contrôles AVANT écriture : stockage présent, place libre, quota du compte.
  const dispo = await stockage.disqueDisponible(env);
  if (!dispo.ok) {
    return json(request, env, { error: `Stockage indisponible : ${dispo.raison}` }, 507);
  }
  const disque = await stockage.infosDisque(env);
  if (disque && len > 0 && len > disque.libreOctets) {
    return json(request, env, {
      error: `Disque plein : il reste ${formaterOctets(disque.libreOctets)} libres.`
    }, 507);
  }
  const { record: proprietaire } = await db.lire(env, 'users', ownerId);
  if (!proprietaire) return json(request, env, { error: 'Compte introuvable.' }, 404);
  const plafond = await quotaOctets(env, { quotaMo: Number(proprietaire.fields.quotaMo) || 0 });
  const utilise = await db.tailleUtilisee(env, ownerId);
  if (plafond > 0 && len > 0 && utilise + len > plafond) {
    return json(request, env, {
      error: `Espace de stockage insuffisant (${formaterOctets(plafond)} maximum).`
    }, 413);
  }
  let resultat;
  try {
    resultat = await stockage.ecrireFluxFichier(abs, request.body, { max });
  } catch (err) {
    if (err && err.message === 'FICHIER_TROP_GROS') {
      return json(request, env, { error: `Fichier trop volumineux (${formaterOctets(max)} maximum).` }, 413);
    }
    console.error('Erreur écriture envoi public:', err);
    return json(request, env, { error: "Échec de l'envoi sur le disque." }, 502);
  }
  if (plafond > 0 && utilise + resultat.taille > plafond) {
    await stockage.supprimer(abs).catch(() => {});
    return json(request, env, {
      error: `Espace de stockage insuffisant (${formaterOctets(plafond)} maximum).`
    }, 413);
  }
  const { record, erreur, message } = await db.creer(env, 'files', {
    nom: nomFinal,
    chemin: cheminCible,
    taille: resultat.taille,
    type,
    proprietaire: ownerId,
    cleStockage: 'disque'
  });
  if (erreur) {
    await stockage.supprimer(abs).catch(() => {});
    return json(request, env, { error: message || 'Enregistrement impossible.' }, statutDepuisErreur(erreur));
  }
  return json(request, env, { fichier: filePublic(record) }, 201);
}

/** Page HTML d'édition d'un fichier partagé (lien modifiable). */
async function pagePubliqueEditeur(request, env, token, fichier, retour) {
  return pagePubliqueFichier(request, env, token, fichier, retour, true);
}

/** Page HTML publique d'un fichier partagé : éditeur ou lecteur selon le lien. */
async function pagePubliqueFichier(request, env, token, fichier, retour, modifiable) {
  const nom = fichier.fields.nom || 'fichier';
  const mode = modifiable ? 'editeur' : 'lecteur';
  const lienRetour = retour
    ? `<a class="gc-retour" href="${echapperHtml(retour)}">← Retour au dossier</a>`
    : '';
  const urlTelechargement = `/api/s/${encodeURIComponent(token)}/file/${encodeURIComponent(fichier.id)}`;
  const boutonEnregistrer = modifiable
    ? '<button type="button" class="gc-bouton" id="gc-enregistrer" disabled>Enregistrer</button>'
    : '';
  const sousTitre = modifiable ? 'Fichier partagé · modifiable' : 'Fichier partagé · lecture seule';
  const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${echapperHtml(nom)} — GiveCloud</title>
<link rel="stylesheet" href="/vendor/fonts/fonts.css">
<link rel="stylesheet" href="/css/documents.css?v=20261230-5">
<link rel="stylesheet" href="/css/partage-public.css?v=20261230-2">
</head>
<body class="gc-corps">
<div id="gc-partage" class="gc-partage" data-mode="${mode}" data-token="${echapperHtml(token)}" data-id="${echapperHtml(fichier.id)}" data-nom="${echapperHtml(nom)}" data-type="${echapperHtml(fichier.fields.type || '')}">
  <header class="gc-entete">
    <div class="gc-marque">☁ GiveCloud</div>
    <h1>${echapperHtml(nom)}</h1>
    <p class="gc-sous-titre">${sousTitre}</p>
    ${lienRetour}
  </header>
  <div class="gc-barre">
    ${boutonEnregistrer}
    <a class="gc-bouton gc-secondaire" href="${echapperHtml(urlTelechargement)}">Télécharger</a>
    <span class="gc-etat" id="gc-etat" role="status"></span>
  </div>
  <main class="gc-contenu" id="gc-editeur">Chargement…</main>
  <footer class="gc-pied">Partagé via GiveCloud</footer>
</div>
<script src="/js/documents.js?v=20261230-8" defer></script>
<script src="/js/partage-public.js?v=20261230-5" defer></script>
</body>
</html>`;
  const headers = enTetesPagePublique(request, env, CSP_PAGE_EDITABLE);
  return new Response(html, { status: 200, headers });
}

/** Page HTML d'un dossier partagé (lecture seule sans JS, ou modifiable avec envoi). */
async function pagePubliqueDossier(request, env, token, dossier, url, modifiable = false) {
  const ownerId = dossier.fields.proprietaire;
  const racine = cheminComplet(dossier);
  const relatif = cheminRelatifPartage(url.searchParams.get('chemin'));
  if (relatif === null) return json(request, env, { error: 'Dossier introuvable.' }, 404);
  const cheminCible = relatif === '/' ? racine : `${racine}${relatif}`;
  if (cheminCible !== racine && !cheminCible.startsWith(racine + '/')) {
    return json(request, env, { error: 'Dossier introuvable.' }, 404);
  }
  if (cheminCible !== racine) {
    const sousDossier = await db.dossierParChemin(env, ownerId, cheminCible, TYPE_DOSSIER);
    if (!sousDossier) return json(request, env, { error: 'Dossier introuvable.' }, 404);
  }
  const elements = await db.fichiersDossier(env, ownerId, cheminCible, 'nom', 'asc');
  elements.sort((a, b) => {
    const da = a.fields.type === TYPE_DOSSIER ? 0 : 1;
    const dbb = b.fields.type === TYPE_DOSSIER ? 0 : 1;
    if (da !== dbb) return da - dbb;
    return String(a.fields.nom || '').localeCompare(String(b.fields.nom || ''), 'fr', { sensitivity: 'base' });
  });

  const base = `/api/s/${token}`;
  const segments = relatif === '/' ? [] : relatif.slice(1).split('/');
  const titre = segments.length ? segments[segments.length - 1] : dossier.fields.nom;
  const lienChemin = (rel) => `${base}?chemin=${encodeURIComponent(rel)}`;

  const filsAriane = [
    `<a href="${echapperHtml(lienChemin('/'))}">${echapperHtml(dossier.fields.nom)}</a>`
  ];
  let cumul = '';
  for (const segment of segments) {
    cumul += '/' + segment;
    filsAriane.push(`<a href="${echapperHtml(lienChemin(cumul))}">${echapperHtml(segment)}</a>`);
  }
  const filHtml = filsAriane.join('<span class="sep" aria-hidden="true">›</span>');
  const parentHtml = segments.length
    ? `<a class="parent" href="${echapperHtml(lienChemin(segments.length === 1 ? '/' : '/' + segments.slice(0, -1).join('/')))}">← Dossier parent</a>`
    : '';

  const lignes = elements.map((rec) => {
    const nom = rec.fields.nom || '';
    if (rec.fields.type === TYPE_DOSSIER) {
      const relEnfant = relatif === '/' ? '/' + nom : relatif + '/' + nom;
      const href = echapperHtml(lienChemin(relEnfant));
      return `<tr>
        <td class="nom"><a href="${href}"><span class="ico" aria-hidden="true">📁</span>${echapperHtml(nom)}</a></td>
        <td class="taille">—</td>
        <td class="action"><a class="bouton" href="${href}">Ouvrir</a></td>
      </tr>`;
    }
    const href = echapperHtml(`${base}/file/${encodeURIComponent(rec.id)}`);
    const hrefVue = echapperHtml(`${base}/view/${encodeURIComponent(rec.id)}`);
    const hrefEdition = echapperHtml(`${base}/edit/${encodeURIComponent(rec.id)}`);
    const hrefNom = modifiable ? hrefEdition : hrefVue;
    const actionsFichier = modifiable
      ? `<div class="actions-fichier"><a class="bouton" href="${hrefEdition}">Modifier</a><a class="bouton bouton-secondaire" href="${href}">Télécharger</a></div>`
      : `<div class="actions-fichier"><a class="bouton" href="${hrefVue}">Ouvrir</a><a class="bouton bouton-secondaire" href="${href}">Télécharger</a></div>`;
    return `<tr>
      <td class="nom"><a href="${hrefNom}"><span class="ico" aria-hidden="true">📄</span>${echapperHtml(nom)}</a></td>
      <td class="taille">${echapperHtml(formaterTaillePartage(rec.fields.taille))}</td>
      <td class="action">${actionsFichier}</td>
    </tr>`;
  }).join('\n');

  const contenuHtml = elements.length
    ? `<table>
        <thead><tr><th>Nom</th><th>Taille</th><th class="action">Action</th></tr></thead>
        <tbody>${lignes}</tbody>
      </table>`
    : '<p class="vide">Ce dossier est vide.</p>';
  const nb = elements.length;
  const sousTitre = `${nb} élément${nb > 1 ? 's' : ''}${modifiable ? ' · modifiable' : ''}`;
  const zoneEnvoi = modifiable
    ? `<section class="envoi" id="gc-envoi" data-token="${echapperHtml(token)}" data-chemin="${echapperHtml(relatif)}">
      <h2>Ajouter des fichiers</h2>
      <p class="aide">Les fichiers envoyés seront ajoutés dans ce dossier.</p>
      <div class="envoi-ligne">
        <input type="file" id="gc-fichiers" multiple>
        <button type="button" class="bouton" id="gc-envoyer">Envoyer</button>
      </div>
      <p class="etat-envoi" id="gc-etat-envoi" role="status"></p>
    </section>`
    : '';
  const scriptModifiable = modifiable
    ? '<script src="/js/partage-public.js?v=20261230-5"></script>\n'
    : '';
  const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${echapperHtml(titre)} — GiveCloud</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:#f4f5fb;color:#11111c;font:16px/1.5 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
.carte{max-width:920px;margin:0 auto;padding:32px 20px 48px}
.entete{margin-bottom:20px}
.marque{font-size:.78rem;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#4a4a68}
h1{margin:8px 0 4px;font-size:clamp(1.7rem,4vw,2.4rem);line-height:1.1;word-break:break-word}
.sous-titre{margin:0;color:#5b5b76;font-size:.92rem}
.fil{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:18px 0;font-size:.92rem}
.fil a{color:#0000f2;text-decoration:none}
.fil a:hover{text-decoration:underline}
.sep{color:#9a9ab4}
.barre{min-height:30px;margin-bottom:8px}
.parent{font-size:.9rem;color:#0000f2;text-decoration:none}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e2e2ee;border-radius:14px;overflow:hidden;box-shadow:0 10px 30px rgba(10,10,30,.06)}
th,td{padding:13px 16px;text-align:left;border-bottom:1px solid #ececf6;vertical-align:middle}
th{font-size:.75rem;text-transform:uppercase;letter-spacing:.08em;color:#5b5b76;background:#f8f8fd}
tr:last-child td{border-bottom:0}
tbody tr:hover{background:#f8f8ff}
.nom a{display:inline-flex;align-items:center;gap:10px;color:#11111c;text-decoration:none;font-weight:600;word-break:break-word}
.nom a:hover{color:#0000f2}
.ico{flex:none}
.taille{width:110px;color:#5b5b76;white-space:nowrap;font-variant-numeric:tabular-nums}
.action{width:190px;text-align:right}
th.action{text-align:right}
.bouton{display:inline-block;padding:7px 12px;border-radius:8px;background:#0000f2;color:#fff;text-decoration:none;font-size:.85rem;font-weight:600;white-space:nowrap;border:0;cursor:pointer;font-family:inherit}
.bouton:hover{background:#00009e}
.bouton-secondaire{background:#fff;color:#0000f2;border:1px solid #c7c7e6}
.bouton-secondaire:hover{background:#f0f0ff}
.actions-fichier{display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap}
.envoi{margin-top:22px;padding:18px;background:#fff;border:1px solid #e2e2ee;border-radius:14px;box-shadow:0 10px 30px rgba(10,10,30,.06)}
.envoi h2{margin:0 0 6px;font-size:1.05rem}
.envoi .aide{margin:0 0 12px;color:#5b5b76;font-size:.88rem}
.envoi-ligne{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.envoi-ligne input[type=file]{flex:1;min-width:200px;font-size:.9rem}
.envoi .bouton[disabled]{opacity:.55;cursor:wait}
.etat-envoi{margin:10px 0 0;min-height:1.2em;font-size:.86rem;color:#5b5b76}
.vide{padding:36px 20px;text-align:center;color:#5b5b76;background:#fff;border:1px dashed #d5d5e5;border-radius:14px}
footer{margin-top:28px;text-align:center;color:#8a8aa2;font-size:.8rem}
@media (max-width:560px){.carte{padding:22px 14px 36px}th,td{padding:11px 12px}.taille{width:76px}td.action{width:auto}.bouton{padding:6px 9px;font-size:.78rem}}
@media (prefers-color-scheme:dark){body{background:#080812;color:#f0f0f8}.sous-titre,.taille,th,footer{color:#a5a5be}h1{color:#f0f0f8}.nom a{color:#f0f0f8}.nom a:hover,.fil a,.parent{color:#8f8fff}table{background:#12121f;border-color:#27273a;box-shadow:none}th{background:#18182a;color:#b4b4cc}th,td{border-color:#232338}tbody tr:hover{background:#18182b}.vide{background:#12121f;border-color:#2e2e45;color:#a5a5be}.bouton{background:#3d3dff}.bouton:hover{background:#5c5cff}.bouton-secondaire{background:#12121f;color:#8f8fff;border-color:#3a3a5e}.bouton-secondaire:hover{background:#1a1a30}.envoi{background:#12121f;border-color:#27273a;box-shadow:none}.envoi .aide,.etat-envoi{color:#a5a5be}.envoi-ligne input[type=file]{color:#f0f0f8}}
</style>
</head>
<body>
<main class="carte">
  <header class="entete">
    <div class="marque">☁ GiveCloud</div>
    <h1>${echapperHtml(titre)}</h1>
    <p class="sous-titre">Dossier partagé · ${echapperHtml(sousTitre)}</p>
  </header>
  <nav class="fil" aria-label="Fil d’Ariane">${filHtml}</nav>
  <div class="barre">${parentHtml}</div>
  ${contenuHtml}
  ${zoneEnvoi}
</main>
<footer>Partagé via GiveCloud</footer>
${scriptModifiable}</body>
</html>`;
  const csp = modifiable
    ? CSP_PAGE_EDITABLE
    : "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
  const headers = enTetesPagePublique(request, env, csp);
  return new Response(html, { status: 200, headers });
}

// ───────────────────────── Router ─────────────────────────

async function routerApi(request, env, url, ctx) {
  const methode = request.method.toUpperCase();
  const chemin = url.pathname;
  const origine = url.origin;

  // OPTIONS = préflight CORS (réponses Allow-* uniquement pour ALLOWED_ORIGIN)
  if (methode === 'OPTIONS') {
    const headers = enTetesSecurite();
    if (origineAutorisee(request, env)) {
      headers.set('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
      headers.set('Access-Control-Allow-Headers', 'Content-Type, Content-Range');
      headers.set('Access-Control-Max-Age', '600');
    }
    appliquerCors(request, env, headers);
    return new Response(null, { status: 204, headers });
  }

  // Protection CSRF : toute écriture doit venir de la même origine.
  if (!['GET', 'HEAD', 'OPTIONS'].includes(methode) && !verifierMemeOrigine(request, env)) {
    return json(request, env, { error: 'Origine non autorisée.' }, 403);
  }

  // ── Routes publiques ──
  if (chemin === '/api/health' && methode === 'GET') {
    // maxFichierOctets permet au front d'afficher la vraie limite ;
    // disque : état du disque de stockage (présent / absent, place libre).
    const disque = await stockage.infosDisque(env);
    const dispo = await stockage.disqueDisponible(env);
    return json(request, env, {
      ok: true,
      service: 'givecloud-api',
      maxFichierOctets: maxFichierOctets(env),
      disque: disque
        ? {
          racine: disque.racine,
          totalOctets: disque.totalOctets,
          libreOctets: disque.libreOctets
        }
        : null,
      stockageOk: dispo.ok,
      stockageMessage: dispo.ok ? '' : dispo.raison
    });
  }
  if (chemin === '/api/auth/register' && methode === 'POST') return handlerRegister(request, env);
  if (chemin === '/api/auth/login' && methode === 'POST') return handlerLogin(request, env);
  if (chemin === '/api/auth/logout' && methode === 'POST') return handlerLogout(request, env);
  if (chemin.startsWith('/api/s/')) {
    let mPublic = chemin.match(/^\/api\/s\/([a-f0-9]{32,64})\/file\/(rec[\w]+)\/content$/);
    if (mPublic && methode === 'GET') return handlerContenuPublic(request, env, mPublic[1], mPublic[2]);
    if (mPublic && methode === 'PUT') return handlerEnregistrerContenuPublic(request, env, mPublic[1], mPublic[2]);
    mPublic = chemin.match(/^\/api\/s\/([a-f0-9]{32,64})\/upload$/);
    if (mPublic && methode === 'PUT') return handlerUploadPublic(request, env, mPublic[1], url);
    mPublic = chemin.match(/^\/api\/s\/([a-f0-9]{32,64})\/edit\/(rec[\w]+)$/);
    if (mPublic && methode === 'GET') return handlerEditionPublique(request, env, mPublic[1], mPublic[2]);
    mPublic = chemin.match(/^\/api\/s\/([a-f0-9]{32,64})\/view\/(rec[\w]+)$/);
    if (mPublic && methode === 'GET') return handlerVuePublique(request, env, mPublic[1], mPublic[2]);
    mPublic = chemin.match(/^\/api\/s\/([a-f0-9]{32,64})\/file\/(rec[\w]+)$/);
    if (mPublic && methode === 'GET') return handlerFichierPublic(request, env, mPublic[1], mPublic[2]);
    mPublic = chemin.match(/^\/api\/s\/([a-f0-9]{32,64})$/);
    if (mPublic && methode === 'GET') return handlerLienPublic(request, env, mPublic[1], url);
    if (methode === 'GET') return handlerLienPublic(request, env, chemin.slice(7), url);
    return json(request, env, { error: 'Route inconnue.' }, 404);
  }

  // ── Routes authentifiées : la session est vérifiée UNE fois, puis chaque
  //    route fichier revérifie le propriétaire (anti-IDOR en profondeur) ──
  const utilisateur = await utilisateurCourant(request, env);
  if (!utilisateur) {
    return json(request, env, { error: 'Session expirée ou absente.' }, 401);
  }
  // Espace de stockage partagé (propriétaire principal) pour toutes les
  // opérations sur les fichiers, dossiers, corbeille, partages et quota.
  const espace = await utilisateurEspace(env, utilisateur);

  // Compte « lecteur » : lecture seule + gestion de son propre compte/design.
  if (!estAdmin(utilisateur)) {
    const ecrituresAutorisees = new Set([
      'PATCH /api/auth/me',
      'POST /api/auth/password',
      'PUT /api/preferences/apparence'
    ]);
    const preparationLecture = /^\/api\/files\/rec[\w]+\/stream\/prepare$/.test(chemin);
    if (!['GET', 'HEAD', 'OPTIONS'].includes(methode)
      && !ecrituresAutorisees.has(methode + ' ' + chemin)
      && !(methode === 'POST' && preparationLecture)) {
      return json(request, env, { error: 'Action réservée à l’administrateur.' }, 403);
    }
    if (chemin.startsWith('/api/trash')
      || chemin.startsWith('/api/shares')
      || chemin.startsWith('/api/admin')) {
      return json(request, env, { error: 'Action réservée à l’administrateur.' }, 403);
    }
  }

  if (chemin === '/api/auth/me' && methode === 'GET') return handlerMe(request, env, utilisateur);
  if (chemin === '/api/auth/me' && methode === 'PATCH') return handlerMajProfil(request, env, utilisateur);
  if (chemin === '/api/auth/password' && methode === 'POST') return handlerChangerMotDePasse(request, env, utilisateur);
  if (chemin === '/api/preferences/apparence' && methode === 'PUT') return handlerEnregistrerApparence(request, env, utilisateur);
  if (chemin === '/api/quota' && methode === 'GET') return handlerQuota(request, env, espace);
  if (chemin === '/api/files' && methode === 'GET') return handlerListerFichiers(request, env, espace, url, ctx);
  if (chemin === '/api/files/upload' && methode === 'POST') return handlerDemanderUpload(request, env, espace, url);
  if (chemin === '/api/files/finalize' && methode === 'POST') return handlerFinaliserUpload(request, env, espace);
  // Réception des octets : le corps de la requête est écrit sur le disque.
  const mUpload = chemin.match(/^\/api\/upload\/([a-f0-9]{32,64})$/);
  if (chemin === '/api/uploads' && methode === 'GET') return handlerListerEnvois(request, env, espace);
  if (mUpload && methode === 'PUT') return handlerRecevoirUpload(request, env, espace, mUpload[1]);
  if (mUpload && methode === 'GET') return handlerEtatEnvoi(request, env, espace, mUpload[1]);
  if (mUpload && methode === 'DELETE') return handlerAnnulerEnvoi(request, env, espace, mUpload[1]);
  if (chemin === '/api/trash' && methode === 'GET') return handlerCorbeille(request, env, espace);
  if (chemin === '/api/trash/vider' && methode === 'POST') return handlerViderCorbeille(request, env, espace);
  if (chemin === '/api/folders' && methode === 'POST') return handlerCreerDossier(request, env, espace);
  if (chemin === '/api/shares' && methode === 'GET') return handlerListerPartages(request, env, espace);
  if (chemin === '/api/shares' && methode === 'POST') return handlerCreerPartage(request, env, espace, origine);

  if (chemin === '/api/admin/users' && methode === 'GET') {
    return handlerListerUtilisateurs(request, env, utilisateur);
  }
  if (chemin === '/api/admin/users' && methode === 'POST') {
    return handlerCreerUtilisateur(request, env, utilisateur);
  }

  // Routes avec ID
  let m = chemin.match(/^\/api\/files\/(rec[\w]+)\/media$/);
  if (m && methode === 'GET') return handlerInfosMedia(request, env, espace, m[1]);
  m = chemin.match(/^\/api\/files\/(rec[\w]+)\/stream\/prepare$/);
  if (m && methode === 'POST') return handlerPreparerLecture(request, env, espace, m[1], url);
  m = chemin.match(/^\/api\/files\/(rec[\w]+)\/stream\/status$/);
  if (m && methode === 'GET') return handlerEtatLecture(request, env, espace, m[1], url);
  m = chemin.match(/^\/api\/files\/(rec[\w]+)\/stream$/);
  if (m && methode === 'GET') return handlerFluxLecture(request, env, espace, m[1], url);
  m = chemin.match(/^\/api\/files\/(rec[\w]+)\/subtitles\/(\d+)$/);
  if (m && methode === 'GET') return handlerSousTitre(request, env, espace, m[1], m[2]);
  m = chemin.match(/^\/api\/files\/(rec[\w]+)\/download$/);
  if (m && methode === 'GET') return handlerTelecharger(request, env, espace, m[1]);
  m = chemin.match(/^\/api\/files\/(rec[\w]+)\/preview$/);
  if (m && methode === 'GET') return handlerApercu(request, env, espace, m[1]);
  m = chemin.match(/^\/api\/files\/(rec[\w]+)\/content$/);
  if (m && methode === 'GET') return handlerContenu(request, env, espace, m[1]);
  if (m && methode === 'PUT') return handlerEnregistrerContenu(request, env, espace, m[1]);
  m = chemin.match(/^\/api\/files\/(rec[\w]+)\/document$/);
  if (m && methode === 'PUT') return handlerEnregistrerDocument(request, env, espace, m[1]);
  m = chemin.match(/^\/api\/files\/(rec[\w]+)\/restore$/);
  if (m && methode === 'POST') return handlerRestaurer(request, env, espace, m[1]);
  m = chemin.match(/^\/api\/files\/(rec[\w]+)$/);
  if (m && methode === 'PATCH') return handlerModifierFichier(request, env, espace, m[1]);
  if (m && methode === 'DELETE') return handlerSupprimerFichier(request, env, espace, m[1], url.searchParams.get('definitif') === '1');
  m = chemin.match(/^\/api\/shares\/(rec[\w]+)$/);
  if (m && methode === 'DELETE') return handlerRevoquerPartage(request, env, espace, m[1]);

  return json(request, env, { error: 'Route inconnue.' }, 404);
}

// ───────────────────────── Point d'entrée (Node.js) ─────────────────────────
// Utilisé par server.js. `config` = les variables d'environnement
// lues dans le fichier .env (BASE_DONNEES, STOCKAGE_RACINE,
// COMPTE_IDENTIFIANT, COMPTE_MOT_DE_PASSE, SESSION_SECRET…).

/** Traite une requête Web (Request) et renvoie une Response. */
export async function gererRequete(request, config) {
  const url = new URL(request.url);
  try {
    return await routerApi(request, config, url, null);
  } catch (err) {
    // Messages d'erreur génériques : jamais de détail interne côté client.
    if (err && (err.message === 'JSON_INVALIDE' || err.message === 'PAYLOAD_TROP_GROS')) {
      return json(request, config, { error: 'Requête invalide.' }, 400);
    }
    if (err && err.message === 'TYPE_INVALIDE') {
      return json(request, config, { error: 'Type de requête non pris en charge.' }, 415);
    }
    console.error('Erreur interne:', err);
    return json(request, config, { error: 'Erreur interne.' }, 500);
  }
}
