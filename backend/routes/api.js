const express = require('express');
const crypto = require('crypto');
const pool = require('../config/db');
const { hashPassword, verifyPassword } = require('../config/passwords');
const { releaseExpiredSessions } = require('../services/sessionMaintenance');

const router = express.Router();
const authCookieName = 'san_pedro_park_auth';
const authLifetimeSeconds = 8 * 60 * 60;
const authSigningKey = crypto.randomBytes(32);
const mexicanPlatePattern = /^(?:[A-Z]{3}-?\d{3}-?[A-Z]|[A-Z]{2}-?\d{4}-?[A-Z]|[A-Z]-?\d{3}-?[A-Z]{2})$/;
const plateFormatError = 'Formato de placa inválido. Usa un formato mexicano válido como ABC-123-A o AB-1234-A.';
const emailAlreadyRegisteredMessage = 'Este correo electrónico ya está registrado. Usa uno diferente.';
const personNamePattern = /^[A-Za-zÁÉÍÓÚáéíóúÑñÜü\s]+$/;
const vehicleDescriptionPattern = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+(?:[ -][A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+)*$/;
const vehicleTypes = ['Carro', 'Camioneta', 'Moto'];
const parkingDurationsMinutes = [60, 120, 180, 240, 300, 360, 480, 720, 1440];

const asyncHandler = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

const isPositiveInteger = (value) => Number.isInteger(Number(value)) && Number(value) > 0;

const paymentMethods = {
  tarjeta_simulada: 'tarjeta_simulada',
  'tarjeta simulada': 'tarjeta_simulada',
  transferencia_simulada: 'transferencia_simulada',
  'billetera digital simulada': 'transferencia_simulada',
  saldo_simulado: 'saldo_simulado',
  'efectivo simulado': 'efectivo_simulado',
  efectivo: 'efectivo_simulado',
  efectivo_simulado: 'efectivo_simulado'
};

const incidentTypes = {
  ocupacion_sin_pago: 'ocupacion_sin_pago',
  'estacionamiento sin pago': 'ocupacion_sin_pago',
  tiempo_vencido: 'tiempo_vencido',
  'tiempo vencido': 'tiempo_vencido',
  otro: 'otro',
  obstruccion: 'otro',
  obstrucción: 'otro'
};

const incidentDetailsSql = `
  SELECT i.id_incidencia, i.id_cajon, i.id_inspector, reporter.nombre AS reportado_por,
         reporter.nombre AS inspector, i.id_inspector_asignado,
         assigned.nombre AS inspector_asignado, assigned.estado AS inspector_asignado_estado,
         c.identificador AS cajon, v.placas, i.tipo, i.descripcion, i.fecha_hora, i.estado,
         i.resolucion_notas, i.fecha_resolucion
  FROM incidencia i
  INNER JOIN cajon c ON c.id_cajon = i.id_cajon
  LEFT JOIN usuario reporter ON reporter.id_usuario = i.id_inspector
  LEFT JOIN usuario assigned ON assigned.id_usuario = i.id_inspector_asignado
  LEFT JOIN sesion s
    ON s.id_sesion = (
      SELECT s2.id_sesion
      FROM sesion s2
      WHERE s2.id_cajon = i.id_cajon
        AND s2.fecha_hora_inicio <= i.fecha_hora
        AND s2.fecha_hora_vencimiento >= i.fecha_hora
      ORDER BY s2.fecha_hora_inicio DESC, s2.id_sesion DESC
      LIMIT 1
    )
  LEFT JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo`;

function httpError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function hashGuestSessionFinalizationToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function isValidGuestSessionFinalizationToken(storedHash, token) {
  if (
    typeof storedHash !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(storedHash) ||
    typeof token !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(token)
  ) {
    return false;
  }
  const expected = Buffer.from(storedHash, 'hex');
  const supplied = Buffer.from(hashGuestSessionFinalizationToken(token), 'hex');
  return crypto.timingSafeEqual(expected, supplied);
}

function encodeBase64Url(value) {
  return Buffer.from(value)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(base64 + '='.repeat((4 - base64.length % 4) % 4), 'base64').toString('utf8');
}

function setAuthCookie(req, res, userId, role) {
  const payload = encodeBase64Url(JSON.stringify({
    id: Number(userId),
    rol: role,
    exp: Date.now() + authLifetimeSeconds * 1000
  }));
  const signature = crypto.createHmac('sha256', authSigningKey).update(payload).digest('hex');
  const secure = req.secure ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${authCookieName}=${payload}.${signature}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${authLifetimeSeconds}${secure}`
  );
}

function clearAuthCookie(req, res) {
  const secure = req.secure ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${authCookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`
  );
}

function getAuthenticatedUser(req) {
  const cookie = String(req.headers.cookie || '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${authCookieName}=`));
  if (!cookie) {
    return null;
  }

  const token = cookie.slice(authCookieName.length + 1);
  const separator = token.lastIndexOf('.');
  if (separator < 1) {
    return null;
  }
  const payload = token.slice(0, separator);
  const signatureHex = token.slice(separator + 1);
  if (!/^[a-f0-9]{64}$/i.test(signatureHex)) {
    return null;
  }

  const expectedSignature = crypto.createHmac('sha256', authSigningKey).update(payload).digest();
  const suppliedSignature = Buffer.from(signatureHex, 'hex');
  if (!crypto.timingSafeEqual(expectedSignature, suppliedSignature)) {
    return null;
  }

  try {
    const user = JSON.parse(decodeBase64Url(payload));
    const role = String(user.rol || '').toLowerCase();
    if (
      !Number.isInteger(Number(user.id)) ||
      Number(user.id) < 1 ||
      !['conductor', 'inspector', 'administrador'].includes(role) ||
      !Number.isFinite(Number(user.exp)) ||
      Number(user.exp) <= Date.now()
    ) {
      return null;
    }
    return { id: Number(user.id), rol: role };
  } catch (error) {
    return null;
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    const user = getAuthenticatedUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Inicia sesión para acceder a este recurso.' });
    }
    if (!roles.includes(user.rol)) {
      return res.status(403).json({ error: 'Tu cuenta no tiene permiso para este recurso.' });
    }
    req.authUser = user;
    next();
  };
}

function requireAdminForInactiveStalls(req, res, next) {
  if (req.query.incluir_inactivos !== 'true') {
    return next();
  }
  return requireRole('administrador')(req, res, next);
}

router.post('/auth/registro', asyncHandler(async (req, res) => {
  const body = req.body || {};
  const name = typeof body.nombre === 'string' ? body.nombre.trim() : '';
  const email = typeof body.correo === 'string' ? body.correo.trim().toLowerCase() : '';
  const password = typeof body.contrasena === 'string' ? body.contrasena : '';
  const rawPlate = body.placa;
  const plate = typeof rawPlate === 'string' ? rawPlate.trim().toUpperCase() : '';

  if (!personNamePattern.test(name) || name.length > 100) {
    return res.status(400).json({
      error: 'El nombre solo debe contener letras y espacios.'
    });
  }
  if (
    !email ||
    email.length > 120 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    (rawPlate !== undefined && rawPlate !== null && typeof rawPlate !== 'string')
  ) {
    return res.status(400).json({
      error: 'Nombre y correo válido son obligatorios; la placa es opcional.'
    });
  }
  if (password.length < 8 || password.length > 128) {
    return res.status(400).json({
      error: 'La contraseña debe tener mínimo 8 caracteres.'
    });
  }
  if (plate !== '' && !mexicanPlatePattern.test(plate)) {
    return res.status(400).json({
      error: plateFormatError
    });
  }

  const passwordHash = await hashPassword(password);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existingUsers] = await connection.execute(
      'SELECT id_usuario FROM usuario WHERE LOWER(TRIM(correo)) = ? LIMIT 1 FOR UPDATE',
      [email]
    );
    if (existingUsers.length > 0) {
      throw httpError(emailAlreadyRegisteredMessage, 409);
    }

    if (plate) {
      const [existingVehicles] = await connection.execute(
        'SELECT id_vehiculo FROM vehiculo WHERE placas = ? LIMIT 1 FOR UPDATE',
        [plate]
      );
      if (existingVehicles.length > 0) {
        throw httpError('La placa ya está registrada.', 409);
      }
    }

    const [userResult] = await connection.execute(
      `INSERT INTO usuario (nombre, correo, contrasena_hash, rol, estado)
       VALUES (?, ?, ?, 'conductor', 'activo')`,
      [name, email, passwordHash]
    );
    if (plate) {
      await connection.execute(
        'INSERT INTO vehiculo (id_usuario, placas) VALUES (?, ?)',
        [userResult.insertId, plate]
      );
    }
    await connection.commit();
    setAuthCookie(req, res, userResult.insertId, 'conductor');
    res.status(201).json({
      id: userResult.insertId,
      nombre: name,
      correo: email,
      rol: 'conductor',
      placa: plate || null
    });
  } catch (error) {
    console.error(error);
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error('Error al revertir el registro de usuario:', rollbackError);
    }
    if (error.code === 'ER_DUP_ENTRY') {
      error.status = 409;
      const [duplicateUsers] = await connection.execute(
        'SELECT id_usuario FROM usuario WHERE LOWER(TRIM(correo)) = ? LIMIT 1',
        [email]
      );
      error.message = duplicateUsers.length > 0
        ? emailAlreadyRegisteredMessage
        : 'La placa ya está registrada.';
    }
    throw error;
  } finally {
    connection.release();
  }
}));

