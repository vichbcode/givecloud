// Gestion des comptes GiveCloud en ligne de commande (hors serveur).
// Usage :
//   node scripts/comptes.mjs lister
//   node scripts/comptes.mjs compter
//   node scripts/comptes.mjs creer <identifiant> <motDePasse> [admin|lecteur]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as db from '../lib/sqlite.js';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FICHIER_ENV = path.join(RACINE, '.env');

function chargerEnv() {
  let texte = '';
  try { texte = fs.readFileSync(FICHIER_ENV, 'utf8'); } catch { return; }
  for (const ligne of texte.split(/\r?\n/)) {
    const m = ligne.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    if (process.env[m[1]] !== undefined) continue;
    let v = m[2].trim();
    if (v.startsWith('"') || v.startsWith("'")) {
      const q = v[0];
      const fin = v.lastIndexOf(q);
      v = fin > 1 ? v.slice(1, fin) : v.slice(1);
    } else {
      const c = v.indexOf(' #');
      if (c >= 0) v = v.slice(0, c).trim();
    }
    process.env[m[1]] = v;
  }
}

chargerEnv();
const env = Object.assign({}, process.env);
if (!env.BASE_DONNEES) env.BASE_DONNEES = path.join(RACINE, 'data', 'givecloud.db');
const ITERATIONS = 600_000;

function hacher(mdp, selB64) {
  const sel = Buffer.from(selB64, 'base64');
  return crypto.pbkdf2Sync(mdp, sel, ITERATIONS, 32, 'sha256').toString('base64');
}

const [, , commande, ...args] = process.argv;

if (commande === 'compter') {
  console.log(await db.nombreUtilisateurs(env));
} else if (commande === 'lister') {
  const comptes = await db.listerUtilisateurs(env);
  console.log(`Total comptes : ${comptes.length}`);
  for (const u of comptes) {
    const role = u.fields.role === 'admin' ? 'admin' : 'lecteur';
    console.log(`- ${u.fields.username || u.fields.email || '?'} (${role}) [${u.id}] créé le ${u.fields.createdAt || '?'}`);
  }
} else if (commande === 'creer') {
  const identifiant = String(args[0] || '').trim();
  const motDePasse = String(args[1] || '');
  const role = args[2] === undefined ? 'lecteur' : String(args[2]);
  if (!/^[\p{L}\p{N}._-]{2,64}$/u.test(identifiant)) {
    console.error('Identifiant invalide (2 à 64 caractères).');
    process.exit(1);
  }
  if (motDePasse.length < 8 || motDePasse.length > 200 || !motDePasse.trim()) {
    console.error('Mot de passe invalide (8 caractères min).');
    process.exit(1);
  }
  if (role !== 'admin' && role !== 'lecteur') {
    console.error('Rôle invalide (admin ou lecteur).');
    process.exit(1);
  }
  if (await db.userParIdentifiant(env, identifiant)) {
    console.error('Cet identifiant est déjà pris.');
    process.exit(1);
  }
  const sel = crypto.randomBytes(16).toString('base64');
  const hash = hacher(motDePasse, sel);
  const { record, erreur } = await db.creer(env, 'users', {
    username: identifiant,
    email: null,
    passwordHash: hash,
    salt: sel,
    iterations: ITERATIONS,
    quotaMo: 0,
    role
  });
  if (erreur) {
    console.error('Création impossible.');
    process.exit(1);
  }
  console.log(`Compte créé : ${record.fields.username} (${role}) [${record.id}]`);
} else {
  console.log('Usage :');
  console.log('  node scripts/comptes.mjs lister');
  console.log('  node scripts/comptes.mjs compter');
  console.log('  node scripts/comptes.mjs creer <identifiant> <motDePasse> [admin|lecteur]');
  process.exit(commande ? 1 : 0);
}
db.fermer();
