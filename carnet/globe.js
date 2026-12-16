// Globe 3D du carnet : vraie position des sorties et des vols (LOCAL seulement, accord de Luca 02/12/2026).
// three.js local (/simulateur/lib), image NASA locale (/vols/terre/). Aucune tuile, aucune requête en ligne.
// Deux rendus : « Photo » (Blue Marble) et « Dessin » (charte : mer noire, terre grise, côtes orange).
import * as THREE from '/simulateur/lib/three.module.js';

const R_TERRE = 6371000; // m — rayon 1 dans la scène
const ORANGE = new THREE.Color('#ff5a1f');

// lat/lon (degrés) → point sur la sphère (même repère que les UV de SphereGeometry)
export function versXYZ(lat, lon, r = 1) {
  const la = (lat * Math.PI) / 180, ph = ((lon + 180) * Math.PI) / 180;
  return new THREE.Vector3(-Math.cos(ph) * Math.cos(la) * r, Math.sin(la) * r, Math.sin(ph) * Math.cos(la) * r);
}
// tracé relatif (x est, y nord, mètres) → lat/lon
export const versLatLon = (d, p) => ({ lat: d.lat + p.y / 111320, lon: d.lon + p.x / (111320 * Math.cos((d.lat * Math.PI) / 180)) });

const DESSIN_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const DESSIN_FRAG = `
uniform sampler2D carte; uniform vec3 orange; varying vec2 vUv;
float eau(vec2 uv){ vec3 c = texture2D(carte, uv).rgb; return (c.b > c.r * 1.2 && c.b >= c.g * 0.9) ? 1.0 : 0.0; }
void main(){
  vec2 px = vec2(1.0 / 5400.0, 1.0 / 2700.0) * 1.5;
  float e = eau(vUv);
  float bord = abs(e - eau(vUv + vec2(px.x, 0.0))) + abs(e - eau(vUv - vec2(px.x, 0.0)))
             + abs(e - eau(vUv + vec2(0.0, px.y))) + abs(e - eau(vUv - vec2(0.0, px.y)));
  vec3 c = texture2D(carte, vUv).rgb;
  float relief = dot(c, vec3(0.3, 0.5, 0.2));
  vec3 col = e > 0.5 ? vec3(0.0) : mix(vec3(0.07), vec3(0.2), relief);
  // graticule tous les 15°
  vec2 g = vec2(vUv.x * 24.0, vUv.y * 12.0);
  vec2 d = abs(fract(g - 0.5) - 0.5) / fwidth(g);
  float ligne = 1.0 - min(min(d.x, d.y), 1.0);
  col = mix(col, vec3(0.16), ligne * 0.8);
  col = mix(col, orange, min(bord, 1.0));
  gl_FragColor = vec4(col, 1.0);
}`;

// petit disque pour les points (taille constante à l'écran)
function disque() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 32, 26, 0, Math.PI * 2); g.fill();
  return new THREE.CanvasTexture(c);
}

