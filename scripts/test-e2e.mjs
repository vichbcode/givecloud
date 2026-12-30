// ═══════════════════════════════════════════════════════════════
// GiveCloud — test de bout en bout (aucune dépendance)
// node scripts/test-e2e.mjs
//
// Lance le serveur sur un port libre, puis vérifie :
//   health → login → profil → quota → upload (en morceaux)
//   → finalize → listing → téléchargement → Range → corbeille
// ═══════════════════════════════════════════════════════════════

import { spawn } from 'node:child_process';
import path from 'node:path';
import fsp from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PORT_TEST) || 8199;
const BASE = `http://127.0.0.1:${PORT}`;
const PORT_PUBLIC = Number(process.env.PORT_PUBLIC_TEST) || (PORT + 1);
const BASE_PUBLIC = `http://127.0.0.1:${PORT_PUBLIC}`;
const COMPTE = process.env.COMPTE_IDENTIFIANT || 'VicHB';
const MOT_DE_PASSE = process.env.COMPTE_MOT_DE_PASSE || 'zogixa95@#';

let cookie = '';
let reussites = 0;
let echecs = 0;

function verifie(nom, condition, detail) {
  if (condition) {
    reussites++;
    console.log(`  ✔ ${nom}`);
  } else {
    echecs++;
    console.log(`  ✖ ${nom}${detail ? ' → ' + detail : ''}`);
  }
}

function etete(dossier) {
  return path.join(dossier, '.cookies-' + Date.now() + '.txt');
}

async function televerser(nom, chemin, contenu, type = 'text/plain') {
  const ouv = await fetch(BASE + '/api/files/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie },
    body: JSON.stringify({ nom, chemin, taille: contenu.length, type })
  });
  const aut = await ouv.json();
  if (!ouv.ok) throw new Error('ouverture envoi : ' + JSON.stringify(aut));
  const envoi = await fetch(aut.uploadUrl, {
    method: 'PUT',
    headers: { cookie, 'Content-Type': type },
    body: contenu
  });
  if (!envoi.ok) throw new Error('écriture envoi : ' + envoi.status + ' ' + (await envoi.text()));
  const fin = await fetch(BASE + '/api/files/finalize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie },
    body: JSON.stringify({ cle: aut.cle, token: aut.token })
  });
  const finJson = await fin.json();
  if (!fin.ok) throw new Error('clôture envoi : ' + JSON.stringify(finJson));
  return finJson.fichier;
}

// ───────────────────────── Lancement ─────────────────────────

const dossier = await fsp.mkdtemp(path.join(os.tmpdir(), 'givecloud-test-'));
process.env.PORT = String(PORT);
process.env.PUBLIC_PORT = String(PORT_PUBLIC);
process.env.PUBLIC_HOST = '127.0.0.1';
// Les liens de partage générés pointent vers le port public filtré : les
// tests qui ouvrent `partage.url` vérifient aussi ce point d'entrée.
process.env.PUBLIC_URL = BASE_PUBLIC;
process.env.STOCKAGE_RACINE = path.join(dossier, 'stockage');
process.env.BASE_DONNEES = path.join(dossier, 'data', 'givecloud.db');
// Aucune limite de taille : le serveur doit répondre null (et non un nombre).
process.env.MAX_FICHIER_MO = '0';

const serveur = spawn(process.execPath, [path.join(RACINE, 'server.js')], {
  cwd: RACINE,
  env: { ...process.env },
  stdio: ['ignore', 'pipe', 'pipe']
});
serveur.stdout.on('data', (b) => process.stdout.write('    ' + b.toString()));
serveur.stderr.on('data', (b) => process.stderr.write('    ' + b.toString()));

async function attendreServeur() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) return true;
    } catch { /* pas encore prêt */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function attendrePortPublic() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE_PUBLIC + '/');
      if (r.status === 404) return true;
    } catch { /* pas encore prêt */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

if (!await attendreServeur() || !await attendrePortPublic()) {
  console.error('✖ Le serveur n\'a pas démarré.');
  serveur.kill();
  process.exit(1);
}

console.log('\n── Serveur démarré sur ' + BASE + ' (public filtré : ' + BASE_PUBLIC + ') ──\n');

// ───────────────────────── Tests ─────────────────────────

console.log('1. Santé du serveur');
const sante = await (await fetch(BASE + '/api/health')).json();
verifie('health répond ok', sante.ok === true, JSON.stringify(sante));
verifie('health expose le disque', Boolean(sante.disque && sante.disque.racine), JSON.stringify(sante.disque));
verifie('health expose la limite de fichier', sante.maxFichierOctets === null, String(sante.maxFichierOctets));

console.log('\n2. Connexion');
const mauvais = await fetch(BASE + '/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ identifiant: COMPTE, motDePasse: 'mauvais' })
});
verifie('mot de passe erroné refusé (401)', mauvais.status === 401, String(mauvais.status));

const connexion = await fetch(BASE + '/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ identifiant: COMPTE, motDePasse: MOT_DE_PASSE })
});
verifie('connexion réussie (200)', connexion.status === 200, String(connexion.status));
const enteteCookie = connexion.headers.get('set-cookie') || '';
cookie = enteteCookie.split(';')[0];
verifie('cookie de session posé', cookie.startsWith('gc_session='), enteteCookie.slice(0, 40));

const moi = await (await fetch(BASE + '/api/auth/me', { headers: { cookie } })).json();
verifie('profil : identifiant correct', moi.identifiant === COMPTE, JSON.stringify(moi));
verifie('profil : pas de mot de passe exposé', !('passwordHash' in moi) && !('password' in moi));

console.log('\n2b. Design personnalisé (persistance côté serveur)');
const apparence = { mode: 'sombre', accent: '#6d28d9', radius: 18, fond: 'degrade' };
const enrApparence = await fetch(BASE + '/api/preferences/apparence', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify(apparence)
});
verifie('apparence enregistrée (200)', enrApparence.status === 200, String(enrApparence.status));
const moiApparence = await (await fetch(BASE + '/api/auth/me', { headers: { cookie } })).json();
verifie(
  'apparence relue sur le profil',
  JSON.stringify(moiApparence.apparence) === JSON.stringify(apparence),
  JSON.stringify(moiApparence.apparence)
);
const apparenceInvalide = await fetch(BASE + '/api/preferences/apparence', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ mode: 'x', accent: 'rouge', radius: 999, fond: 'x' })
});
verifie('apparence invalide refusée (400)', apparenceInvalide.status === 400, String(apparenceInvalide.status));

console.log('\n3. Quota (espace réel du disque)');
const quota = await (await fetch(BASE + '/api/quota', { headers: { cookie } })).json();
verifie('quota : capacité du disque (>0)', quota.quotaOctets > 0, JSON.stringify(quota));
verifie('quota : espace restant rapporté', quota.restantOctets > 0, JSON.stringify(quota));
verifie('quota : racine du disque annoncée', typeof quota.disque?.racine === 'string', JSON.stringify(quota.disque));

console.log('\n4. Envoi d\'un fichier (en 2 morceaux)');
const contenu = Buffer.from('GiveCloud — test de bout en bout.\n'.repeat(5000) + 'FIN');
const nomFichier = 'test-e2e.txt';
const ouverture = await fetch(BASE + '/api/files/upload', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ nom: nomFichier, chemin: '/', taille: contenu.length, type: 'text/plain' })
});
const autorisation = await ouverture.json();
verifie('ouverture d\'envoi (200)', ouverture.status === 200, JSON.stringify(autorisation));
verifie('URL d\'envoi fournie', typeof autorisation.uploadUrl === 'string' && autorisation.uploadUrl.includes('/api/upload/'));
verifie('clé de stockage fournie', typeof autorisation.cle === 'string' && autorisation.cle.includes('/'));

const moitie = Math.ceil(contenu.length / 2);
for (const [debut, fin] of [[0, moitie], [moitie, contenu.length]]) {
  const morceau = contenu.subarray(debut, fin);
  const r = await fetch(autorisation.uploadUrl, {
    method: 'PUT',
    headers: {
      cookie,
      'Content-Type': 'text/plain',
      'Content-Range': `bytes ${debut}-${fin - 1}/${contenu.length}`
    },
    body: morceau
  });
  verifie(`morceau ${debut}-${fin - 1} écrit`, r.status === 200, String(r.status));
}

const cloture = await fetch(BASE + '/api/files/finalize', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ cle: autorisation.cle, token: autorisation.token })
});
const clotureJson = await cloture.json();
verifie('clôture de l\'envoi (201)', cloture.status === 201, JSON.stringify(clotureJson));
verifie('taille réelle = taille envoyée', clotureJson.fichier?.taille === contenu.length, JSON.stringify(clotureJson.fichier));

// Le fichier doit être physiquement sur le disque, dans son VRAI dossier.
const cheminDisque = path.join(process.env.STOCKAGE_RACINE, 'fichiers', nomFichier);
const statDisque = await fsp.stat(cheminDisque);
verifie('fichier présent sur le disque', statDisque.isFile());
verifie('taille sur le disque correcte', statDisque.size === contenu.length, `${statDisque.size} ≠ ${contenu.length}`);

console.log('\n4b. Reprise d\'un envoi interrompu');
const contenu2 = Buffer.alloc(200000);
for (let i = 0; i < contenu2.length; i++) contenu2[i] = i % 251;
const nomReprise = 'reprise-e2e.dat';
const ouv2 = await fetch(BASE + '/api/files/upload', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ nom: nomReprise, chemin: '/', taille: contenu2.length, type: 'application/octet-stream' })
});
const aut2 = await ouv2.json();
verifie('reprise : ouverture (200)', ouv2.status === 200, JSON.stringify(aut2));
const moitie2 = 100000;
const r2 = await fetch(aut2.uploadUrl, {
  method: 'PUT',
  headers: {
    cookie,
    'Content-Type': 'application/octet-stream',
    'Content-Range': `bytes 0-${moitie2 - 1}/${contenu2.length}`
  },
  body: contenu2.subarray(0, moitie2)
});
verifie('reprise : premier morceau écrit', r2.status === 200, String(r2.status));

const etatEnvoi = await (await fetch(BASE + '/api/upload/' + aut2.token, { headers: { cookie } })).json();
verifie('reprise : état expose les octets reçus', etatEnvoi.recu === moitie2, JSON.stringify(etatEnvoi));

const listEnvois = await (await fetch(BASE + '/api/uploads', { headers: { cookie } })).json();
verifie('reprise : envoi listé comme interrompu',
  (listEnvois.envois || []).some((e) => e.token === aut2.token), JSON.stringify(listEnvois));

const reouv = await fetch(BASE + '/api/files/upload', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ nom: nomReprise, chemin: '/', taille: contenu2.length, type: 'application/octet-stream' })
});
const autReprise = await reouv.json();
verifie('reprise : même jeton réutilisé', autReprise.token === aut2.token, JSON.stringify(autReprise));
verifie('reprise : position déjà reçue annoncée', autReprise.dejaRecu === moitie2, JSON.stringify(autReprise));

const clotureAvant = await fetch(BASE + '/api/files/finalize', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ cle: aut2.cle, token: aut2.token })
});
verifie('reprise : clôture d\'un envoi incomplet refusée (409)', clotureAvant.status === 409, String(clotureAvant.status));

const r2b = await fetch(autReprise.uploadUrl, {
  method: 'PUT',
  headers: {
    cookie,
    'Content-Type': 'application/octet-stream',
    'Content-Range': `bytes ${moitie2}-${contenu2.length - 1}/${contenu2.length}`
  },
  body: contenu2.subarray(moitie2)
});
verifie('reprise : second morceau écrit', r2b.status === 200, String(r2b.status));

const clotureReprise = await fetch(BASE + '/api/files/finalize', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ cle: autReprise.cle, token: autReprise.token })
});
const clotureRepriseJson = await clotureReprise.json();
verifie('reprise : clôture après reprise (201)', clotureReprise.status === 201, JSON.stringify(clotureRepriseJson));
verifie('reprise : taille finale correcte', clotureRepriseJson.fichier?.taille === contenu2.length, JSON.stringify(clotureRepriseJson.fichier));
const disqueReprise = await fsp.stat(path.join(process.env.STOCKAGE_RACINE, 'fichiers', nomReprise));
const octetsReprise = await fsp.readFile(path.join(process.env.STOCKAGE_RACINE, 'fichiers', nomReprise));
verifie('reprise : contenu identique sur le disque', octetsReprise.equals(contenu2), `${disqueReprise.size} octets`);

console.log('\n5. Listing et téléchargement');
const liste = await (await fetch(BASE + '/api/files?chemin=/', { headers: { cookie } })).json();
const trouve = (liste.fichiers || []).find((f) => f.nom === nomFichier);
verifie('fichier listé dans l\'interface', Boolean(trouve), JSON.stringify(liste));
verifie('fichier non supprimé', trouve && !trouve.supprimeLe);

