// Station Issuru — missions : zone → grille de vol → estimation → export.
// PUR : marche dans Node ET dans le navigateur (aucun import `node:`, aucune dépendance).
//
// Repère local (toujours) :  x = vers l'est (m) · y = vers le nord (m) · z = hauteur au-dessus du décollage (m)
// L'origine (0,0) = le point de décollage. Les latitudes/longitudes n'existent QUE dans les fonctions
// d'export vers un firmware (versLatLon, exporter*), le temps de fabriquer le fichier : jamais gardées,
// jamais dans le JSON de mission (missionJSON), jamais affichées.
//
//   zone (polygone en m) ──► genererGrille ──► estimer ──► verifier ──► missionJSON (m)
//                                                                  └──► exporterINAV / QGC / Betaflight (+ origine)
//
// Formules (géométrie classique, voir station/references/missions.md) :
//   emprise au sol   L = 2·h·tan(champH/2)      P = 2·h·tan(champV/2)
//   précision au sol GSD = L / pixels en largeur
//   écart des lignes = L·(1 − recouvrement latéral)   ·   distance entre photos = P·(1 − recouvrement avant)

export const FORMAT_MISSION = 1;
const RAD = Math.PI / 180;

// ─── Caméras ─────────────────────────────────────────────────────────────────
// champH / champV = angles UTILES en degrés (après correction de la distorsion) — à mesurer pour l'O3.
export const CAMERAS = {
  'dji-o3': {
    nom: 'DJI O3 (vidéo 4K 16:9)', video: true, px: [3840, 2160], champH: 110, champV: 75,
    note: 'Capteur 1/1,7". En 4K seul le 16:9 existe ; le 155° n’existe qu’en 4:3 (2,7K / 1080p). Champ utile estimé, à mesurer. Vidéo seulement → on extrait des images.',
  },
  'dji-o3-27k': {
    nom: 'DJI O3 (vidéo 2,7K 4:3, 155°)', video: true, px: [2688, 2016], champH: 120, champV: 100,
    note: 'Plus large mais moins de pixels ; fish-eye fort sur les bords. Résolution et champ utile à vérifier.',
  },
  'compacte-24mm': {
    nom: 'Appareil photo 24 mm (type mini-drone)', video: false, px: [4000, 3000], champH: 71, champV: 56,
    note: 'Profil générique d’un appareil 1/1,3" à 24 mm équivalent.',
  },
  'action-lineaire': {
    nom: 'Caméra d’action (mode linéaire)', video: true, px: [3840, 2160], champH: 86, champV: 55,
    note: 'Profil générique, mode « linéaire » (sans fish-eye).',
  },
};

// ─── Firmwares : ce que chacun accepte ───────────────────────────────────────
export const FIRMWARES = {
  betaflight: { nom: 'Betaflight 2026.6+ (plan de vol, expérimental)', pointsMax: 30, fichier: 'cli', verifie: false, experimental: true },
  inav:       { nom: 'INAV 9 (.mission)',               pointsMax: 120, fichier: 'mission', verifie: false },
  ardupilot:  { nom: 'ArduPilot (QGC WPL 110)',         pointsMax: 700, fichier: 'waypoints', verifie: false },
};

// Réglages par défaut (à valider par Luca — voir references/missions.md §6)
export const REGLAGES_DEFAUT = {
  hauteur: 40,               // m au-dessus du décollage
  recouvrementAvant: 0.8,    // 80 %
  recouvrementLateral: 0.7,  // 70 %
  angle: null,               // ° (0 = lignes est-ouest) ; null = suivre le plus long côté de la zone
  camera: 'dji-o3',
  vitesse: 5,                // m/s en ligne droite
  vitesseVerticale: 2,       // m/s montée / descente
  tempsVirage: 4,            // s perdues à chaque bout de ligne
  debord: null,              // m ajoutés à chaque bout de ligne ; null = ½ emprise avant
  croisee: false,            // 2e passage à 90° (modèle 3D)
  autonomie: 6,              // min de vol tranquille par batterie
  reserve: 0.3,              // 30 % gardés pour rentrer
  hauteurMax: 120,           // m (limite légale en catégorie Ouverte)
  distanceMax: 250,          // m du pilote (garder le drone en vue) — à valider
  firmware: 'inav',
};

// ─── Géométrie de base ───────────────────────────────────────────────────────
const arrondi = (v, n = 1) => { const k = 10 ** n; return Math.round(v * k) / k; };

