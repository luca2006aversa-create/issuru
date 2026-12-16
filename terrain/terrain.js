// Visionneuse terrain Issuru — lot 1 « voir ».
// Repère : mètres locaux, X est, Y nord, Z haut. Contrat des données : voir donnees/ (manifeste.json, couches, avancement.json, images.json).
import * as THREE from '../simulateur/lib/three.module.js';

// ---------- constantes ----------
const $ = (s, r = document) => r.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const RAD = Math.PI / 180;
const FOV3 = 40, FOV_PLAT = 2;                      // perspective « normale » et quasi-orthographique (fov très serré)
const TAN3 = Math.tan((FOV3 / 2) * RAD);
const PHOTOS_DEFAUT = '/scans/2026-12-14_site-s5/photo-maillage/dense/images/';
const ORANGE = '#ff5a1f';
const ETAT_LIB = { fait: 'Fait', en_cours: 'En cours', rate: 'Raté', a_faire: 'À faire', generique: 'Générique' };
const ETAT_HEX = { fait: '#cfd3d6', en_cours: ORANGE, rate: '#8a4a44', a_faire: '#5f6368', generique: '#3a3d40' };
const GROUPES = [['drone', 'Drone'], ['nuage', 'Nuage de points'], ['surface', 'Surfaces'], ['volumes', 'Volumes'], ['etude', 'Étude']];
const VOL_HEX = { v1: '#7fa6c9', v2: '#a8c77a', v3: '#d4a27a' };
const CLASSE_RGB = [[58, 58, 58], [156, 149, 135], [201, 196, 187], [93, 122, 76]];   // 0 aucun, 1 sol, 2 bâti, 3 végétation
const ICONE = {
  drone: '<path d="M3 6l4 3-4 3M21 6l-4 3 4 3M7 9h10M9 9v6h6V9"/>',
  nuage: '<circle cx="6" cy="8" r="1"/><circle cx="12" cy="14" r="1"/><circle cx="18" cy="7" r="1"/><circle cx="16" cy="17" r="1"/><circle cx="7" cy="17" r="1"/>',
  surface: '<path d="M3 17l5-6 4 4 3-3 6 7H3z"/>',
  volumes: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z M12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
  etude: '<path d="M4 4h16v16H4z M4 12h16M12 4v16"/>',
};

// ---------- état global ----------
const S = {
  site: null, base: '', man: null, photos: PHOTOS_DEFAUT, K: null,
  poses: [], poseParNom: new Map(), PC: null, FR: null, droneGrp: null, volLignes: {},
  couches: [], images: [], av: null, avSurc: {}, grille: null, groundZ: 0,
  selPose: -1, hovPose: -1, outil: '', cible: null, vues: null, colAv: false,
  filtres: new Set(['etude', 'profondeur', 'capture', 'photo']), etatFiltre: 'tous', onglet: 'images',
  ov: {}, spCible: null, spRangs: [], grpAv: null, zoomV: 1,
};

