# 🎙️ Voix et IA pendant le vol — étude de faisabilité

> Étude **expérimentale** (01/12/2026). Rien de gros construit. Rien installé. Aucun port COM ouvert.
> Un tout petit essai pour le simulateur : `D:\Issuru\station\recherche\voix-essai.js`

> 🔄 **Mise à jour du 01/12 (soir)** — Luca pilote déjà en **ELRS**, pas avec la RC 3. Le diff all le confirme :
> récepteur série sur UART5, `feature TELEMETRY`, vrai **GPS** sur UART2. Donc tout ce qui est marqué
> « impossible avec la RC 3 » plus bas devient **possible** : télémétrie GPS/batterie vers la radio, puis vers le PC
> (USB EdgeTX ou backpack Wi-Fi). Suite : `aller-plus-loin.md` et la page `station\direct\`.

## 🎯 En une phrase
**Parler au drone en vol : presque impossible avec ton matériel DJI, et pas très sûr.**
**Que le drone te parle : faisable, surtout après le vol et dans le simulateur.**

## 🧭 Le chemin possible (schéma)

```
 TOI (voix)
   │
   ▼
 🎤 micro (casque, téléphone, PC)
   │
   ▼
 🧠 reconnaissance vocale (sur PC ou téléphone)
   │
   ├──► 🖥️ SIMULATEUR ........ ✅ facile (touches du clavier)
   │
   ├──► 📱 téléphone / PC ..... ✅ annonces, notes, enregistrer l'écran
   │
   └──► ✈️ DRONE (radio) ...... ⛔ fermé chez DJI (voir plus bas)

 DRONE ──► Goggles 3 ──► (OSD, bip, enregistrement SRT)
 DRONE ──► ❌ pas de retour vers le PC en direct avec la RC 3
