// Télécharge un terrain réel IGN (altitude LiDAR/RGE ALTI + photo aérienne) pour le simulateur.
// Usage : node outils/terrain-ign.mjs verdon          (6 × 5 km, RGE ALTI ~6 m)
//         node outils/terrain-ign.mjs verdon-lidar    (1,3 km, LiDAR HD ~1,3 m + vrais arbres)
//         node outils/terrain-ign.mjs verdon-alentours (10 km autour, RGE ALTI ~10 m : décor du monde LiDAR)
//         node outils/terrain-ign.mjs <nom> <lonMin> <latMin> <lonMax> <latMax>
// Écrit simulateur/terrains/<nom>/ : hauteurs.bin (Uint16, décimètres au-dessus du min, ligne 0 = nord),
//   ortho/<ligne>_<colonne>.jpg (tuiles, ligne 0 = nord), infos.json
//   + arbres.bin (LiDAR) : Float32 [x, z, hauteur, rayon] par arbre, en mètres (x = est, z = sud, centre = milieu)
//     → sommets des arbres trouvés dans le MNH LiDAR (hauteur de la végétation), maxima locaux.
// Données publiques IGN (Géoplateforme, licence ouverte) — aucune donnée perso envoyée.
// Le serveur coupe les grosses demandes → tuiles + plusieurs essais.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LIEUX = {
  verdon: { titre: 'Gorges du Verdon', bbox: [6.33, 43.765, 6.41, 43.815] }, // Point Sublime → Grand Canyon
  'verdon-lidar': { titre: 'Verdon · Couloir Samson', centre: [6.395, 43.792], taille: 1300, lidar: true }, // rivière au centre
  'verdon-alentours': { titre: 'Verdon · alentours', centre: [6.395, 43.792], taille: 10000 }, // décor autour de verdon-lidar (même centre)
};
const MNT = 'IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93', MNH = 'IGNF_LIDAR-HD_MNH_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93';
const WMS = 'https://data.geopf.fr/wms-r/wms';
const T = 4, TO = 8; // tuiles par côté (altitude, photo)
const N = 1024, NO = 4096; // points d'altitude / pixels de photo par côté

const [, , nom = 'verdon', ...nums] = process.argv;
const lieu = nums.length === 4 ? { titre: nom, bbox: nums.map(Number) } : LIEUX[nom];
if (!lieu) { console.error(`Lieu inconnu : ${nom}. Connus : ${Object.keys(LIEUX).join(', ')}`); process.exit(1); }
if (lieu.centre) { // centre + taille (m) → bbox
  const [lo, la] = lieu.centre, k = Math.cos(la * Math.PI / 180);
  lieu.bbox = [lo - lieu.taille / 2 / (111320 * k), la - lieu.taille / 2 / 110574, lo + lieu.taille / 2 / (111320 * k), la + lieu.taille / 2 / 110574];
}
const [lon0, lat0, lon1, lat1] = lieu.bbox;

// Lambert 93 (EPSG:2154), la projection d'origine de l'IGN : en CRS:84 le serveur mélange ~1 ligne sur 8 (marches d'escalier).
function l93(lon, lat) {
  const e = 0.0818191910428158, n = 0.725607765053267, C = 11754255.426096, xs = 700000, ys = 12655612.049876;
  const p = lat * Math.PI / 180;
  const L = Math.log(Math.tan(Math.PI / 4 + p / 2) * Math.pow((1 - e * Math.sin(p)) / (1 + e * Math.sin(p)), e / 2));
  const R = C * Math.exp(-n * L), g = n * (lon - 3) * Math.PI / 180;
  return [xs + R * Math.sin(g), ys - R * Math.cos(g)];
}
const latMoy = ((lat0 + lat1) / 2) * Math.PI / 180;
const largeur = Math.round((lon1 - lon0) * 111320 * Math.cos(latMoy)); // mètres est-ouest
const profondeur = Math.round((lat1 - lat0) * 110574); // mètres nord-sud
const [cx, cy] = l93((lon0 + lon1) / 2, (lat0 + lat1) / 2);
const x0 = cx - largeur / 2, x1 = cx + largeur / 2, y0 = cy - profondeur / 2, y1 = cy + profondeur / 2;

// tuile (ligne l depuis le nord, colonne c depuis l'ouest)
function url(couche, l, c, px, format, T) {
  const dx = (x1 - x0) / T, dy = (y1 - y0) / T;
  const a = x0 + c * dx, b = y1 - (l + 1) * dy;
  return `${WMS}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${couche}&STYLES=&CRS=EPSG:2154&BBOX=${a},${b},${a + dx},${b + dy}&WIDTH=${px}&HEIGHT=${px}&FORMAT=${encodeURIComponent(format)}`;
}
async function prendre(u, essai = 1) {
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(90000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    if ((r.headers.get('content-type') || '').includes('xml')) throw new Error((await r.text()).slice(0, 200));
    return Buffer.from(await r.arrayBuffer());
  } catch (e) {
    if (essai >= 6) throw e;
    await new Promise((ok) => setTimeout(ok, 1500 * essai));
    return prendre(u, essai + 1);
  }
}

const ici = dirname(fileURLToPath(import.meta.url));
const dossier = join(ici, '..', 'simulateur', 'terrains', nom);
await mkdir(join(dossier, 'ortho'), { recursive: true });

