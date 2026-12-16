// Issuru · simulateur FPV — physique de quadri en acro, rates Betaflight, clavier / manette / radio, 4 mondes.
import * as THREE from './lib/three.module.js';
import { rate } from '../outils/lib/rates.mjs';
import { MONDES, PORTE, creerMonde, detruireMonde } from './mondes.js';
import { brancherProfil } from './profil.js';

const $ = (id) => document.getElementById(id);
const DEG = Math.PI / 180;
const { S, T } = PORTE;

// ---------- réglages (gardés dans le navigateur) ----------
const DEFAUT = {
  rates: { type: 'ACTUAL', roll: { rc: 7, srate: 67, expo: 0 }, pitch: { rc: 7, srate: 67, expo: 0 }, yaw: { rc: 7, srate: 67, expo: 0 } },
  tilt: 25, fov: 100, twr: 7, angle: false, vent: 2,
  gaz: { mid: 50, expo: 0, limiteType: 'OFF', limitePct: 100 }, angleLimite: 55, smallAngle: 25, // courbe de gaz + limites (Betaflight)
  profil: null, osdDrone: true, // drone de la flotte choisi (voir profil.js)
  pad: null, // correspondance manette / radio (+ calibration)
  monde: 'circuit',
};
const CLE = 'issuru-sim';
function charger() {
  try { return { ...structuredClone(DEFAUT), ...JSON.parse(localStorage.getItem(CLE) ?? localStorage.getItem('tron-sim') ?? '{}') }; } // reprend les réglages de l'ancien nom
  catch { return structuredClone(DEFAUT); }
}
const R = charger();
function sauver() { try { localStorage.setItem(CLE, JSON.stringify(R)); } catch { /* navigation privée */ } }

// ---------- rendu ----------
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

// ---------- le drone ----------
const drone = new THREE.Group();
{
  const mat = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.5 });
  drone.add(new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.04, 0.16), mat));
  const bras = new THREE.BoxGeometry(0.3, 0.012, 0.022);
  for (const s of [1, -1]) { const b = new THREE.Mesh(bras, mat); b.rotation.y = s * Math.PI / 4; drone.add(b); }
  const helice = new THREE.CylinderGeometry(0.065, 0.065, 0.004, 16);
  const matH = new THREE.MeshBasicMaterial({ color: 0xff5a1f, transparent: true, opacity: 0.55, toneMapped: false });
  for (const [x, z] of [[0.106, 0.106], [-0.106, 0.106], [0.106, -0.106], [-0.106, -0.106]]) { const h = new THREE.Mesh(helice, matH); h.position.set(x, 0.02, z); drone.add(h); }
}
scene.add(drone);
const camFPV = new THREE.PerspectiveCamera(R.fov, 1, 0.03, 2500);
drone.add(camFPV);
const camSuivi = new THREE.PerspectiveCamera(70, 1, 0.05, 2500);
let vueFPV = true;

// ---------- état physique ----------
const MASSE = 0.65, G = 9.81, RAYON = 0.08;
const HAUT = new THREE.Vector3(0, 1, 0);
const etat = {
  pos: new THREE.Vector3(), vel: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(),
  arme: false, crash: 0, chrono: 0, gaz: 0, rpm: 0, propwash: 0,
  porte: 0, tourDebut: null, meilleur: null, dernier: null, armeDemande: false, attendreOff: false,
};
let monde = null, NB = 0, chargement = false;
function repartir() {
  const d = monde?.depart ?? { x: 0, z: 0, cap: 0 };
  etat.pos.set(d.x, (monde ? monde.sol(d.x, d.z) : 0) + RAYON, d.z);
  etat.vel.set(0, 0, 0); etat.q.setFromAxisAngle(HAUT, d.cap); etat.w.set(0, 0, 0); etat.rpm = 0; etat.propwash = 0;
  etat.arme = false; etat.crash = 0; etat.chrono = 0; etat.porte = 0; etat.tourDebut = null;
  if (entrees.armeInter) etat.attendreOff = true;
  for (const p of monde?.portes ?? []) p.avant = 0;
  camSuivi.position.copy(etat.pos).add(new THREE.Vector3(Math.sin(d.cap) * 2.2, 0.8, Math.cos(d.cap) * 2.2));
}

// ---------- mondes ----------
async function changerMonde(id) {
  if (chargement) return;
  const info = MONDES.find((m) => m.id === id) || MONDES[0];
  chargement = true; majMondesUI(info.id);
  const dire = (t) => message(`${info.emoji} ${info.titre}<br><span class="gris" style="font-size:14px">${t}</span>`, 0);
  dire('chargement…');
  await new Promise((ok) => setTimeout(ok, 30)); // laisse le message s'afficher avant le gros calcul
  try {
    const m = await creerMonde(info.id, renderer, dire);
    if (monde) { scene.remove(monde.groupe); detruireMonde(monde); }
    monde = m;
    scene.add(m.groupe); m.groupe.updateMatrixWorld(true);
    scene.fog = m.brouillard; scene.environment = m.env;
    for (const c of [camFPV, camSuivi]) { c.far = m.loin; c.updateProjectionMatrix(); }
    NB = m.portes.length;
    R.monde = info.id; sauver();
    repartir(); clavier.gaz = 0;
    message(`${info.emoji} ${m.titre}${m.credit ? `<br><span class="gris" style="font-size:13px">${m.credit}</span>` : ''}`, 2200);
  } catch (e) {
    console.error(e);
    message(`⚠️ ${info.titre} : pas chargé<br><span class="gris" style="font-size:14px">${e.message}</span>`, 6000);
    chargement = false;
    if (!monde && info.id !== 'circuit') return changerMonde('circuit');
  }
  chargement = false; majMondesUI();
}
function majMondesUI(enCours) {
  for (const box of [$('mondes'), $('mondesAide')]) {
    box.innerHTML = '';
    for (const m of MONDES) {
      const b = document.createElement('button');
      b.className = 'monde' + (m.id === (monde?.id ?? R.monde) ? ' actif' : '') + (m.id === enCours ? ' charge' : '');
      b.innerHTML = `<span class="emoji">${m.emoji}</span><b>${m.titre}</b><small>${m.info}</small>`;
      b.onclick = () => changerMonde(m.id);
      box.appendChild(b);
    }
  }
}

