// Station Issuru — couche 3 (comprendre). PUR : Node ET navigateur (aucun import `node:`).
// Relevé du drone (bilan-drone.mjs) → points en français simple :
//   { verdict: 'ok'|'attention'|'probleme', points: [{ sujet, niveau, titre, detail, conseil }], resume }
// niveau : 'ok' · 'info' · 'attention' · 'probleme'.
// Seuils PROVISOIRES : à ajuster après les premiers vrais bilans (station/etat.md).
import { lireDiff, expliquer } from './betaflight.mjs';
import { ECHELLE_ACC } from './msp-messages.mjs';

const RANG = { ok: 0, info: 1, attention: 2, probleme: 3 };

// Drapeaux d'armement : niveau, explication, conseil. `usb` = normal quand seul l'USB alimente le drone
// (l'O3 et les ESC ne sont pas alimentés par l'USB : pas de radio, pas de télémétrie moteurs).
const DRAPEAUX = {
  NOGYRO: ['probleme', 'Gyroscope absent', 'Ne pas voler : carte abîmée ou mauvais firmware (cible).'],
  FAILSAFE: ['attention', 'Failsafe actif (radio perdue)', 'Manette allumée et bindée ?', true],
  RXLOSS: ['attention', 'Pas de signal radio', 'Manette allumée ? O3 alimenté par une batterie ? Bind fait ?', true],
  NOT_DISARMED: ['info', 'Pas désarmé depuis le dernier armement', "Remets l'interrupteur ARM sur OFF."],
  BOXFAILSAFE: ['attention', 'Interrupteur failsafe activé', 'Remets-le sur OFF.'],
  RUNAWAY: ['probleme', 'Emballement détecté au décollage', 'Vérifie le sens des moteurs et des hélices, puis débranche la batterie.'],
  CRASH: ['attention', 'Crash détecté', 'Débranche la batterie pour remettre à zéro.'],
  THROTTLE: ['attention', 'Gaz pas en bas', 'Baisse les gaz à fond avant d\'armer.'],
  ANGLE: ['attention', 'Drone trop penché pour armer', 'Pose-le à plat.'],
  BOOTGRACE: ['info', 'Délai de démarrage', 'Attendre quelques secondes.', true],
  NOPREARM: ['attention', 'Pre-arm pas activé', "Active l'interrupteur PREARM avant ARM."],
  LOAD: ['attention', 'Processeur trop chargé', 'Baisser la fréquence PID ou couper des fonctions.'],
  CALIB: ['info', 'Calibration en cours', 'Ne pas bouger le drone.', true],
  CLI: ['info', 'Mode CLI ouvert (par la station ou Betaflight)', 'Normal après un bilan. Pour armer : débranche puis rebranche le drone (sécurité de Betaflight).', true],
  CMS: ['info', 'Menu OSD ouvert', 'Ferme le menu avec les manches.'],
  BST: ['info', 'Outil BST branché', ''],
  MSP: ['info', 'Branché au PC (MSP)', 'Normal pendant le bilan.', true],
  PARALYZE: ['attention', 'Mode paralyse activé', 'Redémarre la carte.'],
  GPS: ['attention', 'Pas assez de satellites pour le retour GPS', 'Dehors, attendre plus de satellites.'],
  RESCUE_SW: ['attention', 'Interrupteur GPS Rescue activé', 'Remets-le sur OFF.'],
  DSHOT_TELEM: ['attention', 'Pas de télémétrie des moteurs (DShot)', 'Avec batterie : vérifier dshot_bidir et les ESC.', true],
  REBOOT_REQD: ['attention', 'Redémarrage requis', 'Débranche puis rebranche le drone.'],
  DSHOT_BBANG: ['attention', 'Erreur DShot bitbang', 'Essayer dshot_bitbang = OFF.'],
  NO_ACC_CAL: ['attention', 'Accéléromètre pas calibré', "Drone bien à plat → Betaflight, onglet Configuration → calibrer l'accéléromètre."],
  MOTOR_PROTO: ['probleme', 'Protocole moteurs désactivé', 'Onglet Configuration : choisir DSHOT600 (ou DSHOT300).'],
  FLIP_SWITCH: ['info', 'Interrupteur turtle (crashflip) activé', 'Remets-le sur OFF.'],
  ALT_HOLD_SW: ['info', 'Interrupteur maintien d\'altitude activé', 'Remets-le sur OFF.'],
  POS_HOLD_SW: ['info', 'Interrupteur maintien de position activé', 'Remets-le sur OFF.'],
  AUTOPILOT_SW: ['info', 'Interrupteur pilote auto activé', 'Remets-le sur OFF.'],
  ARM_SWITCH: ['attention', 'Interrupteur ARM déjà sur ON', 'Mets ARM sur OFF, puis de nouveau ON.'],
};

