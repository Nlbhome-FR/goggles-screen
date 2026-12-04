# Spec — GogglesScreen.ps1

Outil Windows 10/11, PowerShell 5.1 (aucun module externe), pour envoyer l'image du PC
dans des DJI Goggles 3 via le sender "Shramko Goggles Link", **sur un écran dédié**
(écran virtuel / prise HDMI factice) au lieu de dupliquer le bureau.

## Paramètres

- `-List`
  Liste les écrans actifs, dans l'ordre des sorties DXGI (cet ordre = l'index `--display`
  attendu par le sender). Pour chaque écran : index, nom, résolution, fréquence, position.
  Utiliser Add-Type + P/Invoke user32 `EnumDisplayDevices` / `EnumDisplaySettingsEx`
  (ENUM_CURRENT_SETTINGS) + `Get-CimInstance Win32_VideoController` en complément.
- `-Check -Display <int> -Fps <int>`
  Vérifie : l'écran existe ; la résolution est 1920x1080 (WARN si autre : le décodeur des
  lunettes plafonne à 1080p) ; le ratio est 16:9 (WARN sinon) ; la fréquence >= Fps (FAIL sinon).
  Affiche une ligne PASS/WARN/FAIL par contrôle et un verdict final. Code retour 0 si aucun FAIL.
- `-Start -Display <int> [-Fps 100] [-Mbit 40] [-HeadTrack] [-SenderPath <path>]`
  Localise le sender dans cet ordre :
  1. `-SenderPath` si fourni ;
  2. `$env:LOCALAPPDATA\Programs\ShramkoGogglesLink\` (exe commençant par shramko/goggles) ;
  3. `$env:LOCALAPPDATA\ShramkoGogglesLink\` ;
  4. `python eyepiece_pc.py` si trouvé dans un dossier `eyepiece-pc`.
  Lance avec `--display N --fps F --mbit M` (+ `--headtrack` si demandé), hérite de la console,
  affiche un rappel "ouvre More > DJI Virtual Flight sur les lunettes".
- `-Stop` : arrête le sender lancé (nom de process en liste blanche uniquement).
- `-Setup` : diagnostic de l'écran dédié — détecte un pilote d'affichage virtuel
  (MttVDD, "Virtual Display Driver", IddSampleDriver) ou une sortie supplémentaire, et affiche
  sinon la marche à suivre (prise HDMI factice ou pilote virtuel) avec les étapes exactes.

## Contraintes

- Messages utilisateur en français, code et commentaires en anglais.
- Log dans `%LOCALAPPDATA%\GogglesScreen\goggles-screen.log` (horodaté, append).
- Ne jamais tuer un process hors liste blanche.
- Codes retour : 0 ok, 1 échec, 2 usage.
- Aucune donnée personnelle, aucun secret, aucun appel réseau.
- Le script doit rester lisible : fonctions courtes, `Set-StrictMode -Version Latest`,
  `$ErrorActionPreference = 'Stop'` mais gestion d'erreur explicite par bloc.

## Livrables

1. `GogglesScreen.ps1`
2. `README.md` (français) : usage, limites réelles des Goggles 3 (1920x1080 max, 50 ou 100 fps,
   le reste est ramené à 50/100 par le sender), deux façons d'obtenir l'écran dédié
   (prise HDMI factice / pilote d'affichage virtuel), et la commande type.
