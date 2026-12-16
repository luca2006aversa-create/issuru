// Convertit scene_dense.ply (OpenMVS : xyz rgb normales + listes de vues) en PLY léger 15 o/pt (xyz float + rgb).
// Usage : node dense-vers-ply.mjs entree.ply sortie.ply [pas]   (pas = garder 1 point sur N, défaut 1)
import fs from 'node:fs';
const [, , ent, sor, pasTxt] = process.argv;
const pas = Math.max(1, +pasTxt || 1);
const buf = fs.readFileSync(ent);
const fin = buf.indexOf('end_header');
const tete = buf.toString('latin1', 0, fin);
const n = +tete.match(/element vertex (\d+)/)[1];
let o = fin + 'end_header'.length; if (buf[o] === 13) o++; o++;
const garde = Math.ceil(n / pas);
const out = Buffer.alloc(garde * 15);
const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
let k = 0;
for (let i = 0; i < n; i++) {
  const x = buf.readFloatLE(o), y = buf.readFloatLE(o + 4), z = buf.readFloatLE(o + 8);
  const r = buf[o + 12], g = buf[o + 13], b = buf[o + 14];
  o += 15 + 12;                         // normales
  const nv = buf[o]; o += 1 + nv * 4;   // view_indices
  const nw = buf[o]; o += 1 + nw * 4;   // view_weights
  if (i % pas) continue;
  const p = k * 15;
  out.writeFloatLE(x, p); out.writeFloatLE(y, p + 4); out.writeFloatLE(z, p + 8);
  out[p + 12] = r; out[p + 13] = g; out[p + 14] = b;
  [x, y, z].forEach((v, j) => { if (v < mn[j]) mn[j] = v; if (v > mx[j]) mx[j] = v; });
  k++;
}
const entete = `ply\nformat binary_little_endian 1.0\ncomment Issuru nuage dense OpenMVS\nelement vertex ${k}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n`;
fs.writeFileSync(sor, Buffer.concat([Buffer.from(entete, 'latin1'), out.subarray(0, k * 15)]));
console.log(`${k} points écrits (sur ${n}) · boîte min ${mn.map(v => v.toFixed(1))} max ${mx.map(v => v.toFixed(1))}`);
