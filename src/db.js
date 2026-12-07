const { Pool, types } = require('pg');

// Keep DATE columns as plain 'YYYY-MM-DD' strings (no time zone shifting).
types.setTypeParser(1082, (v) => v);

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DATABASE_URL is not set. On Railway, add DATABASE_URL=${{Postgres.DATABASE_URL}} to this service\'s Variables.');
  process.exit(1);
}

// Connections inside the hosting provider's private network (for example
// postgres.railway.internal) need no SSL. Public database addresses
// (Railway's *.rlwy.net, Render's *.render.com) use it. DATABASE_SSL=true forces it on.
const host = (() => {
  try { return new URL(connectionString).hostname; } catch { return ''; }
})();
const useSSL = process.env.DATABASE_SSL === 'true' || /(rlwy\.net|railway\.app|render\.com)$/.test(host);

const pool = new Pool({
  connectionString,
  ssl: useSSL ? { rejectUnauthorized: false } : false,
  max: 10,
});

pool.on('error', (err) => console.error('Postgres pool error:', err.message));

function query(text, params) {
  return pool.query(text, params);
}

// Run fn(client) inside a transaction. Rolls back if fn throws.
async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, tx };
