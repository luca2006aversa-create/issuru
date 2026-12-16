// Station Issuru — couche 2 (protocoles). PUR : marche dans Node ET dans le navigateur (aucun import `node:`).
// Trames MSP v1 et v2 de Betaflight : les fabriquer, les découper, et un client « une question → une réponse ».
// Faits : station/references/betaflight-protocole.md §2–3.
//   v1 : $ M <dir> taille cmd données crc        (crc = XOR ; taille 255 = « jumbo », vraie taille sur 2 octets)
//   v2 : $ X <dir> drapeau cmd(2) taille(2) données crc8   (crc8 DVB-S2)
//   dir : '<' vers la carte, '>' réponse, '!' refus.
import { LECTURE } from './msp-messages.mjs';

export const TAILLE_MAX_ENVOI = 192; // la carte refuse une charge utile plus grande

export function crc8DvbS2(crc, octet) {
  crc ^= octet;
  for (let k = 0; k < 8; k++) crc = crc & 0x80 ? ((crc << 1) ^ 0xD5) & 0xFF : (crc << 1) & 0xFF;
  return crc;
}

/** Fabrique une trame. v1 par défaut, v2 si la commande dépasse 254. */
export function encoderTrame(cmd, donnees = [], { version = cmd > 254 ? 2 : 1, direction = '<', flag = 0 } = {}) {
  const d = donnees instanceof Uint8Array ? donnees : Uint8Array.from(donnees);
  const dir = direction.charCodeAt(0);
  if (version === 1) {
    if (cmd > 255) throw new Error(`Commande ${cmd} impossible en MSP v1.`);
    const entete = d.length >= 255 ? [255, cmd, d.length & 0xFF, (d.length >> 8) & 0xFF] : [d.length, cmd];
    const t = new Uint8Array(3 + entete.length + d.length + 1);
    t.set([0x24, 0x4D, dir]);
    t.set(entete, 3);
    t.set(d, 3 + entete.length);
    let crc = 0;
    for (let k = 3; k < t.length - 1; k++) crc ^= t[k];
    t[t.length - 1] = crc;
    return t;
  }
  const t = new Uint8Array(8 + d.length + 1);
  t.set([0x24, 0x58, dir, flag & 0xFF, cmd & 0xFF, (cmd >> 8) & 0xFF, d.length & 0xFF, (d.length >> 8) & 0xFF]);
  t.set(d, 8);
  let crc = 0;
  for (let k = 3; k < t.length - 1; k++) crc = crc8DvbS2(crc, t[k]);
  t[t.length - 1] = crc;
  return t;
}

/** Découpe un flux d'octets en trames. Ignore les octets parasites et les trames au crc faux.
 *  surTrame reçoit { version, direction, cmd, flag, donnees, erreur }. */
export function creerAnalyseurMsp(surTrame, { tailleMax = 65535 } = {}) {
  let etat = 'repos';
  let version = 1, direction = '>', flag = 0, cmd = 0, taille = 0, donnees = null, pos = 0, crc = 0;
  const stats = { trames: 0, crcFaux: 0, parasites: 0 };

  function finEntete() {
    if (taille > tailleMax) { stats.parasites++; etat = 'repos'; return; }
    donnees = new Uint8Array(taille);
    pos = 0;
    etat = taille > 0 ? 'donnees' : 'crc';
  }

  function octet(b) {
    switch (etat) {
      case 'repos':
        if (b === 0x24) etat = 'entete'; else stats.parasites++;
        break;
      case 'entete':
        if (b === 0x4D || b === 0x58) { version = b === 0x4D ? 1 : 2; etat = 'direction'; } else etat = b === 0x24 ? 'entete' : 'repos';
        break;
      case 'direction':
        if (b === 0x3C || b === 0x3E || b === 0x21) { direction = String.fromCharCode(b); etat = version === 1 ? 'v1-taille' : 'v2-flag'; } else etat = b === 0x24 ? 'entete' : 'repos';
        break;
      case 'v1-taille': taille = b; crc = b; etat = 'v1-cmd'; break;
      case 'v1-cmd': cmd = b; crc ^= b; if (taille === 255) etat = 'v1-jumbo1'; else finEntete(); break;
      case 'v1-jumbo1': taille = b; crc ^= b; etat = 'v1-jumbo2'; break;
      case 'v1-jumbo2': taille |= b << 8; crc ^= b; finEntete(); break;
      case 'v2-flag': flag = b; crc = crc8DvbS2(0, b); etat = 'v2-cmd1'; break;
      case 'v2-cmd1': cmd = b; crc = crc8DvbS2(crc, b); etat = 'v2-cmd2'; break;
      case 'v2-cmd2': cmd |= b << 8; crc = crc8DvbS2(crc, b); etat = 'v2-taille1'; break;
      case 'v2-taille1': taille = b; crc = crc8DvbS2(crc, b); etat = 'v2-taille2'; break;
      case 'v2-taille2': taille |= b << 8; crc = crc8DvbS2(crc, b); finEntete(); break;
      case 'donnees':
        donnees[pos++] = b;
        crc = version === 1 ? crc ^ b : crc8DvbS2(crc, b);
        if (pos === taille) etat = 'crc';
        break;
      case 'crc':
        etat = 'repos';
        if (b !== crc) { stats.crcFaux++; break; }
        stats.trames++;
        surTrame({ version, direction, cmd, flag: version === 2 ? flag : 0, donnees, erreur: direction === '!' });
        break;
    }
  }

  return {
    pousser(octets) { for (let k = 0; k < octets.length; k++) octet(octets[k]); },
    auRepos: () => etat === 'repos',
    reinitialiser() { etat = 'repos'; },
    stats,
  };
}

