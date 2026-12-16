// Lecture d'un `diff all` / `dump` Betaflight — module partagé (node + navigateur).
import { ratesDepuisSet, rate } from './rates.mjs';

export const FONCTIONS_SERIE = [
  [1, 'MSP', 'liaison configurateur / OSD DJI (MSP)'],
  [2, 'GPS', 'GPS'],
  [4, 'FRSKY_HUB', 'télémétrie FrSky Hub'],
  [8, 'HOTT', 'télémétrie HoTT'],
  [16, 'LTM', 'télémétrie LTM'],
  [32, 'SMARTPORT', 'télémétrie SmartPort'],
  [64, 'RX_SERIAL', 'récepteur radio (ELRS, CRSF, SBUS…)'],
  [128, 'BLACKBOX', 'blackbox série'],
  [512, 'MAVLINK', 'MAVLink'],
  [1024, 'ESC_SENSOR', 'télémétrie ESC'],
  [2048, 'VTX_SMARTAUDIO', 'VTX SmartAudio'],
  [4096, 'IBUS', 'télémétrie iBus'],
  [8192, 'VTX_TRAMP', 'VTX Tramp'],
  [16384, 'RCDEVICE', 'caméra RunCam (RCDevice)'],
  [32768, 'LIDAR_TF', 'lidar TF'],
  [65536, 'FRSKY_OSD', 'OSD FrSky'],
  [131072, 'VTX_MSP', 'VTX MSP (DJI O3/O4, Walksnail, HDZero)'],
];

export function nomPort(id) {
  id = Number(id);
  if (id >= 0 && id <= 9) return `UART${id + 1}`;
  if (id === 20) return 'USB (VCP)';
  if (id === 30) return 'SOFTSERIAL1';
  if (id === 31) return 'SOFTSERIAL2';
  if (id === 40) return 'LPUART1';
  return `port ${id}`;
}

export const MODES = {
  0: ['ARM', 'armement — lance les moteurs'],
  1: ['ANGLE', 'mode stabilisé (auto-niveau)'],
  2: ['HORIZON', 'stabilisé + flips possibles'],
  4: ['ANTI GRAVITY', 'anti-gravity'],
  5: ['MAG', 'maintien cap'],
  6: ['HEADFREE', 'sans tête'],
  12: ['PASSTHRU', 'passthrough'],
  13: ['BEEPER', 'bip pour retrouver le drone'],
  15: ['LEDLOW', 'LED éteintes'],
  19: ['OSD DISABLE', 'masque l’OSD'],
  20: ['TELEMETRY', 'télémétrie'],
  26: ['BLACKBOX', 'enregistrement blackbox'],
  27: ['FAILSAFE', 'déclenche le failsafe'],
  28: ['AIRMODE', 'airmode (garde le contrôle gaz à zéro)'],
  29: ['3D', 'mode 3D (moteurs réversibles)'],
  30: ['FPV ANGLE MIX', 'mixage angle caméra'],
  31: ['BLACKBOX ERASE', 'efface la blackbox'],
  32: ['CAMERA CONTROL 1', 'bouton caméra 1'],
  33: ['CAMERA CONTROL 2', 'bouton caméra 2'],
  34: ['CAMERA CONTROL 3', 'bouton caméra 3'],
  35: ['FLIP OVER AFTER CRASH', 'turtle : retourne le drone après un crash'],
  36: ['PREARM', 'pré-armement (sécurité en 2 étapes)'],
  37: ['BEEP GPS COUNT', 'bip nombre de satellites'],
  39: ['VTX PIT MODE', 'VTX en pit (puissance mini)'],
  40: ['USER1', 'sortie utilisateur 1'],
  41: ['USER2', 'sortie utilisateur 2'],
  44: ['PID AUDIO', 'PID audio'],
  45: ['PARALYZE', 'paralyse (anti-vol)'],
  46: ['GPS RESCUE', 'retour GPS'],
  47: ['ACRO TRAINER', 'acro trainer (limite l’inclinaison)'],
  48: ['VTX CONTROL DISABLE', 'bloque le contrôle VTX'],
  49: ['LAUNCH CONTROL', 'départ de course'],
  50: ['MSP OVERRIDE', 'MSP override'],
  51: ['STICK COMMANDS DISABLE', 'désactive les commandes manches'],
  52: ['BEEPER MUTE', 'coupe le bip'],
  53: ['READY', 'prêt'],
  54: ['LAP TIMER', 'chrono tours'],
};

