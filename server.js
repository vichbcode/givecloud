// ═══════════════════════════════════════════════════════════════
// GiveCloud — serveur auto-hébergé (Node.js, zéro dépendance)
// ═══════════════════════════════════════════════════════════════
// UN SEUL programme fait tout :
//   • sert le front statique (frontend/) ;
//   • sert l'API (/api/*) via lib/app.js ;
//   • écrit les fichiers sur le DISQUE du serveur (lib/disque.js) ;
//   • garde les métadonnées dans un fichier SQLite local (lib/sqlite.js).
//
// AUCUN service externe : ni base cloud, ni stockage objet, ni CDN
// obligatoire. L'accès depuis l'extérieur se fait par un TUNNEL
// (Cloudflare Tunnel, Tailscale, ou un reverse proxy devant ce serveur).
//
// Démarrage :
//   node server.js            → http://0.0.0.0:8080
//   PORT=9000 node server.js  → autre port
//   HTTPS_CERT=cert.pem HTTPS_KEY=key.pem node server.js → HTTPS direct
//   PUBLIC_PORT=8081 node server.js → port public filtré (liens de partage
//                                     uniquement), destiné à Tailscale Funnel
// ═══════════════════════════════════════════════════════════════

import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { gererRequete, assurerCompteUnique, purgerEnvoisAbandonnes } from './lib/app.js';
import * as db from './lib/sqlite.js';
import * as disque from './lib/disque.js';
import { migrerStockage } from './lib/migration.js';
import { purgerCache } from './lib/transcodage.js';

const DOSSIER_RACINE = path.dirname(fileURLToPath(import.meta.url));
const DOSSIER_FRONT = path.join(DOSSIER_RACINE, 'frontend');
const FICHIER_ENV = path.join(DOSSIER_RACINE, '.env');

// ───────────────────────── Configuration ─────────────────────────

/**
 * Lit un fichier .env (format simple : CLE=valeur, # = commentaire).
 * Les guillemets sont retirés, ce qui permet les valeurs avec "#".
 * Les variables déjà présentes dans l'environnement ont la priorité.
 */
function chargerEnv(fichier) {
  let texte;
  try {
    texte = fs.readFileSync(fichier, 'utf8');
  } catch {
    return false;
  }
  for (const ligne of texte.split(/\r?\n/)) {
    const correspondance = ligne.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!correspondance) continue;
    const cle = correspondance[1];
    if (process.env[cle] !== undefined) continue;
    let valeur = correspondance[2].trim();
    if (valeur.startsWith('"') || valeur.startsWith("'")) {
      const guillemet = valeur[0];
      const fin = valeur.lastIndexOf(guillemet);
      valeur = fin > 1 ? valeur.slice(1, fin) : valeur.slice(1);
    } else {
      const commentaire = valeur.indexOf(' #');
      if (commentaire >= 0) valeur = valeur.slice(0, commentaire).trim();
    }
    process.env[cle] = valeur;
  }
  return true;
}

/** Écrit (ou met à jour) une variable dans le fichier .env. */
function ecrireEnv(cle, valeur) {
  let texte = '';
  try {
    texte = fs.readFileSync(FICHIER_ENV, 'utf8');
  } catch { /* fichier absent → on le crée */ }
  const ligne = `${cle}=${valeur}`;
  const motif = new RegExp(`^${cle}=.*$`, 'm');
  if (motif.test(texte)) {
    texte = texte.replace(motif, ligne);
  } else {
    if (texte && !texte.endsWith('\n')) texte += '\n';
    texte += ligne + '\n';
  }
  fs.writeFileSync(FICHIER_ENV, texte, 'utf8');
}

// ───────────────────────── Serveur statique ─────────────────────────

const TYPES_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
  '.wasm': 'application/wasm',
  '.map': 'application/json; charset=utf-8'
};

// CSP HTTP des pages statiques : identique aux balises <meta> des pages
// (une seule source de vérité par page pour éviter tout blocage du navigateur).
const CSP_PAGE_PUBLIQUE = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const CSP_PAGE_ADMIN = "default-src 'self'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; font-src 'self' https://fonts.gstatic.com https://cdn.jsdelivr.net; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' https://cdn.jsdelivr.net; worker-src 'self' blob: https://cdn.jsdelivr.net; child-src 'self' blob:; frame-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const CSP_PAGE_MARIANSPACE = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com; font-src 'self' https://cdnjs.cloudflare.com; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; child-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const CSP_RESSOURCE = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'";
// Les workers et chunks d'EmbedPDF sont servis comme ressources : leur CSP
// doit autoriser le worker à charger le WASM et ses chunks depuis l'origine.
const CSP_RESSOURCE_EMBEDPDF = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; connect-src 'self' blob: data:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; frame-src 'self' blob:";

