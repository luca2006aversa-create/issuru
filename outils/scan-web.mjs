// Prépare un scan pour le web : retire les points isolés et les points très loin, écrit une COPIE allégée.
// L'original (nuage.ply ou nuage-corrige.ply) n'est jamais modifié. Aucune latitude/longitude : mètres locaux seulement.
// Usage : node outils/scan-web.mjs <dossier-scan> <sortie.ply> [force=4]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const [dossier, sortie, forceTxt = '4'] = process.argv.slice(2);
const source = existsSync(join(dossier, 'nuage-corrige.ply')) ? 'nuage-corrige.ply' : 'nuage.ply';
const octets = readFileSync(join(dossier, source));

// en-tête : on cherche "end_header" en octets, fin de ligne \n ou \r\n
const marque = Buffer.from('end_header');
const fin = octets.indexOf(marque);
const entete = octets.subarray(0, fin).toString('latin1');
let debut = fin + marque.length;
if (octets[debut] === 13) debut++;
debut++;
if (!/binary_little_endian/.test(entete)) throw new Error('PLY binaire attendu');
const n = +entete.match(/element vertex (\d+)/)[1];
const props = [...entete.matchAll(/property (\w+) (\w+)/g)].map((m) => ({ type: m[1], nom: m[2] }));
const taille = { float: 4, float32: 4, double: 8, uchar: 1, uint8: 1, int: 4, int32: 4, uint: 4 };
const pas = props.reduce((s, p) => s + taille[p.type], 0);
const dec = {}; let o = 0;
for (const p of props) { dec[p.nom] = { o, t: p.type }; o += taille[p.type]; }
const dv = new DataView(octets.buffer, octets.byteOffset + debut);
const lire = (b, nom) => {
  const { o, t } = dec[nom];
  if (t.startsWith('float')) return dv.getFloat32(b + o, true);
  if (t === 'double') return dv.getFloat64(b + o, true);
  if (taille[t] === 1) return dv.getUint8(b + o);
  return dv.getInt32(b + o, true);
};
const P = new Float32Array(n * 3), C = new Uint8Array(n * 3);
for (let i = 0; i < n; i++) {
  const b = i * pas;
  P[i * 3] = lire(b, 'x'); P[i * 3 + 1] = lire(b, 'y'); P[i * 3 + 2] = lire(b, 'z');
  C[i * 3] = lire(b, 'red'); C[i * 3 + 1] = lire(b, 'green'); C[i * 3 + 2] = lire(b, 'blue');
}

// 1. boîte : du 1er au 99e centile sur chaque axe, avec une marge
const garde = new Uint8Array(n).fill(1);
for (let k = 0; k < 3; k++) {
  const a = []; for (let i = k; i < P.length; i += 3) a.push(P[i]); a.sort((u, v) => u - v);
  const lo = a[Math.floor(n * 0.01)], hi = a[Math.floor(n * 0.99)], marge = (hi - lo) * 0.1;
  for (let i = 0; i < n; i++) if (P[i * 3 + k] < lo - marge || P[i * 3 + k] > hi + marge) garde[i] = 0;
}

// 2. points isolés : grille de cubes, assez de voisins dans les 27 cubes autour (même méthode que scans/scan.js)
const zs = []; for (let i = 2; i < P.length; i += 3) zs.push(P[i]); zs.sort((u, v) => u - v);
const cote = Math.max(0.05, (zs[Math.floor(n * 0.995)] - zs[Math.floor(n * 0.005)] + 2) / 150);
const mini = 2 + +forceTxt * 2;
const cle = (a, b, c) => (a + 2048) * 16777216 + (b + 2048) * 4096 + (c + 2048);
const cases = new Map(), ix = new Int32Array(n * 3);
for (let i = 0; i < n; i++) {
  if (!garde[i]) continue;
  for (let k = 0; k < 3; k++) ix[i * 3 + k] = Math.floor(P[i * 3 + k] / cote);
  const c = cle(ix[i * 3], ix[i * 3 + 1], ix[i * 3 + 2]); cases.set(c, (cases.get(c) || 0) + 1);
}
const garde2 = garde.slice();
for (let i = 0; i < n; i++) {
  if (!garde[i]) continue;
  let s = 0;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) s += cases.get(cle(ix[i * 3] + a, ix[i * 3 + 1] + b, ix[i * 3 + 2] + c)) || 0;
  if (s - 1 < mini) garde2[i] = 0;
}

// 3. écriture : float x y z + uchar rgb, sans commentaire
const ids = []; for (let i = 0; i < n; i++) if (garde2[i]) ids.push(i);
const e = Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${ids.length}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n`);
const out = Buffer.alloc(e.length + ids.length * 15); e.copy(out);
const w = new DataView(out.buffer, out.byteOffset + e.length);
ids.forEach((i, k) => {
  const q = k * 15;
  w.setFloat32(q, P[i * 3], true); w.setFloat32(q + 4, P[i * 3 + 1], true); w.setFloat32(q + 8, P[i * 3 + 2], true);
  w.setUint8(q + 12, C[i * 3]); w.setUint8(q + 13, C[i * 3 + 1]); w.setUint8(q + 14, C[i * 3 + 2]);
});
writeFileSync(sortie, out);
console.log(`${source} : ${n} points -> ${ids.length} gardés (${n - ids.length} retirés), ${(out.length / 1e6).toFixed(1)} Mo`);
