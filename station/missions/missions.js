// Station Issuru — planificateur de missions (prototype).
// Tout est en mètres autour du point de décollage (0,0). La seule latitude/longitude manipulée
// est celle que Luca tape au moment de fabriquer le fichier du drone : jamais affichée, jamais gardée.
import {
  CAMERAS, FIRMWARES, REGLAGES_DEFAUT, EXPORTS, genererGrille, estimer, verifier, surface,
  missionJSON, lireMissionJSON, erreursZone, dureeTexte,
} from '/outils/lib/mission.mjs';

const $ = id => document.getElementById(id);
const toile = $('toile'), ctx = toile.getContext('2d');
const CLE = 'issuru-mission-v1'; // mémoire du navigateur : zone en mètres + réglages (aucune position)

// ─── État ───────────────────────────────────────────────────────────────────
let etat = { zone: [], fermee: false, reglages: { ...REGLAGES_DEFAUT }, nom: 'mission', site: null };
let vue = { cx: 60, cy: 40, k: 3 };      // centre (m) et échelle (px par m)
let mode = 'dessiner', plan = null, est = null, glisse = null;

try {
  const s = JSON.parse(localStorage.getItem(CLE) || 'null');
  if (s && Array.isArray(s.zone)) etat = { ...etat, ...s, reglages: { ...REGLAGES_DEFAUT, ...s.reglages } };
} catch { /* mémoire abîmée : on repart de zéro */ }
const garder = () => localStorage.setItem(CLE, JSON.stringify(etat));

// ─── Réglages ↔ curseurs ───────────────────────────────────────────────────
const CURSEURS = {
  hauteur:   { cle: 'hauteur', lire: v => +v, ecrire: v => v, texte: v => `${v} m` },
  avant:     { cle: 'recouvrementAvant', lire: v => v / 100, ecrire: v => Math.round(v * 100), texte: v => `${Math.round(v * 100)} %` },
  cote:      { cle: 'recouvrementLateral', lire: v => v / 100, ecrire: v => Math.round(v * 100), texte: v => `${Math.round(v * 100)} %` },
  angle:     { cle: 'angle', lire: v => (+v < 0 ? null : +v), ecrire: v => (v == null ? -5 : v), texte: v => (v == null ? 'auto' : `${v}°`) },
  vitesse:   { cle: 'vitesse', lire: v => +v, ecrire: v => v, texte: v => `${v} m/s` },
  autonomie: { cle: 'autonomie', lire: v => +v, ecrire: v => v, texte: v => `${v} min` },
  reserve:   { cle: 'reserve', lire: v => v / 100, ecrire: v => Math.round(v * 100), texte: v => `${Math.round(v * 100)} %` },
};
for (const [id, c] of Object.entries(CURSEURS)) {
  const el = $(id);
  el.value = c.ecrire(etat.reglages[c.cle]);
  el.addEventListener('input', () => { etat.reglages[c.cle] = c.lire(el.value); calculer(); });
}
for (const [id, liste] of [['camera', CAMERAS], ['firmware', FIRMWARES]]) {
  const el = $(id);
  el.innerHTML = Object.entries(liste).map(([k, v]) => `<option value="${k}">${v.nom}</option>`).join('');
  el.value = etat.reglages[id];
  el.addEventListener('change', () => { etat.reglages[id] = el.value; calculer(); });
}
$('croisee').checked = !!etat.reglages.croisee;
$('croisee').addEventListener('change', e => { etat.reglages.croisee = e.target.checked; calculer(); });

// ─── Calcul ─────────────────────────────────────────────────────────────────
function calculer() {
  for (const [id, c] of Object.entries(CURSEURS)) $(`v-${id}`).textContent = c.texte(etat.reglages[c.cle]);
  plan = est = null;
  if (etat.fermee && !erreursZone(etat.zone).length) {
    try { plan = genererGrille(etat.zone, etat.reglages); est = estimer(plan); }
    catch (e) { afficherAlertes({ bloquant: [e.message], attention: [] }); }
  }
  afficherChiffres();
  dessiner();
  garder();
}

