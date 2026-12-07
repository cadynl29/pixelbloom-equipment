const express = require('express');
const { query } = require('../db');
const h = require('../helpers');

const router = express.Router();
const PAGE_SIZE = 60;

router.get('/', async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const person = /^\d+$/.test(String(req.query.person || '')) ? Number(req.query.person) : null;
  const showLogins = req.query.logins === '1';

  const where = [];
  const params = [];
  if (person) { params.push(person); where.push(`a.user_id = $${params.length}`); }
  if (!showLogins) where.push(`a.action <> 'login'`);

  const [rows, people] = await Promise.all([
    query(
      `SELECT a.*, u.name AS user_name, e.asset_tag
         FROM activity a
         LEFT JOIN users u ON u.id = a.user_id
         LEFT JOIN equipment e ON e.id = a.equipment_id
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT ${PAGE_SIZE + 1} OFFSET ${(page - 1) * PAGE_SIZE}`,
      params
    ),
    query('SELECT id, name FROM users ORDER BY name'),
  ]);

  // Group entries under day headings.
  const days = [];
  for (const row of rows.rows.slice(0, PAGE_SIZE)) {
    const key = h.dayKey(row.created_at);
    let day = days[days.length - 1];
    if (!day || day.key !== key) {
      day = { key, heading: h.dayHeading(row.created_at), entries: [] };
      days.push(day);
    }
    day.entries.push(row);
  }

  res.render('activity', {
    title: 'Activity',
    section: 'activity',
    days,
    page,
    hasMore: rows.rows.length > PAGE_SIZE,
    people: people.rows,
    person,
    showLogins,
  });
});

module.exports = router;
