# -*- coding: utf-8 -*-
"""Prépare les données de la visionneuse terrain (site S5) dans D:/Issuru/terrain/donnees/s5/.

Lancement (Python système, pas d'installation) :
    C:/Users/admin/AppData/Local/Programs/Python/Python312/python.exe D:/Issuru/terrain/outils/preparer.py

Relançable : chaque sortie est réécrite à l'identique (même graine aléatoire).
Lit seulement les dossiers de D:/Issuru/scans/ (jamais d'écriture dedans).
Ne lit jamais les fichiers origine-* ni *.local.txt (coordonnées GPS).
"""
import os, sys, json, re, shutil, subprocess, tempfile, time
import numpy as np
from PIL import Image

SCANS = 'D:/Issuru/scans/'
S5 = SCANS + '2026-12-14_site-s5/photo-maillage/'
PATE = S5 + 'pate-nord/'
COMPLET = SCANS + '2026-12-14_site-s5-complet/'
ISSURU = 'D:/Issuru/'
TERRAIN = ISSURU + 'terrain/'
OUT = TERRAIN + 'donnees/s5/'
BLENDER = 'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe'
EXPORT_BLENDER = TERRAIN + 'outils/exporter_maquette_blender.py'
MAQUETTE = S5 + 'assemblage/site-s5-maquette.blend'
ETAT_ETAPES = ISSURU + 'etude-3d/etapes.json'
ETUDE_IMG = ISSURU + 'etude-3d/img/'
GRAINE = 20261216

ETATS = ["fait", "en_cours", "rate", "a_faire", "generique"]
ZONE_LOT_E = (35.0, -205.0, 185.0, -15.0)   # bande est, lot E (x0, y0, x1, y1)

os.makedirs(OUT, exist_ok=True)
for sous in ('vignettes', 'photos', 'captures', 'profondeur'):
    os.makedirs(OUT + sous, exist_ok=True)

RAPPORT = []  # lignes du résumé
def note(s):
    print(s)
    RAPPORT.append(s)

def taille_mo(p):
    return round(os.path.getsize(p) / 1e6, 2)

def ecrire(chemin, octets):
    with open(chemin, 'wb') as f:
        f.write(octets)

# ---------------------------------------------------------------- PLY générique
TYPES = {'float': '<f4', 'float32': '<f4', 'double': '<f8', 'float64': '<f8',
         'uchar': 'u1', 'uint8': 'u1', 'char': 'i1', 'int8': 'i1',
         'ushort': '<u2', 'uint16': '<u2', 'short': '<i2', 'int16': '<i2',
         'uint': '<u4', 'uint32': '<u4', 'int': '<i4', 'int32': '<i4'}

def lire_ply(chemin, avec_faces=True):
    """Lit un PLY binaire little endian. Renvoie (sommets structurés, faces Nx3 int64 ou None)."""
    buf = np.fromfile(chemin, dtype=np.uint8)
    fin = buf[:20000].tobytes().index(b'end_header\n') + len(b'end_header\n')
    lignes = buf[:fin].tobytes().decode('latin1').splitlines()
    assert 'binary_little_endian' in lignes[1], chemin
    elements, courant = [], None
    for l in lignes[2:]:
        t = l.split()
        if not t or t[0] in ('comment', 'ply', 'format', 'end_header'):
            continue
        if t[0] == 'element':
            courant = {'nom': t[1], 'n': int(t[2]), 'props': []}
            elements.append(courant)
        elif t[0] == 'property':
            if t[1] == 'list':
                courant['props'].append(('liste', TYPES[t[2]], TYPES[t[3]], t[4]))
            else:
                courant['props'].append((TYPES[t[1]], t[2]))
    sommets = [e for e in elements if e['nom'] == 'vertex'][0]
    dt_v = np.dtype([(p[1], p[0]) for p in sommets['props']])
    V = np.frombuffer(buf, dtype=dt_v, count=sommets['n'], offset=fin)
    F = None
    if avec_faces and any(e['nom'] == 'face' for e in elements):
        face = [e for e in elements if e['nom'] == 'face'][0]
        _, ct, it, _ = face['props'][0]
        dt_f = np.dtype([('c', ct), ('i', it, (3,))])
        debut = fin + dt_v.itemsize * sommets['n']
        # uniquement des triangles (vérifié ci-dessous)
        Fb = np.frombuffer(buf, dtype=dt_f, count=face['n'], offset=debut)
        assert (Fb['c'] == 3).all(), 'faces non triangulaires : ' + chemin
        F = Fb['i'].astype(np.int64)
    return V, F

