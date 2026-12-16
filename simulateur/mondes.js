// Issuru · mondes du simulateur : circuit, gorges du Verdon (relief IGN), Verdon LiDAR (relief LiDAR HD + vrais arbres),
//   fjord de glace (généré), New York (OSM).
// Chaque monde renvoie : { titre, groupe, sol(x,z), eau(x,z), collision(p), obstacles[], portes[], depart{x,z,cap}, loin, ciel{…}, maj(dt,t,cam) }
// Repère : y en haut, x = est, z = sud, l'avant du drone = −z.
import * as THREE from './lib/three.module.js';

export const MONDES = [
  { id: 'circuit', titre: 'Circuit', emoji: '🏁', info: '8 portes chronométrées' },
  { id: 'verdon', titre: 'Gorges du Verdon', emoji: '⛰️', info: 'relief réel IGN · 6 × 5 km' },
  { id: 'verdon-lidar', titre: 'Verdon LiDAR', emoji: '🌲', info: 'LiDAR HD 1,3 m · 14 000 arbres · décor 10 km' },
  { id: 'glace', titre: 'Fjord de glace', emoji: '🧊', info: 'monde généré · icebergs, eau' },
  { id: 'newyork', titre: 'New York', emoji: '🏙️', info: 'Midtown · 2 × 2 km' },
];
export const PORTE = { S: 1.8, T: 0.14 }; // ouverture intérieure, épaisseur du cadre

// ---------- outils ----------
export const hasard = (g) => () => ((g = (g * 16807) % 2147483647) / 2147483647);
function creerBruit(graine) {
  const a = hasard(graine), p = new Uint8Array(512), t = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(a() * (i + 1)); [t[i], t[j]] = [t[j], t[i]]; }
  for (let i = 0; i < 512; i++) p[i] = t[i & 255];
  const v = (x, y, P) => p[p[((x % P) + P) % P] + (((y % P) + P) % P)] / 255;
  return (x, y, P = 256) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    let u = x - xi, w = y - yi; u = u * u * (3 - 2 * u); w = w * w * (3 - 2 * w);
    const h1 = v(xi, yi, P) + (v(xi + 1, yi, P) - v(xi, yi, P)) * u;
    const h2 = v(xi, yi + 1, P) + (v(xi + 1, yi + 1, P) - v(xi, yi + 1, P)) * u;
    return h1 + (h2 - h1) * w; // 0..1
  };
}
function fbm(n, x, y, oct = 5, P = 256) {
  let s = 0, a = 0.5, tot = 0;
  for (let o = 0; o < oct; o++) { s += a * n(x, y, P); tot += a; x *= 2; y *= 2; a *= 0.5; P = Math.min(256, P * 2); }
  return s / tot;
}
const lisse = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// texture de bruit (tuilable) — sol, herbe, neige
function texBruit(taille, coulA, coulB, graine, freq = 8) {
  const c = document.createElement('canvas'); c.width = c.height = taille;
  const g = c.getContext('2d'), img = g.createImageData(taille, taille), n = creerBruit(graine), r = hasard(graine + 3);
  const A = new THREE.Color(coulA), B = new THREE.Color(coulB);
  for (let y = 0; y < taille; y++) for (let x = 0; x < taille; x++) {
    const t = Math.min(1, Math.max(0, fbm(n, (x / taille) * freq, (y / taille) * freq, 5, freq) * 1.4 - 0.2 + (r() - 0.5) * 0.25));
    const i = (y * taille + x) * 4;
    img.data[i] = (A.r + (B.r - A.r) * t) * 255; img.data[i + 1] = (A.g + (B.g - A.g) * t) * 255; img.data[i + 2] = (A.b + (B.b - A.b) * t) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}

// ciel en dégradé avec soleil (suit la caméra)
function creerCiel(c) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: {
      haut: { value: new THREE.Color(c.haut) }, horizon: { value: new THREE.Color(c.horizon) }, bas: { value: new THREE.Color(c.bas ?? c.horizon) },
      soleil: { value: c.soleil.clone().normalize() }, soleilCouleur: { value: new THREE.Color(c.soleilCouleur) },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 haut, horizon, bas, soleil, soleilCouleur; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir); float h = d.y;
        vec3 c = h > 0.0 ? mix(horizon, haut, pow(clamp(h, 0.0, 1.0), 0.5)) : mix(horizon, bas, clamp(-h * 5.0, 0.0, 1.0));
        float s = max(dot(d, soleil), 0.0);
        c += soleilCouleur * (pow(s, 1200.0) * 8.0 + pow(s, 16.0) * 0.45 + pow(s, 3.0) * 0.12);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), mat);
  m.renderOrder = -1000; m.frustumCulled = false;
  return m;
}

// grille de terrain : hauteurs[n*n] (ligne 0 = nord), largeur x profondeur en mètres
function maillageTerrain(n, largeur, profondeur, hauteurs, pas = 1) {
  const m = Math.floor((n - 1) / pas) + 1;
  const geo = new THREE.PlaneGeometry(largeur, profondeur, m - 1, m - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let r = 0; r < m; r++) for (let c = 0; c < m; c++) pos.setY(r * m + c, hauteurs[(r * pas) * n + c * pas]);
  geo.computeVertexNormals();
  return geo;
}
function echantillonneur(n, largeur, profondeur, hauteurs) {
  return (x, z) => {
    const gx = Math.min(n - 1.001, Math.max(0, ((x + largeur / 2) / largeur) * (n - 1)));
    const gz = Math.min(n - 1.001, Math.max(0, ((z + profondeur / 2) / profondeur) * (n - 1)));
    const ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz, i = iz * n + ix;
    const a = hauteurs[i] + (hauteurs[i + 1] - hauteurs[i]) * fx;
    const b = hauteurs[i + n] + (hauteurs[i + n + 1] - hauteurs[i + n]) * fx;
    return a + (b - a) * fz;
  };
}

// ---------- monde 1 : circuit ----------
function circuit() {
  const groupe = new THREE.Group();
  const alea = hasard(7);
  const herbe = texBruit(256, 0x2f4a22, 0x5d7a35, 4, 8);
  herbe.repeat.set(320, 320);
  const sol = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshStandardMaterial({ map: herbe, roughness: 1 }));
  sol.rotation.x = -Math.PI / 2;
  groupe.add(sol);
  // piste de terre sous les portes
  const terre = texBruit(128, 0x4a3a2a, 0x6b5640, 9, 4); terre.repeat.set(40, 4);
  const piste = new THREE.Mesh(new THREE.RingGeometry(26, 36, 96, 1), new THREE.MeshStandardMaterial({ map: terre, roughness: 1 }));
  piste.rotation.x = -Math.PI / 2; piste.scale.set(30 / 31, 32 / 31, 1); piste.position.set(-30, 0.01, -16);
  groupe.add(piste);

  const { S, T } = PORTE;
  const portes = [];
  const NB = 8, A = 30, B = 32;
  const matPoteau = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6 });
  for (let k = 0; k < NB; k++) {
    const t = (k / NB) * Math.PI * 2;
    const x = -A + A * Math.cos(t), z = -16 - B * Math.sin(t);
    const tx = -A * Math.sin(t), tz = -B * Math.cos(t);
    const base = k === 4 ? 5 : k === 6 ? 2 : 0.4;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = Math.atan2(-tx, -tz);
    const hc = base + T + S / 2;
    const mat = new THREE.MeshBasicMaterial({ color: 0xdddddd, toneMapped: false });
    const barre = (w, h, px, py, m = mat) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, T), m); o.position.set(px, py, 0); g.add(o); };
    barre(S + 2 * T, T, 0, hc + S / 2 + T / 2);
    barre(S + 2 * T, T, 0, hc - S / 2 - T / 2);
    barre(T, S, -S / 2 - T / 2, hc);
    barre(T, S, S / 2 + T / 2, hc);
    if (base > 0.05) { barre(0.06, base, -S / 2 - T / 2, base / 2, matPoteau); barre(0.06, base, S / 2 + T / 2, base / 2, matPoteau); }
    groupe.add(g);
    g.updateMatrixWorld();
    portes.push({ g, mat, hc, base, avant: 0 });
  }

  const obstacles = [];
  const loinDesPortes = (x, z, d) => portes.every((p) => Math.hypot(p.g.position.x - x, p.g.position.z - z) > d) && Math.hypot(x, z) > 8;
  const N = 220;
  const tronc = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.26, 1, 7), new THREE.MeshStandardMaterial({ color: 0x3b2c22, roughness: 1 }), N);
  const cime1 = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 9), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), N);
  const cime2 = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 9), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), N);
  const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), coul = new THREE.Color();
  let n = 0;
  while (n < N) {
    const r = 22 + alea() * 200, a = alea() * Math.PI * 2;
    const x = -A + Math.cos(a) * r, z = -16 + Math.sin(a) * r;
    if (!loinDesPortes(x, z, 7)) continue;
    const h = 6 + alea() * 10, rc = 1.3 + alea() * 1.5;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), alea() * 6.28);
    mx.compose(new THREE.Vector3(x, h * 0.2, z), q, new THREE.Vector3(1, h * 0.4, 1)); tronc.setMatrixAt(n, mx);
    mx.compose(new THREE.Vector3(x, h * 0.5, z), q, new THREE.Vector3(rc, h * 0.55, rc)); cime1.setMatrixAt(n, mx);
    mx.compose(new THREE.Vector3(x, h * 0.78, z), q, new THREE.Vector3(rc * 0.7, h * 0.42, rc * 0.7)); cime2.setMatrixAt(n, mx);
    coul.setHSL(0.27 + alea() * 0.08, 0.35 + alea() * 0.2, 0.13 + alea() * 0.08);
    cime1.setColorAt(n, coul); cime2.setColorAt(n, coul.offsetHSL(0, 0, 0.03));
    obstacles.push({ type: 'arbre', x, z, h, r: rc * 0.75 });
    n++;
  }
  groupe.add(tronc, cime1, cime2);
  const beton = texBruit(128, 0x6d6c68, 0x9a9892, 21, 6);
  const matBloc = new THREE.MeshStandardMaterial({ map: beton, roughness: 0.95 });
  for (let i = 0; i < 16; i++) {
    const w = 4 + alea() * 8, d = 4 + alea() * 8, h = 3 + alea() * 14;
    const a = alea() * Math.PI * 2, r = 60 + alea() * 120;
    const x = -A + Math.cos(a) * r, z = -16 + Math.sin(a) * r;
    if (!loinDesPortes(x, z, 14)) continue;
    const bloc = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), matBloc);
    bloc.position.set(x, h / 2, z);
    groupe.add(bloc);
    obstacles.push({ type: 'bloc', x, z, w: w / 2, d: d / 2, h });
  }
  return {
    titre: 'Circuit', groupe, portes, obstacles, sol: () => 0, depart: { x: 0, z: 0, cap: 0 }, loin: 2500,
    ciel: { haut: 0x2f6db5, horizon: 0xcfe0ee, bas: 0x8a9a80, soleil: new THREE.Vector3(0.5, 0.75, 0.3), soleilCouleur: 0xfff1d6, brume: 0.0035, sol: 0x4a5a30 },
  };
}

