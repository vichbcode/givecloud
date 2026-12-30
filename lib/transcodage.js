// ═══════════════════════════════════════════════════════════════
// GiveCloud — préparation des vidéos pour le navigateur
// ═══════════════════════════════════════════════════════════════
// Les navigateurs ne lisent pas nativement les conteneurs MKV/AVI et
// certains codecs (HEVC, AC3, DTS…). On produit une version MP4 lisible
// avec ffmpeg :
//   • remux sans perte si H.264 + AAC/MP3 (très rapide) ;
//   • transcodage H.264/AAC sinon (plus lent) ;
//   • extraction AAC pour les fichiers audio.
// Le résultat est mis en cache sur le disque, puis servi avec Range.
// Aucune entrée utilisateur n'est passée à un shell : spawn(args[]).

import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';

import * as disque from './disque.js';

const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';
const MAX_CONVERSIONS = 1;
const DELAI_MAX_MS = 2 * 60 * 60 * 1000;
const DELAI_SOUS_TITRE_MS = 30 * 60 * 1000;
const HAUTEUR_MAX_DEFAUT = 1080;
const AUDIO_REMUX = new Set(['aac', 'mp3']);
const PIX_REMUX = new Set(['yuv420p', 'yuvj420p']);
const SOUS_TITRE_IMAGE = /pgs|dvd|dvb|hdmv/i;

const jobs = new Map();
const sondages = new Map();
let actifs = 0;
const attente = [];

function cleConversionValide(cle) {
  return /^rec[0-9a-f]+-\d+-\d+-(remux|remux-audio|transcode|audio)(-h\d+)?-a-?\d+$/i.test(String(cle || ''));
}

function hauteurMaxDe(env) {
  const n = Number(env && env.LECTURE_MAX_HAUTEUR);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : HAUTEUR_MAX_DEFAUT;
}

function cleSousTitreValide(cle) {
  return /^rec[0-9a-f]+-\d+-\d+-s\d+$/i.test(String(cle || ''));
}

function cheminCache(env, cle, audio) {
  if (!cleConversionValide(cle)) throw new Error('CLE_CACHE_INVALIDE');
  return path.join(disque.dossierCache(env), cle + (audio ? '.m4a' : '.mp4'));
}

function cheminSousTitre(env, cle) {
  if (!cleSousTitreValide(cle)) throw new Error('CLE_CACHE_INVALIDE');
  return path.join(disque.dossierCache(env), cle + '.vtt');
}

function attendreTour() {
  if (actifs < MAX_CONVERSIONS) {
    actifs += 1;
    return Promise.resolve();
  }
  return new Promise(function (resolve) { attente.push(resolve); });
}

function libererTour() {
  const suivant = attente.shift();
  if (suivant) suivant();
  else actifs = Math.max(0, actifs - 1);
}

