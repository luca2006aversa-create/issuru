// Allège un maillage coloré (format de maillage-couleur.mjs) par regroupement de sommets sur une grille :
// tous les sommets d'un même cube fusionnent (position et couleur moyennes), les triangles aplatis disparaissent.
// Usage : node maillage-alleger.mjs entree.ply sortie.ply [cote_cube_m=0.1]
import fs from 'node:fs';
const [, , fE, fS, coteTxt] = process.argv;
const CUBE = +coteTxt || 0.1;
const b = fs.readFileSync(fE);
const fin = b.indexOf('end_header'), t = b.toString('latin1', 0, fin);
let o = fin + 10; if (b[o] === 13) o++; o++;
const nV = +t.match(/element vertex (\d+)/)[1], nF = +t.match(/element face (\d+)/)[1];

const nouv = new Int32Array(nV), cases = new Map();
const S = [], k3 = (a, c, d) => (a + 8192) * 268435456 + (c + 8192) * 16384 + (d + 8192);
let m = 0;
for (let v = 0; v < nV; v++, o += 15) {
  const x = b.readFloatLE(o), y = b.readFloatLE(o + 4), z = b.readFloatLE(o + 8);
  const k = k3(Math.floor(x / CUBE), Math.floor(y / CUBE), Math.floor(z / CUBE));
  let j = cases.get(k);
  if (j === undefined) { j = m++; cases.set(k, j); S.push(0, 0, 0, 0, 0, 0, 0); }
  const s = j * 7; S[s] += x; S[s + 1] += y; S[s + 2] += z; S[s + 3] += b[o + 12]; S[s + 4] += b[o + 13]; S[s + 5] += b[o + 14]; S[s + 6]++;
  nouv[v] = j;
}
const F = [];
for (let f = 0; f < nF; f++) {
  const n = b[o];
  const a = nouv[b.readUInt32LE(o + 1)], c = nouv[b.readUInt32LE(o + 5)], d = nouv[b.readUInt32LE(o + 9)];
  o += 1 + n * 4;
  if (a === c || c === d || d === a) continue;


  F.push(a, c, d);
}
const k = F.length / 3;
const tet = `ply\nformat binary_little_endian 1.0\ncomment maillage allege\nelement vertex ${m}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face ${k}\nproperty list uchar uint vertex_indices\nend_header\n`;
const sv = Buffer.alloc(m * 15);
for (let j = 0; j < m; j++) {
  const s = j * 7, n = S[s + 6];
  sv.writeFloatLE(S[s] / n, j * 15); sv.writeFloatLE(S[s + 1] / n, j * 15 + 4); sv.writeFloatLE(S[s + 2] / n, j * 15 + 8);
  sv[j * 15 + 12] = Math.round(S[s + 3] / n); sv[j * 15 + 13] = Math.round(S[s + 4] / n); sv[j * 15 + 14] = Math.round(S[s + 5] / n);
}
const sf = Buffer.alloc(k * 13);
for (let f = 0; f < k; f++) { sf[f * 13] = 3; sf.writeUInt32LE(F[f * 3], f * 13 + 1); sf.writeUInt32LE(F[f * 3 + 1], f * 13 + 5); sf.writeUInt32LE(F[f * 3 + 2], f * 13 + 9); }
fs.writeFileSync(fS, Buffer.concat([Buffer.from(tet, 'latin1'), sv, sf]));
console.log(`${m} sommets, ${k} triangles (avant ${nV} / ${nF}) · ${((tet.length + sv.length + sf.length) / 1e6).toFixed(1)} Mo`);
