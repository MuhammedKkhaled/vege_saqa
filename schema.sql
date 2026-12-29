-- جداول السنهوي. SQLite، وكل العلاقات Foreign Keys.
-- الفلوس بالقرش (INTEGER)، والوزن بالكيلو (INTEGER)، والتاريخ نص بالشكل YYYY-MM-DD.
-- كل جدول فيه:
--   position  ترتيب السجل زي ما الواجهة بتعرضه.
--   extra     JSON لأي حقل جديد في logic.js لسه ملوش عمود، عشان ما يضيعش.
-- العلاقات DEFERRABLE: بتتراجع مرة واحدة آخر الحفظ، مش سطر سطر.
-- لو غيّرت الملف ده، لازم تغيّر TABLES في db.js بنفس الشكل.

-- ========== الحسابات ==========

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

-- ========== الدفتر ==========

-- صف واحد: رقم نسخة الدفتر، ومين آخر واحد حفظ.
CREATE TABLE IF NOT EXISTS ledger_meta (
  id             INTEGER PRIMARY KEY CHECK (id = 1),
  version        INTEGER NOT NULL,          -- بيزيد مع كل حفظ
  state_version  INTEGER,                   -- شكل الدفتر في logic.js (دلوقتي 12)
  next_fridge_no INTEGER,
  extra          TEXT,
  updated_at     TEXT NOT NULL,
  updated_by     INTEGER REFERENCES users(id) ON DELETE SET NULL
);

-- التلاجة: تسَع 2 دبل على الأكثر.
CREATE TABLE IF NOT EXISTS fridges (
  id       TEXT PRIMARY KEY,
  position INTEGER NOT NULL,
  name     TEXT,
  extra    TEXT
);

-- المورد: اسمه وتليفونه.
CREATE TABLE IF NOT EXISTS suppliers (
  id       TEXT PRIMARY KEY,
  position INTEGER NOT NULL,
  name     TEXT,
  phone    TEXT,
  extra    TEXT
);

-- الأرض: تبع مورد، ومنها بييجي الدبل.
CREATE TABLE IF NOT EXISTS lands (
  id          TEXT PRIMARY KEY,
  position    INTEGER NOT NULL,
  supplier_id TEXT REFERENCES suppliers(id) DEFERRABLE INITIALLY DEFERRED,
  name        TEXT,
  size        TEXT,
  extra       TEXT
);

-- البياع: اللي بيشتري.
CREATE TABLE IF NOT EXISTS traders (
  id       TEXT PRIMARY KEY,
  position INTEGER NOT NULL,
  name     TEXT,
  phone    TEXT,
  extra    TEXT
);

-- الاستلام: دبل (أو جزء من دبل) من أرض في تلاجة.
-- split_root_id: أول جزء في الدبل المتقسم. source_receipt_id: الدبل الأصلي لو ده ترحيل.
CREATE TABLE IF NOT EXISTS receipts (
  id                    TEXT PRIMARY KEY,
  position              INTEGER NOT NULL,
  date                  TEXT,
  land_id               TEXT REFERENCES lands(id) DEFERRABLE INITIALLY DEFERRED,
  fridge_id             TEXT REFERENCES fridges(id) DEFERRABLE INITIALLY DEFERRED,
  driver                TEXT,
  doubles_tenths        INTEGER,            -- 10 = دبل
  doubles_thousandths   INTEGER,            -- 1000 = دبل
  kg                    INTEGER,
  price_per_kg_piasters INTEGER,
  note                  TEXT,
  dabl_no               INTEGER,            -- رقم الدبل على الأرض
  receive_batch_id      TEXT,               -- بيجمع أجزاء الدبل المتقسم
  split_root_id         TEXT REFERENCES receipts(id) DEFERRABLE INITIALLY DEFERRED,
  source_receipt_id     TEXT REFERENCES receipts(id) DEFERRABLE INITIALLY DEFERRED,
  extra                 TEXT
);

-- مصاريف الدبل: نولون، رص، تنزيل، إكرامية، مصاريف.
CREATE TABLE IF NOT EXISTS expenses (
  id              TEXT PRIMARY KEY,
  position        INTEGER NOT NULL,
  receipt_id      TEXT REFERENCES receipts(id) DEFERRABLE INITIALLY DEFERRED,
  kind            TEXT,
  date            TEXT,
  amount_piasters INTEGER,
  extra           TEXT
);

