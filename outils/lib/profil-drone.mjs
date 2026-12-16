// Profil d'un drone pour le simulateur, lu depuis un `diff all` Betaflight.
// Module partagé (node + navigateur) : aucun import `node:`.
//
//   diff all ──► profilDepuisDiff() ──► { rates, gaz, angle, camera, osd }
//                                          │
//   simulateur (essai) ──► reglagesCli() ──┴─► differences() ──► texteProposition()  (jamais envoyé au drone)
import { lireDiff } from './betaflight.mjs';
import { ratesDepuisSet, rate } from './rates.mjs';

// ---------- OSD ----------
// Position d'un élément (Betaflight 4.x, osd.h) :
//   bits 0-4 = x (0-31) · bit 10 = 6e bit de x (écrans HD, x jusqu'à 63) · bits 5-9 = y
//   bits 11-13 = profils OSD où l'élément est visible · bits 14-15 = variante d'affichage
export function decoderPosOsd(v) {
  v = Number(v) || 0;
  return { x: (v & 31) | ((v & 1024) >> 5), y: (v >> 5) & 31, profils: (v >> 11) & 7, variante: (v >> 14) & 3 };
}
export function coderPosOsd({ x, y, profils = 0, variante = 0 }) {
  return (x & 31) | ((x << 5) & 1024) | ((y & 31) << 5) | ((profils & 7) << 11) | ((variante & 3) << 14);
}

/** Éléments OSD connus : clé CLI (sans `osd_` ni `_pos`) → nom en français. */
export const ELEMENTS_OSD = {
  rssi: 'RSSI', vbat: 'Tension batterie', crosshairs: 'Viseur', ah_sbar: 'Barres d’horizon', ah: 'Horizon artificiel',
  current: 'Courant', mah_drawn: 'mAh consommés', motor_diag: 'Diagnostic moteurs', craft_name: 'Nom du drone',
  display_name: 'Nom affiché', gps_speed: 'Vitesse GPS', gps_lon: 'Longitude (masquée)', gps_lat: 'Latitude (masquée)',
  gps_sats: 'Satellites', home_dir: 'Flèche maison', home_dist: 'Distance maison', flight_dist: 'Distance volée',
  compass_bar: 'Boussole', altitude: 'Altitude', pid_roll: 'PID roulis', pid_pitch: 'PID tangage', pid_yaw: 'PID lacet',
  debug: 'Debug', power: 'Puissance', pidrate_profile: 'Profils PID / rates', warnings: 'Alertes',
  avg_cell_voltage: 'Tension par cellule', pit_ang: 'Angle tangage', rol_ang: 'Angle roulis', battery_usage: 'Jauge batterie',
  disarmed: 'DISARMED', nheading: 'Cap', up_down_reference: 'Repère haut/bas', ready_mode: 'Mode prêt',
  esc_tmp: 'Température ESC', esc_rpm: 'Tours moteurs', esc_rpm_freq: 'Fréquence moteurs', rtc_date_time: 'Date et heure',
  adjustment_range: 'Ajustements', flip_arrow: 'Flèche turtle', core_temp: 'Température carte', log_status: 'Blackbox',
  stick_overlay_left: 'Manche gauche', stick_overlay_right: 'Manche droit', rate_profile_name: 'Nom profil rates',
  pid_profile_name: 'Nom profil PID', profile_name: 'Nom profil OSD', rcchannels: 'Canaux radio', camera_frame: 'Cadre caméra',
  efficiency: 'Efficacité', total_flights: 'Nombre de vols', link_quality: 'Qualité liaison (LQ)',
  link_tx_power: 'Puissance radio', rssi_dbm: 'RSSI en dBm', rsnr: 'Rapport signal/bruit', tim_1: 'Chrono 1', tim_2: 'Chrono 2',
  throttle: 'Gaz', vtx_channel: 'Canal VTX', g_force: 'Force G', numerical_heading: 'Cap (chiffre)',
  numerical_vario: 'Vario', anti_gravity: 'Anti-gravity', lidar_dist: 'Distance lidar', main_batt_usage: 'Jauge batterie',
};

/** Source d'un chrono OSD (`osd_tim1` / `osd_tim2` = source | précision<<4 | alarme<<8). */
export function decoderChrono(v, defautSource) {
  if (v === undefined || v === '') return { source: defautSource, precision: 0, alarme: 10 };
  const n = Number(v);
  return { source: n & 15, precision: (n >> 4) & 15, alarme: (n >> 8) & 255 };
}
export const SOURCES_CHRONO = ['ON', 'TOTAL_ARMED', 'LAST_ARMED', 'ON_OR_ARMED'];

