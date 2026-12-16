// Colore un maillage OpenMVS (sommets sans couleur) avec le point dense le plus proche,
// retire les grands triangles (bords, ciel), écrit un PLY léger : sommets xyz float + rgb, faces uchar + 3 int.
// Usage : node maillage-couleur.mjs maillage.ply nuage15o.ply sortie.ply [arete_max_m=1.5]
import fs from 'node:fs';
const [, , fMesh, fNuage, fSortie, areteTxt] = process.argv;
const AMAX2 = (+areteTxt || 1.5) ** 2, CASE = 0.15;

function entete(buf) {
  const fin = buf.indexOf('end_header');
  const t = buf.toString('latin1', 0, fin);
  let o = fin + 10; if (buf[o] === 13) o++; o++;
  return { t, o };
}

// --- nuage dense : 15 o/pt ---
const bn = fs.readFileSync(fNuage), hn = entete(bn);
const nP = +hn.t.match(/element vertex (\d+)/)[1];
const P = new Float32Array(nP * 3), C = new Uint8Array(nP * 3);
for (let i = 0, o = hn.o; i < nP; i++, o += 15) {
  P[i * 3] = bn.readFloatLE(o); P[i * 3 + 1] = bn.readFloatLE(o + 4); P[i * 3 + 2] = bn.readFloatLE(o + 8);
  C[i * 3] = bn[o + 12]; C[i * 3 + 1] = bn[o + 13]; C[i * 3 + 2] = bn[o + 14];
}
const cle = (a, b, c) => (a + 4096) * 67108864 + (b + 4096) * 8192 + (c + 4096);
const tete = new Map(), suiv = new Int32Array(nP).fill(-1);
for (let i = 0; i < nP; i++) {
  const k = cle(Math.floor(P[i * 3] / CASE), Math.floor(P[i * 3 + 1] / CASE), Math.floor(P[i * 3 + 2] / CASE));
  const h = tete.get(k); if (h !== undefined) suiv[i] = h; tete.set(k, i);
}
console.log(`nuage : ${nP} points, ${tete.size} cases`);

// --- maillage : xyz float, faces uchar + uint32 ---
const bm = fs.readFileSync(fMesh), hm = entete(bm);
const nV = +hm.t.match(/element vertex (\d+)/)[1], nF = +hm.t.match(/element face (\d+)/)[1];
const pasV = [...hm.t.matchAll(/property (float32|float|double|uchar) \w+/g)].length; // propriétés simples des sommets
if (pasV !== 3) throw new Error('sommets attendus : x y z float seulement');
const V = new Float32Array(nV * 3);
let o = hm.o;
for (let i = 0; i < nV * 3; i++, o += 4) V[i] = bm.readFloatLE(o);
const VC = new Uint8Array(nV * 3), loin = new Uint8Array(nV);
for (let v = 0; v < nV; v++) {
  const x = V[v * 3], y = V[v * 3 + 1], z = V[v * 3 + 2];
  const a = Math.floor(x / CASE), b = Math.floor(y / CASE), c = Math.floor(z / CASE);
  let best = -1, d2 = Infinity;
  for (let da = -1; da <= 1; da++) for (let db = -1; db <= 1; db++) for (let dc = -1; dc <= 1; dc++) {
    for (let i = tete.get(cle(a + da, b + db, c + dc)) ?? -1; i >= 0; i = suiv[i]) {
      const ex = P[i * 3] - x, ey = P[i * 3 + 1] - y, ez = P[i * 3 + 2] - z, d = ex * ex + ey * ey + ez * ez;
      if (d < d2) { d2 = d; best = i; }
    }
  }
  if (best < 0) { loin[v] = 1; VC[v * 3] = VC[v * 3 + 1] = VC[v * 3 + 2] = 128; }
  else { VC[v * 3] = C[best * 3]; VC[v * 3 + 1] = C[best * 3 + 1]; VC[v * 3 + 2] = C[best * 3 + 2]; }
}

const F = new Uint32Array(nF * 3);
let k = 0, grands = 0, sansPoint = 0;
const d2 = (i, j) => { const a = V[i * 3] - V[j * 3], b = V[i * 3 + 1] - V[j * 3 + 1], c = V[i * 3 + 2] - V[j * 3 + 2]; return a * a + b * b + c * c; };
for (let f = 0; f < nF; f++) {
  const n = bm[o]; o++;
  const i0 = bm.readUInt32LE(o), i1 = bm.readUInt32LE(o + 4), i2 = bm.readUInt32LE(o + 8); o += n * 4;
  if (d2(i0, i1) > AMAX2 || d2(i1, i2) > AMAX2 || d2(i2, i0) > AMAX2) { grands++; continue; }
  if (loin[i0] + loin[i1] + loin[i2] >= 2) { sansPoint++; continue; }
  F[k * 3] = i0; F[k * 3 + 1] = i1; F[k * 3 + 2] = i2; k++;
}

const tet = `ply\nformat binary_little_endian 1.0\ncomment Issuru maillage colore\nelement vertex ${nV}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face ${k}\nproperty list uchar uint vertex_indices\nend_header\n`;
const sv = Buffer.alloc(nV * 15);
for (let v = 0; v < nV; v++) {
  sv.writeFloatLE(V[v * 3], v * 15); sv.writeFloatLE(V[v * 3 + 1], v * 15 + 4); sv.writeFloatLE(V[v * 3 + 2], v * 15 + 8);
  sv[v * 15 + 12] = VC[v * 3]; sv[v * 15 + 13] = VC[v * 3 + 1]; sv[v * 15 + 14] = VC[v * 3 + 2];
}
const sf = Buffer.alloc(k * 13);
for (let f = 0; f < k; f++) { sf[f * 13] = 3; sf.writeUInt32LE(F[f * 3], f * 13 + 1); sf.writeUInt32LE(F[f * 3 + 1], f * 13 + 5); sf.writeUInt32LE(F[f * 3 + 2], f * 13 + 9); }
fs.writeFileSync(fSortie, Buffer.concat([Buffer.from(tet, 'latin1'), sv, sf]));
console.log(`maillage : ${nV} sommets, ${k} faces gardées / ${nF} (grandes ${grands}, sans point ${sansPoint})`);
