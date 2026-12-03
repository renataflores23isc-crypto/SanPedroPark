const express = require('express');
const pool = require('../config/db');

const router = express.Router();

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

router.get('/health', asyncHandler(async (req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok', database: 'connected' });
}));

router.get('/cajones', asyncHandler(async (req, res) => {
  const [cajones] = await pool.execute(
    `SELECT c.id_cajon, c.identificador, c.codigo_qr, c.estado_actual,
            z.tarifa_por_hora
     FROM cajon c
     INNER JOIN zona z ON z.id_zona = c.id_zona
     WHERE c.estado_registro = 'activo'
       AND c.identificador IN ('C-01', 'C-02', 'C-03', 'C-04', 'C-05')
     ORDER BY c.identificador`
  );
  res.json(cajones);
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
      'SELECT id_vehiculo FROM vehiculo WHERE placas = ? FOR UPDATE',
      [normalizedPlates]
    );
    let vehicleId;

    if (vehicles.length > 0) {
      vehicleId = vehicles[0].id_vehiculo;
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

router.post('/incidencias', asyncHandler(async (req, res) => {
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

router.get('/reportes', asyncHandler(async (req, res) => {
  const [sesiones] = await pool.execute(
    `SELECT s.id_sesion, v.placas, c.identificador AS cajon,
            s.fecha_hora_inicio, s.fecha_hora_vencimiento, s.estado,
            COALESCE(SUM(CASE WHEN p.estado_transaccion = 'aprobado' THEN p.monto ELSE 0 END), 0)
              AS monto_pagado
     FROM sesion s
     INNER JOIN vehiculo v ON v.id_vehiculo = s.id_vehiculo
     INNER JOIN cajon c ON c.id_cajon = s.id_cajon
     LEFT JOIN pago p ON p.id_sesion = s.id_sesion
     GROUP BY s.id_sesion, v.placas, c.identificador,
              s.fecha_hora_inicio, s.fecha_hora_vencimiento, s.estado
     ORDER BY s.fecha_hora_inicio DESC`
  );
  const [incidencias] = await pool.execute(
    `SELECT i.id_incidencia, c.identificador AS cajon, i.tipo, i.descripcion,
            i.fecha_hora, i.estado, u.nombre AS inspector
     FROM incidencia i
     INNER JOIN cajon c ON c.id_cajon = i.id_cajon
     INNER JOIN usuario u ON u.id_usuario = i.id_inspector
     ORDER BY i.fecha_hora DESC`
  );
  res.json({ sesiones, incidencias });
}));

module.exports = router;
