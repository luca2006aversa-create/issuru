// Carnet de vols : lit /vols/api/index (chiffres, tracés relatifs, départ GPS en LOCAL seulement) et dessine tout en SVG + globe 3D.
import { creerGlobe } from './globe.js';
import { creerVue3d, chargerRelief } from './vue3d.js';

const vue3d = creerVue3d();
const $ = (s) => document.querySelector(s);
// Position : « 48.649312° N · 2.025123° O » + d'où elle vient
const coord = (d) => `${Math.abs(d.lat).toFixed(6)}° ${d.lat >= 0 ? 'N' : 'S'} · ${Math.abs(d.lon).toFixed(6)}° ${d.lon >= 0 ? 'E' : 'O'}`;
const SOURCE_POS = { srt: 'GPS du drone (fichier SRT)', photos: 'GPS des photos de la sortie', lieu: 'même lieu, autre sortie' };
let sorties = [];
const globe = creerGlobe($('#globe'), {
  quandChoix: (s) => {
    const v = [...s.vols].sort((a, b) => (b.trace?.length || 0) - (a.trace?.length || 0))[0];
    if (v) detail(v); else { globe.viser({ depart: s.sortie.position }); infoGlobe(s.sortie, null); }
  },
});
function infoGlobe(so, v) {
  const d = v?.depart || so?.position;
  if (!d) { $('#globe-info').innerHTML = v ? `<b>${v.lieu || v.dossier}</b><span>Position inconnue (pas de SRT, pas de photo avec GPS)</span>` : ''; return; }
  const lieu = v?.lieu || so?.lieu || jourTexte((v || so).dossier.split('/').pop().slice(0, 10));
  const n = so ? `${so.videos} vidéo${so.videos > 1 ? 's' : ''} · ${so.photos.length} photo${so.photos.length > 1 ? 's' : ''} placée${so.photos.length > 1 ? 's' : ''}` : '';
  $('#globe-info').innerHTML = `<b>${lieu}</b><span class="coord">${coord(d)}</span>
    <span>${SOURCE_POS[v?.position_source || so?.position_source] || ''}</span>${n ? `<span>${n}</span>` : ''}
    ${v?.trace?.length > 1 ? `<span>Tracé réel en orange · ${v.distance_m} m · ${Math.round(v.hauteur_max_m ?? 0)} m de haut</span>` : ''}`;
}
document.querySelector('#globe-mode').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  globe.mode(b.dataset.m);
  $('#globe-mode').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
});
$('#globe-monde').addEventListener('click', () => globe.monde());
const NS = 'http://www.w3.org/2000/svg';
const ico = (n) => (window.Icones ? Icones.svg(n) : '');
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const km = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')}<small>km</small>` : `${m}<small>m</small>`);
const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const jourTexte = (d) => { const x = new Date(d + 'T12:00'); return `${JOURS[x.getDay()]} ${x.getDate()} ${MOIS[x.getMonth()]} ${x.getFullYear()}`; };
const LIMITE_H = 120; // hauteur max autorisée (catégorie ouverte)

let tous = [];
let groupe = 'neo-2';
const duree = (v) => v.duree_s ?? v.duree_video_s ?? 0; // SRT si présent, sinon durée de la vidéo
const an2 = () => new Set(filtres().map((v) => v.date.slice(0, 4))).size > 1;
let choisi = null;

const filtres = () => tous.filter((v) => groupe === 'tout' || v.groupe === groupe);

// ---------- gros chiffres ----------
function chiffres(l) {
  const avec = l.filter((v) => v.srt);
  const dist = avec.reduce((s, v) => s + (v.distance_m || 0), 0);
  const hMax = Math.max(0, ...avec.map((v) => v.hauteur_max_m || 0));
  const vMax = Math.max(0, ...avec.map((v) => v.vitesse_max_kmh || 0));
  const go = l.reduce((s, v) => s + v.taille_o, 0) / 1e9;
  const jours = new Set(l.map((v) => v.date.slice(0, 10))).size;
  const c = (icone, titre, valeur) => `<div class="chiffre"><span class="a-etiquette">${ico(icone)} ${titre}</span><span class="a-chiffre">${valeur}</span></div>`;
  $('#chiffres').innerHTML =
    c('lecture', 'Vidéos', `${l.length}<small>${jours} jours</small>`) +
    c('horloge', 'Temps filmé', `${Math.round(l.reduce((s, v) => s + duree(v), 0) / 60)}<small>min</small>`) +
    c('carte', 'Distance', km(dist)) +
    c('agrandir', 'Hauteur max', `${Math.round(hMax)}<small>m</small>`) +
    c('lancer', 'Vitesse max', `${vMax}<small>km/h</small>`) +
    c('dossier', 'Place', `${go.toFixed(1).replace('.', ',')}<small>Go</small>`);
}

