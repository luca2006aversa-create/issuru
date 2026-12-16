// Station Issuru — couche 3 (comprendre). PUR : Node ET navigateur (aucun import `node:`).
// Le bilan d'un drone branché en USB, en LECTURE SEULE. Ordre imposé par la carte :
//   1. MSP : identité, état, puis ~2,5 s de mesures (drone posé, immobile)
//   2. CLI : version, status, diff all, puis `exit noreboot` (le MSP est muet pendant le CLI)
//   3. diagnostiquer() → verdict + points en français
// Reçoit un transport { nom, ecrire, surDonnees, surFin, fermer } : usb.mjs, faux-drone.mjs, plus tard WebSerial.
// Ne ferme PAS le transport : c'est à l'appelant de le faire.
// Vie privée : aucune position GPS dans le relevé (décodeurs sans lat/lon, textes CLI masqués) ; ni mcu_id ni signature.
import { MSP, decoder, echelleAcc, ECHELLE_GYRO } from './msp-messages.mjs';
import { creerClientMsp } from './msp.mjs';
import { ouvrirCli, lireStatus, lireVersion, masquerPrive, FIN_DIFF, diffEstComplet } from './cli-bf.mjs';
import { diagnostiquer } from './diagnostic.mjs';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const moy = (t) => t.reduce((s, x) => s + x, 0) / t.length;
const ecart = (t) => { const m = moy(t); return Math.sqrt(moy(t.map((x) => (x - m) ** 2))); };
const RAD = Math.PI / 180;
// Moyenne d'angles juste même vers ±180° (drone retourné après un crash).
const angleMoyen = (t) => Math.atan2(moy(t.map((x) => Math.sin(x * RAD))), moy(t.map((x) => Math.cos(x * RAD)))) / RAD;
const r2 = (x) => Math.round(x * 100) / 100;