/** Client MSP : une demande à la fois, réponse reconnue par son numéro de commande.
 *  Lecture seule par défaut : une commande hors de la liste blanche est refusée (erreur.bloquee),
 *  sauf si `ecritureAutorisee` à la création ET `{ ecriture: true }` sur la demande (phase 1, après accord). */
export function creerClientMsp(transport, { delai = 800, autorisees = LECTURE, ecritureAutorisee = false } = {}) {
  const file = [];
  let enCours = null;
  let ferme = false;
  const stats = { envoyees: 0, recues: 0, refusees: 0, sansReponse: 0 };
  const analyseur = creerAnalyseurMsp(recevoir, { tailleMax: 8192 });
  const desabonner = transport.surDonnees((o) => analyseur.pousser(o));
  const desabonnerFin = transport.surFin ? transport.surFin((raison) => fermer(raison || 'La liaison USB est coupée (carte débranchée ?).')) : () => {};

  function recevoir(t) {
    if (!enCours || t.direction === '<' || t.cmd !== enCours.cmd) return; // réponse en retard : ignorée
    const d = enCours;
    enCours = null;
    clearTimeout(d.minuteur);
    if (t.erreur) {
      stats.refusees++;
      d.ko(Object.assign(new Error(`La carte refuse la commande MSP ${t.cmd}.`), { refusee: true, cmd: t.cmd }));
    } else {
      stats.recues++;
      d.ok(t.donnees);
    }
    suivant();
  }

  function suivant() {
    if (enCours || ferme || !file.length) return;
    const d = (enCours = file.shift());
    d.minuteur = setTimeout(() => {
      if (enCours !== d) return;
      enCours = null;
      stats.sansReponse++;
      analyseur.reinitialiser();
      d.ko(Object.assign(new Error(`Pas de réponse à la commande MSP ${d.cmd} (${d.delai} ms).`), { delai: true, cmd: d.cmd }));
      suivant();
    }, d.delai);
    stats.envoyees++;
    transport.ecrire(d.trame);
  }

  function demander(cmd, donnees = [], { delai: attente = delai, ecriture = false } = {}) {
    if (ferme) return Promise.reject(Object.assign(new Error('Client MSP fermé.'), { ferme: true }));
    if (!autorisees.has(cmd) && !(ecriture && ecritureAutorisee)) {
      return Promise.reject(Object.assign(new Error(`Commande MSP ${cmd} bloquée : sans ton accord, la station ne fait que lire.`), { bloquee: true, cmd }));
    }
    if (donnees.length > TAILLE_MAX_ENVOI) return Promise.reject(new Error(`Commande MSP ${cmd} trop longue (${donnees.length} > ${TAILLE_MAX_ENVOI} octets).`));
    const trame = encoderTrame(cmd, donnees);
    return new Promise((ok, ko) => { file.push({ cmd, trame, delai: attente, ok, ko }); suivant(); });
  }

  function fermer(raison = 'Client MSP fermé.') {
    if (ferme) return;
    ferme = true;
    desabonner();
    desabonnerFin();
    const e = Object.assign(new Error(raison), { ferme: true });
    if (enCours) { clearTimeout(enCours.minuteur); enCours.ko(e); enCours = null; }
    while (file.length) file.shift().ko(e);
  }

  return { demander, fermer, stats, get ferme() { return ferme; }, analyseur };
}