function estCheminEmbedPdf(chemin) {
  return chemin.replace(/\\/g, '/').includes('/vendor/embedpdf/');
}

function cspStatique(chemin) {
  const base = path.basename(chemin).toLowerCase();
  if (base === 'app.html') return CSP_PAGE_ADMIN;
  if (base === 'login.html') return CSP_PAGE_PUBLIQUE;
  if (base === 'index.html' && chemin.split(/[\\/]/).includes('marianspace')) return CSP_PAGE_MARIANSPACE;
  if (estCheminEmbedPdf(chemin)) return CSP_RESSOURCE_EMBEDPDF;
  return CSP_RESSOURCE;
}

function enTetesStatiques(chemin) {
  const h = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'Permissions-Policy': 'accelerometer=(), autoplay=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), serial=(), usb=(), xr-spatial-tracking=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Permitted-Cross-Domain-Policies': 'none',
    'Content-Security-Policy': cspStatique(chemin)
  };
  // Aucune page ni ressource statique n'est servie depuis un cache périmé :
  // le navigateur revalide toujours avec l'ETag du serveur.
  h['Cache-Control'] = path.extname(chemin) === '.html'
    ? 'no-store'
    : 'no-cache';
  return h;
}

/** Résout un chemin d'URL vers un fichier du dossier frontend (sûr). */
function resoudreFichier(urlPath) {
  let relatif;
  try {
    relatif = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return null;
  }
  if (relatif.includes('\0') || relatif.includes('\\')) return null;
  if (relatif.endsWith('/')) relatif += 'index.html';
  if (relatif === '') relatif = '/index.html';
  // Aucun segment caché (« .env », « .git »…) ni remontée de dossier.
  const segments = relatif.split('/');
  if (segments.some((s) => s === '..' || s.startsWith('.'))) return null;
  const cible = path.resolve(DOSSIER_FRONT, '.' + path.posix.normalize(relatif));
  const prefixe = path.resolve(DOSSIER_FRONT) + path.sep;
  if (cible !== path.resolve(DOSSIER_FRONT) && !cible.startsWith(prefixe)) return null;
  return cible;
}

function repondreTexteSimple(res, status, corps, entetesSupp) {
  const entetes = {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Permitted-Cross-Domain-Policies': 'none',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
  };
  res.writeHead(status, Object.assign(entetes, entetesSupp || {}));
  res.end(corps);
}

async function servirStatique(req, res, urlPath) {
  const methode = String(req.method || '').toUpperCase();
  if (methode !== 'GET' && methode !== 'HEAD') {
    repondreTexteSimple(res, 405, '405 — méthode non autorisée', { Allow: 'GET, HEAD' });
    return;
  }
  // Plus de page d'accueil : l'arrivée sur le site mène directement au login.
  const cheminDemande = String(urlPath || '').split('?')[0];
  if (cheminDemande === '' || cheminDemande === '/' || cheminDemande === '/index.html') {
    repondreTexteSimple(res, 302, '', { Location: '/login.html' });
    return;
  }
  const fichier = resoudreFichier(urlPath);
  if (!fichier) {
    repondreTexteSimple(res, 404, '404 — introuvable');
    return;
  }
  let stat;
  try {
    stat = await fsp.stat(fichier);
    if (!stat.isFile()) {
      repondreTexteSimple(res, 404, '404 — introuvable');
      return;
    }
  } catch {
    repondreTexteSimple(res, 404, '404 — introuvable');
    return;
  }
  await envoyerFichier(req, res, fichier, stat);
}

async function envoyerFichier(req, res, fichier, stat) {
  const type = TYPES_MIME[path.extname(fichier).toLowerCase()] || 'application/octet-stream';
  const entetes = enTetesStatiques(fichier);
  entetes['Content-Type'] = type;
  const empreinte = `W/"v2-${stat.size}-${Math.floor(stat.mtimeMs)}"`;
  entetes.ETag = empreinte;
  entetes['Last-Modified'] = new Date(stat.mtimeMs).toUTCString();
  if (req.headers['if-none-match'] === empreinte) {
    res.writeHead(304, entetes);
    res.end();
    return;
  }
  entetes['Content-Length'] = String(stat.size);
  res.writeHead(200, entetes);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(fichier).pipe(res);
}