router.post('/auth/login', asyncHandler(async (req, res) => {
  const body = req.body || {};
  const rawIdentifier = typeof body.correo === 'string' && body.correo.trim()
    ? body.correo
    : typeof body.usuario === 'string'
      ? body.usuario
      : '';
  const identifier = rawIdentifier.trim().toLowerCase();
  const password = typeof body.contrasena === 'string' ? body.contrasena : '';

  if (!identifier || !password) {
    return res.status(400).json({ error: 'Ingresa tu correo y contraseña.' });
  }

  const [users] = await pool.execute(
    `SELECT u.id_usuario, u.nombre, u.correo, u.contrasena_hash, u.rol, u.estado,
            (SELECT v.placas
             FROM vehiculo v
             WHERE v.id_usuario = u.id_usuario
             ORDER BY v.fecha_registro DESC, v.id_vehiculo DESC
             LIMIT 1) AS placa
     FROM usuario u
     WHERE u.correo = ?
     LIMIT 1`,
    [identifier]
  );
  const user = users[0];
  if (!user || user.estado !== 'activo' || !(await verifyPassword(password, user.contrasena_hash))) {
    return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
  }

  setAuthCookie(req, res, user.id_usuario, user.rol);
  res.json({
    id: user.id_usuario,
    nombre: user.nombre,
    correo: user.correo,
    rol: user.rol,
    placa: user.placa || null
  });
}));

router.post('/auth/logout', (req, res) => {
  clearAuthCookie(req, res);
  res.json({ ok: true });
});

router.get('/health', asyncHandler(async (req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok', database: 'connected' });
}));

router.get('/cajones', requireAdminForInactiveStalls, asyncHandler(async (req, res) => {
  await releaseExpiredSessions();
  const whereInactive = req.query.incluir_inactivos === 'true'
    ? ''
    : "WHERE c.estado_registro = 'activo'";
  const [cajones] = await pool.execute(
    `SELECT c.id_cajon, c.id_zona, c.identificador, c.codigo_qr,
            c.estado_actual, c.estado_registro, z.nombre AS zona, z.tarifa_por_hora,
            s.id_sesion, v.placas, s.fecha_hora_vencimiento
     FROM cajon c
     INNER JOIN zona z ON z.id_zona = c.id_zona
     LEFT JOIN sesion s
       ON s.id_sesion = (
         SELECT s2.id_sesion
         FROM sesion s2
         WHERE s2.id_cajon = c.id_cajon AND s2.estado IN ('activa', 'pendiente_pago')
           AND s2.fecha_hora_vencimiento > NOW()
         ORDER BY s2.fecha_hora_inicio DESC, s2.id_sesion DESC
         LIMIT 1
       )
     LEFT JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
     ${whereInactive}
     ORDER BY c.identificador`
  );
  res.json(cajones);
}));


router.get('/vehiculos/usuario/:id', requireRole('conductor'), asyncHandler(async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'El id de usuario debe ser un entero positivo.' });
  }
  if (Number(req.params.id) !== req.authUser.id) {
    return res.status(403).json({ error: 'Solo puedes consultar tus propios vehículos.' });
  }

  const [vehicles] = await pool.execute(
    `SELECT id_vehiculo, placas, marca, modelo, tipo_vehiculo, fecha_registro
     FROM vehiculo
     WHERE id_usuario = ?
     ORDER BY fecha_registro DESC, id_vehiculo DESC`,
    [req.authUser.id]
  );
  res.json(vehicles);
}));

router.get('/sesiones/usuario/:id', requireRole('conductor'), asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'El id de usuario debe ser un entero positivo.' });
  }
  if (Number(req.params.id) !== req.authUser.id) {
    return res.status(403).json({ error: 'Solo puedes consultar tus propios estacionamientos.' });
  }

  await releaseExpiredSessions();
  const [rows] = await pool.execute(
    `SELECT s.id_sesion, s.duracion_minutos, s.fecha_hora_inicio,
            s.fecha_hora_salida, s.fecha_hora_vencimiento, s.estado,
            (s.estado = 'activa' AND s.fecha_hora_vencimiento > NOW()) AS puede_extender,
            c.identificador AS cajon, v.placas, v.marca, v.modelo, v.tipo_vehiculo,
            p.id_pago, p.monto, p.metodo_pago, p.estado_transaccion,
            p.fecha_hora_pago, p.referencia, p.duracion_extension_minutos
     FROM sesion s
     INNER JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
     INNER JOIN cajon c ON c.id_cajon = s.id_cajon
     LEFT JOIN pago p ON p.id_sesion = s.id_sesion
     WHERE v.id_usuario = ?
     ORDER BY s.fecha_hora_inicio DESC, s.id_sesion DESC,
              p.fecha_hora_pago DESC, p.id_pago DESC`,
    [req.authUser.id]
  );

  const sessions = new Map();
  rows.forEach((row) => {
    let session = sessions.get(row.id_sesion);
    if (!session) {
      session = {
        id_sesion: row.id_sesion,
        cajon: row.cajon,
        placas: row.placas,
        marca: row.marca,
        modelo: row.modelo,
        tipo_vehiculo: row.tipo_vehiculo,
        duracion_minutos: row.duracion_minutos,
        fecha_hora_inicio: row.fecha_hora_inicio,
        fecha_hora_salida: row.fecha_hora_salida,
        fecha_hora_vencimiento: row.fecha_hora_vencimiento,
        estado: row.estado,
        puede_extender: Boolean(row.puede_extender),
        monto_total: 0,
        pagos: []
      };
      sessions.set(row.id_sesion, session);
    }
    if (row.id_pago !== null) {
      const amount = Number(row.monto);
      if (row.estado_transaccion === 'aprobado') {
        session.monto_total += amount;
      }
      session.pagos.push({
        id_pago: row.id_pago,
        monto: amount,
        metodo_pago: row.metodo_pago,
        estado_transaccion: row.estado_transaccion,
        fecha_hora_pago: row.fecha_hora_pago,
        referencia: row.referencia,
        duracion_extension_minutos: row.duracion_extension_minutos
      });
    }
  });
  res.json(Array.from(sessions.values()));
}));

router.get('/sesiones/:id', asyncHandler(async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'El id de sesión debe ser un entero positivo.' });
  }
  res.set('Cache-Control', 'no-store');
  await releaseExpiredSessions();
  const [rows] = await pool.execute(
    `SELECT s.id_sesion, s.duracion_minutos, s.fecha_hora_inicio,
            s.fecha_hora_salida, s.fecha_hora_vencimiento, s.estado,
            s.finalizacion_token_hash, c.identificador, v.id_usuario, v.placas, v.marca, v.modelo,
            v.tipo_vehiculo, p.id_pago, p.monto, p.metodo_pago,
            p.estado_transaccion, p.referencia,
            s.fecha_hora_vencimiento AS fecha_hora_expiracion
     FROM sesion s
     INNER JOIN cajon c ON c.id_cajon = s.id_cajon
     INNER JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
     LEFT JOIN pago p ON p.id_sesion = s.id_sesion
       AND p.duracion_extension_minutos IS NULL
     WHERE s.id_sesion = ?
     ORDER BY p.id_pago DESC
     LIMIT 1`,
    [Number(req.params.id)]
  );
  const session = rows[0];
  if (!session) {
    throw httpError('No se encontró la sesión solicitada.', 404);
  }
  const authenticatedUser = getAuthenticatedUser(req);
  const suppliedGuestToken = req.get('X-Guest-Finalization-Token');
  const isOwner = authenticatedUser &&
    authenticatedUser.rol === 'conductor' &&
    Number(session.id_usuario) === authenticatedUser.id;
  const isGuestOwner = session.id_usuario === null &&
    isValidGuestSessionFinalizationToken(
      session.finalizacion_token_hash,
      suppliedGuestToken
    );
  if (!isOwner && !isGuestOwner) {
    throw httpError('Solo puedes consultar tu propia sesión.', 403);
  }
  const response = Object.assign({}, session);
  delete response.id_usuario;
  delete response.finalizacion_token_hash;
  if (response.id_pago !== null) {
    response.monto = Number(response.monto);
  }
  res.json(response);
}));

