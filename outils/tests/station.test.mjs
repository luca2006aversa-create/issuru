// Station Issuru — tests (node:test, aucune dépendance). Lancer : node --test D:/Issuru/outils/tests/station.test.mjs (~30 s)
// Couvre : trames MSP, décodeurs, liste blanche, CLI en lecture seule, masquage des données privées,
// bilan complet sur le faux drone (aucune fuite, aucune écriture), commande bilan.mjs (jamais d'écrasement).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { crc8DvbS2, encoderTrame, creerAnalyseurMsp, creerClientMsp } from '../lib/msp.mjs';
import { MSP, LECTURE, Ecrivain, decoder, echelleAcc, ECHELLE_ACC, ECHELLE_GYRO } from '../lib/msp-messages.mjs';
import { estLecture, lireStatus, masquerPrive } from '../lib/cli-bf.mjs';
import { faireBilan } from '../lib/bilan-drone.mjs';
import { creerFauxDrone, SCENARIOS, MARQUE_POSITION } from '../lib/faux-drone.mjs';
import { main } from '../bilan.mjs';

const MCU_DEBUT = '2c000030'; // début du mcu_id du faux drone
const octets = (s) => [...s].map((c) => c.charCodeAt(0));

// --- Couche 2 : trames MSP ---
test('crc8 DVB-S2 : « 123456789 » donne 0xBC', () => {
  assert.equal(octets('123456789').reduce((c, b) => crc8DvbS2(c, b), 0), 0xbc);
});

test('trame v1 de MSP_API_VERSION = 24 4D 3C 00 01 01', () => {
  assert.deepEqual([...encoderTrame(1)], [0x24, 0x4d, 0x3c, 0x00, 0x01, 0x01]);
});

test('analyseur : v1, v2, déchets, morceaux coupés, crc faux', () => {
  const recues = [];
  const a = creerAnalyseurMsp((t) => recues.push(t));
  const v1 = [...encoderTrame(MSP.NAME, octets('SIMU'), { direction: '>' })];
  const v2 = [...encoderTrame(0x1001, [1, 2, 3], { version: 2, direction: '>' })];
  const faux = [...encoderTrame(MSP.NAME, octets('AB'), { direction: '>' })];
  faux[faux.length - 1] ^= 0xff;
  const flux = [0x00, 0x41, 0xff, ...v1, ...faux, 0x13, ...v2];
  for (let k = 0; k < flux.length; k += 3) a.pousser(flux.slice(k, k + 3)); // par morceaux de 3 octets
  assert.equal(recues.length, 2);
  assert.equal(recues[0].cmd, MSP.NAME);
  assert.equal(new TextDecoder().decode(recues[0].donnees), 'SIMU');
  assert.equal(recues[1].version, 2);
  assert.equal(recues[1].cmd, 0x1001);
  assert.deepEqual([...recues[1].donnees], [1, 2, 3]);
  assert.equal(a.stats.crcFaux, 1);
  assert.ok(a.auRepos());
});

test('analyseur : trame jumbo (plus de 255 octets en v1)', () => {
  const recues = [];
  const a = creerAnalyseurMsp((t) => recues.push(t));
  const donnees = Array.from({ length: 300 }, (_, i) => i & 0xff);
  a.pousser(encoderTrame(MSP.BOXNAMES, donnees, { direction: '>' }));
  assert.equal(recues.length, 1);
  assert.equal(recues[0].donnees.length, 300);
});

// --- Décodeurs ---
test('accéléro : 2048 par g ; secours 512, 1024, 4096, 256 ; zéros → null', () => {
  assert.equal(ECHELLE_ACC, 2048);
  assert.equal(echelleAcc(2048), 2048);
  assert.equal(echelleAcc(2048 * 1.5), 2048); // capteur un peu faux : on ne le cache pas
  assert.equal(echelleAcc(512), 512);
  assert.equal(echelleAcc(1024), 1024); // 0,5 g en 2048 : limite exclue → cherche l'échelle qui donne ~1 g
  assert.equal(echelleAcc(4096), 4096); // 2 g en 2048 : limite exclue → idem
  assert.equal(echelleAcc(256), 256);
  assert.equal(echelleAcc(0), null);
});

test('gyro : valeur brute ÷ 16,4 = °/s', () => {
  const e = new Ecrivain();
  [0, 0, 2048, 164, -328, 0, 0, 0, 0].forEach((x) => e.i16(x));
  const imu = decoder.imu(e.fini());
  assert.equal(ECHELLE_GYRO, 16.4);
  assert.deepEqual(imu.accBrut, [0, 0, 2048]);
  assert.equal(imu.gyro[0], 10);
  assert.equal(imu.gyro[1], -20);
});

