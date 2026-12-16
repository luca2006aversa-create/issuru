#!/usr/bin/env node
// Rangement des vidéos et photos de drone PAR MODÈLE, avec journal pour tout annuler.
//   vols\neo-2\AAAA-MM-JJ\            ← vols\AAAA-MM-JJ\ et vols\autre-drone-tests\ (Neo 2)
//   vols\mini-2\AAAA-MM-JJ <lieu>\    ← D:\pc vieux\PERSO\2024, ARCHI\2024, ARCHI\2025 (Mini 2)
// Déplacement = simple renommage sur le même disque D: (instantané). Jamais d'effacement, jamais d'écrasement.
// Usage :
//   node D:/Issuru/outils/ranger-vols.mjs            → essai à blanc : montre ce qui serait déplacé
//   node D:/Issuru/outils/ranger-vols.mjs --go       → déplace, note chaque geste dans vols\journal-rangement.tsv
//   node D:/Issuru/outils/ranger-vols.mjs --annuler  → remet chaque fichier du journal à sa place d'origine
import { readdirSync, statSync, existsSync, mkdirSync, renameSync, appendFileSync, readFileSync, writeFileSync, rmdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sonder, dateNom, lieuxVieuxPc, MODELES } from './video-dji.mjs';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const VOLS = join(RACINE, 'vols');
const JOURNAL = join(VOLS, 'journal-rangement.tsv');
const VIEUX = 'D:/pc vieux';
const MEDIA = /\.(mp4|mov|srt|lrf|jpe?g|dng)$/i;

// ---------- annuler ----------
if (process.argv.includes('--annuler')) {
  if (!existsSync(JOURNAL)) { console.log('Aucun journal : rien à annuler.'); process.exit(0); }
  const lignes = readFileSync(JOURNAL, 'utf8').trim().split(/\r?\n/).slice(1).filter(Boolean).reverse();
  let n = 0;
  for (const l of lignes) {
    const [, ancien, nouveau] = l.split('\t');
    if (!existsSync(nouveau)) { console.log(`  ⚠ absent : ${nouveau}`); continue; }
    if (existsSync(ancien)) { console.log(`  ⚠ déjà occupé : ${ancien}`); continue; }
    mkdirSync(dirname(ancien), { recursive: true });
    renameSync(nouveau, ancien); n++;
  }
  writeFileSync(JOURNAL.replace(/\.tsv$/, `-annule-${Date.now()}.tsv`), readFileSync(JOURNAL));
  writeFileSync(JOURNAL, 'date\tancien\tnouveau\n');
  console.log(`↩ ${n} fichiers remis à leur place (journal gardé en copie).`);
  process.exit(0);
}

// ---------- plan ----------
const plan = []; // { de, vers }
const nettoyerNom = (s) => s.replace(/[<>:"/\\|?*]/g, '').replace(/\s+/g, ' ').trim();

// Neo 2 : dossiers datés + autre-drone-tests (déjà dans D:\Issuru\vols)
for (const n of readdirSync(VOLS)) {
  const rep = join(VOLS, n);
  if (!statSync(rep).isDirectory() || !(/^\d{4}-\d{2}-\d{2}$/.test(n) || n === 'autre-drone-tests')) continue;
  for (const f of readdirSync(rep).filter((x) => MEDIA.test(x))) {
    const jour = (dateNom(f) || n).slice(0, 10);
    plan.push({ de: join(rep, f), vers: join(VOLS, 'neo-2', jour, f), modele: 'neo-2' });
  }
}

// Mini 2 : vieux PC (vidéos et photos DJI, lieu retrouvé dans log_renommage.csv)
const LIEUX = lieuxVieuxPc();
for (const d of ['PERSO/2024', 'ARCHI/2024', 'ARCHI/2025']) {
  const rep = join(VIEUX, d);
  if (!existsSync(rep)) continue;
  for (const f of readdirSync(rep)) {
    if (!/\.(mp4|mov|jpe?g|dng)$/i.test(f)) continue;
    const nomDji = /(^|_)(DJI_\d{4}|dji_fly_)/i.test(f);
    const s = sonder(join(rep, f));
    const g = MODELES[s.code]?.groupe;
    if (g !== 'mini-2' && !(nomDji && !s.code) && !(nomDji && g == null)) continue; // pas une prise du Mini 2
    if (s.code && g !== 'mini-2' && !nomDji) continue;
    const jour = (dateNom(f) || s.date || '').slice(0, 10) || 'sans-date';
    let lieu = LIEUX[f] || (/dji_fly/i.test(f) ? 'Bac Cau' : '');
    if (lieu === 'retouché') lieu = 'retouches';
    plan.push({ de: join(rep, f), vers: join(VOLS, 'mini-2', nettoyerNom(`${jour} ${lieu}`), f), modele: 'mini-2' });
  }
}

// ---------- contrôles ----------
const vus = new Set(); const conflits = [];
for (const p of plan) {
  const k = p.vers.toLowerCase();
  if (vus.has(k) || existsSync(p.vers)) conflits.push(p.vers);
  vus.add(k);
}

// résumé par dossier d'arrivée
const par = {};
for (const p of plan) {
  const k = p.vers.slice(VOLS.length + 1).replace(/[\\/][^\\/]+$/, '');
  par[k] ??= { v: 0, s: 0, p: 0, o: 0 };
  const t = /\.(mp4|mov)$/i.test(p.de) ? 'v' : /\.srt$/i.test(p.de) ? 's' : /\.(jpe?g|dng)$/i.test(p.de) ? 'p' : 'o';
  par[k][t]++; par[k].o += statSync(p.de).size;
}
console.log(`${process.argv.includes('--go') ? '🚚 Rangement' : '🔎 Essai à blanc (rien ne bouge)'} : ${plan.length} fichiers`);
for (const [k, x] of Object.entries(par).sort()) console.log(`  vols\\${k.padEnd(42)} ${String(x.v).padStart(3)} vidéos ${String(x.s).padStart(3)} SRT ${String(x.p).padStart(3)} photos  ${(x.o / 1e9).toFixed(1)} Go`);
if (conflits.length) { console.log(`⛔ ${conflits.length} fichiers existent déjà à l'arrivée : arrêt, rien ne bouge.`); conflits.slice(0, 10).forEach((c) => console.log('   ' + c)); process.exit(2); }
if (!process.argv.includes('--go')) { console.log('→ Pour déplacer : ajouter --go'); process.exit(0); }

// ---------- déplacer ----------
if (!existsSync(JOURNAL)) writeFileSync(JOURNAL, 'date\tancien\tnouveau\n');
let n = 0;
for (const p of plan) {
  mkdirSync(dirname(p.vers), { recursive: true });
  renameSync(p.de, p.vers);
  appendFileSync(JOURNAL, `${new Date().toISOString()}\t${p.de}\t${p.vers}\n`); // noté APRÈS chaque geste réussi
  n++;
}
// dossiers d'origine devenus vides (seulement dans D:\Issuru\vols)
for (const x of readdirSync(VOLS)) {
  const rep = join(VOLS, x);
  if ((/^\d{4}-\d{2}-\d{2}$/.test(x) || x === 'autre-drone-tests') && statSync(rep).isDirectory() && !readdirSync(rep).length) rmdirSync(rep);
}
console.log(`✅ ${n} fichiers déplacés. Journal : ${JOURNAL}`);
console.log('   Annuler : node D:/Issuru/outils/ranger-vols.mjs --annuler');