// ---------- monde 2 : gorges du Verdon (IGN) ----------
async function verdon(progres) {
  const base = './terrains/verdon/';
  const infos = await (await fetch(base + 'infos.json')).json();
  const brut = new Uint16Array(await (await fetch(base + 'hauteurs.bin')).arrayBuffer());
  const n = infos.n, W = infos.largeur, D = infos.profondeur;
  const h = new Float32Array(n * n);
  for (let i = 0; i < h.length; i++) h[i] = brut[i] / 10;
  // le serveur IGN rend ~1 ligne sur 8 décalée → marches d'escalier : médiane sur 3 (colonnes puis lignes)
  const med = (a, b, c) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
  for (const [pas, long] of [[n, 1], [1, n]]) {
    const src = h.slice();
    for (let i = 0; i < n; i++) for (let j = 1; j < n - 1; j++) {
      const k = i * long + j * pas;
      h[k] = med(src[k - pas], src[k], src[k + pas]);
    }
  }
  const sol = echantillonneur(n, W, D, h);
  progres?.('photo aérienne…');
  // photo aérienne : tuiles assemblées dans un canvas
  const T = infos.tuiles, px = infos.ortho / T;
  const cv = document.createElement('canvas'); cv.width = cv.height = infos.ortho;
  const g = cv.getContext('2d');
  await Promise.all([...Array(T * T).keys()].map(async (k) => {
    const l = Math.floor(k / T), c = k % T;
    // fetch + createImageBitmap : marche aussi quand l'onglet est caché (img.decode peut rester bloqué)
    const r = await fetch(`${base}ortho/${l}_${c}.jpg`);
    if (!r.ok) return; // tuile manquante → reste noire
    const img = await createImageBitmap(await r.blob());
    g.drawImage(img, c * px, l * px, px, px); img.close();
  }));
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 16;
  const geo = maillageTerrain(n, W, D, h);
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, envMapIntensity: 0.3 }); // la photo a déjà ses ombres : peu de reflet du ciel
  const terrain = new THREE.Mesh(geo, mat);
  const groupe = new THREE.Group();
  groupe.add(terrain);
  // jupe autour (bord du monde)
  const jupe = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), new THREE.MeshStandardMaterial({ color: 0x55603f, roughness: 1 }));
  jupe.rotation.x = -Math.PI / 2; jupe.position.y = -2;
  groupe.add(jupe);

  // départ : un replat au bord du canyon, face au vide
  let best = null;
  for (let r = Math.floor(n * 0.2); r < n * 0.8; r += 12) for (let c = Math.floor(n * 0.2); c < n * 0.8; c += 12) {
    const i = r * n + c;
    if (Math.abs(h[i + 2] - h[i - 2]) > 2.5 || Math.abs(h[i + 2 * n] - h[i - 2 * n]) > 2.5) continue; // pas plat
    let bas = Infinity, br = r, bc = c;
    for (let dr = -40; dr <= 40; dr += 4) for (let dc = -40; dc <= 40; dc += 4) {
      const v = h[(r + dr) * n + c + dc];
      if (v < bas) { bas = v; br = r + dr; bc = c + dc; }
    }
    const score = h[i] - bas;
    if (!best || score > best.score) best = { score, r, c, br, bc };
  }
  const versX = (c) => (c / (n - 1)) * W - W / 2, versZ = (r) => (r / (n - 1)) * D - D / 2;
  const dx = versX(best.bc) - versX(best.c), dz = versZ(best.br) - versZ(best.r);
  return {
    titre: infos.titre, groupe, portes: [], obstacles: [], sol, loin: 9000,
    depart: { x: versX(best.c), z: versZ(best.r), cap: Math.atan2(-dx, -dz) },
    credit: 'Relief et photo © IGN — licence ouverte',
    ciel: { haut: 0x2b67b0, horizon: 0xd2e1ee, bas: 0x9aa88a, soleil: new THREE.Vector3(-0.45, 0.7, 0.55), soleilCouleur: 0xfff3dc, brume: 0.00011, sol: 0x5a6040, soleilForce: 2.0 },
  };
}