// ---------- entrées ----------
const touches = new Set();
const entrees = { gaz: 0, roll: 0, pitch: 0, yaw: 0, armeInter: false, source: 'clavier' };
const clavier = { gaz: 0, roll: 0, pitch: 0, yaw: 0, arme: false };
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  if (k === 'tab') { e.preventDefault(); basculerPanneau(); return; }
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
  if (e.repeat) return;
  touches.add(k);
  if (k === ' ') clavier.arme = !clavier.arme;
  if (k === 'r') repartir();
  if (k === 'v') vueFPV = !vueFPV;
  if (k === 'h') { R.angle = !R.angle; sauver(); }
  if (k === 'm') { const i = MONDES.findIndex((m) => m.id === monde?.id); changerMonde(MONDES[(i + 1) % MONDES.length].id); }
});
addEventListener('keyup', (e) => touches.delete(e.key.toLowerCase()));
addEventListener('blur', () => touches.clear());

function versCible(v, cible, dt, monte = 3.5, retour = 7) {
  const vit = cible === 0 ? retour : monte;
  const d = cible - v;
  return v + Math.sign(d) * Math.min(Math.abs(d), vit * dt);
}
function lireClavier(dt) {
  const t = (a, b) => (touches.has(a) || (b && touches.has(b)) ? 1 : 0);
  if (t('z', 'w')) clavier.gaz = Math.min(1, clavier.gaz + 0.55 * dt);
  if (t('s')) clavier.gaz = Math.max(0, clavier.gaz - 0.75 * dt);
  clavier.yaw = versCible(clavier.yaw, t('d') - t('q', 'a'), dt);
  clavier.pitch = versCible(clavier.pitch, t('arrowup') - t('arrowdown'), dt);
  clavier.roll = versCible(clavier.roll, t('arrowright') - t('arrowleft'), dt);
}

// Manette / radio : correspondance { gaz:{src,i,inv,min,max}, yaw/pitch/roll:{…,centre}, arme:{…,seuil,sens,maintien} }
// Radio en joystick USB (EdgeTX, BetaFPV LiteRadio, DJI FPV RC) : ordre AETR habituel → roulis 0, tangage 1, gaz 2, lacet 3, inter 4.
const PRESET_RADIO = { gaz: { src: 'axe', i: 2, inv: false }, yaw: { src: 'axe', i: 3, inv: false }, pitch: { src: 'axe', i: 1, inv: false }, roll: { src: 'axe', i: 0, inv: false }, arme: { src: 'axe', i: 4, inv: false } };
const PRESET_XBOX = { gaz: { src: 'bouton', i: 7, inv: false }, yaw: { src: 'axe', i: 0, inv: false }, pitch: { src: 'axe', i: 3, inv: true }, roll: { src: 'axe', i: 2, inv: false }, arme: { src: 'bouton', i: 0, inv: false } };
let padIndex = null, boutonArmePrec = false, armeBascule = false;
const padActuel = () => (padIndex !== null ? navigator.getGamepads()[padIndex] : null);
const estRadio = (gp) => gp.mapping !== 'standard' || /dji|fpv|edgetx|opentx|betafpv|radiomaster|jumper|frsky|tbs/i.test(gp.id);
function brancherPad(gp) {
  padIndex = gp.index;
  if (!R.pad) { R.pad = structuredClone(gp.mapping === 'standard' ? PRESET_XBOX : PRESET_RADIO); sauver(); }
  construirePadUI();
  if (estRadio(gp) && !R.pad.calibree) message('🎮 Radio détectée<br><span class="gris" style="font-size:14px">lance la <b class="orange">calibration</b> dans ⚙️ Réglages (Tab)</span>', 5000);
}
addEventListener('gamepadconnected', (e) => brancherPad(e.gamepad));
addEventListener('gamepaddisconnected', () => { padIndex = null; construirePadUI(); });
function chercherPad() { // certaines radios ne déclenchent pas l'événement : on regarde à chaque image
  if (padIndex !== null && padActuel()) return;
  padIndex = null;
  for (const gp of navigator.getGamepads?.() ?? []) if (gp) { brancherPad(gp); return; }
}

const borne = (v, a, b) => Math.min(b, Math.max(a, v));
const brut = (gp, m) => (m.src === 'bouton' ? (gp.buttons[m.i]?.value ?? 0) * 2 - 1 : gp.axes[m.i] ?? 0);
function lireManche(gp, m) { // −1 … 1, recalé sur le centre et les butées mesurés
  if (!m) return 0;
  let v = brut(gp, m);
  if (m.min != null && m.max - m.min > 0.2) {
    const c = m.centre ?? (m.min + m.max) / 2;
    v = v >= c ? (v - c) / Math.max(1e-3, m.max - c) : (v - c) / Math.max(1e-3, c - m.min);
  }
  v = borne(m.inv ? -v : v, -1, 1);
  return Math.abs(v) < 0.02 ? 0 : v;
}
function lireGaz(gp, m) { // 0 … 1
  if (!m) return 0;
  const v = brut(gp, m);
  let t = m.min != null && m.max - m.min > 0.2 ? (v - m.min) / (m.max - m.min) : (v + 1) / 2;
  if (m.inv) t = 1 - t;
  return borne(t, 0, 1);
}
function lirePad() {
  const gp = padActuel();
  if (!gp || !R.pad) return null;
  const out = { gaz: lireGaz(gp, R.pad.gaz), yaw: lireManche(gp, R.pad.yaw), pitch: lireManche(gp, R.pad.pitch), roll: lireManche(gp, R.pad.roll) };
  const a = R.pad.arme;
  if (a.src === 'bouton' && !a.maintien) { // un bouton de manette = bascule
    const b = !!gp.buttons[a.i]?.pressed;
    if (b && !boutonArmePrec) armeBascule = !armeBascule;
    boutonArmePrec = b;
    out.arme = armeBascule;
  } else if (a.src === 'bouton') out.arme = !!gp.buttons[a.i]?.pressed;
  else if (a.seuil != null) out.arme = (brut(gp, a) - a.seuil) * (a.sens || 1) > 0; // interrupteur de radio calibré
  else out.arme = (a.inv ? -brut(gp, a) : brut(gp, a)) > 0.3;
  return out;
}

