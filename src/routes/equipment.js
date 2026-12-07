const express = require('express');
const db = require('../db');
const h = require('../helpers');
const { requirePerm } = require('../auth');
const { upload, withUploads, processImages, savePhoto } = require('../images');

const { query, tx } = db;
const router = express.Router();
const PREFIX = (process.env.ASSET_TAG_PREFIX || 'PB').toUpperCase();

const COVER_ORDER = `p.is_cover DESC, (p.context = 'general') DESC, p.id ASC`;

async function categories() {
  const { rows } = await query('SELECT DISTINCT category FROM equipment ORDER BY category');
  return [...new Set([...h.DEFAULT_CATEGORIES, ...rows.map((r) => r.category)])];
}

async function nextTag(client) {
  for (let i = 0; i < 1000; i++) {
    const { rows } = await client.query(`SELECT nextval('asset_tag_seq') AS n`);
    const tag = `${PREFIX}-${String(rows[0].n).padStart(4, '0')}`;
    const taken = await client.query('SELECT 1 FROM equipment WHERE asset_tag = $1', [tag]);
    if (!taken.rowCount) return tag;
  }
  throw new Error('Could not find a free asset tag');
}

function readForm(body) {
  const tag = h.clean(body.asset_tag, 40);
  return {
    name: h.clean(body.name, 120),
    asset_tag: tag ? tag.toUpperCase().replace(/\s+/g, '-') : null,
    category: h.clean(body.category, 60) || 'Other',
    brand: h.clean(body.brand, 80),
    model: h.clean(body.model, 80),
    serial_number: h.clean(body.serial_number, 80),
    location: h.clean(body.location, 120),
    purchase_date: h.clean(body.purchase_date, 10),
    purchase_price: h.clean(body.purchase_price, 20),
    notes: h.clean(body.notes, 2000),
    condition: h.CONDITION_VALUES.includes(body.condition) ? body.condition : 'good',
  };
}

function validate(f) {
  if (!f.name) return 'Give the equipment a name, for example “Sony FX3 camera body”.';
  if (f.purchase_date && !/^\d{4}-\d{2}-\d{2}$/.test(f.purchase_date)) return 'The purchase date isn’t a valid date.';
  if (f.purchase_price) {
    const n = Number(String(f.purchase_price).replace(/[,\s]|GH₵|GHS|₵/gi, ''));
    if (!Number.isFinite(n) || n < 0) return 'Enter the purchase price as a number, like 12500.';
    f.purchase_price = n.toFixed(2);
  }
  return null;
}

async function renderForm(res, { item, error = null, isNew }) {
  res.status(error ? 422 : 200).render('equipment/form', {
    title: isNew ? 'Add equipment' : `Edit ${item.asset_tag}`,
    section: 'equipment',
    item,
    error,
    isNew,
    categories: await categories(),
  });
}

async function getItem(id) {
  if (!/^\d+$/.test(String(id))) return null;
  const { rows } = await query('SELECT * FROM equipment WHERE id = $1', [id]);
  return rows[0] || null;
}

// ---------- List ----------
router.get('/', async (req, res) => {
  const q = h.clean(req.query.q, 100);
  const category = h.clean(req.query.category, 60);
  const status = h.clean(req.query.status, 20) || '';
  const condition = h.clean(req.query.condition, 20);
  const where = [];
  const params = [];
  const add = (v) => { params.push(v); return `$${params.length}`; };

  if (q) {
    const p = add(`%${q}%`);
    where.push(`(e.name ILIKE ${p} OR e.asset_tag ILIKE ${p} OR e.brand ILIKE ${p} OR e.model ILIKE ${p}
                 OR e.serial_number ILIKE ${p} OR e.location ILIKE ${p} OR oc.borrower_name ILIKE ${p})`);
  }
  if (category) where.push(`e.category = ${add(category)}`);
  if (status === 'overdue') where.push('oc.due_at < now()');
  else if (['available', 'out', 'repair', 'retired'].includes(status)) where.push(`e.status = ${add(status)}`);
  else if (status !== 'all') where.push(`e.status <> 'retired'`);
  if (condition && h.CONDITION_VALUES.includes(condition)) where.push(`e.condition = ${add(condition)}`);

  const { rows } = await query(
    `SELECT e.*,
            (SELECT p.id FROM photos p WHERE p.equipment_id = e.id ORDER BY ${COVER_ORDER} LIMIT 1) AS photo_id,
            oc.checkout_id, oc.borrower_name, oc.due_at
       FROM equipment e
       LEFT JOIN LATERAL (
         SELECT c.id AS checkout_id, c.borrower_name, c.due_at
           FROM checkout_items ci JOIN checkouts c ON c.id = ci.checkout_id
          WHERE ci.equipment_id = e.id AND ci.returned_at IS NULL
          LIMIT 1
       ) oc ON true
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY e.asset_tag
      LIMIT 2000`,
    params
  );
  const total = await query(`SELECT count(*)::int AS n FROM equipment WHERE status <> 'retired'`);

  res.render('equipment/index', {
    title: 'Equipment',
    section: 'equipment',
    items: rows,
    total: total.rows[0].n,
    filters: { q: q || '', category: category || '', status, condition: condition || '' },
    filtered: Boolean(q || category || status || condition),
    categories: await categories(),
  });
});