// ---------- vagues : carte de normales tuilable ----------
function carteVagues(N = 256) {
  const a = hasard(11), h = new Float32Array(N * N);
  const ondes = Array.from({ length: 28 }, () => {
    const kx = Math.round((a() * 2 - 1) * 14), ky = Math.round((a() * 2 - 1) * 14);
    return { kx, ky, ph: a() * 6.283, amp: 1 / (Math.hypot(kx, ky) || 1) ** 1.2 };
  });
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let s = 0;
    for (const o of ondes) s += o.amp * Math.sin((6.283 * (o.kx * x + o.ky * y)) / N + o.ph);
    h[y * N + x] = s;
  }
  const d = new Uint8Array(N * N * 4), k = 2.2;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = h[y * N + ((x + 1) % N)] - h[y * N + ((x - 1 + N) % N)];
    const dy = h[((y + 1) % N) * N + x] - h[((y - 1 + N) % N) * N + x];
    const v = new THREE.Vector3(-dx * k, -dy * k, 1).normalize(), i = (y * N + x) * 4;
    d[i] = (v.x * 0.5 + 0.5) * 255; d[i + 1] = (v.y * 0.5 + 0.5) * 255; d[i + 2] = (v.z * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  const t = new THREE.DataTexture(d, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
function creerEau(taille, couleur, repet) {
  const normale = carteVagues();
  normale.repeat.set(repet, repet);
  const mat = new THREE.MeshStandardMaterial({ color: couleur, roughness: 0.06, metalness: 0.0, normalMap: normale, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 1.2 });
  const eau = new THREE.Mesh(new THREE.PlaneGeometry(taille, taille), mat);
  eau.rotation.x = -Math.PI / 2;
  return { eau, anim: (dt) => { normale.offset.x += dt * 0.006; normale.offset.y += dt * 0.0035; } };
}

// ---------- monde 3 : fjord de glace (généré) ----------
function glace() {
  const groupe = new THREE.Group();
  const n = 384, L = 5000;
  const b = creerBruit(31), b2 = creerBruit(57);
  const centre = (z) => 260 * Math.sin(z / 650) + 120 * Math.sin(z / 230 + 1);
  const hauteurs = new Float32Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const x = (c / (n - 1)) * L - L / 2, z = (r / (n - 1)) * L - L / 2;
    const d = Math.abs(x - centre(z));
    const masque = lisse(170, 900, d + (fbm(b2, x / 300, z / 300, 3) - 0.5) * 260);
    let rid = 0, a = 0.55, f = 1 / 900;
    for (let o = 0; o < 6; o++) { const v = 1 - Math.abs(b(x * f + o * 17, z * f) * 2 - 1); rid += a * v * v; a *= 0.5; f *= 2.05; }
    const bord = lisse(L / 2, L / 2 - 700, Math.max(Math.abs(x), Math.abs(z))); // les montagnes plongent dans la mer au bord
    hauteurs[r * n + c] = -30 + masque * bord * (rid * 1050 + 20) + fbm(b2, x / 60, z / 60, 3) * 6;
  }
  const geo = maillageTerrain(n, L, L, hauteurs);
  // couleurs : neige sur le plat, roche sur les pentes, glace au bord de l'eau
  const nor = geo.attributes.normal, pos = geo.attributes.position, cols = new Float32Array(pos.count * 3);
  const neige = new THREE.Color(0xeef4fb), roche = new THREE.Color(0x3a4047), roche2 = new THREE.Color(0x596069), glaceC = new THREE.Color(0x9fc8de), c0 = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), pente = 1 - nor.getY(i), v = b2(pos.getX(i) / 25, pos.getZ(i) / 25);
    c0.copy(roche).lerp(roche2, v);
    const k = lisse(0.42, 0.28, pente + (v - 0.5) * 0.15) * lisse(-5, 25, y);
    c0.lerp(neige, k);
    if (y < 6) c0.lerp(glaceC, lisse(6, -2, y) * 0.7);
    cols[i * 3] = c0.r; cols[i * 3 + 1] = c0.g; cols[i * 3 + 2] = c0.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  groupe.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 })));
  const solTerrain = echantillonneur(n, L, L, hauteurs);

  const { eau, anim } = creerEau(40000, 0x06222c, 2400);
  groupe.add(eau);

  // banquise de départ (plate) + icebergs
  const xs = centre(0);
  const banquise = new THREE.Mesh(new THREE.CylinderGeometry(11, 12.5, 2.4, 9), new THREE.MeshStandardMaterial({ color: 0xdcecf7, roughness: 0.5 }));
  banquise.position.set(xs, -0.2, 0);
  groupe.add(banquise);
  const alea = hasard(99), icebergs = [];
  const matIce = new THREE.MeshStandardMaterial({ color: 0xd4ecfa, roughness: 0.3, emissive: 0x0b3346, emissiveIntensity: 0.35, flatShading: true });
  for (let k = 0; k < 70; k++) {
    const z = (alea() - 0.5) * 4200, x = centre(z) + (alea() - 0.5) * 380;
    if (Math.hypot(x - xs, z) < 45 || solTerrain(x, z) > -4) continue;
    const r = 4 + alea() ** 2 * 22, hh = r * (0.5 + alea() * 0.8);
    const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position, nb = creerBruit(k + 5);
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      const s = 0.75 + nb(v.x * 2 + 9, v.z * 2 + v.y * 3) * 0.5;
      p.setXYZ(i, v.x * s, Math.max(v.y, -0.4) * s, v.z * s);
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, matIce);
    m.scale.set(r, hh, r * (0.7 + alea() * 0.6)); m.rotation.y = alea() * 6.28; m.position.set(x, 0, z);
    groupe.add(m);
    icebergs.push({ x, z, r: r * 0.85, h: hh * 0.95 });
  }
  // neige qui tombe autour de la caméra
  const NS = 2500, ps = new Float32Array(NS * 3);
  for (let i = 0; i < NS * 3; i++) ps[i] = (alea() - 0.5) * 60;
  const gs = new THREE.BufferGeometry(); gs.setAttribute('position', new THREE.BufferAttribute(ps, 3));
  const flocons = new THREE.Points(gs, new THREE.PointsMaterial({ color: 0xffffff, size: 0.07, transparent: true, opacity: 0.85, depthWrite: false }));
  flocons.frustumCulled = false;
  groupe.add(flocons);

  const surBanquise = (x, z) => Math.hypot(x - xs, z) < 11;
  return {
    titre: 'Fjord de glace', groupe, portes: [], obstacles: [], loin: 9000,
    sol: (x, z) => (surBanquise(x, z) ? 1.0 : Math.max(0, solTerrain(x, z))),
    eau: (x, z) => !surBanquise(x, z) && solTerrain(x, z) < 0,
    collision: (p) => { for (const o of icebergs) if (p.y < o.h && Math.hypot(p.x - o.x, p.z - o.z) < o.r * (1 - p.y / o.h * 0.35)) return 'un iceberg'; return null; },
    depart: { x: xs, z: 0, cap: 0 },
    maj: (dt, t, cam) => {
      anim(dt);
      flocons.position.set(Math.round(cam.x / 60) * 60, Math.round(cam.y / 60) * 60, Math.round(cam.z / 60) * 60);
      for (let i = 0; i < NS; i++) {
        let y = ps[i * 3 + 1] - dt * 1.3; if (y < -30) y += 60; ps[i * 3 + 1] = y;
        ps[i * 3] += Math.sin(t * 0.7 + i) * dt * 0.3;
      }
      gs.attributes.position.needsUpdate = true;
    },
    ciel: { haut: 0x4f78a6, horizon: 0xf0d9c4, bas: 0x7d93a6, soleil: new THREE.Vector3(0.55, 0.1, -0.83), soleilCouleur: 0xffcf9a, brume: 0.00022, sol: 0x9fb4c4, soleilForce: 2.4, ambiance: 1.3 },
  };
}

