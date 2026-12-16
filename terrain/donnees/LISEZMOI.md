# Données du site S5 (visionneuse terrain)

Dossier `donnees/s5/` : données lourdes et privées, générées par `outils/preparer.py` (ne pas mettre en ligne sans accord).

## Fichiers
- `manifeste.json` : liste des couches (titre, groupe, type, fichier, nombre, visible par défaut), emprise, zone d'étude `ilot-nord`.
- `poses.json` : 446 poses caméra du drone (centre C et matrice R monde → caméra), par vol v1/v2/v3.
- `vignettes/` : miniatures 320 px des photos drone.
- `nuage.bin` : nuage complet allégé (1,2 M de points sur 7,5 M), couleurs réelles.
- `nuage-classes.bin` : nuage par classes (bâtiments, arbres, sol, champs, eau), couleur plate.
- `terrain.bin` : maillage du terrain (MNT), gris-vert.
- `surfaces-temple.bin`, `surfaces-ta.bin` : surfaces colorées (temple v2, maisons TA).
- `volumes.bin` + `avancement.json` : maquette assemblée, un objet par bloc ; l'avancement dit l'état de chaque objet.
- `grille-ilot-nord.bin` : hauteurs de l'îlot nord (cases de 25 cm) et classe sol / bâti / végétation.
- `vggt-12.bin` : nuage IA VGGT (12 photos), déjà recalé sur la maquette.
- `profondeur-v2_0140.bin` + `profondeur/v2_0140.jpg` : carte de profondeur IA d'une photo (repère à vérifier, voir manifeste).
- `captures/` : captures d'écran de l'étude, réduites à 1600 px.
- `images.json` : images de l'onglet Images (étude 3D, profondeur, captures).

## Régénérer
```
C:/Users/admin/AppData/Local/Programs/Python/Python312/python.exe D:/Issuru/terrain/outils/preparer.py
```
Le script appelle Blender (exporter_maquette_blender.py) pour la maquette. Il lit seulement `D:/Issuru/scans/`.
Il ne lit jamais les fichiers `origine-*` ni `*.local.txt`.
