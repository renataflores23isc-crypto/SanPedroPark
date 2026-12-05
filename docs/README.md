# San Pedro Park

Prototipo de parquímetro digital y gestión de estacionamiento urbano para San Pedro, Coahuila.

## Vistas

- `index.html`: acceso rápido a la vista del conductor.
- `frontend/conductor.html`: selección de cajón, captura del vehículo, escáner QR, pago demostrativo, ampliación de tiempo e historial.
- `frontend/inspector.html`: estado de cajones e incidencias.
- `frontend/administrador.html`: tarifas, alta de cajones, QR, sesiones, incidencias y reportes.

La demostración del frontend guarda sesiones, pagos, cajones y reportes en `localStorage` del mismo navegador. Abre las vistas desde el mismo origen (por ejemplo, sirviendo la carpeta con un servidor local) para sincronizar cambios entre pestañas. El QR del panel de administración utiliza QRCode.js desde CDN y requiere conexión a internet. Los pagos son simulados y no procesan dinero.

## Backend MySQL opcional

Requiere Node.js, MySQL y los paquetes `express` y `mysql2`. Desde la raíz del proyecto:

```powershell
npm install express mysql2
mysql -u root -p < database\schema.sql
$env:DB_HOST = "localhost"
$env:DB_USER = "root"
$env:DB_PASSWORD = "tu_clave"
$env:DB_NAME = "san_pedro_park"
node backend\server.js
```

El servidor sirve el frontend en `http://localhost:3000` y expone `GET /api/health`, `GET /api/cajones` y `GET /api/sesiones/activas`. El flujo de demostración de las páginas sigue usando almacenamiento local; no captura credenciales reales ni procesa pagos reales.
