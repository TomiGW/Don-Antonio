<#
.SYNOPSIS
  Contingencia B / drill de restauracion: levanta PostgreSQL en Docker y restaura el ultimo backup cifrado.

.DESCRIPTION
  - Busca el dump mas reciente en la carpeta de resguardo (la que llena offsite-backup.ps1) o usa -DumpFile.
  - Lo descifra con TU clave privada GPG (Gpg4win; la clave privada vive offline, no en el servidor).
  - Restaura en un contenedor postgres:16 local.
  - Con -Drill solo verifica la restauracion (cuenta filas por tabla) y limpia todo.
  - Sin -Drill deja la DB en localhost:<Port> y, si se indica -BackendImage, levanta tambien la app
    en MODO CONTINGENCIA (datos al ultimo backup: lo que se cargue aca hay que reconciliarlo luego a mano).

.EXAMPLE
  .\restore-local.ps1 -Drill
  .\restore-local.ps1 -BackendImage ghcr.io/owner/don-antonio-backend:latest
#>
[CmdletBinding()]
param(
  [string] $BackupDir     = (Join-Path $env:USERPROFILE 'DonAntonio-resguardo'),
  [string] $DumpFile,
  [string] $DbName        = 'don_antonio',
  [string] $DbUser        = 'don_antonio_app',
  [int]    $Port          = 15433,
  [string] $BackendImage,
  [int]    $LocalHttpPort = 8080,
  [switch] $Drill
)

$ErrorActionPreference = 'Stop'
$container = 'donantonio-restore-pg'
$root      = Split-Path -Parent $PSScriptRoot

foreach ($tool in 'docker', 'gpg') {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "No se encontro '$tool' en el PATH (gpg: instalar Gpg4win)." }
}

if (-not $DumpFile) {
  $latest = Get-ChildItem (Join-Path $BackupDir 'db\daily') -Filter *.gpg -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending | Select-Object -First 1
  if (-not $latest) { throw "No hay dumps en $BackupDir\db\daily. Ejecuta offsite-backup.ps1 primero." }
  $DumpFile = $latest.FullName
}
Write-Host "Dump: $DumpFile"

$pgPass = [Guid]::NewGuid().ToString('N')
docker rm -f $container 2>$null | Out-Null
docker run -d --name $container -e POSTGRES_PASSWORD=$pgPass -e POSTGRES_DB=$DbName -p "${Port}:5432" postgres:16 | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'No se pudo iniciar el contenedor de PostgreSQL.' }

try {
  Write-Host 'Esperando a PostgreSQL...'
  for ($i = 0; $i -lt 30; $i++) {
    docker exec $container pg_isready -U postgres 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { break }
    Start-Sleep -Seconds 2
  }
  # el rol de la app existe en el dump original; crearlo evita errores de ownership
  docker exec $container psql -U postgres -c "CREATE ROLE $DbUser LOGIN PASSWORD '$pgPass'" | Out-Null

  Write-Host 'Descifrando y restaurando (gpg pedira tu passphrase)...'
  # cmd /c para que el pipe sea binario (el pipe de PowerShell corrompe datos binarios)
  cmd /c "gpg --decrypt `"$DumpFile`" | docker exec -i $container pg_restore -U postgres -d $DbName --no-owner --role=$DbUser --exit-on-error"
  if ($LASTEXITCODE -ne 0) { throw 'La restauracion fallo (clave GPG incorrecta o dump danado).' }

  Write-Host "`nTablas restauradas (filas):"
  docker exec $container psql -U postgres -d $DbName -At -c "SELECT relname || ': ' || n_live_tup FROM pg_stat_user_tables ORDER BY relname"
  docker exec $container psql -U postgres -d $DbName -c "ANALYZE" | Out-Null

  if ($Drill) {
    Write-Host "`nDRILL OK: el backup se restauro correctamente."
    return
  }

  Write-Host "`nDB local lista en localhost:$Port  (usuario postgres, password: $pgPass)"
  if ($BackendImage) {
    $dist = Resolve-Path (Join-Path $root '..\frontend\dist') -ErrorAction SilentlyContinue
    if (-not $dist) { throw 'Falta frontend\dist (npm run build).' }
    $env:BACKEND_IMAGE   = $BackendImage
    $env:FRONTEND_DIST   = $dist.Path
    $env:LOCAL_HTTP_PORT = "$LocalHttpPort"
    $env:DATABASE_URL    = "postgresql://postgres:${pgPass}@host.docker.internal:${Port}/${DbName}"
    docker compose -f (Join-Path $root 'local\docker-compose.local.yml') -p donantonio-contingencia up -d
    Write-Host "App en MODO CONTINGENCIA: http://localhost:$LocalHttpPort (datos al ultimo backup). Enter para cerrar."
    [void](Read-Host)
    docker compose -f (Join-Path $root 'local\docker-compose.local.yml') -p donantonio-contingencia down
  } else {
    Write-Host 'Enter para detener la DB local.'
    [void](Read-Host)
  }
}
finally {
  docker rm -f $container 2>$null | Out-Null
}
