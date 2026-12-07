const express = require('express');
const { query } = require('../db');
const h = require('../helpers');

const router = express.Router();

function send(res, filename, csv) {
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="${filename}"`);
  res.send('﻿' + csv); // BOM so Excel reads the cedi sign and accents correctly
}

const stamp = () => h.dayKey(new Date());

router.get('/equipment.csv', async (req, res) => {
  const { rows } = await query(
    `SELECT e.*, c.borrower_name, c.due_at
       FROM equipment e
       LEFT JOIN checkout_items ci ON ci.equipment_id = e.id AND ci.returned_at IS NULL
       LEFT JOIN checkouts c ON c.id = ci.checkout_id
      ORDER BY e.asset_tag`
  );
  const csv = h.toCSV(
    ['Asset tag', 'Name', 'Category', 'Brand', 'Model', 'Serial number', 'Condition', 'Status',
      'With', 'Due back', 'Location', 'Purchase date', 'Purchase price (GHS)', 'Notes'],
    rows.map((r) => [r.asset_tag, r.name, r.category, r.brand, r.model, r.serial_number,
      h.conditionLabel(r.condition), h.statusLabel(r.status), r.borrower_name,
      r.due_at ? `${h.fmtDate(r.due_at)} ${h.fmtTime(r.due_at)}` : '', r.location,
      r.purchase_date, r.purchase_price, r.notes])
  );
  send(res, `pixelbloom-equipment-${stamp()}.csv`, csv);
});

router.get('/checkouts.csv', async (req, res) => {
  const { rows } = await query(
    `SELECT c.id, c.borrower_name, c.borrower_phone, c.borrower_type, c.purpose, c.checked_out_at, c.due_at,
            u.name AS checked_out_by, e.asset_tag, e.name AS equipment_name, ci.condition_out,
            ci.returned_at, ci.condition_in, ci.returned_by_name, ru.name AS received_by, ci.return_notes
       FROM checkout_items ci
       JOIN checkouts c ON c.id = ci.checkout_id
       JOIN equipment e ON e.id = ci.equipment_id
       LEFT JOIN users u ON u.id = c.created_by
       LEFT JOIN users ru ON ru.id = ci.received_by
      ORDER BY c.checked_out_at DESC, e.asset_tag`
  );
  const dt = (d) => (d ? `${h.fmtDate(d)} ${h.fmtTime(d)}` : '');
  const csv = h.toCSV(
    ['Checkout', 'Borrower', 'Phone', 'Borrower type', 'Purpose', 'Checked out', 'Due back', 'Checked out by',
      'Asset tag', 'Equipment', 'Condition out', 'Returned', 'Condition in', 'Brought back by', 'Received by', 'Return notes', 'Late'],
    rows.map((r) => [h.checkoutRef(r.id), r.borrower_name, r.borrower_phone, h.borrowerTypeLabel(r.borrower_type), r.purpose,
      dt(r.checked_out_at), dt(r.due_at), r.checked_out_by, r.asset_tag, r.equipment_name,
      h.conditionLabel(r.condition_out), dt(r.returned_at), h.conditionLabel(r.condition_in), r.returned_by_name,
      r.received_by, r.return_notes,
      r.due_at && new Date(r.returned_at || Date.now()) > new Date(r.due_at) ? 'Yes' : 'No'])
  );
  send(res, `pixelbloom-checkouts-${stamp()}.csv`, csv);
});

module.exports = router;
