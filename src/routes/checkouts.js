const express = require('express');
const db = require('../db');
const h = require('../helpers');
const { requirePerm } = require('../auth');
const { upload, withUploads, processImages, savePhoto } = require('../images');

const { query, tx } = db;
const router = express.Router();
const PAGE_SIZE = 40;

async function getCheckout(id) {
  if (!/^\d+$/.test(String(id))) return null;
  const { rows } = await query(
    `SELECT c.*, u.name AS created_by_name
       FROM checkouts c LEFT JOIN users u ON u.id = c.created_by
      WHERE c.id = $1`,
    [id]
  );
  return rows[0] || null;
}

// ---------- List ----------
router.get('/', async (req, res) => {
  const view = ['open', 'overdue', 'returned', 'all'].includes(req.query.view) ? req.query.view : 'open';
  const q = h.clean(req.query.q, 100);
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const params = [];
  const where = [];
  if (q) {
    params.push(`%${q}%`);
    where.push(`(c.borrower_name ILIKE $1 OR c.purpose ILIKE $1 OR c.borrower_phone ILIKE $1
                 OR EXISTS (SELECT 1 FROM checkout_items ci2 JOIN equipment e2 ON e2.id = ci2.equipment_id
                             WHERE ci2.checkout_id = c.id AND (e2.asset_tag ILIKE $1 OR e2.name ILIKE $1)))`);
  }
  const having = {
    open: 'count(*) FILTER (WHERE ci.returned_at IS NULL) > 0',
    overdue: 'count(*) FILTER (WHERE ci.returned_at IS NULL) > 0 AND c.due_at < now()',
    returned: 'count(*) FILTER (WHERE ci.returned_at IS NULL) = 0',
    all: 'true',
  }[view];

  const { rows } = await query(
    `SELECT c.*, u.name AS created_by_name,
            count(*)::int AS item_count,
            (count(*) FILTER (WHERE ci.returned_at IS NULL))::int AS open_count,
            max(ci.returned_at) AS last_returned_at,
            bool_or(ci.condition_in IN ('damaged', 'broken')) AS came_back_damaged,
            json_agg(json_build_object('tag', e.asset_tag, 'name', e.name, 'returned', ci.returned_at IS NOT NULL)
                     ORDER BY e.asset_tag) AS items
       FROM checkouts c
       JOIN checkout_items ci ON ci.checkout_id = c.id
       JOIN equipment e ON e.id = ci.equipment_id
       LEFT JOIN users u ON u.id = c.created_by
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      GROUP BY c.id, u.name
     HAVING ${having}
      ORDER BY ${view === 'open' || view === 'overdue' ? 'c.due_at IS NULL, c.due_at ASC' : 'c.checked_out_at DESC'}
      LIMIT ${PAGE_SIZE + 1} OFFSET ${(page - 1) * PAGE_SIZE}`,
    params
  );

  const counts = await query(
    `SELECT count(*) FILTER (WHERE open_n > 0)::int AS open,
            count(*) FILTER (WHERE open_n > 0 AND due_at < now())::int AS overdue
       FROM (SELECT c.id, c.due_at, count(*) FILTER (WHERE ci.returned_at IS NULL) AS open_n
               FROM checkouts c JOIN checkout_items ci ON ci.checkout_id = c.id
              GROUP BY c.id) t`
  );

  res.render('checkouts/index', {
    title: 'Checkouts',
    section: 'checkouts',
    view,
    q: q || '',
    page,
    hasMore: rows.length > PAGE_SIZE,
    checkouts: rows.slice(0, PAGE_SIZE),
    counts: counts.rows[0],
  });
});

