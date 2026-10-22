// ═══════════════════════════════════════════════════════════════
// GiveCloud — client Cloudflare D1 (REST), pour la migration
//
// Sert UNIQUEMENT au script de migration : on interroge la base
// D1 distante via l'API Cloudflare, depuis le poste de migration.
// (D1 est du SQLite : le schéma est repris tel quel.)
//
// Variables d'environnement :
//   CLOUDFLARE_ACCOUNT_ID  — identifiant de compte Cloudflare
//   CLOUDFLARE_API_TOKEN   — jeton API (permission "D1: Read")
//   D1_DATABASE_ID         — identifiant de la base D1
// ═══════════════════════════════════════════════════════════════

const API = 'https://api.cloudflare.com/client/v4';

/** Configuration D1 lue dans l'environnement (ou un .env local). */
export function configD1(env) {
  const compte = env.CLOUDFLARE_ACCOUNT_ID || '';
  const jeton = env.CLOUDFLARE_API_TOKEN || '';
  const base = env.D1_DATABASE_ID || '';
  const manquants = [];
  if (!compte) manquants.push('CLOUDFLARE_ACCOUNT_ID');
  if (!jeton) manquants.push('CLOUDFLARE_API_TOKEN');
  if (!base) manquants.push('D1_DATABASE_ID');
  if (manquants.length) {
    throw new Error('Configuration D1 incomplète : ' + manquants.join(', '));
  }
  return { compte, jeton, base };
}

/**
 * Exécute une requête SQL sur D1 et renvoie les lignes.
 * params : tableau de valeurs (?, ?, …).
 */
export async function queryD1(env, sql, params = []) {
  const cfg = configD1(env);
  const reponse = await fetch(`${API}/accounts/${cfg.compte}/d1/database/${cfg.base}/query`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${cfg.jeton}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ sql, params })
  });
  const texte = await reponse.text();
  let json;
  try {
    json = JSON.parse(texte);
  } catch {
    throw new Error(`Réponse D1 illisible (${reponse.status}) : ${texte.slice(0, 300)}`);
  }
  if (!json.success) {
    const erreurs = (json.errors || []).map((e) => e.message || e.code).join(' | ');
    throw new Error(`D1 a refusé la requête : ${erreurs || texte.slice(0, 300)}`);
  }
  const resultat = (json.result || [])[0] || {};
  return resultat.results || [];
}

/** Toutes les lignes d'une table D1. */
export async function tableD1(env, nom) {
  return queryD1(env, `SELECT * FROM ${nom}`);
}