// ---------- gaz ----------
/** Courbe de gaz Betaflight (thr_mid / thr_expo, table de 11 points interpolée comme rc.c). x et retour : 0…1. */
export function courbeGaz(x, mid = 50, expo = 0) {
  const pt = (i) => {
    const tmp = 10 * i - mid;
    const y = tmp > 0 ? 100 - mid : tmp < 0 ? mid : 1;
    return (10 * mid + (tmp * (100 - expo + (expo * tmp * tmp) / (y * y))) / 10) / 1000;
  };
  const v = Math.min(1, Math.max(0, x)) * 10;
  const i = Math.min(9, Math.floor(v));
  return pt(i) + (v - i) * (pt(i + 1) - pt(i));
}
/** Limite de gaz (`throttle_limit_type` OFF / SCALE / CLIP). */
export function limiteGaz(v, type = 'OFF', pct = 100) {
  const t = String(type).toUpperCase();
  if (t === 'SCALE') return v * pct / 100;
  if (t === 'CLIP') return Math.min(v, pct / 100);
  return v;
}

// ---------- lecture du diff ----------
const nombre = (v, d) => (v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : d);

function versionDe(r) {
  const m = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(r.version || '');
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] || 0)] : null;
}

/**
 * Profil du drone depuis un texte `diff all` (ou `dump`).
 * options.colonnes / options.lignes : taille de l'OSD si connue (ex. `status` → « MSP (53 x 20) »).
 * Une valeur absente du diff = valeur par défaut de Betaflight (notée dans `defauts`).
 */
export function profilDepuisDiff(texte, options = {}) {
  const r = lireDiff(texte);
  const v = versionDe(r);
  const v45 = !v || v[0] > 4 || (v[0] === 4 && v[1] >= 5);
  const rp = r.rateprofils[r.rateprofilActif] || {};
  const pp = r.profils[r.profilActif] || {};
  const m = r.set;
  const defauts = [];
  const lire = (src, cle, d) => { if (src[cle] === undefined) { defauts.push(cle); return d; } return src[cle]; };

  // rates (rateprofile actif)
  const rates = ratesDepuisSet({ ...rp, rates_type: rp.rates_type || m.rates_type });
  for (const k of ['rates_type', 'roll_rc_rate', 'roll_srate', 'roll_expo', 'pitch_rc_rate', 'pitch_srate', 'pitch_expo', 'yaw_rc_rate', 'yaw_srate', 'yaw_expo']) if (rp[k] === undefined) defauts.push(k);
  const max = {};
  for (const ax of ['roll', 'pitch', 'yaw']) max[ax] = Math.round(rate(rates.type, 1, rates[ax]));

  // gaz (rateprofile)
  const gaz = {
    mid: nombre(lire(rp, 'thr_mid', 50), 50),
    expo: nombre(lire(rp, 'thr_expo', 0), 0),
    limiteType: String(lire(rp, 'throttle_limit_type', 'OFF')).toUpperCase(),
    limitePct: nombre(lire(rp, 'throttle_limit_percent', 100), 100),
  };

  // angle (profil PID) : `angle_limit` depuis 4.5 (défaut 60), `level_angle_limit` avant (défaut 55)
  const cleLimite = v45 ? 'angle_limit' : 'level_angle_limit';
  const angle = {
    limite: nombre(lire(pp, cleLimite, v45 ? 60 : 55), v45 ? 60 : 55),
    cleLimite,
    smallAngle: nombre(lire(m, 'small_angle', 25), 25),
  };

  // caméra : Betaflight ne connaît pas l'inclinaison physique (vis sur le cadre).
  // `fpv_mix_degrees` = compensation logicielle, active seulement avec le mode FPV ANGLE MIX.
  const camera = {
    fpvMix: nombre(lire(m, 'fpv_mix_degrees', 0), 0),
    modeFpvMix: r.aux.some((x) => x.modeId === 30 && x.fin > x.debut),
    inclinaison: null, // à mesurer sur le drone ; le simulateur garde la sienne
  };

  // OSD
  const elements = [];
  let maxX = 0;
  const profilOsd = nombre(m.osd_profile, 1);
  for (const [cle, val] of Object.entries(m)) {
    const mm = /^osd_(.+)_pos$/.exec(cle);
    if (!mm) continue;
    const p = decoderPosOsd(val);
    const visible = (p.profils & (1 << (profilOsd - 1))) !== 0;
    if (visible) maxX = Math.max(maxX, p.x);
    elements.push({ cle: mm[1], nom: ELEMENTS_OSD[mm[1]] || mm[1], x: p.x, y: p.y, visible, variante: p.variante, brut: Number(val) });
  }
  const hd = options.colonnes ? options.colonnes > 30 : maxX > 29 || /MSP/i.test(m.osd_displayport_device || '');
  const osd = {
    colonnes: options.colonnes || (hd ? 53 : 30),
    lignes: options.lignes || (hd ? 20 : 16),
    profil: profilOsd,
    elements,
    chrono1: decoderChrono(m.osd_tim1, 0),
    chrono2: decoderChrono(m.osd_tim2, 1),
  };

  return {
    format: 1,
    version: r.version, carte: r.carte, versionNum: v,
    nom: m.craft_name || m.name || null,
    rateprofil: r.rateprofilActif, pidprofil: r.profilActif,
    rates: { ...rates, max },
    gaz, angle, camera, osd,
    defauts,
  };
}

