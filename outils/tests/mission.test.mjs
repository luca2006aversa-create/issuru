// Station Issuru — tests du planificateur de missions (node:test, aucune dépendance).
// Lancer : node --test D:/Issuru/outils/tests/mission.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  surface, empreinte, hauteurPourGsd, genererGrille, estimer, verifier, missionJSON, lireMissionJSON,
  versLatLon, depuisLatLon, exporterINAV, exporterQGC, exporterBetaflight, angleDuPlusLongCote, CAMERAS,
} from '../lib/mission.mjs';

const CARRE = [[20, 10], [120, 10], [120, 70], [20, 70]];      // 100 × 60 m
const ORIGINE = { lat: 10, lon: 20, altSol: 50 };              // valeurs inventées, loin de tout lieu réel
const CAM = { nom: 'test', video: false, px: [1000, 750], champH: 90, champV: 73.74 }; // tan(45°)=1 → L = 2h

test('surface et angle du plus long côté', () => {
  assert.equal(surface(CARRE), 6000);
  assert.equal(angleDuPlusLongCote(CARRE), 0);
  assert.equal(Math.round(angleDuPlusLongCote([[0, 0], [10, 10], [0, 12]])), 45);
});

test('emprise et précision au sol (géométrie)', () => {
  const e = empreinte(CAM, 50);
  assert.ok(Math.abs(e.largeur - 100) < 1e-9);      // 2 · 50 · tan 45°
  assert.ok(Math.abs(e.gsdCm - 10) < 1e-9);         // 100 m / 1000 px = 10 cm
  assert.ok(Math.abs(hauteurPourGsd(CAM, 10) - 50) < 1e-9);
});

test('grille : écart des lignes, serpentin, couverture de la zone', () => {
  const p = genererGrille(CARRE, { camera: 'compacte-24mm', hauteur: 30, recouvrementLateral: 0.7, angle: 0 });
  const lignes = p.passes[0].lignes;
  assert.ok(Math.abs(p.ecart - p.emprise.largeur * 0.3) < 1e-9);
  assert.equal(lignes.length, Math.ceil(60 / p.ecart));
  // lignes horizontales, sens alterné, dans la bande y de la zone
  lignes.forEach(([a, b], i) => {
    assert.ok(Math.abs(a[1] - b[1]) < 1e-6);
    assert.ok(a[1] >= 10 && a[1] <= 70);
    assert.equal(i % 2 === 0 ? a[0] < b[0] : a[0] > b[0], true);
  });
  // le bord de la zone est couvert : 1re ligne à moins d'une demi-emprise du bord
  assert.ok(lignes[0][0][1] - 10 <= p.emprise.largeur / 2);
  // décollage → 2 points par ligne → retour
  assert.equal(p.points.length, 2 + 2 * lignes.length);
  assert.deepEqual([p.points[0].action, p.points.at(-1).action], ['decollage', 'retour']);
});

test('grille tournée (45°) et grille croisée', () => {
  const p = genererGrille(CARRE, { angle: 45, croisee: true, camera: 'compacte-24mm', hauteur: 30 });
  assert.equal(p.passes.length, 2);
  assert.deepEqual(p.passes.map(x => x.angle), [45, 135]);
  const [a, b] = p.passes[0].lignes[0];
  assert.ok(Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI) % 180 - 45 < 1e-6);
});

test('zone concave signalée, zone invalide refusée', () => {
  const p = genererGrille([[0, 0], [100, 0], [100, 100], [50, 30], [0, 100]], { camera: 'compacte-24mm', hauteur: 20, angle: 0 });
  assert.ok(p.alertes.some(a => a.includes('concave')));
  assert.throws(() => genererGrille([[0, 0], [1, 1]]), /3 points/);
  assert.throws(() => genererGrille(CARRE, { recouvrementAvant: 0.99 }));
});

