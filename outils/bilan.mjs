#!/usr/bin/env node
// Station Issuru — couche 5 (interface en ligne de commande). Node seulement.
// Bilan d'un drone branché en USB, en LECTURE SEULE (rien n'est modifié sur la carte), ou d'un drone simulé.
//   node D:/Issuru/outils/bilan.mjs                      ← drone branché en USB, HÉLICES ENLEVÉES
//   node D:/Issuru/outils/bilan.mjs --simulation crash   ← essai sans drone
//   node D:/Issuru/outils/bilan.mjs --liste              ← appareils USB vus
// Écrit, sans jamais écraser :
//   <racine>/bilans/<drone>/AAAA-MM-JJ_HH-MM.json + .md        le bilan (relevé complet + rapport lisible)
//   <racine>/betaflight/<drone>/AAAA-MM-JJ_HH-MM_diff-all.txt  les réglages, seulement s'ils ont changé
//   <racine>/flotte.json                                       les drones connus (empreinte de l'UID, jamais l'UID)
// <racine> = D:/Issuru/drone (vrai drone), D:/Issuru/drone/simulation (--simulation), ou --dossier.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { faireBilan } from './lib/bilan-drone.mjs';
import { creerFauxDrone, SCENARIOS } from './lib/faux-drone.mjs';
import { listerUsb, choisirPort, ouvrirPont } from './usb/usb.mjs';

const ICI = dirname(fileURLToPath(import.meta.url));
export const RACINE_DRONE = resolve(ICI, '..', 'drone');
const CAS = Object.keys(SCENARIOS);

const AIDE = `Station Issuru — bilan du drone (lecture seule : rien n'est modifié sur la carte)

  node D:/Issuru/outils/bilan.mjs [options]

  (sans option)          drone branché en USB, HÉLICES ENLEVÉES
  --port COM5            choisir le port (si plusieurs cartes)
  --adaptateur           autoriser un adaptateur série (FTDI, CH340…) avec --port
  --nom "Drone 2"        nom du drone (premier bilan, ou pour le renommer)
  --simulation [cas]     drone simulé : ${CAS.join(', ')}
  --duree 2.5            durée des mesures au repos, en secondes (défaut 2,5)
  --sans-cli             ne pas lire les réglages (diff all)
  --dossier <chemin>     ranger les fichiers ailleurs
  --json                 relevé complet en JSON (pour une autre appli)
  --liste                appareils USB vus, sans rien ouvrir
  --aide                 cette aide`;

// ---------- Arguments ----------

export function lireArguments(args) {
  const o = { port: null, adaptateur: false, nom: null, simulation: null, duree: 2500, avecCli: true, dossier: null, json: false, liste: false, aide: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const suivant = () => {
      const v = args[i + 1];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} : valeur manquante.`);
      i++;
      return v;
    };
    switch (a) {
      case '--port': o.port = suivant(); break;
      case '--nom': o.nom = suivant().trim() || null; break;
      case '--simulation': {
        const v = args[i + 1];
        if (v !== undefined && !v.startsWith('--')) { o.simulation = v; i++; } else o.simulation = 'normal';
        if (!Object.hasOwn(SCENARIOS, o.simulation)) throw new Error(`Scénario inconnu « ${o.simulation} ». Choix : ${CAS.join(', ')}.`);
        break;
      }
      case '--duree': {
        const s = Number(suivant().replace(',', '.'));
        if (!(s >= 0.5 && s <= 30)) throw new Error('--duree : entre 0,5 et 30 secondes.');
        o.duree = Math.round(s * 1000);
        break;
      }
      case '--sans-cli': o.avecCli = false; break;
      case '--adaptateur': o.adaptateur = true; break;
      case '--dossier': o.dossier = suivant(); break;
      case '--json': o.json = true; break;
      case '--liste': o.liste = true; break;
      case '--aide': case '--help': case '-h': o.aide = true; break;
      default: throw new Error(`Option inconnue « ${a} » (voir --aide).`);
    }
  }
  return o;
}

// ---------- Fichiers (jamais d'écrasement) ----------

/** « Drone 2 (FPV) » → « drone-2-fpv » : nom de dossier sûr. */
export function slug(texte) {
  return String(texte || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

const deux = (n) => String(n).padStart(2, '0');
/** Heure locale → « 2026-12-01_10-42 ». */
export function horodatage(d) {
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}_${deux(d.getHours())}-${deux(d.getMinutes())}`;
}

/** Premier nom libre pour toutes les extensions : base, base_2, base_3… */
export function nomLibre(dossier, base, extensions) {
  for (let n = 1; n < 1000; n++) {
    const b = n === 1 ? base : `${base}_${n}`;
    if (extensions.every((e) => !existsSync(join(dossier, b + e)))) return b;
  }
  throw new Error(`Trop de fichiers « ${base} » dans ${dossier}.`);
}

const ecrireNeuf = (chemin, texte) => writeFileSync(chemin, texte, { encoding: 'utf8', flag: 'wx' }); // wx : échoue plutôt qu'écraser
const normaliser = (t) => String(t).replace(/\r\n?/g, '\n').split('\n').map((l) => l.trimEnd()).join('\n').trim();
const DIFF = /^(\d{4}-\d\d-\d\d_\d\d-\d\d)(?:_(\d+))?_diff-all(?:_(\d+))?\.txt$/;

/** Le diff le plus récent écrit par la station pour ce drone → { chemin, texte } ou null. */
export function dernierDiff(dossier) {
  if (!existsSync(dossier)) return null;
  const cle = (nom) => { const m = DIFF.exec(nom); return [m[1], Number(m[2] || 1), Number(m[3] || 1)]; };
  const noms = readdirSync(dossier).filter((n) => DIFF.test(n)).sort((a, b) => {
    const [x, y] = [cle(a), cle(b)];
    return x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] - y[1] || x[2] - y[2];
  });
  if (!noms.length) return null;
  const chemin = join(dossier, noms.at(-1));
  return { chemin, texte: readFileSync(chemin, 'utf8') };
}

