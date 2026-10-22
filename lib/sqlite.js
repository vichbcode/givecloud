// ═══════════════════════════════════════════════════════════════
// GiveCloud — couche données : SQLite local (node:sqlite, natif)
// ═══════════════════════════════════════════════════════════════
// AUCUNE base externe (plus de Cloudflare D1, plus d'Airtable) :
// la base est un simple FICHIER SQLite posé par le serveur.
//
//   BASE_DONNEES — chemin du fichier .db (défaut : ./data/givecloud.db)
//                  On le laisse volontairement sur le disque LOCAL :
//                  un HDD USB en exFAT/FAT32 ne verrouille pas SQLite
//                  (risque de corruption). Les FICHIERS, eux, vont
//                  sur le HDD (STOCKAGE_RACINE, cf. lib/disque.js).
//
// Le dépôt expose un petit ORM : creer/lire/maj/supprimer + requêtes
// métier explicites. Aucune concaténation SQL : tout passe par des
// requêtes préparées (paramètres liés) → pas d'injection possible.
// ═══════════════════════════════════════════════════════════════

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOSSIER_LIB = path.dirname(fileURLToPath(import.meta.url));
const FICHIER_SCHEMA = path.join(DOSSIER_LIB, '..', 'db', 'schema.sql');

// Connexions ouvertes, indexées par chemin de fichier.
const connexions = new Map();