// ---------- barres : minutes par jour ----------
function jours(l) {
  const par = new Map();
  for (const v of l) { const d = v.date.slice(0, 10); par.set(d, (par.get(d) || 0) + duree(v) / 60); }
  const d = [...par.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  if (!d.length) { $('#jours').innerHTML = '<p class="a-discret">Aucun vol.</p>'; return; }
  const W = 1000, H = 130, bas = 24, max = Math.max(1, ...d.map((x) => x[1]));
  const larg = Math.min(60, (W - 20) / d.length - 6);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Minutes de vol par jour">`;
  d.forEach(([jour, min], i) => {
    const x = 10 + i * ((W - 20) / d.length) + ((W - 20) / d.length - larg) / 2;
    const h = (min / max) * (H - bas - 18);
    const on = choisi && choisi.date.startsWith(jour);
    s += `<rect x="${x}" y="${H - bas - h}" width="${larg}" height="${Math.max(h, 2)}" rx="3" fill="${on ? 'var(--orange)' : 'var(--blanc)'}" opacity="${on ? 1 : 0.85}"><title>${jourTexte(jour)} : ${Math.round(min)} min</title></rect>`;
    s += `<text x="${x + larg / 2}" y="${H - bas - h - 5}" fill="var(--blanc)" font-size="12" text-anchor="middle">${Math.round(min)}</text>`;
    s += `<text x="${x + larg / 2}" y="${H - 6}" fill="var(--gris)" font-size="11" text-anchor="middle">${jour.slice(8)}/${jour.slice(5, 7)}${an2() ? '/' + jour.slice(2, 4) : ''}</text>`;
  });
  $('#jours').innerHTML = s + '</svg>';
}

// ---------- tracé vu du dessus (relatif au départ) ----------
function boite(trace) {
  let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
  for (const p of trace) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  return { x0, x1, y0, y1 };
}
function chemin(trace, taille, marge) {
  const b = boite(trace);
  const ech = (taille - 2 * marge) / Math.max(b.x1 - b.x0, b.y1 - b.y0, 10);
  const cx = (taille - (b.x1 - b.x0) * ech) / 2, cy = (taille - (b.y1 - b.y0) * ech) / 2;
  const px = (p) => [cx + (p.x - b.x0) * ech, taille - (cy + (p.y - b.y0) * ech)];
  return { d: trace.map((p, i) => (i ? 'L' : 'M') + px(p).map((n) => n.toFixed(1)).join(' ')).join(''), px, ech };
}
function mini(v) {
  if (!v.trace || v.trace.length < 2) return `<span class="sans">${v.srt ? 'immobile' : 'sans SRT'}</span>`;
  const c = chemin(v.trace, 56, 5);
  const [sx, sy] = c.px({ x: 0, y: 0 });
  return `<svg class="mini" viewBox="0 0 56 56"><path d="${c.d}" fill="none" stroke="var(--blanc)" stroke-width="1.3" stroke-linejoin="round"/><circle cx="${sx}" cy="${sy}" r="2.5" fill="var(--orange)"/></svg>`;
}

function grandTrace(v) {
  const T = 420;
  const c = chemin(v.trace, T, 28);
  const [sx, sy] = c.px({ x: 0, y: 0 });
  // barre d'échelle « ronde » (10, 20, 50, 100, 200, 500 m…)
  const cible = 100 / c.ech;
  const pas = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((n) => n >= cible) || 5000;
  const lg = pas * c.ech;
  return `<svg viewBox="0 0 ${T} ${T}" id="trace-svg" role="img" aria-label="Tracé vu du dessus, relatif au départ">
    <text x="${T - 14}" y="22" fill="var(--gris)" font-size="12" text-anchor="end">N ↑</text>
    <path d="${c.d}" fill="none" stroke="var(--blanc)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" opacity=".9"/>
    <circle cx="${sx}" cy="${sy}" r="7" fill="none" stroke="var(--orange)" stroke-width="2.5"/>
    <text x="${sx + 11}" y="${sy + 4}" fill="var(--orange)" font-size="12">départ</text>
    <circle id="curseur-trace" r="6" fill="var(--orange)" cx="-20" cy="-20"/>
    <line x1="14" y1="${T - 16}" x2="${14 + lg}" y2="${T - 16}" stroke="var(--gris)" stroke-width="2"/>
    <text x="14" y="${T - 22}" fill="var(--gris)" font-size="12">${pas} m</text>
  </svg>`;
}

// ---------- profil : hauteur (aire) + vitesse (trait orange) ----------
function profil(v) {
  const W = 600, H = 220, g = 34, d = 34, h0 = 14, b = 26;
  const t = v.trace, tMax = Math.max(1, t[t.length - 1].t);
  const hM = Math.max(10, ...t.map((p) => p.h || 0)), vM = Math.max(5, ...t.map((p) => p.v || 0));
  const X = (s) => g + (s / tMax) * (W - g - d);
  const Yh = (m) => H - b - (Math.max(0, m) / hM) * (H - b - h0);
  const Yv = (k) => H - b - (k / vM) * (H - b - h0);
  const aire = `M${X(t[0].t)} ${H - b}` + t.map((p) => `L${X(p.t).toFixed(1)} ${Yh(p.h || 0).toFixed(1)}`).join('') + `L${X(t[t.length - 1].t)} ${H - b}Z`;
  const vit = t.map((p, i) => (i ? 'L' : 'M') + X(p.t).toFixed(1) + ' ' + Yv(p.v || 0).toFixed(1)).join('');
  let s = `<svg viewBox="0 0 ${W} ${H}" id="profil-svg" role="img" aria-label="Hauteur et vitesse dans le temps" style="cursor:pointer">`;
  if (hM >= LIMITE_H * 0.8) s += `<line x1="${g}" x2="${W - d}" y1="${Yh(LIMITE_H)}" y2="${Yh(LIMITE_H)}" stroke="var(--gris)" stroke-dasharray="4 4"/><text x="${g + 4}" y="${Yh(LIMITE_H) - 4}" fill="var(--gris)" font-size="11">limite 120 m</text>`;
  s += `<path d="${aire}" fill="var(--blanc)" opacity=".18"/><path d="${t.map((p, i) => (i ? 'L' : 'M') + X(p.t).toFixed(1) + ' ' + Yh(p.h || 0).toFixed(1)).join('')}" fill="none" stroke="var(--blanc)" stroke-width="1.6"/>`;
  s += `<path d="${vit}" fill="none" stroke="var(--orange)" stroke-width="1.4" opacity=".9"/>`;
  s += `<text x="${g - 6}" y="${h0 + 4}" fill="var(--blanc)" font-size="11" text-anchor="end">${Math.round(hM)} m</text><text x="${g - 6}" y="${H - b}" fill="var(--gris)" font-size="11" text-anchor="end">0</text>`;
  s += `<text x="${W - d + 6}" y="${h0 + 4}" fill="var(--orange)" font-size="11">${Math.round(vM)}</text><text x="${W - d + 6}" y="${h0 + 16}" fill="var(--orange)" font-size="10">km/h</text>`;
  for (let m = 0; m <= tMax / 60; m += tMax > 600 ? 2 : 1) s += `<text x="${X(m * 60)}" y="${H - 8}" fill="var(--gris)" font-size="11" text-anchor="middle">${m} min</text>`;
  s += `<line id="curseur-profil" x1="-5" x2="-5" y1="${h0}" y2="${H - b}" stroke="var(--orange)" stroke-width="2"/></svg>`;
  return { svg: s, X, g, d, W, tMax };
}

// ---------- détail d'un vol ----------
function jauge(titre, valeur, unite, max, alerte) {
  const p = Math.max(0, Math.min(100, (valeur / max) * 100));
  return `<div class="mesure"><span class="a-etiquette">${titre}</span><span class="a-chiffre">${valeur}<small>${unite}</small></span>
    <div class="a-jauge${alerte ? ' orange' : ''}" style="--v:${p.toFixed(0)}"><i></i></div></div>`;
}

function detail(v) {
  choisi = v;
  document.querySelectorAll('.vol').forEach((b) => b.classList.toggle('on', b.dataset.id === v.id));
  { const l = $('#liste'), b = l.querySelector('.vol.on'); if (b) l.scrollTop += b.getBoundingClientRect().top - l.getBoundingClientRect().top - 40; }
  jours(filtres());
  const src = `/vols/video/${encodeURIComponent(v.id)}`;
  let html = `<div class="a-rangee"><h1 class="a-titre">${jourTexte(v.date.slice(0, 10))} · ${v.date.slice(11, 16)}${v.lieu ? ' · ' + v.lieu : ''}</h1>
    <span class="a-discret">${ico('drone')} ${v.modele}${v.modele_deduit ? ' (déduit du dossier)' : ''} · ${v.video} · ${(v.taille_o / 1e9).toFixed(2).replace('.', ',')} Go</span></div>
    <div class="position">${v.depart ? `${ico('globe')} <span class="coord">${coord(v.depart)}</span><span>départ · ${SOURCE_POS[v.position_source] || ''}</span>` : `${ico('globe')} <span>Position inconnue (pas de SRT, pas de photo avec GPS dans ce dossier)</span>`}</div>
    <video id="video" src="${src}" controls preload="metadata"></video>`;
  globe.viser(v);
  infoGlobe(sorties.find((s) => s.dossier === v.dossier), v);
  if (!v.srt) {
    html += `<div class="panneau mesures">${jauge('Durée de la vidéo', mmss(duree(v)), '', 100, false).replace(/style="--v:[^"]*"/, `style="--v:${Math.min(100, (duree(v) / 600) * 100).toFixed(0)}"`)}</div>`;
    html += `<p class="note">${ico('alerte')} ${v.groupe === 'mini-2' ? 'Ancien drone : aucun fichier SRT gardé sur le PC, donc pas de tracé ni de vitesse.' : 'Pas de fichier SRT à côté de cette vidéo : pas de tracé. Il est dans la mémoire du drone (même nom, extension .SRT).'}</p>`;
  } else {
    html += `<div class="panneau mesures">
      ${jauge('Durée', mmss(v.duree_s), '', 600, false).replace(/style="--v:[^"]*"/, `style="--v:${Math.min(100, (v.duree_s / 600) * 100).toFixed(0)}"`)}
      ${jauge('Distance', v.distance_m, 'm', 3000, false)}
      ${jauge('Éloignement max', v.eloignement_max_m, 'm', 500, v.eloignement_max_m > 400)}
      ${jauge('Hauteur max', Math.round(v.hauteur_max_m ?? 0), 'm', LIMITE_H, (v.hauteur_max_m ?? 0) > LIMITE_H)}
      ${jauge('Vitesse max', v.vitesse_max_kmh, 'km/h', 100, false)}
      ${jauge('ISO médian', v.iso?.mediane ?? '?', '', 6400, (v.iso?.mediane ?? 0) >= 3200)}
    </div>`;
    if (v.trace && v.trace.length > 1) {
      const p = profil(v);
      html += `<div class="panneaux">
        <div class="panneau"><div class="a-etiquette">Tracé vu du dessus</div>${grandTrace(v)}</div>
        <div class="panneau"><div class="a-etiquette">Hauteur <span style="color:var(--blanc)">━</span> et vitesse <span style="color:var(--orange)">━</span> · cliquer pour avancer la vidéo</div>${p.svg}</div>
      </div>`;
      if (v.depart) html += `<div class="panneau vol3d-bloc">
        <div class="a-rangee vol3d-haut"><div class="a-etiquette">${ico('drone')} Vol en 3D sur le relief · glisser pour tourner, clic droit pour déplacer, molette pour zoomer</div>
          <div class="a-bascule" id="vol3d-mode" role="group" aria-label="Caméra"><button data-m="libre" class="on">Libre</button><button data-m="suivre">Suivre le drone</button></div></div>
        <div class="vol3d" id="vol3d"><div class="vol3d-info" id="vol3d-info">Chargement du relief…</div></div></div>`;
      $('#detail').innerHTML = html;
      relier(v, p);
      if (v.depart) relier3d(v);
    } else {
      html += `<p class="note">${ico('alerte')} Peu ou pas de GPS dans ce vol : pas de tracé.</p>`;
    }
  }
  if (!(v.srt && v.trace?.length > 1)) $('#detail').innerHTML = html; // sinon déjà posé (avec le tracé)
  window.Icones?.poser($('#detail'));
  history.replaceState(null, '', '#' + encodeURIComponent(v.id));
}

// vidéo ↔ tracé ↔ profil : le point orange suit la vidéo, un clic sur le profil avance la vidéo
function relier(v, p) {
  const video = $('#video'), ct = $('#curseur-trace'), cp = $('#curseur-profil');
  const c = chemin(v.trace, 420, 28);
  const maj = () => {
    const t = video.currentTime;
    let i = v.trace.findIndex((q) => q.t >= t); if (i < 0) i = v.trace.length - 1;
    const [x, y] = c.px(v.trace[i]);
    ct.setAttribute('cx', x); ct.setAttribute('cy', y);
    const xp = p.X(Math.min(t, p.tMax));
    cp.setAttribute('x1', xp); cp.setAttribute('x2', xp);
  };
  video.addEventListener('timeupdate', maj);
  video.addEventListener('seeked', maj);
  $('#profil-svg').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * p.W;
    video.currentTime = Math.max(0, Math.min(p.tMax, ((x - p.g) / (p.W - p.g - p.d)) * p.tMax));
  });
}

