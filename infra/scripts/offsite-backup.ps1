<#
.SYNOPSIS
  Copia en la PC del local los backups de la base y los archivos (tickets/fotos) que guarda Oracle Cloud.

.DESCRIPTION
  - Baja dumps cifrados de la DB (bucket de backups) y verifica su SHA-256.
  - Drena el bucket de transito (archivos cifrados): descarga, verifica el checksum y RECIEN ENTONCES borra del bucket.
  - Avisa (exit code 2 + log) si el ultimo dump diario tiene mas de -MaxAgeHours.
  Todo llega cifrado con la clave publica del dueño: esta PC no necesita la clave privada para copiar.

  Requisitos: OCI CLI instalado y un perfil con la API key del usuario "<proyecto>-pc-backup" (solo lectura de backups
  y gestion del bucket de transito). Ver infra/README.md.

  Programarlo con el Programador de tareas de Windows (una vez al dia).

.EXAMPLE
  .\offsite-backup.ps1 -Namespace axxxx -Destination D:\DonAntonio\resguardo
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $Namespace,
  [string] $BackupsBucket = 'don-antonio-db-backups',
  [string] $TransitBucket = 'don-antonio-transit',
  [string] $Destination   = (Join-Path $env:USERPROFILE 'DonAntonio-resguardo'),
  [string] $OciProfile    = 'DONANTONIO-PC',
  [int]    $MaxAgeHours   = 26,
  [int]    $KeepDailyDays = 30
)

$ErrorActionPreference = 'Stop'
$log = Join-Path $Destination 'offsite-backup.log'
New-Item -ItemType Directory -Force -Path $Destination | Out-Null

function Write-Log([string] $msg) {
  $line = '{0:u} {1}' -f (Get-Date), $msg
  Add-Content -Path $log -Value $line
  Write-Host $line
}

function Invoke-Oci {
  $out = & oci @args --profile $OciProfile 2>&1
  if ($LASTEXITCODE -ne 0) { throw "oci $($args -join ' ') fallo: $out" }
  $out
}

function Get-ObjectNames([string] $bucket, [string] $prefix) {
  $json = Invoke-Oci os object list --namespace-name $Namespace --bucket-name $bucket --prefix $prefix --all --query 'data[].name' --raw-output
  $names = ($json -join "`n") | ConvertFrom-Json
  if ($null -eq $names) { @() } else { @($names) }
}

function Get-Object([string] $bucket, [string] $name, [string] $file) {
  New-Item -ItemType Directory -Force -Path (Split-Path $file) | Out-Null
  Invoke-Oci os object get --namespace-name $Namespace --bucket-name $bucket --name $name --file $file | Out-Null
}

# Compara el SHA-256 real del archivo con el registrado en el .sha256 ("<hash>  <nombre>")
function Test-Checksum([string] $file, [string] $sha256File) {
  $expected = ((Get-Content -Raw $sha256File) -split '\s+')[0].ToLower()
  $actual = (Get-FileHash -Algorithm SHA256 -Path $file).Hash.ToLower()
  return $expected -eq $actual
}

$failed = $false

# ---------------------------------------------------------------- 1) dumps de la base
foreach ($prefix in 'daily', 'weekly', 'monthly') {
  foreach ($name in (Get-ObjectNames $BackupsBucket "$prefix/") | Where-Object { $_ -like '*.gpg' }) {
    $local = Join-Path $Destination ("db\" + ($name -replace '/', '\'))
    if (Test-Path $local) { continue }
    try {
      Get-Object $BackupsBucket $name $local
      Get-Object $BackupsBucket "$name.sha256" "$local.sha256"
      if (-not (Test-Checksum $local "$local.sha256")) { throw 'checksum no coincide' }
      Write-Log "OK   dump $name"
    } catch {
      Write-Log "ERROR dump ${name}: $_"
      Remove-Item -Force -ErrorAction SilentlyContinue $local, "$local.sha256"
      $failed = $true
    }
  }
}

# ---------------------------------------------------------------- 2) archivos: drenar el transito
foreach ($name in (Get-ObjectNames $TransitBucket 'files/') | Where-Object { $_ -like '*.gpg' }) {
  $local = Join-Path $Destination ("archivos\" + (Split-Path $name -Leaf))
  try {
    if (-not (Test-Path $local)) {
      Get-Object $TransitBucket $name $local
      Get-Object $TransitBucket "$name.sha256" "$local.sha256"
    }
    if (-not (Test-Checksum $local "$local.sha256")) { throw 'checksum no coincide' }
    # Verificado: ahora si se libera el cupo en Oracle
    Invoke-Oci os object delete --namespace-name $Namespace --bucket-name $TransitBucket --name $name --force | Out-Null
    Invoke-Oci os object delete --namespace-name $Namespace --bucket-name $TransitBucket --name "$name.sha256" --force | Out-Null
    Write-Log "OK   archivos $name (drenado del bucket)"
  } catch {
    Write-Log "ERROR archivos ${name}: $_ (no se borra del bucket)"
    Remove-Item -Force -ErrorAction SilentlyContinue $local, "$local.sha256"
    $failed = $true
  }
}

# ---------------------------------------------------------------- 3) retencion local de diarios
$dailyDir = Join-Path $Destination 'db\daily'
if (Test-Path $dailyDir) {
  Get-ChildItem $dailyDir -File | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$KeepDailyDays) } | Remove-Item -Force
}

# ---------------------------------------------------------------- 4) frescura del ultimo backup
$latest = if (Test-Path $dailyDir) { Get-ChildItem $dailyDir -Filter *.gpg | Sort-Object Name -Descending | Select-Object -First 1 }
if (-not $latest) {
  Write-Log 'ALERTA: no hay ningun dump diario en la PC'
  $failed = $true
} else {
  # el nombre trae la fecha: db-YYYYMMDDTHHMMSSZ.dump.gpg
  if ($latest.Name -match 'db-(\d{8}T\d{6})Z') {
    $ts = [datetime]::ParseExact($Matches[1], 'yyyyMMddTHHmmss', $null, [System.Globalization.DateTimeStyles]::AssumeUniversal -bor [System.Globalization.DateTimeStyles]::AdjustToUniversal)
    $age = ((Get-Date).ToUniversalTime() - $ts).TotalHours
    if ($age -gt $MaxAgeHours) {
      Write-Log ("ALERTA: el ultimo dump tiene {0:N1} h (limite {1} h)" -f $age, $MaxAgeHours)
      $failed = $true
    } else {
      Write-Log ("Ultimo dump: {0} ({1:N1} h)" -f $latest.Name, $age)
    }
  }
}

if ($failed) { exit 2 }
exit 0