/** Surface d'un polygone [[x,y],…] en m² (formule du lacet). */
export function surface(zone) {
  let s = 0;
  for (let i = 0; i < zone.length; i++) {
    const [x1, y1] = zone[i], [x2, y2] = zone[(i + 1) % zone.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

/** Angle (°) du plus long côté : les lignes de vol le suivent (moins de virages). */
export function angleDuPlusLongCote(zone) {
  let best = 0, ang = 0;
  for (let i = 0; i < zone.length; i++) {
    const [x1, y1] = zone[i], [x2, y2] = zone[(i + 1) % zone.length];
    const l = Math.hypot(x2 - x1, y2 - y1);
    if (l > best) { best = l; ang = Math.atan2(y2 - y1, x2 - x1) / RAD; }
  }
  return ((ang % 180) + 180) % 180;
}

const tourner = ([x, y], a) => { const c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };

/** Vérifie qu'une zone est utilisable. Rend une liste d'erreurs (vide = ok). */
export function erreursZone(zone) {
  const e = [];
  if (!Array.isArray(zone) || zone.length < 3) e.push('Il faut au moins 3 points.');
  else if (zone.some(p => !Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) e.push('Point invalide.');
  else if (surface(zone) < 1) e.push('Zone trop petite.');
  return e;
}

// ─── Caméra → emprise et précision ───────────────────────────────────────────
export function empreinte(camera, hauteur) {
  const cam = typeof camera === 'string' ? CAMERAS[camera] : camera;
  if (!cam) throw new Error(`Caméra inconnue : ${camera}`);
  const largeur = 2 * hauteur * Math.tan(cam.champH * RAD / 2);   // en travers de la route
  const profondeur = 2 * hauteur * Math.tan(cam.champV * RAD / 2); // dans le sens du vol
  return { largeur, profondeur, gsdCm: (largeur / cam.px[0]) * 100 };
}

/** Hauteur à voler pour obtenir une précision au sol voulue (cm/px). */
export function hauteurPourGsd(camera, gsdCm) {
  const cam = typeof camera === 'string' ? CAMERAS[camera] : camera;
  return (gsdCm / 100) * cam.px[0] / (2 * Math.tan(cam.champH * RAD / 2));
}

// ─── La grille ───────────────────────────────────────────────────────────────
// Balayage en « tondeuse » : on tourne la zone pour que les lignes soient horizontales,
// on coupe par des droites espacées de `ecart`, on garde l'enveloppe [xmin, xmax] de chaque coupe
// (zone concave → la ligne traverse le creux : signalé dans les alertes), on alterne le sens.
function balayage(zone, angleDeg, ecart, debord) {
  const a = angleDeg * RAD;
  const z = zone.map(p => tourner(p, -a));
  const ys = z.map(p => p[1]);
  const ymin = Math.min(...ys), ymax = Math.max(...ys);
  const span = ymax - ymin;
  const n = Math.max(1, Math.ceil(span / ecart));
  const decal = (span - (n - 1) * ecart) / 2;
  const lignes = [];
  let concave = false;
  for (let i = 0; i < n; i++) {
    const y = ymin + decal + i * ecart;
    const xs = [];
    for (let k = 0; k < z.length; k++) {
      const [x1, y1] = z[k], [x2, y2] = z[(k + 1) % z.length];
      if ((y1 <= y && y < y2) || (y2 <= y && y < y1)) xs.push(x1 + (y - y1) * (x2 - x1) / (y2 - y1));
    }
    if (xs.length < 2) continue;
    if (xs.length > 2) concave = true;
    let x0 = Math.min(...xs) - debord, x1 = Math.max(...xs) + debord;
    if (lignes.length % 2 === 1) [x0, x1] = [x1, x0];
    lignes.push([tourner([x0, y], a), tourner([x1, y], a)]);
  }
  return { lignes, concave };
}

/**
 * Génère le plan de vol.
 * @param {number[][]} zone  polygone [[x,y],…] en mètres (repère local)
 * @param {object} reglages  voir REGLAGES_DEFAUT
 * @returns {{ zone, reglages, emprise, ecart, pasPhotos, passes:[{angle, lignes}], points:[{x,y,z,action}], alertes:string[] }}
 */
export function genererGrille(zone, reglages = {}) {
  const r = { ...REGLAGES_DEFAUT, ...reglages };
  const err = erreursZone(zone);
  if (err.length) throw new Error(err.join(' '));
  if (!(r.hauteur > 0)) throw new Error('Hauteur invalide.');
  for (const k of ['recouvrementAvant', 'recouvrementLateral'])
    if (!(r[k] >= 0 && r[k] < 0.95)) throw new Error(`${k} doit être entre 0 et 0,95.`);

  const emp = empreinte(r.camera, r.hauteur);
  const ecart = emp.largeur * (1 - r.recouvrementLateral);
  const pasPhotos = emp.profondeur * (1 - r.recouvrementAvant);
  const debord = r.debord ?? emp.profondeur / 2;
  const angle0 = r.angle ?? angleDuPlusLongCote(zone);

  const alertes = [];
  const passes = [];
  for (const angle of r.croisee ? [angle0, angle0 + 90] : [angle0]) {
    const { lignes, concave } = balayage(zone, angle, ecart, debord);
    if (concave) alertes.push('Zone concave : certaines lignes traversent le creux (survol hors zone).');
    passes.push({ angle: arrondi(((angle % 180) + 180) % 180), lignes });
  }

  // Points de passage : décollage → chaque ligne (début, fin) → retour
  const points = [{ x: 0, y: 0, z: r.hauteur, action: 'decollage' }];
  for (const p of passes) for (const [a, b] of p.lignes) {
    points.push({ x: a[0], y: a[1], z: r.hauteur, action: 'debut-ligne' });
    points.push({ x: b[0], y: b[1], z: r.hauteur, action: 'fin-ligne' });
  }
  points.push({ x: 0, y: 0, z: r.hauteur, action: 'retour' });
  for (const pt of points) { pt.x = arrondi(pt.x); pt.y = arrondi(pt.y); }

  return { zone, reglages: r, emprise: emp, ecart, pasPhotos, passes, points, alertes: [...new Set(alertes)] };
}

// ─── Estimation : durée, batterie, photos ───────────────────────────────────
export function estimer(plan) {
  const r = plan.reglages;
  const pts = plan.points;
  let distance = 0, enLigne = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    distance += d;
    if (pts[i].action === 'fin-ligne') enLigne += d;
  }
  const nbLignes = plan.passes.reduce((s, p) => s + p.lignes.length, 0);
  const verticale = 2 * r.hauteur / r.vitesseVerticale;            // montée + descente
  const duree = distance / r.vitesse + nbLignes * r.tempsVirage + verticale; // s
  const utile = r.autonomie * 60 * (1 - r.reserve);                 // s par batterie
  const batteries = Math.max(1, Math.ceil(duree / utile));
  const photos = plan.passes.reduce((s, p) => s + p.lignes.reduce((t, [a, b]) =>
    t + Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / plan.pasPhotos) + 1, 0), 0);
  const distanceMaxPilote = Math.max(...pts.map(p => Math.hypot(p.x, p.y)));
  return {
    distance: arrondi(distance), enLigne: arrondi(enLigne), nbLignes, nbPoints: pts.length,
    duree: Math.round(duree), batteries,
    chargeBatterie: arrondi(Math.min(1, duree / (r.autonomie * 60)), 2), // part de LA batterie (1 = vide)
    photos, intervallePhotos: arrondi(plan.pasPhotos / r.vitesse, 2),     // s entre deux images
    distanceMaxPilote: arrondi(distanceMaxPilote),
  };
}

// ─── Contrôles avant vol ────────────────────────────────────────────────────
// Rend { bloquant: [...], attention: [...] } : un plan avec un « bloquant » ne doit pas être exporté.
export function verifier(plan, estimation = estimer(plan)) {
  const r = plan.reglages, bloquant = [], attention = [...plan.alertes];
  const fw = FIRMWARES[r.firmware];
  const cam = CAMERAS[r.camera];
  if (r.hauteur > r.hauteurMax) bloquant.push(`Hauteur ${r.hauteur} m > ${r.hauteurMax} m.`);
  if (fw && estimation.nbPoints > fw.pointsMax)
    bloquant.push(`${estimation.nbPoints} points > ${fw.pointsMax} acceptés par ${fw.nom}. Réduire la zone ou monter.`);
  if (estimation.distanceMaxPilote > r.distanceMax)
    bloquant.push(`Le drone irait à ${Math.round(estimation.distanceMaxPilote)} m du pilote (max ${r.distanceMax} m).`);
  if (estimation.batteries > 1)
    attention.push(`${estimation.batteries} batteries : couper la mission en ${estimation.batteries} vols.`);
  if (cam?.video) {
    attention.push('Caméra vidéo : tourner la caméra vers le bas (ou vol oblique), extraire les images après le vol.');
    const flouCm = r.vitesse * 100 / 120; // bougé pendant une pose de 1/120 s, en cm
    if (flouCm > plan.emprise.gsdCm * 1.5) attention.push(`Risque de flou : ${arrondi(flouCm)} cm de bougé à 1/120 s, plus que la précision au sol. Ralentir.`);
  }
  if (fw?.experimental) bloquant.push('Plan de vol Betaflight : « expérimental, pas prêt pour voler » (notes 2026.6). Simulation seulement.');
  if (fw && !fw.verifie) attention.push(`Export ${fw.nom} : format non encore essayé sur un vrai drone.`);
  return { bloquant, attention };
}

// ─── Mission en JSON (mètres SEULEMENT : c'est ce fichier qu'on garde) ──────
export function missionJSON(plan, { nom = 'mission', site = null, creee = new Date().toISOString() } = {}) {
  const est = estimer(plan);
  return {
    format: FORMAT_MISSION, type: 'mission-issuru', nom, creee,
    repere: 'local : x est (m), y nord (m), z hauteur au-dessus du décollage (m). Origine jamais écrite.',
    site,                                  // ex. { source: 'asru', id: '2026-12-01_nom' } — Ašru garde la position
    zone: plan.zone.map(([x, y]) => [arrondi(x), arrondi(y)]),
    reglages: plan.reglages,
    emprise: { largeur: arrondi(plan.emprise.largeur), profondeur: arrondi(plan.emprise.profondeur), gsdCm: arrondi(plan.emprise.gsdCm, 2) },
    ecart: arrondi(plan.ecart), pasPhotos: arrondi(plan.pasPhotos),
    passes: plan.passes.map(p => ({ angle: p.angle, lignes: p.lignes.map(l => l.map(([x, y]) => [arrondi(x), arrondi(y)])) })),
    points: plan.points,
    estimation: est,
  };
}

/** Relit un JSON de mission (fichier ouvert par Luca). Refuse tout fichier qui contient des positions. */
export function lireMissionJSON(texte) {
  if (/"(lat|lon|latitude|longitude)"\s*:/i.test(texte)) throw new Error('Ce fichier contient des positions GPS : refusé.');
  const m = JSON.parse(texte);
  if (m?.type !== 'mission-issuru' || m.format !== FORMAT_MISSION) throw new Error('Ce n’est pas une mission Issuru (format 1).');
  const err = erreursZone(m.zone);
  if (err.length) throw new Error(err.join(' '));
  return { nom: m.nom, site: m.site ?? null, zone: m.zone, reglages: { ...REGLAGES_DEFAUT, ...m.reglages } };
}

// ─── Mètres ↔ degrés (plan tangent local, assez juste sur quelques km) ──────
// Ces deux fonctions ne servent qu'au moment de l'export ou de l'import : le résultat ne doit
// jamais être affiché, journalisé ni enregistré dans D:\Issuru.
function metresParDegre(lat) {
  const p = lat * RAD;
  return {
    lat: 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p),
    lon: 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p),
  };
}
function verifierOrigine(o) {
  if (!o || !Number.isFinite(o.lat) || !Number.isFinite(o.lon) || Math.abs(o.lat) > 85 || Math.abs(o.lon) > 180)
    throw new Error('Origine invalide (il faut le point de décollage).');
}
export function versLatLon([x, y], origine) {
  verifierOrigine(origine);
  const m = metresParDegre(origine.lat);
  return { lat: origine.lat + y / m.lat, lon: origine.lon + x / m.lon };
}
export function depuisLatLon({ lat, lon }, origine) {
  verifierOrigine(origine);
  const m = metresParDegre(origine.lat);
  return [(lon - origine.lon) * m.lon, (lat - origine.lat) * m.lat];
}