def ecrire_maillage(chemin, pos, faces, cols=None):
    """Format maillage du contrat : positions f32, couleurs u8 (optionnel), padding 4 octets, indices u32."""
    P = np.ascontiguousarray(pos, dtype='<f4')
    morceaux = [P.tobytes()]
    if cols is not None:
        C = np.ascontiguousarray(cols, dtype=np.uint8)
        morceaux.append(C.tobytes())
        morceaux.append(b'\x00' * ((-C.nbytes) % 4))
    I = np.ascontiguousarray(faces, dtype='<u4')
    morceaux.append(I.tobytes())
    ecrire(chemin, b''.join(morceaux))

def ecrire_nuage(chemin, xyz, rgb):
    ecrire(chemin, np.ascontiguousarray(xyz, dtype='<f4').tobytes() + np.ascontiguousarray(rgb, dtype=np.uint8).tobytes())

def dz_sur_sol(P, G):
    """Écart hauteur nuage - grille, sur les cellules « sol » (K=1). Sert de contrôle de repère."""
    Z, K, x0, y0, p = G
    ny, nx = Z.shape
    jx = np.floor((P[:, 0] - x0) / p).astype(int); jy = np.floor((P[:, 1] - y0) / p).astype(int)
    m = (jx >= 0) & (jx < nx) & (jy >= 0) & (jy < ny)
    s = m.copy(); s[m] = K[jy[m], jx[m]] == 1
    if s.sum() == 0:
        return None, 0
    d = P[s, 2] - Z[jy[s], jx[s]]
    return round(float(np.median(d)), 2), int(s.sum())

G = np.load(PATE + 'grille.npz')
GRILLE = (np.nan_to_num(G['Z']).astype(np.float64), G['K'], float(G['x0']), float(G['y0']), float(G['pas']))
Zg, Kg, gx0, gy0, gpas = GRILLE
NY, NX = Zg.shape
EMPRISE_ILOT = [gx0, gy0, gx0 + NX * gpas, gy0 + NY * gpas]

couches = []

# ---------------------------------------------------------------- 1. poses (drone)
def lire_camera():
    for l in open(S5 + 'txt/cameras.txt', encoding='utf-8'):
        if l.strip() and not l.startswith('#'):
            p = l.split()
            return dict(w=int(p[2]), h=int(p[3]), fx=float(p[4]), fy=float(p[5]), cx=float(p[6]), cy=float(p[7]))

def lire_poses():
    poses = []
    for l in open(S5 + 'txt/images.txt', encoding='utf-8'):
        if l.startswith('#') or not l.strip():
            continue
        p = l.split()
        if len(p) != 10:
            continue  # ligne des points 2D
        w, x, y, z = (float(v) for v in p[1:5])
        t = np.array([float(v) for v in p[5:8]])
        R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        C = -R.T @ t
        poses.append({'nom': p[9], 'vol': p[9].split('_')[0], 'c': [round(float(v), 3) for v in C],
                      'R': [round(float(v), 9) for v in R.ravel()]})
    poses.sort(key=lambda q: q['nom'])
    return poses

POSES = lire_poses()
CAM = lire_camera()
assert len(POSES) == 446, len(POSES)
for q in POSES:
    assert os.path.exists(S5 + 'dense/images/' + q['nom']), q['nom']
    cible = OUT + 'vignettes/' + q['nom']
    if not os.path.exists(cible):
        im = Image.open(S5 + 'dense/images/' + q['nom']).convert('RGB')
        h = round(im.height * 320 / im.width)
        im.resize((320, h), Image.LANCZOS).save(cible, quality=75)
    grand = OUT + 'photos/' + q['nom']  # copie 1280 px : le serveur Issuru ne sert pas les photos brutes de scans/ (choix voulu)
    if not os.path.exists(grand):
        im = Image.open(S5 + 'dense/images/' + q['nom']).convert('RGB')
        im.resize((1280, round(im.height * 1280 / im.width)), Image.LANCZOS).save(grand, quality=82)
