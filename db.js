// قاعدة البيانات: فتحها، والجداول، وتحويل الدفتر من وإلى صفوف.
// الواجهة شغالة بالدفتر كـ object واحد (state في logic.js).
// هنا بيتفك لجداول عند الحفظ (decompose)، وبيتجمع تاني عند القراية (compose).
// كل حفظ بيتأكد إن التجميع رجّع نفس الدفتر بالظبط قبل ما يتقفل، وإلا بيترفض وما يتكتبش حاجة.

import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const SCHEMA_VERSION = 2;
const REVISIONS_KEEP = 100;

// نوع العمود: s نص، i رقم صحيح، r رقم سجل تاني (Foreign Key، نص مش فاضي).
// الترتيب هنا هو ترتيب الحقول في الدفتر. أي تعديل هنا لازم يتعمل في schema.sql كمان.
export const TABLES = [
  { key: "fridges", table: "fridges", fields: [["name", "name", "s"]] },
  { key: "suppliers", table: "suppliers", fields: [["name", "name", "s"], ["phone", "phone", "s"]] },
  {
    key: "lands", table: "lands",
    fields: [["supplierId", "supplier_id", "r"], ["name", "name", "s"], ["size", "size", "s"]],
  },
  { key: "traders", table: "traders", fields: [["name", "name", "s"], ["phone", "phone", "s"]] },
  {
    key: "receipts", table: "receipts",
    fields: [
      ["date", "date", "s"], ["landId", "land_id", "r"], ["driver", "driver", "s"], ["fridgeId", "fridge_id", "r"],
      ["doublesTenths", "doubles_tenths", "i"], ["doublesThousandths", "doubles_thousandths", "i"], ["kg", "kg", "i"],
      ["pricePerKgPiasters", "price_per_kg_piasters", "i"], ["note", "note", "s"], ["dablNo", "dabl_no", "i"],
      ["receiveBatchId", "receive_batch_id", "s"], ["splitRootId", "split_root_id", "r"],
      ["sourceReceiptId", "source_receipt_id", "r"],
    ],
  },
  {
    key: "movements", table: "movements",
    fields: [
      ["dir", "dir", "s"], ["date", "date", "s"], ["fridgeId", "fridge_id", "r"], ["receiptId", "receipt_id", "r"],
      ["kg", "kg", "i"], ["netKg", "net_kg", "i"], ["doublesTenths", "doubles_tenths", "i"],
      ["doublesThousandths", "doubles_thousandths", "i"], ["saleId", "sale_id", "r"], ["looseSaleId", "loose_sale_id", "r"],
      ["clearId", "clear_id", "s"], ["finishId", "finish_id", "s"], ["fromFridgeId", "from_fridge_id", "r"],
      ["toFridgeId", "to_fridge_id", "r"], ["fromReceiptId", "from_receipt_id", "r"], ["toReceiptId", "to_receipt_id", "r"],
      ["landId", "land_id", "r"],
    ],
  },
  {
    key: "expenses", table: "expenses",
    fields: [["receiptId", "receipt_id", "r"], ["kind", "kind", "s"], ["date", "date", "s"], ["amountPiasters", "amount_piasters", "i"]],
  },
  {
    key: "sales", table: "sales",
    fields: [
      ["date", "date", "s"], ["traderId", "trader_id", "r"], ["payType", "pay_type", "s"],
      ["installmentCount", "installment_count", "i"], ["pricePerKgPiasters", "price_per_kg_piasters", "i"],
      ["laborPiasters", "labor_piasters", "i"], ["totalPiasters", "total_piasters", "i"],
    ],
    lines: { table: "sale_lines", parent: "sale_id", fields: [["receiptId", "receipt_id", "r"], ["netKg", "net_kg", "i"]] },
  },
  {
    key: "payments", table: "payments",
    fields: [["date", "date", "s"], ["traderId", "trader_id", "r"], ["amountPiasters", "amount_piasters", "i"], ["note", "note", "s"]],
  },
  {
    key: "discounts", table: "discounts",
    fields: [["date", "date", "s"], ["traderId", "trader_id", "r"], ["amountPiasters", "amount_piasters", "i"], ["note", "note", "s"]],
  },
  {
    key: "oldDebts", table: "old_debts",
    fields: [["date", "date", "s"], ["traderId", "trader_id", "r"], ["amountPiasters", "amount_piasters", "i"], ["note", "note", "s"]],
  },
  {
    key: "looseSales", table: "loose_sales",
    fields: [
      ["date", "date", "s"], ["traderId", "trader_id", "r"], ["payType", "pay_type", "s"],
      ["goodsPiasters", "goods_piasters", "i"], ["boxesPiasters", "boxes_piasters", "i"],
      ["laborPiasters", "labor_piasters", "i"], ["totalPiasters", "total_piasters", "i"],
    ],
    lines: {
      table: "loose_sale_lines", parent: "loose_sale_id",
      fields: [
        ["receiptId", "receipt_id", "r"], ["kg", "kg", "i"], ["pricePerKgPiasters", "price_per_kg_piasters", "i"],
        ["boxes", "boxes", "i"], ["boxPricePiasters", "box_price_piasters", "i"], ["goodsPiasters", "goods_piasters", "i"],
        ["boxesPiasters", "boxes_piasters", "i"], ["totalPiasters", "total_piasters", "i"],
      ],
    },
  },
  {
    key: "settlements", table: "settlements",
    fields: [
      ["date", "date", "s"], ["traderId", "trader_id", "r"], ["owedPiasters", "owed_piasters", "i"],
      ["paymentPiasters", "payment_piasters", "i"], ["discountPiasters", "discount_piasters", "i"],
      ["remainingPiasters", "remaining_piasters", "i"],
    ],
  },
  {
    key: "daySheets", table: "day_sheets",
    fields: [["receiptId", "receipt_id", "r"], ["date", "date", "s"], ["commissionTenths", "commission_tenths", "i"]],
  },
];

