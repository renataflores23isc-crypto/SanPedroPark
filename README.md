# SanPedroPark
Sistema digital de gestión de estacionamiento urbano para San Pedro, Coahuila.

## Backend local

1. Inicia MySQL desde el panel de XAMPP e importa `database/san_pedro_park_(1).sql` en phpMyAdmin.
2. Desde `backend/`, instala dependencias y levanta Express:

   ```powershell
   cd backend
   npm install
   npm start
   ```

   La configuración local de `backend/.env` usa `localhost`, el usuario `root` y la base `san_pedro_park`.
3. Abre `http://localhost:3000/` o prueba `http://localhost:3000/api/health`.

La API también expone `GET /api/cajones`, `POST /api/sesiones`, `POST /api/incidencias` y `GET /api/reportes`.
