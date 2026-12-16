#!/usr/bin/env node
// Petit serveur local : simulateur + Station Issuru (aucune dépendance).
// Usage : node D:/Issuru/outils/serveur.mjs
//   http://127.0.0.1:8777/simulateur/   le simulateur FPV
//   http://127.0.0.1:8777/station/      la Station Issuru (bilans du drone)
//   http://127.0.0.1:8777/vols/         le carnet de vols (vidéos, stats, tracés relatifs, sans GPS)
// API de la station (LECTURE seule, sauf « direct » qui lance un bilan SIMULÉ) :
//   GET /station/api/flotte                                  drones connus (vrais + simulés)
//   GET /station/api/bilans?source=vrai&drone=drone-2        bilans d'un drone, résumés, du plus récent au plus ancien
//   GET /station/api/bilan?source=vrai&drone=drone-2&fichier=2026-12-01_19-20.json   un bilan complet
//   GET /station/api/direct?cas=normal                       flux SSE : bilan SIMULÉ en direct (jamais de port COM)
import { createServer } from 'node:http';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, normalize, extname, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCENARIOS } from './lib/faux-drone.mjs';

const RACINE = normalize(join(dirname(fileURLToPath(import.meta.url)), '..'));
const iPort = process.argv.indexOf('--port'); // --port 8778 : un 2e serveur pour essayer sans couper le premier
const PORT = Number((iPort > 0 && process.argv[iPort + 1]) || process.env.PORT || 8777);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2',
  '.jpg': 'image/jpeg', '.gif': 'image/gif', '.xml': 'application/xml', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.z': 'application/octet-stream',
};
const PERMIS = ['simulateur', 'outils/lib', 'station', 'accueil', 'scans', 'globe', 'etude-3d', 'terrain'];  // etude-3d : journal de l'étude 3D (pages + images choisies, sans GPS) ; terrain : visionneuse terrain 2D/3D (lot 1)
const WEB_GLOBE = new Set(['.html', '.js', '.css', '.json', '.png', '.jpg', '.gif', '.svg', '.xml', '.wasm', '.z']); // globe 3D : page + CesiumJS local + relief mondial
const WEB_SCANS = new Set(['.html', '.js', '.css', '.json', '.ply', '.glb']); // scans 3D : page + nuages + maillage texturé + sa texture seule (pas les photos ni la base COLMAP) // rien d'autre n'est servi (pas de vols/, pas de drone/ en direct)
let casqueLance = 0; // dernier lancement de Goggles Link (anti double clic)
const WEB_STATION = new Set(['.html', '.js', '.mjs', '.css', '.svg', '.png', '.woff2']); // pas les .md de suivi

// ---------- Station : données ----------
const SOURCES = { vrai: join(RACINE, 'drone'), simulation: join(RACINE, 'drone', 'simulation') };
const BILAN = join(RACINE, 'outils', 'bilan.mjs');
const CAS = Object.keys(SCENARIOS);
const RE_DRONE = /^[a-z0-9][a-z0-9-]{0,60}$/;
const RE_FICHIER = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}(_\d+)?\.json$/;

// Ceinture de sécurité : aucune position GPS ni identifiant de puce ne sort, même si un fichier en contenait.
const PRIVE = /^(lat|lon|lng|latitude|longitude|position|coordonnees|home|uid|mcu_?id|signature)$/i;
export function nettoyer(v) {
  if (Array.isArray(v)) return v.map(nettoyer);
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) if (!PRIVE.test(k)) o[k] = nettoyer(x);
    return o;
  }
  return v;
}

const lireJson = async (f) => JSON.parse(await readFile(f, 'utf8'));
const max = (l) => (l?.length ? Math.max(...l.map((x) => Math.abs(x))) : null);

