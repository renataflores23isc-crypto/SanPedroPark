-- Ejecutar una sola vez en bases creadas antes del flujo de pagos pendientes.
ALTER TABLE pago
    MODIFY COLUMN metodo_pago ENUM(
        'tarjeta_simulada',
        'transferencia_simulada',
        'saldo_simulado',
        'efectivo_simulado'
    ) DEFAULT 'tarjeta_simulada',
    ADD COLUMN fecha_hora_creacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER fecha_hora_pago,
    ADD COLUMN duracion_extension_minutos INT NULL AFTER fecha_hora_creacion;
