// Station Issuru — couche 2 (protocoles). PUR : marche dans Node ET dans le navigateur (aucun import `node:`).
// Le mode CLI de Betaflight (texte), en LECTURE SEULE : status, version, diff all, get…
// Faits : station/references/betaflight-protocole.md §5.
//   entrer : envoyer `#` → « Entering CLI Mode… » puis l'invite « \r\n# »
//   sortir : TOUJOURS `exit noreboot` (pas de redémarrage → le port USB garde son numéro).
//            Betaflight laisse alors le drapeau CLI levé « for safety » : débrancher/rebrancher avant de voler.
//   jamais hors trame : 'R' (DFU), 'F' (chargeur flash), 0x02 (CLI muet), 0x04 (Ctrl-D = redémarrage).
// Le MSP ne répond plus pendant le CLI : faire le MSP d'abord, le CLI ensuite.
// Écrire (set, save…) viendra en phase 1 (regler.mjs), seulement après l'accord de Luca.

import { normaliserDrapeau } from './msp-messages.mjs';

const LIBRES = new Set(['status', 'version', 'tasks', 'help', 'get', 'diff', 'dump']);
// Sans argument, ces commandes affichent ; avec un argument, elles MODIFIENT : refusé.
const SANS_ARGUMENT = new Set(['serial', 'feature', 'aux', 'resource', 'map', 'mixer', 'timer', 'dma', 'vtxtable',
  'adjrange', 'rxrange', 'beeper', 'led', 'color', 'mode_color', 'mmix', 'smix', 'servo', 'rateprofile', 'profile']);

