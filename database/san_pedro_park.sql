-- ==========================================
-- SAN PEDRO PARK
-- BASE DE DATOS
-- MySQL 8.0+
-- ==========================================

CREATE DATABASE IF NOT EXISTS san_pedro_park
CHARACTER SET utf8mb4
COLLATE utf8mb4_unicode_ci;

USE san_pedro_park;

-- ==========================================
-- LIMPIEZA DE TABLAS
-- ==========================================

SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS incidencia;
DROP TABLE IF EXISTS pago;
DROP TABLE IF EXISTS sesion;
DROP TABLE IF EXISTS cajon;
DROP TABLE IF EXISTS zona;
DROP TABLE IF EXISTS vehiculo;
DROP TABLE IF EXISTS usuario;

SET FOREIGN_KEY_CHECKS = 1;

-- ==========================================
-- 1. TABLA USUARIO
-- ==========================================

CREATE TABLE usuario (
    id_usuario INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    correo VARCHAR(120) NOT NULL UNIQUE,
    contrasena_hash VARCHAR(255) NOT NULL,

    rol ENUM(
        'conductor',
        'inspector',
        'administrador'
    ) NOT NULL,

    estado ENUM('activo', 'inactivo')
        DEFAULT 'activo',

    fecha_registro TIMESTAMP
        DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 2. TABLA VEHICULO
-- ==========================================

CREATE TABLE vehiculo (
    id_vehiculo INT AUTO_INCREMENT PRIMARY KEY,

    -- Permite registrar vehículos sin cuenta
    id_usuario INT NULL,

    placas VARCHAR(15) NOT NULL UNIQUE,
    marca VARCHAR(50),
    modelo VARCHAR(50),
    tipo_vehiculo VARCHAR(30),

    fecha_registro TIMESTAMP
        DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (id_usuario)
        REFERENCES usuario(id_usuario)
        ON UPDATE CASCADE
        ON DELETE SET NULL
);

-- ==========================================
-- 3. TABLA ZONA
-- ==========================================

CREATE TABLE zona (
    id_zona INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    descripcion VARCHAR(255),
    ubicacion VARCHAR(255),

    tarifa_por_hora DECIMAL(8,2) NOT NULL,

    estado ENUM('activa', 'inactiva')
        DEFAULT 'activa',

    CHECK (tarifa_por_hora >= 0)
);

-- ==========================================
-- 4. TABLA CAJON
-- ==========================================

CREATE TABLE cajon (
    id_cajon INT AUTO_INCREMENT PRIMARY KEY,

    id_zona INT NOT NULL,

    identificador VARCHAR(20) NOT NULL UNIQUE,
    codigo_qr VARCHAR(255) UNIQUE,

    estado_actual ENUM(
        'disponible',
        'activo',
        'proximo_a_vencer',
        'vencido_sin_pago'
    ) DEFAULT 'disponible',

    estado_registro ENUM('activo', 'inactivo')
        DEFAULT 'activo',

    FOREIGN KEY (id_zona)
        REFERENCES zona(id_zona)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
);

-- ==========================================
-- 5. TABLA SESION
-- ==========================================

CREATE TABLE sesion (
    id_sesion INT AUTO_INCREMENT PRIMARY KEY,

    id_cajon INT NOT NULL,
    id_vehiculo INT NOT NULL,

    fecha_hora_inicio DATETIME NOT NULL,
    duracion_minutos INT NOT NULL,
    fecha_hora_vencimiento DATETIME NOT NULL,
    fecha_hora_salida DATETIME NULL,
    finalizacion_token_hash CHAR(64) NULL,

    estado ENUM(
        'pendiente_pago',
        'activa',
        'proximo_a_vencer',
        'vencida',
        'cancelada',
        'finalizada'
    ) DEFAULT 'pendiente_pago',

    fecha_creacion TIMESTAMP
        DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (id_cajon)
        REFERENCES cajon(id_cajon)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    FOREIGN KEY (id_vehiculo)
        REFERENCES vehiculo(id_vehiculo)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CHECK (duracion_minutos > 0),

    CHECK (
        fecha_hora_vencimiento > fecha_hora_inicio
    ),

    INDEX idx_sesion_cajon_estado (
        id_cajon,
        estado
    ),

    INDEX idx_sesion_vencimiento (
        fecha_hora_vencimiento
    )
);

-- ==========================================
-- 6. TABLA PAGO
-- ==========================================

CREATE TABLE pago (
    id_pago INT AUTO_INCREMENT PRIMARY KEY,

    id_sesion INT NOT NULL,

    monto DECIMAL(8,2) NOT NULL,

    metodo_pago ENUM(
        'tarjeta_simulada',
        'transferencia_simulada',
        'saldo_simulado',
        'efectivo_simulado'
    ) DEFAULT 'tarjeta_simulada',

    estado_transaccion ENUM(
        'pendiente',
        'aprobado',
        'rechazado'
    ) DEFAULT 'pendiente',

    fecha_hora_pago DATETIME,
    fecha_hora_creacion TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    duracion_extension_minutos INT NULL,
    referencia VARCHAR(60),

    FOREIGN KEY (id_sesion)
        REFERENCES sesion(id_sesion)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    CHECK (monto >= 0),

    INDEX idx_pago_estado (
        estado_transaccion
    )
);

-- ==========================================
-- 7. TABLA INCIDENCIA
-- ==========================================

CREATE TABLE incidencia (
    id_incidencia INT AUTO_INCREMENT PRIMARY KEY,

    id_cajon INT NOT NULL,
    id_inspector INT NOT NULL,
    id_inspector_asignado INT NULL,

    tipo ENUM(
        'ocupacion_sin_pago',
        'tiempo_vencido',
        'otro'
    ) NOT NULL,

    descripcion TEXT,

    fecha_hora TIMESTAMP
        DEFAULT CURRENT_TIMESTAMP,

    estado ENUM(
        'abierta',
        'en_proceso',
        'resuelta'
    ) NOT NULL DEFAULT 'abierta',

    resolucion_notas TEXT NULL,
    fecha_resolucion DATETIME NULL,

    FOREIGN KEY (id_cajon)
        REFERENCES cajon(id_cajon)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    FOREIGN KEY (id_inspector)
        REFERENCES usuario(id_usuario)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,

    FOREIGN KEY (id_inspector_asignado)
        REFERENCES usuario(id_usuario)
        ON UPDATE CASCADE
        ON DELETE SET NULL,

    INDEX idx_incidencia_fecha (
        fecha_hora
    ),

    INDEX idx_incidencia_asignado_estado (
        id_inspector_asignado,
        estado
    )
);

-- ==========================================
-- DATOS INICIALES
-- ==========================================

-- CUENTAS DE PRUEBA: INSPECTOR Y ADMINISTRADOR

INSERT INTO usuario (
    nombre,
    correo,
    contrasena_hash,
    rol,
    estado
)
VALUES (
    'Inspector de Prueba',
    'inspector@sanpedropark.mx',
    'scrypt$1490647e4cf2c01b1364098bb3b8e25d$f0d8dc129b54aa8d44e2d0e0127d13f44618075028d06b2eacc5a8e6caea6aacb048224e575257e9eaa34d302e120f538a42e9dffecf87993337c1af1b7522fe',
    'inspector',
    'activo'
);

INSERT INTO usuario (
    nombre,
    correo,
    contrasena_hash,
    rol,
    estado
)
VALUES (
    'Administrador de Prueba',
    'admin@sanpedropark.mx',
    'scrypt$f30a3e5df4bf3318546bd6bb239becc6$a0836c298bdfa11e53d4866ab2be8c194ac86d631068521cf514137946cc8ae1af431d08244c3f9256015ee3361b09b71c98dfdcb9bc15729ffac1005e2324d0',
    'administrador',
    'activo'
);

-- ==========================================
-- ZONA INICIAL
-- ==========================================

INSERT INTO zona (
    nombre,
    descripcion,
    ubicacion,
    tarifa_por_hora
)
VALUES (
    'Centro',
    'Zona de prueba del primer cuadro de la ciudad',
    'Centro de San Pedro, Coahuila',
    10.00
);

-- ==========================================
-- CINCO CAJONES DE PRUEBA
-- ==========================================

INSERT INTO cajon (
    id_zona,
    identificador,
    codigo_qr
)
VALUES
(1, 'C-01', 'C-01'),
(1, 'C-02', 'C-02'),
(1, 'C-03', 'C-03'),
(1, 'C-04', 'C-04'),
(1, 'C-05', 'C-05');

-- ==========================================
-- CONSULTAS DE VERIFICACION
-- ==========================================

-- Mostrar todas las tablas:
-- SHOW TABLES;

-- Consultar usuario inspector:
-- SELECT * FROM usuario
-- WHERE rol = 'inspector';

-- Consultar zonas y cajones:
-- SELECT
--     z.nombre AS zona,
--     c.identificador,
--     c.codigo_qr,
--     c.estado_actual
-- FROM zona z
-- INNER JOIN cajon c
-- ON z.id_zona = c.id_zona;

-- Consultar sesiones:
-- SELECT
--     s.id_sesion,
--     v.placas,
--     c.identificador,
--     s.fecha_hora_inicio,
--     s.fecha_hora_vencimiento,
--     s.estado
-- FROM sesion s
-- INNER JOIN vehiculo v
-- ON s.id_vehiculo = v.id_vehiculo
-- INNER JOIN cajon c
-- ON s.id_cajon = c.id_cajon;
