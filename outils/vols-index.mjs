#!/usr/bin/env node
// Index des vols pour la page /vols/ : une ligne par vidéo de drone, rangée par MODÈLE de drone.
// Source (lecture seule) : D:\Issuru\vols\<modèle>\<AAAA-MM-JJ lieu>\ — ex. neo-2\2026-09-11\, mini-2\2022-02-12 saint malo\
// Modèle : lu dans la vidéo (code caméra DJI « FCxxxx » écrit dans le MP4), sinon celui du dossier.
// Position (LOCAL seulement, accord de Luca le 02/12/2026) : depart {lat, lon} lu dans le SRT, sinon dans l'EXIF des photos
// du même dossier, sinon d'un autre dossier au même lieu. Tracé RELATIF au départ (mètres). Rien ne part en ligne.
// Usage : node D:/Issuru/outils/vols-index.mjs          → écrit D:/Issuru/vols/index-vols.json
//         node D:/Issuru/outils/vols-index.mjs --tout   → relit tout (sinon : cache par taille + date)
import { readdirSync, statSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lireSrt } from './srt-dji.mjs';
import { MODELES, modeleParGroupe, sonder, dateNom, gpsPhoto } from './video-dji.mjs';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const VOLS = join(RACINE, 'vols');
const SORTIE = join(VOLS, 'index-vols.json');
const VIDEO = new Set(['.mp4', '.mov']);
const RE_SORTIE = /^(\d{4}-\d{2}-\d{2})\s*(.*)$/; // « AAAA-MM-JJ lieu »
const POINTS_MAX = 600; // tracé allégé pour la page

// Racine lue (le serveur a la même table pour servir les vidéos).
export const SOURCES_VOLS = { issuru: VOLS };

function alleger(trace) {
  if (trace.length <= POINTS_MAX) return trace;
  const pas = trace.length / POINTS_MAX;
  const out = [];
  for (let i = 0; i < POINTS_MAX; i++) out.push(trace[Math.floor(i * pas)]);
  out.push(trace[trace.length - 1]);
  return out;
}

// Dossiers lus : vols\<modèle>\<AAAA-MM-JJ lieu>\ (rangés par ranger-vols.mjs le 01/12/2026).
function dossiers() {
  const out = [];
  for (const g of readdirSync(VOLS)) {
    if (!modeleParGroupe(g)) continue;
    for (const n of readdirSync(join(VOLS, g))) {
      const m = n.match(RE_SORTIE);
      if (m && statSync(join(VOLS, g, n)).isDirectory()) out.push({ source: 'issuru', nom: `${g}/${n}`, groupe: g, jour: m[1], lieu: m[2] || null });
    }
  }
  return out;
}

const tout = process.argv.includes('--tout');
let ancien = {};
if (!tout && existsSync(SORTIE)) {
  try { for (const v of JSON.parse(readFileSync(SORTIE, 'utf8')).vols) ancien[v.id] = v; } catch { ancien = {}; }
}

