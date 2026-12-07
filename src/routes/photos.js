const express = require('express');
const db = require('../db');
const h = require('../helpers');
const { requirePerm } = require('../auth');

const { query, tx } = db;
const router = express.Router();

async function sendPhoto(req, res, next, column) {
  if (!/^\d+$/.test(req.params.id)) return next();
  const { rows } = await query(`SELECT mime, ${column} AS body FROM photos WHERE id = $1`, [req.params.id]);
  if (!rows[0]) return next();
  res.set('Content-Type', rows[0].mime);
  res.set('Cache-Control', 'private, max-age=604800, immutable');
  res.send(rows[0].body);
}

router.get('/:id', (req, res, next) => sendPhoto(req, res, next, 'data'));
router.get('/:id/thumb', (req, res, next) => sendPhoto(req, res, next, 'thumb'));

async function getPhoto(id) {
  if (!/^\d+$/.test(String(id))) return null;
  const { rows } = await query(
    `SELECT p.id, p.equipment_id, p.checkout_id, e.asset_tag, e.name
       FROM photos p LEFT JOIN equipment e ON e.id = p.equipment_id
      WHERE p.id = $1`,
    [id]
  );
  return rows[0] || null;
}

function back(photo) {
  if (photo.equipment_id) return `/equipment/${photo.equipment_id}#photos`;
  if (photo.checkout_id) return `/checkouts/${photo.checkout_id}`;
  return '/';
}

router.post('/:id/cover', requirePerm('edit'), async (req, res, next) => {
  const photo = await getPhoto(req.params.id);
  if (!photo || !photo.equipment_id) return next();
  await tx(async (c) => {
    await c.query('UPDATE photos SET is_cover = (id = $2) WHERE equipment_id = $1', [photo.equipment_id, photo.id]);
  });
  h.flash(req, 'success', 'Main photo changed.');
  res.redirect(back(photo));
});

router.post('/:id/delete', requirePerm('edit'), async (req, res, next) => {
  const photo = await getPhoto(req.params.id);
  if (!photo) return next();
  await tx(async (c) => {
    await c.query('DELETE FROM photos WHERE id = $1', [photo.id]);
    await h.logActivity(c, {
      userId: req.user.id, action: 'photo.delete',
      equipmentId: photo.equipment_id, checkoutId: photo.checkout_id,
      summary: photo.asset_tag
        ? `Deleted a photo of ${photo.asset_tag} ${photo.name}`
        : `Deleted a hand-over photo from ${h.checkoutRef(photo.checkout_id)}`,
    });
  });
  h.flash(req, 'success', 'Photo deleted.');
  res.redirect(back(photo));
});

module.exports = router;
