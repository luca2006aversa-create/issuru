# Missions programmées (phases 4 et 5) — étude courte

> Station Issuru · 01/12/2026 · faits vérifiés dans les sources (liste en bas).
> Rien n'est installé, rien n'est flashé. Les choix marqués **[Luca]** sont à valider.

## En une image

```
zone dessinée (mètres)  →  grille « tondeuse »  →  fichier mission  →  firmware du drone  →  vol auto
     planificateur             mission.mjs          INAV / QGC / BF      (voie à choisir)     pilote prêt à reprendre
```

## 1. Les 3 voies

| | **Betaflight `waypoint`** | **INAV** | **ArduPilot** |
|---|---|---|---|
| État | Arrivé en 2026.6, **expérimental** : « not flight-ready », testé seulement en simulation | Missions mûres depuis des années (multirotor + avion) | Le plus complet (photogrammétrie, déclenchement photo) |
| Notre carte : **FLYWOOF722PROV2** (bilan du 01/12, Betaflight 4.5.3, 512 Ko) | `USE_FLIGHT_PLAN` n'est activé de base que sur la cible SITL → build cloud avec l'option `FLIGHT_PLAN`. **Taille de flash : risque** sur 512 Ko | Cible **FLYWOOF722PRO** existe, **pas de cible V2** : compatibilité de la V2 (gyro ICM42688P) **à vérifier** avant tout flash | **Pas de cible** Flywoo F722 (seulement F405, F745, H743). 512 Ko : trop petit pour ArduCopter complet |
| Points max | 30 (`MAX_WAYPOINTS`) | 120 | ~700 (selon carte) |
| Format | Commandes CLI `waypoint insert …` | XML « MW » `.mission` (Configurator / outils mobiles) | `QGC WPL 110` `.waypoints` (MAVLink) |
| Altitude | cm **au-dessus de la mer** | m, relative au décollage (bit 0 de `parameter3` = 0) | m, relative (frame 3) |
| Compas | Pas strictement obligatoire (`trust_mag` OFF), mais mission abandonnée si compas en défaut | **Fortement conseillé** pour un multirotor en mission | Obligatoire en pratique |
| Mode | AUX « AUTOPILOT » (56) + « WP CAPTURE » (57) | Mode `NAV WP` sur un interrupteur | Mode AUTO |
| Garde-fous | Récents, peu éprouvés | RTH, failsafe, géobarrière, atterrissage auto | Les plus complets |
| Garde notre config | Oui (même firmware) | Non : tout est à refaire (PID, modes, OSD) | Non : nouvelle carte |

### Matériel en plus selon la voie

| Besoin | Betaflight | INAV | ArduPilot |
|---|---|---|---|
| GPS | **présent** (`feature GPS`, bilan du 01/12) | idem | idem |
| Compas | conseillé | **à acheter** si le module GPS n'en a pas (aucun compas déclaré dans le diff) | obligatoire |
| Baromètre | **coupé** dans la config (`baro_hardware = NONE`) : puce présente ? à vérifier | INAV en a besoin pour tenir l'altitude | obligatoire |
| Nouvelle carte de vol | non | non | **oui** (H743 ou F405) |
| Caméra « photo » | — | — | — |

## 2. La caméra : le vrai point dur

- La **DJI O3** filme, elle ne prend pas de photos fiables : on **extrait des images de la vidéo** (1 toutes les N secondes).
- 4K seulement en **16:9** ; le grand angle 155° seulement en 4:3 (2,7K ou 1080p). Le planificateur propose les deux.
- Elle regarde **vers l'avant** : pour un relevé, il faut l'**incliner vers le bas** (support réglable ou 2ᵉ caméra). Un grand angle déforme les bords → photogrammétrie moins précise.
- Flou de bougé : le planificateur prévient quand la vitesse fait bouger l'image de plus d'un pixel pendant une pose de 1/120 s.
- Option propre : petite caméra d'action en mode linéaire, tournée vers le bas, en photo intervallée (réglée dans la caméra, sans câble).

## 3. Formats produits par le prototype

| Fichier | Contient | Où le ranger |
|---|---|---|
| Mission Issuru `.json` (format 1) | zone + réglages + points, **en mètres** autour du décollage, aucune position | dans `D:\Issuru` OK |
| INAV `.mission` (XML) | lat/lon des points, alt relative en m, vitesse en cm/s, RTH final (flag 165) | **hors** `D:\Issuru`, supprimé après le vol |
| ArduPilot `.waypoints` (QGC WPL 110) | décollage 22, vitesse 178, points 16, déclenchement photo 206, retour 20 | **hors** `D:\Issuru` |
| Betaflight `.txt` (CLI) | `waypoint clear` + `insert` (alt en cm AMSL) + `save` | bloqué dans l'interface tant que c'est expérimental |