const telecharge = await fetch(BASE + `/api/files/${trouve.id}/download`, { headers: { cookie } });
const recu = Buffer.from(await telecharge.arrayBuffer());
verifie('téléchargement : contenu identique', recu.equals(contenu), `${recu.length} octets`);
verifie('téléchargement : Content-Disposition forcé', (telecharge.headers.get('content-disposition') || '').startsWith('attachment'));

console.log('\n6. Requête Range (lecture partielle)');
const plage = await fetch(BASE + `/api/files/${trouve.id}/download`, {
  headers: { cookie, Range: 'bytes=0-9' }
});
verifie('réponse 206 Partial Content', plage.status === 206, String(plage.status));
verifie('en-tête Content-Range correct', (plage.headers.get('content-range') || '').startsWith('bytes 0-9/'), plage.headers.get('content-range'));
const fragment = Buffer.from(await plage.arrayBuffer());
verifie('fragment de 10 octets', fragment.length === 10 && fragment.equals(contenu.subarray(0, 10)));

console.log('\n6b. Compte lecteur (lecture seule)');
const motDePasseInvite = 'Lecteur-E2E-2026!';
const creationInvite = await fetch(BASE + '/api/admin/users', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ identifiant: 'Noé-e2e', motDePasse: motDePasseInvite, role: 'lecteur' })
});
verifie('création du compte lecteur (201)', creationInvite.status === 201, String(creationInvite.status));

const connexionInvite = await fetch(BASE + '/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ identifiant: 'Noé-e2e', motDePasse: motDePasseInvite })
});
const cookieInvite = (connexionInvite.headers.get('set-cookie') || '').split(';')[0];
verifie('connexion du compte lecteur (200)', connexionInvite.status === 200, String(connexionInvite.status));

const listeInvite = await (await fetch(BASE + '/api/files?chemin=/', {
  headers: { cookie: cookieInvite }
})).json();
verifie('lecteur : voit les fichiers de l’admin', (listeInvite.fichiers || []).some((f) => f.id === trouve.id));

const contenuInvite = await fetch(BASE + `/api/files/${trouve.id}/content`, {
  headers: { cookie: cookieInvite }
});
verifie('lecteur : peut ouvrir un fichier', contenuInvite.status === 200, String(contenuInvite.status));

const telechargementInvite = await fetch(BASE + `/api/files/${trouve.id}/download`, {
  headers: { cookie: cookieInvite }
});
verifie('lecteur : téléchargement interdit (403)', telechargementInvite.status === 403, String(telechargementInvite.status));

const preparationInvite = await fetch(BASE + `/api/files/${trouve.id}/stream/prepare`, {
  method: 'POST',
  headers: { cookie: cookieInvite }
});
verifie('lecteur : préparation de lecture autorisée', preparationInvite.status !== 403, String(preparationInvite.status));

const uploadInvite = await fetch(BASE + '/api/files/upload', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie: cookieInvite },
  body: JSON.stringify({ nom: 'interdit.txt', chemin: '/', taille: 1, type: 'text/plain' })
});
verifie('lecteur : upload interdit (403)', uploadInvite.status === 403, String(uploadInvite.status));

const suppressionInvite = await fetch(BASE + `/api/files/${trouve.id}`, {
  method: 'DELETE',
  headers: { cookie: cookieInvite }
});
verifie('lecteur : suppression interdite (403)', suppressionInvite.status === 403, String(suppressionInvite.status));

const corbeilleInvite = await fetch(BASE + '/api/trash', { headers: { cookie: cookieInvite } });
verifie('lecteur : corbeille interdite (403)', corbeilleInvite.status === 403, String(corbeilleInvite.status));

const partagesInvite = await fetch(BASE + '/api/shares', { headers: { cookie: cookieInvite } });
verifie('lecteur : partages interdits (403)', partagesInvite.status === 403, String(partagesInvite.status));

const apparenceInvite = await fetch(BASE + '/api/preferences/apparence', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json', cookie: cookieInvite },
  body: JSON.stringify({ mode: 'clair', accent: '#2563eb', radius: 10, fond: 'uni' })
});
verifie('lecteur : design personnel autorisé (200)', apparenceInvite.status === 200, String(apparenceInvite.status));

console.log('\n6c. Partage d\'un dossier');
const creationDossier = await fetch(BASE + '/api/folders', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ nom: 'Dossier partagé', chemin: '/' })
});
const dossierJson = await creationDossier.json();
verifie('création du dossier (201)', creationDossier.status === 201 && dossierJson.fichier?.estDossier === true, JSON.stringify(dossierJson));
const idDossier = dossierJson.fichier.id;
const cheminDossier = '/' + dossierJson.fichier.nom;

const creationSousDossier = await fetch(BASE + '/api/folders', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ nom: 'Sous-dossier', chemin: cheminDossier })
});
const sousDossierJson = await creationSousDossier.json();
verifie('création du sous-dossier (201)', creationSousDossier.status === 201 && sousDossierJson.fichier?.estDossier === true, JSON.stringify(sousDossierJson));

const contenuInterne = Buffer.from('fichier dans le dossier partagé\n');
const contenuSous = Buffer.from('fichier dans le sous-dossier\n');
const contenuExterne = Buffer.from('fichier hors du dossier partagé\n');
const fichierInterne = await televerser('interne.txt', cheminDossier, contenuInterne);
const fichierSous = await televerser('sous.txt', cheminDossier + '/Sous-dossier', contenuSous);
const fichierExterne = await televerser('externe.txt', '/', contenuExterne);

const creationPartageDossier = await fetch(BASE + '/api/shares', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ fileId: idDossier, heures: 24 })
});
const partageDossierJson = await creationPartageDossier.json();
verifie('partage d\'un dossier (201)', creationPartageDossier.status === 201 && partageDossierJson.partage?.estDossier === true, JSON.stringify(partageDossierJson));
const tokenDossier = partageDossierJson.partage?.token;
const lienDossier = partageDossierJson.partage?.url;
verifie('lien public de dossier fourni', typeof lienDossier === 'string' && lienDossier.includes('/api/s/'), String(lienDossier));

const partagesListe = await (await fetch(BASE + '/api/shares', { headers: { cookie } })).json();
const partageListe = (partagesListe.partages || []).find((p) => p.id === partageDossierJson.partage?.id);
verifie('partage de dossier listé avec estDossier', Boolean(partageListe && partageListe.estDossier === true), JSON.stringify(partagesListe));

const pageDossier = await fetch(lienDossier);
const htmlDossier = await pageDossier.text();
verifie('page publique du dossier (200 HTML)', pageDossier.status === 200 && (pageDossier.headers.get('content-type') || '').includes('text/html'), String(pageDossier.status));
verifie('page dossier sans JavaScript', !/<script/i.test(htmlDossier));
verifie('page dossier : CSP dédiée', (pageDossier.headers.get('content-security-policy') || '').includes("default-src 'none'"));
verifie('page dossier liste le fichier interne', htmlDossier.includes('interne.txt'));
verifie('page dossier liste le sous-dossier', htmlDossier.includes('Sous-dossier'));
verifie('page dossier ne divulgue pas le fichier externe', !htmlDossier.includes('externe.txt'));
verifie('page dossier lecture seule : fichiers ouverts dans la visionneuse', htmlDossier.includes(`/view/${fichierInterne.id}`) && htmlDossier.includes('>Ouvrir</a>') && !htmlDossier.includes(`/edit/${fichierInterne.id}`));

const pageSousDossier = await fetch(BASE + `/api/s/${tokenDossier}?chemin=${encodeURIComponent('/Sous-dossier')}`);
const htmlSousDossier = await pageSousDossier.text();
verifie('navigation dans le sous-dossier (200)', pageSousDossier.status === 200 && htmlSousDossier.includes('sous.txt'), String(pageSousDossier.status));
const refusTraversee = await fetch(BASE + `/api/s/${tokenDossier}?chemin=${encodeURIComponent('/../')}`);
verifie('chemin hors dossier refusé (404)', refusTraversee.status === 404, String(refusTraversee.status));

const dlInterne = await fetch(BASE + `/api/s/${tokenDossier}/file/${fichierInterne.id}`);
const octetsInterne = Buffer.from(await dlInterne.arrayBuffer());
verifie('téléchargement public d\'un fichier du dossier (200)', dlInterne.status === 200 && octetsInterne.equals(contenuInterne), String(dlInterne.status));
verifie('téléchargement public en attachment', (dlInterne.headers.get('content-disposition') || '').startsWith('attachment'));
const dlSous = await fetch(BASE + `/api/s/${tokenDossier}/file/${fichierSous.id}`);
const octetsSous = Buffer.from(await dlSous.arrayBuffer());
verifie('téléchargement public d\'un fichier du sous-dossier (200)', dlSous.status === 200 && octetsSous.equals(contenuSous), String(dlSous.status));
const refusExterne = await fetch(BASE + `/api/s/${tokenDossier}/file/${fichierExterne.id}`);
verifie('fichier hors dossier refusé (404)', refusExterne.status === 404, String(refusExterne.status));

const vueInterne = await fetch(BASE + `/api/s/${tokenDossier}/view/${fichierInterne.id}`);
const htmlVueInterne = await vueInterne.text();
verifie('page de lecture publique d\'un fichier du dossier (200)', vueInterne.status === 200 && (vueInterne.headers.get('content-type') || '').includes('text/html') && htmlVueInterne.includes('data-mode="lecteur"') && htmlVueInterne.includes(`data-id="${fichierInterne.id}"`) && htmlVueInterne.includes('/js/partage-public.js'), String(vueInterne.status));
verifie('page de lecture : lecture seule sans bouton Enregistrer', !htmlVueInterne.includes('id="gc-enregistrer"') && htmlVueInterne.includes('lecture seule') && htmlVueInterne.includes(`/file/${fichierInterne.id}`));
const contenuVueInterneRefuse = await fetch(BASE + `/api/s/${tokenDossier}/file/${fichierInterne.id}/content`);
verifie('dossier non modifiable : lecture /content refusée (403)', contenuVueInterneRefuse.status === 403, String(contenuVueInterneRefuse.status));
const vueExterne = await fetch(BASE + `/api/s/${tokenDossier}/view/${fichierExterne.id}`);
verifie('page de lecture d\'un fichier hors dossier refusée (404)', vueExterne.status === 404, String(vueExterne.status));

const creationPartageFichier = await fetch(BASE + '/api/shares', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ fileId: fichierExterne.id, heures: 24 })
});
const partageFichierJson = await creationPartageFichier.json();
const dlFichierPartage = await fetch(partageFichierJson.partage.url);
const htmlFichierPartage = await dlFichierPartage.text();
verifie('partage de fichier non modifiable : page de lecture HTML', dlFichierPartage.status === 200 && (dlFichierPartage.headers.get('content-type') || '').includes('text/html') && htmlFichierPartage.includes('data-mode="lecteur"') && !htmlFichierPartage.includes('id="gc-enregistrer"') && htmlFichierPartage.includes(`/js/partage-public.js`), String(dlFichierPartage.status));
const dlFichierPartageOctets = await fetch(BASE + `/api/s/${partageFichierJson.partage.token}/file/${fichierExterne.id}`);
const octetsFichierPartage = Buffer.from(await dlFichierPartageOctets.arrayBuffer());
verifie('partage de fichier : téléchargement direct toujours en attachment', dlFichierPartageOctets.status === 200 && octetsFichierPartage.equals(contenuExterne) && (dlFichierPartageOctets.headers.get('content-disposition') || '').startsWith('attachment'), String(dlFichierPartageOctets.status));

const revocationDossier = await fetch(BASE + '/api/shares/' + partageDossierJson.partage.id, { method: 'DELETE', headers: { cookie } });
verifie('révocation du partage de dossier (200)', revocationDossier.status === 200, String(revocationDossier.status));
const listeApresRevocationDossier = await (await fetch(BASE + '/api/shares', { headers: { cookie } })).json();
verifie('partage révoqué supprimé de la liste', !(listeApresRevocationDossier.partages || []).some((p) => p.id === partageDossierJson.partage.id), JSON.stringify(listeApresRevocationDossier));
const pageApresRevocation = await fetch(lienDossier);
const corpsApresRevocation = await pageApresRevocation.text();
verifie('lien de dossier révoqué refusé (404)', pageApresRevocation.status === 404, String(pageApresRevocation.status));
verifie('lien révoqué : 404 simple sans message', (pageApresRevocation.headers.get('content-type') || '').startsWith('text/plain') && corpsApresRevocation.startsWith('404') && !/invalide|r.voqu/i.test(corpsApresRevocation), corpsApresRevocation);
const fichierApresRevocation = await fetch(BASE + `/api/s/${tokenDossier}/file/${fichierInterne.id}`);
verifie('fichier de dossier révoqué refusé (404)', fichierApresRevocation.status === 404, String(fichierApresRevocation.status));

console.log('\n6d. Partage modifiable d\'un fichier');
const contenuModInitial = Buffer.from('contenu initial du fichier partagé\n');
const fichierMod = await televerser('modifiable.txt', '/', contenuModInitial);
const cheminModDisque = path.join(process.env.STOCKAGE_RACINE, 'fichiers', 'modifiable.txt');

