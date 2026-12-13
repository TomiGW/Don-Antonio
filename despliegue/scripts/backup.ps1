# Copia de seguridad de la base de datos. Solo ASCII.
. (Join-Path $PSScriptRoot 'comun.ps1')
if (-not (Test-Path $EnvFile)) { Falla "Don Antonio todavia no esta instalado." }
$cfg = Leer-Env
if ($cfg['DATABASE_URL'] -notmatch '^postgres(?:ql)?://([^:]+):([^@]+)@([^:/]+):(\d+)/(.+)$') { Falla "No se pudo leer DATABASE_URL de backend\.env" }
$u, $p, $h, $port, $db = $Matches[1..5]
$psql = Buscar-Psql
if (-not $psql) { Falla "No se encontro PostgreSQL." }
$pgdump = Join-Path (Split-Path $psql) 'pg_dump.exe'
Asegurar-Postgres

$dir = Join-Path $Raiz 'copias_de_seguridad'
New-Item -ItemType Directory -Force $dir | Out-Null
$archivo = Join-Path $dir ("donantonio_{0}.dump" -f (Get-Date -Format 'yyyy-MM-dd_HHmm'))
$env:PGPASSWORD = $p
& $pgdump -h $h -p $port -U $u -d $db -Fc -f $archivo
$rc = $LASTEXITCODE
Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
if ($rc -ne 0) { Falla "No se pudo crear la copia de seguridad." }

# Conserva solo las ultimas 30 copias.
Get-ChildItem $dir -Filter 'donantonio_*.dump' | Sort-Object LastWriteTime -Descending | Select-Object -Skip 30 | Remove-Item -Force
Ok "Copia creada: $archivo"
Write-Host "  Recomendacion: copie esa carpeta a un pendrive o disco externo de vez en cuando."
