// CRSF (Crossfire / ExpressLRS) — lecture de la télémétrie que le drone renvoie à la radio.
// Module pur (pas d'import node:), partagé par les outils node et les pages du navigateur.
//
//   trame = [adresse][longueur][type][données…][crc8]
//   longueur = type + données + crc ; crc8 DVB-S2 (polynôme 0xD5) sur type + données ; entiers en gros-boutiste.
//
// Vie privée : une trame GPS contient la vraie position. Elle ne doit JAMAIS être affichée,
// journalisée ni enregistrée. On la passe tout de suite à creerSuivi(), qui rend des MÈTRES
// autour du point de départ et garde l'origine pour lui seul (aucun accès de l'extérieur).

import { depuisLatLon, versLatLon } from './mission.mjs';

export const ADRESSE = { FC: 0xC8, RADIO: 0xEA, MODULE: 0xEE };
export const TYPE = { GPS: 0x02, VARIO: 0x07, BATTERIE: 0x08, LIEN: 0x14, ASSIETTE: 0x1E, MODE: 0x21 };

export function crc8(octets, debut = 0, fin = octets.length) {
  let crc = 0;
  for (let i = debut; i < fin; i++) {
    crc ^= octets[i];
    for (let b = 0; b < 8; b++) crc = crc & 0x80 ? ((crc << 1) ^ 0xD5) & 0xFF : (crc << 1) & 0xFF;
  }
  return crc;
}

// ─── Décodage d'une trame (données sans en-tête) ────────────────────────────
const DECODEURS = {
  [TYPE.GPS]: (d) => ({
    type: 'gps',
    lat: d.getInt32(0) / 1e7, lon: d.getInt32(4) / 1e7,            // ⚠️ privé : vers creerSuivi() seulement
    vitesse: d.getUint16(8) / 10 / 3.6,                               // m/s
    cap: d.getUint16(10) / 100,                                       // degrés
    altitude: d.getUint16(12) - 1000,                                 // m
    satellites: d.getUint8(14),
  }),
  [TYPE.VARIO]: (d) => ({ type: 'vario', vz: d.getInt16(0) / 100 }), // m/s
  [TYPE.BATTERIE]: (d) => ({
    type: 'batterie',
    tension: d.getUint16(0) / 10, courant: d.getUint16(2) / 10,       // V, A
    consomme: (d.getUint8(4) << 16) | (d.getUint8(5) << 8) | d.getUint8(6), // mAh
    reste: d.getUint8(7),                                             // %
  }),
  [TYPE.LIEN]: (d) => ({
    type: 'lien',
    rssi1: -d.getUint8(0), rssi2: -d.getUint8(1), qualite: d.getUint8(2), snr: d.getInt8(3),
    antenne: d.getUint8(4), modeRF: d.getUint8(5), puissance: d.getUint8(6),
    rssiRetour: -d.getUint8(7), qualiteRetour: d.getUint8(8), snrRetour: d.getInt8(9),
  }),
  [TYPE.ASSIETTE]: (d) => ({
    type: 'assiette',
    tangage: d.getInt16(0) / 1e4 * 180 / Math.PI, roulis: d.getInt16(2) / 1e4 * 180 / Math.PI,
    lacet: d.getInt16(4) / 1e4 * 180 / Math.PI,                       // degrés
  }),
  [TYPE.MODE]: (d) => {
    let s = '';
    for (let i = 0; i < d.byteLength && d.getUint8(i); i++) s += String.fromCharCode(d.getUint8(i));
    return { type: 'mode', mode: s };
  },
};
const TAILLE_MIN = { [TYPE.GPS]: 15, [TYPE.VARIO]: 2, [TYPE.BATTERIE]: 8, [TYPE.LIEN]: 10, [TYPE.ASSIETTE]: 6, [TYPE.MODE]: 1 };

/** Lecteur de flux : reçoit des morceaux d'octets (port série, Wi-Fi…), appelle surTrame(objet) pour chaque trame valide. */
export function creerLecteur(surTrame) {
  let tampon = new Uint8Array(0);
  const stats = { valides: 0, crcFaux: 0, inconnues: 0 };
  function pousser(morceau) {
    const t = new Uint8Array(tampon.length + morceau.length);
    t.set(tampon); t.set(morceau, tampon.length); tampon = t;
    let i = 0;
    while (tampon.length - i >= 4) {
      const lg = tampon[i + 1];
      if (lg < 2 || lg > 62) { i++; continue; }                       // mauvaise synchro : on avance d'un octet
      if (tampon.length - i < lg + 2) break;                          // trame pas encore complète
      const fin = i + 2 + lg - 1;                                     // position du crc
      if (crc8(tampon, i + 2, fin) !== tampon[fin]) { stats.crcFaux++; i++; continue; }
      const type = tampon[i + 2], dec = DECODEURS[type];
      const donnees = new DataView(tampon.buffer, tampon.byteOffset + i + 3, lg - 2);
      if (dec && donnees.byteLength >= TAILLE_MIN[type]) { stats.valides++; surTrame(dec(donnees)); }
      else stats.inconnues++;
      i += lg + 2;
    }
    tampon = tampon.slice(i);
  }
  return { pousser, stats };
}

