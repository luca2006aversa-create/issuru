# Betaflight : protocole MSP + CLI + USB (faits pour le code)

Date : 2026-11-30 (mis à jour le 01/12/2026). Lu dans le code : `betaflight/betaflight` master et `4.5-maintenance`, `betaflight-configurator` master.
Base URL : https://raw.githubusercontent.com/betaflight/betaflight/<branche>/<chemin>
Règle : ce qui est marqué "(non vérifié)" n'a PAS été lu dans une source.
Entiers MSP : little-endian. u = non signé, i = signé.

## 0. Surprise n°1 : master et 4.5 ne sont pas le même monde
| Point | 4.5-maintenance | master |
|---|---|---|
| Version firmware | 4.5.6 (majeur.mineur.patch) | CalVer 2026.12.0 (année.mois.patch) |
| API MSP | 1.46 | 1.49 |
| MSP_FC_VERSION | 3 octets : major, minor, patch | 3 octets : année-2000, mois, patch, PUIS pstring "2026.12.0" |
| STATUS_EX fin | ... cpu temp u16 | + u8 nb rate profiles, u8 nb battery profiles, u8 battery profile actif |
| Bits capteurs | ACC..GYRO (bits 0-5) | + OPTICALFLOW (6), PITOT (7) |
| Drapeaux d'armement | 26 (bit 25 = ARMSWITCH) | 30 (bit 29 = ARM_SWITCH) |
| CLI "status" | `MCU <type> Clock=<n>MHz` | `MCU: <type> CLK=<n>MHz` |
| CLI "status" tension | `Voltage: <n> * 0.01V (...)` | `Voltage: <V.VV>V (...)` |
| Commande MSP CLI | absente | MSP2_CLI_COMMAND 0x3012 |
Conséquence code : lire MSP_API_VERSION d'abord, adapter ensuite (le Configurator fait pareil avec semver).
Sources : src/main/build/version.h ; src/main/msp/msp_protocol.h (API_VERSION_MINOR) ; src/main/msp/msp.c ; src/main/cli/cli.c.

## 1. Trames MSP
Sources : src/main/msp/msp_serial.c (réception/envoi), msp.h (`MSP_VERSION_MAGIC_INITIALIZER {'M','M','X'}`, `MSP_V2_FRAME_ID 255`), msp_serial.h (structs packed, `MSP_PORT_INBUF_SIZE 192`).
Sens : '<' = requête (PC vers FC), '>' = réponse, '!' = erreur (même place que '>').

| Version | Trame | Contrôle |
|---|---|---|
| v1 | `$` `M` `<` taille(u8) cmd(u8) données... crc(u8) | crc = XOR de taille, cmd, données (lu) |
| v2 | `$` `X` `<` flag(u8) cmd(u16) taille(u16) données... crc(u8) | CRC8 DVB-S2 sur flag..données (lu : `crc8_dvb_s2`). Polynôme 0xD5 (non vérifié, code crc non lu) |
| v2 dans v1 | v1 avec cmd=255 ; la payload v1 = en-tête v2 + données + crc8 v2 | crc v1 XOR sur tout, plus crc8 v2 |
| jumbo (envoi FC) | v1 : taille=255, puis taille réelle u16 (struct `mspHeaderJUMBO_t`) quand la payload >= 255 | |

