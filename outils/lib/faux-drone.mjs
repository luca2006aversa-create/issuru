// Station Issuru — outil de test. PUR : Node ET navigateur (aucun import `node:`).
// FAUX drone Betaflight : il répond au MSP et au CLI comme une vraie carte branchée en USB.
// Sert à tester la station sans matériel : tests, `bilan.mjs --simulation`, plus tard l'interface web.
// Même forme que le transport de usb.mjs : { nom, ecrire, surDonnees, surFin, fermer }, + debrancher() pour les tests.
// Comportements imités (station/references/betaflight-protocole.md) :
//   - `#` reçu entre deux trames MSP → mode CLI (« Entering CLI Mode… » puis l'invite « \r\n# ») ;
//     « R » ou « F » hors trame → la carte part en DFU (le faux drone se ferme et note historique.dfu) ;
//   - CLI : écho des caractères, Entrée sur une ligne vide = rien, `exit noreboot` sort sans redémarrer,
//     `exit` redémarre (le port USB se ferme) ; le MSP est muet pendant le CLI ;
//   - drapeaux d'armement réalistes en USB seul : RXLOSS (O3 éteint) + DSHOT_TELEM (ESC éteints).
// Position GPS FACTICE : toutes ses écritures contiennent MARQUE_POSITION ; les tests vérifient
// qu'elle n'arrive jamais dans un relevé ni dans un fichier.
import { MSP, Ecrivain, nomDrapeau } from './msp-messages.mjs';
import { encoderTrame, creerAnalyseurMsp } from './msp.mjs';

/** Position factice : 12.3456789° (= 123456789 en 1e-7 degré). */
export const POSITION_FACTICE = 123456789;
export const MARQUE_POSITION = '3456789';
const POSITION_TEXTE = (POSITION_FACTICE / 1e7).toFixed(7);

/** Scénarios prêts à l'emploi (`node outils/bilan.mjs --simulation crash`). */
export const SCENARIOS = Object.freeze({
  normal: {}, // Betaflight 4.5, USB seul, tout va bien
  crash: { penche: 40, gyroBruit: 12, gyroDerive: 45, accNonCalibre: true }, // posé de travers, gyro abîmé
  gps: { master: true, gps: true, batterie: 16.4 }, // 2026.6 + GPS + batterie 4S (radio reçue)
  'reste-en-cli': { dejaEnCli: true }, // bilan précédent coupé en plein CLI
  muet: { muet: true }, // câble de charge seule, mauvais port…
});

const DEFAUTS = {
  master: false, // false = Betaflight 4.5.1 (26 drapeaux) ; true = 2026.6.2 (30 drapeaux)
  pauseDiff: 0, // ms : pause au milieu du diff all, juste après un « # » (vu sur le vrai 4.5.3)
  nom: 'SIMU',
  batterie: 0, // volts ; moins de 2 V = pas de batterie (USB seul)
  cellules: 4,
  drapeaux: null, // null = réaliste (USB seul : RXLOSS + DSHOT_TELEM ; avec batterie : aucun)
  penche: 0, // roulis en degrés (drone posé de travers)
  gyroBruit: 0.6, // écart-type en °/s
  gyroDerive: 0.3, // décalage en °/s
  gps: false,
  dejaEnCli: false, // la carte est restée en mode CLI
  muet: false, // ne répond à rien
  cliBloque: false, // le `#` n'ouvre pas le CLI
  accNonCalibre: false,
  moteursSansProtocole: false,
  diff: null, // texte d'un diff all ; null = diff intégré
  latence: 2, // ms entre deux paquets USB
  graine: 1, // bruit reproductible
  echelleAcc: 2048, // valeur de l'accéléro pour 1 g : 2048 en 4.5 et master ; 512 = vieux Betaflight (avant 4.5)
};

