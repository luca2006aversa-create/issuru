# Station Issuru — état (fichier de reprise)

> Conversation coupée ? Lire ce fichier, puis reprendre à **« Prochaine étape »**.
> Plan complet : `feuille-de-route.md` (même dossier).

Mis à jour : 2026-12-01 — conversation 2

## Phase 0 — Fondations
- [x] `station/feuille-de-route.md` + `station/etat.md`
- [x] Recherche (3 agents) → `station/references/` : `betaflight-protocole.md`, `open-source.md`, `configurator-onglets.md`
- [x] Pointeurs de reprise : ligne dans `D:\Issuru\CLAUDE.md`, mémoire `station-issuru`, tâche **#309** du tableau
- [x] `outils/usb/pont-serie.ps1` — port COM ↔ Node (binaire). En ASCII exprès (PowerShell 5.1).
- [x] `outils/usb/usb.mjs` — trouver la carte de vol, ouvrir le pont
- [x] `outils/lib/msp.mjs` — trames MSP v1/v2, requête → réponse
- [x] `outils/lib/msp-messages.mjs` — numéros + décodage (sans GPS brut)
- [x] `outils/lib/cli-bf.mjs` — mode CLI en lecture seule, lecture de `status`
- [x] `outils/lib/diagnostic.mjs` — règles → alertes en français (seuils provisoires)
- [x] `outils/lib/bilan-drone.mjs` — le bilan, pur (reçoit un transport, rend un objet)
- [x] `outils/lib/faux-drone.mjs` — drone simulé pour tester sans matériel (5 scénarios essayés : normal ok, crash problème, gps ok, reste-en-cli sauvé, muet « ne répond pas »)
- [x] Échelle de l'accéléro : déduite au repos (2048 par g en 4.5 et master ; 512 = vieux Betaflight), gardée dans `mesures.acc.echelle`
- [x] `outils/bilan.mjs` — la commande : fichiers datés jamais écrasés (`_2`, `_3`…), `flotte.json`, diff all écrit seulement s'il a changé. Essayé : normal, crash, muet (aucun fichier), `--json`, `--aide`, mauvaise option (code 1)
- [x] Vérification des faits Betaflight dans le code source (01/12) → corrections à appliquer (ligne suivante)
- [x] Corrections (01/12) : accéléro 2048 par g, gyro ÷ 16,4 (`lsbParDps` dans le relevé), `masquerPrive` (positions + `mcu_id` + `signature`), faux drone fidèle (texte d'erreur CLI, formats master, « R »/« F » = DFU, option `echelleAcc`). Essayé : 6 scénarios, aucune fuite, seul `#` envoyé hors trame
- [x] `references/betaflight-protocole.md` : faits vérifiés ajoutés (01/12)
- [x] `outils/tests/station.test.mjs` — 19 tests, tous verts (~30 s) : trames, décodeurs, liste blanche, CLI lecture seule, masquage, 6 bilans simulés, commande sans écrasement
- [x] Docs : feuille-de-route (Phase 0 presque finie, Phase 4 waypoint/INAV, 9 décisions du 01/12)
- [x] Relecture croisée (3 agents) : 11 constats corrigés dans usb, pont-serie, cli-bf, bilan-drone, bilan (19 tests verts)
- [x] Mineurs (radio non vérifiée, drapeaux 25+, alias BADRX) + 6 tests → **25 tests verts** ; bug `--port` trouvé et corrigé
- [x] **Premier vrai bilan sur le drone 2 (01/12)** : verdict OK. Betaflight 4.5.3, FLYWOOF722PROV2, gyro ICM42688P, accéléro, GPS. Fichiers : `drone/bilans/drone-2/2026-12-01_19-30.md` + `.json`, réglages `drone/betaflight/drone-2/2026-12-01_19-30_diff-all.txt` (116 lignes, 2 masquées).
- [x] 2 faits réels corrigés (01/12) : en 4.5.3 `exit noreboot` **redémarre** la carte sans rien écrire (sans danger : rien enregistré) ; le diff all **finit par `save`** (pas de `batch end`). `cli-bf` attend `save` (`FIN_DIFF`), sortie « redémarrage » reconnue, faux drone imite le 4.5.3 (option `pauseDiff`). **27 tests verts.**
- [x] Simulateur relié au drone (01/12) : `outils/lib/profil-drone.mjs` (diff → rates, gaz, angle, OSD + texte CLI sans `save`) + `outils/profils-sim.mjs` (→ `simulateur/drones/`) + panneaux « Mon drone » / « Essai » dans le sim. Vérifié sur le Drone 2 (rates 800/800/750, OSD 53×20). **Reste :** relancer `profils-sim.mjs` quand le vrai diff arrive dans `drone/betaflight/drone-2/` (le lancer dans `lancer.cmd` ?) ; route serveur pour écrire les propositions dans `drone/betaflight/drone-2/propositions/` (serveur pas touché) ; mesurer l'angle réel de la caméra ; déplacer les éléments de l'OSD ; curseurs de rates qui ne convertissent pas le type BETAFLIGHT.

## Phase 2 — Interface web du bilan (01/12)
- [x] **Phase 2 faite** : http://127.0.0.1:8777/station/ (serveur relancé le 01/12) — mise en page façon Betaflight Configurator : onglets à gauche (Flotte · Setup · Récepteur · Modes · Ports · Historique · Direct ; Moteurs et Missions GPS grisés « bientôt »), barre d'état en bas (port, erreurs de trames, I2C, boucle, CPU, firmware). Fichiers : `station/index.html`, `station.js`, `station.css`, charte copiée dans `station/vendor/charte/`. Capture : `station/capture-phase2.jpg`.
- [x] Setup : verdict, refus d'armement (drapeaux bruts + explications du diagnostic), capteurs, horizon, gyro, batterie, GPS (**nombre de satellites seulement**), processeur, manette, liaison, points du diagnostic. Récepteur : barres 800–2200 µs + manches mode 2. Modes : plages AUX + position de l'interrupteur. Ports : tableau des UART + features (lus dans le diff avec `lireDiff` de `outils/lib/betaflight.mjs`, importé tel quel dans le navigateur).
- [x] `outils/serveur.mjs` : sert `station/` (pas les `.md`), API en lecture `api/flotte`, `api/bilans`, `api/bilan` (clés de position et `uid`/`mcu_id`/`signature` retirées), `api/direct?cas=` = flux SSE d'un bilan **toujours `--simulation`** (jamais de port COM, un seul à la fois), option `--port`.
- [x] Vérifié : vrai bilan du drone 2 (Tout va bien), direct crash → « Ne pas voler », direct muet → non enregistré, historique simu (3 bilans, courbes). 27 tests verts.
- **Reste :** bouton « Drone USB » du direct (phase suivante, attend que le port COM4 soit libre) · onglets Moteurs, PID/Rates, OSD · lib proposée (non faite) : exporter la table `DRAPEAUX` de `diagnostic.mjs` pour expliquer chaque drapeau dans l'interface.

## Phase 3 — Réglages précis + appli (01/12, conversation 2)
- [x] Onglets : **Rates et gaz** (courbes, jauges °/s, courbe des gaz, angle) · **PID** (3 axes, valeurs d'usine supposées marquées « défaut supposé » : à confirmer avec `get p_roll`) · **Moteurs et filtres** (fréquence, DShot, filtres) · **OSD** (aperçu Goggles, glisser un élément, lignes `set osd_*_pos` à coller dans le CLI, jamais écrites dans le drone) · **Tous les réglages** (recherche + groupe). Code : `station/reglages.js`. Vérifiés sur le vrai drone 2 ; 27 tests verts.
- [x] **Fenêtre d'appli sans onglet** : `D:\Issuru\lancer-station.cmd` (lance le serveur 8777 si absent, ouvre Brave/Edge en `--app`) · raccourci Bureau `Drone\Station Issuru.lnk`.
- [x] Accueil (02/12) : `accueil/index.html` (3 cartes : Station, Carnet de vols, Simulateur), `/` y redirige ; raccourci Bureau « Issuru » (`lancer.cmd`) ouvre l’accueil en fenêtre d’appli ; lien « ← Issuru » dans la Station. Page /vols/ non touchée (pas de lien retour : à ajouter par la session vidéos).
- **Reste** : tableau « Valeurs lues » coupé en largeur étroite · RC 3 : correspondance des boutons (vérifier avec la radio branchée au PC) · 2ᵉ radio (modèle ?) · profils multi-drones (INAV via MSP ; ArduPilot à part) · vrai .exe Electron (demander avant d'installer npm).

## Phases 4–5 — Missions (prototype, 01/12)
- [x] Étude `references/missions.md` (Betaflight `waypoint` / INAV / ArduPilot, caméra O3, sécurité, règles FR, recommandation) · note `references/integration-asru-ezida.md`
- [x] `outils/lib/mission.mjs` (pur) : grille « tondeuse », GSD, durée, batteries, vérifs, exports INAV / QGC / Betaflight · **11 tests verts** : `node --test D:/Issuru/outils/tests/mission.test.mjs`
- [x] Page `station/missions/` (http://127.0.0.1:8778/station/missions/ — le 8777 tourne encore avec l'ancien serveur) : mètres seulement, origine tapée dans des cases masquées à l'export, vidée après. Exports jamais essayés sur un firmware.
- Route serveur **à ajouter plus tard** (serveur pas touché) : `GET /asru/sites/:id` → relais local vers Ašru `127.0.0.1:8000` pour le bouton « Depuis Ašru ».

### Décisions à valider — missions (rien de décidé)
1. Voie firmware : INAV sur la F722 (pas de cible V2 : à vérifier), 2ᵉ drone dédié, ou simulation seulement ?
2. Acheter un compas ? Rallumer le baromètre (`baro_hardware = NONE` aujourd'hui) ?
3. Caméra de relevé : O3 inclinée (vidéo → images) ou petite caméra vers le bas ?
4. Point de décollage : cases masquées à l'export (actuel) ou choisi sur la carte Ašru ? Fond CARTO dans la page ?
5. Limites par défaut : distance 250 m, réserve 30 %, hauteur max 120 m — OK ?
6. Betaflight `waypoint` bloqué dans l'interface tant qu'il est expérimental — OK ?
7. Où ranger les fichiers mission avec positions (hors `D:\Issuru`) ?
8. Installer OpenDroneMap / WebODM (Docker, AGPL) ?
9. Changements côté Ašru (CORS ou relais, `releves/`, fond CARTO) : liste dans la note d'intégration.
10. `gps_rescue_allow_arming_without_fix = ON` : à couper avant tout vol automatique ?
11. Nom du module (lexique akkadien/sumérien) ?

## Prochaine étape
Phase 1 — lire les réglages du drone 2 (`drone/betaflight/drone-2/2026-12-01_19-30_diff-all.txt`) avec le skill `fpv-config-betaflight`.
Relancer `node D:/Issuru/outils/profils-sim.mjs` pour que le simulateur prenne ce vrai diff.
Attendre les réponses de Luca (récepteur / `serialrx_provider`, nom du drone).

## Commandes (quand ce sera fini)
```
node D:/Issuru/outils/bilan.mjs --simulation     ← test sans drone
node D:/Issuru/outils/bilan.mjs                  ← drone branché en USB
node --test D:/Issuru/outils/tests/station.test.mjs   ← (un dossier seul ne marche pas avec Node 24)
```

## À vérifier sur le vrai drone
- ~~Le pont PowerShell s'ouvre bien sur le port de la carte~~ : oui (COM4, STM32 VCP, 01/12).
- Échelle du gyro (÷ 16,4 supposé ; le Configurator fait ×4/16,4) : tourner le drone d'un quart de tour à la main, comparer au cap.
- Échelle de l'accéléro (2048 attendu en 4.5) et horizon en degrés.
- Ligne GPS du `status` en master (format inconnu) : bien masquée ?
- ~~Après `exit noreboot` : drapeau CLI levé~~ : en 4.5.3 la carte redémarre → drapeau effacé, rien à débrancher (01/12).
- Charge CPU du `status` = même unité que MSP ?

## Questions pour Luca
- Nom définitif du drone 2 ? (carte Flywoo F722 Pro V2 et GPS : trouvés par le bilan)
- Récepteur : `serialrx_provider` n'est pas dans le diff (valeur par défaut). La radio passe par l'O3 : protocole à vérifier.

## Recherche voix + IA en vol (01/12, session voix-ia)
- [x] Étude `recherche/voix-ia-vol.md` : voix → drone fermé avec O3 + RC 3 (SBUS à sens unique) ; faisable = sim, notes, bilan parlé après vol. Mini-essai `recherche/voix-essai.js` (console du sim, **non testé au micro**). Prochaine étape : l'essayer dans le sim.
- 01/12 (session voix-ia, suite) : carte en direct `station/direct/` (sim → vraies trames CRSF → suivi de la mission « tondeuse »), module `outils/lib/crsf.mjs` + 8 tests verts, brainstorm `station/recherche/aller-plus-loin.md`, config `direct-essai` (port 8779) dans launch.json. Radio ELRS réelle : pas encore branchée.
- 01/12 (voix-ia, suite 2) : bouton « Radio ELRS » actif dans `station/direct/` → Web Serial, **lecture seule** (EdgeTX : USB-VCP = Télémétrie miroir). Retour au sim si pas de manette : testé. Avec la vraie manette : **pas encore testé** (à faire avec Luca, drone libre).

## Carnet de vols (01/12, session « vidéos et carnet »)
- [x] **http://127.0.0.1:8777/vols/** (redémarrer le serveur 8777 pour voir la route) : liste des vols, vidéo, jauges, tracé **relatif au départ** (mètres, sans carte), hauteur + vitesse synchronisées avec la vidéo. Code : `carnet/`, `outils/vols-index.mjs` → `vols/index-vols.json` (0 coordonnée), route `/vols/` dans `outils/serveur.mjs` (vidéos servies seulement si dans l'index, jamais les SRT). `srt-dji.mjs` : option `{ trace: true }` + importable.
- [x] 01/12 (suite) : tri **par modèle**, lu dans chaque MP4 (code caméra) : **DJI Neo 2** (FC9470) = vols datés + `autre-drone-tests`, 28 vidéos · **DJI Mini 2** (FC7303) = `D:pc vieux` (PERSO/2024, ARCHI/2024-2025), 53 vidéos, lieux retrouvés via `log_renommage.csv`, lus en **lecture seule**. Boutons du carnet = un par modèle. Vidéo servie par id (`/vols/video/<id>`).
- [x] 01/12 (suite 2) : **choix B fait** — 306 fichiers rangés par modèle : `vols/neo-2/AAAA-MM-JJ/` et `vols/mini-2/AAAA-MM-JJ lieu/` (venus de `D:/pc vieux`). Journal `vols/journal-rangement.tsv`, annuler : `node outils/ranger-vols.mjs --annuler`. Index et serveur ne lisent plus que `vols/` (81 vidéos, 0 coordonnée). Code commun : `outils/video-dji.mjs`.
- [x] 02/12 : **globe 3D** dans le carnet `/vols/` (`carnet/globe.js`, three.js local + image NASA locale `carnet/terre/`, bascule Photo / Dessin, clic sur un point → vol). GPS **débloqué en local seulement** (Luca 02/12) : `depart {lat, lon}` (SRT, sinon EXIF des photos, sinon même lieu) dans `vols/index-vols.json` ; 78 vidéos sur 81 placées ; `/vols/api/index` ne filtre plus le GPS (serveur 127.0.0.1) ; bilans toujours sans GPS. **Reste :** relancer 8777 ; l’image NASA est floue de près (≈ 7 km par pixel) — tracé net, fond flou.
- [x] 02/12 (suite) : **vol en 3D sur le relief** dans la fiche d’un vol (`carnet/vue3d.js`) : relief Copernicus GLO-30 (2 dalles téléchargées avec l’accord de Luca : Campanie N40 E014, Var N43 E006 → `vols/relief/brut/`), découpé par `node outils/relief-dem.mjs` (→ `vols/relief/*.bin` + `index.json`), servi par `/vols/relief/`. Tracé SRT posé sur le sol du départ, drone qui suit la vidéo, caméra Libre / Suivre. **15 sorties sur 16 ont du relief** (9 dalles dans `brut/`, accord « Oui, tous » ; l’outil recolle plusieurs dalles si un lieu est à cheval). La 16e n’a pas de tracé GPS. Nouveau lieu = télécharger sa dalle (avec accord) puis relancer l’outil. Idée suivante : option « Drone » dans Ašru (par agence, quota, prix).
- **Reste** : relancer le serveur 8777 · lien Station → `/vols/` (session station-interface) · 3 questions dans `vols/plan-rangement.md`.
