// ═══════════════════════════════════════════════════════════════
// GiveCloud — migration Cloudflare (D1 + R2) → stockage local
//
// Copie les métadonnées (D1) ET les fichiers (R2) vers le disque
// local, puis réécrit les lignes dans la base SQLite locale.
//
//   node scripts/migrer-depuis-cloudflare.js            (simulation)
//   node scripts/migrer-depuis-cloudflare.js --appliquer
//
// Variables d'environnement (dans .env.local ou l'environnement) :
//   CLOUDFLARE_ACCOUNT_ID  — compte Cloudflare
//   CLOUDFLARE_API_TOKEN   — jeton API (D1:Read + R2:Read)
//   D1_DATABASE_ID         — base D1 à vider
//   R2_BUCKET              — bucket R2 qui contient les fichiers
//   R2_ACCESS_KEY_ID       — clé d'accès R2
//   R2_SECRET_ACCESS_KEY   — secret R2
//   (ou les équivalents S3_ENDPOINT / S3_BUCKET / S3_ACCESS_KEY_ID …)
//   STOCKAGE_RACINE        — racine du disque local (destination)
//
// Le compte local (COMPTE_IDENTIFIANT / COMPTE_MOT_DE_PASSE) reçoit
// tous les fichiers migrés.
// ═══════════════════════════════════════════════════════════════

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import * as db from '../lib/sqlite.js';
import * as disque from '../lib/disque.js';
import { assurerCompteUnique } from '../lib/app.js';
import { tableD1 } from './legacy/d1.js';
import { fournisseurs, urlSignee } from './legacy/s3.js';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APPLIQUER = process.argv.includes('--appliquer');

// ───────────────────────── .env local (optionnel) ─────────────────────────

function chargerEnv(fichier) {
  try {
    for (const ligne of fs.readFileSync(fichier, 'utf8').split(/\r?\n/)) {
      const m = ligne.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!m) continue;
      if (process.env[m[1]] !== undefined) continue;
      let v = m[2].trim();
      if (v.startsWith('"') || v.startsWith("'")) v = v.slice(1, v.lastIndexOf(v[0]) > 0 ? v.lastIndexOf(v[0]) : undefined);
      process.env[m[1]] = v;
    }
  } catch { /* pas de .env.local : sans souci */ }
}
chargerEnv(path.join(RACINE, '.env'));
chargerEnv(path.join(RACINE, '.env.local'));

// ───────────────────────── Utilitaires ─────────────────────────

function formater(octets) {
  const go = 1024 ** 3;
  const mo = 1024 ** 2;
  if (octets >= go) return (octets / go).toFixed(2).replace('.', ',') + ' Go';
  if (octets >= mo) return (octets / mo).toFixed(1).replace('.', ',') + ' Mo';
  return octets + ' o';
}

/** Télécharge un objet R2 et l'écrit sur le disque local. */
async function telechargerObjet(cfg, cle, destination) {
  const url = await urlSignee(cfg, 'GET', cle, { expires: 900 });
  const reponse = await fetch(url);
  if (!reponse.ok || !reponse.body) {
    throw new Error(`HTTP ${reponse.status}`);
  }
  await fsp.mkdir(path.dirname(destination), { recursive: true });
  await pipeline(Readable.fromWeb(reponse.body), fs.createWriteStream(destination));
}

// ───────────────────────── Migration ─────────────────────────

console.log('\n═══ GiveCloud — migration Cloudflare → local ═══\n');

const env = process.env;
let compte = null;
try {
  compte = await assurerCompteUnique(env);
} catch (err) {
  console.error('✖ ' + err.message);
  process.exit(1);
}
console.log(`✔ Compte local : « ${compte.identifiant} » (${compte.id})`);

const racine = disque.racineStockage(env);
await disque.preparerRacine(env);
console.log(`✔ Stockage local : ${racine}`);

const fournisseursList = fournisseurs(env);
if (fournisseursList.length === 0) {
  console.error('✖ Aucune configuration R2/S3 trouvée (R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY).');
  process.exit(1);
}
const fournisseur = fournisseursList[0];
console.log(`✔ Source objet : ${fournisseur.bucket} (${fournisseur.host})`);

let fichiers = [];
let partages = [];
try {
  fichiers = await tableD1(env, 'files');
  partages = await tableD1(env, 'shares');
} catch (err) {
  console.error('✖ Lecture D1 impossible : ' + err.message);
  console.error('  → Vérifie CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, D1_DATABASE_ID.');
  process.exit(1);
}

console.log(`✔ D1 : ${fichiers.length} fichier(s), ${partages.length} lien(s) de partage\n`);

if (!APPLIQUER) {
  console.log('── Simulation (rien n\'est écrit). Relance avec --appliquer pour migrer. ──\n');
  for (const f of fichiers.slice(0, 20)) {
    console.log(`   ${f.nom}  (${formater(f.taille || 0)})  ${f.r2_key ? '→ objet' : '→ dossier'}`);
  }
  if (fichiers.length > 20) console.log(`   … et ${fichiers.length - 20} autres`);
  console.log('');
  process.exit(0);
}

let migres = 0;
let dossiers = 0;
let echecs = 0;
let octets = 0;

for (const f of fichiers) {
  const cleLocal = `${compte.id}/${f.id}`;
  const cible = disque.cheminObjet(env, cleLocal);
  try {
    if (f.r2_key) {
      await telechargerObjet(fournisseur, f.r2_key, cible);
      const taille = (await fsp.stat(cible)).size;
      octets += taille;
    } else {
      // Dossier : pas d'octets, on garde seulement la ligne.
      await fsp.mkdir(path.dirname(cible), { recursive: true });
      dossiers++;
    }
    await db.creerAvecId(env, 'files', f.id, {
      nom: f.nom,
      chemin: f.chemin || '/',
      taille: Number(f.taille) || 0,
      type: f.type || 'application/octet-stream',
      proprietaire: compte.id,
      cleStockage: f.r2_key ? cleLocal : null,
      supprimeLe: f.supprime_le || null
    });
    migres++;
    process.stdout.write(`\r   ${migres}/${fichiers.length} migrés — ${formater(octets)}`);
  } catch (err) {
    echecs++;
    console.error(`\n   ✖ ${f.nom} (${f.r2_key}) : ${err.message}`);
  }
}

let partagesMigres = 0;
for (const p of partages) {
  await db.creerAvecId(env, 'shares', p.id, {
    token: p.token,
    fichier: p.file_id,
    expireLe: p.expire_le || null,
    revoque: Number(p.revoque) || 0
  });
  partagesMigres++;
}

console.log('\n');
console.log('────────────────────────────────');
console.log(`  Fichiers migrés : ${migres} (dont ${dossiers} dossier(s))`);
console.log(`  Octets copiés   : ${formater(octets)}`);
console.log(`  Partages        : ${partagesMigres}`);
console.log(`  Échecs          : ${echecs}`);
console.log('────────────────────────────────');
console.log('\n  ✔ Vérifie les fichiers dans l\'interface, puis SUPPRIME le bucket');
console.log('    R2 et la base D1 (ils ne sont plus nécessaires).\n');

process.exit(echecs ? 1 : 0);