// UID factice (12 octets) ; le diff l'écrit en `mcu_id` (3 mots de 32 bits, comme la carte).
const UID = [0x2c, 0x00, 0x00, 0x30, 0x0d, 0x51, 0x30, 0x30, 0x39, 0x36, 0x39, 0x30];
const mot = (k) => ((UID[k] | (UID[k + 1] << 8) | (UID[k + 2] << 16) | (UID[k + 3] << 24)) >>> 0).toString(16).padStart(8, '0');
const MCU_ID = mot(0) + mot(4) + mot(8);

// Betaflight 4.5 écrit certains drapeaux autrement dans le CLI (msp-messages.mjs les ramène au même nom).
const NOMS_CLI_45 = { RESCUE_SW: 'RESC', ARM_SWITCH: 'ARMSWITCH' };

const encodeur = new TextEncoder();
const i16 = (x) => Math.max(-32768, Math.min(32767, Math.round(x)));

export function creerFauxDrone(options = {}) {
  const o = { ...DEFAUTS, ...options };
  const avecBatterie = o.batterie >= 2;
  const V = o.master
    ? { texte: '2026.6.2', nombres: [26, 6, 2], date: 'Jun 10 2026', heure: '09:12:44', git: 'a1b2c3d', api: 47 }
    : { texte: '4.5.1', nombres: [4, 5, 1], date: 'Jul 21 2024', heure: '12:33:43', git: '77d01ba', api: 46 };

  // Bruit reproductible (même graine → mêmes mesures).
  let g = o.graine >>> 0 || 1;
  const hasard = () => { g = (Math.imul(g, 1103515245) + 12345) & 0x7fffffff; return g / 0x80000000; };
  const gauss = () => (hasard() + hasard() + hasard() + hasard() - 2) * Math.sqrt(3); // moyenne 0, écart-type 1

  let ferme = false;
  let enCli = !!o.dejaEnCli;
  let cliVu = enCli; // le drapeau CLI reste levé jusqu'au redémarrage (confirmé dans cli.c : « for safety »)
  let ligne = '';
  let redemarrage = false;
  let inviteRetardee = false; // pauseDiff : l'invite part après la fin du diff
  let minuteur = null;
  const sortie = [];
  const ecouteurs = new Set();
  const fins = new Set();
  // Ce que la station a demandé (les tests vérifient : aucune écriture). horsTrame = octets reçus entre deux trames
  // MSP (seul `#` est attendu) ; dfu = vrai si la station a envoyé « R » ou « F » (la vraie carte partirait en DFU).
  const historique = { msp: [], cli: [], horsTrame: [], dfu: false };

  function drapeaux() {
    const n = o.master ? 30 : 26;
    const voulus = new Set(o.drapeaux ?? (avecBatterie ? [] : ['RXLOSS', 'DSHOT_TELEM']));
    if (Math.abs(o.penche) > 25) voulus.add('ANGLE'); // small_angle = 25 par défaut
    if (o.accNonCalibre) voulus.add('NO_ACC_CAL');
    if (o.moteursSansProtocole) voulus.add('MOTOR_PROTO');
    if (cliVu) voulus.add('CLI');
    let masque = 0;
    const noms = [];
    for (let b = 0; b < n; b++) {
      const nom = nomDrapeau(b, n);
      if (voulus.has(nom)) { masque |= 1 << b; noms.push(nom); }
    }
    return { n, masque: masque >>> 0, noms };
  }

  function batterie() {
    if (!avecBatterie) return { v100: 12, cellules: 0, etat: 3, etatTexte: 'NOT PRESENT', amperes: 0 };
    const parCellule = o.batterie / o.cellules;
    const etat = parCellule > 3.5 ? 0 : parCellule > 3.3 ? 1 : 2;
    return { v100: Math.round(o.batterie * 100), cellules: o.cellules, etat, etatTexte: ['OK', 'WARNING', 'CRITICAL'][etat], amperes: 0.45 };
  }

  // --- MSP : une demande → une réponse (null = commande inconnue → refus « ! ») ---
  function repondre(cmd) {
    const e = new Ecrivain();
    switch (cmd) {
      case MSP.API_VERSION: return e.u8(0).u8(1).u8(V.api).fini();
      case MSP.FC_VARIANT: return e.texte('BTFL').fini();
      case MSP.FC_VERSION:
        e.u8(V.nombres[0]).u8(V.nombres[1]).u8(V.nombres[2]);
        return (o.master ? e.pstring(V.texte) : e).fini();
      case MSP.BOARD_INFO:
        return e.texte('S405').u16(0).u8(2).u8(0).pstring('STM32F405').pstring('SIMULATEUR').pstring('SIMU')
          .octets(new Array(32).fill(0)).u8(1).u8(2).u16(8000)
          .u32((o.accNonCalibre ? 1 : 0) | (o.moteursSansProtocole ? 2 : 0)).u8(1).u8(0).fini();
      case MSP.BUILD_INFO: return e.texte(V.date).texte(V.heure).texte(V.git).fini();
      case MSP.NAME: return e.texte(o.nom).fini();
      case MSP.STATUS:
      case MSP.STATUS_EX: {
        const d = drapeaux();
        e.u16(125).u16(0).u16(1 | 32 | (o.gps ? 8 : 0)).u32(0).u8(0).u16(12);
        if (cmd === MSP.STATUS_EX) e.u8(4).u8(0); else e.u16(0);
        return e.u8(1).u8(0).u8(d.n).u32(d.masque).u8(0).u16(41).fini();
      }
      case MSP.RAW_IMU: {
        const phi = (o.penche * Math.PI) / 180;
        // Accéléro : 1 g = 2048 en 4.5 et master (512 avant) ; la station mesure l'échelle elle-même.
        const acc = [0, Math.sin(phi), Math.cos(phi)].map((x) => i16((x + 0.004 * gauss()) * o.echelleAcc));
        const derive = [o.gyroDerive, -o.gyroDerive / 2, o.gyroDerive / 3];
        // Gyro : pas du capteur à ±2000 °/s (32768 / 2000 = 16,384 par °/s), comme le firmware.
        // Volontairement PAS la constante du décodeur (16,4) : le test ne doit pas tourner en rond.
        const gyro = derive.map((x) => i16((x + o.gyroBruit * gauss()) * 16.384));
        [...acc, ...gyro, 0, 0, 0].forEach((x) => e.i16(x));
        return e.fini();
      }
      case MSP.ATTITUDE:
        return e.i16(i16((o.penche + 0.05 * gauss()) * 10)).i16(i16((0.3 + 0.05 * gauss()) * 10)).i16(90).fini();
      case MSP.RC: {
        const canaux = drapeaux().noms.includes('RXLOSS')
          ? [1500, 1500, 1500, 885, 1500, 1500, 1500, 1500] // valeurs de secours (pas de radio)
          : [1501, 1499, 1500, 988, 1000, 1000, 1000, 1000];
        while (canaux.length < 16) canaux.push(1500);
        canaux.forEach((x) => e.u16(x));
        return e.fini();
      }
      case MSP.RAW_GPS:
        // 4.5 : … pdop ; master ajoute hdop, vdop (u16) et satellites en vue (u8).
        if (!o.gps) {
          e.u8(0).u8(0).i32(0).i32(0).u16(0).u16(0).u16(0).u16(9999);
          return (o.master ? e.u16(9999).u16(9999).u8(0) : e).fini();
        }
        e.u8(2).u8(11).i32(POSITION_FACTICE).i32(POSITION_FACTICE).u16(52).u16(0).u16(0).u16(110);
        return (o.master ? e.u16(90).u16(120).u8(14) : e).fini();
      case MSP.ANALOG: {
        const b = batterie();
        return e.u8(Math.min(255, Math.round(b.v100 / 10))).u16(0).u16(0).i16(Math.round(b.amperes * 100)).u16(b.v100).fini();
      }
      case MSP.BATTERY_STATE: {
        const b = batterie();
        return e.u8(b.cellules).u16(1500).u8(Math.min(255, Math.round(b.v100 / 10))).u16(0)
          .i16(Math.round(b.amperes * 100)).u8(b.etat).u16(b.v100).fini();
      }
      case MSP.BOXNAMES: return e.texte(`ARM;ANGLE;HORIZON;BEEPER;FLIP OVER AFTER CRASH;${o.gps ? 'GPS RESCUE;' : ''}`).fini();
      case MSP.UID: return e.octets(UID).fini();
      default: return null;
    }
  }

  const analyseur = creerAnalyseurMsp((t) => {
    if (t.direction !== '<') return;
    historique.msp.push(t.cmd);
    const donnees = repondre(t.cmd);
    envoyer(encoderTrame(t.cmd, donnees || [], { version: t.version, direction: donnees ? '>' : '!' }));
  });

  // --- CLI (texte) ---
  const ligneVersion = () => `# Betaflight / STM32F405 (S405) ${V.texte} ${V.date} / ${V.heure} (${V.git}) MSP API: 1.${V.api}`;
  const texteVersion = () => [ligneVersion(), '# config rev: 3e1a9c4', '# board: manufacturer_id: SIMU, board_name: SIMULATEUR'];

  function texteStatus() {
    const d = drapeaux();
    const b = batterie();
    const noms = d.noms.map((x) => (o.master ? x : NOMS_CLI_45[x] || x)).join(' ');
    const ligneDrapeaux = `Arming disable flags:${noms ? ` ${noms}` : ''}`;
    if (!o.master) {
      return [
        'MCU F405 Clock=168MHz, Vref=3.30V, Core temp=41degC',
        'Stack size: 2048, Stack address: 0x10010000',
        'Configuration: CONFIGURED, size: 3412, max available: 16384',
        'Devices detected: SPI:1, I2C:0',
        'Gyros detected: gyro 1 locked dma',
        'GYRO=ICM42688P, ACC=ICM42688P, BARO=NONE',
        'OSD: MSP (53 x 20)',
        'System Uptime: 42 seconds',
        'CPU:12%, cycle time: 125, GYRO rate: 8000, RX rate: 0, System rate: 1000',
        `Voltage: ${b.v100} * 0.01V (${b.cellules}S battery - ${b.etatTexte})`,
        'I2C Errors: 0',
        ligneDrapeaux,
      ];
    }
    return [
      'MCU: F405 CLK=168MHz, Vref=3.30V, Core temp=41degC',
      'CONFIG: CONFIGURED (3412b / 16384b), last reset: POWER',
      'DEVICES DETECTED: SPI=1 (0 errors), I2C=0 (0 errors)',
      'GYRO: (1) ICM42688P enabled locked dma',
      'ACC: ICM42688P',
      'BARO: NONE',
      'OSD: MSP (53 x 20)',
      'CPU:12%, cycle time: 125, GYRO rate: 8000, RX rate: 0, System rate: 1000',
      `Voltage: ${Math.floor(b.v100 / 100)}.${String(b.v100 % 100).padStart(2, '0')}V (${b.cellules}S battery - ${b.etatTexte})`,
      // Ligne GPS enrichie (format exact non confirmé) : position SANS le mot « pos: », pour tester le filet de sécurité.
      ...(o.gps
        ? ['GPS: connected, UART3 115200 (set to AUTO), configured',
          `  sats: 11, 38 dBHz, hdop: 0.9, vdop: 1.2, ${POSITION_TEXTE} ${POSITION_TEXTE}, alt: 52 m, 2026-12-01 13:00:00 UTC`]
        : ['GPS: NOT ENABLED']),
      ligneDrapeaux,
    ];
  }

  function texteDiff() {
    if (o.diff) return String(o.diff).split(/\r?\n/);
    return [
      '', '# version', ligneVersion(), '# config rev: 3e1a9c4',
      '', '# start the command batch', 'batch start',
      '', '# reset configuration to default settings', 'defaults nosave',
      '', 'board_name SIMULATEUR', 'manufacturer_id SIMU', `mcu_id ${MCU_ID}`,
      '', `# name: ${o.nom}`,
      '', '# feature', 'feature RX_SERIAL', 'feature TELEMETRY', 'feature OSD', ...(o.gps ? ['feature GPS'] : []),
      '', '# serial', 'serial 20 1 115200 57600 0 115200', 'serial 0 64 115200 57600 0 115200',
      'serial 1 1 115200 57600 0 115200', ...(o.gps ? ['serial 2 2 115200 57600 0 115200'] : []),
      '', '# aux', 'aux 0 0 0 1700 2100 0 0', 'aux 1 1 1 1300 1700 0 0', 'aux 2 13 2 1700 2100 0 0',
      'aux 3 35 3 1700 2100 0 0', ...(o.gps ? ['aux 4 46 2 1300 1700 0 0'] : []),
      // Plan de vol (Betaflight 2026.6, syntaxe inventée ici) : seule compte la ligne masquée par la station.
      ...(o.master && o.gps ? ['', '# waypoint', `waypoint 0 ${POSITION_FACTICE} ${POSITION_FACTICE} 50`] : []),
      '', '# master', 'set serialrx_provider = CRSF',
      `set motor_pwm_protocol = ${o.moteursSansProtocole ? 'DISABLED' : 'DSHOT600'}`, 'set dshot_bidir = ON',
      'set osd_displayport_device = MSP', 'set displayport_msp_serial = 1', 'set vcd_video_system = HD',
      'set osd_gps_lat_pos = 2453', 'set osd_gps_lon_pos = 2485', `set craft_name = ${o.nom}`,
      '', 'profile 0',
      '', 'rateprofile 0',
      '', '# rateprofile 0', 'set roll_srate = 67', 'set pitch_srate = 67', 'set yaw_srate = 60',
      // Fin vue sur le vrai 4.5.3 : « # save configuration » puis « save », sans `batch end`.
      '', '# save configuration', 'save',
    ];
  }

  const envoyerTexte = (s) => envoyer(encodeur.encode(s));
  const envoyerLignes = (lignes) => envoyerTexte(lignes.map((l) => `${l}\r\n`).join(''));

  function entrerCli() {
    enCli = true;
    cliVu = true;
    ligne = '';
    envoyerTexte("\r\nEntering CLI Mode, type 'exit' to reboot, or 'help'\r\n\r\n# ");
  }

  function recevoirCli(b) {
    if (b === 13 || b === 10) {
      if (!ligne) return; // Entrée sur une ligne vide : rien (comme cli.c)
      let l = ligne;
      ligne = '';
      envoyerTexte('\r\n');
      const diese = l.indexOf('#'); // la fin de ligne après `#` est un commentaire
      if (diese >= 0) l = l.slice(0, diese);
      l = l.replace(/ +$/, '');
      if (l) executer(l);
      if (enCli && !inviteRetardee) envoyerTexte('\r\n# ');
      inviteRetardee = false;
    } else if (b === 127) {
      if (ligne) { ligne = ligne.slice(0, -1); envoyerTexte('\x08 \x08'); }
    } else if (b === 4 && !ligne) {
      executer('exit'); // CTRL-D
    } else if (b >= 32 && b <= 126 && b !== 0x3f && ligne.length < 256) { // `?` = aide à la saisie, ignorée ici
      if (!ligne && b === 32) return; // espaces de tête ignorés
      ligne += String.fromCharCode(b);
      envoyerTexte(String.fromCharCode(b));
    }
  }

  function executer(l) {
    historique.cli.push(l);
    const [motCle, ...args] = l.trim().split(/\s+/);
    switch (motCle.toLowerCase()) {
      case 'version': envoyerLignes(texteVersion()); break;
      case 'status': envoyerLignes(texteStatus()); break;
      case 'diff':
      case 'dump': {
        const texte = texteDiff().map((x) => `${x}\r\n`).join('');
        const coupure = texte.indexOf('\r\n# save configuration');
        if (!o.pauseDiff || coupure < 0) { envoyerTexte(texte); break; }
        envoyerTexte(texte.slice(0, coupure + 4)); // s'arrête sur « \r\n# » : ressemble à l'invite
        inviteRetardee = true;
        setTimeout(() => envoyerTexte(`${texte.slice(coupure + 4)}\r\n# `), o.pauseDiff);
        break;
      }
      case 'exit': {
        // Vrai 4.5.3 : `exit noreboot` redémarre sans rien écrire. Master : sortie sans redémarrage (supposé).
        const sansRedemarrage = o.master && (args[0] || '').toLowerCase() === 'noreboot';
        if (o.master || !(args[0] || '')) envoyerTexte(`\r\n# leaving CLI mode, ${sansRedemarrage ? 'no reboot' : 'unsaved changes lost'}\r\n`);
        enCli = false;
        analyseur.reinitialiser();
        if (!sansRedemarrage) redemarrage = true; // la carte redémarre : le port USB se ferme
        break;
      }
      default: envoyerLignes(["###ERROR IN input: UNKNOWN COMMAND, TRY 'HELP'###"]);
    }
  }

  // --- Octets : entrée (station → drone) et sortie par paquets de 64 (comme l'USB) ---
  function ecrire(octets) {
    if (ferme || o.muet) return;
    for (let k = 0; k < octets.length; k++) {
      const b = octets[k];
      if (enCli) { recevoirCli(b); continue; }
      // Entre deux trames MSP, seul `$` démarre une trame ; les autres octets ont un sens spécial (comme msp_serial.c).
      if (b !== 0x24 && analyseur.auRepos()) {
        historique.horsTrame.push(b);
        if (b === 0x23 && !o.cliBloque) entrerCli(); // `#` → CLI
        else if (b === 0x52 || b === 0x46) { // « R » / « F » → la vraie carte part en DFU / chargeur flash
          historique.dfu = true;
          terminer('La carte est partie en mode DFU (octet « R » ou « F » reçu hors trame).');
          return;
        }
        continue;
      }
      analyseur.pousser([b]);
    }
  }

  function envoyer(octets) {
    if (ferme) return;
    for (let k = 0; k < octets.length; k++) sortie.push(octets[k]);
    if (!minuteur) minuteur = setTimeout(pomper, o.latence);
  }

  function pomper() {
    minuteur = null;
    if (ferme) return;
    if (sortie.length) {
      const paquet = Uint8Array.from(sortie.splice(0, 64));
      for (const f of [...ecouteurs]) f(paquet);
    }
    if (ferme) return;
    if (sortie.length) { if (!minuteur) minuteur = setTimeout(pomper, o.latence); }
    else if (redemarrage) terminer('La carte redémarre : le port USB se ferme.');
  }

  function terminer(raison) {
    if (ferme) return;
    ferme = true;
    clearTimeout(minuteur);
    minuteur = null;
    sortie.length = 0;
    for (const f of [...fins]) f(raison);
    ecouteurs.clear();
    fins.clear();
  }

  return {
    nom: 'simulation',
    ecrire,
    surDonnees(f) { ecouteurs.add(f); return () => { ecouteurs.delete(f); }; },
    surFin(f) { fins.add(f); return () => { fins.delete(f); }; },
    async fermer() { terminer(null); },
    /** Pour les tests : câble arraché en plein bilan. */
    debrancher(raison = 'La carte a été débranchée.') { terminer(raison); },
    get enCli() { return enCli; },
    get ferme() { return ferme; },
    historique,
  };
}
