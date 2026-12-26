const {randomBytes, scrypt: scryptCallback, timingSafeEqual, createHash} = require('node:crypto');
const {promisify} = require('node:util');
const scrypt = promisify(scryptCallback);
function positiveId(value) {
  const text = String(value ?? '');
  return /^[1-9]\d*$/.test(text) && Number.isSafeInteger(Number(text)) && Number(text) <= 2147483647 ? Number(text) : null;
}
function validRating(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0.5 && value <= 5 && Number.isInteger(value * 2);
}
async function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, 64);
  return `${salt}:${key.toString('hex')}`;
}
async function verifyPassword(password, hash) {
  if (typeof hash !== 'string') return false;
  const [salt, expected] = hash.split(':');
  if (!salt || !expected) return false;
  const key = await scrypt(password, salt, 64);
  const saved = Buffer.from(expected, 'hex');
  return key.length === saved.length && timingSafeEqual(key, saved);
}
function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}
function cookieToken(req) {
  return (req.headers.cookie || '').split(';').map(value => value.trim()).find(value => value.startsWith('movie_session='))?.slice(14);
}
module.exports = {positiveId, validRating, passwordHash, verifyPassword, tokenHash, cookieToken};