// ---------- monde 4 : New York (OSM) ----------
function texFacade() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const e = document.createElement('canvas'); e.width = e.height = S;
  const g = c.getContext('2d'), ge = e.getContext('2d'), a = hasard(13);
  g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, S, S);
  const cx = S / 4, cy = S / 4; // 4 travées × 4 étages
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const x = i * cx + cx * 0.16, y = j * cy + cy * 0.2, w = cx * 0.68, h = cy * 0.6;
    const v = 30 + a() * 30;
    g.fillStyle = `rgb(${v},${v + 8},${v + 18})`; g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(255,255,255,.15)'; g.fillRect(x, y, w, h * 0.12);
    if (a() < 0.28) { const k = 0.6 + a() * 0.4; ge.fillStyle = `rgb(${255 * k},${200 * k},${130 * k})`; ge.fillRect(x, y, w, h); }
  }
  const t = (cv) => { const x = new THREE.CanvasTexture(cv); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 8; return x; };
  return { map: t(c), emissive: t(e) };
}
const dansPoly = (x, z, p) => {
  let dedans = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) dedans = !dedans;
  }
  return dedans;
};
async function newyork(progres) {
  const v = await (await fetch('./terrains/newyork/ville.json')).json();
  progres?.(`${v.batiments.length} bâtiments…`);
  const groupe = new THREE.Group(), W = v.largeur, D = v.profondeur;
  // sol : rues, trottoirs, parcs dessinés dans une grande texture
  const S = 4096, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d'), kx = S / W, kz = S / D;
  const X = (x) => (x + W / 2) * kx, Z = (z) => (z + D / 2) * kz;
  g.fillStyle = '#77756f'; g.fillRect(0, 0, S, S);
  const trace = (p) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, X(p[i]), Z(p[i + 1])); };
  g.fillStyle = '#3f5a33'; for (const pa of v.parcs) { trace(pa.p); g.fill(); }
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const r of [...v.rues].sort((a, b) => a.l - b.l)) { trace(r.p); g.strokeStyle = r.l <= 3 ? '#8a877f' : '#2a2b2e'; g.lineWidth = r.l * kx; g.stroke(); }
  g.setLineDash([3 * kx, 6 * kx]); g.lineWidth = 0.18 * kx;
  for (const r of v.rues) if (r.l >= 14) { trace(r.p); g.strokeStyle = r.l >= 20 ? '#d6b24a' : '#d8d8d8'; g.stroke(); }
  g.setLineDash([]);
  // grain du bitume
  const grain = g.getImageData(0, 0, S, S), al = hasard(3);
  for (let i = 0; i < grain.data.length; i += 4) { const k = (al() - 0.5) * 14; grain.data[i] += k; grain.data[i + 1] += k; grain.data[i + 2] += k; }
  g.putImageData(grain, 0, 0);
  const tsol = new THREE.CanvasTexture(cv); tsol.colorSpace = THREE.SRGBColorSpace; tsol.anisotropy = 16;
  const sol = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: tsol, roughness: 0.92 }));
  sol.rotation.x = -Math.PI / 2;
  const autour = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000), new THREE.MeshStandardMaterial({ color: 0x55534f, roughness: 1 }));
  autour.rotation.x = -Math.PI / 2; autour.position.y = -0.05;
  groupe.add(sol, autour);

  // bâtiments : murs (fenêtres) + toits, en deux grandes géométries
  const PAL = [0xc9bca6, 0xa89a88, 0x9c6a52, 0x8e5a46, 0xd4d0c6, 0x8f949a, 0xb7aa96, 0x6e6a64].map((c) => new THREE.Color(c));
  const VERRE = [0x6f8aa3, 0x5b7590, 0x8aa0b0].map((c) => new THREE.Color(c));
  const mp = [], muv = [], mc = [], tp = [], tc = [];
  const a = hasard(5), col = new THREE.Color(), grille = new Map(), C = 20, polys = [];
  const cle = (i, j) => i * 10000 + j;
  for (const bt of v.batiments) {
    const pts = [];
    for (let i = 0; i < bt.p.length; i += 2) pts.push(new THREE.Vector2(bt.p[i], bt.p[i + 1]));
    if (pts.length < 3) continue;
    let aire = 0;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; aire += p.x * q.y - q.x * p.y; }
    if (Math.abs(aire) < 4) continue;
    if (aire > 0) pts.reverse(); // murs tournés vers l'extérieur
    const h = Math.max(4, bt.h), b0 = Math.min(bt.b, h - 1);
    col.copy(h > 110 ? VERRE[Math.floor(a() * 3)] : PAL[Math.floor(a() * PAL.length)]).offsetHSL(0, 0, (a() - 0.5) * 0.08);
    let d = 0;
    for (let i = 0; i < pts.length; i++) {
      const A = pts[i], B = pts[(i + 1) % pts.length], L = A.distanceTo(B);
      const u0 = d / 12, u1 = (d + L) / 12, v0 = b0 / 13.6, v1 = h / 13.6;
      mp.push(A.x, b0, A.y, B.x, b0, B.y, B.x, h, B.y, A.x, b0, A.y, B.x, h, B.y, A.x, h, A.y);
      muv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
      for (let k = 0; k < 6; k++) mc.push(col.r, col.g, col.b);
      d += L;
    }
    const tris = THREE.ShapeUtils.triangulateShape(pts, []);
    const ct = col.clone().multiplyScalar(0.55);
    for (const [i, j, k] of tris) {
      const P = pts[i], Q = pts[j], R = pts[k];
      const ny = (Q.y - P.y) * (R.x - P.x) - (Q.x - P.x) * (R.y - P.y);
      const ordre = ny >= 0 ? [P, Q, R] : [P, R, Q];
      for (const o of ordre) { tp.push(o.x, h, o.y); tc.push(ct.r, ct.g, ct.b); }
    }
    // grille de collision
    const plat = bt.p, id = polys.length;
    polys.push({ p: plat, h, b: b0 });
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < plat.length; i += 2) { x0 = Math.min(x0, plat[i]); x1 = Math.max(x1, plat[i]); z0 = Math.min(z0, plat[i + 1]); z1 = Math.max(z1, plat[i + 1]); }
    for (let i = Math.floor(x0 / C); i <= Math.floor(x1 / C); i++) for (let j = Math.floor(z0 / C); j <= Math.floor(z1 / C); j++) {
      const k = cle(i, j); if (!grille.has(k)) grille.set(k, []); grille.get(k).push(id);
    }
  }
  const fac = texFacade();
  const gm = new THREE.BufferGeometry();
  gm.setAttribute('position', new THREE.Float32BufferAttribute(mp, 3));
  gm.setAttribute('uv', new THREE.Float32BufferAttribute(muv, 2));
  gm.setAttribute('color', new THREE.Float32BufferAttribute(mc, 3));
  gm.computeVertexNormals();
  const murs = new THREE.Mesh(gm, new THREE.MeshStandardMaterial({ map: fac.map, emissiveMap: fac.emissive, emissive: 0xffffff, emissiveIntensity: 0.9, vertexColors: true, roughness: 0.55, metalness: 0.15 }));
  const gt = new THREE.BufferGeometry();
  gt.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3));
  gt.setAttribute('color', new THREE.Float32BufferAttribute(tc, 3));
  gt.computeVertexNormals();
  const toits = new THREE.Mesh(gt, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
  groupe.add(murs, toits);

  // arbres dans les parcs
  const obstacles = [];
  const tronc = [], cimes = [];
  for (const pa of v.parcs) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < pa.p.length; i += 2) { x0 = Math.min(x0, pa.p[i]); x1 = Math.max(x1, pa.p[i]); z0 = Math.min(z0, pa.p[i + 1]); z1 = Math.max(z1, pa.p[i + 1]); }
    const nb = Math.min(120, ((x1 - x0) * (z1 - z0)) / 90);
    for (let k = 0; k < nb; k++) {
      const x = x0 + a() * (x1 - x0), z = z0 + a() * (z1 - z0);
      if (!dansPoly(x, z, pa.p)) continue;
      const h = 9 + a() * 8; tronc.push([x, z, h]); obstacles.push({ type: 'arbre', x, z, h, r: 2.6 });
    }
  }
  if (tronc.length) {
    const it = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.3, 1, 6), new THREE.MeshStandardMaterial({ color: 0x3a2c22 }), tronc.length);
    const ic = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), tronc.length);
    const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), cc = new THREE.Color();
    tronc.forEach(([x, z, h], i) => {
      mx.compose(new THREE.Vector3(x, h * 0.3, z), q, new THREE.Vector3(1, h * 0.6, 1)); it.setMatrixAt(i, mx);
      mx.compose(new THREE.Vector3(x, h * 0.68, z), q, new THREE.Vector3(3.2, h * 0.3, 3.2)); ic.setMatrixAt(i, mx);
      ic.setColorAt(i, cc.setHSL(0.25 + a() * 0.06, 0.4, 0.2 + a() * 0.08));
    });
    groupe.add(it, ic);
  }

  const touche = (x, z, y) => {
    const l = grille.get(cle(Math.floor(x / C), Math.floor(z / C)));
    if (l) for (const id of l) { const o = polys[id]; if (y < o.h && y > o.b - 0.1 && dansPoly(x, z, o.p)) return true; }
    return false;
  };
  // départ : Times Square (ou la rue libre la plus proche), face au nord
  const kx2 = 111320 * Math.cos(40.7535 * Math.PI / 180);
  let dep = { x: (-73.9855 + 73.9845) * kx2, z: -(40.7577 - 40.7535) * 110574 };
  const libre = (x, z) => { for (let dx = -6; dx <= 6; dx += 3) for (let dz = -6; dz <= 6; dz += 3) if (touche(x + dx, z + dz, 1)) return false; return true; };
  if (!libre(dep.x, dep.z)) {
    let meilleur = null;
    for (let r = 3; r < 200 && !meilleur; r += 3) for (let k = 0; k < 24; k++) {
      const x = dep.x + Math.cos(k / 24 * 6.283) * r, z = dep.z + Math.sin(k / 24 * 6.283) * r;
      if (libre(x, z)) { meilleur = { x, z }; break; }
    }
    if (meilleur) dep = meilleur;
  }
  return {
    titre: v.titre, groupe, portes: [], obstacles, sol: () => 0, loin: 6000,
    collision: (p) => (touche(p.x, p.z, p.y) ? 'un immeuble' : null),
    depart: { x: dep.x, z: dep.z, cap: -0.506 }, // face à la 7e Avenue : les avenues de Manhattan sont tournées de ~29° vers l'est
    credit: /OpenStreetMap/.test(v.source) ? '© contributeurs OpenStreetMap' : 'Bâtiments et rues © NYC OpenData',
    ciel: { haut: 0x355584, horizon: 0xf3b98c, bas: 0x6a5a50, soleil: new THREE.Vector3(-0.85, 0.16, 0.5), soleilCouleur: 0xffc89a, brume: 0.00055, sol: 0x5a504a, soleilForce: 2.6, ambiance: 1.0 },
  };
}