const creationPartageLecture = await fetch(BASE + '/api/shares', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ fileId: fichierMod.id, heures: 24 })
});
const partageLectureJson = await creationPartageLecture.json();
verifie('partage fichier non modifiable (201)', creationPartageLecture.status === 201 && partageLectureJson.partage?.modifiable === false, JSON.stringify(partageLectureJson));
const tokenLecture = partageLectureJson.partage?.token;

const dlLecture = await fetch(partageLectureJson.partage.url);
const htmlLecture = await dlLecture.text();
verifie('lien non modifiable : page de lecture HTML', dlLecture.status === 200 && (dlLecture.headers.get('content-type') || '').includes('text/html')
  && htmlLecture.includes('data-mode="lecteur"') && !htmlLecture.includes('id="gc-enregistrer"') && htmlLecture.includes('lecture seule')
  && htmlLecture.includes(`/api/s/${tokenLecture}/file/${fichierMod.id}`), String(dlLecture.status));
verifie('lien non modifiable : CSP police locale et EmbedPDF', (dlLecture.headers.get('content-security-policy') || '').includes("font-src 'self'") && (dlLecture.headers.get('content-security-policy') || '').includes("'wasm-unsafe-eval'"), dlLecture.headers.get('content-security-policy') || '');
const vueLecture = await fetch(BASE + `/api/s/${tokenLecture}/view/${fichierMod.id}`);
const htmlVueLecture = await vueLecture.text();
verifie('lien non modifiable : route /view en lecture seule (200)', vueLecture.status === 200 && htmlVueLecture.includes('data-mode="lecteur"') && htmlVueLecture.includes(`data-id="${fichierMod.id}"`), String(vueLecture.status));
const octetsLecture = Buffer.from(await (await fetch(BASE + `/api/s/${tokenLecture}/file/${fichierMod.id}`)).arrayBuffer());
verifie('lien non modifiable : octets lisibles via /file/:id en attachment', octetsLecture.equals(contenuModInitial));
const contenuLectureRefuse = await fetch(BASE + `/api/s/${tokenLecture}/file/${fichierMod.id}/content`);
verifie('lien non modifiable : lecture contenu refusée (403)', contenuLectureRefuse.status === 403, String(contenuLectureRefuse.status));
const putLectureRefuse = await fetch(BASE + `/api/s/${tokenLecture}/file/${fichierMod.id}/content`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/octet-stream' },
  body: Buffer.from('interdit')
});
verifie('lien non modifiable : modification refusée (403)', putLectureRefuse.status === 403, String(putLectureRefuse.status));
const editLectureRefuse = await fetch(BASE + `/api/s/${tokenLecture}/edit/${fichierMod.id}`);
verifie('lien non modifiable : page d\'édition refusée (403)', editLectureRefuse.status === 403, String(editLectureRefuse.status));

const creationPartageMod = await fetch(BASE + '/api/shares', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ fileId: fichierMod.id, heures: 24, modifiable: true })
});
const partageModJson = await creationPartageMod.json();
verifie('partage fichier modifiable (201)', creationPartageMod.status === 201 && partageModJson.partage?.modifiable === true, JSON.stringify(partageModJson));
const tokenMod = partageModJson.partage?.token;
const lienMod = partageModJson.partage?.url;

const listePartagesMod = await (await fetch(BASE + '/api/shares', { headers: { cookie } })).json();
const itemPartageMod = (listePartagesMod.partages || []).find((p) => p.id === partageModJson.partage?.id);
verifie('partage modifiable listé avec modifiable=true', itemPartageMod?.modifiable === true, JSON.stringify(itemPartageMod));

const pageMod = await fetch(lienMod);
const htmlMod = await pageMod.text();
verifie('lien modifiable : page éditeur HTML (200)', pageMod.status === 200 && (pageMod.headers.get('content-type') || '').includes('text/html'), String(pageMod.status));
verifie('lien modifiable : page charge partage-public.js', htmlMod.includes('/js/partage-public.js') && htmlMod.includes('data-mode="editeur"') && htmlMod.includes('id="gc-enregistrer"'));
verifie('lien modifiable : CSP autorise les scripts locaux', (pageMod.headers.get('content-security-policy') || '').includes("script-src 'self'"));
const cspModifiable = pageMod.headers.get('content-security-policy') || '';
verifie('lien modifiable : CSP compatible lecteur PDF EmbedPDF (WASM + frames blob)', cspModifiable.includes("'wasm-unsafe-eval'") && cspModifiable.includes("frame-src 'self' blob:") && cspModifiable.includes("worker-src 'self' blob:"), cspModifiable);

const pageEditMod = await fetch(BASE + `/api/s/${tokenMod}/edit/${fichierMod.id}`);
const htmlEditMod = await pageEditMod.text();
verifie('page d\'édition publique du fichier (200)', pageEditMod.status === 200 && htmlEditMod.includes(`data-id="${fichierMod.id}"`), String(pageEditMod.status));
const editHorsPartage = await fetch(BASE + `/api/s/${tokenMod}/edit/${fichierExterne.id}`);
verifie('page d\'édition d\'un autre fichier refusée (404)', editHorsPartage.status === 404, String(editHorsPartage.status));

const contenuPublicInitial = await fetch(BASE + `/api/s/${tokenMod}/file/${fichierMod.id}/content`);
const octetsPublicInitial = Buffer.from(await contenuPublicInitial.arrayBuffer());
verifie('lecture publique du contenu modifiable (200)', contenuPublicInitial.status === 200 && octetsPublicInitial.equals(contenuModInitial), String(contenuPublicInitial.status));

const contenuModifie = Buffer.from('contenu modifié par le lien public — édition persistante\n');
const putPublic = await fetch(BASE + `/api/s/${tokenMod}/file/${fichierMod.id}/content`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/octet-stream' },
  body: contenuModifie
});
const putPublicJson = await putPublic.json();
verifie('modification publique enregistrée (200)', putPublic.status === 200 && putPublicJson.fichier?.taille === contenuModifie.length, JSON.stringify(putPublicJson));
const disqueModifie = await fsp.readFile(cheminModDisque);
verifie('modification écrite sur le disque', disqueModifie.equals(contenuModifie), `${disqueModifie.length} octets`);
const contenuReluPublic = await fetch(BASE + `/api/s/${tokenMod}/file/${fichierMod.id}/content`);
const octetsReluPublic = Buffer.from(await contenuReluPublic.arrayBuffer());
verifie('modification visible par les détenteurs du lien', octetsReluPublic.equals(contenuModifie), `${octetsReluPublic.length} octets`);
const dlAdminApres = await fetch(BASE + `/api/files/${fichierMod.id}/download`, { headers: { cookie } });
const octetsAdminApres = Buffer.from(await dlAdminApres.arrayBuffer());
verifie('modification visible côté admin', octetsAdminApres.equals(contenuModifie), `${octetsAdminApres.length} octets`);
const listeApresMod = await (await fetch(BASE + '/api/files?chemin=/', { headers: { cookie } })).json();
const fichierModListe = (listeApresMod.fichiers || []).find((f) => f.id === fichierMod.id);
verifie('taille mise à jour dans la liste admin', fichierModListe?.taille === contenuModifie.length, JSON.stringify(fichierModListe));

const uploadSurFichier = await fetch(BASE + `/api/s/${tokenMod}/upload?nom=interdit.txt`, {
  method: 'PUT',
  headers: { 'Content-Type': 'text/plain' },
  body: Buffer.from('non')
});
verifie('envoi refusé sur un partage de fichier seul (400)', uploadSurFichier.status === 400, String(uploadSurFichier.status));

const revocationMod = await fetch(BASE + '/api/shares/' + partageModJson.partage.id, { method: 'DELETE', headers: { cookie } });
verifie('révocation du partage modifiable (200)', revocationMod.status === 200, String(revocationMod.status));
const pageModRevoquee = await fetch(lienMod);
verifie('lien modifiable révoqué refusé (404)', pageModRevoquee.status === 404, String(pageModRevoquee.status));
const contenuApresRevocation = await fetch(BASE + `/api/s/${tokenMod}/file/${fichierMod.id}/content`);
verifie('lecture contenu après révocation refusée (404)', contenuApresRevocation.status === 404, String(contenuApresRevocation.status));
const putApresRevocation = await fetch(BASE + `/api/s/${tokenMod}/file/${fichierMod.id}/content`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/octet-stream' },
  body: Buffer.from('trop tard')
});
verifie('modification après révocation refusée (404)', putApresRevocation.status === 404, String(putApresRevocation.status));
const disqueApresRevocation = await fsp.readFile(cheminModDisque);
verifie('fichier disque inchangé après tentative révoquée', disqueApresRevocation.equals(contenuModifie));
const revocationLecture = await fetch(BASE + '/api/shares/' + partageLectureJson.partage.id, { method: 'DELETE', headers: { cookie } });
verifie('révocation du partage non modifiable (200)', revocationLecture.status === 200, String(revocationLecture.status));

console.log('\n6e. Partage modifiable d\'un dossier (édition et envoi)');
const creationPartageDossierMod = await fetch(BASE + '/api/shares', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ fileId: idDossier, heures: 24, modifiable: true })
});
const partageDossierModJson = await creationPartageDossierMod.json();
verifie('partage de dossier modifiable (201)', creationPartageDossierMod.status === 201 && partageDossierModJson.partage?.modifiable === true && partageDossierModJson.partage?.estDossier === true, JSON.stringify(partageDossierModJson));
const tokenDossierMod = partageDossierModJson.partage?.token;
const lienDossierMod = partageDossierModJson.partage?.url;

const pageDossierMod = await fetch(lienDossierMod);
const htmlDossierMod = await pageDossierMod.text();
verifie('page dossier modifiable (200 HTML)', pageDossierMod.status === 200 && (pageDossierMod.headers.get('content-type') || '').includes('text/html'), String(pageDossierMod.status));
verifie('page dossier modifiable charge le script d\'envoi', htmlDossierMod.includes('/js/partage-public.js') && htmlDossierMod.includes('id="gc-envoi"'));
verifie('page dossier modifiable propose Modifier', htmlDossierMod.includes(`/edit/${fichierInterne.id}`));
verifie('page dossier modifiable : CSP scripts locaux', (pageDossierMod.headers.get('content-security-policy') || '').includes("script-src 'self'"));

const editInterne = await fetch(BASE + `/api/s/${tokenDossierMod}/edit/${fichierInterne.id}`);
const htmlEditInterne = await editInterne.text();
verifie('édition d\'un fichier du dossier partagé (200)', editInterne.status === 200 && htmlEditInterne.includes('Retour au dossier') && htmlEditInterne.includes(`data-id="${fichierInterne.id}"`), String(editInterne.status));
const editExterneDossier = await fetch(BASE + `/api/s/${tokenDossierMod}/edit/${fichierExterne.id}`);
verifie('édition d\'un fichier hors dossier refusée (404)', editExterneDossier.status === 404, String(editExterneDossier.status));
const editSousDossier = await fetch(BASE + `/api/s/${tokenDossierMod}/edit/${fichierSous.id}`);
verifie('édition d\'un fichier du sous-dossier autorisée (200)', editSousDossier.status === 200, String(editSousDossier.status));

const contenuInterneMod = await fetch(BASE + `/api/s/${tokenDossierMod}/file/${fichierInterne.id}/content`);
verifie('lecture publique d\'un fichier du dossier (200)', contenuInterneMod.status === 200 && Buffer.from(await contenuInterneMod.arrayBuffer()).equals(contenuInterne), String(contenuInterneMod.status));
const contenuSousMod = await fetch(BASE + `/api/s/${tokenDossierMod}/file/${fichierSous.id}/content`);
verifie('lecture publique d\'un fichier du sous-dossier (200)', contenuSousMod.status === 200, String(contenuSousMod.status));
const contenuExterneRefuse = await fetch(BASE + `/api/s/${tokenDossierMod}/file/${fichierExterne.id}/content`);
verifie('lecture contenu hors dossier refusée (404)', contenuExterneRefuse.status === 404, String(contenuExterneRefuse.status));
const putExterneRefuse = await fetch(BASE + `/api/s/${tokenDossierMod}/file/${fichierExterne.id}/content`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/octet-stream' },
  body: Buffer.from('piratage')
});
verifie('modification hors dossier refusée (404)', putExterneRefuse.status === 404, String(putExterneRefuse.status));

const interneModifie = Buffer.from('fichier interne modifié via dossier partagé\n');
const putInterne = await fetch(BASE + `/api/s/${tokenDossierMod}/file/${fichierInterne.id}/content`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/octet-stream' },
  body: interneModifie
});
verifie('modification publique d\'un fichier du dossier (200)', putInterne.status === 200, String(putInterne.status));
const cheminInterneDisque = path.join(process.env.STOCKAGE_RACINE, 'fichiers', dossierJson.fichier.nom, 'interne.txt');
const disqueInterne = await fsp.readFile(cheminInterneDisque);
verifie('modification du fichier du dossier écrite sur le disque', disqueInterne.equals(interneModifie), `${disqueInterne.length} octets`);

