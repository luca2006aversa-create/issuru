// Vue 3D d'un vol sur le relief (LOCAL seulement, accord de Luca 02/12/2026).
// Relief : Copernicus GLO-30 découpé par outils/relief-dem.mjs, servi par /vols/relief/. three.js local.
// Tracé SRT (x est, y nord, h hauteur depuis le décollage) posé sur le sol du point de départ.
// Un seul moteur WebGL pour toute la page : attacher() le déplace dans le panneau du vol affiché.
import * as THREE from '/simulateur/lib/three.module.js';

const ORANGE = new THREE.Color('#ff5a1f');
const M_DEG = 111320;

// Relief : gris éclairé + courbes de niveau (fines tous les 10 m, marquées tous les 50 m), charte sombre.
const SOL_VERT = `varying vec3 vN; varying float vZ; varying vec3 vP;
void main(){ vN = normalize(normal); vZ = position.y; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SOL_FRAG = `uniform vec3 orange; uniform float z0; uniform float zMin; uniform float zMax; varying vec3 vN; varying float vZ; varying vec3 vP;
float ligne(float v, float pas){ float f = abs(fract(v / pas - 0.5) - 0.5) / fwidth(v / pas); return 1.0 - min(f, 1.0); }
void main(){
  vec3 lum = normalize(vec3(-0.5, 0.8, 0.4));
  float l = clamp(dot(normalize(vN), lum), 0.0, 1.0);
  float hauteur = clamp((vZ - zMin) / max(1.0, zMax - zMin), 0.0, 1.0);
  vec3 col = mix(vec3(0.015), vec3(0.4), pow(l, 1.3)) * (0.75 + 0.45 * hauteur);
  float alt = vZ + z0;
  col = mix(col, vec3(0.42), ligne(alt, 10.0) * 0.35);
  col = mix(col, vec3(0.75), ligne(alt, 50.0) * 0.55);
  // quadrillage de 500 m au sol, très discret
  col = mix(col, vec3(0.2), max(ligne(vP.x, 500.0), ligne(vP.z, 500.0)) * 0.25);
  gl_FragColor = vec4(col, 1.0);
}`;

export function creerVue3d() {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(0x000000);
  const cv = renderer.domElement;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 50000);
  const groupe = new THREE.Group(); scene.add(groupe);

  // drone : losange orange + ombre au sol + fil vertical
  const drone = new THREE.Mesh(new THREE.OctahedronGeometry(6), new THREE.MeshBasicMaterial({ color: ORANGE }));
  const ombre = new THREE.Mesh(new THREE.CircleGeometry(7, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6, depthWrite: false }));
  ombre.rotation.x = -Math.PI / 2;
  const filG = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const fil = new THREE.Line(filG, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
  scene.add(drone, ombre, fil);

  let el = null, sale = true, suivre = false;
  let points = [], temps = [], solSous = () => 0, z0 = 0;
  const vue = { az: -0.6, el: 0.55, dist: 3000, centre: new THREE.Vector3() };

  function placerCamera() {
    const c = suivre ? drone.position : vue.centre;
    camera.position.set(c.x + vue.dist * Math.cos(vue.el) * Math.sin(vue.az), c.y + vue.dist * Math.sin(vue.el), c.z + vue.dist * Math.cos(vue.el) * Math.cos(vue.az));
    camera.lookAt(c);
  }

  // souris : glisser = tourner, clic droit ou Maj + glisser = déplacer, molette = zoom
  let glisse = null;
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('pointerdown', (e) => { glisse = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', (e) => {
    if (!glisse) return;
    const dx = e.clientX - glisse.x, dy = e.clientY - glisse.y;
    glisse.x = e.clientX; glisse.y = e.clientY;
    if (glisse.pan && !suivre) {
      const k = vue.dist * 0.0015;
      const avant = new THREE.Vector3(Math.sin(vue.az), 0, Math.cos(vue.az)), cote = new THREE.Vector3(Math.cos(vue.az), 0, -Math.sin(vue.az));
      vue.centre.addScaledVector(cote, -dx * k).addScaledVector(avant, -dy * k);
    } else {
      vue.az -= dx * 0.006; vue.el = Math.max(0.05, Math.min(1.5, vue.el + dy * 0.005));
    }
    sale = true;
  });
  cv.addEventListener('pointerup', () => { glisse = null; });
  cv.addEventListener('wheel', (e) => { e.preventDefault(); vue.dist = Math.max(40, Math.min(20000, vue.dist * Math.exp(e.deltaY * 0.0012))); sale = true; }, { passive: false });

  function taille() {
    if (!el) return;
    const w = el.clientWidth || 600, h = el.clientHeight || 400;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); sale = true;
  }
  const obs = new ResizeObserver(taille);

  (function boucle() {
    if (sale && el?.isConnected) { placerCamera(); renderer.render(scene, camera); sale = false; }
    requestAnimationFrame(boucle);
  })();

  // Place la vue dans un conteneur (le panneau du vol affiché)
  function attacher(conteneur) {
    if (el) obs.unobserve(el);
    el = conteneur; el.appendChild(cv); obs.observe(el); taille();
    el.vue3d = api; // accès pour vérifier depuis la console
  }

  // relief : { w, h, nord, sud, ouest, est } + z (Float32Array, ligne 0 = nord)
  function montrer(v, relief, z) {
    groupe.clear();
    const latC = (relief.nord + relief.sud) / 2, lonC = (relief.ouest + relief.est) / 2;
    const kx = M_DEG * Math.cos((latC * Math.PI) / 180);
    const larg = (relief.est - relief.ouest) * kx, haut = (relief.nord - relief.sud) * M_DEG;
    const { w, h } = relief;
    // altitude du sol (bilinéaire) en coordonnées de scène x (est), zs (= -nord)
    solSous = (x, zs) => {
      const fx = Math.max(0, Math.min(w - 1.001, ((x + larg / 2) / larg) * (w - 1)));
      const fy = Math.max(0, Math.min(h - 1.001, ((zs + haut / 2) / haut) * (h - 1)));
      const i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j;
      const Z = (ii, jj) => { const q = z[jj * w + ii]; return Number.isFinite(q) ? q : 0; };
      return (Z(i, j) * (1 - a) + Z(i + 1, j) * a) * (1 - b) + (Z(i, j + 1) * (1 - a) + Z(i + 1, j + 1) * a) * b - z0;
    };
    z0 = 0;
    // référence verticale : sol au départ = 0 (évite les grands nombres)
    const dx0 = (v.depart.lon - lonC) * kx, dy0 = (v.depart.lat - latC) * M_DEG;
    z0 = solSous(dx0, -dy0);

    const geo = new THREE.PlaneGeometry(larg, haut, w - 1, h - 1);
    geo.rotateX(-Math.PI / 2); // plan couché : x est, z sud
    const pos = geo.attributes.position;
    let zMin = Infinity, zMax = -Infinity;
    for (let k = 0; k < pos.count; k++) {
      const q = z[k]; const y = (Number.isFinite(q) ? q : 0) - z0;
      pos.setY(k, y); zMin = Math.min(zMin, y); zMax = Math.max(zMax, y);
    }
    geo.computeVertexNormals();
    const sol = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { orange: { value: ORANGE }, z0: { value: z0 }, zMin: { value: zMin }, zMax: { value: zMax } },
      vertexShader: SOL_VERT, fragmentShader: SOL_FRAG,
    }));
    groupe.add(sol);

    // tracé : ligne orange en l'air + rideau de fils vers le sol + ombre au sol
    points = v.trace.map((p) => new THREE.Vector3(dx0 + p.x, (p.h || 0), -(dy0 + p.y)));
    temps = v.trace.map((p) => p.t);
    groupe.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: ORANGE })));
    const rideau = [], auSol = [];
    const pas = Math.max(1, Math.floor(points.length / 120));
    points.forEach((p, i) => {
      const s = solSous(p.x, p.z) + 0.5;
      auSol.push(new THREE.Vector3(p.x, s, p.z));
      if (i % pas === 0) rideau.push(p.clone(), new THREE.Vector3(p.x, s, p.z));
    });
    groupe.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(rideau), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18 })));
    groupe.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(auSol), new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.7 })));
    // départ : petit disque blanc
    const dep = new THREE.Mesh(new THREE.RingGeometry(5, 9, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
    dep.rotation.x = -Math.PI / 2; dep.position.set(dx0, 0.6, -dy0); groupe.add(dep);

    // cadrage sur le tracé
    const b = new THREE.Box3().setFromPoints(points);
    b.getCenter(vue.centre);
    const t = b.getSize(new THREE.Vector3());
    vue.dist = Math.max(400, Math.max(t.x, t.z, t.y) * 2.6);
    vue.az = -0.6; vue.el = 0.42;
    placer(0);
    return { z0, zMin: zMin + z0, zMax: zMax + z0 };
  }

  // position du drone à l'instant t (s, comme la vidéo)
  function placer(t) {
    if (!points.length) return;
    let i = temps.findIndex((q) => q >= t);
    let p;
    if (i <= 0) p = points[i < 0 ? points.length - 1 : 0].clone();
    else { const a = (t - temps[i - 1]) / Math.max(1e-6, temps[i] - temps[i - 1]); p = points[i - 1].clone().lerp(points[i], a); }
    drone.position.copy(p);
    const s = solSous(p.x, p.z);
    ombre.position.set(p.x, s + 0.4, p.z);
    filG.attributes.position.setXYZ(0, p.x, p.y, p.z); filG.attributes.position.setXYZ(1, p.x, s, p.z); filG.attributes.position.needsUpdate = true;
    sale = true;
    return { hauteur: p.y - s };
  }

  function mode(m) { suivre = m === 'suivre'; if (suivre) vue.dist = Math.min(vue.dist, 220); sale = true; }

  // image du moment (vérification) : rendu immédiat puis capture
  const photo = () => { placerCamera(); renderer.render(scene, camera); return cv.toDataURL("image/jpeg", 0.85); };
  const api = { attacher, montrer, placer, mode, vue, photo, dessiner: () => { sale = true; } };
  return api;
}

// Lit le relief d'une sortie (null s'il n'y en a pas)
let indexRelief = null;
export async function chargerRelief(dossier) {
  indexRelief ??= await fetch('/vols/relief/index.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  const r = indexRelief[dossier];
  if (!r) return null;
  const buf = await fetch(`/vols/relief/${r.fichier}`, { cache: 'no-cache' }).then((x) => x.arrayBuffer());
  return { relief: r, z: new Float32Array(buf) };
}