/** Génère un identifiant "rec" + 20 caractères hexadécimaux. */
export function nouvelId() {
  const octets = new Uint8Array(10);
  crypto.getRandomValues(octets);
  return 'rec' + Array.from(octets, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Chemin absolu du fichier de base (créé au besoin). */
export function cheminBase(env) {
  const cible = env && env.BASE_DONNEES
    ? String(env.BASE_DONNEES)
    : path.join(process.cwd(), 'data', 'givecloud.db');
  return path.resolve(cible);
}

/**
 * Ouvre (ou réutilise) la connexion SQLite et applique le schéma.
 * Le schéma n'utilise que des CREATE TABLE IF NOT EXISTS : l'appliquer
 * à chaque démarrage est sans danger et met à jour une base existante.
 */
export function connexion(env) {
  const fichier = cheminBase(env);
  let base = connexions.get(fichier);
  if (base) return base;
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  base = new DatabaseSync(fichier);
  base.exec('PRAGMA journal_mode = WAL');
  base.exec('PRAGMA busy_timeout = 5000');
  base.exec('PRAGMA foreign_keys = ON');
  base.exec(fs.readFileSync(FICHIER_SCHEMA, 'utf8'));
  connexions.set(fichier, base);
  return base;
}

/** Ferme toutes les connexions (arrêt propre du serveur). */
export function fermer() {
  for (const base of connexions.values()) {
    try { base.close(); } catch { /* déjà fermée */ }
  }
  connexions.clear();
}

/**
 * Convertit une valeur JS en valeur acceptable par node:sqlite
 * (null / number / bigint / string / Uint8Array uniquement).
 */
function val(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'bigint' || typeof v === 'string') return v;
  if (v instanceof Uint8Array) return v;
  return String(v);
}

/** Une requête → tableau de lignes (objets). */
export function requete(env, sql, params = []) {
  const stmt = connexion(env).prepare(sql);
  return stmt.all(...params.map(val));
}

/** Une requête → première ligne ou undefined. */
function requeteUne(env, sql, params = []) {
  const stmt = connexion(env).prepare(sql);
  return stmt.get(...params.map(val));
}

/** Exécute une écriture → { changes, lastInsertRowid }. */
function executer(env, sql, params = []) {
  return connexion(env).prepare(sql).run(...params.map(val));
}

// ───────────────────────── Correspondance table ↔ champs ─────────────────────────

// Chaque table : mapping colonne SQL ↔ nom de champ "métier" (camelCase).
const TABLES = {
  users: {
    ts: 'created_at',
    versChamps: (l) => ({
      username: l.username,
      email: l.email,
      passwordHash: l.password_hash,
      salt: l.salt,
      iterations: l.iterations,
      quotaMo: l.quota_mo,
      createdAt: l.created_at
    }),
    versColonnes: {
      username: 'username', email: 'email', passwordHash: 'password_hash', salt: 'salt',
      iterations: 'iterations', quotaMo: 'quota_mo', createdAt: 'created_at'
    }
  },
  files: {
    ts: 'cree_le',
    versChamps: (l) => ({
      nom: l.nom,
      chemin: l.chemin,
      taille: l.taille,
      type: l.type,
      proprietaire: l.owner_id,
      cleStockage: l.cle_stockage,
      supprimeLe: l.supprime_le
    }),
    versColonnes: {
      nom: 'nom', chemin: 'chemin', taille: 'taille', type: 'type',
      proprietaire: 'owner_id', cleStockage: 'cle_stockage', supprimeLe: 'supprime_le'
    }
  },
  shares: {
    ts: 'cree_le',
    versChamps: (l) => ({
      token: l.token,
      fichier: l.file_id,
      expireLe: l.expire_le,
      revoque: Boolean(l.revoque)
    }),
    versColonnes: {
      token: 'token', fichier: 'file_id', expireLe: 'expire_le', revoque: 'revoque'
    }
  },
  sessions: {
    ts: 'cree_le',
    versChamps: (l) => ({
      utilisateur: l.user_id,
      expireLe: l.expire_le,
      createdAt: l.cree_le
    }),
    versColonnes: {
      utilisateur: 'user_id', expireLe: 'expire_le'
    }
  },
  uploads: {
    ts: 'cree_le',
    versChamps: (l) => ({
      token: l.token,
      proprietaire: l.owner_id,
      fichier: l.file_id,
      cle: l.cle,
      nom: l.nom,
      chemin: l.chemin,
      type: l.type,
      taille: l.taille,
      total: l.total,
      etat: l.etat,
      createdAt: l.cree_le
    }),
    versColonnes: {
      token: 'token', proprietaire: 'owner_id', fichier: 'file_id', cle: 'cle',
      nom: 'nom', chemin: 'chemin', type: 'type',
      taille: 'taille', total: 'total', etat: 'etat'
    }
  }
};

/** Transforme une ligne SQL en "record" { id, fields, createdTime }. */
function versRecord(table, ligne) {
  const t = TABLES[table];
  return { id: ligne.id, fields: t.versChamps(ligne), createdTime: ligne[t.ts] };
}

// ───────────────────────── ORM générique ─────────────────────────

/** Crée une ligne. Renvoie { record } ou { erreur }. */
export async function creer(env, table, champs) {
  return creerAvecId(env, table, nouvelId(), champs);
}

/**
 * Crée une ligne avec un identifiant imposé (migration : on conserve
 * les identifiants de l'ancienne base pour ne pas casser les liens).
 */
export async function creerAvecId(env, table, id, champs) {
  const t = TABLES[table];
  const ts = new Date().toISOString();
  const colonnes = ['id', t.ts];
  const valeurs = [id, ts];
  for (const [champ, colonne] of Object.entries(t.versColonnes)) {
    if (champs[champ] !== undefined) {
      colonnes.push(colonne);
      valeurs.push(champs[champ]);
    }
  }
  const marques = colonnes.map(() => '?').join(', ');
  try {
    executer(env, `INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${marques})`, valeurs);
  } catch (err) {
    return { erreur: 422, message: "Enregistrement impossible (valeur en double ou invalide)." };
  }
  return { record: { id, fields: champs, createdTime: ts } };
}

/** Lit une ligne par id. Renvoie { record } ou { erreur }. */
export async function lire(env, table, id) {
  const ligne = requeteUne(env, `SELECT * FROM ${table} WHERE id = ? LIMIT 1`, [id]);
  if (!ligne) return { erreur: 404 };
  return { record: versRecord(table, ligne) };
}

/** Met à jour des champs. Renvoie { record } (relu) ou { erreur }. */
export async function maj(env, table, id, champs) {
  const t = TABLES[table];
  const sets = [];
  const valeurs = [];
  for (const [champ, colonne] of Object.entries(t.versColonnes)) {
    if (champs[champ] !== undefined) {
      sets.push(`${colonne} = ?`);
      valeurs.push(champs[champ]);
    }
  }
  if (sets.length === 0) return lire(env, table, id);
  valeurs.push(id);
  try {
    executer(env, `UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`, valeurs);
  } catch {
    return { erreur: 422, message: 'Modification impossible.' };
  }
  return lire(env, table, id);
}

/** Supprime une ligne. Renvoie true/false. */
export async function supprimer(env, table, id) {
  const res = executer(env, `DELETE FROM ${table} WHERE id = ?`, [id]);
  return Number(res.changes) > 0;
}

// ───────────────────────── Requêtes métier ─────────────────────────

/** Utilisateur par identifiant de connexion (insensible à la casse). */
export async function userParIdentifiant(env, identifiant) {
  const cible = String(identifiant || '').trim();
  if (!cible) return null;
  const ligne = requeteUne(
    env,
    'SELECT * FROM users WHERE username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE LIMIT 1',
    [cible, cible]
  );
  return ligne ? versRecord('users', ligne) : null;
}

/** Utilisateur par e-mail (déprécié, gardé pour compatibilité). */
export async function userParEmail(env, email) {
  const cible = String(email || '').trim().toLowerCase();
  if (!cible) return null;
  const ligne = requeteUne(env, 'SELECT * FROM users WHERE email = ? LIMIT 1', [cible]);
  return ligne ? versRecord('users', ligne) : null;
}

/** Nombre total de comptes (le serveur est mono-compte : doit valoir 1). */
export async function nombreUtilisateurs(env) {
  const ligne = requeteUne(env, 'SELECT COUNT(*) AS n FROM users');
  return Number(ligne && ligne.n) || 0;
}

/** Total d'octets utilisés (hors corbeille) par un propriétaire. */
export async function tailleUtilisee(env, ownerId) {
  const ligne = requeteUne(
    env,
    'SELECT COALESCE(SUM(taille), 0) AS total FROM files WHERE owner_id = ? AND supprime_le IS NULL',
    [ownerId]
  );
  return Number(ligne && ligne.total) || 0;
}

/** Fichiers actifs d'un dossier, triés. */
export async function fichiersDossier(env, ownerId, chemin, triChamp, triSens) {
  const colonnes = { nom: 'nom', taille: 'taille', type: 'type', creeLe: 'cree_le' };
  const col = colonnes[triChamp] || 'nom';
  const sens = triSens === 'desc' ? 'DESC' : 'ASC';
  const lignes = requete(
    env,
    `SELECT * FROM files WHERE owner_id = ? AND supprime_le IS NULL AND chemin = ? ORDER BY ${col} COLLATE NOCASE ${sens}`,
    [ownerId, chemin]
  );
  return lignes.map((l) => versRecord('files', l));
}

/** Fichiers dans la corbeille d'un propriétaire (récents d'abord). */
export async function fichiersCorbeille(env, ownerId) {
  const lignes = requete(
    env,
    'SELECT * FROM files WHERE owner_id = ? AND supprime_le IS NOT NULL ORDER BY supprime_le DESC',
    [ownerId]
  );
  return lignes.map((l) => versRecord('files', l));
}

/** Fichiers actifs dont le chemin est `prefixe` ou un sous-dossier de `prefixe`. */
export async function enfantsPrefixe(env, ownerId, prefixe) {
  const lignes = requete(
    env,
    `SELECT * FROM files WHERE owner_id = ? AND supprime_le IS NULL AND (chemin = ? OR chemin LIKE ?)`,
    [ownerId, prefixe, prefixe + '/%']
  );
  return lignes.map((l) => versRecord('files', l));
}

/** Un élément actif du même nom existe-t-il déjà dans ce dossier ? */
export async function elementExistant(env, ownerId, chemin, nom) {
  const ligne = requeteUne(
    env,
    'SELECT id FROM files WHERE owner_id = ? AND supprime_le IS NULL AND chemin = ? AND nom = ? LIMIT 1',
    [ownerId, chemin, nom]
  );
  return Boolean(ligne);
}

/** Fichiers actifs dans la corbeille expirés (supprime_le < limite). */
export async function expiresCorbeille(env, ownerId, limiteIso) {
  const lignes = requete(
    env,
    'SELECT * FROM files WHERE owner_id = ? AND supprime_le IS NOT NULL AND supprime_le < ?',
    [ownerId, limiteIso]
  );
  return lignes.map((l) => versRecord('files', l));
}

/**
 * Réécrit le préfixe de chemin des enfants d'un dossier déplacé/renommé.
 * ancienPrefixe/nouveauPrefixe = "/a/b" (sans slash final).
 */
export async function renommerPrefixe(env, ownerId, ancienPrefixe, nouveauPrefixe) {
  const enfants = await enfantsPrefixe(env, ownerId, ancienPrefixe);
  for (const rec of enfants) {
    const suffixe = (rec.fields.chemin || '/').slice(ancienPrefixe.length) || '';
    const nouveauChemin = (nouveauPrefixe + suffixe) || '/';
    executer(env, 'UPDATE files SET chemin = ? WHERE id = ?', [nouveauChemin, rec.id]);
  }
}

/** Partage par token. */
export async function shareParToken(env, token) {
  const ligne = requeteUne(env, 'SELECT * FROM shares WHERE token = ? LIMIT 1', [token]);
  return ligne ? versRecord('shares', ligne) : null;
}

/** Tous les partages rattachés aux fichiers d'un propriétaire (nom inclus). */
export async function sharesDeOwner(env, ownerId) {
  return requete(
    env,
    `SELECT s.id, s.token, s.expire_le, s.revoque, s.file_id, f.nom AS nom
       FROM shares s JOIN files f ON f.id = s.file_id
      WHERE f.owner_id = ?`,
    [ownerId]
  );
}

// ───────────────────────── Sessions ─────────────────────────

/** Ouvre une session (l'identifiant est celui porté par le JWT). */
export async function creerSession(env, id, userId, expireLeIso) {
  const ts = new Date().toISOString();
  try {
    executer(env, 'INSERT INTO sessions (id, user_id, expire_le, cree_le) VALUES (?, ?, ?, ?)',
      [id, userId, expireLeIso, ts]);
  } catch (err) {
    return { erreur: 422, message: 'Ouverture de session impossible.' };
  }
  return { id, expireLe: expireLeIso };
}

/** Vrai si la session existe, appartient à l'utilisateur et n'est pas expirée. */
export async function sessionValide(env, id, userId) {
  if (!id || !userId) return false;
  const ligne = requeteUne(
    env,
    'SELECT id FROM sessions WHERE id = ? AND user_id = ? AND expire_le > ? LIMIT 1',
    [id, userId, new Date().toISOString()]
  );
  return Boolean(ligne);
}

/** Ferme une session (déconnexion). */
export async function supprimerSession(env, id) {
  if (!id) return { ok: true };
  try {
    executer(env, 'DELETE FROM sessions WHERE id = ?', [id]);
    return { ok: true };
  } catch (err) {
    return { erreur: 422, message: 'Fermeture de session impossible.' };
  }
}

/** Ferme toutes les sessions d'un utilisateur (changement de mot de passe). */
export async function supprimerSessionsUtilisateur(env, userId, saufId) {
  try {
    if (saufId) {
      executer(env, 'DELETE FROM sessions WHERE user_id = ? AND id <> ?', [userId, saufId]);
    } else {
      executer(env, 'DELETE FROM sessions WHERE user_id = ?', [userId]);
    }
    return { ok: true };
  } catch (err) {
    return { erreur: 422, message: 'Fermeture des sessions impossible.' };
  }
}

/** Supprime les sessions expirées (nettoyage). */
export async function purgerSessionsExpirees(env) {
  try {
    executer(env, 'DELETE FROM sessions WHERE expire_le <= ?', [new Date().toISOString()]);
    return { ok: true };
  } catch (err) {
    return { erreur: 422, message: 'Nettoyage des sessions impossible.' };
  }
}

// ───────────────────────── Sessions d'envoi ─────────────────────────

/** Crée (ou réutilise) une session d'envoi. */
export async function creerSessionUpload(env, champs) {
  const { record, erreur } = await creer(env, 'uploads', champs);
  if (erreur) return { erreur };
  return { record };
}

/** Session d'envoi par token. */
export async function sessionUpload(env, token) {
  if (!token) return null;
  const ligne = requeteUne(env, 'SELECT * FROM uploads WHERE token = ? LIMIT 1', [token]);
  return ligne ? versRecord('uploads', ligne) : null;
}

/** Session d'envoi par clé de stockage ("<ownerId>/<fileId>"). */
export async function sessionUploadParCle(env, cle) {
  if (!cle) return null;
  const ligne = requeteUne(env, 'SELECT * FROM uploads WHERE cle = ? LIMIT 1', [cle]);
  return ligne ? versRecord('uploads', ligne) : null;
}

/** Met à jour l'avancement d'un envoi (identifié par son token). */
export async function majSessionUpload(env, token, champs) {
  const t = TABLES.uploads;
  const sets = [];
  const valeurs = [];
  for (const [champ, colonne] of Object.entries(t.versColonnes)) {
    if (champs[champ] !== undefined && champ !== 'token') {
      sets.push(`${colonne} = ?`);
      valeurs.push(champs[champ]);
    }
  }
  if (!sets.length) return { record: await sessionUpload(env, token) };
  valeurs.push(token);
  try {
    executer(env, `UPDATE uploads SET ${sets.join(', ')} WHERE token = ?`, valeurs);
  } catch (err) {
    return { erreur: 422, message: "Mise à jour de l'envoi impossible." };
  }
  return { record: await sessionUpload(env, token) };
}

/** Supprime une session d'envoi (identifiée par son token). */
export async function supprimerSessionUpload(env, token) {
  try {
    executer(env, 'DELETE FROM uploads WHERE token = ?', [token]);
    return { ok: true };
  } catch (err) {
    return { erreur: 422, message: "Suppression de l'envoi impossible." };
  }
}

/** Sessions d'envoi abandonnées (plus de 24 h). */
export async function sessionsUploadExpirees(env, limiteIso) {
  const lignes = requete(
    env,
    "SELECT * FROM uploads WHERE etat = 'en_cours' AND cree_le < ?",
    [limiteIso]
  );
  return lignes.map((l) => versRecord('uploads', l));
}
