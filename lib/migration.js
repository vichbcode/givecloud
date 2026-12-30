// ═══════════════════════════════════════════════════════════════
// GiveCloud — migration du stockage historique vers l'arborescence réelle
// ═══════════════════════════════════════════════════════════════
// Ancien stockage : fichiers opaques dans
//   <racine>/donnees/<userId>/<fileId>
// Nouveau stockage : noms RÉELS dans
//   <racine>/fichiers/<dossiers>/<fichier>
// et corbeille réelle dans
//   <racine>/corbeille/<horodatage>/<nom>
//
// La migration est idempotente : un marqueur <racine>/.stockage-v2 est
// écrit à la fin. Si la migration échoue en cours de route, elle sera
// reprise au démarrage suivant (les fichiers déjà déplacés sont détectés
// par leur absence dans l'ancien dossier).
// ═══════════════════════════════════════════════════════════════

import fsp from 'node:fs/promises';
import path from 'node:path';
import * as disque from './disque.js';
import * as db from './sqlite.js';

const TYPE_DOSSIER = 'application/x-givecloud-dossier';

/** Chemin logique complet d'un élément ("/a/b"). */
function plein(chemin, nom) {
  const parent = !chemin || chemin === '/' ? '' : String(chemin);
  return `${parent}/${nom}`.replace(/\/+/g, '/');
}

/**
 * Chemin de l'ancien objet opaque. L'ancien stockage utilisait la CLÉ
 * (`<ownerId>/<fileId>`), pas l'identifiant du record (qui diffère).
 */
function cheminAncien(env, l) {
  if (disque.cleValide(l.cle_stockage)) {
    return path.join(disque.dossierDonnees(env), l.cle_stockage);
  }
  return path.join(disque.dossierDonnees(env), l.owner_id, l.id);
}

/** Chemin de corbeille relatif d'un descendant sous une racine. */
function relatifSous(racineRel, racinePlein, elementPlein) {
  const sous = elementPlein.slice(racinePlein.length + 1);
  return path.posix.join(racineRel, ...sous.split('/').map((s) => disque.nomSur(s)));
}

/**
 * Migre l'ancien stockage vers l'arborescence réelle.
 * Renvoie { deja: true } si la migration a déjà été faite, sinon les compteurs.
 */
