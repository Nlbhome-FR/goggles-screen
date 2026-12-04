$ErrorActionPreference = "Continue"
Get-Process GogglesHub -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 1
$res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '"C:\Users\popol\goggles-hub\GogglesHub.exe" --port 8730' }
Start-Sleep 7

function Get-State { (Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8730/api/state -TimeoutSec 40).Content | ConvertFrom-Json }
$s = Get-State
Write-Output ("ETAT: running=" + $s.running + " lunettes=" + ($s.goggles.Count) + " ecrans=" + ($s.displays.Count) + " moteurs=" + (($s.engines | Where-Object { $_.found }) | ForEach-Object { $_.key }))
Write-Output ("ecrans: " + (($s.displays | ForEach-Object { "#" + $_.index + " " + $_.width + "x" + $_.height + "@" + $_.refresh }) -join " | "))

$disc = $s.displays[0]
$body = @{ engine = "shramko"; display = $disc.index; fps = 100; mbit = 40; headtrack = $true } | ConvertTo-Json
$r1 = Invoke-WebRequest -UseBasicParsing -Method Post -Uri http://127.0.0.1:8730/api/start -Body $body -ContentType "application/json" -TimeoutSec 40
Write-Output ("START1: " + $r1.Content)
Start-Sleep 8
Write-Output ("processus shramko apres start: " + ((Get-Process -Name "ShramkoGogglesLink*" -ErrorAction SilentlyContinue | ForEach-Object { $_.Id } ) -join ","))
Write-Output ("running apres start: " + (Get-State).running)

$r2 = Invoke-WebRequest -UseBasicParsing -Method Post -Uri http://127.0.0.1:8730/api/stop -Body "{}" -ContentType "application/json" -TimeoutSec 60
Write-Output ("STOP: " + $r2.Content)
Start-Sleep 3
Write-Output ("processus shramko apres stop: [" + ((Get-Process -Name "ShramkoGogglesLink*" -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }) -join ",") + "]")
Write-Output ("running apres stop: " + (Get-State).running)

$r3 = Invoke-WebRequest -UseBasicParsing -Method Post -Uri http://127.0.0.1:8730/api/start -Body $body -ContentType "application/json" -TimeoutSec 40
Write-Output ("START2 (sans rafraichir): " + $r3.Content)
Start-Sleep 5
Invoke-WebRequest -UseBasicParsing -Method Post -Uri http://127.0.0.1:8730/api/stop -Body "{}" -ContentType "application/json" -TimeoutSec 60 | Out-Null
