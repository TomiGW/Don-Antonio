# Inicia Don Antonio y abre el navegador. Solo ASCII.
. (Join-Path $PSScriptRoot 'comun.ps1')
$Host.UI.RawUI.WindowTitle = 'Don Antonio - Servidor (no cierre esta ventana)'

if (-not (Test-Path $EnvFile)) { Falla "Don Antonio todavia no esta instalado. Ejecute primero 1_INSTALAR.bat." }
$cfg = Leer-Env
$port = if ($cfg['PORT']) { $cfg['PORT'] } else { '3000' }
$url = "http://localhost:$port"

# Si ya esta funcionando, solo abrir el navegador.
try { Invoke-WebRequest "$url/health" -UseBasicParsing -TimeoutSec 2 | Out-Null; Start-Process $url; exit 0 } catch { }

Asegurar-Postgres

$logDir = Join-Path $Raiz 'logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir 'servidor.log'
if ((Test-Path $log) -and (Get-Item $log).Length -gt 5MB) { Move-Item $log "$log.anterior" -Force }

# Abre el navegador apenas el servidor responde.
Start-Job -ScriptBlock {
    param($u)
    for ($i = 0; $i -lt 60; $i++) {
        try { Invoke-WebRequest "$u/health" -UseBasicParsing -TimeoutSec 2 | Out-Null; Start-Process $u; break } catch { Start-Sleep 1 }
    }
} -ArgumentList $url | Out-Null

Clear-Host
Write-Host ""
Write-Host "  DON ANTONIO esta funcionando" -ForegroundColor Green
Write-Host "  Direccion: $url   (se abre solo en el navegador)"
Write-Host ""
Write-Host "  NO CIERRE ESTA VENTANA mientras use la aplicacion."
Write-Host "  Para apagar el sistema, cierre esta ventana."

$ErrorActionPreference = 'Continue'   # el servidor escribe por stderr
Push-Location $Backend
& (Join-Path $Backend 'node_modules\.bin\tsx.cmd') --env-file=.env src/server.ts *>> $log
$rc = $LASTEXITCODE
Pop-Location

Write-Host ""
Write-Host "  El sistema se detuvo (codigo $rc). Ultimos mensajes:" -ForegroundColor Red
Get-Content $log -Tail 12 | ForEach-Object { Write-Host "    $_" }
Write-Host ""
Write-Host "  Si el problema continua, envie el archivo: $log"
exit 1
