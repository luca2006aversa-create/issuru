// Station Issuru — carte en direct (prototype).
// Chaîne testée ici, la même que pour le vrai drone plus tard :
//   source (simulateur aujourd'hui, radio ELRS demain) → trames CRSF → lecteur → suivi (mètres) → carte + jauges
// Le simulateur est dans une <iframe> de la même origine : on lit window.issuru sans modifier ses fichiers.
// Origine GPS : INVENTÉE pour le simulateur (en pleine mer), jamais une vraie position.
import { genererGrille } from '/outils/lib/mission.mjs';
import { creerLecteur, creerSuivi, encoder, gpsDepuisMetres } from '/outils/lib/crsf.mjs';

const $ = (id) => document.getElementById(id);
const toile = $('toile'), ctx = toile.getContext('2d');
const CLE_MISSION = 'issuru-mission-v1';          // écrite par la page Missions (mètres seulement)
const ORIGINE_INVENTEE = { lat: 0.5, lon: 0.5, alt: 0 };
const PERIODE = 100;                                // ms : 10 Hz, comme un GPS de drone
const AUTONOMIE = 240;                              // s de vol armé pour vider la batterie simulée
const RAYON_POINT = 4;                              // m : point de mission « atteint »

// ─── État ───────────────────────────────────────────────────────────────────
const t = { pos: null, hauteur: 0, vitesse: 0, cap: 0, sats: 0, distance: 0, tension: null, reste: null, mode: '' };
let trace = [], plan = null, suivant = 1, voix = false, dernierEcart = 0, dernierPalier = 100;
let tempsArme = 0;
const suivi = creerSuivi({ satellitesMin: 6 });
const lecteur = creerLecteur((tr) => {
  if (tr.type === 'gps') {
    const m = suivi.ajouter(tr);                    // lat/lon s'arrêtent ici : seuls les mètres continuent
    t.sats = m.satellites;
    if (!m.pret) return;
    t.pos = [m.x, m.y]; t.hauteur = m.hauteur; t.vitesse = m.vitesse; t.cap = m.cap; t.distance = m.distance;
    const der = trace[trace.length - 1];
    if (!der || Math.hypot(der[0] - m.x, der[1] - m.y) > 0.5) trace.push(t.pos);
    if (trace.length > 5000) trace.shift();
  } else if (tr.type === 'batterie') { t.tension = tr.tension; t.reste = tr.reste; }
  else if (tr.type === 'mode') t.mode = tr.mode;
  else if (tr.type === 'lien') t.lien = tr.qualite;   // qualité du lien ELRS, en %
});

// ─── Mission (depuis la page Missions) ──────────────────────────────────────
function chargerMission() {
  plan = null; suivant = 1;
  try {
    const s = JSON.parse(localStorage.getItem(CLE_MISSION) || 'null');
    if (s?.fermee && s.zone?.length >= 3) plan = genererGrille(s.zone, s.reglages);
  } catch (e) { $('m-mission').textContent = `Mission illisible : ${e.message}`; return; }
  $('m-mission').textContent = plan
    ? `Mission chargée : ${plan.points.length} points, hauteur ${plan.reglages.hauteur} m. Départ = point (0, 0) de la mission.`
    : 'Aucune mission fermée dans la page Missions : la carte montre seulement le vol.';
}

// ─── Source : le simulateur ─────────────────────────────────────────────────
function lireSimulateur(dt) {
  const w = $('sim').contentWindow, s = w?.issuru;
  if (!s?.etat || !s.monde) return false;
  const e = s.etat, d = s.monde.depart ?? { x: 0, z: 0 };
  const x = e.pos.x - d.x, y = -(e.pos.z - d.z);                 // three.js : −z = nord
  const sol = s.monde.sol ? s.monde.sol(e.pos.x, e.pos.z) : 0;
  const hauteur = Math.max(0, e.pos.y - sol);
  const vh = Math.hypot(e.vel.x, e.vel.z);
  const cap = (Math.atan2(e.vel.x, -e.vel.z) * 180 / Math.PI + 360) % 360;
  if (e.arme) tempsArme += dt;
  const reste = Math.max(0, 100 - tempsArme / AUTONOMIE * 100);
  const tension = 14.0 + 2.8 * reste / 100 - (e.arme ? 1.2 * (e.gaz ?? 0) : 0); // 4S, chute sous les gaz
  const trames = [
    gpsDepuisMetres([x, y], hauteur, ORIGINE_INVENTEE, { vitesse: vh, cap, satellites: 12 }),
    encoder.batterie({ tension, courant: e.arme ? 5 + 40 * (e.gaz ?? 0) : 0.3, reste }),
    encoder.mode(e.arme ? (s.R?.angle ? 'ANGL' : 'ACRO') : '!DIS'),
  ];
  for (const tr of trames) lecteur.pousser(tr);
  return true;
}