const fr = (v, n = 0) => v.toLocaleString('fr-FR', { maximumFractionDigits: n });
const metres2 = m2 => (m2 >= 10000 ? `${(m2 / 10000).toFixed(2)} ha` : `${fr(m2)} m²`);
function afficherChiffres() {
  const zoneOk = etat.zone.length >= 3;
  $('c-surface').textContent = zoneOk ? metres2(surface(etat.zone)) : '–';
  const ids = ['c-gsd', 'c-duree', 'c-photos', 'c-points', 'c-distance', 'c-lignes'];
  if (!plan) {
    ids.forEach(i => ($(i).textContent = '–'));
    $('c-intervalle').textContent = '';
    $('c-batterie').style.setProperty('--v', 0);
    $('c-batterie').innerHTML = '<b>–<small>batterie</small></b>';
    $('j-points').style.setProperty('--v', 0); $('j-distance').style.setProperty('--v', 0);
    if (!etat.fermee) afficherAlertes({ bloquant: [], attention: [] });
    $('b-json').disabled = $('b-drone').disabled = true;
    return;
  }
  const r = plan.reglages, fw = FIRMWARES[r.firmware], cam = CAMERAS[r.camera];
  $('c-gsd').textContent = `${fr(plan.emprise.gsdCm, 1)} cm/px`;
  $('c-duree').textContent = dureeTexte(est.duree);
  $('c-photos').textContent = est.photos;
  $('c-intervalle').textContent = cam.video ? `1 image toutes les ${fr(est.intervallePhotos, 1)} s de vidéo` : `1 photo tous les ${fr(plan.pasPhotos, 1)} m`;
  const charge = Math.round(est.chargeBatterie * 100);
  const anneau = $('c-batterie');
  anneau.style.setProperty('--v', charge);
  anneau.classList.toggle('orange', est.chargeBatterie > 1 - r.reserve);
  anneau.innerHTML = `<b>${charge}%<small>${est.batteries} batterie${est.batteries > 1 ? 's' : ''}</small></b>`;
  $('c-points').textContent = `${est.nbPoints} / ${fw.pointsMax}`;
  const jp = $('j-points'); jp.style.setProperty('--v', Math.min(100, (100 * est.nbPoints) / fw.pointsMax)); jp.classList.toggle('orange', est.nbPoints > fw.pointsMax);
  $('c-distance').textContent = `${Math.round(est.distanceMaxPilote)} / ${r.distanceMax} m`;
  const jd = $('j-distance'); jd.style.setProperty('--v', Math.min(100, (100 * est.distanceMaxPilote) / r.distanceMax)); jd.classList.toggle('orange', est.distanceMaxPilote > r.distanceMax);
  $('c-lignes').textContent = `${est.nbLignes} lignes · ${Math.round(est.distance)} m · écart ${plan.ecart.toFixed(0)} m`;
  const v = verifier(plan, est);
  afficherAlertes(v);
  $('b-json').disabled = false;
  $('b-drone').disabled = v.bloquant.length > 0;
}

function afficherAlertes({ bloquant, attention }) {
  const el = $('alertes');
  el.innerHTML = [
    ...bloquant.map(t => `<div class="a-bandeau"><i data-i="alerte"></i> ${t}</div>`),
    ...attention.map(t => `<div class="a-bandeau info"><i data-i="ampoule"></i> ${t}</div>`),
  ].join('');
  window.Icones?.poser(el);
}

// ─── Plan : mètres ↔ pixels ────────────────────────────────────────────────
const versEcran = ([x, y]) => [toile.width / 2 + (x - vue.cx) * vue.k, toile.height / 2 - (y - vue.cy) * vue.k];
const versMetres = (sx, sy) => [vue.cx + (sx - toile.width / 2) / vue.k, vue.cy - (sy - toile.height / 2) / vue.k];
const couleur = n => getComputedStyle(document.body).getPropertyValue(n).trim();