json.dump({'camera': {'w': CAM['w'], 'h': CAM['h'], 'fx': CAM['fx'], 'fy': CAM['fy'], 'cx': CAM['cx'], 'cy': CAM['cy']},
           'poses': POSES}, open(OUT + 'poses.json', 'w', encoding='utf-8'), ensure_ascii=False)
CENTRES = np.array([q['c'] for q in POSES])
couches.append({'id': 'poses', 'titre': 'Tracé du drone (446 photos)', 'groupe': 'drone', 'type': 'poses',
                'fichier': 'poses.json', 'n': len(POSES), 'vols': ['v1', 'v2', 'v3'],
                'photos': 'photos/', 'vignettes': 'vignettes/',
                'visible_defaut': True})
note('1. poses : %d photos, vignettes OK' % len(POSES))

# ---------------------------------------------------------------- 2. nuage complet (allégé)
V, _ = lire_ply(COMPLET + 'nuage.ply', avec_faces=False)
n_tot = len(V)
xyz_all_min = np.array([V['x'].min(), V['y'].min(), V['z'].min()], float)
xyz_all_max = np.array([V['x'].max(), V['y'].max(), V['z'].max()], float)
rng = np.random.default_rng(GRAINE)
idx = np.sort(rng.choice(n_tot, size=1_200_000, replace=False))
XYZ_NUAGE = np.c_[V['x'][idx], V['y'][idx], V['z'][idx]].astype(np.float32)
RGB_NUAGE = np.c_[V['red'][idx], V['green'][idx], V['blue'][idx]].astype(np.uint8)
del V
ecrire_nuage(OUT + 'nuage.bin', XYZ_NUAGE, RGB_NUAGE)
couches.append({'id': 'nuage', 'titre': 'Nuage de points (site complet, allégé)', 'groupe': 'nuage', 'type': 'nuage',
                'fichier': 'nuage.bin', 'n': len(XYZ_NUAGE), 'taille_point': 0.12, 'couleur': 'reelle',
                'visible_defaut': True})
# contrôle de repère : nuage (sous-échantillon) contre la grille, sur le sol
dz_nuage, n_dz = dz_sur_sol(XYZ_NUAGE.astype(float), (Zg, Kg, gx0, gy0, gpas))
note('2. nuage : %d points sur %d ; repère : écart médian sol-grille %s m (%s pts sol)' % (len(XYZ_NUAGE), n_tot, dz_nuage, n_dz))

# ---------------------------------------------------------------- 3. nuage par classes (allégé)
CLASSES = [  # fichier, quota, nom affiché, couleur (RVB)
    ('points-batiments.ply', 200_000, 'Bâtiments', (230, 150, 80)),
    ('points-arbres-vegetation.ply', 200_000, 'Arbres et végétation', (70, 150, 80)),
    ('points-sol.ply', 120_000, 'Sol', (150, 130, 100)),
    ('points-champs-espaces-verts.ply', 60_000, 'Champs et espaces verts', (170, 200, 100)),
    ('points-eau.ply', 10_000, 'Eau', (70, 140, 210)),
]
xs, cs, legende = [], [], []
for fichier, quota, titre, couleur in CLASSES:
    V, _ = lire_ply(COMPLET + 'blender/' + fichier, avec_faces=False)
    n = len(V)
    k = min(quota, n)
    ii = np.sort(np.random.default_rng(GRAINE + n % 97).choice(n, size=k, replace=False))
    xs.append(np.c_[V['x'][ii], V['y'][ii], V['z'][ii]].astype(np.float32))
    cs.append(np.tile(np.array(couleur, np.uint8), (k, 1)))
    legende.append({'titre': titre, 'couleur': list(couleur), 'n': int(k), 'nombre_total': int(n)})
    del V
