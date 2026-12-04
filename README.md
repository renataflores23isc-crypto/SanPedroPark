# SanPedroPark
Sistema digital de gestión de estacionamiento urbano para San Pedro, Coahuila.

## Backend local

1. Inicia MySQL desde el panel de XAMPP e importa `database/san_pedro_park.sql` en phpMyAdmin.
2. Desde `backend/`, instala dependencias y levanta Express:

   ```powershell
   cd backend
   npm install
   npm start
   ```

   La configuración local de `backend/.env` usa `localhost`, el usuario `root` y la base `san_pedro_park`.
3. Abre `http://localhost:3000/` o prueba `http://localhost:3000/api/health`.

La API también expone `GET /api/cajones`, `POST /api/sesiones`, `POST /api/incidencias` y `GET /api/reportes`.

El acceso se realiza con `POST /api/auth/login` (`correo`, `contrasena`) y el registro opcional de conductores con `POST /api/auth/registro` (`nombre`, `correo`, `contrasena`, `placa` opcional). La contraseña se almacena como hash scrypt; la placa se guarda en `vehiculo`, ya que `usuario` solo contiene correo. El registro público crea únicamente cuentas con rol `conductor`; las cuentas de Inspector y Administrador deben existir previamente en `usuario`. El login entrega una cookie firmada `HttpOnly` de ocho horas para proteger los endpoints por rol; en desarrollo, las cookies se invalidan al reiniciar el servidor.

El SQL incluye estas cuentas de demostración y `backend/server.js` también las crea al iniciar si faltan en MySQL:

| Rol | Correo | Contraseña |
| --- | --- | --- |
| Inspector | `inspector@sanpedropark.mx` | `Inspector123!` |
| Administrador | `admin@sanpedropark.mx` | `Admin123!` |

Son credenciales locales de prueba; cámbialas antes de desplegar el sistema.
