const crypto = require("node:crypto");
const { promisify } = require("node:util");

const scrypt = promisify(crypto.scrypt);

// Stored format: scrypt$<N>$<r>$<p>$<salt base64>$<hash base64>
const PARAMS = { N: 2 ** 15, r: 8, p: 1 };
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 1024;

const maxmemFor = ({ N, r }) => 256 * N * r;

const derive = (password, salt, params) =>
  scrypt(password, salt, KEY_LENGTH, { ...params, maxmem: maxmemFor(params) });

async function hashPassword(password) {
  const salt = crypto.randomBytes(SALT_LENGTH);
  const hash = await derive(String(password), salt, PARAMS);
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("base64"), hash.toString("base64")].join("$");
}

function parseScrypt(stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return null;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  const isPowerOfTwo = Number.isInteger(N) && N > 1 && (N & (N - 1)) === 0;
  if (!isPowerOfTwo || N > 2 ** 20 || !Number.isInteger(r) || r < 1 || r > 32 || !Number.isInteger(p) || p < 1 || p > 16) {
    return null;
  }
  const salt = Buffer.from(parts[4], "base64");
  const hash = Buffer.from(parts[5], "base64");
  if (salt.length < 8 || hash.length !== KEY_LENGTH) return null;
  return { params: { N, r, p }, salt, hash };
}

// Hashes written by the first version of /api/auth/login: unsalted SHA-256 hex.
const isLegacySha256 = (stored) => /^[a-f0-9]{64}$/i.test(String(stored || ""));

let dummySalt = null;

// Checks a password against a stored hash. Always performs one scrypt
// derivation, even when there is no stored hash, so the response time does
// not reveal whether an account exists.
async function verifyPassword(password, stored) {
  const candidate = String(password);
  if (candidate.length > MAX_PASSWORD_LENGTH) return false;

  const parsed = parseScrypt(stored);
  if (!parsed) {
    dummySalt ||= crypto.randomBytes(SALT_LENGTH);
    await derive(candidate, dummySalt, PARAMS);
    if (!isLegacySha256(stored)) return false;
    const legacy = crypto.createHash("sha256").update(candidate).digest();
    return crypto.timingSafeEqual(legacy, Buffer.from(stored, "hex"));
  }

  const actual = await derive(candidate, parsed.salt, parsed.params);
  return crypto.timingSafeEqual(actual, parsed.hash);
}

// True when a stored hash should be replaced with one made by hashPassword.
function needsRehash(stored) {
  const parsed = parseScrypt(stored);
  if (!parsed) return true;
  return parsed.params.N !== PARAMS.N || parsed.params.r !== PARAMS.r || parsed.params.p !== PARAMS.p;
}

module.exports = {
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
  hashPassword,
  verifyPassword,
  needsRehash,
};
