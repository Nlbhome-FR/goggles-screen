# Notice — Goggles Hub (Windows)

**Goggles Hub** réunit au même endroit les outils qui envoient l'image d'un PC dans des lunettes
DJI, avec une interface unique : choix du modèle, de la fréquence, du débit et de l'écran source.

## Ce que ça fait

- Détecte les lunettes branchées, la carte graphique et les encodeurs disponibles.
- Lance le moteur adapté au modèle : **Shramko Goggles Link** pour les Goggles 3,
  **Goggles Bridge** pour les Goggles 2 / Integra.
- Affiche un journal en direct au lieu d'échouer en silence.

## Prérequis (Windows 10/11 64 bits)

- Un **câble USB-C data** (pas un câble de charge seule).
- Un **moteur** pour votre modèle de lunettes — l'application le propose au démarrage :
  - **Goggles 3** → Shramko Goggles Link. L'application détecte l'installation et ouvre la page
    officielle ; l'installeur se prend chez l'auteur (aucun binaire n'est republié ici).
  - **Goggles 2 / Integra** → Goggles Bridge. L'application peut **télécharger et lancer
    l'installeur officiel** (empreinte SHA-256 vérifiée avant exécution), avec un sélecteur de
    version alimenté par GitHub.
  - Ceux qui ont les deux modèles peuvent installer les deux : l'application choisit le bon
    moteur selon le modèle sélectionné.
- Pour Goggles 2 / Integra : le pilote USB fourni par DJI Assistant 2 (Consumer Drones Series),
  et une carte NVIDIA ou AMD récente pour l'encodage.
- Rien d'autre : pas de compte, pas de connexion Internet une fois les moteurs installés.

## Limites réelles, à connaître avant d'acheter

- **1920x1080 maximum** : le panneau des lunettes n'a pas de scaler, le flux doit être exactement
  en 1080p. Une résolution supérieure n'apporterait rien.
- **50 ou 100 images par seconde**, pas d'autre valeur.
- La fréquence réellement obtenue est plafonnée par **l'écran capturé** : un écran 60 Hz donne
  ~60 fps. Pour du 100 fps, il faut un écran source à 100 Hz (écran dédié 1080p100, ou prise
  HDMI factice).
- **Goggles 1 / V2 (système DJI 2019)** : non pris en charge, protocole différent.
- La mise en service des Goggles 3 passe par un **mode service (ADB)** temporaire, annulé en
  éteignant les lunettes. Cela peut affecter la garantie DJI — c'est le choix de chacun.

## Démarrage

1. Brancher les lunettes en USB, les allumer.
2. Lancer **Goggles Hub**.
3. Vérifier le modèle détecté, choisir la fréquence et l'écran source.
4. Cliquer **Démarrer**, puis sur les lunettes : **More > DJI Virtual Flight** (Goggles 2 / Integra)
   ou suivre les instructions affichées (Goggles 3).

## Désinstallation

L'application ne s'installe pas dans le système : elle se lance depuis son dossier. Supprimer le
dossier suffit. Les moteurs (Shramko, Goggles Bridge) se désinstallent séparément.

## Crédits

Goggles Hub est une interface. Le travail difficile est celui des autres, sous leurs licences :
- **Shramko Goggles Link** — Andrii Shramko et les contributeurs du projet.
- **Goggles Bridge** — Ammaar Alam et les contributeurs, ainsi que les portages communautaires.

DJI, DJI Goggles, Goggles 3, Goggles 2, Integra et N3 sont des marques de DJI. Ce projet est
indépendant et n'est ni approuvé ni sponsorisé par DJI.