```

## 1️⃣ Commandes vocales en vol

### Le problème de ton matériel
| Maillon | Ce qu'on sait | Conséquence |
|---|---|---|
| DJI RC 3 → O3 | Lien fermé DJI. L'O3 sort un signal **SBUS** vers la carte (une seule direction) | Pas de canal « texte » pour envoyer une commande |
| O3 → Betaflight | Seulement le SBUS (manches + interrupteurs) et le dessin de l'OSD | On ne peut pas envoyer de commande MSP par la radio |
| Retour vers toi | Le SBUS est à sens unique : pas de télémétrie (RSSI, qualité…) vers la RC 3 | Pas de données en direct vers le PC |
| Port USB de la carte | MSP complet… mais **seulement avec un câble** | Inutile en vol |

### Ce qu'on peut piloter à la voix

| Idée | Verdict | Pourquoi |
|---|---|---|
| Voix → **simulateur** (recommencer, vue, mode, monde) | ✅ faisable | Simple, aucun risque |
| Voix → **enregistrer** (Goggles 3 / caméra) | ⚠️ risqué | Se fait sur les Goggles, pas via une API ouverte. À faire au bouton |
| Voix → **noter** « bon vol », « bruit moteur » (note horodatée sur PC/téléphone) | ✅ faisable | Ça ne touche pas le drone |
| Voix → changer de mode (angle/acro) | ⛔ impossible avec la RC 3 | Les modes viennent des interrupteurs de la radio |
| Voix → **GPS Rescue** | ⛔ impossible en pratique | Se déclenche par un interrupteur (AUX) ou par panne radio. Voir « Idée sûre » plus bas |
| Voix → **armer / couper les moteurs** | 🚫 **jamais** | Danger (hélices). Reste sur la manette |
| Voix → **forcer des canaux** (MSP override) | ⚠️ risqué, hors DJI | Existe dans Betaflight, mais demande un lien MSP : pas sur O3+RC 3. Sûr seulement avec un mode « maintien » à l'interrupteur |

**Règle d'or :** une voix peut être mal comprise (vent, hélices, moteurs, cri). Donc la voix ne doit **jamais** être le seul chemin pour une action qui peut blesser ou perdre le drone.

### Liste « reste sur la manette »
🚫 armer · 🚫 désarmer en vol (« turtle », coupure) · 🚫 gaz et manches · 🚫 failsafe · 🚫 tout changement de PID/rates

### Idée sûre pour le retour (GPS Rescue)
La voix ne **déclenche** rien. Elle **rappelle** : « Interrupteur retour : bascule-le. » Et toi, tu le fais.

## 2️⃣ Assistance IA en vol

### D'où viennent les données ?

| Source | En direct ? | Contenu | Verdict |
|---|---|---|---|
| OSD dessiné sur les Goggles 3 (canvas, Betaflight 4.3+) | ✅ oui | batterie, satellites, distance… | ✅ déjà là, c'est le « tableau de bord » |
| Bip / alarmes du Betaflight (batterie faible) | ✅ oui | alertes simples | ✅ déjà là |
| Télémétrie vers PC/téléphone | ❌ non avec RC 3 (SBUS à sens unique) | — | ⛔ fermé |
| Fichier **SRT** des Goggles | ❌ après le vol | valeurs de l'OSD, une ligne par instant ; format Goggles 3 **non confirmé** | ✅ après le vol (à vérifier sur un vrai fichier) |
| **Blackbox** (carte SD/flash) | ❌ après le vol | gyro, moteurs, tension | ✅ après le vol |

### Annonces vocales
| Idée | Verdict | Détail |
|---|---|---|
| Annonces dans le **casque** pendant le vol (batterie, distance) | ⚠️ risqué | Pas de lien données → PC. Seule voie : l'OSD ou des bips de la carte |
| Annonces dans le **simulateur** | ✅ faisable | La voix lit la jauge du sim (`speechSynthesis`, installée dans le navigateur) |
| **Bilan parlé après le vol** (SRT + blackbox → « batterie à 12 %, 2 coups de gaz à fond ») | ✅ faisable | Données déjà connues, pas de temps réel |

### Conseils en direct
| Idée | Verdict |
|---|---|
| « Conseils » en plein vol par IA | ⛔ pas utile : latence de plusieurs secondes, tu as la tête dans l'image |
| Conseils **entre deux batteries** (« tes oscillations viennent de… ») | ✅ faisable (Qwen local sur un résumé du blackbox) |
| Analyse **après le vol** (blackbox, SRT) | ✅ faisable, c'est la meilleure valeur |

### Latence acceptable
```
Annonce d'alerte (batterie)    ≤ 1 s      sinon trop tard
Commande « enregistre »        ≤ 1–2 s    ok
Note vocale                    ≤ 5 s      peu importe
Bilan après vol                minutes    peu importe
```
Qwen local sans GPU est **trop lent** (≈ 2 s pour une phrase courte, plusieurs minutes pour lire un fichier : voir tes mesures du cerveau). Il convient pour le **bilan après vol**, pas pour le direct. Pour des alertes courtes, des **règles fixes** suffisent (pas d'IA).

## 3️⃣ Le simulateur comme terrain d'essai

Bonne idée : zéro risque, et il lit déjà le clavier (`R` recommencer, `V` vue, `H` angle, `M` monde).

| Option | Verdict | Remarque |
|---|---|---|
| **Web Speech API** (Chrome/Edge) | ✅ faisable tout de suite | Par défaut Chrome envoie l'audio à un service en ligne. Mode local (`processLocally`) : expérimental, ~60 Mo par langue, Edge ≥ 139 |
| Reconnaissance locale (Vosk / whisper.cpp) | ⚠️ à demander d'abord | Rien à installer pour l'essai 1. Ces outils demandent ton accord |
| Synthèse vocale du navigateur (annonces) | ✅ faisable | Déjà dans le navigateur |

**Mini-essai fourni** : `voix-essai.js` (coller dans la console du sim).
- Il envoie des **touches** au sim, sans modifier ses fichiers.
- « recommence », « change la vue », « mode angle », « monde suivant ».
- « arme », « coupe » → **refusé** (le sim répète la règle de sécurité).
- ⚠️ **Non testé avec un micro** (session sans micro). Syntaxe vérifiée seulement.
- ⚠️ En mode normal, Chrome envoie la voix à Google : **ne pas dire de données privées**.

## 4️⃣ Projets existants

| Projet | Voix ? | Ce qu'on en retient |
|---|---|---|
| EdgeTX / OpenTX | **La radio parle** (annonces préenregistrées, scripts Lua). Aucune écoute trouvée | Modèle à copier : annonces par règles, pas par IA |
| ExpressLRS | Backpack Wi-Fi : télémétrie vers téléphone/PC (UDP 14550) ; MAVLink de plus en plus géré, Betaflight récent | Meilleur chemin pour la télémétrie… **si** tu changes de radio |
| Betaflight | MSP override des canaux (avec lien MSP) ; GPS Rescue par AUX | Faisable sur banc, pas avec O3+RC 3 |
| INAV / ArduPilot | Mission Planner a la parole (annonces). Projets perso de pilotage vocal (Drone Dojo, vidéos) | Preuve que c'est possible, sur des avions/quads autonomes avec lien MAVLink |
| Apps FPV | Aucune appli grand public de voix trouvée | Pas de projet à reprendre |

## ✅ Recommandation par étapes

```
1. SIMULATEUR  ✅  coller voix-essai.js → tester 4 commandes
   (30 min, aucun risque, aucun fichier du sim touché)
       │