const contenuEnvoye = Buffer.from('fichier envoyé via le lien public\n');
const envoiPublic = await fetch(BASE + `/api/s/${tokenDossierMod}/upload?chemin=${encodeURIComponent('/')}&nom=${encodeURIComponent('envoyé.txt')}`, {
  method: 'PUT',
  headers: { 'Content-Type': 'text/plain' },
  body: contenuEnvoye
});
const envoiPublicJson = await envoiPublic.json();
verifie('envoi public dans le dossier modifiable (201)', envoiPublic.status === 201 && envoiPublicJson.fichier?.nom === 'envoyé.txt', JSON.stringify(envoiPublicJson));
const cheminEnvoyeDisque = path.join(process.env.STOCKAGE_RACINE, 'fichiers', dossierJson.fichier.nom, 'envoyé.txt');
const disqueEnvoye = await fsp.readFile(cheminEnvoyeDisque).catch(() => null);
verifie('fichier envoyé écrit sur le disque', Boolean(disqueEnvoye && disqueEnvoye.equals(contenuEnvoye)));

const contenuSousEnvoye = Buffer.from('envoi dans le sous-dossier\n');
const envoiSous = await fetch(BASE + `/api/s/${tokenDossierMod}/upload?chemin=${encodeURIComponent('/Sous-dossier')}&nom=sous-envoye.txt`, {
  method: 'PUT',
  headers: { 'Content-Type': 'text/plain' },
  body: contenuSousEnvoye
});
verifie('envoi public dans le sous-dossier (201)', envoiSous.status === 201, String(envoiSous.status));
const disqueSousEnvoye = await fsp.readFile(path.join(process.env.STOCKAGE_RACINE, 'fichiers', dossierJson.fichier.nom, 'Sous-dossier', 'sous-envoye.txt')).catch(() => null);
verifie('fichier envoyé dans le sous-dossier écrit sur le disque', Boolean(disqueSousEnvoye && disqueSousEnvoye.equals(contenuSousEnvoye)));

const pageApresEnvoi = await (await fetch(lienDossierMod)).text();
verifie('page dossier modifiable liste le fichier envoyé', pageApresEnvoi.includes('envoyé.txt'));

const envoiTraversee = await fetch(BASE + `/api/s/${tokenDossierMod}/upload?chemin=${encodeURIComponent('/../')}&nom=evasion.txt`, {
  method: 'PUT',
  headers: { 'Content-Type': 'text/plain' },
  body: Buffer.from('evasion')
});
verifie('envoi hors dossier (traversée) refusé (404)', envoiTraversee.status === 404, String(envoiTraversee.status));
const evasionDisque = await fsp.stat(path.join(process.env.STOCKAGE_RACINE, 'fichiers', 'evasion.txt')).then(() => true, () => false);
verifie('aucun fichier créé hors du dossier partagé', !evasionDisque);

const envoiInterdit = await fetch(BASE + `/api/s/${tokenDossierMod}/upload?chemin=${encodeURIComponent('/')}&nom=virus.exe`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/octet-stream' },
  body: Buffer.from('MZ')
});
verifie('envoi d\'une extension interdite refusé (415)', envoiInterdit.status === 415, String(envoiInterdit.status));
const envoiSansNom = await fetch(BASE + `/api/s/${tokenDossierMod}/upload?chemin=${encodeURIComponent('/')}`, {
  method: 'PUT',
  headers: { 'Content-Type': 'text/plain' },
  body: Buffer.from('sans nom')
});
verifie('envoi sans nom refusé (400)', envoiSansNom.status === 400, String(envoiSansNom.status));

const creationPartageDossierLecture = await fetch(BASE + '/api/shares', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ fileId: idDossier, heures: 24 })
});
const partageDossierLectureJson = await creationPartageDossierLecture.json();
const tokenDossierLecture = partageDossierLectureJson.partage?.token;
const envoiRefuseLecture = await fetch(BASE + `/api/s/${tokenDossierLecture}/upload?chemin=${encodeURIComponent('/')}&nom=interdit.txt`, {
  method: 'PUT',
  headers: { 'Content-Type': 'text/plain' },
  body: Buffer.from('non')
});
verifie('envoi refusé sur dossier non modifiable (403)', envoiRefuseLecture.status === 403, String(envoiRefuseLecture.status));
const putRefuseLecture = await fetch(BASE + `/api/s/${tokenDossierLecture}/file/${fichierInterne.id}/content`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/octet-stream' },
  body: Buffer.from('non')
});
verifie('modification refusée sur dossier non modifiable (403)', putRefuseLecture.status === 403, String(putRefuseLecture.status));
const editRefuseLecture = await fetch(BASE + `/api/s/${tokenDossierLecture}/edit/${fichierInterne.id}`);
verifie('page d\'édition refusée sur dossier non modifiable (403)', editRefuseLecture.status === 403, String(editRefuseLecture.status));
await fetch(BASE + '/api/shares/' + partageDossierLectureJson.partage.id, { method: 'DELETE', headers: { cookie } });

const revocationDossierMod = await fetch(BASE + '/api/shares/' + partageDossierModJson.partage.id, { method: 'DELETE', headers: { cookie } });
verifie('révocation du partage de dossier modifiable (200)', revocationDossierMod.status === 200, String(revocationDossierMod.status));
const pageDossierModRevoquee = await fetch(lienDossierMod);
verifie('lien de dossier modifiable révoqué refusé (404)', pageDossierModRevoquee.status === 404, String(pageDossierModRevoquee.status));
const envoiApresRevocation = await fetch(BASE + `/api/s/${tokenDossierMod}/upload?chemin=${encodeURIComponent('/')}&nom=apres.txt`, {
  method: 'PUT',
  headers: { 'Content-Type': 'text/plain' },
  body: Buffer.from('apres')
});
verifie('envoi après révocation refusé (404)', envoiApresRevocation.status === 404, String(envoiApresRevocation.status));
const contenuApresRevocationDossier = await fetch(BASE + `/api/s/${tokenDossierMod}/file/${fichierInterne.id}/content`);
verifie('lecture contenu de dossier après révocation refusée (404)', contenuApresRevocationDossier.status === 404, String(contenuApresRevocationDossier.status));

console.log('\n6f. Enregistrement binaire d\'un document (admin)');
const mimeDocx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const docInitial = Buffer.from('ancien-document-word');
const docTeleverse = await televerser('modele-test.docx', '/', docInitial, mimeDocx);
const cheminDocDisque = path.join(process.env.STOCKAGE_RACINE, 'fichiers', 'modele-test.docx');
const docNouveau = Buffer.from('nouveau-document-word-binaire');
const putDocument = await fetch(BASE + `/api/files/${docTeleverse.id}/document`, {
  method: 'PUT',
  headers: { cookie, 'Content-Type': 'application/octet-stream' },
  body: docNouveau
});
const putDocumentJson = await putDocument.json();
verifie('document binaire enregistré (200)', putDocument.status === 200 && putDocumentJson.fichier?.taille === docNouveau.length, JSON.stringify(putDocumentJson));
const disqueDoc = await fsp.readFile(cheminDocDisque);
verifie('document écrit sur le disque', disqueDoc.equals(docNouveau), `${disqueDoc.length} octets`);
const lectureDoc = await fetch(BASE + `/api/files/${docTeleverse.id}/content`, { headers: { cookie } });
const octetsDoc = Buffer.from(await lectureDoc.arrayBuffer());
verifie('document relu avec le bon contenu', lectureDoc.status === 200 && octetsDoc.equals(docNouveau), String(lectureDoc.status));
verifie('document servi avec le type Office', (lectureDoc.headers.get('content-type') || '').includes(mimeDocx), lectureDoc.headers.get('content-type'));
const listeDoc = await (await fetch(BASE + '/api/files?chemin=/', { headers: { cookie } })).json();
const entreeDoc = (listeDoc.fichiers || []).find((f) => f.id === docTeleverse.id);
verifie('taille du document mise à jour', entreeDoc?.taille === docNouveau.length, JSON.stringify(entreeDoc));
const putDocumentInvite = await fetch(BASE + `/api/files/${docTeleverse.id}/document`, {
  method: 'PUT',
  headers: { cookie: cookieInvite, 'Content-Type': 'application/octet-stream' },
  body: Buffer.from('interdit')
});
verifie('lecteur : enregistrement de document interdit (403)', putDocumentInvite.status === 403, String(putDocumentInvite.status));
const putDocumentInexistant = await fetch(BASE + '/api/files/recabsent000/document', {
  method: 'PUT',
  headers: { cookie, 'Content-Type': 'application/octet-stream' },
  body: Buffer.from('x')
});
verifie('document inexistant refusé (404)', putDocumentInexistant.status === 404, String(putDocumentInexistant.status));
const putDocumentDossier = await fetch(BASE + `/api/files/${idDossier}/document`, {
  method: 'PUT',
  headers: { cookie, 'Content-Type': 'application/octet-stream' },
  body: Buffer.from('x')
});
verifie('enregistrement binaire sur un dossier refusé (400)', putDocumentDossier.status === 400, String(putDocumentDossier.status));

console.log('\n6f-bis. PowerPoint : lecture seule (aperçu des diapositives)');
const mimePptx = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const pptxInitial = Buffer.from('faux-pptx-lecture-seule');
const pptxTeleverse = await televerser('presentation-test.pptx', '/', pptxInitial, mimePptx);
const cheminPptxDisque = path.join(process.env.STOCKAGE_RACINE, 'fichiers', 'presentation-test.pptx');
const putPptxDocument = await fetch(BASE + `/api/files/${pptxTeleverse.id}/document`, {
  method: 'PUT',
  headers: { cookie, 'Content-Type': 'application/octet-stream' },
  body: Buffer.from('modification-interdite')
});
verifie('PowerPoint : enregistrement binaire refusé (403)', putPptxDocument.status === 403, String(putPptxDocument.status));
const putPptxTexte = await fetch(BASE + `/api/files/${pptxTeleverse.id}/content`, {
  method: 'PUT',
  headers: { cookie, 'Content-Type': 'text/plain' },
  body: 'modification-interdite'
});
verifie('PowerPoint : enregistrement texte refusé (403)', putPptxTexte.status === 403, String(putPptxTexte.status));
const disquePptx = await fsp.readFile(cheminPptxDisque).catch(() => null);
verifie('PowerPoint : fichier sur disque resté intact', Boolean(disquePptx && disquePptx.equals(pptxInitial)));
const partagePptx = await fetch(BASE + '/api/shares', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ fileId: pptxTeleverse.id, heures: 24, modifiable: true })
});
const partagePptxJson = await partagePptx.json();
verifie('PowerPoint : partage forcé en lecture seule (modifiable=false)', partagePptx.status === 201 && partagePptxJson.partage?.modifiable === false, JSON.stringify(partagePptxJson));
const pageEditionPptx = await fetch(BASE + `/api/s/${partagePptxJson.partage?.token}/edit/${pptxTeleverse.id}`);
verifie('PowerPoint : page d’édition publique refusée (403)', pageEditionPptx.status === 403, String(pageEditionPptx.status));

console.log('\n6g. Port public filtré (liens de partage uniquement)');
const fichierPortPublic = await televerser('port-public.txt', '/', Buffer.from('contenu port public\n'));
const partagePortPublic = await (await fetch(BASE + '/api/shares', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ fileId: fichierPortPublic.id, heures: 24, modifiable: true })
})).json();
const tokenPortPublic = partagePortPublic.partage?.token;
verifie('lien de partage généré avec PUBLIC_URL', String(partagePortPublic.partage?.url || '').startsWith(BASE_PUBLIC + '/api/s/'), String(partagePortPublic.partage?.url));

const pagePubliquePort = await fetch(BASE_PUBLIC + `/api/s/${tokenPortPublic}`);
verifie('port public : page de partage servie (200 HTML)', pagePubliquePort.status === 200 && (pagePubliquePort.headers.get('content-type') || '').includes('text/html'), String(pagePubliquePort.status));
const editPort = await fetch(BASE_PUBLIC + `/api/s/${tokenPortPublic}/edit/${fichierPortPublic.id}`);
verifie('port public : page d\'édition servie (200)', editPort.status === 200, String(editPort.status));
const contenuPort = await fetch(BASE_PUBLIC + `/api/s/${tokenPortPublic}/file/${fichierPortPublic.id}/content`);
verifie('port public : lecture du contenu (200)', contenuPort.status === 200 && Buffer.from(await contenuPort.arrayBuffer()).toString() === 'contenu port public\n', String(contenuPort.status));

const nouveauContenuPort = Buffer.from('contenu modifié via le port public filtré\n');
const putPort = await fetch(BASE_PUBLIC + `/api/s/${tokenPortPublic}/file/${fichierPortPublic.id}/content`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/octet-stream' },
  body: nouveauContenuPort
});
verifie('port public : modification enregistrée (200)', putPort.status === 200, String(putPort.status));
const disquePort = await fsp.readFile(path.join(process.env.STOCKAGE_RACINE, 'fichiers', 'port-public.txt')).catch(() => null);
verifie('port public : modification écrite sur le disque', Boolean(disquePort && disquePort.equals(nouveauContenuPort)));