/** Ce qu'il faut pour l'historique : quelques chiffres par bilan (jamais de position). */
export function resumer(j, fichier) {
  const points = j.diagnostic?.points || [];
  const compte = (n) => points.filter((p) => p.niveau === n).length;
  const m = j.mesures || {};
  return {
    fichier,
    date: j.date,
    verdict: j.diagnostic?.verdict || null,
    resume: j.diagnostic?.resume || '',
    problemes: compte('probleme'),
    attentions: compte('attention'),
    firmware: j.carte?.version ? `${j.carte.firmware || ''} ${j.carte.version}`.trim() : null,
    satellites: m.gps?.satellites ?? null,
    penche: m.horizon ? max([m.horizon.roulis, m.horizon.tangage]) : null,
    gyroBruit: max(m.gyro?.ecartType),
    gyroDerive: max(m.gyro?.moyenne),
    cpu: j.statut?.chargeCpu ?? null,
    temp: j.statut?.tempCpu ?? j.cli?.status?.tempCpu ?? null,
    tension: m.batterie?.tension ?? null,
  };
}

async function flotte() {
  const out = {};
  for (const [source, dossier] of Object.entries(SOURCES)) {
    try { out[source] = nettoyer((await lireJson(join(dossier, 'flotte.json'))).drones || []); } catch { out[source] = []; }
  }
  return out;
}