// ---------- rendu ----------
const toile = $('#toile');
const renderer = new THREE.WebGLRenderer({ canvas: toile, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setClearColor(0x050505, 1);
const scene = new THREE.Scene();
const camP = new THREE.PerspectiveCamera(FOV3, 1, 0.5, 1000);
const camO = new THREE.OrthographicCamera(-1, 1, 1, -1, -1e5, 1e5);
let cam = camO;
scene.add(new THREE.HemisphereLight(0xdfe6ee, 0x202020, 1.0));
const soleil = new THREE.DirectionalLight(0xffffff, 0.8);
soleil.position.set(-0.5, -0.3, 1);
scene.add(soleil);
scene.add(new THREE.AmbientLight(0xffffff, 0.15));

// la « caméra rig » : un point visé, une distance, un azimut (autour de Z), une inclinaison 3D, et e (0 = 2D, 1 = 3D)
const rig = { tx: 0, ty: 0, tz: 0, dist: 300, az: Math.PI / 2, tilt: 55 * RAD, e: 1 };
let anim = null, reqId = 0;
let W = 1, H = 1;

function visibleH() { return 2 * rig.dist * TAN3; }          // hauteur visible au niveau de la cible (identique 2D et 3D)

// place la caméra : e=0 → orthographique au-dessus ; e entre 0 et 1 (transition) ou 1 → perspective
function poser() {
  const e = rig.e;
  const enTrans = !!(anim && anim.bascule);
  const t = rig.tilt * e;
  const a = rig.az + 0.35 * Math.sin(Math.PI * e);          // petit mouvement de côté pendant le passage
  const hx = Math.cos(a), hy = Math.sin(a);
  const ortho = e === 0 && !enTrans;
  const fov = FOV_PLAT + (FOV3 - FOV_PLAT) * e;
  const D = ortho ? rig.dist : rig.dist * TAN3 / Math.tan((fov / 2) * RAD);   // même hauteur visible sur la cible
  cam = ortho ? camO : camP;
  if (ortho) {
    const demiH = rig.dist * TAN3, demiL = demiH * (W / H);
    camO.left = -demiL; camO.right = demiL; camO.top = demiH; camO.bottom = -demiH;
    camO.near = -rig.dist * 50; camO.far = rig.dist * 50;
    camO.updateProjectionMatrix();
  } else {
    camP.fov = fov; camP.aspect = W / H;
    camP.near = Math.max(0.05, D * 0.002); camP.far = D * 100 + 2000;
    camP.updateProjectionMatrix();
  }
  // offset de la caméra : -sin(t)·h·D en horizontal, cos(t)·D en hauteur ; « haut » d'écran = cos(t)·h + sin(t)·Z
  cam.position.set(rig.tx - Math.sin(t) * hx * D, rig.ty - Math.sin(t) * hy * D, rig.tz + Math.cos(t) * D);
  cam.up.set(Math.cos(t) * hx, Math.cos(t) * hy, Math.sin(t));
  cam.lookAt(rig.tx, rig.ty, rig.tz);
  cam.updateMatrixWorld(true);
  return D;
}

function demander() { if (!reqId) reqId = requestAnimationFrame(boucle); }

function boucle(now) {
  reqId = 0;
  if (anim) {
    const k = Math.min(1, (now - anim.t0) / anim.dur);
    const s = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;   // ease in-out cubique
    for (const cle in anim.b) rig[cle] = anim.a[cle] + (anim.b[cle] - anim.a[cle]) * s;
    if (k >= 1) { const fin = anim.fin; anim = null; if (fin) fin(); }
  }
  rendu();
  if (anim) demander();
}

function animer(b, dur, bascule = false, fin = null) {
  const a = {};
  for (const cle in b) a[cle] = rig[cle];
  anim = { a, b, t0: performance.now(), dur, bascule, fin };
  demander();
}

function rendu() {
  const D = poser();
  const e = rig.e, enTrans = !!(anim && anim.bascule);
  const perspective = !(e === 0 && !enTrans);
  const fov = FOV_PLAT + (FOV3 - FOV_PLAT) * e;
  // taille des points : en px en 2D ; en mètres (atténuée) en 3D
  for (const c of S.couches) {
    if (c.type !== 'nuage' || !c.mat) continue;
    if (perspective) {
      if (!c.mat.sizeAttenuation) { c.mat.sizeAttenuation = true; c.mat.needsUpdate = true; }
      c.mat.size = (c.taille_m * c.k) / Math.tan((fov / 2) * RAD);
    } else {
      if (c.mat.sizeAttenuation) { c.mat.sizeAttenuation = false; c.mat.needsUpdate = true; }
      c.mat.size = 1.6 * c.k;
    }
  }
  // étiquettes et étoile : taille constante à l'écran
  const sc = rig.dist * 0.03;
  if (S.spCible) S.spCible.scale.set(sc * 1.9, sc * 1.9, 1);
  for (const s of S.spRangs) if (s.visible) s.scale.set(sc * 1.2, sc * 1.2, 1);
  renderer.render(scene, cam);
  majIncrustations(perspective);
  return D;
}

const V_DROITE = new THREE.Vector3(), V_HAUT = new THREE.Vector3();   // réutilisés à chaque image (pas d'allocation)
let echelleCle = '';
function majIncrustations(perspective) {
  V_DROITE.set(1, 0, 0).applyQuaternion(cam.quaternion);
  V_HAUT.set(0, 1, 0).applyQuaternion(cam.quaternion);
  // flèche nord : angle de +Y dans le plan de l'écran (0 = en haut)
  $('#nord svg').style.transform = `rotate(${(Math.atan2(V_DROITE.y, V_HAUT.y) / RAD).toFixed(1)}deg)`;
  // échelle : m par px au niveau de la cible
  const mpp = visibleH() / H;
  const choix = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
  let L = choix[0];
  for (const c of choix) if (c / mpp <= 150) L = c;
  const cle = `${L}|${perspective}|${Math.round(mpp * 1000)}`;
  if (cle === echelleCle) return;                           // n'écrit dans le DOM que si ça change
  echelleCle = cle;
  const texte = (L >= 1000 ? `${L / 1000} km` : `${L} m`) + (perspective ? ' (environ)' : '');
  $('#echelle-trait').style.width = `${(L / mpp).toFixed(0)}px`;
  $('#echelle-txt').textContent = texte;
}

function dimensionner() {
  const r = $('#vue').getBoundingClientRect();
  W = Math.max(1, r.width); H = Math.max(1, r.height);
  renderer.setSize(W, H, false);
  camP.aspect = W / H;
  camP.updateProjectionMatrix();
  demander();
}

// ---------- chargement ----------
async function jsonUrl(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${url.split('/').pop()} (${r.status})`);
  return r.json();
}

async function charger(url, surProg) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`fichier absent (${r.status})`);
  const total = Number(r.headers.get('content-length')) || 0;
  if (!r.body || !surProg) return r.arrayBuffer();
  const lecteur = r.body.getReader();
  const morceaux = [];
  let recu = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    morceaux.push(value);
    recu += value.length;
    // content-length peut être celui du fichier compressé : on borne à 100 %
    if (total) surProg(Math.min(1, recu / total));
  }
  const tout = new Uint8Array(recu);
  let o = 0;
  for (const m of morceaux) { tout.set(m, o); o += m.length; }
  return tout.buffer;
}

function dire(texte, erreur = false) {
  const e = $('#etat');
  e.textContent = texte || '';
  e.classList.toggle('erreur', erreur);
}

// ---------- poses : tracé, cônes de caméra, centres ----------
function construirePoses(d) {
  const K = d.camera;
  S.K = { w: K.w, h: K.h, fx: K.fx, fy: K.fy, cx: K.cx, cy: K.cy };
  const L = 3;                                          // longueur des cônes (m)
  const cl = -K.cx / K.fx * L, cr = (K.w - K.cx) / K.fx * L, ct = -K.cy / K.fy * L, cb = (K.h - K.cy) / K.fy * L;
  const coins = [[cl, ct], [cr, ct], [cr, cb], [cl, cb]];
  const P = d.poses;
  const n = P.length;
  const vols = [...new Set(P.map((p) => p.vol))];
  const couleurVol = (v) => hexRgb(VOL_HEX[v] || '#9a9a9a');
  S.poses = P.map((p, i) => ({ nom: p.nom, vol: p.vol, c: p.c, R: p.R, i }));
  S.poseParNom = new Map(S.poses.map((p) => [p.nom, p.i]));
  const PC = new Float32Array(n * 3), FR = new Float32Array(n * 48), CO = new Uint8Array(n * 48), CC = new Uint8Array(n * 3);
  const segs = [[0, 1], [0, 2], [0, 3], [0, 4], [1, 2], [2, 3], [3, 4], [4, 1]];
  for (let i = 0; i < n; i++) {
    const p = P[i], R = p.R, C = p.c;
    const monde = (x, y, z) => [
      C[0] + R[0] * x + R[3] * y + R[6] * z,
      C[1] + R[1] * x + R[4] * y + R[7] * z,
      C[2] + R[2] * x + R[5] * y + R[8] * z,
    ];
    const pts = [C];
    for (const [x, y] of coins) pts.push(monde(x, y, L));
    const rgb = couleurVol(p.vol);
    for (let s = 0; s < 8; s++) {
      for (let e = 0; e < 2; e++) {
        const q = pts[segs[s][e]];
        const o = i * 48 + s * 6 + e * 3;
        FR[o] = q[0]; FR[o + 1] = q[1]; FR[o + 2] = q[2];
        CO[o] = rgb[0]; CO[o + 1] = rgb[1]; CO[o + 2] = rgb[2];
      }
    }
    PC[i * 3] = C[0]; PC[i * 3 + 1] = C[1]; PC[i * 3 + 2] = C[2];
    CC.set(rgb, i * 3);
  }
  S.PC = PC; S.FR = FR;
  const grp = new THREE.Group();
  grp.name = 'drone';
  for (const v of vols) {
    const idx = P.map((p, i) => (p.vol === v ? i : -1)).filter((i) => i >= 0);
    if (idx.length < 2) continue;
    const pos = new Float32Array(idx.length * 3);
    idx.forEach((i, k) => pos.set(PC.subarray(i * 3, i * 3 + 3), k * 3));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const ligne = new THREE.Line(g, new THREE.LineBasicMaterial({ color: VOL_HEX[v] || '#9a9a9a', transparent: true, opacity: 0.9 }));
    S.volLignes[v] = ligne;
    grp.add(ligne);
  }
  const gf = new THREE.BufferGeometry();
  gf.setAttribute('position', new THREE.BufferAttribute(FR, 3));
  gf.setAttribute('color', new THREE.BufferAttribute(CO, 3, true));
  grp.add(new THREE.LineSegments(gf, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8 })));
  const gc = new THREE.BufferGeometry();
  gc.setAttribute('position', new THREE.BufferAttribute(PC, 3));
  gc.setAttribute('color', new THREE.BufferAttribute(CC, 3, true));
  grp.add(new THREE.Points(gc, new THREE.PointsMaterial({ size: 3, vertexColors: true, sizeAttenuation: false })));
  S.droneGrp = grp;
  scene.add(grp);
}

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function surligner(liste, hex, opacite = 1) {
  const pos = new Float32Array(liste.length * 48);
  liste.forEach((i, k) => pos.set(S.FR.subarray(i * 48, i * 48 + 48), k * 48));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const seg = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: hex, transparent: true, opacity: opacite, depthTest: false }));
  seg.renderOrder = 10;
  return seg;
}

function groupeSel(liste, hex) {
  const g = new THREE.Group();
  g.add(surligner(liste, hex));
  const pos = new Float32Array(liste.length * 3);
  liste.forEach((i, k) => pos.set(S.PC.subarray(i * 3, i * 3 + 3), k * 3));
  const gp = new THREE.BufferGeometry();
  gp.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(gp, new THREE.PointsMaterial({ color: hex, size: 9, sizeAttenuation: false, depthTest: false }));
  pts.renderOrder = 11;
  g.add(pts);
  return g;
}

function metOv(cle, obj) {
  const vieux = S.ov[cle];
  if (vieux) {
    scene.remove(vieux);
    vieux.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }
  S.ov[cle] = obj || null;
  if (obj) scene.add(obj);
  demander();
}

function setVol(v, on) {
  const l = S.volLignes[v];
  if (l) l.material.color.set(on ? ORANGE : (VOL_HEX[v] || '#9a9a9a'));
}

// ---------- couches ----------
function construireCouches() {
  S.couches = S.man.couches.map((c, ix) => ({
    ...c, ix, obj: null, etat: 'vide', prog: 0, msg: '', visible: !!c.visible_defaut,
    k: 1, op: 1, taille_m: c.taille_point || 0.3, mat: null, geom: null, base: null,
  }));
  for (const c of S.couches) {
    if (c.type === 'poses') {
      c.obj = S.droneGrp; c.etat = 'pret'; c.obj.visible = c.visible;
    }
  }
  rendreCouches();
}

function rendreCouches() {
  const parent = $('#couches');
  let h = '';
  for (const [gid, gnom] of GROUPES) {
    const liste = S.couches.filter((c) => c.groupe === gid);
    if (!liste.length) continue;
    h += `<div class="groupe"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONE[gid] || ''}</svg>${esc(gnom)}</div>`;
    for (const c of liste) {
      const reg = c.type === 'nuage'
        ? `<label class="reglages">Taille <input type="range" min="0.3" max="4" step="0.1" value="${c.k}" data-r="${c.ix}" data-quoi="k"></label>`
        : (c.type === 'maillage' || c.type === 'grille')
          ? `<label class="reglages">Opacité <input type="range" min="0.05" max="1" step="0.05" value="${c.op}" data-r="${c.ix}" data-quoi="op"></label>`
          : '';
      h += `<div class="couche" data-ix="${c.ix}">
        <label><input type="checkbox" data-c="${c.ix}" ${c.visible ? 'checked' : ''}><span>${esc(c.titre)}</span><em>${esc(compte(c))}</em></label>
        <div class="prog"><i style="width:${Math.round(c.prog * 100)}%"></i></div>
        ${reg}
        <small class="msg${c.etat === 'erreur' ? ' erreur' : ''}">${esc(texteEtat(c))}</small>
      </div>`;
    }
  }
  parent.innerHTML = h;
}

function compte(c) {
  if (c.type === 'poses') return `${c.n} poses`;
  if (c.type === 'nuage') return `${Number(c.n).toLocaleString('fr-FR')} pts`;
  if (c.type === 'maillage') return `${Number(c.nf).toLocaleString('fr-FR')} faces`;
  return c.type === 'grille' ? `${c.nx} × ${c.ny}` : '';
}

function texteEtat(c) {
  if (c.etat === 'chargement') return `Chargement… ${Math.round(c.prog * 100)} %`;
  if (c.etat === 'erreur') return `Erreur : ${c.msg}`;
  if (c.etat === 'vide' && !c.visible) return '';
  return '';
}

function majLigne(c) {
  const el = document.querySelector(`.couche[data-ix="${c.ix}"]`);
  if (!el) return;
  el.querySelector('.prog i').style.width = `${Math.round(c.prog * 100)}%`;
  const m = el.querySelector('.msg');
  m.textContent = texteEtat(c);
  m.classList.toggle('erreur', c.etat === 'erreur');
}

async function activer(c, on) {
  c.visible = on;
  if (c.obj) c.obj.visible = on;
  if (on && !c.obj && c.etat !== 'chargement') await chargerCouche(c);
  if (c.obj) c.obj.visible = c.visible;
  demander();
}

async function chargerCouche(c) {
  c.etat = 'chargement';
  c.prog = 0;
  majLigne(c);
  try {
    const buf = await charger(S.base + c.fichier, (p) => { c.prog = p; majLigne(c); });
    if (c.type === 'nuage') c.obj = nuage(c, buf);
    else if (c.type === 'maillage') c.obj = maillage(c, buf);
    else if (c.type === 'grille') c.obj = grille(c, buf);
    c.etat = 'pret';
    if (c.obj) { scene.add(c.obj); c.obj.visible = c.visible; }
    if (c.type === 'grille') {
      recentrerGroundZ();
      // une cible posée avant la grille : ses vues sont recalculées avec l'occlusion
      if (S.cible) { majVues(); rendreOnglet(); }
    }
  } catch (err) {
    c.etat = 'erreur';
    c.msg = String(err.message || err);
  }
  c.prog = 1;
  majLigne(c);
  demander();
}

function nuage(c, buf) {
  const n = c.n;
  if (buf.byteLength < n * 15) throw new Error('fichier trop court');
  const pos = new Float32Array(buf, 0, n * 3);
  const col = new Uint8Array(buf, n * 12, n * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
  g.computeBoundingSphere();
  c.geom = g;
  c.mat = new THREE.PointsMaterial({ size: 1, vertexColors: true, sizeAttenuation: false });
  return new THREE.Points(g, c.mat);
}

function maillage(c, buf) {
  const nv = c.nv, nf = c.nf;
  const pos = new Float32Array(buf, 0, nv * 3);
  let off = nv * 12;
  let couleurs = null;
  if (c.couleurs) { couleurs = new Uint8Array(buf, off, nv * 3); off += nv * 3; }
  off = Math.ceil(off / 4) * 4;
  const idx = new Uint32Array(buf, off, nf * 3);
  const col = new Uint8Array(nv * 3);
  if (couleurs) col.set(couleurs); else col.fill(170);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  c.geom = g;
  c.base = couleurs ? col.slice() : null;
  c.mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  if (c.objets) colorerVolumes(c);
  return new THREE.Mesh(g, c.mat);
}

// couleur d'un bloc selon son état (avancement effectif)
function couleurEtat(id) {
  const e = etatDe(id);
  return hexRgb(ETAT_HEX[e] || ETAT_HEX.generique);
}

function colorerVolumes(c) {
  if (!c.geom || !c.objets) return;
  const arr = c.geom.attributes.color.array;
  const ix = c.geom.index.array;
  if (c.base) arr.set(c.base); else arr.fill(170);
  if (S.colAv) {
    for (const o of c.objets) {
      const rgb = couleurEtat(o.id);
      for (let f = o.debut_face; f < o.debut_face + o.nb_faces; f++) {
        for (let k = 0; k < 3; k++) {
          const v = ix[f * 3 + k];
          arr[v * 3] = rgb[0]; arr[v * 3 + 1] = rgb[1]; arr[v * 3 + 2] = rgb[2];
        }
      }
    }
  }
  c.geom.attributes.color.needsUpdate = true;
  demander();
}

function grille(c, buf) {
  const nx = c.nx, ny = c.ny, N = nx * ny;
  if (buf.byteLength < N * 5) throw new Error('grille trop courte');
  const Z = new Float32Array(buf, 0, N);
  const K = new Uint8Array(buf, N * 4, N);
  const pos = new Float32Array(N * 3), col = new Uint8Array(N * 3);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      let z = Z[k];
      if (!Number.isFinite(z)) z = 0;
      pos[k * 3] = c.x0 + i * c.pas;
      pos[k * 3 + 1] = c.y0 + j * c.pas;
      pos[k * 3 + 2] = z;
      const cl = CLASSE_RGB[K[k]] || CLASSE_RGB[0];
      col[k * 3] = cl[0]; col[k * 3 + 1] = cl[1]; col[k * 3 + 2] = cl[2];
    }
  }
  const idx = new Uint32Array((nx - 1) * (ny - 1) * 6);
  let m = 0;
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, cc = a + nx, d = cc + 1;
      idx[m] = a; idx[m + 1] = cc; idx[m + 2] = b; idx[m + 3] = b; idx[m + 4] = cc; idx[m + 5] = d;
      m += 6;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  c.geom = g;
  c.mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  S.grille = { Z, K, nx, ny, x0: c.x0, y0: c.y0, pas: c.pas };
  return new THREE.Mesh(g, c.mat);
}

// médiane des hauteurs du sol (classe 1) : sert de plan de référence pour les clics
function recentrerGroundZ() {
  const g = S.grille;
  if (!g) return;
  const sol = [];
  for (let k = 0; k < g.nx * g.ny; k += 7) {
    if (g.K[k] === 1 && Number.isFinite(g.Z[k])) sol.push(g.Z[k]);
  }
  if (sol.length) { sol.sort((a, b) => a - b); S.groundZ = sol[sol.length >> 1]; }
  demander();
}

// ---------- projection, survol, clic ----------
const rc = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const plan = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

function ptSol(px, py) {
  ndc.set((px / W) * 2 - 1, -(py / H) * 2 + 1);
  rc.setFromCamera(ndc, cam);
  plan.constant = -S.groundZ;
  const p = new THREE.Vector3();
  return rc.ray.intersectPlane(plan, p) ? p : null;
}

// hauteur du modèle (grille îlot nord) sous un point ; à défaut, le sol de référence
function zSol(x, y) {
  const g = S.grille;
  if (!g) return S.groundZ;
  const i = Math.round((x - g.x0) / g.pas), j = Math.round((y - g.y0) / g.pas);
  if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return S.groundZ;
  const z = g.Z[j * g.nx + i];
  return Number.isFinite(z) ? z : S.groundZ;
}

function poseProche(px, py, rayon = 10) {
  if (!S.droneGrp || !S.droneGrp.visible) return -1;       // tracé caché : pas de survol ni de clic
  let best = -1, bd = rayon * rayon;
  const v = new THREE.Vector3();
  for (let i = 0; i < S.poses.length; i++) {
    const c = S.poses[i].c;
    v.set(c[0], c[1], c[2]).applyMatrix4(cam.matrixWorldInverse);
    if (v.z > -0.1) continue;                    // derrière la caméra
    v.set(c[0], c[1], c[2]).project(cam);
    if (v.z > 1 || v.z < -1) continue;
    const sx = (v.x + 1) / 2 * W, sy = (1 - v.y) / 2 * H;
    const d = (sx - px) ** 2 + (sy - py) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

function setSurvol(i) {
  if (i === S.hovPose) return;
  if (S.hovPose >= 0) setVol(S.poses[S.hovPose].vol, false);
  S.hovPose = i;
  if (i >= 0) {
    setVol(S.poses[i].vol, true);
    metOv('hov', surligner([i], ORANGE, 0.6));
  } else {
    metOv('hov', null);
  }
  toile.style.cursor = i >= 0 ? 'pointer' : '';
  demander();
}

function choisirPose(i) {
  S.selPose = i;
  metOv('sel', i >= 0 ? groupeSel([i], ORANGE) : null);
  if (i >= 0) setOnglet('images');
  rendreOnglet();
  demander();
}

// ---------- souris et clavier ----------
let glisse = null;
toile.addEventListener('contextmenu', (e) => e.preventDefault());
toile.addEventListener('pointerdown', (e) => {
  if (anim && anim.bascule) return;
  anim = null;
  toile.setPointerCapture(e.pointerId);
  glisse = { x: e.clientX, y: e.clientY, b: e.button, ctrl: e.ctrlKey, bouge: 0 };
});
toile.addEventListener('pointermove', (e) => {
  const r = toile.getBoundingClientRect();
  const px = e.clientX - r.left, py = e.clientY - r.top;
  if (!glisse) {
    setSurvol(poseProche(px, py));
    const p = ptSol(px, py);
    $('#lecture').textContent = p ? `X ${f1(p.x)} · Y ${f1(p.y)} · Z ${f1(zSol(p.x, p.y))} m` : '';
    return;
  }
  const dx = e.clientX - glisse.x, dy = e.clientY - glisse.y;
  glisse.x = e.clientX; glisse.y = e.clientY;
  glisse.bouge += Math.abs(dx) + Math.abs(dy);
  const enTroisD = rig.e > 0.5;
  if (glisse.b === 2 || (glisse.b === 0 && glisse.ctrl && enTroisD)) {
    // clic droit (ou ctrl+glisser en 3D) : tourner (2D) ou orbiter (3D)
    rig.az += dx * 0.005;
    if (enTroisD) rig.tilt = Math.min(1.4, Math.max(0.02, rig.tilt + dy * 0.004));
  } else if (glisse.b === 0) {
    // glisser : déplacer la vue
    const D = poser();
    void D;
    const droite = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    const haut = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    const len = Math.max(0.2, Math.hypot(haut.x, haut.y));
    const mpp = visibleH() / H;
    rig.tx += (-droite.x * dx + haut.x / len * dy) * mpp;
    rig.ty += (-droite.y * dx + haut.y / len * dy) * mpp;
  }
  demander();
});
toile.addEventListener('pointerup', (e) => {
  const b = glisse;
  glisse = null;
  try { toile.releasePointerCapture(e.pointerId); } catch { /* déjà relâché */ }
  if (!b || b.bouge > 5 || b.b !== 0) return;
  const r = toile.getBoundingClientRect();
  const px = e.clientX - r.left, py = e.clientY - r.top;
  if (S.outil === 'cible') { poserCible(px, py); return; }
  const i = poseProche(px, py);
  if (i >= 0) choisirPose(i);
});
toile.addEventListener('pointercancel', () => { glisse = null; });

toile.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (anim && anim.bascule) return;
  anim = null;
  const r = toile.getBoundingClientRect();
  const px = e.clientX - r.left, py = e.clientY - r.top;
  poser();
  const w = ptSol(px, py) || new THREE.Vector3(rig.tx, rig.ty, rig.tz);
  const k = Math.exp(e.deltaY * 0.0012);
  const nd = Math.min(30000, Math.max(3, rig.dist * k));
  const ratio = nd / rig.dist;
  rig.tx += (w.x - rig.tx) * (1 - ratio);
  rig.ty += (w.y - rig.ty) * (1 - ratio);
  rig.dist = nd;
  demander();
}, { passive: false });

const f1 = (v) => Number(v).toFixed(1).replace('.', ',');

window.addEventListener('keydown', (e) => {
  if (e.target.matches('input, select, textarea')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;          // Ctrl+R = recharger la page, pas recentrer
  const t = e.key.toLowerCase();
  if (t === 't') basculer();
  else if (t === 'r') recentrer();
  else if (t === 'c') toggleCible();
  else if (e.key === 'Escape') { if (S.outil) toggleCible(); choisirPose(-1); fermerVoile(); }
});

// ---------- modes 2D / 3D ----------
function basculer() {
  if (anim && anim.bascule) return;
  const cible = rig.e > 0.5 ? 0 : 1;
  setModeBouton(cible === 1 ? '3d' : '2d');
  animer({ e: cible }, 650, true, () => { rig.e = cible; setModeBouton(cible === 1 ? '3d' : '2d'); });
}

function setModeBouton(mode) {
  for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
}

// ---------- vues : recentrer, zone, vol vers un point ----------
function emprise() { return S.man.emprise; }

function recentrer() {
  const [x0, y0, x1, y1] = emprise();
  const taille = Math.max(x1 - x0, y1 - y0);
  animer({ tx: (x0 + x1) / 2, ty: (y0 + y1) / 2, tz: S.groundZ, dist: taille * 1.1 / 0.728, az: Math.PI / 2 }, 800);
  $('#zone').value = '';
}

function allerZone(id) {
  const z = (S.man.zones_etude || []).find((x) => x.id === id);
  if (!z) return recentrer();
  const [x0, y0, x1, y1] = z.emprise;
  const taille = Math.max(x1 - x0, y1 - y0);
  animer({ tx: z.centre[0], ty: z.centre[1], tz: S.groundZ, dist: Math.max(40, taille * 1.5 / 0.728) }, 800);
}

function voirPoint(x, y, dist) {
  animer({ tx: x, ty: y, tz: S.groundZ, dist }, 800);
}

// ---------- cible et meilleures vues ----------
function toggleCible() {
  S.outil = S.outil === 'cible' ? '' : 'cible';
  $('#b-cible').classList.toggle('actif', S.outil === 'cible');
  toile.style.cursor = S.outil === 'cible' ? 'crosshair' : '';
  dire(S.outil === 'cible' ? 'Cliquer sur le sol ou sur un bloc pour poser la cible.' : '');
}

function poserCible(px, py) {
  poser();
  ndc.set((px / W) * 2 - 1, -(py / H) * 2 + 1);
  rc.setFromCamera(ndc, cam);
  const objets = [];
  for (const c of S.couches) if (c.obj && c.obj.visible && c.type !== 'poses') objets.push(c.obj);
  rc.params.Points.threshold = Math.max(0.3, rig.dist * 0.002);
  const coups = rc.intersectObjects(objets, false);
  let p = coups.length ? coups[0].point.clone() : null;
  if (!p) { p = ptSol(px, py); if (p) p.z = zSol(p.x, p.y); }  // pas de coup : hauteur de la grille (toit) plutôt que le sol médian
  if (!p) return;
  setCible(p);
  toggleCible();
}

function creerSpriteCible() {
  const c = document.createElement('canvas');
  c.width = 160; c.height = 120;
  const x = c.getContext('2d');
  x.beginPath();
  for (let k = 0; k < 10; k++) {
    const r = k % 2 ? 11 : 26, a = -Math.PI / 2 + k * Math.PI / 5;
    x.lineTo(80 + r * Math.cos(a), 46 + r * Math.sin(a));
  }
  x.closePath();
  x.fillStyle = '#ffffff'; x.fill(); x.lineWidth = 3; x.strokeStyle = ORANGE; x.stroke();
  x.fillStyle = '#ffffff'; x.font = '600 22px Inter Tight, sans-serif'; x.textAlign = 'center';
  x.fillText('cible', 80, 110);
  const tex = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.renderOrder = 12; s.visible = false; s.center.set(0.5, 0.4);
  return s;
}

function creerSpriteRang() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const tex = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.renderOrder = 12; s.visible = false;
  s.userData.canvas = c; s.userData.tex = tex;
  return s;
}

function dessinerRang(s, n) {
  const c = s.userData.canvas, x = c.getContext('2d');
  x.clearRect(0, 0, 64, 64);
  x.beginPath(); x.arc(32, 32, 28, 0, Math.PI * 2); x.fillStyle = '#000'; x.fill();
  x.lineWidth = 4; x.strokeStyle = ORANGE; x.stroke();
  x.fillStyle = ORANGE; x.font = '700 30px Inter Tight, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(String(n), 32, 34);
  s.userData.tex.needsUpdate = true;
}

function setCible(p) {
  S.cible = p;
  if (!S.spCible) { S.spCible = creerSpriteCible(); scene.add(S.spCible); }
  S.spCible.position.set(p.x, p.y, p.z);
  S.spCible.visible = true;
  // l'occlusion a besoin de la grille : la charger en fond, même si sa couche reste masquée
  const g = S.couches.find((c) => c.type === 'grille');
  if (!S.grille && g && g.etat !== 'chargement' && g.etat !== 'pret') chargerCouche(g);
  majVues();
  setOnglet('zone');
  rendreOnglet();
  demander();
}

// recalcule les meilleures vues de la cible courante et redessine étiquettes et surlignage
function majVues() {
  const p = S.cible;
  if (!p) return;
  S.vues = calculerVues(p);
  const top = S.vues.choisis;
  S.spRangs.forEach((s) => { s.visible = false; });
  top.forEach((v, k) => {
    if (!S.spRangs[k]) { S.spRangs[k] = creerSpriteRang(); scene.add(S.spRangs[k]); }
    const s = S.spRangs[k];
    dessinerRang(s, k + 1);
    const c = S.poses[v.i].c;
    s.position.set(c[0], c[1], c[2] + 3);
    s.visible = true;
  });
  metOv('choisis', top.length ? surligner(top.map((v) => v.i), ORANGE) : null);
  demander();
}

// Pour chaque pose : la cible est-elle dans le cadre, à quelle distance, de quel côté, et masquée par le modèle ?
function calculerVues(T) {
  const K = S.K, g = S.grille;
  const cand = [];
  let vus = 0;
  for (const p of S.poses) {
    const R = p.R, C = p.c;
    const dx = T.x - C[0], dy = T.y - C[1], dz = T.z - C[2];
    const xc = R[0] * dx + R[1] * dy + R[2] * dz;
    const yc = R[3] * dx + R[4] * dy + R[5] * dz;
    const zc = R[6] * dx + R[7] * dy + R[8] * dz;
    if (zc <= 0.5) continue;
    const u = K.fx * xc / zc + K.cx, v = K.fy * yc / zc + K.cy;
    if (u < 0 || u > K.w || v < 0 || v > K.h) continue;
    const d = Math.hypot(dx, dy, dz);
    let masque = false;
    if (g) {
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
    const ex = -dx, ey = -dy, ez = -dz;                  // vers la caméra
    const az = ((Math.atan2(ey, ex) / RAD) + 360) % 360;
    const elev = Math.atan2(ez, Math.hypot(ex, ey)) / RAD;
    const sec = Math.floor(az / 45) * 2 + (elev >= 45 ? 1 : 0);
    const q = Math.min(1.5, Math.max(0.2, 25 / d));
    cand.push({ i: p.i, nom: p.nom, d, az, elev, sec, q });
  }
  cand.sort((a, b) => b.q - a.q);
  const N = 12;
  const choisis = [], secs = new Set();
  for (const c of cand) {                                 // d'abord une vue par secteur
    if (choisis.length >= N) break;
    if (secs.has(c.sec)) continue;
    secs.add(c.sec); choisis.push(c);
  }
  for (const c of cand) {                                 // puis on complète avec les meilleures restantes
    if (choisis.length >= N) break;
    if (!choisis.includes(c)) choisis.push(c);
  }
  return { choisis, cand, vus, masqueTeste: !!g, secteurs: secs.size };
}

// ---------- panneau droit ----------
function setOnglet(nom) {
  S.onglet = nom;
  for (const b of document.querySelectorAll('[data-onglet]')) b.setAttribute('aria-selected', String(b.dataset.onglet === nom));
  for (const id of ['images', 'avancement', 'zone']) $(`#onglet-${id}`).hidden = id !== nom;
}

// adresse d'une image du fichier images.json : absolue (/…) ou relative au dossier du site (captures/…, profondeur/…)
function urlRelative(u) {
  if (!u) return '';
  return /^(\/|https?:)/.test(u) ? u : S.base + u;
}
function urlVignette(im) {
  if (im.vignette) return S.base + im.vignette;
  if (im.type === 'photo' && im.pose) return S.base + 'vignettes/' + im.pose;
  return urlRelative(im.url);
}
function urlPhoto(nom) {
  return S.photos.startsWith('http') || S.photos.startsWith('/') ? S.photos + nom : S.base + S.photos + nom;
}
function urlVignettePose(nom) { return S.base + 'vignettes/' + nom; }

function hauteurSol(p) { return p.c[2] - S.groundZ; }

function rendreOnglet() {
  if (S.onglet === 'images') rendreImages();
  else if (S.onglet === 'avancement') rendreAvancement();
  else rendreZone();
}

function rendreImages() {
  const el = $('#onglet-images');
  let h = '';
  if (S.selPose >= 0) {
    const p = S.poses[S.selPose];
    h += `<div class="fiche">
      <img src="${esc(urlVignettePose(p.nom))}" alt="" data-grand="${esc(urlPhoto(p.nom))}" data-leg="${esc(p.nom)}">
      <div><div class="titre">${esc(p.nom)}</div>
      <div class="gris">Vol ${esc(p.vol)} · hauteur au-dessus du sol moyen : ${f1(hauteurSol(p))} m</div>
      <div class="boutons"><button type="button" class="bouton" data-grand="${esc(urlPhoto(p.nom))}" data-leg="${esc(p.nom)}" data-repli="${esc(urlVignettePose(p.nom))}">Agrandir la photo</button>
      <button type="button" class="bouton" data-desel="1">Désélectionner</button></div></div>
    </div>`;
  }
  h += `<div class="chips" role="group" aria-label="Filtrer les images">
    ${[['etude', 'Études'], ['profondeur', 'Profondeur'], ['capture', 'Captures'], ['photo', 'Photos']].map(([k, l]) =>
      `<button type="button" class="chip" data-filtre="${k}" aria-pressed="${S.filtres.has(k)}">${l}</button>`).join('')}
  </div>`;
  const liste = S.images.filter((im) => S.filtres.has(im.type));
  if (!liste.length) h += '<p class="gris">Aucune image pour ces filtres.</p>';
  h += '<div class="grille-img">';
  for (const im of liste.slice(0, 300)) {
    h += `<button type="button" class="vignette" data-im="${esc(urlRelative(im.url))}" data-pose="${esc(im.pose || '')}" data-type="${esc(im.type)}" data-titre="${esc(im.titre)}">
      <img loading="lazy" src="${esc(urlVignette(im))}" alt="">
      <span>${esc(im.titre)}</span></button>`;
  }
  h += '</div>';
  if (liste.length > 300) h += `<p class="gris">${liste.length - 300} images de plus, filtrez pour les voir.</p>`;
  el.innerHTML = h;
}

function rendreAvancement() {
  const el = $('#onglet-avancement');
  const bats = S.av.batiments || [];
  const etats = S.av.etats || Object.keys(ETAT_LIB);
  const compteur = {};
  for (const e of etats) compteur[e] = 0;
  for (const b of bats) { const e = etatDe(b.id, b); compteur[e] = (compteur[e] || 0) + 1; }
  const total = Math.max(1, bats.length);
  let h = '<div class="jauges">';
  for (const e of etats) {
    const n = compteur[e] || 0;
    h += `<div class="jauge-ligne"><span>${esc(ETAT_LIB[e] || e)}</span>
      <div class="jauge" style="--couleur:${ETAT_HEX[e] || '#5f6368'}"><i style="width:${(n / total * 100).toFixed(1)}%"></i></div><b>${n}</b></div>`;
  }
  h += '</div>';
  const objetsPresents = (S.couches.find((c) => c.type === 'maillage' && c.objets) || {}).objets;
  h += `<label class="ligne-filtre"><input type="checkbox" id="col-av" ${S.colAv ? 'checked' : ''} ${objetsPresents ? '' : 'disabled'}>
    Colorer les blocs 3D par avancement</label>`;
  if (!objetsPresents) h += '<p class="gris">Pas de blocs séparés dans le volume : rien à colorer.</p>';
  h += `<div class="ligne-filtre"><span>Afficher</span><select id="filtre-etat">
    <option value="tous">Tous</option>${etats.map((e) => `<option value="${e}" ${S.etatFiltre === e ? 'selected' : ''}>${esc(ETAT_LIB[e] || e)}</option>`).join('')}
  </select></div>`;
  for (const b of bats) {
    const e = etatDe(b.id, b);
    if (S.etatFiltre !== 'tous' && S.etatFiltre !== e) continue;
    const actif = b.id === S.selBat ? ' actif' : '';
    h += `<div class="batiment${actif}" data-bat="${esc(b.id)}">
      <button type="button" class="nom" data-voir="${esc(b.id)}">${esc(b.nom || b.id)}<small>${esc(b.zone || '')} ${b.note ? '· ' + esc(b.note) : ''}</small></button>
      <select data-etat="${esc(b.id)}" aria-label="État de ${esc(b.nom || b.id)}">
        ${etats.map((x) => `<option value="${x}" ${x === e ? 'selected' : ''}>${esc(ETAT_LIB[x] || x)}</option>`).join('')}
      </select>
      <div class="bande" style="--couleur:${ETAT_HEX[e] || '#5f6368'}"><i style="width:100%"></i></div>
    </div>`;
  }
  h += `<div style="margin-top:14px"><button type="button" class="bouton" id="export-av">Exporter le JSON</button></div>`;
  el.innerHTML = h;
}

function rendreZone() {
  const el = $('#onglet-zone');
  if (!S.cible || !S.vues) {
    el.innerHTML = `<p class="infos">Aucune cible.</p>
      <p class="rappel">Cliquez sur le bouton « Cible » puis sur le sol ou sur un bloc. Le logiciel cherche les meilleures photos pour ce point.</p>`;
    return;
  }
  const v = S.vues;
  const T = S.cible;
  const occl = v.masqueTeste ? 'occlusion testée sur la grille' : 'occlusion non testée (grille pas chargée)';
  let h = `<p class="infos">Cible : X ${f1(T.x)} · Y ${f1(T.y)} · Z ${f1(T.z)} m<br>
    Photos qui voient la cible : <b>${v.vus}</b> / ${S.poses.length}<br>
    Secteurs couverts : <b>${v.secteurs}</b> / 16 · ${occl}</p>`;
  h += radarSvg(v);
  h += '<p class="rappel">Centre : au-dessus de la cible. Bord : à l’horizon. Gris : toutes les photos qui voient la cible.</p>';
  h += '<div class="liste-vues">';
  v.choisis.forEach((c, k) => {
    h += `<button type="button" class="vue-ligne" data-vue="${c.i}">
      <b>${k + 1}</b><img loading="lazy" src="${esc(urlVignettePose(c.nom))}" alt="">
      <span>${esc(c.nom)}<br>${f1(c.d)} m · ${Math.round(c.az)}° · ${Math.round(c.elev)}° de haut</span></button>`;
  });
  h += '</div><div style="margin-top:12px"><button type="button" class="bouton" id="effacer-cible">Effacer la cible</button></div>';
  el.innerHTML = h;
}

// radar : angle = azimut (0 = est, 90 = nord) ; distance au centre = élévation
// (centre = au-dessus de la cible, bord = à l'horizon)
function radarSvg(v) {
  const size = 300, cx = 150, cy = 150, R = 118;
  const pos = (az, elev, marge = 0) => {
    const r = (Math.max(0, 90 - elev) / 90) * R + marge;
    return [cx + r * Math.cos(az * RAD), cy - r * Math.sin(az * RAD)];
  };
  const chosen = new Set(v.choisis.map((c) => c.i));
  let s = `<svg class="radar" viewBox="0 0 ${size} ${size}" role="img" aria-label="Points de vue autour de la cible">`;
  for (const e of [30, 60]) {
    const r = ((90 - e) / 90) * R;
    s += `<circle cx="${cx}" cy="${cy}" r="${r.toFixed(1)}" fill="none" stroke="#2a2a2a"/>`;
    s += `<text x="${cx + 4}" y="${(cy - r + 12).toFixed(1)}" fill="#8c8c8c" font-size="10">${e}°</text>`;
  }
  s += `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="#3a3a3a"/>`;
  for (const [a, t] of [[0, 'E'], [90, 'N'], [180, 'O'], [270, 'S']]) {
    const [x, y] = pos(a, 0, 12);
    s += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" fill="#8c8c8c" font-size="12" text-anchor="middle" dominant-baseline="middle">${t}</text>`;
  }
  for (const c of v.cand) {
    if (chosen.has(c.i)) continue;
    const [x, y] = pos(c.az, c.elev);
    s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.2" fill="#5a5a5e"/>`;
  }
  v.choisis.forEach((c, k) => {
    const [x, y] = pos(c.az, c.elev);
    s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9" fill="${ORANGE}"/>
      <text x="${x.toFixed(1)}" y="${(y + 3.5).toFixed(1)}" fill="#000" font-size="11" font-weight="700" text-anchor="middle">${k + 1}</text>`;
  });
  s += `<path d="M${cx} ${cy - 9} L${cx + 3} ${cy - 3} L${cx + 9} ${cy - 3} L${cx + 4} ${cy + 1} L${cx + 6} ${cy + 8} L${cx} ${cy + 4} L${cx - 6} ${cy + 8} L${cx - 4} ${cy + 1} L${cx - 9} ${cy - 3} L${cx - 3} ${cy - 3} Z" fill="#fff" stroke="${ORANGE}" stroke-width="1"/>`;
  return s + '</svg>';
}

// ---------- avancement : état effectif, sauvegarde, contours ----------
function cleAv() { return `terrain-avancement-${S.site.id}`; }

function chargerSurcharges() {
  try { S.avSurc = JSON.parse(localStorage.getItem(cleAv()) || '{}') || {}; } catch { S.avSurc = {}; }
}

function etatDe(id, b) {
  if (S.avSurc[id]) return S.avSurc[id];
  const bat = b || (S.av.batiments || []).find((x) => x.id === id);
  return (bat && bat.etat) || 'generique';
}

function changerEtat(id, val) {
  S.avSurc[id] = val;
  try { localStorage.setItem(cleAv(), JSON.stringify(S.avSurc)); } catch { /* stockage plein ou bloqué */ }
  rebatirContours();
  const c = S.couches.find((x) => x.type === 'maillage' && x.objets);
  if (c) colorerVolumes(c);
  rendreAvancement();
  demander();
}

function rebatirContours() {
  if (S.grpAv) { scene.remove(S.grpAv); S.grpAv.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
  S.grpAv = new THREE.Group();
  for (const b of S.av.batiments || []) {
    if (!b.contour || b.contour.length < 3) continue;
    const pos = new Float32Array(b.contour.length * 3);
    b.contour.forEach(([x, y], k) => { pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = S.groundZ + 0.4; });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    S.grpAv.add(new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color: ETAT_HEX[etatDe(b.id, b)] || '#5f6368' })));
  }
  scene.add(S.grpAv);
}

// boîte englobante d'un bloc : d'après le maillage volumes si l'identifiant existe, sinon le contour, sinon le centre
function boiteBloc(b) {
  const vol = S.couches.find((c) => c.type === 'maillage' && c.objets && c.geom);
  const o = vol && vol.objets.find((x) => x.id === b.id);
  const min = new THREE.Vector3(Infinity, Infinity, Infinity), max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  if (o) {
    const P = vol.geom.attributes.position.array, ix = vol.geom.index.array;
    for (let f = o.debut_face; f < o.debut_face + o.nb_faces; f++) {
      for (let k = 0; k < 3; k++) {
        const v = ix[f * 3 + k];
        min.set(Math.min(min.x, P[v * 3]), Math.min(min.y, P[v * 3 + 1]), Math.min(min.z, P[v * 3 + 2]));
        max.set(Math.max(max.x, P[v * 3]), Math.max(max.y, P[v * 3 + 1]), Math.max(max.z, P[v * 3 + 2]));
      }
    }
  } else if (b.contour && b.contour.length >= 3) {
    const xs = b.contour.map((p) => p[0]), ys = b.contour.map((p) => p[1]);
    min.set(Math.min(...xs), Math.min(...ys), S.groundZ); max.set(Math.max(...xs), Math.max(...ys), S.groundZ + 3);
  } else {
    const [x, y] = b.centre || [0, 0];
    min.set(x - 5, y - 5, S.groundZ); max.set(x + 5, y + 5, S.groundZ + 3);
  }
  return new THREE.Box3(min, max);
}

function voirBloc(id) {
  const b = (S.av.batiments || []).find((x) => x.id === id);
  if (!b) return;
  S.selBat = id;
  const bo = boiteBloc(b);
  const c = bo.getCenter(new THREE.Vector3());
  const taille = Math.max(bo.max.x - bo.min.x, bo.max.y - bo.min.y, 10);
  metOv('bloc', new THREE.Box3Helper(bo, new THREE.Color(ORANGE)));
  animer({ tx: c.x, ty: c.y, tz: S.groundZ, dist: Math.max(40, taille * 2.2 / 0.728) }, 800);
  rendreAvancement();
}

function exporterAvancement() {
  const bats = (S.av.batiments || []).map((b) => ({ ...b, etat: etatDe(b.id, b) }));
  const sortie = { ...S.av, batiments: bats };
  const blob = new Blob([JSON.stringify(sortie, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `avancement-${S.site.id}.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ---------- voile (agrandir) ----------
// repli : vignette à afficher si la photo pleine taille ne se charge pas (404 du serveur)
function agrandir(src, legende, repli = '') {
  const voile = $('#voile');
  const img = voile.querySelector('img');
  const texte = voile.querySelector('p');
  img.onerror = null;
  if (repli) {
    img.onerror = () => {
      img.onerror = null;
      img.src = repli;
      texte.textContent = `${legende || ''} (version réduite : photo pleine taille indisponible)`;
    };
  }
  img.src = src;
  img.style.transform = '';
  S.zoomV = 1;
  texte.textContent = legende || '';
  voile.hidden = false;
}
function fermerVoile() { $('#voile').hidden = true; }

// ---------- événements des panneaux ----------
function brancherPanneaux() {
  $('#couches').addEventListener('change', (e) => {
    const cb = e.target.closest('input[type="checkbox"][data-c]');
    if (cb) activer(S.couches[Number(cb.dataset.c)], cb.checked);
  });
  $('#couches').addEventListener('input', (e) => {
    const r = e.target.closest('input[type="range"][data-r]');
    if (!r) return;
    const c = S.couches[Number(r.dataset.r)];
    c[r.dataset.quoi] = Number(r.value);
    if (c.type === 'maillage' || c.type === 'grille') {
      if (c.mat) { c.mat.opacity = c.op; c.mat.transparent = c.op < 1; c.mat.needsUpdate = true; }
    }
    demander();
  });
  $('#droite').addEventListener('click', (e) => {
    const t = e.target;
    const onglet = t.closest('[data-onglet]');
    if (onglet) { setOnglet(onglet.dataset.onglet); rendreOnglet(); return; }
    const chip = t.closest('[data-filtre]');
    if (chip) {
      const k = chip.dataset.filtre;
      if (S.filtres.has(k)) S.filtres.delete(k); else S.filtres.add(k);
      rendreImages();
      return;
    }
    const gr = t.closest('[data-grand]');
    if (gr && !gr.closest('.vignette')) { agrandir(gr.dataset.grand, gr.dataset.leg, gr.dataset.repli); return; }
    if (t.closest('[data-desel]')) { choisirPose(-1); return; }
    const im = t.closest('.vignette');
    if (im) {
      if (im.dataset.pose && S.poseParNom.has(im.dataset.pose)) {
        const nom = im.dataset.pose;
        choisirPose(S.poseParNom.get(nom));
        agrandir(urlPhoto(nom), im.dataset.titre, urlVignettePose(nom));
        return;
      }
      if (im.dataset.im) agrandir(im.dataset.im, im.dataset.titre);
      return;
    }
    const vue = t.closest('[data-vue]');
    if (vue) {
      const i = Number(vue.dataset.vue), nom = S.poses[i].nom, c = S.poses[i].c;
      choisirPose(i); voirPoint(c[0], c[1], rig.dist);
      agrandir(urlPhoto(nom), nom, urlVignettePose(nom));
      return;
    }
    if (t.closest('#effacer-cible')) { effacerCible(); return; }
    const voir = t.closest('[data-voir]');
    if (voir) { voirBloc(voir.dataset.voir); return; }
    if (t.closest('#export-av')) { exporterAvancement(); return; }
  });
  $('#droite').addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'filtre-etat') { S.etatFiltre = t.value; rendreAvancement(); return; }
    if (t.id === 'col-av') { S.colAv = t.checked; const c = S.couches.find((x) => x.type === 'maillage' && x.objets); if (c) colorerVolumes(c); return; }
    if (t.dataset.etat) changerEtat(t.dataset.etat, t.value);
  });
  $('#voile').addEventListener('click', (e) => { if (e.target.id === 'voile' || e.target.id === 'voile-fermer') fermerVoile(); });
  const vImg = $('#voile img');
  vImg.addEventListener('wheel', (e) => {
    e.preventDefault();
    S.zoomV = Math.min(8, Math.max(1, S.zoomV * Math.exp(-e.deltaY * 0.0015)));
    vImg.style.transform = `scale(${S.zoomV})`;
  }, { passive: false });
  $('#zone').addEventListener('change', (e) => { if (e.target.value) allerZone(e.target.value); else recentrer(); });
  for (const b of document.querySelectorAll('[data-mode]')) b.addEventListener('click', () => { const m = b.dataset.mode === '3d' ? 1 : 0; if (m !== Math.round(rig.e)) basculer(); });
  $('#b-recentrer').addEventListener('click', recentrer);
  $('#b-cible').addEventListener('click', toggleCible);
  document.querySelectorAll('[data-onglet]').forEach((b) => b.addEventListener('click', () => { setOnglet(b.dataset.onglet); rendreOnglet(); }));
  $('#b-gauche').addEventListener('click', () => $('#gauche').classList.toggle('replie'));
  $('#b-droite').addEventListener('click', () => $('#droite').classList.toggle('replie'));
  window.addEventListener('resize', dimensionner);
}

function effacerCible() {
  S.cible = null; S.vues = null;
  if (S.spCible) S.spCible.visible = false;
  S.spRangs.forEach((s) => { s.visible = false; });
  metOv('choisis', null);
  rendreOnglet();
  demander();
}

// ---------- démarrage ----------
async function demarrer(fichierForce) {
  const RAC = new URLSearchParams(location.search);
  const fichierSites = fichierForce || RAC.get('sites') || 'donnees/sites.json';
  const liste = await jsonUrl(new URL(fichierSites, location.href).href);
  const sites = Array.isArray(liste) ? liste : liste.sites;
  if (!sites || !sites.length) throw new Error('aucun site dans ' + fichierSites);
  S.site = sites.find((x) => x.id === RAC.get('site')) || sites[0];
  const dossier = S.site.dossier || `${S.site.id}/`;
  S.base = new URL(dossier, new URL(fichierSites, location.href)).href;
  try {
    S.man = await jsonUrl(S.base + 'manifeste.json');
  } catch (err) {
    // en ligne (GitHub Pages) les données réelles ne sont pas publiées : on bascule sur le site d'essai
    if (!fichierForce && !RAC.get('sites')) { S.essai = true; return demarrer('donnees/sites-essai.json'); }
    throw err;
  }
  S.photos = S.man.photos || ((S.man.couches || []).find(c => c.type === 'poses') || {}).photos || PHOTOS_DEFAUT;  // relatif au site, résolu par urlPhoto()
  document.title = `${S.man.titre || S.site.titre} · Visionneuse terrain`;
  $('#titre-site').textContent = S.man.titre || S.site.titre || S.site.id;
  const [av, im] = await Promise.all([
    jsonUrl(S.base + 'avancement.json').catch(() => ({ etats: Object.keys(ETAT_LIB), batiments: [] })),
    jsonUrl(S.base + 'images.json').catch(() => ({ images: [] })),
  ]);
  S.av = av; S.images = im.images || [];
  chargerSurcharges();
  // zones d'étude
  const zsel = $('#zone');
  for (const z of S.man.zones_etude || []) zsel.insertAdjacentHTML('beforeend', `<option value="${esc(z.id)}">${esc(z.titre)}</option>`);
  // tracé du drone (petit fichier) : chargé tout de suite pour la sélection des poses
  const pc = S.man.couches.find((c) => c.type === 'poses');
  if (pc) construirePoses(await jsonUrl(S.base + pc.fichier));
  construireCouches();
  rebatirContours();
  recentrer();
  rig.e = 1; setModeBouton('3d');
  dimensionner();
  if (window.matchMedia('(max-width: 860px)').matches) { $('#gauche').classList.add('replie'); $('#droite').classList.add('replie'); }
  brancherPanneaux();
  setOnglet('images'); rendreOnglet();
  setModeBouton('3d');
  // couches visibles par défaut : chargées une à une
  for (const c of S.couches) if (c.visible && c.type !== 'poses') activer(c, true);
  dire(S.essai ? 'Données réelles absentes ici : site d’essai affiché.' : '');
  demander();
}

// bouton 2D/3D et cible : état initial des libellés
setModeBouton('3d');
demarrer().catch((err) => {
  dire(`Impossible d'ouvrir le site : ${err.message || err}. Vérifiez donnees/sites.json ou ?site=… et ?sites=….`, true);
  console.error(err);
});
