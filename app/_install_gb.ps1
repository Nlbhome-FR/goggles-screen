$ErrorActionPreference = "Stop"
$exe = "C:\Users\popol\goggles-hub\GogglesHub.exe"
$p = Start-Process -FilePath $exe -ArgumentList '--no-browser','--port','8745' -PassThru -WindowStyle Hidden
Start-Sleep 9
$cat = (Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8745/api/catalog -TimeoutSec 40).Content | ConvertFrom-Json
$gb = $cat.engines | Where-Object { $_.key -eq "gogglesbridge" }
Write-Output ("avant: installed=" + $gb.installed + " binary=" + $gb.has_binary + " derniere=" + $gb.releases[0].tag)
$body = @{ engine = "gogglesbridge"; tag = $gb.releases[0].tag } | ConvertTo-Json
$r = Invoke-WebRequest -UseBasicParsing -Method Post -Uri http://127.0.0.1:8745/api/install -Body $body -ContentType "application/json" -TimeoutSec 60
Write-Output ("post: " + $r.StatusCode + " " + $r.Content)
$deadline = (Get-Date).AddMinutes(6)
$last = ""
do {
  Start-Sleep 4
  $log = ((Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:8745/api/log?since=0" -TimeoutSec 20).Content | ConvertFrom-Json).lines
  $tail = $log[-3..-1] -join " / "
  if ($tail -ne $last) { Write-Output ("log: " + $tail); $last = $tail }
  $st = (Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8745/api/state -TimeoutSec 20).Content | ConvertFrom-Json
  $now = ($st.engines | Where-Object { $_.key -eq "gogglesbridge" }).installed
} while (-not $now -and (Get-Date) -lt $deadline)
Write-Output ("final: installed=" + $now)
Stop-Process -Id $p.Id -Force