-- التحصيلة: بيع لبياع بسعر واحد للكيلو.
CREATE TABLE IF NOT EXISTS sales (
  id                    TEXT PRIMARY KEY,
  position              INTEGER NOT NULL,
  date                  TEXT,
  trader_id             TEXT REFERENCES traders(id) DEFERRABLE INITIALLY DEFERRED,
  pay_type              TEXT,               -- cash أو credit
  installment_count     INTEGER,
  price_per_kg_piasters INTEGER,
  labor_piasters        INTEGER,
  total_piasters        INTEGER,
  extra                 TEXT
);

-- سطور التحصيلة: الصافي من كل دبل.
CREATE TABLE IF NOT EXISTS sale_lines (
  sale_id    TEXT NOT NULL REFERENCES sales(id) DEFERRABLE INITIALLY DEFERRED,
  position   INTEGER NOT NULL,
  receipt_id TEXT REFERENCES receipts(id) DEFERRABLE INITIALLY DEFERRED,
  net_kg     INTEGER,
  extra      TEXT,
  PRIMARY KEY (sale_id, position)
);

-- بيعة الفرط: آخر الدبل، وكل سطر بسعره.
CREATE TABLE IF NOT EXISTS loose_sales (
  id             TEXT PRIMARY KEY,
  position       INTEGER NOT NULL,
  date           TEXT,
  trader_id      TEXT REFERENCES traders(id) DEFERRABLE INITIALLY DEFERRED,
  pay_type       TEXT,
  goods_piasters INTEGER,
  boxes_piasters INTEGER,
  labor_piasters INTEGER,
  total_piasters INTEGER,
  extra          TEXT
);

CREATE TABLE IF NOT EXISTS loose_sale_lines (
  loose_sale_id         TEXT NOT NULL REFERENCES loose_sales(id) DEFERRABLE INITIALLY DEFERRED,
  position              INTEGER NOT NULL,
  receipt_id            TEXT REFERENCES receipts(id) DEFERRABLE INITIALLY DEFERRED,
  kg                    INTEGER,
  price_per_kg_piasters INTEGER,
  boxes                 INTEGER,
  box_price_piasters    INTEGER,
  goods_piasters        INTEGER,
  boxes_piasters        INTEGER,
  total_piasters        INTEGER,
  extra                 TEXT,
  PRIMARY KEY (loose_sale_id, position)
);

-- حركة الكيلو: in دخول، out خروج (بيع أو فرط أو تصفير أو خلص)، shift ترحيل بين تلاجتين.
CREATE TABLE IF NOT EXISTS movements (
  id                  TEXT PRIMARY KEY,
  position            INTEGER NOT NULL,
  dir                 TEXT,
  date                TEXT,
  fridge_id           TEXT REFERENCES fridges(id) DEFERRABLE INITIALLY DEFERRED,
  receipt_id          TEXT REFERENCES receipts(id) DEFERRABLE INITIALLY DEFERRED,
  kg                  INTEGER,
  net_kg              INTEGER,
  doubles_tenths      INTEGER,
  doubles_thousandths INTEGER,
  sale_id             TEXT REFERENCES sales(id) DEFERRABLE INITIALLY DEFERRED,
  loose_sale_id       TEXT REFERENCES loose_sales(id) DEFERRABLE INITIALLY DEFERRED,
  clear_id            TEXT,                 -- بيجمع حركات تصفير تلاجة واحد
  finish_id           TEXT,                 -- حركة "الدبل خلص"
  from_fridge_id      TEXT REFERENCES fridges(id) DEFERRABLE INITIALLY DEFERRED,
  to_fridge_id        TEXT REFERENCES fridges(id) DEFERRABLE INITIALLY DEFERRED,
  from_receipt_id     TEXT REFERENCES receipts(id) DEFERRABLE INITIALLY DEFERRED,
  to_receipt_id       TEXT REFERENCES receipts(id) DEFERRABLE INITIALLY DEFERRED,
  land_id             TEXT REFERENCES lands(id) DEFERRABLE INITIALLY DEFERRED,
  extra               TEXT
);

-- دفعة من البياع.
CREATE TABLE IF NOT EXISTS payments (
  id              TEXT PRIMARY KEY,
  position        INTEGER NOT NULL,
  date            TEXT,
  trader_id       TEXT REFERENCES traders(id) DEFERRABLE INITIALLY DEFERRED,
  amount_piasters INTEGER,
  note            TEXT,
  extra           TEXT
);