// ─── Exports firmware (contiennent des positions : fichier pour le drone, pas pour le projet) ──
const f7 = v => v.toFixed(7);
const pointsDeVol = plan => plan.points.filter(p => p.action === 'debut-ligne' || p.action === 'fin-ligne');

/** INAV : XML « MW-XML » (.mission). Altitude en mètres, relative au décollage (parameter3 bit 0 = 0) ;
 *  parameter1 = vitesse cm/s (compte seulement entre 50 et nav_auto_speed). Source : inav docs/development/wp_mission_schema. */
export function exporterINAV(plan, origine) {
  const pts = pointsDeVol(plan);
  const vit = Math.round(plan.reglages.vitesse * 100);
  const lignes = pts.map((p, i) => {
    const { lat, lon } = versLatLon([p.x, p.y], origine);
    return `  <missionitem no="${i + 1}" action="WAYPOINT" lat="${f7(lat)}" lon="${f7(lon)}" alt="${Math.round(p.z)}" parameter1="${vit}" parameter2="0" parameter3="0" flag="0"/>`;
  });
  lignes.push(`  <missionitem no="${pts.length + 1}" action="RTH" lat="0.0000000" lon="0.0000000" alt="0" parameter1="1" parameter2="0" parameter3="0" flag="165"/>`);
  return `<?xml version="1.0" encoding="utf-8"?>\n<mission>\n  <version value="2.3-pre8"/>\n  <!-- Station Issuru — ${pts.length} points, export non encore essayé sur un drone -->\n${lignes.join('\n')}\n</mission>\n`;
}