test('estimation : durée, batteries, photos', () => {
  const p = genererGrille(CARRE, { camera: 'compacte-24mm', hauteur: 30, vitesse: 5, autonomie: 6, reserve: 0.3 });
  const e = estimer(p);
  assert.ok(e.duree > e.distance / 5);                   // virages + montée en plus
  assert.equal(e.batteries, Math.ceil(e.duree / (6 * 60 * 0.7)));
  assert.ok(e.photos >= p.passes[0].lignes.length * 2);
  const gros = estimer(genererGrille([[0, 0], [600, 0], [600, 400], [0, 400]], { camera: 'compacte-24mm', hauteur: 30, distanceMax: 1000 }));
  assert.ok(gros.batteries > 1);
});

test('vérification : hauteur, points du firmware, distance, Betaflight expérimental', () => {
  const haut = genererGrille(CARRE, { hauteur: 130 });
  assert.ok(verifier(haut).bloquant.some(t => t.includes('130 m')));
  const bf = genererGrille([[0, 0], [300, 0], [300, 200], [0, 200]], { firmware: 'betaflight', camera: 'compacte-24mm', hauteur: 20, distanceMax: 1000 });
  const v = verifier(bf);
  assert.ok(v.bloquant.some(t => t.includes('/ 30') || t.includes('> 30')));
  assert.ok(v.bloquant.some(t => t.includes('expérimental')));
  const loin = genererGrille([[400, 400], [450, 400], [450, 450], [400, 450]], {});
  assert.ok(verifier(loin).bloquant.some(t => t.includes('du pilote')));
});

test('mission JSON : mètres seulement, relue à l’identique, positions refusées', () => {
  const p = genererGrille(CARRE, {});
  const texte = JSON.stringify(missionJSON(p, { nom: 'cour', site: { source: 'asru', id: '2026-12-01_test' } }));
  assert.doesNotMatch(texte, /"(lat|lon|latitude|longitude)"/i);
  const relue = lireMissionJSON(texte);
  assert.deepEqual(relue.zone, CARRE);
  assert.equal(relue.site.id, '2026-12-01_test');
  assert.throws(() => lireMissionJSON(JSON.stringify({ type: 'mission-issuru', format: 1, zone: CARRE, lat: 1 })), /positions/);
});

test('conversion mètres ↔ degrés : aller-retour au centimètre', () => {
  for (const pt of [[0, 0], [100, -50], [-800, 1200]]) {
    const r = depuisLatLon(versLatLon(pt, ORIGINE), ORIGINE);
    assert.ok(Math.hypot(r[0] - pt[0], r[1] - pt[1]) < 0.01);
  }
  assert.throws(() => versLatLon([0, 0], {}), /Origine/);
});

test('exports firmware : structure', () => {
  const p = genererGrille(CARRE, { camera: 'compacte-24mm', hauteur: 30 });
  const n = p.points.length - 2;
  const xml = exporterINAV(p, ORIGINE);
  assert.match(xml, /^<\?xml/);
  assert.equal((xml.match(/<missionitem /g) || []).length, n + 1);
  assert.match(xml, /action="RTH"[^>]*flag="165"/);
  assert.match(xml, /alt="30" parameter1="500"/);
  const qgc = exporterQGC(p, ORIGINE).trim().split('\n');
  assert.equal(qgc[0], 'QGC WPL 110');
  assert.ok(qgc.slice(1).every(l => l.split('\t').length === 12));
  assert.equal(qgc.at(-1).split('\t')[3], '20');           // retour au décollage
  assert.ok(qgc.some(l => l.split('\t')[3] === '206'));    // déclenchement photo à distance
  assert.throws(() => exporterBetaflight(p, { lat: 10, lon: 20 }), /altitude/);
  const bf = exporterBetaflight(p, ORIGINE).trim().split('\n');
  assert.match(bf[2], /^waypoint insert 0 \S+ \S+ 8000 500 FLYOVER 0 NONE$/); // (50 + 30) m → 8000 cm
});

test('toutes les caméras donnent une emprise positive', () => {
  for (const k of Object.keys(CAMERAS)) assert.ok(empreinte(k, 40).gsdCm > 0, k);
});
