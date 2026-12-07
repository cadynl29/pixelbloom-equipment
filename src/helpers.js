// Shared labels, formatting and small utilities used by routes and views.

const TZ = process.env.TZ || 'Africa/Accra';

const CONDITIONS = [
  { value: 'new', label: 'New', hint: 'Unused or as new' },
  { value: 'good', label: 'Good', hint: 'Light wear, works perfectly' },
  { value: 'fair', label: 'Fair', hint: 'Visible wear, still works fine' },
  { value: 'damaged', label: 'Damaged', hint: 'Needs repair, partly usable' },
  { value: 'broken', label: 'Not working', hint: 'Cannot be used' },
];
const CONDITION_VALUES = CONDITIONS.map((c) => c.value);

const STATUSES = [
  { value: 'available', label: 'Available' },
  { value: 'out', label: 'Checked out' },
  { value: 'repair', label: 'In repair' },
  { value: 'retired', label: 'Retired' },
];

const BORROWER_TYPES = [
  { value: 'staff', label: 'Pixel Bloom staff' },
  { value: 'crew', label: 'Freelancer or crew' },
  { value: 'client', label: 'Client' },
  { value: 'other', label: 'Other' },
];

const ROLES = [
  { value: 'admin', label: 'Administrator', hint: 'Sees everything, does everything, and manages logins' },
  { value: 'manager', label: 'Equipment manager', hint: 'Adds equipment, checks items out and in, records condition' },
  { value: 'viewer', label: 'View only', hint: 'Sees everything but cannot change anything' },
];

const DEFAULT_CATEGORIES = [
  'Camera', 'Lens', 'Lighting', 'Audio', 'Grip and support', 'Drone',
  'Monitor', 'Power and batteries', 'Storage and media', 'Computer',
  'Cables and accessories', 'Other',
];

const PERMS = {
  admin: ['view', 'edit', 'manage_users', 'delete'],
  manager: ['view', 'edit'],
  viewer: ['view'],
};

function can(user, perm) {
  return Boolean(user && (PERMS[user.role] || []).includes(perm));
}

const labelOf = (list) => (value) => (list.find((x) => x.value === value) || {}).label || value || '';
const conditionLabel = labelOf(CONDITIONS);
const statusLabel = labelOf(STATUSES);
const borrowerTypeLabel = labelOf(BORROWER_TYPES);
const roleLabel = labelOf(ROLES);

const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });
const shortDateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });
const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const dayKeyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

function fmtDate(d) {
  return d ? dateFmt.format(new Date(d)) : '';
}
function fmtTime(d) {
  return d ? timeFmt.format(new Date(d)) : '';
}
function dayKey(d) {
  return dayKeyFmt.format(new Date(d)); // YYYY-MM-DD in the app time zone
}
function fmtDateTime(d) {
  if (!d) return '';
  const date = new Date(d);
  const today = dayKey(new Date());
  const yesterday = dayKey(new Date(Date.now() - 86400000));
  const tomorrow = dayKey(new Date(Date.now() + 86400000));
  const key = dayKey(date);
  const t = timeFmt.format(date);
  if (key === today) return `today ${t}`;
  if (key === yesterday) return `yesterday ${t}`;
  if (key === tomorrow) return `tomorrow ${t}`;
  const thisYear = dayKey(new Date()).slice(0, 4) === key.slice(0, 4);
  return `${thisYear ? shortDateFmt.format(date) : dateFmt.format(date)}, ${t}`;
}
function dayHeading(d) {
  const key = dayKey(d);
  if (key === dayKey(new Date())) return 'Today';
  if (key === dayKey(new Date(Date.now() - 86400000))) return 'Yesterday';
  return dateFmt.format(new Date(d));
}

function ago(d) {
  if (!d) return '';
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const days = Math.floor(s / 86400);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return fmtDate(d);
}

function plural(n, word, many) {
  return `${n} ${n === 1 ? word : many || word + 's'}`;
}

// Describes a return date relative to now.
function dueInfo(due) {
  if (!due) return { text: 'No return date', overdue: false, soon: false };
  const ms = new Date(due).getTime() - Date.now();
  if (ms < 0) {
    const late = -ms;
    const text = late < 86400000
      ? `Overdue by ${plural(Math.max(1, Math.round(late / 3600000)), 'hour')}`
      : `Overdue by ${plural(Math.floor(late / 86400000), 'day')}`;
    return { text, overdue: true, soon: false };
  }
  return { text: `Due ${fmtDateTime(due)}`, overdue: false, soon: ms < 6 * 3600000 };
}

// Value for <input type="datetime-local"> in the app time zone.
function toLocalInput(d) {
  if (!d) return '';
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(new Date(d)).map((p) => [p.type, p.value])
  );
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return `${parts.year}-${parts.month}-${parts.day}T${hour}:${parts.minute}`;
}

// The server runs with TZ set to the app time zone, so a plain
// "YYYY-MM-DDTHH:MM" string parses as local time there.
function parseLocalInput(value) {
  if (!value) return null;
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d;
}

const moneyFmt = new Intl.NumberFormat('en-GH', { style: 'currency', currency: 'GHS' });
function fmtMoney(v) {
  if (v === null || v === undefined || v === '') return '';
  return moneyFmt.format(Number(v));
}

function checkoutRef(id) {
  return `CO-${String(id).padStart(4, '0')}`;
}

function initials(name) {
  return String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
}

function clean(v, max = 500) {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
}

function toArray(v) {
  if (v === undefined || v === null || v === '') return [];
  return Array.isArray(v) ? v : [v];
}

function flash(req, type, message) {
  req.session.flash = { type, message };
}

// Records something that happened, for the activity feed.
async function logActivity(db, { userId, action, summary, equipmentId = null, checkoutId = null }) {
  await db.query(
    `INSERT INTO activity (user_id, action, summary, equipment_id, checkout_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId || null, action, summary, equipmentId, checkoutId]
  );
}

function csvCell(v) {
  if (v === null || v === undefined) return '';
  const s = v instanceof Date ? v.toISOString() : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function toCSV(headers, rows) {
  return [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

function safeNext(next) {
  const n = String(next || '');
  return n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') ? n : '/';
}

module.exports = {
  TZ, CONDITIONS, CONDITION_VALUES, STATUSES, BORROWER_TYPES, ROLES, DEFAULT_CATEGORIES,
  can, conditionLabel, statusLabel, borrowerTypeLabel, roleLabel,
  fmtDate, fmtTime, fmtDateTime, dayKey, dayHeading, ago, plural, dueInfo,
  toLocalInput, parseLocalInput, fmtMoney, checkoutRef, initials,
  clean, toArray, flash, logActivity, toCSV, safeNext,
};
