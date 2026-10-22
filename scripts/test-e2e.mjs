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

// ───────────────────────── Lancement ─────────────────────────

const dossier = await fsp.mkdtemp(path.join(os.tmpdir(), 'givecloud-test-'));
process.env.PORT = String(PORT);
process.env.STOCKAGE_RACINE = path.join(dossier, 'stockage');
process.env.BASE_DONNEES = path.join(dossier, 'data', 'givecloud.db');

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

if (!await attendreServeur()) {
  console.error('✖ Le serveur n\'a pas démarré.');
  serveur.kill();
  process.exit(1);
}

console.log('\n── Serveur démarré sur ' + BASE + ' ──\n');

// ───────────────────────── Tests ─────────────────────────

console.log('1. Santé du serveur');
const sante = await (await fetch(BASE + '/api/health')).json();
verifie('health répond ok', sante.ok === true, JSON.stringify(sante));
verifie('health expose le disque', Boolean(sante.disque && sante.disque.racine), JSON.stringify(sante.disque));
verifie('health expose la limite de fichier', sante.maxFichierOctets > 0, String(sante.maxFichierOctets));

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

// Le fichier doit êtrephysiquement sur le disque, à la bonne taille.
const cheminDisque = path.join(process.env.STOCKAGE_RACINE, 'donnees', ...autorisation.cle.split('/'));
const statDisque = await fsp.stat(cheminDisque);
verifie('fichier présent sur le disque', statDisque.isFile());
verifie('taille sur le disque correcte', statDisque.size === contenu.length, `${statDisque.size} ≠ ${contenu.length}`);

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

console.log('\n7. Corbeille');
const suppression = await fetch(BASE + `/api/files/${trouve.id}`, { method: 'DELETE', headers: { cookie } });
verifie('mise à la corbeille (200)', suppression.status === 200, String(suppression.status));
const corbeille = await (await fetch(BASE + '/api/trash', { headers: { cookie } })).json();
verifie('fichier présent dans la corbeille', (corbeille.fichiers || []).some((f) => f.id === trouve.id));
const definitive = await fetch(BASE + `/api/files/${trouve.id}?definitif=1`, { method: 'DELETE', headers: { cookie } });
verifie('suppression définitive (200)', definitive.status === 200, String(definitive.status));
const disparu = await fsp.stat(cheminDisque).then(() => false, () => true);
verifie('fichier effacé du disque', disparu);

console.log('\n8. Déconnexion');
const deconnexion = await fetch(BASE + '/api/auth/logout', { method: 'POST', headers: { cookie } });
verifie('déconnexion (200)', deconnexion.status === 200, String(deconnexion.status));
const apres = await fetch(BASE + '/api/files?chemin=/', { headers: { cookie } });
verifie('session invalidée (401)', apres.status === 401, String(apres.status));

// ───────────────────────── Bilan ─────────────────────────

console.log('\n────────────────────────────────');
console.log(`  ${reussites} test(s) réussi(s), ${echecs} échec(s)`);
console.log('────────────────────────────────\n');

serveur.kill();
await fsp.rm(dossier, { recursive: true, force: true });
process.exit(echecs ? 1 : 0);