const mediane = (t) => [...t].sort((a, b) => a - b)[Math.floor(t.length / 2)];
const vols = [], sorties = [];
for (const d of dossiers()) {
  const rep = join(SOURCES_VOLS[d.source], d.nom);
  const fichiers = readdirSync(rep);
  // Photos de la sortie : position EXIF (médiane = point de la sortie)
  const photos = fichiers.filter((x) => /\.jpe?g$/i.test(x)).map((x) => ({ f: x, ...(gpsPhoto(join(rep, x)) || {}) })).filter((p) => p.lat != null);
  const posPhotos = photos.length ? { lat: mediane(photos.map((p) => p.lat)), lon: mediane(photos.map((p) => p.lon)) } : null;
  const sortie = { dossier: d.nom, groupe: d.groupe, jour: d.jour, lieu: d.lieu, photos, videos: 0, position: posPhotos, position_source: posPhotos ? 'photos' : null };
  sorties.push(sortie);
  for (const f of fichiers.filter((x) => VIDEO.has(extname(x).toLowerCase())).sort()) {
    const base = basename(f, extname(f));
    const id = `${d.source}:${d.nom}/${base}`;
    const st = statSync(join(rep, f));
    const srt = fichiers.find((x) => x.toLowerCase() === `${base}.srt`.toLowerCase());
    const stSrt = srt ? statSync(join(rep, srt)) : null;
    const cle = `v3-${st.size}-${stSrt ? stSrt.size + '-' + stSrt.mtimeMs : 'sans-srt'}`;
    if (ancien[id]?.cle === cle) { vols.push(ancien[id]); sortie.videos++; continue; }

    process.stderr.write(`… ${id}\n`);
    const s = sonder(join(rep, f));
    // Code lu dans la vidéo ; sinon (copie réenregistrée par le téléphone…) celui du dossier modèle.
    const code = s.code || Object.keys(MODELES).find((k) => MODELES[k].groupe === d.groupe);
    const m = MODELES[code] || { nom: `DJI ${code}`, groupe: d.groupe };

    const v = {
      id, cle, source: d.source, dossier: d.nom, video: f,
      modele: m.nom, groupe: m.groupe, code_camera: code, modele_deduit: !s.code,
      taille_o: st.size, date: dateNom(f) || s.date || d.jour, srt: !!srt,
      duree_video_s: s.duree_s ?? null,
    };
    if (d.lieu) v.lieu = d.lieu; // nom du dossier après la date
    if (srt) {
      const b = await lireSrt(join(rep, srt), { trace: true, position: true });
      const { trace, profil_hauteur, fichier, ...chiffres } = b;
      Object.assign(v, chiffres, { trace: alleger(trace) });
      if (b.date) v.date = b.date;
    }
    vols.push(v); sortie.videos++;
  }
}

// Doublons probables : même modèle, même durée à 1 s près et même date à la minute → signalés, jamais effacés.
const vus = {};
for (const v of vols) {
  const k = `${v.groupe}|${(v.date || '').slice(0, 16)}|${v.duree_video_s}`;
  if (vus[k]) v.doublon_de = vus[k]; else vus[k] = v.id;
}

// Position de chaque sortie et de chaque vidéo : SRT > photos du dossier > autre dossier au même lieu.
for (const so of sorties) {
  const avecSrt = vols.find((v) => v.dossier === so.dossier && v.depart && v.position_source !== 'photos' && v.position_source !== 'lieu');
  if (!so.position && avecSrt) { so.position = avecSrt.depart; so.position_source = 'srt'; }
}
const parLieu = {};
for (const so of sorties) if (so.position && so.lieu && so.position_source !== 'lieu') parLieu[so.lieu.toLowerCase()] ??= so.position;
for (const so of sorties) if (!so.position && so.lieu && parLieu[so.lieu.toLowerCase()]) { so.position = parLieu[so.lieu.toLowerCase()]; so.position_source = 'lieu'; }
for (const v of vols) {
  if (v.depart && v.srt) { v.position_source = 'srt'; continue; }
  const so = sorties.find((x) => x.dossier === v.dossier);
  if (so?.position) { v.depart = so.position; v.position_source = so.position_source; } else { delete v.depart; delete v.position_source; }
}

vols.sort((a, b) => String(a.date).localeCompare(String(b.date)));
// GPS gardé ici seulement (fichier local, servi sur 127.0.0.1) : jamais publié ni envoyé en ligne.
const texte = JSON.stringify({ cree: new Date().toISOString(), modeles: MODELES, vols, sorties }, null, 1);
writeFileSync(SORTIE, texte);
const parModele = {};
for (const v of vols) { parModele[v.modele] ??= { n: 0, s: 0 }; parModele[v.modele].n++; parModele[v.modele].s += v.duree_s || v.duree_video_s || 0; }
console.log(`💾 ${SORTIE} · ${vols.length} vidéos · 📍 ${vols.filter((v) => v.depart).length} placées sur le globe (local seulement)`);
for (const [k, x] of Object.entries(parModele)) console.log(`   ${k.padEnd(12)} ${String(x.n).padStart(3)} vidéos · ${Math.round(x.s / 60)} min`);
console.log(`   doublons probables : ${vols.filter((v) => v.doublon_de).length} (signalés, rien d'effacé)`);