const rond = (x, n = 1) => (x === null || x === undefined || Number.isNaN(x) ? null : Math.round(x * 10 ** n) / 10 ** n);

export function diagnostiquer(releve) {
  const points = [];
  const p = (sujet, niveau, titre, detail = '', conseil = '') => points.push({ sujet, niveau, titre, detail, conseil });
  const c = releve.carte || {};
  const st = releve.statut || {};
  const m = releve.mesures || {};
  const cli = releve.cli && releve.cli.ok ? releve.cli : null;
  const cs = cli?.status || null;

  // --- Carte ---
  if (!c.api) {
    p('carte', 'probleme', 'La carte ne répond pas', 'Aucune réponse MSP.', 'Câble données ? Betaflight et DJI Assistant fermés ?');
  } else {
    if (c.firmware && c.firmware !== 'BTFL') p('carte', 'info', `Firmware ${c.firmware} (pas Betaflight)`, 'Le bilan est prévu pour Betaflight : certains points peuvent manquer.');
    const nomCarte = c.nomCarte || cli?.version?.nomCarte || c.cible || 'carte inconnue';
    const logiciel = c.firmware === 'BTFL' ? 'Betaflight' : c.firmware || 'Firmware ?';
    p('carte', 'ok', `${logiciel} ${c.version || '?'} · ${nomCarte}`, `API MSP ${c.api}${c.nom ? ` · nom « ${c.nom} »` : ''}`);
    if (c.problemes?.moteursSansProtocole) p('carte', 'probleme', 'Protocole moteurs désactivé', '', DRAPEAUX.MOTOR_PROTO[2]);
    if (c.problemes?.accNonCalibre) p('carte', 'attention', 'Accéléromètre pas calibré', '', DRAPEAUX.NO_ACC_CAL[2]);
  }

  // Carte muette (ni MSP ni CLI) : on ne sait rien de la batterie ni du GPS, donc on n'en parle pas.
  const connu = !!c.api || !!cs;

  // --- Capteurs ---
  const noms = st.drapeaux?.noms || cs?.drapeaux || [];
  const modele = (k) => (cs?.capteurs?.[k] && cs.capteurs[k] !== 'aucun' ? cs.capteurs[k] : null);
  const gyroLa = !noms.includes('NOGYRO') && (st.capteurs?.gyro || !!modele('gyro'));
  if (st.capteurs || cs) {
    if (!gyroLa) p('capteurs', 'probleme', 'Gyroscope non détecté', '', DRAPEAUX.NOGYRO[2]);
    const accLa = st.capteurs?.acc || !!modele('acc');
    if (!accLa) p('capteurs', 'attention', "Pas d'accéléromètre", 'Sans lui : pas de mode ANGLE ni HORIZON (auto-niveau).');
    const liste = [
      gyroLa && `gyro${modele('gyro') ? ` ${modele('gyro')}` : ''}`,
      accLa && 'accéléro',
      (st.capteurs?.baro || modele('baro')) && 'baromètre',
      (st.capteurs?.mag || modele('mag')) && 'compas',
      st.capteurs?.gps && 'GPS',
    ].filter(Boolean);
    if (gyroLa) p('capteurs', 'ok', `Capteurs : ${liste.join(', ')}`);
  }

  // --- Horizon (accéléromètre) ---
  if (m.horizon) {
    const pente = Math.max(Math.abs(m.horizon.roulis), Math.abs(m.horizon.tangage));
    const detail = `roulis ${rond(m.horizon.roulis)}° · tangage ${rond(m.horizon.tangage)}°`;
    if (pente > 25) p('horizon', 'attention', `Le drone penche de ${Math.round(pente)}°`, detail, "Pose-le à plat. S'il est à plat et que l'angle reste : recalibrer l'accéléromètre.");
    else if (pente > 5) p('horizon', 'info', `Légère pente (${Math.round(pente)}°)`, detail, 'Normal si la table ou le drone ne sont pas tout à fait à plat.');
    else p('horizon', 'ok', 'Horizon à plat', detail);
  }
  if (m.acc && typeof m.acc.norme === 'number') {
    const g = m.acc.norme;
    const echelle = m.acc.echelle ? `Échelle MSP : ${m.acc.echelle} par g.` : 'Il ne renvoie que des zéros : absent, désactivé ou en panne.';
    if (g < 0.85 || g > 1.15) p('horizon', 'attention', `L'accéléromètre mesure ${rond(g, 2)} g au repos`, `Attendu : environ 1 g. ${echelle}`, "Recalibrer l'accéléromètre ; si ça reste faux : capteur abîmé (crash ?).");
    if (m.acc.echelle && m.acc.echelle !== ECHELLE_ACC) p('horizon', 'attention', `Échelle de l'accéléromètre inhabituelle (${m.acc.echelle} par g)`, `Betaflight 4.5 et plus récent envoient ${ECHELLE_ACC} par g.`, 'Vieux Betaflight ou capteur à vérifier.');
  }

  // --- Gyroscope au repos ---
  if (m.gyro) {
    const derive = Math.max(...m.gyro.moyenne.map(Math.abs));
    const bruit = Math.max(...m.gyro.ecartType);
    const detail = `dérive ${rond(derive)} °/s · bruit ${rond(bruit)} °/s (${m.echantillons} mesures)`;
    if (derive > 40) p('gyro', 'probleme', 'Le gyroscope dérive fort', detail, 'Drone bien posé ? Sinon capteur abîmé : ne pas voler.');
    else if (derive > 8) p('gyro', 'attention', 'Le gyroscope dérive', detail, 'Laisse le drone immobile au branchement (il se calibre au démarrage), puis refais le bilan.');
    if (bruit > 5) p('gyro', 'attention', 'Le gyroscope tremble alors que le drone est posé', `bruit ${rond(bruit)} °/s (${m.echantillons} mesures)`, 'Pose le drone sur la table pendant le bilan. Si ça reste : vibrations ou capteur abîmé.');
    if (derive <= 8 && bruit <= 5) p('gyro', 'ok', 'Gyroscope calme au repos', detail);
  } else if (gyroLa) {
    p('gyro', 'info', 'Gyroscope pas mesuré', 'Pas assez de mesures.');
  }

  // --- Batterie ---
  const bat = m.batterie;
  const tension = bat?.tension ?? m.analogique?.tension ?? cs?.tension ?? null;
  const batterieLa = tension !== null && tension >= 2 && bat?.etatCode !== 3;
  if (!connu) {
    // rien à dire
  } else if (!batterieLa) {
    p('batterie', 'info', 'Pas de batterie : USB seul', "Normal pour un bilan. L'O3, la radio et les moteurs sont éteints.", 'Pour tester la manette et les moteurs : batterie branchée, HÉLICES ENLEVÉES.');
  } else {
    const cellules = bat?.cellules || cs?.cellules || 0;
    if (!cellules) {
      p('batterie', 'info', `Batterie à ${rond(tension, 2)} V`, 'Nombre de cellules inconnu.');
    } else {
      const parCellule = tension / cellules;
      const detail = `${cellules}S · ${rond(tension, 2)} V · ${rond(parCellule, 2)} V par cellule`;
      if (parCellule >= 4.15) p('batterie', 'ok', 'Batterie pleine', detail);
      else if (parCellule >= 3.7) p('batterie', 'ok', 'Batterie correcte', detail);
      else if (parCellule >= 3.5) p('batterie', 'info', 'Batterie basse', detail, 'À recharger avant de voler.');
      else if (parCellule >= 3.3) p('batterie', 'attention', 'Batterie très basse', detail, 'Recharger. Ne pas voler.');
      else p('batterie', 'probleme', 'Batterie vide ou abîmée', detail, 'Ne pas voler. Sous 3,3 V par cellule une LiPo peut gonfler : surveiller.');
    }
  }

  // --- Manette (radio) ---
  const sansRadio = noms.includes('RXLOSS') || noms.includes('FAILSAFE');
  const canaux = m.manette?.canaux || [];
  if (sansRadio) {
    if (!batterieLa) p('manette', 'info', 'Pas de signal radio', "Normal en USB seul : l'O3 (qui reçoit la manette) n'est pas alimenté.", 'Pour tester : batterie branchée (sans hélices), manette allumée.');
    else p('manette', 'attention', 'Pas de signal radio', '', DRAPEAUX.RXLOSS[2]);
  } else if (canaux.length >= 4 && !(st.drapeaux?.noms || cs?.drapeaux)) {
    // Sans les drapeaux, on ne sait pas si la radio est perdue (les canaux restent à leur dernière valeur).
    p('manette', 'info', 'Radio non vérifiée', 'Les raisons de non-armement sont illisibles : impossible de savoir si la manette est reçue.', '');
  } else if (canaux.length >= 4) {
    p('manette', 'ok', `Manette reçue : ${canaux.length} canaux`, `roulis ${canaux[0]} · tangage ${canaux[1]} · lacet ${canaux[2]} · gaz ${canaux[3]} µs`);
    if (canaux[3] > 1050) p('manette', 'info', `Gaz pas tout en bas (${canaux[3]} µs)`, '', 'Le drone refusera d\'armer tant que les gaz ne sont pas en bas.');
    ['roulis', 'tangage', 'lacet'].forEach((nom, i) => {
      if (Math.abs(canaux[i] - 1500) > 30) p('manette', 'info', `Manche ${nom} pas centré (${canaux[i]} µs)`, 'Attendu : environ 1500 µs.', 'Lâche le manche ; si ça reste : trims ou calibration de la manette.');
    });
  }

  // --- GPS (jamais de position ici : seulement le nombre de satellites) ---
  const gpsLa = st.capteurs?.gps || (cs?.gps && !/NOT ENABLED/i.test(cs.gps));
  if (!connu) {
    // rien à dire
  } else if (!gpsLa) {
    p('gps', 'info', 'Pas de GPS détecté', '', "S'il y en a un : port GPS (onglet Ports) et fonction GPS (onglet Configuration).");
  } else {
    const sats = m.gps?.satellites ?? cs?.satellites ?? null;
    if (sats === null) p('gps', 'info', 'GPS présent', 'Satellites non lus.');
    else if (sats >= 8) p('gps', 'ok', `GPS : ${sats} satellites`, m.gps?.fix ? 'Position trouvée (non affichée).' : '');
    else p('gps', 'info', `GPS : ${sats} satellites`, "Normal à l'intérieur.", 'Dehors, attendre au moins 8 satellites avant de voler (retour GPS).');
  }

  // --- Processeur ---
  const charge = st.chargeCpu ?? cs?.cpu ?? null;
  const temp = st.tempCpu ?? cs?.tempCpu ?? null;
  if (charge !== null || temp !== null) {
    const detail = [charge !== null && `charge ${charge} %`, temp !== null && `${temp} °C`, st.cycleUs && `boucle ${rond(1000 / st.cycleUs, 1)} kHz`].filter(Boolean).join(' · ');
    if (charge > 75) p('processeur', 'attention', 'Processeur très chargé', detail, 'Baisser la fréquence PID ou couper des fonctions.');
    if (temp > 75) p('processeur', 'attention', 'Processeur chaud', detail, 'Laisser refroidir ; vérifier que rien ne chauffe sur la carte.');
    if (!(charge > 75) && !(temp > 75)) p('processeur', 'ok', 'Processeur normal', detail);
  }
  const i2c = st.erreursI2c || cs?.erreursI2c || 0;
  if (i2c > 0) p('processeur', 'info', `${i2c} erreurs I2C`, 'Le bus I2C relie le baromètre ou le compas.', 'À surveiller : câble ou soudure.');
  if (st.redemarrageRequis) p('processeur', 'attention', 'Redémarrage requis', '', DRAPEAUX.REBOOT_REQD[2]);

  // --- Armement ---
  const raisons = noms.filter((n) => !(n === 'NOGYRO' && points.some((x) => x.titre === 'Gyroscope non détecté')));
  const bloquants = [];
  for (const n of raisons) {
    const [niveau, titre, conseil, usb] = DRAPEAUX[n] || ['info', `Raison inconnue (${n})`, ''];
    const normalUsb = usb && !batterieLa;
    if (n === 'RXLOSS' || n === 'FAILSAFE') continue; // déjà dans « Manette »
    if (!points.some((x) => x.titre === titre)) p('armement', normalUsb ? 'info' : niveau, titre, normalUsb ? 'Normal en USB seul.' : '', normalUsb ? '' : conseil); // pas deux fois le même point
    if (!normalUsb && RANG[niveau] >= RANG.attention) bloquants.push(titre);
  }
  if (noms.length && !bloquants.length && !(sansRadio && batterieLa)) p('armement', 'ok', 'Rien de grave n\'empêche d\'armer', 'Les raisons restantes sont normales pendant un bilan USB.');
  if (!noms.length && st.drapeaux) p('armement', 'ok', 'Aucune raison de refus d\'armer');

  // --- Réglages (diff all) ---
  if (cli?.diff) {
    try {
      const ex = expliquer(lireDiff(cli.diff));
      const r = ex.rates?.max || {};
      p('reglages', 'ok', 'Réglages lus (diff all)', `${ex.ports.length} ports · ${ex.modes.length} modes · rates max ${r.roll ?? '?'}/${r.pitch ?? '?'}/${r.yaw ?? '?'} °/s · moteurs ${ex.resume.protocole}`);
      const niv = { rouge: 'probleme', orange: 'attention', info: 'info' };
      for (const a of ex.alertes) p('reglages', niv[a.niveau] || 'info', a.texte);
    } catch (e) {
      p('reglages', 'info', 'Réglages illisibles', e.message);
    }
  } else {
    p('reglages', 'info', 'Réglages pas lus', releve.cli?.raison || 'CLI indisponible.');
  }

  // --- Station (ce qui a raté pendant le bilan) ---
  for (const r of releve.remarques || []) p('station', 'info', r);
  if (releve.liaison?.crcFaux) p('station', 'info', `${releve.liaison.crcFaux} message(s) abîmé(s) sur l'USB`, '', 'Essaie un autre câble ou un autre port USB.');
  if (releve.erreurs?.length) p('station', 'info', `${releve.erreurs.length} mesure(s) ratée(s)`, releve.erreurs.slice(0, 5).join(' · '));

  const pire = points.reduce((x, y) => (RANG[y.niveau] > RANG[x] ? y.niveau : x), 'ok');
  const verdict = pire === 'probleme' ? 'probleme' : pire === 'attention' ? 'attention' : 'ok';
  const nb = (n) => points.filter((x) => x.niveau === n).length;
  const resume = verdict === 'probleme' ? `${nb('probleme')} problème(s) : ne pas voler avant de les régler.`
    : verdict === 'attention' ? `${nb('attention')} point(s) à regarder.`
      : 'Tout va bien.';
  points.sort((a, b) => RANG[b.niveau] - RANG[a.niveau]);
  return { verdict, points, resume };
}