// ---------- assistant de calibration de la radio ----------
const ETAPES = [
  { cle: null, txt: 'Lâche les manches au <b>centre</b>, <b>gaz en bas</b>, interrupteur d’armement sur <b>désarmé</b>.' },
  { cle: 'gaz', txt: '⬆️ Monte les <b>gaz à fond</b> et garde-les<br><span class="petit">manche gauche tout en haut</span>' },
  { cle: 'yaw', txt: '↪️ <b>Lacet à droite</b> et garde-le<br><span class="petit">manche gauche à droite</span>' },
  { cle: 'pitch', txt: '⬆️ <b>Tangage en avant</b> et garde-le<br><span class="petit">manche droit tout en haut</span>' },
  { cle: 'roll', txt: '➡️ <b>Roulis à droite</b> et garde-le<br><span class="petit">manche droit à droite</span>' },
  { cle: 'arme', txt: '🔑 Bascule l’<b>interrupteur d’armement</b> sur armé<br><span class="petit">ou appuie sur le bouton choisi</span>' },
  { cle: 'cercles', txt: '🔄 Fais de <b>grands cercles</b> avec les 2 manches<br><span class="petit">jusqu’aux butées, 5 secondes</span>' },
];
let calib = null;
function lancerCalib() {
  const gp = padActuel();
  if (!gp) { message('🎮 Branche d’abord la radio<br><span class="gris" style="font-size:14px">puis bouge un manche</span>'); return; }
  calib = { etape: 0, pris: new Set(), pad: {}, ext: gp.axes.map((v) => [v, v]), cand: null, verif: null, t: 0 };
  afficherCalib();
}
function afficherCalib() {
  const box = $('calib');
  box.hidden = !calib;
  $('calibLancer').hidden = !!calib;
  if (!calib) return;
  const et = ETAPES[calib.etape];
  $('calibEtape').textContent = `Étape ${calib.etape + 1} / ${ETAPES.length}`;
  $('calibTxt').innerHTML = et.txt;
  $('calibOk').hidden = et.cle !== null;
  $('calibPasser').hidden = et.cle === null;
  $('calibPoints').innerHTML = ETAPES.map((_, i) => `<i class="${i < calib.etape ? 'fait' : i === calib.etape ? 'ici' : ''}"></i>`).join('');
  progression(0);
}
const progression = (x) => { $('calibBar').style.width = `${borne(x, 0, 1) * 100}%`; };
function etapeSuivante() { calib.etape++; calib.cand = null; calib.verif = null; calib.t = 0; if (calib.etape >= ETAPES.length) finirCalib(); else afficherCalib(); }
function majCalib(dt) {
  const gp = padActuel();
  if (!calib || !gp) return;
  gp.axes.forEach((v, i) => { const e = calib.ext[i]; if (e) { e[0] = Math.min(e[0], v); e[1] = Math.max(e[1], v); } });
  const et = ETAPES[calib.etape];
  if (!et.cle) return;
  if (et.cle === 'cercles') { calib.t += dt; progression(calib.t / 5); if (calib.t >= 5) finirCalib(); return; }
  if (calib.verif) { // interrupteur (reste en place) ou bouton (revient) ?
    calib.verif.t += dt; progression(0.5 + calib.verif.t / 1.6);
    if (calib.verif.t >= 0.8) { calib.verif.m.maintien = !!gp.buttons[calib.verif.m.i]?.pressed; calib.pad.arme = calib.verif.m; etapeSuivante(); }
    return;
  }
  // l'axe (ou le bouton) qui a le plus bougé depuis le repos
  let best = null;
  const essayer = (src, i, d) => { if (!calib.pris.has(`${src}:${i}`) && (!best || Math.abs(d) > Math.abs(best.d))) best = { src, i, d }; };
  gp.axes.forEach((v, i) => essayer('axe', i, v - calib.repos.axes[i]));
  gp.buttons.forEach((b, i) => essayer('bouton', i, (b.value - calib.repos.boutons[i]) * 2));
  if (!best || Math.abs(best.d) < 0.5) { calib.cand = null; progression(0); return; }
  if (!calib.cand || calib.cand.src !== best.src || calib.cand.i !== best.i) calib.cand = { ...best, t: 0 };
  calib.cand.t += dt; calib.cand.d = best.d;
  const tenir = et.cle === 'arme' ? 0.15 : 0.5;
  progression((calib.cand.t / tenir) * (et.cle === 'arme' ? 0.5 : 1));
  if (calib.cand.t < tenir) return;
  const c = calib.cand;
  calib.pris.add(`${c.src}:${c.i}`);
  if (et.cle === 'arme') {
    if (c.src === 'axe') { calib.pad.arme = { src: 'axe', i: c.i, inv: false, seuil: calib.repos.axes[c.i] + c.d / 2, sens: Math.sign(c.d) }; etapeSuivante(); }
    else calib.verif = { m: { src: 'bouton', i: c.i, inv: false }, t: 0 };
    return;
  }
  calib.pad[et.cle] = { src: c.src, i: c.i, inv: c.d < 0 };
  etapeSuivante();
}
function finirCalib() {
  const gp = padActuel();
  const pad = { ...structuredClone(R.pad ?? PRESET_RADIO), ...calib.pad };
  for (const cle of ['gaz', 'yaw', 'pitch', 'roll']) {
    const m = pad[cle];
    delete m.min; delete m.max; delete m.centre;
    if (m.src !== 'axe' || !calib.ext[m.i]) continue;
    const [lo, hi] = calib.ext[m.i];
    if (hi - lo < 0.4) continue; // pas assez bougé : on garde −1 … 1
    m.min = lo; m.max = hi;
    if (cle !== 'gaz' && calib.repos) m.centre = calib.repos.axes[m.i];
  }
  pad.calibree = true;
  R.pad = pad; R.padNom = gp?.id ?? ''; sauver();
  calib = null; afficherCalib(); construirePadUI();
  message('✅ Radio calibrée<br><span class="gris" style="font-size:14px">baisse les gaz, puis arme</span>', 2500);
}
$('calibLancer').onclick = lancerCalib;
$('calibOk').onclick = () => { const gp = padActuel(); if (!gp) return; calib.repos = { axes: [...gp.axes], boutons: gp.buttons.map((b) => b.value) }; etapeSuivante(); };
$('calibPasser').onclick = () => (ETAPES[calib.etape].cle === 'cercles' ? finirCalib() : etapeSuivante());
$('calibAnnuler').onclick = () => { calib = null; afficherCalib(); };