/** Taille de l'OSD lue dans la sortie `status` (« OSD: MSP (53 x 20) »). */
export function tailleOsdDepuisStatus(osdTexte) {
  const m = /(\d+)\s*x\s*(\d+)/.exec(String(osdTexte || ''));
  return m ? { colonnes: Number(m[1]), lignes: Number(m[2]) } : {};
}

// ---------- proposition de commandes CLI ----------
/** Réglages au format CLI, rangés par section, depuis un objet de la forme du profil. */
export function reglagesCli(p) {
  const rp = {
    rates_type: String(p.rates.type).toUpperCase(),
  };
  for (const ax of ['roll', 'pitch', 'yaw']) {
    rp[`${ax}_rc_rate`] = Math.round(p.rates[ax].rc);
    rp[`${ax}_srate`] = Math.round(p.rates[ax].srate);
    rp[`${ax}_expo`] = Math.round(p.rates[ax].expo);
  }
  rp.thr_mid = Math.round(p.gaz.mid);
  rp.thr_expo = Math.round(p.gaz.expo);
  rp.throttle_limit_type = String(p.gaz.limiteType).toUpperCase();
  rp.throttle_limit_percent = Math.round(p.gaz.limitePct);
  return {
    master: { small_angle: Math.round(p.angle.smallAngle), fpv_mix_degrees: Math.round(p.camera.fpvMix ?? 0) },
    profile: { [p.angle.cleLimite || 'angle_limit']: Math.round(p.angle.limite) },
    rateprofile: rp,
  };
}

/** Liste des changements entre deux jeux de réglages CLI. */
export function differences(avant, apres) {
  const out = [];
  for (const section of ['master', 'profile', 'rateprofile']) {
    for (const [cle, val] of Object.entries(apres[section] || {})) {
      const a = avant[section]?.[cle];
      if (String(a) !== String(val)) out.push({ section, cle, avant: a, apres: val });
    }
  }
  return out;
}

/**
 * Texte à coller dans l'onglet CLI de Betaflight. Ne contient JAMAIS `save` : Luca le tape lui-même.
 * meta : { drone, date, rateprofil, pidprofil, notes: [] }
 */
export function texteProposition(diffs, meta = {}) {
  const l = [];
  l.push(`# Proposition Issuru - ${meta.drone || 'drone'} - ${meta.date || ''}`.trim());
  l.push('# Essayee dans le simulateur. Rien n\'a ete envoye au drone.');
  l.push('# 1. Relire chaque ligne.  2. Coller dans l\'onglet CLI de Betaflight.');
  l.push('# 3. Verifier, puis taper save soi-meme (le drone redemarre).');
  l.push('');
  const parSection = (s) => diffs.filter((d) => d.section === s);
  const bloc = (titre, entete, liste) => {
    if (!liste.length) return;
    l.push(`# ${titre}`);
    if (entete) l.push(entete);
    // commentaire sur sa propre ligne : le CLI Betaflight lirait « # … » comme une partie de la valeur
    for (const d of liste) l.push(`# ${d.cle} : ${d.avant ?? 'defaut'} -> ${d.apres}`, `set ${d.cle} = ${d.apres}`);
    l.push('');
  };
  bloc('Reglages generaux', null, parSection('master'));
  bloc(`Profil PID ${meta.pidprofil ?? 0}`, `profile ${meta.pidprofil ?? 0}`, parSection('profile'));
  bloc(`Profil de rates ${meta.rateprofil ?? 0}`, `rateprofile ${meta.rateprofil ?? 0}`, parSection('rateprofile'));
  if (!diffs.length) l.push('# Aucun changement de reglage Betaflight.', '');
  for (const n of meta.notes || []) l.push(`# ${n}`);
  if (meta.notes?.length) l.push('');
  l.push('# (pas de save ici : c\'est toi qui le tapes)');
  return l.join('\n') + '\n';
}