/** Bilan complet → relevé { format: 1, date, transport, carte, statut, mesures, cli, liaison, remarques, erreurs, diagnostic }. */
// `signal` (AbortSignal, facultatif) : Ctrl+C → on arrête les mesures, on referme proprement le CLI s'il est ouvert.
export async function faireBilan(transport, { duree = 2500, avecCli = true, journal = () => {}, maintenant = () => new Date(), signal = null } = {}) {
  const date = maintenant().toISOString();
  const erreurs = new Map(); // texte → nombre de fois (pas 30 fois la même ligne)
  const noter = (texte) => erreurs.set(texte, (erreurs.get(texte) || 0) + 1);
  const remarques = [];
  let coupe = false;
  const desabonnerFin = transport.surFin ? transport.surFin(() => { coupe = true; }) : () => {};
  const arrete = () => !!signal?.aborted;
  let sessionCli = null; // la session CLI ouverte, pour l'annuler sur Ctrl+C
  const surArret = () => { client.fermer('Arrêt demandé.'); sessionCli?.annuler(); };
  signal?.addEventListener?.('abort', surArret, { once: true });

  let client = creerClientMsp(transport, { delai: 800 });
  async function lire(nom, cmd, dec, options) {
    try {
      return dec(await client.demander(cmd, [], options));
    } catch (e) {
      noter(e.ferme ? e.message : `${nom} : ${e.message}`);
      return null;
    }
  }
  const lireApi = () => lire('API_VERSION', MSP.API_VERSION, decoder.apiVersion, { delai: 1500 });

  // 1. Contact. Muette ? La carte est peut-être restée en mode CLI (bilan coupé, Configurator fermé d'un coup).
  journal('Contact avec la carte (MSP)…');
  let api = (await lireApi()) || (await lireApi());
  let cliRepond = null;
  if (!api && avecCli && !coupe && !arrete()) {
    journal('Pas de réponse : la carte est peut-être restée en mode CLI. Vérification…');
    client.fermer('Pause du MSP pour sortir du CLI.');
    try {
      sessionCli = await ouvrirCli(transport);
      cliRepond = true;
      // Sortir du CLI. En 4.5 la carte redémarre (sans danger : rien n'est enregistré) → le port se coupe.
      await sessionCli.fermer();
      if (sessionCli.sortie !== 'sans-redemarrage') {
        noter('La carte était restée en mode CLI : elle a redémarré pour en sortir. Relance le bilan dans 5 secondes.');
        cliRepond = false;
      }
    } catch (e) {
      cliRepond = false;
      if (e.resteEnCli) noter('La carte est peut-être restée en mode CLI : débranche puis rebranche le drone.');
    }
    sessionCli = null;
    if (cliRepond && !coupe) {
      client = creerClientMsp(transport, { delai: 800 });
      await pause(300); // la carte repasse en MSP
      api = (await lireApi()) || (await lireApi());
      if (api) {
        erreurs.clear();
        remarques.push("La carte était restée en mode CLI : la station l'a refermé (sans redémarrer).");
      }
    }
  }

  // 2. Identité, état, puis mesures au repos.
  const carte = {};
  let statut = null;
  const mesures = { echantillons: 0 };
  if (api) {
    journal('Identité de la carte…');
    carte.api = api.texte;
    carte.firmware = await lire('FC_VARIANT', MSP.FC_VARIANT, decoder.variante);
    carte.version = (await lire('FC_VERSION', MSP.FC_VERSION, decoder.versionFc))?.texte ?? null;
    const info = await lire('BOARD_INFO', MSP.BOARD_INFO, decoder.infoCarte);
    if (info) {
      Object.assign(carte, { cible: info.cible, nomCarte: info.nomCarte, fabricant: info.fabricant, idCarte: info.id, frequenceGyro: info.frequenceGyro, problemes: info.problemes });
    }
    carte.build = await lire('BUILD_INFO', MSP.BUILD_INFO, decoder.infoBuild);
    carte.nom = (await lire('NAME', MSP.NAME, decoder.nom)) || null;
    carte.empreinte = await lire('UID', MSP.UID, decoder.empreinteUid); // l'UID lui-même n'est jamais gardé

    journal('État, capteurs, batterie…');
    statut = (await lire('STATUS_EX', MSP.STATUS_EX, (d) => decoder.statut(d, true)))
      || (await lire('STATUS', MSP.STATUS, (d) => decoder.statut(d, false)));
    const boites = await lire('BOXNAMES', MSP.BOXNAMES, decoder.nomsModes, { delai: 1500 });
    if (statut && boites) statut.modesNoms = statut.modesActifs.map((b) => boites[b]).filter(Boolean);
    mesures.batterie = await lire('BATTERY_STATE', MSP.BATTERY_STATE, decoder.batterie);
    mesures.analogique = await lire('ANALOG', MSP.ANALOG, decoder.analogique);
    if (statut?.capteurs?.gps) mesures.gps = await lire('RAW_GPS', MSP.RAW_GPS, decoder.gps); // satellites, sans position

    journal(`Mesures pendant ${String(duree / 1000).replace('.', ',')} s : ne touche pas le drone…`);
    const att = [];
    const imu = [];
    let rc = null;
    const t0 = Date.now();
    while (Date.now() - t0 < duree && !client.ferme && !arrete()) {
      const a = await lire('ATTITUDE', MSP.ATTITUDE, decoder.attitude, { delai: 400 });
      const i = await lire('RAW_IMU', MSP.RAW_IMU, decoder.imu, { delai: 400 });
      const r = await lire('RC', MSP.RC, decoder.rc, { delai: 400 });
      if (a) att.push(a);
      if (i) imu.push(i);
      if (r?.length) rc = r;
      await pause(80);
    }
    mesures.echantillons = imu.length;
    mesures.dureeMs = Date.now() - t0;
    if (att.length) mesures.horizon = { roulis: r2(angleMoyen(att.map((a) => a.roulis))), tangage: r2(angleMoyen(att.map((a) => a.tangage))) };
    if (imu.length && statut?.capteurs?.acc !== false) {
      // Échelle déduite au repos (1 g) : voir echelleAcc. Gardée dans le relevé pour la vérifier.
      const normeBrute = moy(imu.map((x) => Math.hypot(...x.accBrut)));
      const echelle = echelleAcc(normeBrute);
      mesures.acc = echelle
        ? { moyenne: [0, 1, 2].map((k) => r2(moy(imu.map((x) => x.accBrut[k])) / echelle)), norme: r2(normeBrute / echelle), echelle }
        : { moyenne: [0, 0, 0], norme: 0, echelle: null };
    }
    if (imu.length >= 2) {
      mesures.gyro = {
        moyenne: [0, 1, 2].map((k) => r2(moy(imu.map((x) => x.gyro[k])))),
        ecartType: [0, 1, 2].map((k) => r2(ecart(imu.map((x) => x.gyro[k])))),
        lsbParDps: ECHELLE_GYRO, // hypothèse d'échelle (valeur brute pour 1 °/s), à vérifier sur le vrai drone
      };
    }
    if (rc) mesures.manette = { canaux: rc.slice(0, 16) };
  }
  const liaison = { ...client.stats, crcFaux: client.analyseur.stats.crcFaux, parasites: client.analyseur.stats.parasites };
  client.fermer('Fin des mesures MSP.');

  // 3. CLI : les textes de la carte (réglages complets). Toujours APRÈS le MSP.
  // CLI : Betaflight seulement (INAV, ArduPilot : autre format). En fin de CLI la carte 4.5 redémarre, sans rien enregistrer.
  const betaflight = !!api && (carte.firmware || 'BTFL') === 'BTFL';
  let cli = { ok: false, raison: !avecCli ? 'CLI non demandé (--sans-cli).' : coupe ? 'Liaison USB coupée.' : arrete() ? 'Arrêt demandé.'
    : !api ? 'La carte ne répond pas.' : !betaflight ? `Firmware ${carte.firmware} : réglages non lus (station prévue pour Betaflight).` : null };
  if (avecCli && !coupe && !arrete() && betaflight) {
    journal('Lecture des réglages (CLI : version, status, diff all)…');
    let session = null;
    try {
      session = await ouvrirCli(transport);
      sessionCli = session;
      const essayer = async (ligne, options) => {
        try {
          return await session.commande(ligne, options);
        } catch (e) {
          noter(e.ferme ? e.message : `CLI « ${ligne} » : ${e.message}`);
          return null;
        }
      };
      const version = await essayer('version', { delai: 3000 });
      const status = await essayer('status', { delai: 5000 });
      // La vraie carte fait des pauses pendant un long diff : on attend la ligne `save` (FIN_DIFF), pas seulement l'invite.
      const diff = await essayer('diff all', { delai: 20000, silence: 400, fin: FIN_DIFF });
      const diffComplet = diffEstComplet(diff); // sinon il est coupé : on ne le garde pas comme référence
      cli = {
        ok: !!(version || status || diff),
        version: version ? lireVersion(version) : null,
        status: status ? lireStatus(status) : null, // lireStatus masque lui-même : ne rend jamais de position
        diff: diff ? masquerPrive(diff) : null,
        diffComplet,
        textes: { version: version ? masquerPrive(version) : null, status: status ? masquerPrive(status) : null },
        raison: !diff ? 'diff all illisible.' : !diffComplet ? 'diff all incomplet (coupé) : pas enregistré.' : null,
      };
    } catch (e) {
      cli = { ok: false, raison: e.message };
      noter(`CLI : ${e.message}`);
      if (e.resteEnCli) noter('La carte est peut-être restée en mode CLI : débranche puis rebranche le drone.');
    } finally {
      if (session) {
        cli.sortieConfirmee = await session.fermer(); // `exit noreboot`, confirmé seulement par « no reboot »
        cli.sortie = session.sortie;
        if (session.sortie === 'redemarrage') remarques.push("Fin du bilan : la carte a redémarré en sortant du CLI (normal en Betaflight 4.5 ; rien n'a été enregistré, les réglages sont inchangés).");
        else if (!cli.sortieConfirmee && !coupe) noter('CLI : sortie non confirmée. Débranche puis rebranche le drone.');
      }
      sessionCli = null;
    }
  }
  signal?.removeEventListener?.('abort', surArret);
  if (arrete()) remarques.push('Bilan interrompu (Ctrl+C) : mesures incomplètes.');
  desabonnerFin();

  const releve = {
    format: 1,
    date,
    transport: transport.nom || null,
    carte,
    statut,
    mesures,
    cli,
    liaison,
    remarques,
    interrompu: arrete(),
    erreurs: [...erreurs].map(([t, n]) => (n > 1 ? `${t} (×${n})` : t)),
  };
  releve.diagnostic = diagnostiquer(releve);
  return releve;
}
