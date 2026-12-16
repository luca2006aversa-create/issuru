// Station Issuru — interface web (phase 2). Lit l'API de outils/serveur.mjs, ne modifie jamais le drone.
// Mise en page inspirée de Betaflight Configurator : onglets à gauche, barre d'état en bas.
// Adresses (après #) :  /  flotte  ·  /d/<source>/<drone>/<onglet>[/<fichier>]  ·  /direct  bilan simulé en flux SSE
//   onglets d'un drone : setup · recepteur · modes · ports · historique
// Règle : GPS = nombre de satellites SEULEMENT, jamais de position.
import { lireDiff, nomPort } from '/outils/lib/betaflight.mjs';
import { creer as creerReglages } from './reglages.js';

const vue = document.getElementById('vue');
const barre = document.getElementById('barre');
const etat = document.getElementById('etat');
const hautDrone = document.getElementById('haut-drone');

// ---------- petits outils ----------
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nb = (n, d = 1) => (n == null || Number.isNaN(n) ? '—' : Number(n).toLocaleString('fr-FR', { maximumFractionDigits: d }));
const borne = (v, a = 0, b = 100) => Math.max(a, Math.min(b, v));
const quand = (iso) => (iso ? new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const quandCourt = (iso) => (iso ? new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const lire = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erreur || r.statusText); return r.json(); };

// Icônes : celles du kit (icones.js) + quelques-unes propres à la station, même trait.
const ICONES_STATION = {
  batterie: '<rect x="2.5" y="7" width="16" height="10" rx="2"/><path d="M21.5 10.5v3M6.5 10v4M10 10v4"/>',
  satellite: '<path d="M8 8l4-4 3 3-4 4zM13 13l4-4 3 3-4 4z"/><path d="M11 11l2 2M5 15a4 4 0 0 0 4 4M5 19h.01"/>',
  gyro: '<path d="M20 12a8 8 0 0 0-14-5.3M4 12a8 8 0 0 0 14 5.3"/><path d="M6 3v4h4M18 21v-4h-4"/><circle cx="12" cy="12" r="1.5"/>',
  horizon: '<circle cx="12" cy="12" r="9"/><path d="M3.6 14.2l16.8-4.4M12 6v2"/>',
  puce: '<rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>',
  capteurs: '<circle cx="12" cy="12" r="2.5"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
  usb: '<path d="M12 2v15M9.5 4.5L12 2l2.5 2.5M7 9v3l5 3 5-3V9"/><circle cx="12" cy="19.5" r="2"/><rect x="15.5" y="7" width="3" height="2.5"/><circle cx="7" cy="8" r="1.2"/>',
  simulation: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4M8.5 12.5l2-3 2 2 2.5-4"/>',
  interrupteur: '<rect x="3" y="8" width="18" height="8" rx="4"/><circle cx="16" cy="12" r="2.2"/>',
  prise: '<rect x="4" y="6" width="16" height="10" rx="2"/><path d="M8 10v2M12 10v2M16 10v2M9 16v3h6v-3"/>',
  setup: '<path d="M14.5 5.5a4 4 0 0 0-5 5L4 16l4 4 5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-2.5-.5-.5-2.5z"/>',
  moteur: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
  carte: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  gaz: '<path d="M4 20h16M7 20V9M12 20V5M17 20v-7"/>',
  lunettes: '<rect x="2.5" y="7" width="19" height="10" rx="3"/><path d="M12 7v10M6 12h2M16 12h2"/>',
  presse: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
};
function ico(nom) {
  if (ICONES_STATION[nom]) {
    return `<svg class="a-icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES_STATION[nom]}</svg>`;
  }
  return window.Icones ? window.Icones.svg(nom) : '';
}
const ICONE_SUJET = {
  batterie: 'batterie', manette: 'manette', gps: 'satellite', armement: 'cadenas', reglages: 'reglages', carte: 'puce',
  capteurs: 'capteurs', horizon: 'horizon', gyro: 'gyro', processeur: 'puce', liaison: 'onde', usb: 'usb',
};
const VERDICT = {
  ok: { mot: 'Tout va bien', icone: 'ok', classe: '' },
  attention: { mot: 'À regarder', icone: 'alerte', classe: 'alerte' },
  probleme: { mot: 'Ne pas voler', icone: 'alerte', classe: 'alerte' },
};
const verdictDe = (v) => VERDICT[v] || { mot: 'Inconnu', icone: 'alerte', classe: '' };
const NIVEAUX = ['probleme', 'attention', 'info', 'ok'];
const MOT_NIVEAU = { probleme: 'Problèmes', attention: 'À regarder', info: 'Infos', ok: 'Bons' };
const SOURCE_MOT = { vrai: 'Drone réel', simulation: 'Simulation' };

// pire niveau des points d'un sujet → la carte passe en orange si ce n'est pas bon
function niveauSujet(j, sujet) {
  const ps = (j.diagnostic?.points || []).filter((p) => p.sujet === sujet);
  for (const n of NIVEAUX) if (ps.some((p) => p.niveau === n)) return n;
  return null;
}
const mauvais = (n) => n === 'probleme' || n === 'attention';

function carte(icone, etiquette, corps, { alerte = false, classe = '' } = {}) {
  return `<section class="a-carte ${alerte ? 'active' : ''} ${classe}">
    <div class="a-carte-tete">${ico(icone)}<span class="a-etiquette">${esc(etiquette)}</span>${alerte ? `<span class="signal">${ico('alerte')}</span>` : ''}</div>
    ${corps}</section>`;
}