export function creerGlobe(el, { quandChoix } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(0x000000);
  el.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 1e-7, 20);

  // Terre
  const tex = new THREE.TextureLoader().load('/vols/terre/terre-nasa-5400.jpg', () => (sale = true));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const matPhoto = new THREE.MeshBasicMaterial({ map: tex });
  const matDessin = new THREE.ShaderMaterial({ uniforms: { carte: { value: tex }, orange: { value: ORANGE } }, vertexShader: DESSIN_VERT, fragmentShader: DESSIN_FRAG });
  const terre = new THREE.Mesh(new THREE.SphereGeometry(1, 192, 96), matPhoto);
  scene.add(terre);

  const tache = disque();
  const groupePoints = new THREE.Group(); scene.add(groupePoints);
  const groupeTrace = new THREE.Group(); scene.add(groupeTrace);

  // caméra : latitude, longitude, distance au centre (1 = sol)
  const vue = { lat: 30, lon: 2, dist: 3.2 };
  let cible = null, sale = true;
  let sites = []; // { pos: Vector3, sortie, vols }

  function placerCamera() {
    camera.position.copy(versXYZ(vue.lat, vue.lon, vue.dist));
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    const h = vue.dist - 1;
    camera.near = Math.max(1e-8, h * 0.3); camera.far = vue.dist + 1;
    camera.updateProjectionMatrix();
  }

  // souris : glisser = tourner, molette = zoom (sans OrbitControls, pas d'ajout)
  let glisse = null;
  const cv = renderer.domElement;
  cv.addEventListener('pointerdown', (e) => { glisse = { x: e.clientX, y: e.clientY, bouge: 0 }; cv.setPointerCapture(e.pointerId); cible = null; });
  cv.addEventListener('pointermove', (e) => {
    if (!glisse) return;
    const dx = e.clientX - glisse.x, dy = e.clientY - glisse.y;
    glisse.x = e.clientX; glisse.y = e.clientY; glisse.bouge += Math.abs(dx) + Math.abs(dy);
    const k = (vue.dist - 1) * 0.35; // plus on est près, plus ça tourne doucement
    vue.lon -= dx * k; vue.lat = Math.max(-85, Math.min(85, vue.lat + dy * k));
    sale = true;
  });
  let bougeFinal = 99;
  cv.addEventListener('pointerup', () => { bougeFinal = glisse ? glisse.bouge : 99; glisse = null; });
  cv.addEventListener('click', (e) => { if (bougeFinal < 5) cliquer(e); });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault(); cible = null;
    const h = vue.dist - 1;
    vue.dist = 1 + Math.max(150 / R_TERRE, Math.min(3.5, h * Math.exp(e.deltaY * 0.0015)));
    sale = true;
  }, { passive: false });

  function cliquer(e) {
    const r = cv.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    let mieux = null, dMin = 14;
    for (const s of sites) {
      if (s.pos.dot(camera.position) - 1 < 0) continue; // face cachée
      const p = s.pos.clone().project(camera);
      const d = Math.hypot((p.x * 0.5 + 0.5) * r.width - mx, (-p.y * 0.5 + 0.5) * r.height - my) + (s.vols.length ? 0 : 4);
      if (d < dMin) { dMin = d; mieux = s; }
    }
    if (mieux && quandChoix) quandChoix(mieux);
  }

  function taille() {
    const w = el.clientWidth || 600, h = el.clientHeight || 400;
    renderer.setSize(w, h, false); camera.aspect = w / h; sale = true;
  }
  new ResizeObserver(taille).observe(el);
  taille();

  function dessiner() {
    if (cible) {
      const a = Math.min(1, 0.08);
      let dl = ((cible.lon - vue.lon + 540) % 360) - 180;
      vue.lat += (cible.lat - vue.lat) * a; vue.lon += dl * a;
      const lh = Math.log(vue.dist - 1), lc = Math.log(cible.dist - 1);
      vue.dist = 1 + Math.exp(lh + (lc - lh) * a);
      if (Math.abs(cible.lat - vue.lat) < 1e-6 && Math.abs(dl) < 1e-6 && Math.abs(lc - lh) < 1e-3) cible = null;
      sale = true;
    }
    if (!sale) return;
    placerCamera();
    renderer.render(scene, camera);
    sale = false;
  }
  (function boucle() { dessiner(); requestAnimationFrame(boucle); })();

  // points : sorties (orange), photos (blanc, petits)
  function poser(sorties, vols) {
    groupePoints.clear(); sites = [];
    const pos = [], posPh = [];
    for (const so of sorties) {
      if (!so.position) continue;
      const p = versXYZ(so.position.lat, so.position.lon, 1.0000005);
      sites.push({ pos: p, sortie: so, vols: vols.filter((v) => v.dossier === so.dossier) });
      pos.push(p.x, p.y, p.z);
      for (const ph of so.photos || []) { const q = versXYZ(ph.lat, ph.lon, 1.0000003); posPh.push(q.x, q.y, q.z); }
    }
    const nuage = (t, taillePx, couleur, ordre) => {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(t, 3));
      const m = new THREE.PointsMaterial({ size: taillePx, sizeAttenuation: false, map: tache, color: couleur, transparent: true, alphaTest: 0.4, depthTest: true });
      const n = new THREE.Points(g, m); n.renderOrder = ordre; return n;
    };
    if (posPh.length) groupePoints.add(nuage(posPh, 4, new THREE.Color('#ffffff'), 1));
    if (pos.length) groupePoints.add(nuage(pos, 12, ORANGE, 2));
    sale = true;
  }

  // vol choisi : la caméra vole jusqu'à lui ; tracé réel sur le globe s'il a un SRT
  function viser(v) {
    groupeTrace.clear();
    if (!v?.depart) { sale = true; return; }
    const d = v.depart;
    let portee = 2000; // m vus à l'écran
    let centre = d;
    if (v.trace?.length > 1) {
      const xs = v.trace.map((p) => p.x), ys = v.trace.map((p) => p.y);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      centre = versLatLon(d, { x: (x0 + x1) / 2, y: (y0 + y1) / 2 });
      const pts = v.trace.map((p) => { const ll = versLatLon(d, p); return versXYZ(ll.lat, ll.lon, 1 + ((p.h || 0) + 2) / R_TERRE); });
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      groupeTrace.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: ORANGE })));
      portee = Math.max(300, Math.max(x1 - x0, y1 - y0) * 1.8);
    }
    const g0 = new THREE.BufferGeometry().setFromPoints([versXYZ(d.lat, d.lon, 1 + 3 / R_TERRE)]);
    groupeTrace.add(new THREE.Points(g0, new THREE.PointsMaterial({ size: 16, sizeAttenuation: false, map: tache, color: 0xffffff, transparent: true, alphaTest: 0.4 })));
    cible = { lat: centre.lat, lon: centre.lon, dist: 1 + portee / R_TERRE };
    sale = true;
  }

  function mode(m) { terre.material = m === 'dessin' ? matDessin : matPhoto; sale = true; }
  function monde() { cible = { lat: vue.lat, lon: vue.lon, dist: 3.2 }; }

  const api = { poser, viser, mode, monde, dessiner: () => { sale = true; dessiner(); }, vue, sites: () => sites, camera };
  el.globe = api; // accès pour vérifier depuis la console
  return api;
}
