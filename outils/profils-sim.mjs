#!/usr/bin/env node
// Prépare les profils des drones pour le simulateur.
//   drone/flotte.json + diff all (ou bilan) ──► simulateur/drones/index.json + <dossier>.json
// Le serveur ne sert que simulateur/ et outils/lib/ : on copie donc seulement les réglages utiles
// (rates, gaz, angle, caméra, OSD). Aucune position GPS, aucun identifiant de carte.
// Usage : node D:/Issuru/outils/profils-sim.mjs
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { profilDepuisDiff, tailleOsdDepuisStatus } from './lib/profil-drone.mjs';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const DRONE = join(RACINE, 'drone');
const SORTIE = join(RACINE, 'simulateur', 'drones');
const lireJson = async (f) => JSON.parse(await readFile(f, 'utf8'));

/** Source des réglages, de la meilleure à la moins bonne : vrai diff all daté > diff du bilan > exemple inventé. */
async function source(d) {
  let bilan = null;
  try { if (d.dernierBilan) bilan = await lireJson(join(DRONE, d.dernierBilan)); } catch { /* bilan illisible */ }
  const taille = tailleOsdDepuisStatus(bilan?.cli?.status?.osd);
  try {
    const dossier = join(DRONE, 'betaflight', d.dossier);
    const diffs = (await readdir(dossier)).filter((f) => /\.txt$/i.test(f)).sort();
    if (diffs.length) {
      const f = diffs.at(-1);
      return { texte: await readFile(join(dossier, f), 'utf8'), taille, src: { type: 'diff', fichier: `betaflight/${d.dossier}/${f}`, complet: true } };
    }
  } catch { /* pas encore de dossier de diffs */ }
  if (bilan?.cli?.diff) {
    return { texte: bilan.cli.diff, taille, src: { type: 'bilan', fichier: d.dernierBilan, complet: !!bilan.cli.diffComplet, date: bilan.date } };
  }
  const texte = await readFile(join(DRONE, 'betaflight', 'exemple-diff-all.txt'), 'utf8');
  return { texte, taille, src: { type: 'exemple', fichier: 'betaflight/exemple-diff-all.txt', complet: true, exemple: true } };
}

const flotte = await lireJson(join(DRONE, 'flotte.json'));
await mkdir(SORTIE, { recursive: true });
const index = { format: 1, genere: new Date().toISOString(), drones: [] };
for (const d of flotte.drones || []) {
  const { texte, taille, src } = await source(d);
  const p = profilDepuisDiff(texte, taille);
  const fiche = { ...p, id: d.dossier, nomFlotte: d.nom, firmware: d.firmware, source: src };
  await writeFile(join(SORTIE, `${d.dossier}.json`), JSON.stringify(fiche, null, 1));
  index.drones.push({ id: d.dossier, nom: d.nom, carte: d.carte, firmware: d.firmware, source: src.type, fichier: `${d.dossier}.json` });
  console.log(`${d.nom} : ${src.type} (${src.fichier}) -> rates ${p.rates.type} ${p.rates.max.roll}/${p.rates.max.pitch}/${p.rates.max.yaw} deg/s, OSD ${p.osd.colonnes}x${p.osd.lignes} (${p.osd.elements.filter((e) => e.visible).length} visibles)`);
}
await writeFile(join(SORTIE, 'index.json'), JSON.stringify(index, null, 1));
console.log(`-> ${join(SORTIE, 'index.json')}`);
