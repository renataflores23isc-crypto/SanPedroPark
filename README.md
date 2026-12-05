# San Pedro Park

Sistema web para administrar cajones de estacionamiento, sesiones y pagos demostrativos en San Pedro, Coahuila. El backend usa Node.js, Express y MySQL; las vistas son HTML, CSS y JavaScript.

## Requisitos

- Node.js y npm.
- XAMPP con MySQL y phpMyAdmin, o una instancia MySQL compatible.

## Instalación local

1. Inicia MySQL en XAMPP. En phpMyAdmin importa `database/san_pedro_park.sql` para crear el esquema y los datos iniciales.
2. Crea la configuración local del backend y revisa el puerto de MySQL:

   ```powershell
   cd backend
   Copy-Item .env.example .env
   ```

   Edita `backend/.env` si tu configuración no usa `localhost`, el puerto `3307`, el usuario `root` o la base `san_pedro_park`. No subas `.env` al repositorio.
3. Instala dependencias e inicia el servidor:

   ```powershell
   npm install
   npm start
   ```

4. Abre `http://localhost:3000/`. Para comprobar API y base de datos, visita `http://localhost:3000/api/health`; debe responder con estado `ok`.

Si el puerto 3000 está ocupado, configura otro en `backend/.env` (por ejemplo `PORT=3001`) y usa ese puerto en la dirección.

## HTTPS local para usar la cámara del teléfono

Para escanear QR desde otro dispositivo de la red, crea un certificado de desarrollo para la IPv4 de esta computadora. En PowerShell, desde la raíz del repositorio, reemplaza la IP de ejemplo por la IPv4 indicada por `ipconfig`:

```powershell
.\backend\generate-local-cert.ps1 -IpAddress 192.168.0.12
```

El certificado y las claves se guardan fuera del repositorio en `Documents\Codex\SanPedroPark-certs`. Inicia el backend con HTTPS desde la carpeta `backend`:

```powershell
$certDir = Join-Path $env:USERPROFILE 'Documents\Codex\SanPedroPark-certs'
$env:TLS_CERT_PATH = Join-Path $certDir 'local-cert.pem'
$env:TLS_KEY_PATH = Join-Path $certDir 'local-key.pem'
npm start
```

En el celular abre `https://IP_DE_LA_COMPUTADORA:3000`. El teléfono y la computadora deben estar en la misma red Wi-Fi. Instala en el teléfono únicamente `rootCA.pem` de la carpeta del certificado y habilita la confianza SSL/TLS en los ajustes del dispositivo. Nunca compartas `rootCA-key.pem` ni `local-key.pem`. El servidor permanece en HTTP si no defines las variables TLS.

## Vistas

- `/` y `/conductor.html`: registro de conductor, selección de cajón, escáner QR, pago demostrativo, extensión e historial.
- `/inspector.html`: ocupación de cajones e incidencias.
- `/administrador.html`: administración de cajones, QR, sesiones, incidencias y reportes.

## Cuentas de prueba

El servidor crea estas cuentas si todavía no existen en la base de datos:

| Rol | Correo | Contraseña |
| --- | --- | --- |
| Inspector | `inspector@sanpedropark.mx` | `Inspector123!` |
| Administrador | `admin@sanpedropark.mx` | `Admin123!` |

Los conductores pueden registrarse desde el formulario de acceso. Las cuentas de prueba son solo para desarrollo; cámbialas antes de cualquier despliegue.

## Estructura del proyecto

```text
backend/       API Express, configuración MySQL, autenticación y mantenimiento
database/      Esquema y datos iniciales de MySQL
docs/          Documentación adicional
frontend/      Vistas HTML, estilos y scripts del cliente
index.html     Redirección para abrir la vista de conductor
```

Los pagos son simulados y no procesan transacciones reales.