// vol en 3D : relief local + tracé + drone qui suit la vidéo
async function relier3d(v) {
  const boite = $('#vol3d'), info = $('#vol3d-info');
  const r = await chargerRelief(v.dossier);
  if (choisi !== v) return; // un autre vol a été choisi entre-temps
  if (!r) { info.textContent = 'Pas encore de relief pour ce lieu (dalle Copernicus à télécharger, puis node outils/relief-dem.mjs).'; return; }
  vue3d.attacher(boite);
  const m = vue3d.montrer(v, r.relief, r.z);
  const video = $('#video');
  const texte = (h) => `<b>${Math.round(h)} m</b><span>au-dessus du sol</span><span>sol au départ : ${Math.round(m.z0)} m · relief ${Math.round(m.zMin)}–${Math.round(m.zMax)} m</span><span>${r.relief.source}</span>`;
  const maj = () => { const p = vue3d.placer(video.currentTime); if (p) info.innerHTML = texte(p.hauteur); };
  maj();
  video.addEventListener('timeupdate', maj);
  video.addEventListener('seeked', maj);
  (function suivre() { if (choisi !== v) return; if (!video.paused) maj(); requestAnimationFrame(suivre); })();
  $('#vol3d-mode').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    vue3d.mode(b.dataset.m);
    $('#vol3d-mode').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  });
}

