$ErrorActionPreference = "Continue"
function Get-State { (Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8731/api/state -TimeoutSec 40).Content | ConvertFrom-Json }
$s = Get-State
Write-Output ("ETAT: running=" + $s.running + " lunettes=" + $s.goggles.Count + " ecrans: " + (($s.displays | ForEach-Object { "#" + $_.index + " " + $_.width + "x" + $_.height + "@" + $_.refresh }) -join " | "))
$body = @{ engine = "shramko"; display = $s.displays[0].index; fps = 100; mbit = 40; headtrack = $true } | ConvertTo-Json
$r1 = Invoke-WebRequest -UseBasicParsing -Method Post -Uri http://127.0.0.1:8731/api/start -Body $body -ContentType "application/json" -TimeoutSec 40
Write-Output ("START1: " + $r1.Content)
Start-Sleep 8
Write-Output ("procs apres start: [" + ((Get-Process -Name "ShramkoGogglesLink*" -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }) -join ",") + "] running=" + (Get-State).running)
$r2 = Invoke-WebRequest -UseBasicParsing -Method Post -Uri http://127.0.0.1:8731/api/stop -Body "{}" -ContentType "application/json" -TimeoutSec 60
Write-Output ("STOP: " + $r2.Content)
Start-Sleep 3
Write-Output ("procs apres stop: [" + ((Get-Process -Name "ShramkoGogglesLink*" -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }) -join ",") + "] running=" + (Get-State).running)
$r3 = Invoke-WebRequest -UseBasicParsing -Method Post -Uri http://127.0.0.1:8731/api/start -Body $body -ContentType "application/json" -TimeoutSec 40
Write-Output ("START2 sans rafraichir: " + $r3.Content)
Start-Sleep 6
$r4 = Invoke-WebRequest -UseBasicParsing -Method Post -Uri http://127.0.0.1:8731/api/stop -Body "{}" -ContentType "application/json" -TimeoutSec 60
Write-Output ("STOP2: " + $r4.Content)
Start-Sleep 3
Write-Output ("fin procs: [" + ((Get-Process -Name "ShramkoGogglesLink*" -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }) -join ",") + "] running=" + (Get-State).running)
