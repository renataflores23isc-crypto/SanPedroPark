const pool = require('./config/db');
const { hashPassword } = require('./config/passwords');

const defaultRoleAccounts = [
  {
    nombre: 'Inspector de Prueba',
    correo: 'inspector@sanpedropark.mx',
    contrasena: 'Inspector123!',
    rol: 'inspector'
  },
  {
    nombre: 'Administrador de Prueba',
    correo: 'admin@sanpedropark.mx',
    contrasena: 'Admin123!',
    rol: 'administrador'
  }
];

async function seedRoleAccounts() {
  for (const account of defaultRoleAccounts) {
    const [existingUsers] = await pool.execute(
      'SELECT id_usuario FROM usuario WHERE correo = ? LIMIT 1',
      [account.correo]
    );
    if (existingUsers.length > 0) {
      continue;
    }

    const passwordHash = await hashPassword(account.contrasena);
    try {
      await pool.execute(
        `INSERT INTO usuario (nombre, correo, contrasena_hash, rol, estado)
         VALUES (?, ?, ?, ?, 'activo')`,
        [account.nombre, account.correo, passwordHash, account.rol]
      );
      console.log(`Cuenta de prueba creada para el rol ${account.rol}.`);
    } catch (error) {
      if (error.code !== 'ER_DUP_ENTRY') {
        throw error;
      }
    }
  }
}

module.exports = {
  seedRoleAccounts,
  closePool: () => pool.end()
};

if (require.main === module) {
  seedRoleAccounts()
    .then(() => pool.end())
    .catch(async (error) => {
      console.error('No se pudieron crear las cuentas de prueba:', error);
      try {
        await pool.end();
      } catch (closeError) {
        console.error('No se pudo cerrar el pool de MySQL:', closeError);
      }
      process.exitCode = 1;
    });
}
