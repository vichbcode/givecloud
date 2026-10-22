// ═══════════════════════════════════════════════════════════════
// GiveCloud — inventaire des disques disponibles
//
// Affiche tous les volumes montés sur la machine, leur type de
// système de fichiers et l'espace libre : c'est ce script qui sert
// à choisir STOCKAGE_RACINE.
//
//   node scripts/infos-disques.mjs
//
// Sous Windows : liste les lecteurs (C:, D:, E:…).
// Sous Linux   : liste les points de montage (/, /mnt/givecloud…).
// ═══════════════════════════════════════════════════════════════

import os from 'node:os';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const GO = 1024 ** 3;
const MO = 1024 ** 2;

function formater(octets) {
  if (octets >= GO) return (octets / GO).toFixed(1).replace('.', ',') + ' Go';
  if (octets >= MO) return (octets / MO).toFixed(0) + ' Mo';
  return octets + ' o';
}

async function infos(chemin) {
  try {
    const st = await fsp.statfs(chemin);
    const bloc = Number(st.bsize) || 4096;
    const total = (Number(st.blocks) || 0) * bloc;
    const libre = (Number(st.bavail) || Number(st.bfree) || 0) * bloc;
    return { total, libre };
  } catch {
    return null;
  }
}

const systeme = process.platform;
console.log(`\nGiveCloud — disques détectés (${systeme}, ${os.hostname()})\n`);

const cibles = [];

if (systeme === 'win32') {
  // Lecteurs Windows : on scanne les lettres de A: à Z:.
  for (let i = 0; i < 26; i++) {
    const lettre = String.fromCharCode(65 + i) + ':\\';
    if (fs.existsSync(lettre)) cibles.push({ chemin: lettre, nom: 'volume' });
  }
} else {
  // Points de montage Linux : /proc/mounts.
  try {
    const contenu = await fsp.readFile('/proc/mounts', 'utf8');
    const vues = new Set();
    for (const ligne of contenu.split('\n')) {
      const champs = ligne.trim().split(/\s+/);
      if (!champs[0]) continue;
      const point = champs[1];
      if (!point.startsWith('/')) continue;
      if (!/^(ext4|exfat|fat32|fat|ntfs|ntfs3|btrfs|xfs|f2fs|vfat)$/i.test(champs[2] || '')) continue;
      if (vues.has(point)) continue;
      vues.add(point);
      cibles.push({ chemin: point, nom: champs[2] });
    }
  } catch {
    cibles.push({ chemin: '/', nom: 'racine' });
  }
}

const lignes = [];
for (const cible of cibles) {
  const i = await infos(cible.chemin);
  if (!i) continue;
  let ecriture = false;
  try {
    await fsp.access(cible.chemin, fs.constants.W_OK);
    ecriture = true;
  } catch { /* lecture seule */ }
  lignes.push({
    chemin: cible.chemin,
    type: cible.nom,
    total: i.total,
    libre: i.libre,
    utilise: i.total - i.libre,
    ecriture
  });
}

const largeur = Math.max(24, ...lignes.map((l) => l.chemin.length));
console.log('  ' + 'CHEMIN'.padEnd(largeur) + '  TYPE     ' + 'LIBRE'.padStart(10) + '  ' + 'TOTAL'.padStart(10) + '  ÉCRITURE');
console.log('  ' + '─'.repeat(largeur + 40));

for (const l of lignes) {
  console.log(
    '  ' + l.chemin.padEnd(largeur) + '  ' + String(l.type).padEnd(8) +
    '  ' + formater(l.libre).padStart(10) + '  ' + formater(l.total).padStart(10) +
    '  ' + (l.ecriture ? 'oui' : 'NON (lecture seule)')
  );
}

console.log('\n  → STOCKAGE_RACINE doit pointer vers le volume de ton disque dur.');
console.log('  → Windows : E:\\GiveCloud     Linux : /mnt/givecloud\n');

// Le dossier de stockage par défaut, s'il existe déjà.
const defaut = path.join(process.cwd(), 'stockage');
if (await infos(defaut)) {
  console.log(`  Dossier de stockage par défaut détecté : ${defaut}\n`);
}

const plusDePlace = lignes.filter((l) => l.ecriture && l.libre > 5 * GO).sort((a, b) => b.libre - a.libre);
if (plusDePlace.length) {
  console.log('  Candidats (écriture possible, > 5 Go libres) :');
  for (const l of plusDePlace) console.log(`    - ${l.chemin}  (${formater(l.libre)} libres)`);
  console.log('');
}
