// ═══════════════════════════════════════════════════════════════
// GiveCloud — stockage fichiers : le DISQUE DUR local
// ═══════════════════════════════════════════════════════════════
// AUCUN service de stockage externe (plus de R2 / S3 / Supabase) :
// les fichiers sont écrits DIRECTEMENT sur le disque du serveur.
//
//   STOCKAGE_RACINE — dossier racine du stockage (défaut : ./stockage)
//                     Sur Windows : E:\GiveCloud (le HDD branché en USB)
//                     Sur Linux   : /mnt/givecloud (le HDD monté)
//                     Sur Docker  : /stockage (volume mappé sur le HDD)
//
// Arborescence :
//   <racine>/donnees/<userId>/<fileId>   ← fichiers définitifs
//   <racine>/temp/<token>                ← envois en cours
//
// La clé d'un fichier est "<userId>/<fileId>" : jamais le nom d'origine
// (le nom d'origine vit dans la base, le chemin réel reste opaque).
// ═══════════════════════════════════════════════════════════════

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';

// ───────────────────────── Racine ─────────────────────────

/** Dossier racine du stockage (chemin absolu). */
export function racineStockage(env) {
  const cible = env && env.STOCKAGE_RACINE
    ? String(env.STOCKAGE_RACINE)
    : path.join(process.cwd(), 'stockage');
  return path.resolve(cible);
}

/** Dossier des fichiers définitifs. */
export function dossierDonnees(env) {
  return path.join(racineStockage(env), 'donnees');
}

/** Dossier des envois en cours. */
export function dossierTemp(env) {
  return path.join(racineStockage(env), 'temp');
}

/** Fichier témoin : prouve que la racine est bien le disque voulu. */
const MARQUEUR = '.givecloud-disque';

/**
 * Vérifie que le disque de stockage est présent et accessible.
 * Renvoie { ok, raison }.
 *  - la racine existe et est accessible en lecture/écriture ;
 *  - si STOCKAGE_EXIGE_MONTAGE=1, le fichier témoin doit exister
 *    (protège d'un montage oublié sur Linux : on écrirait sinon à la
 *    racine du système par accident).
 */
export async function disqueDisponible(env) {
  const racine = racineStockage(env);
  try {
    await fsp.access(racine, fs.constants.R_OK | fs.constants.W_OK);
  } catch {
    return { ok: false, raison: `Disque de stockage inaccessible : ${racine}` };
  }
  const exigeMontage = String(env.STOCKAGE_EXIGE_MONTAGE || '') === '1';
  if (exigeMontage) {
    try {
      await fsp.access(path.join(racine, MARQUEUR), fs.constants.R_OK);
    } catch {
      return { ok: false, raison: `Disque non monté (témoin absent) : ${racine}` };
    }
  }
  return { ok: true, racine };
}

/** Crée l'arborescence de travail. Renvoie la racine. */
export async function preparerRacine(env) {
  const racine = racineStockage(env);
  await fsp.mkdir(path.join(racine, 'donnees'), { recursive: true });
  await fsp.mkdir(path.join(racine, 'temp'), { recursive: true });
  const marqueur = path.join(racine, MARQUEUR);
  try {
    await fsp.access(marqueur);
  } catch {
    await fsp.writeFile(marqueur, 'GiveCloud — marqueur de disque de stockage.\n', 'utf8');
  }
  return racine;
}

// ───────────────────────── Chemins ─────────────────────────

// Une clé de stockage est strictement "<userId>/<fileId>".
const CLE_VALIDE = /^[A-Za-z0-9_-]{1,64}\/[A-Za-z0-9_-]{1,64}$/;

/** Vrai si la clé a la forme attendue (aucune traversée de chemin possible). */
export function cleValide(cle) {
  return typeof cle === 'string' && CLE_VALIDE.test(cle);
}

/**
 * Chemin ABSOLU d'un fichier, garanti à l'intérieur du dossier de
 * données (même si la clé est malveillante → refusée avant).
 */
export function cheminObjet(env, cle) {
  if (!cleValide(cle)) throw new Error('CLE_INVALIDE');
  const base = dossierDonnees(env);
  const cible = path.resolve(base, cle);
  const prefixe = path.resolve(base) + path.sep;
  if (!cible.startsWith(prefixe)) throw new Error('CLE_INVALIDE');
  return cible;
}

/** Chemin ABSOLU d'un fichier d'envoi en cours. */
export function cheminTemp(env, token) {
  if (!/^[a-f0-9]{32,128}$/i.test(String(token || ''))) throw new Error('JETON_INVALIDE');
  const base = dossierTemp(env);
  const cible = path.resolve(base, String(token));
  const prefixe = path.resolve(base) + path.sep;
  if (!cible.startsWith(prefixe)) throw new Error('JETON_INVALIDE');
  return cible;
}

// ───────────────────────── Espace disque ─────────────────────────

/**
 * Informations réelles sur le volume qui porte le stockage.
 * Renvoie { totalOctets, libreOctets, racine } (ou null si illisible).
 */
export async function infosDisque(env) {
  const racine = racineStockage(env);
  try {
    const st = await fsp.stat(racine);
    if (!st.isDirectory()) return null;
    const sf = await fsp.statfs(racine);
    const bloc = Number(sf.bsize) || 4096;
    // bavail = espace accessible à l'utilisateur ; bfree inclut les blocs
    // réservés (utile en root sur Linux, négligeable ailleurs).
    const libre = Number(sf.bavail) || Number(sf.bfree) || 0;
    const total = Number(sf.blocks) || 0;
    return {
      racine,
      totalOctets: total * bloc,
      libreOctets: libre * bloc
    };
  } catch {
    return null;
  }
}