// ---------- liste ----------
function liste(l) {
  if (!l.length) { $('#liste').innerHTML = ''; $('#detail').innerHTML = '<div class="vide">Aucune vidéo dans ce groupe.</div>'; return; }
  const tri = [...l].sort((a, b) => b.date.localeCompare(a.date));
  let jour = '', html = '';
  for (const v of tri) {
    const j = v.date.slice(0, 10);
    if (j !== jour) { jour = j; html += `<div class="a-etiquette jour-titre">${jourTexte(j)}</div>`; }
    html += `<button class="vol" data-id="${v.id}">${mini(v)}<div><b>${v.date.slice(11, 16)} · ${mmss(duree(v))}${v.lieu ? ' · ' + v.lieu : ''}</b>
      <span>${v.srt ? `${v.distance_m} m · ${Math.round(v.hauteur_max_m ?? 0)} m haut · ${v.vitesse_max_kmh} km/h` : `${v.modele} · vidéo seule`}</span></div></button>`;
  }
  $('#liste').innerHTML = html;
  $('#liste').querySelectorAll('.vol').forEach((b) => b.addEventListener('click', () => detail(tous.find((v) => v.id === b.dataset.id))));
}

function afficher() {
  const l = filtres();
  chiffres(l); liste(l);
  globe.poser(sorties.filter((s) => groupe === 'tout' || s.groupe === groupe), l);
  const demande = decodeURIComponent(location.hash.slice(1));
  const recents = [...l].sort((a, b) => b.date.localeCompare(a.date));
  const v = l.find((x) => x.id === demande) || recents.find((x) => x.trace?.length > 1) || recents[0];
  if (v) detail(v); else jours(l);
}

