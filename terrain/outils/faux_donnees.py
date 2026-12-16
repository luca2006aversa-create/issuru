# Génère un jeu de données FACTICES (site « essai ») pour tester la visionneuse terrain.
# Repère local en mètres (X est, Y nord, Z haut). Aucune position réelle, aucun GPS.
# Sortie : D:/Issuru/terrain/donnees/essai/ + D:/Issuru/terrain/donnees/sites-essai.json
# Usage : C:/Users/admin/AppData/Local/Programs/Python/Python312/python.exe D:/Issuru/terrain/outils/faux_donnees.py
import json, os
import numpy as np
from PIL import Image, ImageDraw

ICI = os.path.dirname(os.path.abspath(__file__))
RACINE = os.path.dirname(ICI)                       # D:/Issuru/terrain
DONN = os.path.join(RACINE, 'donnees')
DOS = os.path.join(DONN, 'essai')
for sous in ('vignettes', 'photos', 'img'):
    os.makedirs(os.path.join(DOS, sous), exist_ok=True)
rng = np.random.default_rng(7)
W, H, FX, FY, CX, CY = 1920, 1080, 1082.48, 1083.28, 960.0, 540.0
ZUP = np.array([0.0, 0.0, 1.0])


def ecrire(nom, octets):
    with open(os.path.join(DOS, nom), 'wb') as f:
        f.write(octets)


# ---------- poses : 3 vols en cercle, regard vers le centre
poses = []
for vol, rayon, alt, phase in (('v1', 90, 60, 0.0), ('v2', 70, 55, 0.4), ('v3', 110, 65, 0.9)):
    for k in range(24):
        a = phase + 2 * np.pi * k / 24
        C = np.array([rayon * np.cos(a), rayon * np.sin(a), alt + 2 * np.sin(3 * a)])
        f = np.array([0.0, 0.0, 2.0]) - C
        f /= np.linalg.norm(f)
        x = np.cross(f, ZUP); x /= np.linalg.norm(x)
        y = np.cross(f, x)                           # COLMAP : x droite, y bas, z avant
        poses.append({'nom': f'{vol}_{k:04d}.jpg', 'vol': vol, 'c': C, 'R': np.vstack([x, y, f])})
poses.sort(key=lambda p: p['nom'])
poses_json = {'camera': {'w': W, 'h': H, 'fx': FX, 'fy': FY, 'cx': CX, 'cy': CY},
              'poses': [{'nom': p['nom'], 'vol': p['vol'], 'c': [round(float(v), 3) for v in p['c']],
                         'R': [round(float(v), 6) for v in p['R'].ravel()]} for p in poses]}
with open(os.path.join(DOS, 'poses.json'), 'w', encoding='utf-8') as f:
    json.dump(poses_json, f)

# ---------- bâtiments factices (chacun = un objet du maillage volumes)
BOITES = [('b1', 27, 68, 16, 10, 9.0), ('b2', -40, 20, 12, 14, 6.0), ('b3', 60, -30, 20, 8, 12.0)]


def boite(cx, cy, lx, ly, h):
    x0, x1, y0, y1 = cx - lx / 2, cx + lx / 2, cy - ly / 2, cy + ly / 2
    faces = [
        [(x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0)],
        [(x0, y0, h), (x1, y0, h), (x1, y1, h), (x0, y1, h)],
        [(x0, y0, 0), (x1, y0, 0), (x1, y0, h), (x0, y0, h)],
        [(x1, y0, 0), (x1, y1, 0), (x1, y1, h), (x1, y0, h)],
        [(x1, y1, 0), (x0, y1, 0), (x0, y1, h), (x1, y1, h)],
        [(x0, y1, 0), (x0, y0, 0), (x0, y0, h), (x0, y1, h)],
    ]
    V, F = [], []
    for quad in faces:
        b = len(V)
        V.extend(quad)
        F.extend([(b, b + 1, b + 2), (b, b + 2, b + 3)])
    return V, F


# ---------- maillage « volumes » : 3 blocs, sommets non partagés entre objets
VV, FF, objets = [], [], []
for ident, cx, cy, lx, ly, h in BOITES:
    V, F = boite(cx, cy, lx, ly, h)
    base_v, base_f = len(VV), len(FF)
    VV.extend(V)
    FF.extend([(a + base_v, b + base_v, c + base_v) for a, b, c in F])
    objets.append({'id': ident, 'debut_face': base_f, 'nb_faces': len(F)})
VV = np.array(VV, np.float32)
FF = np.array(FF, np.uint32)
cols_v = np.zeros((len(VV), 3), np.uint8)
for k in range(len(VV)):
    t = 200 + int(rng.integers(-12, 12))
    cols_v[k] = (t, t - 6, t - 14)
