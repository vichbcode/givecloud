// ═══════════════════════════════════════════════════════════════
// GiveCloud — client stockage objet S3 (signature AWS SigV4, sans npm)
// ═══════════════════════════════════════════════════════════════
// Compatible avec TOUT service S3 : Backblaze B2, IDrive e2, Tigris,
// Filebase, Telnyx, Cloudflare R2, Supabase, AWS S3, MinIO… Génère des
// URLs pré-signées (upload direct navigateur → stockage, et
// téléchargement direct stockage → navigateur). Le serveur ne fait que
// SIGNER : les octets ne transitent jamais par Vercel.
//
// POOL MULTI-FOURNISSEURS : on peut agréger PLUSIEURS buckets gratuits
// pour dépasser la limite d'un seul. Chaque fournisseur est décrit par
// un préfixe de variables d'environnement :
//
//   Fournisseur 1 : S3_ENDPOINT, S3_REGION, S3_STYLE, S3_BUCKET,
//                   S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY,
//                   S3_NOM (optionnel), S3_QUOTA_GO (optionnel, défaut 10)
//   Fournisseur 2 : S3_2_*   (mêmes clés)
//   Fournisseur 3 : S3_3_*   … jusqu'à S3_9_*
//
//   S3_STYLE      — "virtual" (défaut) ou "path"
//   S3_QUOTA_GO   — capacité en Go comptée par le pool (défaut 10)
//   S3_NOM        — nom interne stocké en base (défaut "s3", "s3_2"…)
//   S3_MAX_FICHIER_GO — taille max d'un fichier accepté sur ce fournisseur
//                      (ex. Supabase limite l'upload à 50 Mo → "0.05").
//                      Par défaut illimité.
//
// Repli Cloudflare R2 (si aucun S3_* n'est défini) :
//   R2_ACCOUNT_ID (= CLOUDFLARE_ACCOUNT_ID), R2_BUCKET,
//   R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
// ═══════════════════════════════════════════════════════════════

const SERVICE = 's3';
const GO = 1024 ** 3;

const enc = new TextEncoder();

/** Encodage RFC 3986 strict (comme exigé par AWS SigV4). */
function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

/** Encode chaque segment d'un chemin en préservant les "/". */
function encoderChemin(chemin) {
  return chemin.split('/').map(encodeRfc3986).join('/');
}

function hex(buffer) {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(texte) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(texte)));
}

async function hmac(cle, texte) {
  const k = await crypto.subtle.importKey('raw', cle, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(texte)));
}

async function cleSignature(secret, dateStamp, region) {
  const kDate = await hmac(enc.encode('AWS4' + secret), dateStamp);
  const kRegion = await hmac(kDate, region);
  const kService = await hmac(kRegion, SERVICE);
  return hmac(kService, 'aws4_request');
}

/** Horodatage SigV4 : { amzDate, dateStamp }. */
function horodatage(date = new Date()) {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, ''); // 20260119T120000Z
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

// ───────────────────────── Pool de fournisseurs ─────────────────────────

/** Construit un fournisseur depuis un préfixe de variables d'environnement. */
function fournisseurDepuisPrefixe(env, prefixe, nomDefaut) {
  const endpoint = String(env[`${prefixe}_ENDPOINT`] || '')
    .replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const bucket = env[`${prefixe}_BUCKET`] || '';
  if (!endpoint || !bucket) return null;
  const style = env[`${prefixe}_STYLE`] === 'path' ? 'path' : 'virtual';
  const region = env[`${prefixe}_REGION`] || 'us-east-1';
  const host = style === 'path' ? endpoint : `${bucket}.${endpoint}`;
  const quotaGo = Number(env[`${prefixe}_QUOTA_GO`]);
  const maxGo = Number(env[`${prefixe}_MAX_FICHIER_GO`]);
  return {
    nom: env[`${prefixe}_NOM`] || nomDefaut,
    host, region, style, bucket,
    accessKeyId: env[`${prefixe}_ACCESS_KEY_ID`] || '',
    secretAccessKey: env[`${prefixe}_SECRET_ACCESS_KEY`] || '',
    quotaOctets: quotaGo > 0 ? quotaGo * GO : Infinity,
    maxFichierOctets: maxGo > 0 ? maxGo * GO : Infinity
  };
}

/**
 * Renvoie la liste ordonnée des fournisseurs configurés (pool).
 * Fournisseur 1 = préfixe S3_, puis S3_2_ … S3_9_, sinon repli R2.
 */
