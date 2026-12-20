// النسخ الاحتياطي: job كل ليلة، وأمر يدوي، والرجوع لنسخة.
// كل نسخة ملفين في BACKUP_DIR:
//   sanhawi-YYYY-MM-DD.db    نسخة كاملة من قاعدة البيانات بكل الجداول (من غير الجلسات).
//   sanhawi-YYYY-MM-DD.json  الدفتر كـ JSON، ينفع يترجع بـ restore حتى على سيرفر جديد.
// النسخة بتتراجع قبل ما تتحسب: integrity_check، ونفس عدد الصفوف في كل جدول، ونفس رقم النسخة.

import fs from "node:fs";
import path from "node:path";
import { openDb, composeLedger, writeLedger, ledgerVersion, rowCounts } from "./db.js";

const RUNS_KEEP = 400;
const RETRY_MINUTES = 60;

export function backupSettings(env, dataDir) {
  return {
    dir: path.resolve(env.BACKUP_DIR || path.join(dataDir, "backups")),
    hour: clampHour(env.BACKUP_HOUR, 2),
    tz: env.BACKUP_TZ || "Africa/Cairo",
    keepDays: Math.max(1, Number(env.BACKUP_KEEP_DAYS) || 30),
    enabled: env.BACKUP_ENABLED !== "false",
  };
}

function clampHour(value, fallback) {
  const hour = Number(value);
  return Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : fallback;
}

// اليوم والساعة بتوقيت المكان، مش بتوقيت السيرفر.
export function localClock(tz, date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(date).map((part) => [part.type, part.value]));
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}${parts.minute}${parts.second}`,
    hour: Number(parts.hour),
  };
}

function sqlString(text) {
  return `'${String(text).replace(/'/g, "''")}'`;
}

function sameCounts(a, b) {
  return Object.keys(a).every((key) => a[key] === b[key]);
}

export function runBackup(db, settings, reason = "manual") {
  fs.mkdirSync(settings.dir, { recursive: true });
  const clock = localClock(settings.tz);
  const base = reason === "nightly" ? `sanhawi-${clock.day}` : `sanhawi-${clock.day}-${clock.time}-${reason}`;
  const dbFile = path.join(settings.dir, `${base}.db`);
  const jsonFile = path.join(settings.dir, `${base}.json`);
  const tmpDb = `${dbFile}.tmp`;
  const tmpJson = `${jsonFile}.tmp`;
  const runId = db.prepare("INSERT INTO backup_runs (day, reason, started_at, status) VALUES (?, ?, ?, 'running')")
    .run(clock.day, reason, new Date().toISOString()).lastInsertRowid;

  try {
    for (const file of [tmpDb, tmpJson]) fs.rmSync(file, { force: true });

    // VACUUM INTO بياخد صورة ثابتة من القاعدة كلها حتى والسيرفر شغال.
    // node:sqlite متزامن، فمفيش حفظ ممكن يدخل بين النسخ والمقارنة تحت.
    db.exec(`VACUUM INTO ${sqlString(tmpDb)}`);
    const liveVersion = ledgerVersion(db);
    const liveCounts = rowCounts(db);

    const copy = openDb(tmpDb, { wal: false });
    let ledger;
    try {
      copy.exec("DELETE FROM sessions;");
      const integrity = copy.prepare("PRAGMA integrity_check").get();
      if (Object.values(integrity)[0] !== "ok") throw new Error(`integrity_check: ${Object.values(integrity)[0]}`);
      if (copy.prepare("PRAGMA foreign_key_check").all().length) throw new Error("النسخة فيها علاقات مكسورة");
      if (ledgerVersion(copy) !== liveVersion) throw new Error("رقم النسخة مش زي القاعدة الأصلية");
      if (!sameCounts(liveCounts, rowCounts(copy))) throw new Error("عدد الصفوف مش زي القاعدة الأصلية");
      ledger = composeLedger(copy);
    } finally {
      copy.close();
    }

    fs.writeFileSync(tmpJson, JSON.stringify({
      app: "sanhawi",
      backedUpAt: new Date().toISOString(),
      version: ledger?.version ?? 0,
      counts: liveCounts,
      data: ledger?.state ?? null,
    }));
    fs.renameSync(tmpDb, dbFile);
    fs.renameSync(tmpJson, jsonFile);
    const bytes = fs.statSync(dbFile).size + fs.statSync(jsonFile).size;

    db.prepare(`UPDATE backup_runs SET finished_at = ?, status = 'ok', ledger_version = ?, db_file = ?, json_file = ?, bytes = ? WHERE id = ?`)
      .run(new Date().toISOString(), liveVersion, path.basename(dbFile), path.basename(jsonFile), bytes, runId);
    const removed = pruneBackups(settings);
    db.prepare("DELETE FROM backup_runs WHERE id <= ?").run(Number(runId) - RUNS_KEEP);
    return { ok: true, dbFile, jsonFile, version: liveVersion, bytes, removed };
  } catch (error) {
    for (const file of [tmpDb, tmpJson]) fs.rmSync(file, { force: true });
    db.prepare("UPDATE backup_runs SET finished_at = ?, status = 'failed', error = ? WHERE id = ?")
      .run(new Date().toISOString(), String(error.message || error), runId);
    return { ok: false, error: String(error.message || error) };
  }
}

