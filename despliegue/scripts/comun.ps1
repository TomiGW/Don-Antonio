# Funciones compartidas. Solo ASCII: PowerShell 5.1 lee mal los acentos de scripts sin BOM.
$ErrorActionPreference = 'Stop'
$Script:Raiz    = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$Script:Backend = Join-Path $Raiz 'backend'
$Script:Front   = Join-Path $Raiz 'frontend'
$Script:EnvFile = Join-Path $Backend '.env'

function Titulo($t) { Write-Host ""; Write-Host "=== $t ===" -ForegroundColor Cyan }
function Ok($t)     { Write-Host "  [OK] $t" -ForegroundColor Green }
function Aviso($t)  { Write-Host "  [!]  $t" -ForegroundColor Yellow }
function Falla($t)  { Write-Host ""; Write-Host "  [ERROR] $t" -ForegroundColor Red; Write-Host ""; exit 1 }

function Buscar-Psql {
    $c = Get-ChildItem "$env:ProgramFiles\PostgreSQL\*\bin\psql.exe" -ErrorAction SilentlyContinue |
         Sort-Object { [int](($_.FullName -split '\\')[-3]) } -Descending | Select-Object -First 1
    if ($c) { return $c.FullName }
    $g = Get-Command psql.exe -ErrorAction SilentlyContinue
    if ($g) { return $g.Source }
    return $null
}

function Leer-Env {
    $h = @{}
    if (Test-Path $Script:EnvFile) {
        foreach ($l in Get-Content $Script:EnvFile) {
            if ($l -match '^\s*([A-Z_]+)\s*=\s*(.*)$') { $h[$Matches[1]] = $Matches[2].Trim().Trim("'") }
        }
    }
    return $h
}

function Asegurar-Postgres {
    $svc = Get-Service -Name 'postgresql*' -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $svc) { Falla "No se encontro el servicio de PostgreSQL. Instale PostgreSQL 17 (ver GUIA-INSTALACION.md, paso 2)." }
    if ($svc.Status -ne 'Running') {
        try { Start-Service $svc.Name; Start-Sleep 3 } catch { Falla "PostgreSQL esta detenido y no se pudo iniciar. Reinicie la PC y vuelva a intentar." }
    }
}
