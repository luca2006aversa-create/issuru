// Vérification sans navigateur : reproduit le calcul « Cible » de terrain.js (calculerVues)
// sur les vraies données de donnees/s5, et compare avec le planificateur (choisir_vues.py).
// Lancer : node D:/Issuru/terrain/outils/verifier.mjs
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..', 'donnees', 's5');
const lire = (f) => readFileSync(join(RACINE, f));
const RAD = Math.PI / 180;

const manifeste = JSON.parse(lire('manifeste.json').toString('utf8'));
const poses = JSON.parse(lire('poses.json').toString('utf8'));
const K = poses.camera;
const P = poses.poses;
const grilleC = manifeste.couches.find((c) => c.type === 'grille');
const zone = manifeste.zones_etude.find((z) => z.id === 'ilot-nord');
const [TX, TY] = zone.centre;

// --- lecture de la grille comme le fait le visualiseur (Z float32 puis K uint8) ---
const bufG = lire(grilleC.fichier);
const N = grilleC.nx * grilleC.ny;
const Z = new Float32Array(bufG.buffer.slice(bufG.byteOffset, bufG.byteOffset + N * 4));
const KL = new Uint8Array(bufG.buffer.slice(bufG.byteOffset + N * 4, bufG.byteOffset + N * 5));
const g = { Z, nx: grilleC.nx, ny: grilleC.ny, x0: grilleC.x0, y0: grilleC.y0, pas: grilleC.pas };

// hauteur du sol au point cible : case la plus proche de la grille
const gi0 = Math.round((TX - g.x0) / g.pas), gj0 = Math.round((TY - g.y0) / g.pas);
const kCase = gj0 * g.nx + gi0;
const TZ = Z[kCase];
const classeCase = KL[kCase];

// --- calcul identique à calculerVues() de terrain.js ---
function calculer(T, avecOcclusion, facing = false) {
  const cand = [];
  let vus = 0;
  for (const p of P) {
    const R = p.R, C = p.c;
    const dx = T.x - C[0], dy = T.y - C[1], dz = T.z - C[2];
    const xc = R[0] * dx + R[1] * dy + R[2] * dz;
    const yc = R[3] * dx + R[4] * dy + R[5] * dz;
    const zc = R[6] * dx + R[7] * dy + R[8] * dz;
    if (zc <= 0.5) continue;
    if (facing && (-dz / Math.hypot(dx, dy, dz)) < 0.25) continue;   // variante planificateur : le toit est tourné vers la caméra
    const u = K.fx * xc / zc + K.cx, v = K.fy * yc / zc + K.cy;
    if (u < 0 || u > K.w || v < 0 || v > K.h) continue;
    const d = Math.hypot(dx, dy, dz);
    let masque = false;
    if (avecOcclusion) {
      for (let s = 2.0; s < d - 1.0 && !masque; s += 0.5) {
        const f = s / d;
        const qx = T.x - dx * f, qy = T.y - dy * f, qz = T.z - dz * f;
        const gi = Math.round((qx - g.x0) / g.pas), gj = Math.round((qy - g.y0) / g.pas);
        if (gi < 0 || gj < 0 || gi >= g.nx || gj >= g.ny) continue;
        if (qz < g.Z[gj * g.nx + gi] - 0.3) masque = true;
      }
    }
    if (masque) continue;
    vus++;
    const ex = -dx, ey = -dy, ez = -dz;
    const az = ((Math.atan2(ey, ex) / RAD) + 360) % 360;
    const elev = Math.atan2(ez, Math.hypot(ex, ey)) / RAD;
    const sec = Math.floor(az / 45) * 2 + (elev >= 45 ? 1 : 0);
    const q = Math.min(1.5, Math.max(0.2, 25 / d));
    cand.push({ nom: p.nom, d, az, elev, sec, q });
  }
  cand.sort((a, b) => b.q - a.q);
  const NB = 12;
  const choisis = [], secs = new Set();
  for (const c of cand) {
    if (choisis.length >= NB) break;
    if (secs.has(c.sec)) continue;
    secs.add(c.sec); choisis.push(c);
  }
  for (const c of cand) {
    if (choisis.length >= NB) break;
    if (!choisis.includes(c)) choisis.push(c);
  }
  return { vus, cand, choisis, secteurs: secs.size };
}

