# Station Issuru — feuille de route

> La « station sol » d'Issuru : **brancher → comprendre → régler → voler → analyser → missions**.
> 🔁 Pour reprendre le travail : `D:\Issuru\station\etat.md`.

## 1. Le schéma

```
 🚁 drone ──USB──► pont série ──► MSP + CLI ──► diagnostic ──► rapport daté
                                                                  │
                    ┌───────────────────────┬─────────────────────┤
              commande bilan          interface web          Ezida · Ašru
              (Claude, terminal)      (station/, phase 2)    (phase 5)
```

## 2. Les 5 couches

Chaque couche ne parle qu'à sa voisine. On change une couche sans casser les autres.

| | Couche | Fichiers | Règle |
|---|---|---|---|
| 1 | 🔌 Transport | `outils/usb/pont-serie.ps1` · `outils/usb/usb.mjs` | Node, Windows. Plus tard : Web Serial dans la page, radio télémétrie. |
| 2 | 🗣️ Protocoles | `outils/lib/msp.mjs` · `msp-messages.mjs` · `cli-bf.mjs` | **Purs** : marchent dans Node **et** dans le navigateur (pas de `node:`). |
| 3 | 🧠 Comprendre | `outils/lib/diagnostic.mjs` · `betaflight.mjs` | Explications en français simple. |
| 4 | 📄 Rapports | `drone/bilans/<drone>/AAAA-MM-JJ_HH-MM.json` + `.md` | Format stable (`format: 1`) : l'interface et Ezida lisent ça. |
| 5 | 🖥️ Interfaces | `outils/bilan.mjs` · `station/` (web) | Charte sombre, jauges, icônes au trait. |

Le transport a toujours la même forme : `{ ecrire(octets), surDonnees(fn), fermer() }`.
→ le vrai drone, le faux drone (tests) et Web Serial sont interchangeables.

## 3. Les phases

### Phase 0 — Fondations ⏳ (presque finie : code + 25 tests verts, reste le 1er vrai bilan)
Bilan complet en une commande : identité de la carte, gyro, accéléro, horizon, manette, batterie,
GPS, processeur, raisons de non-armement, sauvegarde datée du `diff all`, reconnaissance du drone (flotte).

### Phase 1 — Mettre en place le drone 2
Réglages **sûrs** par « recettes » (OSD, modes, failsafe, batterie, rates, enregistrement) :
```
sauvegarde → avant/après → accord de Luca → appliquer → save → re-vérifier → journal
```
Prévu : `outils/regler.mjs` + `drone/recettes/*.txt`.

### Phase 2 — Interface web (inspirée de Betaflight Configurator)
`http://127.0.0.1:8777/station/`, servie par `outils/serveur.mjs`. Onglets prévus :
Accueil (bilan) · Drone 3D (three.js du simulateur) · Manette · Modes · Moteurs (sans hélices) ·
OSD (glisser-déposer) · Réglages guidés · Historique.
Direct : le serveur tient le port USB, la page reçoit les mesures en flux (SSE), sans dépendance.

### Phase 3 — Analyse des vols
Blackbox (vibrations, filtres), SRT DJI (`srt-dji.mjs` existe), batterie, comparaison de vols.
Traces en **mètres depuis le décollage**, jamais en coordonnées.

### Phase 4 — Missions GPS et zones d'analyse (pro)
Dessiner une zone → grille de vol (recouvrement des photos, précision au sol) → export vers un
firmware qui sait voler seul → photos → modèle 3D / orthophoto → analyse du site.
⚠️ **Betaflight 4.5 ne fait pas de missions** (seulement le retour GPS). Pistes :
- Betaflight **master** a une commande CLI `waypoint` (seulement si la carte est compilée avec
  `ENABLE_FLIGHT_PLAN`) → à tester d'abord, c'est le moins cher.
- Sinon INAV ou ArduPilot + GPS + compas : choix du matériel à décider avec Luca.
- **01/12 : étude + prototype faits** → `references/missions.md` (waypoint 2026.6 expérimental, ArduPilot impossible sur la F722, INAV proposé), page `missions/`, `outils/lib/mission.mjs`. Décisions : `etat.md`.
- Avant toute mission : un **test gyro automatique** (quart de tour à la main → l'angle mesuré doit
  faire ~90°) pour valider l'échelle du gyro.

