<#
.SYNOPSIS
  Contingencia A: la VM web esta caida pero la base de datos sigue viva.
  Levanta la app en esta PC conectada a la DB central a traves de un tunel del OCI Bastion.

.DESCRIPTION
  1. Crea una sesion de Bastion tipo port-forward hacia PostgreSQL (puerto 5432 de la VM db).
  2. Abre el tunel SSH en localhost:<LocalDbPort>.
  3. Levanta backend + frontend con Docker Compose apuntando a ese tunel.
  4. Renueva la sesion antes de que venza (maximo 3 h) hasta que se corte con Ctrl+C.
  Al salir baja los contenedores, cierra el tunel y borra la sesion.

  Requisitos: Docker Desktop, OCI CLI (perfil con permisos sobre el Bastion), ssh (OpenSSH de Windows),
  frontend compilado (cd frontend; npm run build) y acceso a la imagen del backend en ghcr.io
  (docker login ghcr.io con un PAT de solo read:packages).

  IMPORTANTE: tu IP publica actual debe estar en bastion_allowed_cidrs de Terraform.

.EXAMPLE
  .\run-local.ps1 -BastionId ocid1.bastion... -DbPrivateIp 10.0.1.x -BackendImage ghcr.io/owner/don-antonio-backend:latest
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $BastionId,       # terraform output bastion_db_id
  [Parameter(Mandatory)] [string] $DbPrivateIp,     # terraform output db_private_ip
  [Parameter(Mandatory)] [string] $BackendImage,
  [string] $SshPrivateKey = (Join-Path $env:USERPROFILE '.ssh\id_ed25519'),
  [string] $OciProfile    = 'DEFAULT',
  [string] $DbName        = 'don_antonio',
  [string] $DbUser        = 'don_antonio_app',
  [int]    $LocalDbPort   = 15432,
  [int]    $LocalHttpPort = 8080,
  [int]    $RenewMinutes  = 160                       # < 180 (TTL maximo de la sesion)
)

$ErrorActionPreference = 'Stop'
$root    = Split-Path -Parent $PSScriptRoot
$compose = Join-Path $root 'local\docker-compose.local.yml'
$dist    = (Resolve-Path (Join-Path $root '..\frontend\dist') -ErrorAction SilentlyContinue)
if (-not $dist) { throw 'Falta frontend\dist. Ejecuta: cd frontend; npm install; npm run build' }

foreach ($tool in 'docker', 'oci', 'ssh') {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "No se encontro '$tool' en el PATH." }
}
if (-not (Test-Path $SshPrivateKey)) { throw "No existe la clave privada SSH: $SshPrivateKey" }
$pubKey = "$SshPrivateKey.pub"
if (-not (Test-Path $pubKey)) { throw "Falta la clave publica: $pubKey" }

$secure = Read-Host 'Password del usuario de la base (terraform output -raw db_password)' -AsSecureString
$plain  = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))

$script:sessionId = $null
$script:tunnel    = $null

function New-Tunnel {
  Stop-Tunnel
  Write-Host 'Creando sesion de Bastion (port-forward a PostgreSQL)...'
  $json = & oci bastion session create-port-forwarding --profile $OciProfile `
    --bastion-id $BastionId --target-private-ip $DbPrivateIp --target-port 5432 `
    --ssh-public-key-file $pubKey --session-ttl 10800 `
    --wait-for-state ACTIVE --query 'data.id' --raw-output 2>&1
  if ($LASTEXITCODE -ne 0) { throw "No se pudo crear la sesion de Bastion: $json" }
  $script:sessionId = ($json | Select-Object -Last 1).ToString().Trim().Trim('"')

  $cmd = & oci bastion session get --profile $OciProfile --session-id $script:sessionId `
    --query 'data."ssh-metadata".command' --raw-output
  if ($LASTEXITCODE -ne 0 -or -not $cmd) { throw 'No se pudo obtener el comando SSH de la sesion.' }
  $cmd = $cmd.Trim().Trim('"').Replace('<privateKey>', "`"$SshPrivateKey`"").Replace('<localPort>', "$LocalDbPort")
  $cmd = $cmd -replace '^ssh ', ''
  $sshArgs = "-o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o StrictHostKeyChecking=accept-new -N $cmd"
  $script:tunnel = Start-Process -FilePath 'ssh' -ArgumentList $sshArgs -PassThru -WindowStyle Hidden
  Start-Sleep -Seconds 4
  if ($script:tunnel.HasExited) { throw 'El tunel SSH se cerro al iniciar. Revisa tu IP en bastion_allowed_cidrs.' }
  Write-Host "Tunel listo en localhost:$LocalDbPort"
}

function Stop-Tunnel {
  if ($script:tunnel -and -not $script:tunnel.HasExited) { Stop-Process -Id $script:tunnel.Id -Force -ErrorAction SilentlyContinue }
  if ($script:sessionId) {
    & oci bastion session delete --profile $OciProfile --session-id $script:sessionId --force 2>$null | Out-Null
    $script:sessionId = $null
  }
}

try {
  New-Tunnel

  $env:BACKEND_IMAGE   = $BackendImage
  $env:FRONTEND_DIST   = $dist.Path
  $env:LOCAL_HTTP_PORT = "$LocalHttpPort"
  $env:DATABASE_URL    = "postgresql://${DbUser}:${plain}@host.docker.internal:${LocalDbPort}/${DbName}?sslmode=require"

  docker compose -f $compose -p donantonio-local up -d
  if ($LASTEXITCODE -ne 0) { throw 'docker compose fallo' }
  Write-Host "`nApp local en http://localhost:$LocalHttpPort  (Ctrl+C para cerrar)`n"

  while ($true) {
    Start-Sleep -Seconds ($RenewMinutes * 60)
    Write-Host 'Renovando sesion de Bastion...'
    New-Tunnel
  }
}
finally {
  Write-Host 'Cerrando...'
  docker compose -f $compose -p donantonio-local down
  Stop-Tunnel
  Remove-Item Env:\DATABASE_URL -ErrorAction SilentlyContinue
}
