// سيرفر السنهوي: Express + SQLite.
// بيقدّم ملفات الواجهة، ويعمل الدخول، ويحفظ الدفتر في جداول (db.js و schema.sql)، ويعمل نسخة كل ليلة (backup.js).
// قواعد الكمية والفلوس فاضلة في logic.js زي ما هي.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { openDb, setupSchema, composeLedger, writeLedger, ledgerVersion, rowCounts, listRevisions, readRevision } from "./db.js";
import { backupSettings, runBackup, listBackups, startBackupScheduler, restoreLedger } from "./backup.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, "data"));
const PORT = Number(process.env.PORT || 8080);
const SESSION_DAYS = 30;
const BACKUP = backupSettings(process.env, DATA_DIR);
const COOKIE = "sanhawi_sid";
const PUBLIC_FILES = {
  "/": "index.html",
  "/index.html": "index.html",
  "/app.js": "app.js",
  "/logic.js": "logic.js",
  "/styles.css": "styles.css",
  "/favicon.svg": "favicon.svg",
  "/apple-touch-icon.png": "apple-touch-icon.png",
};

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = openDb(path.join(DATA_DIR, "sanhawi.db"));
setupSchema(db);

// ---------- الباسوورد ----------

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

function checkPassword(password, stored) {
  const [kind, saltB64, hashB64] = String(stored).split("$");
  if (kind !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, "base64"), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString("hex"));

function normEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function addUser(email, password, name = "") {
  email = normEmail(email);
  if (!email.includes("@")) throw new Error("البريد مش صح.");
  if (String(password || "").length < 8) throw new Error("كلمة السر لازم 8 حروف على الأقل.");
  db.prepare("INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)").run(email, name, hashPassword(password));
}

function setPassword(email, password) {
  if (String(password || "").length < 8) throw new Error("كلمة السر لازم 8 حروف على الأقل.");
  const result = db.prepare("UPDATE users SET password_hash = ? WHERE email = ?").run(hashPassword(password), normEmail(email));
  if (!result.changes) throw new Error("مفيش مستخدم بالبريد ده.");
  db.prepare("DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = ?)").run(normEmail(email));
}

// ---------- أوامر من التيرمنال ----------

