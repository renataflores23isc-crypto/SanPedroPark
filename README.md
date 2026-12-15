# San Pedro Park — Sistema Digital de Gestión de Estacionamiento Urbano

**San Pedro Park** es una plataforma web cliente-servidor diseñada para digitalizar la administración, supervisión y control del estacionamiento urbano en San Pedro, Coahuila, mediante cajones identificados con códigos QR.

---

## Descripción General

El sistema organiza sus operaciones en tres perfiles de usuario con control de acceso basado en roles (RBAC):

* **Conductor (Público / Registrado):** Consulta cajones disponibles, escanea códigos QR mediante la cámara del dispositivo, registra los datos de su vehículo, simula el pago por tiempo de estancia, obtiene un ticket digital y puede ampliar su tiempo o consultar su historial.
* **Inspector:** Monitorea en tiempo real el estado operativo de los cajones (*Disponible*, *Activo*, *Por vencer*, *Vencido / Sin pago*), registra incidencias en vía pública y envía reportes de atención sobre incidencias asignadas.
* **Administrador:** Visualiza indicadores generales (sesiones vigentes, ingresos simulados, incidencias), configura la tarifa por hora vigente, administra cajones (CRUD) y asigna incidencias a los inspectores.

> **Nota de alcance:** Este sistema corresponde a un prototipo funcional de demostración. Los métodos de pago son simulados y no procesan transacciones bancarias reales.

---

## Stack Tecnológico

* **Frontend:** HTML5, CSS3, JavaScript (ES6+), Fetch API.
* **Escáner QR:** Librería `html5-qrcode`.
* **Backend:** Node.js, Express.js (API REST sobre JSON).
* **Base de Datos:** MySQL (instancia local configurada en el puerto `3307` mediante XAMPP).
* **Gestión y Control de Versiones:** Git, GitHub, Trello.

---

## Arquitectura del Proyecto

```text
SanPedroPark/
├── backend/
│   ├── config/
│   │   └── passwords.js      # Generación y verificación de hashes de contraseñas
│   ├── routes/
│   │   └── api.js            # Endpoints REST (/api/auth, /api/cajones, /api/sesiones, /api/incidencias)
│   ├── seedUsers.js          # Aprovisionamiento de cuentas de inspector y administrador
│   └── server.js             # Servidor Express (Puerto 3000)
├── frontend/
│   ├── js/
│   │   ├── admin.js          # Lógica del panel administrativo
│   │   ├── api.js            # Centralización de solicitudes HTTP (Fetch API)
│   │   ├── auth.js           # Manejo de sesión, localStorage y visibilidad por rol
│   │   ├── conductor.js      # Flujo del conductor, lectura QR y ticket digital
│   │   └── inspector.js      # Consulta de cajones y registro/atención de incidencias
│   └── *.html                # Vistas de Conductor, Inspector y Administrador
└── database/
    ├── 01_schema.sql         # Script DDL de creación de tablas y relaciones
    └── 02_seed.sql           # Script DML con zona inicial, cajones (C-01 a C-05) y tarifa base
```

---

## Instrucciones de Instalación y Ejecución Local

### Requisitos Previos
* **Node.js** (v18 o superior)
* **XAMPP Control Panel** (servicio MySQL configurado en el puerto **3307**)
* Navegador web moderno con soporte de cámara

### Paso 1: Clonar el repositorio
```bash
git clone https://github.com/renataflores23isc-crypto/SanPedroPark.git
cd SanPedroPark
```

### Paso 2: Configurar la Base de Datos
1. Inicia **XAMPP Control Panel** y arranca el módulo **MySQL** en el puerto **3307**.
2. Accede a phpMyAdmin o tu gestor MySQL en `localhost:3307`.
3. Ejecuta el archivo `database/01_schema.sql` para crear la base de datos y las 7 entidades (`USUARIO`, `VEHICULO`, `ZONA`, `CAJON`, `SESION`, `PAGO`, `INCIDENCIA`).
4. Ejecuta el archivo `database/02_seed.sql` para poblar la zona Centro, los cajones `C-01` a `C-05` y la tarifa inicial de `$10.00 MXN/hora`.

### Paso 3: Instalar dependencias y aprovisionar cuentas
```bash
cd backend
npm install
node seedUsers.js
```

### Paso 4: Levantar el servidor de aplicación
```bash
node server.js
```
*(Nota: En entornos Windows donde PowerShell restrinja `npm start`, ejecutar directamente `node server.js` desde la carpeta `backend`).*

La aplicación estará disponible en: **`http://localhost:3000`**

---

## Equipo de Desarrollo

* **Renata Monserrath Flores Ramírez** — Coordinación y Documentación
* **Jorge Humberto Esquivel Cuellar** — Desarrollo y Backend
* **Valeria García Fernández** — Estilo y Base de Datos
* **Dannia Lizeth Hernández Ortiz** — Desarrollo y Frontend
* **Leticia Paola Viesca Cortez** — Analista y QA

**Institución:** Instituto Tecnológico de San Pedro de las Colonias  
**Materia:** Gestión de Proyectos  
**Docente:** Román Antonio Gómez Peralta
