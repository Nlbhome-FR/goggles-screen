#Requires -Version 5.1
<#
.SYNOPSIS
  Send the PC image to DJI Goggles 3 through Shramko Goggles Link, using a dedicated display.

.DESCRIPTION
  Windows 10/11 helper for PowerShell 5.1. No external module, no network access.
  Dedicated display means a virtual display driver or a dummy HDMI/DisplayPort plug,
  so the desktop is extended instead of duplicated.

.NOTES
  Return codes: 0 = success, 1 = failure, 2 = usage error.
#>
[CmdletBinding()]
param(
    [switch]$List,
    [switch]$Check,
    [switch]$Start,
    [switch]$Stop,
    [switch]$Setup,
    [int]$Display = -1,
    [int]$Fps = 100,
    [int]$Mbit = 40,
    [switch]$HeadTrack,
    [string]$SenderPath
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$baseFolder = [Environment]::GetFolderPath('LocalApplicationData')
if ([string]::IsNullOrWhiteSpace($baseFolder)) {
    $baseFolder = [System.IO.Path]::GetTempPath()
}
$script:BaseDir = Join-Path -Path $baseFolder -ChildPath 'GogglesScreen'
$script:LogFile = Join-Path -Path $script:BaseDir -ChildPath 'goggles-screen.log'
$script:StateFile = Join-Path -Path $script:BaseDir -ChildPath 'sender.json'

function Write-Log {
    param(
        [Parameter(Mandatory = $true)][AllowEmptyString()][string]$Message,
        [string]$Level = 'INFO'
    )
    try {
        if (-not (Test-Path -LiteralPath $script:BaseDir -PathType Container)) {
            New-Item -ItemType Directory -Path $script:BaseDir -Force | Out-Null
        }
        $line = '{0} [{1}] {2}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $Level, $Message
        Add-Content -LiteralPath $script:LogFile -Value $line -Encoding UTF8 -ErrorAction Stop
    } catch {
        # Logging must never break the command.
    }
}

function Write-Status {
    param(
        [Parameter(Mandatory = $true)][string]$Status,
        [Parameter(Mandatory = $true)][AllowEmptyString()][string]$Message
    )
    $color = 'Gray'
    switch ($Status) {
        'PASS' { $color = 'Green' }
        'WARN' { $color = 'Yellow' }
        'FAIL' { $color = 'Red' }
    }
    if ($Status -eq 'INFO') {
        Write-Host $Message -ForegroundColor $color
    } else {
        Write-Host ('[{0}] {1}' -f $Status, $Message) -ForegroundColor $color
    }
    Write-Log -Message ('{0}: {1}' -f $Status, $Message) -Level $Status
}

function Write-Info {
    param([string]$Message)
    Write-Host $Message
    Write-Log -Message $Message -Level 'INFO'
}

function Show-Usage {
    Write-Host 'Usage :'
    Write-Host '  .\GogglesScreen.ps1 -List'
    Write-Host '  .\GogglesScreen.ps1 -Check -Display <index> -Fps <fps>'
    Write-Host '  .\GogglesScreen.ps1 -Start -Display <index> [-Fps 100] [-Mbit 40] [-HeadTrack] [-SenderPath <chemin>]'
    Write-Host '  .\GogglesScreen.ps1 -Stop'
    Write-Host '  .\GogglesScreen.ps1 -Setup'
    Write-Host ''
    Write-Host '  -List      Liste les écrans actifs et leur index.'
    Write-Host '  -Check     Vérifie la résolution, le ratio et la fréquence de l''écran.'
    Write-Host '  -Start     Lance le sender sur l''écran indiqué.'
    Write-Host '  -Stop      Arrête le sender lancé.'
    Write-Host '  -Setup     Diagnostique l''écran dédié et affiche la marche à suivre.'
}

function Initialize-DisplayApi {
    if ('GogglesScreen.DisplayApi' -as [type]) {
        return
    }

    $source = @'
using System;
using System.Runtime.InteropServices;

namespace GogglesScreen
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct DISPLAY_DEVICE
    {
        public int cb;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
        public string DeviceName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
        public string DeviceString;
        public int StateFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
        public string DeviceID;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
        public string DeviceKey;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct DEVMODE
    {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
        public string dmDeviceName;
        public short dmSpecVersion;
        public short dmDriverVersion;
        public short dmSize;
        public short dmDriverExtra;
        public int dmFields;
        public int dmPositionX;
        public int dmPositionY;
        public int dmDisplayOrientation;
        public int dmDisplayFixedOutput;
        public short dmColor;
        public short dmDuplex;
        public short dmYResolution;
        public short dmTTOption;
        public short dmCollate;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
        public string dmFormName;
        public short dmLogPixels;
        public int dmBitsPerPel;
        public int dmPelsWidth;
        public int dmPelsHeight;
        public int dmDisplayFlags;
        public int dmDisplayFrequency;
        public int dmICMMethod;
        public int dmICMIntent;
        public int dmMediaType;
        public int dmDitherType;
        public int dmReserved1;
        public int dmReserved2;
        public int dmPanningWidth;
        public int dmPanningHeight;
    }

    public static class DisplayApi
    {
        public const int ENUM_CURRENT_SETTINGS = -1;

        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool EnumDisplayDevices(string lpDevice, uint iDevNum, ref DISPLAY_DEVICE lpDisplayDevice, uint dwFlags);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool EnumDisplaySettingsEx(string lpszDeviceName, int iModeNum, ref DEVMODE lpDevMode, uint dwFlags);
    }
}
'@

    Add-Type -TypeDefinition $source -Language CSharp -ErrorAction Stop
}

function Get-ActiveDisplays {
    Initialize-DisplayApi

    $displays = New-Object 'System.Collections.Generic.List[object]'
    $displayDeviceSize = [System.Runtime.InteropServices.Marshal]::SizeOf([type][GogglesScreen.DISPLAY_DEVICE])
    $devModeSize = [System.Runtime.InteropServices.Marshal]::SizeOf([type][GogglesScreen.DEVMODE])
    $order = 0

    for ($i = 0; $i -lt 64; $i++) {
        $device = New-Object GogglesScreen.DISPLAY_DEVICE
        $device.cb = $displayDeviceSize

        $found = [GogglesScreen.DisplayApi]::EnumDisplayDevices($null, [uint32]$i, [ref]$device, [uint32]0)
        if (-not $found) {
            break
        }

        $attached = (($device.StateFlags -band 0x00000001) -ne 0)
        $mirroring = (($device.StateFlags -band 0x00000008) -ne 0)
        if (-not $attached -or $mirroring) {
            continue
        }

        $mode = New-Object GogglesScreen.DEVMODE
        $mode.dmSize = [int16]$devModeSize
        $hasMode = [GogglesScreen.DisplayApi]::EnumDisplaySettingsEx(
            $device.DeviceName,
            [GogglesScreen.DisplayApi]::ENUM_CURRENT_SETTINGS,
            [ref]$mode,
            [uint32]0
        )

        $name = $device.DeviceString
        if ([string]::IsNullOrWhiteSpace($name)) {
            $name = $device.DeviceName
        }

        $entry = [pscustomobject]@{
            Index      = $order
            DeviceName = $device.DeviceName
            Name       = $name
            Adapter    = $device.DeviceString
            Width      = $(if ($hasMode) { [int]$mode.dmPelsWidth } else { 0 })
            Height     = $(if ($hasMode) { [int]$mode.dmPelsHeight } else { 0 })
            Refresh    = $(if ($hasMode) { [int]$mode.dmDisplayFrequency } else { 0 })
            X          = $(if ($hasMode) { [int]$mode.dmPositionX } else { 0 })
            Y          = $(if ($hasMode) { [int]$mode.dmPositionY } else { 0 })
            HasMode    = [bool]$hasMode
        }

        $displays.Add($entry)
        $order++
    }

    return @($displays.ToArray())
}

function Get-VideoAdapters {
    try {
        $adapters = Get-CimInstance -ClassName Win32_VideoController -ErrorAction Stop
        return @($adapters | Select-Object -Property Name, DriverVersion, VideoModeDescription)
    } catch {
        Write-Log -Message ('Win32_VideoController unavailable: {0}' -f $_.Exception.Message) -Level 'WARN'
        return @()
    }
}

function Get-DisplayByIndex {
    param([int]$Index)

    $displays = @(Get-ActiveDisplays)
    foreach ($display in $displays) {
        if ($display.Index -eq $Index) {
            return $display
        }
    }
    return $null
}

function Test-Aspect16by9 {
    param([int]$Width, [int]$Height)

    if ($Width -le 0 -or $Height -le 0) {
        return $false
    }
    $ratio = [double]$Width / [double]$Height
    return ([Math]::Abs($ratio - (16.0 / 9.0)) -le 0.02)
}

function Invoke-List {
    try {
        $displays = @(Get-ActiveDisplays)
        if ($displays.Count -eq 0) {
            Write-Status -Status 'FAIL' -Message 'Aucun écran actif détecté.'
            Write-Host 'Windows ne voit un écran que dans une session de bureau interactive (pas via SSH/PowerShell distant).'
            Write-Host 'Lance ce script dans une fenêtre PowerShell ouverte sur le PC.'
            return 1
        }

        Write-Info 'Écrans actifs (index utilisable avec -Display) :'
        foreach ($display in $displays) {
            $resolution = if ($display.Width -gt 0 -and $display.Height -gt 0) {
                '{0}x{1}' -f $display.Width, $display.Height
            } else {
                'inconnue'
            }
            $refresh = if ($display.Refresh -gt 0) {
                '{0} Hz' -f $display.Refresh
            } else {
                'inconnue'
            }
            $line = '[{0}] {1} | {2} | {3} | position {4},{5} | {6}' -f `
                $display.Index, $display.Name, $resolution, $refresh, $display.X, $display.Y, $display.DeviceName
            Write-Host $line
            Write-Log -Message ('Display {0}: {1}' -f $display.Index, $line) -Level 'INFO'
        }

        $adapters = @(Get-VideoAdapters)
        if ($adapters.Count -gt 0) {
            Write-Host ''
            Write-Host 'Adaptateurs vidéo (complément) :'
            foreach ($adapter in $adapters) {
                Write-Host ('  - {0}' -f $adapter.Name)
            }
        }

        return 0
    } catch {
        Write-Status -Status 'FAIL' -Message ('Impossible de lister les écrans : {0}' -f $_.Exception.Message)
        Write-Log -Message $_.ScriptStackTrace -Level 'ERROR'
        return 1
    }
}

function Invoke-Check {
    param(
        [Parameter(Mandatory = $true)][int]$DisplayIndex,
        [Parameter(Mandatory = $true)][int]$TargetFps
    )

    $failures = 0
    Write-Info ('Vérification de l''écran {0} pour {1} fps...' -f $DisplayIndex, $TargetFps)

    try {
        $target = Get-DisplayByIndex -Index $DisplayIndex
        if ($null -eq $target) {
            Write-Status -Status 'FAIL' -Message ("L'écran {0} n'existe pas. Utilisez -List pour voir les index disponibles." -f $DisplayIndex)
            Write-Status -Status 'FAIL' -Message 'Verdict : ÉCHEC'
            return 1
        }

        Write-Status -Status 'PASS' -Message ('Écran {0} détecté : {1} ({2})' -f $target.Index, $target.Name, $target.DeviceName)

        if ($target.Width -eq 1920 -and $target.Height -eq 1080) {
            Write-Status -Status 'PASS' -Message 'Résolution 1920x1080.'
        } else {
            Write-Status -Status 'WARN' -Message ('Résolution {0}x{1} : le décodeur des Goggles 3 plafonne à 1080p.' -f $target.Width, $target.Height)
        }

        if (Test-Aspect16by9 -Width $target.Width -Height $target.Height) {
            Write-Status -Status 'PASS' -Message 'Ratio 16:9.'
        } else {
            $ratio = 0.0
            if ($target.Height -gt 0) {
                $ratio = [double]$target.Width / [double]$target.Height
            }
            Write-Status -Status 'WARN' -Message ('Ratio {0:0.00}:1 : préférez un écran 16:9.' -f $ratio)
        }

        if ($target.Refresh -ge $TargetFps) {
            Write-Status -Status 'PASS' -Message ('Fréquence {0} Hz >= {1} fps.' -f $target.Refresh, $TargetFps)
        } else {
            Write-Status -Status 'FAIL' -Message ('Fréquence {0} Hz < {1} fps demandé.' -f $target.Refresh, $TargetFps)
            $failures++
        }

        if ($failures -gt 0) {
            Write-Status -Status 'FAIL' -Message 'Verdict : ÉCHEC'
            return 1
        }

        Write-Status -Status 'PASS' -Message 'Verdict : OK'
        return 0
    } catch {
        Write-Status -Status 'FAIL' -Message ('Erreur pendant la vérification : {0}' -f $_.Exception.Message)
        Write-Log -Message $_.ScriptStackTrace -Level 'ERROR'
        return 1
    }
}

function Find-EyepieceScript {
    $roots = New-Object 'System.Collections.Generic.List[string]'

    if (-not [string]::IsNullOrWhiteSpace($PSScriptRoot)) {
        $roots.Add($PSScriptRoot)
    }
    $currentDirectory = (Get-Location).Path
    if (-not [string]::IsNullOrWhiteSpace($currentDirectory)) {
        $roots.Add($currentDirectory)
    }
    if (-not [string]::IsNullOrWhiteSpace($env:USERPROFILE)) {
        $roots.Add($env:USERPROFILE)
        $roots.Add((Join-Path -Path $env:USERPROFILE -ChildPath 'Downloads'))
        $roots.Add((Join-Path -Path $env:USERPROFILE -ChildPath 'Documents'))
        $roots.Add((Join-Path -Path $env:USERPROFILE -ChildPath 'Desktop'))
    }

    foreach ($root in $roots) {
        if ([string]::IsNullOrWhiteSpace($root)) {
            continue
        }
        $scriptPath = Join-Path -Path $root -ChildPath 'eyepiece-pc\eyepiece_pc.py'
        if (Test-Path -LiteralPath $scriptPath -PathType Leaf) {
            return (Resolve-Path -LiteralPath $scriptPath).Path
        }
    }

    return $null
}

function Find-SenderExecutable {
    param([string]$ExplicitPath)

    if (-not [string]::IsNullOrWhiteSpace($ExplicitPath)) {
        if (Test-Path -LiteralPath $ExplicitPath -PathType Leaf) {
            $resolved = (Resolve-Path -LiteralPath $ExplicitPath).Path
            return [pscustomobject]@{ Kind = 'Exe'; Path = $resolved; Display = $resolved }
        }
        if (Test-Path -LiteralPath $ExplicitPath -PathType Container) {
            $candidate = Get-ChildItem -LiteralPath $ExplicitPath -Filter '*.exe' -File -ErrorAction SilentlyContinue |
                Where-Object { $_.Name -match '(?i)^(shramko|goggles)' } |
                Sort-Object Name |
                Select-Object -First 1
            if ($null -ne $candidate) {
                return [pscustomobject]@{ Kind = 'Exe'; Path = $candidate.FullName; Display = $candidate.FullName }
            }
        }
        return $null
    }

    $searchFolders = New-Object 'System.Collections.Generic.List[string]'
    if (-not [string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
        $searchFolders.Add((Join-Path -Path $env:LOCALAPPDATA -ChildPath 'Programs\ShramkoGogglesLink'))
        $searchFolders.Add((Join-Path -Path $env:LOCALAPPDATA -ChildPath 'ShramkoGogglesLink'))
    }

    foreach ($folder in $searchFolders) {
        if (-not (Test-Path -LiteralPath $folder -PathType Container)) {
            continue
        }
        $candidate = Get-ChildItem -LiteralPath $folder -Filter '*.exe' -File -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -match '(?i)^(shramko|goggles)' } |
            Sort-Object Name |
            Select-Object -First 1
        if ($null -ne $candidate) {
            return [pscustomobject]@{ Kind = 'Exe'; Path = $candidate.FullName; Display = $candidate.FullName }
        }
    }

    $eyepieceScript = Find-EyepieceScript
    if ($null -ne $eyepieceScript) {
        $python = Get-Command -Name 'python' -CommandType Application -ErrorAction SilentlyContinue
        if ($null -ne $python) {
            return [pscustomobject]@{
                Kind   = 'Python'
                Path   = $python.Source
                Display = $eyepieceScript
                Script = $eyepieceScript
            }
        }
    }

    return $null
}

function Save-SenderState {
    param(
        [Parameter(Mandatory = $true)][System.Diagnostics.Process]$Process,
        [int]$DisplayIndex
    )
    try {
        if (-not (Test-Path -LiteralPath $script:BaseDir -PathType Container)) {
            New-Item -ItemType Directory -Path $script:BaseDir -Force | Out-Null
        }
        $state = [pscustomobject]@{
            Pid         = $Process.Id
            ProcessName = $Process.ProcessName
            Display     = $DisplayIndex
            StartedAt   = (Get-Date).ToString('o')
        }
        $state | ConvertTo-Json | Set-Content -LiteralPath $script:StateFile -Encoding UTF8
    } catch {
        Write-Log -Message ('Impossible d''enregistrer l''état du sender : {0}' -f $_.Exception.Message) -Level 'WARN'
    }
}

function Read-SenderState {
    try {
        if (-not (Test-Path -LiteralPath $script:StateFile -PathType Leaf)) {
            return $null
        }
        $raw = Get-Content -LiteralPath $script:StateFile -Raw -ErrorAction Stop
        return ($raw | ConvertFrom-Json)
    } catch {
        Write-Log -Message ('État du sender illisible : {0}' -f $_.Exception.Message) -Level 'WARN'
        return $null
    }
}

function Test-WhitelistedProcessName {
    param([string]$Name)

    if ([string]::IsNullOrWhiteSpace($Name)) {
        return $false
    }
    return ($Name -match '(?i)^(shramko|goggles|eyepiece)')
}

function Invoke-Start {
    param(
        [Parameter(Mandatory = $true)][int]$DisplayIndex,
        [Parameter(Mandatory = $true)][int]$TargetFps,
        [Parameter(Mandatory = $true)][int]$TargetMbit,
        [bool]$EnableHeadTrack,
        [string]$ExplicitSender
    )

    try {
        $target = Get-DisplayByIndex -Index $DisplayIndex
        if ($null -eq $target) {
            Write-Status -Status 'FAIL' -Message ("L'écran {0} n'existe pas. Utilisez -List pour voir les index disponibles." -f $DisplayIndex)
            return 1
        }

        if ($target.Width -ne 1920 -or $target.Height -ne 1080) {
            Write-Status -Status 'WARN' -Message ('Écran {0} en {1}x{2} : les Goggles 3 plafonnent à 1920x1080.' -f $target.Index, $target.Width, $target.Height)
        }
        if (-not (Test-Aspect16by9 -Width $target.Width -Height $target.Height)) {
            Write-Status -Status 'WARN' -Message 'Ratio non 16:9 : l''image peut être déformée.'
        }

        $sender = Find-SenderExecutable -ExplicitPath $ExplicitSender
        if ($null -eq $sender) {
            Write-Status -Status 'FAIL' -Message 'Sender introuvable.'
            Write-Host 'Indiquez le chemin avec -SenderPath, ou installez Shramko Goggles Link.'
            Write-Host 'Recherche : Programmes\ShramkoGogglesLink, ShramkoGogglesLink, dossier eyepiece-pc.'
            return 1
        }

        $senderArguments = New-Object 'System.Collections.Generic.List[string]'
        if ($sender.Kind -eq 'Python') {
            $senderArguments.Add(('"{0}"' -f $sender.Script))
            $senderArguments.Add('--display')
            $senderArguments.Add([string]$DisplayIndex)
            $senderArguments.Add('--fps')
            $senderArguments.Add([string]$TargetFps)
            $senderArguments.Add('--mbit')
            $senderArguments.Add([string]$TargetMbit)
            if ($EnableHeadTrack) {
                $senderArguments.Add('--headtrack')
            }
        }
        else {
            Write-Info ''
            Write-Status -Status 'INFO' -Message 'Application graphique détectée : elle ignore les options en ligne de commande.'
            Write-Info ('À régler dans l''application : écran "{0}" (index {1}), {2} fps, {3} Mbit/s.' -f $target.Name, $DisplayIndex, $TargetFps, $TargetMbit)
        }

        Write-Info ''
        Write-Info 'Rappel : ouvrez More > DJI Virtual Flight sur les lunettes.'
        Write-Info ('Lancement de {0}' -f $sender.Display)
        Write-Log -Message ('Start display={0} fps={1} mbit={2} headtrack={3} sender={4}' -f $DisplayIndex, $TargetFps, $TargetMbit, $EnableHeadTrack, $sender.Display) -Level 'INFO'

        $process = Start-Process -FilePath $sender.Path -ArgumentList $senderArguments.ToArray() -NoNewWindow -PassThru -ErrorAction Stop
        Save-SenderState -Process $process -DisplayIndex $DisplayIndex

        Write-Info ('Sender démarré (PID {0}). Utilisez -Stop pour l''arrêter.' -f $process.Id)
        return 0
    } catch {
        Write-Status -Status 'FAIL' -Message ('Impossible de lancer le sender : {0}' -f $_.Exception.Message)
        Write-Log -Message $_.ScriptStackTrace -Level 'ERROR'
        return 1
    }
}

function Invoke-Stop {
    try {
        $stoppedCount = 0
        $handled = @{}
        $state = Read-SenderState

        if ($null -ne $state -and ($state.PSObject.Properties.Name -contains 'Pid')) {
            $recordedId = [int]$state.Pid
            $recordedProcess = Get-Process -Id $recordedId -ErrorAction SilentlyContinue
            if ($null -ne $recordedProcess -and (Test-WhitelistedProcessName -Name $recordedProcess.ProcessName)) {
                Stop-Process -Id $recordedProcess.Id -Force -ErrorAction Stop
                $handled[$recordedProcess.Id] = $true
                $stoppedCount++
                Write-Info ('Sender arrêté : {0} (PID {1}).' -f $recordedProcess.ProcessName, $recordedProcess.Id)
                Write-Log -Message ('Stopped {0} PID {1}' -f $recordedProcess.ProcessName, $recordedProcess.Id) -Level 'INFO'
            }
        }

        $whitelisted = @(Get-Process -ErrorAction SilentlyContinue |
            Where-Object { Test-WhitelistedProcessName -Name $_.ProcessName })

        foreach ($process in $whitelisted) {
            if ($handled.ContainsKey($process.Id)) {
                continue
            }
            try {
                Stop-Process -Id $process.Id -Force -ErrorAction Stop
                $handled[$process.Id] = $true
                $stoppedCount++
                Write-Info ('Sender arrêté : {0} (PID {1}).' -f $process.ProcessName, $process.Id)
                Write-Log -Message ('Stopped {0} PID {1}' -f $process.ProcessName, $process.Id) -Level 'INFO'
            } catch {
                Write-Status -Status 'FAIL' -Message ('Impossible d''arrêter {0} (PID {1}) : {2}' -f $process.ProcessName, $process.Id, $_.Exception.Message)
                return 1
            }
        }

        if (Test-Path -LiteralPath $script:StateFile -PathType Leaf) {
            Remove-Item -LiteralPath $script:StateFile -Force -ErrorAction SilentlyContinue
        }
        if ($stoppedCount -eq 0) {
            Write-Info 'Aucun sender en cours.'
        }
        return 0
    } catch {
        Write-Status -Status 'FAIL' -Message ('Erreur pendant l''arrêt : {0}' -f $_.Exception.Message)
        Write-Log -Message $_.ScriptStackTrace -Level 'ERROR'
        return 1
    }
}

function Get-VirtualDisplaySignals {
    $patterns = @('MttVDD', 'Virtual Display Driver', 'IddSampleDriver', 'IddSample', 'Virtual Display')
    $signals = New-Object 'System.Collections.Generic.List[object]'

    try {
        $controllers = @(Get-CimInstance -ClassName Win32_VideoController -ErrorAction Stop)
        foreach ($controller in $controllers) {
            $name = [string]$controller.Name
            if ([string]::IsNullOrWhiteSpace($name)) {
                continue
            }
            foreach ($pattern in $patterns) {
                if ($name.IndexOf($pattern, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
                    $signals.Add([pscustomobject]@{ Source = 'Win32_VideoController'; Name = $name; Pattern = $pattern })
                    break
                }
            }
        }
    } catch {
        Write-Log -Message ('Win32_VideoController unavailable: {0}' -f $_.Exception.Message) -Level 'WARN'
    }

    try {
        $devices = @(Get-CimInstance -ClassName Win32_PnPEntity -ErrorAction Stop | Where-Object { $_.Name })
        foreach ($device in $devices) {
            $name = [string]$device.Name
            foreach ($pattern in $patterns) {
                if ($name.IndexOf($pattern, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
                    $signals.Add([pscustomobject]@{ Source = 'Win32_PnPEntity'; Name = $name; Pattern = $pattern })
                    break
                }
            }
        }
    } catch {
        Write-Log -Message ('Win32_PnPEntity unavailable: {0}' -f $_.Exception.Message) -Level 'WARN'
    }

    return @($signals.ToArray())
}

function Invoke-Setup {
    try {
        $displays = @(Get-ActiveDisplays)
        $signals = @(Get-VirtualDisplaySignals)
        $hasExtraOutput = ($displays.Count -ge 2)
        $hasVirtualDriver = ($signals.Count -gt 0)

        Write-Info 'Diagnostic de l''écran dédié'
        Write-Info ('Écrans actifs : {0}' -f $displays.Count)
        foreach ($display in $displays) {
            $resolution = if ($display.Width -gt 0 -and $display.Height -gt 0) {
                '{0}x{1}' -f $display.Width, $display.Height
            } else {
                'inconnue'
            }
            Write-Host ('  [{0}] {1} | {2} | {3} Hz' -f $display.Index, $display.Name, $resolution, $display.Refresh)
        }

        if ($hasVirtualDriver) {
            Write-Status -Status 'PASS' -Message 'Pilote d''affichage virtuel détecté.'
            foreach ($signal in $signals) {
                Write-Host ('  - {0} ({1})' -f $signal.Name, $signal.Source)
            }
        } else {
            Write-Status -Status 'WARN' -Message 'Aucun pilote d''affichage virtuel connu détecté (MttVDD, Virtual Display Driver, IddSampleDriver).'
        }

        if ($hasExtraOutput) {
            Write-Status -Status 'PASS' -Message 'Sortie supplémentaire détectée : un écran dédié peut être utilisé.'
        } else {
            Write-Status -Status 'WARN' -Message 'Une seule sortie active : aucun écran dédié pour l''instant.'
        }

        if ($hasVirtualDriver -or $hasExtraOutput) {
            Write-Info ''
            Write-Info 'Commande type :'
            Write-Host '  .\GogglesScreen.ps1 -List'
            Write-Host '  .\GogglesScreen.ps1 -Check -Display 1 -Fps 100'
            Write-Host '  .\GogglesScreen.ps1 -Start -Display 1 -Fps 100 -Mbit 40'
            return 0
        }

        Write-Info ''
        Write-Info 'Deux façons d''obtenir un écran dédié :'
        Write-Info ''
        Write-Info 'A. Prise HDMI factice (EDID emulator)'
        Write-Info '  1. Branchez une prise HDMI factice sur une sortie vidéo libre du PC.'
        Write-Info '  2. Windows détecte un deuxième écran (souvent 1920x1080).'
        Write-Info '  3. Paramètres > Système > Affichage : sélectionnez cet écran, choisissez Étendre, puis 1920x1080.'
        Write-Info '  4. Lancez .\GogglesScreen.ps1 -List pour repérer son index.'
        Write-Info ''
        Write-Info 'B. Pilote d''affichage virtuel'
        Write-Info '  1. Installez un pilote d''affichage virtuel (Virtual Display Driver, IddSampleDriver ou MttVDD).'
        Write-Info '  2. Redémarrez puis activez l''écran virtuel dans le panneau du pilote.'
        Write-Info '  3. Paramètres > Affichage : Étendre, résolution 1920x1080.'
        Write-Info '  4. Lancez .\GogglesScreen.ps1 -List puis -Check -Display <index> -Fps 100.'
        Write-Info ''
        Write-Info 'Rappel : les Goggles 3 acceptent au maximum 1920x1080 à 50 ou 100 fps.'
        return 1
    } catch {
        Write-Status -Status 'FAIL' -Message ('Erreur pendant le diagnostic : {0}' -f $_.Exception.Message)
        Write-Log -Message $_.ScriptStackTrace -Level 'ERROR'
        return 1
    }
}

$exitCode = 2
try {
    $actions = @()
    if ($List.IsPresent) { $actions += 'List' }
    if ($Check.IsPresent) { $actions += 'Check' }
    if ($Start.IsPresent) { $actions += 'Start' }
    if ($Stop.IsPresent) { $actions += 'Stop' }
    if ($Setup.IsPresent) { $actions += 'Setup' }

    if ($actions.Count -eq 0) {
        Show-Usage
        $exitCode = 2
    } elseif ($actions.Count -gt 1) {
        Write-Status -Status 'FAIL' -Message 'Une seule action à la fois.'
        Show-Usage
        $exitCode = 2
    } else {
        $action = $actions[0]
        switch ($action) {
            'List' {
                $exitCode = Invoke-List
            }
            'Check' {
                if (-not $PSBoundParameters.ContainsKey('Display') -or -not $PSBoundParameters.ContainsKey('Fps')) {
                    Write-Status -Status 'FAIL' -Message 'Les options -Display et -Fps sont obligatoires avec -Check.'
                    Show-Usage
                    $exitCode = 2
                } elseif ($Display -lt 0) {
                    Write-Status -Status 'FAIL' -Message 'L''index -Display doit être positif ou nul.'
                    Show-Usage
                    $exitCode = 2
                } elseif ($Fps -lt 1) {
                    Write-Status -Status 'FAIL' -Message 'La valeur -Fps doit être supérieure ou égale à 1.'
                    Show-Usage
                    $exitCode = 2
                } else {
                    $exitCode = Invoke-Check -DisplayIndex $Display -TargetFps $Fps
                }
            }
            'Start' {
                if (-not $PSBoundParameters.ContainsKey('Display')) {
                    Write-Status -Status 'FAIL' -Message 'L''option -Display est obligatoire avec -Start.'
                    Show-Usage
                    $exitCode = 2
                } elseif ($Display -lt 0) {
                    Write-Status -Status 'FAIL' -Message 'L''index -Display doit être positif ou nul.'
                    Show-Usage
                    $exitCode = 2
                } elseif ($Fps -lt 1) {
                    Write-Status -Status 'FAIL' -Message 'La valeur -Fps doit être supérieure ou égale à 1.'
                    Show-Usage
                    $exitCode = 2
                } elseif ($Mbit -lt 1) {
                    Write-Status -Status 'FAIL' -Message 'La valeur -Mbit doit être supérieure ou égale à 1.'
                    Show-Usage
                    $exitCode = 2
                } else {
                    $exitCode = Invoke-Start -DisplayIndex $Display -TargetFps $Fps -TargetMbit $Mbit -EnableHeadTrack $HeadTrack.IsPresent -ExplicitSender $SenderPath
                }
            }
            'Stop' {
                $exitCode = Invoke-Stop
            }
            'Setup' {
                $exitCode = Invoke-Setup
            }
            default {
                Show-Usage
                $exitCode = 2
            }
        }
    }
} catch {
    Write-Status -Status 'FAIL' -Message ('Erreur inattendue : {0}' -f $_.Exception.Message)
    Write-Log -Message $_.ScriptStackTrace -Level 'ERROR'
    $exitCode = 1
}

exit $exitCode
