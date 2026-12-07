-- Pixel Bloom equipment tracker schema.
-- Every statement is safe to run again: the app runs this file on each start.

CREATE TABLE IF NOT EXISTS users (
  id                   SERIAL PRIMARY KEY,
  name                 TEXT NOT NULL,
  email                TEXT NOT NULL UNIQUE,
  title                TEXT,
  password_hash        TEXT NOT NULL,
  role                 TEXT NOT NULL CHECK (role IN ('admin', 'manager', 'viewer')),
  active               BOOLEAN NOT NULL DEFAULT TRUE,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  last_login_at        TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE SEQUENCE IF NOT EXISTS asset_tag_seq START 1;

CREATE TABLE IF NOT EXISTS equipment (
  id             SERIAL PRIMARY KEY,
  asset_tag      TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  category       TEXT NOT NULL DEFAULT 'Other',
  brand          TEXT,
  model          TEXT,
  serial_number  TEXT,
  condition      TEXT NOT NULL DEFAULT 'good'
                 CHECK (condition IN ('new', 'good', 'fair', 'damaged', 'broken')),
  status         TEXT NOT NULL DEFAULT 'available'
                 CHECK (status IN ('available', 'out', 'repair', 'retired')),
  location       TEXT,
  purchase_date  DATE,
  purchase_price NUMERIC(12, 2),
  notes          TEXT,
  created_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS equipment_status_idx ON equipment (status);

CREATE TABLE IF NOT EXISTS checkouts (
  id               SERIAL PRIMARY KEY,
  borrower_name    TEXT NOT NULL,
  borrower_phone   TEXT,
  borrower_type    TEXT NOT NULL DEFAULT 'staff'
                   CHECK (borrower_type IN ('staff', 'crew', 'client', 'other')),
  purpose          TEXT,
  checked_out_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_at           TIMESTAMPTZ,
  notes            TEXT,
  created_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  closed_at        TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS checkouts_out_idx ON checkouts (checked_out_at DESC);

CREATE TABLE IF NOT EXISTS checkout_items (
  id               SERIAL PRIMARY KEY,
  checkout_id      INTEGER NOT NULL REFERENCES checkouts(id) ON DELETE CASCADE,
  equipment_id     INTEGER NOT NULL REFERENCES equipment(id) ON DELETE RESTRICT,
  condition_out    TEXT NOT NULL,
  returned_at      TIMESTAMPTZ,
  condition_in     TEXT,
  return_notes     TEXT,
  returned_by_name TEXT,
  received_by      INTEGER REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS checkout_items_checkout_idx ON checkout_items (checkout_id);
CREATE INDEX IF NOT EXISTS checkout_items_equipment_idx ON checkout_items (equipment_id);
-- A piece of equipment can only be out on one checkout at a time.
CREATE UNIQUE INDEX IF NOT EXISTS checkout_items_one_open
  ON checkout_items (equipment_id) WHERE returned_at IS NULL;

CREATE TABLE IF NOT EXISTS photos (
  id               SERIAL PRIMARY KEY,
  equipment_id     INTEGER REFERENCES equipment(id) ON DELETE CASCADE,
  checkout_id      INTEGER REFERENCES checkouts(id) ON DELETE CASCADE,
  checkout_item_id INTEGER REFERENCES checkout_items(id) ON DELETE SET NULL,
  context          TEXT NOT NULL DEFAULT 'general'
                   CHECK (context IN ('general', 'condition', 'checkout', 'return')),
  caption          TEXT,
  is_cover         BOOLEAN NOT NULL DEFAULT FALSE,
  mime             TEXT NOT NULL,
  data             BYTEA NOT NULL,
  thumb            BYTEA NOT NULL,
  width            INTEGER,
  height           INTEGER,
  bytes            INTEGER,
  uploaded_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS photos_equipment_idx ON photos (equipment_id);
CREATE INDEX IF NOT EXISTS photos_checkout_idx ON photos (checkout_id);

CREATE TABLE IF NOT EXISTS condition_logs (
  id           SERIAL PRIMARY KEY,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  condition    TEXT NOT NULL,
  note         TEXT,
  source       TEXT NOT NULL DEFAULT 'manual'
               CHECK (source IN ('added', 'manual', 'checkout', 'return')),
  checkout_id  INTEGER REFERENCES checkouts(id) ON DELETE SET NULL,
  logged_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS condition_logs_equipment_idx ON condition_logs (equipment_id, created_at DESC);

CREATE TABLE IF NOT EXISTS activity (
  id           BIGSERIAL PRIMARY KEY,
  user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action       TEXT NOT NULL,
  summary      TEXT NOT NULL,
  equipment_id INTEGER REFERENCES equipment(id) ON DELETE SET NULL,
  checkout_id  INTEGER REFERENCES checkouts(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS activity_created_idx ON activity (created_at DESC);

CREATE TABLE IF NOT EXISTS app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
