# Essai SBUS O3 → carte — drone 2 (préparé le 08/12/2026)

But : que la manette DJI RC3 fasse bouger les barres de l'onglet Récepteur.
Problème : RXLOSS, 0 canal, alors que le casque voit la RC3 (journal, 03 → 05/12).
Pistes de Hoàng pas encore essayées : 1) débrancher le récepteur ELRS · 2) reflasher Betaflight.

On fait **une piste à la fois** et on teste après chacune. Si ça marche, on s'arrête là.

```
0. Préparer ─► 1. ELRS débranché ─► test ─► ça marche ? ─► FINI
                                             │ non
                                             ▼
                        2. Reflash Betaflight ─► remettre les réglages ─► test
```

## 0. Préparer (5 min)
- [ ] **Hélices enlevées.**
- [ ] Batterie chargée (l'O3 doit être sur batterie ; en USB seul il ne reçoit rien).
- [ ] Sauvegarde fraîche : drone en USB, puis
      `node D:/Issuru/outils/bilan.mjs`
      (lecture seule ; écrit un nouveau `diff all` seulement si les réglages ont changé.
      Dernière copie connue : `betaflight/drone-2/2026-12-05_12-49_diff-all.txt`.)
- [ ] Photo du dessus et du dessous de la carte (où est soudé le récepteur ELRS ?).

## Le test (à refaire après chaque piste)
1. Drone en USB **et** batterie branchée (O3 allumé, casque lié à l'O3).
2. Manette RC3 allumée, liée au casque.
3. Betaflight → onglet **Receiver** : bouger les manches.
   - ✅ Les barres bougent → c'est réglé. Vérifier l'ordre (Roll, Pitch, Yaw, Throttle).
   - ❌ Toutes les barres restent à 1500 → piste suivante.
4. Option : `node D:/Issuru/outils/bilan.mjs` pour garder une trace.

## 1. Débrancher le récepteur ELRS (2 min, sans risque)
- [ ] Batterie **débranchée** avant de toucher aux fils.
- [ ] Débrancher la prise du récepteur ELRS (ou couper son fil RX/TX s'il est soudé ; ne rien dessouder sans en parler).
- [ ] Ne **pas** toucher au câble O3 (Hoàng : « rien à changer, même pas l'ordre des fils »).
- [ ] Faire **le test**.

Pourquoi : la prise O3 envoie le SBUS sur RX1. Si l'ELRS est aussi relié à RX1/TX1,
les deux se gênent et la carte ne lit rien.

## 2. Reflasher Betaflight (20 min)
Seulement si la piste 1 n'a rien donné.

Betaflight (app.betaflight.com) → onglet **Flash** → comme la capture de Hoàng :

| Choix | Valeur |
|---|---|
| Carte | FLYWOOF722PROV2 |
| Version | 4.5.3 |
| Radio Protocol | **SBUS** |
| Telemetry Protocol | None |
| OSD Protocol | **Digital** |
| Motor Protocol | DSHOT |
| Autres options | GPS, LED Strip, Range Finder, VTX, Acro Trainer (comme avant) |

- [ ] **Full chip erase** : laisser éteint (on remet les réglages après).
- [ ] Flasher, puis se reconnecter.

### Remettre les réglages
- [ ] Onglet **CLI** → coller **tout** le contenu de la dernière sauvegarde `diff all`
      (il finit par `save`, la carte redémarre seule).
- [ ] Vérifier dans **Ports** :
      UART1 = Serial Rx · UART2 = GPS · UART3 = MSP + VTX (MSP + Displayport).
- [ ] Vérifier dans **Receiver** : Serial (via UART) + **SBUS**.
- [ ] Faire **le test**.

## Si rien ne marche après les 2 pistes
- Demander à Hoàng : « Tu l'as fait toi-même avec O3 + RC3 + Goggles 3 ? »
  (pas vérifié que ce trio sort bien le SBUS vers la carte).
- Chercher dans le casque un réglage de sortie SBUS / mode de la manette.
- Solution de repli : piloter en ELRS (`set serialrx_provider = CRSF` + `save`), l'O3 ne fait que la vidéo.

## Résultat (à remplir)
| Piste | Date | Barres bougent ? | Note |
|---|---|---|---|
| 1. ELRS débranché | | | |
| 2. Reflash | | | |
