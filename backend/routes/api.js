const express = require('express');
const crypto = require('crypto');
const pool = require('../config/db');
const { hashPassword, verifyPassword } = require('../config/passwords');

const router = express.Router();
const authCookieName = 'san_pedro_park_auth';
const authLifetimeSeconds = 8 * 60 * 60;
const authSigningKey = crypto.randomBytes(32);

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
  'efectivo simulado': 'saldo_simulado'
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

function httpError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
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

  if (
    !name ||
    name.length > 100 ||
    !email ||
    email.length > 120 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    password.length < 8 ||
    password.length > 128 ||
    (rawPlate !== undefined && rawPlate !== null && typeof rawPlate !== 'string') ||
    plate.length > 15
  ) {
    return res.status(400).json({
      error: 'Nombre, correo válido y contraseña de 8 a 128 caracteres son obligatorios; la placa es opcional.'
    });
  }

  const passwordHash = await hashPassword(password);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existingUsers] = await connection.execute(
      'SELECT id_usuario FROM usuario WHERE correo = ? LIMIT 1 FOR UPDATE',
      [email]
    );
    if (existingUsers.length > 0) {
      throw httpError('Ya existe una cuenta con ese correo.', 409);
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
      error.message = 'El correo o la placa ya están registrados.';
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
         WHERE s2.id_cajon = c.id_cajon AND s2.estado = 'activa'
         ORDER BY s2.fecha_hora_inicio DESC, s2.id_sesion DESC
         LIMIT 1
       )
     LEFT JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
     ${whereInactive}
     ORDER BY c.identificador`
  );
  res.json(cajones);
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
    return res.status(409).json({ error: 'El identificador o el código QR ya están registrados.' });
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
      error.status = 409;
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
  const [sesiones] = await pool.execute(
    `SELECT c.id_cajon, c.identificador, c.estado_actual,
            s.id_sesion, v.placas, v.marca, v.modelo, v.tipo_vehiculo,
            s.fecha_hora_inicio, s.fecha_hora_vencimiento,
            TIMESTAMPDIFF(MINUTE, NOW(), s.fecha_hora_vencimiento) AS minutos_restantes,
            CASE
              WHEN s.id_sesion IS NULL THEN 'disponible'
              WHEN s.fecha_hora_vencimiento <= NOW() THEN 'vencido'
              WHEN TIMESTAMPDIFF(MINUTE, NOW(), s.fecha_hora_vencimiento) <= 10 THEN 'por_vencer'
              ELSE 'activo'
            END AS estado_operativo
     FROM cajon c
     LEFT JOIN sesion s
       ON s.id_sesion = (
         SELECT s2.id_sesion
         FROM sesion s2
         WHERE s2.id_cajon = c.id_cajon AND s2.estado = 'activa'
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
  const normalizedVehicleType = typeof vehicleType === 'string' ? vehicleType.trim() : '';
  const normalizedMake = typeof marca === 'string' ? marca.trim() : '';
  const normalizedModel = typeof modelo === 'string' ? modelo.trim() : '';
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
  if (
    normalizedPlates.length > 15 ||
    normalizedVehicleType.length > 30 ||
    normalizedMake.length > 50 ||
    normalizedModel.length > 50 ||
    (marca != null && typeof marca !== 'string') ||
    (modelo != null && typeof modelo !== 'string') ||
    typeof vehicleType !== 'string'
  ) {
    return res.status(400).json({ error: 'Los datos del vehículo no son válidos o exceden el límite permitido.' });
  }
  if (!Number.isFinite(minutes) || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
    return res.status(400).json({ error: 'La duración debe ser de 1 a 1440 minutos.' });
  }
  if (rawUserId !== null && !isPositiveInteger(rawUserId)) {
    return res.status(400).json({ error: 'id_usuario debe ser un entero positivo o null.' });
  }

  const paymentMethod = paymentMethods[String(rawPaymentMethod || 'tarjeta_simulada').trim().toLowerCase()];
  if (!paymentMethod) {
    return res.status(400).json({ error: 'El método de pago no es válido.' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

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

    const [vehicles] = await connection.execute(
      'SELECT id_vehiculo, id_usuario FROM vehiculo WHERE placas = ? FOR UPDATE',
      [normalizedPlates]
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
      if (rawUserId !== null && vehicle.id_usuario === null) {
        await connection.execute(
          'UPDATE vehiculo SET id_usuario = ? WHERE id_vehiculo = ?',
          [Number(rawUserId), vehicleId]
        );
      }
    } else {
      const [vehicleResult] = await connection.execute(
        `INSERT INTO vehiculo (id_usuario, placas, marca, modelo, tipo_vehiculo)
         VALUES (?, ?, ?, ?, ?)`,
        [rawUserId, normalizedPlates, normalizedMake || null, normalizedModel || null, normalizedVehicleType]
      );
      vehicleId = vehicleResult.insertId;
    }

    const [sessionResult] = await connection.execute(
      `INSERT INTO sesion
         (id_cajon, id_vehiculo, fecha_hora_inicio, duracion_minutos,
          fecha_hora_vencimiento, estado)
       VALUES (?, ?, NOW(), ?, DATE_ADD(NOW(), INTERVAL ? MINUTE), 'activa')`,
      [stall.id_cajon, vehicleId, minutes, minutes]
    );
    const amount = Number((Number(stall.tarifa_por_hora) * minutes / 60).toFixed(2));
    const [paymentResult] = await connection.execute(
      `INSERT INTO pago
         (id_sesion, monto, metodo_pago, estado_transaccion, fecha_hora_pago)
       VALUES (?, ?, ?, 'aprobado', NOW())`,
      [sessionResult.insertId, amount, paymentMethod]
    );
    await connection.execute(
      `UPDATE cajon SET estado_actual = 'activo' WHERE id_cajon = ?`,
      [stall.id_cajon]
    );

    const [createdSession] = await connection.execute(
      `SELECT s.id_sesion, s.fecha_hora_inicio, s.fecha_hora_vencimiento, s.estado,
              c.identificador, v.placas, p.id_pago, p.monto, p.metodo_pago
       FROM sesion s
       INNER JOIN cajon c ON c.id_cajon = s.id_cajon
       INNER JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
       INNER JOIN pago p ON p.id_sesion = s.id_sesion
       WHERE s.id_sesion = ?`,
      [sessionResult.insertId]
    );

    await connection.commit();
    res.status(201).json(createdSession[0]);
  } catch (error) {
    console.error(error);
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error('Error al revertir la transacción de sesión:', rollbackError);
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
    id_inspector: inspectorId,
    tipo: rawType,
    descripcion
  } = req.body || {};
  const stallLookup = rawStallId || identificador;
  const normalizedType = String(rawType || '').trim().toLowerCase();
  const type = incidentTypes[normalizedType];

  if (!stallLookup || !isPositiveInteger(inspectorId) || !type) {
    return res.status(400).json({
      error: 'Se requieren id_cajon o identificador, id_inspector y un tipo de incidencia válido.'
    });
  }
  if (Number(inspectorId) !== req.authUser.id) {
    return res.status(403).json({ error: 'El inspector autenticado no coincide con id_inspector.' });
  }

  const stallColumn = isPositiveInteger(stallLookup) ? 'id_cajon' : 'identificador';
  const [result] = await pool.execute(
    `INSERT INTO incidencia (id_cajon, id_inspector, tipo, descripcion)
     SELECT c.id_cajon, ?, ?, ?
     FROM cajon c
     WHERE c.${stallColumn} = ? AND c.estado_registro = 'activo'`,
    [Number(inspectorId), type, descripcion ? String(descripcion).trim() : null, stallLookup]
  );

  if (result.affectedRows === 0) {
    return res.status(404).json({ error: 'El cajón solicitado no existe o está inactivo.' });
  }
  res.status(201).json({
    id_incidencia: result.insertId,
    id_cajon: isPositiveInteger(stallLookup) ? Number(stallLookup) : undefined,
    id_inspector: Number(inspectorId),
    tipo: type,
    descripcion: descripcion ? String(descripcion).trim() : null,
    estado: 'registrada'
  });
}));

const getAdminRecords = asyncHandler(async (req, res) => {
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
     ORDER BY s.fecha_hora_inicio DESC`
  );
  const [incidencias] = await pool.execute(
    `SELECT i.id_incidencia, c.identificador AS cajon, u.nombre AS inspector,
            i.tipo, i.descripcion, i.fecha_hora, i.estado
     FROM incidencia i
     INNER JOIN cajon c ON c.id_cajon = i.id_cajon
     INNER JOIN usuario u ON u.id_usuario = i.id_inspector
     ORDER BY i.fecha_hora DESC`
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

router.get(['/admin/registros', '/reportes'], requireRole('administrador'), getAdminRecords);

module.exports = router;
