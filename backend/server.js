const path = require('path');
const os = require('os');
const express = require('express');
const cors = require('cors');
const apiRoutes = require('./routes/api');
const { seedRoleAccounts, closePool } = require('./seedUsers');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const frontendPath = path.resolve(__dirname, '..', 'frontend');

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use('/api', apiRoutes);
app.get('/', (req, res) => {
  res.sendFile(path.join(frontendPath, 'conductorCorreccion.html'));
});
app.get('/conductor.html', (req, res) => {
  res.sendFile(path.join(frontendPath, 'conductorCorreccion.html'));
});
app.get('/administrador.html', (req, res) => {
  res.sendFile(path.join(frontendPath, 'administradorCorreccion.html'));
});
app.use('/', express.static(frontendPath));
app.use((error, req, res, next) => {
  console.error('Error en la solicitud:', error);
  if (res.headersSent) {
    return next(error);
  }
  res.status(error.status || 500).json({
    error: error.status ? error.message : 'Error interno del servidor.'
  });
});

const localIPv4 = Object.values(os.networkInterfaces())
  .flat()
  .find((networkInterface) =>
    networkInterface &&
    (networkInterface.family === 'IPv4' || networkInterface.family === 4) &&
    !networkInterface.internal
  );

async function startServer() {
  try {
    await seedRoleAccounts();
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`San Pedro Park API escuchando en http://localhost:${PORT}`);
      if (localIPv4) {
        console.log(`Acceso desde la red local: http://${localIPv4.address}:${PORT}`);
      } else {
        console.log('No se encontró una dirección IPv4 de red local.');
      }
    });
  } catch (error) {
    console.error('No se pudo preparar la base de datos para iniciar el servidor:', error);
    try {
      await closePool();
    } catch (closeError) {
      console.error('No se pudo cerrar el pool de MySQL:', closeError);
    }
    process.exitCode = 1;
  }
}

startServer();
