# Vol d'essai — drone 2 (préparé le 03/12/2026)

## Bloquant avant de voler
- [ ] La carte reçoit la manette : onglet Récepteur, les barres bougent avec les manches (au 03/12 : RXLOSS, aucun signal).
- [ ] Chaque interrupteur de la manette allume le bon mode dans l'onglet Modes (tableau ci-dessous).
- [ ] Casque lié à l'O3 : image visible.

## Interrupteurs (lus dans le diff du 03/12 11:37)
| Voie | Position | Mode | Effet |
|---|---|---|---|
| AUX1 (voie 5) | haut | ARM | moteurs armés ; bas = coupés net, le drone tombe |
| AUX3 (voie 7) | bas / milieu / haut | Acro / Horizon / Angle | Angle = le drone se remet à plat seul |
| AUX4 (voie 8) | haut | GPS RESCUE | retour au point de décollage |
| AUX5 (voie 9) | haut | TURTLE | retourner le drone posé sur le dos |
| AUX8 (voie 12) | haut | BEEPER | bip pour le retrouver |

Sur quel bouton de la DJI RC 3 tombe chaque voie : à vérifier dans l'onglet Modes, manette allumée.

## Sur place
- [ ] Batterie chargée à 4,2 V par cellule (au 03/12 : 3,79 V, niveau stockage).
- [ ] Hélices : bon sens, bien serrées.
- [ ] Attendre au moins 8 satellites avant d'armer (sinon l'armement est refusé).
- [ ] Le point maison s'enregistre au premier armement.
- [ ] Premier décollage en Angle, bas, au-dessus de l'herbe.
- [ ] Tester GPS Rescue une fois en l'air, à plus de 30 m de distance, prêt à reprendre la main.
- [ ] O3 : ne pas le laisser allumé longtemps au sol, il chauffe.

## Rebond à l'atterrissage
Cause probable : le mode air (PID actifs gaz à zéro) et le ralenti dynamique (`dyn_idle_min_rpm = 25`).
Geste : couper l'armement dès que les patins touchent le sol, gaz à zéro.
Si ça rebondit quand même : en parler avant de changer un réglage.

## Luminosité de la caméra
Dans le casque, pas sur le PC : réglages caméra de l'O3 (EV, mode auto ou manuel), possible seulement une fois l'O3 lié.
