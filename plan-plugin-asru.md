# Plan : Issuru devient un plugin d'Ašru + la Terre en 3D (02/12/2026)

Rien n'est codé. Ce plan attend l'accord de Luca.

## Ce que j'ai trouvé

- **Ašru n'a pas de système de plugins.** Le plus proche : l'espace « Labo », qui ouvre des essais dans un cadre (iframe).
- Ašru tourne dans Docker (port 8000), dépôt git partagé avec ton coéquipier, et il doit aller en ligne un jour.
  Le dossier `sitescope\` est en ce moment sur la branche `feature/mode-projet`, avec du travail non enregistré : je n'y touche pas.
- **Kibsu fait son globe avec CesiumJS** (chargé depuis internet), un relief mondial (`relief_terre.bin.z`, 4,5 Mo, environ 14 km par point)
  et des images NASA / GEBCO en ligne.
- Issuru a déjà : la photo NASA de la Terre (hors ligne) et le relief Copernicus à 30 m autour de 15 sorties.

## Le plan

```
Ašru (port 8000)                         Issuru (port 8777, ton PC)
┌──────────────────────┐                 ┌───────────────────────────┐
│ Espace « Plugins »   │ ── cadre ──▶    │ accueil · station · vols  │
│  liste plugins.json  │                 │ simulateur · scans · globe│
│  Issuru : allumé ?   │ ◀── « je suis là » (127.0.0.1 seulement)      │
└──────────────────────┘                 └───────────────────────────┘
```

1. **Ašru : un petit système de plugins** (branche `feature/plugins`, copie à part `sitescope-plugins`, son propre port).
   - un fichier `plugins.json` : nom, icône, adresse locale ;
   - un interrupteur par plugin dans les paramètres ;
   - le plugin s'ouvre dans un cadre, seulement s'il répond sur ton PC → **la version en ligne d'Ašru ne voit jamais tes vols**.
2. **Issuru : la page « Globe »** (`D:\Issuru\globe\`), avec CesiumJS comme Kibsu :

```
relief mondial Kibsu (14 km) ─┐
                              ├─▶ un seul relief ─▶ globe Cesium ─▶ zoom jusqu'au relief
relief Copernicus (30 m) ─────┘         ▲
photo NASA (hors ligne) ────────────────┘
tracés GPS des vols + scans 3D posés dessus (clic → fiche du vol, visionneuse du scan)
```

3. **Vérifier** dans le navigateur : Ašru → activer Issuru → Terre → zoom sur une sortie → tracé + scan. Capture.
4. Fusion dans `main` d'Ašru **seulement après ton accord**.

## Tes 3 choix
- Télécharger CesiumJS sur le PC (environ 40 Mo, gratuit) ou le charger d'internet comme Kibsu ?
- Images de près : hors ligne seulement (relief coloré, flou de près) ou photos satellite en ligne (le service voit la zone regardée) ?
- Le système de plugins : dans Ašru pour tout le monde, ou seulement chez toi ?
