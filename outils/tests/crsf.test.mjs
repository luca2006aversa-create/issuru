// node --test D:/Issuru/outils/tests/crsf.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc8, creerLecteur, encoder, creerSuivi, gpsDepuisMetres, TYPE } from '../lib/crsf.mjs';

const ORIGINE = { lat: 0.5, lon: 0.5, alt: 0 }; // en pleine mer (golfe de Guinée) : origine inventée ; 0/0 = « pas de fix »
const proche = (a, b, tol = 0.05) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
const tout = (...trames) => { const out = []; const l = creerLecteur((t) => out.push(t)); for (const t of trames) l.pousser(t); return { out, l }; };

test('crc8 DVB-S2 : valeur connue', () => {
  assert.equal(crc8(new Uint8Array([0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39])), 0xBC); // « 123456789 »
});

test('batterie : aller-retour', () => {
  const { out } = tout(encoder.batterie({ tension: 16.4, courant: 12.3, consomme: 1234, reste: 72 }));
  assert.deepEqual(out, [{ type: 'batterie', tension: 16.4, courant: 12.3, consomme: 1234, reste: 72 }]);
});

test('gps : aller-retour + champs', () => {
  const { out } = tout(encoder.gps({ lat: 0.0001234, lon: -0.0005678, vitesse: 10, cap: 271.5, altitude: 42, satellites: 12 }));
  const g = out[0];
  assert.equal(g.type, 'gps'); proche(g.lat, 0.0001234, 1e-7); proche(g.lon, -0.0005678, 1e-7);
  proche(g.vitesse, 10, 0.03); proche(g.cap, 271.5); assert.equal(g.altitude, 42); assert.equal(g.satellites, 12);
});

test('assiette, vario, mode', () => {
  const { out } = tout(encoder.assiette({ tangage: 10, roulis: -20, lacet: 90 }), encoder.vario({ vz: -1.5 }), encoder.mode('ANGL'));
  proche(out[0].tangage, 10, 0.01); proche(out[0].roulis, -20, 0.01); proche(out[0].lacet, 90, 0.01);
  assert.deepEqual(out[1], { type: 'vario', vz: -1.5 }); assert.deepEqual(out[2], { type: 'mode', mode: 'ANGL' });
});

test('flux coupé en morceaux + octets parasites + crc faux', () => {
  const a = encoder.batterie({ tension: 15, reste: 50 }), b = encoder.mode('ACRO');
  const abime = encoder.batterie({ tension: 1 }); abime[5] ^= 0xFF;
  const flux = new Uint8Array([0x00, 0x13, ...a, ...abime, 0xFF, ...b]);
  const out = []; const l = creerLecteur((t) => out.push(t));
  for (let i = 0; i < flux.length; i += 3) l.pousser(flux.slice(i, i + 3)); // morceaux de 3 octets
  assert.deepEqual(out.map((t) => t.type), ['batterie', 'mode']);
  assert.ok(l.stats.crcFaux >= 1);
});

test('type inconnu : compté, ignoré', () => {
  const t = new Uint8Array([0xC8, 3, 0x7A, 0x01, 0]); t[4] = crc8(t, 2, 4);
  const { out, l } = tout(t);
  assert.equal(out.length, 0); assert.equal(l.stats.inconnues, 1);
});

test('suivi : mètres autour du départ, pas d’origine avant assez de satellites', () => {
  const s = creerSuivi({ satellitesMin: 6 });
  const lire = (trame) => { let g; creerLecteur((t) => { g = t; }).pousser(trame); return s.ajouter(g); };
  assert.equal(lire(gpsDepuisMetres([0, 0], 0, ORIGINE, { satellites: 3 })).pret, false);
  assert.equal(s.aOrigine(), false);
  const d = lire(gpsDepuisMetres([0, 0], 0, ORIGINE, { satellites: 9 }));
  assert.ok(d.pret); proche(d.x, 0); proche(d.y, 0);
  const p = lire(gpsDepuisMetres([30, -40], 25, ORIGINE, { satellites: 9 }));
  proche(p.x, 30); proche(p.y, -40); proche(p.distance, 50); assert.equal(p.hauteur, 25);
  // l'objet rendu ne contient aucune latitude / longitude
  assert.ok(!('lat' in p) && !('lon' in p));
});

test('TYPE : numéros CRSF attendus', () => {
  assert.deepEqual(TYPE, { GPS: 0x02, VARIO: 0x07, BATTERIE: 0x08, LIEN: 0x14, ASSIETTE: 0x1E, MODE: 0x21 });
});
