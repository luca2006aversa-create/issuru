// Station Issuru — couche 2 (protocoles). PUR : marche dans Node ET dans le navigateur (aucun import `node:`).
// Numéros des messages MSP de Betaflight + décodage des réponses en objets simples (unités en clair).
// Faits : station/references/betaflight-protocole.md §2 à §4 (on reprend les faits, pas le code GPL).
// Vie privée : la latitude et la longitude du GPS ne sont JAMAIS lues (octets sautés).
// L'identifiant unique (UID) de la carte n'est jamais rendu : seulement une empreinte courte.

/** Numéros des messages MSP utiles à la station. */
export const MSP = Object.freeze({
  API_VERSION: 1, FC_VARIANT: 2, FC_VERSION: 3, BOARD_INFO: 4, BUILD_INFO: 5, NAME: 10,
  REBOOT: 68, OSD_CONFIG: 84, SET_OSD_CONFIG: 85,
  STATUS: 101, RAW_IMU: 102, MOTOR: 104, RC: 105, RAW_GPS: 106, COMP_GPS: 107, ATTITUDE: 108,
  ALTITUDE: 109, ANALOG: 110, BOXNAMES: 116, BOXIDS: 119, BATTERY_STATE: 130, STATUS_EX: 150, UID: 160,
  SET_RAW_RC: 200, ACC_CALIBRATION: 205, MAG_CALIBRATION: 206, SET_MOTOR: 214, EEPROM_WRITE: 250,
});

/** Liste blanche : les SEULES commandes envoyées sans accord. Elles ne font que lire.
 *  Attention : un petit numéro n'est pas forcément une lecture (REBOOT = 68, SET_OSD_CONFIG = 85). */
export const LECTURE = new Set([
  MSP.API_VERSION, MSP.FC_VARIANT, MSP.FC_VERSION, MSP.BOARD_INFO, MSP.BUILD_INFO, MSP.NAME, MSP.OSD_CONFIG,
  MSP.STATUS, MSP.RAW_IMU, MSP.MOTOR, MSP.RC, MSP.RAW_GPS, MSP.COMP_GPS, MSP.ATTITUDE, MSP.ALTITUDE,
  MSP.ANALOG, MSP.BOXNAMES, MSP.BOXIDS, MSP.BATTERY_STATE, MSP.STATUS_EX, MSP.UID,
]);

const decodeurTexte = new TextDecoder();
const encodeurTexte = new TextEncoder();

/** Lit une réponse MSP (petit-boutiste). Rend null quand les octets manquent (vieille version, réponse courte). */
export class Lecteur {
  constructor(octets) {
    this.o = octets instanceof Uint8Array ? octets : Uint8Array.from(octets || []);
    this.v = new DataView(this.o.buffer, this.o.byteOffset, this.o.byteLength);
    this.i = 0;
  }
  get reste() { return Math.max(0, this.o.length - this.i); }
  _lire(n, f) { if (this.i + n > this.o.length) return null; const x = f(this.i); this.i += n; return x; }
  u8() { return this._lire(1, (i) => this.o[i]); }
  u16() { return this._lire(2, (i) => this.v.getUint16(i, true)); }
  i16() { return this._lire(2, (i) => this.v.getInt16(i, true)); }
  u32() { return this._lire(4, (i) => this.v.getUint32(i, true)); }
  i32() { return this._lire(4, (i) => this.v.getInt32(i, true)); }
  texte(n) { return this._lire(n, (i) => decodeurTexte.decode(this.o.subarray(i, i + n)).replace(/\0+$/, '')); }
  pstring() { const n = this.u8(); return n === null ? null : this.texte(n); }
  sauter(n) { this.i += n; return this; }
}

/** Fabrique une charge utile MSP (pour le faux drone et, plus tard, les réglages). */
export class Ecrivain {
  constructor() { this.t = []; }
  u8(x) { this.t.push(x & 0xFF); return this; }
  u16(x) { this.t.push(x & 0xFF, (x >>> 8) & 0xFF); return this; }
  i16(x) { return this.u16(x & 0xFFFF); }
  u32(x) { this.t.push(x & 0xFF, (x >>> 8) & 0xFF, (x >>> 16) & 0xFF, (x >>> 24) & 0xFF); return this; }
  i32(x) { return this.u32(x >>> 0); }
  octets(tab) { for (const o of tab) this.t.push(o & 0xFF); return this; }
  texte(s) { return this.octets(encodeurTexte.encode(s)); }
  pstring(s) { const b = encodeurTexte.encode(s); return this.u8(b.length).octets(b); }
  fini() { return Uint8Array.from(this.t); }
}