// ─── Encodage (pour le faux drone et les tests) ─────────────────────────────
function trame(type, remplir, taille) {
  const t = new Uint8Array(taille + 4);
  t[0] = ADRESSE.RADIO; t[1] = taille + 2; t[2] = type;
  remplir(new DataView(t.buffer, 3, taille));
  t[t.length - 1] = crc8(t, 2, t.length - 1);
  return t;
}
const entier = (v, min, max) => Math.max(min, Math.min(max, Math.round(v)));
export const encoder = {
  gps: ({ lat, lon, vitesse = 0, cap = 0, altitude = 0, satellites = 0 }) => trame(TYPE.GPS, (d) => {
    d.setInt32(0, Math.round(lat * 1e7)); d.setInt32(4, Math.round(lon * 1e7));
    d.setUint16(8, entier(vitesse * 3.6 * 10, 0, 65535)); d.setUint16(10, entier((((cap % 360) + 360) % 360) * 100, 0, 35999));
    d.setUint16(12, entier(altitude + 1000, 0, 65535)); d.setUint8(14, entier(satellites, 0, 255));
  }, 15),
  vario: ({ vz }) => trame(TYPE.VARIO, (d) => d.setInt16(0, entier(vz * 100, -32768, 32767)), 2),
  batterie: ({ tension, courant = 0, consomme = 0, reste = 0 }) => trame(TYPE.BATTERIE, (d) => {
    d.setUint16(0, entier(tension * 10, 0, 65535)); d.setUint16(2, entier(courant * 10, 0, 65535));
    const c = entier(consomme, 0, 0xFFFFFF); d.setUint8(4, c >> 16); d.setUint8(5, (c >> 8) & 0xFF); d.setUint8(6, c & 0xFF);
    d.setUint8(7, entier(reste, 0, 100));
  }, 8),
  assiette: ({ tangage = 0, roulis = 0, lacet = 0 }) => trame(TYPE.ASSIETTE, (d) => {
    const r = (deg) => entier(deg * Math.PI / 180 * 1e4, -32768, 32767);
    d.setInt16(0, r(tangage)); d.setInt16(2, r(roulis)); d.setInt16(4, r(lacet));
  }, 6),
  mode: (texte) => trame(TYPE.MODE, (d) => { [...texte].forEach((c, i) => d.setUint8(i, c.charCodeAt(0) & 0x7F)); }, texte.length + 1),
};

// ─── Suivi : GPS → mètres autour du départ ──────────────────────────────────
/**
 * Transforme les trames GPS en mètres (x est, y nord) autour du premier point valide (le départ).
 * L'origine reste dans cette fermeture : aucune fonction ne la rend.
 * @param {{satellitesMin?:number}} options  pas d'origine tant qu'il y a moins de satellites
 */
export function creerSuivi({ satellitesMin = 6 } = {}) {
  let origine = null;
  return {
    ajouter(gps) {
      const pret = gps.satellites >= satellitesMin && !(gps.lat === 0 && gps.lon === 0);
      if (!origine && !pret) return { x: null, y: null, satellites: gps.satellites, pret: false };
      if (!origine) origine = { lat: gps.lat, lon: gps.lon, alt: gps.altitude };
      const [x, y] = depuisLatLon(gps, origine);
      return {
        x, y, hauteur: gps.altitude - origine.alt, distance: Math.hypot(x, y),
        vitesse: gps.vitesse, cap: gps.cap, satellites: gps.satellites, pret: true,
      };
    },
    aOrigine: () => origine !== null,
    oublier() { origine = null; },
  };
}

/** Pour le faux drone : mètres → trame GPS autour d'une origine INVENTÉE (jamais une vraie). */
export function gpsDepuisMetres([x, y], hauteur, origineInventee, extra = {}) {
  const { lat, lon } = versLatLon([x, y], origineInventee);
  return encoder.gps({ lat, lon, altitude: hauteur + (origineInventee.alt ?? 0), ...extra });
}