function lireFlotte(chemin) {
  if (!existsSync(chemin)) return { format: 1, drones: [] };
  const f = JSON.parse(readFileSync(chemin, 'utf8'));
  if (!f || !Array.isArray(f.drones)) throw new Error('format inattendu');
  return f;
}

function ecrireFlotte(chemin, flotte) {
  const tmp = `${chemin}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(flotte, null, 2)}\n`, 'utf8');
  renameSync(tmp, chemin); // remplacé d'un coup : jamais un fichier à moitié écrit
}

/**
 * Range le bilan : trouve (ou crée) le drone dans la flotte, écrit le relevé, le rapport et le diff s'il a changé.
 * → { racine, drone, nouveau, bilan, rapport, diff: { chemin, nouveau } | null, avertissement }
 */
export function ranger(releve, { racine, nom = null, maintenant = new Date() }) {
  const fichierFlotte = join(racine, 'flotte.json');
  let flotte = null;
  let avertissement = null;
  try {
    flotte = lireFlotte(fichierFlotte);
  } catch (e) {
    avertissement = `flotte.json illisible (${e.message}) : pas mis à jour. Corrige-le ou renomme-le.`;
  }
  const liste = flotte || { format: 1, drones: [] };
  const empreinte = releve.carte?.empreinte || null;
  let drone = empreinte ? liste.drones.find((x) => x.empreinte === empreinte) : null;
  const nouveau = !drone;
  if (!drone) {
    const nomDrone = nom || releve.carte?.nom || `Drone ${liste.drones.length + 1}`;
    let dossier = 'inconnu'; // sans empreinte, on ne sait pas quel drone c'est : un seul dossier commun
    if (empreinte) {
      const base = slug(nomDrone) || 'drone';
      // Pris : les drones de la flotte, les dossiers déjà sur le disque (flotte.json perdu ?), et « inconnu ».
      const pris = new Set(['inconnu', ...liste.drones.map((x) => x.dossier)]);
      for (const sous of ['bilans', 'betaflight']) {
        const d = join(racine, sous);
        if (existsSync(d)) for (const n of readdirSync(d, { withFileTypes: true })) if (n.isDirectory()) pris.add(n.name);
      }
      dossier = base;
      for (let n = 2; pris.has(dossier); n++) dossier = `${base}-${n}`;
    }
    drone = { empreinte, nom: nomDrone, dossier, carte: null, firmware: null, premiereVue: releve.date, derniereVue: null, dernierVerdict: null, dernierBilan: null };
    if (empreinte) liste.drones.push(drone);
  } else if (nom && nom !== drone.nom) {
    drone.nom = nom; // le dossier ne change pas : l'historique reste au même endroit
  }

  const rel = (chemin) => relative(racine, chemin).split('\\').join('/');
  const dossierBilans = join(racine, 'bilans', drone.dossier);
  mkdirSync(dossierBilans, { recursive: true });
  const base = nomLibre(dossierBilans, horodatage(maintenant), ['.json', '.md']);
  const bilan = join(dossierBilans, `${base}.json`);
  const rapport = join(dossierBilans, `${base}.md`);

  let diff = null;
  if (releve.cli?.diff && releve.cli.diffComplet === false) {
    avertissement = [avertissement, 'diff all incomplet (coupé avant « save ») : pas enregistré.'].filter(Boolean).join(' ');
  } else if (releve.cli?.diff) {
    const dossierDiffs = join(racine, 'betaflight', drone.dossier);
    mkdirSync(dossierDiffs, { recursive: true });
    const dernier = dernierDiff(dossierDiffs);
    if (dernier && normaliser(dernier.texte) === normaliser(releve.cli.diff)) {
      diff = { chemin: dernier.chemin, nouveau: false };
    } else {
      const chemin = join(dossierDiffs, `${nomLibre(dossierDiffs, `${base}_diff-all`, ['.txt'])}.txt`);
      ecrireNeuf(chemin, `${normaliser(releve.cli.diff)}\n`);
      diff = { chemin, nouveau: true };
    }
  }

  const fichiers = { bilan: rel(bilan), rapport: rel(rapport), diff: diff ? rel(diff.chemin) : null, diffNouveau: diff ? diff.nouveau : null };
  const complet = { ...releve, drone: { nom: drone.nom, dossier: drone.dossier, nouveau }, fichiers };
  ecrireNeuf(bilan, `${JSON.stringify(complet, null, 2)}\n`);
  ecrireNeuf(rapport, texteMarkdown(complet));

  if (flotte && empreinte) {
    const c = releve.carte || {};
    Object.assign(drone, {
      carte: c.nomCarte || c.cible || drone.carte,
      firmware: [c.firmware, c.version].filter(Boolean).join(' ') || drone.firmware,
      derniereVue: releve.date,
      dernierVerdict: releve.diagnostic?.verdict || null,
      dernierBilan: fichiers.bilan,
    });
    ecrireFlotte(fichierFlotte, liste);
  }
  return { racine, drone, nouveau, bilan, rapport, diff, avertissement };
}

