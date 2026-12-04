# Goggles Hub

Interface unique pour envoyer l'image d'un PC dans des lunettes DJI Goggles 3 / 2 / Integra,
en local, sans ligne de commande.

## État actuel

- **Windows** : v0.3.4. Cases à cocher par modèle (Goggles 3 / 2), installation à la demande dans
  une fenêtre dédiée, **sélecteur de version alimenté par GitHub** et vérification **SHA-256** avant
  exécution, aucun appel réseau au démarrage. Arrêt **propre** du moteur (`WM_CLOSE`, code de sortie
  130 comme un Ctrl+C) : le flux des lunettes se coupe en moins d'une seconde, et l'interface se
  resynchronise seule (plus besoin de rafraîchir la page). Réglage conseillé : **1920×1080, 100 Hz,
  40 Mbit/s**. Shramko doit être pris sur la page officielle (aucun binaire publié sur GitHub).
- **macOS / Linux** : l'application démarre et détecte l'environnement ; les moteurs ne sont pas
  encore embarqués.

## Lancement depuis les sources

```bash
python app/main.py
```

L'interface s'ouvre sur http://127.0.0.1:8730 (port suivant si occupé).

Options : `--port 8730`, `--no-browser`.

## Construire l'exécutable Windows

Poussé sur `master`, GitHub Actions construit `GogglesHub.exe` (Windows, un seul fichier) et
l'expose en artefact. Pour une release : créer un tag `v0.1.0`, l'exécutable et la notice y sont
attachés automatiquement.

En local, sur Windows :

```bat
build\build_windows.bat
```

## Structure

- `app/detect.py` — écrans, GPU, encodeurs, lunettes branchées, moteurs installés
- `app/server.py` — serveur HTTP local + API (`/api/state`, `/api/start`, `/api/stop`, `/api/log`)
- `app/main.py` — point d'entrée
- `app/ui/` — interface (HTML/CSS/JS, aucun CDN)
- `app/NOTICE.md` — notice utilisateur et limites matérielles

## Limites matérielles (à ne pas contourner)

- 1920x1080 maximum : le panneau des lunettes n'a pas de scaler.
- 50 ou 100 images par seconde uniquement.
- La fréquence obtenue est plafonnée par celle de l'écran capturé.
- Goggles 1 / V2 (système DJI 2019) : non prises en charge.

## Crédits

Le travail de fond vient de **Shramko Goggles Link** (Andrii Shramko et contributeurs) et de
**Goggles Bridge** (Ammaar Alam et contributeurs). Goggles Hub n'est qu'une interface.
Projet indépendant, non approuvé par DJI.