// ───────────────────────── API ─────────────────────────

/**
 * IP réelle du client : toujours issue de la socket TCP. Sur le port public
 * (derrière le proxy local Tailscale Funnel), on accepte l'IP ajoutée par le
 * proxy uniquement quand la connexion arrive de la boucle locale.
 */
function ipClientDe(req, derriereProxyLocal) {
  const brut = String((req.socket && req.socket.remoteAddress) || '');
  const boucle = brut === '127.0.0.1' || brut === '::1' || brut === '::ffff:127.0.0.1';
  if (derriereProxyLocal && boucle) {
    const xff = String(req.headers['x-forwarded-for'] || '')
      .split(',').map((s) => s.trim()).filter(Boolean);
    if (xff.length) return xff[xff.length - 1];
  }
  return brut || 'inconnu';
}

/** Convertit une requête Node en requête Web (Request). */
function versRequest(req, protocole, hote, ipClient) {
  const url = `${protocole}://${hote}${req.url}`;
  const entetes = new Headers();
  for (const [cle, valeur] of Object.entries(req.headers)) {
    if (valeur === undefined) continue;
    // Ne jamais laisser le client fournir l'en-tête d'IP de confiance.
    if (cle.toLowerCase() === 'x-givecloud-client-ip') continue;
    if (Array.isArray(valeur)) valeur.forEach((v) => entetes.append(cle, v));
    else entetes.set(cle, valeur);
  }
  entetes.set('x-givecloud-client-ip', ipClient || 'inconnu');
  const options = { method: req.method, headers: entetes };
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    // Le corps est un flux : il est lu par l'API et écrit sur le disque.
    options.body = req;
    options.duplex = 'half';
  }
  return new Request(url, options);
}

/** Écrit une Response Web dans la réponse Node (en flux, sans buffer). */
async function versReponse(reponse, res, methode) {
  res.statusCode = reponse.status;
  reponse.headers.forEach((valeur, cle) => {
    if (cle.toLowerCase() === 'set-cookie') return;
    res.setHeader(cle, valeur);
  });
  const cookies = typeof reponse.headers.getSetCookie === 'function'
    ? reponse.headers.getSetCookie()
    : (reponse.headers.get('Set-Cookie') ? [reponse.headers.get('Set-Cookie')] : []);
  if (cookies.length > 0) res.setHeader('Set-Cookie', cookies);
  if (methode === 'HEAD' || !reponse.body) {
    res.end();
    return;
  }
  // Streaming : la mémoire du serveur reste constante, même pour un
  // fichier de plusieurs gigaoctets.
  try {
    const flux = Readable.fromWeb(reponse.body);
    flux.on('error', () => res.destroy());
    res.on('close', () => flux.destroy());
    flux.pipe(res);
  } catch (err) {
    console.error('✖ Flux de réponse interrompu :', err.message);
    res.destroy();
  }
}

// ───────────────────────── Port public filtré ─────────────────────────
// Quand PUBLIC_PORT est défini, un second serveur HTTP n'accepte QUE les
// routes nécessaires aux liens de partage publics. L'admin, le login et
// l'API privée restent réservés au port principal (LAN / tailnet).

const ROUTES_PUBLIQUES_STATIQUES = new Set([
  '/js/documents.js',
  '/js/partage-public.js',
  '/css/documents.css',
  '/css/partage-public.css',
  '/vendor/doc/jszip.min.js',
  '/vendor/doc/xlsx.full.min.js',
  '/vendor/doc/pdf-lib.min.js',
  '/marianspace/fonts.js',
  '/marianspace/writer/index.html',
  '/marianspace/writer/app.js',
  '/marianspace/writer/style.css',
  '/marianspace/data/index.html',
  '/marianspace/data/app.js',
  '/marianspace/data/style.css'
]);