router.post('/cajones', requireRole('administrador'), asyncHandler(async (req, res) => {
  const { id_zona: zoneId, identificador, codigo_qr: qrCode } = req.body || {};
  const normalizedIdentifier = typeof identificador === 'string' ? identificador.trim() : '';
  const normalizedQrCode = typeof qrCode === 'string' ? qrCode.trim() : '';

  if (
    !isPositiveInteger(zoneId) ||
    !normalizedIdentifier ||
    normalizedIdentifier.length > 20 ||
    !normalizedQrCode ||
    normalizedQrCode.length > 255
  ) {
    return res.status(400).json({
      error: 'Se requieren id_zona, identificador y codigo_qr válidos.'
    });
  }

  const [zones] = await pool.execute('SELECT id_zona FROM zona WHERE id_zona = ?', [Number(zoneId)]);
  if (zones.length === 0) {
    return res.status(404).json({ error: 'La zona indicada no existe.' });
  }

  const [duplicates] = await pool.execute(
    'SELECT id_cajon FROM cajon WHERE identificador = ? OR codigo_qr = ? LIMIT 1',
    [normalizedIdentifier, normalizedQrCode]
  );
  if (duplicates.length > 0) {
    return res.status(409).json({ error: 'El identificador del cajón o el código QR ya está registrado.' });
  }

  try {
    const [result] = await pool.execute(
      `INSERT INTO cajon
         (id_zona, identificador, codigo_qr, estado_actual, estado_registro)
       VALUES (?, ?, ?, 'disponible', 'activo')`,
      [Number(zoneId), normalizedIdentifier, normalizedQrCode]
    );
    res.status(201).json({
      id_cajon: result.insertId,
      id_zona: Number(zoneId),
      identificador: normalizedIdentifier,
      codigo_qr: normalizedQrCode,
      estado_actual: 'disponible',
      estado_registro: 'activo'
    });
  } catch (error) {
    console.error(error);
    if (error.code === 'ER_DUP_ENTRY') {
      throw httpError('El identificador del cajón o el código QR ya está registrado.', 409);
    }
    throw error;
  }
}));

router.put('/cajones/:id', requireRole('administrador'), asyncHandler(async (req, res) => {
  const stallId = req.params.id;
  if (!isPositiveInteger(stallId)) {
    return res.status(400).json({ error: 'El id del cajón debe ser un entero positivo.' });
  }

  const body = req.body || {};
  const allowedFields = ['id_zona', 'identificador', 'codigo_qr', 'estado_actual', 'estado_registro'];
  if (Object.keys(body).some((field) => !allowedFields.includes(field))) {
    return res.status(400).json({ error: 'La solicitud contiene campos no permitidos.' });
  }

  const [stalls] = await pool.execute(
    'SELECT id_cajon FROM cajon WHERE id_cajon = ?',
    [Number(stallId)]
  );
  if (stalls.length === 0) {
    return res.status(404).json({ error: 'El cajón no existe.' });
  }

  const changes = {};
  if (Object.prototype.hasOwnProperty.call(body, 'id_zona')) {
    if (!isPositiveInteger(body.id_zona)) {
      return res.status(400).json({ error: 'id_zona debe ser un entero positivo.' });
    }
    const [zones] = await pool.execute(
      'SELECT id_zona FROM zona WHERE id_zona = ?',
      [Number(body.id_zona)]
    );
    if (zones.length === 0) {
      return res.status(404).json({ error: 'La zona indicada no existe.' });
    }
    changes.id_zona = Number(body.id_zona);
  }

  if (Object.prototype.hasOwnProperty.call(body, 'identificador')) {
    if (typeof body.identificador !== 'string' || !body.identificador.trim() || body.identificador.trim().length > 20) {
      return res.status(400).json({ error: 'identificador debe tener entre 1 y 20 caracteres.' });
    }
    changes.identificador = body.identificador.trim();
  }
  if (Object.prototype.hasOwnProperty.call(body, 'codigo_qr')) {
    if (body.codigo_qr !== null &&
        (typeof body.codigo_qr !== 'string' || !body.codigo_qr.trim() || body.codigo_qr.trim().length > 255)) {
      return res.status(400).json({ error: 'codigo_qr debe ser null o una cadena de hasta 255 caracteres.' });
    }
    changes.codigo_qr = body.codigo_qr === null ? null : body.codigo_qr.trim();
  }
  if (Object.prototype.hasOwnProperty.call(body, 'estado_actual')) {
    const validStates = ['disponible', 'activo', 'proximo_a_vencer', 'vencido_sin_pago'];
    if (!validStates.includes(body.estado_actual)) {
      return res.status(400).json({ error: 'estado_actual no es válido.' });
    }
    changes.estado_actual = body.estado_actual;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'estado_registro')) {
    if (!['activo', 'inactivo'].includes(body.estado_registro)) {
      return res.status(400).json({ error: "estado_registro debe ser 'activo' o 'inactivo'." });
    }
    changes.estado_registro = body.estado_registro;
  }

  const fields = Object.keys(changes);
  if (fields.length === 0) {
    return res.status(400).json({ error: 'Indica al menos un campo válido para actualizar.' });
  }

  const duplicateConditions = [];
  const duplicateValues = [];
  if (Object.prototype.hasOwnProperty.call(changes, 'identificador')) {
    duplicateConditions.push('identificador = ?');
    duplicateValues.push(changes.identificador);
  }
  if (changes.codigo_qr) {
    duplicateConditions.push('codigo_qr = ?');
    duplicateValues.push(changes.codigo_qr);
  }
  if (duplicateConditions.length > 0) {
    const [duplicates] = await pool.execute(
      `SELECT id_cajon FROM cajon
       WHERE id_cajon <> ? AND (${duplicateConditions.join(' OR ')})
       LIMIT 1`,
      [Number(stallId), ...duplicateValues]
    );
    if (duplicates.length > 0) {
      return res.status(409).json({ error: 'El identificador o el código QR ya están registrados.' });
    }
  }

  const assignments = fields.map((field) => `${field} = ?`).join(', ');
  try {
    await pool.execute(
      `UPDATE cajon SET ${assignments} WHERE id_cajon = ?`,
      [...fields.map((field) => changes[field]), Number(stallId)]
    );
  } catch (error) {
    console.error(error);
    if (error.code === 'ER_DUP_ENTRY') {
      error.status = 409;
    }
    throw error;
  }

  res.json({ id_cajon: Number(stallId), ...changes });
}));

router.get('/inspector/sesiones', requireRole('inspector'), asyncHandler(async (req, res) => {
  await releaseExpiredSessions();
  const [sesiones] = await pool.execute(
    `SELECT c.id_cajon, c.identificador, c.estado_actual,
            s.id_sesion, v.placas, v.marca, v.modelo, v.tipo_vehiculo,
            s.fecha_hora_inicio, s.fecha_hora_vencimiento,
            TIMESTAMPDIFF(MINUTE, NOW(), s.fecha_hora_vencimiento) AS minutos_restantes,
            CASE
              WHEN s.id_sesion IS NULL THEN 'disponible'
              WHEN s.estado = 'pendiente_pago' THEN 'pendiente_pago'
              WHEN s.fecha_hora_vencimiento <= NOW() THEN 'vencido'
              WHEN TIMESTAMPDIFF(MINUTE, NOW(), s.fecha_hora_vencimiento) <= 10 THEN 'por_vencer'
              ELSE 'activo'
            END AS estado_operativo
     FROM cajon c
     LEFT JOIN sesion s
       ON s.id_sesion = (
         SELECT s2.id_sesion
         FROM sesion s2
         WHERE s2.id_cajon = c.id_cajon
           AND s2.estado IN ('activa', 'pendiente_pago')
           AND s2.fecha_hora_vencimiento > NOW()
         ORDER BY s2.fecha_hora_inicio DESC, s2.id_sesion DESC
         LIMIT 1
       )
     LEFT JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
     WHERE c.estado_registro = 'activo'
     ORDER BY c.identificador`
  );
  res.json(sesiones);
}));