/** ArduPilot / QGroundControl : texte « QGC WPL 110 » (.waypoints). */
export function exporterQGC(plan, origine) {
  const r = plan.reglages;
  const pts = pointsDeVol(plan);
  const L = ['QGC WPL 110'];
  const ligne = (i, cmd, p, lat, lon, alt, frame = 3) =>
    L.push([i, i === 0 ? 1 : 0, frame, cmd, ...p, f7(lat), f7(lon), alt.toFixed(2), 1].join('\t'));
  ligne(0, 16, [0, 0, 0, 0], origine.lat, origine.lon, 0, 0);                         // home
  ligne(1, 22, [0, 0, 0, 0], origine.lat, origine.lon, r.hauteur);                    // décollage
  ligne(2, 178, [1, r.vitesse, -1, 0], 0, 0, 0);                                     // DO_CHANGE_SPEED
  let i = 3;
  pts.forEach((p, k) => {
    const { lat, lon } = versLatLon([p.x, p.y], origine);
    ligne(i++, 16, [0, 0, 0, 0], lat, lon, p.z);
    if (k === 0) ligne(i++, 206, [arrondi(plan.pasPhotos, 2), 0, 1, 0], 0, 0, 0);      // déclencher tous les N m
  });
  ligne(i++, 206, [0, 0, 1, 0], 0, 0, 0);                                            // arrêter les photos
  ligne(i++, 20, [0, 0, 0, 0], 0, 0, 0);                                             // retour au décollage
  return L.join('\n') + '\n';
}