const TOP_FIELDS = [["version", "state_version"], ["nextFridgeNo", "next_fridge_no"]];
const ARRAY_KEYS = TABLES.map((spec) => spec.key);

export function openDb(file, { readOnly = false, wal = !readOnly } = {}) {
  const db = new DatabaseSync(file, { readOnly });
  db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  if (wal) db.exec("PRAGMA journal_mode = WAL;");
  return db;
}

export function setupSchema(db) {
  const legacy = hasColumn(db, "ledger", "data");
  db.exec(fs.readFileSync(path.join(ROOT, "schema.sql"), "utf8"));
  checkSchemaMatchesTables(db);
  if (legacy) migrateLegacyJson(db);
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
}

function hasColumn(db, table, column) {
  return db.prepare(`SELECT 1 FROM pragma_table_info(?) WHERE name = ?`).get(table, column) !== undefined;
}

// لو حد عدّل TABLES ونسي schema.sql (أو العكس)، السيرفر ما يقومش.
function checkSchemaMatchesTables(db) {
  const missing = [];
  for (const spec of TABLES) {
    for (const [, column] of spec.fields) if (!hasColumn(db, spec.table, column)) missing.push(`${spec.table}.${column}`);
    if (spec.lines) {
      for (const [, column] of spec.lines.fields) if (!hasColumn(db, spec.lines.table, column)) missing.push(`${spec.lines.table}.${column}`);
    }
  }
  if (missing.length) throw new Error(`الأعمدة دي في db.js ومش في قاعدة البيانات: ${missing.join("، ")}`);
}

