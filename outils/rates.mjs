#!/usr/bin/env node
// Calculateur de rates Betaflight « Actual » (ou « Betaflight ») avec courbe.
// Usage :
//   node D:/Issuru/outils/rates.mjs                     → rates par défaut (70 / 670 / 0)
//   node D:/Issuru/outils/rates.mjs 7 67 0.54           → centre 70 °/s, max 670 °/s, expo 0,54
//   node D:/Issuru/outils/rates.mjs --type betaflight 100 70 0
//   ajouter --svg courbe.svg pour enregistrer une image
import { writeFileSync } from 'node:fs';
import { rate, courbe } from './lib/rates.mjs';

const args = process.argv.slice(2);
let type = 'ACTUAL';
let svg = null;
const nums = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--type') type = String(args[++i]).toUpperCase();
  else if (args[i] === '--svg') svg = args[++i];
  else nums.push(Number(args[i]));
}
const def = type === 'ACTUAL' ? [7, 67, 0] : [100, 70, 0];
let [rc, srate, expo] = [0, 1, 2].map((i) => (Number.isFinite(nums[i]) ? nums[i] : def[i]));
if (expo > 0 && expo <= 1) expo = Math.round(expo * 100); // 0.54 → 54
// En ACTUAL on accepte aussi les valeurs « configurateur » : 70 → 7, 670 → 67
if (type === 'ACTUAL' && rc >= 20) rc = rc / 10;
if (type === 'ACTUAL' && srate >= 200) srate = srate / 10;

const ax = { rc, srate, expo };
const pts = courbe(type, ax, 11);
const max = rate(type, 1, ax);
const L = console.log;

L(`\n🌀  RATES ${type}   rc_rate ${rc} · srate ${srate} · expo ${expo}`);
if (type === 'ACTUAL') L(`   centre ${Math.round(rc * 10)} °/s · max ${Math.round(max)} °/s · expo ${(expo / 100).toFixed(2)}`);
L('\n   manche   vitesse');
for (const [x, v] of pts) {
  const n = Math.round((v / Math.max(max, 1)) * 40);
  L(`   ${String(Math.round(x * 100)).padStart(3)} %  ${'█'.repeat(n).padEnd(40, '·')} ${String(Math.round(v)).padStart(4)} °/s`);
}

// Petit graphique ASCII (vitesse en fonction du manche)
const H = 12, W = 41;
const grille = Array.from({ length: H }, () => Array(W).fill(' '));
for (let c = 0; c < W; c++) {
  const v = rate(type, c / (W - 1), ax);
  const r = H - 1 - Math.round((v / Math.max(max, 1)) * (H - 1));
  grille[r][c] = '●';
}
L('\n   °/s');
grille.forEach((ligne, i) => L(`   ${i === 0 ? String(Math.round(max)).padStart(4) : i === H - 1 ? '   0' : '    '} │${ligne.join('')}`));
L(`        └${'─'.repeat(W)}`);
L('         0 %                manche               100 %');
L('\n   💡 expo ↑ = centre plus doux, bout de course inchangé · srate = vitesse max · rc_rate = nervosité au centre\n');

if (svg) {
  const w = 480, h = 300, p = 40;
  const top = Math.ceil(max / 100) * 100 || 100;
  const pt = courbe(type, ax, 101).map(([x, v]) => `${(p + x * (w - 2 * p)).toFixed(1)},${(h - p - (v / top) * (h - 2 * p)).toFixed(1)}`).join(' ');
  const out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" font-family="Inter Tight, sans-serif">
<rect width="${w}" height="${h}" fill="#000"/>
<line x1="${p}" y1="${h - p}" x2="${w - p}" y2="${h - p}" stroke="#2a2a2a"/><line x1="${p}" y1="${p}" x2="${p}" y2="${h - p}" stroke="#2a2a2a"/>
<polyline points="${pt}" fill="none" stroke="#ff5a1f" stroke-width="3"/>
<text x="${p}" y="${p - 12}" fill="#fff" font-size="14">${type} · max ${Math.round(max)} °/s</text>
<text x="${p - 6}" y="${p + 4}" fill="#8c8c8c" font-size="11" text-anchor="end">${top}</text>
<text x="${p - 6}" y="${h - p}" fill="#8c8c8c" font-size="11" text-anchor="end">0</text>
<text x="${w - p}" y="${h - p + 18}" fill="#8c8c8c" font-size="11" text-anchor="end">manche 100 %</text>
</svg>`;
  writeFileSync(svg, out);
  L(`   🖼️  courbe enregistrée : ${svg}\n`);
}
