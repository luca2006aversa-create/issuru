// Classe chaque point du nuage dense OpenMVS selon la vidéo qui le voit (v1, v2, v3).
// Usage : node dense-par-video.mjs scene_dense.ply ordre.json sortie-couleurs.ply sortie-sans-VIDEO.ply VIDEO
// sortie-couleurs : v1 blanc, v2 bleu, v3 orange, mélange gris. sortie-sans : retire les points vus surtout par VIDEO.
import fs from 'node:fs';
const [, , ent, ordreF, sorCoul, sorSans, exclu] = process.argv;
const ordre = JSON.parse(fs.readFileSync(ordreF, 'utf8')).map(n => n.slice(0, 2));
const buf = fs.readFileSync(ent);
const fin = buf.indexOf('end_header');
const n = +buf.toString('latin1', 0, fin).match(/element vertex (\d+)/)[1];
let o = fin + 10; if (buf[o] === 13) o++; o++;
const A = Buffer.alloc(n * 15), B = Buffer.alloc(n * 15);
let kb = 0; const compte = { v1: 0, v2: 0, v3: 0, melange: 0 };
const COUL = { v1: [235, 235, 235], v2: [80, 140, 255], v3: [255, 120, 20], melange: [110, 110, 110] };
for (let i = 0; i < n; i++) {
  const d = o; o += 27;
  const nv = buf[o]; const vu = { v1: 0, v2: 0, v3: 0 };
  for (let j = 0; j < nv; j++) vu[ordre[buf.readUInt32LE(o + 1 + j * 4)]]++;
  o += 1 + nv * 4; const nw = buf[o]; o += 1 + nw * 4;
  let cl = 'melange'; for (const v of ['v1', 'v2', 'v3']) if (vu[v] >= 0.8 * nv) cl = v;
  compte[cl]++;
  buf.copy(A, i * 15, d, d + 12); A.set(COUL[cl], i * 15 + 12);
  if (vu[exclu] < 0.5 * nv) { buf.copy(B, kb * 15, d, d + 15); kb++; }
}
const tete = k => Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${k}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n`, 'latin1');
fs.writeFileSync(sorCoul, Buffer.concat([tete(n), A]));
fs.writeFileSync(sorSans, Buffer.concat([tete(kb), B.subarray(0, kb * 15)]));
console.log(JSON.stringify(compte), `· gardés sans ${exclu} : ${kb}`);