// النسخة الأولى من السيرفر كانت بتحفظ الدفتر JSON في جدول ledger. هنا بيتنقل للجداول مرة واحدة.
function migrateLegacyJson(db) {
  const row = db.prepare("SELECT version, data, updated_by FROM ledger WHERE id = 1").get();
  if (row && !db.prepare("SELECT 1 FROM ledger_meta").get()) {
    const data = JSON.parse(row.data);
    db.exec("BEGIN IMMEDIATE");
    try {
      replaceLedgerRows(db, data, row.version, row.updated_by);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((item) => item.name));
  if (tables.has("ledger_history")) {
    const insert = db.prepare("INSERT OR IGNORE INTO ledger_revisions (version, data_gz, saved_at, saved_by) VALUES (?, ?, ?, ?)");
    for (const old of db.prepare("SELECT version, data, saved_at, saved_by FROM ledger_history ORDER BY version DESC LIMIT ?").all(REVISIONS_KEEP)) {
      insert.run(old.version, zlib.gzipSync(old.data), old.saved_at, old.saved_by);
    }
    db.exec("DROP TABLE ledger_history");
  }
  if (tables.has("ledger_daily")) db.exec("ALTER TABLE ledger_daily RENAME TO legacy_ledger_daily");
  db.exec("ALTER TABLE ledger RENAME TO legacy_ledger_json");
  console.log("الدفتر اتنقل من JSON للجداول. النسخة القديمة في legacy_ledger_json.");
}

// ---------- من الدفتر لصفوف ----------

function fits(type, value) {
  if (type === "s") return typeof value === "string";
  if (type === "i") return Number.isSafeInteger(value);
  return typeof value === "string" && value !== "";
}

// بيرجع [قيم الأعمدة، extra]. الحقل اللي مش موجود = NULL. الحقل اللي قيمته null بيتسجل في extra.$null.
// أي حقل مش متوقع أو نوعه غريب بيتحط في extra كما هو.
function splitRecord(record, fields, skip) {
  const values = [];
  const extra = {};
  const nulls = [];
  const known = new Set(skip);
  for (const [key, , type] of fields) {
    known.add(key);
    if (!Object.hasOwn(record, key)) values.push(null);
    else if (record[key] === null) {
      values.push(null);
      nulls.push(key);
    } else if (fits(type, record[key])) values.push(record[key]);
    else {
      values.push(null);
      extra[key] = record[key];
    }
  }
  for (const key of Object.keys(record)) if (!known.has(key)) extra[key] = record[key];
  if (nulls.length) extra.$null = nulls;
  return [values, Object.keys(extra).length ? JSON.stringify(extra) : null];
}

function fail(message) {
  throw Object.assign(new Error(message), { status: 400 });
}

function insertSql(table, columns) {
  return `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`;
}

// بيكتب الدفتر في الجداول: يضيف الجديد، ويعدّل اللي اتغير، ويمسح اللي اتشال. لازم يتنادي جوه transaction.
export function replaceLedgerRows(db, state, version, userId) {
  if (!state || typeof state !== "object" || Array.isArray(state)) fail("الدفتر شكله مش مظبوط.");

  const topExtra = {};
  const topNulls = [];
  const absent = [];
  for (const key of Object.keys(state)) {
    if (!ARRAY_KEYS.includes(key) && !TOP_FIELDS.some(([field]) => field === key)) topExtra[key] = state[key];
  }
  const topValues = TOP_FIELDS.map(([key]) => {
    const value = state[key];
    if (!Object.hasOwn(state, key)) return null;
    if (value === null) {
      topNulls.push(key);
      return null;
    }
    if (Number.isSafeInteger(value)) return value;
    topExtra[key] = value;
    return null;
  });

  for (const spec of TABLES) {
    const list = Object.hasOwn(state, spec.key) ? state[spec.key] : undefined;
    if (list === undefined) absent.push(spec.key);
    else if (!Array.isArray(list)) topExtra[spec.key] = list;
    const records = Array.isArray(list) ? list : [];
    const rows = [];
    const lineRows = [];
    const seen = new Set();
    records.forEach((record, position) => {
      if (!record || typeof record !== "object" || Array.isArray(record)) fail(`سجل غريب في ${spec.key}`);
      if (typeof record.id !== "string" || !record.id) fail(`سجل من غير رقم في ${spec.key}`);
      if (seen.has(record.id)) fail(`رقم متكرر في ${spec.key}: ${record.id}`);
      seen.add(record.id);
      const [values, extraText] = splitRecord(record, spec.fields, spec.lines ? ["id", "lines"] : ["id"]);
      const extra = extraText ? JSON.parse(extraText) : {};
      if (spec.lines) {
        if (!Object.hasOwn(record, "lines")) extra.$absent = ["lines"];
        else if (!Array.isArray(record.lines)) extra.lines = record.lines;
        else {
          record.lines.forEach((line, linePosition) => {
            if (!line || typeof line !== "object" || Array.isArray(line)) fail(`سطر غريب في ${spec.key}`);
            const [lineValues, lineExtra] = splitRecord(line, spec.lines.fields, []);
            lineRows.push([record.id, linePosition, ...lineValues, lineExtra]);
          });
        }
      }
      rows.push([record.id, position, ...values, Object.keys(extra).length ? JSON.stringify(extra) : null]);
    });
    syncTable(db, spec.table, ["id"], ["id", "position", ...spec.fields.map(([, column]) => column), "extra"], rows);
    if (spec.lines) {
      const keys = [spec.lines.parent, "position"];
      syncTable(db, spec.lines.table, keys, [...keys, ...spec.lines.fields.map(([, column]) => column), "extra"], lineRows);
    }
  }

  if (topNulls.length) topExtra.$null = topNulls;
  if (absent.length) topExtra.$absent = absent;
  db.prepare(`
    INSERT INTO ledger_meta (id, version, state_version, next_fridge_no, extra, updated_at, updated_by)
    VALUES (1, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET version = excluded.version, state_version = excluded.state_version,
      next_fridge_no = excluded.next_fridge_no, extra = excluded.extra,
      updated_at = excluded.updated_at, updated_by = excluded.updated_by
  `).run(version, ...topValues, Object.keys(topExtra).length ? JSON.stringify(topExtra) : null, new Date().toISOString(), userId ?? null);
}

// بيقارن الصفوف الجديدة باللي في الجدول، ويكتب الفرق بس.
function syncTable(db, table, keyColumns, columns, rows) {
  const keyOf = (values) => JSON.stringify(values.slice(0, keyColumns.length));
  const existing = new Map();
  for (const row of db.prepare(`SELECT ${columns.join(", ")} FROM ${table}`).all()) {
    const values = columns.map((column) => row[column]);
    existing.set(keyOf(values), JSON.stringify(values));
  }
  const where = keyColumns.map((column) => `${column} = ?`).join(" AND ");
  const remove = db.prepare(`DELETE FROM ${table} WHERE ${where}`);
  const updates = columns.filter((column) => !keyColumns.includes(column)).map((column) => `${column} = excluded.${column}`).join(", ");
  const upsert = db.prepare(`${insertSql(table, columns)} ON CONFLICT(${keyColumns.join(", ")}) DO UPDATE SET ${updates}`);
  const wanted = new Set();
  for (const values of rows) {
    const key = keyOf(values);
    wanted.add(key);
    if (existing.get(key) !== JSON.stringify(values)) upsert.run(...values);
  }
  for (const key of existing.keys()) if (!wanted.has(key)) remove.run(...JSON.parse(key));
}

// ---------- من صفوف للدفتر ----------

function joinRecord(row, fields, first) {
  const record = { ...first };
  const extra = row.extra ? JSON.parse(row.extra) : {};
  const nulls = new Set(extra.$null || []);
  for (const [key, column] of fields) {
    if (row[column] !== null) record[key] = row[column];
    else if (nulls.has(key)) record[key] = null;
  }
  for (const [key, value] of Object.entries(extra)) if (key !== "$null" && key !== "$absent") record[key] = value;
  return { record, extra };
}

export function composeLedger(db) {
  const meta = db.prepare("SELECT * FROM ledger_meta WHERE id = 1").get();
  if (!meta) return null;
  const extra = meta.extra ? JSON.parse(meta.extra) : {};
  const nulls = new Set(extra.$null || []);
  const absent = new Set(extra.$absent || []);
  const state = {};
  for (const [key, column] of TOP_FIELDS) {
    if (meta[column] !== null) state[key] = meta[column];
    else if (nulls.has(key)) state[key] = null;
  }
  for (const spec of TABLES) {
    if (absent.has(spec.key)) continue;
    if (Object.hasOwn(extra, spec.key)) continue;
    // نسخة احتياطية .db أقدم من الجدول ده: الدفتر فيها من غيره.
    if (!hasColumn(db, spec.table, "id")) continue;
    const rows = db.prepare(`SELECT * FROM ${spec.table} ORDER BY position`).all();
    let linesByParent = null;
    if (spec.lines) {
      linesByParent = new Map();
      for (const line of db.prepare(`SELECT * FROM ${spec.lines.table} ORDER BY ${spec.lines.parent}, position`).all()) {
        const parentId = line[spec.lines.parent];
        if (!linesByParent.has(parentId)) linesByParent.set(parentId, []);
        linesByParent.get(parentId).push(joinRecord(line, spec.lines.fields, {}).record);
      }
    }
    state[spec.key] = rows.map((row) => {
      const { record, extra: rowExtra } = joinRecord(row, spec.fields, { id: row.id });
      if (spec.lines && !Object.hasOwn(rowExtra, "lines") && !(rowExtra.$absent || []).includes("lines")) {
        record.lines = linesByParent.get(row.id) || [];
      }
      return record;
    });
  }
  for (const [key, value] of Object.entries(extra)) if (key !== "$null" && key !== "$absent") state[key] = value;
  return { version: meta.version, updatedAt: meta.updated_at, state };
}

export function packRevision(state) {
  return zlib.gzipSync(JSON.stringify(state));
}

export function readRevision(db, version) {
  const row = db.prepare("SELECT data_gz FROM ledger_revisions WHERE version = ?").get(version);
  return row ? JSON.parse(zlib.gunzipSync(row.data_gz).toString("utf8")) : null;
}

export function listRevisions(db) {
  return db.prepare(`
    SELECT ledger_revisions.version, saved_at, users.email AS saved_by, length(data_gz) AS bytes
    FROM ledger_revisions LEFT JOIN users ON users.id = ledger_revisions.saved_by
    ORDER BY version DESC LIMIT 100
  `).all();
}

// JSON بترتيب مفاتيح ثابت، عشان المقارنة ما تتأثرش بترتيب الحقول.
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function ledgerVersion(db) {
  return db.prepare("SELECT version FROM ledger_meta WHERE id = 1").get()?.version ?? 0;
}

// العلاقات المكسورة بلغة مفهومة: جدول كذا، سجل كذا، بيشاور على حاجة مش موجودة.
function brokenLinks(db) {
  return db.prepare("PRAGMA foreign_key_check").all().slice(0, 10).map((item) => {
    const id = db.prepare(`SELECT * FROM ${item.table} WHERE rowid = ?`).get(item.rowid);
    return `${item.table} (${id?.id ?? id?.sale_id ?? id?.loose_sale_id ?? item.rowid}) → ${item.parent}`;
  });
}

// الحفظ: { ok, version } أو { conflict, version }.
export function writeLedger(db, baseVersion, state, userId) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const current = ledgerVersion(db);
    if (baseVersion !== current) {
      db.exec("ROLLBACK");
      return { conflict: true, version: current };
    }
    const version = current + 1;
    replaceLedgerRows(db, state, version, userId);
    const broken = brokenLinks(db);
    if (broken.length) {
      fail(`الدفتر فيه سجلات بتشاور على حاجة مش موجودة: ${broken.join("، ")}`);
    }
    const text = canonical(state);
    if (canonical(composeLedger(db).state) !== text) {
      throw new Error("الدفتر بعد الحفظ مش زي اللي اتبعت. الحفظ اتلغى. راجع TABLES في db.js.");
    }
    const now = new Date().toISOString();
    db.prepare("INSERT INTO ledger_revisions (version, data_gz, saved_at, saved_by) VALUES (?, ?, ?, ?)").run(version, packRevision(state), now, userId ?? null);
    db.prepare("DELETE FROM ledger_revisions WHERE version <= ?").run(version - REVISIONS_KEEP);
    db.exec("COMMIT");
    return { ok: true, version };
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch { /* اتقفلت خلاص */ }
    throw error;
  }
}

// عدد الصفوف في كل جدول: للنسخ الاحتياطي والمراجعة.
export function rowCounts(db) {
  const counts = {};
  for (const spec of TABLES) {
    counts[spec.table] = db.prepare(`SELECT count(*) AS n FROM ${spec.table}`).get().n;
    if (spec.lines) counts[spec.lines.table] = db.prepare(`SELECT count(*) AS n FROM ${spec.lines.table}`).get().n;
  }
  return counts;
}