// --- Drapeaux d'armement (raisons pour lesquelles le drone refuse d'armer) ---
const DRAPEAUX_COMMUNS = ['NOGYRO', 'FAILSAFE', 'RXLOSS', 'NOT_DISARMED', 'BOXFAILSAFE', 'RUNAWAY', 'CRASH', 'THROTTLE',
  'ANGLE', 'BOOTGRACE', 'NOPREARM', 'LOAD', 'CALIB', 'CLI', 'CMS', 'BST', 'MSP', 'PARALYZE', 'GPS', 'RESCUE_SW',
  'DSHOT_TELEM', 'REBOOT_REQD', 'DSHOT_BBANG', 'NO_ACC_CAL', 'MOTOR_PROTO']; // bits 0 à 24 : 4.5 et master
const DRAPEAUX_MASTER = ['FLIP_SWITCH', 'ALT_HOLD_SW', 'POS_HOLD_SW', 'AUTOPILOT_SW', 'ARM_SWITCH']; // bits 25 à 29 (30 drapeaux)
// Noms vus dans le CLI ou d'autres versions → nom de la station.
const ALIAS_DRAPEAUX = {
  ARMSWITCH: 'ARM_SWITCH', RESC: 'RESCUE_SW', RPMFILTER: 'DSHOT_TELEM', REBOOT_REQUIRED: 'REBOOT_REQD',
  DSHOT_BITBANG: 'DSHOT_BBANG', ACC_CALIBRATION: 'NO_ACC_CAL', MOTOR_PROTOCOL: 'MOTOR_PROTO', CRASHFLIP: 'FLIP_SWITCH',
  BADRX: 'NOT_DISARMED', BAD_RX_RECOVERY: 'NOT_DISARMED', // anciens noms du bit 3
};

/**
 * Échelle de l'accéléro de MSP_RAW_IMU = valeur brute pour 1 g (vérifié dans le code, 01/12/2026).
 * Betaflight 4.5 et master envoient la mesure SANS la diviser : 1 g = 2048 pour les capteurs courants
 * (ICM42688P, BMI270, MPU6000…) ; le Configurator divise lui aussi par 2048.
 * Avant 4.5 (API < 1.46), msp.c divisait encore (« hack scale ») : 512 par g (256 pour de très vieux capteurs).
 * On garde 2048 si la mesure au repos est plausible (0,5 à 2 g), pour ne pas cacher un capteur
 * abîmé ; sinon on cherche l'échelle qui donne ~1 g. null = que des zéros (capteur muet).
 */
export const ECHELLE_ACC = 2048;
export function echelleAcc(normeBrute) {
  if (!(normeBrute > 0)) return null;
  const g = normeBrute / ECHELLE_ACC;
  if (g > 0.5 && g < 2) return ECHELLE_ACC;
  for (const e of [512, 1024, 4096, 256]) {
    const x = normeBrute / e;
    if (x > 0.85 && x < 1.15) return e;
  }
  return ECHELLE_ACC; // rien de plausible : on garde 2048 et le diagnostic signale la valeur
}

/** Échelle attendue de l'accéléro d'après la version de l'API MSP (« 1.46 » → 2048). null = inconnue. */
export function echelleAccAttendue(api) {
  const m = /^1\.(\d+)$/.exec(String(api ?? ''));
  if (!m) return null;
  return Number(m[1]) >= 46 ? [ECHELLE_ACC] : [512, 256];
}

/**
 * Échelle du gyro de MSP_RAW_IMU = valeur brute pour 1 °/s. D'après le code de Betaflight (msp.c,
 * gyroRateDps), c'est la vitesse en pas du capteur réglé à ±2000 °/s : 32768 / 2000 ≈ 16,4 par °/s.
 * Le Configurator, lui, multiplie par 4 / 16,4 (4 fois plus).
 * HYPOTHÈSE à vérifier sur le vrai drone : le tourner d'un quart de tour à la main
 * et comparer avec le cap de MSP_ATTITUDE (station/etat.md).
 */