// ───────────────────────── Lecture / écriture ─────────────────────────

/** Taille réelle d'un fichier stocké (octets) ou null. */
export async function tailleObjet(env, cle) {
  try {
    const st = await fsp.stat(cheminObjet(env, cle));
    return st.isFile() ? st.size : null;
  } catch {
    return null;
  }
}

/** Supprime un fichier stocké. Renvoie true si supprimé (ou déjà absent). */
export async function supprimerObjet(env, cle) {
  try {
    await fsp.rm(cheminObjet(env, cle), { force: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * Écrit un contenu (Buffer/Uint8Array) à la place d'un fichier.
 * Crée les dossiers manquants. Renvoie la taille écrite.
 */
export async function ecrireOctets(env, cle, octets, { remplacer = false } = {}) {
  const cible = cheminObjet(env, cle);
  await fsp.mkdir(path.dirname(cible), { recursive: true });
  if (remplacer) {
    // Écriture atomique : fichier temporaire puis renommage.
    const tmp = cible + '.tmp-' + Date.now().toString(36);
    await fsp.writeFile(tmp, octets);
    await fsp.rm(cible, { force: true });
    await fsp.rename(tmp, cible);
  } else {
    await fsp.writeFile(cible, octets);
  }
  return octets.length;
}

/**
 * Ouvre un fichier stocké en lecture, avec gestion des requêtes Range.
 * opts : { debut, fin } (octets). Renvoie { flux, taille, debut, fin }.
 */
export async function ouvrirFlux(env, cle, opts = {}) {
  const cible = cheminObjet(env, cle);
  const st = await fsp.stat(cible);
  const taille = st.size;
  const debut = Math.max(0, Math.min(Number(opts.debut) || 0, Math.max(0, taille - 1)));
  const fin = opts.fin == null ? taille - 1 : Math.min(Number(opts.fin), taille - 1);
  const flux = fs.createReadStream(cible, { start: debut, end: Math.max(debut, fin) });
  return { flux, taille, debut, fin: Math.max(debut, fin) + 1 };
}

// ───────────────────────── Envois (upload) ─────────────────────────

/** Prépare un fichier d'envoi en cours (vide). */
export async function preparerEnvoi(env, token) {
  const fichier = cheminTemp(env, token);
  await fsp.mkdir(path.dirname(fichier), { recursive: true });
  const handle = await fsp.open(fichier, 'a');
  await handle.close();
  return fichier;
}

/**
 * Écrit le corps d'une requête dans le fichier d'envoi.
 * flux   : ReadableStream (Web) ou Readable (Node)
 * debut  : décalage attendu (reprise d'un envoi par morceaux)
 * max    : taille maximale autorisée (octets) → dépassement = erreur
 * Renvoie { ecrit } (octets écrits pendant cet appel).
 */
export async function ecrireFluxEnvoi(env, token, flux, { debut = 0, max = Infinity } = {}) {
  const fichier = cheminTemp(env, token);
  await fsp.mkdir(path.dirname(fichier), { recursive: true });
  // On repart d'un fichier vide si l'envoi ne commence pas à 0.
  if (!debut) await fsp.writeFile(fichier, Buffer.alloc(0));
  const sortie = fs.createWriteStream(fichier, { flags: 'a' });
  const source = flux && typeof flux.getReader === 'function'
    ? Readable.fromWeb(flux)
    : flux;
  let ecrit = 0;
  await new Promise((resoudre, rejeter) => {
    const arreter = (err) => {
      sortie.destroy();
      if (source && typeof source.destroy === 'function') source.destroy();
      rejeter(err);
    };
    sortie.on('error', arreter);
    source.on('error', arreter);
    source.on('data', (bloc) => {
      ecrit += bloc.length;
      if (debut + ecrit > max) arreter(new Error('FICHIER_TROP_GROS'));
    });
    source.on('end', () => { sortie.end(); });
    sortie.on('finish', () => resoudre());
    source.pipe(sortie);
  });
  return { ecrit };
}

/**
 * Clôture d'un envoi : le fichier temporaire devient le fichier définitif.
 * Renvoie { cle, taille } ou null si le fichier temporaire a disparu.
 */
export async function finaliserEnvoi(env, token, cle) {
  const temp = cheminTemp(env, token);
  const cible = cheminObjet(env, cle);
  let st;
  try {
    st = await fsp.stat(temp);
  } catch {
    return null;
  }
  await fsp.mkdir(path.dirname(cible), { recursive: true });
  // Windows : rename() échoue si la destination existe → on la retire.
  await fsp.rm(cible, { force: true });
  try {
    await fsp.rename(temp, cible);
  } catch {
    // Renommage impossible (disque exFAT ?) → copie puis suppression.
    await fsp.copyFile(temp, cible);
    await fsp.rm(temp, { force: true });
  }
  return { cle, taille: st.size };
}

/** Annule un envoi : supprime le fichier temporaire. */
export async function annulerEnvoi(env, token) {
  try {
    await fsp.rm(cheminTemp(env, token), { force: true });
    return true;
  } catch {
    return false;
  }
}

/** Taille d'un envoi en cours (octets). */
export async function tailleEnvoi(env, token) {
  try {
    const st = await fsp.stat(cheminTemp(env, token));
    return st.size;
  } catch {
    return null;
  }
}