XYZ_CL = np.concatenate(xs); RGB_CL = np.concatenate(cs)
ecrire_nuage(OUT + 'nuage-classes.bin', XYZ_CL, RGB_CL)
couches.append({'id': 'nuage-classes', 'titre': 'Nuage par classes (couleur plate)', 'groupe': 'nuage', 'type': 'nuage',
                'fichier': 'nuage-classes.bin', 'n': len(XYZ_CL), 'taille_point': 0.15, 'couleur': 'classe',
                'legende': legende, 'visible_defaut': False})
note('3. nuage-classes : %d points (5 classes)' % len(XYZ_CL))

# ---------------------------------------------------------------- 4. terrain (maillage)
Vt, Ft = lire_ply(S5 + 'assemblage/terrain.ply')
POS_T = np.c_[Vt['x'], Vt['y'], Vt['z']]
ecrire_maillage(OUT + 'terrain.bin', POS_T, Ft.astype(np.uint32), None)
couches.append({'id': 'terrain', 'titre': 'Terrain (maillage MNT)', 'groupe': 'surface', 'type': 'maillage',
                'fichier': 'terrain.bin', 'nv': len(POS_T), 'nf': len(Ft), 'couleurs': False,
                'couleur_plate': [122, 140, 110], 'n': len(POS_T), 'visible_defaut': False})
note('4a. terrain : %d sommets, %d faces' % (len(POS_T), len(Ft)))

# ---------------------------------------------------------------- 5. surfaces détaillées
def surface(id_, titre, fichier_src, fichier_sortie):
    Vs, Fs = lire_ply(fichier_src)
    pos = np.c_[Vs['x'], Vs['y'], Vs['z']]
    cols = np.c_[Vs['red'], Vs['green'], Vs['blue']]
    ecrire_maillage(OUT + fichier_sortie, pos, Fs.astype(np.uint32), cols)
    couches.append({'id': id_, 'titre': titre, 'groupe': 'surface', 'type': 'maillage', 'fichier': fichier_sortie,
                    'nv': len(pos), 'nf': len(Fs), 'couleurs': True, 'n': len(pos), 'visible_defaut': False})
    note('5. %s : %d sommets, %d faces, %s Mo' % (id_, len(pos), len(Fs), taille_mo(OUT + fichier_sortie)))
    return pos

surface('surfaces-temple', 'Temple (surface colorée v2)', S5 + 'temple-v2.ply', 'surfaces-temple.bin')
surface('surfaces-ta', 'Maisons du temple (modèle TA, surface colorée)', S5 + 'modele-ta.ply', 'surfaces-ta.bin')

# ---------------------------------------------------------------- 6. volumes (maquette Blender)
def trouver_blender_lock():
    verrou = S5 + 'assemblage/blender.lock'
    attente = 0
    while os.path.exists(verrou) and attente < 600:
        time.sleep(30); attente += 30
    if os.path.exists(verrou):
        raise SystemExit('blender.lock encore présent après 10 min : arrêt')

trouver_blender_lock()
tmp = tempfile.mkdtemp(prefix='issuru-terrain-')
try:
    copie = os.path.join(tmp, 'maquette.blend')
    shutil.copy2(MAQUETTE, copie)   # lecture seule de la source
    bin_tmp = os.path.join(tmp, 'volumes.bin'); json_tmp = os.path.join(tmp, 'volumes.json')
    r = subprocess.run([BLENDER, '-b', copie, '--factory-startup', '--python', EXPORT_BLENDER, '--', bin_tmp, json_tmp],
                       capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=900)
    if r.returncode != 0 or not os.path.exists(json_tmp):
        raise SystemExit('export Blender échoué : ' + r.stderr[-800:])
    shutil.copy2(bin_tmp, OUT + 'volumes.bin')
    meta = json.load(open(json_tmp, encoding='utf-8'))
finally:
    shutil.rmtree(tmp, ignore_errors=True)

nv, nf = meta['nv'], meta['nf']
brut = np.fromfile(OUT + 'volumes.bin', dtype=np.uint8)
POS_V = brut[:nv * 12].view('<f4').reshape(-1, 3)
pad = (-(nv * 3)) % 4
debut_idx = nv * 12 + nv * 3 + pad
FACES_V = brut[debut_idx:debut_idx + nf * 12].view('<u4').reshape(-1, 3).astype(np.int64)
assert len(brut) == debut_idx + nf * 12, 'taille volumes.bin inattendue'