-- خصم للبياع.
CREATE TABLE IF NOT EXISTS discounts (
  id              TEXT PRIMARY KEY,
  position        INTEGER NOT NULL,
  date            TEXT,
  trader_id       TEXT REFERENCES traders(id) DEFERRABLE INITIALLY DEFERRED,
  amount_piasters INTEGER,
  note            TEXT,
  extra           TEXT
);

-- مديونية قديمة: فلوس كانت على البياع من قبل الدفتر، مش بيع جديد.
CREATE TABLE IF NOT EXISTS old_debts (
  id              TEXT PRIMARY KEY,
  position        INTEGER NOT NULL,
  date            TEXT,
  trader_id       TEXT REFERENCES traders(id) DEFERRABLE INITIALLY DEFERRED,
  amount_piasters INTEGER,
  note            TEXT,
  extra           TEXT
);

-- إيصال التصفية: كان عليه كام، دفع كام، اتخصم كام، فاضل كام.
CREATE TABLE IF NOT EXISTS settlements (
  id                 TEXT PRIMARY KEY,
  position           INTEGER NOT NULL,
  date               TEXT,
  trader_id          TEXT REFERENCES traders(id) DEFERRABLE INITIALLY DEFERRED,
  owed_piasters      INTEGER,
  payment_piasters   INTEGER,
  discount_piasters  INTEGER,
  remaining_piasters INTEGER,
  extra              TEXT
);

-- فاتورة اليوم لدبل: نسبة العمولة (بالعُشر، 25 = 2.5%).
CREATE TABLE IF NOT EXISTS day_sheets (
  id                TEXT PRIMARY KEY,
  position          INTEGER NOT NULL,
  receipt_id        TEXT REFERENCES receipts(id) DEFERRABLE INITIALLY DEFERRED,
  date              TEXT,
  commission_tenths INTEGER,
  extra             TEXT
);

-- ========== الأمان ==========

-- آخر 100 نسخة من الدفتر كـ JSON مضغوط (gzip): لو حد مسح حاجة بالغلط في نص اليوم.
CREATE TABLE IF NOT EXISTS ledger_revisions (
  version  INTEGER PRIMARY KEY,
  data_gz  BLOB NOT NULL,
  saved_at TEXT NOT NULL,
  saved_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);

-- كل مرة الـ backup الليلي اشتغل: نجح ولا لأ، وفين الملف.
CREATE TABLE IF NOT EXISTS backup_runs (
  id             INTEGER PRIMARY KEY,
  day            TEXT NOT NULL,             -- يوم النسخة بتوقيت BACKUP_TZ
  reason         TEXT NOT NULL,             -- nightly أو manual
  started_at     TEXT NOT NULL,
  finished_at    TEXT,
  status         TEXT NOT NULL,             -- running أو ok أو failed
  ledger_version INTEGER,
  db_file        TEXT,
  json_file      TEXT,
  bytes          INTEGER,
  error          TEXT
);

-- ========== فهارس للعلاقات ==========

CREATE INDEX IF NOT EXISTS lands_supplier       ON lands(supplier_id);
CREATE INDEX IF NOT EXISTS receipts_land        ON receipts(land_id);
CREATE INDEX IF NOT EXISTS receipts_fridge      ON receipts(fridge_id);
CREATE INDEX IF NOT EXISTS expenses_receipt     ON expenses(receipt_id);
CREATE INDEX IF NOT EXISTS sales_trader         ON sales(trader_id);
CREATE INDEX IF NOT EXISTS sale_lines_receipt   ON sale_lines(receipt_id);
CREATE INDEX IF NOT EXISTS loose_sales_trader   ON loose_sales(trader_id);
CREATE INDEX IF NOT EXISTS loose_lines_receipt  ON loose_sale_lines(receipt_id);
CREATE INDEX IF NOT EXISTS movements_receipt    ON movements(receipt_id);
CREATE INDEX IF NOT EXISTS movements_fridge     ON movements(fridge_id);
CREATE INDEX IF NOT EXISTS movements_sale       ON movements(sale_id);
CREATE INDEX IF NOT EXISTS payments_trader      ON payments(trader_id);
CREATE INDEX IF NOT EXISTS discounts_trader     ON discounts(trader_id);
CREATE INDEX IF NOT EXISTS old_debts_trader     ON old_debts(trader_id);
CREATE INDEX IF NOT EXISTS settlements_trader   ON settlements(trader_id);
CREATE INDEX IF NOT EXISTS day_sheets_receipt   ON day_sheets(receipt_id);
