# Spec — Goggles Hub v0.3 : modèles à cocher, installation à la demande

## Ce qui change

On **supprime la carte « Moteurs »** et le bandeau. À la place, la carte **« Lunettes »** propose
deux **cases à cocher**, une par modèle :

- `Goggles 3`
- `Goggles 2 / Integra`

### Au chargement

- On interroge `/api/state` (local, aucune requête Internet) : chaque modèle dont le moteur est
  installé arrive **coché**, avec le badge « installé ». Les autres sont décochés, badge « absent ».
- **Aucun appel réseau au démarrage** : le catalogue GitHub n'est interrogé qu'à l'ouverture de la
  fenêtre d'installation (l'utilisateur a vu `[Errno 11001] getaddrinfo failed` au lancement, il ne
  faut plus que ça bloque l'application).

### Quand on coche une case

- Si le moteur est déjà installé : la case reste cochée, rien d'autre.
- Si le moteur manque : **une fenêtre modale** s'ouvre, intitulée « Installer <moteur> », avec :
  - un sélecteur **VERSION** rempli par `/api/catalog` (la plus récente en tête, format `tag — JJ/MM/AAAA`) ;
  - les boutons **Installer**, **Annuler**, et un lien **Page officielle** ;
  - une zone de statut (progression, erreurs).
- **Annuler** referme la fenêtre et **décoche** la case.
- **Installer** lance `POST /api/install`, affiche la progression (via `/api/log`), puis vérifie
  toutes les 2 s si le moteur apparaît ; quand il est détecté : case cochée, badge « installé »,
  fenêtre fermée.
- Si le catalogue échoue (DNS, quota) : message explicite + bouton **Réessayer** + lien
  **Page officielle**. La case reste décochée. Aucune fenêtre bloquante, aucune exception.

### Modèle utilisé pour le démarrage

- Si des lunettes sont détectées, le modèle détecté est présélectionné et sa case cochée.
- S'il n'y a qu'une case cochée, c'est ce modèle qui sert au démarrage.
- Si les deux sont cochées et aucune lunette détectée : message « Branchez les lunettes ou
  décochez un modèle » et bouton Démarrer désactivé.

### Cas Shramko (Goggles 3)

Le moteur n'a **aucun binaire publié** : dans la modale, pas de bouton Installer actif — à la place
« Aucun binaire publié par l'auteur » + bouton **Ouvrir la page officielle** + **Réessayer**
(au cas où une release avec binaire apparaîtrait plus tard). Après installation manuelle, un bouton
**J'ai installé** relance la détection et coche la case si le moteur est trouvé.

## Côté serveur

- `installer.py` : **3 tentatives** avec pauses de 1,5 s puis 3 s sur chaque appel GitHub, et
  messages d'erreur précis : `getaddrinfo`/DNS → « Pas d'accès à api.github.com — vérifiez la
  connexion ou le pare-feu », 403 → quota, 404 → dépôt introuvable.
- Aucune autre route modifiée ; `/api/catalog` renvoie déjà `installed`, `has_binary`, `site`,
  `releases`.

## Contraintes

- Français, thème sombre existant, aucune dépendance, aucun CDN.
- Ne pas casser : `/api/state`, `/api/start`, `/api/stop`, `/api/log`, `/ui/*`.
- La modale doit être utilisable au clavier (Échap = annuler) et rester lisible à 1280 px.
- Fichiers concernés : `ui/index.html`, `ui/style.css`, `ui/app.js`, `installer.py`. Rien d'autre.