// ---------- Rapport lisible (Markdown, sans emoji) ----------

const NOM_NIVEAU = { probleme: 'PROBLÈME', attention: 'À REGARDER', info: 'INFO', ok: 'OK' };
const SECTIONS = [['probleme', 'Problèmes'], ['attention', 'À regarder'], ['info', 'Infos'], ['ok', 'Ce qui va bien']];
const virgule = (x) => String(x).replace('.', ',');

export function texteMarkdown(releve) {
  const diag = releve.diagnostic || { verdict: 'probleme', points: [], resume: 'Pas de diagnostic.' };
  const c = releve.carte || {};
  const m = releve.mesures || {};
  const nom = releve.drone?.nom || c.nom || 'drone';
  const quand = new Date(releve.date).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
  const L = [`# Bilan du drone « ${nom} »`, '', `${quand} · ${releve.source || releve.transport || ''}`, ''];
  L.push(`**Verdict : ${NOM_NIVEAU[diag.verdict] || diag.verdict}** — ${diag.resume}`, '');

  for (const [niveau, titre] of SECTIONS) {
    const pts = diag.points.filter((p) => p.niveau === niveau);
    if (!pts.length) continue;
    L.push(`## ${titre}`, '');
    for (const p of pts) {
      L.push(`- **${p.titre}**${p.detail ? ` — ${p.detail}` : ''}`);
      if (p.conseil) L.push(`  → ${p.conseil}`);
    }
    L.push('');
  }

  L.push('## Mesures au repos', '', '| Mesure | Valeur |', '|---|---|');
  if (m.horizon) L.push(`| Horizon | roulis ${virgule(m.horizon.roulis)}° · tangage ${virgule(m.horizon.tangage)}° |`);
  if (m.acc) L.push(`| Accéléromètre | ${virgule(m.acc.norme)} g${m.acc.echelle ? ` (échelle MSP ${m.acc.echelle} par g)` : ''} |`);
  if (m.gyro) L.push(`| Gyroscope | moyenne ${m.gyro.moyenne.map(virgule).join(' / ')} °/s · bruit ${m.gyro.ecartType.map(virgule).join(' / ')} °/s |`);
  if (m.batterie) L.push(`| Batterie | ${m.batterie.etatCode === 3 ? 'absente (USB seul)' : `${m.batterie.cellules || '?'}S · ${virgule(m.batterie.tension)} V · ${m.batterie.etat}`} |`);
  if (m.gps) L.push(`| GPS | ${m.gps.satellites} satellites${m.gps.fix ? ' · position trouvée (non enregistrée)' : ''} |`);
  L.push(`| Mesures | ${m.echantillons || 0}${m.dureeMs ? ` en ${virgule(Math.round(m.dureeMs / 100) / 10)} s` : ''} |`, '');

  if (c.api) {
    L.push('## Carte', '');
    L.push(`- Logiciel : ${c.firmware === 'BTFL' ? 'Betaflight' : c.firmware || '?'} ${c.version || ''} (API MSP ${c.api})`);
    L.push(`- Carte : ${c.nomCarte || '?'}${c.cible ? ` (${c.cible}` : ''}${c.fabricant ? `, fabricant ${c.fabricant}` : ''}${c.cible ? ')' : ''}`);
    if (c.nom) L.push(`- Nom dans Betaflight : ${c.nom}`);
    if (c.frequenceGyro) L.push(`- Gyroscope lu à ${c.frequenceGyro} Hz`);
    if (c.empreinte) L.push(`- Empreinte : ${c.empreinte} (identifiant de la carte, haché)`);
    L.push('');
  }

  const f = releve.fichiers || {};
  L.push('## Fichiers', '');
  if (f.bilan) L.push(`- Relevé complet : \`${f.bilan}\``);
  if (f.diff) L.push(`- Réglages (diff all) : \`${f.diff}\` ${f.diffNouveau ? '(nouveaux)' : '(inchangés depuis le dernier bilan)'}`);
  else L.push(`- Réglages : pas lus${releve.cli?.raison ? ` (${releve.cli.raison})` : ''}`);
  L.push('');

  const li = releve.liaison || {};
  L.push('## Station', '');
  L.push(`- Messages MSP : ${li.envoyees ?? 0} envoyés · ${li.recues ?? 0} reçus · ${li.sansReponse ?? 0} sans réponse · ${li.crcFaux ?? 0} abîmés`);
  if (releve.cli?.ok) L.push(`- Mode CLI : ${{ 'sans-redemarrage': 'refermé sans redémarrer', redemarrage: 'refermé, la carte a redémarré (rien enregistré, normal en 4.5)' }[releve.cli.sortie] || 'sortie non confirmée (débrancher/rebrancher)'}`);
  for (const e of releve.erreurs || []) L.push(`- Raté : ${e}`);
  L.push('', "_Bilan en lecture seule : rien n'a été modifié sur la carte. Aucune position GPS n'est enregistrée._", '');
  return L.join('\n');
}

// ---------- Affichage console ----------

const ICONE = { ok: '✅', info: 'ℹ️ ', attention: '⚠️ ', probleme: '⛔' };

function afficher(releve, rangement, out) {
  const diag = releve.diagnostic;
  out('');
  out(`🚁  BILAN DU DRONE${rangement ? ` « ${rangement.drone.nom} »` : ''}  ·  ${releve.source}`);
  out(`   Verdict : ${ICONE[diag.verdict]} ${NOM_NIVEAU[diag.verdict]} — ${diag.resume}`);
  out('');
  for (const p of diag.points) {
    out(`   ${ICONE[p.niveau] || '·'} ${p.titre}`);
    if (p.niveau === 'ok') continue; // ce qui va bien : une ligne suffit
    if (p.detail) out(`      ${p.detail}`);
    if (p.conseil) out(`      → ${p.conseil}`);
  }
  out('');
  if (!rangement) {
    out("   Rien n'a été lu : aucun fichier écrit.");
    return;
  }
  out('📁  FICHIERS');
  out(`   Rapport  : ${rangement.rapport}`);
  out(`   Relevé   : ${rangement.bilan}`);
  if (rangement.diff) out(`   Réglages : ${rangement.diff.chemin}${rangement.diff.nouveau ? '  (nouveaux)' : '  (inchangés depuis le dernier bilan)'}`);
  if (rangement.nouveau && releve.carte?.empreinte) out(`   Nouveau drone dans la flotte : « ${rangement.drone.nom} ». Pour le renommer : --nom "Drone 2"`);
  if (rangement.avertissement) out(`   ⚠️  ${rangement.avertissement}`);
}

const GENRES = { carte: 'carte de vol', dfu: 'carte en mode DFU', pont: 'adaptateur série', dji: 'appareil DJI (pas la carte de vol)' };

// ---------- Programme ----------

export async function main(args, { out = (t) => console.log(t) } = {}) {
  const o = lireArguments(args);
  if (o.aide) { out(AIDE); return 0; }
  const dire = o.json ? (t) => process.stderr.write(`${t}\n`) : out; // en --json, stdout = JSON seulement

  if (o.liste) {
    const appareils = await listerUsb();
    if (o.json) { out(JSON.stringify(appareils, null, 2)); return 0; }
    out('🔌  APPAREILS USB');
    if (!appareils.length) out('   (rien de connu : carte de vol, DFU, adaptateur série ou DJI)');
    for (const a of appareils) out(`   ${(a.port || '—').padEnd(7)} ${`${GENRES[a.genre]} (${a.famille})`.padEnd(42)} ${a.nom}`);
    return 0;
  }

  const racine = resolve(o.dossier || (o.simulation ? join(RACINE_DRONE, 'simulation') : RACINE_DRONE));
  let transport;
  let source;
  if (o.simulation) {
    transport = creerFauxDrone(SCENARIOS[o.simulation]);
    source = `simulation : ${o.simulation}`;
  } else {
    dire('⚠️  Hélices ENLEVÉES ? (le bilan ne fait pas tourner les moteurs, mais c\'est la règle drone branché)');
    dire('   … Recherche de la carte de vol en USB…');
    const choix = choisirPort(await listerUsb(), o.port, { adaptateur: o.adaptateur });
    if (choix.douteux) dire(`⚠️  ${choix.port} est un adaptateur série (${choix.appareil?.famille}) : ouvert sans DTR/RTS (pas de redémarrage).`);
    dire(`   … Ouverture de ${choix.port}…`);
    transport = await ouvrirPont(choix.port, { dtr: choix.appareil?.genre === 'carte' });
    source = `${choix.port}${choix.appareil ? ` (${choix.appareil.famille})` : ''}`;
  }

  // Ctrl+C : 1er appui → le bilan s'arrête proprement (le CLI est refermé par `exit noreboot`) ;
  // 2e appui → arrêt immédiat (la carte peut rester en CLI : débrancher/rebrancher).
  const arreteur = new AbortController();
  const arret = () => {
    if (!arreteur.signal.aborted) {
      dire('\nArrêt demandé : je referme proprement… (Ctrl+C encore = arrêt immédiat)');
      arreteur.abort();
      return;
    }
    dire('Arrêt immédiat. Débranche puis rebranche le drone avant de voler.');
    Promise.resolve(transport.fermer()).finally(() => process.exit(130));
  };
  process.on('SIGINT', arret);
  let releve;
  try {
    releve = await faireBilan(transport, { duree: o.duree, avecCli: o.avecCli, signal: arreteur.signal, journal: (t) => dire(`   … ${t}`) });
  } finally {
    process.removeListener('SIGINT', arret);
    await transport.fermer();
  }
  releve.source = source;
  if (releve.interrompu) {
    dire('Bilan interrompu : rien n\'est enregistré.');
    if (releve.cli?.sortie && releve.cli.sortie !== 'sans-redemarrage') dire('Débranche puis rebranche le drone avant de voler.');
    return 130;
  }

  const rienLu = !releve.carte?.api && !releve.cli?.ok;
  const rangement = rienLu ? null : ranger(releve, { racine, nom: o.nom });
  if (o.json) {
    const complet = rangement ? JSON.parse(readFileSync(rangement.bilan, 'utf8')) : releve;
    out(JSON.stringify(complet, null, 2));
  } else {
    afficher(releve, rangement, out);
  }
  return 0;
}

const estPrincipal = (() => {
  try {
    return !!process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
  } catch {
    return false;
  }
})();

if (estPrincipal) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (e) => { console.error(`⛔ ${e.message}`); process.exitCode = 1; }, // 1 = la station a échoué (pas le drone)
  );
}
