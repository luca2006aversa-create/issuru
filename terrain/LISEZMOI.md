# Visionneuse terrain (Issuru) · Lot 1 « voir »

## Ce que c'est
Une seule visionneuse pour le site S5.
- **2D** : vue de dessus, perspective aplatie.
- **3D** : la perspective revient, la caméra se place un peu de côté.
- Le passage entre les deux est animé (environ 0,65 s).

Repère : mètres locaux. X = est, Y = nord, Z = haut. Aucune coordonnée GPS dans la page.

## Ouvrir
- Une fois le serveur Issuru redémarré : `http://127.0.0.1:8777/terrain/`
- Serveur de test : `http://127.0.0.1:8778/terrain/`

## Raccourcis
| Touche | Action |
|---|---|
| T | Passer 2D ↔ 3D |
| R | Recentrer sur tout le site |
| C | Mode cible (cliquer sur le sol ou un bloc) |
| Glisser | Déplacer la vue |
| Molette | Zoom (autour du curseur) |
| Clic droit | Tourner (2D) ou orbiter (3D) |
| Ctrl + glisser (3D) | Orbiter |
| Échap | Annuler la cible, fermer la photo |

## Couches (panneau de gauche)
- **Drone** : tracé des 446 poses, cônes de caméra. Clic sur un cône = sa photo.
- **Nuage de points** : sous-échantillonné.
- **Surfaces** et **Volumes** : maillages (les blocs peuvent se colorer par avancement).
- **Étude** : grille de l'îlot nord (hauteurs, couleur sol / bâti / végétation).

Une couche se charge à la première case cochée. La barre fine sous son nom montre l'avancement.

## Panneau de droite
- **Images** : études, cartes de profondeur, captures, photos.
- **Avancement** : nombre de blocs par état, liste, changement d'état (sauvé sur ce PC seulement). Bouton « Exporter le JSON ».
- **Zone** : meilleures vues pour la cible, avec un radar (centre = au-dessus, bord = horizon).

## Régénérer les données
```
python D:/Issuru/terrain/outils/preparer.py
```
Le contrat des fichiers (manifeste, couches, avancement, images) est dans `donnees/s5/`.
Les données sources (scans) sont en lecture seule.

## Limites connues
- Les photos pleine taille (`/scans/…jpg`) répondent 404 : le serveur ne les sert pas encore. La visionneuse affiche alors la vignette.
- Le clic sur le sol donne la hauteur du sol médian, pas celle du toit visé.
- La profondeur v2_0140 n'est pas validée : masquée par défaut.