// ---------- onglets (barre de gauche, comme Betaflight Configurator) ----------
const ONGLETS = [
  ['setup', 'setup', 'Setup', 'Verdict, capteurs, horizon, refus d\'armement'],
  ['recepteur', 'manette', 'Récepteur', 'Les canaux de la radio'],
  ['modes', 'interrupteur', 'Modes', 'Interrupteurs AUX (ARM, ANGLE…)'],
  ['ports', 'prise', 'Ports', 'Ce qui est branché sur chaque UART'],
  ['rates', 'gaz', 'Rates et gaz', 'Courbes de rotation et courbe des gaz'],
  ['pid', 'reglages', 'PID', 'P, I, D et feedforward par axe'],
  ['moteurs', 'moteur', 'Moteurs et filtres', 'Protocole, ralenti, filtres, cadence de la boucle'],
  ['osd', 'lunettes', 'OSD', "Ce qu'on voit dans les Goggles : aperçu et éditeur"],
  ['tout', 'puce', 'Tous les réglages', 'Chercher dans tous les réglages du diff'],
  ['historique', 'calendrier', 'Historique', 'Les bilans dans le temps'],
];
const BIENTOT = [['carte', 'Missions GPS']];
const R = creerReglages({ esc, nb, ico, carte, borne });
let courant = null; // { source, drone, nom } : le drone ouvert dans les onglets

function dessinerBarre(page, onglet) {
  const lien = (href, icone, mot, on, titre = '') => `<a href="${href}" class="${on ? 'on' : ''}" title="${esc(titre)}">${ico(icone)}<span>${mot}</span></a>`;
  const base = courant ? `#/d/${courant.source}/${encodeURIComponent(courant.drone)}` : null;
  barre.innerHTML = `
    ${lien('#/', 'drone', 'Flotte', page === 'flotte', 'Tous les drones')}
    <span class="barre-titre">${courant ? esc(courant.nom) : 'Aucun drone ouvert'}</span>
    ${ONGLETS.map(([k, i, mot, titre]) => (base
      ? lien(`${base}/${k}`, i, mot, page === 'drone' && onglet === k, titre)
      : `<span class="off" title="Ouvrir d'abord un drone">${ico(i)}<span>${mot}</span></span>`)).join('')}
    <span class="barre-titre">Station</span>
    ${lien('#/direct', 'lancer', 'Direct', page === 'direct', 'Bilan en direct (simulation)')}
    ${BIENTOT.map(([i, mot]) => `<span class="off" title="Phase suivante">${ico(i)}<span>${mot}</span><small>bientôt</small></span>`).join('')}`;
  hautDrone.innerHTML = courant ? `${ico(courant.source === 'vrai' ? 'drone' : 'simulation')} ${esc(courant.nom)}${courant.source === 'simulation' ? ' <span class="a-pastille">simulation</span>' : ''}` : '';
  document.getElementById('bouton-direct').innerHTML = `${ico('lancer')} Lancer un bilan`;
}

// Barre d'état du bas (comme celle de Configurator : erreurs, I2C, cycle, CPU, firmware).
function dessinerEtat(j) {
  const s = j?.statut || {};
  const l = j?.liaison || {};
  const c = j?.carte || {};
  const err = (l.refusees || 0) + (l.sansReponse || 0) + (l.crcFaux || 0);
  const champ = (mot, val, alerte = false) => `<span class="${alerte ? 'alerte' : ''}">${mot} <b>${val}</b></span>`;
  etat.innerHTML = j
    ? `${champ('Port', esc(j.source?.startsWith?.('simulation') ? 'simulation' : (j.transport || 'USB')))}
       ${champ('Erreurs de trames', nb(err, 0), err > 0)}
       ${champ('Erreurs I2C', nb(s.erreursI2c, 0), s.erreursI2c > 0)}
       ${champ('Boucle', s.cycleUs ? `${s.cycleUs} µs` : '—')}
       ${champ('CPU', s.chargeCpu != null ? `${s.chargeCpu} %` : '—', s.chargeCpu > 75)}
       <span class="etat-droite">${esc([c.firmware === 'BTFL' ? 'Betaflight' : c.firmware, c.version, c.nomCarte].filter(Boolean).join(' · ') || 'carte non lue')} · ${quand(j.date)}</span>`
    : `<span>Port <b>aucun</b></span><span>Lecture seule : la station n'écrit jamais dans le drone</span><span class="etat-droite">Aucune position GPS affichée</span>`;
}

