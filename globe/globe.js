// Terre 3D d'Issuru : globe CesiumJS (comme Kibsu), relief qu'on peut zoomer, vols, tracés et scans 3D posés dessus.
// GPS des vols : affiché EN LOCAL seulement (serveur 127.0.0.1, décision de Luca 02/12/2026).
//
// Deux modes de fond (choix de Luca 02/12/2026) :
//   « Topo »              hors ligne : photo NASA locale + relief ombré + courbes de niveau. Rien ne sort du PC.
//   « Satellite + topo »  en ligne : photos Esri + relief mondial Terrarium (AWS), en plus du relief local.
//                         Le service voit la zone regardée : c'est assumé, et dit dans le panneau.
// Relief (hors ligne) : grille mondiale de Kibsu (2880 × 1440, ~14 km) + Copernicus GLO-30 (30 m) autour des sorties,
// fondus l'un dans l'autre au bord des dalles.
// Moteur : CesiumJS 1.122 copié dans globe/lib/cesium, avec un « pont web » (même version sur jsDelivr) au choix.

const $ = (id) => document.getElementById(id);
const ORANGE = '#ff5a1f';
const ETAT = (t) => { $('etat').textContent = t || ''; };

// ---------- Chargement du moteur (PC ou web) ----------
const SOURCES = { pc: '/globe/lib/cesium/', web: 'https://cdn.jsdelivr.net/npm/cesium@1.122.0/Build/Cesium/' };
const demande = new URLSearchParams(location.search).get('cesium');
let source = SOURCES[demande] ? demande : (localStorage.getItem('issuru-cesium') === 'web' ? 'web' : 'pc');

function chargerCesium(cle) {
  return new Promise((ok, ko) => {
    window.CESIUM_BASE_URL = SOURCES[cle];
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = SOURCES[cle] + 'Widgets/widgets.css';
    document.head.appendChild(l);
    const s = document.createElement('script'); s.src = SOURCES[cle] + 'Cesium.js';
    s.onload = ok; s.onerror = () => { l.remove(); s.remove(); ko(new Error('Cesium ' + cle)); };
    document.head.appendChild(s);
  });
}
function majBoutonMoteur() {
  $('moteur').textContent = source === 'pc' ? 'copie du PC' : 'web (jsDelivr)';
}
$('moteur').onclick = () => {
  localStorage.setItem('issuru-cesium', source === 'pc' ? 'web' : 'pc');
  location.search = '';
  location.reload();
};

// ---------- Relief ----------
let G = null;                 // grille mondiale (Kibsu)
const locaux = [];            // dalles Copernicus : { nord, sud, ouest, est, w, h, z }

async function lireMondial() {
  const meta = (await fetch('/globe/relief.json').then((r) => r.json())).terre;
  const buf = await fetch('/globe/relief_terre.bin.z').then((r) => r.arrayBuffer());
  const out = new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const W = meta.largeur, N = W * meta.hauteur, g = new Int16Array(N);
  for (let i = 0; i < N; i++) {         // même décodage que Kibsu : prédiction gauche / haut
    const r = ((out[N + i] << 8) | out[i]) << 16 >> 16, x = i % W;
    g[i] = i < W ? (x ? r + g[i - 1] : r) : (x ? r + ((g[i - 1] + g[i - W]) >> 1) : r + g[i - W]);
  }
  G = { W, H: meta.hauteur, g };
}
async function lireLocaux() {
  const index = await fetch('/vols/relief/index.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  await Promise.all(Object.values(index).map(async (r) => {
    const buf = await fetch(`/vols/relief/${r.fichier}`).then((x) => (x.ok ? x.arrayBuffer() : null)).catch(() => null);
    if (buf) locaux.push({ ...r, z: new Float32Array(buf) });
  }));
}
function hMondial(lon, lat) {
  if (!G) return 0;
  const { W, H, g } = G;
  const x = ((lon + 180) / 360) * W - 0.5, y = ((90 - lat) / 180) * H - 0.5;
  const x0 = Math.floor(x), y0 = Math.max(0, Math.min(H - 2, Math.floor(y)));
  const fx = x - x0, fy = Math.max(0, Math.min(1, y - y0));
  const xa = ((x0 % W) + W) % W, xb = (xa + 1) % W;
  const a = g[y0 * W + xa], b = g[y0 * W + xb], c = g[(y0 + 1) * W + xa], d = g[(y0 + 1) * W + xb];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}
