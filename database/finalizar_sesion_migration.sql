-- Ejecutar una sola vez en instalaciones creadas antes de agregar la finalizacion manual.
ALTER TABLE sesion
    ADD COLUMN fecha_hora_salida DATETIME NULL AFTER fecha_hora_vencimiento,
    ADD COLUMN finalizacion_token_hash CHAR(64) NULL AFTER fecha_hora_salida,
    MODIFY COLUMN estado ENUM(
        'pendiente_pago',
        'activa',
        'proximo_a_vencer',
        'vencida',
        'cancelada',
        'finalizada'
    ) DEFAULT 'pendiente_pago';