router.post('/sesiones', asyncHandler(async (req, res) => {
  const {
    id_usuario: rawUserId = null,
    id_cajon: rawStallId,
    identificador,
    placas,
    marca,
    modelo,
    tipo_vehiculo: vehicleType,
    horas,
    duracion_minutos: durationMinutes,
    metodo_pago: rawPaymentMethod
  } = req.body || {};

  const normalizedPlates = typeof placas === 'string' ? placas.trim().toUpperCase() : '';
  const plateLookup = normalizedPlates.replace(/[-\s]/g, '');
  const normalizedVehicleType = typeof vehicleType === 'string' ? vehicleType.trim() : '';
  const normalizedMake = typeof marca === 'string' ? marca.trim() : '';
  const normalizedModel = typeof modelo === 'string' ? modelo.trim() : '';
  const normalizedVehicleDescription = [normalizedMake, normalizedModel].filter(Boolean).join(' ').replace(/\s+/g, ' ');
  const guestFinalizationToken = rawUserId === null ? crypto.randomBytes(32).toString('hex') : null;
  const finalizationTokenHash = guestFinalizationToken
    ? hashGuestSessionFinalizationToken(guestFinalizationToken)
    : null;
  const stallLookup = rawStallId || identificador;
  const hasDuration = durationMinutes !== undefined || horas !== undefined;
  const minutes = durationMinutes !== undefined
    ? Number(durationMinutes)
    : Number(horas) * 60;

  if (!normalizedPlates || !stallLookup || !normalizedVehicleType || !hasDuration) {
    return res.status(400).json({
      error: 'Se requieren placas, cajón, tipo_vehiculo y una duración en horas o minutos.'
    });
  }
  if (!mexicanPlatePattern.test(normalizedPlates)) {
    return res.status(400).json({ error: plateFormatError });
  }
  if (
    normalizedVehicleType.length > 30 ||
    normalizedMake.length > 50 ||
    normalizedModel.length > 50 ||
    normalizedVehicleDescription.length < 3 ||
    !/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(normalizedVehicleDescription) ||
    !vehicleDescriptionPattern.test(normalizedVehicleDescription) ||
    !vehicleTypes.includes(normalizedVehicleType) ||
    (marca != null && typeof marca !== 'string') ||
    (modelo != null && typeof modelo !== 'string') ||
    typeof vehicleType !== 'string'
  ) {
    return res.status(400).json({ error: 'Las placas, marca, modelo o tipo de vehículo no son válidos.' });
  }
  if (!parkingDurationsMinutes.includes(minutes)) {
    return res.status(400).json({ error: 'Selecciona una duración disponible válida.' });
  }
  if (rawUserId !== null && !isPositiveInteger(rawUserId)) {
    return res.status(400).json({ error: 'id_usuario debe ser un entero positivo o null.' });
  }

  const paymentMethod = paymentMethods[String(rawPaymentMethod || 'tarjeta_simulada').trim().toLowerCase()];
  if (!paymentMethod) {
    return res.status(400).json({ error: 'El método de pago no es válido.' });
  }

  await releaseExpiredSessions();
  const connection = await pool.getConnection();
  const plateLockName = `sanpedropark:plate:${plateLookup}`;
  const cashTicketLockName = rawUserId === null
    ? null
    : `sanpedropark:cash-ticket:${Number(rawUserId)}`;
  let plateLockAcquired = false;
  let cashTicketLockAcquired = false;
  let connectionDestroyed = false;
  try {
    await connection.beginTransaction();
    const [lockRows] = await connection.execute('SELECT GET_LOCK(?, 5) AS acquired', [plateLockName]);
    if (Number(lockRows[0].acquired) !== 1) {
      throw httpError('No se pudo validar esta placa en este momento. Inténtalo nuevamente.', 503);
    }
    plateLockAcquired = true;

    if (rawUserId !== null) {
      const authenticatedUser = getAuthenticatedUser(req);
      if (
        !authenticatedUser ||
        authenticatedUser.rol !== 'conductor' ||
        authenticatedUser.id !== Number(rawUserId)
      ) {
        throw httpError('La cuenta autenticada no coincide con el id_usuario enviado.', 403);
      }

      const [users] = await connection.execute(
        `SELECT id_usuario
         FROM usuario
         WHERE id_usuario = ? AND rol = 'conductor' AND estado = 'activo'
         FOR UPDATE`,
        [Number(rawUserId)]
      );
      if (users.length === 0) {
        throw httpError('La cuenta de conductor indicada no existe o está inactiva.', 404);
      }
    }

    if (cashTicketLockName) {
      const [lockRows] = await connection.execute('SELECT GET_LOCK(?, 5) AS acquired', [cashTicketLockName]);
      if (Number(lockRows[0].acquired) !== 1) {
        throw httpError('No se pudo validar tu ficha pendiente en este momento. Inténtalo nuevamente.', 503);
      }
      cashTicketLockAcquired = true;
      const [pendingCashSessions] = await connection.execute(
        `SELECT c.identificador
         FROM sesion s
         INNER JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
         INNER JOIN cajon c ON c.id_cajon = s.id_cajon
         INNER JOIN pago p ON p.id_sesion = s.id_sesion
         WHERE v.id_usuario = ?
           AND s.estado = 'pendiente_pago'
           AND s.fecha_hora_vencimiento > NOW()
           AND p.metodo_pago = 'efectivo_simulado'
           AND p.estado_transaccion = 'pendiente'
           AND p.duracion_extension_minutos IS NULL
         ORDER BY s.id_sesion DESC
         LIMIT 1
         FOR UPDATE`,
        [Number(rawUserId)]
      );
      if (pendingCashSessions.length > 0) {
        throw httpError(
          `Ya tienes una ficha de pago en efectivo pendiente en el cajón ${pendingCashSessions[0].identificador}. Cancélala antes de generar otra.`,
          409
        );
      }
    }

    const stallColumn = isPositiveInteger(stallLookup) ? 'id_cajon' : 'identificador';
    const [stalls] = await connection.execute(
      `SELECT c.id_cajon, c.estado_actual, z.tarifa_por_hora
       FROM cajon c
       INNER JOIN zona z ON z.id_zona = c.id_zona
       WHERE c.${stallColumn} = ? AND c.estado_registro = 'activo'
       FOR UPDATE`,
      [stallLookup]
    );
    if (stalls.length === 0) {
      const error = new Error('El cajón solicitado no existe o está inactivo.');
      error.status = 404;
      throw error;
    }

    const stall = stalls[0];
    if (stall.estado_actual !== 'disponible') {
      const error = new Error('El cajón no está disponible.');
      error.status = 409;
      throw error;
    }

    const [existingSessions] = await connection.execute(
      `SELECT c.identificador
       FROM sesion s
       INNER JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
       INNER JOIN cajon c ON c.id_cajon = s.id_cajon
       WHERE REPLACE(REPLACE(UPPER(v.placas), '-', ''), ' ', '') = ?
         AND s.estado IN ('activa', 'pendiente_pago')
         AND s.fecha_hora_vencimiento > NOW()
       LIMIT 1
       FOR UPDATE`,
      [plateLookup]
    );
    if (existingSessions.length > 0) {
      throw httpError(
        `Esta placa ya tiene una sesión activa en el cajón ${existingSessions[0].identificador}. Finaliza esa sesión antes de registrar otro cajón.`,
        409
      );
    }

    const [vehicles] = await connection.execute(
      `SELECT id_vehiculo, id_usuario
       FROM vehiculo
       WHERE REPLACE(REPLACE(UPPER(placas), '-', ''), ' ', '') = ?
       LIMIT 1
       FOR UPDATE`,
      [plateLookup]
    );
    let vehicleId;

    if (vehicles.length > 0) {
      const vehicle = vehicles[0];
      vehicleId = vehicle.id_vehiculo;
      if (
        rawUserId !== null &&
        vehicle.id_usuario !== null &&
        Number(vehicle.id_usuario) !== Number(rawUserId)
      ) {
        throw httpError('La placa está asociada a otra cuenta.', 409);
      }
      if (rawUserId !== null) {
        await connection.execute(
          `UPDATE vehiculo
           SET id_usuario = ?,
               marca = COALESCE(NULLIF(?, ''), marca),
               modelo = COALESCE(NULLIF(?, ''), modelo),
               tipo_vehiculo = ?
           WHERE id_vehiculo = ?`,
          [Number(rawUserId), normalizedMake, normalizedModel, normalizedVehicleType, vehicleId]
        );
      }
    } else {
      const [vehicleResult] = await connection.execute(
        `INSERT INTO vehiculo (id_usuario, placas, marca, modelo, tipo_vehiculo)
         VALUES (?, ?, ?, ?, ?)`,
        [rawUserId, plateLookup, normalizedMake || null, normalizedModel || null, normalizedVehicleType]
      );
      vehicleId = vehicleResult.insertId;
    }

    const isCardPayment = paymentMethod === 'tarjeta_simulada';
    const initialSessionState = isCardPayment ? 'activa' : 'pendiente_pago';
    const initialPaymentState = isCardPayment ? 'aprobado' : 'pendiente';
    const [sessionResult] = await connection.execute(
      `INSERT INTO sesion
         (id_cajon, id_vehiculo, fecha_hora_inicio, duracion_minutos,
          fecha_hora_vencimiento, estado, finalizacion_token_hash)
       VALUES (?, ?, NOW(), ?,
               IF(? = 'activa',
                  DATE_ADD(NOW(), INTERVAL ? MINUTE),
                  DATE_ADD(NOW(), INTERVAL 15 MINUTE)),
               ?, ?)`,
      [stall.id_cajon, vehicleId, minutes, initialSessionState, minutes, initialSessionState, finalizationTokenHash]
    );
    const amount = Number((Number(stall.tarifa_por_hora) * minutes / 60).toFixed(2));
    const [paymentResult] = await connection.execute(
      `INSERT INTO pago
         (id_sesion, monto, metodo_pago, estado_transaccion, fecha_hora_pago)
       VALUES (?, ?, ?, ?, IF(? = 'aprobado', NOW(), NULL))`,
      [sessionResult.insertId, amount, paymentMethod, initialPaymentState, initialPaymentState]
    );
    const paymentReference = `SPP-${String(paymentResult.insertId).padStart(10, '0')}`;
    await connection.execute(
      'UPDATE pago SET referencia = ? WHERE id_pago = ?',
      [paymentReference, paymentResult.insertId]
    );
    await connection.execute(
      `UPDATE cajon SET estado_actual = 'activo' WHERE id_cajon = ?`,
      [stall.id_cajon]
    );

    const [createdSession] = await connection.execute(
      `SELECT s.id_sesion, s.duracion_minutos, s.fecha_hora_inicio,
              s.fecha_hora_vencimiento, s.estado,
              c.identificador, v.placas, p.id_pago, p.monto, p.metodo_pago,
              p.estado_transaccion, p.referencia, p.fecha_hora_pago,
              s.fecha_hora_vencimiento AS fecha_hora_expiracion
       FROM sesion s
       INNER JOIN cajon c ON c.id_cajon = s.id_cajon
       INNER JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
       INNER JOIN pago p ON p.id_pago = ?
       WHERE s.id_sesion = ?`,
      [paymentResult.insertId, sessionResult.insertId]
    );

    await connection.commit();
    const sessionResponse = { ...createdSession[0] };
    if (guestFinalizationToken) {
      sessionResponse.guest_finalization_token = guestFinalizationToken;
    }
    res.status(201).json(sessionResponse);
  } catch (error) {
    console.error(error);
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error('Error al revertir la transacción de sesión:', rollbackError);
    }
    throw error;
  } finally {
    if (cashTicketLockAcquired) {
      try {
        await connection.execute('SELECT RELEASE_LOCK(?)', [cashTicketLockName]);
      } catch (error) {
        console.error('No se pudo liberar el bloqueo de ficha pendiente:', error);
        connection.destroy();
        connectionDestroyed = true;
      }
    }
    if (plateLockAcquired && !connectionDestroyed) {
      try {
        await connection.execute('SELECT RELEASE_LOCK(?)', [plateLockName]);
      } catch (error) {
        console.error('No se pudo liberar el bloqueo de la placa:', error);
        connection.destroy();
        connectionDestroyed = true;
      }
    }
    if (!connectionDestroyed) {
      connection.release();
    }
  }
}));