console.log(`⛰️  ${lieu.titre} : ${(largeur / 1000).toFixed(1)} × ${(profondeur / 1000).toFixed(1)} km`);
const p = N / T;
async function grille(couche, nomAff) {
  const f = new Float32Array(N * N);
  for (let l = 0; l < T; l++) for (let c = 0; c < T; c++) {
    const buf = await prendre(url(couche, l, c, p, 'image/x-bil;bits=32', T));
    const t = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + p * p * 4));
    for (let y = 0; y < p; y++) f.set(t.subarray(y * p, (y + 1) * p), (l * p + y) * N + c * p);
    process.stdout.write(`\r… ${nomAff} ${l * T + c + 1}/${T * T}`);
  }
  return f;
}
const ok = (v) => v > -500 && v < 9000;
const f = await grille(lieu.lidar ? MNT : 'ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES', lieu.lidar ? 'altitude LiDAR HD' : 'altitude');
if (lieu.lidar && f.some((v) => !ok(v))) { // trous du LiDAR (eau, zone pas encore relevée) → bouchés avec RGE ALTI
  const g = await grille('ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES', 'bouche-trous');
  for (let i = 0; i < f.length; i++) if (!ok(f[i]) && ok(g[i])) f[i] = g[i];
}
let min = Infinity, max = -Infinity, trous = 0;
for (const v of f) { if (!(v > -500 && v < 9000)) { trous++; continue; } if (v < min) min = v; if (v > max) max = v; }
const h = new Uint16Array(N * N);
for (let i = 0; i < f.length; i++) h[i] = Math.round(((f[i] > -500 && f[i] < 9000 ? f[i] : min) - min) * 10);
console.log(`\n   ${min.toFixed(0)} → ${max.toFixed(0)} m (dénivelé ${(max - min).toFixed(0)} m${trous ? `, ${trous} trous` : ''})`);
await writeFile(join(dossier, 'hauteurs.bin'), Buffer.from(h.buffer));

// arbres : sommets locaux du MNH (hauteur de végétation) ≥ 2,5 m, un par fenêtre de ~5 m
let nbArbres = 0;
if (lieu.lidar) {
  const m = await grille(MNH, 'hauteur des arbres');
  const R = Math.max(2, Math.round(2.5 / (largeur / N))); // rayon de recherche en points (~2,5 m)
  const arbres = [];
  for (let r = R; r < N - R; r++) for (let c = R; c < N - R; c++) {
    const v = m[r * N + c];
    if (!(v >= 2.5 && v < 45)) continue;
    let sommet = true;
    for (let dr = -R; dr <= R && sommet; dr++) for (let dc = -R; dc <= R; dc++) {
      const w = m[(r + dr) * N + c + dc];
      if (w > v || (w === v && (dr < 0 || (dr === 0 && dc < 0)))) { sommet = false; break; }
    }
    if (!sommet) continue;
    // rayon de la couronne : distance où le MNH tombe sous 55 % du sommet (moyenne sur 4 directions)
    let somme = 0;
    for (const [a, b] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      let k = 1; while (k < 8 && m[(r + a * k) * N + c + b * k] > v * 0.55) k++;
      somme += k;
    }
    const rayon = Math.min(5, Math.max(0.8, (somme / 4) * (largeur / N)));
    arbres.push((c / (N - 1)) * largeur - largeur / 2, (r / (N - 1)) * profondeur - profondeur / 2, Math.round(v * 10) / 10, Math.round(rayon * 10) / 10);
  }
  nbArbres = arbres.length / 4;
  await writeFile(join(dossier, 'arbres.bin'), Buffer.from(new Float32Array(arbres).buffer));
  console.log(`\n   🌳 ${nbArbres} arbres (sommets du MNH LiDAR)`);
}

let poids = 0;
for (let l = 0; l < TO; l++) for (let c = 0; c < TO; c++) {
  const jpg = await prendre(url('HR.ORTHOIMAGERY.ORTHOPHOTOS', l, c, NO / TO, 'image/jpeg', TO));
  await writeFile(join(dossier, 'ortho', `${l}_${c}.jpg`), jpg);
  poids += jpg.length;
  process.stdout.write(`\r… photo aérienne ${l * TO + c + 1}/${TO * TO}`);
}
await writeFile(join(dossier, 'infos.json'), JSON.stringify({
  titre: lieu.titre, n: N, tuiles: TO, ortho: NO, largeur: Math.round(largeur), profondeur: Math.round(profondeur),
  min: Math.round(min * 10) / 10, max: Math.round(max * 10) / 10, lidar: !!lieu.lidar, arbres: nbArbres, l93: [Math.round(cx * 10) / 10, Math.round(cy * 10) / 10],
  source: lieu.lidar ? 'IGN Géoplateforme — LiDAR HD (MNT + MNH) + HR.ORTHOIMAGERY.ORTHOPHOTOS (licence ouverte Etalab)'
    : 'IGN Géoplateforme — ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES + HR.ORTHOIMAGERY.ORTHOPHOTOS (licence ouverte Etalab)',
  date: new Date().toISOString().slice(0, 10),
}, null, 2));
console.log(`\n✅ ${dossier}  (photos ${(poids / 1e6).toFixed(1)} Mo)`);