function executer(cmd, args, opts = {}) {
  return new Promise(function (resolve, reject) {
    const p = spawn(cmd, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    let sortie = '';
    let erreur = '';
    let termine = false;
    const minuteur = setTimeout(function () {
      if (termine) return;
      termine = true;
      try { p.kill('SIGKILL'); } catch { /* ignore */ }
      reject(new Error('DÉLAI_DÉPASSÉ'));
    }, opts.timeout || DELAI_MAX_MS);
    minuteur.unref();

    p.stdout.on('data', function (d) {
      sortie += d.toString();
      if (sortie.length > 200_000) sortie = sortie.slice(-100_000);
      if (opts.onData) opts.onData(sortie);
    });
    p.stderr.on('data', function (d) {
      erreur += d.toString();
      if (erreur.length > 20_000) erreur = erreur.slice(-10_000);
    });
    p.on('error', function (err) {
      if (termine) return;
      termine = true;
      clearTimeout(minuteur);
      reject(err && err.code === 'ENOENT'
        ? new Error('FFMPEG_INDISPONIBLE')
        : new Error('CONVERSION_IMPOSSIBLE : ' + (err && err.message ? err.message : 'échec de ffmpeg')));
    });
    p.on('close', function (code, signal) {
      if (termine) return;
      termine = true;
      clearTimeout(minuteur);
      if (code === 0) {
        resolve(sortie);
        return;
      }
      const detail = String(erreur || '').split(/\r?\n/)
        .filter(function (l) { return l.trim(); })
        .slice(-4).join(' | ').slice(-800);
      let message;
      if (code === 137 || signal === 'SIGKILL') {
        message = 'MÉMOIRE_INSUFFISANTE : cette vidéo dépasse les capacités du serveur.';
      } else if (/no space left/i.test(erreur)) {
        message = 'DISQUE_PLEIN : plus d’espace pour la conversion.';
      } else {
        message = detail || 'CONVERSION_IMPOSSIBLE';
      }
      console.error('ffmpeg a échoué (code ' + code + (signal ? ', signal ' + signal : '')
        + ') : ' + (detail || '(aucun détail)'));
      reject(new Error(message));
    });
  });
}

function langueDe(s) {
  return String((s.tags && (s.tags.language || s.tags.LANGUAGE)) || '').trim();
}

function titreDe(s) {
  return String((s.tags && (s.tags.title || s.tags.TITLE)) || '').trim();
}

async function sonder(source) {
  const sortie = await executer(FFPROBE, [
    '-v', 'error',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    source
  ], { timeout: 30_000 });
  let data;
  try { data = JSON.parse(sortie); } catch { throw new Error('VIDÉO_ILLISIBLE'); }
  const streams = Array.isArray(data.streams) ? data.streams : [];
  const videos = streams.filter(function (s) { return s.codec_type === 'video'; });
  const audioBruts = streams.filter(function (s) { return s.codec_type === 'audio'; });
  const sousTitresBruts = streams.filter(function (s) { return s.codec_type === 'subtitle'; });
  const video = videos[0] || null;
  const audios = audioBruts.map(function (s, i) {
    return {
      index: Number(s.index),
      codec: s.codec_name || 'inconnu',
      lang: langueDe(s),
      titre: titreDe(s),
      canaux: Number(s.channels) || 0,
      defaut: Boolean(s.disposition && s.disposition.default) || i === 0
    };
  });
  const sousTitres = sousTitresBruts.map(function (s, i) {
    return {
      index: Number(s.index),
      codec: s.codec_name || 'inconnu',
      lang: langueDe(s),
      titre: titreDe(s),
      defaut: Boolean(s.disposition && s.disposition.default) || i === 0,
      image: SOUS_TITRE_IMAGE.test(String(s.codec_name || ''))
    };
  });
  const duree = Number(data.format && data.format.duration) || 0;
  if (!video && !audios.length) throw new Error('AUCUNE_PISTE_LISIBLE');
  return {
    video: video ? {
      codec: video.codec_name || 'inconnu',
      pixFmt: video.pix_fmt || '',
      largeur: Number(video.width) || 0,
      hauteur: Number(video.height) || 0
    } : null,
    audios,
    sousTitres,
    duree
  };
}

async function sondageFichier(env, fichier) {
  const source = disque.cheminAbsoluFichier(
    env,
    fichier.fields.chemin || '/',
    fichier.fields.nom || 'fichier'
  );
  let st;
  try { st = await fsp.stat(source); } catch { throw new Error('FICHIER_INTROUVABLE'); }
  if (!st.isFile()) throw new Error('FICHIER_INTROUVABLE');
  const cle = fichier.id + ':' + st.size + ':' + Math.floor(st.mtimeMs) + ':' + source;
  const connu = sondages.get(cle);
  if (connu) return connu;
  const resultat = {
    source,
    taille: st.size,
    mtime: Math.floor(st.mtimeMs),
    sonde: await sonder(source)
  };
  sondages.set(cle, resultat);
  if (sondages.size > 500) {
    const premiere = sondages.keys().next().value;
    if (premiere) sondages.delete(premiere);
  }
  return resultat;
}

function choisirProfil(sonde, audioIndex) {
  if (!sonde.video) return 'audio';
  const a = sonde.audios.find(function (x) { return x.index === audioIndex; })
    || sonde.audios[0]
    || null;
  const videoOk = sonde.video.codec === 'h264' && PIX_REMUX.has(sonde.video.pixFmt);
  const audioOk = !a || AUDIO_REMUX.has(a.codec);
  if (videoOk) return audioOk ? 'remux' : 'remux-audio';
  return 'transcode';
}

function indexAudio(sonde, demandé) {
  if (demandé !== null && demandé !== undefined && demandé !== '') {
    const n = Number(demandé);
    if (Number.isInteger(n) && sonde.audios.some(function (a) { return a.index === n; })) return n;
  }
  const defaut = sonde.audios.find(function (a) { return a.defaut; });
  return defaut ? defaut.index : (sonde.audios[0] ? sonde.audios[0].index : null);
}

async function infosFichier(env, fichier, options = {}) {
  const s = await sondageFichier(env, fichier);
  const audioIndex = indexAudio(s.sonde, options.audio);
  const profil = choisirProfil(s.sonde, audioIndex);
  const audio = profil === 'audio';
  const hautMax = hauteurMaxDe(env);
  const reduire = profil === 'transcode' && Boolean(s.sonde.video)
    && s.sonde.video.hauteur > hautMax;
  const cle = fichier.id + '-' + s.taille + '-' + s.mtime + '-' + profil
    + (reduire ? '-h' + hautMax : '')
    + '-a' + (audioIndex == null ? '-1' : audioIndex);
  const nomBase = path.basename(
    fichier.fields.nom || 'fichier',
    path.extname(fichier.fields.nom || 'fichier')
  );
  return {
    source: s.source,
    cle,
    profil,
    audio,
    audioIndex,
    reduire,
    hautMax,
    type: audio ? 'audio/mp4' : 'video/mp4',
    nom: (nomBase || 'fichier') + (audio ? '.m4a' : '.mp4'),
    duree: s.sonde.duree,
    cache: cheminCache(env, cle, audio)
  };
}

async function cachePret(info) {
  try {
    const st = await fsp.stat(info.cache);
    return st.isFile() && st.size > 0;
  } catch {
    return false;
  }
}

function etatJob(cle) {
  const job = jobs.get(cle);
  if (!job) return null;
  return {
    etat: job.etat,
    progression: Math.max(0, Math.min(100, Math.round(job.progression || 0))),
    erreur: job.erreur || null
  };
}

async function convertir(env, info, job) {
  await fsp.mkdir(disque.dossierCache(env), { recursive: true, mode: 0o700 });
  const tmp = info.cache + '.part-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const args = ['-nostdin', '-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', '-y',
    '-i', info.source, '-map_metadata', '-1', '-max_muxing_queue_size', '4096'];
  const audioMap = info.audioIndex == null ? null : '0:' + info.audioIndex;

  if (info.profil === 'audio') {
    args.push('-vn');
    if (audioMap) args.push('-map', audioMap);
    args.push('-c:a', 'aac', '-b:a', '192k');
  } else if (info.profil === 'remux') {
    args.push('-map', '0:v:0');
    if (audioMap) args.push('-map', audioMap);
    else args.push('-an');
    args.push('-c', 'copy');
  } else if (info.profil === 'remux-audio') {
    args.push('-map', '0:v:0');
    if (audioMap) {
      args.push('-map', audioMap, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k');
    } else {
      args.push('-an', '-c:v', 'copy');
    }
  } else {
    args.push('-map', '0:v:0');
    if (audioMap) args.push('-map', audioMap);
    else args.push('-an');
    if (info.reduire) args.push('-vf', 'scale=-2:' + info.hautMax);
    args.push(
      '-c:v', 'libx264',
      '-preset', info.reduire ? 'ultrafast' : 'veryfast',
      '-crf', info.reduire ? '26' : '23',
      '-pix_fmt', 'yuv420p'
    );
    if (audioMap) args.push('-c:a', 'aac', '-b:a', '160k');
  }
  args.push('-movflags', '+faststart', '-f', 'mp4', tmp);

  let tampon = '';
  try {
    await executer(FFMPEG, args, {
      timeout: DELAI_MAX_MS,
      onData: function (texte) {
        tampon = texte;
        const lignes = tampon.split(/\r?\n/);
        for (const ligne of lignes) {
          const m = ligne.match(/^out_time_(?:us|ms)=(\d+)/);
          if (m && info.duree > 0) {
            const secondes = Number(m[1]) / 1e6;
            job.progression = Math.min(99, Math.max(0, (secondes / info.duree) * 100));
          }
        }
      }
    });
    const st = await fsp.stat(tmp);
    if (!st.isFile() || st.size === 0) throw new Error('CONVERSION_VIDE');
    await fsp.rename(tmp, info.cache);
    job.progression = 100;
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(function () {});
    throw err;
  }
}

function lancer(env, info) {
  const job = {
    etat: 'en_attente',
    progression: 0,
    erreur: null,
    promesse: null
  };
  jobs.set(info.cle, job);
  job.promesse = (async function () {
    await attendreTour();
    job.etat = 'en_cours';
    try {
      await convertir(env, info, job);
      job.etat = 'pret';
      job.progression = 100;
    } catch (err) {
      job.etat = 'erreur';
      job.erreur = err && err.message ? err.message : 'CONVERSION_IMPOSSIBLE';
      throw err;
    } finally {
      libererTour();
    }
  })();
  job.promesse.catch(function () { /* l'erreur est exposée via le statut */ });
  setTimeout(function () {
    if (job.etat === 'pret' || job.etat === 'erreur') jobs.delete(info.cle);
  }, 6 * 60 * 60 * 1000).unref();
  return job;
}

/** Informations sur les pistes, sans lancer de conversion. */
export async function analyser(env, fichier) {
  const s = await sondageFichier(env, fichier);
  return {
    duree: s.sonde.duree,
    video: s.sonde.video,
    audio: s.sonde.audios,
    sousTitres: s.sonde.sousTitres
  };
}

/** Démarre (ou rejoint) la préparation. Retourne immédiatement un statut. */
export async function demarrer(env, fichier, options = {}) {
  const info = await infosFichier(env, fichier, options);
  if (await cachePret(info)) {
    return { etat: 'pret', progression: 100, erreur: null, info };
  }
  const existant = etatJob(info.cle);
  if (existant && existant.etat !== 'erreur') return Object.assign(existant, { info });
  if (existant) jobs.delete(info.cle);
  lancer(env, info);
  return Object.assign(etatJob(info.cle), { info });
}

/** Statut sans démarrer de conversion. */
export async function etat(env, fichier, options = {}) {
  const info = await infosFichier(env, fichier, options);
  if (await cachePret(info)) {
    return { etat: 'pret', progression: 100, erreur: null, info };
  }
  const job = etatJob(info.cle);
  return Object.assign(job || { etat: 'absent', progression: 0, erreur: null }, { info });
}

/** Attend la fin de la conversion et renvoie le fichier en cache. */
export async function preparer(env, fichier, options = {}) {
  const info = await infosFichier(env, fichier, options);
  if (await cachePret(info)) return info;
  const demarre = await demarrer(env, fichier, options);
  if (demarre.etat === 'pret') return info;
  const job = jobs.get(info.cle);
  if (!job) throw new Error('CONVERSION_IMPOSSIBLE');
  await job.promesse;
  if (!(await cachePret(info))) throw new Error('CONVERSION_IMPOSSIBLE');
  return info;
}

/** Extrait une piste de sous-titres texte au format WebVTT. */
export async function extraireSousTitre(env, fichier, index) {
  const s = await sondageFichier(env, fichier);
  const piste = s.sonde.sousTitres.find(function (x) { return x.index === Number(index); });
  if (!piste) throw new Error('SOUS_TITRE_INTROUVABLE');
  if (piste.image) throw new Error('SOUS_TITRE_IMAGE');
  const cle = fichier.id + '-' + s.taille + '-' + s.mtime + '-s' + piste.index;
  const cache = cheminSousTitre(env, cle);
  try {
    const st = await fsp.stat(cache);
    if (st.isFile() && st.size > 0) return sortieSousTitre(fichier, piste, cache);
  } catch { /* à produire */ }

  await fsp.mkdir(disque.dossierCache(env), { recursive: true, mode: 0o700 });
  const tmp = cache + '.part-' + Date.now().toString(36);
  try {
    await executer(FFMPEG, [
      '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
      '-i', s.source,
      '-map', '0:' + piste.index,
      '-c:s', 'webvtt',
      '-f', 'webvtt',
      tmp
    ], { timeout: DELAI_SOUS_TITRE_MS });
    const st = await fsp.stat(tmp);
    if (!st.isFile() || st.size === 0) throw new Error('SOUS_TITRE_VIDE');
    await fsp.rename(tmp, cache);
    return sortieSousTitre(fichier, piste, cache);
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(function () {});
    throw err;
  }
}

function sortieSousTitre(fichier, piste, cache) {
  const base = path.basename(
    fichier.fields.nom || 'fichier',
    path.extname(fichier.fields.nom || 'fichier')
  );
  const suffixe = piste.lang ? '.' + piste.lang.replace(/[^a-z0-9-]/gi, '') : '';
  return {
    chemin: cache,
    nom: (base || 'fichier') + suffixe + '.vtt',
    type: 'text/vtt; charset=utf-8',
    lang: piste.lang,
    titre: piste.titre
  };
}

/** Supprime les conversions d'un fichier (suppression définitive). */
export async function supprimerCacheFichier(env, fileId) {
  const dossier = disque.dossierCache(env);
  let noms = [];
  try { noms = await fsp.readdir(dossier); } catch { return; }
  const prefixe = String(fileId || '') + '-';
  await Promise.all(noms.map(async function (nom) {
    if (!nom.startsWith(prefixe)) return;
    await fsp.rm(path.join(dossier, nom), { force: true }).catch(function () {});
  }));
}

/** Nettoie les conversions anciennes (cache orphelin). */
export async function purgerCache(env, jours = 14) {
  const dossier = disque.dossierCache(env);
  let noms = [];
  try { noms = await fsp.readdir(dossier); } catch { return 0; }
  const limite = Date.now() - jours * 86400_000;
  let supprimes = 0;
  for (const nom of noms) {
    const abs = path.join(dossier, nom);
    try {
      const st = await fsp.stat(abs);
      if (st.isFile() && st.mtimeMs < limite) {
        await fsp.rm(abs, { force: true });
        supprimes += 1;
      }
    } catch { /* fichier disparu */ }
  }
  return supprimes;
}