# bboxes par objet (centre et emprise) pour l'avancement
ZONE_PAR_OBJET = {o['id']: o.get('zone', '') for o in meta['objets']}
objets_out, batiments = [], []
ESTAMPE_ZONE = {'Zone A': 'A', 'Zone B': 'B', 'Zone C': 'C', 'Zone D': 'D'}
for o in meta['objets']:
    d0, nb = o['debut_face'], o['nb_faces']
    ids = np.unique(FACES_V[d0:d0 + nb])
    P = POS_V[ids]
    bmin, bmax = P.min(0), P.max(0)
    centre = [round(float((bmin[0] + bmax[0]) / 2), 2), round(float((bmin[1] + bmax[1]) / 2), 2)]
    objets_out.append({'id': o['id'], 'debut_face': d0, 'nb_faces': nb, 'zone': o['zone'], 'couleur': o['couleur']})

    nom = o['id']; zone = o['zone']
    if re.match(r'(arbre|houppier|touffe|plant)', nom):
        etat, note_ = 'generique', 'végétation (volume simple)'
    elif zone == 'Bâtiments génériques (blocs)' or re.match(r'G\d{3}', nom):
        etat, note_ = 'generique', 'bloc générique : à refaire bâtiment par bâtiment'
    elif zone.startswith('Lot E'):
        etat, note_ = 'fait', 'lot E, bande est (toit par toit)'
    elif zone in ESTAMPE_ZONE:
        etat, note_ = 'fait', 'zone %s, compte rendu du 16/12' % ESTAMPE_ZONE[zone]
    elif zone.startswith('Maisons est') or zone == 'Temple':
        etat, note_ = 'fait', 'temple et maisons (maisons-ta)'
    else:
        etat, note_ = 'generique', 'à vérifier'
    batiments.append({'id': nom, 'nom': nom, 'zone': zone, 'etat': etat, 'note': note_,
                      'centre': centre, 'batiment': nom.split('_')[0]})

# taches manquantes (manques.json) : bâti vu dans le nuage et absent de la maquette
M = json.load(open(S5 + 'assemblage/manques.json', encoding='utf-8'))
for t in M['taches']:
    x, y = float(t['x']), float(t['y'])
    dans_lot_e = ZONE_LOT_E[0] <= x <= ZONE_LOT_E[2] and ZONE_LOT_E[1] <= y <= ZONE_LOT_E[3]
    if dans_lot_e:
        etat, note_ = 'en_cours', 'dans la bande est (lot E) : à vérifier sur la maquette'
    else:
        etat, note_ = 'a_faire', 'bâti vu dans le nuage, absent de la maquette (%s m²)' % t.get('aire_m2')
    batiments.append({'id': 'manque-%03d' % int(t['n']), 'nom': 'Tache manquante %s' % t['n'], 'zone': 'manques',
                      'etat': etat, 'note': note_, 'centre': [round(x, 2), round(y, 2)]})

avancement = {'etats': ETATS,
              'note': 'État de départ déduit des comptes rendus du 16/12. Aucun bâtiment marqué « raté » : aucun échec '
                      'signalé dans les sources. Les changements faits dans la visionneuse sont à garder à part (JSON local).',
              'batiments': batiments}
json.dump(avancement, open(OUT + 'avancement.json', 'w', encoding='utf-8'), ensure_ascii=False)
compte = {e: sum(1 for b in batiments if b['etat'] == e) for e in ETATS}
couleurs_volumes = np.array([o['couleur'] for o in meta['objets']], dtype=np.uint8)
# couleur par sommet : celle de l'objet (repris dans le fichier)
bornes_v = [POS_V.min(0).tolist(), POS_V.max(0).tolist()]
couches.append({'id': 'volumes', 'titre': 'Volumes (maquette assemblée)', 'groupe': 'volumes', 'type': 'maillage',
                'fichier': 'volumes.bin', 'nv': nv, 'nf': nf, 'couleurs': True, 'n': nv,
                'objets': objets_out, 'fichier_avancement': 'avancement.json', 'visible_defaut': True})
