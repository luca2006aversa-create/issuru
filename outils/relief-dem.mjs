#!/usr/bin/env node
// Relief local pour la vue 3D des vols (LOCAL seulement, accord de Luca 02/12/2026).
// Lit les dalles Copernicus GLO-30 déjà téléchargées (vols/relief/brut/cop_N40_00_E014_00.tif…),
// découpe un petit carré autour de chaque sortie qui a des tracés SRT, et écrit :
//   vols/relief/<groupe>_<jour>.bin  (Float32, altitudes en m, ligne 0 = nord)
//   vols/relief/index.json           ({ dossier: { fichier, w, h, nord, sud, ouest, est } })
// Aucune requête réseau ici. Lecteur TIFF maison (tuiles, deflate, prédicteur 1/2/3), Node seul.
// Usage : node D:/Issuru/outils/relief-dem.mjs
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const DOSSIER = join(RACINE, 'vols', 'relief');
const BRUT = join(DOSSIER, 'brut');
const MARGE_M = 1500; // m autour du tracé
const DEMI_MIN_M = 2000; // carré d'au moins 4 km de côté

// ---------- lecteur TIFF (petit-boutiste, classique, tuilé, 1 bande Float32) ----------
export function lireTiff(chemin) {
  const b = readFileSync(chemin);
  if (b.toString('latin1', 0, 2) !== 'II' || b.readUInt16LE(2) !== 42) throw new Error('TIFF non pris en charge');
  const ifd = b.readUInt32LE(4);
  const n = b.readUInt16LE(ifd);
  const tags = {};
  const taille = { 1: 1, 2: 1, 3: 2, 4: 4, 11: 4, 12: 8, 16: 8 };
  for (let i = 0; i < n; i++) {
    const o = ifd + 2 + i * 12;
    const id = b.readUInt16LE(o), type = b.readUInt16LE(o + 2), cnt = b.readUInt32LE(o + 4);
    const t = taille[type] || 1;
    const pos = cnt * t <= 4 ? o + 8 : b.readUInt32LE(o + 8);
    const val = [];
    for (let k = 0; k < cnt && k < 1e6; k++) {
      const p = pos + k * t;
      val.push(type === 3 ? b.readUInt16LE(p) : type === 4 ? b.readUInt32LE(p) : type === 12 ? b.readDoubleLE(p) : type === 16 ? Number(b.readBigUInt64LE(p)) : b[p]);
    }
    tags[id] = type === 2 ? b.toString('latin1', pos, pos + cnt - 1) : val;
  }
  const W = tags[256][0], H = tags[257][0], TW = tags[322]?.[0], TH = tags[323]?.[0];
  if (!TW) throw new Error('TIFF non tuilé');
  if (tags[339]?.[0] !== 3 || tags[258]?.[0] !== 32) throw new Error('attendu : Float32');
  const comp = tags[259][0], pred = tags[317]?.[0] || 1;
  const offs = tags[324], lens = tags[325];
  const [sx, sy] = tags[33550]; // taille du pixel (degrés)
  const [, , , lon0, lat0] = tags[33922]; // coin haut-gauche
  const tx = Math.ceil(W / TW);
  const cache = new Map();
  function tuile(i) {
    if (cache.has(i)) return cache.get(i);
    let raw = b.subarray(offs[i], offs[i] + lens[i]);
    if (comp === 8 || comp === 32946) raw = inflateSync(raw);
    else if (comp !== 1) throw new Error(`compression ${comp} non prise en charge`);
    const out = Buffer.alloc(TW * TH * 4);
    if (pred === 3) {
      const ligne = TW * 4;
      for (let y = 0; y < TH; y++) {
        const r = Buffer.from(raw.subarray(y * ligne, (y + 1) * ligne));
        for (let k = 1; k < ligne; k++) r[k] = (r[k] + r[k - 1]) & 255;
        for (let k = 0; k < TW; k++) for (let o = 0; o < 4; o++) out[y * ligne + k * 4 + (3 - o)] = r[o * TW + k];
      }
    } else {
      raw.copy(out);
      if (pred === 2) throw new Error('prédicteur 2 sur flottants non pris en charge');
    }
    const f = new Float32Array(out.buffer, out.byteOffset, TW * TH);
    cache.set(i, f);
    return f;
  }
  const lire = (px, py) => {
    px = Math.max(0, Math.min(W - 1, px)); py = Math.max(0, Math.min(H - 1, py));
    const f = tuile(Math.floor(py / TH) * tx + Math.floor(px / TW));
    return f[(py % TH) * TW + (px % TW)];
  };
  return { W, H, lon0, lat0, sx, sy, lire, nodata: tags[42113] };
}