vol_bin = VV.astype('<f4').tobytes() + cols_v.tobytes()
pad = (-len(vol_bin)) % 4
vol_bin += b'\x00' * pad + FF.astype('<u4').tobytes()
ecrire('volumes.bin', vol_bin)
n_vol_v, n_vol_f = len(VV), len(FF)

# ---------- surface du sol : grille 40 x 40 cases sur 300 m
N = 40
xs = np.linspace(-150, 150, N + 1)
SV = np.array([(x, y, 0.0) for y in xs for x in xs], np.float32)
SF = []
for j in range(N):
    for i in range(N):
        a = j * (N + 1) + i
        b, c, d = a + 1, a + (N + 1), a + (N + 1) + 1
        SF.extend([(a, c, b), (b, c, d)])
SF = np.array(SF, np.uint32)
cols_s = np.zeros((len(SV), 3), np.uint8)
for k in range(len(SV)):
    t = 105 + int(rng.integers(-10, 10))
    cols_s[k] = (t, t - 5, t - 16)
surf_bin = SV.astype('<f4').tobytes() + cols_s.tobytes()
surf_bin += b'\x00' * ((-len(surf_bin)) % 4) + SF.astype('<u4').tobytes()
ecrire('surface.bin', surf_bin)

# ---------- nuage de points : sol + toits + arbres
pts, cols = [], []
g = rng.uniform(-150, 150, (40000, 2))
pts.append(np.c_[g, rng.normal(0, 0.05, len(g))]); cols.append(np.tile([120, 115, 100], (len(g), 1)))
for ident, cx, cy, lx, ly, h in BOITES:
    t = np.c_[rng.uniform(cx - lx / 2, cx + lx / 2, 4000), rng.uniform(cy - ly / 2, cy + ly / 2, 4000), np.full(4000, h)]
    pts.append(t); cols.append(np.tile([200, 198, 188], (4000, 1)))
arbres = []
for _ in range(12):
    cx, cy = rng.uniform(-130, 130, 2)
    arbres.append(np.c_[cx + rng.normal(0, 3, 500), cy + rng.normal(0, 3, 500), 5 + rng.normal(0, 1.2, 500)])
arbres = np.vstack(arbres)
pts.append(arbres); cols.append(np.tile([80, 120, 70], (len(arbres), 1)))
P = np.vstack(pts).astype('<f4')
Cc = np.vstack(cols).astype(np.uint8)
ecrire('nuage.bin', P.tobytes() + Cc.tobytes())
n_nuage = len(P)

# ---------- grille îlot : 151 x 151 cases de 2 m, lignes = Y, colonnes = X
PAS, NXY, X0 = 2.0, 151, -150.0
Zg = np.zeros((NXY, NXY), np.float32)
Kg = np.ones((NXY, NXY), np.uint8)                   # 1 = sol
for ident, cx, cy, lx, ly, h in BOITES:
    xx = X0 + np.arange(NXY) * PAS
    mx = (xx >= cx - lx / 2) & (xx <= cx + lx / 2)
    my = (xx >= cy - ly / 2) & (xx <= cy + ly / 2)
    m = np.outer(my, mx)                             # [j(y), i(x)]
    Zg[m] = h; Kg[m] = 2
for _ in range(40):
    i, j = rng.integers(0, NXY, 2)
    if Kg[j, i] == 1:
        Zg[j, i] = 4.0; Kg[j, i] = 3
ecrire('grille.bin', Zg.astype('<f4').tobytes() + Kg.tobytes())

# ---------- avancement, images, vignettes et photos factices
avancement = {'etats': ['fait', 'en_cours', 'rate', 'a_faire', 'generique'], 'batiments': [
    {'id': 'b1', 'nom': 'Bâtiment 1', 'zone': 'ilot-nord', 'etat': 'en_cours', 'note': 'essai',
     'centre': [27, 68], 'contour': [[19, 63], [35, 63], [35, 73], [19, 73]]},
    {'id': 'b2', 'nom': 'Bâtiment 2', 'zone': 'ilot-nord', 'etat': 'a_faire', 'note': '', 'centre': [-40, 20]},
    {'id': 'b3', 'nom': 'Bâtiment 3', 'zone': 'hors', 'etat': 'fait', 'note': '', 'centre': [60, -30]},
    {'id': 'b4', 'nom': 'Hangar sans volume', 'zone': 'hors', 'etat': 'rate', 'note': 'pas de volume', 'centre': [-80, -90],
     'contour': [[-85, -95], [-75, -95], [-75, -85], [-85, -85]]}]}