/** Vrai si la requête peut passer par le port public filtré. */
function estRequetePublique(methode, urlBrute) {
  if (typeof urlBrute !== 'string' || urlBrute.length > 8192) return false;
  let chemin;
  try {
    chemin = new URL(urlBrute, 'http://localhost').pathname;
  } catch {
    return false;
  }
  if (/^\/api\/s\/[a-f0-9]{32,64}(?:\/|$)/.test(chemin)) {
    return methode === 'GET' || methode === 'PUT';
  }
  if (
    ROUTES_PUBLIQUES_STATIQUES.has(chemin)
    || chemin.startsWith('/vendor/embedpdf/')
    || chemin.startsWith('/vendor/fonts/')
  ) {
    return methode === 'GET' || methode === 'HEAD';
  }
  return false;
}

function repondre404Public(res) {
  repondreTexteSimple(res, 404, '404 — introuvable');
}

// ───────────────────────── Démarrage ─────────────────────────

async function demarrer() {
  const aEnv = chargerEnv(FICHIER_ENV);
  if (!aEnv) console.log('ℹ Aucun fichier .env : variables d’environnement du système uniquement.');

  // Valeurs par défaut relatives au dossier du projet (le serveur fonctionne
  // ainsi qu'on le lance, quel que soit le répertoire courant).
  if (!process.env.BASE_DONNEES) {
    process.env.BASE_DONNEES = path.join(DOSSIER_RACINE, 'data', 'givecloud.db');
  }
  if (!process.env.STOCKAGE_RACINE) {
    process.env.STOCKAGE_RACINE = path.join(DOSSIER_RACINE, 'stockage');
  }

  // Secret de session : on en génère un s'il n'existe pas (et on le note).
  if (!process.env.SESSION_SECRET) {
    const secret = crypto.randomBytes(32).toString('hex');
    process.env.SESSION_SECRET = secret;
    try {
      ecrireEnv('SESSION_SECRET', secret);
      console.log('✔ SESSION_SECRET généré et enregistré dans .env');
    } catch (err) {
      console.error('⚠ Impossible d’écrire .env :', err.message);
    }
  }

  const config = Object.assign({}, process.env);
  const port = Number(process.env.PORT) || 8080;
  const interfaceReseau = process.env.HOST || '0.0.0.0';

  // Disque de stockage : on prépare l'arborescence.
  const racine = disque.racineStockage(config);
  try {
    await disque.preparerRacine(config);
    const etatDisque = await disque.disqueDisponible(config);
    const infos = await disque.infosDisque(config);
    if (!etatDisque.ok) {
      console.error('⚠ Stockage indisponible :', etatDisque.raison);
    } else if (infos) {
      const go = (n) => (n / (1024 ** 3)).toFixed(1).replace('.', ',');
      console.log(`✔ Stockage : ${racine} — ${go(infos.totalOctets)} Go au total, ${go(infos.libreOctets)} Go libres`);
    }
  } catch (err) {
    console.error('⚠ Impossible de préparer le stockage :', err.message);
  }

  // Compte unique.
  try {
    const compte = await assurerCompteUnique(config);
    if (compte.cree) {
      console.log(`✔ Compte unique créé : « ${compte.identifiant} »`);
    } else {
      console.log(`✔ Compte unique : « ${compte.identifiant || '?'} » (déjà présent)`);
    }
    await db.purgerSessionsExpirees(config);
    const envoisPurges = await purgerEnvoisAbandonnes(config);
    if (envoisPurges > 0) console.log(`✔ Envois abandonnés purgés : ${envoisPurges}`);
    const migration = await migrerStockage(config);
    if (migration.deja) {
      console.log('✔ Stockage : arborescence réelle déjà migrée');
    } else {
      console.log(
        `✔ Stockage migré : ${migration.fichiers} fichier(s), `
        + `${migration.dossiers} dossier(s), ${migration.corbeille} élément(s) en corbeille`
      );
      if (migration.introuvables) {
        console.warn(`⚠ ${migration.introuvables} fichier(s) introuvable(s) sur le disque (métadonnées conservées).`);
      }
    }
    const purge = await purgerCache(config);
    if (purge > 0) console.log(`✔ Cache de lecture : ${purge} ancien(s) fichier(s) purgé(s)`);
  } catch (err) {
    console.error('✖ ' + err.message);
    process.exitCode = 1;
    return;
  }

  // Gestionnaire de requêtes.
  async function gerer(req, res, derriereProxyLocal = false) {
    const protocole = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim()
      || (req.socket.encrypted ? 'https' : 'http');
    const hote = req.headers.host || `localhost:${port}`;
    try {
      if (typeof req.url !== 'string' || req.url.length > 8192) {
        repondreTexteSimple(res, 414, '414 — URI trop longue');
        return;
      }
      if (req.url === '/api' || req.url.startsWith('/api/')) {
        const ipClient = ipClientDe(req, derriereProxyLocal);
        const request = versRequest(req, protocole, hote, ipClient);
        const reponse = await gererRequete(request, config);
        await versReponse(reponse, res, req.method);
        return;
      }
      await servirStatique(req, res, req.url);
    } catch (err) {
      console.error('✖ Erreur serveur :', err);
      if (!res.headersSent) {
        repondreTexteSimple(res, 500, JSON.stringify({ error: 'Erreur interne.' }), {
          'Content-Type': 'application/json; charset=utf-8'
        });
      } else {
        res.end();
      }
    }
  }

  let serveur;
  const certificat = process.env.HTTPS_CERT;
  const cle = process.env.HTTPS_KEY;
  const optionsServeur = {
    maxHeaderSize: 16 * 1024, // en-têtes bornés (anti-slowloris mémoire)
    maxHeadersCount: 100
  };
  if (certificat && cle) {
    serveur = https.createServer(
      Object.assign({ cert: fs.readFileSync(certificat), key: fs.readFileSync(cle) }, optionsServeur),
      gerer
    );
  } else {
    serveur = http.createServer(optionsServeur, gerer);
  }

  // Anti-slowloris : les en-têtes doivent arriver en 20 s maximum. Le corps
  // (gros fichiers) reste sans limite de durée.
  serveur.headersTimeout = 20_000;
  serveur.requestTimeout = 0;
  serveur.keepAliveTimeout = 65_000;

  // Port public filtré optionnel (Tailscale Funnel → ce port).
  const portPublic = Number(process.env.PUBLIC_PORT) || 0;
  const hotePublic = process.env.PUBLIC_HOST || '127.0.0.1';
  let serveurPublic = null;
  if (portPublic > 0 && portPublic !== port) {
    const gererPublic = (req, res) => {
      const methode = String(req.method || 'GET').toUpperCase();
      if (!estRequetePublique(methode, req.url)) {
        repondre404Public(res);
        return;
      }
      gerer(req, res, true);
    };
    serveurPublic = http.createServer(optionsServeur, gererPublic);
    serveurPublic.headersTimeout = 20_000;
    serveurPublic.requestTimeout = 0;
    serveurPublic.keepAliveTimeout = 65_000;
    serveurPublic.on('error', (err) => {
      console.error('✖ Port public indisponible :', err.message);
    });
    serveurPublic.listen(portPublic, hotePublic, () => {
      console.log(`  → public   : http://${hotePublic}:${portPublic} (liens de partage uniquement)`);
    });
  }

  serveur.listen(port, interfaceReseau, () => {
    const adresse = interfaceReseau === '0.0.0.0' ? 'localhost' : interfaceReseau;
    console.log('');
    console.log('  ╭──────────────────────────────────────────────╮');
    console.log('  │  GiveCloud — serveur local                   │');
    console.log('  ╰──────────────────────────────────────────────╯');
    console.log(`  → http://${adresse}:${port}`);
    console.log(`  → disque   : ${racine}`);
    console.log(`  → base     : ${db.cheminBase(config)}`);
    console.log(`  → canal    : ${certificat ? 'HTTPS (certificat local)' : 'HTTP (à mettre derrière un tunnel / reverse proxy)'}`);
    console.log('');
  });

  // Arrêt propre (évite de laisser la base SQLite dans un état douteux).
  const arreter = (signal) => {
    console.log(`\n↓ Arrêt (${signal})…`);
    let restants = serveurPublic ? 2 : 1;
    const termine = () => {
      restants--;
      if (restants <= 0) {
        db.fermer();
        process.exit(0);
      }
    };
    serveur.close(termine);
    if (serveurPublic) serveurPublic.close(termine);
    // Filet de sécurité si des connexions restent ouvertes.
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGINT', () => arreter('SIGINT'));
  process.on('SIGTERM', () => arreter('SIGTERM'));
}

demarrer().catch((err) => {
  console.error('✖ Démarrage impossible :', err);
  process.exit(1);
});