// ---------- Add ----------
router.get('/new', requirePerm('edit'), async (req, res) => {
  await renderForm(res, { item: { condition: 'good', category: '' }, isNew: true });
});

router.post('/', requirePerm('edit'), withUploads(upload.array('photos', 12)), async (req, res) => {
  const f = readForm(req.body);
  const error = validate(f);
  if (error) return renderForm(res, { item: f, error, isNew: true });

  let images;
  try {
    images = await processImages(req.files);
  } catch (err) {
    if (err.userFacing) return renderForm(res, { item: f, error: err.message, isNew: true });
    throw err;
  }

  let created;
  try {
    created = await tx(async (c) => {
      const tag = f.asset_tag || await nextTag(c);
      const { rows } = await c.query(
        `INSERT INTO equipment (asset_tag, name, category, brand, model, serial_number, condition,
                                location, purchase_date, purchase_price, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING id, asset_tag`,
        [tag, f.name, f.category, f.brand, f.model, f.serial_number, f.condition,
          f.location, f.purchase_date, f.purchase_price, f.notes, req.user.id]
      );
      const eq = rows[0];
      await c.query(
        `INSERT INTO condition_logs (equipment_id, condition, note, source, logged_by)
         VALUES ($1, $2, 'Added to inventory', 'added', $3)`,
        [eq.id, f.condition, req.user.id]
      );
      for (const img of images) {
        await savePhoto(c, img, { equipmentId: eq.id, context: 'general', userId: req.user.id });
      }
      await h.logActivity(c, {
        userId: req.user.id, action: 'equipment.add', equipmentId: eq.id,
        summary: `Added ${eq.asset_tag} ${f.name} to the inventory`,
      });
      return eq;
    });
  } catch (err) {
    if (err.code === '23505') {
      return renderForm(res, {
        item: f, isNew: true,
        error: `Asset tag ${f.asset_tag} is already on another item. Change it, or leave it blank to get the next free tag. Choose your photos again before saving.`,
      });
    }
    throw err;
  }

  h.flash(req, 'success', `${created.asset_tag} added. Write or stick this tag on the equipment.`);
  res.redirect(`/equipment/${created.id}`);
});