/** Vrai si la ligne ne fait que lire. Refuse `;` `#` `?` et tout caractère de contrôle. */
export function estLecture(ligne) {
  const t = String(ligne ?? '').trim();
  if (!t || /[;#?\x00-\x1f\x7f]/.test(t)) return false;
  const [mot, ...args] = t.split(/\s+/);
  const m = mot.toLowerCase();
  if (LIBRES.has(m)) return true;
  if (SANS_ARGUMENT.has(m)) return args.length === 0;
  return false;
}

const INVITE = /\n# $/;

/**
 * Vrai drone (01/12, Betaflight 4.5.3, API 1.46) : `exit noreboot` fait REDÉMARRER la carte, sans aucun texte
 * (le port USB se coupe). Sans danger : la station n'a rien changé ni enregistré, les réglages restent les mêmes.
 * Une sortie sans redémarrage n'est donc attendue que du master (API 1.47+) : non vérifié sur une vraie carte.
 */
export const API_NOREBOOT = 47;
export function gereNoreboot(api, firmware = 'BTFL') {
  if (firmware && firmware !== 'BTFL') return false;
  const m = /^1\.(\d+)/.exec(String(api ?? ''));
  return !!m && Number(m[1]) >= API_NOREBOOT;
}
const encodeur = new TextEncoder();

/** Ouvre le CLI → { commande(ligne), fermer() }. Lance une erreur si la carte ne répond pas. */
export async function ouvrirCli(transport, { delai = 3000, silence = 150 } = {}) {
  const decodeur = new TextDecoder();
  let tampon = '';
  let attente = null;
  let ferme = false;
  let coupe = false; // câble débranché, carte qui redémarre…
  let desynchro = false; // une réponse a manqué son délai : la suite du flux n'est plus fiable
  let sortie = 'ouvert'; // puis 'sans-redemarrage' | 'redemarrage' | 'inconnue'
  const desabonnerDonnees = transport.surDonnees((o) => { tampon += decodeur.decode(o, { stream: true }); verifier(); });
  const desabonnerFin = transport.surFin ? transport.surFin((raison) => {
    coupe = true;
    finir(Object.assign(new Error(raison || 'La liaison USB est coupée.'), { ferme: true }));
  }) : () => {};
  const desabonner = () => { desabonnerDonnees(); desabonnerFin(); };
  const ecrire = (texte) => transport.ecrire(encodeur.encode(texte));

  // Fin d'une réponse = le test passe (ex. l'invite est là) PUIS plus rien n'arrive pendant `silence` ms.
  function verifier() {
    const a = attente;
    if (!a) return;
    clearTimeout(a.minuteurSilence);
    if (a.test(tampon)) a.minuteurSilence = setTimeout(() => finir(null), a.silence);
  }
  function finir(erreur) {
    const a = attente;
    if (!a) return;
    attente = null;
    clearTimeout(a.minuteurDelai);
    clearTimeout(a.minuteurSilence);
    const texte = tampon;
    tampon = '';
    if (erreur) a.ko(erreur); else a.ok(texte);
  }
  function attendre(test, d, s) {
    return new Promise((ok, ko) => {
      const a = { test, silence: s, ok, ko, minuteurSilence: null };
      a.minuteurDelai = setTimeout(() => finir(Object.assign(new Error(`Pas de réponse du CLI (${d} ms).`),
        { delai: true, recu: masquerPrive(tampon).slice(-200) })), d); // masquer AVANT de couper
      attente = a;
      verifier();
    });
  }

  try {
    tampon = '';
    const accueil = attendre((t) => /Entering CLI/i.test(t) && INVITE.test(t), delai, silence);
    ecrire('#');
    try {
      await accueil;
    } catch (e) {
      if (!e.delai) throw e;
      // Déjà en CLI (bilan précédent coupé ?) : le `#` n'a fait qu'un commentaire. Entrée → nouvelle invite.
      const invite = attendre((t) => INVITE.test(t), 1500, silence);
      ecrire('\r');
      await invite;
    }
  } catch (e) {
    // La carte est peut-être entrée en CLI sans qu'on le voie : tenter d'en sortir avant de renoncer.
    let resteEnCli = true;
    if (!coupe) {
      tampon = '';
      const s = attendre((t) => /leaving CLI/i.test(t), 1500, 50).then((t) => t, () => '');
      ecrire('exit noreboot\r');
      resteEnCli = !/leaving CLI/i.test(await s);
    }
    desabonner();
    throw Object.assign(new Error('Le mode CLI de la carte ne répond pas.'), { cause: e, resteEnCli });
  }

  // `fin` (facultatif) : test en plus de l'invite, pour une réponse longue où un « # » peut ressembler à l'invite.
  async function commande(ligne, { delai: d = 8000, silence: s = silence, fin = null } = {}) {
    if (coupe) throw Object.assign(new Error('La liaison USB est coupée.'), { ferme: true });
    if (ferme) throw new Error('Le CLI est fermé.');
    if (desynchro) throw Object.assign(new Error('CLI abandonné après une réponse incomplète.'), { desynchro: true });
    if (attente) throw new Error('Une commande CLI est déjà en cours.');
    if (!estLecture(ligne)) throw Object.assign(new Error(`Commande CLI refusée (lecture seule) : « ${ligne} ».`), { bloquee: true });
    const l = String(ligne).trim();
    tampon = '';
    const reponse = attendre((t) => INVITE.test(t) && (!fin || fin(t)), d, s);
    ecrire(l + '\r');
    try {
      return nettoyer(await reponse, l);
    } catch (e) {
      // Délai dépassé : la fin de cette réponse peut encore arriver et se mélanger à la suivante → on arrête là.
      if (e.delai) desynchro = true;
      throw e;
    }
  }

  /** Coupe la commande en cours (Ctrl+C) : le CLI est ensuite abandonné, il ne reste qu'à fermer(). */
  function annuler() {
    desynchro = true;
    if (attente) finir(Object.assign(new Error('Arrêt demandé.'), { annule: true }));
  }

  /**
   * Sort du CLI par `exit noreboot` (jamais de redémarrage voulu : pas de `exit` seul en phase 0).
   * Rend vrai SEULEMENT si la carte confirme « no reboot ». `sortie` dit ce qui s'est passé.
   */
  async function fermer() {
    if (ferme) return false;
    ferme = true;
    if (attente) finir(Object.assign(new Error('CLI fermé.'), { ferme: true }));
    if (coupe) { sortie = 'inconnue'; desabonner(); return false; }
    tampon = '';
    // Après une réponse incomplète, la carte finit peut-être d'écrire (diff all) : on lui laisse plus de temps.
    const fin = attendre((t) => /leaving CLI[^\n]*\n/i.test(t), desynchro ? 4000 : 2000, 50).then((t) => t, () => '');
    ecrire('exit noreboot\r');
    const t = await fin;
    // Pas de texte : la carte a peut-être redémarré (4.5.3 réel) → on laisse au port le temps de se couper.
    for (let i = 0; !t && !coupe && i < 20; i++) await new Promise((r) => setTimeout(r, 100));
    sortie = /no reboot/i.test(t) ? 'sans-redemarrage' : (coupe || /unsaved changes lost|rebooting/i.test(t)) ? 'redemarrage' : 'inconnue';
    desabonner();
    return sortie === 'sans-redemarrage';
  }

  return { commande, annuler, fermer, get ouvert() { return !ferme; }, get sortie() { return sortie; }, get desynchro() { return desynchro; } };
}

/** Réponse brute → texte propre : sans l'écho de la commande, sans l'invite, fins de ligne « \n ». */
export function nettoyer(brut, ligne = '') {
  const lignes = String(brut).replace(/\r\n?/g, '\n').replace(/\n# $/, '').split('\n');
  while (lignes.length && !lignes[0].trim()) lignes.shift();
  if (lignes.length && lignes[0].trim() === ligne.trim()) lignes.shift();
  return lignes.join('\n').replace(/^\n+/, '').replace(/\s+$/, '') + '\n';
}

const capteur = (texte, nom) => {
  const m = new RegExp(`\\b${nom}[=:]\\s*(?:\\(\\d+\\)\\s*)?([A-Za-z0-9_]+)`).exec(texte);
  if (!m) return null;
  return /^none$/i.test(m[1]) ? 'aucun' : m[1];
};
const nombre = (re, texte) => { const m = re.exec(texte); return m ? Number(m[1]) : null; };

/** Lit la sortie de `status` (4.5 ou master) par préfixes. Ne rend JAMAIS de position GPS (masquée d'abord). */
export function lireStatus(texte) {
  const t = masquerPrive(String(texte));
  const v = /^Voltage:\s*([\d.]+)\s*(\*\s*0\.01)?\s*V?\s*\((\d+)S battery - ([^)]+)\)/mi.exec(t);
  const gpsLigne = /^GPS:\s*(.*)$/mi.exec(t);
  const drapeaux = /^Arming disable flags:[ \t]*(.*)$/mi.exec(t);
  const config = /^(?:CONFIG|Configuration):\s*([A-Za-z_]+)/mi.exec(t);
  return {
    mcu: (/^MCU[:\s]+([A-Za-z0-9_]+)/mi.exec(t) || [])[1] || null,
    capteurs: { gyro: capteur(t, 'GYRO'), acc: capteur(t, 'ACC'), baro: capteur(t, 'BARO'), mag: capteur(t, 'MAG') },
    osd: (/^OSD:\s*(.+)$/mi.exec(t) || [])[1]?.trim() || null,
    cpu: nombre(/CPU:\s*(\d+)\s*%/i, t),
    cycleUs: nombre(/cycle time:\s*(\d+)/i, t),
    gyroHz: nombre(/GYRO rate:\s*(\d+)/i, t),
    rxHz: nombre(/RX rate:\s*(\d+)/i, t),
    tension: v ? (v[2] ? Number(v[1]) / 100 : Number(v[1])) : null,
    cellules: v ? Number(v[3]) : null,
    etatBatterie: v ? v[4].trim() : null,
    gps: lireGpsSur(String(texte)), // la ligne GPS est masquée en entier dans t : on n'en garde que les mots sûrs
    satellites: nombre(/\bsats:\s*(\d+)/i, String(texte)), // nombre seul, pas privé : lu même si la ligne est masquée
    drapeaux: drapeaux ? drapeaux[1].trim().split(/\s+/).filter(Boolean).map(normaliserDrapeau) : null,
    config: config ? config[1] : null,
    erreursI2c: nombre(/I2C Errors:\s*(\d+)/i, t) ?? nombre(/I2C=\d+\s*\((\d+)\s*errors?\)/i, t),
    tempCpu: nombre(/Core temp=\s*(-?\d+)/i, t),
  };
}

/** Lit la ligne `# Betaflight / CIBLE (ID) VERSION date / heure (git) MSP API: x.y` (+ carte, fabricant). */
export function lireVersion(texte) {
  const t = String(texte);
  const m = /#\s*(\w+)\s*\/\s*(\S+)\s*\((\w+)\)\s*(\S+)\s+(\w{3}\s+\d{1,2}\s+\d{4})\s*\/\s*([\d:]+)\s*\((\w+)\)\s*MSP API:\s*([\d.]+)/.exec(t);
  const nomCarte = (/board_name[:\s]\s*([A-Za-z0-9_-]+)/.exec(t) || [])[1] || null;
  const fabricant = (/manufacturer_id[:\s]\s*([A-Za-z0-9_-]+)/.exec(t) || [])[1] || null;
  if (!m) return { nomCarte, fabricant };
  return { firmware: m[1], cible: m[2], idCarte: m[3], version: m[4], date: m[5].replace(/\s+/g, ' '), heure: m[6], git: m[7], api: m[8], nomCarte, fabricant };
}

// Ce qu'on ne garde JAMAIS dans un fichier :
//  1. positions GPS : status master (`pos:` ou ligne GPS enrichie), plan de vol Betaflight (`waypoint`, `flightplan`),
//     INAV plus tard (`wp`, `safehome`, `fwapproach`, `geozone`), et par sécurité tout nombre à 5 décimales ou plus
//     (ex. 45.12345) ou tout entier de 7 chiffres ou plus (degrés × 10^7) hors d'une ligne `set`.
//  2. identifiants de la carte : `mcu_id` (l'UID brut du processeur) et `signature` (diff all).
// Lignes `set` : on masque seulement les noms de réglages de position (`gps_rescue_home_lat`…) et les décimales longues ;
// pas la règle des 7 chiffres (des réglages comme `osd_stat_bitmask` sont de grands entiers normaux).
// `osd_gps_lat_pos` est gardé : c'est la place de l'élément dans l'OSD, pas une position.
/** Début de la ligne `GPS:` du status, coupé avant toute position ; nombres longs et degrés retirés. */
function lireGpsSur(texteBrut) {
  const m = /^GPS:\s*(.*)$/mi.exec(texteBrut);
  if (!m) return null;
  return m[1].split(/\b(?:pos|lat|lon)/i)[0]
    .replace(/-?\d+[.,]\d{3,}\S*/g, '?').replace(/\d+\s*°\S*/g, '?').replace(/[\s,]+$/, '') || null;
}

/**
 * Fin d'un `diff all` : la ligne `save` (vrai 4.5.3, 01/12 : « # save configuration » puis « save », pas de `batch end`).
 * On attend cette ligne en plus de l'invite : sinon une pause de la carte après un « # » de commentaire coupe le diff.
 */
export const FIN_DIFF = (t) => /^\s*save\s*$/m.test(t);
/** Un diff all est complet s'il va jusqu'à `save`. */
export const diffEstComplet = (t) => !!t && FIN_DIFF(t);

const SET_NOM = /^\s*set\s+([a-z0-9_]+)/i;
const NOM_POSITION = /(?:^|_)(?:lat|lon|latitude|longitude)(?:_|$)/i;
const DECIMALES = /\d\.\d{5,}/;
// Hors `set` : aussi 4 décimales (45.1234), degrés (45°), lettre collée (45.12N) : une position moins précise reste privée.
const LIGNE_POSITION = /\bpos:|\blat(?:itude)?\b|\blon(?:gitude)?\b|^\s*(?:waypoint|flightplan|wp|safehome|fwapproach|geozone)\b|\d\.\d{4,}|\d\s*°|\d\.\d+\s*[NSEW]\b|(?<![\w.(])-?\d{7,}(?![\w.)])/i;
// Bloc GPS du status : la ligne `GPS: …` et les lignes en retrait qui la suivent, masquées en entier.
const DEBUT_BLOC_GPS = /^GPS\b[^:\n]*:/i;
const LIGNE_IDENTIFIANT = /^\s*(?:mcu_id|signature)\b/i;

function lignePosition(l) {
  const s = SET_NOM.exec(l);
  if (s) return (NOM_POSITION.test(s[1]) && !/^osd_/i.test(s[1])) || DECIMALES.test(l);
  return LIGNE_POSITION.test(l);
}

/** Remplace toute ligne qui pourrait contenir une position GPS ou un identifiant de la carte. À faire AVANT d'écrire un fichier. */
export function masquerPrive(texte) {
  let blocGps = false;
  return String(texte).split(/\r?\n/).map((l) => {
    if (DEBUT_BLOC_GPS.test(l)) blocGps = true;
    else if (blocGps && !/^\s+\S/.test(l)) blocGps = false;
    if (LIGNE_IDENTIFIANT.test(l)) return '# (ligne masquée par la station : identifiant de la carte)';
    if (blocGps || lignePosition(l)) return '# (ligne masquée par la station : position GPS)';
    return l;
  }).join('\n');
}