router.post('/sesiones/:id/confirmar-pago', asyncHandler(async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'El id de sesión debe ser un entero positivo.' });
  }
  const authenticatedUser = getAuthenticatedUser(req);
  if (authenticatedUser && !['conductor', 'administrador'].includes(authenticatedUser.rol)) {
    return res.status(403).json({ error: 'Tu cuenta no tiene permiso para confirmar pagos.' });
  }
  const guestFinalizationToken = (req.body || {}).guest_finalization_token;
  if (!authenticatedUser && (typeof guestFinalizationToken !== 'string' || !/^[a-f0-9]{64}$/i.test(guestFinalizationToken))) {
    return res.status(401).json({ error: 'El ticket no autoriza la confirmación de este pago.' });
  }

  await releaseExpiredSessions();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [sessions] = await connection.execute(
      `SELECT s.id_sesion, s.id_cajon, s.duracion_minutos, s.fecha_hora_vencimiento,
              s.estado, s.finalizacion_token_hash, v.id_usuario,
              (s.fecha_hora_vencimiento > NOW()) AS reserva_vigente
       FROM sesion s
       INNER JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
       WHERE s.id_sesion = ?
       FOR UPDATE`,
      [Number(req.params.id)]
    );
    const session = sessions[0];
    if (!session) {
      throw httpError('No se encontró la sesión solicitada.', 404);
    }

    const isAdmin = authenticatedUser && authenticatedUser.rol === 'administrador';
    const isSessionOwner = authenticatedUser &&
      authenticatedUser.rol === 'conductor' &&
      Number(session.id_usuario) === authenticatedUser.id;
    const isGuestTicketOwner = session.id_usuario === null &&
      isValidGuestSessionFinalizationToken(session.finalizacion_token_hash, guestFinalizationToken);
    if (!isAdmin && !isSessionOwner && !isGuestTicketOwner) {
      throw httpError('Solo puedes confirmar el pago de tu propia sesión.', 403);
    }
    if (session.estado !== 'pendiente_pago' || !Boolean(session.reserva_vigente)) {
      throw httpError('La reservación de pago ya venció o no está pendiente.', 409);
    }

    const [payments] = await connection.execute(
      `SELECT id_pago, monto, metodo_pago, referencia
       FROM pago
       WHERE id_sesion = ?
         AND estado_transaccion = 'pendiente'
         AND duracion_extension_minutos IS NULL
       ORDER BY id_pago DESC
       LIMIT 1
       FOR UPDATE`,
      [session.id_sesion]
    );
    const payment = payments[0];
    if (!payment) {
      throw httpError('No se encontró un pago pendiente para esta sesión.', 409);
    }
    if (payment.metodo_pago !== 'efectivo_simulado') {
      throw httpError('Las sesiones con tarjeta se activan al confirmar el pago, sin generar fichas pendientes.', 409);
    }

    await connection.execute(
      `UPDATE sesion
       SET estado = 'activa',
           fecha_hora_inicio = NOW(),
           fecha_hora_vencimiento = DATE_ADD(NOW(), INTERVAL duracion_minutos MINUTE)
       WHERE id_sesion = ?`,
      [session.id_sesion]
    );
    await connection.execute(
      `UPDATE pago
       SET estado_transaccion = 'aprobado', fecha_hora_pago = NOW()
       WHERE id_pago = ?`,
      [payment.id_pago]
    );
    await connection.execute(
      `UPDATE cajon SET estado_actual = 'activo' WHERE id_cajon = ?`,
      [session.id_cajon]
    );
    const [confirmedRows] = await connection.execute(
      `SELECT s.id_sesion, s.duracion_minutos, s.fecha_hora_inicio,
              s.fecha_hora_vencimiento, s.estado, c.identificador,
              v.placas, p.id_pago, p.monto, p.metodo_pago, p.referencia
       FROM sesion s
       INNER JOIN cajon c ON c.id_cajon = s.id_cajon
       INNER JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
       INNER JOIN pago p ON p.id_pago = ?
       WHERE s.id_sesion = ?`,
      [payment.id_pago, session.id_sesion]
    );
    await connection.commit();
    res.json(confirmedRows[0]);
  } catch (error) {
    console.error(error);
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error('No se pudo revertir la confirmación del pago:', rollbackError);
    }
    throw error;
  } finally {
    connection.release();
  }
}));