for (const ressource of [
  '/js/documents.js', '/js/partage-public.js', '/css/documents.css', '/css/partage-public.css',
  '/vendor/doc/jszip.min.js', '/vendor/doc/xlsx.full.min.js', '/vendor/doc/pdf-lib.min.js',
  '/vendor/embedpdf/embedpdf.js', '/vendor/embedpdf/embedpdf.wasm',
  '/vendor/embedpdf/embedpdf-worker.js', '/vendor/embedpdf/encoder-worker.js',
  '/vendor/embedpdf/chunks/wasm-url-asset-wNdOun8T.js',
  '/marianspace/fonts.js',
  '/marianspace/writer/index.html', '/marianspace/writer/app.js', '/marianspace/writer/style.css',
  '/marianspace/data/index.html', '/marianspace/data/app.js', '/marianspace/data/style.css',
  '/vendor/fonts/fonts.css', '/vendor/fonts/files/roboto-400.woff2'
]) {
  const r = await fetch(BASE_PUBLIC + ressource);
  verifie(`port public : ressource ${ressource} servie (200)`, r.status === 200, String(r.status));
  if (ressource.endsWith('.wasm')) {
    verifie('port public : WASM EmbedPDF servi en application/wasm', (r.headers.get('content-type') || '').includes('application/wasm'), r.headers.get('content-type') || '');
  }
  if (ressource.endsWith('.woff2')) {
    verifie('port public : police woff2 servie en font/woff2', (r.headers.get('content-type') || '').includes('font/woff2'), r.headers.get('content-type') || '');
  }
  if (ressource === '/marianspace/writer/index.html' || ressource === '/marianspace/data/index.html') {
    const cspMarian = r.headers.get('content-security-policy') || '';
    verifie(`port public : CSP MarianSpace locale pour ${ressource}`, cspMarian.includes("font-src 'self'") && !cspMarian.includes('fonts.googleapis.com'), cspMarian);
  }
  if (ressource.includes('/vendor/embedpdf/')) {
    const cspRessource = r.headers.get('content-security-policy') || '';
    verifie(`port public : CSP EmbedPDF adaptée pour ${ressource}`, cspRessource.includes("connect-src 'self'") && cspRessource.includes("'wasm-unsafe-eval'"), cspRessource);
  }
}

const cheminsBloques = [
  ['/', 'GET'], ['/index.html', 'GET'], ['/app.html', 'GET'], ['/login.html', 'GET'],
  ['/js/app.js', 'GET'], ['/vendor/plyr/plyr.js', 'GET'], ['/api/health', 'GET'],
  ['/api/shares', 'GET'], ['/api/files', 'GET'], ['/api/auth/me', 'GET'],
  [`/api/files/${fichierExterne.id}/content`, 'GET'],
  [`/api/files/${fichierExterne.id}/download`, 'GET'],
  ['/api/s/', 'GET'], ['/api/s/../files', 'GET'], ['/api/s/%2e%2e/files', 'GET'],
  [`/api/s/${tokenPortPublic}`, 'POST'], [`/api/s/${tokenPortPublic}`, 'DELETE']
];
for (const [cheminBloque, methodeBloquee] of cheminsBloques) {
  const r = await fetch(BASE_PUBLIC + cheminBloque, { method: methodeBloquee, headers: { cookie } });
  verifie(`port public : ${methodeBloquee} ${cheminBloque} refusé (404)`, r.status === 404, String(r.status));
}
const loginPort = await fetch(BASE_PUBLIC + '/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ identifiant: COMPTE, motDePasse: MOT_DE_PASSE })
});
verifie('port public : connexion admin refusée (404)', loginPort.status === 404 && !(loginPort.headers.get('set-cookie') || '').includes('gc_session='), String(loginPort.status));

const partageDossierPort = await (await fetch(BASE + '/api/shares', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ fileId: idDossier, heures: 24, modifiable: true })
})).json();
const tokenDossierPort = partageDossierPort.partage?.token;
const envoiPort = await fetch(BASE_PUBLIC + `/api/s/${tokenDossierPort}/upload?chemin=${encodeURIComponent('/')}&nom=via-port-public.txt`, {
  method: 'PUT',
  headers: { 'Content-Type': 'text/plain' },
  body: Buffer.from('envoi via port public\n')
});
verifie('port public : envoi dans un dossier modifiable (201)', envoiPort.status === 201, String(envoiPort.status));
await fetch(BASE + '/api/shares/' + partagePortPublic.partage.id, { method: 'DELETE', headers: { cookie } });
await fetch(BASE + '/api/shares/' + partageDossierPort.partage.id, { method: 'DELETE', headers: { cookie } });

console.log('\n7. Corbeille');
const partageAvantCorbeille = await fetch(BASE + '/api/shares', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ fileId: trouve.id, heures: 24, modifiable: true })
});
const partageAvantCorbeilleJson = await partageAvantCorbeille.json();
verifie('partage d\'un fichier avant mise à la corbeille (201)', partageAvantCorbeille.status === 201 && Boolean(partageAvantCorbeilleJson.partage?.token), JSON.stringify(partageAvantCorbeilleJson));
const idPartageAvantCorbeille = partageAvantCorbeilleJson.partage?.id;
const lienAvantCorbeille = partageAvantCorbeilleJson.partage?.url;
const suppression = await fetch(BASE + `/api/files/${trouve.id}`, { method: 'DELETE', headers: { cookie } });
verifie('mise à la corbeille (200)', suppression.status === 200, String(suppression.status));
const partageDansCorbeille = await fetch(BASE + '/api/shares', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ fileId: trouve.id, heures: 24 })
});
verifie('partage d\'un fichier dans la corbeille refusé (400)', partageDansCorbeille.status === 400, String(partageDansCorbeille.status));
const lienApresCorbeille = await fetch(lienAvantCorbeille);
verifie('lien d\'un fichier mis à la corbeille refusé (404)', lienApresCorbeille.status === 404, String(lienApresCorbeille.status));
const listeApresCorbeille = await (await fetch(BASE + '/api/shares', { headers: { cookie } })).json();
verifie('partage du fichier mis à la corbeille supprimé de la liste', !(listeApresCorbeille.partages || []).some((p) => p.id === idPartageAvantCorbeille), JSON.stringify(listeApresCorbeille));
const corbeille = await (await fetch(BASE + '/api/trash', { headers: { cookie } })).json();
verifie('fichier présent dans la corbeille', (corbeille.fichiers || []).some((f) => f.id === trouve.id));
const dossierCorbeille = path.join(process.env.STOCKAGE_RACINE, 'corbeille');
const entreesCorbeille = await fsp.readdir(dossierCorbeille).catch(() => []);
verifie('fichier déplacé dans la corbeille du disque', entreesCorbeille.length > 0);
const encoreActif = await fsp.stat(cheminDisque).then(() => true, () => false);
verifie('fichier retiré de son dossier actif', !encoreActif);
const definitive = await fetch(BASE + `/api/files/${trouve.id}?definitif=1`, { method: 'DELETE', headers: { cookie } });
verifie('suppression définitive (200)', definitive.status === 200, String(definitive.status));
const disparu = await fsp.stat(cheminDisque).then(() => false, () => true);
verifie('fichier effacé du disque', disparu);
const restesCorbeille = await fsp.readdir(dossierCorbeille).catch(() => []);
verifie('corbeille du disque vidée', restesCorbeille.length === 0, restesCorbeille.join(', '));

console.log('\n7b. Corbeille : partages supprimés et interdits sur un dossier');
const creationDossierCorbeille = await fetch(BASE + '/api/folders', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ nom: 'Dossier corbeille test', chemin: '/' })
});
const dossierCorbeilleJson = await creationDossierCorbeille.json();
const idDossierCorbeilleTest = dossierCorbeilleJson.fichier?.id;
verifie('création du dossier de test corbeille (201)', creationDossierCorbeille.status === 201 && Boolean(idDossierCorbeilleTest), JSON.stringify(dossierCorbeilleJson));
const cheminDossierCorbeilleTest = '/' + dossierCorbeilleJson.fichier.nom;
const fichierDossierCorbeilleTest = await televerser('dans-dossier-corbeille.txt', cheminDossierCorbeilleTest, Buffer.from('contenu corbeille\n'));
const partageDossierCorbeilleTest = await (await fetch(BASE + '/api/shares', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ fileId: idDossierCorbeilleTest, heures: 24, modifiable: true })
})).json();
const partageFichierCorbeilleTest = await (await fetch(BASE + '/api/shares', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ fileId: fichierDossierCorbeilleTest.id, heures: 24 })
})).json();
verifie('partages dossier + fichier créés avant corbeille', Boolean(partageDossierCorbeilleTest.partage?.id && partageFichierCorbeilleTest.partage?.id));
const suppressionDossierCorbeilleTest = await fetch(BASE + `/api/files/${idDossierCorbeilleTest}`, { method: 'DELETE', headers: { cookie } });
verifie('mise à la corbeille du dossier (200)', suppressionDossierCorbeilleTest.status === 200, String(suppressionDossierCorbeilleTest.status));
const partageDossierCorbeilleRefuse = await fetch(BASE + '/api/shares', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ fileId: idDossierCorbeilleTest, heures: 24 })
});
verifie('partage d\'un dossier dans la corbeille refusé (400)', partageDossierCorbeilleRefuse.status === 400, String(partageDossierCorbeilleRefuse.status));
const partageFichierCorbeilleRefuse = await fetch(BASE + '/api/shares', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ fileId: fichierDossierCorbeilleTest.id, heures: 24 })
});
verifie('partage d\'un fichier d\'un dossier en corbeille refusé (400)', partageFichierCorbeilleRefuse.status === 400, String(partageFichierCorbeilleRefuse.status));
const lienDossierCorbeilleTest = await fetch(partageDossierCorbeilleTest.partage.url);
verifie('lien du dossier mis à la corbeille refusé (404)', lienDossierCorbeilleTest.status === 404, String(lienDossierCorbeilleTest.status));
const lienFichierCorbeilleTest = await fetch(partageFichierCorbeilleTest.partage.url);
verifie('lien du fichier du dossier mis à la corbeille refusé (404)', lienFichierCorbeilleTest.status === 404, String(lienFichierCorbeilleTest.status));
const listeApresCorbeilleDossier = await (await fetch(BASE + '/api/shares', { headers: { cookie } })).json();
verifie('partages du dossier et de son fichier supprimés de la liste', !(listeApresCorbeilleDossier.partages || []).some((p) => p.id === partageDossierCorbeilleTest.partage.id || p.id === partageFichierCorbeilleTest.partage.id), JSON.stringify(listeApresCorbeilleDossier));
const suppressionDefinitiveDossierCorbeille = await fetch(BASE + `/api/files/${idDossierCorbeilleTest}?definitif=1`, { method: 'DELETE', headers: { cookie } });
verifie('suppression définitive du dossier de test corbeille (200)', suppressionDefinitiveDossierCorbeille.status === 200, String(suppressionDefinitiveDossierCorbeille.status));

console.log('\n7c. Durcissement sécurité');
const fichierSecurite = await televerser('securite.txt', '/', Buffer.from('contenu securite\n'));

// Comptes : liste admin sans secrets + création Laszlo / zerty95@#
const listeComptes = await fetch(BASE + '/api/admin/users', { headers: { cookie } });
const listeComptesJson = await listeComptes.json();
verifie('admin : liste des comptes (200)', listeComptes.status === 200 && listeComptesJson.total >= 2, JSON.stringify(listeComptesJson));
verifie('admin : aucun hachage ni sel exposé', !JSON.stringify(listeComptesJson).match(/passwordHash|password_hash|"salt"|iterations/i));
const creationLaszlo = await fetch(BASE + '/api/admin/users', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ identifiant: 'Laszlo', motDePasse: 'zerty95@#', role: 'lecteur' })
});
verifie('création du compte Laszlo (201)', creationLaszlo.status === 201, String(creationLaszlo.status));
const connexionLaszlo = await fetch(BASE + '/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ identifiant: 'Laszlo', motDePasse: 'zerty95@#' })
});
const cookieLaszlo = (connexionLaszlo.headers.get('set-cookie') || '').split(';')[0];
verifie('connexion Laszlo avec zerty95@# (200)', connexionLaszlo.status === 200 && cookieLaszlo.startsWith('gc_session='), String(connexionLaszlo.status));
const laszloAdmin = await fetch(BASE + '/api/admin/users', { headers: { cookie: cookieLaszlo } });
verifie('lecteur : liste des comptes interdite (403)', laszloAdmin.status === 403, String(laszloAdmin.status));
const roleInvalide = await fetch(BASE + '/api/admin/users', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ identifiant: 'RoleBizarre', motDePasse: 'MotDePasse-2026!', role: 'superadmin' })
});
verifie('rôle inconnu refusé (400)', roleInvalide.status === 400, String(roleInvalide.status));

