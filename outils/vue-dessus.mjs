// Vue de dessus d'un nuage 15 o/pt : orthophoto (couleur du point le plus haut) + carte des hauteurs, en PNG.
// Usage : node vue-dessus.mjs nuage.ply sortie-prefixe [demi_cote_m=60] [pixel_m=0.2] [cx=0] [cy=0]
import fs from 'node:fs';
import zlib from 'node:zlib';
const [, , fE, pref, dTxt, pTxt, cxT, cyT] = process.argv;
const D = +dTxt || 60, PX = +pTxt || 0.2, CX = +cxT || 0, CY = +cyT || 0;
const W = Math.round(2 * D / PX);
const b = fs.readFileSync(fE), fin = b.indexOf('end_header');
let o = fin + 10; if (b[o] === 13) o++; o++;
const n = +b.toString('latin1', 0, fin).match(/element vertex (\d+)/)[1];
const H = new Float32Array(W * W).fill(-1e9), RGB = new Uint8Array(W * W * 3);
for (let i = 0; i < n; i++, o += 15) {
  const x = b.readFloatLE(o) - CX, y = b.readFloatLE(o + 4) - CY, z = b.readFloatLE(o + 8);
  const c = Math.floor((x + D) / PX), r = Math.floor((D - y) / PX);
  if (c < 0 || r < 0 || c >= W || r >= W) continue;
  const k = r * W + c;
  if (z > H[k]) { H[k] = z; RGB[k * 3] = b[o + 12]; RGB[k * 3 + 1] = b[o + 13]; RGB[k * 3 + 2] = b[o + 14]; }
}
function png(nom, px) {
  const crc = (buf) => { let c = ~0; for (const v of buf) { c ^= v; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
  const bloc = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(W, 4); ih[8] = 8; ih[9] = 2;
  const brut = Buffer.alloc(W * (W * 3 + 1));
  for (let r = 0; r < W; r++) px.copy(brut, r * (W * 3 + 1) + 1, r * W * 3, (r + 1) * W * 3);
  fs.writeFileSync(nom, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloc('IHDR', ih), bloc('IDAT', zlib.deflateSync(brut)), bloc('IEND', Buffer.alloc(0))]));
}
// grille tous les 10 m (orange) sur l'orthophoto
const ortho = Buffer.from(RGB);
for (let r = 0; r < W; r++) for (let c = 0; c < W; c++) {
  const x = -D + c * PX, y = D - r * PX;
  if (Math.abs(x - Math.round(x / 10) * 10) < PX / 2 || Math.abs(y - Math.round(y / 10) * 10) < PX / 2) { const k = (r * W + c) * 3; ortho[k] = 255; ortho[k + 1] = 106; ortho[k + 2] = 0; }
}
png(pref + '-ortho.png', ortho);
const zs = [...H].filter((v) => v > -1e8).sort((a, c) => a - c), z0 = zs[Math.floor(zs.length * 0.02)], z1 = zs[Math.floor(zs.length * 0.98)];
const haut = Buffer.alloc(W * W * 3);
for (let k = 0; k < W * W; k++) { if (H[k] < -1e8) continue; const t = Math.max(0, Math.min(1, (H[k] - z0) / (z1 - z0))); haut[k * 3] = 255 * t; haut[k * 3 + 1] = 255 * t * 0.6; haut[k * 3 + 2] = 60 + 120 * (1 - t); }
png(pref + '-hauteur.png', haut);
fs.writeFileSync(pref + '-hauteur.bin', Buffer.from(H.buffer));
console.log(`${W}x${W} px de ${PX} m · centre (${CX}, ${CY}) · hauteurs ${z0.toFixed(1)} → ${z1.toFixed(1)} m`);