// ---------- physique ----------
const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler();
const tmpA = new THREE.Vector3(), tmpF = new THREE.Vector3(), tmpQ2 = new THREE.Quaternion();
// Drone de référence : 5 pouces freestyle, 650 g batterie comprise, hélices 5″ (rayon 6,35 cm).
// Traînée ½·ρ·Cd·S (kg/m) dans le repère du drone : de dessus ≫ de profil. RDRAG = traînée des hélices
// (« rotor drag ») : freine le glissement dans le plan des hélices, proportionnelle au régime.
const TRAINEE = { x: 0.008, y: 0.022, z: 0.0065 }, RDRAG = 0.09, DISQUE = 4 * Math.PI * 0.0635 ** 2;
// vent : direction fixe par vol + rafales (bruit lissé, ~0,3 Hz)
const vent = { v: new THREE.Vector3(), cap: Math.random() * Math.PI * 2, g: new THREE.Vector3(), rafale: 0 };
function majVent(dt) {
  const base = R.vent ?? 0;
  const k = 1 - Math.exp(-dt / 2.5), s = Math.sqrt(dt) * 1.6;
  vent.g.x += -vent.g.x * k + (Math.random() - 0.5) * s;
  vent.g.y += -vent.g.y * k + (Math.random() - 0.5) * s * 0.4;
  vent.g.z += -vent.g.z * k + (Math.random() - 0.5) * s;
  const r = base * 0.45; // rafales ≈ ±45 % du vent moyen
  vent.v.set(Math.cos(vent.cap) * base + vent.g.x * r, vent.g.y * r, Math.sin(vent.cap) * base + vent.g.z * r);
  vent.rafale = base ? vent.g.length() * r : 0;
}
// bruit des secousses : deux bandes (oscillation lente 6–10 Hz + frisson 20–30 Hz), valeurs ≈ −1…1
const bruit = { x: 0, y: 0, z: 0, t: 0, l: [0, 0, 0, 0], h: [0, 0, 0, 0] };
function majBruit(dt) {
  const kl = 1 - Math.exp(-dt * 2 * Math.PI * 8), kh = 1 - Math.exp(-dt * 2 * Math.PI * 25);
  for (let i = 0; i < 4; i++) {
    bruit.l[i] += ((Math.random() * 2 - 1) * 3.2 - bruit.l[i]) * kl;
    bruit.h[i] += ((Math.random() * 2 - 1) * 2.2 - bruit.h[i]) * kh;
  }
  bruit.x = bruit.l[0] + 0.5 * bruit.h[0]; bruit.y = bruit.l[1] + 0.5 * bruit.h[1]; bruit.z = bruit.l[2] + 0.5 * bruit.h[2];
  bruit.t = 0.5 + 0.5 * Math.max(-1, Math.min(1, bruit.l[3]));
}
function message(txt, ms = 2200) {
  const m = $('message');
  m.innerHTML = txt; m.style.display = txt ? 'block' : 'none';
  clearTimeout(message.t);
  if (txt && ms) message.t = setTimeout(() => (m.style.display = 'none'), ms);
}
function crash(raison) {
  if (etat.crash) return;
  etat.arme = false; etat.crash = 1.6;
  etat.w.multiplyScalar(0.3);
  message(`💥 CRASH — ${raison}<br><span class="gris" style="font-size:14px">retour au départ…</span>`, 1600);
}

function gererArmement(inter) {
  if (etat.attendreOff) { if (!inter) etat.attendreOff = false; else return; }
  if (inter && !etat.armeDemande) {
    etat.armeDemande = true;
    if (etat.crash) return;
    if (entrees.gaz > 0.05) { message('⚠️ Armement refusé : <span class="orange">gaz pas en bas</span><br><span class="gris" style="font-size:14px">comme Betaflight — baisse les gaz puis réessaie</span>'); etat.attendreOff = true; return; }
    tmpV.copy(HAUT).applyQuaternion(etat.q);
    if (tmpV.y < Math.cos(R.smallAngle * DEG)) { message(`⚠️ Armement refusé : drone trop penché (small_angle ${R.smallAngle}°)`); etat.attendreOff = true; return; }
    etat.arme = true; message('');
  }
  if (!inter && etat.armeDemande) { etat.armeDemande = false; etat.arme = false; }
}

