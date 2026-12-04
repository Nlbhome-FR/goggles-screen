$ErrorActionPreference = "Continue"
Get-Process GogglesHub -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 1
$exe = "C:\Users\popol\goggles-hub\GogglesHub.exe"
$p = Start-Process -FilePath $exe -ArgumentList '--port','8730' -WindowStyle Hidden -PassThru
Start-Sleep 7
$ok = $false
for ($i = 0; $i -lt 10; $i++) {
    try {
        $r = Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8730/api/health -TimeoutSec 5
        if ($r.StatusCode -eq 200) { $ok = $true; break }
    } catch { Start-Sleep 2 }
}
Write-Output ("pid=" + $p.Id + " health=" + $ok)
Start-Process "http://127.0.0.1:8730/"