export async function migrerStockage(env) {
  const racine = disque.racineStockage(env);
  const marqueur = path.join(racine, disque.MARQUEUR_V2);
  try {
    await fsp.access(marqueur);
    return { deja: true };
  } catch {
    // pas encore migré
  }

  await disque.preparerRacine(env);
  const stats = { fichiers: 0, dossiers: 0, corbeille: 0, introuvables: 0 };

  // 1. Cohérence : le contenu d'un dossier en corbeille est en corbeille.
  const dossiersCorbeille = db.requete(
    env,
    'SELECT * FROM files WHERE type = ? AND supprime_le IS NOT NULL',
    [TYPE_DOSSIER]
  );
  for (const d of dossiersCorbeille) {
    await db.marquerCorbeilleDescendants(
      env, d.owner_id, plein(d.chemin, d.nom), d.supprime_le
    );
  }

  const lignes = db.requete(env, 'SELECT * FROM files ORDER BY cree_le ASC');

  // 2. Crée les dossiers ACTIFS sur le disque.
  for (const l of lignes) {
    if (l.type !== TYPE_DOSSIER || l.supprime_le) continue;
    await disque.creerDossier(env, l.chemin, l.nom);
    stats.dossiers++;
  }

  // 3. Déplace les fichiers ACTIFS vers leur chemin réel.
  for (const l of lignes) {
    if (l.type === TYPE_DOSSIER || l.supprime_le) continue;
    const ancien = cheminAncien(env, l);
    try {
      await fsp.stat(ancien);
    } catch {
      const dest = disque.cheminAbsoluFichier(env, l.chemin, l.nom);
      await db.maj(env, 'files', l.id, { cleStockage: 'disque' });
      if (!(await disque.existe(dest))) stats.introuvables++;
      continue;
    }
    const dossier = path.dirname(disque.cheminAbsoluFichier(env, l.chemin, l.nom));
    await fsp.mkdir(dossier, { recursive: true });
    const nomFinal = await disque.nomUnique(dossier, l.nom);
    await disque.deplacer(ancien, path.join(dossier, nomFinal));
    const champs = { cleStockage: 'disque' };
    if (nomFinal !== l.nom) champs.nom = nomFinal;
    await db.maj(env, 'files', l.id, champs);
    stats.fichiers++;
  }

  // 4. Corbeille : racines des dossiers en corbeille.
  const dossiersTrashes = db.requete(
    env,
    'SELECT * FROM files WHERE type = ? AND supprime_le IS NOT NULL',
    [TYPE_DOSSIER]
  );
  const cheminsDossiers = new Set(dossiersTrashes.map((d) => plein(d.chemin, d.nom)));
  const racines = dossiersTrashes.filter((d) => !cheminsDossiers.has(d.chemin));
  const parId = new Map();

  for (const d of racines) {
    let rel = d.chemin_corbeille;
    if (!rel || !(await disque.existe(disque.cheminAbsoluCorbeille(env, rel)))) {
      rel = path.posix.join(disque.jetonCorbeille(), disque.nomSur(d.nom));
    }
    parId.set(d.id, { rel, plein: plein(d.chemin, d.nom) });
    await fsp.mkdir(disque.cheminAbsoluCorbeille(env, rel), { recursive: true });
    await db.maj(env, 'files', d.id, { cleStockage: 'disque', cheminCorbeille: rel });
    stats.corbeille++;
  }

  // 4b. Dossiers en corbeille descendants d'une racine.
  for (const d of dossiersTrashes) {
    if (parId.has(d.id)) continue;
    const elementPlein = plein(d.chemin, d.nom);
    const racine = racines.find((r) => {
      const rp = plein(r.chemin, r.nom);
      return elementPlein === rp || elementPlein.startsWith(rp + '/');
    });
    const rel = racine
      ? relatifSous(parId.get(racine.id).rel, parId.get(racine.id).plein, elementPlein)
      : path.posix.join(disque.jetonCorbeille(), disque.nomSur(d.nom));
    let relFinal = d.chemin_corbeille;
    if (!relFinal || !(await disque.existe(disque.cheminAbsoluCorbeille(env, relFinal)))) {
      relFinal = rel;
    }
    await fsp.mkdir(disque.cheminAbsoluCorbeille(env, relFinal), { recursive: true });
    await db.maj(env, 'files', d.id, { cleStockage: 'disque', cheminCorbeille: relFinal });
    stats.corbeille++;
  }

  // 5. Fichiers en corbeille : déplacés dans l'entrée réelle.
  for (const l of lignes) {
    if (l.type === TYPE_DOSSIER || !l.supprime_le) continue;
    const elementPlein = plein(l.chemin, l.nom);
    const racine = racines.find((r) => {
      const rp = plein(r.chemin, r.nom);
      return elementPlein === rp || elementPlein.startsWith(rp + '/');
    });
    let rel = l.chemin_corbeille;
    if (!rel || !(await disque.existe(disque.cheminAbsoluCorbeille(env, rel)))) {
      rel = racine
        ? relatifSous(parId.get(racine.id).rel, parId.get(racine.id).plein, elementPlein)
        : path.posix.join(disque.jetonCorbeille(), disque.nomSur(l.nom));
    }
    const dest = disque.cheminAbsoluCorbeille(env, rel);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    const ancien = cheminAncien(env, l);
    let present = true;
    try {
      await fsp.stat(ancien);
    } catch {
      present = false;
    }
    if (present) {
      await disque.deplacer(ancien, dest);
    }
    const destExiste = await disque.existe(dest);
    if (!present && !destExiste) stats.introuvables++;
    await db.maj(env, 'files', l.id, {
      cleStockage: 'disque',
      cheminCorbeille: destExiste ? rel : null
    });
    stats.corbeille++;
  }

  // 6. Marqueur de fin (idempotence).
  const bilan = { migreLe: new Date().toISOString(), ...stats };
  await fsp.writeFile(marqueur, JSON.stringify(bilan, null, 2) + '\n', 'utf8');
  return { deja: false, ...stats };
}