function pas(dt) {
  const q = etat.q;
  // 1) vitesses de rotation voulues (°/s → rad/s) selon les rates Betaflight
  const wc = new THREE.Vector3(
    -rate(R.rates.type, entrees.pitch, R.rates.pitch) * DEG,
    -rate(R.rates.type, entrees.yaw, R.rates.yaw) * DEG,
    -rate(R.rates.type, entrees.roll, R.rates.roll) * DEG,
  );
  if (R.angle) { // assistance : le manche donne un angle, pas une vitesse
    tmpE.setFromQuaternion(q, 'YXZ');
    const qd = new THREE.Quaternion().setFromEuler(new THREE.Euler(-entrees.pitch * R.angleLimite * DEG, tmpE.y, -entrees.roll * R.angleLimite * DEG, 'YXZ'));
    const qe = q.clone().invert().multiply(qd);
    if (qe.w < 0) { qe.x *= -1; qe.y *= -1; qe.z *= -1; qe.w *= -1; }
    wc.x = qe.x * 2 * 9; wc.z = qe.z * 2 * 9;
  }
  if (etat.arme) etat.w.lerp(wc, 1 - Math.exp(-dt / 0.025)); // 2) le PID suit la consigne (petit retard)
  else etat.w.multiplyScalar(Math.exp(-dt * 1.5));
  const ang = etat.w.length() * dt;
  if (ang > 0) { tmpQ.setFromAxisAngle(tmpV.copy(etat.w).normalize(), ang); q.multiply(tmpQ).normalize(); }

  // 3) moteurs : la consigne de gaz donne un régime (rpm), qui met ~30 ms à monter et ~60 ms à redescendre.
  //    Poussée ∝ régime² → gaz de vol stationnaire ≈ 1/√TWR (≈ 35 % à 7:1, comme un vrai 5 pouces).
  const cible = etat.arme ? 0.06 + 0.94 * profil.gazMoteur(entrees.gaz) : 0; // courbe thr_mid / thr_expo du drone // 6 % = ralenti en airmode
  etat.rpm += (cible - etat.rpm) * (1 - Math.exp(-dt / (cible > etat.rpm ? 0.03 : 0.06)));
  const tmax = R.twr * MASSE * G;

  // 4) l'air : vent + rafales, puis vitesse du drone PAR RAPPORT À L'AIR, dans le repère du drone
  majVent(dt);
  const v = etat.vel;
  const air = tmpA.copy(v).sub(vent.v); // vitesse dans l'air
  const qi = tmpQ2.copy(q).invert();
  const ab = air.applyQuaternion(qi); // x = côté, y = axe des hélices, z = avant(−)
  // poussée : baisse quand l'air arrive vite par-dessous les hélices (montée rapide), monte un peu en descente
  const vitHelice = 8 + 52 * etat.rpm; // « vitesse de pas » de l'hélice 5″ (m/s)
  let facteur = THREE.MathUtils.clamp(1 - ab.y / vitHelice, 0.55, 1.25);
  // propwash : le drone recule dans son propre souffle (vitesse le long de −axe des hélices)
  const T0 = tmax * etat.rpm * etat.rpm;
  const vi = Math.sqrt(Math.max(T0, 0.3) / (2 * 1.2 * DISQUE)); // vitesse du souffle sous les hélices
  const x = -ab.y / vi; // 0 = normal · ~1 = en plein dans son souffle
  const pw = x > 0.15 ? Math.min(1, Math.exp(-((x - 1) ** 2) / 0.5) * 1.15) * Math.min(1, etat.rpm / 0.35) : 0;
  etat.propwash += (pw - etat.propwash) * (1 - Math.exp(-dt / 0.05));
  facteur *= 1 - 0.35 * etat.propwash * (0.6 + 0.4 * bruit.t); // tourbillons : la poussée « pompe » et chute
  const poussee = T0 * facteur;
  // traînée : forte de dessus (plateau + 4 disques d'hélice), faible de profil → le drone « carve » dans les virages
  const fb = tmpF.set(
    -(TRAINEE.x * Math.abs(ab.x) + RDRAG * etat.rpm) * ab.x,
    poussee - TRAINEE.y * Math.abs(ab.y) * ab.y,
    -(TRAINEE.z * Math.abs(ab.z) + RDRAG * etat.rpm) * ab.z,
  );
  const acc = fb.applyQuaternion(q).divideScalar(MASSE);
  acc.y -= G;
  v.addScaledVector(acc, dt);
  etat.pos.addScaledVector(v, dt);

  // 5) secousses : propwash (oscillations 8–25 Hz) + air agité par le vent + vibration des moteurs
  //    On secoue l'ANGLE autour de sa valeur (écart borné, ±2–4° en plein propwash) : ça tremble sans dériver,
  //    plus une petite dérive (le propwash « pousse » un peu le drone, comme en vrai).
  const px = bruit.x, py = bruit.y, pz = bruit.z;
  majBruit(dt);
  if (etat.arme) {
    const A = 0.065 * etat.propwash + 0.004 * vent.rafale + 0.0025 * etat.rpm; // rad
    const D = 0.9 * etat.propwash * dt; // dérive (rad/s → rad)
    tmpV.set((bruit.x - px) * A + bruit.x * D, ((bruit.y - py) * A + bruit.y * D) * 0.4, (bruit.z - pz) * A + bruit.z * D);
    const a = tmpV.length();
    if (a > 1e-7) { tmpQ.setFromAxisAngle(tmpV.normalize(), a); q.multiply(tmpQ).normalize(); }
  }

  // 4) collisions : sol / relief / eau, puis ce que le monde contient
  const p = etat.pos, hs = monde.sol(p.x, p.z);
  if (p.y < hs + RAYON) {
    if (monde.eau(p.x, p.z)) crash('plouf, dans l’eau 🌊');
    const choc = -v.y, vit = v.length();
    if (choc > 6 || (vit > 9 && etat.arme)) { // « falaise » seulement si le sol penche à plus de 35°
      const pente = Math.hypot(monde.sol(p.x + 1, p.z) - monde.sol(p.x - 1, p.z), monde.sol(p.x, p.z + 1) - monde.sol(p.x, p.z - 1)) / 2;
      crash(pente > 0.7 ? 'la falaise' : 'choc au sol');
    }
    p.y = hs + RAYON;
    if (v.y < 0) v.y = 0;
    v.x *= 0.92; v.z *= 0.92;
    if (!etat.arme) { etat.w.multiplyScalar(0.8); q.slerp(tmpQ.setFromEuler(tmpE.set(0, new THREE.Euler().setFromQuaternion(q, 'YXZ').y, 0, 'YXZ')), 0.08); }
  }
  const raison = monde.collision(p);
  if (raison) crash(raison);
  for (const o of monde.obstacles) {
    if (o.type === 'arbre') {
      const dx = p.x - o.x, dz = p.z - o.z;
      if (Math.abs(dx) > o.r + 1 || Math.abs(dz) > o.r + 1) continue;
      const d = Math.hypot(dx, dz);
      if (d < 0.3 && p.y < o.h * 0.3) crash('un arbre');
      else if (p.y > o.h * 0.25 && p.y < o.h) { const rr = o.r * (1 - (p.y - o.h * 0.25) / (o.h * 0.75)); if (d < rr) crash('les branches'); }
    } else if (Math.abs(p.x - o.x) < o.w + RAYON && Math.abs(p.z - o.z) < o.d + RAYON && p.y < o.h + RAYON) crash('un bâtiment');
  }
  // portes : collision avec le cadre + passage
  for (let i = 0; i < NB; i++) {
    const pt = monde.portes[i];
    const l = pt.g.worldToLocal(tmpV.copy(p));
    const dx = Math.abs(l.x), dy = Math.abs(l.y - pt.hc);
    if (Math.abs(l.z) < T / 2 + RAYON) {
      const ext = S / 2 + T + RAYON * 0.6, int = S / 2 - RAYON * 0.6;
      if (dx < ext && dy < ext && (dx > int || dy > int)) crash('la porte');
      if (pt.base > 0.05 && l.y < pt.hc - S / 2 && Math.abs(dx - (S / 2 + T / 2)) < 0.08) crash('un poteau');
    }
    const cote = Math.sign(l.z);
    if (pt.avant && cote !== pt.avant && dx < S / 2 && dy < S / 2 && i === etat.porte && !etat.crash) porteFranchie();
    pt.avant = cote;
  }
}