// Dalle locale (ligne 0 = nord, grille « point », bords inclus) : hauteur + poids de fondu près du bord
function hLocal(lon, lat) {
  for (const r of locaux) {
    if (lon < r.ouest || lon > r.est || lat < r.sud || lat > r.nord) continue;
    const u = (lon - r.ouest) / (r.est - r.ouest), v = (r.nord - lat) / (r.nord - r.sud);
    const fx = u * (r.w - 1), fy = v * (r.h - 1);
    const i = Math.min(r.w - 2, Math.floor(fx)), j = Math.min(r.h - 2, Math.floor(fy)), a = fx - i, b = fy - j;
    const Z = (ii, jj) => { const q = r.z[jj * r.w + ii]; return Number.isFinite(q) ? q : 0; };
    const h = (Z(i, j) * (1 - a) + Z(i + 1, j) * a) * (1 - b) + (Z(i, j + 1) * (1 - a) + Z(i + 1, j + 1) * a) * b;
    const bord = Math.min(u, 1 - u, v, 1 - v);
    return { h, w: Math.max(0, Math.min(1, bord / 0.12)) };
  }
  return null;
}
// Relief « du PC » (toujours disponible, synchrone) : sert aussi à poser tracés et scans.
function hPC(lon, lat) {
  let h = hMondial(lon, lat);
  const l = hLocal(lon, lat);
  if (l) h = h * (1 - l.w) + l.h * l.w;
  return Math.max(0, h);   // la mer reste à 0 (la grille de Kibsu contient les fonds marins)
}

