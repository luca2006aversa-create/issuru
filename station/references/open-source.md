# Carte des logiciels libres utiles (Station Issuru)
Daté 2026-11-30. "Vérifié" = lu dans une source (API GitHub / fichier brut, 2026-11-30). "(non vérifié)" = mémoire, à recontrôler.

## 0. Résumé
- Betaflight 2026.6.x contient un **plan de vol à points** (CLI `waypoint insert`, 30 points max). Contredit l'idée reçue.
- Le Configurator Betaflight est une **PWA** (app.betaflight.com). Blackbox Explorer est **gelé** (fusionné dans l'App), dépôt archivé le 2026-12-01.
- INAV = la vraie solution missions : 120 points, MSP_WP=118, MSP_SET_WP=209.
- MAVLink : générateur (L)GPL-3 mais **code généré = MIT** (exception). QGroundControl : Apache-2.0 ou GPL.
- ODM / WebODM / NodeODM = **AGPL-3.0**.
- DJI Mobile SDK v5 : la liste lue ne contient **ni Neo ni O3**.

## 1. Betaflight (firmware + App)
| Sujet | Fait | État |
|---|---|---|
| Licence firmware / Configurator | GPL-3.0 | vérifié |
| Dernière version | **2026.6.2** (2026-09-16), Configurator même tag | vérifié |
| Version précédente | 2025.12.1 (2026-02-14) | vérifié |
| App | "Betaflight App" = Progressive Web App : app.betaflight.com (stable), master.app.betaflight.com (instable) | vérifié |
| Versions bureau | Installeurs Windows/Linux/Mac/Android encore dans Releases | vérifié |
| Modes | `BOXGPSRESCUE`, `BOXPOSHOLD`, `BOXALTHOLD` dans rc_modes.h (tag 2026.6.2) | vérifié |
| GPS Rescue | `USE_GPS_RESCUE` (GPS + accéléromètre) | vérifié |
| Maintien position / altitude | fichiers `alt_hold_multirotor.c`, `pos_hold_multirotor.h`, `autopilot_multirotor.c` ; `USE_POSITION_HOLD` dérivé avec GPS Rescue | code vérifié ; activé sur TA carte : non vérifié |
| **Plan de vol** | `USE_FLIGHT_PLAN` / `ENABLE_FLIGHT_PLAN` ; `flight_plan_nav.c`, `flight_plan_capture.c`, `pg/flight_plan.h` ; CLI `waypoint insert ...` | présence vérifiée ; vol réel non vérifié |
| Points max | `MAX_WAYPOINTS 30` | vérifié |
| Types de point | FLYOVER, FLYBY, HOLD, LAND, TAKEOFF, ALT_CHANGE, DELAY, YAW_RATE ; motifs NONE / ORBIT / FIGURE8 | vérifié |
| Champs d'un point | lat/lon (deg x 1e7), altitude (cm AMSL), speed (cm/s), duration (1/10 s), vertRate (cm/s), type, pattern, yawBehaviour | vérifié |
| MSP missions | aucun traitement de `MSP_WP` dans msp.c (2026.6.2) ; seul `MSP_SET_RAW_GPS` ; numéros 118 / 209 réservés dans msp_protocol.h | vérifié |
| Abandons de mission | estimation de position invalide, blocage, fuite (flyaway), cap, défaut compas | vérifié |

Surprise : "Betaflight n'a pas de missions" est faux depuis 2026.6. Reste vrai : pas de fichier de mission, pas de planificateur carte, pas de MSP dédié trouvé.
Sources : https://github.com/betaflight/betaflight (tag 2026.6.2 : src/main/flight/flight_plan_*.c, src/main/pg/flight_plan.h, src/main/target/common_post.h, src/main/cli/cli.c, src/main/fc/rc_modes.h) ; https://github.com/betaflight/betaflight-configurator/blob/master/README.md

## 2. Blackbox
| Outil | Licence | État |
|---|---|---|
| Blackbox Explorer (blackbox-log-viewer) | GPL-3.0 | **gelé**, "moved into the Betaflight App" (onglet Blackbox Viewer, depuis 2026.6), archivé le 2026-12-01 ; dernière release 2025.12.1 (vérifié) |
| blackbox-tools (blackbox_decode, blackbox_render) | GPL-3.0 | actif (push 2026-11-23), en C ; options CLI : non vérifié |
| Décodeur JS | `src/flightlog_parser.js`, `flightlog_fielddefs.js`, `decoders.js`, `datastream.js` : JS pur mais GPL-3 | fichiers vérifiés |

Format : en-têtes texte `H ...` puis trames binaires. Encodages lus dans le parseur : SIGNED_VB=0, UNSIGNED_VB=1, NEG_14BIT=3, TAG8_8SVB=6, TAG2_3S32=7, TAG8_4S16=8, NULL=9, TAG2_3SVARIABLE=10 (vérifié). Prédicteurs et trames I/P/G/H/E : non vérifié.
Voie propre : écrire notre décodeur à partir de la spec, ou appeler `blackbox_decode` comme programme externe.
Sources : https://github.com/betaflight/blackbox-log-viewer ; https://github.com/betaflight/blackbox-tools

## 3. INAV
| Sujet | Fait | État |
|---|---|---|
| Licence | firmware et Configurator GPL-3.0 | vérifié |
| Dernière version | **9.1.0** (2026-07-09) | vérifié |
| Points max | `NAV_MAX_WAYPOINTS 120` dans target/common.h (15 = simple défaut dans navigation.h) | vérifié |
| Stockage | `NAV_NON_VOLATILE_WAYPOINT_STORAGE`, `USE_MULTI_MISSION` | vérifié |
| MSP v1 | MISSION_LOAD=18, MISSION_SAVE=19, WP_GETINFO=20, RAW_GPS=106, COMP_GPS=107, WP=118, NAV_STATUS=121, DISPLAYPORT=182, SET_WP=209 | vérifié |
| Charge MSP_SET_WP | **21 octets** : u8 n° ; u8 action ; i32 lat (x1e7) ; i32 lon (x1e7) ; i32 alt (cm) ; u16 p1 ; u16 p2 ; u16 p3 ; u8 flag. MSP_WP renvoie la même structure (n° en entrée) | vérifié |
| Actions | 1 WAYPOINT, 3 HOLD_TIME, 4 RTH, 5 SET_POI, 6 JUMP, 7 SET_HEAD, 8 LAND | vérifié |
| Flag | dernier point = 165 (0xA5) | vérifié |
| p1 / p2 | WAYPOINT : p1 = vitesse cm/s ; HOLD_TIME : p1 = secondes, p2 = vitesse ; JUMP : p1 = index cible, p2 = répétitions ; SET_HEAD : p1 = cap 0-359 ou -1 ; RTH : p1>0 = atterrir | vérifié |
| Fichier mission | XML "MW-XML" (`.mission`), lu par le Configurator et mwp. Attention : XML = NUMÉROS, CLI `wp` = INDEX | remarque vérifiée ; schéma XML : non vérifié |
| Capteurs multirotor | POSHOLD : GPS + accéléromètre + compas ; baro requis sur multirotor ; modes à compas verrouillés tant que le compas n'est pas calibré | vérifié |
| Cartes recommandées | Mamba H743, Matek F765-WSE, Matek F722-SE, Kakute H7 | vérifié |
| Cartes F405 | cibles INAV F405 existent, mémoire limitée | non vérifié |
| Même carte que Betaflight | oui si une cible INAV existe ; il faut reflasher, réglages non transférables | non vérifié |

Sources : https://github.com/iNavFlight/inav (src/main/msp/msp_protocol.h, navigation/navigation.h, target/common.h, fc/fc_msp.c, docs/Navigation.md, docs/Boards.md)

## 4. ArduPilot, MAVLink, QGC, Mission Planner
| Projet | Licence | Note |
|---|---|---|
| ArduPilot | GPL-3.0 | vérifié |
| MAVLink (dépôt) | générateur (L)GPL-3 ; **exception MIT** pour le code généré embarqué dans un produit | vérifié (COPYING) |
| Définitions XML `message_definitions/` | licence du dépôt, relire COPYING avant de copier | statut exact : non vérifié |
| QGroundControl | **Apache-2.0 ou GPL** (LICENSE-APACHE + LICENSE-GPL), v5.1.5 | vérifié |
| Mission Planner | GPL-3.0, Windows, C# | vérifié |

| Format | Contenu | État |
|---|---|---|
| `.waypoints` | première ligne `QGC WPL 110`, puis lignes à tabulations : index, courant, repère, commande, p1-p4, lat, lon, alt, autocontinue | en-tête vérifié ; colonnes : non vérifié |
| `.plan` (QGC) | JSON : fileType "Plan", mission, geoFence, rallyPoints | non vérifié |
| Survey / grille | QGC "Survey" (polygone, angle, espacement, recouvrement) ; Mission Planner "Auto WP > Grid" | non vérifié |
| Cartes | F405 (1 Mo de flash) = firmware allégé ; H743 confortable ; cartes F405 listées sur ardupilot.org/copter/docs/common-autopilots.html (BetaFPV F405, AtomRC F405-NAVI) | liste vérifiée ; contraintes flash : non vérifié |

Sources : https://github.com/mavlink/mavlink/blob/master/COPYING ; https://github.com/mavlink/qgroundcontrol ; https://mavlink.io/en/file_formats/ ; https://ardupilot.org/copter/docs/common-autopilots.html

## 5. Photogrammétrie
| Outil | Licence | État |
|---|---|---|
| ODM | **AGPL-3.0** | vérifié |
| WebODM | **AGPL-3.0** (v4.1.0) | vérifié |
| NodeODM | **AGPL-3.0** (dernier push 2026-09-24) | vérifié |
| COLMAP | GitHub : "NOASSERTION" ; BSD modifiée (souvenir) | non vérifié |
| Meshroom / AliceVision | GitHub : "NOASSERTION" ; MPL-2.0 (souvenir) | non vérifié |

Conseils de vol ODM (vérifié) : orthophoto 60 % en nadir ; modèle 3D : grille croisée à 45 degrés, 70-80 % ; bâtiments ou végétation complexes : 80-83 %.
Formules classiques (non vérifié, géométrie standard) :
```
GSD (cm/px)  = (largeur_capteur_mm x altitude_m x 100) / (focale_mm x largeur_image_px)
Emprise sol  : L = GSD x largeur_px   ;   H = GSD x hauteur_px
Écart lignes = L x (1 - recouvrement_latéral)    conseillé 65-80 %
Dist. tirs   = H x (1 - recouvrement_avant)      conseillé 75-85 %
Intervalle   = dist_tirs / vitesse_sol
```
Sources : https://docs.opendronemap.org/flying/ ; https://github.com/OpenDroneMap/WebODM

## 6. DJI
| Sujet | Fait | État |
|---|---|---|
| SRT O3 | `outils/srt-dji.mjs` lit déjà `latitude`, `longitude`, `rel_alt` : ces champs existent quand le GPS est capté ; autres champs (iso, shutter, fnum, ev, focal_len) : non vérifié ; origine du GPS (lunettes ou téléphone) : non vérifié | lecture locale vérifiée |
| Mobile SDK v5 | README : Matrice 5T, Mavic 3TA, Matrice 400, Matrice 4D, Mini 4 Pro, Matrice 4, Zenmuse H30, Mini 3 Pro, Mini 3, Mavic 3 Enterprise, M30, M300 RTK, M350 RTK. **Pas de Neo, pas d'O3 / FPV** | vérifié |
| Neo | absent de la liste ; "aucun SDK public" : non vérifié | partiel |
| OSD Goggles 3 | Betaflight : `MSP_DISPLAYPORT`=182 ; `displayport_msp.c` gère `VIDEO_SYSTEM_HD` ; `drivers/display_canvas.c` existe. OSD HD O3 = MSP DisplayPort mode "canvas" | code vérifié ; taille de grille, polices : non vérifié |

Sources : https://github.com/dji-sdk/Mobile-SDK-Android-V5 ; https://github.com/betaflight/betaflight (src/main/io/displayport_msp.c, src/main/drivers/display_canvas.c)

## 7. Conclusion
### (a) Données réutilisables sans copier de code
Les faits (numéros MSP, tailles de charge, actions, noms de modes, formules, encodages) ne sont pas du code : on peut les redécrire dans nos tables JSON en citant la source.
- Numéros MSP et charge de 21 octets d'INAV (§3).
- Champs d'un point Betaflight (§1) et INAV (§3).
- En-tête `QGC WPL 110` et formules GSD / recouvrement.
- Encodages Blackbox comme spec pour notre propre décodeur.
À ne pas faire : coller des fichiers `.js` / `.c` des dépôts GPL dans notre code.

### (b) Licences si usage pro ou distribution
| Licence | Conséquence |
|---|---|
| GPL-3 (Betaflight, INAV, Blackbox, Mission Planner, ArduPilot) | Distribuer un programme qui intègre leur code = tout le programme en GPL-3, sources à fournir. Usage privé : rien. Appeler leur exécutable en sous-processus est plus sûr (non vérifié juridiquement). |
| AGPL-3 (ODM, WebODM, NodeODM) | Comme GPL, plus : une version modifiée offerte par le réseau oblige à donner les sources aux utilisateurs. WebODM non modifié en interne : peu de contraintes. |
| MAVLink | code généré = MIT : réutilisable. |
| QGC | Apache-2.0 possible : plus simple à intégrer. |
Ce n'est pas un avis juridique ; faire valider avant un usage commercial.

### (c) Chemins matériels réalistes, petit budget (prix non vérifiés)
1. **Betaflight 2026.6 + GPS + compas** sur la carte actuelle : tester le plan de vol (30 points, CLI). Le moins cher, mais jeune et peu documenté. Vérifier d'abord que la cible active `USE_FLIGHT_PLAN`.
2. **INAV** sur carte F7 / H7 + GPS + compas + baro : le plus éprouvé, 120 points, MSP simple à piloter depuis Node. Meilleur choix pour la Station.
3. **ArduPilot** sur H743 + GPS : le plus pro (QGC, survey, geofence), plus lourd à régler ; pour la photogrammétrie sérieuse.
Conseil : un petit drone dédié missions, séparé du drone de freestyle.

Pour la Station : créer d'abord un format de mission interne (JSON), puis des exports `.mission` (INAV), `.waypoints` (QGC), `waypoint insert` (Betaflight).