note('6. volumes : %d objets, %d sommets, %d faces, %s Mo ; bornes %s' % (len(objets_out), nv, nf, taille_mo(OUT + 'volumes.bin'), bornes_v))
note('   avancement : %s' % compte)

# ---------------------------------------------------------------- 7. îlot nord : grille + nuages IA
Zc = np.where(G['vide'], 0.0, Zg).astype('<f4')
Kc = np.where(G['vide'], 0, Kg).astype(np.uint8)
ecrire(OUT + 'grille-ilot-nord.bin', Zc.tobytes() + Kc.tobytes())
couches.append({'id': 'ilot-nord', 'titre': 'Îlot nord · hauteurs (cases de 25 cm)', 'groupe': 'etude', 'type': 'grille',
                'fichier': 'grille-ilot-nord.bin', 'x0': gx0, 'y0': gy0, 'pas': gpas, 'nx': NX, 'ny': NY,
                'n': NX * NY, 'classes': {'0': 'rien', '1': 'sol', '2': 'bâti', '3': 'végétation'}, 'visible_defaut': False})
note('7a. grille îlot nord : %dx%d cases, %s Mo' % (NX, NY, taille_mo(OUT + 'grille-ilot-nord.bin')))

VG = np.load(PATE + 'ia/vggt-12-recale.npz')
XV = VG['X'].reshape(-1, 3).astype(np.float32); CV = VG['col'].reshape(-1, 3).astype(np.uint8)
ok = np.isfinite(XV).all(1)
XV, CV = XV[ok], CV[ok]
ecrire_nuage(OUT + 'vggt-12.bin', XV, CV)
dz_v, n_v = dz_sur_sol(XV.astype(float), (Zg, Kg, gx0, gy0, gpas))
couches.append({'id': 'vggt', 'titre': 'IA VGGT (12 photos)', 'groupe': 'etude', 'type': 'nuage', 'fichier': 'vggt-12.bin',
                'n': len(XV), 'taille_point': 0.08, 'couleur': 'reelle', 'visible_defaut': False})
note('7b. VGGT 12 photos : %d points ; repère : écart médian sol-grille %s m (%s pts sol)' % (len(XV), dz_v, n_v))

DP = np.load(PATE + 'ia/v2_0140.npz')
XD = DP['X'][::3, ::3].reshape(-1, 3).astype(np.float32)
CD = DP['col'][::3, ::3].reshape(-1, 3).astype(np.uint8)
ok = np.isfinite(XD).all(1)
XD, CD = XD[ok], CD[ok]
ecrire_nuage(OUT + 'profondeur-v2_0140.bin', XD, CD)
dz_d, n_d = dz_sur_sol(XD.astype(float), (Zg, Kg, gx0, gy0, gpas))
couches.append({'id': 'profondeur-v2_0140', 'titre': 'Carte de profondeur IA v2_0140', 'groupe': 'etude', 'type': 'nuage',
                'fichier': 'profondeur-v2_0140.bin', 'n': len(XD), 'taille_point': 0.05, 'couleur': 'reelle',
                'pose': 'v2_0140.jpg', 'visible_defaut': False,
                # contrôle de repère : écart médian au sol trop grand = à ne pas prendre pour acquis
                'avertissement': None if (dz_d is not None and abs(dz_d) < 0.5)
                else 'Repère non validé : écart médian au sol de %s m contre la grille' % dz_d})
note('7c. profondeur v2_0140 : %d points (1 pixel sur 9) ; repère : écart médian sol-grille %s m (%s pts sol)' % (len(XD), dz_d, n_d))

# image de profondeur colorée (gris : proche = clair), en 960 px de large
d = DP['d'].astype(np.float64)
lo, hi = np.percentile(d, 2), np.percentile(d, 98)
gris = (255 * (1 - np.clip((d - lo) / (hi - lo), 0, 1))).astype(np.uint8)
Image.fromarray(gris).convert('RGB').resize((960, round(gris.shape[0] * 960 / gris.shape[1])), Image.LANCZOS) \
    .save(OUT + 'profondeur/v2_0140.jpg', quality=82)

