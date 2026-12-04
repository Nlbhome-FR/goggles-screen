# Spec — Goggles Hub v0.2 : installation des moteurs

Objectif : que l'utilisateur n'ait pas à installer les moteurs à la main. Au démarrage,
l'application vérifie ce qui est installé et propose d'installer ce qui manque, avec un
**sélecteur de version alimenté par GitHub**. Les fichiers déjà présents ne doivent pas casser.

##Faits vérifiés (ne pas les remettre en cause)

- `Ammaar-Alam/goggles-bridge` (Goggles 2 / Integra) publie ses binaires en assets de release :
  `GogglesBridge-<version>-Setup.exe` (Windows) et `.dmg` (macOS), avec un champ **`digest`**
  de la forme `sha256:...` fourni par l'API GitHub.
- `AndriiShramko/shramko-goggles-link` (Goggles 3) ne publie **aucun asset** : uniquement le
  code source. Son installeur est sur `https://gsfpv.flyreelstudio.eu/en/dji-goggles/`.
  Pour lui : afficher les versions disponibles, marquer « aucun binaire publié » et proposer
  un bouton qui ouvre la page officielle.
- API utilisée sans authentification : `https://api.github.com/repos/<owner>/<repo>/releases?per_page=20`
  (60 requêtes/heure maximum → mettre en cache 30 minutes).

## Fichier à créer : `app/installer.py`

- `ENGINES` : dictionnaire avec, pour chaque clé (`gogglesbridge`, `shramko`) :
  `repo`, `asset_pattern` (regex sur le nom d'asset selon l'OS : `.exe` sur Windows, `.dmg` sur macOS),
  `site`, `label`.
- `list_releases(engine_key, refresh=False)` → liste `[{tag, name, published_at, prerelease,
  assets:[{name, url, size, digest}]}]`, plus le drapeau `has_binary`. Cache mémoire 30 min.
  En cas d'échec réseau : renvoyer `{"error": "..."}` sans lever d'exception.
- `install(engine_key, tag, log)` → télécharge l'asset correspondant dans un dossier temporaire,
  **vérifie le SHA-256 contre le `digest`** (refus si différent ou si absent → message clair),
  puis lance l'installeur (`subprocess.Popen`) et journalise via la fonction `log(str)`.
  Renvoie `{"ok": bool, "message": str}`.
- Aucun secret, aucun token, User-Agent explicite `GogglesHub/0.2`.

## Modifications de `app/server.py` (minimales, ne rien casser)

- `GET /api/catalog?refresh=1` → pour chaque moteur : `label`, `installed`, `path`,
  `releases` (ou l'erreur), `has_binary`, `site`.
- `POST /api/install` (JSON `{engine, tag}`) → lance `installer.install` dans un thread,
  répond `{"ok": true}` immédiatement, la progression passant par le journal existant.
- Après une installation réussie, relancer la détection pour que l'UI voie le moteur.

## Modifications de l'interface (ne pas casser l'existant)

- Nouvelle carte **« Moteurs »** en haut, avant « Lunettes » : une ligne par moteur avec
  - son nom et son état (installé / absent, avec le chemin quand il est trouvé) ;
  - un sélecteur de version rempli par `/api/catalog` (labels `tag — date`, la plus récente en tête) ;
  - un bouton **Installer** ; désactivé si `has_binary` est faux, avec le texte
    « Aucun binaire publié — ouvrir la page officielle » ;
  - un lien vers la page officielle.
- Bandeau d'alerte en haut si **aucun** moteur n'est installé : « Aucun moteur installé :
  choisissez-en un ci-dessous pour commencer. »
- Au clic sur Démarrer, si le moteur du modèle choisi n'est pas installé, afficher le message
  existant **et** mettre en évidence la carte Moteurs (bordure + scroll).
- Tout en français, style identique à l'existant (classes CSS déjà présentes : `card`, `card-head`,
  `field`, `field-label`, `btn`, `btn-primary`, `hint`, `warning`, `status`).

## Vérification attendue

- `python -c "import installer, server"` sans erreur.
- `GET /api/catalog` renvoie les versions de goggles-bridge (0.3.2 en tête) et `has_binary: false`
  pour shramko.
- Aucune régression : `/api/state`, `/api/start` (cas moteur absent), `/ui/*` répondent comme avant.
