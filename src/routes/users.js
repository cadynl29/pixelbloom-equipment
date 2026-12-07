const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const h = require('../helpers');
const { requirePerm } = require('../auth');

const { query, tx } = db;
const router = express.Router();
router.use(requirePerm('manage_users'));

const ROLE_VALUES = h.ROLES.map((r) => r.value);

function readForm(body) {
  return {
    name: h.clean(body.name, 120),
    email: (h.clean(body.email, 160) || '').toLowerCase(),
    title: h.clean(body.title, 80),
    role: ROLE_VALUES.includes(body.role) ? body.role : 'viewer',
    active: body.active === '1',
  };
}

function validEmail(e) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

async function getUser(id) {
  if (!/^\d+$/.test(String(id))) return null;
  const { rows } = await query('SELECT * FROM users WHERE id = $1', [id]);
  return rows[0] || null;
}

function renderForm(res, { person, error = null, isNew }) {
  res.status(error ? 422 : 200).render('users/form', {
    title: isNew ? 'Add a person' : `Edit ${person.name}`,
    section: 'users',
    person,
    error,
    isNew,
  });
}

router.get('/', async (req, res) => {
  const { rows } = await query(
    `SELECT u.*, (SELECT count(*)::int FROM activity a WHERE a.user_id = u.id AND a.action <> 'login') AS actions
       FROM users u ORDER BY u.active DESC, u.role, u.name`
  );
  res.render('users/index', { title: 'People and logins', section: 'users', people: rows });
});

router.get('/new', (req, res) => {
  renderForm(res, { person: { role: 'manager', active: true }, isNew: true });
});

router.post('/', async (req, res) => {
  const f = readForm(req.body);
  const password = String(req.body.password || '');
  let error = null;
  if (!f.name) error = 'Enter the person’s name.';
  else if (!validEmail(f.email)) error = 'Enter a valid email address. It is what they type to sign in.';
  else if (password.length < 8) error = 'The temporary password must be at least 8 characters.';
  if (error) return renderForm(res, { person: f, error, isNew: true });

  try {
    const hash = await bcrypt.hash(password, 12);
    await tx(async (c) => {
      await c.query(
        `INSERT INTO users (name, email, title, password_hash, role, must_change_password)
         VALUES ($1, $2, $3, $4, $5, true)`,
        [f.name, f.email, f.title, hash, f.role]
      );
      await h.logActivity(c, {
        userId: req.user.id, action: 'user.add',
        summary: `Created a login for ${f.name} (${h.roleLabel(f.role).toLowerCase()})`,
      });
    });
  } catch (err) {
    if (err.code === '23505') return renderForm(res, { person: f, error: 'Someone already has a login with that email.', isNew: true });
    throw err;
  }
  h.flash(req, 'success', `Login created for ${f.name}. Give them their email and temporary password; they’ll choose a new password when they first sign in.`);
  res.redirect('/users');
});

router.get('/:id/edit', async (req, res, next) => {
  const person = await getUser(req.params.id);
  if (!person) return next();
  renderForm(res, { person, isNew: false });
});

router.post('/:id', async (req, res, next) => {
  const person = await getUser(req.params.id);
  if (!person) return next();
  const f = readForm(req.body);
  const isSelf = person.id === req.user.id;
  if (isSelf) { f.role = person.role; f.active = true; } // you can't lock yourself out

  let error = null;
  if (!f.name) error = 'Enter the person’s name.';
  else if (!validEmail(f.email)) error = 'Enter a valid email address.';
  if (error) return renderForm(res, { person: { ...person, ...f }, error, isNew: false });

  try {
    await tx(async (c) => {
      await c.query(
        'UPDATE users SET name = $2, email = $3, title = $4, role = $5, active = $6 WHERE id = $1',
        [person.id, f.name, f.email, f.title, f.role, f.active]
      );
      const changes = [];
      if (f.role !== person.role) changes.push(`role to ${h.roleLabel(f.role).toLowerCase()}`);
      if (f.active !== person.active) changes.push(f.active ? 'login switched on' : 'login switched off');
      await h.logActivity(c, {
        userId: req.user.id, action: 'user.edit',
        summary: `Updated ${f.name}’s login${changes.length ? ': ' + changes.join(', ') : ''}`,
      });
    });
  } catch (err) {
    if (err.code === '23505') return renderForm(res, { person: { ...person, ...f }, error: 'Someone else already uses that email.', isNew: false });
    throw err;
  }
  if (!f.active) await query(`DELETE FROM user_sessions WHERE (sess -> 'userId')::text = $1`, [String(person.id)]).catch(() => {});
  h.flash(req, 'success', `${f.name}’s login updated.`);
  res.redirect('/users');
});

router.post('/:id/password', async (req, res, next) => {
  const person = await getUser(req.params.id);
  if (!person) return next();
  const password = String(req.body.password || '');
  if (password.length < 8) {
    h.flash(req, 'error', 'The temporary password must be at least 8 characters.');
    return res.redirect(`/users/${person.id}/edit`);
  }
  const hash = await bcrypt.hash(password, 12);
  await tx(async (c) => {
    await c.query('UPDATE users SET password_hash = $2, must_change_password = true WHERE id = $1', [person.id, hash]);
    await h.logActivity(c, { userId: req.user.id, action: 'user.password', summary: `Reset the password for ${person.name}` });
  });
  h.flash(req, 'success', `Password reset. ${person.name} will be asked to choose a new one at next sign-in.`);
  res.redirect('/users');
});

module.exports = router;