/** Découpe un texte `diff all` en structure. */
export function lireDiff(texte) {
  const r = {
    version: null, carte: null, features: [], serial: [], aux: [], set: {},
    profils: {}, rateprofils: {}, profilActif: 0, rateprofilActif: 0, autres: [],
  };
  let cible = r.set;
  for (const brut of String(texte).split(/\r?\n/)) {
    const l = brut.trim();
    if (!l) continue;
    let m;
    if ((m = l.match(/^#\s*(Betaflight\s*\/.*)$/i))) { r.version = m[1]; continue; }
    if (l.startsWith('#')) continue;
    if ((m = l.match(/^board_name\s+(\S+)/))) { r.carte = m[1]; continue; }
    if ((m = l.match(/^feature\s+(-?)(\S+)/))) { r.features.push({ nom: m[2], actif: !m[1] }); continue; }
    if ((m = l.match(/^serial\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)/))) {
      const masque = Number(m[2]);
      r.serial.push({
        id: Number(m[1]), port: nomPort(m[1]), masque,
        fonctions: FONCTIONS_SERIE.filter(([v]) => masque & v).map(([, n, d]) => ({ nom: n, desc: d })),
      });
      continue;
    }
    if ((m = l.match(/^aux\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)(?:\s+(\d+))?(?:\s+(\d+))?/))) {
      const mode = Number(m[2]);
      const [nom, desc] = MODES[mode] || [`mode ${mode}`, ''];
      r.aux.push({
        index: Number(m[1]), modeId: mode, nom, desc,
        aux: Number(m[3]) + 1, canal: Number(m[3]) + 5, debut: Number(m[4]), fin: Number(m[5]),
      });
      continue;
    }
    if ((m = l.match(/^profile\s+(\d+)/))) { r.profilActif = Number(m[1]); cible = r.profils[m[1]] ??= {}; continue; }
    if ((m = l.match(/^rateprofile\s+(\d+)/))) { r.rateprofilActif = Number(m[1]); cible = r.rateprofils[m[1]] ??= {}; continue; }
    if ((m = l.match(/^set\s+(\S+)\s*=\s*(.*)$/))) { cible[m[1]] = m[2].trim(); continue; }
    if (/^(diff|dump|batch|save|defaults)\b/.test(l)) continue;
    r.autres.push(l);
  }
  return r;
}

/** Tous les `set` vus (maître + profils), pour retrouver une clé où qu'elle soit. */
function tout(r) {
  const o = { ...r.set };
  for (const p of Object.values(r.profils)) Object.assign(o, p);
  for (const p of Object.values(r.rateprofils)) Object.assign(o, p);
  return o;
}

/** Explication + alertes. Renvoie { resume, ports, modes, rates, alertes[] }. */
export function expliquer(r) {
  const s = tout(r);
  const rp = r.rateprofils[r.rateprofilActif] || r.rateprofils[0] || {};
  const rates = ratesDepuisSet({ ...rp, rates_type: rp.rates_type || s.rates_type });
  const ratesMax = {};
  for (const ax of ['roll', 'pitch', 'yaw']) ratesMax[ax] = Math.round(rate(rates.type, 1, rates[ax]));

  const alertes = [];
  const a = (niveau, texte) => alertes.push({ niveau, texte });
  const fonctions = r.serial.flatMap((p) => p.fonctions.map((f) => f.nom));
  const modesNoms = r.aux.map((x) => x.nom);

  if (!modesNoms.includes('ARM')) a('rouge', "Aucun mode ARM sur un interrupteur : impossible d'armer (onglet Modes).");
  const rx = s.serialrx_provider;
  const rxSerie = r.serial.some((p) => p.masque & 64);
  if (!rxSerie && !/SPI/i.test(s.rx_spi_protocol || '')) a('rouge', "Aucun port en RX_SERIAL : le récepteur n'est relié à rien (onglet Ports). Sauf récepteur SPI intégré.");
  if (rxSerie && !rx) a('info', 'serialrx_provider absent du diff = valeur par défaut de la carte (souvent CRSF). Vérifie qu\'il correspond à ton récepteur.');
  const sa = s.small_angle !== undefined ? Number(s.small_angle) : 25;
  if (sa <= 25) a('info', `small_angle = ${sa}° : le drone refuse d'armer s'il penche plus de ${sa}°.`);
  const proto = s.motor_pwm_protocol || 'DSHOT600 (défaut)';
  if (s.motor_pwm_protocol && !/DSHOT/i.test(s.motor_pwm_protocol)) a('orange', `Protocole moteurs ${s.motor_pwm_protocol} : le DShot est conseillé (plus précis, permet le RPM filter).`);
  const bidir = (s.dshot_bidir || 'OFF').toUpperCase() === 'ON';
  if (!bidir) a('orange', "DShot bidirectionnel désactivé : pas de filtre RPM → plus de vibrations possibles (vérifie que tes ESC le supportent).");
  if (bidir && s.motor_poles && Number(s.motor_poles) !== 14) a('info', `motor_poles = ${s.motor_poles} : vérifie (compte les aimants de la cloche ; 14 sur la plupart des moteurs 5").`);
  if (fonctions.includes('VTX_MSP') || fonctions.includes('MSP')) {
    if (!r.features.some((f) => f.nom === 'OSD' && f.actif) && !s.osd_displayport_device) a('info', "Port MSP/VTX_MSP présent : pour l'OSD DJI/Walksnail, mets osd_displayport_device = MSP.");
  }
  if (s.failsafe_procedure && s.failsafe_procedure.toUpperCase() === 'AUTO-LAND') a('orange', 'Failsafe en AUTO-LAND : vérifie failsafe_throttle (descente). DROP est plus simple et plus sûr pour débuter.');
  if (s.failsafe_procedure && s.failsafe_procedure.toUpperCase() === 'GPS-RESCUE' && !fonctions.includes('GPS')) a('rouge', 'Failsafe GPS-RESCUE sans port GPS : le retour ne peut pas marcher.');
  if (!modesNoms.includes('FLIP OVER AFTER CRASH')) a('info', 'Pas de mode turtle (FLIP OVER AFTER CRASH) : pratique pour se retourner après un crash.');
  if (!modesNoms.includes('BEEPER')) a('info', 'Pas de mode BEEPER : utile pour retrouver le drone dans l\'herbe.');
  if (s.yaw_motors_reversed === 'ON') a('info', 'yaw_motors_reversed = ON (props out) : les hélices doivent tourner « vers l\'extérieur ».');
  if (Number(s.vbat_max_cell_voltage || 430) < 420) a('orange', 'vbat_max_cell_voltage bas : la détection du nombre de cellules peut se tromper.');
  for (const x of r.aux) if (x.fin - x.debut >= 1000 && x.nom === 'ARM') a('rouge', `ARM sur toute la course de AUX${x.aux} : il armerait tout le temps.`);
  const chevauche = r.aux.filter((x) => x.nom === 'ANGLE' || x.nom === 'HORIZON');
  if (chevauche.length === 0) a('info', 'Ni ANGLE ni HORIZON : le drone vole en ACRO seulement (pas d\'auto-niveau).');

  const actives = r.features.filter((f) => f.actif).map((f) => f.nom);
  return {
    resume: { version: r.version, carte: r.carte, protocole: proto, bidir, featuresActives: actives, featuresCoupees: r.features.filter((f) => !f.actif).map((f) => f.nom) },
    ports: r.serial.filter((p) => p.masque).map((p) => ({ port: p.port, fonctions: p.fonctions })),
    modes: r.aux.filter((x) => x.fin > x.debut).map((x) => ({ nom: x.nom, desc: x.desc, aux: x.aux, canal: x.canal, debut: x.debut, fin: x.fin })),
    rates: { ...rates, max: ratesMax },
    alertes,
  };
}