2. ANNONCES DANS LE SIM  ✅  la voix lit batterie / altitude du sim
       │
3. BILAN PARLÉ APRÈS VOL  ✅  Station : SRT + blackbox → résumé lu à voix haute
   (Qwen local seulement pour la mise en phrases, avec relecture)
       │
4. NOTES VOCALES PENDANT LE VOL  ✅  téléphone sur la poche, horodaté
   (sans lien avec le drone)
       │
5. LIEN RADIO ↔ PC  ❓  seulement si tu changes de radio (ELRS) ou
   un 2ᵉ drone dédié aux essais. Pas avant.
```

## ⚠️ À vérifier avant la suite
- Un vrai fichier **SRT** des Goggles 3 : quelles colonnes ?
- Ta radio : `serialrx_provider` pas dans le diff, SBUS supposé.
- Latence réelle de la reconnaissance sur ton PC (le mini-essai l'affiche).
- Betaflight : disponibilité de `msp_override_channels_mask` sur ta cible (CLI ; non vérifié).

## 📚 Sources
- [Mode Canvas, manuel DJI O3](https://www.manualsdir.com/manuals/857172/dji-o3-air-unit.html?page=15) · [msp-osd](https://github.com/fpv-wtf/msp-osd) · [Betaflight 4.4 + O3](https://www.github.com/betaflight/betaflight/discussions/12167)
- [RC 3 + O4 dans Betaflight (SBUS à sens unique)](https://oscarliang.com/setup-dji-rc3-o4-betaflight/) · [O3 et puissance max après armement](https://oscarliang.com/?p=39680)
- [SRT : formats connus](https://raw.githubusercontent.com/CallMarcus/dji-drone-metadata-embedder/master/docs/SRT_FORMATS.md) · [SRT O3 sans GPS](https://discuss.ardupilot.org/t/dji-o3-air-unit-no-gps-or-altitude-data-in-the-subtitles/95168)
- [Betaflight : contrôle par MSP](https://betaflight.com/docs/wiki/guides/current/MSP-Companion-Computer-Control) · [INAV : gestion à distance](https://github.com/iNavFlight/inav/wiki/INAV-Remote-Management,-Control-and-Telemetry)
- [ExpressLRS MAVLink](https://www.expresslrs.org/software/mavlink/) · [Backpack Wi-Fi → téléphone](https://xnuclearsquirrel.github.io/SquirrelCast-Public/manuals/receiving-telemetry-from-elrs-backpack-over-wifi.html) · [ArduPilot + CRSF/ELRS](https://ardupilot.org/copter/docs/common-tbs-rc.html)
- [EdgeTX Lua (annonces, pas d'écoute)](https://luadoc.edgetx.org/) · [Voice assistant ArduPilot](https://discuss.ardupilot.org/t/voice-assistant-with-python-for-ardupilot-vehicles/79653) · [Voix mains libres](https://discuss.ardupilot.org/t/voice-recognition-used-for-hands-free-flying/29997)
- [Web Speech `processLocally` (MDN)](https://developer.mozilla.org/docs/Web/API/SpeechRecognition/processLocally) · [Edge speech API](https://learn.microsoft.com/en-us/microsoft-edge/web-platform/speech-recognition-api)

*Limites : recherche web « standard » (une requête par sujet), beaucoup de sources sont des forums. Les points marqués ⚠️ ou « non confirmé » sont à vérifier avant d'en dépendre. Vosk et whisper.cpp : pas de chiffres de latence trouvés.*

---

## ➕ Question de Luca (01/12) : et via la radio, ou une carte GPS en direct sur le PC ?

**Réponse courte :** avec la **DJI RC 3**, non (son lien est fermé et sert aussi à la vidéo). Mais ton drone **n'est pas obligé** de rester 100 % DJI : l'O3 peut ne faire que la **vidéo**, et une autre radio peut faire la **commande + la télémétrie**.

> Précision : l'O3 est du **numérique** DJI (pas de l'analogique). La vidéo reste dans le cadre DJI (Goggles 3).

```
AUJOURD'HUI                         AVEC UNE RADIO ELRS (idée)
RC 3 ──(lien DJI)──► O3 ──SBUS──► FC    Radio ELRS ──(ELRS)──► récepteur ──► FC
                    │                                  │   ▲
                    └─ vidéo ► Goggles 3               │   └─ télémétrie (GPS, batterie…)
                                                       └─► PC / téléphone : CARTE EN DIRECT
                                         O3 ──► vidéo seulement ► Goggles 3