# ---------------------------------------------------------------- 8. images (étude, profondeur, captures)
images = []
etapes = json.load(open(ETAT_ETAPES, encoding='utf-8'))['etapes']
nom_vers_etape = {}
for i, e in enumerate(etapes, 1):
    for im in e.get('images', []):
        nom_vers_etape[im] = (i, e['titre'])
for f in sorted(os.listdir(ETUDE_IMG)):
    stem = os.path.splitext(f)[0]
    etape, titre = nom_vers_etape.get(stem, (None, stem.replace('-', ' ')))
    type_ = 'profondeur' if 'profondeur' in f else 'etude'
    entree = {'titre': titre, 'url': '/etude-3d/img/' + f, 'type': type_}
    if etape:
        entree['etape'] = etape
    images.append(entree)

for f in sorted(glob_f for glob_f in os.listdir(PATE) if glob_f.startswith('capture-') and glob_f.endswith('.jpg')):
    im = Image.open(PATE + f).convert('RGB')
    if im.width > 1600:
        im = im.resize((1600, round(im.height * 1600 / im.width)), Image.LANCZOS)
    im.save(OUT + 'captures/' + f, quality=82)
    m = re.search(r'(v\d)_(\d{4})', f)
    entree = {'titre': 'Capture ' + f[8:-4].replace('-', ' '), 'url': 'captures/' + f, 'type': 'capture'}
    if m:
        entree['pose'] = '%s_%s.jpg' % (m.group(1), m.group(2))
    images.append(entree)

images.append({'titre': 'Carte de profondeur IA v2_0140', 'url': 'profondeur/v2_0140.jpg', 'type': 'profondeur',
               'pose': 'v2_0140.jpg'})
json.dump({'images': images}, open(OUT + 'images.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
note('8. images : %d entrées (étude, profondeur, captures)' % len(images))

# ---------------------------------------------------------------- 9. manifeste et index des sites
nuage_bounds = [xyz_all_min[0], xyz_all_min[1], xyz_all_max[0], xyz_all_max[1]]
cam_bounds = [CENTRES[:, 0].min(), CENTRES[:, 1].min(), CENTRES[:, 0].max(), CENTRES[:, 1].max()]
# emprise = zone survolée par le drone + 15 % : les points isolés très loin (ciel, reflets) ne doivent pas élargir le cadrage
_mx, _my = 0.15 * (cam_bounds[2] - cam_bounds[0]), 0.15 * (cam_bounds[3] - cam_bounds[1])
emprise = [round(float(cam_bounds[0] - _mx), 1), round(float(cam_bounds[1] - _my), 1),
           round(float(cam_bounds[2] + _mx), 1), round(float(cam_bounds[3] + _my), 1)]
manifeste = {'site': 's5', 'titre': 'Site S5', 'repere': 'metres locaux, X est, Y nord, Z haut',
             'emprise': emprise,
             'zones_etude': [{'id': 'ilot-nord', 'titre': 'Îlot nord', 'centre': [27, 68],
                              'emprise': [round(v, 2) for v in EMPRISE_ILOT]}],
             'couches': couches,
             'fichiers': {'images': 'images.json', 'avancement': 'avancement.json'}}
json.dump(manifeste, open(OUT + 'manifeste.json', 'w', encoding='utf-8'), ensure_ascii=False)
json.dump({'sites': [{'id': 's5', 'titre': 'Site S5', 'manifeste': 'donnees/s5/manifeste.json'}]},
          open(TERRAIN + 'donnees/sites.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
note('9. manifeste : emprise %s, %d couches' % (emprise, len(couches)))

# ---------------------------------------------------------------- résumé
print('--- fichiers ---')
for c in couches:
    p = OUT + c['fichier']
    print('%-18s %-30s %8.2f Mo  n=%s' % (c['id'], c['fichier'], taille_mo(p), c.get('n')))
tot = sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(OUT) for f in fs)
print('total donnees/s5 : %.1f Mo' % (tot / 1e6))
