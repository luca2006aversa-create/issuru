// Prépare un scan 3D COLMAP à partir de vidéos DJI + leurs SRT.
// - extrait les images (ffmpeg), sans métadonnées
// - convertit le GPS des SRT en MÈTRES locaux (origine = centre du lieu) : aucune latitude/longitude écrite
// - écrit positions.txt (pour model_aligner) et paires.txt (paires d'images proches, pour matches_importer)
// Usage : node outils/scan-prep.mjs <dossier-scan> <video.MP4>:<img/s> [...]
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, basename } from 'node:path';

const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const [dossier, ...entrees] = process.argv.slice(2);
if (!dossier || !entrees.length) { console.error('usage : node outils/scan-prep.mjs <dossier> <video>:<img/s> ...'); process.exit(1); }
const dImg = join(dossier, 'images');
mkdirSync(dImg, { recursive: true });

function lireSrt(fichier) {
  const t = readFileSync(fichier, 'utf8');
  const L = [];
  for (const b of t.split(/\r?\n\r?\n/)) {
    const tm = b.match(/(\d\d):(\d\d):(\d\d),(\d\d\d)\s*-->/);
    const la = b.match(/latitude:\s*([-\d.]+)/), lo = b.match(/longitude:\s*([-\d.]+)/);
    const ab = b.match(/abs_alt:\s*([-\d.]+)/), re = b.match(/rel_alt:\s*([-\d.]+)/);
    if (!tm || !la || !lo || !+la[1]) continue;
    L.push({ t: +tm[1] * 3600 + +tm[2] * 60 + +tm[3] + +tm[4] / 1000, la: +la[1], lo: +lo[1], alt: ab ? +ab[1] : +re[1] });
  }
  return L;
}

const images = []; // {nom, video, k, la, lo, alt}
entrees.forEach((e, iv) => {
  const i = e.lastIndexOf(':');
  const video = e.slice(0, i), fps = +e.slice(i + 1);
  const pre = 'v' + (iv + 1);
  if (!readdirSync(dImg).some((f) => f.startsWith(pre + '_'))) {
    const r = spawnSync(FFMPEG, ['-v', 'error', '-i', video, '-vf', `fps=${fps},scale=1920:-2`, '-map_metadata', '-1', '-q:v', '2', join(dImg, `${pre}_%04d.jpg`)], { stdio: 'inherit' });
    if (r.status) process.exit(r.status);
  }
  const srt = lireSrt(video.replace(/\.mp4$/i, '.SRT'));
  const noms = readdirSync(dImg).filter((f) => f.startsWith(pre + '_')).sort();
  noms.forEach((nom, k) => {
    const t = k / fps;
    let p = srt[0];
    for (const s of srt) { if (s.t <= t) p = s; else break; }
    images.push({ nom, video: iv, k, la: p.la, lo: p.lo, alt: p.alt });
  });
  console.log(`${basename(video)} : ${noms.length} images, ${srt.length} lignes SRT`);
});

// GPS -> mètres locaux (Est, Nord, Haut), origine = moyenne des images
const la0 = images.reduce((s, p) => s + p.la, 0) / images.length;
const lo0 = images.reduce((s, p) => s + p.lo, 0) / images.length;
const al0 = Math.min(...images.map((p) => p.alt));
const kx = Math.cos(la0 * Math.PI / 180) * 111320, ky = 111320;
for (const p of images) { p.x = (p.lo - lo0) * kx; p.y = (p.la - la0) * ky; p.z = p.alt - al0; delete p.la; delete p.lo; delete p.alt; }

writeFileSync(join(dossier, 'positions.txt'), images.map((p) => `${p.nom} ${p.x.toFixed(3)} ${p.y.toFixed(3)} ${p.z.toFixed(3)}`).join('\n') + '\n');

// Paires : voisines dans la même vidéo + proches dans l'espace (toutes vidéos)
const paires = new Set();
const cle = (a, b) => (a.nom < b.nom ? `${a.nom} ${b.nom}` : `${b.nom} ${a.nom}`);
for (const a of images) {
  const proches = [];
  for (const b of images) {
    if (a === b) continue;
    if (a.video === b.video && Math.abs(a.k - b.k) <= 8) { paires.add(cle(a, b)); continue; }
    const d = Math.hypot(a.x - b.x, a.y - b.y, (a.z - b.z) * 0.7);
    if (d < 12) proches.push([d, b]);
  }
  proches.sort((u, v) => u[0] - v[0]).slice(0, 12).forEach(([, b]) => paires.add(cle(a, b)));
}
writeFileSync(join(dossier, 'paires.txt'), [...paires].join('\n') + '\n');
const ext = (f) => [Math.min(...images.map(f)), Math.max(...images.map(f))].map((v) => v.toFixed(0)).join('…');
console.log(`${images.length} images · ${paires.size} paires · étendue E ${ext((p) => p.x)} m, N ${ext((p) => p.y)} m, H ${ext((p) => p.z)} m`);