async function bilans(source, drone) {
  const dossier = join(SOURCES[source], 'bilans', drone);
  let noms = [];
  try { noms = (await readdir(dossier)).filter((n) => RE_FICHIER.test(n)); } catch { return []; }
  const liste = [];
  for (const n of noms) {
    try { liste.push(resumer(await lireJson(join(dossier, n)), n)); } catch { /* fichier abîmé : ignoré */ }
  }
  return liste.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

// ---------- Station : bilan simulé en direct (SSE) ----------
let enCours = null; // un seul bilan à la fois

function direct(req, res, cas) {
  if (!CAS.includes(cas)) return repondre(res, 400, { erreur: `cas inconnu (${CAS.join(', ')})` });
  if (enCours) return repondre(res, 409, { erreur: 'un bilan est déjà en cours' });
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
  const envoyer = (type, data) => { if (!res.writableEnded) res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`); };
  envoyer('debut', { cas, debut: Date.now() });

  // TOUJOURS --simulation : ce serveur n'ouvre jamais de port COM (phase 2).
  const enfant = spawn(process.execPath, [BILAN, '--simulation', cas, '--dossier', SOURCES.simulation, '--json'], {
    cwd: RACINE, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  enCours = enfant;
  let sortie = '';
  let reste = '';
  enfant.stdout.on('data', (d) => { sortie += d; });
  enfant.stderr.on('data', (d) => {
    const lignes = (reste + d).split(/\r?\n/);
    reste = lignes.pop();
    for (const l of lignes) {
      const texte = l.replace(/^\s*…\s*/, '').trim();
      if (texte) envoyer('etape', { texte, t: Date.now() });
    }
  });
  enfant.on('close', (code) => {
    enCours = null;
    if (reste.trim()) envoyer('etape', { texte: reste.trim(), t: Date.now() });
    let bilan = null;
    try { bilan = JSON.parse(sortie); } catch { /* rien de lisible */ }
    if (code === 0 && bilan) {
      envoyer('fin', {
        bilan: nettoyer(bilan),
        fichier: bilan.fichiers?.bilan ? basename(bilan.fichiers.bilan) : null,
        drone: bilan.drone?.dossier || null,
      });
    } else {
      envoyer('erreur', { texte: `Le bilan a échoué (code ${code}).` });
    }
    res.end();
  });
  req.on('close', () => { if (enCours === enfant) enfant.kill(); });
}

function repondre(res, statut, objet) {
  res.writeHead(statut, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(objet));
}

async function api(req, res, url) {
  const p = url.searchParams;
  const nom = url.pathname.slice('/station/api/'.length);
  if (req.method !== 'GET') return repondre(res, 405, { erreur: 'lecture seule' });
  if (nom === 'flotte') return repondre(res, 200, await flotte());
  if (nom === 'direct') return direct(req, res, p.get('cas') || 'normal');
  const source = p.get('source') || 'vrai';
  const drone = p.get('drone') || '';
  if (!SOURCES[source] || !RE_DRONE.test(drone)) return repondre(res, 400, { erreur: 'source ou drone invalide' });
  if (nom === 'bilans') return repondre(res, 200, await bilans(source, drone));
  if (nom === 'bilan') {
    const fichier = p.get('fichier') || '';
    if (!RE_FICHIER.test(fichier)) return repondre(res, 400, { erreur: 'fichier invalide' });
    try {
      return repondre(res, 200, nettoyer(await lireJson(join(SOURCES[source], 'bilans', drone, fichier))));
    } catch { return repondre(res, 404, { erreur: 'bilan introuvable' }); }
  }
  return repondre(res, 404, { erreur: 'inconnu' });
}

// ---------- Carnet de vols (/vols/) — ajouté par la session « vidéos et carnet de vols » ----------
// Page : carnet/ · données : vols/index-vols.json (fait par outils/vols-index.mjs ; départ GPS en local seulement).
// Vidéos servies SEULEMENT si elles sont dans l'index (jamais les .SRT, qui contiennent le GPS).
const INDEX_VOLS = join(RACINE, 'vols', 'index-vols.json');
const TYPES_VIDEO = { '.mp4': 'video/mp4', '.mov': 'video/quicktime' };
// Même table que outils/vols-index.mjs (lecture seule ; le vieux PC n'est jamais modifié).
const RACINES_VOLS = { issuru: join(RACINE, 'vols') };

async function vols(req, res, chemin) {
  if (chemin === '/vols/api/index') {
    // GPS gardé pour le globe du carnet (décision de Luca 02/12/2026) : serveur sur 127.0.0.1 seulement, rien en ligne.
    try { return repondre(res, 200, await lireJson(INDEX_VOLS)); }
    catch { return repondre(res, 404, { erreur: 'index absent : lancer node outils/vols-index.mjs' }); }
  }
  // Position des scans 3D pour le globe (GPS local seulement, décision de Luca 02/12/2026) :
  // moyenne du GPS des .SRT de la sortie du même jour, comme l'origine choisie par outils/scan-prep.mjs.
  if (chemin === '/vols/api/scans') return repondre(res, 200, await scansGeo());
  // Image de la Terre (NASA, locale) pour le globe
  const t = chemin.match(/^\/vols\/terre\/([a-z0-9-]+\.jpg)$/);
  if (t) {
    try { const data = await readFile(join(RACINE, 'carnet', 'terre', t[1])); res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=86400' }); return res.end(data); }
    catch { res.writeHead(404); return res.end('introuvable'); }
  }
  // Relief local (Copernicus découpé par outils/relief-dem.mjs) pour la vue 3D des vols
  const rf = chemin.match(/^\/vols\/relief\/([A-Za-z0-9_-]+\.(bin|json))$/);
  if (rf) {
    try { const data = await readFile(join(RACINE, 'vols', 'relief', rf[1])); res.writeHead(200, { 'Content-Type': rf[2] === 'json' ? 'application/json' : 'application/octet-stream', 'Cache-Control': 'no-cache' }); return res.end(data); }
    catch { res.writeHead(404); return res.end('introuvable'); }
  }
  const m = chemin.match(/^\/vols\/video\/(.+)$/); // /vols/video/<id encodé> (id = source:dossier/nom ; chemin déjà décodé)
  if (m) {
    let liste = [];
    try { liste = (await lireJson(INDEX_VOLS)).vols || []; } catch { /* pas d'index */ }
    const v = liste.find((x) => x.id === m[1]); // seul un id de l'index est servi : rien d'autre sur le disque
    const racine = v && RACINES_VOLS[v.source || 'issuru'];
    if (!v || !racine || !TYPES_VIDEO[extname(v.video).toLowerCase()]) { res.writeHead(404); return res.end('introuvable'); }
    const f = join(racine, v.dossier, v.video);
    let taille;
    try { taille = (await stat(f)).size; } catch { res.writeHead(404); return res.end('introuvable'); }
    const type = TYPES_VIDEO[extname(v.video).toLowerCase()];
    const r = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (r) { // lecture par morceaux : indispensable pour avancer dans une vidéo de 4 Go
      const debut = r[1] ? Number(r[1]) : Math.max(0, taille - Number(r[2]));
      const fin = r[1] && r[2] ? Math.min(Number(r[2]), taille - 1) : taille - 1;
      if (debut >= taille || debut > fin) { res.writeHead(416, { 'Content-Range': `bytes */${taille}` }); return res.end(); }
      res.writeHead(206, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${debut}-${fin}/${taille}`, 'Content-Length': fin - debut + 1 });
      return createReadStream(f, { start: debut, end: fin }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': taille });
    return createReadStream(f).pipe(res);
  }
  // fichiers de la page
  const rel = normalize(chemin.slice('/vols/'.length) || 'index.html').replace(/\\/g, '/');
  if (rel.includes('..') || !WEB_STATION.has(extname(rel))) { res.writeHead(404); return res.end('introuvable'); }
  try {
    const data = await readFile(join(RACINE, 'carnet', rel));
    res.writeHead(200, { 'Content-Type': TYPES[extname(rel)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  } catch { res.writeHead(404); res.end('introuvable'); }
}

// ---------- Scans posés sur le globe ----------
let cacheScans = null;
async function scansGeo() {
  if (cacheScans) return cacheScans;
  let liste = [];
  try { liste = await lireJson(join(RACINE, 'scans', 'liste.json')); } catch { return []; }
  const sortie = [];
  for (const sc of liste) {
    const jour = sc.dossier.slice(0, 10);
    let n = 0, la = 0, lo = 0, dossierVol = null;
    for (const groupe of await readdir(join(RACINE, 'vols')).catch(() => [])) {
      const g = join(RACINE, 'vols', groupe);
      for (const d of await readdir(g).catch(() => [])) {
        if (!d.startsWith(jour)) continue;
        for (const f of await readdir(join(g, d)).catch(() => [])) {
          if (!/\.srt$/i.test(f)) continue;
          const t = await readFile(join(g, d, f), 'utf8');
          for (const m of t.matchAll(/latitude:\s*([-\d.]+)\]?\s*\[?longitude:\s*([-\d.]+)/g)) {
            if (!+m[1]) continue; la += +m[1]; lo += +m[2]; n++; dossierVol = `${groupe}/${d}`;
          }
        }
      }
    }
    if (n) sortie.push({ dossier: sc.dossier, titre: sc.titre, vol: dossierVol, lat: la / n, lon: lo / n });
  }
  return (cacheScans = sortie);
}

// Fiche du plugin pour Ašru (aucune donnée perso : noms et adresses des pages seulement)
const PLUGIN = {
  id: 'issuru', nom: 'Issuru', description: 'Drone FPV : globe 3D des vols, station, carnet, simulateur, scans 3D',
  icone: 'drone',
  pages: [
    { id: 'globe', nom: 'Terre 3D', icone: 'globe', adresse: '/globe/' },
    { id: 'station', nom: 'Station', icone: 'drone', adresse: '/station/' },
    { id: 'vols', nom: 'Carnet de vols', icone: 'journal', adresse: '/vols/' },
    { id: 'simulateur', nom: 'Simulateur', icone: 'manette', adresse: '/simulateur/' },
    { id: 'scans', nom: 'Scans 3D', icone: 'image', adresse: '/scans/' },
  ],
};

// ---------- Serveur ----------
// ---------- Scans 3D : enregistrer un nuage corrigé (seule écriture du serveur) ----------
// POST /scans/api/enregistrer?dossier=2026-07-26_jardin  (corps = PLY binaire) → scans/<dossier>/nuage-corrige.ply
// L'original nuage.ply n'est jamais touché. 127.0.0.1 seulement, 300 Mo maxi.
async function enregistrerScan(req, res, url) {
  if (req.method !== 'POST') return repondre(res, 405, { erreur: 'POST seulement' });
  const dossier = url.searchParams.get('dossier') || '';
  if (!/^[\w-]+$/.test(dossier)) return repondre(res, 400, { erreur: 'dossier invalide' });
  try { await stat(join(RACINE, 'scans', dossier, 'nuage.ply')); } catch { return repondre(res, 404, { erreur: 'scan inconnu' }); }
  const morceaux = []; let n = 0;
  for await (const m of req) { n += m.length; if (n > 400e6) return repondre(res, 413, { erreur: 'trop gros' }); morceaux.push(m); }
  const corps = Buffer.concat(morceaux);
  if (corps.subarray(0, 3).toString() !== 'ply') return repondre(res, 400, { erreur: 'pas un PLY' });
  const ver = url.searchParams.get('version') || ''; const nom = ['dense', 'videos', 'ancien'].includes(ver) ? `nuage-${ver === 'dense' ? 'dense' : 'dense-' + ver}-corrige.ply` : 'nuage-corrige.ply';
  await writeFile(join(RACINE, 'scans', dossier, nom), corps);
  return repondre(res, 200, { ok: true, octets: corps.length });
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  let chemin = decodeURIComponent(url.pathname);
  if (chemin === '/') { res.writeHead(302, { Location: '/accueil/' }); return res.end(); }
  if (chemin === '/plugin.json') { // lu par Ašru (autre port) : on autorise la lecture depuis une autre origine
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(PLUGIN));
  }
  if (chemin === '/globe') { res.writeHead(302, { Location: '/globe/' }); return res.end(); }
  if (chemin === '/station') { res.writeHead(302, { Location: '/station/' }); return res.end(); }
  if (chemin === '/vols') { res.writeHead(302, { Location: '/vols/' }); return res.end(); }
  if (chemin.startsWith('/vols/')) {
    try { return await vols(req, res, chemin); } catch (e) { return repondre(res, 500, { erreur: String(e.message || e) }); }
  }
  if (chemin.startsWith('/station/api/')) {
    try { return await api(req, res, url); } catch (e) { return repondre(res, 500, { erreur: String(e.message || e) }); }
  }
  if (chemin === '/casque/api/lancer') {
    // Ouvre le lanceur Goggles Link dans sa propre fenêtre (écran du PC → DJI Goggles 3). Pas plus d'une fois toutes les 20 s.
    if (req.method !== 'POST') return repondre(res, 405, { erreur: 'POST seulement' });
    if (Date.now() - casqueLance < 20000) return repondre(res, 200, { ok: true, deja: true });
    casqueLance = Date.now();
    const lanceur = join(RACINE, 'outils', 'externes', 'goggles-link-lancer.cmd');
    spawn('cmd.exe', ['/c', 'start', '"Casque Goggles 3"', lanceur], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
    return repondre(res, 200, { ok: true });
  }
  if (chemin === '/scans/api/enregistrer') {
    try { return await enregistrerScan(req, res, url); } catch (e) { return repondre(res, 500, { erreur: String(e.message || e) }); }
  }
  if (chemin.endsWith('/')) chemin += 'index.html';
  const rel = normalize(chemin).replace(/^[\\/]+/, '').replace(/\\/g, '/');
  if (rel.includes('..') || !PERMIS.some((p) => rel.startsWith(p + '/'))) { res.writeHead(404); return res.end('introuvable'); }
  if (rel.startsWith('station/') && !WEB_STATION.has(extname(rel))) { res.writeHead(404); return res.end('introuvable'); }
  if (rel.startsWith('scans/') && !WEB_SCANS.has(extname(rel)) && !/\/dense-recal\/scene_texture_\d+\.png$/.test(rel) && !/^scans\/[\w-]+\/apercu\.jpg$/.test(rel)) { res.writeHead(404); return res.end('introuvable'); } // apercu.jpg = vignette vue du dessus de l'écran de choix
  if (rel.startsWith('globe/') && !WEB_GLOBE.has(extname(rel))) { res.writeHead(404); return res.end('introuvable'); }
  try {
    const data = await readFile(join(RACINE, rel));
    res.writeHead(200, { 'Content-Type': TYPES[extname(rel)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  } catch { res.writeHead(404); res.end('introuvable'); }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`🚁 Simulateur Issuru : http://127.0.0.1:${PORT}/simulateur/`);
  console.log(`📡 Station Issuru   : http://127.0.0.1:${PORT}/station/`);
  console.log(`🎥 Carnet de vols   : http://127.0.0.1:${PORT}/vols/`);
  console.log(`🌍 Terre 3D         : http://127.0.0.1:${PORT}/globe/`);
});