// ---------- Verdon LiDAR : relief LiDAR HD (1,27 m) + vrais arbres, posé dans un décor RGE ALTI de 10 km ----------
// Repère : origine = centre du LiDAR, y = altitude − min du LiDAR. Les deux grilles IGN ont le même centre (champ l93).
// Raccord : le décor a un trou carré exactement sous le LiDAR ; ses lignes tombent toutes les 11 lignes LiDAR,
// et le LiDAR se fond dans la surface du décor sur une bande de 40 m → bords identiques, plus une petite jupe dessous.
async function photoIGN(base, infos) {
  const T = infos.tuiles, px = infos.ortho / T;
  const cv = document.createElement('canvas'); cv.width = cv.height = infos.ortho;
  const g = cv.getContext('2d');
  g.filter = 'sepia(0.18) saturate(1.2) brightness(1.08) contrast(1.05)'; // la photo IGN tire sur le bleu-gris → un peu plus chaude
  await Promise.all([...Array(T * T).keys()].map(async (k) => {
    const l = Math.floor(k / T), c = k % T;
    const r = await fetch(`${base}ortho/${l}_${c}.jpg`);
    if (!r.ok) return;
    const img = await createImageBitmap(await r.blob());
    g.drawImage(img, c * px, l * px, px, px); img.close();
  }));
  return cv;
}
function texPhoto(cv) {
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 16;
  return tex;
}