// planificateur choisir_vues.py (liste donnée dans la fiche de contrôle)
const PLANIFICATEUR = ['v2_0138', 'v2_0126', 'v3_0018', 'v3_0014', 'v2_0134', 'v2_0128', 'v3_0396', 'v3_0016', 'v3_0500', 'v1_0081', 'v1_0111', 'v3_0020'];
const nomsSansExt = (n) => n.replace(/\.jpg$/, '');

const T = { x: TX, y: TY, z: TZ };
const avec = calculer(T, true);
const sans = calculer(T, false);
const planif = calculer(T, true, true);   // variante : mêmes règles que choisir_vues.py (face + occlusion)
const choisisPlanif = planif.choisis.map((c) => nomsSansExt(c.nom));
const choisisAvec = avec.choisis.map((c) => nomsSansExt(c.nom));
const choisisSans = sans.choisis.map((c) => nomsSansExt(c.nom));
const chevauch = (liste) => liste.filter((n) => PLANIFICATEUR.includes(n)).length;

// --- contrôle d'orientation : l'axe de visée (3e ligne de R) doit pointer vers le bas ---
let zNeg = 0;
const parVol = {};
for (const p of P) {
  const fz = p.R[8]; // composante Z de l'axe de visée (3e ligne de R, en repère monde)
  if (fz < 0) zNeg++;
  parVol[p.vol] = parVol[p.vol] || { n: 0, bas: 0 };
  parVol[p.vol].n++;
  if (fz < -0.5) parVol[p.vol].bas++;
}

// --- contrôle des tailles de fichiers (formule du contrat) ---
const erreurs = [];
for (const c of manifeste.couches) {
  if (!c.fichier) continue;
  const taille = statSync(join(RACINE, c.fichier)).size;
  let attendu = null;
  if (c.type === 'nuage') attendu = c.n * 15;
  if (c.type === 'maillage') {
    const pos = c.nv * 12, col = c.couleurs ? c.nv * 3 : 0;
    attendu = pos + col + ((-(pos + col)) % 4 + 4) % 4 + c.nf * 12;
  }
  if (c.type === 'grille') attendu = c.nx * c.ny * 5;
  if (attendu !== null && attendu !== taille) erreurs.push(`${c.id}: ${taille} o au lieu de ${attendu}`);
}

const sortie = {
  cible: { x: TX, y: TY, z_sol_grille: Number(TZ.toFixed(3)), classe_case: classeCase },
  poses_qui_voient_avec_occlusion: avec.vus,
  poses_qui_voient_sans_occlusion: sans.vus,
  secteurs_couverts_avec_occlusion: avec.secteurs,
  vues_choisies_avec_occlusion: choisisAvec,
  chevauchement_avec_planificateur_avec_occlusion: `${chevauch(choisisAvec)} / 12`,
  chevauchement_avec_planificateur_sans_occlusion: `${chevauch(choisisSans)} / 12`,
  variante_avec_face_du_toit: { poses_qui_voient: planif.vus, vues_choisies: choisisPlanif, chevauchement: `${chevauch(choisisPlanif)} / 12` },
  planificateur: PLANIFICATEUR,
  orientation: { poses: P.length, axe_visee_vers_le_bas: zNeg, plus_de_moitie_vers_le_bas_par_vol: Object.fromEntries(Object.entries(parVol).map(([v, o]) => [v, `${o.bas}/${o.n}`])) },
  tailles_fichiers_contrat: erreurs.length ? erreurs : 'toutes conformes',
};
console.log(JSON.stringify(sortie, null, 2));