function porteFranchie() {
  const t = performance.now() / 1000;
  if (etat.porte === 0) {
    if (etat.tourDebut !== null) {
      const temps = t - etat.tourDebut;
      etat.dernier = temps;
      if (!etat.meilleur || temps < etat.meilleur) { etat.meilleur = temps; message(`🏁 Nouveau record : ${fmt(temps)}`, 1800); }
    }
    etat.tourDebut = t;
  }
  etat.porte = (etat.porte + 1) % NB;
}
const fmt = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

// ---------- boucle ----------
const ORANGE = new THREE.Color(0xff5a1f), GRIS = new THREE.Color(0x777777), SOMBRE = new THREE.Color(0x333333);
const posCam = new THREE.Vector3();
let avant = performance.now(), enPause = true;
function boucle(maintenant) {
  requestAnimationFrame(boucle);
  const dtReel = Math.min(0.1, (maintenant - avant) / 1000); // jusqu'à 10 img/s le temps reste réel (sinon ralenti = gravité « molle »)
  avant = maintenant;
  let dt = enPause || !monde || chargement || calib ? 0 : dtReel;

  chercherPad();
  majCalib(dtReel);
  lireClavier(dt);
  const gp = lirePad();
  if (gp) { Object.assign(entrees, gp); entrees.armeInter = gp.arme; entrees.source = 'manette'; }
  else { Object.assign(entrees, { gaz: clavier.gaz, roll: clavier.roll, pitch: clavier.pitch, yaw: clavier.yaw }); entrees.armeInter = clavier.arme; entrees.source = 'clavier'; }

  if (dt > 0) {
    gererArmement(entrees.armeInter);
    const N = Math.ceil(dt / (1 / 400));
    for (let i = 0; i < N; i++) pas(dt / N);
    if (etat.arme) etat.chrono += dt;
    profil.maj(dt);
    if (etat.crash) { etat.crash -= dt; if (etat.crash <= 0) { repartir(); clavier.gaz = 0; } }
  }

  // drone + caméras
  drone.position.copy(etat.pos);
  drone.quaternion.copy(etat.q);
  drone.visible = !vueFPV;
  camFPV.rotation.set(R.tilt * DEG, 0, 0);
  if (camFPV.fov !== R.fov) { camFPV.fov = R.fov; camFPV.updateProjectionMatrix(); }
  if (!vueFPV) {
    tmpE.setFromQuaternion(etat.q, 'YXZ');
    const derriere = new THREE.Vector3(Math.sin(tmpE.y), 0, Math.cos(tmpE.y)).multiplyScalar(2.2);
    camSuivi.position.lerp(tmpV.copy(etat.pos).add(derriere).add(new THREE.Vector3(0, 0.8, 0)), 0.15);
    if (monde) camSuivi.position.y = Math.max(camSuivi.position.y, monde.sol(camSuivi.position.x, camSuivi.position.z) + 0.3);
    camSuivi.lookAt(etat.pos);
  }
  const cam = vueFPV ? camFPV : camSuivi;
  cam.getWorldPosition(posCam);
  if (monde) {
    monde.cielMesh.position.copy(posCam); // le ciel suit la caméra
    monde.maj?.(dtReel, maintenant / 1000, posCam);
    monde.portes.forEach((p, i) => p.mat.color.copy(i === etat.porte ? ORANGE : i === (etat.porte + 1) % NB ? GRIS : SOMBRE));
  }

  osd();
  profil.osd();
  renderer.render(scene, cam);
}