export function fournisseurs(env) {
  const liste = [];
  const p1 = fournisseurDepuisPrefixe(env, 'S3', 's3');
  if (p1) liste.push(p1);
  for (let i = 2; i <= 9; i++) {
    const p = fournisseurDepuisPrefixe(env, `S3_${i}`, `s3_${i}`);
    if (p) liste.push(p);
  }
  if (liste.length > 0) return liste;

  // Repli Cloudflare R2 (compatibilité ascendante).
  const compte = env.R2_ACCOUNT_ID || env.CLOUDFLARE_ACCOUNT_ID;
  const bucket = env.R2_BUCKET || '';
  if (compte && bucket) {
    liste.push({
      nom: 'r2',
      host: `${bucket}.${compte}.r2.cloudflarestorage.com`,
      region: 'auto', style: 'virtual', bucket,
      accessKeyId: env.R2_ACCESS_KEY_ID || '',
      secretAccessKey: env.R2_SECRET_ACCESS_KEY || '',
      quotaOctets: Infinity,
      maxFichierOctets: Infinity
    });
  }
  return liste;
}

/** Fournisseur dont le nom correspond, ou le premier du pool. */
export function fournisseurNomme(env, nom) {
  const liste = fournisseurs(env);
  if (!nom) return liste[0] || null;
  return liste.find((p) => p.nom === nom) || liste[0] || null;
}

// ───────────────────────── Signature ─────────────────────────

/**
 * Construit une URL pré-signée pour un fournisseur donné (cfg).
 * opts : { expires (s, défaut 3600), disposition (nom de fichier, pour GET),
 *          contentType (pour GET inline) }
 */
export async function urlSignee(cfg, methode, cle, opts = {}) {
  const { bucket, accessKeyId, secretAccessKey, host, region, style } = cfg;
  const cheminObjet = encoderChemin(cle);
  // En mode "path", le bucket fait partie du chemin de l'URL (et de la signature).
  const cheminCanonique = style === 'path' ? `/${bucket}/${cheminObjet}` : '/' + cheminObjet;
  const { amzDate, dateStamp } = horodatage();
  const portee = `${dateStamp}/${region}/${SERVICE}/aws4_request`;
  const expires = String(opts.expires || 3600);

  const params = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Content-Sha256': 'UNSIGNED-PAYLOAD',
    'X-Amz-Credential': `${accessKeyId}/${portee}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': expires,
    'X-Amz-SignedHeaders': 'host'
  };
  if (opts.disposition) {
    params['response-content-disposition'] =
      `attachment; filename*=UTF-8''${encodeURIComponent(opts.disposition)}`;
  }
  if (opts.contentType) params['response-content-type'] = opts.contentType;

  const chaineCanonique = Object.keys(params).sort()
    .map((k) => `${encodeRfc3986(k)}=${encodeRfc3986(params[k])}`)
    .join('&');

  const requeteCanonique = [
    methode,
    cheminCanonique,
    chaineCanonique,
    `host:${host}`,
    '',
    'host',
    'UNSIGNED-PAYLOAD'
  ].join('\n');

  const aSigner = [
    'AWS4-HMAC-SHA256',
    amzDate,
    portee,
    await sha256Hex(requeteCanonique)
  ].join('\n');

  const signature = hex(await hmac(await cleSignature(secretAccessKey, dateStamp, region), aSigner));
  return `https://${host}${cheminCanonique}?${chaineCanonique}&X-Amz-Signature=${signature}`;
}

/** Clé d'objet stockage pour un fichier donné (stable, sans le nom original). */
export function cleObjet(ownerId, fileId) {
  return `${ownerId}/${fileId}`;
}

/** URL d'upload (PUT) pré-signée, valable 1 h. */
export function urlUpload(cfg, cle, expires = 3600) {
  return urlSignee(cfg, 'PUT', cle, { expires });
}

/** URL de téléchargement (GET) pré-signée, forcée en pièce jointe. */
export function urlTelechargement(cfg, cle, nom, expires = 300) {
  return urlSignee(cfg, 'GET', cle, { expires, disposition: nom });
}

/** URL d'aperçu (GET) pré-signée, en ligne (inline), avec le bon type MIME. */
export function urlApercu(cfg, cle, contentType, expires = 300) {
  return urlSignee(cfg, 'GET', cle, { expires, contentType });
}

/** Écrit un objet depuis le serveur (URL PUT pré-signée). Renvoie true si OK. */
export async function ecrireObjet(cfg, cle, corps, contentType) {
  const url = await urlUpload(cfg, cle, 300);
  const headers = contentType ? { 'Content-Type': contentType } : {};
  const res = await fetch(url, { method: 'PUT', body: corps, headers });
  return res.ok;
}

/** Supprime un objet (appel serveur signé). Renvoie true si OK. */
export async function supprimerObjet(cfg, cle) {
  const url = await urlSignee(cfg, 'DELETE', cle, { expires: 60 });
  const res = await fetch(url, { method: 'DELETE' });
  return res.ok;
}

/** Récupère la taille réelle d'un objet (HEAD). Renvoie le nombre d'octets ou null. */
export async function tailleObjet(cfg, cle) {
  const url = await urlSignee(cfg, 'HEAD', cle, { expires: 60 });
  const res = await fetch(url, { method: 'HEAD' });
  if (!res.ok) return null;
  const n = Number(res.headers.get('content-length'));
  return Number.isFinite(n) ? n : null;
}
