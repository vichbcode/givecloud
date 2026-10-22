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
// ═══════════════════════════════════════════════════════════════

import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { gererRequete, assurerCompteUnique } from './lib/app.js';
import * as db from './lib/sqlite.js';
import * as disque from './lib/disque.js';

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
  '.map': 'application/json; charset=utf-8'
};

function enTetesStatiques(chemin) {
  const h = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()'
  };
  // Les pages HTML ne sont jamais mises en cache (l'app est vivante) ;
  // les ressources statiques peuvent l'être brièvement.
  if (path.extname(chemin) === '.html') {
    h['Cache-Control'] = 'no-cache';
  } else {
    h['Cache-Control'] = 'public, max-age=300, must-revalidate';
  }
  return h;
}

/** Résout un chemin d'URL vers un fichier du dossier frontend (sûr). */
function resoudreFichier(urlPath) {
  let relatif = decodeURIComponent(urlPath.split('?')[0]);
  if (relatif.endsWith('/')) relatif += 'index.html';
  if (relatif === '') relatif = '/index.html';
  const cible = path.resolve(DOSSIER_FRONT, '.' + path.posix.normalize(relatif));
  const prefixe = path.resolve(DOSSIER_FRONT) + path.sep;
  if (cible !== path.resolve(DOSSIER_FRONT) && !cible.startsWith(prefixe)) return null;
  return cible;
}

async function servirStatique(req, res, urlPath) {
  const fichier = resoudreFichier(urlPath);
  if (!fichier) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 — introuvable');
    return;
  }
  let stat;
  try {
    stat = await fsp.stat(fichier);
    if (stat.isDirectory()) {
      const index = path.join(fichier, 'index.html');
      stat = await fsp.stat(index);
      return envoyerFichier(req, res, index, stat);
    }
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 — introuvable');
    return;
  }
  await envoyerFichier(req, res, fichier, stat);
}

async function envoyerFichier(req, res, fichier, stat) {
  const type = TYPES_MIME[path.extname(fichier).toLowerCase()] || 'application/octet-stream';
  const entetes = enTetesStatiques(fichier);
  const empreinte = `W/"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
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

/** Convertit une requête Node en requête Web (Request). */
function versRequest(req, protocole, hote) {
  const url = `${protocole}://${hote}${req.url}`;
  const entetes = new Headers();
  for (const [cle, valeur] of Object.entries(req.headers)) {
    if (valeur === undefined) continue;
    if (Array.isArray(valeur)) valeur.forEach((v) => entetes.append(cle, v));
    else entetes.set(cle, valeur);
  }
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
  } catch (err) {
    console.error('✖ ' + err.message);
    process.exitCode = 1;
    return;
  }

  // Gestionnaire de requêtes.
  async function gerer(req, res) {
    const protocole = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim()
      || (req.socket.encrypted ? 'https' : 'http');
    const hote = req.headers.host || `localhost:${port}`;
    try {
      if (req.url === '/api' || req.url.startsWith('/api/')) {
        const request = versRequest(req, protocole, hote);
        const reponse = await gererRequete(request, config);
        await versReponse(reponse, res, req.method);
        return;
      }
      await servirStatique(req, res, req.url);
    } catch (err) {
      console.error('✖ Erreur serveur :', err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Erreur interne.' }));
      } else {
        res.end();
      }
    }
  }

  let serveur;
  const certificat = process.env.HTTPS_CERT;
  const cle = process.env.HTTPS_KEY;
  if (certificat && cle) {
    serveur = https.createServer(
      { cert: fs.readFileSync(certificat), key: fs.readFileSync(cle) },
      gerer
    );
  } else {
    serveur = http.createServer(gerer);
  }

  serveur.headersTimeout = 0;   // envois longs (grosses fichiers) : pas de coupure
  serveur.requestTimeout = 0;
  serveur.keepAliveTimeout = 72_000;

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
    serveur.close(() => {
      db.fermer();
      process.exit(0);
    });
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
