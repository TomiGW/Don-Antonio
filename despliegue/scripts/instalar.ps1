# Instalador de Don Antonio (una sola vez). Solo ASCII.
. (Join-Path $PSScriptRoot 'comun.ps1')

function Pedir-Clave($texto) {
    $s = Read-Host $texto -AsSecureString
    $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}
function Hex-Aleatorio($bytes) {
    $b = New-Object byte[] $bytes
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
    return -join ($b | ForEach-Object { $_.ToString('x2') })
}
function Psql($psql, $pgPort, $pgPass, $db, $sql) {
    $env:PGPASSWORD = $pgPass
    $ErrorActionPreference = 'Continue'   # psql escribe avisos por stderr
    $out = & $psql -h localhost -p $pgPort -U postgres -d $db -v ON_ERROR_STOP=1 -tA -c $sql 2>&1
    if ($LASTEXITCODE -ne 0) { throw ($out -join "`n") }
    return ($out -join "`n").Trim()
}

Write-Host ""
Write-Host "  INSTALACION DE DON ANTONIO" -ForegroundColor Green
Write-Host "  Esto puede tardar unos minutos. Necesita Internet. No cierre la ventana."

# ---------- 1. Requisitos ----------
Titulo "Revisando programas necesarios"
$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) { Falla "No esta instalado Node.js. Instale la version 24 LTS desde https://nodejs.org y vuelva a ejecutar este instalador." }
$nodeVer = (& node.exe -v).Trim()
if ([int]($nodeVer.TrimStart('v').Split('.')[0]) -lt 20) { Falla "Node.js $nodeVer es muy viejo. Instale la version 24 LTS desde https://nodejs.org" }
Ok "Node.js $nodeVer"

$psql = Buscar-Psql
if (-not $psql) { Falla "No esta instalado PostgreSQL (o falta 'Command Line Tools'). Instale PostgreSQL 17 desde https://www.postgresql.org/download/windows/ y vuelva a ejecutar este instalador." }
Ok "PostgreSQL ($psql)"
Asegurar-Postgres
Ok "Servicio de PostgreSQL funcionando"

# ---------- 2. Configuracion (solo la primera vez) ----------
if (Test-Path $EnvFile) {
    Titulo "Configuracion"
    Aviso "Ya existe una configuracion (backend\.env). Se conserva; solo se actualizan los programas."
    $primera = $false
} else {
    $primera = $true
    Titulo "Base de datos"
    $pgPort = Read-Host "Puerto de PostgreSQL (Enter = 5432)"
    if (-not $pgPort) { $pgPort = '5432' }
    $pgPass = Pedir-Clave "Clave del usuario 'postgres' (la que eligio al instalar PostgreSQL)"
    try { Psql $psql $pgPort $pgPass 'postgres' 'SELECT 1' | Out-Null }
    catch { Falla "No se pudo conectar a PostgreSQL. Revise la clave y el puerto. Detalle: $_" }
    Ok "Conexion a PostgreSQL correcta"

    $dbPass = Hex-Aleatorio 16
    if (Psql $psql $pgPort $pgPass 'postgres' "SELECT 1 FROM pg_roles WHERE rolname='donantonio'") {
        Psql $psql $pgPort $pgPass 'postgres' "ALTER ROLE donantonio WITH LOGIN PASSWORD '$dbPass'" | Out-Null
    } else {
        Psql $psql $pgPort $pgPass 'postgres' "CREATE ROLE donantonio WITH LOGIN PASSWORD '$dbPass'" | Out-Null
    }
    if (-not (Psql $psql $pgPort $pgPass 'postgres' "SELECT 1 FROM pg_database WHERE datname='donantonio'")) {
        Psql $psql $pgPort $pgPass 'postgres' "CREATE DATABASE donantonio OWNER donantonio ENCODING 'UTF8' TEMPLATE template0 LC_COLLATE 'C' LC_CTYPE 'C'" | Out-Null
    }
    Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
    Ok "Base de datos 'donantonio' lista"

    Titulo "Usuario administrador de la aplicacion"
    Write-Host "  Elija la clave con la que va a entrar a Don Antonio (minimo 12 caracteres)."
    Write-Host "  Usuario: admin"
    while ($true) {
        $adminPass = Pedir-Clave "Clave nueva"
        if ($adminPass.Length -lt 12) { Aviso "Muy corta: use al menos 12 caracteres."; continue }
        if ($adminPass -ne (Pedir-Clave "Repita la clave")) { Aviso "No coinciden. Intente de nuevo."; continue }
        break
    }

    Titulo "Impresora de etiquetas"
    $printerDriver = 'none'; $printerName = 'SCH-370B'
    $impresoras = @(Get-Printer -ErrorAction SilentlyContinue)
    if ($impresoras.Name -contains 'SCH-370B') { $printerDriver = 'windows'; Ok "Impresora SCH-370B encontrada" }
    elseif ($impresoras.Count -gt 0) {
        Aviso "No hay una impresora llamada 'SCH-370B'. Impresoras instaladas:"
        for ($i = 0; $i -lt $impresoras.Count; $i++) { Write-Host ("    {0}) {1}" -f ($i + 1), $impresoras[$i].Name) }
        $n = Read-Host "Numero de la impresora de etiquetas (Enter = configurar despues)"
        if ($n -match '^\d+$' -and [int]$n -ge 1 -and [int]$n -le $impresoras.Count) { $printerDriver = 'windows'; $printerName = $impresoras[[int]$n - 1].Name }
    } else { Aviso "No hay impresoras instaladas. Podra configurarla despues (ver guia)." }
}

