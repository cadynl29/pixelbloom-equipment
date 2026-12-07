const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { query } = require('../db');
const { logActivity, safeNext } = require('../helpers');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: (req, res) => res.status(429).render('login', {
    title: 'Sign in', next: req.body.next || '', email: req.body.email || '',
    error: 'Too many sign-in attempts. Wait 15 minutes and try again.',
  }),
});

// Used when the email is unknown, so failed sign-ins take the same time either way.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

router.get('/login', (req, res) => {
  if (req.user) return res.redirect('/');
  res.render('login', { title: 'Sign in', next: req.query.next || '', email: '', error: null });
});

router.post('/login', loginLimiter, async (req, res, next) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const { rows } = await query('SELECT * FROM users WHERE email = $1', [email]);
  const user = rows[0];
  const match = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);

  if (!user || !match || !user.active) {
    return res.status(401).render('login', {
      title: 'Sign in', next: req.body.next || '', email,
      error: user && match && !user.active
        ? 'This login has been switched off. Ask an administrator to turn it back on.'
        : 'That email and password don’t match. Check both and try again.',
    });
  }

  req.session.regenerate(async (err) => {
    if (err) return next(err);
    req.session.userId = user.id;
    try {
      await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
      await logActivity({ query }, { userId: user.id, action: 'login', summary: 'Signed in' });
    } catch (e) {
      return next(e);
    }
    req.session.save(() => res.redirect(safeNext(req.body.next)));
  });
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('pb.sid');
    res.redirect('/login');
  });
});

module.exports = router;