router.put('/sesiones/:id/finalizar', asyncHandler(async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'El id de sesión debe ser un entero positivo.' });
  }
  const authenticatedUser = getAuthenticatedUser(req);
  if (authenticatedUser && !['conductor', 'administrador'].includes(authenticatedUser.rol)) {
    return res.status(403).json({ error: 'Tu cuenta no tiene permiso para finalizar sesiones.' });
  }
  const guestFinalizationToken = (req.body || {}).guest_finalization_token;
  if (!authenticatedUser && (typeof guestFinalizationToken !== 'string' || !/^[a-f0-9]{64}$/i.test(guestFinalizationToken))) {
    return res.status(401).json({ error: 'El ticket no autoriza la finalización de esta sesión.' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [sessions] = await connection.execute(
      `SELECT s.id_sesion, s.id_cajon, s.estado, s.finalizacion_token_hash, v.id_usuario
       FROM sesion s
       INNER JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
       WHERE s.id_sesion = ?
       FOR UPDATE`,
      [Number(req.params.id)]
    );
    const session = sessions[0];
    if (!session) {
      throw httpError('No se encontró la sesión solicitada.', 404);
    }
    const isAdmin = authenticatedUser && authenticatedUser.rol === 'administrador';
    const isSessionOwner = authenticatedUser &&
      authenticatedUser.rol === 'conductor' &&
      Number(session.id_usuario) === authenticatedUser.id;
    const validGuestToken = isValidGuestSessionFinalizationToken(
      session.finalizacion_token_hash,
      guestFinalizationToken
    );
    const isGuestTicketOwner = session.id_usuario === null && validGuestToken;
    if (!isAdmin && !isSessionOwner && !isGuestTicketOwner) {
      throw httpError('Solo puedes finalizar tus propias sesiones.', 403);
    }
    if (session.estado !== 'activa') {
      throw httpError('La sesión ya no está activa.', 409);
    }

    await connection.execute(
      `UPDATE sesion
       SET estado = 'finalizada',
           fecha_hora_salida = NOW(),
           finalizacion_token_hash = NULL
       WHERE id_sesion = ?`,
      [session.id_sesion]
    );
    await connection.execute(
      `UPDATE cajon c
       SET estado_actual = 'disponible'
       WHERE c.id_cajon = ?
         AND NOT EXISTS (
           SELECT 1
           FROM sesion s
           WHERE s.id_cajon = c.id_cajon
             AND s.estado = 'activa'
             AND s.fecha_hora_vencimiento > NOW()
         )`,
      [session.id_cajon]
    );
    const [finishedSessions] = await connection.execute(
      'SELECT fecha_hora_salida FROM sesion WHERE id_sesion = ?',
      [session.id_sesion]
    );
    await connection.commit();
    res.json({
      id_sesion: session.id_sesion,
      id_cajon: session.id_cajon,
      estado: 'finalizada',
      fecha_hora_salida: finishedSessions[0].fecha_hora_salida
    });
  } catch (error) {
    console.error(error);
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error('No se pudo revertir la finalización de sesión:', rollbackError);
    }
    throw error;
  } finally {
    connection.release();
  }
}));

router.post('/sesiones/:id/cancelar-pendiente', asyncHandler(async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'El id de sesión debe ser un entero positivo.' });
  }
  const authenticatedUser = getAuthenticatedUser(req);
  if (authenticatedUser && authenticatedUser.rol !== 'conductor') {
    return res.status(403).json({ error: 'Tu cuenta no tiene permiso para cancelar fichas.' });
  }
  const guestFinalizationToken = (req.body || {}).guest_finalization_token;
  if (!authenticatedUser &&
      (typeof guestFinalizationToken !== 'string' || !/^[a-f0-9]{64}$/i.test(guestFinalizationToken))) {
    return res.status(401).json({ error: 'El ticket no autoriza la cancelación de esta ficha.' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [sessions] = await connection.execute(
      `SELECT s.id_sesion, s.id_cajon, s.estado, s.finalizacion_token_hash,
              v.id_usuario
       FROM sesion s
       INNER JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
       WHERE s.id_sesion = ?
       FOR UPDATE`,
      [Number(req.params.id)]
    );
    const session = sessions[0];
    if (!session) {
      throw httpError('No se encontró la sesión solicitada.', 404);
    }
    const isSessionOwner = authenticatedUser &&
      Number(session.id_usuario) === authenticatedUser.id;
    const isGuestTicketOwner = session.id_usuario === null &&
      isValidGuestSessionFinalizationToken(session.finalizacion_token_hash, guestFinalizationToken);
    if (!isSessionOwner && !isGuestTicketOwner) {
      throw httpError('Solo puedes cancelar tus propias fichas.', 403);
    }
    if (session.estado !== 'pendiente_pago') {
      throw httpError('La ficha ya no está pendiente de pago.', 409);
    }

    await connection.execute(
      `UPDATE pago
       SET estado_transaccion = 'rechazado'
       WHERE id_sesion = ? AND estado_transaccion = 'pendiente'`,
      [session.id_sesion]
    );
    await connection.execute(
      `UPDATE sesion
       SET estado = 'cancelada', finalizacion_token_hash = NULL
       WHERE id_sesion = ?`,
      [session.id_sesion]
    );
    await connection.execute(
      `UPDATE cajon c
       SET estado_actual = 'disponible'
       WHERE c.id_cajon = ?
         AND NOT EXISTS (
           SELECT 1 FROM sesion s
           WHERE s.id_cajon = c.id_cajon
             AND s.estado IN ('activa', 'pendiente_pago')
             AND s.fecha_hora_vencimiento > NOW()
         )`,
      [session.id_cajon]
    );
    await connection.commit();
    res.json({ id_sesion: session.id_sesion, estado: 'cancelada' });
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error('No se pudo revertir la cancelación de ficha:', rollbackError);
    }
    throw error;
  } finally {
    connection.release();
  }
}));

router.post('/sesiones/:id/extender/cotizar', requireRole('conductor'), asyncHandler(async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'El id de sesión debe ser un entero positivo.' });
  }
  const minutes = Number((req.body || {}).duracion_minutos);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
    return res.status(400).json({ error: 'La extensión debe ser de 1 a 1440 minutos.' });
  }

  const [sessions] = await pool.execute(
    `SELECT s.id_sesion, s.estado, s.fecha_hora_vencimiento,
            TIMESTAMPADD(MINUTE, ?, s.fecha_hora_vencimiento) AS nuevo_vencimiento,
            v.id_usuario, z.tarifa_por_hora,
            (s.fecha_hora_vencimiento > NOW()) AS tiempo_vigente
     FROM sesion s
     INNER JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
     INNER JOIN cajon c ON c.id_cajon = s.id_cajon
     INNER JOIN zona z ON z.id_zona = c.id_zona
     WHERE s.id_sesion = ?`,
    [minutes, Number(req.params.id)]
  );
  const session = sessions[0];
  if (!session) {
    return res.status(404).json({ error: 'No se encontró la sesión solicitada.' });
  }
  if (Number(session.id_usuario) !== req.authUser.id) {
    return res.status(403).json({ error: 'Solo puedes extender tus propias sesiones.' });
  }
  if (session.estado !== 'activa' || !Boolean(session.tiempo_vigente)) {
    return res.status(409).json({ error: 'Solo puedes extender una sesión que siga activa.' });
  }

  res.json({
    id_sesion: session.id_sesion,
    fecha_hora_vencimiento_actual: session.fecha_hora_vencimiento,
    nuevo_vencimiento: session.nuevo_vencimiento,
    duracion_agregada_minutos: minutes,
    costo: Number((Number(session.tarifa_por_hora) * minutes / 60).toFixed(2))
  });
}));