/** Betaflight 2026.6+ : lignes CLI (syntaxe lue dans cli.c, jamais essayée en vol).
 *  waypoint insert <idx> <lat> <lon> <alt cm AMSL> <vitesse cm/s> <type> <durée 1/10 s> <motif>
 *  Attention : altitude AU-DESSUS DE LA MER → il faut origine.altSol (m) = altitude du sol au décollage. */
export function exporterBetaflight(plan, origine) {
  if (!Number.isFinite(origine?.altSol)) throw new Error('Betaflight compte l’altitude depuis la mer : indiquer l’altitude du sol au décollage (m).');
  const pts = pointsDeVol(plan);
  if (pts.length > FIRMWARES.betaflight.pointsMax) throw new Error(`Betaflight accepte ${FIRMWARES.betaflight.pointsMax} points au plus.`);
  const L = ['# Station Issuru — plan de vol Betaflight 2026.6 (EXPÉRIMENTAL : simulation seulement)', 'waypoint clear'];
  pts.forEach((p, i) => {
    const { lat, lon } = versLatLon([p.x, p.y], origine);
    const alt = Math.round((origine.altSol + p.z) * 100);
    L.push(`waypoint insert ${i} ${f7(lat)} ${f7(lon)} ${alt} ${Math.round(plan.reglages.vitesse * 100)} FLYOVER 0 NONE`);
  });
  L.push('save');
  return L.join('\n') + '\n';
}

export const EXPORTS = {
  inav: { fn: exporterINAV, extension: '.mission', type: 'application/xml' },
  ardupilot: { fn: exporterQGC, extension: '.waypoints', type: 'text/plain' },
  betaflight: { fn: exporterBetaflight, extension: '.txt', type: 'text/plain' },
};

// ─── Petites aides d'affichage ──────────────────────────────────────────────
export function dureeTexte(s) {
  const m = Math.floor(s / 60), r = Math.round(s % 60);
  return m ? `${m} min ${String(r).padStart(2, '0')}` : `${r} s`;
}
