# 🚀 Aller plus loin — brainstorm Issuru × Ašru

> Brainstorm du 01/12/2026. **Rien acheté, rien installé, rien envoyé au drone.**
> Idées classées : ✅ faisable maintenant · 🟠 faisable avec un achat ou du travail · ⛔ pas raisonnable.

## 🔎 1. Ce que ton drone a déjà (lu dans ton diff all du 01/12)

| Question | Réponse | Preuve dans le diff |
|---|---|---|
| Un GPS à lui, pas DJI ? | ✅ **Oui**, un vrai module GPS | `serial 1 2` → UART2 = GPS · `feature GPS` |
| Un bon gyroscope ? | ✅ **Oui** : ICM42688P, un gyro récent et bon | vu dans le bilan USB |
| Radio ELRS ? | ✅ récepteur série sur UART5 | `serial 4 64` |
| Télémétrie vers la radio ? | ✅ activée | `feature TELEMETRY` |
| Retour au départ ? | ✅ GPS Rescue sur AUX4, 6 satellites mini | `aux 3 46` · `gps_rescue_min_sats = 6` |
| Vol stabilisé ? | ✅ le **mode Angle** (le drone revient à plat seul) | mode 1 de Betaflight |
| Capteur de distance ? | 🟠 option `RANGEFINDER` allumée, capteur à vérifier | `feature RANGEFINDER` |

👉 Pas besoin d'acheter quoi que ce soit pour la **carte en direct** : GPS + ELRS + télémétrie sont déjà là.

## 🛰️ 2. La carte en direct : le chemin

```
GPS ──► carte de vol ──► récepteur ELRS ══(radio)══► ta manette EdgeTX
                                                     │
                                ┌────────────────────┴───────────────┐
                           câble USB (série)              backpack Wi-Fi ELRS
                                └────────────► PC ◄──────────────────┘
                                               │
                                     trames CRSF (crsf.mjs)
                                               │
                         Carte en direct  ◄──►  Mission « tondeuse » d'Ašru
```

- **Déjà fait (simulateur)** : `D:\Issuru\station\direct\` lit le simulateur, fabrique de **vraies trames CRSF**,
  les décode avec `D:\Issuru\outils\lib\crsf.mjs` (8 tests verts), et suit la mission des Missions (point en cours, écart à la ligne, annonces).
- **Reste à faire (vrai drone)** : brancher la manette en USB → lire le port série dans le navigateur (Web Serial).
  À faire **seulement quand aucune autre session n'utilise le drone**, et avec ton accord.
- 🔒 Les latitudes/longitudes ne sont jamais affichées : tout est en **mètres autour du départ**.

## 💡 3. Idées pour aller plus loin

| Idée | Pour quoi faire | Note | Coût / poids |
|---|---|---|---|
| Vol stabilisé (mode Angle) + carte en direct | Suivre la grille à la main, avec l'écart affiché | ✅ maintenant | 0 € |
| **Photogrammétrie** depuis la vidéo O3 | Maquette 3D d'un site, d'une façade | 🟠 marche, mais l'O3 déforme un peu (rolling shutter) : voler lentement | 0 € (logiciel gratuit : Meshroom, COLMAP) |
| **3D Gaussian Splatting** depuis la vidéo | Visite 3D très réaliste d'un lieu | 🟠 très bon rendu, carte graphique conseillée | 0 € (sur PC) |
| Caméra d'action en plus (GoPro légère) | Images plus nettes pour la 3D | 🟠 +30 à 150 g | ~150–400 € |
| Stéréo / profondeur (type OAK-D Lite) | Mesurer la profondeur, éviter les obstacles | 🟠 lourd et gourmand pour un 5" | ~150 € + 60 g + ordi de bord |
| Lidar (type Livox Mid-360) | Nuage de points précis | ⛔ ~265 g + ordi de bord : trop lourd pour ton drone | ~800 € et plus |
| Cinewhoop pour l'intérieur | Visite d'un bâtiment **en un seul plan** | 🟠 très demandé en archi/immobilier | autre drone (~300 €) |
| Vraies missions automatiques | Le drone suit la grille seul | 🟠 demande **INAV** (pas Betaflight) ou un drone du commerce | changement de firmware |

```
Vidéo du vol ──► images ──► 3D (photogrammétrie ou Gaussian Splatting) ──► maquette / visite pour Ašru
```

## 💶 4. Gagner de l'argent avec (offre Ašru)

| Service possible | Pour qui | Avec quoi |
|---|---|---|
| Visite vidéo « un plan » d'un bâtiment | agences immobilières, archis | cinewhoop |
| Maquette 3D d'un site avant projet | archis, étudiants, communes | photogrammétrie |
| Relevé de toiture / façade | artisans, syndics | photos + 3D |
| Vue du site dans le simulateur | présentation client | carte 3D Ašru + sim |

⚖️ **La loi (France)** :
- Ton drone fait maison de plus de 250 g → catégorie **Ouverte A3** : loin des gens et des maisons.
- Travail payé, en ville ou près des gens → catégorie **Spécifique** (déclaration, SORA, formation).
- 👉 Pour les clients, le plus simple : un **drone du commerce classé C0/C1** (léger, autorisé près des gens), et Issuru pour apprendre et pour le simulateur.
- Inscription **AlphaTango** obligatoire au-dessus de 250 g.

## 🧱 5. Prochaines étapes conseillées

1. ✅ Tester la carte en direct dans le simulateur avec une vraie mission des Missions (même port, voir plus bas).
2. 🟠 Brancher la manette EdgeTX en USB → lire la télémétrie en direct (à faire avec toi, drone libre).
3. 🟠 Premier essai 3D : un vol lent autour d'un petit bâtiment → photogrammétrie sur le PC.
4. 🟠 Décider : INAV sur Issuru, ou drone C0/C1 pour le travail client.

🔒 **Toujours** : ni armer ni couper à la voix · rien acheter ni installer sans toi · GPS jamais affiché ni envoyé en ligne.

> ℹ️ Missions et Carte en direct doivent tourner sur **le même port** (ex. 8777) : la mission est gardée dans le
> navigateur, port par port.
