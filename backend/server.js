const path = require('path');
const os = require('os');
const fs = require('fs');
const https = require('https');
const express = require('express');
const cors = require('cors');
const apiRoutes = require('./routes/api');
const { seedRoleAccounts, closePool } = require('./seedUsers');
const { releaseExpiredSessions } = require('./services/sessionMaintenance');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const frontendPath = path.resolve(__dirname, '..', 'frontend');
const tlsKeyPath = process.env.TLS_KEY_PATH;
const tlsCertPath = process.env.TLS_CERT_PATH;

if (Boolean(tlsKeyPath) !== Boolean(tlsCertPath)) {
  throw new Error('Configura TLS_KEY_PATH y TLS_CERT_PATH juntos para habilitar HTTPS.');
}

const tlsOptions = tlsKeyPath && tlsCertPath
  ? {
      key: fs.readFileSync(path.resolve(__dirname, tlsKeyPath)),
      cert: fs.readFileSync(path.resolve(__dirname, tlsCertPath))
    }
  : null;

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use('/api', apiRoutes);
app.get('/', (req, res) => {
  res.sendFile(path.join(frontendPath, 'conductor.html'));
});
app.get('/conductor.html', (req, res) => {
  res.sendFile(path.join(frontendPath, 'conductor.html'));
});
app.get('/administrador.html', (req, res) => {
  res.sendFile(path.join(frontendPath, 'administrador.html'));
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
    await releaseExpiredSessions();
    const expirationSweep = setInterval(() => {
      releaseExpiredSessions().then((result) => {
        if (result.sesionesVencidas || result.cajonesLiberados) {
          console.log(`Mantenimiento: ${result.sesionesVencidas} sesiones vencidas, ${result.cajonesLiberados} cajones liberados.`);
        }
      }).catch((error) => console.error('No se pudieron liberar sesiones vencidas:', error));
    }, 30_000);
    expirationSweep.unref();
    const protocol = tlsOptions ? 'https' : 'http';
    const server = tlsOptions
      ? https.createServer(tlsOptions, app)
      : app;
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`San Pedro Park API escuchando en ${protocol}://localhost:${PORT}`);
      if (localIPv4) {
        console.log(`Acceso desde la red local: ${protocol}://${localIPv4.address}:${PORT}`);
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