router.post('/sesiones/:id/extender', requireRole('conductor'), asyncHandler(async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'El id de sesión debe ser un entero positivo.' });
  }
  const body = req.body || {};
  const minutes = Number(body.duracion_minutos);
  if (!Number.isInteger(minutes) || ![30, 60, 120, 180].includes(minutes)) {
    return res.status(400).json({ error: 'Selecciona una duración de extensión válida.' });
  }
  const paymentMethod = paymentMethods[String(body.metodo_pago || '').trim().toLowerCase()];
  if (!paymentMethod || !['tarjeta_simulada', 'efectivo_simulado'].includes(paymentMethod)) {
    return res.status(400).json({ error: 'Selecciona tarjeta o efectivo como método de pago.' });
  }

  await releaseExpiredSessions();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [sessions] = await connection.execute(
      `SELECT s.id_sesion, s.estado, s.fecha_hora_vencimiento, v.id_usuario,
              z.tarifa_por_hora, (s.fecha_hora_vencimiento > NOW()) AS tiempo_vigente
       FROM sesion s
       INNER JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
       INNER JOIN cajon c ON c.id_cajon = s.id_cajon
       INNER JOIN zona z ON z.id_zona = c.id_zona
       WHERE s.id_sesion = ?
       FOR UPDATE`,
      [Number(req.params.id)]
    );
    const session = sessions[0];
    if (!session) {
      throw httpError('No se encontró la sesión solicitada.', 404);
    }
    if (Number(session.id_usuario) !== req.authUser.id) {
      throw httpError('Solo puedes extender tus propias sesiones.', 403);
    }
    if (session.estado !== 'activa' || !Boolean(session.tiempo_vigente)) {
      throw httpError('Solo puedes extender una sesión que siga activa.', 409);
    }

    await connection.execute(
      `UPDATE pago
       SET estado_transaccion = 'rechazado'
       WHERE id_sesion = ?
         AND estado_transaccion = 'pendiente'
         AND duracion_extension_minutos IS NOT NULL`,
      [session.id_sesion]
    );
    const amount = Number((Number(session.tarifa_por_hora) * minutes / 60).toFixed(2));
    const [paymentResult] = await connection.execute(
      `INSERT INTO pago
         (id_sesion, monto, metodo_pago, estado_transaccion, duracion_extension_minutos)
       VALUES (?, ?, ?, 'pendiente', ?)`,
      [session.id_sesion, amount, paymentMethod, minutes]
    );
    const paymentReference = `SPP-${String(paymentResult.insertId).padStart(10, '0')}`;
    await connection.execute(
      'UPDATE pago SET referencia = ? WHERE id_pago = ?',
      [paymentReference, paymentResult.insertId]
    );
    const [pendingPayments] = await connection.execute(
      `SELECT id_pago, monto, metodo_pago, estado_transaccion, referencia,
              duracion_extension_minutos,
              DATE_ADD(fecha_hora_creacion, INTERVAL 15 MINUTE) AS fecha_hora_expiracion
       FROM pago
       WHERE id_pago = ?`,
      [paymentResult.insertId]
    );
    await connection.commit();
    res.status(201).json({
      id_sesion: session.id_sesion,
      ...pendingPayments[0],
      monto: Number(pendingPayments[0].monto)
    });
  } catch (error) {
    console.error(error);
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error('Error al crear el pago pendiente de extensión:', rollbackError);
    }
    throw error;
  } finally {
    connection.release();
  }
}));

router.post('/sesiones/:id/extender/confirmar-pago', requireRole('conductor'), asyncHandler(async (req, res) => {
  if (!isPositiveInteger(req.params.id) || !isPositiveInteger((req.body || {}).id_pago)) {
    return res.status(400).json({ error: 'Se requieren ids válidos de sesión y pago.' });
  }

  await releaseExpiredSessions();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [sessions] = await connection.execute(
      `SELECT s.id_sesion, s.duracion_minutos, s.estado, s.fecha_hora_vencimiento,
              v.id_usuario, (s.fecha_hora_vencimiento > NOW()) AS tiempo_vigente
       FROM sesion s
       INNER JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
       WHERE s.id_sesion = ?
       FOR UPDATE`,
      [Number(req.params.id)]
    );
    const session = sessions[0];
    if (!session) {
      throw httpError('No se encontró la sesión solicitada.', 404);
    }
    if (Number(session.id_usuario) !== req.authUser.id) {
      throw httpError('Solo puedes extender tus propias sesiones.', 403);
    }
    if (session.estado !== 'activa' || !Boolean(session.tiempo_vigente)) {
      throw httpError('Solo puedes extender una sesión que siga activa.', 409);
    }

    const [payments] = await connection.execute(
      `SELECT id_pago, monto, metodo_pago, duracion_extension_minutos
       FROM pago
       WHERE id_pago = ?
         AND id_sesion = ?
         AND estado_transaccion = 'pendiente'
         AND duracion_extension_minutos IS NOT NULL
         AND fecha_hora_creacion > DATE_SUB(NOW(), INTERVAL 15 MINUTE)
       FOR UPDATE`,
      [Number(req.body.id_pago), session.id_sesion]
    );
    const payment = payments[0];
    if (!payment) {
      throw httpError('El pago pendiente de extensión no existe o ya venció.', 409);
    }

    await connection.execute(
      `UPDATE sesion
       SET duracion_minutos = duracion_minutos + ?,
           fecha_hora_vencimiento = DATE_ADD(fecha_hora_vencimiento, INTERVAL ? MINUTE)
       WHERE id_sesion = ?`,
      [payment.duracion_extension_minutos, payment.duracion_extension_minutos, session.id_sesion]
    );
    await connection.execute(
      `UPDATE pago
       SET estado_transaccion = 'aprobado', fecha_hora_pago = NOW()
       WHERE id_pago = ?`,
      [payment.id_pago]
    );
    const [updatedRows] = await connection.execute(
      `SELECT s.id_sesion, s.duracion_minutos, s.fecha_hora_inicio,
              s.fecha_hora_vencimiento, s.estado, c.identificador,
              v.placas, p.id_pago, p.monto, p.metodo_pago
       FROM sesion s
       INNER JOIN cajon c ON c.id_cajon = s.id_cajon
       INNER JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
       INNER JOIN pago p ON p.id_pago = ?
       WHERE s.id_sesion = ?`,
      [payment.id_pago, session.id_sesion]
    );
    const [totalRows] = await connection.execute(
      `SELECT COALESCE(SUM(monto), 0) AS monto_total
       FROM pago
       WHERE id_sesion = ? AND estado_transaccion = 'aprobado'`,
      [session.id_sesion]
    );
    await connection.commit();
    res.json({
      ...updatedRows[0],
      monto: Number(payment.monto),
      monto_total: Number(totalRows[0].monto_total),
      duracion_agregada_minutos: Number(payment.duracion_extension_minutos)
    });
  } catch (error) {
    console.error(error);
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error('Error al confirmar el pago de extensión:', rollbackError);
    }
    throw error;
  } finally {
    connection.release();
  }
}));

router.post('/incidencias', requireRole('inspector'), asyncHandler(async (req, res) => {
  const {
    id_cajon: rawStallId,
    identificador,
    tipo: rawType,
    descripcion
  } = req.body || {};
  const inspectorId = req.authUser.id;
  const stallLookup = rawStallId || identificador;
  const normalizedType = String(rawType || '').trim().toLowerCase();
  const type = incidentTypes[normalizedType];
  const notes = typeof descripcion === 'string' ? descripcion.trim() : '';

  if (!stallLookup || !type || (descripcion != null && typeof descripcion !== 'string') || notes.length > 1000) {
    return res.status(400).json({
      error: 'Se requieren un cajón y tipo de incidencia válidos; las notas no deben exceder 1000 caracteres.'
    });
  }

  const stallColumn = isPositiveInteger(stallLookup) ? 'id_cajon' : 'identificador';
  const [result] = await pool.execute(
    `INSERT INTO incidencia
       (id_cajon, id_inspector, id_inspector_asignado, tipo, descripcion, estado)
     SELECT c.id_cajon, ?, NULL, ?, ?, 'abierta'
     FROM cajon c
     WHERE c.${stallColumn} = ? AND c.estado_registro = 'activo'`,
    [inspectorId, type, notes || null, stallLookup]
  );

  if (result.affectedRows === 0) {
    return res.status(404).json({ error: 'El cajón solicitado no existe o está inactivo.' });
  }
  res.status(201).json({
    id_incidencia: result.insertId,
    id_cajon: isPositiveInteger(stallLookup) ? Number(stallLookup) : undefined,
    id_inspector: inspectorId,
    tipo: type,
    descripcion: notes || null,
    estado: 'abierta'
  });
}));

router.get('/incidencias', requireRole('administrador'), asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const [incidencias] = await pool.execute(
    `${incidentDetailsSql}
     ORDER BY i.fecha_hora DESC, i.id_incidencia DESC`
  );
  res.json(incidencias);
}));

router.get('/inspector/incidencias', requireRole('inspector'), asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const [incidencias] = await pool.execute(
    `${incidentDetailsSql}
     WHERE i.id_inspector_asignado = ?
       AND i.estado IN ('en_proceso', 'resuelta')
     ORDER BY (i.estado = 'en_proceso') DESC,
              COALESCE(i.fecha_resolucion, i.fecha_hora) DESC,
              i.id_incidencia DESC`,
    [req.authUser.id]
  );
  res.json(incidencias);
}));