// ---------- routeur ----------
const RE_FICHIER = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}(_\d+)?\.json$/;
async function route() {
  const h = location.hash.replace(/^#/, '') || '/';
  const parts = h.split('/').filter(Boolean).map(decodeURIComponent);
  if (sse && parts[0] !== 'direct') { sse.close(); sse = null; }
  try {
    if (parts[0] === 'direct') { dessinerBarre('direct'); dessinerEtat(null); return vueDirect(); }
    if (parts[0] === 'd' && parts[1] && parts[2]) {
      // ancienne adresse /d/src/drone/<fichier> → onglet Setup
      const onglet = ONGLETS.some(([k]) => k === parts[3]) ? parts[3] : 'setup';
      const fichier = RE_FICHIER.test(parts[3] || '') ? parts[3] : parts[4];
      return await vueDrone(parts[1], parts[2], onglet, fichier);
    }
    dessinerBarre('flotte'); dessinerEtat(null);
    return await vueFlotte();
  } catch (e) {
    vue.innerHTML = `<div class="a-bandeau">${ico('alerte')} ${esc(e.message)}</div><p><a href="#/">Retour à la flotte</a></p>`;
  }
}
window.addEventListener('hashchange', route);

// ---------- vue : flotte ----------
function carteDrone(d, source) {
  const v = verdictDe(d.dernierVerdict);
  return `<a class="a-carte cliquable drone ${v.classe ? 'active' : ''}" href="#/d/${source}/${encodeURIComponent(d.dossier)}/setup">
    <div class="a-carte-tete">${ico(source === 'vrai' ? 'drone' : 'simulation')}<span class="a-etiquette">${esc(SOURCE_MOT[source])}</span></div>
    <div class="a-titre">${esc(d.nom || d.dossier)}</div>
    <div class="a-discret">${esc(d.carte || '?')} · ${esc(d.firmware || '?')}</div>
    <div class="verdict-ligne ${v.classe}">${ico(v.icone)}<b>${v.mot}</b></div>
    <div class="a-discret petit">${ico('horloge')} dernier bilan ${quand(d.derniereVue)}</div>
  </a>`;
}

async function vueFlotte() {
  vue.innerHTML = '<p class="a-discret">Chargement…</p>';
  const f = await lire('api/flotte');
  const vrais = f.vrai || [];
  const simus = f.simulation || [];
  vue.innerHTML = `
    <div class="a-rangee entete"><h1 class="a-titre">Flotte</h1><span class="a-discret">${vrais.length} drone${vrais.length > 1 ? 's' : ''}</span></div>
    <div class="a-grille">
      ${vrais.map((d) => carteDrone(d, 'vrai')).join('') || '<div class="a-carte creuse"><p>Aucun drone encore. Premier bilan : brancher en USB (sans hélices) puis <code>node outils/bilan.mjs</code>.</p></div>'}
      <a class="a-carte creuse cliquable lancer" href="#/direct">
        <div class="a-carte-tete">${ico('lancer')}<span class="a-etiquette">Direct</span></div>
        <div class="a-titre">Lancer un bilan</div>
        <div class="a-discret">Simulation pour l'instant. USB : bientôt.</div>
      </a>
    </div>
    ${simus.length ? `<h2 class="a-etiquette sous-titre">${ico('simulation')} Drones simulés (essais)</h2>
      <div class="a-grille">${simus.map((d) => carteDrone(d, 'simulation')).join('')}</div>` : ''}`;
}

// ---------- vue : un drone, par onglets ----------
const cache = new Map(); // évite de relire l'API à chaque changement d'onglet
async function lireCache(url) {
  if (!cache.has(url)) cache.set(url, lire(url).catch((e) => { cache.delete(url); throw e; }));
  return cache.get(url);
}

async function vueDrone(source, drone, onglet, fichier) {
  const q = `source=${encodeURIComponent(source)}&drone=${encodeURIComponent(drone)}`;
  if (!courant || courant.drone !== drone || courant.source !== source) { cache.clear(); courant = { source, drone, nom: drone }; }
  dessinerBarre('drone', onglet);
  vue.innerHTML = '<p class="a-discret">Chargement…</p>';
  const liste = await lireCache(`api/bilans?${q}`);
  if (!liste.length) throw new Error('Aucun bilan pour ce drone.');
  const choisi = liste.find((b) => b.fichier === (fichier || courant.fichier)) || liste[0];
  courant.fichier = choisi.fichier === liste[0].fichier ? null : choisi.fichier; // on garde le bilan choisi d'un onglet à l'autre
  const j = await lireCache(`api/bilan?${q}&fichier=${encodeURIComponent(choisi.fichier)}`);
  courant.nom = j.drone?.nom || drone;
  dessinerBarre('drone', onglet);
  dessinerEtat(j);
  const estDernier = choisi === liste[0];
  const titre = ONGLETS.find(([k]) => k === onglet);
  const tete = `<div class="a-rangee entete"><h1 class="a-titre">${ico(titre[1])} ${titre[2]}</h1>
    <a class="a-discret petit choix-bilan" href="#/d/${source}/${encodeURIComponent(drone)}/historique" title="Choisir un autre bilan">${ico('horloge')} ${estDernier ? 'dernier bilan' : 'bilan'} du ${quand(j.date)}</a></div>`;
  const corps = {
    setup: () => htmlBilan(j, { estDernier }),
    recepteur: () => htmlRecepteur(j),
    modes: () => htmlModes(j),
    ports: () => htmlPorts(j),
    rates: () => R.htmlRates(j),
    pid: () => R.htmlPid(j),
    moteurs: () => R.htmlMoteurs(j),
    osd: () => R.htmlOsd(j),
    tout: () => R.htmlTout(j),
    historique: () => htmlHistorique(liste, choisi.fichier, source, drone),
  }[onglet]();
  vue.innerHTML = tete + corps;
  R.lier(vue);
}

// ---------- le bilan ----------
function htmlBilan(j, { estDernier = true, nonEnregistre = false, avecPoints = true } = {}) {
  const d = j.diagnostic || { points: [] };
  const v = verdictDe(d.verdict);
  const c = j.carte || {};
  const compte = Object.fromEntries(NIVEAUX.map((n) => [n, d.points.filter((p) => p.niveau === n).length]));
  const total = d.points.length || 1;
  const ident = [c.firmware === 'BTFL' ? 'Betaflight' : c.firmware, c.version, c.nomCarte].filter(Boolean).join(' · ');
  return `
  <section class="a-carte verdict ${v.classe ? 'active' : ''}">
    <div class="verdict-haut">
      <div class="verdict-icone ${v.classe}">${ico(v.icone)}</div>
      <div class="a-pile serre">
        <span class="a-etiquette">${estDernier ? 'Dernier bilan' : 'Bilan'} · ${quand(j.date)}${nonEnregistre ? ' · non enregistré' : ''}</span>
        <h1 class="verdict-mot ${v.classe}">${v.mot}</h1>
        <p class="verdict-resume">${esc(d.resume)}</p>
        <span class="a-discret">${esc(ident || 'carte non lue')}${c.api ? ` · API ${esc(c.api)}` : ''} · ${ico(String(j.source || '').startsWith('simulation') ? 'simulation' : 'usb')} ${esc(j.source || j.transport || '')}</span>
      </div>
    </div>
    <div class="compteurs">
      ${NIVEAUX.map((n) => `<div class="compteur ${mauvais(n) && compte[n] ? 'alerte' : ''}"><b>${compte[n]}</b><span class="a-etiquette">${MOT_NIVEAU[n]}</span></div>`).join('')}
    </div>
    <div class="a-repartition">${NIVEAUX.filter((n) => compte[n]).map((n) => `<i class="${mauvais(n) ? 'on' : ''} n-${n}" style="--v:${(compte[n] / total) * 100}"></i>`).join('')}</div>
  </section>
  ${j.carte?.api || j.cli?.ok ? `<div class="a-grille cartes">
    ${carteArmement(j)}${carteCapteurs(j)}${carteHorizon(j)}${carteGyro(j)}${carteBatterie(j)}${carteGps(j)}${carteProcesseur(j)}${carteManette(j)}${carteLiaison(j)}
  </div>` : ''}
  ${avecPoints ? htmlPoints(d.points) : ''}`;
}

// Raisons de refus d'armement (comme le cadre « Arming Disable Flags » de l'onglet Setup de Configurator).
function carteArmement(j) {
  const noms = j.statut?.drapeaux?.noms;
  if (!noms) return '';
  const ps = (j.diagnostic?.points || []).filter((p) => p.sujet === 'armement');
  const alerte = mauvais(niveauSujet(j, 'armement'));
  return carte('cadenas', "Refus d'armement", `<div class="drapeaux">${noms.length ? noms.map((n) => `<span class="drapeau">${esc(n)}</span>`).join('') : '<span class="a-discret">aucun</span>'}</div>
    <ul class="armement">${ps.map((p) => `<li class="${mauvais(p.niveau) ? 'alerte' : ''}">${ico(mauvais(p.niveau) ? 'alerte' : p.niveau === 'ok' ? 'ok' : 'regle')}<span><b>${esc(p.titre)}</b>${p.detail ? ` <span class="a-discret">${esc(p.detail)}</span>` : ''}</span></li>`).join('')}</ul>`, { alerte });
}

function carteCapteurs(j) {
  const s = j.statut?.capteurs || {};
  const noms = j.cli?.status?.capteurs || {};
  const lignes = [
    ['Gyroscope', s.gyro, noms.gyro], ['Accéléro', s.acc, noms.acc], ['GPS', s.gps, null],
    ['Baromètre', s.baro, noms.baro], ['Boussole', s.mag, noms.mag],
  ];
  const n = niveauSujet(j, 'capteurs');
  return carte('capteurs', 'Capteurs', `<ul class="capteurs">${lignes.map(([nom, la, puce]) => `
    <li class="${la ? '' : 'absent'}">${ico(la ? 'ok' : 'fermer')}<span>${nom}</span><span class="a-discret">${la ? esc(puce || 'présent') : 'absent'}</span></li>`).join('')}
  </ul>`, { alerte: mauvais(n) || mauvais(niveauSujet(j, 'carte')) });
}

function carteHorizon(j) {
  const h = j.mesures?.horizon;
  if (!h) return carte('horizon', 'Horizon', '<p class="a-discret">Pas mesuré.</p>');
  const lim = Number((j.cli?.diff || '').match(/small_angle\s*=\s*(\d+)/)?.[1] || 25); // 25° = défaut Betaflight
  const alerte = mauvais(niveauSujet(j, 'horizon'));
  const dy = borne(h.tangage, -45, 45) * 0.9; // 1° ≈ 0,9 px dans un cercle de 40
  const svg = `<svg class="horizon-svg ${alerte ? 'alerte' : ''}" viewBox="-50 -50 100 100" aria-hidden="true">
    <defs><clipPath id="rond"><circle r="44"/></clipPath></defs>
    <g clip-path="url(#rond)"><g transform="rotate(${-h.roulis}) translate(0 ${dy})">
      <rect class="sol" x="-90" y="0" width="180" height="90"/><line class="ligne" x1="-90" y1="0" x2="90" y2="0"/>
    </g></g>
    <circle class="bord" r="44"/><path class="avion" d="M-20 0h12l4 5 4-5h12"/>
  </svg>`;
  const jauge = (nom, v) => `<div class="mesure"><span>${nom}</span><b>${nb(v)}°</b>
    <div class="a-jauge fine ${Math.abs(v) > lim ? 'orange' : ''} avec-seuil" style="--v:${borne(Math.abs(v) / 45 * 100)};--s:${lim / 45 * 100}"><i></i></div></div>`;
  return carte('horizon', 'Horizon', `<div class="horizon">${svg}<div class="a-pile serre">${jauge('Roulis', h.roulis)}${jauge('Tangage', h.tangage)}
    <span class="a-discret petit">trait = ${lim}° : au-delà, pas d'armement</span></div></div>`, { alerte });
}

function carteGyro(j) {
  const g = j.mesures?.gyro;
  if (!g) return carte('gyro', 'Gyroscope', '<p class="a-discret">Pas mesuré.</p>');
  const alerte = mauvais(niveauSujet(j, 'gyro'));
  const axes = ['Roulis', 'Tangage', 'Lacet'];
  const MAX = 5; // °/s : échelle d'affichage (au repos, un gyro sain reste sous 1)
  const ligne = (i) => {
    const der = Math.abs(g.moyenne?.[i] ?? 0);
    const bru = g.ecartType?.[i] ?? 0;
    return `<div class="gyro-axe"><span>${axes[i]}</span>
      <div class="a-jauge fine ${alerte ? 'orange' : ''}" style="--v:${borne(der / MAX * 100)}" title="dérive"><i></i></div><b>${nb(der, 2)}</b>
      <div class="a-jauge fine ${alerte ? 'orange' : ''}" style="--v:${borne(bru / MAX * 100)}" title="bruit"><i></i></div><b>${nb(bru, 2)}</b></div>`;
  };
  return carte('gyro', 'Gyroscope au repos', `<div class="gyro"><div class="gyro-axe tete a-discret"><span></span><span>dérive</span><b></b><span>bruit</span><b></b></div>
    ${[0, 1, 2].map(ligne).join('')}</div>
    <span class="a-discret petit">en °/s · ${nb(j.mesures.echantillons, 0)} mesures · échelle 0 à ${MAX}</span>`, { alerte });
}

function carteBatterie(j) {
  const b = j.mesures?.batterie;
  if (!b) return carte('batterie', 'Batterie', '<p class="a-discret">Pas lue.</p>');
  const alerte = mauvais(niveauSujet(j, 'batterie'));
  const absente = b.etat === 'absente' || !b.cellules;
  const parCellule = b.cellules ? b.tension / b.cellules : null;
  const corps = absente
    ? `<div class="a-chiffre">${nb(b.tension, 2)}<small>V</small></div><span class="a-discret">Pas de batterie : USB seul</span>`
    : `<div class="a-chiffre">${nb(b.tension, 2)}<small>V · ${b.cellules}S</small></div>
       <div class="mesure"><span>Par cellule</span><b>${nb(parCellule, 2)} V</b>
       <div class="a-jauge ${parCellule < 3.5 ? 'orange' : ''}" style="--v:${borne((parCellule - 3.3) / (4.35 - 3.3) * 100)}"><i></i></div></div>
       <span class="a-discret petit">3,3 V vide → 4,35 V pleine${b.mah ? ` · ${nb(b.mah, 0)} mAh consommés` : ''}</span>`;
  return carte('batterie', 'Batterie', corps, { alerte });
}

function carteGps(j) {
  const present = j.statut?.capteurs?.gps;
  const sats = j.mesures?.gps?.satellites; // le nombre de satellites, rien d'autre
  const alerte = mauvais(niveauSujet(j, 'gps'));
  if (!present && sats == null) return carte('satellite', 'GPS', '<div class="a-chiffre gris">—</div><span class="a-discret">Pas de GPS détecté</span>', { alerte });
  const MAX = 16;
  const BON = 8;
  const crans = Array.from({ length: MAX }, (_, i) => `<i class="${i < sats ? `plein${alerte ? ' orange' : ''}` : ''}${i === BON - 1 ? 'seuil' : ''}"></i>`).join('');
  return carte('satellite', 'GPS', `<div class="a-chiffre">${nb(sats, 0)}<small>satellites</small></div>
    <div class="crans">${crans}</div>
    <span class="a-discret petit">${sats >= BON ? 'Assez pour voler' : `Au moins ${BON} avant de voler (retour GPS)`}</span>`, { alerte });
}

function carteProcesseur(j) {
  const s = j.statut || {};
  const alerte = mauvais(niveauSujet(j, 'processeur'));
  const khz = s.cycleUs ? 1000 / s.cycleUs : null;
  return carte('puce', 'Processeur', `<div class="a-rangee proc">
    <div class="a-anneau petit ${alerte ? 'orange' : ''}" style="--v:${borne(s.chargeCpu ?? 0)}"><b>${nb(s.chargeCpu, 0)}%</b></div>
    <div class="a-pile serre"><span><b>${nb(s.tempCpu ?? j.cli?.status?.tempCpu, 0)} °C</b> <span class="a-discret">température</span></span>
      <span><b>${nb(khz, 1)} kHz</b> <span class="a-discret">boucle</span></span>
      <span><b>${nb(j.carte?.frequenceGyro ? j.carte.frequenceGyro / 1000 : null, 1)} kHz</b> <span class="a-discret">gyro</span></span></div></div>`, { alerte });
}

function carteManette(j) {
  const c = j.mesures?.manette?.canaux;
  if (!c?.length) return '';
  const alerte = mauvais(niveauSujet(j, 'manette'));
  const noms = ['R', 'T', 'L', 'G', '1', '2', '3', '4'];
  const titres = ['Roulis', 'Tangage', 'Lacet', 'Gaz', 'Aux 1', 'Aux 2', 'Aux 3', 'Aux 4'];
  const pt = (j.diagnostic?.points || []).find((p) => p.sujet === 'manette');
  return carte('manette', 'Manette', `<div class="a-barres manette">${c.slice(0, 8).map((v, i) => `<i style="--v:${borne((v - 880) / (2120 - 880) * 100, 2)}" data-n="${noms[i]}" title="${titres[i]} ${v}"></i>`).join('')}</div>
    <span class="a-discret petit">${esc(pt?.titre || 'Canaux 1 à 8 (885 à 2115)')}</span>`, { alerte });
}

function carteLiaison(j) {
  const l = j.liaison;
  if (!l) return '';
  const erreurs = (l.refusees || 0) + (l.sansReponse || 0) + (l.crcFaux || 0);
  return carte('onde', 'Liaison USB', `<div class="a-chiffre">${nb(l.recues, 0)}<small>/ ${nb(l.envoyees, 0)} réponses</small></div>
    <div class="a-jauge fine ${erreurs ? 'orange' : ''}" style="--v:${l.envoyees ? (l.recues / l.envoyees) * 100 : 0}"><i></i></div>
    <span class="a-discret petit">${erreurs ? `${erreurs} erreur(s)` : 'aucune erreur'}${l.parasites ? ` · ${l.parasites} octets parasites` : ''}</span>`, { alerte: erreurs > 0 });
}

function htmlPoints(points) {
  if (!points?.length) return '';
  const bons = points.filter((p) => p.niveau === 'ok');
  const autres = points.filter((p) => p.niveau !== 'ok');
  return `<section class="a-pile points"><h2 class="a-etiquette sous-titre">${ico('journal')} Le diagnostic en détail</h2>
    ${autres.map((p) => `<div class="point n-${esc(p.niveau)}">
      <span class="point-icone">${ico(ICONE_SUJET[p.sujet] || 'regle')}</span>
      <div class="a-pile serre"><b>${esc(p.titre)}</b>${p.detail ? `<span class="a-discret">${esc(p.detail)}</span>` : ''}
        ${p.conseil ? `<span class="conseil">${ico('ampoule')} ${esc(p.conseil)}</span>` : ''}</div>
      <span class="point-niveau">${mauvais(p.niveau) ? ico('alerte') : ''}</span>
    </div>`).join('')}
    ${bons.length ? `<h2 class="a-etiquette sous-titre">${ico('ok')} Ce qui va bien</h2>
    <div class="bons">${bons.map((p) => `<div class="bon" title="${esc(p.detail)}">${ico(ICONE_SUJET[p.sujet] || 'ok')}<span>${esc(p.titre)}</span></div>`).join('')}</div>` : ''}
  </section>`;
}

// ---------- onglet Récepteur (barres des canaux, comme Configurator) ----------
const NOMS_CANAUX = ['Roulis', 'Tangage', 'Lacet', 'Gaz'];
const BAS = 800;
const HAUT = 2200; // échelle de Configurator
const pct = (v) => borne((v - BAS) / (HAUT - BAS) * 100);
const diffDe = (j) => { try { return j.cli?.diff ? lireDiff(j.cli.diff) : null; } catch { return null; } };
const setDe = (d, cle) => d?.set?.[cle];

function manches(c) {
  // Mode 2 : gauche = lacet (x) + gaz (y), droite = roulis (x) + tangage (y)
  const pos = (v) => borne((v - 1000) / 1000, 0, 1) * 80 + 10;
  const un = (x, y, mot) => `<svg class="manche" viewBox="0 0 100 100" aria-hidden="true"><rect class="cadre" x="10" y="10" width="80" height="80" rx="10"/>
    <path class="croix" d="M50 10v80M10 50h80"/><circle class="bout" cx="${pos(x)}" cy="${100 - pos(y)}" r="7"/></svg><span class="a-etiquette">${mot}</span>`;
  return `<div class="manches"><div>${un(c[2], c[3], 'Lacet · Gaz')}</div><div>${un(c[0], c[1], 'Roulis · Tangage')}</div></div>`;
}

function htmlRecepteur(j) {
  const c = j.mesures?.manette?.canaux;
  if (!c?.length) return '<div class="a-carte creuse"><p class="a-discret">Canaux non lus dans ce bilan.</p></div>';
  const d = diffDe(j);
  const rx = setDe(d, 'serialrx_provider');
  const carte_ = (j.cli?.diff || '').match(/^map\s+(\S+)/m)?.[1] || 'AETR1234';
  const n = Math.max(8, c.findLastIndex((v) => v !== 1500 && v !== 0) + 1);
  const alerte = mauvais(niveauSujet(j, 'manette'));
  const pt = (j.diagnostic?.points || []).find((p) => p.sujet === 'manette');
  const lignes = c.slice(0, Math.min(n, 16)).map((v, i) => `<div class="canal ${i < 4 && alerte ? 'alerte' : ''}">
      <span>${i < 4 ? NOMS_CANAUX[i] : `AUX ${i - 3}`}</span>
      <div class="canal-barre"><i style="--v:${pct(v)}"></i><em style="left:${pct(1500)}%"></em></div><b>${v}</b></div>`).join('');
  return `<div class="a-grille recepteur">
    <section class="a-carte ${alerte ? 'active' : ''}">
      <div class="a-carte-tete">${ico('manette')}<span class="a-etiquette">Canaux</span></div>
      <div class="canaux">${lignes}</div>
      <span class="a-discret petit">échelle ${BAS} → ${HAUT} µs · trait = 1500 (milieu) · ${esc(pt?.titre || '')}</span>
    </section>
    <div class="a-pile">
      ${carte('manette', 'Manches (mode 2)', manches(c))}
      ${carte('reglages', 'Réglages radio', `<dl class="fiche">
        <dt>Ordre des canaux</dt><dd>${esc(carte_)}</dd>
        <dt>Protocole</dt><dd>${esc(rx || 'par défaut')}</dd>
        <dt>Liaison</dt><dd>${esc((d?.serial || []).filter((p) => p.masque & 64).map((p) => p.port).join(', ') || '—')}</dd></dl>`)}
    </div></div>`;
}

// ---------- onglet Modes (plages AUX, comme Configurator) ----------
function htmlModes(j) {
  const d = diffDe(j);
  const aux = (d?.aux || []).filter((x) => x.fin > x.debut);
  if (!aux.length) return '<div class="a-carte creuse"><p class="a-discret">Aucun mode lu dans les réglages (CLI) de ce bilan.</p></div>';
  const c = j.mesures?.manette?.canaux || [];
  const actifs = new Set(j.statut?.modesNoms || []);
  const BASM = 900;
  const HAUTM = 2100;
  const p = (v) => borne((v - BASM) / (HAUTM - BASM) * 100);
  const parMode = new Map();
  for (const x of aux) { if (!parMode.has(x.nom)) parMode.set(x.nom, []); parMode.get(x.nom).push(x); }
  const sansArm = !parMode.has('ARM');
  return `${sansArm ? `<div class="a-bandeau">${ico('alerte')} Aucun interrupteur ARM : impossible d'armer.</div>` : ''}
    <div class="a-pile modes">${[...parMode].map(([nom, plages]) => {
      const val = (x) => c[x.canal - 1]; // AUX 1 = canal 5
      const dedans = plages.some((x) => val(x) >= x.debut && val(x) < x.fin);
      const on = actifs.has(nom) || (nom !== 'ARM' && dedans);
      return `<section class="mode ${on ? 'on' : ''}">
        <div class="mode-nom"><b>${esc(nom)}</b><span class="a-discret petit">${esc(plages[0].desc || '')}</span></div>
        <div class="a-pile serre">${plages.map((x) => `<div class="plage"><span class="a-pastille">AUX ${x.aux}</span>
          <div class="plage-barre"><i style="left:${p(x.debut)}%;width:${p(x.fin) - p(x.debut)}%"></i>${val(x) ? `<em style="left:${p(val(x))}%" title="position actuelle ${val(x)}"></em>` : ''}</div>
          <span class="a-discret petit">${x.debut}–${x.fin}</span></div>`).join('')}</div>
        <span class="mode-etat">${on ? 'actif' : ''}</span>
      </section>`;
    }).join('')}</div>
    <span class="a-discret petit">barre = plage où le mode s'allume (900 → 2100) · trait = position de l'interrupteur au moment du bilan</span>`;
}

// ---------- onglet Ports (tableau des UART, comme Configurator) ----------
const COLONNES = [
  ['Configuration / MSP', (n) => n === 'MSP'],
  ['Récepteur série', (n) => n === 'RX_SERIAL'],
  ['Télémétrie', (n) => ['FRSKY_HUB', 'HOTT', 'LTM', 'SMARTPORT', 'IBUS', 'MAVLINK'].includes(n)],
  ['Capteur (GPS)', (n) => ['GPS', 'ESC_SENSOR', 'LIDAR_TF'].includes(n)],
  ['Périphériques', (n) => ['VTX_MSP', 'VTX_SMARTAUDIO', 'VTX_TRAMP', 'RCDEVICE', 'FRSKY_OSD', 'BLACKBOX'].includes(n)],
];
function htmlPorts(j) {
  const d = diffDe(j);
  if (!d) return '<div class="a-carte creuse"><p class="a-discret">Réglages (CLI) non lus dans ce bilan.</p></div>';
  const ports = [...d.serial];
  if (!ports.some((x) => x.id === 20)) ports.unshift({ id: 20, port: nomPort(20), masque: 1, fonctions: [{ nom: 'MSP', desc: 'liaison configurateur (défaut)' }] });
  ports.sort((a, b) => (a.id === 20 ? -1 : b.id === 20 ? 1 : a.id - b.id));
  const cellule = (p, test) => {
    const f = p.fonctions.filter((x) => test(x.nom));
    return `<td class="${f.length ? 'oui' : ''}">${f.length ? `${ico('ok')} ${f.map((x) => `<span title="${esc(x.desc)}">${esc(x.nom)}</span>`).join(', ')}` : '<span class="a-discret">—</span>'}</td>`;
  };
  const features = (d.features || []);
  return `<section class="a-carte">
      <div class="a-carte-tete">${ico('prise')}<span class="a-etiquette">Ports série</span></div>
      <div class="tableau"><table class="ports"><thead><tr><th>Port</th>${COLONNES.map(([t]) => `<th>${t}</th>`).join('')}</tr></thead>
      <tbody>${ports.map((p) => `<tr class="${p.masque ? '' : 'vide'}"><th>${esc(p.port)}</th>${COLONNES.map(([, t]) => cellule(p, t)).join('')}</tr>`).join('')}</tbody></table></div>
      <span class="a-discret petit">Lu dans le diff : les ports absents gardent leur réglage par défaut (rien).</span>
    </section>
    ${features.length ? carte('reglages', 'Fonctions (feature)', `<div class="drapeaux">${features.map((f) => `<span class="drapeau ${f.actif ? 'on' : 'off'}">${f.actif ? '' : '−'}${esc(f.nom)}</span>`).join('')}</div>`) : ''}`;
}

// ---------- historique ----------
function courbe(liste, cle, titre, unite, { seuil = null, d = 1 } = {}) {
  const pts = liste.filter((b) => b[cle] != null);
  if (!pts.length) return '';
  const vals = pts.map((b) => b[cle]);
  const haut = Math.max(...vals, seuil ?? 0) * 1.15 || 1;
  const x = (i) => (pts.length === 1 ? 50 : 4 + (i / (pts.length - 1)) * 92);
  const y = (v) => 28 - (v / haut) * 26;
  const trait = pts.map((b, i) => `${i ? 'L' : 'M'}${x(i)} ${y(b[cle])}`).join(' ');
  const dernier = vals[vals.length - 1];
  return `<div class="a-carte creuse mini">
    <div class="a-rangee"><span class="a-etiquette">${titre}</span><b class="mini-val">${nb(dernier, d)} ${unite}</b></div>
    <svg class="a-courbe" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      ${seuil != null ? `<line class="seuil" x1="0" x2="100" y1="${y(seuil)}" y2="${y(seuil)}"/>` : ''}
      ${pts.length > 1 ? `<path class="trait" d="${trait}"/>` : ''}
    </svg>
    <div class="points-courbe">${pts.map((b, i) => `<i style="left:${x(i)}%;top:${(y(b[cle]) / 30) * 100}%" class="${i === pts.length - 1 ? 'dernier' : ''}" title="${quandCourt(b.date)} : ${nb(b[cle], d)} ${unite}"></i>`).join('')}</div>
  </div>`;
}

function htmlHistorique(liste, actif, source, drone) {
  const chrono = [...liste].reverse(); // du plus ancien au plus récent
  return `<section class="a-pile historique">
    <h2 class="a-etiquette sous-titre">${ico('calendrier')} Historique · ${liste.length} bilan${liste.length > 1 ? 's' : ''}</h2>
    <div class="frise">${chrono.map((b) => {
      const v = verdictDe(b.verdict);
      return `<a class="jalon ${b.fichier === actif ? 'on' : ''} ${v.classe}" href="#/d/${source}/${encodeURIComponent(drone)}/${encodeURIComponent(b.fichier)}" title="${esc(b.resume)}">
        ${ico(v.icone)}<span>${quandCourt(b.date)}</span></a>`;
    }).join('')}</div>
    ${chrono.length < 2 ? '<p class="a-discret petit">Une seule mesure pour l\'instant : les courbes se dessinent au fil des bilans.</p>' : ''}
    <div class="a-grille courbes">
      ${courbe(chrono, 'gyroBruit', 'Bruit du gyro', '°/s', { d: 2 })}
      ${courbe(chrono, 'penche', 'Drone penché', '°', { seuil: 25 })}
      ${courbe(chrono, 'satellites', 'Satellites', '', { seuil: 8, d: 0 })}
      ${courbe(chrono, 'temp', 'Température', '°C', { d: 0 })}
    </div>
  </section>`;
}

// ---------- vue : direct (SSE, simulation seulement) ----------
let sse = null;
const CAS = [['normal', 'Normal'], ['crash', 'Après un crash'], ['gps', 'GPS + batterie'], ['reste-en-cli', 'Resté en CLI'], ['muet', 'Muet']];
const ETAPES = [['Contact', /^(Contact|Pas de réponse)/], ['Identité', /^Identit/], ['État', /^État/], ['Mesures', /^Mesures/], ['Réglages', /^Lecture des r/]];
let casChoisi = 'normal';

function vueDirect() {
  vue.innerHTML = `
    <div class="a-rangee entete"><h1 class="a-titre">Bilan en direct</h1></div>
    <section class="a-carte">
      <div class="a-carte-tete">${ico('lancer')}<span class="a-etiquette">Source</span></div>
      <div class="a-bascule" role="group">
        <button class="on" type="button">${ico('simulation')} Simulation</button>
        <button type="button" disabled title="Phase suivante : le port USB n'est pas encore branché à la station">${ico('usb')} Drone USB · bientôt</button>
      </div>
      <span class="a-etiquette">Cas simulé</span>
      <div class="a-rangee" id="cas">${CAS.map(([k, mot]) => `<button type="button" class="a-pastille ${k === casChoisi ? 'on' : ''}" data-cas="${k}">${mot}</button>`).join('')}</div>
      <div class="a-rangee"><button class="a-bouton principal" id="lancer" type="button">${ico('lancer')} Lancer un bilan</button>
        <span class="a-discret" id="chrono"></span></div>
      <div class="etapes" id="etapes">${ETAPES.map(([mot]) => `<div class="etape"><i></i><span>${mot}</span></div>`).join('')}</div>
      <ul class="journal a-discret" id="journal"></ul>
    </section>
    <div id="resultat" class="a-pile"></div>`;
  vue.querySelector('#cas').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cas]');
    if (!b) return;
    casChoisi = b.dataset.cas;
    vue.querySelectorAll('#cas .a-pastille').forEach((x) => x.classList.toggle('on', x === b));
  });
  vue.querySelector('#lancer').addEventListener('click', lancerDirect);
}

function lancerDirect() {
  if (sse) return;
  const bouton = vue.querySelector('#lancer');
  const journal = vue.querySelector('#journal');
  const etapes = [...vue.querySelectorAll('#etapes .etape')];
  const resultat = vue.querySelector('#resultat');
  const chrono = vue.querySelector('#chrono');
  bouton.disabled = true;
  journal.innerHTML = '';
  resultat.innerHTML = '';
  etapes.forEach((e) => e.classList.remove('faite', 'encours'));
  const t0 = Date.now();
  const minuteur = setInterval(() => { chrono.textContent = `${nb((Date.now() - t0) / 1000, 1)} s`; }, 100);
  const finir = () => { clearInterval(minuteur); if (sse) sse.close(); sse = null; bouton.disabled = false; };

  sse = new EventSource(`api/direct?cas=${encodeURIComponent(casChoisi)}`);
  sse.addEventListener('etape', (ev) => {
    const { texte } = JSON.parse(ev.data);
    journal.insertAdjacentHTML('beforeend', `<li>${esc(texte)}</li>`);
    const i = ETAPES.findIndex(([, re]) => re.test(texte));
    if (i >= 0) etapes.forEach((e, k) => { e.classList.toggle('faite', k < i); e.classList.toggle('encours', k === i); });
  });
  sse.addEventListener('fin', (ev) => {
    const { bilan, fichier, drone } = JSON.parse(ev.data);
    finir();
    cache.clear(); // le nouveau bilan doit apparaître dans l'historique
    dessinerEtat(bilan);
    const lu = !!(bilan.carte?.api || bilan.cli?.ok);
    etapes.forEach((e) => { e.classList.remove('encours'); if (lu) e.classList.add('faite'); });
    resultat.innerHTML = htmlBilan(bilan, { nonEnregistre: !fichier })
      + (fichier && drone ? `<p><a class="a-bouton" href="#/d/simulation/${encodeURIComponent(drone)}/${encodeURIComponent(fichier)}">${ico('calendrier')} Voir dans l'historique</a></p>` : '');
  });
  sse.addEventListener('erreur', (ev) => {
    finir();
    resultat.innerHTML = `<div class="a-bandeau">${ico('alerte')} ${esc(JSON.parse(ev.data).texte)}</div>`;
  });
  sse.onerror = () => {
    if (!sse) return; // déjà fini
    finir();
    resultat.innerHTML = `<div class="a-bandeau">${ico('alerte')} Flux coupé (serveur arrêté, ou un bilan déjà en cours).</div>`;
  };
}

route();