- Erreur : même trame avec `!` au lieu de `>` (lu dans l'émission : `result == MSP_RESULT_ERROR ? '!' : '>'`). Octets suivants : non vérifié.
- Réception côté FC : taille > 192 refusée (retour au repos). Le PC n'envoie pas plus de 192 octets de données ; le jumbo ne concerne que les réponses (lu en émission).
- Octets avant `$` ignorés. Un `$` annule une demande CLI en attente.
- Flag v2 = 0 en usage normal (non vérifié).

## 2. Numéros de commandes
Source : src/main/msp/msp_protocol.h (master). 4.5 : REBOOT 68, OSD 84/85, BOXIDS 119, BATTERY_STATE 130, STATUS_EX 150, UID 160 vérifiés identiques ; les autres non revérifiés un par un.

| Nom | N° | Nom | N° |
|---|---|---|---|
| API_VERSION | 1 | RAW_GPS | 106 |
| FC_VARIANT | 2 | COMP_GPS | 107 |
| FC_VERSION | 3 | ATTITUDE | 108 |
| BOARD_INFO | 4 | ALTITUDE | 109 |
| BUILD_INFO | 5 | ANALOG | 110 |
| NAME | 10 | BOXNAMES | 116 |
| REBOOT | 68 | BOXIDS | 119 |
| OSD_CONFIG | 84 | BATTERY_STATE | 130 |
| SET_OSD_CONFIG | 85 | STATUS_EX | 150 |
| STATUS | 101 | UID | 160 |
| RAW_IMU | 102 | SET_RAW_RC | 200 |
| MOTOR | 104 | ACC_CALIBRATION | 205 |
| RC | 105 | MAG_CALIBRATION | 206 |
| SET_MOTOR | 214 | EEPROM_WRITE | 250 |
| MSP_V2_FRAME | 255 | MSP2_MCU_INFO | 0x300C |
| MSP2_CLI_COMMAND (master) | 0x3012 | | |
(MSP2_* : src/main/msp/msp_protocol_v2_betaflight.h.)

## 3. Format des réponses (master, src/main/msp/msp.c)
| Commande | Contenu dans l'ordre |
|---|---|
| API_VERSION | u8 protocole (0), u8 majeur (1), u8 mineur (49 master / 46 en 4.5) |
| FC_VARIANT | 4 caractères ASCII "BTFL" (sans zéro final) |
| FC_VERSION | master : u8 année-2000, u8 mois, u8 patch, puis pstring (u8 longueur + texte). 4.5 : u8 maj, u8 min, u8 patch |
| BOARD_INFO | 4 car. identifiant carte ; u16 révision matériel ; u8 type (0 FC, 2 FC+MAX7456) ; u8 capacités (bit0 VCP, bit1 softserial, bit3 flash bootloader, bit6 bind RX) ; pstring nom cible ; pstring nom carte ; pstring id fabricant ; signature de 32 octets (confirmé le 01/12) ; u8 type MCU ; u8 état de configuration (1.42) ; u16 fréquence gyro Hz (1.43) ; u32 problèmes de config (bit0 acc non calibré, bit1 protocole moteur désactivé) ; u8 nb appareils SPI ; u8 nb appareils I2C (1.44) |
| BUILD_INFO | 11 car. date ("Mmm dd yyyy"), 8 car. heure, 7 car. révision git, puis drapeaux de build (ajoutés API 1.46, format non lu) |
| NAME | texte brut, longueur = reste de la payload, PAS de zéro final (`sbufWriteString` = strlen octets) |
| STATUS_EX | voir ci-dessous |
| RAW_IMU | 9 x i16 : acc xyz, gyro xyz, mag xyz |
| ATTITUDE | i16 roll (dixièmes de degré), i16 pitch (dixièmes), i16 cap (degrés entiers) |
| RC | par canal (nombre variable) : u16 microsecondes (~1000..2000) |
| ANALOG | u8 tension (0,1 V) ; u16 mAh consommés ; u16 RSSI (0..1023 d'après Configurator) ; i16 courant (0,01 A) ; u16 tension (0,01 V) |
| BATTERY_STATE | u8 nb cellules (0 = pas de batterie) ; u16 capacité mAh ; u8 tension (0,1 V) ; u16 mAh consommés ; i16 courant (0,01 A) ; u8 état batterie ; u16 tension (0,01 V) |
| RAW_GPS | u8 fix ; u8 nb sats ; i32 lat (1e-7 deg) ; i32 lon (1e-7 deg) ; u16 alt (mètres) ; u16 vitesse sol ; u16 cap sol ; u16 pdop (1.44) ; master 1.49 : u16 hdop, u16 vdop, u8 sats en vue |
| UID | 3 x u32 (12 octets) |
| MOTOR | 8 x u16 (0 si moteur absent) |
Unités vitesse/cap GPS : non vérifié. Unités pdop/hdop/vdop : non confirmées (on suppose /100).

### STATUS_EX (150), master, dans l'ordre
1. u16 durée tâche PID (µs) · 2. u16 erreurs I2C · 3. u16 capteurs présents (bits ci-dessous)
4. u32 drapeaux de modes (32 premiers bits) · 5. u8 profil PID actif
6. u16 charge CPU (`getAverageSystemLoadPercent` contraint 0..LOAD_PERCENTAGE_ONE ; échelle exacte non vérifiée)
7. u8 nombre de profils PID · 8. u8 profil de rates actif
9. u8 N (octets de drapeaux de modes en plus), puis N octets
10. u8 nombre de drapeaux d'armement (30 master, 26 en 4.5) · 11. u32 masque des drapeaux d'armement
12. u8 état config (bit0 = redémarrage requis)
13. u16 température CPU (API 1.46+, 0 si non dispo)
14. master seulement : u8 nb rate profiles (1.47) ; u8 nb battery profiles ; u8 battery profile actif (1.48)
STATUS (101) : même début, mais après la charge CPU : u16 0 (au lieu des deux u8 profils) ; ensuite la même suite.
Configurator : même ordre avec garde de version (1.46 / 1.47 / 1.48) : betaflight-configurator/src/js/msp/MSPHelper.ts, handler MSP_STATUS_EX.

### Bits des capteurs (u16)
bit0 ACC, bit1 BARO, bit2 MAG, bit3 GPS, bit4 RANGEFINDER, bit5 GYRO, bit6 OPTICALFLOW (master), bit7 PITOT (master).

### Échelles (Configurator, MSPHelper.ts)
- Acc : brut / 2048 = g. Betaflight 4.5 et master envoient la valeur SANS division : 1 g = 2048 (ICM42688P, BMI270, MPU6000…). Avant 4.5 (API < 1.46), msp.c divisait encore (« hack scale ») : ~512 par g (corrigé le 01/12).
- Gyro : msp.c envoie gyroRateDps = gyroADCf / scale, soit des pas bruts du capteur à ±2000 °/s. °/s = valeur / 16,4 (corrigé le 01/12). Le Configurator fait ×4/16,4 (= 0,2439) : contradiction à trancher. Hypothèse : tester (quart de tour à la main, comparer au cap de ATTITUDE).
- Mag : brut ("no clue about scaling factor" dans le commentaire).
- Attitude : roll, pitch / 10 = degrés ; cap en degrés tel quel.
- ANALOG et BATTERY_STATE : volts = u16 / 100 ; ampères = i16 / 100.

## 4. Drapeaux d'armement (armingDisableFlagNames)
Source : src/main/fc/runtime_config.c (noms) et runtime_config.h (bits). Bit n = 1<<n. Sens : déduit des noms, wiki non lu (non vérifié).
| Bit | Nom (master) | Sens |
|---|---|---|
| 0 | NOGYRO | gyro non détecté |
| 1 | FAILSAFE | failsafe actif |
| 2 | RXLOSS | pas de signal radio |
| 3 | NOT_DISARMED | pas désarmé depuis le dernier armement |
| 4 | BOXFAILSAFE | interrupteur failsafe activé |
| 5 | RUNAWAY | emballement détecté au décollage |
| 6 | CRASH | crash détecté |
| 7 | THROTTLE | gaz pas au minimum |
| 8 | ANGLE | drone trop incliné |
| 9 | BOOTGRACE | délai de démarrage |
| 10 | NOPREARM | pre-arm non activé |
| 11 | LOAD | charge CPU trop forte |
| 12 | CALIB | calibration en cours |
| 13 | CLI | CLI actif |
| 14 | CMS | menu OSD ouvert |
| 15 | BST | lié à un outil BST (sens non vérifié) |
| 16 | MSP | connecté en MSP (Configurator) |
| 17 | PARALYZE | mode paralyse |
| 18 | GPS | pas assez de satellites (si GPS requis) |
| 19 | RESCUE_SW | interrupteur GPS Rescue |
| 20 | DSHOT_TELEM | télémétrie DShot manquante |
| 21 | REBOOT_REQD | redémarrage requis |
| 22 | DSHOT_BBANG | erreur DShot bitbang |
| 23 | NO_ACC_CAL | accéléromètre non calibré |
| 24 | MOTOR_PROTO | protocole moteur désactivé |
| 25 | FLIP_SWITCH (enum CRASHFLIP) | interrupteur crashflip activé (master seulement) |
| 26 | ALT_HOLD_SW | interrupteur altitude hold (master) |
| 27 | POS_HOLD_SW | interrupteur position hold (master) |
| 28 | AUTOPILOT_SW | interrupteur autopilot (master) |
| 29 | ARM_SWITCH | interrupteur d'armement déjà ON (toujours le dernier) |
4.5 : mêmes noms bits 0..24, puis bit 25 = "ARMSWITCH" (sans underscore) ; 26 drapeaux.
Master : STATIC_ASSERT tableau = ARMING_DISABLE_FLAGS_COUNT (30) ; fonction `getArmingDisableFlagName(flag)` ("NONE" / "UNKNOWN").
Code : décoder avec le nombre de drapeaux reçu (u8 de STATUS_EX) ; bit inconnu = "BIT<n>".

## 5. CLI texte
Sources : src/main/cli/cli.c ; entrée dans src/main/msp/msp_serial.c (mspSerialProcess).
| Sujet | Fait |
|---|---|
| Entrer | envoyer `#` (0x23) sur un port MSP au repos ; le FC passe en CLI après au moins 100 ms de silence (corrigé le 01/12). `#` suivi de `\r` marche. Un `$` annule. |
| Accueil | `\r\nEntering CLI Mode, type 'exit' to reboot, or 'help'` puis l'invite |
| Invite | `\r\n# ` (CR LF dièse espace) |
| Écho | interactif (entrée par `#`) : chaque caractère imprimable 32..126 est renvoyé ; Entrée renvoie `\r\n` ; espaces en tête ignorés. Non interactif (entrée par octet 0x02) : pas d'écho, pas d'invite. |
| Fin de ligne | `\r` ou `\n` = Entrée. Ligne vide : rien exécuté (mais interactif : pas de nouvelle invite si buffer vide, non vérifié). Taille max : CLI_IN_BUFFER_SIZE (valeur non lue). |
| Commentaires | tout ce qui suit un `#` sur la ligne est ignoré |
| Inconnue | interactif : `###ERROR IN input: UNKNOWN COMMAND, TRY 'HELP'###` (corrigé le 01/12) ; non interactif : `ERR_CMD_NA: <ligne>` |
| Touches | Tab/? complétion ; 0x7F efface ; Ctrl-D sur ligne vide = exit avec redémarrage ; Ctrl-L efface l'écran |
| `exit` | par défaut REDÉMARRE : affiche `# leaving CLI mode, unsaved changes lost`. `exit noreboot` : affiche `# leaving CLI mode, no reboot` et quitte sans redémarrer. Le drapeau d'armement CLI n'est pas retiré sans redémarrage. Après `exit noreboot`, il reste levé « for safety » : débrancher puis rebrancher le drone avant d'armer (corrigé le 01/12). Code source : identique en 4.5. **Vrai drone 4.5.3 (01/12) : `exit noreboot` REDÉMARRE la carte sans rien écrire** (pas d'écho, port USB coupé) ; sans danger, rien n'est enregistré, et le drapeau CLI disparaît avec le redémarrage. |
| `save` | écrit l'EEPROM, affiche `# saving`, puis REDÉMARRE. `save noreboot` : pas de redémarrage. Identique en 4.5. |
| MSP pendant le CLI | NON : le port est en état CLI, seules les commandes CLI sont lues sur ce port jusqu'à la sortie. |
| MSP2_CLI_COMMAND (master) | exécute une commande CLI via MSP v2. Requête : texte [+ NUL + u16 offset]. Réponse : u16 longueur totale, u8 drapeaux (bit0 tronqué, bit1 refusé), texte de la fenêtre. Compilé seulement si USE_MSP_CLI_COMMAND (non vérifié pour la carte du drone). |
Fin de sortie d'une commande : le FC réaffiche l'invite `\r\n# `. Lire jusqu'à cette invite en fin de flux + petit silence.

### `version` (printVersion)
Format C : `"# %s / %s (%s) %s %s / %s (%s) MSP API: %s"` = `# Betaflight / <CIBLE> (<ID4>) <VERSION> <date> / <heure> (<git7>) MSP API: <x.y>`. Puis éventuellement `# config rev: ...`, `# config reset: ...`, `# board: manufacturer_id: <X>, board_name: <Y>`.

### `status` master (lignes dans l'ordre)
- `MCU: <type> CLK=<n>MHz` (+ ` (HSE...)` selon puce), puis `, Vref=<V>V, Core temp=<n>degC` si ADC interne
- `STACK: <n>b (0x<hex>)` (+ ` / <n>b`) · `CONFIG: <état> (<n>b / <n>b), last reset:` ...
- `DEVICES DETECTED: SPI=<n> (<n> errors), I2C=<n> (<n> errors)`
- `GYRO: (1) <modèle> enabled locked dma shared` ou `GYRO: None` ; puis une ligne par capteur (`ACC: <modèle>` ...)
- `GPS: NOT ENABLED` ou `GPS: connected, <port> <baud> (set to AUTO|<baud>), configured` ; si sain : ligne `  sats: ..., hdop: ..., pos: ...` (ne jamais afficher la position)
- `OSD: <type> (<cols> x <lignes>)` · `FLASH: JEDEC ID=0x%08x %uM` · `BUILD KEY: <clé> (<nom>)`
- `System Uptime: <n> seconds`
- `CPU:<n>%, cycle time: <µs>, GYRO rate: <Hz>, RX rate: <Hz>, System rate: <Hz>`
- `Voltage: <V.VV>V (<n>S battery - <ÉTAT>)`
- `Arming disable flags: NOM1 NOM2 ...` (ordre croissant des bits ; aucun nom = rien à la suite)
4.5 : `MCU <type> Clock=<n>MHz`, `Configuration: …`, `I2C Errors: <n>`, `Voltage: <n> * 0.01V (...)` (corrigé le 01/12 : la ligne capteurs de 4.5 n'a pas été vérifiée).
Parser : chercher des préfixes (`Arming disable flags:`, `Voltage:`, `CPU:`), jamais des numéros de ligne.

### `diff all`
Début : `\r\n# version`, la ligne `# Betaflight / ...`, `# start the command batch`, `batch start`, puis (diff all) `# reset configuration to default settings`, `defaults nosave`. Suivent : board/fabricant, resources, timer, dma, feature, mixer, aux, adjrange, rxrange, serial, profils PID, rateprofiles, battery profiles.
Fin (diff all, sans `bare`) : `# restore original rateprofile selection`, `# restore original battery_profile selection`, `# save configuration`, `save` (texte, pas exécuté), puis `# end the command batch`, `batch end`.
Le fichier est fait pour être rejoué dans le CLI. Options : `diff`, `diff all`, `diff master|profile|rates|hardware`, `defaults` (valeurs par défaut en commentaires), `bare` (sans commandes d'enveloppe).
**Vrai drone 4.5.3 (01/12, FLYWOOF722PROV2)** : commence par `# version` et `batch start`, mais **finit par `# restore original rateprofile selection`, `rateprofile 0`, `# save configuration`, `save` — sans `batch end`**. La carte fait aussi des pauses de plus de 300 ms après un « # » de commentaire : la station attend donc la ligne `save`, pas seulement l'invite.

## 6. USB (VID:PID)
Source : betaflight-configurator/src/js/protocols/devices.ts (`defaultSerialDevices`, liste DFU). Décimal dans la source, hex converti.
| Famille | VID:PID hex (décimal) |
|---|---|
| STM32 VCP (F4/F7/H7/G4), cas courant | 0483:5740 (1155:22336) |
| STM32 HID | 0483:3256 |
| STM32 ST-Link VCP (Nucleo) | 0483:374E |
| AT32 VCP | 2E3C:5740 (11836:22336) |
| APM32 VCP | 314B:5740 (12619:22336) |
| GD32 VCP | 28E9:018A (10473:394) |
| X32 VCP | 3997:5740 (14743:22336) |
| UM32 VCP | 396A:1000 (14698:4096) |
| Raspberry Pi Pico VCP | 2E8A:0009 (11914:9) |
| ESP32-S3/C3 USB Serial/JTAG | 303A:1001 (12346:4097) |
| DFU STM32 | 0483:DF11 (1155:57105) |
| DFU AT32F435 | 2E3C:DF11 |
| DFU APM32 | 314B:0106 (12619:262) |
| DFU GD32 | 28E9:0189 (10473:393) |
| DFU X32 / UM32 / WCH | 3997:DF11 / 396A:DF00 / 1A86:E204 |
| Pico bootloader | 2E8A:000F |
Ponts série génériques aussi listés : FTDI 0403:6001, CP210x 10C4:EA60 à EA62, CH340 1A86:7523, PL2303 067B:2303.
Côté firmware : GD32 `USBD_VID 0x28E9`, `USBD_PID 0x018A` (src/platform/GD32/usb_f4/usbd_desc.c). Le VID/PID STM32 0483:5740 n'a pas été lu dans le firmware (seul le Configurator le confirme). Nom Windows du port : non vérifié.

## 7. Pièges pour le code
- Version : lire l'API (MSP 1) puis FC_VERSION ; ne jamais supposer major.minor (master = année.mois).
- Après `save` ou `exit` sans `noreboot` : la carte redémarre, le port USB disparaît quelques secondes et peut revenir sous un autre numéro COM.
- EEPROM_WRITE : refusé si armé (erreur). ACC_CALIBRATION : ignoré si armé. MSP_REBOOT : réponse u8 mode ; modes 0 firmware, 1 bootloader ROM (DFU), 2 et 3 MSC, 4 bootloader flash ; refusé si mode non supporté.
- SET_MOTOR : au moins nb_moteurs x u16 ; agit sur les valeurs "moteurs désarmés" (test moteur : hélices retirées).
- Ne jamais envoyer SET_RAW_RC ou SET_MOTOR depuis la station sans garde explicite.
- Données sensibles : UID et GPS (lat/lon) ne vont dans aucun journal.

## Faits vérifiés dans le code source (01/12/2026)
- Accéléro : 4.5 et master envoient la valeur brute, 1 g = 2048 (ICM42688P, BMI270, MPU6000…). Le Configurator divise par 2048. Avant 4.5 (API < 1.46), msp.c divisait (« hack scale ») : ~512 par g.
- Gyro : msp.c envoie gyroRateDps = gyroADCf / scale, soit des pas bruts à ±2000 °/s : °/s = valeur / 16,4. Le Configurator fait ×4/16,4. Hypothèse à vérifier sur le vrai drone : quart de tour à la main, comparer au cap de MSP_ATTITUDE.
- STATUS / STATUS_EX, bits capteurs : ACC 1, BARO 2, MAG 4, GPS 8, RANGEFINDER 16, GYRO 32 ; master ajoute 64 (flux optique) et 128 (pitot). Master ajoute 3 octets à la fin de STATUS.
- BOARD_INFO : signature de 32 octets (confirmé).
- RAW_GPS : en 4.5, le dernier champ est le pdop (u16). Master ajoute u16 hdop, u16 vdop, u8 satellites en vue. Unités non confirmées (on suppose /100).
- Octets hors trame quand l'analyseur MSP est au repos (msp_serial.c) :
  - `R` : la carte redémarre en DFU.
  - `F` : chargeur flash.
  - `#` : CLI, ouvert après au moins 100 ms de silence.
  - 0x02 : CLI non interactif, fini par 0x03 ou 2 s, sans écho.
  - Seul `$` commence une trame et annule une demande en attente.
  - La station n'envoie JAMAIS `R`, `F`, 0x02, 0x04, ni un `#` isolé hors de l'ouverture du CLI.
- CLI : bannière `\r\nEntering CLI Mode, type 'exit' to reboot, or 'help'\r\n`, puis invite `\r\n# `. Commande inconnue : `###ERROR IN input: UNKNOWN COMMAND, TRY 'HELP'###`. Ctrl-D (0x04) sur une ligne vide : redémarrage. Après `exit noreboot`, ARMING_DISABLED_CLI reste levé « for safety » (d'après le code) ; le vrai 4.5.3 redémarre de toute façon (01/12).
- `status` en 4.5 : "MCU %s Clock=%dMHz", "Configuration: …", "Voltage: %d * 0.01V (%dS battery - %s)", "I2C Errors: %d".
- `status` en master : "MCU: %s CLK=%dMHz", "CONFIG: %s (%db / %db), last reset: …", "Voltage: %d.%02dV (…)", "DEVICES DETECTED: SPI=%d (%d errors), I2C=%d (%d errors)", "GYRO: (n) …", "ACC: …", et une ligne GPS enrichie (format exact non confirmé, peut contenir la position).
- Les deux : "CPU:%d%%, cycle time: …" et "Arming disable flags: NOM…".
- `diff all` contient `mcu_id <hex>` (UID brut du processeur) et `signature`. La station les masque avant d'écrire un fichier (fonction masquerPrive de outils/lib/cli-bf.mjs), comme les positions GPS.
- Commande CLI `waypoint` : seulement en master, compilée avec ENABLE_FLIGHT_PLAN.
- Licences : Betaflight, INAV et ArduPilot sont en GPL-3 : on reprend les faits, pas le code.