export const ECHELLE_GYRO = 16.4;

/** Nom d'un bit, d'après le NOMBRE de drapeaux annoncé par la carte (26 en 4.5, 30 en master). */
export function nomDrapeau(bit, nombre) {
  if (nombre && bit === nombre - 1) return 'ARM_SWITCH'; // toujours le dernier
  if (bit < DRAPEAUX_COMMUNS.length) return DRAPEAUX_COMMUNS[bit];
  // Bits ajoutés après 4.5 : dans l'ordre du master, quel que soit le nombre annoncé.
  if (bit >= 25 && (!nombre || bit < nombre - 1) && DRAPEAUX_MASTER[bit - 25]) return DRAPEAUX_MASTER[bit - 25];
  return `BIT${bit}`;
}

export function nomsDrapeaux(masque, nombre) {
  const noms = [];
  for (let b = 0; b < 32; b++) if ((masque >>> b) & 1) noms.push(nomDrapeau(b, nombre));
  return noms;
}

export function normaliserDrapeau(nom) {
  const n = String(nom).trim().toUpperCase();
  return ALIAS_DRAPEAUX[n] || n;
}

const ETATS_BATTERIE = ['ok', 'faible', 'critique', 'absente', 'démarrage'];

/** Décodeurs : réponse MSP (Uint8Array) → objet. null si la réponse est trop courte. */
export const decoder = {
  apiVersion(d) {
    const l = new Lecteur(d);
    const protocole = l.u8(), majeur = l.u8(), mineur = l.u8();
    return mineur === null ? null : { protocole, majeur, mineur, texte: `${majeur}.${mineur}` };
  },

  variante(d) { return new Lecteur(d).texte(4); }, // « BTFL » pour Betaflight

  versionFc(d) {
    const l = new Lecteur(d);
    const a = l.u8(), b = l.u8(), c = l.u8();
    if (c === null) return null;
    const calver = a >= 25; // master : année - 2000, mois, correctif (ex. 2026.6.2) ; 4.5 : 4.5.1
    let texte = calver ? `${2000 + a}.${b}.${c}` : `${a}.${b}.${c}`;
    const ps = l.reste ? l.pstring() : null; // master ajoute le texte complet (ex. « 2026.6.2 »)
    if (ps && /^[\x20-\x7e]+$/.test(ps)) texte = ps;
    return { texte, calver, nombres: [a, b, c] };
  },

  infoCarte(d) {
    const l = new Lecteur(d);
    const id = l.texte(4), revision = l.u16(), type = l.u8(), capacites = l.u8();
    const cible = l.pstring(), nomCarte = l.pstring(), fabricant = l.pstring();
    l.sauter(32); // signature de la carte : 32 octets (vérifié dans le code), jamais gardée
    const mcu = l.u8(), etatConfig = l.u8(), frequenceGyro = l.u16(), problemes = l.u32();
    const nbSpi = l.u8(), nbI2c = l.u8();
    if (id === null) return null;
    return {
      id, revision, type, capacites, cible, nomCarte: nomCarte || null, fabricant: fabricant || null,
      mcu, etatConfig, frequenceGyro, nbSpi, nbI2c,
      problemes: problemes === null ? null
        : { accNonCalibre: !!(problemes & 1), moteursSansProtocole: !!(problemes & 2), masque: problemes },
    };
  },

  infoBuild(d) {
    const l = new Lecteur(d);
    const date = l.texte(11), heure = l.texte(8), git = l.texte(7);
    return date === null ? null : { date, heure, git };
  },

  nom(d) { return decodeurTexte.decode(d).replace(/\0+$/, '').trim(); },

  /** STATUS_EX (ex = true) ou STATUS (101, ex = false). */
  statut(d, ex = true) {
    const l = new Lecteur(d);
    const cycleUs = l.u16(), erreursI2c = l.u16(), bits = l.u16(), modes0 = l.u32();
    const profilPid = l.u8(), chargeCpu = l.u16();
    if (chargeCpu === null) return null;
    let nbProfilsPid = null, profilRates = null;
    if (ex) { nbProfilsPid = l.u8(); profilRates = l.u8(); } else l.sauter(2);
    const modesActifs = []; // numéros = rang dans BOXNAMES
    for (let b = 0; b < 32; b++) if ((modes0 >>> b) & 1) modesActifs.push(b);
    const nModes = l.u8();
    for (let k = 0; nModes !== null && k < (nModes & 0x0F); k++) {
      const o = l.u8();
      if (o === null) break;
      for (let b = 0; b < 8; b++) if ((o >> b) & 1) modesActifs.push(32 + k * 8 + b);
    }
    const nbDrapeaux = l.u8(), masque = l.u32(), etat = l.u8(), temp = l.u16();
    return {
      cycleUs, erreursI2c,
      capteurs: {
        acc: !!(bits & 1), baro: !!(bits & 2), mag: !!(bits & 4), gps: !!(bits & 8), sonar: !!(bits & 16), gyro: !!(bits & 32),
        fluxOptique: !!(bits & 64), pitot: !!(bits & 128), // master seulement
      },
      modesActifs, profilPid, chargeCpu, nbProfilsPid, profilRates,
      drapeaux: masque === null ? null : { nombre: nbDrapeaux, masque, noms: nomsDrapeaux(masque, nbDrapeaux) },
      redemarrageRequis: etat === null ? null : !!(etat & 1),
      tempCpu: temp || null, // 0 = pas de mesure
    };
  },

  /**
   * Accéléro BRUT (2048 par g en 4.5 et master, 512 avant → voir echelleAcc),
   * gyro en °/s (÷ ECHELLE_GYRO : hypothèse à vérifier sur le vrai drone), mag brut.
   */
  imu(d) {
    const l = new Lecteur(d);
    const v = Array.from({ length: 9 }, () => l.i16());
    if (v[5] === null) return null;
    return {
      accBrut: v.slice(0, 3),
      gyro: v.slice(3, 6).map((x) => x / ECHELLE_GYRO),
      mag: v[8] === null ? null : v.slice(6, 9),
    };
  },

  attitude(d) {
    const l = new Lecteur(d);
    const r = l.i16(), p = l.i16(), c = l.i16();
    return c === null ? null : { roulis: r / 10, tangage: p / 10, cap: c };
  },

  /** Canaux en µs : 0 roulis, 1 tangage, 2 lacet, 3 gaz, puis AUX1… */
  rc(d) {
    const l = new Lecteur(d);
    const canaux = [];
    while (l.reste >= 2) canaux.push(l.u16());
    return canaux;
  },

  analogique(d) {
    const l = new Lecteur(d);
    const v10 = l.u8(), mah = l.u16(), rssi = l.u16(), a100 = l.i16(), v100 = l.u16();
    if (a100 === null) return null;
    return { tension: v100 !== null ? v100 / 100 : v10 / 10, mah, rssi: Math.round((rssi / 1023) * 100), courant: a100 / 100 };
  },

  batterie(d) {
    const l = new Lecteur(d);
    const cellules = l.u8(), capacite = l.u16(), v10 = l.u8(), mah = l.u16(), a100 = l.i16(), etat = l.u8(), v100 = l.u16();
    if (etat === null) return null;
    return {
      cellules, capacite, mah, courant: a100 / 100,
      tension: v100 !== null ? v100 / 100 : v10 / 10,
      etat: ETATS_BATTERIE[etat] || `état ${etat}`, etatCode: etat,
    };
  },

  /** GPS SANS position : la latitude et la longitude sont sautées, jamais lues. */
  gps(d) {
    const l = new Lecteur(d);
    const fix = l.u8(), satellites = l.u8();
    l.sauter(8); // latitude + longitude : jetées exprès (règle vols-gps)
    l.sauter(6); // altitude, vitesse, cap : inutiles au bilan
    const pdop = l.u16(); // API ≥ 1.44 ; « / 100 » supposé (unité absente de msp.c). Master ajoute hdop, vdop, satellites en vue.
    return satellites === null ? null : { fix: fix > 0, satellites, pdop: pdop === null ? null : pdop / 100 };
  },

  /** Empreinte FNV-1a (8 caractères) de l'UID : reconnaît le drone sans garder son identifiant. */
  empreinteUid(d) {
    if (!d || d.length < 12) return null;
    let h = 0x811c9dc5;
    for (let k = 0; k < 12; k++) { h ^= d[k]; h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
  },

  nomsModes(d) { return decodeurTexte.decode(d).split(';').map((s) => s.trim()).filter(Boolean); },

  idsModes(d) { return Array.from(d); },
};