// --- Liste blanche ---
test('client MSP : refuse 214 (moteurs) et 68 (redémarrage) sans rien envoyer', async () => {
  const envoyes = [];
  const transport = { ecrire: (o) => envoyes.push(o), surDonnees: () => () => {}, surFin: () => () => {} };
  const c = creerClientMsp(transport);
  for (const cmd of [214, 68]) {
    assert.ok(!LECTURE.has(cmd));
    await assert.rejects(c.demander(cmd), (e) => e.bloquee === true);
  }
  assert.equal(envoyes.length, 0);
  c.fermer();
});

test('CLI : estLecture accepte la lecture, refuse toute écriture', () => {
  for (const l of ['status', 'version', 'diff all', 'get gyro', 'serial', 'aux', 'dump']) assert.ok(estLecture(l), l);
  for (const l of ['save', 'defaults', 'set x = 1', 'serial 0 1', 'aux 0 0 0', 'bl', 'dfu', 'exit', 'status; save',
    '# x', 'status\rsave', '', 'feature -GPS']) assert.ok(!estLecture(l), l);
});

// --- lireStatus ---
test('lireStatus : format 4.5', () => {
  const s = lireStatus([
    'MCU F405 Clock=168MHz, Vref=3.30V, Core temp=41degC',
    'Configuration: CONFIGURED, size: 3412, max available: 16384',
    'GYRO=ICM42688P, ACC=ICM42688P, BARO=NONE',
    'CPU:12%, cycle time: 125, GYRO rate: 8000, RX rate: 0, System rate: 1000',
    'Voltage: 1640 * 0.01V (4S battery - OK)', 'I2C Errors: 3', 'Arming disable flags: RXLOSS CLI',
  ].join('\n'));
  assert.equal(s.mcu, 'F405');
  assert.equal(s.config, 'CONFIGURED');
  assert.equal(s.capteurs.gyro, 'ICM42688P');
  assert.equal(s.capteurs.baro, 'aucun');
  assert.equal(s.cpu, 12);
  assert.equal(s.tension, 16.4);
  assert.equal(s.cellules, 4);
  assert.equal(s.erreursI2c, 3);
  assert.deepEqual(s.drapeaux, ['RXLOSS', 'CLI']);
});

test('lireStatus : format master, ligne GPS enrichie jamais rendue', () => {
  const texte = [
    'MCU: F405 CLK=168MHz, Vref=3.30V, Core temp=41degC',
    'CONFIG: CONFIGURED (3412b / 16384b), last reset: POWER',
    'DEVICES DETECTED: SPI=1 (0 errors), I2C=1 (2 errors)',
    'GYRO: (1) ICM42688P enabled locked dma', 'ACC: ICM42688P',
    'CPU:9%, cycle time: 125, GYRO rate: 8000, RX rate: 0, System rate: 1000',
    'Voltage: 16.40V (4S battery - OK)',
    'GPS: connected, UART3 115200', '  sats: 11, 38 dBHz, 12.3456789 12.3456789, alt: 52 m',
    'Arming disable flags: CLI',
  ].join('\n');
  const s = lireStatus(texte);
  assert.equal(s.mcu, 'F405');
  assert.equal(s.config, 'CONFIGURED');
  assert.equal(s.capteurs.gyro, 'ICM42688P');
  assert.equal(s.tension, 16.4);
  assert.equal(s.erreursI2c, 2);
  assert.equal(s.satellites, 11);
  assert.ok(!JSON.stringify(s).includes(MARQUE_POSITION));
});

