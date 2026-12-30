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
// Arborescence (noms RÉELS, visibles dans le gestionnaire de fichiers) :
//   <racine>/fichiers/<dossiers>/<fichier>   ← fichiers définitifs
//   <racine>/corbeille/<horodatage>/<nom>    ← éléments en corbeille
//   <racine>/temp/<token>                    ← envois en cours
//
// La base SQLite reste la source de vérité des métadonnées (id, type,
// propriétaire, corbeille…), mais le disque reflète la même arborescence :
// créer un dossier crée un vrai dossier, renommer/déplacer un élément le
// renomme/déplace sur le disque, la corbeille déplace réellement les
// fichiers dans <racine>/corbeille.
// ═══════════════════════════════════════════════════════════════

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';

// ───────────────────────── Racine ─────────────────────────

/** Dossier racine du stockage (chemin absolu). */
export function racineStockage(env) {
  const cible = env && env.STOCKAGE_RACINE
    ? String(env.STOCKAGE_RACINE)
    : path.join(process.cwd(), 'stockage');
  return path.resolve(cible);
}

/** Dossier des fichiers définitifs (noms réels). */
export function dossierFichiers(env) {
  return path.join(racineStockage(env), 'fichiers');
}

/** Dossier de la corbeille réelle. */
export function dossierCorbeille(env) {
  return path.join(racineStockage(env), 'corbeille');
}

/** Dossier des envois en cours. */
export function dossierTemp(env) {
  return path.join(racineStockage(env), 'temp');
}

/** Ancien dossier opaque (migration) : <racine>/donnees/<userId>/<fileId>. */
export function dossierDonnees(env) {
  return path.join(racineStockage(env), 'donnees');
}

export function dossierCache(env) {
  return path.join(racineStockage(env), '.cache', 'lecture');
}

/**
 * LEGACY : valide une clé "<ownerId>/<fileId>" de l'ancien stockage.
 * Conservé pour le script d'import Cloudflare → local.
 */
export function cleValide(cle) {
  return typeof cle === 'string' && /^rec[0-9a-f]+\/rec[0-9a-f]+$/i.test(cle);
}

/** LEGACY : chemin ABSOLU d'un objet de l'ancien stockage opaque. */
export function cheminObjet(env, cle) {
  if (!cleValide(cle)) throw new Error('CLE_INVALIDE');
  const base = dossierDonnees(env);
  const cible = path.resolve(base, cle);
  const prefixe = path.resolve(base) + path.sep;
  if (!cible.startsWith(prefixe)) throw new Error('CLE_INVALIDE');
  return cible;
}

/** LEGACY : supprime un objet de l'ancien stockage. */
export async function supprimerObjet(env, cle) {
  await fsp.rm(cheminObjet(env, cle), { force: true });
}

/** Fichier témoin : prouve que la racine est bien le disque voulu. */
const MARQUEUR = '.givecloud-disque';

/** Marqueur de migration vers l'arborescence réelle. */
export const MARQUEUR_V2 = '.stockage-v2';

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
  await fsp.mkdir(dossierFichiers(env), { recursive: true });
  await fsp.mkdir(dossierCorbeille(env), { recursive: true });
  await fsp.mkdir(dossierTemp(env), { recursive: true });
  await fsp.mkdir(dossierCache(env), { recursive: true, mode: 0o700 });
  const marqueur = path.join(racine, MARQUEUR);
  try {
    await fsp.access(marqueur);
  } catch {
    await fsp.writeFile(marqueur, 'GiveCloud — marqueur de disque de stockage.\n', 'utf8');
  }
  return racine;
}

/** Espace total / libre du disque de stockage. Renvoie null si indisponible. */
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

// ───────────────────────── Chemins ─────────────────────────

/** Assainit un nom de fichier/dossier (même logique que lib/app.js). */
export function nomSur(nom) {
  let n = String(nom || 'fichier')
    .replace(/[\\/]+/g, '_')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 200);
  if (!n) n = 'fichier';
  return n;
}

/** Découpe et assainit un chemin de dossier logique ("/a/b" → ["a","b"]). */
function segmentsSur(chemin) {
  return String(chemin || '/')
    .replace(/\\/g, '/')
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s && s !== '.' && s !== '..')
    .map((s) => s.replace(/[^\p{L}\p{N}\s.\-()+]/gu, '_').slice(0, 100));
}

/** Chemin relatif (POSIX) d'un élément : "dossier/sous-dossier/nom". */
export function cheminRelatif(chemin, nom) {
  return path.posix.join(...segmentsSur(chemin), nomSur(nom));
}

/** Vérifie qu'un chemin résolu reste bien sous `base` (anti-traversée). */
function dansBase(base, cible) {
  const prefixe = path.resolve(base) + path.sep;
  if (cible !== path.resolve(base) && !cible.startsWith(prefixe)) {
    throw new Error('CHEMIN_INVALIDE');
  }
}