### Phase 5 — Lien avec Ezida et Ašru
Ezida lit les rapports JSON (état de la flotte, dernier bilan, entretien).
Les relevés de site (phase 4) vont vers Ašru / SiteScope (cartographie d'archi).
→ Proposition détaillée (rien touché dans Ašru) : `references/integration-asru-ezida.md`.

## 4. Règles de sécurité
- 🪛 **Hélices enlevées** dès que le drone est branché au PC.
- 👀 **Lecture libre, écriture sous accord** : seul `regler.mjs` écrira, après le « oui » de Luca,
  avec sauvegarde avant et vérification après.
- ⛔ Jamais : `defaults`, flasher, `bl` / `dfu`, moteurs avec hélices.
- 🛰️ GPS : jamais de latitude/longitude affichée, écrite ou envoyée (règle `vols-gps`). Le décodeur MSP les jette.
- 🔌 Un seul programme tient le port USB : fermer Betaflight et DJI Assistant avant un bilan.
- 📦 Node seul, aucune dépendance npm.

## 5. Open source : comment on s'en sert
Betaflight, INAV et ArduPilot sont **libres (GPL-3)**.
- ✅ On lit leur code et leur doc. On réutilise les **faits** : numéros MSP, noms des réglages, formats de fichiers.
- ❌ On ne recopie pas de gros morceaux de leur code : le nôtre reste à nous (porte ouverte à un usage pro).
- 📚 Ce qu'on apprend est rangé dans `station/references/` → pas besoin de refaire la recherche.

## 6. Décisions
| Date | Décision |
|---|---|
| 2026-11-30 | Nom : **Station Issuru**. Moteur dans `outils/`, page dans `station/` (comme le simulateur). |
| 2026-11-30 | USB sous Windows sans rien installer : pont PowerShell (.NET SerialPort). |
| 2026-11-30 | Protocoles purs (Node + navigateur) : la page web réutilisera le même code. |
| 2026-11-30 | Plusieurs drones : reconnus par l'identifiant unique de la carte (`drone/flotte.json`). |
| 2026-12-01 | L'identifiant de la carte (UID) n'est gardé que sous forme d'empreinte (FNV-1a), jamais en clair. |
| 2026-12-01 | `mcu_id`, `signature` et toute position GPS sont masqués dans les rapports et les diffs (`masquerPrive`). |
| 2026-12-01 | Fin de bilan par `exit noreboot`. Vrai 4.5.3 : la carte redémarre sans rien écrire (rien enregistré, réglages inchangés) → simple remarque, pas d'alerte. |
| 2026-12-01 | Liste blanche MSP : la station n'envoie que des demandes de lecture ; les commandes d'écriture sont refusées par le client. |
| 2026-12-01 | Octets interdits hors trame : `R`, `F`, `0x02`, `0x04`, `#` seul (ils ouvrent DFU, flash ou CLI). |
| 2026-12-01 | Le diff all est masqué et écrit seulement s'il a changé depuis le dernier (pas de doublons). |
| 2026-12-01 | Accéléro : 2048 par g (Betaflight 4.5+), détection auto sinon + alerte « échelle inhabituelle ». |
| 2026-12-01 | Gyro : valeur / 16,4 = °/s — **hypothèse** à vérifier sur le vrai drone (quart de tour). |
| 2026-12-01 | Faux drone (simulation) pour tester sans matériel ; tests avec `node:test`, sans dépendance. |
| 2026-12-01 | Adaptateur série (CP210x, CH340…) : jamais ouvert tout seul, seulement avec `--port COMx --adaptateur`, et sans DTR/RTS. DJI et DFU : toujours refusés. |
| 2026-12-01 | Le CLI est lu sur toute carte Betaflight (le redémarrage en sortie est sans danger) ; autre firmware → bilan MSP seul. |
| 2026-12-01 | Le diff all n'est enregistré que s'il est complet (va jusqu'à la ligne `save` ; vrai 4.5.3 : pas de `batch end`). |
| 2026-12-01 | Ctrl+C : 1er appui = arrêt propre (CLI refermé), 2e = arrêt immédiat ; un bilan interrompu n'écrit rien. |
| 2026-12-01 | Drone sans empreinte → dossier `inconnu` ; un nouveau dossier ne réutilise jamais un nom déjà sur le disque. |