// ---------- roche des falaises ----------
// La photo aérienne est prise du dessus : sur une paroi, une poignée de pixels s'étire sur toute la hauteur (traits verticaux),
// et la paroi à l'ombre ne reçoit que le bleu du ciel (bleu marine). Sur les pentes fortes (> ~50°) on peint à la place un
// calcaire calculé en coordonnées du monde (bruit 3D : ni projection ni étirement) : taches gris ↔ crème, ocre, bancs
// horizontaux qui ondulent, grain ; un peu de la photo floutée pour la couleur du lieu ; léger relief (bancs en saillie) ;
// lumière renvoyée par le canyon dans l'ombre. Un détail plus fin que ~3 pixels est remplacé par sa moyenne → pas de scintillement.
const ROCHE = {
  rocheOn: { value: 1 }, // 0 = photo seule (comparer avant / après)
  // calcaire, albédo ≈ 0,25–0,4 (plus clair : la paroi au soleil devient blanche comme de la neige) ; ocre = oxydes, sombre = patine
  rocheClair: { value: new THREE.Color('#aaa497') }, rocheGris: { value: new THREE.Color('#898884') },
  rocheOcre: { value: new THREE.Color('#a27c55') }, rocheSombre: { value: new THREE.Color('#615f5b') },
  rocheRenvoi: { value: new THREE.Vector3(0.35, 0.28, 0.18) }, // ambiance en plus sur la roche (chaude : l'autre paroi au soleil)
  rocheBosse: { value: 1 }, // force du relief
};
const ROCHE_PARS = /* glsl */ `
uniform float rocheOn, rocheBosse;
uniform vec3 rocheClair, rocheGris, rocheOcre, rocheSombre, rocheRenvoi;
varying vec3 vPosMonde, vNormMonde;
float rHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float rBruit(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(rHash(i), rHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(rHash(i + vec3(0.0, 1.0, 0.0)), rHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(rHash(i + vec3(0.0, 0.0, 1.0)), rHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(rHash(i + vec3(0.0, 1.0, 1.0)), rHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
// px = taille d'un pixel dans l'unité de p : une octave plus fine que ~3 pixels vaut sa moyenne (0,5)
float rFbm(vec3 p, float px, int oct) {
  float s = 0.0, a = 0.5, t = 0.0;
  for (int o = 0; o < 4; o++) {
    if (o >= oct) break;
    float f = smoothstep(0.2, 0.45, px), n = 0.5;
    if (f < 1.0) n = mix(rBruit(p), 0.5, f); // trop fine pour l'écran : pas calculée
    s += a * n;
    t += a;
    p = p * 2.03 + vec3(17.3, 5.1, 11.7); px *= 2.03; a *= 0.5;
  }
  return s / t;
}
float rBruit1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(rHash(vec3(i, 0.3, 0.7)), rHash(vec3(i + 1.0, 0.3, 0.7)), f); }
// bancs de calcaire, épaisseur irrégulière (T × 0,65 à 2) : x = teinte du banc, y = retrait (0–1), z = joint sombre entre deux bancs.
// Bord adouci sur ~3 pixels ; bancs trop fins pour l'écran → moyenne (0,5). Le joint (0,4 m) s'élargit au loin mais pâlit
// d'autant (même moyenne → pas de scintillement) et s'efface par endroits le long du banc.
vec3 rBanc(vec3 P, float y, float T, float px, float graine) {
  float u = y / T + 0.6 * rBruit1(y / (1.7 * T) + graine * 13.1), k = floor(u), e = u - k;
  float m = smoothstep(1.0 - clamp(3.0 * px / T, 0.04, 0.5), 1.0, e);
  // teinte du banc qui varie aussi le long du banc (~9 m) : pas de bandes toutes pareilles d'un bout à l'autre
  vec2 a = vec2(mix(rHash(vec3(k, graine, 1.7)), rBruit(vec3(P.x / 9.0, k * 3.1 + graine, P.z / 9.0)), 0.6), rHash(vec3(k, graine, 9.2)));
  vec2 b = vec2(mix(rHash(vec3(k + 1.0, graine, 1.7)), rBruit(vec3(P.x / 9.0, (k + 1.0) * 3.1 + graine, P.z / 9.0)), 0.6), rHash(vec3(k + 1.0, graine, 9.2)));
  float loin = smoothstep(0.2, 0.45, px / T);
  float w = max(0.2, 1.5 * px), d = min(e, 1.0 - e) * T, kb = e < 0.5 ? k : k + 1.0; // kb = la limite la plus proche
  float joint = (1.0 - smoothstep(0.0, w, d)) * (0.2 / w) * smoothstep(0.3, 0.7, rBruit(vec3(P.x / 12.0, kb * 3.7 + graine, P.z / 12.0)));
  return vec3(mix(mix(a, b, m), vec2(0.5), loin), joint * (1.0 - loin));
}`;
const ROCHE_COULEUR = /* glsl */ `
float kRoche = 0.0, hRoche = 0.0;
#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D(map, vMapUv);
  vec3 rocheFlou = texture2D(map, vMapUv, 4.0).rgb; // photo floutée : la couleur du lieu, sans les traits
  float rochePx = length(fwidth(vPosMonde)); // taille d'un pixel, en mètres (dérivées : hors du « if »)
  kRoche = rocheOn * smoothstep(0.3, 0.6, 1.0 - normalize(vNormMonde).y); // 0 sous ~45°, 1 au-dessus de ~65°
  if (kRoche > 0.0) { // le calcul ne coûte que sur les pentes fortes
    vec3 P = vPosMonde;
    float px = rochePx;
    float taches = rFbm(P / 35.0, px / 35.0, 3);
    float patine = rFbm(P * vec3(1.0, 0.65, 1.0) / 14.0 + 11.0, px / 14.0, 3); // un peu allongée vers le bas
    float ocre = rFbm(P / 90.0 + 7.3, px / 90.0, 2);
    float y = P.y + (rFbm(P / 80.0 + 3.1, px / 80.0, 2) - 0.5) * 18.0; // les bancs ondulent
    vec3 b1 = rBanc(P, y, 4.5, px, 3.0), b2 = rBanc(P, y + 0.7, 1.3, px, 8.0); // gros bancs, petits lits
    float grain = rFbm(P / 1.8, px / 1.8, 3);
    vec3 c = mix(rocheGris, rocheClair, smoothstep(0.4, 0.6, taches));
    c = mix(c, rocheOcre, smoothstep(0.52, 0.66, ocre) * 0.85);
    c = mix(c, rocheSombre, smoothstep(0.47, 0.66, patine) * 0.65);
    c *= (0.75 + 0.4 * b1.x + 0.12 * b2.x + 0.4 * (grain - 0.5)) * (1.0 - 0.5 * b1.z - 0.25 * b2.z);
    c = mix(c, rocheFlou, 0.15);
    hRoche = 0.15 * b1.y + 0.05 * b2.y + 0.3 * grain; // relief en mètres : bancs à peine en retrait, grain
    sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, c, kRoche);
  }
  diffuseColor *= sampledDiffuseColor;
#endif`;
const ROCHE_BOSSE = /* glsl */ `
{ // relief par dérivées à l'écran (Mikkelsen 2010)
  vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
  float lx = max(length(dpx), 1e-6), ly = max(length(dpy), 1e-6);
  vec2 dH = vec2(dFdx(hRoche) / lx, dFdy(hRoche) / ly) * (kRoche * rocheBosse);
  vec3 sx = dpx / lx, sy = dpy / ly, r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1) * faceDirection;
  normal = normalize(abs(det) * normal - sign(det) * (dH.x * r1 + dH.y * r2));
}`;
function rocheCompile(sh) {
  Object.assign(sh.uniforms, ROCHE); // mêmes objets pour tous les matériaux : un seul réglage
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vPosMonde, vNormMonde;')
    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n\tvPosMonde = (modelMatrix * vec4(transformed, 1.0)).xyz;\n\tvNormMonde = mat3(modelMatrix) * objectNormal;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\n' + ROCHE_PARS)
    .replace('#include <map_fragment>', ROCHE_COULEUR)
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + ROCHE_BOSSE)
    .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n\treflectedLight.indirectDiffuse *= 1.0 + kRoche * rocheRenvoi;');
}
// même fonction pour tous → même programme GPU (clé de cache = texte de onBeforeCompile)
const roche = (mat) => { mat.onBeforeCompile = rocheCompile; return mat; };
// hauteur prise sur les triangles du maillage (même diagonale que PlaneGeometry) → le drone touche ce qu'on voit
function solTriangles(n, W, D, h) {
  return (x, z) => {
    const gx = Math.min(n - 1.000001, Math.max(0, ((x + W / 2) / W) * (n - 1)));
    const gz = Math.min(n - 1.000001, Math.max(0, ((z + D / 2) / D) * (n - 1)));
    const ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz, i = iz * n + ix;
    return fx + fz <= 1 ? h[i] + (h[i + 1] - h[i]) * fx + (h[i + n] - h[i]) * fz
      : h[i + n + 1] + (h[i + n] - h[i + n + 1]) * (1 - fx) + (h[i + 1] - h[i + n + 1]) * (1 - fz);
  };
}
async function verdonLidar(progres) {
  const bL = './terrains/verdon-lidar/', bD = './terrains/verdon-alentours/';
  progres?.('relief LiDAR HD…');
  const lire = async (u, T) => new T(await (await fetch(u)).arrayBuffer());
  const [iL, iD] = await Promise.all([bL, bD].map(async (b) => (await fetch(b + 'infos.json')).json()));
  const [brutL, brutD, arbres] = await Promise.all([lire(bL + 'hauteurs.bin', Uint16Array), lire(bD + 'hauteurs.bin', Uint16Array), lire(bL + 'arbres.bin', Float32Array)]);
  const nL = iL.n, WL = iL.largeur, demi = WL / 2, pasL = WL / (nL - 1), nD = iD.n, WD = iD.largeur;
  const PAS = 11, IN = (nL - 1) / PAS; // une ligne du décor toutes les 11 lignes LiDAR (1023 = 11 × 93)
  if (!Number.isInteger(IN)) throw new Error('grille LiDAR inattendue');
  const hL = new Float32Array(nL * nL);
  for (let i = 0; i < hL.length; i++) hL[i] = brutL[i] / 10;
  const hD = new Float32Array(nD * nD), ecart = iD.min - iL.min;
  for (let i = 0; i < hD.length; i++) hD[i] = brutD[i] / 10 + ecart;
  // décalage du centre du décor (0 quand les deux ont été pris au même centre Lambert 93)
  const ox = (iD.l93?.[0] ?? 0) - (iL.l93?.[0] ?? 0), oz = -((iD.l93?.[1] ?? 0) - (iL.l93?.[1] ?? 0));
  const sD = echantillonneur(nD, WD, WD, hD);
  // bord du décor : fondu sur 600 m vers le niveau moyen de son anneau extérieur, puis une plaine jusqu'à l'horizon
  const FONDU = 600, bord = WD / 2 - Math.max(Math.abs(ox), Math.abs(oz));
  let somme = 0, nb = 0;
  for (let r = 0; r < nD; r++) for (let c = 0; c < nD; c++) {
    if (Math.max(Math.abs(c / (nD - 1) - 0.5), Math.abs(r / (nD - 1) - 0.5)) * WD > WD / 2 - FONDU) { somme += hD[r * nD + c]; nb++; }
  }
  const niveau = somme / nb;
  const hDecor = (x, z) => {
    const e = bord - Math.max(Math.abs(x), Math.abs(z));
    if (e <= 0) return niveau;
    const h = sD(x - ox, z - oz);
    return e >= FONDU ? h : h + (niveau - h) * lisse(FONDU, 0, e);
  };

  // lignes de la grille du décor (mêmes en x et en z) : 14 m autour du LiDAR, s'élargissent jusqu'à ~22 m au bord
  progres?.('décor 10 km…');
  const L = Array.from({ length: IN + 1 }, (_, j) => -demi + (j * WL) / IN);
  const NS = 240, A = Math.min(1, ((WL / IN) * NS) / (bord - demi)), ext = [];
  for (let k = 1; k <= NS; k++) { const s = k / NS; ext.push(demi + (bord - demi) * (A * s + (1 - A) * s * s)); }
  const LX = Float64Array.from([...ext.map((v) => -v).reverse(), ...L, ...ext]);
  const M = LX.length, i0 = NS, i1 = NS + IN; // lignes du carré LiDAR dans la grille du décor
  const H = new Float32Array(M * M);
  for (let i = 0; i < M; i++) for (let j = 0; j < M; j++) H[i * M + j] = hDecor(LX[j], LX[i]);

  // LiDAR : fondu sur 40 m vers la surface du décor (grille de 14 m) → au bord, exactement les arêtes du décor
  const G = (j, k) => H[(i0 + k) * M + i0 + j];
  const cible = (r, c) => {
    const gx = c / PAS, gz = r / PAS;
    const j = Math.min(IN - 1, Math.floor(gx)), k = Math.min(IN - 1, Math.floor(gz)), fx = gx - j, fz = gz - k;
    const a = G(j, k) + (G(j + 1, k) - G(j, k)) * fx, b = G(j, k + 1) + (G(j + 1, k + 1) - G(j, k + 1)) * fx;
    return a + (b - a) * fz;
  };
  const BANDE = 40;
  for (let r = 0; r < nL; r++) for (let c = 0; c < nL; c++) {
    const e = Math.min(r, c, nL - 1 - r, nL - 1 - c) * pasL; // distance au bord du LiDAR
    if (e >= BANDE) continue;
    const i = r * nL + c, t = cible(r, c);
    hL[i] = e <= 0 ? t : hL[i] + (t - hL[i]) * lisse(BANDE, 0, e);
  }
  const solL = solTriangles(nL, WL, WL, hL);
  const ligne = (v) => { let a = 0, b = M - 1; while (b - a > 1) { const m = (a + b) >> 1; if (LX[m] <= v) a = m; else b = m; } return a; };
  const solDecor = (x, z) => {
    const j = ligne(x), i = ligne(z), fx = (x - LX[j]) / (LX[j + 1] - LX[j]), fz = (z - LX[i]) / (LX[i + 1] - LX[i]);
    const k = i * M + j, a = H[k], d = H[k + 1], b = H[k + M], c = H[k + M + 1];
    return fx + fz <= 1 ? a + (d - a) * fx + (b - a) * fz : c + (b - c) * (1 - fx) + (d - c) * (1 - fz);
  };
  const yJupe = niveau - 0.3;
  const sol = (x, z) => (Math.abs(x) <= demi && Math.abs(z) <= demi ? solL(x, z)
    : Math.abs(x) >= bord || Math.abs(z) >= bord ? yJupe : solDecor(x, z));
  // normale commune aux deux maillages sur leur bord (sinon une ligne d'ombre trahit le raccord)
  const normale = (x, z) => {
    const s = 7, hx = (hDecor(x + s, z) - hDecor(x - s, z)) / (2 * s), hz = (hDecor(x, z + s) - hDecor(x, z - s)) / (2 * s);
    const l = Math.hypot(hx, 1, hz); return [-hx / l, 1 / l, -hz / l];
  };

  progres?.('photos aériennes…');
  const [cvL, cvD] = await Promise.all([photoIGN(bL, iL), photoIGN(bD, iD)]);
  progres?.('maillage…');
  const groupe = new THREE.Group();
  // 1) terrain LiDAR
  const matL = roche(new THREE.MeshStandardMaterial({ map: texPhoto(cvL), roughness: 1, envMapIntensity: 0.1 })); // ciel bleu : surtout via la lumière d'ambiance
  const geoL = maillageTerrain(nL, WL, WL, hL);
  const posL = geoL.attributes.position, nrmL = geoL.attributes.normal, uvL = geoL.attributes.uv;
  const tour = []; // sommets du bord, dans l'ordre du tour
  for (let c = 0; c < nL - 1; c++) tour.push(c);
  for (let r = 0; r < nL - 1; r++) tour.push(r * nL + nL - 1);
  for (let c = nL - 1; c > 0; c--) tour.push((nL - 1) * nL + c);
  for (let r = nL - 1; r > 0; r--) tour.push(r * nL);
  for (const k of tour) nrmL.setXYZ(k, ...normale(posL.getX(k), posL.getZ(k)));
  groupe.add(new THREE.Mesh(geoL, matL));
  // jupe de 15 m sous le bord du LiDAR : cache les fissures d'un pixel entre les deux maillages
  const nt = tour.length, pj = new Float32Array(nt * 6), nj = new Float32Array(nt * 6), uj = new Float32Array(nt * 4), ij = [];
  tour.forEach((k, q) => {
    for (const [o, dy] of [[0, 0], [1, -15]]) {
      const v = q * 2 + o;
      pj.set([posL.getX(k), posL.getY(k) + dy, posL.getZ(k)], v * 3);
      nj.set([nrmL.getX(k), nrmL.getY(k), nrmL.getZ(k)], v * 3);
      uj.set([uvL.getX(k), uvL.getY(k)], v * 2);
    }
    const a = q * 2, b = ((q + 1) % nt) * 2;
    ij.push(a, a + 1, b, b, a + 1, b + 1);
  });
  const geoJ = new THREE.BufferGeometry();
  geoJ.setAttribute('position', new THREE.BufferAttribute(pj, 3));
  geoJ.setAttribute('normal', new THREE.BufferAttribute(nj, 3));
  geoJ.setAttribute('uv', new THREE.BufferAttribute(uj, 2));
  geoJ.setIndex(ij);
  groupe.add(new THREE.Mesh(geoJ, roche(new THREE.MeshStandardMaterial({ map: matL.map, roughness: 1, envMapIntensity: 0.1, side: THREE.DoubleSide }))));
  // 2) décor 10 km, troué sous le LiDAR
  const pos = new Float32Array(M * M * 3), uv = new Float32Array(M * M * 2);
  for (let i = 0; i < M; i++) for (let j = 0; j < M; j++) {
    const k = i * M + j;
    pos[k * 3] = LX[j]; pos[k * 3 + 1] = H[k]; pos[k * 3 + 2] = LX[i];
    uv[k * 2] = (LX[j] - ox + WD / 2) / WD; uv[k * 2 + 1] = 1 - (LX[i] - oz + WD / 2) / WD;
  }
  const idx = new Uint32Array(((M - 1) ** 2 - IN * IN) * 6);
  let q = 0;
  for (let i = 0; i < M - 1; i++) for (let j = 0; j < M - 1; j++) {
    if (i >= i0 && i < i1 && j >= i0 && j < i1) continue; // trou carré du LiDAR
    const a = i * M + j, b = a + M, c = b + 1, d = a + 1;
    idx[q++] = a; idx[q++] = b; idx[q++] = d; idx[q++] = b; idx[q++] = c; idx[q++] = d;
  }
  const geoD = new THREE.BufferGeometry();
  geoD.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geoD.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geoD.setIndex(new THREE.BufferAttribute(idx, 1));
  geoD.computeVertexNormals();
  const nrmD = geoD.attributes.normal;
  for (let t = 0; t <= IN; t++) for (const [i, j] of [[i0, i0 + t], [i1, i0 + t], [i0 + t, i0], [i0 + t, i1]]) nrmD.setXYZ(i * M + j, ...normale(LX[j], LX[i]));
  groupe.add(new THREE.Mesh(geoD, roche(new THREE.MeshStandardMaterial({ map: texPhoto(cvD), roughness: 1, envMapIntensity: 0.1 }))));
  // 3) plaine autour du décor jusqu'à l'horizon (anneau : elle ne coupe jamais le canyon), couleur moyenne du bord de la photo
  const cp = document.createElement('canvas'); cp.width = cp.height = 64;
  const gp = cp.getContext('2d', { willReadFrequently: true }); gp.drawImage(cvD, 0, 0, 64, 64);
  const px = gp.getImageData(0, 0, 64, 64).data; let cr = 0, cg = 0, cb = 0, cn = 0;
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (Math.min(x, y, 63 - x, 63 - y) < 4) { const k = (y * 64 + x) * 4; cr += px[k]; cg += px[k + 1]; cb += px[k + 2]; cn++; }
  const R1 = bord, R2 = 30000;
  const geoA = new THREE.BufferGeometry();
  geoA.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-R2, 0, -R2, R2, 0, -R2, R2, 0, R2, -R2, 0, R2, -R1, 0, -R1, R1, 0, -R1, R1, 0, R1, -R1, 0, R1].map((v, i) => (i % 3 === 1 ? yJupe : v))), 3));
  geoA.setIndex([0, 4, 1, 4, 5, 1, 5, 6, 1, 6, 2, 1, 7, 3, 6, 3, 2, 6, 0, 3, 4, 3, 7, 4]);
  geoA.computeVertexNormals();
  groupe.add(new THREE.Mesh(geoA, new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(cr / cn / 255, cg / cn / 255, cb / cn / 255, THREE.SRGBColorSpace), roughness: 1 })));

  // 4) les vrais arbres du LiDAR (sommets du MNH) : feuillus ronds et pins coniques, couleur prise sur la photo
  progres?.(`${(arbres.length / 4).toLocaleString('fr-FR')} arbres…`);
  const NA = arbres.length / 4, al = hasard(4242);
  const cc = document.createElement('canvas'); cc.width = cc.height = 1024;
  const gc = cc.getContext('2d', { willReadFrequently: true }); gc.drawImage(cvL, 0, 0, 1024, 1024);
  const photo = gc.getImageData(0, 0, 1024, 1024).data;
  const couleurPhoto = (x, z) => { // moyenne ~4 m autour du sommet
    const X0 = Math.floor(((x + demi) / WL) * 1024), Z0 = Math.floor(((z + demi) / WL) * 1024);
    let r = 0, g = 0, b = 0, n = 0;
    for (let Z = Z0 - 1; Z <= Z0 + 1; Z++) for (let X = X0 - 1; X <= X0 + 1; X++) {
      if (X < 0 || Z < 0 || X > 1023 || Z > 1023) continue;
      const k = (Z * 1024 + X) * 4; r += photo[k]; g += photo[k + 1]; b += photo[k + 2]; n++;
    }
    return [r / n / 255, g / n / 255, b / n / 255];
  };
  const A9 = new Float32Array(NA * 9); // x, z, y0 (pied), h, rx (rayon couronne), ry (demi-hauteur), cy (centre), tr (tronc), pin
  let nF = 0, nP = 0;
  for (let t = 0; t < NA; t++) {
    const x = arbres[t * 4], z = arbres[t * 4 + 1], h = arbres[t * 4 + 2], r = arbres[t * 4 + 3];
    const pin = al() < 0.25 + 0.4 * Math.min(1, Math.max(0, (h - 6) / 14)) ? 1 : 0;
    const ry = pin ? 0.4 * h : Math.min(0.5 * h, Math.min(1.6 * r, Math.max(0.6 * r, 0.36 * h)));
    A9.set([x, z, solL(x, z), h, r * 1.1, ry, pin ? 0.6 * h : h - ry, Math.min(0.45, 0.1 + 0.025 * h), pin], t * 9);
    if (pin) nP++; else nF++;
  }
  const geoT = new THREE.CylinderGeometry(0.7, 1, 1, 6, 1, true); geoT.translate(0, 0.5, 0);
  const geoF = new THREE.SphereGeometry(1, 9, 6); // couronne bosselée, plus sombre dessous
  { const p = geoF.attributes.position, b = creerBruit(11), col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.8 + 0.4 * b(x * 1.9 + 7, z * 1.9 + y * 1.4 + 7);
      p.setXYZ(i, x * k, y * k, z * k);
      const g = 0.5 + 0.25 * (y + 1); col.set([g, g, g], i * 3);
    }
    geoF.setAttribute('color', new THREE.BufferAttribute(col, 3)); }
  const geoP = new THREE.ConeGeometry(1, 1, 8);
  { const p = geoP.attributes.position, col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const g = 0.55 + 0.45 * (p.getY(i) + 0.5); col.set([g, g, g], i * 3); }
    geoP.setAttribute('color', new THREE.BufferAttribute(col, 3)); }
  const feuille = () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, vertexColors: true, envMapIntensity: 0.15 });
  const iT = new THREE.InstancedMesh(geoT, new THREE.MeshStandardMaterial({ color: 0x4a3b2d, roughness: 1 }), NA);
  const iF = new THREE.InstancedMesh(geoF, feuille(), Math.max(1, nF)), iP = new THREE.InstancedMesh(geoP, feuille(), Math.max(1, nP));
  iF.count = nF; iP.count = nP;
  const mx = new THREE.Matrix4(), qa = new THREE.Quaternion(), va = new THREE.Vector3(), sa = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  let kf = 0, kp = 0;
  for (let t = 0; t < NA; t++) {
    const o = t * 9, x = A9[o], z = A9[o + 1], y0 = A9[o + 2], h = A9[o + 3], rx = A9[o + 4], ry = A9[o + 5], cy = A9[o + 6], tr = A9[o + 7], pin = A9[o + 8];
    mx.compose(va.set(x, y0 - 1, z), qa.identity(), sa.set(tr, (pin ? 0.3 * h : cy) + 1, tr)); iT.setMatrixAt(t, mx);
    qa.setFromAxisAngle(Y, al() * Math.PI * 2);
    const [r, g, b] = couleurPhoto(x, z), s = r + g + b;
    if (g > r * 1.03 && g > b * 1.08 && s > 0.25 && s < 1.4) col.setRGB(r, g, b, THREE.SRGBColorSpace).multiplyScalar(1 + al() * 0.3); // la photo montre bien du vert
    else col.setHSL(pin ? 0.29 + al() * 0.06 : 0.21 + al() * 0.06, 0.3 + al() * 0.15, Math.min(0.28, Math.max(0.1, (s / 3) * 0.6)) + al() * 0.05, THREE.SRGBColorSpace); // ombre, roche : vert, clarté de la photo
    if (pin) { mx.compose(va.set(x, y0 + cy, z), qa, sa.set(rx, 2 * ry, rx)); iP.setMatrixAt(kp, mx); iP.setColorAt(kp++, col); }
    else { mx.compose(va.set(x, y0 + cy, z), qa, sa.set(rx, ry, rx * (0.85 + al() * 0.3))); iF.setMatrixAt(kf, mx); iF.setColorAt(kf++, col); }
  }
  groupe.add(iT, iF, iP);
  // grille de collision des arbres : cases de 8 m, chaque arbre rangé dans les cases que touche sa couronne
  const CEL = 8, NC = Math.ceil(WL / CEL) + 1;
  const cel = (v) => Math.min(NC - 1, Math.max(0, Math.floor((v + demi) / CEL)));
  const debut = new Uint32Array(NC * NC + 1);
  const cases = (t, f) => {
    const x = A9[t * 9], z = A9[t * 9 + 1], R = A9[t * 9 + 4] + 0.5;
    for (let j = cel(z - R); j <= cel(z + R); j++) for (let i = cel(x - R); i <= cel(x + R); i++) f(j * NC + i);
  };
  for (let t = 0; t < NA; t++) cases(t, (k) => debut[k + 1]++);
  for (let k = 0; k < NC * NC; k++) debut[k + 1] += debut[k];
  const liste = new Uint32Array(debut[NC * NC]), rempli = debut.slice();
  for (let t = 0; t < NA; t++) cases(t, (k) => { liste[rempli[k]++] = t; });
  const collision = (p) => {
    if (Math.abs(p.x) > demi || Math.abs(p.z) > demi) return null;
    const k = cel(p.z) * NC + cel(p.x);
    for (let u = debut[k]; u < debut[k + 1]; u++) {
      const o = liste[u] * 9, dx = p.x - A9[o], dz = p.z - A9[o + 1], rx = A9[o + 4], d2 = dx * dx + dz * dz;
      if (d2 > (rx + 0.5) ** 2) continue;
      const yr = p.y - A9[o + 2], h = A9[o + 3];
      if (yr > h + 0.2 || yr < -1) continue;
      const d = Math.sqrt(d2), ry = A9[o + 5], cy = A9[o + 6], tr = A9[o + 7], pin = A9[o + 8];
      if (d < tr + 0.1 && yr < (pin ? 0.3 * h : cy)) return 'un arbre';
      if (pin) { if (yr > 0.2 * h && d < (rx * (h - yr)) / h) return 'les branches'; } // cône réduit à 80 %
      else { const a = d / (0.8 * rx), b = (yr - cy) / (0.9 * ry); if (a * a + b * b < 1) return 'les branches'; }
    }
    return null;
  };
  const arbreProche = (x, z, R) => {
    for (let j = cel(z) - 1; j <= cel(z) + 1; j++) for (let i = cel(x) - 1; i <= cel(x) + 1; i++) {
      if (i < 0 || j < 0 || i >= NC || j >= NC) continue;
      const k = j * NC + i;
      for (let u = debut[k]; u < debut[k + 1]; u++) { const o = liste[u] * 9; if (Math.hypot(x - A9[o], z - A9[o + 1]) < R + A9[o + 4]) return true; }
    }
    return false;
  };

  // départ : un replat dégagé au bord du vide (le plus gros dénivelé à ~60 m), face au vide
  let best = null;
  for (let r = Math.floor(nL * 0.2); r < nL * 0.8; r += 12) for (let c = Math.floor(nL * 0.2); c < nL * 0.8; c += 12) {
    const i = r * nL + c;
    if (Math.abs(hL[i + 2] - hL[i - 2]) > 1.2 || Math.abs(hL[i + 2 * nL] - hL[i - 2 * nL]) > 1.2) continue;
    if (arbreProche(-demi + c * pasL, -demi + r * pasL, 4)) continue;
    let bas = Infinity, br = r, bc = c;
    for (let dr = -48; dr <= 48; dr += 4) for (let dc = -48; dc <= 48; dc += 4) { const v = hL[(r + dr) * nL + c + dc]; if (v < bas) { bas = v; br = r + dr; bc = c + dc; } }
    if (!best || hL[i] - bas > best.score) best = { score: hL[i] - bas, r, c, br, bc };
  }
  best ??= { r: nL >> 1, c: nL >> 1, br: (nL >> 1) - 1, bc: nL >> 1 };
  const versX = (k) => -demi + k * pasL;
  const dx = versX(best.bc) - versX(best.c), dz = versX(best.br) - versX(best.r);
  console.info(`[Issuru] Verdon LiDAR : ${NA} arbres (${nP} pins), décor ${M}×${M} lignes, niveau du bord ${niveau.toFixed(0)} m`);
  return {
    titre: iL.titre, groupe, portes: [], obstacles: [], sol, collision, loin: 12000, roche: ROCHE,
    depart: { x: versX(best.c), z: versX(best.r), cap: Math.atan2(-dx, -dz) },
    credit: 'Relief LiDAR HD, arbres et photo © IGN — licence ouverte',
    ciel: { haut: 0x2b67b0, horizon: 0xd2e1ee, bas: 0x9aa88a, soleil: new THREE.Vector3(0.3, 0.75, 0.55), soleilCouleur: 0xfff3dc, brume: 0.00022,
      lumiereCiel: 0xb4c3d4, sol: 0x8a7a5c, ambiance: 0.7, soleilForce: 2.6 }, // ambiance bleu pâle + reflet chaud du calcaire
  };
}

