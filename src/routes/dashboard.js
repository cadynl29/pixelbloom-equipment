const express = require('express');
const { query } = require('../db');

const router = express.Router();

router.get('/', async (req, res) => {
  const [counts, overdue, out, attention, activity] = await Promise.all([
    query(`SELECT status, count(*)::int AS n FROM equipment GROUP BY status`),
    query(`SELECT count(*)::int AS n
             FROM checkout_items ci JOIN checkouts c ON c.id = ci.checkout_id
            WHERE ci.returned_at IS NULL AND c.due_at < now()`),
    query(`SELECT c.id, c.borrower_name, c.borrower_phone, c.purpose, c.checked_out_at, c.due_at,
                  json_agg(json_build_object('id', e.id, 'tag', e.asset_tag, 'name', e.name)
                           ORDER BY e.asset_tag) AS items
             FROM checkouts c
             JOIN checkout_items ci ON ci.checkout_id = c.id AND ci.returned_at IS NULL
             JOIN equipment e ON e.id = ci.equipment_id
            GROUP BY c.id
            ORDER BY c.due_at IS NULL, c.due_at ASC, c.checked_out_at ASC`),
    query(`SELECT e.id, e.asset_tag, e.name, e.condition, e.status, e.updated_at
             FROM equipment e
            WHERE e.status = 'repair'
               OR (e.status <> 'retired' AND e.condition IN ('damaged', 'broken'))
            ORDER BY e.updated_at DESC
            LIMIT 12`),
    query(`SELECT a.*, u.name AS user_name
             FROM activity a LEFT JOIN users u ON u.id = a.user_id
            WHERE a.action <> 'login'
            ORDER BY a.created_at DESC
            LIMIT 10`),
  ]);

  const byStatus = { available: 0, out: 0, repair: 0, retired: 0 };
  for (const r of counts.rows) byStatus[r.status] = r.n;

  res.render('dashboard', {
    title: 'Overview',
    section: 'overview',
    byStatus,
    inService: byStatus.available + byStatus.out + byStatus.repair,
    overdueCount: overdue.rows[0].n,
    outNow: out.rows,
    attention: attention.rows,
    activity: activity.rows,
  });
});

module.exports = router;
