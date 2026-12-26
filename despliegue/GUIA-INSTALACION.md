# Don Antonio — Guía de instalación en la PC del cliente

Esta guía deja Don Antonio funcionando **en una sola PC con Windows**. Todo (pantalla, servidor y base de datos) corre en esa PC; no hace falta ningún servicio en la nube.

Se instala **una sola vez**. Después se usa con un ícono en el Escritorio.

---

## 1. Qué necesita la PC (versiones exactas)

| Qué | Versión | Para qué | De dónde |
|---|---|---|---|
| **Windows** | 10 (64 bits, 21H2 o más nuevo) u 11 | Sistema operativo | — |
| **Node.js** | **24 LTS** (mínimo aceptado: 20) | Ejecuta la aplicación | <https://nodejs.org> → botón **LTS** → instalador `.msi` de 64 bits |
| **PostgreSQL** | **17.x** (64 bits) | Base de datos | <https://www.postgresql.org/download/windows/> → *Download the installer* (EDB) |
| **Navegador** | Chrome, Edge o Firefox actualizado | Para usar la aplicación | Ya viene con Windows (Edge) |
| **Driver de la impresora SCH-370B** | El del fabricante | Imprimir etiquetas | Disco/sitio de la impresora |
| **Internet** | Solo durante la instalación | Descarga de componentes | — |

Espacio libre: unos **2 GB**. Memoria: 4 GB o más.

**No hace falta** instalar: Docker, Git, Python, Visual Studio ni nada más.

---

## 2. Instalación paso a paso

### Paso 1 — Instalar Node.js
1. Ejecute el instalador `.msi` descargado y avance con **Next** en todas las pantallas.
2. ⚠️ **No tilde** la casilla *"Automatically install the necessary tools"* (si aparece).
3. Al terminar, reinicie la PC.

### Paso 2 — Instalar PostgreSQL 17
1. Ejecute el instalador y avance con **Next**, con estos cuidados:
   - **Componentes:** dejar tildados *PostgreSQL Server* y **Command Line Tools** (este último es obligatorio). *pgAdmin* y *Stack Builder* pueden destildarse.
   - **Contraseña** del superusuario `postgres`: elija una y **anótela en papel**. El instalador de Don Antonio se la va a pedir.
   - **Puerto:** dejar `5432`.
   - Resto de opciones: por defecto.
2. Si al final propone abrir *Stack Builder*, destilde y presione **Finish**.

### Paso 3 — Instalar la impresora de etiquetas
Conecte la SCH-370B por USB e instale su driver. En *Configuración → Impresoras y escáneres* debe aparecer con el nombre **`SCH-370B`** (si tiene otro nombre, el instalador le deja elegirla).

### Paso 4 — Copiar Don Antonio
Descomprima el archivo `DonAntonio.zip` en **`C:\DonAntonio`** (no en el Escritorio ni dentro de OneDrive).

### Paso 5 — Ejecutar el instalador
1. Abra la carpeta `C:\DonAntonio\despliegue`.
2. Haga **doble clic en `1_INSTALAR.bat`**.
3. Responda lo que pregunta:
   - *Puerto de PostgreSQL:* **Enter** (usa 5432).
   - *Clave del usuario postgres:* la anotada en el Paso 2.
   - *Clave nueva* para entrar a Don Antonio (mínimo 12 caracteres). **Es la clave del dueño; guárdela.**
   - *Impresora:* se detecta sola o se elige de una lista.
   - *¿Iniciar solo al encender la PC?* → **S** recomendado.
4. Espere (5–10 minutos) hasta ver **INSTALACIÓN TERMINADA**.

Listo. Se creó el ícono **Don Antonio** en el Escritorio.

---

## 3. Uso diario

1. Doble clic en el ícono **Don Antonio** del Escritorio. Se abre una ventana negra y, en unos segundos, el navegador en `http://localhost:3000`.
2. Ingrese con usuario **`admin`** y la clave elegida.
3. **No cierre la ventana negra** mientras trabaja (se puede minimizar). Cerrarla apaga el sistema.

Si eligió inicio automático, el sistema arranca solo al prender la PC (minimizado); solo hay que abrir el navegador en `http://localhost:3000` (conviene guardarlo como favorito).

---

## 4. Copias de seguridad (muy recomendado)