/** Chemin ABSOLU d'un fichier réel : <racine>/fichiers/<chemin>/<nom>. */
export function cheminAbsoluFichier(env, chemin, nom) {
  const base = dossierFichiers(env);
  const cible = path.resolve(base, cheminRelatif(chemin, nom));
  dansBase(base, cible);
  return cible;
}

/** Chemin ABSOLU d'un dossier réel (même calcul qu'un fichier). */
export function cheminAbsoluDossier(env, chemin, nom) {
  return cheminAbsoluFichier(env, chemin, nom);
}

/** Chemin ABSOLU d'un élément de la corbeille (relatif stocké en base). */
export function cheminAbsoluCorbeille(env, relatif) {
  const base = dossierCorbeille(env);
  const cible = path.resolve(base, String(relatif || ''));
  dansBase(base, cible);
  return cible;
}

/**
 * Renvoie un nom disponible dans `dossierAbs` : si "photo.jpg" existe,
 * renvoie "photo (1).jpg", puis "photo (2).jpg", etc.
 */
export async function nomUnique(dossierAbs, nom) {
  const propre = nomSur(nom);
  const ext = path.extname(propre);
  const base = ext ? propre.slice(0, -ext.length) : propre;
  let candidat = propre;
  for (let i = 1; i <= 9999; i++) {
    try {
      await fsp.access(path.join(dossierAbs, candidat));
    } catch {
      return candidat;
    }
    candidat = `${base} (${i})${ext}`;
  }
  throw new Error('TROP_DE_DOUBLONS');
}

// ───────────────────────── Opérations disque ─────────────────────────

/** Crée un vrai dossier. Renvoie { abs, cree }. */
export async function creerDossier(env, chemin, nom) {
  const abs = cheminAbsoluDossier(env, chemin, nom);
  const existait = await existe(abs);
  await fsp.mkdir(abs, { recursive: true });
  return { abs, cree: !existait };
}

/** Déplace un fichier ou un dossier (rename, avec repli copie+suppression). */
export async function deplacer(sourceAbs, destAbs) {
  await fsp.mkdir(path.dirname(destAbs), { recursive: true });
  try {
    await fsp.rename(sourceAbs, destAbs);
  } catch (err) {
    if (err.code === 'EXDEV') {
      await fsp.cp(sourceAbs, destAbs, { recursive: true, force: false });
      await fsp.rm(sourceAbs, { recursive: true, force: true });
    } else {
      throw err;
    }
  }
}

/** Supprime un fichier ou un dossier (récursif). */
export async function supprimer(abs) {
  await fsp.rm(abs, { recursive: true, force: true });
}

/** Supprime une entrée de corbeille complète (le dossier <horodatage>). */
export async function supprimerEntreeCorbeille(env, cheminCorbeille) {
  const segments = String(cheminCorbeille || '').split('/').filter(Boolean);
  if (!segments.length) return;
  await supprimer(cheminAbsoluCorbeille(env, segments[0]));
}

/** Vrai si le chemin existe sur le disque. */
export async function existe(abs) {
  try {
    await fsp.access(abs);
    return true;
  } catch {
    return false;
  }
}