function dessiner() {
  const dpr = window.devicePixelRatio || 1;
  const w = toile.clientWidth, h = toile.clientHeight;
  if (toile.width !== w * dpr || toile.height !== h * dpr) { toile.width = w * dpr; toile.height = h * dpr; }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, toile.width, toile.height);
  const C = { ligne: couleur('--ligne'), gris2: couleur('--gris2'), gris: couleur('--gris'), blanc: couleur('--blanc'), orange: couleur('--orange') };
  const px = dpr;

  // Quadrillage (pas lisible : 5, 10, 20, 50, 100… m)
  const pas = [5, 10, 20, 50, 100, 200, 500, 1000].find(p => p * vue.k >= 40 * px) || 2000;
  const [x0, y1] = versMetres(0, 0), [x1, y0] = versMetres(toile.width, toile.height);
  ctx.lineWidth = px; ctx.strokeStyle = C.ligne; ctx.beginPath();
  for (let x = Math.floor(x0 / pas) * pas; x <= x1; x += pas) { const [sx] = versEcran([x, 0]); ctx.moveTo(sx, 0); ctx.lineTo(sx, toile.height); }
  for (let y = Math.floor(y0 / pas) * pas; y <= y1; y += pas) { const [, sy] = versEcran([0, y]); ctx.moveTo(0, sy); ctx.lineTo(toile.width, sy); }
  ctx.stroke();

  // Bandes couvertes par la caméra (une par ligne de vol)
  if (plan) {
    ctx.lineCap = 'butt';
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = plan.emprise.largeur * vue.k;
    for (const p of plan.passes) for (const [a, b] of p.lignes) {
      ctx.beginPath(); ctx.moveTo(...versEcran(a)); ctx.lineTo(...versEcran(b)); ctx.stroke();
    }
  }

  // Zone
  if (etat.zone.length) {
    ctx.beginPath();
    etat.zone.forEach((p, i) => (i ? ctx.lineTo(...versEcran(p)) : ctx.moveTo(...versEcran(p))));
    if (etat.fermee) { ctx.closePath(); ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fill(); }
    ctx.strokeStyle = C.blanc; ctx.lineWidth = 2 * px; ctx.setLineDash([]); ctx.stroke();
    etat.zone.forEach((p, i) => {
      const [sx, sy] = versEcran(p);
      ctx.beginPath(); ctx.arc(sx, sy, (i === 0 && !etat.fermee ? 7 : 5) * px, 0, 7);
      ctx.fillStyle = C.blanc; ctx.fill();
    });
  }

  // Trajet : transits en tirets gris, lignes de prise de vue en orange
  if (plan) {
    const pts = plan.points;
    ctx.lineWidth = 1.5 * px;
    for (let i = 1; i < pts.length; i++) {
      const enLigne = pts[i].action === 'fin-ligne';
      ctx.strokeStyle = enLigne ? C.orange : C.gris;
      ctx.setLineDash(enLigne ? [] : [6 * px, 6 * px]);
      ctx.lineWidth = (enLigne ? 3 : 1.5) * px;
      ctx.beginPath(); ctx.moveTo(...versEcran([pts[i - 1].x, pts[i - 1].y])); ctx.lineTo(...versEcran([pts[i].x, pts[i].y])); ctx.stroke();
    }
    ctx.setLineDash([]);
    // Petite flèche au début de la 1re ligne
    const a = pts[1], b = pts[2];
    if (a && b) {
      const ang = Math.atan2(-(b.y - a.y), b.x - a.x), [sx, sy] = versEcran([a.x, a.y]), L = 12 * px;
      ctx.fillStyle = C.orange; ctx.beginPath();
      ctx.moveTo(sx + Math.cos(ang) * L, sy + Math.sin(ang) * L);
      ctx.lineTo(sx + Math.cos(ang + 2.5) * L, sy + Math.sin(ang + 2.5) * L);
      ctx.lineTo(sx + Math.cos(ang - 2.5) * L, sy + Math.sin(ang - 2.5) * L);
      ctx.fill();
    }
  }

  // Décollage (origine) : cercle + croix
  const [ox, oy] = versEcran([0, 0]);
  ctx.strokeStyle = C.blanc; ctx.lineWidth = 2 * px;
  ctx.beginPath(); ctx.arc(ox, oy, 9 * px, 0, 7); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(ox - 14 * px, oy); ctx.lineTo(ox + 14 * px, oy); ctx.moveTo(ox, oy - 14 * px); ctx.lineTo(ox, oy + 14 * px); ctx.stroke();
  ctx.font = `${13 * px}px ${couleur('--police')}`; ctx.fillStyle = C.gris;
  ctx.fillText('décollage', ox + 14 * px, oy - 12 * px);

  // Échelle + nord
  const lpx = pas * vue.k, bx = 16 * px, by = toile.height - 18 * px;
  ctx.strokeStyle = C.blanc; ctx.lineWidth = 2 * px;
  ctx.beginPath(); ctx.moveTo(bx, by - 5 * px); ctx.lineTo(bx, by); ctx.lineTo(bx + lpx, by); ctx.lineTo(bx + lpx, by - 5 * px); ctx.stroke();
  ctx.fillStyle = C.blanc; ctx.fillText(`${pas} m`, bx + lpx + 8 * px, by);
  const nx = toile.width - 24 * px, ny = 22 * px;
  ctx.beginPath(); ctx.moveTo(nx, ny - 10 * px); ctx.lineTo(nx - 6 * px, ny + 6 * px); ctx.lineTo(nx + 6 * px, ny + 6 * px); ctx.closePath(); ctx.fill();
  ctx.fillText('N', nx - 4 * px, ny + 22 * px);
}