// --- Terrarium (en ligne, mode Satellite seulement) : tuiles PNG Web Mercator, hauteur = R*256 + G + B/256 - 32768
const tuilesT = new Map();
const MAX_T = 14;
function tuileT(z, x, y) {
  const cle = `${z}/${x}/${y}`;
  if (tuilesT.has(cle)) return tuilesT.get(cle);
  const p = fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${cle}.png`)
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(r.status))))
    .then((b) => createImageBitmap(b))
    .then((img) => {
      const c = new OffscreenCanvas(256, 256), ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, 256, 256).data, f = new Float32Array(65536);
      for (let i = 0; i < 65536; i++) f[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
      return f;
    })
    .catch(() => null);
  tuilesT.set(cle, p);
  if (tuilesT.size > 500) tuilesT.delete(tuilesT.keys().next().value);
  return p;
}
const merc = (lon, lat, z) => {
  const n = 2 ** z, la = Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180;
  return [((lon + 180) / 360) * n, ((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2) * n];
};
// charge les tuiles qui couvrent un rectangle, puis renvoie une fonction hauteur(lon, lat) synchrone
async function hauteurEnLigne(z, o, s, e, n) {
  const [x0, y0] = merc(o, n, z), [x1, y1] = merc(e, s, z), N = 2 ** z;
  const tx0 = Math.floor(x0), tx1 = Math.min(N - 1, Math.floor(x1)), ty0 = Math.max(0, Math.floor(y0)), ty1 = Math.min(N - 1, Math.floor(y1));
  const T = {};
  const att = [];
  for (let tx = tx0; tx <= tx1; tx++) for (let ty = ty0; ty <= ty1; ty++) att.push(tuileT(z, tx, ty).then((f) => { T[`${tx}/${ty}`] = f; }));
  await Promise.all(att);
  return (lon, lat) => {
    const [px, py] = merc(lon, lat, z);
    const tx = Math.min(N - 1, Math.floor(px)), ty = Math.min(N - 1, Math.floor(py));
    const f = T[`${tx}/${ty}`];
    if (!f) return hPC(lon, lat);
    const fx = Math.min(254.999, (px - tx) * 256 - 0.5), fy = Math.min(254.999, (py - ty) * 256 - 0.5);
    const i = Math.max(0, Math.floor(fx)), j = Math.max(0, Math.floor(fy)), a = Math.max(0, fx - i), b = Math.max(0, fy - j);
    let h = (f[j * 256 + i] * (1 - a) + f[j * 256 + i + 1] * a) * (1 - b) + (f[(j + 1) * 256 + i] * (1 - a) + f[(j + 1) * 256 + i + 1] * a) * b;
    const l = hLocal(lon, lat);
    if (l) h = h * (1 - l.w) + l.h * l.w;
    return Math.max(0, h);
  };
}
// fonction hauteur pour un rectangle (degrés) et un niveau Cesium : en ligne seulement au-delà du niveau 6
async function hauteurPour(niveau, o, s, e, n) {
  if (mode !== 'satellite' || niveau < 6) return hPC;
  return hauteurEnLigne(Math.min(MAX_T, niveau), o, s, e, n);
}

// ---------- Fournisseurs Cesium ----------
let viewer, mode = localStorage.getItem('issuru-globe-mode') === 'satellite' ? 'satellite' : 'topo';
const ts = () => new Cesium.GeographicTilingScheme();

function fabriquerTerrain() {
  const tiling = ts(), N = 65;
  return new Cesium.CustomHeightmapTerrainProvider({
    tilingScheme: tiling, width: N, height: N,
    callback: async (x, y, level) => {
      const r = tiling.tileXYToRectangle(x, y, level);
      const o = Cesium.Math.toDegrees(r.west), e = Cesium.Math.toDegrees(r.east);
      const n = Cesium.Math.toDegrees(r.north), s = Cesium.Math.toDegrees(r.south);
      const h = await hauteurPour(level, o, s, e, n);
      const out = new Float32Array(N * N);
      for (let j = 0; j < N; j++) {
        const lat = n + (s - n) * j / (N - 1);
        for (let i = 0; i < N; i++) out[j * N + i] = h(o + (e - o) * i / (N - 1), lat);
      }
      return out;
    },
  });
}

// Relief ombré calculé dans le navigateur (ombre en noir, lumière en blanc, transparent sur le plat)
function fabriquerOmbre() {
  const tiling = ts(), T = 128;
  return {
    tilingScheme: tiling, rectangle: tiling.rectangle, tileWidth: T, tileHeight: T,
    minimumLevel: 0, maximumLevel: 18, tileDiscardPolicy: undefined, errorEvent: new Cesium.Event(),
    credit: undefined, proxy: undefined, hasAlphaChannel: true,
    getTileCredits: () => undefined, pickFeatures: () => undefined,
    async requestImage(x, y, level) {
      const r = tiling.tileXYToRectangle(x, y, level);
      const o = Cesium.Math.toDegrees(r.west), e = Cesium.Math.toDegrees(r.east);
      const n = Cesium.Math.toDegrees(r.north), s = Cesium.Math.toDegrees(r.south);
      const dLon = (e - o) / T, dLat = (n - s) / T;
      const h = await hauteurPour(level, o - dLon, s - dLat, e + dLon, n + dLat);
      const M = T + 2, z = new Float32Array(M * M);
      for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) z[j * M + i] = h(o + (i - 0.5) * dLon, n - (j - 0.5) * dLat);
      const latC = (n + s) / 2, mx = dLon * 111320 * Math.cos(latC * Math.PI / 180), my = dLat * 111320;
      const zf = Math.max(1, 14 / (level + 1));                    // de loin, on exagère un peu pour voir les montagnes
      const c = document.createElement('canvas'); c.width = c.height = T;
      const ctx = c.getContext('2d'), img = ctx.createImageData(T, T), d = img.data;
      const az = 315 * Math.PI / 180, alt = 45 * Math.PI / 180, plat = Math.sin(alt);
      for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
        const k = (j + 1) * M + (i + 1);
        const gx = zf * (z[k + 1] - z[k - 1]) / (2 * mx), gy = zf * (z[k - M] - z[k + M]) / (2 * my);
        const pente = Math.atan(Math.hypot(gx, gy)), aspect = Math.atan2(gy, -gx);
        const l = Math.sin(alt) * Math.cos(pente) + Math.cos(alt) * Math.sin(pente) * Math.cos(az - aspect);
        const q = (j * T + i) * 4, v = l - plat;
        if (v < 0) { d[q] = d[q + 1] = d[q + 2] = 0; d[q + 3] = Math.min(220, -v * 420); }
        else { d[q] = d[q + 1] = d[q + 2] = 255; d[q + 3] = Math.min(120, v * 260); }
      }
      ctx.putImageData(img, 0, 0);
      return c;
    },
  };
}

let couches = [];
async function appliquerMode(m) {
  mode = m;
  localStorage.setItem('issuru-globe-mode', m);
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('actif', b.dataset.mode === m));
  $('note-ligne').hidden = m !== 'satellite';
  const L = viewer.imageryLayers;
  couches.forEach((c) => L.remove(c, true));
  couches = [];
  if (m === 'satellite') {
    couches.push(L.addImageryProvider(new Cesium.UrlTemplateImageryProvider({
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      maximumLevel: 19, credit: 'Images © Esri, Maxar, Earthstar Geographics · relief Terrarium (AWS), Copernicus GLO-30',
    })));
  } else {
    const p = await Cesium.SingleTileImageryProvider.fromUrl('/vols/terre/terre-nasa-5400.jpg', {
      rectangle: Cesium.Rectangle.MAX_VALUE, credit: 'NASA Blue Marble · relief Kibsu (GEBCO), Copernicus GLO-30' });
    couches.push(L.addImageryProvider(p));
  }
  const ombre = L.addImageryProvider(fabriquerOmbre());
  ombre.show = $('ombre').checked;
  couches.push(ombre);
  viewer.terrainProvider = fabriquerTerrain();
  viewer.scene.requestRender();
}

// ---------- Courbes de niveau ----------
const PAS = [2, 5, 10, 20, 50, 100, 200, 500, 1000];
let materiau = null;
function majCourbes() {
  const globe = viewer.scene.globe;
  if (!$('courbes').checked) { globe.material = undefined; $('pas').textContent = ''; viewer.scene.requestRender(); return; }
  const h = viewer.camera.positionCartographic.height;
  if (h > 4e6) { globe.material = undefined; $('pas').textContent = 'de plus près'; viewer.scene.requestRender(); return; }
  const pas = PAS.find((p) => p >= h / 40) || 1000;
  materiau ??= Cesium.Material.fromType('ElevationContour');
  materiau.uniforms.color = Cesium.Color.fromCssColorString(ORANGE).withAlpha(0.75);
  materiau.uniforms.width = 1.5;
  materiau.uniforms.spacing = pas;
  globe.material = materiau;
  $('pas').textContent = `tous les ${pas} m`;
  viewer.scene.requestRender();
}

// ---------- Vols, tracés, scans ----------
const nomSortie = (s) => s.lieu || (s.groupe || "").replace(/-/g, " ").replace(/(^|\s)\S/g, (c) => c.toUpperCase());
const versLatLon = (d, p) => ({ lat: d.lat + p.y / 111320, lon: d.lon + p.x / (111320 * Math.cos((d.lat * Math.PI) / 180)) });
const entitesVols = [], entitesScans = [], nuages = [];
const cibles = {};    // dossier → { lon, lat, rect? }

const etiquette = (texte) => ({
  text: texte, font: '500 13px "Inter Tight", system-ui, sans-serif', fillColor: Cesium.Color.WHITE,
  outlineColor: Cesium.Color.BLACK, outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
  horizontalOrigin: Cesium.HorizontalOrigin.LEFT, pixelOffset: new Cesium.Cartesian2(10, -4),
  distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 1.5e6), disableDepthTestDistance: 5e4,
});

async function poserVols() {
  const idx = await fetch('/vols/api/index').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!idx) return [];
  const sorties = (idx.sorties || []).filter((s) => s.position);
  const avecTrace = new Set();
  for (const v of idx.vols || []) {
    if (!v.trace?.length || !v.depart) continue;
    avecTrace.add(v.dossier);
    const sol = hPC(v.depart.lon, v.depart.lat);
    const pts = v.trace.map((p) => { const g = versLatLon(v.depart, p); return Cesium.Cartesian3.fromDegrees(g.lon, g.lat, sol + (p.h || 0)); });
    if (pts.length < 2) continue;
    entitesVols.push(viewer.entities.add({
      polyline: { positions: pts, width: 3, material: Cesium.Color.fromCssColorString(ORANGE),
        depthFailMaterial: Cesium.Color.fromCssColorString(ORANGE).withAlpha(0.35),
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 3e5) },
    }));
    const c = (cibles[v.dossier] ??= { lon: v.depart.lon, lat: v.depart.lat, pts: [] });
    v.trace.forEach((p) => c.pts.push(versLatLon(v.depart, p)));
  }
  for (const s of sorties) {
    const nom = nomSortie(s);
    entitesVols.push(viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(s.position.lon, s.position.lat, 0),
      point: { pixelSize: 9, color: Cesium.Color.fromCssColorString(ORANGE), outlineColor: Cesium.Color.WHITE, outlineWidth: 1.5,
        heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: 5e4 },
      label: { ...etiquette(nom), heightReference: Cesium.HeightReference.CLAMP_TO_GROUND },
      properties: { dossier: s.dossier },
    }));
    cibles[s.dossier] ??= { lon: s.position.lon, lat: s.position.lat, pts: [] };
  }
  return sorties.map((s) => ({ ...s, trace: avecTrace.has(s.dossier) }));
}

// PLY binaire (x, y, z float ; r, g, b uchar) en mètres Est / Nord / Haut
function lirePly(buf) {
  const octets = new Uint8Array(buf);
  const debut = new TextDecoder('latin1').decode(octets.subarray(0, 2000));   // en-tête en \n ou \r\n
  const m = /end_header\r?\n/.exec(debut), nb = /element vertex (\d+)/.exec(debut);
  if (!m || !nb) return [];
  const fin = m.index + m[0].length, n = +nb[1];
  const dv = new DataView(buf, fin), pas = 15;
  const pts = [];
  const garde = Math.max(1, Math.ceil(n / 80000));
  for (let i = 0; i < n; i += garde) {
    const o = i * pas;
    pts.push([dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true), dv.getUint8(o + 12), dv.getUint8(o + 13), dv.getUint8(o + 14)]);
  }
  return pts;
}
async function poserScans() {
  const liste = await fetch('/vols/api/scans').then((r) => (r.ok ? r.json() : [])).catch(() => []);
  for (const sc of liste) {
    let r = await fetch(`/scans/${sc.dossier}/nuage-corrige.ply`);
    if (!r.ok) r = await fetch(`/scans/${sc.dossier}/nuage.ply`);
    if (!r.ok) continue;
    const pts = lirePly(await r.arrayBuffer());
    const sol = hPC(sc.lon, sc.lat);
    const repere = Cesium.Transforms.eastNorthUpToFixedFrame(Cesium.Cartesian3.fromDegrees(sc.lon, sc.lat, sol));
    const coll = viewer.scene.primitives.add(new Cesium.PointPrimitiveCollection({ modelMatrix: repere }));
    const loin = new Cesium.DistanceDisplayCondition(0, 4000);
    for (const p of pts) coll.add({ position: new Cesium.Cartesian3(p[0], p[1], p[2]), pixelSize: 2.5,
      color: Cesium.Color.fromBytes(p[3], p[4], p[5]), distanceDisplayCondition: loin });
    nuages.push(coll);
    entitesScans.push(viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(sc.lon, sc.lat, sol + 25),
      label: { ...etiquette('Scan 3D · ' + sc.titre.split('·')[0].trim()), distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 2e4) },
    }));
    cibles['scan:' + sc.dossier] = { lon: sc.lon, lat: sc.lat, pts: [], scan: true };
  }
  viewer.scene.requestRender();
  return liste;
}

function aller(cle) {
  const c = cibles[cle];
  if (!c) return;
  if (c.scan) {
    viewer.camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(c.lon, c.lat - 0.0011, hPC(c.lon, c.lat) + 90),
      orientation: { heading: 0, pitch: Cesium.Math.toRadians(-40), roll: 0 }, duration: 2.5 });
    return;
  }
  const pts = c.pts.length ? c.pts : [c];
  let o = Infinity, e = -Infinity, s = Infinity, n = -Infinity;
  pts.forEach((p) => { o = Math.min(o, p.lon); e = Math.max(e, p.lon); s = Math.min(s, p.lat); n = Math.max(n, p.lat); });
  const m = Math.max(0.004, (n - s) * 0.8, (e - o) * 0.8);
  const lat = (s + n) / 2, lon = (o + e) / 2;
  // vue oblique depuis le sud pour lire le relief
  const portee = m * 111320 * 2.2;
  viewer.camera.flyTo({
    destination: Cesium.Cartesian3.fromDegrees(lon, lat - m * 1.6, hPC(lon, lat) + portee * 0.75),
    orientation: { heading: 0, pitch: Cesium.Math.toRadians(-35), roll: 0 }, duration: 3,
  });
}

function remplirListe(sorties, scans) {
  const ul = $('liste');
  ul.innerHTML = '';
  for (const sc of scans) {
    const li = document.createElement('li');
    li.innerHTML = `<i class="a-icone" data-i="image"></i><span></span><small>scan</small>`;
    li.querySelector('span').textContent = sc.titre.split('·')[0].trim();
    li.onclick = () => aller('scan:' + sc.dossier);
    ul.appendChild(li);
  }
  sorties.sort((a, b) => (b.jour || '').localeCompare(a.jour || ''));
  for (const s of sorties) {
    const li = document.createElement('li');
    if (s.trace) li.className = 'trace';
    li.innerHTML = `<i class="a-icone" data-i="${s.trace ? 'drone' : 'carte'}"></i><span></span><small></small>`;
    li.querySelector('span').textContent = nomSortie(s);
    li.querySelector('small').textContent = (s.jour || '').split('-').reverse().join('/');
    li.title = s.trace ? 'Tracé GPS et relief 30 m' : 'Position seulement';
    li.onclick = () => aller(s.dossier);
    ul.appendChild(li);
  }
  $('nb').textContent = `· ${sorties.length}`;
  window.Icones?.poser(ul);
}

// ---------- Démarrage ----------
async function demarrer() {
  majBoutonMoteur();
  try { await chargerCesium(source); }
  catch {
    source = source === 'pc' ? 'web' : 'pc';   // la copie ne répond pas : on essaie l'autre, tout seul
    majBoutonMoteur();
    ETAT('Moteur 3D : essai de la ' + (source === 'web' ? 'version web' : 'copie du PC') + '…');
    await chargerCesium(source);
  }
  ETAT('Relief…');
  await Promise.all([lireMondial(), lireLocaux()]);

  Cesium.Ion.defaultAccessToken = '';
  viewer = new Cesium.Viewer('globe', {
    baseLayer: false, terrainProvider: new Cesium.EllipsoidTerrainProvider(),
    animation: false, timeline: false, baseLayerPicker: false, geocoder: false, homeButton: false,
    sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false, infoBox: false,
    selectionIndicator: false, requestRenderMode: true, maximumRenderTimeChange: Infinity,
  });
  const sc = viewer.scene;
  sc.backgroundColor = Cesium.Color.BLACK;
  sc.globe.baseColor = Cesium.Color.fromCssColorString('#171717');
  sc.globe.depthTestAgainstTerrain = true;
  sc.globe.maximumScreenSpaceError = 1.6;   // relief plus fin quand on zoome
  sc.screenSpaceCameraController.minimumZoomDistance = 15;
  viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(10, 35, 1.6e7) });

  await appliquerMode(mode);
  viewer.camera.percentageChanged = 0.15;
  viewer.camera.changed.addEventListener(majCourbes);
  majCourbes();

  // interface
  document.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => appliquerMode(b.dataset.mode)));
  $('courbes').onchange = majCourbes;
  $('ombre').onchange = () => { couches[couches.length - 1].show = $('ombre').checked; sc.requestRender(); };
  $('vols-on').onchange = () => { entitesVols.forEach((e) => (e.show = $('vols-on').checked)); sc.requestRender(); };
  $('scans-on').onchange = () => {
    const v = $('scans-on').checked;
    nuages.forEach((c) => (c.show = v)); entitesScans.forEach((e) => (e.show = v)); sc.requestRender();
  };

  // sonde : position et altitude sous la souris
  const h = new Cesium.ScreenSpaceEventHandler(sc.canvas);
  h.setInputAction((m) => {
    const ray = viewer.camera.getPickRay(m.endPosition);
    const p = ray && sc.globe.pick(ray, sc);
    if (!p) { $('sonde').textContent = ''; return; }
    const g = Cesium.Cartographic.fromCartesian(p);
    const la = Cesium.Math.toDegrees(g.latitude), lo = Cesium.Math.toDegrees(g.longitude);
    $('sonde').textContent = `${Math.abs(la).toFixed(5)}° ${la >= 0 ? 'N' : 'S'} · ${Math.abs(lo).toFixed(5)}° ${lo >= 0 ? 'E' : 'O'} · alt. ${Math.round(g.height)} m`;
  }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
  h.setInputAction((c) => {
    const e = sc.pick(c.position);
    const d = e?.id?.properties?.dossier?.getValue();
    if (d) aller(d);
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

  ETAT('Vols et scans…');
  const prudent = (p) => p.catch((e) => { console.error(e); return []; });   // un scan cassé ne bloque pas le globe
  const [sorties, scans] = await Promise.all([prudent(poserVols()), prudent(poserScans())]);
  remplirListe(sorties, scans);
  ETAT('');
  sc.requestRender();
  const cible = decodeURIComponent(location.hash.slice(1));
  if (cible) aller(cible);
}

window.issuruGlobe = { get viewer() { return viewer; }, aller, hPC, get mode() { return mode; } };
demarrer().catch((e) => { ETAT('Erreur : ' + e.message); console.error(e); });
