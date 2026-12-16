// Écart moyen entre chaque caméra COLMAP (images.txt) et sa position de référence (positions.txt), par vidéo.
// Usage : node ecart-gps.mjs images.txt positions.txt
import fs from 'node:fs';
const [, , imgF, refF] = process.argv;
const ref = {};
for (const l of fs.readFileSync(refF, 'utf8').split(/\r?\n/)) { const p = l.trim().split(/\s+/); if (p.length >= 4) ref[p[0]] = p.slice(1, 4).map(Number); }
const L = fs.readFileSync(imgF, 'utf8').split(/\r?\n/).filter(l => l && l[0] !== '#');
const st = {};
for (let i = 0; i < L.length; i += 2) {
  const p = L[i].split(/\s+/); const [qw, qx, qy, qz, tx, ty, tz] = p.slice(1, 8).map(Number); const nom = p[9];
  const R = [[1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw)], [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw)], [2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy)]];
  const C = [0, 1, 2].map(j => -(R[0][j] * tx + R[1][j] * ty + R[2][j] * tz)); const g = ref[nom]; if (!g) continue;
  const v = nom.split('_')[0]; (st[v] = st[v] || []).push([C[0] - g[0], C[1] - g[1]]);
}
for (const v of Object.keys(st).sort()) {
  const a = st[v]; const m = [0, 1].map(j => a.reduce((s, d) => s + d[j], 0) / a.length);
  const e = Math.sqrt(a.reduce((s, d) => s + (d[0] - m[0]) ** 2 + (d[1] - m[1]) ** 2, 0) / a.length);
  console.log(`${v} : ${a.length} images · écart moyen ${Math.hypot(...m).toFixed(1)} m · dispersion ${e.toFixed(1)} m`);
}
