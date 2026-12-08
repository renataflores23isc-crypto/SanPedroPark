const pool = require('../config/db');

async function releaseExpiredSessions() {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [expiredPaymentsResult] = await connection.execute(
      `UPDATE pago p
       LEFT JOIN sesion s ON s.id_sesion = p.id_sesion
       SET p.estado_transaccion = 'rechazado'
       WHERE p.estado_transaccion = 'pendiente'
         AND (
           (p.duracion_extension_minutos IS NOT NULL
            AND p.fecha_hora_creacion <= DATE_SUB(NOW(), INTERVAL 15 MINUTE))
           OR (s.estado = 'pendiente_pago' AND s.fecha_hora_vencimiento <= NOW())
         )`
    );
    const [expiredReservationsResult] = await connection.execute(
      `UPDATE sesion
       SET estado = 'cancelada'
       WHERE estado = 'pendiente_pago' AND fecha_hora_vencimiento <= NOW()`
    );
    const [expiredResult] = await connection.execute(
      `UPDATE sesion
       SET estado = 'vencida'
       WHERE estado = 'activa' AND fecha_hora_vencimiento <= NOW()`
    );
    const [stallResult] = await connection.execute(
      `UPDATE cajon c
       SET estado_actual = 'disponible'
       WHERE c.estado_registro = 'activo'
         AND c.estado_actual <> 'disponible'
         AND NOT EXISTS (
           SELECT 1
           FROM sesion s
           WHERE s.id_cajon = c.id_cajon
             AND s.estado IN ('activa', 'pendiente_pago')
             AND s.fecha_hora_vencimiento > NOW()
         )`
    );
    await connection.commit();
    return {
      pagosExpirados: expiredPaymentsResult.affectedRows,
      reservasExpiradas: expiredReservationsResult.affectedRows,
      sesionesVencidas: expiredResult.affectedRows,
      cajonesLiberados: stallResult.affectedRows
    };
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error('No se pudo revertir el mantenimiento de sesiones:', rollbackError);
    }
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = { releaseExpiredSessions };