router.patch('/incidencias/:id/asignar', requireRole('administrador'), asyncHandler(async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'El id de incidencia debe ser un entero positivo.' });
  }
  const assignedInspectorId = (req.body || {}).id_inspector_asignado;
  if (!isPositiveInteger(assignedInspectorId)) {
    return res.status(400).json({ error: 'Selecciona un inspector activo.' });
  }

  const [inspectors] = await pool.execute(
    `SELECT id_usuario
     FROM usuario
     WHERE id_usuario = ? AND rol = 'inspector' AND estado = 'activo'`,
    [Number(assignedInspectorId)]
  );
  if (inspectors.length === 0) {
    return res.status(404).json({ error: 'El inspector no existe o no está activo.' });
  }

  const [incidents] = await pool.execute(
    'SELECT estado FROM incidencia WHERE id_incidencia = ?',
    [Number(req.params.id)]
  );
  if (incidents.length === 0) {
    return res.status(404).json({ error: 'No se encontró la incidencia.' });
  }
  if (!['abierta', 'en_proceso'].includes(incidents[0].estado)) {
    return res.status(409).json({ error: 'No se puede asignar una incidencia ya resuelta.' });
  }

  const [updateResult] = await pool.execute(
    `UPDATE incidencia
     SET id_inspector_asignado = ?, estado = 'en_proceso'
     WHERE id_incidencia = ? AND estado IN ('abierta', 'en_proceso')`,
    [Number(assignedInspectorId), Number(req.params.id)]
  );
  if (updateResult.affectedRows === 0) {
    return res.status(409).json({ error: 'La incidencia cambió de estado. Actualiza la lista e inténtalo nuevamente.' });
  }

  const [updatedIncidents] = await pool.execute(
    `${incidentDetailsSql} WHERE i.id_incidencia = ?`,
    [Number(req.params.id)]
  );
  res.json(updatedIncidents[0]);
}));

router.patch('/incidencias/:id/resolver', requireRole('inspector'), asyncHandler(async (req, res) => {
  if (!isPositiveInteger(req.params.id)) {
    return res.status(400).json({ error: 'El id de incidencia debe ser un entero positivo.' });
  }
  const rawResolutionNotes = (req.body || {}).resolucion_notas;
  if (rawResolutionNotes != null && typeof rawResolutionNotes !== 'string') {
    return res.status(400).json({ error: 'La observación de resolución no es válida.' });
  }
  const resolutionNotes = typeof rawResolutionNotes === 'string'
    ? rawResolutionNotes.trim()
    : '';
  if (resolutionNotes.length > 500) {
    return res.status(400).json({ error: 'La observación no debe exceder 500 caracteres.' });
  }

  const [incidents] = await pool.execute(
    `SELECT id_inspector_asignado, estado
     FROM incidencia
     WHERE id_incidencia = ?`,
    [Number(req.params.id)]
  );
  const incident = incidents[0];
  if (!incident) {
    return res.status(404).json({ error: 'No se encontró la incidencia.' });
  }
  if (Number(incident.id_inspector_asignado) !== req.authUser.id) {
    return res.status(403).json({ error: 'Solo el inspector asignado puede resolver esta incidencia.' });
  }
  if (incident.estado !== 'en_proceso') {
    return res.status(409).json({ error: 'La incidencia ya no está en proceso de atención.' });
  }

  const [updateResult] = await pool.execute(
    `UPDATE incidencia
     SET estado = 'resuelta',
         resolucion_notas = ?,
         fecha_resolucion = NOW()
     WHERE id_incidencia = ?
       AND id_inspector_asignado = ?
       AND estado = 'en_proceso'`,
    [resolutionNotes || null, Number(req.params.id), req.authUser.id]
  );
  if (updateResult.affectedRows === 0) {
    return res.status(409).json({ error: 'La incidencia cambió de estado o asignación. Actualiza la lista e inténtalo nuevamente.' });
  }

  const [updatedIncidents] = await pool.execute(
    `${incidentDetailsSql} WHERE i.id_incidencia = ?`,
    [Number(req.params.id)]
  );
  res.json(updatedIncidents[0]);
}));

const getAdminRecords = asyncHandler(async (req, res) => {
  await releaseExpiredSessions();
  const [summaryRows] = await pool.execute(
    `SELECT
       (SELECT COALESCE(SUM(monto), 0) FROM pago WHERE estado_transaccion = 'aprobado')
         AS ingresos_aprobados,
       (SELECT COUNT(*) FROM sesion WHERE estado = 'activa') AS sesiones_activas,
       (SELECT COUNT(*) FROM cajon
        WHERE estado_registro = 'activo' AND estado_actual = 'disponible')
         AS cajones_disponibles,
       (SELECT COUNT(*) FROM incidencia) AS total_incidencias`
  );
  const summary = summaryRows[0];
  const [sesiones] = await pool.execute(
    `SELECT s.id_sesion, v.placas, c.identificador AS cajon, z.nombre AS zona,
            s.fecha_hora_inicio, s.fecha_hora_vencimiento, s.estado,
            p.monto, p.metodo_pago
     FROM sesion s
     INNER JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
     INNER JOIN cajon c ON c.id_cajon = s.id_cajon
     INNER JOIN zona z ON z.id_zona = c.id_zona
     LEFT JOIN pago p
       ON p.id_pago = (
         SELECT p2.id_pago
         FROM pago p2
         WHERE p2.id_sesion = s.id_sesion AND p2.estado_transaccion = 'aprobado'
         ORDER BY p2.fecha_hora_pago DESC, p2.id_pago DESC
         LIMIT 1
       )
     ORDER BY s.fecha_hora_inicio DESC, s.id_sesion DESC`
  );
  const [incidencias] = await pool.execute(
    `${incidentDetailsSql}
     ORDER BY i.fecha_hora DESC, i.id_incidencia DESC`
  );
  res.json({
    resumen: {
      ingresos_aprobados: Number(summary.ingresos_aprobados),
      sesiones_activas: summary.sesiones_activas,
      cajones_disponibles: summary.cajones_disponibles,
      total_incidencias: summary.total_incidencias
    },
    sesiones,
    incidencias
  });
});

router.get('/admin/inspectores', requireRole('administrador'), asyncHandler(async (req, res) => {
  const [inspectors] = await pool.execute(
    `SELECT id_usuario, nombre, correo, estado, fecha_registro
     FROM usuario
     WHERE rol = 'inspector'
     ORDER BY fecha_registro DESC, id_usuario DESC`
  );
  res.json(inspectors);
}));

router.post('/admin/inspectores', requireRole('administrador'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const name = typeof body.nombre === 'string' ? body.nombre.trim() : '';
  const email = typeof body.correo === 'string' ? body.correo.trim().toLowerCase() : '';
  const password = typeof body.contrasena === 'string' ? body.contrasena : '';
  if (!personNamePattern.test(name) || name.length > 100) {
    return res.status(400).json({
      error: 'El nombre solo debe contener letras y espacios.'
    });
  }
  if (
    !email ||
    email.length > 120 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return res.status(400).json({
      error: 'Ingresa nombre y correo válido.'
    });
  }
  if (password.length < 8 || password.length > 128) {
    return res.status(400).json({
      error: 'La contraseña debe tener mínimo 8 caracteres.'
    });
  }

  const [existingUsers] = await pool.execute(
    'SELECT id_usuario FROM usuario WHERE LOWER(TRIM(correo)) = ? LIMIT 1',
    [email]
  );
  if (existingUsers.length > 0) {
    throw httpError(emailAlreadyRegisteredMessage, 409);
  }

  const passwordHash = await hashPassword(password);
  let result;
  try {
    [result] = await pool.execute(
      `INSERT INTO usuario (nombre, correo, contrasena_hash, rol, estado)
       VALUES (?, ?, ?, 'inspector', 'activo')`,
      [name, email, passwordHash]
    );
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      throw httpError(emailAlreadyRegisteredMessage, 409);
    }
    throw error;
  }

  res.status(201).json({
    id_usuario: result.insertId,
    nombre: name,
    correo: email,
    rol: 'inspector',
    estado: 'activo'
  });
}));

router.get(['/admin/registros', '/reportes'], requireRole('administrador'), getAdminRecords);

module.exports = router;