// ─── Source : la radio ELRS (manette EdgeTX en USB) ─────────────────────────
// Dans EdgeTX : Réglages matériel → port USB-VCP = « Télémétrie miroir » (Telemetry Mirror).
// La manette recopie alors sur l'USB les trames CRSF qu'elle reçoit du drone. On ne fait QUE lire :
// rien n'est jamais écrit vers la manette ni vers le drone.
// Le navigateur demande lui-même quel port ouvrir (Web Serial, Chrome / Edge) : c'est toi qui choisis.
// Le backpack Wi-Fi (UDP) n'est pas lisible depuis une page web : il faudrait un petit relais node, plus tard.
let source = 'sim', port = null, lecteurPort = null;
async function brancherRadio() {
  if (!('serial' in navigator)) throw new Error('Ce navigateur ne sait pas lire un port USB (prends Chrome ou Edge).');
  port = await navigator.serial.requestPort();                    // fenêtre du navigateur : Luca choisit la manette
  await port.open({ baudRate: 115200 });                          // en USB-VCP la vitesse est ignorée, mais obligatoire
  (async () => {
    while (port?.readable) {
      lecteurPort = port.readable.getReader();
      try { for (;;) { const { value, done } = await lecteurPort.read(); if (done) break; if (value) lecteur.pousser(value); } }
      catch (e) { $('m-source').textContent = `Lecture coupée : ${e.message}`; }
      finally { lecteurPort.releaseLock(); lecteurPort = null; }
      if (source !== 'radio') break;
    }
  })();
}
async function debrancherRadio() {
  const p = port; port = null;
  try { await lecteurPort?.cancel(); await p?.close(); } catch { /* déjà fermé */ }
}
function remettreAZero() {
  trace = []; tempsArme = 0; dernierPalier = 100; suivant = 1;
  suivi.oublier(); Object.assign(t, { pos: null, sats: 0, tension: null, reste: null, mode: '', lien: null });
}
async function choisirSource(s) {
  if (s === source) return;
  for (const b of document.querySelectorAll('#source button')) b.classList.toggle('on', b.dataset.source === s);
  if (source === 'radio') await debrancherRadio();
  source = s; remettreAZero();
  $('sim').style.opacity = s === 'sim' ? 1 : 0.25;
  if (s === 'radio') {
    $('m-source').textContent = 'Choisis la manette dans la fenêtre du navigateur…';
    try { await brancherRadio(); $('m-source').textContent = 'Manette branchée : en attente des trames CRSF du drone (lecture seule).'; }
    catch (e) { source = 'radio-off'; await choisirSource('sim'); $('m-source').textContent = `Radio non branchée (${e.message}) : retour au simulateur.`; }
  } else $('m-source').textContent = 'Source : simulateur (GPS inventé en pleine mer, converti en mètres).';
}

// ─── Mission : où en est-on ? ───────────────────────────────────────────────
const parler = (texte) => { if (voix) speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(texte), { lang: 'fr-FR' })); };
const NOMS = { 'debut-ligne': 'début de ligne', 'fin-ligne': 'fin de ligne', retour: 'retour au départ', decollage: 'décollage' };

function suivreMission() {
  if (!plan || !t.pos) return null;
  const pts = plan.points;
  if (suivant >= pts.length) return { fini: true };
  const p = pts[suivant], a = pts[suivant - 1];
  if (Math.hypot(p.x - t.pos[0], p.y - t.pos[1]) < RAYON_POINT) {
    suivant++;
    parler(suivant >= pts.length ? 'Mission terminée.' : `Point ${suivant} : ${NOMS[pts[suivant].action] ?? ''}`);
    return suivreMission();
  }
  // écart à la ligne a→p, signé : + à droite, − à gauche (sens de la marche)
  const vx = p.x - a.x, vy = p.y - a.y, L = Math.hypot(vx, vy) || 1;
  const ecart = ((t.pos[0] - a.x) * vy - (t.pos[1] - a.y) * vx) / L;
  const reste = Math.hypot(p.x - t.pos[0], p.y - t.pos[1]);
  if (Math.abs(ecart) > 10 && performance.now() - dernierEcart > 6000) {
    dernierEcart = performance.now();
    parler(`Écart ${Math.round(Math.abs(ecart))} mètres à ${ecart > 0 ? 'droite' : 'gauche'}`);
  }
  return { fini: false, ecart, reste, fait: (suivant - 1) / (pts.length - 1) };
}

