$ErrorActionPreference = "Continue"
Get-Process GogglesHub -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 1
$cmd = '"C:\Users\popol\goggles-hub\GogglesHub.exe" --port 8730'
$res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmd }
Write-Output ("create returnvalue=" + $res.ReturnValue + " pid=" + $res.ProcessId)
Start-Sleep 8
$ok = $false
for ($i = 0; $i -lt 8; $i++) {
    try {
        $r = Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8730/api/health -TimeoutSec 5
        if ($r.StatusCode -eq 200) { $ok = $true; break }
    } catch { Start-Sleep 2 }
}
Write-Output ("health=" + $ok)
if ($ok) { Start-Process "http://127.0.0.1:8730/" }