const [command, ...args] = process.argv.slice(2);
if (command) {
  try {
    if (command === "add-user") {
      const [email, password, ...name] = args;
      addUser(email, password, name.join(" "));
      console.log(`اتضاف ${normEmail(email)}`);
    } else if (command === "set-password") {
      setPassword(args[0], args[1]);
      console.log("كلمة السر اتغيرت، وكل الجلسات القديمة اتقفلت.");
    } else if (command === "remove-user") {
      const result = db.prepare("DELETE FROM users WHERE email = ?").run(normEmail(args[0]));
      console.log(result.changes ? "اتمسح." : "مفيش مستخدم بالبريد ده.");
    } else if (command === "list-users") {
      for (const user of db.prepare("SELECT email, name, created_at FROM users ORDER BY id").all()) {
        console.log(`${user.email}\t${user.name}\t${user.created_at}`);
      }
    } else if (command === "export") {
      process.stdout.write(JSON.stringify(composeLedger(db)?.state ?? null));
    } else if (command === "backup") {
      const result = runBackup(db, BACKUP, "manual");
      if (!result.ok) throw new Error(`النسخة فشلت: ${result.error}`);
      console.log(`اتعملت: ${result.dbFile}\n       ${result.jsonFile}`);
    } else if (command === "backups") {
      for (const run of listBackups(db)) {
        console.log(`${run.day}\t${run.reason}\t${run.status}\tنسخة ${run.ledger_version ?? "-"}\t${run.db_file || run.error || ""}`);
      }
    } else if (command === "restore" || command === "import") {
      if (!args[0]) throw new Error("اكتب مسار الملف: .db أو .json");
      const result = restoreLedger(db, BACKUP, args[0]);
      console.log(`الدفتر رجع من ${args[0]}، وبقى النسخة ${result.version}.`);
      if (result.safetyCopy) console.log(`الوضع اللي قبل الرجوع اتحفظ في ${result.safetyCopy}`);
    } else if (command === "revisions") {
      for (const rev of listRevisions(db)) console.log(`${rev.version}\t${rev.saved_at}\t${rev.saved_by || "-"}`);
    } else if (command === "restore-revision") {
      const state = readRevision(db, Number(args[0]));
      if (!state) throw new Error("النسخة دي مش موجودة. شوف: node server.js revisions");
      const safety = runBackup(db, BACKUP, "before-restore");
      if (!safety.ok) throw new Error(`ما قدرتش آخد نسخة قبل الرجوع: ${safety.error}`);
      const result = writeLedger(db, ledgerVersion(db), state, null);
      console.log(`الدفتر رجع لشكل النسخة ${args[0]}، وبقى النسخة ${result.version}. اللي قبلها في ${safety.dbFile}`);
    } else if (command === "counts") {
      console.table(rowCounts(db));
    } else {
      console.log("الأوامر: add-user <email> <password> [name] | set-password <email> <password> | remove-user <email> | list-users | export | backup | backups | restore <file.db|file.json> | revisions | restore-revision <version> | counts");
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
  db.close();
  process.exit();
}

// أول تشغيل: لو مفيش مستخدمين و ADMIN_EMAIL و ADMIN_PASSWORD موجودين في البيئة، اعمل أول حساب.
if (!db.prepare("SELECT 1 FROM users LIMIT 1").get()) {
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    addUser(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD, "المدير");
    console.log(`اتعمل أول حساب: ${normEmail(process.env.ADMIN_EMAIL)}`);
  } else {
    console.warn("مفيش ولا مستخدم. حط ADMIN_EMAIL و ADMIN_PASSWORD، أو شغّل: node server.js add-user <email> <password>");
  }
}

// ---------- الجلسات ----------

function tokenHash(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function readCookie(req, name) {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function setSessionCookie(req, res, token, maxAgeSeconds) {
  const secure = req.secure ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`);
}

function currentUser(req) {
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  const row = db.prepare(`
    SELECT users.id, users.email, users.name, sessions.expires_at
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ?
  `).get(tokenHash(token));
  if (!row || row.expires_at < Date.now()) return null;
  return row;
}

function requireUser(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: "لازم تدخل الأول." });
  req.user = user;
  next();
}

// محاولات الدخول الغلط: 10 كل ربع ساعة لكل عنوان.
const failures = new Map();
function tooManyFailures(key) {
  const entry = failures.get(key);
  if (!entry || entry.until < Date.now()) return false;
  return entry.count >= 10;
}
function noteFailure(key) {
  const entry = failures.get(key);
  if (!entry || entry.until < Date.now()) failures.set(key, { count: 1, until: Date.now() + 15 * 60 * 1000 });
  else entry.count += 1;
}

setInterval(() => {
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(Date.now());
  for (const [key, entry] of failures) if (entry.until < Date.now()) failures.delete(key);
}, 60 * 60 * 1000).unref();

// ---------- السيرفر ----------

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  next();
});

// أي طلب بيغيّر حاجة لازم يكون JSON ومن نفس الموقع.
app.use("/api", (req, res, next) => {
  if (req.method === "GET") return next();
  if (!req.is("application/json")) return res.status(415).json({ error: "JSON بس." });
  const origin = req.headers.origin;
  if (origin) {
    let sameSite = false;
    try { sameSite = new URL(origin).host === req.headers.host; } catch { sameSite = false; }
    if (!sameSite) return res.status(403).json({ error: "طلب من موقع تاني." });
  }
  next();
});

app.get("/healthz", (req, res) => res.json({ ok: true }));

app.post("/api/login", express.json({ limit: "10kb" }), (req, res) => {
  const email = normEmail(req.body?.email);
  const password = String(req.body?.password || "");
  const key = req.ip;
  if (tooManyFailures(key)) return res.status(429).json({ error: "محاولات كتير. استنى ربع ساعة وجرّب تاني." });
  const user = db.prepare("SELECT id, email, name, password_hash FROM users WHERE email = ?").get(email);
  const ok = checkPassword(password, user ? user.password_hash : DUMMY_HASH) && Boolean(user);
  if (!ok) {
    noteFailure(key);
    return res.status(401).json({ error: "البريد أو كلمة السر مش صح." });
  }
  const token = crypto.randomBytes(32).toString("base64url");
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(tokenHash(token), user.id, Date.now() + maxAge * 1000);
  setSessionCookie(req, res, token, maxAge);
  res.json({ email: user.email, name: user.name });
});

app.post("/api/logout", (req, res) => {
  const token = readCookie(req, COOKIE);
  if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash(token));
  setSessionCookie(req, res, "", 0);
  res.json({ ok: true });
});

app.get("/api/me", requireUser, (req, res) => {
  res.json({ email: req.user.email, name: req.user.name });
});

app.get("/api/ledger", requireUser, (req, res) => {
  const ledger = composeLedger(db);
  res.setHeader("Cache-Control", "no-store");
  res.json(ledger ? { version: ledger.version, updatedAt: ledger.updatedAt, data: ledger.state } : { version: 0, data: null });
});

app.get("/api/ledger/version", requireUser, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ version: ledgerVersion(db) });
});

app.put("/api/ledger", requireUser, express.json({ limit: "20mb" }), (req, res) => {
  const baseVersion = Number(req.body?.baseVersion);
  const data = req.body?.data;
  if (!Number.isInteger(baseVersion) || baseVersion < 0) return res.status(400).json({ error: "رقم النسخة ناقص." });
  if (!data || !Array.isArray(data.fridges) || !Array.isArray(data.lands)) return res.status(400).json({ error: "الدفتر شكله مش مظبوط." });
  const result = writeLedger(db, baseVersion, data, req.user.id);
  if (result.conflict) return res.status(409).json({ error: "الدفتر اتعدّل من جهاز تاني.", version: result.version });
  res.json({ version: result.version });
});

// النسخ الاحتياطية: القايمة، وتنزيل JSON. ملف .db ما بيتنزلش من هنا لأن فيه الباسووردات المتشفرة.
app.get("/api/backups", requireUser, (req, res) => {
  res.json(listBackups(db).map((run) => ({
    day: run.day, reason: run.reason, status: run.status, version: run.ledger_version,
    finishedAt: run.finished_at, file: run.json_file, error: run.error,
  })));
});

app.get("/api/backups/:file", requireUser, (req, res) => {
  const name = req.params.file;
  if (!/^sanhawi-[\w-]+\.json$/.test(name)) return res.status(404).json({ error: "مش موجود." });
  const file = path.join(BACKUP.dir, name);
  if (!fs.existsSync(file)) return res.status(404).json({ error: "مش موجود." });
  res.download(file, name);
});

app.use("/api", (req, res) => res.status(404).json({ error: "مش موجود." }));

app.get(Object.keys(PUBLIC_FILES), (req, res) => {
  res.setHeader("Cache-Control", "no-cache");
  res.sendFile(path.join(ROOT, PUBLIC_FILES[req.path]));
});

app.use((req, res) => res.status(404).send("مش موجود."));

app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  const status = error.status || error.statusCode || 500;
  const message = status === 413 ? "الدفتر أكبر من المسموح." : status === 400 && error.message ? error.message : "حصلت مشكلة في السيرفر.";
  res.status(status).json({ error: message });
});

const server = app.listen(PORT, () => console.log(`السنهوي شغال على http://localhost:${PORT}`));
const stopBackups = startBackupScheduler(db, BACKUP);

function shutdown() {
  stopBackups();
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