- Les lat/lon ne sont calculées **qu'au moment de l'export**, dans le navigateur, à partir d'un point de décollage tapé dans des cases masquées, vidées aussitôt.
- `lireMissionJSON` **refuse** tout fichier qui contient `lat`, `lon`, `latitude` ou `longitude`.
- Les exports n'ont **jamais été chargés** dans un vrai firmware : `verifie: false` partout.

## 4. Sécurité (avant tout vol auto)

```
simulateur (SITL)  →  sol, hélices démontées  →  1 point, 10 m, champ vide  →  petite grille  →  vraie mission
```

- Toujours un **interrupteur de reprise en main** (mode manuel / Angle) testé avant chaque mission.
- Failsafe = **retour au décollage** (RTH / GPS Rescue) réglé et essayé.
- Hauteur ≤ 120 m (le prototype bloque au-dessus de la hauteur max réglée).
- Distance au pilote : limite réglée à 250 m par défaut (le prototype bloque au-delà).
- Batterie : réserve 30 % par défaut ; mission > 1 batterie → découper.
- Config actuelle à revoir avant un vol auto : `gps_rescue_allow_arming_without_fix = ON` (armement possible sans position de retour).
- Vérifier la carte des zones (Géoportail « restrictions UAS ») avant chaque vol — **non vérifié ici**.

## 5. Règles françaises à vérifier (catégorie Ouverte)

| Sujet | Ce que disent les sources (à reconfirmer par Luca) |
|---|---|
| Classe | Drone fait maison > 250 g → **A3** : loin des personnes (150 m des zones habitées), < 25 kg |
| Enregistrement | Exploitant inscrit sur **AlphaTango** (> 250 g) ; formation en ligne + examen 40 questions |
| Signalement | Électronique obligatoire > 800 g |
| FPV | **Observateur obligatoire** à côté du pilote |
| Vol automatique | Permis en Ouverte **si le pilote peut reprendre la main** à tout moment |
| Limites | 120 m max ; pas de nuit ; pas au-dessus de l'espace public en agglomération ; zones ZICAD interdites |
| Images | Ancienne déclaration de prise de vue aérienne abrogée ; respecter la vie privée (informer les personnes) |
| Usage pro (relevé payé, agence) | Catégorie **Spécifique** : STS-01/02 demandent un drone C5/C6 (pas un fait maison) ; anciens scénarios S-1/2/3 finis au 01/01/2026 → **SORA / PDRA** auprès de la DSAC. Lourd. |

## 6. Recommandation (proposée, pas décidée)

1. **Pour apprendre et tester maintenant** : garder Betaflight pour le vol FPV, et essayer les missions **en simulation seulement** (SITL Betaflight ou INAV).
2. **Pour de vrais relevés** : **INAV** sur la même carte + un **compas** + baromètre en marche, **seulement si** la cible FLYWOOF722PRO accepte la V2 (à vérifier : pas de cible V2). C'est la voie la plus mûre qui ne demande pas de nouvelle carte. Coût : refaire la config.
3. **Mieux encore, si budget** : un **2ᵉ petit drone dédié aux relevés** (INAV ou ArduPilot sur H743, caméra vers le bas), pour garder le drone FPV tel quel.
4. **Pas** de Betaflight `waypoint` en vrai vol tant qu'il est marqué expérimental. **Pas** d'ArduPilot sur la F722.

## Sources (consultées le 01/12/2026)

- Betaflight : notes de version 2026.6 — https://betaflight.com/docs/wiki/release/Betaflight-2026-6-Release-Notes · options de build — https://betaflight.com/docs/wiki/guides/current/Build-Options · `cli.c`, `rc_modes.c`, `pg/flight_plan.h`, `target/common_post.h` (tag 2026.6.2) sur https://github.com/betaflight/betaflight
- INAV : https://github.com/iNavFlight/inav/blob/master/docs/Navigation.md · schéma des missions https://github.com/iNavFlight/inav/blob/master/docs/development/wp_mission_schema/README.md · cibles https://github.com/iNavFlight/inav/tree/master/src/main/target
- ArduPilot : https://ardupilot.org/copter/docs/common-autopilots.html · https://ardupilot.org/copter/docs/common-limited-firmware.html · hwdef https://github.com/ArduPilot/ardupilot/tree/master/libraries/AP_HAL_ChibiOS/hwdef
- MAVLink / QGC : https://mavlink.io/en/file_formats/ · https://mavlink.io/en/messages/common.html
- DJI O3 : https://www.dji.com/o3-air-unit/info
- France : https://www.ecologie.gouv.fr/exploitation-drones-en-categorie-ouverte · https://www.ecologie.gouv.fr/exploitation-drones-en-categorie-specifique · Guide catégorie Ouverte (PDF) https://www.ecologie.gouv.fr/sites/default/files/Guide_categorie_Ouverte.pdf

Calculs (emprise, GSD, grille, durée) : `D:\Issuru\outils\lib\mission.mjs`, testés dans `D:\Issuru\outils\tests\mission.test.mjs`.