// --- Vie privée ---
test('masquerPrive : garde les réglages, masque positions et identifiants', () => {
  const gardees = ['set osd_gps_lat_pos = 2453', 'set osd_gps_lon_pos = 2485', 'set osd_stat_bitmask = 14124831',
    'aux 0 0 0 1700 2100 0 0', 'serial 0 64 115200 57600 0 115200', 'set gps_rescue_min_sats = 8'];
  const masquees = ['GPS: pos: 1, 2', '  sats: 11, 45.123456 5.123456', 'waypoint 0 1 2 50', 'mcu_id 2c0000300d51',
    'signature 00ff', 'set gps_rescue_home_lat = 451234567', 'x 123456789 y', 'lat: 1'];
  const sortie = masquerPrive([...gardees, ...masquees].join('\n')).split('\n');
  gardees.forEach((l, i) => assert.equal(sortie[i], l));
  masquees.forEach((l, i) => assert.match(sortie[gardees.length + i], /^# \(ligne masquée par la station/, l));
});

// --- Bilan complet sur le faux drone ---
for (const [nom, attendu] of [['normal', 'ok'], ['crash', 'probleme'], ['gps', 'ok']]) {
  test(`bilan « ${nom} » : verdict ${attendu}, aucune fuite, lecture seule`, async () => {
    const d = creerFauxDrone(SCENARIOS[nom]);
    const r = await faireBilan(d, { duree: 500 });
    await d.fermer();
    const t = JSON.stringify(r);
    assert.equal(r.diagnostic.verdict, attendu);
    assert.ok(!t.includes(MARQUE_POSITION), 'position GPS dans le relevé');
    assert.ok(!t.includes(MCU_DEBUT), 'mcu_id dans le relevé');
    assert.ok(!/latitude|longitude/i.test(t));
    assert.ok(d.historique.msp.every((c) => LECTURE.has(c)), 'commande MSP hors liste blanche');
    // « $M<… » = trames MSP tapées dans un CLI resté ouvert (cas reste-en-cli) : commencent par « $ », jamais une commande.
    assert.ok(d.historique.cli.every((l) => estLecture(l) || l === 'exit noreboot' || /^\$[MX]</.test(l)), 'commande CLI qui écrit');
    assert.ok(d.historique.horsTrame.every((b) => b === 0x23 || b === 0x0d), 'octet dangereux hors trame');
    assert.equal(d.historique.dfu, false);
    assert.equal(r.mesures.acc.echelle, 2048);
    assert.equal(r.mesures.gyro.lsbParDps, ECHELLE_GYRO);
  });
}

// Vrai 4.5.3 : sortir du CLI fait redémarrer la carte → le bilan s'arrête et demande de relancer.
test('bilan « reste-en-cli » : la carte redémarre pour sortir du CLI, « relance le bilan », lecture seule', async () => {
  const d = creerFauxDrone(SCENARIOS['reste-en-cli']);
  const r = await faireBilan(d, { duree: 500 });
  await d.fermer();
  assert.match(JSON.stringify(r), /Relance le bilan/);
  assert.ok(d.historique.cli.every((l) => estLecture(l) || l === 'exit noreboot' || /^\$[MX]</.test(l)), 'commande CLI qui écrit');
  assert.ok(d.historique.horsTrame.every((b) => b === 0x23 || b === 0x0d), 'octet dangereux hors trame');
  assert.equal(d.historique.dfu, false);
  // Master : sortie sans redémarrage → le bilan continue normalement.
  const m = creerFauxDrone({ ...SCENARIOS['reste-en-cli'], master: true });
  const rm = await faireBilan(m, { duree: 500 });
  await m.fermer();
  assert.equal(rm.diagnostic.verdict, 'ok');
});

test('bilan « crash » : dérive du gyro vue autour de 45 °/s', async () => {
  const d = creerFauxDrone({ ...SCENARIOS.crash, gyroBruit: 0 });
  const r = await faireBilan(d, { duree: 400, avecCli: false });
  await d.fermer();
  assert.ok(Math.abs(r.mesures.gyro.moyenne[0] - 45 * 16.384 / 16.4) < 0.2, String(r.mesures.gyro.moyenne[0]));
});

test('bilan « muet » : la carte ne répond pas → problème', async () => {
  const d = creerFauxDrone(SCENARIOS.muet);
  const r = await faireBilan(d, { duree: 300 });
  await d.fermer();
  assert.equal(r.diagnostic.verdict, 'probleme');
});

test('vieux Betaflight (512 par g) : échelle retrouvée + point « inhabituelle »', async () => {
  const d = creerFauxDrone({ echelleAcc: 512 });
  const r = await faireBilan(d, { duree: 400, avecCli: false });
  await d.fermer();
  assert.equal(r.mesures.acc.echelle, 512);
  assert.ok(r.diagnostic.points.some((p) => /inhabituelle/.test(p.titre)));
});

// --- La commande ---
test('bilan.mjs --simulation : fichiers datés, jamais écrasés, aucune fuite', async () => {
  const dossier = mkdtempSync(join(tmpdir(), 'station-'));
  try {
    const muet = () => {};
    assert.equal(await main(['--simulation', 'gps', '--duree', '0.5', '--dossier', dossier], { out: muet }), 0);
    assert.equal(await main(['--simulation', 'gps', '--duree', '0.5', '--dossier', dossier], { out: muet }), 0);
    const fichiers = [];
    const parcourir = (d) => readdirSync(d).forEach((n) => { const c = join(d, n); statSync(c).isDirectory() ? parcourir(c) : fichiers.push(c); });
    parcourir(dossier);
    assert.equal(fichiers.filter((f) => f.endsWith('.md')).length, 2, 'deux rapports distincts');
    assert.equal(fichiers.filter((f) => f.endsWith('_diff-all.txt')).length, 1, 'diff inchangé : écrit une seule fois');
    assert.ok(fichiers.some((f) => f.endsWith('flotte.json')));
    for (const f of fichiers) {
      const t = readFileSync(f, 'utf8');
      assert.ok(!t.includes(MARQUE_POSITION), `position dans ${f}`);
      assert.ok(!t.includes(MCU_DEBUT), `mcu_id dans ${f}`);
    }
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
});

// ---------- Ajouts après la relecture croisée (01/12) ----------
import { choisirPort } from '../usb/usb.mjs';
import { gereNoreboot } from '../lib/cli-bf.mjs';
import { nomDrapeau, nomsDrapeaux } from '../lib/msp-messages.mjs';

test('choisirPort : DJI et DFU refusés, adaptateur seulement avec --adaptateur, COM vérifié', () => {
  const app = [
    { nom: 'STM32 VCP', port: 'COM5', genre: 'carte', famille: 'STM32' },
    { nom: 'CP210x', port: 'COM6', genre: 'pont', famille: 'CP210x' },
    { nom: 'DJI', port: 'COM7', genre: 'dji', famille: 'DJI' },
    { nom: 'DFU', port: 'COM8', genre: 'dfu', famille: 'DFU' },
  ];
  assert.equal(choisirPort(app, 'COM5').port, 'COM5');
  assert.throws(() => choisirPort(app, 'COM7'));
  assert.throws(() => choisirPort(app, 'COM8'));
  assert.throws(() => choisirPort(app, 'COM6'));
  assert.equal(choisirPort(app, 'COM6', { adaptateur: true }).douteux, true);
  assert.throws(() => choisirPort(app, 'COM9'));
  assert.throws(() => choisirPort(app, 'COM5; calc'));
  assert.throws(() => choisirPort([app[1]], null)); // jamais d'adaptateur ouvert tout seul
});

test('gereNoreboot : sortie sans redémarrage attendue seulement en API 1.47+ (vrai 4.5.3 : redémarre)', () => {
  assert.equal(gereNoreboot('1.46'), false);
  assert.equal(gereNoreboot('1.47', 'BTFL'), true);
  assert.equal(gereNoreboot('1.45'), false);
  assert.equal(gereNoreboot(null), false);
  assert.equal(gereNoreboot('1.46', 'INAV'), false);
});

test('masquerPrive : bloc GPS du status et positions moins précises masqués', () => {
  const t = masquerPrive('GPS: fix 3D sats 12\n  pos 45.1234 6.5678\nCPU: 12%\nhome 45.12N 6.56E\nangle 45°\nset gyro_lpf1_static_hz = 250');
  assert.ok(!/45\.12|6\.56|45°/.test(t), t);
  assert.ok(t.includes('CPU: 12%'));
  assert.ok(t.includes('set gyro_lpf1_static_hz = 250'));
});

test('drapeaux : bits après 4.5 nommés dans l\'ordre, dernier = ARM_SWITCH, ancien BADRX', () => {
  assert.equal(nomDrapeau(25, 26), 'ARM_SWITCH');
  assert.equal(nomDrapeau(25, 28), 'FLIP_SWITCH');
  assert.equal(nomDrapeau(27, 28), 'ARM_SWITCH');
  assert.equal(nomDrapeau(29, 30), 'ARM_SWITCH');
});

test('LECTURE ne contient aucune commande qui écrit ou redémarre', () => {
  for (const code of [68, 200, 214, 250]) assert.ok(!LECTURE.has(code), `code ${code}`);
});

test('faux drone : 4.5 → la carte redémarre en sortant du CLI (comme le vrai), master → sans redémarrage', async () => {
  const r = await faireBilan(creerFauxDrone(SCENARIOS.normal), { duree: 300 });
  assert.equal(r.cli.sortie, 'redemarrage');
  assert.equal(r.cli.diffComplet, true);
  assert.ok(!r.anomalies?.some?.((a) => /débranche/i.test(a.texte || a)), 'pas de « débranche » pour un redémarrage normal');
  const m = await faireBilan(creerFauxDrone({ master: true }), { duree: 300 });
  assert.equal(m.cli.sortie, 'sans-redemarrage');
});

test('faux drone : pause au milieu du diff (après un « # ») → diff quand même complet', async () => {
  const r = await faireBilan(creerFauxDrone({ pauseDiff: 900 }), { duree: 300 });
  assert.equal(r.cli.diffComplet, true);
  assert.match(r.cli.diff, /^# save configuration\s*$/m);
  assert.match(r.cli.diff, /^save\s*$/m);
});

test('faux drone : Ctrl+C → interrompu', async () => {
  const r = await faireBilan(creerFauxDrone(SCENARIOS.normal), { duree: 300 });
  assert.equal(r.cli.ok, true);
  const ac = new AbortController();
  ac.abort();
  const r2 = await faireBilan(creerFauxDrone(SCENARIOS.normal), { duree: 300, signal: ac.signal });
  assert.equal(r2.interrompu, true);
  assert.notEqual(r2.cli.ok, true); // CLI pas ouvert après un arrêt
});