function osd() {
  const e = $('etat');
  e.textContent = etat.arme ? 'ARMÉ' : etat.crash ? 'CRASH' : 'DÉSARMÉ';
  e.classList.toggle('arme', etat.arme);
  $('mode').textContent = R.angle ? 'ANGLE' : 'ACRO';
  $('chrono').textContent = fmt(etat.chrono);
  if (NB) {
    $('porte').textContent = `Porte ${etat.porte + 1}/${NB}`;
    const enCours = etat.tourDebut !== null ? fmt(performance.now() / 1000 - etat.tourDebut) : '—';
    $('tour').textContent = `tour ${enCours}${etat.meilleur ? ` · record ${fmt(etat.meilleur)}` : ''}`;
  } else {
    $('porte').textContent = monde?.titre ?? '…';
    $('tour').textContent = `vol libre${monde?.credit ? ` · ${monde.credit}` : ''}`;
  }
  $('vitesse').textContent = Math.round(etat.vel.length() * 3.6);
  const sol = monde ? monde.sol(etat.pos.x, etat.pos.z) : 0;
  $('alt').textContent = Math.max(0, etat.pos.y - sol - RAYON).toFixed(1);
  $('manette').textContent = entrees.source === 'manette' ? (R.pad?.calibree ? 'radio ✓' : 'manette') : 'clavier';
  $('gazTxt').textContent = Math.round(entrees.gaz * 100);
  $('gazBar').style.height = `${entrees.gaz * 100}%`;
  // manches en mode 2 : gauche = gaz/lacet, droite = tangage/roulis
  $('mg').style.left = `${50 + entrees.yaw * 42}%`; $('mg').style.top = `${92 - entrees.gaz * 84}%`;
  $('md').style.left = `${50 + entrees.roll * 42}%`; $('md').style.top = `${50 - entrees.pitch * 42}%`;
  if (!$('panneau').classList.contains('ouvert')) return;
  majAxes();
}

function taille() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  for (const c of [camFPV, camSuivi]) { c.aspect = w / h; c.updateProjectionMatrix(); }
}
addEventListener('resize', taille);

// ---------- panneau de réglages ----------
function basculerPanneau() { $('panneau').classList.toggle('ouvert'); }
$('ouvrir').onclick = basculerPanneau;
$('fermer').onclick = basculerPanneau;
$('go').onclick = () => { $('aide').style.display = 'none'; enPause = false; canvas.focus(); };