// ─── Souris / doigt ─────────────────────────────────────────────────────────
const posPointeur = e => { const r = toile.getBoundingClientRect(), d = window.devicePixelRatio || 1; return [(e.clientX - r.left) * d, (e.clientY - r.top) * d]; };
const coinProche = (sx, sy) => etat.zone.findIndex(p => { const [x, y] = versEcran(p); return Math.hypot(x - sx, y - sy) < 14 * (window.devicePixelRatio || 1); });
const auMetre = ([x, y]) => [Math.round(x), Math.round(y)];

toile.addEventListener('pointerdown', e => {
  const [sx, sy] = posPointeur(e);
  toile.setPointerCapture(e.pointerId);
  const i = coinProche(sx, sy);
  if (e.button === 2) { // clic droit : enlever un coin
    if (i >= 0 && (!etat.fermee || etat.zone.length > 3)) { etat.zone.splice(i, 1); calculer(); }
    return;
  }
  if (mode === 'dessiner' && !etat.fermee) {
    if (i === 0 && etat.zone.length >= 3) { etat.fermee = true; aide(); calculer(); return; }
    etat.zone.push(auMetre(versMetres(sx, sy))); calculer(); return;
  }
  if (i >= 0) { glisse = { coin: i }; return; }
  glisse = { depart: [sx, sy], centre: [vue.cx, vue.cy] };
  toile.style.cursor = 'grabbing';
});
toile.addEventListener('pointermove', e => {
  if (!glisse) return;
  const [sx, sy] = posPointeur(e);
  if (glisse.coin != null) { etat.zone[glisse.coin] = auMetre(versMetres(sx, sy)); calculer(); return; }
  vue.cx = glisse.centre[0] - (sx - glisse.depart[0]) / vue.k;
  vue.cy = glisse.centre[1] + (sy - glisse.depart[1]) / vue.k;
  dessiner();
});
toile.addEventListener('pointerup', () => { glisse = null; toile.style.cursor = ''; });
toile.addEventListener('contextmenu', e => e.preventDefault());
toile.addEventListener('wheel', e => {
  e.preventDefault();
  const [sx, sy] = posPointeur(e), avant = versMetres(sx, sy);
  vue.k = Math.min(40, Math.max(0.1, vue.k * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
  const apres = versMetres(sx, sy);
  vue.cx += avant[0] - apres[0]; vue.cy += avant[1] - apres[1];
  dessiner();
}, { passive: false });

// ─── Boutons ────────────────────────────────────────────────────────────────
function aide() {
  $('aide').textContent = etat.fermee
    ? 'Glisse un coin pour le bouger · clic droit sur un coin pour l’enlever · molette pour zoomer.'
    : mode === 'dessiner'
      ? 'Clique pour poser les coins de la zone. Clique sur le premier coin pour fermer.'
      : 'Glisse pour te déplacer · molette pour zoomer.';
}
$('mode').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  mode = b.dataset.mode;
  for (const x of $('mode').children) x.classList.toggle('on', x === b);
  toile.classList.toggle('bouger', mode === 'bouger');
  aide();
});
$('b-fermer').onclick = () => { if (etat.zone.length >= 3) { etat.fermee = true; aide(); calculer(); } };
$('b-effacer').onclick = () => { etat.zone = []; etat.fermee = false; etat.site = null; aide(); calculer(); };
$('b-exemple').onclick = () => { // une cour de 100 × 60 m, un peu de biais, à 30 m du décollage
  etat.zone = [[30, 20], [125, 45], [110, 105], [18, 80]]; etat.fermee = true; recentrer(); aide(); calculer();
};
function recentrer() {
  const pts = [[0, 0], ...etat.zone];
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  vue.cx = (Math.min(...xs) + Math.max(...xs)) / 2; vue.cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const d = window.devicePixelRatio || 1;
  const larg = Math.max(20, Math.max(...xs) - Math.min(...xs)), haut = Math.max(20, Math.max(...ys) - Math.min(...ys));
  vue.k = Math.min((toile.clientWidth * d) / (larg * 1.4), (toile.clientHeight * d) / (haut * 1.4));
  dessiner();
}
$('b-centrer').onclick = recentrer;

