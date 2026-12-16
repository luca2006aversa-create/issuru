#!/usr/bin/env node
// Explique un `diff all` Betaflight en français simple : ports, modes, rates, alertes.
// Usage : node D:/Issuru/outils/betaflight-lire.mjs <fichier.txt> [--json]
import { readFileSync } from 'node:fs';
import { lireDiff, expliquer } from './lib/betaflight.mjs';

const args = process.argv.slice(2);
const fichier = args.find((a) => !a.startsWith('--'));
if (!fichier) {
  console.log('Usage : node D:/Issuru/outils/betaflight-lire.mjs <diff-all.txt> [--json]');
  console.log('Le fichier : dans Betaflight Configurator → onglet CLI → taper « diff all » → « Enregistrer dans un fichier ».');
  process.exit(1);
}
const brut = lireDiff(readFileSync(fichier, 'utf8'));
const ex = expliquer(brut);
if (args.includes('--json')) { console.log(JSON.stringify(ex, null, 2)); process.exit(0); }

const barre = (v, max, n = 20) => '█'.repeat(Math.round((Math.min(v, max) / max) * n)).padEnd(n, '·');
const L = console.log;

L('\n🚁  CONFIG BETAFLIGHT');
L(`   Version : ${ex.resume.version || '(inconnue — ajoute la 1re ligne du diff)'}`);
L(`   Carte   : ${ex.resume.carte || '(inconnue)'}`);
L(`   Moteurs : ${ex.resume.protocole}  ·  DShot bidirectionnel ${ex.resume.bidir ? 'ON ✅' : 'OFF'}`);
if (ex.resume.featuresActives.length) L(`   Fonctions ON  : ${ex.resume.featuresActives.join(', ')}`);
if (ex.resume.featuresCoupees.length) L(`   Fonctions OFF : ${ex.resume.featuresCoupees.join(', ')}`);

L('\n🔌  PORTS (ce qui est branché où)');
if (!ex.ports.length) L('   (aucun port modifié dans le diff = réglages par défaut de la carte)');
for (const p of ex.ports) L(`   ${p.port.padEnd(12)} → ${p.fonctions.map((f) => f.desc).join(' + ')}`);

L('\n🎚️  MODES (interrupteurs de la radio)');
if (!ex.modes.length) L('   ⚠️ aucun mode réglé');
for (const m of ex.modes) {
  L(`   ${m.nom.padEnd(22)} AUX${m.aux} (canal ${m.canal})  ${m.debut}–${m.fin}   ${m.desc}`);
}

L(`\n🌀  RATES (${ex.rates.type}) — vitesse de rotation manche à fond`);
for (const ax of ['roll', 'pitch', 'yaw']) {
  const r = ex.rates[ax];
  const nom = { roll: 'Roulis ', pitch: 'Tangage', yaw: 'Lacet  ' }[ax];
  L(`   ${nom} ${barre(ex.rates.max[ax], 1200)} ${String(ex.rates.max[ax]).padStart(4)} °/s   (rc ${r.rc} · srate ${r.srate} · expo ${r.expo})`);
}
L('   repère : 400 °/s = doux · 670 = défaut · 850+ = freestyle nerveux');

L('\n🚨  À VÉRIFIER');
const ico = { rouge: '🔴', orange: '🟠', info: '🔵' };
const tri = { rouge: 0, orange: 1, info: 2 };
if (!ex.alertes.length) L('   ✅ rien de suspect');
for (const a of [...ex.alertes].sort((x, y) => tri[x.niveau] - tri[y.niveau])) L(`   ${ico[a.niveau]} ${a.texte}`);
L('');
