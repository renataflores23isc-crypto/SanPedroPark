# San Pedro Park

Sistema web para administrar cajones de estacionamiento, sesiones y pagos demostrativos en San Pedro, Coahuila. El backend usa Node.js, Express y MySQL; las vistas son HTML, CSS y JavaScript.

## Requisitos

- Node.js y npm.
- XAMPP con MySQL y phpMyAdmin, o una instancia MySQL compatible.

## Instalación local

1. Inicia MySQL en XAMPP. En phpMyAdmin importa `database/san_pedro_park.sql` para crear el esquema y los datos iniciales. En bases existentes, ejecuta una sola vez `database/finalizar_sesion_migration.sql` si aún no incluyen finalización manual y `database/pagos_pendientes_migration.sql` para habilitar efectivo y pagos de extensión pendientes.

2. Desde `backend/`, instala dependencias y levanta Express:

   ```powershell
   cd backend
   npm install
   npm start
   ```

   La configuración local de `backend/.env` usa `localhost`, el usuario `root` y la base `san_pedro_park`.

3. Abre `http://localhost:3000/` o prueba `http://localhost:3000/api/health`.

Si el puerto 3000 está ocupado, configura otro en `backend/.env` (por ejemplo `PORT=3001`) y usa ese puerto en la dirección.

La API también expone `GET /api/cajones`, `POST /api/sesiones`, `POST /api/incidencias` y `GET /api/reportes`.

El acceso se realiza con `POST /api/auth/login` (`correo`, `contrasena`) y el registro opcional de conductores con `POST /api/auth/registro` (`nombre`, `correo`, `contrasena`, `placa` opcional). La contraseña se almacena como hash scrypt; la placa se guarda en `vehiculo`, ya que `usuario` solo contiene correo. El registro público crea únicamente cuentas con rol `conductor`; las cuentas de Inspector y Administrador deben existir previamente en `usuario`. El login entrega una cookie firmada `HttpOnly` de ocho horas para proteger los endpoints por rol; en desarrollo, las cookies se invalidan al reiniciar el servidor.

El SQL incluye estas cuentas de demostración y `backend/server.js` también las crea al iniciar si faltan en MySQL:

| Rol           | Correo                      | Contraseña      |
| ------------- | --------------------------- | --------------- |
| Inspector     | `inspector@sanpedropark.mx` | `Inspector123!` |
| Administrador | `admin@sanpedropark.mx`     | `Admin123!`     |

Son credenciales locales de prueba; cámbialas antes de desplegar el sistema.

## Vistas

-conductor.html: registro de conductor, selección de cajón, escáner QR, pago demostrativo, extensión e historial.
-inspector.html: ocupación de cajones e incidencias.
-administrador.html: administración de cajones, QR, sesiones, incidencias y reportes.

## Estructura del proyecto

```text
backend/       API Express, configuración MySQL, autenticación y mantenimiento
database/      Esquema y datos iniciales de MySQL
docs/          Documentación adicional
frontend/      Vistas HTML, estilos y scripts del cliente
index.html     Redirección para abrir la vista de conductor
```

Los pagos son simulados y no procesan transacciones reales.