// CSRF / same-origin
const csrfOrigine = await fetch(BASE + '/api/preferences/apparence', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json', cookie, Origin: 'https://evil.example' },
  body: JSON.stringify(apparence)
});
verifie('CSRF : Origin étrangère refusée (403)', csrfOrigine.status === 403, String(csrfOrigine.status));
const csrfFetchSite = await fetch(BASE + '/api/preferences/apparence', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json', cookie, 'Sec-Fetch-Site': 'cross-site' },
  body: JSON.stringify(apparence)
});
verifie('CSRF : Sec-Fetch-Site cross-site refusé (403)', csrfFetchSite.status === 403, String(csrfFetchSite.status));
const memeOrigine = await fetch(BASE + '/api/preferences/apparence', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json', cookie, Origin: BASE, 'Sec-Fetch-Site': 'same-origin' },
  body: JSON.stringify(apparence)
});
verifie('same-origin autorisée (200)', memeOrigine.status === 200, String(memeOrigine.status));
const csrfLogin = await fetch(BASE + '/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
  body: JSON.stringify({ identifiant: COMPTE, motDePasse: MOT_DE_PASSE })
});
verifie('CSRF : connexion cross-origin refusée (403)', csrfLogin.status === 403, String(csrfLogin.status));

// Corps JSON : type imposé + taille plafonnée
const mauvaisTypeJson = await fetch(BASE + '/api/files/upload', {
  method: 'POST',
  headers: { 'Content-Type': 'text/plain', cookie },
  body: JSON.stringify({ nom: 'x.txt', chemin: '/', taille: 1, type: 'text/plain' })
});
verifie('JSON sans application/json refusé (415)', mauvaisTypeJson.status === 415, String(mauvaisTypeJson.status));
const jsonTropGros = await fetch(BASE + '/api/folders', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ nom: 'x', chemin: '/', bourrage: 'a'.repeat(12000) })
});
verifie('corps JSON > 10 Ko refusé (400)', jsonTropGros.status === 400, String(jsonTropGros.status));

// JWT forgé (alg none) refusé
const jwtForge = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')
  + '.' + Buffer.from(JSON.stringify({ sub: 'rec00000000000000', sid: 'a'.repeat(32), exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url') + '.';
const forgeReponse = await fetch(BASE + '/api/auth/me', { headers: { cookie: 'gc_session=' + jwtForge } });
verifie('JWT alg=none refusé (401)', forgeReponse.status === 401, String(forgeReponse.status));

// Page d'accueil supprimée : l'arrivée sur le site redirige vers la connexion
const racineRedirect = await fetch(BASE + '/', { redirect: 'manual' });
verifie('racine : redirection vers la page de connexion (302)', racineRedirect.status === 302 && racineRedirect.headers.get('location') === '/login.html', `${racineRedirect.status} ${racineRedirect.headers.get('location')}`);
const indexRedirect = await fetch(BASE + '/index.html', { redirect: 'manual' });
verifie('index.html : redirection vers la page de connexion (302)', indexRedirect.status === 302 && indexRedirect.headers.get('location') === '/login.html', `${indexRedirect.status} ${indexRedirect.headers.get('location')}`);
const racineSuivie = await fetch(BASE + '/');
const racineSuivieHtml = await racineSuivie.text();
verifie('racine suivie : formulaire de connexion servi (200)', racineSuivie.status === 200 && racineSuivieHtml.includes('id="formulaire"') && racineSuivieHtml.includes('Se connecter'), String(racineSuivie.status));

// En-têtes de sécurité HTTP sur les pages et ressources statiques
const pageAccueil = await fetch(BASE + '/login.html');
verifie('page connexion : CSP HTTP stricte', (pageAccueil.headers.get('content-security-policy') || '').includes("script-src 'self'") && !(pageAccueil.headers.get('content-security-policy') || '').includes('unsafe-eval'), pageAccueil.headers.get('content-security-policy') || '');
verifie('page connexion : COOP/CORP/ nosniff / HSTS', pageAccueil.headers.get('cross-origin-opener-policy') === 'same-origin' && pageAccueil.headers.get('cross-origin-resource-policy') === 'same-origin' && pageAccueil.headers.get('x-content-type-options') === 'nosniff' && (pageAccueil.headers.get('strict-transport-security') || '').includes('max-age='));
const pageAdmin = await fetch(BASE + '/app.html');
const cspAdmin = pageAdmin.headers.get('content-security-policy') || '';
verifie('page admin : CSP HTTP dédiée', cspAdmin.includes("script-src 'self' 'unsafe-eval'"));
verifie('page admin : CSP compatible lecteur PDF EmbedPDF (WASM)', cspAdmin.includes("'wasm-unsafe-eval'") && cspAdmin.includes("worker-src 'self' blob:") && cspAdmin.includes("frame-src 'self' blob:"), cspAdmin);
const staticPost = await fetch(BASE + '/index.html', { method: 'POST', body: 'x' });
verifie('statique : POST refusé (405)', staticPost.status === 405 && (staticPost.headers.get('allow') || '').includes('GET'), String(staticPost.status));
const staticCache = await fetch(BASE + '/.env');
verifie('statique : fichier caché refusé (404)', staticCache.status === 404, String(staticCache.status));
const staticTraversee = await fetch(BASE + '/..%2fserver.js');
verifie('statique : traversée refusée (404)', staticTraversee.status === 404, String(staticTraversee.status));

// Contenu inline sandboxé + type MIME dérivé de l'extension
const contenuSecurite = await fetch(BASE + `/api/files/${fichierSecurite.id}/content`, { headers: { cookie } });
verifie('contenu inline : CSP sandbox', contenuSecurite.status === 200 && (contenuSecurite.headers.get('content-security-policy') || '').includes('sandbox'), String(contenuSecurite.status));
const fichierSvg = await televerser('image-test.svg', '/', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'text/plain');
const listeSvg = await (await fetch(BASE + '/api/files?chemin=/', { headers: { cookie } })).json();
const entreeSvg = (listeSvg.fichiers || []).find((f) => f.id === fichierSvg.id);
verifie('MIME dérivé de l’extension (.svg → image/svg+xml)', entreeSvg?.type === 'image/svg+xml', JSON.stringify(entreeSvg));

console.log('\n7d. Second administrateur : espace de stockage partagé');
const creationAdmin2 = await fetch(BASE + '/api/admin/users', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ identifiant: 'Admin2-e2e', motDePasse: 'Admin2-E2E-2026!', role: 'admin' })
});
verifie('création du second admin (201)', creationAdmin2.status === 201, String(creationAdmin2.status));
const connexionAdmin2 = await fetch(BASE + '/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ identifiant: 'Admin2-e2e', motDePasse: 'Admin2-E2E-2026!' })
});
const cookieAdmin2 = (connexionAdmin2.headers.get('set-cookie') || '').split(';')[0];
verifie('connexion du second admin (200)', connexionAdmin2.status === 200 && cookieAdmin2.startsWith('gc_session='), String(connexionAdmin2.status));
const listeAdmin2 = await fetch(BASE + '/api/files?chemin=/', { headers: { cookie: cookieAdmin2 } });
const listeAdmin2Json = await listeAdmin2.json();
verifie('second admin : voit les fichiers de l’admin principal', (listeAdmin2Json.fichiers || []).some((f) => f.id === fichierSecurite.id), JSON.stringify(listeAdmin2Json));
const contenuAdmin2 = await fetch(BASE + `/api/files/${fichierSecurite.id}/content`, { headers: { cookie: cookieAdmin2 } });
verifie('second admin : peut ouvrir un fichier de l’espace partagé', contenuAdmin2.status === 200, String(contenuAdmin2.status));
const quotaAdmin2 = await (await fetch(BASE + '/api/quota', { headers: { cookie: cookieAdmin2 } })).json();
const quotaPrincipal = await (await fetch(BASE + '/api/quota', { headers: { cookie } })).json();
verifie('second admin : quota et utilisation identiques à l’espace partagé', quotaAdmin2.utiliseOctets === quotaPrincipal.utiliseOctets && quotaAdmin2.quotaOctets === quotaPrincipal.quotaOctets, JSON.stringify({ quotaAdmin2, quotaPrincipal }));
const contenuAdmin2Fichier = Buffer.from('fichier cree par le second admin\n');
const ouvAdmin2 = await fetch(BASE + '/api/files/upload', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie: cookieAdmin2 },
  body: JSON.stringify({ nom: 'second-admin.txt', chemin: '/', taille: contenuAdmin2Fichier.length, type: 'text/plain' })
});
const autAdmin2 = await ouvAdmin2.json();
verifie('second admin : ouverture d’envoi dans l’espace partagé (200)', ouvAdmin2.status === 200 && typeof autAdmin2.uploadUrl === 'string', JSON.stringify(autAdmin2));
const envoiAdmin2 = await fetch(autAdmin2.uploadUrl, {
  method: 'PUT',
  headers: { cookie: cookieAdmin2, 'Content-Type': 'text/plain' },
  body: contenuAdmin2Fichier
});
verifie('second admin : écriture de l’envoi (200)', envoiAdmin2.status === 200, String(envoiAdmin2.status));
const finAdmin2 = await fetch(BASE + '/api/files/finalize', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie: cookieAdmin2 },
  body: JSON.stringify({ cle: autAdmin2.cle, token: autAdmin2.token })
});
const finAdmin2Json = await finAdmin2.json();
verifie('second admin : clôture de l’envoi (201)', finAdmin2.status === 201 && finAdmin2Json.fichier?.nom === 'second-admin.txt', JSON.stringify(finAdmin2Json));
const listePrincipaleApresAdmin2 = await (await fetch(BASE + '/api/files?chemin=/', { headers: { cookie } })).json();
verifie('admin principal : voit le fichier créé par le second admin', (listePrincipaleApresAdmin2.fichiers || []).some((f) => f.id === finAdmin2Json.fichier?.id), JSON.stringify(listePrincipaleApresAdmin2));
const suppressionAdmin2 = await fetch(BASE + `/api/files/${finAdmin2Json.fichier?.id}?definitif=1`, { method: 'DELETE', headers: { cookie: cookieAdmin2 } });
verifie('second admin : ne peut pas supprimer définitivement hors corbeille (400)', suppressionAdmin2.status === 400, String(suppressionAdmin2.status));
const corbeilleAdmin2 = await fetch(BASE + `/api/files/${finAdmin2Json.fichier?.id}`, { method: 'DELETE', headers: { cookie: cookieAdmin2 } });
verifie('second admin : peut mettre un fichier partagé à la corbeille (200)', corbeilleAdmin2.status === 200, String(corbeilleAdmin2.status));
const partagesAdmin2 = await fetch(BASE + '/api/shares', { headers: { cookie: cookieAdmin2 } });
verifie('second admin : accès aux partages de l’espace partagé (200)', partagesAdmin2.status === 200, String(partagesAdmin2.status));