Los datos viven solo en esta PC. Para protegerlos:
- Doble clic en **`3_COPIA_DE_SEGURIDAD.bat`** (se guarda en `C:\DonAntonio\copias_de_seguridad`; conserva las últimas 30).
- De vez en cuando, copie esa carpeta a un **pendrive o disco externo**.

**Restaurar** (técnico), desde PowerShell, con el sistema detenido:
```powershell
& "C:\Program Files\PostgreSQL\17\bin\pg_restore.exe" -h localhost -U donantonio -d donantonio --clean --if-exists "C:\DonAntonio\copias_de_seguridad\ARCHIVO.dump"
```
(la clave de `donantonio` está en `backend\.env`, dentro de `DATABASE_URL`).

---

## 5. Actualizar a una versión nueva
1. Haga una copia de seguridad (sección 4).
2. Cierre Don Antonio. Reemplace el contenido de `C:\DonAntonio` por el de la versión nueva, **conservando `backend\.env`** (ahí está la configuración) y las carpetas `copias_de_seguridad` y `logs`.
3. Ejecute otra vez `1_INSTALAR.bat`: detecta que ya está instalado, actualiza los componentes y aplica los cambios de base de datos sin pedir claves. Necesita Internet.
4. Ese mismo paso vuelve a crear los accesos directos con el ícono de Don Antonio. Si la PC ya tenía inicio automático, responda **S** a *¿Iniciar solo al encender la PC?*: con **N** el inicio automático sigue funcionando, pero ese acceso queda sin el ícono.

---

## 6. Opcional: usarlo desde el celular (mismo WiFi)
Por seguridad, por defecto solo se accede desde la propia PC. Para habilitar el celular:
1. En `C:\DonAntonio\backend\.env` cambie `HOST=127.0.0.1` por `HOST=0.0.0.0`.
2. Reinicie Don Antonio. Windows va a preguntar por el firewall: permita **solo Redes privadas**.
3. En el celular abra `http://IP-DE-LA-PC:3000` (la IP se ve con el comando `ipconfig`, "Dirección IPv4"). Conviene fijar esa IP en el router.

---

## 7. Problemas frecuentes

| Síntoma | Qué hacer |
|---|---|
| El instalador dice que falta **Node.js** o **PostgreSQL** | Revise los Pasos 1 y 2; reinicie la PC y vuelva a ejecutar `1_INSTALAR.bat`. |
| *"No se pudo conectar a PostgreSQL"* | La clave de `postgres` está mal (es la del Paso 2) o el puerto no es 5432. |
| El navegador dice que **no se puede acceder** | Falta iniciar Don Antonio: abra el ícono del Escritorio y espere unos segundos. |
| La ventana negra se cierra sola o muestra *"El sistema se detuvo"* | Lea los últimos mensajes que muestra. Si el puerto 3000 está ocupado, cambie `PORT` en `backend\.env`. El detalle completo está en `C:\DonAntonio\logs\servidor.log`. |
| *"Usuario o contraseña incorrectos"* | Usuario es `admin`. Si se olvidó la clave, ver más abajo. |
| No imprime etiquetas | Verifique que la impresora esté encendida y aparezca en Windows con el nombre de `PRINTER_NAME` en `backend\.env` (`SCH-370B`). |

**Olvidó la clave de `admin`** (técnico): en PowerShell, dentro de `C:\DonAntonio\backend`:
```powershell
$env:ADMIN_PASSWORD_PLAIN = "NUEVA-CLAVE-DE-12-O-MAS"; npx tsx src/auth/hash-cli.ts
```
Copie el texto que empieza con `$argon2id…` y péguelo entre comillas simples en `ADMIN_PASSWORD_HASH='…'` dentro de `backend\.env`. Reinicie.

---

## 8. Para quien prepara la entrega (técnico)

Generar el archivo a entregar desde la rama/commit a publicar (no incluye `node_modules`, `.env` ni datos):
```powershell
git archive --format=zip --prefix=DonAntonio/ -o DonAntonio.zip HEAD
```
Checklist antes de ir con el cliente:
- [ ] `DonAntonio.zip` generado del commit correcto.
- [ ] Instaladores descargados en un pendrive: Node.js 24 LTS (`.msi`) y PostgreSQL 17 (`.exe`), por si no hay Internet fluido.
- [ ] Driver de la SCH-370B.
- [ ] Probar el ingreso, una carga de producto y una etiqueta impresa al terminar.
- [ ] Hacer una primera copia de seguridad y mostrarle al cliente cómo se hace.
