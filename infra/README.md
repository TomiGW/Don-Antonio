# Infra — Don Antonio en Oracle Cloud (free tier, costo objetivo US$0)

Terraform para servir `http://www.donantonio.com.ar` con base de datos propia, backups y alertas de gasto.
Diseño y justificación: [docs/arquitectura.md](docs/arquitectura.md).

```
GitHub Actions ──put──▶ bucket releases ◀──pull 1 min── VM web A1 (nginx + backend)  ◀── :80 Internet
                                                           │ :5432 (NSG web→db)    └─ volumen de archivos
                                                           ▼
                                      [subred privada] VM db A1 (PostgreSQL 16 + volumen de datos)
                                                           │ dump cifrado (GPG) diario
                                                           ▼
                                  bucket db-backups ─┐   bucket transit (archivos cifrados)
                                                     └────────▶ PC del local (pull, verifica, purga) 
```

## Seguridad de red

| Recurso | Ingress | Egress |
|---|---|---|
| VM web (NSG `web`) | `tcp/80` desde Internet; `tcp/22` solo desde la subred (Bastion) | `tcp/443` solo a servicios de Oracle; `tcp/5432` solo al NSG `db` |
| VM db (NSG `db`) | `tcp/5432` **solo desde el NSG `web`**; `tcp/22` solo desde la subred del Bastion | `tcp/443` solo a servicios de Oracle |

- La VM db no tiene IP pública ni ruta a Internet (sin IGW ni NAT; solo Service Gateway).
- Ninguna VM inicia conexiones a Internet. Por eso los backups hacia afuera se hacen por *pull* desde la PC.
- Security list por defecto vaciada; firewalld en cada host; IMDSv2; PostgreSQL con `scram-sha-256` y TLS.

## Puesta en marcha

0. **Cuenta:** pasar a Pay-As-You-Go (Billing → Upgrade). Sigue en $0 dentro del free tier; evita que Oracle reclame instancias ociosas.
1. Configurar `~/.oci/config` (API key de tu usuario).
2. **Clave GPG de backups** (una vez, en tu PC; la privada NO va al servidor):
   ```powershell
   gpg --quick-generate-key "Don Antonio Backups" ed25519 cert,sign never
   gpg --list-keys "Don Antonio Backups"        # copiar el fingerprint
   gpg --quick-add-key <FINGERPRINT> cv25519 encr never
   gpg --armor --export <FINGERPRINT>           # pegar en backup_gpg_public_key
   gpg --armor --export-secret-keys <FINGERPRINT> > clave-privada.asc   # guardar OFFLINE (papel/USB), no en la nube
   ```
   Sin la clave privada **no se puede restaurar ningún backup**: guardala en al menos dos lugares físicos.
3. **State remoto (una vez):** `cd infra/bootstrap && terraform init && terraform apply -var region=... -var compartment_ocid=...`. Copiar su salida `backend_config` a `infra/terraform/backend.hcl`.
4. `cd infra/terraform && cp terraform.tfvars.example terraform.tfvars` y completar (incluye `alert_email` y la clave pública GPG).
5. `terraform init -backend-config=backend.hcl && terraform plan && terraform apply`
   - Si falla con `Out of host capacity`: reintentar, o `availability_domain_index = 1`.
   - Si Oracle rechaza las quotas: `enable_quotas = false` y revisar la sintaxis en la consola.
6. **Confirmar el email** de suscripción a alertas que envía Oracle (sin esto no llegan alarmas).
7. **DNS (una vez):** cargar los NS del output `dns_nameservers` en NIC Argentina.
8. **CI:** crear una API key para `ci_user_ocid` y cargar en GitHub (Environment `production`): `OCI_USER_OCID`, `OCI_TENANCY_OCID`, `OCI_FINGERPRINT`, `OCI_PRIVATE_KEY`, `OCI_REGION`, `OCI_NAMESPACE`, `OCI_BUCKET` (outputs `os_namespace` y `releases_bucket`).
9. **PC del local:** crear una API key para `pc_backup_user_ocid`, instalar OCI CLI con un perfil `DONANTONIO-PC` y programar `infra/scripts/offsite-backup.ps1` (ver abajo).

