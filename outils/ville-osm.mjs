// Télécharge une ville depuis OpenStreetMap (bâtiments avec hauteurs, rues, parcs) pour le simulateur.
// Usage : node outils/ville-osm.mjs newyork
// Écrit simulateur/terrains/<nom>/ville.json — coordonnées locales en mètres (x = est, z = sud), centre = milieu de la zone.
// Données publiques © contributeurs OpenStreetMap (ODbL) — aucune donnée perso envoyée.
// Les serveurs publics refusent les grosses zones → la zone est coupée en morceaux (3 × 3), puis recollée.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LIEUX = {
  newyork: { titre: 'New York · Midtown', bbox: [-73.9965, 40.7445, -73.9725, 40.7625] }, // Times Square → Chrysler
};
const [, , nom = 'newyork'] = process.argv;
const lieu = LIEUX[nom];
if (!lieu) { console.error(`Lieu inconnu : ${nom}`); process.exit(1); }
const [x0, y0, x1, y1] = lieu.bbox;
const lat0 = (y0 + y1) / 2, lon0 = (x0 + x1) / 2;
const kx = 111320 * Math.cos(lat0 * Math.PI / 180), kz = 110574;
const loc = (p) => [Math.round((p.lon - lon0) * kx * 10) / 10, Math.round(-(p.lat - lat0) * kz * 10) / 10];

const requete = (s, w, n, e) => `[out:json][timeout:90];
(
  way["building"](${s},${w},${n},${e});
  way["highway"~"^(primary|secondary|tertiary|residential|unclassified|trunk|pedestrian|footway|service)$"](${s},${w},${n},${e});
  way["leisure"="park"](${s},${w},${n},${e});
);
out geom tags;`;

const SERVEURS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
async function morceau(q) {
  for (let essai = 0; essai < 9; essai++) {
    const s = SERVEURS[essai % SERVEURS.length];
    try {
      const r = await fetch(s, {
        method: 'POST', body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(120000),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'issuru-simulateur/0.1' },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()).elements;
    } catch (e) { console.log(`   ✗ ${new URL(s).host} : ${e.message}`); await new Promise((ok) => setTimeout(ok, 3000 * (essai + 1))); }
  }
  throw new Error('Aucun serveur Overpass ne répond — réessaie plus tard.');
}

const K = 3, vus = new Map();
for (let l = 0; l < K; l++) for (let c = 0; c < K; c++) {
  const s = y0 + (l * (y1 - y0)) / K, n = y0 + ((l + 1) * (y1 - y0)) / K;
  const w = x0 + (c * (x1 - x0)) / K, e = x0 + ((c + 1) * (x1 - x0)) / K;
  console.log(`… morceau ${l * K + c + 1}/${K * K}`);
  for (const el of await morceau(requete(s, w, n, e))) vus.set(el.id, el); // un bâtiment à cheval = gardé une fois
}
const elements = [...vus.values()];

const metres = (s) => { const v = parseFloat(String(s).replace(',', '.')); return Number.isFinite(v) ? v : null; };
const batiments = [], rues = [], parcs = [];
const LARG = { trunk: 22, primary: 20, secondary: 16, tertiary: 14, residential: 11, unclassified: 10, pedestrian: 8, service: 5, footway: 3 };
for (const e of elements) {
  if (!e.geometry || e.geometry.length < 2) continue;
  const t = e.tags || {};
  const pts = e.geometry.map(loc).flat();
  if (t.building) {
    if (e.geometry.length < 4) continue;
    let h = metres(t.height) ?? (metres(t['building:levels']) ? metres(t['building:levels']) * 3.4 : null) ?? 12;
    const bas = metres(t.min_height) ?? (metres(t['building:min_level']) ? metres(t['building:min_level']) * 3.4 : 0);
    if (t.building === 'roof' && !t.min_height) continue;
    batiments.push({ h: Math.round(h * 10) / 10, b: Math.round(bas * 10) / 10, p: pts.slice(0, -2) }); // dernier point = premier
  } else if (t.highway) rues.push({ l: LARG[t.highway] || 8, p: pts });
  else if (t.leisure === 'park') parcs.push({ p: pts });
}
const largeur = Math.round((x1 - x0) * kx), profondeur = Math.round((y1 - y0) * kz);
const haut = batiments.reduce((m, b) => Math.max(m, b.h), 0);
const ici = dirname(fileURLToPath(import.meta.url));
const dossier = join(ici, '..', 'simulateur', 'terrains', nom);
await mkdir(dossier, { recursive: true });
await writeFile(join(dossier, 'ville.json'), JSON.stringify({
  titre: lieu.titre, largeur, profondeur, batiments, rues, parcs,
  source: '© contributeurs OpenStreetMap (ODbL) via Overpass', date: new Date().toISOString().slice(0, 10),
}));
console.log(`✅ ${batiments.length} bâtiments (le plus haut ${haut} m), ${rues.length} rues, ${parcs.length} parcs — ${largeur} × ${profondeur} m`);