console.log('\n7e. Interface mobile : onglet Stockage et onglet Déconnexion');
const pageAppHtml = await (await fetch(BASE + '/app.html')).text();
const occurrencesOngletStockage = (pageAppHtml.match(/data-vue="stockage"/g) || []).length;
verifie('onglet Stockage présent uniquement dans la barre mobile', occurrencesOngletStockage === 1 && /<div class="barre-mobile-app">[\s\S]*data-vue="stockage"[\s\S]*<\/div>/.test(pageAppHtml));
verifie('déconnexion mobile transformée en onglet (plus de bouton icône séparé)', /data-vue="deconnexion"[^>]*class="onglet-deconnexion"[^>]*id="btn-deconnexion-mobile"/.test(pageAppHtml) && !/btn-icone"\s+id="btn-deconnexion-mobile"/.test(pageAppHtml));
verifie('vue mobile Stockage avec espace restant affiché', pageAppHtml.includes('id="vue-stockage"') && pageAppHtml.includes('id="stockage-restant-mobile"') && pageAppHtml.includes('vue-mobile-seulement'));
const appJsTexte = await (await fetch(BASE + '/js/app.js')).text();
verifie('JS : vue stockage mobile et jauge mobile gérées', appJsTexte.includes('vue-stockage') && appJsTexte.includes('jauge-remplissage-mobile') && appJsTexte.includes("dataset.vue === 'deconnexion'") && appJsTexte.includes('estMobile'));
const styleTexte = await (await fetch(BASE + '/css/style.css')).text();
verifie('CSS : onglet déconnexion et vue stockage mobile stylés', styleTexte.includes('.onglet-deconnexion') && styleTexte.includes('.carte-stockage-mobile') && styleTexte.includes('#vue-stockage'));
verifie('barre de progression : libellé visible ajouté', pageAppHtml.includes('id="barre-operation-texte"') && pageAppHtml.includes('class="barre-operation-texte"'));
verifie('barre de progression : plus haute et plus contrastée', /\.barre-operation\s*\{[^}]*height:\s*14px/.test(styleTexte) && styleTexte.includes('.barre-operation-texte') && styleTexte.includes('barre-operation-rayures'));
verifie('barre de progression : libellé mis à jour et téléchargement signalé', appJsTexte.includes("barre-operation-texte") && appJsTexte.includes("Téléchargement de ' + f.nom"));

console.log('\n7f. Visionneuse PowerPoint en lecture seule');
const docsJsTexte = await (await fetch(BASE + '/js/documents.js')).text();
const docsCssTexte = await (await fetch(BASE + '/css/documents.css')).text();
const partageJsTexte = await (await fetch(BASE + '/js/partage-public.js')).text();
const debutPpt = docsJsTexte.indexOf('PowerPoint : visionneuse de diapositives en lecture seule');
const finPpt = docsJsTexte.indexOf('function creerEditeur');
const blocPpt = debutPpt >= 0 && finPpt > debutPpt ? docsJsTexte.slice(debutPpt, finPpt) : '';
verifie('PowerPoint : visionneuse de diapositives (formes et textes rendus)', blocPpt.includes('rendreDiapositivePpt') && blocPpt.includes('gc-ppt-diapo') && blocPpt.includes('gc-ppt-forme') && blocPpt.includes('rendreTablePpt'));
verifie('PowerPoint : aucun champ éditable dans la visionneuse', blocPpt.length > 0 && !/<textarea|createElement\(['"]textarea|['"]textarea['"]|\.contentEditable\s*=|setAttribute\(['"]contenteditable/i.test(blocPpt));
verifie('PowerPoint : jamais modifié et octets d’origine retournés', blocPpt.includes('estModifie: function () { return false; }') && blocPpt.includes('obtenirOctets: function () { return Promise.resolve(enregistreOctets); }') && blocPpt.includes('marquerEnregistre: function () {}'));
verifie('PowerPoint : mode présentation (une seule diapositive visible)', blocPpt.includes('afficherDiapositive') && blocPpt.includes('section.hidden = !actif') && blocPpt.includes('sections = feuilles.map') && blocPpt.includes('afficherDiapositive(0)'));
verifie('PowerPoint : navigation boutons, compteur et clic', blocPpt.includes("creer('button', 'gc-ppt-btn', '‹ Précédente')") && blocPpt.includes("creer('button', 'gc-ppt-btn', 'Suivante ›')") && blocPpt.includes("creer('span', 'gc-ppt-compteur'") && blocPpt.includes("compteur.textContent = 'Diapositive '") && blocPpt.includes('btnPrec.disabled') && blocPpt.includes('btnSuiv.disabled') && blocPpt.includes('diapositiveSuivante') && blocPpt.includes('liste.addEventListener(\'click\''));
verifie('PowerPoint : navigation clavier et nettoyage du listener', blocPpt.includes('surTouchePpt') && blocPpt.includes("touche === 'ArrowRight'") && blocPpt.includes("touche === 'ArrowLeft'") && blocPpt.includes('document.addEventListener(\'keydown\', surTouchePpt)') && blocPpt.includes('document.removeEventListener(\'keydown\', surTouchePpt)'));
verifie('PowerPoint : styles de diapositives présents', docsCssTexte.includes('.gc-ppt-cadre') && docsCssTexte.includes('.gc-ppt-diapo') && docsCssTexte.includes('.gc-ppt-forme') && docsCssTexte.includes('.gc-ppt-table'));
verifie('PowerPoint : styles de présentation et navigation', docsCssTexte.includes('.gc-ppt-section[hidden]') && docsCssTexte.includes('.gc-ppt-nav') && docsCssTexte.includes('.gc-ppt-btn') && docsCssTexte.includes('.gc-ppt-compteur') && docsCssTexte.includes('prefers-reduced-motion'));
const blocBoutonPpt = docsCssTexte.slice(docsCssTexte.indexOf('.gc-ppt-btn {'), docsCssTexte.indexOf('.gc-ppt-btn:hover'));
verifie('PowerPoint : boutons lisibles en thème sombre (contraste fixe)', blocBoutonPpt.includes('background: #ffffff;') && blocBoutonPpt.includes('color: #11111c;') && docsCssTexte.includes('background: #ececf4;') && docsCssTexte.includes('background: #f0f0fc;'));
verifie('PowerPoint : admin sans bouton Enregistrer, pied de page lecture seule', appJsTexte.includes("const estPowerPoint = kind === 'powerpoint'") && appJsTexte.includes("else if (estPowerPoint)") && appJsTexte.includes("btn.hidden = true") && appJsTexte.includes("Lecture seule — aperçu des diapositives"));
verifie('PowerPoint : partage public en lecture seule', partageJsTexte.includes("typeDoc === 'powerpoint'") && partageJsTexte.includes('bouton.hidden = true') && partageJsTexte.includes('aperçu des diapositives'));

console.log('\n7g. Word/Excel : ouverture dans MarianSpace (Writer/Data)');
const debutMarian = docsJsTexte.indexOf('Word → HTML et Excel → classeur MarianSpace');
const finMarian = docsJsTexte.indexOf('function creerEditeur');
const blocMarian = debutMarian >= 0 && finMarian > debutMarian ? docsJsTexte.slice(debutMarian, finMarian) : '';
verifie('MarianSpace : conversions Word/Excel et handshake présents', blocMarian.includes('convertirWordEnHtml') && blocMarian.includes('convertirExcelPourMarianSpace') && blocMarian.includes('marian-space:ready') && blocMarian.includes('givecloud:open-document') && blocMarian.includes('givecloud:open-data') && blocMarian.includes('marian-space:document-loaded') && blocMarian.includes('marian-space:data-loaded'));
verifie('MarianSpace : conversions retour HTML→DOCX et classeur→XLSX', blocMarian.includes('function convertirHtmlEnDocx') && blocMarian.includes('function convertirClasseurEnXlsx') && blocMarian.includes('word/document.xml') && blocMarian.includes('w:hyperlink') && blocMarian.includes('xmlStylesXlsxDoc') && blocMarian.includes('xl/styles.xml') && docsJsTexte.includes('convertirHtmlEnDocx: convertirHtmlEnDocx') && docsJsTexte.includes('convertirClasseurEnXlsx: convertirClasseurEnXlsx'));
verifie('MarianSpace : sauvegarde GiveCloud gérée par documents.js', blocMarian.includes("'givecloud:save-document'") && blocMarian.includes("'givecloud:save-data'") && blocMarian.includes("type: 'givecloud:save-result'") && blocMarian.includes('opts.onEnregistrer') && blocMarian.includes('convertirHtmlEnDocx(donnees.html') && blocMarian.includes('convertirClasseurEnXlsx(donnees.workbook'));
verifie('MarianSpace : origine contrôlée et fenêtre opener vérifiée', docsJsTexte.includes('window.GC_MARIANSPACE_ORIGIN || window.location.origin') && blocMarian.includes('event.origin !== MARIANSPACE_ORIGIN') && blocMarian.includes('event.source !== fenetre') && blocMarian.includes('window.open(urlMarianSpace(app)'));
verifie('MarianSpace : mapping Word (.docx/.docm) → writer, Excel → data', docsJsTexte.includes("if (t === 'word' && EXT_WORD[ext]) return 'writer'") && docsJsTexte.includes("if (t === 'excel') return 'data'") && docsJsTexte.includes('appMarianSpace: appMarianSpace') && docsJsTexte.includes('ouvrirMarianSpace: ouvrirMarianSpace'));
verifie('MarianSpace : Word converti en HTML sémantique (titres, listes, tableaux, liens)', blocMarian.includes('titreWord') && blocMarian.includes('rendreRunsWord') && blocMarian.includes('rendreTableWord') && blocMarian.includes("'<strong>'") && blocMarian.includes("'<ul>'") && blocMarian.includes('rel.externe'));
verifie('MarianSpace : Excel converti en classeur multi-feuilles avec styles et formules', blocMarian.includes('lireStylesXlsx') && blocMarian.includes("cellule.formula = '=' + cell.f") && blocMarian.includes('version: 2, name: baseName') && blocMarian.includes('MARIANSPACE_MAX_LIGNES') && blocMarian.includes('MARIANSPACE_MAX_COLONNES'));
verifie('MarianSpace : styles xlsx lus (gras, italique, souligné, alignement)', blocMarian.includes('cellXfs') && blocMarian.includes('fontId') && blocMarian.includes("align: (h === 'center' || h === 'centercontinuous')") && blocMarian.includes('underline'));
verifie('MarianSpace : app.js ouvre Word/Excel synchroniquement au clic', appJsTexte.includes('function ouvrirDansMarianSpace') && appJsTexte.includes('window.GC_Documents.ouvrirMarianSpace(f.nom, f.type') && appJsTexte.includes("(kind === 'word' || kind === 'excel')"));
verifie('MarianSpace : bascule vers l’éditeur intégré si popup bloquée', appJsTexte.includes("session.erreur === 'popup'") && appJsTexte.includes('Fenêtre bloquée : autorisez les pop-ups'));
verifie('MarianSpace : bouton public « Ouvrir dans MarianSpace » pour Word/Excel', partageJsTexte.includes('function ajouterBoutonMarianSpace') && partageJsTexte.includes('lectureSeule: Boolean(lectureSeule)') && partageJsTexte.includes("'Ouvrir dans ' + libelle"));
verifie('MarianSpace : versions assets GiveCloud à jour', pageAppHtml.includes('js/documents.js?v=20261230-8') && pageAppHtml.includes('js/app.js?v=20261230-6') && pageAppHtml.includes('css/documents.css?v=20261230-5'));
const repMarianWriter = await fetch(BASE + '/marianspace/writer/index.html');
const htmlMarianWriter = await repMarianWriter.text();
const cspMarianWriter = repMarianWriter.headers.get('content-security-policy') || '';
verifie('MarianSpace local : page Writer servie avec CSP dédiée', repMarianWriter.status === 200 && htmlMarianWriter.includes('MarianSpace Writer') && cspMarianWriter.includes("script-src 'self'") && cspMarianWriter.includes("style-src 'self' 'unsafe-inline'"), String(repMarianWriter.status));
const repMarianData = await fetch(BASE + '/marianspace/data/index.html');
const htmlMarianData = await repMarianData.text();
verifie('MarianSpace local : page Data servie avec onglets', repMarianData.status === 200 && htmlMarianData.includes('MarianSpace Data') && htmlMarianData.includes('sheetTabs') && htmlMarianData.includes('addSheetBtn'), String(repMarianData.status));
for (const ressourceMarian of ['/marianspace/writer/app.js', '/marianspace/writer/style.css', '/marianspace/data/app.js', '/marianspace/data/style.css']) {
  const r = await fetch(BASE + ressourceMarian);
  verifie(`MarianSpace local : ${ressourceMarian} servi (200)`, r.status === 200, String(r.status));
}
verifie('MarianSpace local : origine = location.origin et chemin /marianspace/', docsJsTexte.includes('window.GC_MARIANSPACE_ORIGIN || window.location.origin') && docsJsTexte.includes("var MARIANSPACE_CHEMIN = '/marianspace/'"));
verifie('MarianSpace local : lien vers le site officiel en bas de page', htmlMarianWriter.includes('https://killx95.github.io/mspace/') && htmlMarianData.includes('https://killx95.github.io/mspace/') && htmlMarianWriter.includes('Site officiel MarianSpace') && htmlMarianData.includes('Site officiel MarianSpace') && htmlMarianWriter.includes('target="_blank" rel="noopener noreferrer"') && htmlMarianData.includes('target="_blank" rel="noopener noreferrer"'));
const cssMarianWriter = await (await fetch(BASE + '/marianspace/writer/style.css')).text();
const cssMarianData = await (await fetch(BASE + '/marianspace/data/style.css')).text();
verifie('MarianSpace local : lien officiel stylé', cssMarianWriter.includes('.official-link') && cssMarianData.includes('.official-link'));
const jsMarianWriter = await (await fetch(BASE + '/marianspace/writer/app.js')).text();
const jsMarianData = await (await fetch(BASE + '/marianspace/data/app.js')).text();
verifie('MarianSpace Writer : Save envoie le document à GiveCloud', jsMarianWriter.includes('givecloud:save-document') && jsMarianWriter.includes('givecloud:save-result') && jsMarianWriter.includes('Saved to GiveCloud') && jsMarianWriter.includes('sauvegarderDansGiveCloud') && jsMarianWriter.includes('givecloudLie'));
verifie('MarianSpace Data : Save envoie le classeur à GiveCloud', jsMarianData.includes('givecloud:save-data') && jsMarianData.includes('givecloud:save-result') && jsMarianData.includes('Saved to GiveCloud') && jsMarianData.includes('construireClasseurPayload') && jsMarianData.includes('sauvegarderDansGiveCloud') && jsMarianData.includes('givecloudLie'));
verifie('GiveCloud admin : enregistrement MarianSpace via PUT /document', appJsTexte.includes('function enregistrerDepuisMarianSpace') && appJsTexte.includes("'/api/files/' + f.id + '/document'") && appJsTexte.includes('onEnregistrer: function (octets)') && appJsTexte.includes('lectureSeule: !estAdmin()') && appJsTexte.includes('estAdmin()'));
verifie('MarianSpace : lecture seule respectée pour le rôle lecteur', blocMarian.includes('readOnly: Boolean(opts.lectureSeule)') && jsMarianWriter.includes('givecloudLie = !data.readOnly') && jsMarianData.includes('givecloudLie = !donnees.readOnly'));
verifie('GiveCloud public : enregistrement MarianSpace via PUT /content', partageJsTexte.includes('function enregistrerOctets(octets)') && partageJsTexte.includes('enregistrerOctets(donnees)') && partageJsTexte.includes("method: 'PUT'") && partageJsTexte.includes('Content-Type'));

console.log('\n7g-bis. Polices auto-hébergées Writer/Data');
const pageFontsCss = await fetch(BASE + '/vendor/fonts/fonts.css');
const cssFonts = await pageFontsCss.text();
verifie('Polices : fonts.css auto-hébergé servi (200)', pageFontsCss.status === 200 && cssFonts.includes("@font-face") && cssFonts.includes("font-family: 'Inter'") && cssFonts.includes("font-family: 'Caveat'") && cssFonts.includes("font-family: 'Roboto'"), String(pageFontsCss.status));
const policesReferences = Array.from(cssFonts.matchAll(/url\('\.\/files\/([^']+\.woff2)'\)/g)).map((m) => m[1]);
verifie('Polices : @font-face locaux sans CDN', policesReferences.length > 150 && !/https?:\/\//.test(cssFonts) && new Set(policesReferences).size > 140, String(policesReferences.length));
const policeWoff = await fetch(BASE + '/vendor/fonts/files/roboto-400.woff2');
verifie('Polices : fichier woff2 local servi en font/woff2', policeWoff.status === 200 && (policeWoff.headers.get('content-type') || '').includes('font/woff2') && Number(policeWoff.headers.get('content-length') || 0) > 1000, String(policeWoff.status));
const repFontsJs = await fetch(BASE + '/marianspace/fonts.js');
const jsFonts = await repFontsJs.text();
const vm = await import('node:vm');
const sandboxFonts = { window: {} };
vm.runInNewContext(jsFonts, sandboxFonts);
const catalogueFonts = sandboxFonts.window.MARIANSPACE_FONTES || [];
const helpersFonts = sandboxFonts.window.MarianSpaceFontes || {};
verifie('Polices : catalogue partagé > 150 familles', repFontsJs.status === 200 && catalogueFonts.length > 150 && catalogueFonts.some((f) => f.nom === 'Inter') && catalogueFonts.some((f) => f.nom === 'Playfair Display') && catalogueFonts.some((f) => f.nom === 'Arial' && f.systeme === true), String(catalogueFonts.length));
verifie('Polices : helpers partagés normaliser / nom / catégories', typeof helpersFonts.normaliser === 'function' && helpersFonts.normaliser("'Caveat', cursive") === "'Caveat', cursive" && helpersFonts.nomDepuisValeur("'Playfair Display', serif") === 'Playfair Display' && helpersFonts.normaliser('x;background:url(javascript:1)') === '' && Array.isArray(helpersFonts.categories) && helpersFonts.categories.length >= 5);
verifie('Polices : Writer charge fonts.css et fonts.js locaux (sans Google Fonts)', htmlMarianWriter.includes('/vendor/fonts/fonts.css') && htmlMarianWriter.includes('/marianspace/fonts.js') && !htmlMarianWriter.includes('fonts.googleapis.com') && !htmlMarianWriter.includes('fonts.gstatic.com') && htmlMarianWriter.includes('id="fontName"'));
verifie('Polices : Data charge fonts.css et fonts.js locaux (sans Google Fonts)', htmlMarianData.includes('/vendor/fonts/fonts.css') && htmlMarianData.includes('/marianspace/fonts.js') && !htmlMarianData.includes('fonts.googleapis.com') && !htmlMarianData.includes('fonts.gstatic.com') && htmlMarianData.includes('id="fontFamily"') && htmlMarianData.includes('id="fontSize"'));
verifie('Polices : Writer remplit le sélecteur et autorise font-family/font-size', jsMarianWriter.includes('MarianSpaceFontes.remplirSelect(fontName)') && jsMarianWriter.includes('"font-family", "font-size"') && jsMarianWriter.includes('function valeurStyleAutorisee') && jsMarianWriter.includes('prop === "font-family"') && jsMarianWriter.includes('prop === "font-size"'));
verifie('Polices : Writer filtre les valeurs CSS dangereuses', jsMarianWriter.includes("if (!WRITER_STYLES_AUTORISES.has(prop)) return;") && jsMarianWriter.includes('if (!valeurStyleAutorisee(prop, val)) return;') && jsMarianWriter.includes("if (/url\\s*\\(|expression\\s*\\(|javascript:|@import|behavior\\s*:|-moz-binding/i.test(val)) return false;"));
verifie('Polices : Data persiste et applique fontFamily/fontSize', jsMarianData.includes('normaliserPoliceCellule') && jsMarianData.includes('normaliserTailleCellule') && jsMarianData.includes('fontFamily: normaliserPoliceCellule(s.fontFamily)') && jsMarianData.includes('fontSize: normaliserTailleCellule(s.fontSize)') && jsMarianData.includes('function appliquerStyleCellule') && jsMarianData.includes('td.style.fontFamily = cell.fontFamily') && jsMarianData.includes('td.style.fontSize = cell.fontSize + "pt"') && jsMarianData.includes('function synchroniserControlesFormat'));
verifie('Polices : Data sélecteurs remplis et effacement du formatage', jsMarianData.includes('MarianSpaceFontes.remplirSelect(fontFamily') && jsMarianData.includes('fontFamily.addEventListener("change"') && jsMarianData.includes('fontSize.addEventListener("change"') && jsMarianData.includes('c.fontFamily = ""; c.fontSize = 0;'));
verifie('Polices : Word → HTML lit rFonts et w:sz', blocMarian.includes('function styleRunWord') && blocMarian.includes("premierNom(rPr, 'rFonts')") && blocMarian.includes("premierNom(rPr, 'sz')") && blocMarian.includes("font-family: '"));
verifie('Polices : Word HTML → DOCX écrit rFonts et w:sz', blocMarian.includes('if (style.font) parts.push(\'<w:rFonts w:ascii=') && blocMarian.includes('w:sz w:val="\' + style.size') && blocMarian.includes('w:szCs'));
verifie('Polices : Excel lit et écrit name/sz', blocMarian.includes("premierNom(font, 'name')") && blocMarian.includes("premierNom(font, 'sz')") && blocMarian.includes('fontFamily: nameEl ? String(nameEl.getAttribute(\'val\') || \'\') : \'\'') && blocMarian.includes('function nomPoliceXlsxDoc') && blocMarian.includes('<name val="\' + escXmlDoc(police.name)') && blocMarian.includes('<sz val="\' + police.size'));
verifie('Polices : CSP publique et pages admin autorisent les polices locales', cspModifiable.includes("font-src 'self'") && pageAppHtml.includes("font-src 'self'") && pageAppHtml.includes('vendor/fonts/fonts.css'));
verifie('Polices : lecteur public en mode lecture sans enregistrement', partageJsTexte.includes("var lectureSeule = racine.dataset.mode === 'lecteur'") && partageJsTexte.includes("var urlLecture = lectureSeule ? urlFichier : urlContenu") && partageJsTexte.includes('ta.readOnly = lectureSeule') && partageJsTexte.includes('lectureSeule || powerpointLectureSeule') && partageJsTexte.includes('racine.dataset.mode === \'lecteur\''));

console.log('\n7h. Lecteur PDF EmbedPDF v3 auto-hébergé');
const blocPdf = docsJsTexte.slice(
  docsJsTexte.indexOf('PDF : lecteur et éditeur EmbedPDF'),
  docsJsTexte.indexOf('PowerPoint : visionneuse de diapositives en lecture seule')
);
verifie('EmbedPDF : module auto-hébergé chargé sans CDN', blocPdf.includes('chargerEmbedPDF') && blocPdf.includes("import('/vendor/embedpdf/embedpdf.js')") && !blocPdf.includes('cdn.jsdelivr.net') && !blocPdf.includes('unpkg.com'));
verifie('EmbedPDF : moteur, worker, WASM et encodeur pointés vers /vendor/embedpdf/', blocPdf.includes("assetsUrl: '/vendor/embedpdf/'") && blocPdf.includes("worker: '/vendor/embedpdf/embedpdf-worker.js'") && blocPdf.includes("encoderWorker: '/vendor/embedpdf/encoder-worker.js'"));
verifie('EmbedPDF : aperçu et édition (annotations, formulaires, pages, signature)', blocPdf.includes('EmbedPDF.init(config)') && blocPdf.includes("src: { kind: 'bytes', bytes: octets }") && blocPdf.includes("'documents.open': false") && blocPdf.includes("'documents.tabs': false") && blocPdf.includes('gc-pdf-embed'));
verifie('EmbedPDF : lecture seule et détection des modifications', blocPdf.includes('readOnly: Boolean(lectureSeule)') && blocPdf.includes('onUnsavedChangesChanged') && blocPdf.includes('estModifie: function () { return modifie; }') && blocPdf.includes('obtenirOctets: function ()') && blocPdf.includes('marquerEnregistre: function ()') && blocPdf.includes('detruire: function ()'));
verifie('EmbedPDF : sauvegarde branchée sur GiveCloud (admin + partage public)', blocPdf.includes('saveFile: function (fichier, info)') && blocPdf.includes("info.kind === 'document'") && blocPdf.includes('onEnregistrer(new Uint8Array(tampon))') && appJsTexte.includes('onEnregistrer: async function (octets)') && partageJsTexte.includes('optionsEditeur.onEnregistrer = enregistrerOctets') && partageJsTexte.includes('await editeur.marquerEnregistre()'));
verifie('EmbedPDF : styles du lecteur dans la page', docsCssTexte.includes('.gc-pdf-embed') && docsCssTexte.includes('.gc-pdf-embed embedpdf-viewer'));
const embedVersion = await fetch(BASE + '/vendor/embedpdf/embedpdf.js');
const embedTexte = await embedVersion.text();
verifie('EmbedPDF : point d’entrée vendorisé servi avec les versions attendues', embedVersion.status === 200 && embedTexte.includes('./chunks/wasm-url-asset-wNdOun8T.js') && appJsTexte === (await (await fetch(BASE + '/js/app.js')).text()) && pageAppHtml.includes("'wasm-unsafe-eval'"), String(embedVersion.status));
const partageWord = await fetch(BASE + '/api/shares', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', cookie },
  body: JSON.stringify({ fileId: docTeleverse.id, heures: 24, modifiable: true })
});
const partageWordJson = await partageWord.json();
const pageWordEditable = await fetch(BASE + `/api/s/${partageWordJson.partage?.token}/edit/${docTeleverse.id}`);
const htmlWordEditable = await pageWordEditable.text();
verifie('Word : page publique modifiable avec scripts MarianSpace à jour', pageWordEditable.status === 200 && htmlWordEditable.includes('/js/documents.js?v=20261230-8') && htmlWordEditable.includes('/js/partage-public.js?v=20261230-5') && htmlWordEditable.includes('data-mode="editeur"') && htmlWordEditable.includes('/vendor/fonts/fonts.css'), String(pageWordEditable.status));
if (partageWordJson.partage?.id) {
  await fetch(BASE + '/api/shares/' + partageWordJson.partage.id, { method: 'DELETE', headers: { cookie } });
}

console.log('\n8. Déconnexion');
const deconnexion = await fetch(BASE + '/api/auth/logout', { method: 'POST', headers: { cookie } });
verifie('déconnexion (200)', deconnexion.status === 200, String(deconnexion.status));
const apres = await fetch(BASE + '/api/files?chemin=/', { headers: { cookie } });
verifie('session invalidée (401)', apres.status === 401, String(apres.status));

console.log('\n8b. Rate limiting : IP socket non usurpable');
let dernierLogin = null;
for (let i = 1; i <= 6; i++) {
  dernierLogin = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': `203.0.113.${i}`,
      'CF-Connecting-IP': `198.51.100.${i}`,
      'X-Real-IP': `192.0.2.${i}`
    },
    body: JSON.stringify({ identifiant: `inconnu-${i}`, motDePasse: 'MauvaisMotDePasse-1' })
  });
}
verifie('6e tentative avec en-têtes IP usurpés bloquée (429)', dernierLogin.status === 429, String(dernierLogin.status));

// ───────────────────────── Bilan ─────────────────────────

console.log('\n────────────────────────────────');
console.log(`  ${reussites} test(s) réussi(s), ${echecs} échec(s)`);
console.log('────────────────────────────────\n');

serveur.kill();
await fsp.rm(dossier, { recursive: true, force: true });
process.exit(echecs ? 1 : 0);