// ─── Dessin ─────────────────────────────────────────────────────────────────
const couleur = (n) => getComputedStyle(document.body).getPropertyValue(n).trim();
function vue() {
  const xs = [0, ...trace.map((p) => p[0])], ys = [0, ...trace.map((p) => p[1])];
  if (plan) for (const [x, y] of plan.zone) { xs.push(x); ys.push(y); }
  if (t.pos) { xs.push(t.pos[0]); ys.push(t.pos[1]); }
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const l = Math.max(40, x1 - x0, y1 - y0) * 1.25;
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, k: Math.min(toile.width, toile.height) / l };
}
function dessiner() {
  const dpr = window.devicePixelRatio || 1, w = toile.clientWidth, h = toile.clientHeight;
  if (toile.width !== w * dpr || toile.height !== h * dpr) { toile.width = w * dpr; toile.height = h * dpr; }
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, toile.width, toile.height);
  if (!toile.width || !toile.height) return;                     // carte cachée : sinon échelle 0 → boucle infinie
  const C ={ ligne: couleur('--ligne'), gris: couleur('--gris'), gris2: couleur('--gris2'), blanc: couleur('--blanc'), orange: couleur('--orange') };
  const v = vue(), E = ([x, y]) => [toile.width / 2 + (x - v.cx) * v.k, toile.height / 2 - (y - v.cy) * v.k];

  // quadrillage
  if (!(v.k > 0) || !Number.isFinite(v.k) || !Number.isFinite(v.cx + v.cy)) return;
  const pas = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((p) => p * v.k >= 40 * dpr) || 10000;
  ctx.lineWidth = dpr; ctx.strokeStyle = C.ligne; ctx.beginPath();
  const xa = v.cx - toile.width / 2 / v.k, xb = v.cx + toile.width / 2 / v.k, ya = v.cy - toile.height / 2 / v.k, yb = v.cy + toile.height / 2 / v.k;
  for (let x = Math.floor(xa / pas) * pas; x <= xb; x += pas) { const [sx] = E([x, 0]); ctx.moveTo(sx, 0); ctx.lineTo(sx, toile.height); }
  for (let y = Math.floor(ya / pas) * pas; y <= yb; y += pas) { const [, sy] = E([0, y]); ctx.moveTo(0, sy); ctx.lineTo(toile.width, sy); }
  ctx.stroke();
  ctx.fillStyle = C.gris2; ctx.font = `${11 * dpr}px Inter Tight, sans-serif`; ctx.fillText(`${pas} m`, 8 * dpr, toile.height - 8 * dpr);

  // mission : zone + chemin, points déjà passés en gris
  if (plan) {
    ctx.strokeStyle = C.gris2; ctx.lineWidth = 1.5 * dpr; ctx.setLineDash([6 * dpr, 4 * dpr]); ctx.beginPath();
    plan.zone.forEach((p, i) => (i ? ctx.lineTo(...E(p)) : ctx.moveTo(...E(p)))); ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
    const pts = plan.points.map((p) => [p.x, p.y]);
    ctx.lineWidth = 2 * dpr;
    for (let i = 1; i < pts.length; i++) {
      ctx.strokeStyle = i < suivant ? C.gris2 : i === suivant ? C.orange : C.gris;
      ctx.beginPath(); ctx.moveTo(...E(pts[i - 1])); ctx.lineTo(...E(pts[i])); ctx.stroke();
    }
    if (suivant < pts.length) { const [sx, sy] = E(pts[suivant]); ctx.strokeStyle = C.orange; ctx.beginPath(); ctx.arc(sx, sy, RAYON_POINT * v.k, 0, 7); ctx.stroke(); }
  }
  // départ
  const [hx, hy] = E([0, 0]); ctx.strokeStyle = C.blanc; ctx.lineWidth = 1.5 * dpr; ctx.strokeRect(hx - 5 * dpr, hy - 5 * dpr, 10 * dpr, 10 * dpr);
  // trace du vol
  if (trace.length > 1) {
    ctx.strokeStyle = C.blanc; ctx.globalAlpha = 0.6; ctx.lineWidth = 1.5 * dpr; ctx.beginPath();
    trace.forEach((p, i) => (i ? ctx.lineTo(...E(p)) : ctx.moveTo(...E(p)))); ctx.stroke(); ctx.globalAlpha = 1;
  }
  // drone : flèche dans le sens du cap
  if (t.pos) {
    const [dx, dy] = E(t.pos), a = t.cap * Math.PI / 180, r = 9 * dpr;
    ctx.save(); ctx.translate(dx, dy); ctx.rotate(a); ctx.fillStyle = C.orange;
    ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r * 0.7, r); ctx.lineTo(0, r * 0.5); ctx.lineTo(-r * 0.7, r); ctx.closePath(); ctx.fill(); ctx.restore();
  }
}

