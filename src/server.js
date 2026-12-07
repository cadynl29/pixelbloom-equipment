require('dotenv').config({ quiet: true });
process.env.TZ = process.env.APP_TIMEZONE || process.env.TZ || 'Africa/Accra';

const path = require('path');
const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const helmet = require('helmet');
const compression = require('compression');

const { pool, query } = require('./db');
const { migrate, ensureAdmin, sessionSecret, waitForDatabase } = require('./migrate');
const h = require('./helpers');
const icons = require('./icons');
const { loadUser, requireLogin, sameOrigin } = require('./auth');

const isProd = process.env.NODE_ENV === 'production';
const PORT = process.env.PORT || 3000;

const app = express();
app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));
app.disable('x-powered-by');

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      fontSrc: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: isProd ? [] : null,
    },
  },
  hsts: isProd,
  referrerPolicy: { policy: 'same-origin' },
}));
app.use(compression());

const assetVersion = Date.now().toString(36);
app.use('/static', express.static(path.join(__dirname, '..', 'public'), { maxAge: isProd ? '7d' : 0 }));
const fontDir = (pkg) => path.join(path.dirname(require.resolve(`${pkg}/package.json`)), 'files');
app.use('/fonts/barlow', express.static(fontDir('@fontsource/barlow'), { maxAge: '30d', immutable: true }));
app.use('/fonts/barlow-condensed', express.static(fontDir('@fontsource/barlow-condensed'), { maxAge: '30d', immutable: true }));

app.get('/favicon.ico', (req, res) => res.redirect(301, '/static/favicon.svg'));
app.get('/robots.txt', (req, res) => res.type('text').send('User-agent: *\nDisallow: /\n'));

app.get('/healthz', async (req, res) => {
  try {
    await query('SELECT 1');
    res.type('text').send('ok');
  } catch {
    res.status(503).type('text').send('database unavailable');
  }
});

app.use(express.urlencoded({ extended: false, limit: '300kb' }));
// The session middleware is created at start-up, once the signing secret is
// known (from SESSION_SECRET, or generated once and kept in the database).
let sessionMiddleware = null;
app.use((req, res, next) => sessionMiddleware(req, res, next));
app.use(sameOrigin);
app.use(loadUser);

// Values every page can use.
app.use((req, res, next) => {
  // Hand the one-time message to the next page that is actually rendered,
  // so image and other background requests can't swallow it.
  res.locals.flash = null;
  const render = res.render.bind(res);
  res.render = (view, options, callback) => {
    const dest = req.get('sec-fetch-dest');
    if (req.session && req.session.flash && (!dest || dest === 'document')) {
      res.locals.flash = req.session.flash;
      delete req.session.flash;
    }
    return render(view, options, callback);
  };
  res.locals.user = req.user;
  res.locals.can = (perm) => h.can(req.user, perm);
  res.locals.path = req.path;
  res.locals.assetVersion = assetVersion;
  res.locals.h = h;
  res.locals.icon = icons.icon;
  res.locals.mark = icons.mark;
  res.locals.section = '';
  next();
});

app.use('/', require('./routes/auth'));
app.use(requireLogin);
app.use('/', require('./routes/dashboard'));
app.use('/equipment', require('./routes/equipment'));
app.use('/checkouts', require('./routes/checkouts'));
app.use('/photos', require('./routes/photos'));
app.use('/activity', require('./routes/activity'));
app.use('/users', require('./routes/users'));
app.use('/account', require('./routes/account'));
app.use('/export', require('./routes/export'));

app.use((req, res) => {
  if (!req.accepts('html')) return res.status(404).end();
  res.status(404).render('error', {
    title: 'Not found',
    heading: 'That page doesn’t exist',
    message: 'The link may be out of date, or the item may have been removed.',
  });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return;
  res.status(err.status || 500).render('error', {
    title: 'Something went wrong',
    heading: 'Something went wrong',
    message: err.userFacing ? err.message : 'The server hit an error. Try again, and if it keeps happening, tell the administrator what you were doing.',
  });
});

async function start() {
  await waitForDatabase();
  await migrate();
  await ensureAdmin();
  sessionMiddleware = session({
    store: new PgSession({ pool, tableName: 'user_sessions', createTableIfMissing: true }),
    name: 'pb.sid',
    secret: await sessionSecret(),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: 7 * 24 * 3600 * 1000 },
  });
  app.listen(PORT, () => console.log(`Pixel Bloom Equipment running on port ${PORT} (time zone ${process.env.TZ})`));
}

start().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