# ---------- 3. Programas ----------
Titulo "Descargando e instalando componentes (puede tardar varios minutos)"
$npm = (Get-Command npm.cmd -ErrorAction Stop).Source
Push-Location $Backend
& $npm ci --no-audit --no-fund; if ($LASTEXITCODE -ne 0) { Pop-Location; Falla "Fallo la instalacion del backend. Revise la conexion a Internet y vuelva a ejecutar." }
Pop-Location
Push-Location $Front
& $npm ci --no-audit --no-fund; if ($LASTEXITCODE -ne 0) { Pop-Location; Falla "Fallo la instalacion del frontend. Revise la conexion a Internet y vuelva a ejecutar." }
Titulo "Preparando la pantalla de la aplicacion"
& $npm run build; if ($LASTEXITCODE -ne 0) { Pop-Location; Falla "Fallo la preparacion de la pantalla (build)." }
Pop-Location
Ok "Componentes instalados"

# ---------- 4. Archivo de configuracion ----------
if ($primera) {
    Push-Location $Backend
    $env:ADMIN_PASSWORD_PLAIN = $adminPass
    $hash = (& (Join-Path $Backend 'node_modules\.bin\tsx.cmd') 'src/auth/hash-cli.ts' | Select-Object -Last 1).Trim()
    Remove-Item Env:\ADMIN_PASSWORD_PLAIN -ErrorAction SilentlyContinue
    Pop-Location
    if (-not $hash.StartsWith('$argon2')) { Falla "No se pudo proteger la clave del administrador." }
    $jwt = Hex-Aleatorio 32
    $contenido = @"
NODE_ENV=production
PORT=3000
HOST=127.0.0.1
DATABASE_URL=postgres://donantonio:$dbPass@localhost:$pgPort/donantonio
JWT_SECRET=$jwt
CORS_ORIGINS=http://localhost:3000
FRONTEND_DIST=../frontend/dist
COOKIE_SECURE=false
ADMIN_USERNAME=admin
ADMIN_PASSWORD_HASH='$hash'
PRINTER_DRIVER=$printerDriver
PRINTER_NAME=$printerName
"@
    [IO.File]::WriteAllText($EnvFile, $contenido, (New-Object Text.UTF8Encoding($false)))
    Ok "Configuracion guardada (backend\.env)"
}

# ---------- 5. Base de datos ----------
Titulo "Preparando las tablas de la base de datos"
Push-Location $Backend
& (Join-Path $Backend 'node_modules\.bin\tsx.cmd') --env-file=.env src/db/migrate-cli.ts
$rc = $LASTEXITCODE
Pop-Location
if ($rc -ne 0) { Falla "No se pudo preparar la base de datos." }
Ok "Base de datos lista"

# ---------- 6. Accesos directos ----------
Titulo "Accesos directos"
$sh = New-Object -ComObject WScript.Shell
$bat = Join-Path $Raiz 'despliegue\2_INICIAR_DON_ANTONIO.bat'
$ico = Join-Path $Raiz 'despliegue\don-antonio.ico'
$lnk = $sh.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Don Antonio.lnk'))
$lnk.TargetPath = $bat; $lnk.WorkingDirectory = Split-Path $bat; $lnk.Description = 'Iniciar Don Antonio'; $lnk.IconLocation = "$ico,0"; $lnk.Save()
Ok "Se creo el acceso 'Don Antonio' en el Escritorio"
$r = Read-Host "Desea que Don Antonio se inicie solo cuando se enciende la PC? (S/N)"
if ($r -match '^[sSyY]') {
    $st = $sh.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) 'Don Antonio.lnk'))
    $st.TargetPath = $bat; $st.WorkingDirectory = Split-Path $bat; $st.WindowStyle = 7; $st.IconLocation = "$ico,0"; $st.Save()
    Ok "Inicio automatico activado"
}

Write-Host ""
Write-Host "  INSTALACION TERMINADA" -ForegroundColor Green
Write-Host "  Para usar la aplicacion haga doble clic en 'Don Antonio' en el Escritorio."
Write-Host "  Usuario: admin   Clave: la que acaba de elegir."
