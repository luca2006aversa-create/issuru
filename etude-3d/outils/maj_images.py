# Copie les images citées dans etapes.json depuis le dossier d'étude vers etude-3d/img/ (réduites à 1600 px, JPEG 82).
# À relancer après chaque nouvelle capture : python outils/maj_images.py
import json, os
from PIL import Image
ICI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
E = json.load(open(os.path.join(ICI, 'etapes.json'), encoding='utf-8'))
os.makedirs(os.path.join(ICI, 'img'), exist_ok=True)
for et in E['etapes']:
    for n in et['images']:
        src = next((os.path.join(E['dossier'], n + x) for x in ('.jpg', '.png') if os.path.exists(os.path.join(E['dossier'], n + x))), None)
        if not src: print('absente', n); continue
        im = Image.open(src).convert('RGB'); im.thumbnail((1600, 1600)); im.save(os.path.join(ICI, 'img', n + '.jpg'), quality=82)
print('ok', len(os.listdir(os.path.join(ICI, 'img'))), 'images')