// ─── Chiffres ───────────────────────────────────────────────────────────────
function afficher(m) {
  $('c-haut').textContent = t.pos ? `${t.hauteur.toFixed(0)} m` : '–';
  $('c-haut-cible').textContent = plan ? ` cible ${plan.reglages.hauteur} m` : '';
  $('c-vit').textContent = t.pos ? `${(t.vitesse * 3.6).toFixed(0)} km/h` : '–';
  $('c-dist').textContent = t.pos ? `${t.distance.toFixed(0)} m` : '–';
  $('c-sat').textContent = t.sats || '–';
  if (t.reste != null) {
    $('j-bat').style.setProperty('--v', t.reste / 100);
    $('c-bat').textContent = `${Math.round(t.reste)} % · ${t.tension.toFixed(1)} V · ${t.mode}`;
    const palier = Math.floor(t.reste / 25) * 25;
    if (palier < dernierPalier) { dernierPalier = palier; parler(palier ? `Batterie ${palier} pour cent` : 'Batterie vide, atterris.'); }
  }
  if (!plan) { $('c-mis').textContent = '–'; $('c-ecart').textContent = ''; }
  else if (m?.fini) { $('j-mis').style.setProperty('--v', 1); $('c-mis').textContent = 'terminée'; $('c-ecart').textContent = ''; }
  else if (m) {
    $('j-mis').style.setProperty('--v', m.fait);
    $('c-mis').textContent = `point ${suivant} / ${plan.points.length - 1} · ${m.reste.toFixed(0)} m`;
    $('c-ecart').textContent = Math.abs(m.ecart) < 2 ? 'sur la ligne' : `écart ${Math.abs(m.ecart).toFixed(0)} m à ${m.ecart > 0 ? 'droite' : 'gauche'}`;
  }
  const s = lecteur.stats;
  $('c-crsf').textContent = `${s.valides} valides · ${s.crcFaux} abîmées · ${s.inconnues} inconnues · origine ${suivi.aOrigine() ? 'fixée (cachée)' : 'en attente'}`
    + (t.lien != null ? ` · lien ELRS ${t.lien} %` : '');
}

// ─── Boucle + boutons ───────────────────────────────────────────────────────
let avant = performance.now();
setInterval(() => {
  const now = performance.now(), dt = (now - avant) / 1000; avant = now;
  if (source === 'sim') lireSimulateur(dt);
  const m = suivreMission();
  afficher(m); dessiner();
}, PERIODE);

$('b-voix').onclick = () => {
  voix = !voix;
  $('b-voix').innerHTML = voix ? '<i data-i="voix"></i> Annonces : oui' : '<i data-i="silence"></i> Annonces : non';
  window.Icones?.poser($('b-voix'));
  if (voix) parler('Annonces activées.');
};
$('b-trace').onclick = () => { trace = []; tempsArme = 0; dernierPalier = 100; suivant = 1; };
for (const b of document.querySelectorAll('#source button')) b.onclick = () => choisirSource(b.dataset.source);
$('b-mission').onclick = chargerMission;
addEventListener('storage', (e) => { if (e.key === CLE_MISSION) chargerMission(); }); // mission modifiée dans l'autre onglet
chargerMission();

window.direct = { t, get plan() { return plan; }, lecteur, get trace() { return trace; }, get source() { return source; } }; // débogage
