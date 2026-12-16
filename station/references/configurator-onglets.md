# Betaflight Configurator : onglets, mesures live, OSD, DJI (référence Station)

Daté 2026-11-30. Sources lues moi-même sauf mention "(non vérifié)".
Dépôt lu : `betaflight/betaflight-configurator` branche `master` (commit du 2026-11-30, `package.json` : nom `betaflight-app`, version 2026.12.0, licence **GPL-3.0**). Firmware : `betaflight/betaflight` master. Docs : `betaflight/betaflight.com` master.
Base brute : `https://raw.githubusercontent.com/betaflight/betaflight-configurator/master/`

## 0. Surprises (contredisent les idées reçues)
- Le Configurator n'est plus jQuery + `src/js/tabs/*.js` : `master` est en **Vue 3 + TypeScript + Pinia**. Les onglets sont `src/components/tabs/*Tab.vue`, la logique dans `src/composables/<onglet>/`, les décodeurs MSP dans `src/js/msp/MSPHelper.ts`, les codes dans `src/js/msp/MSPCodes.ts`.
- L'onglet **Pre-Flight** n'est pas un test du drone : c'est un go/no-go **météo** (vent, visibilité, pluie, indice solaire/Kp). Il appelle open-meteo.com et services.swpc.noaa.gov depuis le navigateur.
- L'onglet **Flight Plan** (waypoints, carte, profil d'altitude) envoie les points au drone par **commandes CLI** (`waypoint list`, `waypoint clear`, `save`), pas par MSP (`MSP_WP`=118 et `MSP_SET_WP`=209 sont marqués "Not used").
- Le bit 10 d'une position OSD n'est PAS un "blink" : c'est le bit de poids fort de X pour l'OSD HD (x jusqu'à 63).
- Le wiki Rx.md liste encore `SPEKTRUM1024 = 0` ; le firmware actuel a `NONE` en 0 (`SPEK2048`=1, `SBUS`=2). Dans le CLI, utiliser le **nom** (`SBUS`), pas le numéro.
- Betaflight ne gère PAS la radio DJI : le DJI FPV Remote Controller 3 parle à l'O3 ; Betaflight ne voit qu'un SBUS qui sort de l'O3 (partie DJI non vérifiée, voir §4).

## 1. Onglets (liste = `src/components/sidebar/sidebar_items.ts`)
Source : `.../src/components/sidebar/sidebar_items.ts` et `.../src/components/tabs/`.
Importance : 1 = vital, 2 = utile, 3 = avancé (pour monter un drone avec O3 + radio DJI).
Mode : D = affiché déconnecté, C = connecté, E = mode expert seulement.
MSP : code numérique entre parenthèses quand lu dans `MSPCodes.ts`. SET_* = écriture, puis `MSP_EEPROM_WRITE` (250) pour enregistrer.

| Onglet (clé) | Mode | Montre / permet | MSP principaux | Imp. |
|---|---|---|---|---|
| Welcome (landing) | D | accueil, choix du port | aucun | 3 |
| Firmware Flasher (firmware_flasher) | D | choisir carte + version, compiler (cloud build) et flasher (DFU/UART) | aucun MSP (DFU), `MSP_REBOOT` (68) | 1 |
| Help (help) | D | liens doc/communauté | aucun | 3 |
| Pre-Flight (preflight) | D | go/no-go météo + position | aucun (HTTP externe) | 3 |
| Flight Plan (flight_plan) | D, C, E | carte, waypoints, profil d'élévation | CLI `waypoint ...` | 3 (plus tard : modèle pour nos missions) |
| Setup (setup) | C | modèle 3D, horizon, batterie, RSSI, GPS, drapeaux de refus d'armement, calibration accéléro, reset | `MSP_ATTITUDE` (108), `MSP_STATUS_EX` (150), `MSP_ANALOG` (110), `MSP_BATTERY_STATE` (130), `MSP_RAW_GPS` (106), `MSP_ACC_CALIBRATION` (205), `MSP_ACC_TRIM`, `MSP_RESET_CONF` | 1 |
| Sensors (sensors) | C | graphes gyro / accéléro / mag / baro / sonar / debug en direct, alignement carte | `MSP_RAW_IMU` (102), `MSP_ATTITUDE`, `MSP_ALTITUDE` (109), `MSP_DEBUG`, `MSP_SENSOR_CONFIG` (96), `MSP_BOARD_ALIGNMENT_CONFIG` | 2 |
| Ports (ports) | C | rôle de chaque UART : MSP, Serial RX, périphériques (VTX MSP, GPS, ESC sensor...), vitesse ; détecte les conflits | `MSP_CF_SERIAL_CONFIG` (54) / `MSP_SET_CF_SERIAL_CONFIG` (55), MSP2 `0x1009` / `0x100a` | 1 |
| Configuration (configuration) | C | type de récepteur, protocole ESC/DShot, fréquence PID, arming, bip, nom du drone, features (OSD, GPS...) | `MSP_ADVANCED_CONFIG` (90), `MSP_ARMING_CONFIG` (61), `MSP_FEATURE_CONFIG` (36), `MSP_RX_CONFIG` (44), `MSP_BEEPER_CONFIG`, `MSP_SENSOR_CONFIG`, `MSP_NAME` (10) puis MSP2_GET_TEXT, SET_* | 1 |
| Power (power) | C | source de tension/courant, échelle, nb éléments, seuils min/max/alerte, calibration | `MSP_BATTERY_CONFIG` (32), `MSP_VOLTAGE_METERS` (128), `MSP_CURRENT_METERS` (129), `MSP_BATTERY_STATE`, `MSP_SELECT_SETTING` (210) | 2 |
| Failsafe (failsafe) | C, E | que faire si le signal radio est perdu, GPS rescue | `MSP_FAILSAFE_CONFIG` (75), `MSP_RXFAIL_CONFIG` (77), `MSP_GPS_RESCUE` (135) | 1 (à régler avant le 1er vol) |
| Presets (presets) | C | catalogue de réglages (dépôt GitHub de presets), applique des lignes CLI | surtout CLI | 2 |
| PID Tuning (pid_tuning) | C | PID, filtres, curseurs simplifiés, rates (courbes), profils | `MSP_PID` (112), `MSP_PID_ADVANCED` (94), `MSP_FILTER_CONFIG` (92), `MSP_RC_TUNING` (111), `MSP_SIMPLIFIED_TUNING` (140), `MSP_SELECT_SETTING`, `MSP_COPY_PROFILE` | 2 |
| Receiver (receiver) | C | barres des canaux en direct, ordre des canaux (channel map), centre/min/max, deadband, RSSI, expo | `MSP_RC` (105), `MSP_RX_CONFIG` (44), `MSP_RX_MAP` (64), `MSP_RSSI_CONFIG` (50), `MSP_RC_TUNING`, `MSP_RC_DEADBAND`, `MSP_MODE_RANGES` (34) | 1 |
| Modes (auxiliary) | C | quel interrupteur (AUX) active quel mode (ARM, ANGLE, BEEPER, RESCUE...), plages de µs | `MSP_BOXNAMES` (116), `MSP_BOXIDS` (119), `MSP_MODE_RANGES`, `MSP_RC`, `MSP_STATUS` (101) | 1 |
| Adjustments (adjustments) | C, E | changer un réglage en vol avec un potentiomètre/interrupteur | `MSP_ADJUSTMENT_RANGES` (52), `MSP_BOXNAMES`, `MSP_RC` | 3 |
| Servos (servos) | C | servos (fixed-wing/gimbal), souvent masqué | `MSP_SERVO_CONFIGURATIONS`, `MSP_SERVO`, `MSP_SERVO_MIX_RULES` | 3 |
| GPS (gps) | C | config GPS, carte, satellites, compas, rescue | `MSP_RAW_GPS` (106), `MSP_COMP_GPS`, `MSP_GPSSVINFO`, `MSP_GPS_CONFIG`, `MSP_COMPASS_CONFIG` | 2 (clé pour la suite GPS) |
| Motors (motors) | C | **test moteurs** (curseurs), sens/ordre des sorties, DShot bidirectionnel, ESC | `MSP_MOTOR` (104), `MSP_SET_MOTOR` (214), `MSP_MOTOR_CONFIG` (131), `MSP_MOTOR_TELEMETRY` (139), `MSP_MIXER_CONFIG`, MSP2 `0x3001-0x3003` (réordonner, commande DShot) | 1 (hélices retirées !) |
| OSD (osd) | C | placer les éléments (aperçu), alarmes, stats, minuteurs, polices (MAX7456) | `MSP_OSD_CONFIG` (84) / `MSP_SET_OSD_CONFIG` (85), `MSP_OSD_CANVAS` (189), MSP2 `0x3005` (warnings) | 2 |
| VTX (vtx) | C | bande/canal/puissance, table VTX | `MSP_VTX_CONFIG` (88) / `MSP_SET_VTX_CONFIG` (89), `MSP_VTXTABLE_BAND` (137), `MSP_VTXTABLE_POWERLEVEL` (138), MSP2 `0x3004` | 3 pour O3 (canal/puissance se règlent dans les lunettes, non vérifié) |
| LED Strip (led_strip) | C | bande LED adressable | `MSP_LED_STRIP_CONFIG` (48), MSP2 `0x3008/0x3009` | 3 |
| Logging (logging) | C, E | enregistre capteurs/RC/moteurs en CSV depuis le PC | `MSP_RAW_IMU`, `MSP_MOTOR`, `MSP_RC` | 3 (idée utile pour la Station) |
| Onboard Logging / Blackbox (onboard_logging) | C | config du blackbox, flash/SD, télécharger les logs | `MSP_BLACKBOX_CONFIG` (80), `MSP_DATAFLASH_SUMMARY` (70), `MSP_SDCARD_SUMMARY` (79), lecture flash | 2 |
| Blackbox Viewer (blackbox_viewer) | D, C | lire un log (partagé) | aucun | 2 |
| Autotune (autotune) | D, C, E | analyse de log "chirp" -> gains PID conseillés (Bode, spectrogramme) | `MSP_SIMPLIFIED_TUNING` (140), `MSP_EEPROM_WRITE` | 3 |
| CLI (cli) | C | terminal texte (`diff all`, `dump`, `set`, `save`) | mode CLI (`#`), MSP2 `0x3010` (`CLI_SETTING`) | 1 (c'est notre base pour le bilan) |
| Backups / User Profile / Log | cachés | sauvegardes cloud, profil, journal de l'appli | aucun | 3 |

Autres codes utiles pour la Station (lus dans `MSPCodes.ts`) : `MSP_API_VERSION` 1, `MSP_FC_VARIANT` 2, `MSP_FC_VERSION` 3, `MSP_BOARD_INFO` 4, `MSP_BUILD_INFO` 5, `MSP_UID` 160, `MSP_SET_RAW_RC` 200, `MSP_EEPROM_WRITE` 250, `MSP2_MCU_INFO` 0x300c.
Visibilité conditionnelle : OSD n'apparaît que si la feature OSD est active, LED si LED_STRIP, GPS si le firmware a USE_GPS, Failsafe/Adjustments/Logging/Autotune/Flight Plan en mode expert.

## 2. Mesures en direct (Setup et Receiver)
Sources : `src/components/tabs/SetupTab.vue` (lignes ~625-725), `src/components/tabs/ReceiverTab.vue`, `src/composables/receiver/useReceiverData.ts`, `src/js/msp/MSPHelper.ts`, `src/js/serial_backend.ts`.

### Rythmes
| Donnée | Rythme | Détail |
|---|---|---|
| Setup rapide (attitude, sonar) | **33 ms** (~30 Hz) | `MSP_ATTITUDE` à chaque tick |
| Setup lent (batterie, RSSI, GPS, CPU, arming flags) | **250 ms** (4 Hz) | lit les valeurs mises à jour par le poller global |
| Poller global `update_live_status` | **250 ms** | enchaîne `MSP_ANALOG`, `MSP_BATTERY_STATE`, `MSP_BOXNAMES`, `MSP_STATUS_EX`, puis `MSP_RAW_GPS` si capteur GPS actif ; ne se ré-entre pas si la réponse est lente |
| Receiver : graphe + barres | **50 ms par défaut**, choix 10/20/30/40/50/100/250/500/1000 ms | réglage mémorisé (`rx_refresh_rate`) |
| Receiver : aperçu du modèle 3D | 33 ms | `MSP_RC` |

### Conversions (décodage dans `MSPHelper.ts`)
| Valeur | Octets MSP | Conversion | Affichage |
|---|---|---|---|
| Roll, Pitch | int16 | / 10 | degrés, 1 décimale |
| Cap (heading) | int16 | tel quel | degrés |
| Modèle 3D | - | degrés x 0.017453 (pi/180) ; pitch, yaw, roll multipliés par -1, yaw corrigé d'un offset initial | radians |
| Tension batterie | `MSP_ANALOG` : u8 (legacy, /10) puis, plus loin, u16 | **u16 / 100** (le u16 écrase le u8) | V |
| mAh consommés | u16 | tel quel | mAh |
| RSSI | u16, plage 0-1023 | **rssi / 1023 x 100** | % |
| Courant | int16 | / 100 | A |
| Latitude/longitude GPS | int32 | **/ 10 000 000** | degrés (4 décimales à l'écran) |
| Sonar | - | / 100 | m |
| Charge CPU | `config.cpuload` | tel quel | % |
| Boucle PID | `cycleTime` (µs) | pidHz = 1 000 000 / cycleTime ; gyroHz = pidHz x `pid_process_denom` | "gyro / pid" en kHz |
| Canaux radio | `MSP_RC` : u16 par canal, nombre = octets / 2 | µs, tel quel | barres sur échelle **800-2200 µs** ; défaut 1500 si absent ; test des modes en bornant 900-2099 |
| Réglages rates | u8 | / 100 (RC_RATE, EXPO, super rate...) | 2 décimales |
| Cellules min/max/alerte | u8 /10 (ancien) ou u16 /100 | selon version d'API | V |

### Radio : canaux et SBUS (firmware)
Sources : `src/main/rx/sbus_channels.c`, `src/main/rx/sbus.c`.
- Valeur SBUS brute (11 bits, 173 à 1812 ~ 988 à 2012 µs) -> µs = **5 x raw / 8 + 880**.
- Débit SBUS 100 000 bauds (8E2) ; 200 000 si `sbus_baud_fast = ON`. Le drapeau failsafe SBUS fait passer en failsafe.
- Ordre des canaux : `AETR1234` (FrSky/Futaba) ou `TAER1234` (Spektrum) ; lettres A E R T 1-4 (`ReceiverTab.vue`).

### Drapeaux de refus d'armement (Setup), ordre des bits
NO_GYRO, FAILSAFE, RX_FAILSAFE, NOT_DISARMED, BOXFAILSAFE, RUNAWAY_TAKEOFF, CRASH_DETECTED, THROTTLE, ANGLE, BOOT_GRACE_TIME, NOPREARM, LOAD, CALIBRATING, CLI, CMS_MENU, BST, MSP, PARALYZE, GPS, RESC, RPMFILTER (devient DSHOT_TELEM en API 1.46+), REBOOT_REQUIRED, DSHOT_BITBANG, ACC_CALIBRATION, MOTOR_PROTOCOL, puis (API 1.47+) CRASHFLIP, ALTHOLD, POSHOLD, (1.48+) AUTOPILOT. Lu depuis `MSP_STATUS_EX` : `armingDisableFlags` = u32, nombre de bits = `armingDisableCount`.
Idée Station : afficher ces drapeaux sous forme de liste "pourquoi je ne m'arme pas" (c'est le meilleur écran pour un débutant).

## 3. OSD
Sources : `src/main/osd/osd.h`, `src/main/cli/settings.c`, `src/main/io/displayport_msp.c` (firmware) ; `src/components/tabs/osd/osd.ts` (Configurator) ; `https://raw.githubusercontent.com/betaflight/betaflight.com/master/docs/development/API/DisplayPort.md`.

### Codage de la position (16 bits, valeur du CLI `osd_xxx_pos`)
```
bit  15 14 | 13 12 11 | 10     | 9 8 7 6 5 | 4 3 2 1 0
     type  | profils  | X bit5 | Y (5 bits)| X (bits 0-4)
```
- Y = (valeur >> 5) & 31. X = (valeur & 31) | ((valeur >> 5) & 32) -> X de 0 à 63.
- Visible dans le profil p (1 à 3) : bit `11 + p - 1` (`0x0800`, `0x1000`, `0x2000`). `OSD_PROFILE_COUNT = 3`.
- Type/variante : bits 14-15 (`0xC000`), certains éléments ont des variantes.
- Construire : `valeur = (x & 31) | ((x << 5) & 0x400) | ((y & 31) << 5) | (0x0800 << (p-1))`.
- Exemples calculés : x=2, y=10, profil 1 visible -> `0x0942` = 2370 ; x=40, y=5 visible profils 1+2+3 -> 8 + 1024 + 160 + 14336 = **15528** (x>31 : bit 10 nécessaire, l'ancien codage SD ne le gardait pas).
- Index de position = `colonnes x y + x` (le Configurator le calcule avec la taille de la grille).
- `OSD_POSCFG_MAX = 65535` (16 bits). Le Configurator associe la N-ième valeur reçue au N-ième élément de `DISPLAY_FIELDS` : **l'ordre = celui de l'enum firmware `osd_items_e`**, des éléments sont ajoutés selon la version d'API (1.45, 1.46, 1.47, 1.48).

### Grille
| Mode | Colonnes x lignes | Source |
|---|---|---|
| PAL | 30 x 16 | configurateur `VIDEO_DEFAULTS` |
| NTSC | 30 x 13 | idem |
| HD (DJI, HDZero, Walksnail) | **53 x 20** par défaut (`OSD_HD_COLS/ROWS`) ; max 63 x 31 (`OSD_CANVAS_COLS_MAX/ROWS_MAX`) | `osd.h` |
- Le VTX peut annoncer sa taille réelle : `MSP_SET_OSD_CANVAS` (188, VTX -> FC, 2 octets cols/rows) met `vcd_video_system = HD` tout seul ; le Configurator lit `MSP_OSD_CANVAS` (189). Réglages CLI : `osd_canvas_width`, `osd_canvas_height`.
- `vcd_video_system` : `AUTO`, `PAL`, `NTSC`, `HD`.

### Éléments (noms CLI `osd_<nom>_pos`, 94 lus dans `settings.c`)
Ordre = ordre alphabétique de la liste du firmware (pas l'ordre des octets MSP).
`vbat rssi link_quality link_tx_power rssi_dbm rsnr tim_1 tim_2 remaining_time_estimate flymode anti_gravity g_force throttle vtx_channel crosshairs ah_sbar ah current mah_drawn wh_drawn motor_diag craft_name pilot_name gps_speed gps_lon gps_lat gps_lap_curr gps_lap_prev gps_lap_best3 gps_sats home_dir home_dist flight_dist compass_bar altitude pid_roll pid_pitch pid_yaw debug debug2 power pidrate_profile warnings avg_cell_voltage pit_ang rol_ang battery_usage disarmed nheading up_down_reference ready_mode pos_hold_ready nvario esc_tmp esc_rpm esc_rpm_freq rtc_date_time adjustment_range flip_arrow core_temp log_status stick_overlay_left stick_overlay_right rate_profile_name pid_profile_name battery_profile_name profile_name rcchannels camera_frame efficiency total_flights aux sys_goggle_voltage sys_vtx_voltage sys_bitrate sys_delay sys_distance sys_lq sys_goggle_dvr sys_vtx_dvr sys_warnings sys_vtx_temp sys_fan_speed lidar_dist custom_serial_text wp_number wp_current_lat wp_current_lon wp_current_alt wp_distance wp_direction wp_next_number wp_eta nav_map`
- Stats : `osd_stat_*` (max_speed, max_distance, min_battery, end_battery, battery, min_rssi, max_current, used_mah, max_altitude, blackbox, ...) ; minuteurs `osd_timer_1/2` ; avertissements dans `osd_warnings_bitmask`-like (non vérifié le nom exact) ; profils : `osd_profile` (1-3), `osd_profile_N_name`.
- Éléments `sys_*` (tension lunettes, bitrate, délai, DVR, fan...) : spécifiques aux systèmes numériques (apparaissent en API 1.45+).

### Réglages pour un OSD sur O3 + Goggles 3
| Réglage | Valeur | Source |
|---|---|---|
| Fonction du port série relié à l'O3 | **MSP** + **VTX (MSP + DisplayPort)** = `FUNCTION_MSP` (1) + `FUNCTION_VTX_MSP` (131072) = masque **131073** ; le Configurator exige MSP activé en plus de VTX_MSP | `io/serial.h` ; `usePortsConfiguration.ts` |
| `osd_displayport_device` | `AUTO` (défaut) ou **`MSP`** (valeurs : NONE, AUTO, MAX7456, MSP, FRSKYOSD, FBOSD) | `settings.c` |
| `vcd_video_system` | `HD` (se met seul à la réception du canevas) ; si le firmware n'a pas `USE_OSD_SD`, il force HD pour MSP | `displayport_msp.c` |
| Canevas | 53 x 20 défaut, remplacé par la valeur annoncée par l'O3 | `osd.c`, DisplayPort.md |
| `displayport_msp_col_adjust` / `row_adjust` | 0 ; plages -6..0 / -3..0 (ne servent qu'en SD) | `settings.c` |
| `displayport_msp_fonts` | tableau de 4 (banques de 256 caractères par gravité d'alerte) | `settings.c` |
| `displayport_msp_use_device_blink` | OFF/ON | `settings.c` |
| Feature | `OSD` activée (Configuration) | sidebar |
| Débit du port MSP | 115200 (non vérifié pour l'O3 ; le firmware prend le défaut MSP si "AUTO") | `msp_serial.c` pour le repli |
- Police : le gestionnaire de police du Configurator ne concerne que les puces MAX7456 ; en numérique la police est celle des lunettes/VTX (réglage dans les lunettes, non vérifié pour Goggles 3).
- La doc dit que l'OSD de l'O3 n'est que **partiellement** implémenté, certains caractères mal dessinés (docs vtx.md, `https://raw.githubusercontent.com/betaflight/betaflight.com/master/docs/wiki/getting-started/hardware/vtx.md`, peut être périmé).
- Dans les lunettes (non vérifié) : activer l'affichage OSD "Betaflight"/mode personnalisé ; la liste des écrans dépend du firmware DJI.

## 4. Radio DJI FPV Remote Controller 3 via O3 : ce que Betaflight doit voir
Sources : `https://raw.githubusercontent.com/betaflight/betaflight.com/master/docs/wiki/guides/current/Rx.md` et `.../SBus-FPort-and-OpenTX.md` ; `src/main/rx/sbus.c`, `src/main/io/serial.h`, `settings.c`.
Partie DJI (câblage, appairage) : **(non vérifié)** : aucune doc officielle DJI lue.

Chaîne attendue (non vérifiée) : radio ->(2,4 GHz DJI)-> lunettes ->(O3)-> O3 Air Unit ->(fil SBUS)-> pad RX d'un UART du FC. L'O3 sort un SBUS standard (inversé).

| Réglage Betaflight | Valeur | Remarque / source |
|---|---|---|
| Port série du fil SBUS | UART libre : **Serial RX** coché (`FUNCTION_RX_SERIAL` = 64) | autre UART que celui du MSP/DisplayPort de l'O3 ; la soft-serial ne marche pas avec SBUS (1 Mbit/s dit le wiki, en fait 100 k bauds dans `sbus.c`) |
| Récepteur | `feature RX_SERIAL` (Configuration : "Serial RX") | Rx.md |
| `serialrx_provider` | `SBUS` | settings.c |
| `serialrx_inverted` | `OFF` en général | `sbus.c` : "On SBUS, SERIAL_INVERTED is default" ; `ON` = rend le signal non inversé |
| `serialrx_halfduplex` | `OFF` | sauf FPort |
| `sbus_baud_fast` | `OFF` d'abord | 200 000 bauds sinon |
| Inverseur matériel | sur F3 : `set sbus_inversion = OFF` (ancien) ; sur F4/F7/H7 le UART inverse en interne (non vérifié pour chaque carte) | Rx.md |
| Ordre des canaux (`map`) | `AETR1234` (à tester dans Receiver avec les manches) | non vérifié pour la radio DJI |
| `rx_min_usec` / `rx_max_usec` | plage de validité d'une impulsion (défauts firmware) | utilisés pour détecter un signal hors plage (`rx.c`) |
| `mid_rc`, `min_check`, `max_check` | à contrôler si les manches ne tombent pas à 1500 / ~1050 / ~1900 | `settings.c` |
| `rssi_channel` | 0 = désactivé ; sinon canal AUX 5+ (1-based) | Failsafe/Receiver tabs |

### Armement, enregistrement, O3 (non vérifié côté DJI)
- Betaflight a besoin d'un mode **ARM** sur un AUX (onglet Modes) ; sans ça le drone ne s'arme jamais. Les refus d'armement s'affichent dans Setup (liste §2). Raisons courantes : RXLOSS / RX_FAILSAFE (pas de signal SBUS), THROTTLE (gaz non à zéro), ANGLE (trop incliné), MSP/CLI (connecté en USB), NOPREARM, RUNAWAY_TAKEOFF.
- Enregistrement : l'O3 enregistre soit sur commande dans les lunettes, soit "au démarrage des moteurs" ; **comment l'O3 sait que le drone est armé** (probablement par la trame MSP/DisplayPort de l'OSD, ex. élément `sys_vtx_dvr`, `sys_goggle_dvr`) n'est pas documenté dans les sources lues : **à vérifier** au banc.
- `osd_displayport_device` doit parler à l'O3 en MSP pour que ce lien existe.

## 5. Les 5 écrans à copier en premier pour la Station
1. **Setup / bilan** (modèle 3D + drapeaux de refus d'armement + batterie + RSSI + boucle PID) : une page répond à "mon drone est-il prêt ?", avec peu de MSP (`STATUS_EX`, `ATTITUDE`, `ANALOG`) à 4 Hz et 30 Hz.
2. **Receiver** (barres de canaux 800-2200 µs, ordre `AETR`, RSSI) : sans signal SBUS correct, rien d'autre ne sert ; vérifie la radio DJI en 1 minute.
3. **Ports + Configuration** (UART MSP + VTX_MSP, UART Serial RX/SBUS, protocole ESC) : la majorité des "il ne s'arme pas" et "pas d'OSD" viennent d'ici ; copier les règles de conflit de `usePortsRules.ts`.
4. **Modes (Auxiliary)** (ARM, ANGLE, BEEPER sur AUX, avec la barre du canal en direct) : permet de créer l'interrupteur d'armement et de le vérifier avec le vrai manche.
5. **Motors (test moteurs sans hélices) + Failsafe** : vérifier sens et ordre des moteurs, puis régler le failsafe avant tout vol ; ce sont les seuls réglages dangereux, donc à guider pas à pas. (Le **CLI** reste un onglet de secours : `diff all` sert de sauvegarde et de base du bilan.)

## 6. Pistes de réutilisation
- GPL-3.0 : on peut s'inspirer et lire le code ; copier du code impose de publier la Station sous GPL-3.0 (à décider avant). Les structures MSP (tables ci-dessus) sont de simples faits.
- Réutiliser côté Node : décoder `MSPHelper.ts` (offsets, échelles) ; la doc des octets : `betaflight/betaflight` `src/main/msp/msp.c` et `msp_protocol.h` (non lus ici, **non vérifié**).
- Flight Plan : le Configurator fait déjà waypoints + profil d'altitude (open-meteo elevation) ; bon modèle pour nos zones GPS futures.
