const { query } = require('./db');
const { can } = require('./helpers');

// Loads the signed-in user on every request, so role changes and
// deactivations take effect immediately.
async function loadUser(req, res, next) {
  req.user = null;
  const id = req.session && req.session.userId;
  if (!id) return next();
  const { rows } = await query(
    'SELECT id, name, email, title, role, active, must_change_password FROM users WHERE id = $1',
    [id]
  );
  const user = rows[0];
  if (!user || !user.active) {
    return req.session.destroy(() => res.redirect('/login'));
  }
  req.user = user;
  next();
}

function requireLogin(req, res, next) {
  if (!req.user) {
    if (req.method === 'GET') return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
    return res.redirect('/login');
  }
  // New accounts must replace their temporary password first.
  if (req.user.must_change_password && !['/account', '/account/password', '/logout'].includes(req.path)) {
    return res.redirect('/account');
  }
  next();
}

function requirePerm(perm) {
  return (req, res, next) => {
    if (can(req.user, perm)) return next();
    res.status(403).render('error', {
      title: 'Not allowed',
      heading: 'Your login can’t do that',
      message: req.user && req.user.role === 'viewer'
        ? 'You have a view-only login. You can see everything, but changes are made by the equipment manager or an administrator.'
        : 'Only an administrator can do this.',
    });
  };
}

// Blocks form posts that come from other websites.
function sameOrigin(req, res, next) {
  if (req.method !== 'POST') return next();
  const origin = req.get('origin');
  const source = (origin && origin !== 'null' ? origin : null) || req.get('referer');
  if (!source) return next(); // some privacy settings strip both; the SameSite cookie still protects us
  let sourceHost;
  try { sourceHost = new URL(source).host; } catch { sourceHost = null; }
  if (sourceHost && sourceHost === req.get('host')) return next();
  res.status(403).send('This form was sent from another website and has been blocked.');
}

module.exports = { loadUser, requireLogin, requirePerm, sameOrigin };