with open(os.path.join(DOS, 'avancement.json'), 'w', encoding='utf-8') as f:
    json.dump(avancement, f, ensure_ascii=False, indent=1)

COULEURS = [(70, 90, 120), (120, 100, 70), (80, 110, 80), (110, 80, 90), (90, 90, 90), (60, 100, 110)]


def image_factice(chemin, largeur, hauteur, titre, couleur):
    im = Image.new('RGB', (largeur, hauteur), couleur)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, largeur - 1, hauteur - 1], outline=(255, 255, 255), width=2)
    d.text((12, 12), titre, fill=(255, 255, 255))
    im.save(chemin, 'JPEG', quality=80)


images = []
for k, (nom, typ) in enumerate([('etude-1', 'etude'), ('etude-2', 'etude'), ('prof-1', 'profondeur'), ('capture-1', 'capture')]):
    image_factice(os.path.join(DOS, 'img', nom + '.jpg'), 640, 360, nom, COULEURS[k])
    images.append({'titre': nom, 'url': f'donnees/essai/img/{nom}.jpg', 'type': typ, 'etape': str(k + 1)})
for p in poses:
    image_factice(os.path.join(DOS, 'photos', p['nom']), 960, 540, p['nom'], COULEURS[len(p['vol']) + int(p['nom'][3]) % 5])
    image_factice(os.path.join(DOS, 'vignettes', p['nom']), 320, 180, p['nom'], COULEURS[int(p['nom'][1]) % 6])
for p in poses[::12]:
    images.append({'titre': f"Photo {p['nom']}", 'type': 'photo', 'pose': p['nom']})
with open(os.path.join(DOS, 'images.json'), 'w', encoding='utf-8') as f:
    json.dump({'images': images}, f, ensure_ascii=False, indent=1)

# ---------- manifeste
tous = np.array([p['c'] for p in poses])
xmin = min(tous[:, 0].min(), -150); xmax = max(tous[:, 0].max(), 150)
ymin = min(tous[:, 1].min(), -150); ymax = max(tous[:, 1].max(), 150)
manifeste = {
    'site': 'essai', 'titre': 'Site d essai (factice)', 'repere': 'metres locaux, X est, Y nord, Z haut',
    'emprise': [round(xmin, 1), round(ymin, 1), round(xmax, 1), round(ymax, 1)],
    'photos': 'photos/',
    'zones_etude': [{'id': 'ilot-nord', 'titre': 'Îlot nord', 'centre': [27, 68], 'emprise': [17, 58, 37, 78]},
                    {'id': 'bas', 'titre': 'Bas du site', 'centre': [0, -100], 'emprise': [-60, -120, 60, -80]}],
    'couches': [
        {'id': 'drone', 'titre': 'Tracé du drone', 'groupe': 'drone', 'type': 'poses', 'fichier': 'poses.json',
         'n': len(poses), 'visible_defaut': True},
        {'id': 'nuage', 'titre': 'Nuage de points', 'groupe': 'nuage', 'type': 'nuage', 'fichier': 'nuage.bin',
         'n': n_nuage, 'taille_point': 0.35, 'visible_defaut': True},
        {'id': 'surface', 'titre': 'Surface du sol', 'groupe': 'surface', 'type': 'maillage', 'fichier': 'surface.bin',
         'nv': int(len(SV)), 'nf': int(len(SF)), 'couleurs': True, 'visible_defaut': False},
        {'id': 'volumes', 'titre': 'Blocs (essai)', 'groupe': 'volumes', 'type': 'maillage', 'fichier': 'volumes.bin',
         'nv': n_vol_v, 'nf': n_vol_f, 'couleurs': True, 'objets': objets, 'visible_defaut': True},
        {'id': 'grille', 'titre': 'Grille îlot nord (essai)', 'groupe': 'etude', 'type': 'grille', 'fichier': 'grille.bin',
         'n': NXY * NXY, 'x0': X0, 'y0': X0, 'pas': PAS, 'nx': NXY, 'ny': NXY, 'visible_defaut': False},
    ],
}
with open(os.path.join(DOS, 'manifeste.json'), 'w', encoding='utf-8') as f:
    json.dump(manifeste, f, ensure_ascii=False, indent=1)

with open(os.path.join(DONN, 'sites-essai.json'), 'w', encoding='utf-8') as f:
    json.dump({'sites': [{'id': 'essai', 'titre': 'Site d essai (factice)', 'dossier': 'essai/'}]}, f, ensure_ascii=False, indent=1)
print('essai ok :', len(poses), 'poses,', n_nuage, 'points,', len(SV), 'sommets surface,', n_vol_v, 'sommets volumes, grille', NXY, 'x', NXY)
