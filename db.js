const fs = require("node:fs");
const mysql = require("mysql2/promise");

let pool = null;

// MySQL 8's caching_sha2_password needs the server's RSA public key when the
// connection is not TLS. Point DB_SERVER_PUBLIC_KEY_FILE at the server's
// public_key.pem (in its data directory) so the key comes from a trusted file
// rather than over the network.
function readServerPublicKey() {
  const file = process.env.DB_SERVER_PUBLIC_KEY_FILE;
  return file ? fs.readFileSync(file, "utf8") : undefined;
}

function isConfigured() {
  return Boolean(process.env.DB_HOST && process.env.DB_USER && process.env.DB_NAME);
}

function getPool() {
  if (!isConfigured()) {
    return null;
  }
  if (!pool) {
    pool = mysql.createPool({
      host: process.env.DB_HOST || "127.0.0.1",
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD || "",
      database: process.env.DB_NAME,
      serverPublicKey: readServerPublicKey(),
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
    });
  }
  return pool;
}

async function ping() {
  const activePool = getPool();
  if (!activePool) {
    return { connected: false, reason: "DB_HOST, DB_USER, or DB_NAME not set in .env" };
  }
  const [rows] = await activePool.query("SELECT 1 AS ok");
  return { connected: rows?.[0]?.ok === 1, database: process.env.DB_NAME };
}

module.exports = {
  isConfigured,
  getPool,
  ping,
};
