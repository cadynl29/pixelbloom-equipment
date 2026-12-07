const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const h = require('../helpers');

const { query, tx } = db;
const router = express.Router();

router.get('/', (req, res) => {
  res.render('account', { title: 'Your account', section: 'account', error: null });
});

router.post('/password', async (req, res) => {
  const current = String(req.body.current_password || '');
  const next = String(req.body.new_password || '');
  const confirm = String(req.body.confirm_password || '');
  const { rows } = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);

  let error = null;
  if (!(await bcrypt.compare(current, rows[0].password_hash))) error = 'Your current password is not right.';
  else if (next.length < 8) error = 'Choose a new password of at least 8 characters.';
  else if (next !== confirm) error = 'The two new passwords don’t match.';
  else if (next === current) error = 'Choose a password different from the current one.';
  if (error) return res.status(422).render('account', { title: 'Your account', section: 'account', error });

  const hash = await bcrypt.hash(next, 12);
  await tx(async (c) => {
    await c.query('UPDATE users SET password_hash = $2, must_change_password = false WHERE id = $1', [req.user.id, hash]);
    await h.logActivity(c, { userId: req.user.id, action: 'user.own_password', summary: 'Changed their password' });
  });
  h.flash(req, 'success', 'Password changed.');
  res.redirect(req.user.must_change_password ? '/' : '/account');
});

module.exports = router;
