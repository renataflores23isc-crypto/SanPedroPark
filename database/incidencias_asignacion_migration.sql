USE san_pedro_park;

ALTER TABLE incidencia
    ADD COLUMN id_inspector_asignado INT NULL AFTER id_inspector,
    ADD COLUMN resolucion_notas TEXT NULL AFTER estado,
    ADD COLUMN fecha_resolucion DATETIME NULL AFTER resolucion_notas;

ALTER TABLE incidencia
    MODIFY COLUMN estado ENUM(
        'registrada',
        'revisada',
        'cerrada',
        'abierta',
        'en_proceso',
        'resuelta'
    ) NOT NULL DEFAULT 'registrada';

UPDATE incidencia
SET estado = CASE estado
    WHEN 'registrada' THEN 'abierta'
    WHEN 'revisada' THEN 'en_proceso'
    WHEN 'cerrada' THEN 'resuelta'
    ELSE estado
END;

ALTER TABLE incidencia
    MODIFY COLUMN estado ENUM(
        'abierta',
        'en_proceso',
        'resuelta'
    ) NOT NULL DEFAULT 'abierta',
    ADD CONSTRAINT fk_incidencia_inspector_asignado
        FOREIGN KEY (id_inspector_asignado)
        REFERENCES usuario(id_usuario)
        ON UPDATE CASCADE
        ON DELETE SET NULL,
    ADD INDEX idx_incidencia_asignado_estado (id_inspector_asignado, estado);