// ---------- Detail ----------
router.get('/:id', async (req, res, next) => {
  const item = await getItem(req.params.id);
  if (!item) return next();
  const id = item.id;

  const [photos, current, conditions, history, createdBy] = await Promise.all([
    query(
      `SELECT p.id, p.context, p.caption, p.is_cover, p.created_at, p.checkout_id, u.name AS uploaded_by_name
         FROM photos p LEFT JOIN users u ON u.id = p.uploaded_by
        WHERE p.equipment_id = $1
        ORDER BY ${COVER_ORDER}`,
      [id]
    ),
    query(
      `SELECT ci.*, c.borrower_name, c.borrower_phone, c.purpose, c.checked_out_at, c.due_at
         FROM checkout_items ci JOIN checkouts c ON c.id = ci.checkout_id
        WHERE ci.equipment_id = $1 AND ci.returned_at IS NULL`,
      [id]
    ),
    query(
      `SELECT cl.*, u.name AS user_name, c.borrower_name
         FROM condition_logs cl
         LEFT JOIN users u ON u.id = cl.logged_by
         LEFT JOIN checkouts c ON c.id = cl.checkout_id
        WHERE cl.equipment_id = $1
        ORDER BY cl.created_at DESC, cl.id DESC
        LIMIT 60`,
      [id]
    ),
    query(
      `SELECT ci.*, c.borrower_name, c.purpose, c.checked_out_at, c.due_at, ru.name AS received_by_name
         FROM checkout_items ci
         JOIN checkouts c ON c.id = ci.checkout_id
         LEFT JOIN users ru ON ru.id = ci.received_by
        WHERE ci.equipment_id = $1
        ORDER BY c.checked_out_at DESC
        LIMIT 60`,
      [id]
    ),
    item.created_by ? query('SELECT name FROM users WHERE id = $1', [item.created_by]) : { rows: [] },
  ]);

  const cover = photos.rows[0] || null;
  const gallery = [...photos.rows].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  res.render('equipment/show', {
    title: `${item.asset_tag} ${item.name}`,
    section: 'equipment',
    item,
    cover,
    gallery,
    current: current.rows[0] || null,
    conditions: conditions.rows,
    history: history.rows,
    createdByName: createdBy.rows[0] ? createdBy.rows[0].name : null,
  });
});

// ---------- Edit details ----------
router.get('/:id/edit', requirePerm('edit'), async (req, res, next) => {
  const item = await getItem(req.params.id);
  if (!item) return next();
  await renderForm(res, { item, isNew: false });
});

router.post('/:id', requirePerm('edit'), async (req, res, next) => {
  const item = await getItem(req.params.id);
  if (!item) return next();
  const f = readForm(req.body);
  f.id = item.id;
  f.condition = item.condition; // condition changes go through "Record condition" so history is kept
  if (!f.asset_tag) f.asset_tag = item.asset_tag;
  const error = validate(f);
  if (error) return renderForm(res, { item: { ...item, ...f }, error, isNew: false });

  try {
    await tx(async (c) => {
      await c.query(
        `UPDATE equipment SET asset_tag = $2, name = $3, category = $4, brand = $5, model = $6,
                serial_number = $7, location = $8, purchase_date = $9, purchase_price = $10,
                notes = $11, updated_at = now()
          WHERE id = $1`,
        [item.id, f.asset_tag, f.name, f.category, f.brand, f.model, f.serial_number,
          f.location, f.purchase_date, f.purchase_price, f.notes]
      );
      await h.logActivity(c, {
        userId: req.user.id, action: 'equipment.edit', equipmentId: item.id,
        summary: `Edited the details of ${f.asset_tag} ${f.name}`,
      });
    });
  } catch (err) {
    if (err.code === '23505') {
      return renderForm(res, { item: { ...item, ...f }, isNew: false, error: `Asset tag ${f.asset_tag} is already on another item.` });
    }
    throw err;
  }
  h.flash(req, 'success', 'Details saved.');
  res.redirect(`/equipment/${item.id}`);
});

// ---------- Record condition ----------
router.post('/:id/condition', requirePerm('edit'), withUploads(upload.array('photos', 12)), async (req, res, next) => {
  const item = await getItem(req.params.id);
  if (!item) return next();
  const condition = h.CONDITION_VALUES.includes(req.body.condition) ? req.body.condition : null;
  if (!condition) {
    h.flash(req, 'error', 'Choose the condition before saving.');
    return res.redirect(`/equipment/${item.id}#condition`);
  }
  const note = h.clean(req.body.note, 1000);
  const toRepair = req.body.to_repair === '1' && item.status === 'available';

  let images;
  try {
    images = await processImages(req.files);
  } catch (err) {
    if (!err.userFacing) throw err;
    h.flash(req, 'error', err.message);
    return res.redirect(`/equipment/${item.id}#condition`);
  }

  await tx(async (c) => {
    await c.query(
      `UPDATE equipment
          SET condition = $2, status = CASE WHEN $3 THEN 'repair' ELSE status END, updated_at = now()
        WHERE id = $1`,
      [item.id, condition, toRepair]
    );
    await c.query(
      `INSERT INTO condition_logs (equipment_id, condition, note, source, logged_by)
       VALUES ($1, $2, $3, 'manual', $4)`,
      [item.id, condition, note, req.user.id]
    );
    for (const img of images) {
      await savePhoto(c, img, { equipmentId: item.id, context: 'condition', caption: note, userId: req.user.id });
    }
    let summary = `Recorded ${item.asset_tag} ${item.name} as ${h.conditionLabel(condition).toLowerCase()}`;
    if (note) summary += `: ${note}`;
    if (toRepair) summary += ' (moved to repair)';
    await h.logActivity(c, { userId: req.user.id, action: 'equipment.condition', equipmentId: item.id, summary });
  });

  h.flash(req, 'success', 'Condition recorded.');
  res.redirect(`/equipment/${item.id}#condition`);
});

