# Spec — Goggles Hub, application locale (Windows d'abord)

Application locale qui remplace les scripts en ligne de commande : un serveur HTTP Python
(bibliothèque standard uniquement) qui sert une interface web sur 127.0.0.1 et lance le bon
moteur (sender) selon le modèle de lunettes.

## Fichiers à produire (ne rien modifier d'autre)

- `app/server.py` — serveur + API
- `app/main.py` — point d'entrée : démarre le serveur et ouvre le navigateur
- `app/ui/index.html` — interface
- `app/ui/style.css` — styles
- `app/ui/app.js` — logique front

`app/detect.py` existe déjà et expose :

```python
machine_state() -> dict  # os, os_release, arch, python, displays[], gpus[], encoders[], goggles[], engines[]
```

`displays()` renvoie `[{index, device, name, width, height, refresh, x, y, primary}]`.
`engines[]` renvoie `[{key, label, models[], found, path, kind, note}]` avec `key` = `shramko`
(Goggles 3) ou `gogglesbridge` (Goggles 2 / Integra), `kind` = `gui`.

## server.py

- `ThreadingHTTPServer`, écoute **127.0.0.1 uniquement**, port 8730 par défaut (variable `GOGGLES_HUB_PORT`).
- Routes :
  - `GET /` → `ui/index.html`
  - `GET /ui/<fichier>` → fichiers statiques du dossier `ui` (protection contre `..`)
  - `GET /api/state` → `machine_state()`
  - `GET /api/log?since=N` → `{"lines": [...], "next": M}`
  - `POST /api/start` → corps JSON `{engine, display, fps, mbit, headtrack}` ; lance le moteur,
    renvoie `{"ok": bool, "message": str}`
  - `POST /api/stop` → arrête le processus lancé
  - `GET /api/health` → `{"ok": true}`
- Journal : tampon circulaire de 500 lignes, thread-safe, alimenté par la sortie du processus
  (et par les messages du serveur). Chaque ligne est horodatée `HH:MM:SS`.
- Lancement (`kind == "gui"`) : `subprocess.Popen([path], cwd=dirname)` ; la sortie est lue dans un
  thread. Si le moteur est introuvable → `ok: false` avec un message clair en français.
- Refus si un processus tourne déjà. Refus si `fps` pas dans {50, 100}. Refus si l'écran demandé
  n'existe pas.
- Aucune dépendance externe, aucun accès réseau sortant, aucun secret, aucun chemin en dur.

## main.py

- `python main.py [--port 8730] [--no-browser]`
- démarre le serveur dans un thread, ouvre `http://127.0.0.1:<port>` (module `webbrowser`),
  garde le processus vivant, `Ctrl+C` propre.
- Affiche un message clair si le port est occupé (essaie le suivant, max 5).

## UI (index.html + style.css + app.js)

Français, ton simple, **thème sombre**, sans framework ni CDN (tout local). Trois cartes :

1. **Lunettes** — affiche le modèle détecté (liste `goggles`) ou « Aucune lunettes détectée » ;
   sélecteur de modèle : Goggles 3, Goggles 2 / Integra. Un modèle dont le moteur n'est pas
   installé est **désactivé** avec la mention « moteur manquant ».
2. **Image** — résolution (1920x1080 seule ; option 1280x720 désactivée avec la raison
   « le panneau n'a pas de scaler »), fréquence (50 / 100), débit (curseur 20-100 Mbit/s),
   écran source (liste des écrans, avec « 1920x1080 @100 Hz » recommandé), case head tracking.
   Avertissement visible si la fréquence de l'écran choisi est inférieure à la fréquence visée.
3. **Action** — bouton **Démarrer** / **Arrêter**, état (« prêt », « en cours », « erreur »),
   console de log défilante alimentée par `GET /api/log?since=` toutes les 1,5 s.

En-tête : titre « Goggles Hub », OS, GPU, encodeurs détectés (pastilles). Pied de page : version
et bouton « Notice » qui ouvre une section dépliable avec les prérequis et les limites
(1080p maximum, 50 ou 100 fps, câble USB data, firmware).

Contraintes UI : lisible à 1280 px de large, contrastes corrects, pas d'emoji décoratif, texte
en français, aucun appel réseau hors 127.0.0.1.
