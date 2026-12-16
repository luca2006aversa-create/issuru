// Ajuste des toits à 4 pans (rectangles tournés) sur la carte des hauteurs d'un scan (vue-dessus.mjs).
// Chaque volume : centre (cx, cy), angle θ, demi-longueurs a, b, hauteur d'égout zE, pente s (m/m).
// Toit : z = zE + s · distance au bord le plus proche (le faîtage vient tout seul).
// Usage : node ajuster-toits.mjs carte.bin depart.json sortie.json  (carte : W, pixel, centre dans depart.json)
import fs from 'node:fs';
const [, , fBin, fDep, fSor] = process.argv;
const dep = JSON.parse(fs.readFileSync(fDep, 'utf8'));
const { W, PX, CX, CY, D, zone } = dep;
const H = new Float32Array(fs.readFileSync(fBin).buffer.slice(0));
// pixels de la zone (pas de vide)
const X = [], Y = [], Z = [];
for (let r = 0; r < W; r += 2) for (let c = 0; c < W; c += 2) {
  const x = CX - D + (c + 0.5) * PX, y = CY + D - (r + 0.5) * PX, z = H[r * W + c];
  if (z < -1e8 || x < zone[0] || x > zone[2] || y < zone[1] || y > zone[3]) continue;
  X.push(x); Y.push(y); Z.push(z);
}
const sol = dep.sol; // hauteur du sol autour
const N = X.length;
function toit(v, x, y) {
  const t = v[2] * Math.PI / 180, dx = x - v[0], dy = y - v[1];
  const u = dx * Math.cos(t) + dy * Math.sin(t), w = -dx * Math.sin(t) + dy * Math.cos(t);
  const d = Math.min(v[3] - Math.abs(u), v[4] - Math.abs(w));
  return d < 0 ? -Infinity : v[5] + v[6] * d;
}
function cout(V) {
  let s = 0;
  for (let i = 0; i < N; i++) {
    let m = -Infinity; for (const v of V) m = Math.max(m, toit(v, X[i], Y[i]));
    if (m > -Infinity) { const e = Math.min(Math.abs(Z[i] - m), 1.2); s += e * e; }
    else if (Z[i] > sol + 2) s += 0.25 * Math.min(Z[i] - sol - 2, 1.2) ** 2; // haut mais pas couvert (arbre ou mur oublié)
  }
  return s / N;
}
let V = dep.volumes.map((v) => [v.cx, v.cy, v.angle, v.a, v.b, v.zE, v.s]);
const pas0 = [0.4, 0.4, 2, 0.4, 0.4, 0.3, 0.05];
let c = cout(V);
for (let tour = 0; tour < 60; tour++) {
  const f = 1 / (1 + tour / 6);
  let mieux = false;
  for (let j = 0; j < V.length; j++) for (let p = 0; p < 7; p++) for (const sg of [1, -1]) {
    const essai = V.map((v) => v.slice()); essai[j][p] += sg * pas0[p] * f;
    if (dep.angleCommun && p === 2) for (const v of essai) v[2] = essai[j][2];
    const ce = cout(essai); if (ce < c) { c = ce; V = essai; mieux = true; }
  }
  if (tour % 10 === 0) console.log(`tour ${tour} · erreur ${Math.sqrt(c).toFixed(3)} m`);
  if (!mieux && f < 0.15) break;
}
const res = V.map((v, i) => ({ nom: dep.volumes[i].nom, cx: +v[0].toFixed(2), cy: +v[1].toFixed(2), angle: +v[2].toFixed(1), longueur: +(2 * v[3]).toFixed(2), largeur: +(2 * v[4]).toFixed(2), egout: +v[5].toFixed(2), pente_deg: +(Math.atan(v[6]) * 180 / Math.PI).toFixed(1), faitage: +(v[5] + v[6] * Math.min(v[3], v[4])).toFixed(2) }));
fs.writeFileSync(fSor, JSON.stringify({ sol, erreur_m: +Math.sqrt(c).toFixed(3), volumes: res }, null, 1));
console.table(res);
