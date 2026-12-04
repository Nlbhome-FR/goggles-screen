# Historique et provenance — GogglesScreen.ps1

Ce document explique **d'où viennent les informations**, **ce qui a été fait**, et **ce qui reste à vérifier**.
Il a été rédigé par Hermès (agent manager) à partir des fichiers du dossier et du compte rendu de
l'agente Hestia (profil `perso`), puis confronté au contenu réel des fichiers.

- Projet créé les **3 et 4 décembre 2026** (CET).
- Auteur du code et du dossier : Hestia, sur demande de Nicolas.
- Documentation de provenance : Hermès, 4 décembre 2026.

---

## 1. Origine de la demande

Nicolas utilise des **lunettes DJI Goggles 3** reliées à son PC. L'envie de départ : voir autre chose
que la duplication du bureau sur les lunettes — c'est-à-dire disposer d'un **écran dédié**, que
Windows étend, et que le sender diffuse vers les lunettes.

⚠️ Précision utile : « Google 3 » est une **transcription orale**. Il ne s'agit pas de Google, mais des
**DJI Goggles 3**. De même, « Google 2 » désigne les **Goggles 2**.

## 2. Origine des informations techniques

Rien n'est inventé ici : les règles de fonctionnement viennent de trois sources, et chacune a été
consultée directement.

| Information | Source |
|---|---|
| Fonctionnement du flux vidéo vers les Goggles 3 depuis un PC | dépôt `mlc76520/goggles-bridge-linux`, commit `145ad62` du 01/12/2026 — cloné dans `~/projets/gbl` |
| Comportement du sender PC, options et limites | dépôt `AndriiShramko/shramko-goggles-link`, commit `9413d76` du 02/12/2026 — cloné dans `~/projets/shramko-goggles-link` |
| Plafond du décodeur des lunettes : 1920×1080 max, 50 ou 100 fps, 16:9 conseillé | documentation du sender Shramko et retours d'usage sur les Goggles 3 |
| Le sender est bien installé sur le PC NLBSTUDIO | vérifié le 04/12/2026 : `%LOCALAPPDATA%\Programs\ShramkoGogglesLink` existe, ainsi que `%LOCALAPPDATA%\ShramkoGogglesLink` |

Les deux dépôts ont été **seulement clonés en lecture**. Aucun de leurs fichiers n'a été modifié.

## 3. Ce qui a été fait

1. **`SPEC.md`** (46 lignes) — le comportement attendu, écrit avant tout code : les modes `-List`,
   `-Check`, `-Start`, `-Stop`, `-Setup`, les codes retour, les contraintes (aucun module externe,
   aucun appel réseau, messages en français, log horodaté).
2. **`GogglesScreen.ps1`** (794 lignes, 31 Ko) — généré par **opencode**, modèle gratuit
   `opencode/deepseek-v4.1-flash-free`, à partir de la spec et avec la consigne de ne toucher à aucun
   autre fichier.
3. **Relecture et corrections à la main** — deux défauts corrigés : les arguments passés à
   l'exécutable graphique (qui les ignore, voir plus bas) et des paramètres `-Message` vides.
4. **`README.md`** (93 lignes) — le mode d'emploi en français : limites réelles des lunettes, les deux
   façons d'obtenir un écran dédié, les commandes.

## 4. Ce qui est vérifié, et ce qui ne l'est pas

**Vérifié :**
- les trois fichiers existent, font bien 46 / 794 / 93 lignes ;
- le sender est installé sur le PC, aux deux emplacements recherchés par `-Start` ;
- les sources externes citées existent et les commits indiqués sont bien ceux clonés.

**Non vérifié à ce jour :**
- **le script n'a jamais été exécuté sur Windows.** Il a été relu ligne à ligne, pas lancé.
  Le premier lancement réel doit se faire avec `-List`, qui ne fait que lire la configuration d'écran ;
- la prise en charge réelle du **pilote d'affichage virtuel** sur le PC de Nicolas (aucun pilote de ce
  type n'a été détecté) ;
- la qualité du flux en 100 fps / 40 Mbit sur son réseau.

## 5. Limites connues, à connaître avant de lancer

- **L'application graphique `ShramkoGogglesLink.exe` ignore les options en ligne de commande.**
  Le script l'ouvre alors simplement et affiche les réglages à faire à la main dans son onglet
  **Picture** (choix de l'écran, fps, débit). Les options `--display`, `--fps`, `--mbit`,
  `--headtrack` ne fonctionnent **que** si le sender est lancé en Python (`eyepiece_pc.py`).
- **`-Stop`** n'arrête que des processus dont le nom est dans une liste blanche
  (`shramko*`, `goggles*`, `eyepiece*`). Un lancement via Python doit être arrêté manuellement.
- Sur les lunettes, il faut ouvrir **More → DJI Virtual Flight** pour recevoir l'image.

## 6. Comment le mettre en service

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass   # si le script est bloqué
Unblock-File .\GogglesScreen.ps1                             # s'il vient d'Internet

.\GogglesScreen.ps1 -List                    # 1. voir les écrans et leurs index
.\GogglesScreen.ps1 -Setup                   # 2. diagnostic de l'écran dédié
.\GogglesScreen.ps1 -Check -Display 1 -Fps 100
.\GogglesScreen.ps1 -Start -Display 1 -Fps 100 -Mbit 40
.\GogglesScreen.ps1 -Stop
```

## 7. Points ouverts

- Tester `-List` et `-Setup` sur le PC et consigner les résultats ici.
- Décider s'il faut un **pilote d'affichage virtuel** ou une **prise HDMI factice** (les deux sont
  décrits dans le README) — la prise factice est la solution la plus simple, le pilote la plus propre.
- Si la commande s'avère inutile parce que l'exe graphique ignore tout, la valeur du script se réduit à
  `-List`, `-Check` et `-Setup` ; c'est un point à trancher après le premier essai réel.