Presupuesto de disco (free tier = 200 GB): 47 + 47 (arranque) + 30 (datos db) + 70 (archivos) = 194 GB.

## Backups

| Qué | Cómo | Dónde queda | Retención |
|---|---|---|---|
| Base de datos | `pg_dump` diario 03:15 ART, cifrado con GPG | bucket `db-backups` + PC | 14 diarios, 8 semanales, 12 mensuales (lifecycle) |
| Volúmenes | snapshots semanales | Oracle | 3 (db) + 2 (archivos) |
| Archivos nuevos | `tar` cifrado nocturno | bucket `transit` → PC (se purga tras verificar) | hasta que la PC drene |

Si el cupo de Object Storage supera el 70 %, el envío de archivos **se pausa** (no se borra nada) y salta una alarma.

### Copia en la PC (Programador de tareas, diaria)

```powershell
powershell -ExecutionPolicy Bypass -File infra\scripts\offsite-backup.ps1 -Namespace <os_namespace> -Destination D:\DonAntonio\resguardo
```
Termina con código `2` si algo falló o si el último dump tiene más de 26 h. Conviene una segunda copia de esa carpeta en un disco externo.

### Drill de restauración (mensual)

```powershell
infra\scripts\restore-local.ps1 -Drill
```
Restaura el último dump en un Postgres de Docker y cuenta filas. Un backup que nunca se restauró no cuenta como backup.

## Contingencia

- **Web caída, DB viva:** `infra\scripts\run-local.ps1 -BastionId <bastion_db_id> -DbPrivateIp <db_private_ip> -BackendImage ghcr.io/<owner>/don-antonio-backend:latest`. Abre un túnel por el Bastion y levanta la app en `http://localhost:8080`.
- **DB caída:** `infra\scripts\restore-local.ps1 -BackendImage ...` levanta la app en modo contingencia con el último backup (lo que se cargue ahí se reconcilia a mano después).
- Requisitos: Docker Desktop, OCI CLI, OpenSSH, `frontend/dist` compilado y `docker login ghcr.io` (PAT `read:packages`). Tu IP pública debe estar en `bastion_allowed_cidrs`.
- El backend todavía no existe: `docker-compose.local.yml` ya está listo y el workflow `deploy-backend.yml` espera `backend/Dockerfile`.

## Alertas (email)

Gasto real al 50/90/100 % de US$1 y previsto al 100 %. Alarmas: disco >70 %, Object Storage >60 % del cupo, backup de más de 26 h, VM db sin reportar métricas. Quotas de free tier (A1 ≤ 2 OCPU/12 GB, 200 GB de bloque) actúan de freno duro.

## Administración (Bastion)

Hay un Bastion por subred (`bastion_id` para la web y `bastion_db_id` para la base). Sesión máx. 3 h, usuario `opc`. Tu IP debe estar en `bastion_allowed_cidrs`.

## Verificación

```powershell
curl.exe -I -H "Host: www.donantonio.com.ar" http://<public_ip>   # 200
nmap -Pn -p- <public_ip>                                         # solo 80 abierto
```
Desde la VM web: `psql "host=<db_private_ip> dbname=don_antonio user=don_antonio_app sslmode=require"` (password: `terraform output -raw db_password`).

## Notas y límites

- **Sin TLS hacia el público:** el tráfico va en HTTP. Como habrá login, el siguiente paso debería ser HTTPS.
- **Password de la DB** queda en el state remoto (privado y versionado) y en el user_data de la VM. Rotar: `terraform taint module.database.random_password.app`.
- **Cambios en `cloud-init` recrean las VMs.** Los volúmenes de datos/archivos tienen `prevent_destroy` y se reattachan; cuidado con `terraform destroy`.
- Cupos del free tier (A1 2 OCPU/12 GB, backups de volumen, IP reservada, 20 GB y requests de Object Storage) **cambiaron en 2026 y las fuentes se contradicen: verificar en la consola**.
- Los scripts de cloud-init y PowerShell se validaron sintácticamente, **no** contra una cuenta real. Revisar el `plan` y probar el primer backup + drill antes de confiar en el sistema.
- La CSP de nginx permite Google Fonts; ajustarla si el frontend usa otros orígenes.
