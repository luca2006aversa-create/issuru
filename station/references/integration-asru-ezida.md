# Missions ↔ Ašru ↔ Ezida — note d'intégration

> Station Issuru · 01/12/2026 · **proposition** : rien n'a été modifié dans `D:\Archi\cartographie\`.
> Les changements côté Ašru sont listés pour que Luca les valide.

## 1. La boucle complète

```
Ašru : site (emprise)          Issuru : planificateur              Drone
  GET /sites/{id}  ──────────→  emprise → mètres autour du    ──→  fichier mission (lat/lon,
  (WGS84, reste dans Ašru)      décollage (dans le navigateur)       hors D:\Issuru, supprimé)
                                mission.json : mètres + site.id           │ vol
                                                                          ↓
Ašru : relevé ←───────────── photos / images tirées de la vidéo ←── carte SD / O3
  POST /sites/{id}/photos       → orthophoto (calée comme old_maps)
  drone_check() = recouvrement  → modèle 3D (viewer3d)
```

## 2. Aller : un site Ašru devient une zone de mission

- Ašru a déjà tout : `data/sites/<id>/site.json` → `emprise` (GeoJSON WGS84), `bbox`, `centre`, `crs`.
- Côté Issuru, la page lit l'emprise **dans le navigateur**, la convertit en mètres avec `depuisLatLon()` (`outils/lib/mission.mjs`) par rapport au point de décollage, puis **oublie** les degrés.
- Le fichier `mission.json` garde seulement `site: { source: 'asru', id: 'AAAA-MM-JJ_nom' }` + la zone en mètres. Aucune position dans `D:\Issuru`.
- Le bouton « Depuis Ašru » existe déjà dans la page, désactivé.

**Ce qu'il faudrait (à valider)** :

| Où | Quoi | Pourquoi |
|---|---|---|
| Ašru (port 8000) | autoriser `http://127.0.0.1:8778` à lire `GET /sites` et `GET /sites/{id}` (CORS), ou | la page Issuru est sur un autre port |
| Issuru `outils/serveur.mjs` | une route relais `GET /asru/sites/:id` → `127.0.0.1:8000` (local seulement) | évite de toucher Ašru ; **noté dans etat.md, serveur pas modifié** |
| Point de décollage | choisi sur la carte Ašru (qui affiche déjà le site) **ou** tapé dans les cases masquées | Ašru montre la carte ; Issuru n'affiche jamais de position |

## 3. Retour : le relevé revient dans Ašru

1. **Images** : vidéo O3 → 1 image toutes les N s (intervalle donné par le planificateur) ; ou photos d'une caméra tournée vers le bas.
2. **Envoi** : `POST /sites/{id}/photos` existe déjà (`api/infos.py`). `core/photos.py` lit l'EXIF et le XMP DJI ; `drone_check()` estime déjà le recouvrement → contrôle direct de la mission.
   - Images tirées d'une vidéo O3 = **sans EXIF GPS** : il faudra les recaler avec le SRT du vol (`outils/srt-dji.mjs` sait le lire) — sans jamais écrire le GPS dans `D:\Issuru`.
3. **Orthophoto** : même chemin que les cartes anciennes calées (`core/old_maps.py`) → nouvelle génération du site.
4. **Modèle 3D** : `viewer3d.html` + `core/scene3d.py` lisent du glb. Il manque l'import (glTF / PLY / LAS) → **nouveau routeur `api/releves.py` + dossier `data/sites/<id>/releves/`** à proposer.
5. **Calcul photogrammétrique** : rien n'existe. Piste : **OpenDroneMap / WebODM** en local (Docker, licence AGPL). **À installer seulement avec l'accord de Luca.**

### Changements proposés dans Ašru (aucun fait)

- [ ] CORS ou relais pour la lecture des sites (ci-dessus).
- [ ] `photos/drone/` : accepter des images sans EXIF + un fichier de recalage.
- [ ] `releves/` : orthophoto (GeoTIFF) + modèle (glb) + `mission.json` associé.
- [ ] Une « génération » de site de type `releve-drone` dans `generations[]`.
- [ ] Fond CARTO dans `frontend/sitescope.js` (OSM bloqué sur ce réseau).

## 4. La place du drone dans Ezida

```
Ezida (appli)
 ├─ Flotte ........ drone/flotte.json  (déjà écrit par bilan.mjs)
 ├─ Bilans ........ drone/bilans/<drone>/*.json  (format 1)
 ├─ Entretien ..... à créer : hélices, moteurs, batteries (cycles), visserie
 ├─ Missions ...... station/missions/*.json  (mètres seulement)
 └─ Relevés ....... lien vers le site Ašru (id), jamais de position
```

- **Flotte** : une carte par drone (nom, carte de vol, firmware, dernier bilan, verdict) → jauge « prêt à voler ».
- **Bilans** : courbe dans le temps (vibrations, tension, alertes) depuis les JSON format 1.
- **Entretien** : compteurs simples (vols, minutes, batteries) → rappel quand un seuil est passé. Format à décider.
- **Missions / relevés** : liste avec surface, durée, batteries, lien vers le site Ašru.
- Ezida lit des fichiers locaux : rien en ligne, rien de positionnel.

## 5. Décisions pour Luca

Reprises dans `D:\Issuru\station\etat.md` (section « Décisions à valider — missions »).
