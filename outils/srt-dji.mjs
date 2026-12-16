#!/usr/bin/env node
// Lecteur de fichiers SRT DJI (données image + vol, 1 bloc par image).
// 🔒 Par défaut, aucune latitude/longitude renvoyée (bilans CLI sans GPS).
// Option { position: true } (carnet local seulement, accord de Luca le 02/12/2026) : ajoute depart {lat, lon}.
// Usage :
//   node D:/Issuru/outils/srt-dji.mjs <fichier.SRT>              → bilan d'un vol
//   node D:/Issuru/outils/srt-dji.mjs <dossier>                  → tableau de tous les vols
//   ajouter --json <sortie.json> pour garder le bilan (sans GPS) dans D:/Issuru/vols/
import { createReadStream, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join, basename } from 'node:path';
import { pathToFileURL } from 'node:url';

const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;
function distance(a, b) {
  const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const num = (re, s) => { const m = s.match(re); return m ? Number(m[1]) : null; };
const mediane = (t) => { if (!t.length) return null; const s = [...t].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

/** Lit un SRT en flux et renvoie un bilan SANS coordonnées. */
/** Option { trace: true } : ajoute le tracé RELATIF au départ (mètres est/nord, arrondis), jamais de coordonnées. */
/** Option { position: true } : ajoute depart {lat, lon} (usage LOCAL seulement : carnet, globe). */
export async function lireSrt(chemin, { trace: avecTrace = false, position = false } = {}) {
  const rl = createInterface({ input: createReadStream(chemin, 'utf8'), crlfDelay: Infinity });
  let bloc = '';
  let images = 0, debut = null, fin = null, dateTexte = null;
  const iso = [], shutter = [], ct = [];
  let relMax = -Infinity, relMin = Infinity, absPremier = null, absMax = -Infinity, absMin = Infinity;
  let gpsOk = 0;
  const parSeconde = []; // { t, pos (privé), rel }
  let tDernier = -1, cumulMs = 0;

  const traiter = (b) => {
    if (!b.includes('FrameCnt')) return;
    images++;
    const dt = num(/DiffTime\s*:\s*([\d.]+)/, b);
    cumulMs += dt !== null && dt < 1000 ? dt : 1000 / 60;
    const date = b.match(/(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?)/);
    if (date) { const t = new Date(date[1].replace(' ', 'T')).getTime(); if (debut === null) { debut = t; dateTexte = date[1].slice(0, 16); } fin = t; }
    const i = num(/\[iso\s*:\s*([\d.]+)/, b); if (i !== null) iso.push(i);
    const sh = b.match(/\[shutter\s*:\s*1\/([\d.]+)/); if (sh) shutter.push(Number(sh[1]));
    const c = num(/\[ct\s*:\s*([\d.]+)/, b); if (c !== null) ct.push(c);
    const rel = num(/rel_alt\s*:\s*(-?[\d.]+)/, b);
    const abs = num(/abs_alt\s*:\s*(-?[\d.]+)/, b);
    if (rel !== null) { relMax = Math.max(relMax, rel); relMin = Math.min(relMin, rel); }
    if (abs !== null) { if (absPremier === null) absPremier = abs; absMax = Math.max(absMax, abs); absMin = Math.min(absMin, abs); }
    const lat = num(/latitude\s*:\s*(-?[\d.]+)/, b);
    const lon = num(/longitude\s*:\s*(-?[\d.]+)/, b);
    const pos = lat && lon && Math.abs(lat) > 0.0001 && Math.abs(lon) > 0.0001 ? [lat, lon] : null;
    if (pos) gpsOk++;
    const sec = Math.floor(cumulMs / 1000);
    if (sec !== tDernier) { tDernier = sec; parSeconde.push({ t: sec, pos, rel: rel ?? (abs !== null && absPremier !== null ? abs - absPremier : null) }); }
  };

  for await (const ligne of rl) {
    if (ligne.trim() === '') { traiter(bloc); bloc = ''; } else bloc += ligne + '\n';
  }
  traiter(bloc);

  // Distances (GPS utilisé ici seulement, jamais renvoyé)
  let parcours = 0, loinMax = 0, vMax = 0;
  const depart = parSeconde.find((p) => p.pos)?.pos || null;
  let prec = null;
  const trace = [];
  const kx = depart ? rad(1) * R * Math.cos(rad(depart[0])) : 0, ky = rad(1) * R;
  for (const p of parSeconde) {
    if (!p.pos) continue;
    let v = 0, saut = false;
    if (prec) {
      const d = distance(prec.pos, p.pos), dt = p.t - prec.t || 1;
      if (d / dt < 70) { parcours += d; vMax = Math.max(vMax, d / dt); v = d / dt; } // filtre les sauts GPS
      else saut = true; // saut GPS : gardé pour les chiffres (comme avant), pas dans le tracé
    }
    if (avecTrace && !saut) trace.push({ t: p.t, x: Math.round((p.pos[1] - depart[1]) * kx), y: Math.round((p.pos[0] - depart[0]) * ky), h: p.rel === null ? null : Math.round(p.rel * 10) / 10, v: Math.round(v * 36) / 10 });
    if (depart) loinMax = Math.max(loinMax, distance(depart, p.pos));
    prec = p;
  }
  const duree = cumulMs / 1000;
  const altSource = relMax > relMin && relMax > 0.5 ? 'rel' : 'abs';
  const hauteurs = parSeconde.map((p) => p.rel).filter((v) => v !== null);
  return {
    fichier: basename(chemin),
    date: dateTexte,
    duree_s: Math.round(duree),
    images, ips: duree > 0 ? Math.round(images / duree) : null,
    gps: images ? Math.round((gpsOk / images) * 100) : 0,
    distance_m: Math.round(parcours),
    eloignement_max_m: Math.round(loinMax),
    vitesse_max_kmh: Math.round(vMax * 3.6),
    hauteur_max_m: altSource === 'rel' ? +relMax.toFixed(1) : absPremier !== null ? +(absMax - absPremier).toFixed(1) : null,
    hauteur_min_m: altSource === 'rel' ? +relMin.toFixed(1) : absPremier !== null ? +(absMin - absPremier).toFixed(1) : null,
    source_hauteur: altSource === 'rel' ? 'rel_alt (depuis le décollage)' : 'abs_alt (écart depuis le début)',
    profil_hauteur: hauteurs,
    iso: { min: Math.min(...iso), mediane: mediane(iso), max: Math.max(...iso) },
    obturation: shutter.length ? { min: `1/${Math.min(...shutter)}`, max: `1/${Math.max(...shutter)}` } : null,
    temperature_couleur_K: mediane(ct),
    ...(avecTrace ? { trace } : {}),
    ...(position && depart ? { depart: { lat: +depart[0].toFixed(6), lon: +depart[1].toFixed(6) } } : {}),
  };
}

const ETINC = ' ▁▂▃▄▅▆▇█';
function sparkline(vals, n = 50) {
  if (!vals.length) return '';
  const pas = Math.max(1, Math.ceil(vals.length / n));
  const ech = [];
  for (let i = 0; i < vals.length; i += pas) ech.push(Math.max(...vals.slice(i, i + pas)));
  const lo = Math.min(...ech), hi = Math.max(...ech);
  return ech.map((v) => ETINC[Math.round(((v - lo) / (hi - lo || 1)) * 8)]).join('');
}
const mmss = (s) => `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;

function afficher(b) {
  const L = console.log;
  L(`\n🎥  ${b.fichier}   ${b.date || ''}`);
  L(`   ⏱️  durée        ${mmss(b.duree_s)}  (${b.images} images, ${b.ips} i/s)`);
  L(`   📏 parcouru     ${b.distance_m} m      ↔ éloignement max ${b.eloignement_max_m} m`);
  L(`   💨 vitesse max  ${b.vitesse_max_kmh} km/h   (moyenne sur 1 s, GPS)`);
  L(`   ⬆️  hauteur      de ${b.hauteur_min_m ?? '?'} à +${b.hauteur_max_m ?? '?'} m   — ${b.source_hauteur}`);
  L(`   📈 hauteur      ${sparkline(b.profil_hauteur)}`);
  L(`   📷 ISO ${b.iso.min}–${b.iso.max} (médiane ${b.iso.mediane}) · obturation ${b.obturation ? b.obturation.min + ' → ' + b.obturation.max : '?'} · ${b.temperature_couleur_K} K`);
  L(`   🛰️  GPS présent sur ${b.gps} % des images  🔒 coordonnées jamais affichées`);
  if (b.iso.mediane >= 3200) L('   💡 ISO très haut → lumière faible : image bruitée, ou objectif sale/couvert.');
  if (b.gps < 50) L('   💡 peu de GPS : vitesses/distances incomplètes.');
}

// ---- programme (seulement si lancé en direct, pas quand on l'importe) ----
const principal = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (principal) {
const args = process.argv.slice(2);
const cible = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--json');
const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
if (!cible) { console.log('Usage : node D:/Issuru/outils/srt-dji.mjs <fichier.SRT | dossier> [--json sortie.json]'); process.exit(1); }

if (statSync(cible).isDirectory()) {
  const fichiers = readdirSync(cible).filter((f) => /\.srt$/i.test(f)).sort();
  const bilans = [];
  console.log(`\n📂  ${fichiers.length} vols dans ${cible}\n`);
  console.log('   date              durée     parcouru  vit.max   haut.max  ISO méd.');
  for (const f of fichiers) {
    const b = await lireSrt(join(cible, f));
    bilans.push(b);
    console.log(`   ${(b.date || '?').padEnd(17)} ${String(Math.round(b.duree_s)).padStart(4)} s  ${String(b.distance_m).padStart(6)} m  ${String(b.vitesse_max_kmh).padStart(4)} km/h  ${String(b.hauteur_max_m ?? '?').padStart(6)} m  ${String(b.iso.mediane).padStart(6)}`);
  }
  const tot = bilans.reduce((s, b) => s + b.duree_s, 0);
  console.log(`\n   ⏱️  total ${mmss(tot)} de vol filmé · 🔒 aucune coordonnée affichée\n`);
  if (jsonOut) { writeFileSync(jsonOut, JSON.stringify(bilans.map(({ profil_hauteur, ...r }) => r), null, 2)); console.log(`   💾 ${jsonOut}`); }
} else {
  const b = await lireSrt(cible);
  afficher(b);
  if (jsonOut) { writeFileSync(jsonOut, JSON.stringify(b, null, 2)); console.log(`   💾 ${jsonOut}`); }
  console.log('');
}
}
