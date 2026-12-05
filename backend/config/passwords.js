const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);
const passwordKeyLength = 64;

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, passwordKeyLength);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

async function verifyPassword(password, storedHash) {
  const [algorithm, salt, keyHex] = String(storedHash || '').split('$');
  if (
    algorithm !== 'scrypt' ||
    !/^[a-f0-9]{32}$/i.test(salt || '') ||
    !new RegExp(`^[a-f0-9]{${passwordKeyLength * 2}}$`, 'i').test(keyHex || '')
  ) {
    return false;
  }

  const expectedKey = Buffer.from(keyHex, 'hex');
  const actualKey = await scrypt(password, Buffer.from(salt, 'hex'), expectedKey.length);
  return crypto.timingSafeEqual(expectedKey, actualKey);
}

module.exports = { hashPassword, verifyPassword };