// ---------- New checkout ----------
async function renderNew(res, { values = {}, selected = [], error = null } = {}) {
  const [available, borrowers] = await Promise.all([
    query(
      `SELECT e.id, e.asset_tag, e.name, e.category, e.brand, e.model, e.condition,
              (SELECT p.id FROM photos p WHERE p.equipment_id = e.id
                ORDER BY p.is_cover DESC, (p.context = 'general') DESC, p.id LIMIT 1) AS photo_id
         FROM equipment e
        WHERE e.status = 'available'
        ORDER BY e.category, e.asset_tag`
    ),
    query(
      `SELECT DISTINCT ON (lower(borrower_name)) borrower_name, borrower_phone, borrower_type
         FROM checkouts ORDER BY lower(borrower_name), checked_out_at DESC LIMIT 300`
    ),
  ]);
  const tomorrow = new Date(Date.now() + 86400000);
  const defaultDue = h.toLocalInput(tomorrow).slice(0, 10) + 'T17:00';
  res.status(error ? 422 : 200).render('checkouts/new', {
    title: 'Check out equipment',
    section: 'checkout-new',
    available: available.rows,
    borrowers: borrowers.rows,
    values: { borrower_type: 'staff', due_at: defaultDue, ...values },
    selected: selected.map(String),
    error,
  });
}

router.get('/new', requirePerm('edit'), async (req, res) => {
  await renderNew(res, { selected: h.toArray(req.query.equipment) });
});