// ---------- assemblage : ciel, lumières, reflets ----------
export async function creerMonde(id, renderer, progres) {
  const f = { circuit, verdon, 'verdon-lidar': verdonLidar, glace, newyork }[id] || circuit;
  const m = await f(progres);
  m.id = id;
  const c = m.ciel;
  const ciel = creerCiel(c);
  const hemi = new THREE.HemisphereLight(c.lumiereCiel ?? c.haut, c.sol ?? 0x404040, c.ambiance ?? 1.1);
  const soleil = new THREE.DirectionalLight(c.soleilCouleur, c.soleilForce ?? 2.2);
  soleil.position.copy(c.soleil).normalize().multiplyScalar(1000);
  m.groupe.add(ciel, hemi, soleil);
  m.cielMesh = ciel;
  // reflets (eau, verre, glace) calculés depuis le ciel
  const pm = new THREE.PMREMGenerator(renderer), sc = new THREE.Scene();
  sc.add(new THREE.Mesh(ciel.geometry, ciel.material));
  m.env = pm.fromScene(sc, 0.02).texture;
  pm.dispose();
  m.brouillard = new THREE.FogExp2(c.horizon, c.brume);
  m.eau ??= () => false;
  m.collision ??= () => null;
  return m;
}
export function detruireMonde(m) {
  m.groupe.traverse((o) => {
    o.geometry?.dispose();
    for (const mat of [o.material].flat()) if (mat) { for (const v of Object.values(mat)) if (v?.isTexture) v.dispose(); mat.dispose(); }
  });
  m.env?.dispose();
}