// ---------- Status (available / repair / retired) ----------
router.post('/:id/status', requirePerm('edit'), async (req, res, next) => {
  const item = await getItem(req.params.id);
  if (!item) return next();
  const status = req.body.status;
  if (!['available', 'repair', 'retired'].includes(status)) return res.redirect(`/equipment/${item.id}`);
  if (item.status === 'out') {
    h.flash(req, 'error', `${item.asset_tag} is checked out. Receive it back before changing its status.`);
    return res.redirect(`/equipment/${item.id}`);
  }
  await tx(async (c) => {
    await c.query('UPDATE equipment SET status = $2, updated_at = now() WHERE id = $1', [item.id, status]);
    const words = { available: 'available again', repair: 'in repair', retired: 'retired' };
    await h.logActivity(c, {
      userId: req.user.id, action: 'equipment.status', equipmentId: item.id,
      summary: `Marked ${item.asset_tag} ${item.name} as ${words[status]}`,
    });
  });
  h.flash(req, 'success', `${item.asset_tag} is now ${h.statusLabel(status).toLowerCase()}.`);
  res.redirect(`/equipment/${item.id}`);
});

// ---------- Photos ----------
router.post('/:id/photos', requirePerm('edit'), withUploads(upload.array('photos', 12)), async (req, res, next) => {
  const item = await getItem(req.params.id);
  if (!item) return next();
  if (!req.files || !req.files.length) {
    h.flash(req, 'error', 'Choose at least one photo to upload.');
    return res.redirect(`/equipment/${item.id}#photos`);
  }
  let images;
  try {
    images = await processImages(req.files);
  } catch (err) {
    if (!err.userFacing) throw err;
    h.flash(req, 'error', err.message);
    return res.redirect(`/equipment/${item.id}#photos`);
  }
  const caption = h.clean(req.body.caption, 200);
  await tx(async (c) => {
    for (const img of images) {
      await savePhoto(c, img, { equipmentId: item.id, context: 'general', caption, userId: req.user.id });
    }
    await h.logActivity(c, {
      userId: req.user.id, action: 'photo.add', equipmentId: item.id,
      summary: `Added ${h.plural(images.length, 'photo')} of ${item.asset_tag} ${item.name}`,
    });
  });
  h.flash(req, 'success', `${h.plural(images.length, 'photo')} added.`);
  res.redirect(`/equipment/${item.id}#photos`);
});

// ---------- Delete (administrators only) ----------
router.post('/:id/delete', requirePerm('delete'), async (req, res, next) => {
  const item = await getItem(req.params.id);
  if (!item) return next();
  const used = await query('SELECT 1 FROM checkout_items WHERE equipment_id = $1 LIMIT 1', [item.id]);
  if (used.rowCount) {
    h.flash(req, 'error', `${item.asset_tag} has borrowing history, so it can’t be deleted. Mark it as retired instead to keep the record.`);
    return res.redirect(`/equipment/${item.id}`);
  }
  await tx(async (c) => {
    await c.query('DELETE FROM equipment WHERE id = $1', [item.id]);
    await h.logActivity(c, {
      userId: req.user.id, action: 'equipment.delete',
      summary: `Deleted ${item.asset_tag} ${item.name} from the inventory`,
    });
  });
  h.flash(req, 'success', `${item.asset_tag} deleted.`);
  res.redirect('/equipment');
});

module.exports = router;
