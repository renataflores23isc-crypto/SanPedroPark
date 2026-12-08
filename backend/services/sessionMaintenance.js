const pool = require('../config/db');

async function releaseExpiredSessions() {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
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
             AND s.estado = 'activa'
             AND s.fecha_hora_vencimiento > NOW()
         )`
    );
    await connection.commit();
    return {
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