const curseurs = [
  ['rc', () => R.rates.roll.rc * 10, (v) => { R.rates.roll.rc = R.rates.pitch.rc = v / 10; }, (v) => `${v}°/s`],
  ['sr', () => R.rates.roll.srate * 10, (v) => { R.rates.roll.srate = R.rates.pitch.srate = v / 10; }, (v) => `${v}°/s`],
  ['ex', () => R.rates.roll.expo / 100, (v) => { R.rates.roll.expo = R.rates.pitch.expo = Math.round(v * 100); }, (v) => Number(v).toFixed(2)],
  ['rcy', () => R.rates.yaw.rc * 10, (v) => { R.rates.yaw.rc = v / 10; }, (v) => `${v}°/s`],
  ['sry', () => R.rates.yaw.srate * 10, (v) => { R.rates.yaw.srate = v / 10; }, (v) => `${v}°/s`],
  ['exy', () => R.rates.yaw.expo / 100, (v) => { R.rates.yaw.expo = Math.round(v * 100); }, (v) => Number(v).toFixed(2)],
  ['tilt', () => R.tilt, (v) => { R.tilt = v; }, (v) => `${v}°`],
  ['fov', () => R.fov, (v) => { R.fov = v; }, (v) => `${v}°`],
  ['twr', () => R.twr, (v) => { R.twr = v; }, (v) => `${v}:1`],
  ['vent', () => R.vent, (v) => { R.vent = v; }, (v) => `${v} m/s`],
  ['gmid', () => R.gaz.mid, (v) => { R.gaz.mid = v; }, (v) => (v / 100).toFixed(2)],
  ['gexpo', () => R.gaz.expo, (v) => { R.gaz.expo = v; }, (v) => (v / 100).toFixed(2)],
  ['alim', () => R.angleLimite, (v) => { R.angleLimite = v; }, (v) => `${v}°`],
];
function majCurseurs() {
  for (const [id, get, , aff] of curseurs) { $(id).value = get(); $(id + 'V').textContent = aff(get()); }
  dessinerCourbe();
}
for (const [id, , set, aff] of curseurs) {
  $(id).addEventListener('input', (e) => {
    const v = Number(e.target.value);
    if (R.rates.type !== 'ACTUAL' && ['rc', 'sr', 'ex', 'rcy', 'sry', 'exy'].includes(id)) { R.rates.type = 'ACTUAL'; }
    set(v); $(id + 'V').textContent = aff(v); dessinerCourbe(); sauver(); profil?.majEssai();
  });
}
function dessinerCourbe() {
  const c = $('courbe'), g = c.getContext('2d'), W = c.width, H = c.height, P = 36;
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const max = Math.max(200, ...['roll', 'yaw'].map((a) => rate(R.rates.type, 1, R.rates[a])), ...(profil?.ratesBase() ? ['roll', 'yaw'].map((a) => rate(profil.ratesBase().type, 1, profil.ratesBase()[a])) : []));
  const haut = Math.ceil(max / 200) * 200;
  g.strokeStyle = '#2a2a2a'; g.fillStyle = '#8c8c8c'; g.font = '20px Inter Tight, sans-serif'; g.lineWidth = 1;
  for (let v = 0; v <= haut; v += 200) { const y = H - P - (v / haut) * (H - 2 * P); g.beginPath(); g.moveTo(P, y); g.lineTo(W - 10, y); g.stroke(); g.fillText(v, 2, y + 6); }
  const base = profil?.ratesBase();
  if (base) { // réglages du vrai drone (« avant ») en pointillés
    g.setLineDash([10, 8]); g.lineWidth = 2;
    for (const [ax, coul] of [['yaw', '#ffffff88'], ['roll', '#ff5a1f88']]) {
      g.strokeStyle = coul; g.beginPath();
      for (let i = 0; i <= 100; i++) { const x = P + (i / 100) * (W - P - 10), y = H - P - (rate(base.type, i / 100, base[ax]) / haut) * (H - 2 * P); i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    }
    g.setLineDash([]);
  }
  for (const [ax, coul] of [['yaw', '#fff'], ['roll', '#ff5a1f']]) {
    g.strokeStyle = coul; g.lineWidth = 4; g.beginPath();
    for (let i = 0; i <= 100; i++) { const x = P + (i / 100) * (W - P - 10), y = H - P - (rate(R.rates.type, i / 100, R.rates[ax]) / haut) * (H - 2 * P); i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  }
  const x = P + Math.abs(entrees.roll) * (W - P - 10); // position actuelle du manche de roulis
  g.strokeStyle = '#ff5a1f55'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, P); g.lineTo(x, H - P); g.stroke();
  g.fillStyle = '#8c8c8c'; g.fillText('manche →', W - 110, H - 8); g.fillText('°/s', 2, 22);
}
$('chargerDiff').onclick = () => {
  const r = profil.chargerTexte($('diff').value).rates; // rates + gaz + angle + OSD du diff collé
  $('diffInfo').innerHTML = `✅ Rates chargées (${r.type}) : max roulis <b>${Math.round(rate(r.type, 1, r.roll))}°/s</b>, lacet <b>${Math.round(rate(r.type, 1, r.yaw))}°/s</b>`;
};
$('ratesDefaut').onclick = () => { R.rates = structuredClone(DEFAUT.rates); sauver(); majCurseurs(); profil.majEssai(); $('diffInfo').textContent = 'Rates par défaut de Betaflight 4.4.'; };

// manette : correspondance des axes
const FONCTIONS = [['gaz', 'Gaz'], ['yaw', 'Lacet'], ['pitch', 'Tangage'], ['roll', 'Roulis'], ['arme', 'Armer']];
function construirePadUI() {
  const gp = padActuel();
  $('padNom').innerHTML = gp ? `🎮 ${gp.id.slice(0, 60)}${R.pad?.calibree ? ' · <b class="orange">calibrée</b>' : ''}` : 'Aucune radio. Branche-la en USB, puis <b>bouge un manche</b>.';
  const box = $('padMap'); box.innerHTML = '';
  $('padAxes').innerHTML = '';
  if (!gp || !R.pad) return;
  for (const [cle, nom] of FONCTIONS) {
    const m = R.pad[cle];
    const ligne = document.createElement('div'); ligne.className = 'map';
    const opts = [...gp.axes.map((_, i) => `<option value="axe:${i}">axe ${i}</option>`), ...gp.buttons.map((_, i) => `<option value="bouton:${i}">bouton ${i}</option>`)].join('');
    ligne.innerHTML = `<span>${nom}</span><select>${opts}</select><div class="barre"><i></i></div><label title="inverser"><input type="checkbox"> inv</label>`;
    const sel = ligne.querySelector('select'), inv = ligne.querySelector('input');
    sel.value = `${m.src}:${m.i}`; inv.checked = !!m.inv;
    sel.onchange = () => { const [s, i] = sel.value.split(':'); R.pad[cle] = { src: s, i: Number(i), inv: m.inv }; sauver(); construirePadUI(); };
    inv.onchange = () => { m.inv = inv.checked; sauver(); };
    ligne.dataset.cle = cle;
    box.appendChild(ligne);
  }
  $('padAxes').innerHTML = gp.axes.map((_, i) => `<div class="map"><span>axe ${i}</span><div class="barre" style="grid-column:span 3"><i id="ax${i}"></i></div></div>`).join('');
}
function majAxes() {
  const gp = padActuel();
  if (!gp || !R.pad) return;
  gp.axes.forEach((v, i) => { const el = $('ax' + i); if (el) el.style.width = `${(v + 1) * 50}%`; });
  for (const ligne of $('padMap').children) {
    const cle = ligne.dataset.cle, m = R.pad[cle];
    const v = cle === 'gaz' ? lireGaz(gp, m) * 2 - 1 : cle === 'arme' ? (entrees.armeInter ? 1 : -1) : lireManche(gp, m);
    ligne.querySelector('.barre i').style.width = `${(v + 1) * 50}%`;
  }
  dessinerCourbe();
}
$('padRadio').onclick = () => { R.pad = structuredClone(PRESET_RADIO); sauver(); construirePadUI(); };
$('padXbox').onclick = () => { R.pad = structuredClone(PRESET_XBOX); sauver(); construirePadUI(); };

// ---------- départ ----------
let profil = null;
profil = brancherProfil({ R, sauver, etat, entrees, majCurseurs, $ });
taille();
majCurseurs();
majMondesUI();
afficherCalib();
construirePadUI();
requestAnimationFrame(boucle);
changerMonde(R.monde);
window.issuru = window.tron = { etat, entrees, R, repartir, boucle, changerMonde, pas, vent, profil, get monde() { return monde; } }; // débogage