function telecharger(texte, nom, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([texte], { type }));
  a.download = nom; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const jour = () => new Date().toISOString().slice(0, 10);

$('b-json').onclick = () => {
  if (!plan) return;
  const m = missionJSON(plan, { nom: etat.nom, site: etat.site });
  telecharger(JSON.stringify(m, null, 2), `mission-${jour()}.json`, 'application/json');
};
$('f-ouvrir').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const m = lireMissionJSON(await f.text());
    etat = { ...etat, zone: m.zone, fermee: true, reglages: m.reglages, nom: m.nom, site: m.site };
    for (const [id, c] of Object.entries(CURSEURS)) $(id).value = c.ecrire(etat.reglages[c.cle]);
    $('camera').value = etat.reglages.camera; $('firmware').value = etat.reglages.firmware; $('croisee').checked = !!etat.reglages.croisee;
    recentrer(); aide(); calculer();
  } catch (err) { afficherAlertes({ bloquant: [err.message], attention: [] }); }
});

// Fichier pour le drone : l'origine est demandée maintenant, utilisée une fois, puis effacée.
const dlg = $('d-origine');
$('b-drone').onclick = () => {
  if (!plan) return;
  $('l-alt').hidden = plan.reglages.firmware !== 'betaflight';
  dlg.showModal();
};
const nombre = id => parseFloat($(id).value.replace(',', '.'));
dlg.addEventListener('close', () => {
  const origine = { lat: nombre('o-lat'), lon: nombre('o-lon'), altSol: nombre('o-alt') };
  $('o-lat').value = $('o-lon').value = $('o-alt').value = '';
  if (dlg.returnValue !== 'ok' || !plan) return;
  const ex = EXPORTS[plan.reglages.firmware];
  try {
    telecharger(ex.fn(plan, origine), `mission-${jour()}${ex.extension}`, ex.type);
  } catch (err) { afficherAlertes({ bloquant: [err.message], attention: [] }); }
});

window.addEventListener('resize', dessiner);
aide();
calculer();
if (etat.zone.length) recentrer();