/** Écrit un contenu à la place d'un fichier (écriture atomique). */
export async function ecrireOctets(abs, octets) {
  await fsp.mkdir(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.tmp-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  await fsp.writeFile(tmp, octets);
  try {
    await fsp.rename(tmp, abs);
  } catch {
    // Windows : rename() échoue si la destination existe.
    await fsp.rm(abs, { force: true });
    await fsp.rename(tmp, abs);
  }
  return octets.length;
}

/**
 * Remplace un fichier par le contenu d'un flux (écriture atomique).
 * Le flux est écrit dans un temporaire voisin puis renommé : le fichier
 * d'origine reste intact en cas de coupure ou de dépassement de `max`.
 * Renvoie { taille } (octets écrits).
 */
export async function ecrireFluxFichier(abs, flux, { max = Infinity } = {}) {
  await fsp.mkdir(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.tmp-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  const sortie = fs.createWriteStream(tmp, { flags: 'wx' });
  const source = flux
    ? (typeof flux.getReader === 'function' ? Readable.fromWeb(flux) : flux)
    : Readable.from([]);
  let taille = 0;
  try {
    await new Promise((resoudre, rejeter) => {
      let fini = false;
      const echec = (err) => {
        if (fini) return;
        fini = true;
        sortie.destroy();
        if (source && typeof source.destroy === 'function') source.destroy();
        rejeter(err);
      };
      sortie.on('error', echec);
      source.on('error', echec);
      source.on('data', (bloc) => {
        if (fini) return;
        taille += bloc.length;
        if (taille > max) echec(new Error('FICHIER_TROP_GROS'));
      });
      source.on('end', () => {
        if (!fini) sortie.end();
      });
      sortie.on('finish', () => {
        if (!fini) {
          fini = true;
          resoudre();
        }
      });
      source.pipe(sortie);
    });
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
  try {
    await fsp.rename(tmp, abs);
  } catch {
    // Windows : rename() échoue si la destination existe déjà.
    await fsp.rm(abs, { force: true });
    await fsp.rename(tmp, abs).catch(async (err) => {
      await fsp.rm(tmp, { force: true }).catch(() => {});
      throw err;
    });
  }
  return { taille };
}

/** Ouvre un fichier en lecture, avec gestion des requêtes Range. */
export async function ouvrirFlux(abs, opts = {}) {
  const st = await fsp.stat(abs);
  const taille = st.size;
  if (taille === 0) {
    return { flux: Readable.from([]), taille: 0, debut: 0, fin: 0 };
  }
  const debut = Math.max(0, Math.min(Number(opts.debut) || 0, Math.max(0, taille - 1)));
  const fin = opts.fin == null ? taille - 1 : Math.min(Number(opts.fin), taille - 1);
  const flux = fs.createReadStream(abs, { start: debut, end: Math.max(debut, fin) });
  return { flux, taille, debut, fin: Math.max(debut, fin) + 1 };
}

/** Taille réelle d'un fichier stocké (octets) ou null. */
export async function tailleObjet(abs) {
  try {
    const st = await fsp.stat(abs);
    return st.isFile() ? st.size : null;
  } catch {
    return null;
  }
}

/** Horodatage unique pour une entrée de corbeille. */
export function jetonCorbeille() {
  const iso = new Date().toISOString().replace(/[:.]/g, '-');
  return `${iso}-${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Déplace un élément actif vers la corbeille réelle.
 * Renvoie { cheminCorbeille } (chemin relatif à <racine>/corbeille).
 */
export async function deplacerVersCorbeille(env, chemin, nom, estDossier) {
  const source = estDossier
    ? cheminAbsoluDossier(env, chemin, nom)
    : cheminAbsoluFichier(env, chemin, nom);
  const relatif = path.posix.join(jetonCorbeille(), nomSur(nom));
  const dest = cheminAbsoluCorbeille(env, relatif);
  try {
    await deplacer(source, dest);
  } catch (err) {
    if (err.code === 'ENOENT') {
      if (estDossier) {
        // Dossier virtuel sans répertoire réel : on crée une entrée vide.
        await fsp.mkdir(dest, { recursive: true });
      } else {
        // Fichier absent du disque : la corbeille reste logique.
        return { cheminCorbeille: null };
      }
    } else {
      throw err;
    }
  }
  return { cheminCorbeille: relatif };
}

/**
 * Restaure un élément depuis la corbeille vers son dossier d'origine.
 * Renvoie { nom } (le nom peut être suffixé si un homonyme existe).
 */
export async function restaurerDepuisCorbeille(env, cheminCorbeille, chemin, nom, estDossier) {
  const source = cheminAbsoluCorbeille(env, cheminCorbeille);
  const dossier = estDossier
    ? path.dirname(cheminAbsoluDossier(env, chemin, nom))
    : path.dirname(cheminAbsoluFichier(env, chemin, nom));
  await fsp.mkdir(dossier, { recursive: true });
  const nomFinal = await nomUnique(dossier, nom);
  const dest = path.join(dossier, nomFinal);
  await deplacer(source, dest);
  // Nettoie le dossier d'horodatage devenu vide.
  await fsp.rmdir(path.dirname(source)).catch(() => {});
  return { nom: nomFinal };
}

// ───────────────────────── Envois (upload) ─────────────────────────

/** Chemin ABSOLU d'un fichier d'envoi en cours. */
export function cheminTemp(env, token) {
  if (!/^[a-f0-9]{32,128}$/i.test(String(token || ''))) throw new Error('JETON_INVALIDE');
  const base = dossierTemp(env);
  const cible = path.resolve(base, String(token));
  const prefixe = path.resolve(base) + path.sep;
  if (!cible.startsWith(prefixe)) throw new Error('JETON_INVALIDE');
  return cible;
}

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
 * Clôture d'un envoi : le fichier temporaire devient le fichier définitif,
 * dans le vrai dossier (avec suffixe si un homonyme existe déjà).
 * Renvoie { nom, cheminRelatif, taille } ou null si le temporaire a disparu.
 */
export async function finaliserEnvoi(env, token, chemin, nom) {
  const temp = cheminTemp(env, token);
  let st;
  try {
    st = await fsp.stat(temp);
  } catch {
    return null;
  }
  const dossier = path.dirname(cheminAbsoluFichier(env, chemin, nom));
  await fsp.mkdir(dossier, { recursive: true });
  const nomFinal = await nomUnique(dossier, nom);
  const dest = path.join(dossier, nomFinal);
  await deplacer(temp, dest);
  return { nom: nomFinal, cheminRelatif: cheminRelatif(chemin, nomFinal), taille: st.size };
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

/**
 * Ramène le fichier d'envoi à une taille donnée (octets).
 * Utilisé après une coupure réseau : on repart d'une frontière de morceau
 * connue, ce qui évite d'écrire deux fois les mêmes octets.
 */
export async function tronquerEnvoi(env, token, taille) {
  try {
    await fsp.truncate(cheminTemp(env, token), Math.max(0, Number(taille) || 0));
    return true;
  } catch {
    return false;
  }
}