router.post('/', requirePerm('edit'), withUploads(upload.array('photos', 12)), async (req, res) => {
  const b = req.body;
  const values = {
    borrower_name: h.clean(b.borrower_name, 120),
    borrower_phone: h.clean(b.borrower_phone, 40),
    borrower_type: ['staff', 'crew', 'client', 'other'].includes(b.borrower_type) ? b.borrower_type : 'other',
    purpose: h.clean(b.purpose, 200),
    due_at: h.clean(b.due_at, 20),
    notes: h.clean(b.notes, 2000),
  };
  const ids = [...new Set(h.toArray(b.items).map((x) => parseInt(x, 10)).filter(Number.isInteger))];
  const conditionOut = {};
  for (const id of ids) {
    const c = b[`cond_${id}`];
    if (h.CONDITION_VALUES.includes(c)) conditionOut[id] = c;
  }
  const dueAt = h.parseLocalInput(values.due_at);

  let error = null;
  if (!values.borrower_name) error = 'Enter the name of the person taking the equipment.';
  else if (!ids.length) error = 'Tick at least one piece of equipment.';
  else if (values.due_at && !dueAt) error = 'The return date isn’t a valid date and time.';
  if (error) return renderNew(res, { values, selected: ids, error });

  let images;
  try {
    images = await processImages(req.files);
  } catch (err) {
    if (err.userFacing) return renderNew(res, { values, selected: ids, error: err.message });
    throw err;
  }

  let result;
  try {
    result = await tx(async (c) => {
      const { rows: items } = await c.query(
        `SELECT id, asset_tag, name, status, condition FROM equipment WHERE id = ANY($1::int[]) FOR UPDATE`,
        [ids]
      );
      const unavailable = items.filter((i) => i.status !== 'available');
      if (items.length !== ids.length || unavailable.length) {
        const names = unavailable.map((i) => `${i.asset_tag} (${h.statusLabel(i.status).toLowerCase()})`).join(', ');
        const e = new Error(names
          ? `These items are no longer available: ${names}. Untick them and try again.`
          : 'Some of the ticked items no longer exist. Reload the page and try again.');
        e.userFacing = true;
        throw e;
      }

      const { rows } = await c.query(
        `INSERT INTO checkouts (borrower_name, borrower_phone, borrower_type, purpose, due_at, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [values.borrower_name, values.borrower_phone, values.borrower_type, values.purpose, dueAt, values.notes, req.user.id]
      );
      const checkoutId = rows[0].id;

      for (const item of items) {
        const cond = conditionOut[item.id] || item.condition;
        await c.query(
          `INSERT INTO checkout_items (checkout_id, equipment_id, condition_out) VALUES ($1, $2, $3)`,
          [checkoutId, item.id, cond]
        );
        await c.query(
          `UPDATE equipment SET status = 'out', condition = $2, updated_at = now() WHERE id = $1`,
          [item.id, cond]
        );
        if (cond !== item.condition) {
          await c.query(
            `INSERT INTO condition_logs (equipment_id, condition, note, source, checkout_id, logged_by)
             VALUES ($1, $2, 'Checked when handed out', 'checkout', $3, $4)`,
            [item.id, cond, checkoutId, req.user.id]
          );
        }
      }
      for (const img of images) {
        await savePhoto(c, img, { checkoutId, context: 'checkout', caption: 'At hand-over', userId: req.user.id });
      }

      const tags = items.map((i) => i.asset_tag).sort().join(', ');
      let summary = `Checked out ${h.plural(items.length, 'item')} to ${values.borrower_name} (${tags})`;
      if (values.purpose) summary += ` for ${values.purpose}`;
      await h.logActivity(c, { userId: req.user.id, action: 'checkout.create', checkoutId, summary });
      return { checkoutId, count: items.length };
    });
  } catch (err) {
    if (err.userFacing) return renderNew(res, { values, selected: ids, error: err.message });
    if (err.code === '23505') {
      return renderNew(res, { values, selected: ids, error: 'One of these items was just checked out by someone else. Reload and try again.' });
    }
    throw err;
  }

  h.flash(req, 'success', `${h.plural(result.count, 'item')} checked out to ${values.borrower_name}.`);
  res.redirect(`/checkouts/${result.checkoutId}`);
});

// ---------- Detail ----------
router.get('/:id', async (req, res, next) => {
  const checkout = await getCheckout(req.params.id);
  if (!checkout) return next();
  const [items, photos] = await Promise.all([
    query(
      `SELECT ci.*, e.asset_tag, e.name, e.category, e.condition AS current_condition, e.status AS current_status,
              ru.name AS received_by_name,
              (SELECT p.id FROM photos p WHERE p.equipment_id = e.id
                ORDER BY p.is_cover DESC, (p.context = 'general') DESC, p.id LIMIT 1) AS photo_id
         FROM checkout_items ci
         JOIN equipment e ON e.id = ci.equipment_id
         LEFT JOIN users ru ON ru.id = ci.received_by
        WHERE ci.checkout_id = $1
        ORDER BY ci.returned_at IS NOT NULL, e.asset_tag`,
      [checkout.id]
    ),
    query(
      `SELECT p.id, p.context, p.caption, p.created_at, p.equipment_id, e.asset_tag, u.name AS uploaded_by_name
         FROM photos p
         LEFT JOIN equipment e ON e.id = p.equipment_id
         LEFT JOIN users u ON u.id = p.uploaded_by
        WHERE p.checkout_id = $1
        ORDER BY p.created_at, p.id`,
      [checkout.id]
    ),
  ]);
  const open = items.rows.filter((i) => !i.returned_at);
  res.render('checkouts/show', {
    title: `${h.checkoutRef(checkout.id)} ${checkout.borrower_name}`,
    section: 'checkouts',
    checkout,
    items: items.rows,
    open,
    photos: photos.rows,
    due: h.dueInfo(checkout.due_at),
  });
});

// ---------- Receive items back ----------
router.post('/:id/return', requirePerm('edit'), withUploads(upload.any()), async (req, res, next) => {
  const checkout = await getCheckout(req.params.id);
  if (!checkout) return next();
  const b = req.body;
  const itemIds = [...new Set(h.toArray(b.return_items).map((x) => parseInt(x, 10)).filter(Number.isInteger))];
  if (!itemIds.length) {
    h.flash(req, 'error', 'Tick the items that have come back.');
    return res.redirect(`/checkouts/${checkout.id}#return`);
  }
  const returnedBy = h.clean(b.returned_by_name, 120) || checkout.borrower_name;

  // Only keep photos attached to items being returned now.
  const files = (req.files || []).filter((f) => {
    const m = /^photo_(\d+)$/.exec(f.fieldname);
    return m && itemIds.includes(Number(m[1]));
  });
  let images;
  try {
    images = await processImages(files);
  } catch (err) {
    if (!err.userFacing) throw err;
    h.flash(req, 'error', err.message);
    return res.redirect(`/checkouts/${checkout.id}#return`);
  }

  const outcome = await tx(async (c) => {
    const { rows: items } = await c.query(
      `SELECT ci.*, e.asset_tag, e.name
         FROM checkout_items ci JOIN equipment e ON e.id = ci.equipment_id
        WHERE ci.checkout_id = $1 AND ci.id = ANY($2::int[]) AND ci.returned_at IS NULL
        FOR UPDATE OF ci`,
      [checkout.id, itemIds]
    );
    const damaged = [];
    for (const item of items) {
      const cond = h.CONDITION_VALUES.includes(b[`cond_in_${item.id}`]) ? b[`cond_in_${item.id}`] : item.condition_out;
      const note = h.clean(b[`note_${item.id}`], 1000);
      const needsRepair = cond === 'damaged' || cond === 'broken';
      if (needsRepair) damaged.push(`${item.asset_tag} (${h.conditionLabel(cond).toLowerCase()})`);

      await c.query(
        `UPDATE checkout_items
            SET returned_at = now(), condition_in = $2, return_notes = $3, returned_by_name = $4, received_by = $5
          WHERE id = $1`,
        [item.id, cond, note, returnedBy, req.user.id]
      );
      await c.query(
        `UPDATE equipment SET status = $2, condition = $3, updated_at = now() WHERE id = $1`,
        [item.equipment_id, needsRepair ? 'repair' : 'available', cond]
      );
      await c.query(
        `INSERT INTO condition_logs (equipment_id, condition, note, source, checkout_id, logged_by)
         VALUES ($1, $2, $3, 'return', $4, $5)`,
        [item.equipment_id, cond, note, checkout.id, req.user.id]
      );
      for (const img of images.filter((i) => i.field === `photo_${item.id}`)) {
        await savePhoto(c, img, {
          equipmentId: item.equipment_id, checkoutId: checkout.id, checkoutItemId: item.id,
          context: 'return', caption: note || 'On return', userId: req.user.id,
        });
      }
    }

    const { rows: left } = await c.query(
      `SELECT count(*)::int AS n FROM checkout_items WHERE checkout_id = $1 AND returned_at IS NULL`,
      [checkout.id]
    );
    if (left[0].n === 0) await c.query('UPDATE checkouts SET closed_at = now() WHERE id = $1', [checkout.id]);

    if (items.length) {
      const tags = items.map((i) => i.asset_tag).sort().join(', ');
      let summary = `Received ${h.plural(items.length, 'item')} back from ${returnedBy} (${tags})`;
      if (damaged.length) summary += `. Came back damaged: ${damaged.join(', ')}`;
      if (left[0].n > 0) summary += `. ${h.plural(left[0].n, 'item')} still out`;
      await h.logActivity(c, { userId: req.user.id, action: 'checkout.return', checkoutId: checkout.id, summary });
    }
    return { received: items.length, left: left[0].n, damaged };
  });

  if (!outcome.received) {
    h.flash(req, 'error', 'Those items were already marked as returned.');
  } else {
    let msg = `${h.plural(outcome.received, 'item')} received.`;
    if (outcome.damaged.length) msg += ` Moved to repair: ${outcome.damaged.join(', ')}.`;
    msg += outcome.left ? ` ${h.plural(outcome.left, 'item')} still out.` : ' Everything on this checkout is back.';
    h.flash(req, outcome.damaged.length ? 'warning' : 'success', msg);
  }
  res.redirect(`/checkouts/${checkout.id}`);
});

// ---------- Change return date ----------
router.post('/:id/due', requirePerm('edit'), async (req, res, next) => {
  const checkout = await getCheckout(req.params.id);
  if (!checkout) return next();
  const raw = h.clean(req.body.due_at, 20);
  const due = h.parseLocalInput(raw);
  if (raw && !due) {
    h.flash(req, 'error', 'That isn’t a valid date and time.');
    return res.redirect(`/checkouts/${checkout.id}`);
  }
  await tx(async (c) => {
    await c.query('UPDATE checkouts SET due_at = $2 WHERE id = $1', [checkout.id, due]);
    await h.logActivity(c, {
      userId: req.user.id, action: 'checkout.due', checkoutId: checkout.id,
      summary: due
        ? `Changed the return date for ${checkout.borrower_name} (${h.checkoutRef(checkout.id)}) to ${h.fmtDate(due)} ${h.fmtTime(due)}`
        : `Removed the return date for ${checkout.borrower_name} (${h.checkoutRef(checkout.id)})`,
    });
  });
  h.flash(req, 'success', 'Return date updated.');
  res.redirect(`/checkouts/${checkout.id}`);
});

module.exports = router;
