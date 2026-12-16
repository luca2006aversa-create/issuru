// Télécharge New York depuis l'open data officiel de la Ville (NYC OpenData) pour le simulateur.
// À utiliser quand OpenStreetMap / Overpass est bloqué sur le réseau (cas à Hanoï) — même format que ville-osm.mjs.
// Usage : node outils/ville-nyc.mjs [newyork]
// Sources (domaine public, NYC OpenData) :
//   5zhs-2jue Building Footprints (hauteur du toit en pieds, relevé photogrammétrique)
//   inkn-q76z Street Centerline (largeur de chaussée en pieds)
//   enfh-gkve Parks Properties
// Écrit simulateur/terrains/<nom>/ville.json — mètres, x = est, z = sud, centre = milieu de la zone. Aucune donnée perso envoyée.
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
const PIED = 0.3048;
const loc = ([lon, lat]) => [Math.round((lon - lon0) * kx * 10) / 10, Math.round(-(lat - lat0) * kz * 10) / 10];

// toutes les lignes d'un jeu de données dans la zone, page par page
async function tout(id, champ) {
  const ou = encodeURIComponent(`within_box(${champ}, ${y1}, ${x0}, ${y0}, ${x1})`);
  const lignes = [];
  for (let page = 0; ; page++) {
    const u = `https://data.cityofnewyork.us/resource/${id}.json?$where=${ou}&$order=:id&$limit=5000&$offset=${page * 5000}`;
    let r;
    for (let essai = 1; ; essai++) {
      try {
        r = await fetch(u, { signal: AbortSignal.timeout(90000), headers: { 'User-Agent': 'issuru-simulateur/0.1' } });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        break;
      } catch (e) {
        if (essai >= 5) throw e;
        console.log(`   ✗ ${id} : ${e.message}, nouvel essai`);
        await new Promise((ok) => setTimeout(ok, 2000 * essai));
      }
    }
    const bloc = await r.json();
    lignes.push(...bloc);
    console.log(`… ${id} : ${lignes.length}`);
    if (bloc.length < 5000) return lignes;
  }
}
// contours extérieurs d'un (Multi)Polygon → listes plates [x, z, x, z…] sans le point de fermeture
function contours(g) {
  if (!g) return [];
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.map((p) => p[0].map(loc).flat().slice(0, -2)).filter((p) => p.length >= 6);
}

const batiments = [], rues = [], parcs = [];
for (const b of await tout('5zhs-2jue', 'the_geom')) {
  if (b.last_status_type === 'Demolition') continue;
  const hp = parseFloat(b.height_roof);
  const h = Number.isFinite(hp) && hp > 0 ? hp * PIED : 12;
  for (const p of contours(b.the_geom)) batiments.push({ h: Math.round(h * 10) / 10, b: 0, p });
}
const SANS = new Set(['4', '12', '14']); // tunnel, segment non physique, ferry
for (const s of await tout('inkn-q76z', 'the_geom')) {
  if (SANS.has(String(s.rw_type))) continue;
  const g = s.the_geom; if (!g) continue;
  const lignes = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
  const w = parseFloat(s.streetwidth);
  const l = String(s.rw_type) === '6' || String(s.rw_type) === '7' ? 3 : Number.isFinite(w) && w > 0 ? Math.round(w * PIED) : 10;
  for (const c of lignes) if (c.length >= 2) rues.push({ l, p: c.map(loc).flat() });
}
for (const p of await tout('enfh-gkve', 'multipolygon')) for (const c of contours(p.multipolygon)) parcs.push({ p: c });

const largeur = Math.round((x1 - x0) * kx), profondeur = Math.round((y1 - y0) * kz);
const haut = batiments.reduce((m, b) => Math.max(m, b.h), 0);
const ici = dirname(fileURLToPath(import.meta.url));
const dossier = join(ici, '..', 'simulateur', 'terrains', nom);
await mkdir(dossier, { recursive: true });
await writeFile(join(dossier, 'ville.json'), JSON.stringify({
  titre: lieu.titre, largeur, profondeur, batiments, rues, parcs,
  source: 'NYC OpenData (Building Footprints, Street Centerline, Parks Properties)', date: new Date().toISOString().slice(0, 10),
}));
console.log(`✅ ${batiments.length} bâtiments (le plus haut ${haut} m), ${rues.length} rues, ${parcs.length} parcs — ${largeur} × ${profondeur} m`);
