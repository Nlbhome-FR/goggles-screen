# GogglesScreen.ps1

Envoyer l'image du PC dans des **DJI Goggles 3** via le sender **Shramko Goggles Link**, sur un **écran dédié** (écran virtuel ou prise HDMI factice) au lieu de dupliquer le bureau.

Le script est prévu pour **Windows 10/11** et **PowerShell 5.1**, sans module externe et sans appel réseau.

## Limites réelles des Goggles 3

- **1920x1080 maximum** : le décodeur des lunettes plafonne en 1080p. Toute résolution supérieure n'apporte rien.
- **50 ou 100 fps** : les lunettes fonctionnent à 50 ou 100 images par seconde. Une autre valeur est ramenée à 50/100 par le sender.
- Le **16:9** est fortement recommandé ; un autre ratio peut déformer l'image.
- Le débit se règle avec `-Mbit` (40 par défaut) selon la qualité du lien et la charge réseau.

## Écran dédié : deux façons de faire

Le but est d'avoir une **sortie d'affichage supplémentaire** que Windows étend, et non un simple miroir du bureau.

### A. Prise HDMI factice (EDID emulator)

1. Brancher une prise HDMI (ou DisplayPort) factice sur une sortie vidéo libre du PC.
2. Windows détecte un deuxième écran, souvent en 1920x1080.
3. Ouvrir **Paramètres > Système > Affichage**, sélectionner cet écran, choisir **Étendre**, puis régler **1920x1080**.
4. Lancer `.\GogglesScreen.ps1 -List` pour repérer son index.

### B. Pilote d'affichage virtuel

1. Installer un pilote d'affichage virtuel : **Virtual Display Driver**, **IddSampleDriver** ou **MttVDD**.
2. Redémarrer le PC, puis activer l'écran virtuel dans le panneau du pilote.
3. Dans **Paramètres > Affichage**, choisir **Étendre** et régler la résolution sur **1920x1080**.
4. Lancer `.\GogglesScreen.ps1 -List`, puis `-Check -Display <index> -Fps 100`.

La commande `-Setup` fait le diagnostic : elle cherche un pilote d'affichage virtuel connu ou une sortie supplémentaire, et affiche la marche à suivre si rien n'est détecté.

## Commandes

```powershell
# Autoriser l'exécution du script dans la session courante si nécessaire
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass

# Lister les écrans actifs et leur index
.\GogglesScreen.ps1 -List

# Vérifier l'écran choisi pour 100 fps
.\GogglesScreen.ps1 -Check -Display 1 -Fps 100

# Lancer le sender sur l'écran 1
.\GogglesScreen.ps1 -Start -Display 1 -Fps 100 -Mbit 40

# Avec le head tracking
.\GogglesScreen.ps1 -Start -Display 1 -Fps 100 -Mbit 40 -HeadTrack

# Arrêter le sender
.\GogglesScreen.ps1 -Stop

# Diagnostic de l'écran dédié
.\GogglesScreen.ps1 -Setup
```

Si le script a été téléchargé depuis Internet, il peut être nécessaire de le débloquer :

```powershell
Unblock-File .\GogglesScreen.ps1
```

### Commande type

```powershell
.\GogglesScreen.ps1 -Check -Display 1 -Fps 100
.\GogglesScreen.ps1 -Start -Display 1 -Fps 100 -Mbit 40
```

## Recherche du sender

`-Start` localise le sender dans cet ordre :

1. `-SenderPath <chemin>` s'il est fourni (exécutable ou dossier) ;
2. `%LOCALAPPDATA%\Programs\ShramkoGogglesLink\` (exécutable commençant par `shramko` ou `goggles`) ;
3. `%LOCALAPPDATA%\ShramkoGogglesLink\` ;
4. `python eyepiece_pc.py` dans un dossier `eyepiece-pc`.

Le sender est lancé avec `--display N --fps F --mbit M`, plus `--headtrack` si demandé — **uniquement si c'est le sender Python** (`eyepiece_pc.py`).

L'application graphique installée (`ShramkoGogglesLink.exe`) **ignore les options en ligne de commande** : dans ce cas le script l'ouvre simplement et t'affiche les réglages à faire dans son onglet **Picture** (écran à choisir, fps, débit). Le rappel reste :

> **More > DJI Virtual Flight** sur les lunettes.

`-Stop` n'arrête que des processus dont le nom est dans la liste blanche (`shramko*`, `goggles*`, `eyepiece*`). Un lancement via Python doit être arrêté manuellement.

## Sortie et codes retour

- Journal horodaté en ajout seul : `%LOCALAPPDATA%\GogglesScreen\goggles-screen.log`.
- Codes retour : `0` succès, `1` échec, `2` erreur d'usage.
- Aucune donnée personnelle, aucun secret, aucun appel réseau.