```

| Idée | Verdict | Détail |
|---|---|---|
| RC 3 reliée au PC pour envoyer des ordres au drone | ⛔ | Lien fermé DJI. Usage « manette USB pour le simulateur » : **non vérifié** pour la RC 3 |
| Carte GPS en direct, avec la RC 3 | ⛔ | Pas de télémétrie vers le PC (SBUS à sens unique) |
| **Garder l'O3 pour la vidéo + ajouter un récepteur ELRS** pour la commande | ✅ faisable (testé par d'autres) | Le récepteur ELRS sait même armer l'O3 (pleine puissance) sans passer par la carte. Il faut une radio ELRS + un récepteur (**achat : à valider avec toi**) |
| ELRS + télémétrie → PC/téléphone → carte en direct | ✅ faisable | Le « backpack » Wi-Fi de la radio envoie la télémétrie au PC/téléphone ; Betaflight envoie GPS/batterie en CRSF. À essayer d'abord sur banc |
| ELRS : meilleure portée, et la commande ne dépend plus de la vidéo | ✅ avantage | Avec la RC 3, si la vidéo coupe, la commande aussi |
| **Traceur GPS indépendant** (petit boîtier LoRa/GPS collé au drone) | ✅ faisable, **non étudié ici** | Aucun lien avec la carte de vol ; utile pour retrouver le drone. À rechercher si ça t'intéresse |
| Boîtier Wi-Fi/Bluetooth sur la carte (ESP32) | ⚠️ | Portée courte (quelques dizaines de mètres) : bon pour le **sol / banc**, pas pour le vol |
| Voix + radio ELRS | ⚠️ | Même avec ELRS, la voix ne doit jamais armer ni couper. Elle peut lancer un **enregistrement**, une **note**, une **annonce** |

### Ce qu'on garde comme étape suivante
1. Rien acheter pour l'instant. Étape 1 du doc (essai dans le sim).
2. **Carte en direct dans le simulateur** (fausse télémétrie) : on prépare l'écran sans matériel.
3. Si tu es partant : choisir une radio ELRS + un récepteur, **un 2ᵉ drone ou banc d'essai d'abord**, pas ton vol principal.

### Sources (ajout)
- [ELRS arme l'O3/O4 sans carte de vol](https://blog.unmanned.tech/expresslrs-arm-dji-o3-o4-no-fc/) · [ELRS + O3 (boutique)](https://www.unmannedtechshop.co.uk/blogs/news/unleash-your-dji-air-unit-no-flight-controller-required)
- [ELRS : câblage d'un récepteur](https://www.expresslrs.org/quick-start/receivers/wiring-up/) · [RC 3 et O3/O4, limites (Oscar Liang)](https://oscarliang.com/setup-dji-rc3-o4-betaflight/)
- Télémétrie vers téléphone : voir la section sources plus haut (backpack Wi-Fi).