// يمسح النسخ الأقدم من keepDays، ويسيب دايمًا آخر 3 نسخ مهما كان عمرها.
function pruneBackups(settings) {
  const pattern = /^sanhawi-(\d{4}-\d{2}-\d{2})(-.+)?\.(db|json)$/;
  const files = fs.readdirSync(settings.dir).filter((name) => pattern.test(name)).sort();
  const days = [...new Set(files.map((name) => name.match(pattern)[1]))].sort();
  const keepNewest = new Set(days.slice(-3));
  const cutoff = new Date(Date.now() - settings.keepDays * 24 * 60 * 60 * 1000);
  const cutoffDay = localClock(settings.tz, cutoff).day;
  const removed = [];
  for (const name of files) {
    const day = name.match(pattern)[1];
    if (day < cutoffDay && !keepNewest.has(day)) {
      fs.rmSync(path.join(settings.dir, name), { force: true });
      removed.push(name);
    }
  }
  return removed;
}

export function listBackups(db) {
  return db.prepare(`
    SELECT id, day, reason, started_at, finished_at, status, ledger_version, db_file, json_file, bytes, error
    FROM backup_runs ORDER BY id DESC LIMIT 60
  `).all();
}

// كل دقيقة: لو الساعة عدّت BACKUP_HOUR ومفيش نسخة ناجحة النهارده، اعمل نسخة.
// ده بيغطي كمان السيرفر اللي كان واقف وقت الـ backup: أول ما يقوم بعد الساعة دي يعمله.
export function startBackupScheduler(db, settings, log = console) {
  if (!settings.enabled) {
    log.warn("النسخ الاحتياطي الليلي مقفول (BACKUP_ENABLED=false).");
    return () => {};
  }
  let lastAttempt = 0;
  const tick = () => {
    const clock = localClock(settings.tz);
    if (clock.hour < settings.hour) return;
    const done = db.prepare("SELECT 1 FROM backup_runs WHERE day = ? AND reason = 'nightly' AND status = 'ok'").get(clock.day);
    if (done) return;
    if (Date.now() - lastAttempt < RETRY_MINUTES * 60 * 1000) return;
    lastAttempt = Date.now();
    const result = runBackup(db, settings, "nightly");
    if (result.ok) log.log(`نسخة ${clock.day} اتعملت: ${path.basename(result.dbFile)} (النسخة ${result.version})`);
    else log.error(`النسخة الليلية فشلت، هتتجرب تاني بعد ${RETRY_MINUTES} دقيقة: ${result.error}`);
  };
  const first = setTimeout(tick, 10_000);
  const timer = setInterval(tick, 60_000);
  first.unref();
  timer.unref();
  log.log(`النسخ الاحتياطي كل يوم الساعة ${settings.hour}:00 بتوقيت ${settings.tz} في ${settings.dir}`);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}

// الرجوع لنسخة: بياخد نسخة من الوضع الحالي الأول، وبعدين يكتب الدفتر من الملف كنسخة جديدة.
// الحسابات والباسووردات ما بتتغيرش.
export function restoreLedger(db, settings, file) {
  const resolved = path.resolve(file);
  let state;
  if (resolved.endsWith(".db")) {
    const source = openDb(resolved, { readOnly: true });
    try {
      state = composeLedger(source)?.state;
    } finally {
      source.close();
    }
  } else {
    const parsed = JSON.parse(fs.readFileSync(resolved, "utf8"));
    state = parsed && parsed.app === "sanhawi" && Object.hasOwn(parsed, "data") ? parsed.data : parsed;
  }
  if (!state || !Array.isArray(state.fridges) || !Array.isArray(state.lands)) throw new Error("الملف ده مفيهوش دفتر.");
  const before = ledgerVersion(db) > 0 ? runBackup(db, settings, "before-restore") : { ok: true };
  if (!before.ok) throw new Error(`ما قدرتش آخد نسخة من الوضع الحالي قبل الرجوع: ${before.error}`);
  const result = writeLedger(db, ledgerVersion(db), state, null);
  return { version: result.version, safetyCopy: before.dbFile || null };
}
