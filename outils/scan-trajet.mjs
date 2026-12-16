// Écrit trajet.json (centres des caméras, en mètres) à partir du modèle COLMAP texte (txt/images.txt).
// Usage : node outils/scan-trajet.mjs <dossier-scan>
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dossier = process.argv[2];
const lignes = readFileSync(join(dossier, 'txt', 'images.txt'), 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#'));
const cams = [];
for (let i = 0; i < lignes.length; i += 2) {
  const v = lignes[i].trim().split(/\s+/);
  const [qw, qx, qy, qz, tx, ty, tz] = v.slice(1, 8).map(Number);
  // R (monde -> caméra) depuis le quaternion ; centre = -Rᵀ t
  const R = [
    [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw)],
    [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw)],
    [2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy)],
  ];
  const c = [0, 1, 2].map((k) => -(R[0][k] * tx + R[1][k] * ty + R[2][k] * tz));
  cams.push({ nom: v[9], c: c.map((x) => +x.toFixed(2)) });
}
cams.sort((a, b) => (a.nom < b.nom ? -1 : 1));
const total = readdirSync(join(dossier, 'images')).length;
writeFileSync(join(dossier, 'trajet.json'), JSON.stringify({ total, cameras: cams.map((c) => c.c) }));
console.log(`${cams.length} caméras placées sur ${total} images`);
