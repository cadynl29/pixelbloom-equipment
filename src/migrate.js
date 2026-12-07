const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const bcrypt = require('bcryptjs');
const { query } = require('./db');

// On first deploy the database can still be starting up; keep trying for a minute.
async function waitForDatabase(attempts = 20, delayMs = 3000) {
  for (let i = 1; ; i++) {
    try {
      await query('SELECT 1');
      return;
    } catch (err) {
      if (i >= attempts) throw err;
      console.log(`Waiting for the database (${err.code || err.message})...`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

async function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await query(sql);
}

// Creates the first administrator (the CEO) from environment variables,
// but only while the users table is empty.
async function ensureAdmin() {
  const { rows } = await query('SELECT count(*)::int AS n FROM users');
  if (rows[0].n > 0) return;

  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || '');
  const name = String(process.env.ADMIN_NAME || 'Administrator').trim();

  if (!email || !password) {
    console.warn('No user accounts exist yet. Set ADMIN_EMAIL and ADMIN_PASSWORD, then restart, to create the first administrator.');
    return;
  }
  if (password.length < 8) {
    console.warn('ADMIN_PASSWORD must be at least 8 characters. First administrator not created.');
    return;
  }

  const hash = await bcrypt.hash(password, 12);
  await query(
    `INSERT INTO users (name, email, title, password_hash, role)
     VALUES ($1, $2, $3, $4, 'admin')`,
    [name, email, process.env.ADMIN_TITLE || 'CEO', hash]
  );
  console.log(`Created first administrator account for ${email}.`);
}

// Secret used to sign login cookies. Uses SESSION_SECRET if set; otherwise
// generates one the first time and keeps it in the database, so logins
// survive restarts and redeploys without any extra setup.
async function sessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const generated = crypto.randomBytes(48).toString('hex');
  await query(
    `INSERT INTO app_settings (key, value) VALUES ('session_secret', $1) ON CONFLICT (key) DO NOTHING`,
    [generated]
  );
  const { rows } = await query(`SELECT value FROM app_settings WHERE key = 'session_secret'`);
  return rows[0].value;
}

module.exports = { migrate, ensureAdmin, sessionSecret, waitForDatabase };