// ---------- découpe autour des sorties ----------
const versLatLon = (d, p) => ({ lat: d.lat + p.y / 111320, lon: d.lon + p.x / (111320 * Math.cos((d.lat * Math.PI) / 180)) });
const nomDalle = (lat, lon) => `cop_${lat >= 0 ? 'N' : 'S'}${String(Math.abs(lat)).padStart(2, '0')}_00_${lon >= 0 ? 'E' : 'W'}${String(Math.abs(lon)).padStart(3, '0')}_00.tif`;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const idx = JSON.parse(readFileSync(join(RACINE, 'vols', 'index-vols.json'), 'utf8'));
  const dispo = new Set(existsSync(BRUT) ? readdirSync(BRUT) : []);
  const dalles = {};
  const sortie = {};
  const parDossier = {};
  for (const v of idx.vols) if (v.depart && v.trace?.length > 1) (parDossier[v.dossier] ??= []).push(v);
  for (const [dossier, vols] of Object.entries(parDossier)) {
    const pts = vols.flatMap((v) => v.trace.map((p) => versLatLon(v.depart, p)));
    const la = pts.map((p) => p.lat), lo = pts.map((p) => p.lon);
    const c = { lat: (Math.min(...la) + Math.max(...la)) / 2, lon: (Math.min(...lo) + Math.max(...lo)) / 2 };
    const kx = 111320 * Math.cos((c.lat * Math.PI) / 180);
    const demi = Math.max(DEMI_MIN_M, ((Math.max(...la) - Math.min(...la)) * 111320) / 2 + MARGE_M, ((Math.max(...lo) - Math.min(...lo)) * kx) / 2 + MARGE_M);
    const nord = c.lat + demi / 111320, sud = c.lat - demi / 111320, ouest = c.lon - demi / kx, est = c.lon + demi / kx;
    // grille mondiale de 1" (dalles Copernicus sous 50° de latitude) : on recolle les dalles touchées
    const PAS = 1 / 3600;
    const besoin = [];
    for (let la = Math.floor(sud); la <= Math.floor(nord); la++) for (let lo = Math.floor(ouest); lo <= Math.floor(est); lo++) besoin.push(nomDalle(la, lo));
    const manque = besoin.filter((n) => !dispo.has(n));
    if (manque.length) { console.log(`… ${dossier} : pas de relief (${manque.join(', ')} absent)`); continue; }
    if (Math.abs(nord) >= 50 || Math.abs(sud) >= 50) { console.log(`… ${dossier} : au-delà de 50° (pas de grille 1"), non pris en charge`); continue; }
    const gx0 = Math.floor((ouest + 180) / PAS), gx1 = Math.ceil((est + 180) / PAS);
    const gy0 = Math.floor((90 - nord) / PAS), gy1 = Math.ceil((90 - sud) / PAS);
    const w = gx1 - gx0 + 1, h = gy1 - gy0 + 1;
    const z = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const lat = 90 - (gy0 + y) * PAS;
      const la0 = Math.ceil(lat - 1e-9); // haut de la dalle (pixel sur un degré entier = rangée 0 de la dalle du dessous)
      for (let x = 0; x < w; x++) {
        const lon = (gx0 + x) * PAS - 180;
        const lo0 = Math.floor(lon + 1e-9);
        const nom = nomDalle(la0 - 1, lo0);
        const t = (dalles[nom] ??= lireTiff(join(BRUT, nom)));
        z[y * w + x] = t.lire(Math.round((lon - t.lon0) / t.sx), Math.round((t.lat0 - lat) / t.sy));
      }
    }
    // bornes = CENTRES des pixels extrêmes (Copernicus : PixelIsPoint, centre du pixel 0 = coin du degré)
    const box = { nord: 90 - gy0 * PAS, sud: 90 - gy1 * PAS, ouest: gx0 * PAS - 180, est: gx1 * PAS - 180 };
    const fichier = dossier.replace(/[\\/ ]+/g, '_') + '.bin';
    writeFileSync(join(DOSSIER, fichier), Buffer.from(z.buffer));
    let zmin = Infinity, zmax = -Infinity;
    for (const a of z) if (Number.isFinite(a)) { zmin = Math.min(zmin, a); zmax = Math.max(zmax, a); }
    sortie[dossier] = { fichier, w, h, ...box, zmin: +zmin.toFixed(1), zmax: +zmax.toFixed(1), source: 'Copernicus GLO-30 (surface : arbres et toits compris)' };
    console.log(`⛰  ${dossier} → ${fichier} · ${w}×${h} px · ${Math.round(zmin)}–${Math.round(zmax)} m`);
  }
  writeFileSync(join(DOSSIER, 'index.json'), JSON.stringify(sortie, null, 1));
  console.log(`💾 ${join(DOSSIER, 'index.json')} · ${Object.keys(sortie).length} sorties avec relief (local seulement)`);
}