// boutons de filtre : un par modèle de drone trouvé dans l'index, puis « Tout »
function boutons() {
  const par = new Map();
  for (const v of tous) { const x = par.get(v.groupe) || { nom: v.modele, n: 0 }; x.n++; par.set(v.groupe, x); }
  if (!par.has(groupe)) groupe = par.keys().next().value || 'tout';
  $('#filtre').innerHTML = [...par].map(([g, x]) => `<button data-g="${g}">${x.nom} <small>${x.n}</small></button>`).join('') + `<button data-g="tout">Tout <small>${tous.length}</small></button>`;
  $('#filtre').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.g === groupe));
}

$('#filtre').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  groupe = b.dataset.g;
  $('#filtre').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  history.replaceState(null, '', location.pathname);
  afficher();
});

try {
  const r = await fetch('/vols/api/index');
  if (!r.ok) throw new Error((await r.json()).erreur);
  const idx = await r.json();
  tous = idx.vols || []; sorties = idx.sorties || [];
  const demande = decodeURIComponent(location.hash.slice(1));
  const cible = tous.find((x) => x.id === demande);
  if (cible) groupe = cible.groupe;
  boutons();
  afficher();
} catch (e) {
  $('#detail').innerHTML = `<div class="vide">Index des vols introuvable.<br>Lancer : <code>node D:/Issuru/outils/vols-index.mjs</code><br><small>${e.message}</small></div>`;
}
window.Icones?.poser(document);
