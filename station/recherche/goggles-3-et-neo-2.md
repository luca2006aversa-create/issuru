# Goggles 3 et Neo 2 : ce qu'on peut détourner (recherche du 02/12/2026)

> V = vérifié dans une source · S = supposé. Rien installé, rien téléchargé.

## 1. Shramko Goggles Link (écran du PC dans les Goggles 3)

```
PC : capture du bureau (ffmpeg) → H.264 → USB → Goggles 3 décodent → écran
Goggles 3 : orientation de la tête 100 Hz → UDP port 4242 (format opentrack) → PC
```

- Dépôt : https://github.com/AndriiShramko/shramko-goggles-link. Python, licence AGPL-3.0, 53 étoiles, dernier push le 01/12/2026 (V).
- Pas de release GitHub. L'installeur 1.2.0 (51,7 Mo, non signé, SHA-256 publié) est sur le site de l'auteur, contre un e-mail (V).
- Accès aux lunettes : ADB **temporaire**, ouvert par une commande DUML du projet toolya (grom-labs). Le récepteur est copié dans `/vendor/natartos/` et `/data`, jamais dans `/system`. D'après l'auteur, tout disparaît au redémarrage (V pour le README ; S tant que le code n'est pas lu en entier).
- Windows : au 1er lancement, il met le pilote WinUSB sur les lunettes (une demande d'autorisation UAC). Pour revenir en arrière : `python shramko_goggles_link.py --restore-usb` (V).
- Réseau : le script principal n'envoie rien sur internet. Les modules `eyepiece-pc/` et `orchestrator/` ne sont pas lus (V partiel).
- Problèmes connus (issues) :
  - #6 : firmware refusé ;
  - #9 : instable ;
  - #30 : l'USB coupe toutes les quelques secondes ;
  - #36 et #37 : AMD et Intel jamais testés sur du vrai matériel.
- Contradiction : `docs/warnings.md` exige un GPU NVIDIA, le site dit « n'importe lequel ». **Ce PC n'a pas de NVIDIA** → encodage par le processeur, environ 60 img/s si ça marche.
- Risques : garantie DJI, une mise à jour DJI peut le casser, version alpha.
- Projets voisins cités : suhocki `dji-goggles3-pc-display`, Ammaar-Alam `goggles-bridge`, zuim Eyepiece, grom-labs natartos / toolya.

**Pour Issuru** : le simulateur web peut lire le suivi de la tête. Un petit relais Node (UDP 4242 → page web) fait tourner la caméra quand on tourne la tête.

## 2. Interface façon Vision Pro dans les Goggles 3

- Écrans : Micro-OLED 1920×1080 par œil, 100 Hz, champ de vision 44° (V). Deux caméras avant pour « Real View » (V). Résolution des caméras, puce, système : introuvables.
- Pas de SDK officiel. wtfos/margerine ne prennent **pas** en charge les Goggles 3 (V).
- **Seule porte ouverte** : l'ADB temporaire de Goggles Link (toolya). Avec lui, on pourrait peut-être lire les caméras avant. Personne ne l'a publié (S) → à explorer, avec risque.
- Faisable sans toucher aux caméras : le PC dessine des fenêtres flottantes en 3D (three.js). La tête les fait bouger (UDP 4242), puis Goggles Link renvoie l'image. Résultat : un « bureau virtuel », sans voir la pièce autour.
- Latence ajoutée estimée à 30–60 ms (S) : ça va pour un bureau, c'est trop pour une vraie réalité mixte (il faut moins de 20 ms).
- Si l'idée Vision Pro devient sérieuse : Meta Quest 3/3S (passthrough couleur, API caméra, WebXR) ou lunettes XREAL/Viture (écran USB-C) (S, prix non vérifiés).

## 3. Neo 2 : récupérer plus que la vidéo

- Capteurs (V) : vision monoculaire tout autour, **LiDAR avant**, infrarouge vers le bas. Ce n'est pas un LiDAR à 360°.
- Les données de profondeur **ne sont pas exportées** : elles servent seulement à l'évitement d'obstacles (S, aucune source contraire).
- Ce qu'on peut lire :
  - vidéo ;
  - SRT (déjà lu par `outils/srt-dji.mjs`) ;
  - FlightRecord `.txt` de l'app DJI Fly → https://github.com/lvauvillier/dji-log-parser (trajectoire, altitude, vitesse, attitude, batterie).
  - ⚠️ Les logs récents sont chiffrés : la clé se demande à DJI en ligne → accord de Luca nécessaire.
- SDK : le Neo 2 n'est pas confirmé dans le Mobile SDK v5.
- **La 3D passe par la vidéo** :
  ```
  vols en orbite (plusieurs hauteurs, lent) → ffmpeg ~2 images/s → COLMAP / OpenDroneMap → nuage de points / maillage
                                                                  → Gaussian splatting → simulateur
  ```
  - Ce PC (processeur seul) : COLMAP, OpenDroneMap, Depth Anything, YOLO (petit modèle), ORB-SLAM3 → ça marche, mais lentement.
  - Il faut un GPU NVIDIA (CUDA) pour : Meshroom, nerfstudio, Postshot, splatting d'origine, MASt3R/VGGT.
  - Services en ligne (Polycam, Luma) : ça envoie la vidéo du lieu → accord de Luca nécessaire.
- ShramkoGSFPV (https://github.com/AndriiShramko/ShramkoGSFPV) : simulateur WebGPU qui vole dans des scènes SuperSplat (collisions par voxels). Pour Issuru (three.js), il faudrait un lecteur de splats et une grille de collisions (S).

## 3 bis. Pourquoi pas le LiDAR ni les caméras d'évitement (recherche du 02/12)
- Le LiDAR du Neo 2 est **tourné vers l'avant seulement**. Portée : mesure 0,5–10 m, détection jusqu'à 15 m (V, specs DJI). Le nombre de points n'est pas publié.
- Ces capteurs sont traités **dans le drone**. Rien n'est écrit sur la carte SD (S, rien trouvé de contraire).
- Mobile SDK v5 (`IPerceptionManager` / `ObstacleData`) : il donne seulement des **distances** par direction, jamais d'image. Les Mini 3/4 Pro sont pris en charge, le Neo 2 non (V/S). https://developer.dji.com/api-reference-v5/android-api/Components/IPerceptionManager/IPerceptionManager_ObstacleData.html
- Les images des caméras de vision ne sont disponibles qu'avec les SDK **pro** (Matrice, Mavic 3 Enterprise) (V).
- Bidouille : `o-gs/dji-firmware-tools` ne vise que les vieux modèles. **Aucun cas public** de lecture du flux vision ou LiDAR sur un drone grand public (V : rien trouvé). Risques : firmware chiffré, brick, garantie (S).
- Reste à tester : ouvrir un vrai FlightRecord du Neo 2 pour voir s'il contient des distances d'obstacles.
- → Pour la 3D, la voie réaliste reste **la vidéo seule** (COLMAP, SLAM monoculaire, ex. https://arxiv.org/abs/2104.10515).

## Pistes proposées
1. Luca installe Goggles Link lui-même (mon code n'a pas le droit de lancer un installeur non vérifié) → je fais le relais tête → simulateur.
2. Premier scan 3D : une orbite du Neo 2 → COLMAP en CPU, en test.
3. Lire le code `eyepiece-pc/` + `orchestrator/` avant d'aller plus loin dans les lunettes.
