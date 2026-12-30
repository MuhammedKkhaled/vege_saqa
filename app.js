import {
  EXPENSE_KINDS,
  EXPENSE_LABELS,
  FRIDGE_DOUBLE_TENTHS,
  addFridge,
  addLand,
  addSupplier,
  addTrader,
  clearFridge,
  commissionPiasters,
  createState,
  dablDayInvoice,
  formatThousandths,
  fridgeLoadThousandths,
  fridgeLots,
  fridgeRemainingKg,
  fridgeStory,
  landById,
  landSizeText,
  landStory,
  lotBalance,
  migrateState,
  lotOccupiedThousandths,
  lotRemainingKg,
  postDiscount,
  looseDue,
  postExpense,
  postOldDebt,
  postLooseSale,
  postPayment,
  postReceipt,
  postSale,
  postSplitReceipt,
  postTransfer,
  receiptExpenseDays,
  renameFridge,
  releaseFinishedLots,
  removeOldDebt,
  setDayCommission,
  setDayExpense,
  settleTrader,
  supplierById,
  traderBalance,
  updateLand,
  updateOldDebt,
  updateReceipt,
  updateReceiptKg,
  updateSale,
  updateSupplier,
  weightBooks,
} from "./logic.js";

const PAY_LABELS = { cash: "كاش", credit: "أجل" };

let state = createState();
let view = "fridges";
let traderId = null;
let settleId = null;
let editSaleId = null;
let historyFridgeId = null;
let historyLandId = null;
let editLandLoadId = null;
let editReceiptId = null;
let editFridgeId = null;
let clearFridgeId = null;
let transferReceiptId = null;
let editSupplierId = null;
let editLandId = null;
let looseInvoiceId = null;
let receiptInvoiceId = null;
let settlementSlipId = null;
let dayDate = "";
let intakeDate = "";
let expenseLandId = null;
let dayReceiptId = "";
let editDayExpenseKind = null;
let flash = null;
let traderPickForm = null;

const formatNumber = new Intl.NumberFormat("ar-EG", { numberingSystem: "latn" });

function num(value) {
  return formatNumber.format(value);
}

function egp(piasters) {
  const negative = piasters < 0;
  const absolute = Math.abs(piasters);
  const pounds = Math.floor(absolute / 100);
  const rest = absolute % 100;
  const body = rest === 0 ? num(pounds) : `${num(pounds)}.${String(rest).padStart(2, "0")}`;
  return `${negative ? "−" : ""}${body} جنيه`;
}

function poundsToPiasters(raw) {
  const text = String(raw ?? "").trim().replace("٫", ".").replace(",", ".");
  if (!text) return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
}

function piastersToInput(piasters) {
  const pounds = Math.floor(Math.abs(piasters) / 100);
  const rest = Math.abs(piasters) % 100;
  return rest ? `${pounds}.${String(rest).padStart(2, "0")}` : String(pounds);
}

function doublesToTenths(raw) {
  const text = String(raw ?? "").trim().replace("٫", ".").replace(",", ".");
  if (!/^\d+(\.\d)?$/.test(text)) return null;
  const [whole, fraction = "0"] = text.split(".");
  return Number(whole) * 10 + Number(fraction);
}

function tonsToKg(raw) {
  const text = String(raw ?? "").trim().replace("٫", ".").replace(",", ".");
  if (!text) return 0;
  if (!/^\d+(\.\d{1,3})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return Number(whole) * 1000 + Number((fraction + "000").slice(0, 3));
}

function kilosToKg(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return 0;
  if (!/^\d+$/.test(text)) return null;
  return Number(text);
}

function weightText(kg) {
  const tons = Math.floor(kg / 1000);
  const rest = kg % 1000;
  if (tons && rest) return `${num(tons)} طن و ${num(rest)} كيلو`;
  if (tons) return `${num(tons)} طن`;
  return `${num(rest)} كيلو`;
}

function doublesText(thousandths) {
  return formatThousandths(thousandths);
}

function formatDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  const weekday = new Intl.DateTimeFormat("ar-EG", { weekday: "long" }).format(new Date(year, month - 1, day));
  return `${weekday} ${day}/${month}/${year}`;
}

function todayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

let undoStack = [];
let savedSnapshot = null;

// ---------- الحفظ على السيرفر ----------
// الدفتر كله بيتبعت للسيرفر بعد كل حركة، ومعاه رقم آخر نسخة شافها الجهاز ده.
// لو جهاز تاني حفظ في النص، السيرفر يرفض (409) والدفتر يتحمّل من جديد.

let serverVersion = 0;
let dirty = false;
let syncing = false;
let syncProblem = null;
let remoteNewer = false;

async function api(method, url, body) {
  const options = { method, headers: {}, credentials: "same-origin" };
  if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  return fetch(url, options);
}

function renderSync() {
  const line = document.querySelector("#sync-line");
  if (!line) return;
  let html = "";
  if (syncProblem === "offline") html = "مش متصل بالسيرفر. الحركة متسجلة هنا، وهتتحفظ أول ما النت يرجع. ما تقفلش الصفحة.";
  else if (syncProblem === "error") html = "السيرفر رفض الحفظ. حدّث الصفحة وراجع آخر حركة.";
  else if (remoteNewer) html = `فيه حركات جديدة من جهاز تاني. <button type="button" data-pull-remote>حمّلها</button>`;
  else if (dirty || syncing) html = "بيحفظ…";
  line.innerHTML = html;
  line.hidden = !html;
  line.classList.toggle("warn", Boolean(syncProblem));
}

function save() {
  const next = JSON.stringify(state);
  if (savedSnapshot !== null && savedSnapshot !== next) {
    undoStack.push(savedSnapshot);
    if (undoStack.length > 30) undoStack.shift();
  }
  if (savedSnapshot === next && serverVersion > 0) return;
  savedSnapshot = next;
  dirty = true;
  sync();
}

async function sync() {
  if (syncing) return;
  syncing = true;
  renderSync();
  try {
    while (dirty) {
      dirty = false;
      const body = `{"baseVersion":${serverVersion},"data":${savedSnapshot}}`;
      const response = await api("PUT", "/api/ledger", body);
      if (response.status === 409) {
        await pullFromServer("حد تاني سجّل في الدفتر في نفس الوقت، فآخر حركة بتاعتك ما اتحفظتش. الدفتر اتحمّل من جديد، راجعه وسجّل الحركة تاني لو لسه ناقصة.");
        break;
      }
      if (response.status === 401) {
        syncProblem = null;
        dirty = true;
        showGate("الجلسة خلصت. ادخل تاني، والحركة هتتحفظ.");
        break;
      }
      if (!response.ok) {
        syncProblem = "error";
        break;
      }
      serverVersion = (await response.json()).version;
      syncProblem = null;
      remoteNewer = false;
    }
  } catch {
    dirty = true;
    syncProblem = "offline";
    setTimeout(sync, 5000);
  } finally {
    syncing = false;
    renderSync();
  }
}

async function fetchLedger() {
  const response = await api("GET", "/api/ledger");
  if (response.status === 401) throw Object.assign(new Error("auth"), { auth: true });
  if (!response.ok) throw new Error("load");
  return response.json();
}

function clearOpenEdits() {
  if (receiptInvoiceId && !state.receipts.some((item) => item.id === receiptInvoiceId)) receiptInvoiceId = null;
  if (traderId && !state.traders.some((item) => item.id === traderId)) traderId = null;
  editReceiptId = null;
  editSaleId = null;
  editLandLoadId = null;
  looseInvoiceId = null;
  settlementSlipId = null;
  transferReceiptId = null;
}

async function pullFromServer(message) {
  const remote = await fetchLedger();
  serverVersion = remote.version;
  dirty = false;
  syncProblem = null;
  remoteNewer = false;
  undoStack = [];
  if (remote.data) {
    state = migrateState(remote.data);
    savedSnapshot = JSON.stringify(state);
  }
  clearOpenEdits();
  setFlash(message.startsWith("حد تاني") ? "error" : "ok", message);
  render();
}

async function checkRemote() {
  if (!ledgerStarted || dirty || syncing || document.querySelector("#app").hidden) return;
  try {
    const response = await api("GET", "/api/ledger/version");
    if (!response.ok) return;
    const { version } = await response.json();
    if (version > serverVersion && !remoteNewer) {
      remoteNewer = true;
      renderSync();
    }
  } catch {
    /* النت فاصل؛ هنجرب المرة الجاية */
  }
}

// وصف كل نوع سجل في رسالة «ارجع خطوة». الأسماء بتتقري من الدفتر الحالي.
const STEP_RECORDS = {
  receipts(item) {
    if (item.sourceReceiptId) {
      const source = state.receipts.find((other) => other.id === item.sourceReceiptId);
      return `ترحيل ${weightText(item.kg)} (${dablLabel(item)}) من ${lotParts(source).fridge} إلى ${lotParts(item).fridge}، ${formatDate(item.date)}`;
    }
    return `استلام ${weightText(item.kg)} (${dablLabel(item)}) في ${lotParts(item).fridge} بسعر ${egp(item.pricePerKgPiasters)} للكيلو، ${formatDate(item.date)}`;
  },
  sales: (item) => `بيعة ${weightText(saleNet(item))} (${saleDabls(item)}) للبياع ${stepTrader(item)} بـ ${egp(item.totalPiasters)}${stepLabor(item)}، ${PAY_LABELS[item.payType] || "أجل"}، ${formatDate(item.date)}`,
  looseSales: (item) => `بيعة فرط ${weightText(item.lines.reduce((sum, line) => sum + line.kg, 0))} (${looseDabls(item)}) للبياع ${stepTrader(item)} بـ ${egp(looseDue(item))}${stepLabor(item)}، ${PAY_LABELS[item.payType] || "أجل"}، ${formatDate(item.date)}`,
  payments: (item) => `دفعة ${egp(item.amountPiasters)} من البياع ${stepTrader(item)}، ${formatDate(item.date)}`,
  discounts: (item) => `خصم ${egp(item.amountPiasters)} للبياع ${stepTrader(item)}، ${formatDate(item.date)}`,
  oldDebts: (item) => `مديونية قديمة ${egp(item.amountPiasters)} على البياع ${stepTrader(item)}، ${formatDate(item.date)}`,
  expenses: (item) => `مصروف ${EXPENSE_LABELS[item.kind]} ${egp(item.amountPiasters)} على ${dablLabel(state.receipts.find((other) => other.id === item.receiptId))}، ${formatDate(item.date)}`,
  daySheets: (item) => `عمولة ${num(item.commissionTenths / 10)}% في فاتورة اليوم على ${dablLabel(state.receipts.find((other) => other.id === item.receiptId))}، ${formatDate(item.date)}`,
  traders: (item) => `البياع «${item.name}»`,
  suppliers: (item) => `المورد «${item.name}»`,
  lands: (item) => `الأرض «${item.name}»`,
  fridges: (item) => `التلاجة «${item.name}»`,
};

function stepTrader(item) {
  return state.traders.find((trader) => trader.id === item.traderId)?.name || "—";
}

function stepLabor(item) {
  return item.laborPiasters ? ` وعمالة ${egp(item.laborPiasters)}` : "";
}

// الفرق بين الدفتر قبل آخر خطوة وبعدها، بالكلام.
function describeStep(before, after) {
  const lines = [];
  for (const [key, describe] of Object.entries(STEP_RECORDS)) {
    const old = new Map((before[key] || []).map((item) => [item.id, item]));
    const added = [];
    const pairs = [];
    for (const item of after[key] || []) {
      const was = old.get(item.id);
      if (!was) added.push(item);
      else if (JSON.stringify(was) !== JSON.stringify(item)) pairs.push([was, item]);
      old.delete(item.id);
    }
    const removed = [...old.values()];
    if (key === "expenses") {
      // تعديل مصروف في فاتورة اليوم بيمسح القديم ويسجل واحد جديد مكانه.
      for (const item of [...added]) {
        const index = removed.findIndex((was) => was.receiptId === item.receiptId && was.date === item.date && was.kind === item.kind);
        if (index < 0) continue;
        pairs.push([removed.splice(index, 1)[0], item]);
        added.splice(added.indexOf(item), 1);
      }
    }
    for (const item of added) lines.push(`هيتلغي: ${describe(item)}`);
    for (const item of removed) lines.push(`هيرجع بعد ما اتمسح: ${describe(item)}`);
    for (const [was, item] of pairs) {
      const from = describe(item);
      const to = describe(was);
      if (from === to) lines.push(`هيتلغي التعديل على: ${from}`);
      else lines.push(`هيتلغي التعديل: ${from}`, `وهيرجع زي ما كان: ${to}`);
    }
  }
  const known = new Set((before.movements || []).map((item) => item.id));
  const cleared = new Map();
  for (const item of after.movements || []) {
    if (!item.clearId || known.has(item.id)) continue;
    const kg = cleared.get(item.fridgeId) || 0;
    cleared.set(item.fridgeId, kg + item.kg);
  }
  for (const [fridgeId, kg] of cleared) {
    const fridge = after.fridges.find((item) => item.id === fridgeId);
    lines.push(`هيتلغي: تفضية ${fridge?.name || "التلاجة"}، وهيرجع فيها ${weightText(kg)}`);
  }
  return lines.length ? lines : ["هيتلغي آخر تعديل اتسجل في الدفتر."];
}

function renderUndoModal() {
  const lines = describeStep(JSON.parse(undoStack.at(-1)), state);
  return `<div class="modal-back" id="undo-modal">
    <section class="sheet modal" role="alertdialog" aria-modal="true" aria-labelledby="undo-title">
      <h3 id="undo-title">ترجع آخر خطوة؟</h3>
      <ul class="undo-lines">${lines.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>
      <p class="help">لو رجعتها وعاوزها تاني، هتسجلها من الأول.</p>
      <p class="row">
        <button type="button" class="btn" data-undo-confirm>أيوه، ارجع الخطوة</button>
        <button type="button" class="btn secondary" data-undo-close>لا، سيبها</button>
      </p>
    </section>
  </div>`;
}

function undoLast() {
  const previous = undoStack.pop();
  if (!previous) return;
  state = JSON.parse(previous);
  savedSnapshot = previous;
  dirty = true;
  sync();
  clearOpenEdits();
  setFlash("ok", "رجعت آخر خطوة.");
  render();
}

async function load() {
  const remote = await fetchLedger();
  serverVersion = remote.version;
  undoStack = [];
  savedSnapshot = null;
  dirty = false;
  syncProblem = null;
  remoteNewer = false;
  const parsed = remote.data;
  if (!parsed) {
    // أول مرة: دفتر فاضي بتلاجة واحدة.
    state = createState();
    addFridge(state, "تلاجة ١");
    save();
    return;
  }
  const previous = parsed.version;
  const migrated = Array.isArray(parsed.fridges) && Array.isArray(parsed.lands) ? migrateState(parsed) : null;
  if (!migrated || migrated.version !== 12) {
    // ما نكتبش فوق دفتر على السيرفر مش فاهمينه.
    throw new Error("bad-ledger");
  }
  state = migrated;
  if (releaseFinishedLots(state, todayIso()) || previous !== 12) save();
  else savedSnapshot = JSON.stringify(state);
}

function setFlash(kind, text) {
  flash = { kind, text };
}

function renderFlash() {
  if (!flash) return "";
  const current = flash;
  flash = null;
  return `<div class="flash ${current.kind === "error" ? "error" : ""}" role="status">${esc(current.text)}</div>`;
}

function renderStatus() {
  const line = document.querySelector("#status-line");
  const books = weightBooks(state);
  const load = state.fridges.reduce((sum, fridge) => sum + fridgeLoadThousandths(state, fridge.id), 0);
  line.classList.toggle("warn", !books.ok);
  line.innerHTML = books.ok
    ? `في التلاجات <strong>${esc(weightText(books.onHand))}</strong>، حوالي ${esc(doublesText(load))} دبل.`
    : `في فرق في الوزن. <strong>راجع الوزن</strong>`;
}

function compareLots(a, b) {
  const landA = landById(state, a.landId)?.name || "";
  const landB = landById(state, b.landId)?.name || "";
  return landA.localeCompare(landB, "ar") || (a.dablNo || 0) - (b.dablNo || 0);
}

function isSplitPart(receipt) {
  if (!receipt || typeof receipt !== "object") return false;
  if (receipt.splitRootId) return true;
  return state.receipts.some((item) => item.splitRootId === receipt.id);
}

function dablNumberName(receipt) {
  const no = Number.isInteger(receipt) ? receipt : receipt?.dablNo;
  if (!Number.isInteger(no) || no <= 0) return "دبل";
  const split = !Number.isInteger(receipt) && isSplitPart(receipt);
  return split ? `جزء من دبل رقم ${num(no)}` : `دبل ${num(no)}`;
}

function lotParts(receipt) {
  const fridge = state.fridges.find((item) => item.id === receipt?.fridgeId);
  const land = landById(state, receipt?.landId);
  return { fridge: fridge?.name || "تلاجة", land: land?.name || "أرض", dabl: dablNumberName(receipt) };
}

function groupTitle(receipts) {
  const parts = lotParts(receipts[0]);
  const labels = [...new Set(receipts.map((receipt) => dablNumberName(receipt)))];
  return `${parts.fridge} · ${parts.land} · ${labels.join(" + ")}`;
}

function sellLotTitle(receipt) {
  return groupTitle([receipt]);
}

function combinedDablLabel(receipts) {
  const groups = new Map();
  for (const receipt of receipts) {
    if (!receipt) continue;
    if (!groups.has(receipt.landId)) groups.set(receipt.landId, []);
    groups.get(receipt.landId).push(receipt);
  }
  return [...groups.values()].map((list) => {
    const parts = lotParts(list[0]);
    const labels = [...new Set(list.map((item) => dablNumberName(item)))];
    const dabl = labels.length ? labels.join(" + ") : parts.dabl;
    return parts.land ? `${dabl} أرض ${parts.land}` : dabl;
  }).join("، ");
}

function sellGroups() {
  const groups = new Map();
  for (const receipt of state.receipts) {
    if (lotRemainingKg(state, receipt.id) <= 0) continue;
    const key = `${receipt.fridgeId}\0${receipt.landId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(receipt);
  }
  return [...groups.values()].map((list) => list.sort((a, b) => (a.dablNo || 0) - (b.dablNo || 0) || a.id.localeCompare(b.id))).sort((a, b) => {
    const fridgeA = state.fridges.findIndex((fridge) => fridge.id === a[0].fridgeId);
    const fridgeB = state.fridges.findIndex((fridge) => fridge.id === b[0].fridgeId);
    return fridgeA - fridgeB || compareLots(a[0], b[0]);
  });
}

function dablLabel(receipt) {
  const base = dablNumberName(receipt);
  if (Number.isInteger(receipt) || !receipt?.landId) return base;
  const land = landById(state, receipt.landId);
  return land?.name ? `${base} أرض ${land.name}` : base;
}

function historyDabl(event) {
  const no = event?.dablNo;
  const name = Number.isInteger(no) && no > 0
    ? `${event.splitPart ? "جزء من دبل رقم" : "دبل"} ${num(no)}`
    : "دبل";
  return event?.land ? `${name} أرض ${event.land}` : name;
}

function lotCaption(landId) {
  const land = landById(state, landId);
  if (!land) return "أرض";
  const supplier = supplierById(state, land.supplierId);
  if (!supplier || supplier.name === land.name) return land.name;
  return `${land.name} · ${supplier.name}`;
}

function landOptions(selectedId) {
  return state.lands.map((land) => {
    const supplier = supplierById(state, land.supplierId);
    const label = supplier && supplier.name !== land.name ? `${land.name} · ${supplier.name}` : land.name;
    const selected = land.id === selectedId ? " selected" : "";
    return `<option value="${land.id}"${selected}>${esc(label)}</option>`;
  }).join("");
}

function fridgeHeading(fridge) {
  if (editFridgeId !== fridge.id) {
    return `<div class="fridge-name"><h3>${esc(fridge.name)}</h3><button type="button" class="btn secondary tiny" data-edit-fridge="${fridge.id}">تعديل</button></div>`;
  }
  return `<form id="fridge-rename-form" class="rename" data-fridge="${fridge.id}">
    <input name="name" maxlength="40" required value="${esc(fridge.name)}" aria-label="اسم التلاجة">
    <button class="btn tiny" type="submit">احفظ</button>
    <button type="button" class="btn secondary tiny" data-close-fridge>إلغاء</button>
  </form>`;
}

function renderFridges() {
  const cards = state.fridges.map((fridge) => {
    const lots = fridgeLots(state, fridge.id);
    const kg = fridgeRemainingKg(state, fridge.id);
    const load = fridgeLoadThousandths(state, fridge.id);
    const fill = Math.min(100, Math.round((load / (FRIDGE_DOUBLE_TENTHS * 100)) * 100));
    const rows = lots.map((lot) => `<li>
      <span>${esc(dablLabel(lot))}</span>
      <span>${esc(doublesText(lot.remainingThousandths))} دبل · ${esc(weightText(lot.remainingKg))}</span>
    </li>`).join("");
    return `<article class="fridge">
      <header>
        ${fridgeHeading(fridge)}
        <p>${esc(doublesText(load))} من 2 دبل</p>
      </header>
      <div class="rack" title="${esc(weightText(kg))}">
        <span class="bananas" style="--fill:${fill}%"></span>
        <span class="rack-label">${esc(weightText(kg))}</span>
      </div>
      <ul class="plain-list lot-list">${rows || "<li><span>فاضية</span><span></span></li>"}</ul>
      <footer>
        <button type="button" class="btn secondary" data-history="${fridge.id}">تاريخ التلاجة</button>
        ${clearFridgeId === fridge.id
          ? `<span class="row"><button type="button" class="btn" data-clear-confirm="${fridge.id}">أكّد التصفير</button><button type="button" class="btn secondary" data-close-clear>إلغاء</button></span>`
          : `<button type="button" class="btn secondary" data-clear-fridge="${fridge.id}">صفّر الدبل</button>`}
      </footer>
    </article>`;
  }).join("");
  return `${renderFlash()}
    <div class="wall-summary">
      <h2>التلاجات</h2>
      <p class="help">كل تلاجة تاخد 2 دبل على الأكثر. رقم الدبل على الأرض: أول دبل منها دبل 1، والتاني دبل 2. نفس الرقم يتكرر لأرض تانية، واسم الأرض مكتوب جنبه.</p>
    </div>
    <div class="wall">${cards || "<p>لسه مفيش تلاجات.</p>"}</div>
    <form id="fridge-form" class="settings row">
      <label>اسم التلاجة<input name="name" maxlength="40" placeholder="تلاجة جديدة"></label>
      <button class="btn" type="submit">ضيف تلاجة</button>
    </form>
    <p class="footnote">الدبل مش ميزان. ممكن دبل يكون طنّين والتاني تلاتة. التلاجة تشيل أكتر من أرض، والحد على عدد الدبل مش على عدد الأراضي.</p>
    ${renderTransferModal()}`;
}

function renderTransferModal() {
  const receipt = state.receipts.find((item) => item.id === transferReceiptId);
  if (!receipt) return "";
  const balance = lotBalance(state, receipt.id);
  if (balance.kg < 1) return "";
  const from = state.fridges.find((item) => item.id === receipt.fridgeId);
  const options = state.fridges
    .filter((fridge) => fridge.id !== receipt.fridgeId)
    .map((fridge) => `<option value="${fridge.id}">${esc(fridge.name)} · ${esc(doublesText(fridgeLoadThousandths(state, fridge.id)))} من 2</option>`)
    .join("");
  const shownTenths = Math.max(1, Math.round(balance.thousandths / 100));
  const tons = Math.floor(balance.kg / 1000);
  const kilos = balance.kg % 1000;
  return `<div class="modal-back">
    <form id="transfer-form" class="sheet modal" data-receipt="${receipt.id}" data-thousandths="${balance.thousandths}" data-shown-tenths="${shownTenths}" data-kg="${balance.kg}">
      <div class="wall-summary">
        <h3>ترحيل دبل</h3>
        <button type="button" class="btn secondary" data-close-transfer>إغلاق</button>
      </div>
      <p class="form-error flash error" hidden></p>
      <p class="help">من ${esc(from?.name || "")} · ${esc(lotCaption(receipt.landId))} · باقي ${esc(doublesText(balance.thousandths))} دبل و ${esc(weightText(balance.kg))}</p>
      <div class="grid-2">
        <label>عدد الدبل<input name="doubles" inputmode="decimal" required value="${formatThousandths(balance.thousandths)}"></label>
        <label>إلى تلاجة<select name="fridgeId" required>${options}</select></label>
        <label>الوزن بالطن<input name="tons" inputmode="decimal" value="${tons || ""}"></label>
        <label>و كيلو<input name="kilos" inputmode="numeric" value="${kilos || ""}"></label>
        <label>التاريخ<input name="date" type="date" required value="${todayIso()}"></label>
      </div>
      <p id="transfer-meter" class="meter"></p>
      <p class="help">الترحيل بينقل الدبل بوزنه وأرضه. التلاجة التانية ما تاخدش أكتر من 2 دبل.</p>
      <button class="btn" type="submit">رحّل الدبل</button>
    </form>
  </div>`;
}

function renderHistory() {
  const fridge = state.fridges.find((item) => item.id === historyFridgeId);
  if (!fridge) return `<p>اختَر تلاجة.</p>`;
  const days = fridgeStory(state, fridge.id);
  const cards = days.map((day) => {
    const events = day.events.map((event) => {
      if (event.kind === "in") {
        return `<li><span>داخل ${esc(historyDabl(event))} · ${esc(formatThousandths(event.doublesThousandths))} دبل</span><span>${esc(weightText(event.kg))}</span></li>`;
      }
      if (event.kind === "shift-out") {
        return `<li><span>ترحيل ${esc(historyDabl(event))} إلى ${esc(event.otherName)} · ${esc(formatThousandths(event.doublesThousandths))} دبل</span><span>${esc(weightText(event.kg))}</span></li>`;
      }
      if (event.kind === "shift-in") {
        return `<li><span>ترحيل ${esc(historyDabl(event))} من ${esc(event.otherName)} · ${esc(formatThousandths(event.doublesThousandths))} دبل</span><span>${esc(weightText(event.kg))}</span></li>`;
      }
      if (event.kind === "loose") {
        return `<li><span>بيعة فرط من ${esc(historyDabl(event))} · ${esc(weightText(event.kg))}</span><span>${egp(event.totalPiasters)}</span></li>`;
      }
      if (event.kind === "clear") {
        return `<li><span>تصفير ${esc(historyDabl(event))} · ${esc(formatThousandths(event.doublesThousandths || 0))} دبل</span><span>${esc(weightText(event.kg))}</span></li>`;
      }
      if (event.kind === "finish") {
        const left = event.kg ? ` · ${esc(weightText(event.kg))}` : "";
        return `<li><span>خلص ${esc(historyDabl(event))} واتشال من التلاجة${left}</span><span></span></li>`;
      }
      return `<li><span>خارج من ${esc(historyDabl(event))} ل${esc(event.traderName)} · صافي ${esc(weightText(event.netKg))}</span><span></span></li>`;
    }).join("");
    const lands = day.lands.map((land) => `${esc(historyDabl(land))} ${esc(doublesText(land.thousandths))} دبل، ${esc(weightText(land.kg))}`).join(" · ");
    return `<article class="day-chit">
      <h3>${esc(formatDate(day.date))}</h3>
      <ul>${events}</ul>
      <p class="help">آخر اليوم: ${esc(weightText(day.endKg))} · ${esc(doublesText(day.endThousandths))} دبل${lands ? ` · ${lands}` : ""}</p>
    </article>`;
  }).join("");
  return `${renderFlash()}
    <p><button type="button" class="btn secondary" data-nav="fridges">رجوع للتلاجات</button></p>
    <h2>تاريخ ${esc(fridge.name)}</h2>
    <p class="lead">كل يوم: اللي دخل، واللي خرج صافي من التلاجة.</p>
    <div class="days">${cards || "<p>لسه مفيش حركة في التلاجة دي.</p>"}</div>`;
}

function renderReceiptEdit() {
  const receipt = state.receipts.find((item) => item.id === editReceiptId);
  if (!receipt) return "";
  const tons = Math.floor(receipt.kg / 1000);
  const kilos = receipt.kg % 1000;
  const fridges = state.fridges.map((fridge) => {
    const selected = fridge.id === receipt.fridgeId ? " selected" : "";
    return `<option value="${fridge.id}"${selected}>${esc(fridge.name)}</option>`;
  }).join("");
  return `<div class="modal-back">
    <form id="receipt-edit-form" class="sheet modal" data-receipt="${receipt.id}">
      <div class="wall-summary">
        <h3>تعديل الاستلام</h3>
        <button type="button" class="btn secondary" data-close-receipt>إغلاق</button>
      </div>
      <p class="form-error flash error" hidden></p>
      <div class="grid-2">
        <label>التاريخ<input name="date" type="date" required value="${receipt.date}"></label>
        <label>الأرض<select name="landId" required>${landOptions(receipt.landId)}</select></label>
        <label>السواق<input name="driver" maxlength="80" value="${esc(receipt.driver || "")}"></label>
        <label>عدد الدبل<input name="doubles" inputmode="decimal" required value="${formatThousandths(receipt.doublesThousandths)}"></label>
        <label>الوزن بالطن<input name="tons" inputmode="decimal" value="${tons || ""}"></label>
        <label>و كيلو<input name="kilos" inputmode="numeric" value="${kilos || ""}"></label>
        <label>سعر الاستلام للكيلو<input name="price" inputmode="decimal" required value="${piastersToInput(receipt.pricePerKgPiasters)}"></label>
        <label>التلاجة<select name="fridgeId" required>${fridges}</select></label>
      </div>
      <p class="help">التعديل يظبط التلاجة. المصاريف تتعدل من فاتورة اليوم.</p>
      <button class="btn" type="submit">احفظ الاستلام</button>
    </form>
  </div>`;
}

function renderLandHistory() {
  const story = landStory(state, historyLandId);
  if (!story) return `<p>اختَر أرض.</p>`;
  const cards = story.loads.map((load) => {
    const expenses = load.expenses.length
      ? load.expenses.map((expense) => `<li><span>${esc(EXPENSE_LABELS[expense.kind] || expense.kind)} · ${esc(formatDate(expense.date))}</span><span>${egp(expense.amountPiasters)}</span></li>`).join("")
      : `<li><span>مفيش مصاريف متسجلة</span><span></span></li>`;
    const driver = load.driver ? ` · السواق ${esc(load.driver)}` : "";
    const grouped = load.parts.length > 1;
    const split = grouped && new Set(load.dablNos).size === 1;
    const title = split
      ? `جزء من دبل رقم ${num(load.dablNo)} أرض ${story.name}`
      : grouped
        ? `دبل ${load.dablNos.map((item) => num(item)).join(" + ")} أرض ${story.name}`
        : `دبل ${num(load.dablNo)} أرض ${story.name}`;
    const weightLine = (part) => {
      const tons = Math.floor(part.kg / 1000);
      const kilos = part.kg % 1000;
      if (editLandLoadId !== part.receiptId) {
        return `${esc(weightText(part.kg))} <button type="button" class="btn secondary tiny no-print" data-edit-land-weight="${part.receiptId}">تعديل الوزن</button>`;
      }
      return `<form id="land-weight-form" class="rename" data-receipt="${part.receiptId}">
        <label>الوزن بالطن<input name="tons" inputmode="decimal" value="${tons || ""}" aria-label="الوزن بالطن"></label>
        <label>و كيلو<input name="kilos" inputmode="numeric" value="${kilos || ""}" aria-label="الكيلو"></label>
        <button class="btn tiny" type="submit">احفظ</button>
        <button type="button" class="btn secondary tiny" data-close-land-weight>إلغاء</button>
      </form>`;
    };
    const weights = split
      ? `${load.parts.map((part) => `<p class="expense-value"><span>${esc(part.fridgeName)}</span><span>${weightLine(part)}</span></p>`).join("")}
         <p class="expense-value"><span>مجموع الوزن</span><strong>${esc(weightText(load.kg))}</strong></p>`
      : grouped
      ? `${load.parts.map((part) => `<p class="expense-value"><span>دبل ${esc(num(part.dablNo))}</span><span>${weightLine(part)} · ${egp(part.kg * part.pricePerKgPiasters)}</span></p>`).join("")}
         <p class="expense-value"><span>مجموع الوزن</span><strong>${esc(weightText(load.kg))}</strong></p>
         <p class="expense-value"><span>مجموع الاستلام</span><strong>${egp(load.parts.reduce((sum, part) => sum + part.kg * part.pricePerKgPiasters, 0))}</strong></p>`
      : `<p class="expense-value"><span>الوزنة اللي نازلة</span><span>${weightLine(load.parts[0])}</span></p>`;
    const price = load.pricePerKgPiasters == null ? "" : `<p>استلام الكيلو ${egp(load.pricePerKgPiasters)}</p>`;
    const actions = load.parts.map((part) => `<button type="button" class="btn secondary tiny" data-receipt-invoice="${part.receiptId}">فاتورة ${split ? "الجزء" : grouped ? `دبل ${esc(num(part.dablNo))}` : "الاستلام"}</button>
      <button type="button" class="btn secondary tiny" data-edit-receipt="${part.receiptId}">تعديل ${split ? "الجزء" : grouped ? `دبل ${esc(num(part.dablNo))}` : "الاستلام"}</button>`).join("");
    return `<article class="day-chit">
      <h3>${esc(title)}</h3>
      <p class="help">${esc(formatDate(load.date))} · ${esc(load.fridgeName)} · ${esc(formatThousandths(load.doublesThousandths))} دبل${driver}</p>
      ${weights}
      <p class="no-print">${actions}</p>
      ${price}
      <ul>${expenses}</ul>
    </article>`;
  }).join("");
  const size = story.size ? ` · ${esc(landSizeText(story.size))}` : "";
  return `${renderFlash()}
    <p><button type="button" class="btn secondary" data-nav="suppliers">رجوع للموردين</button></p>
    <h2>تاريخ أرض ${esc(story.name)}</h2>
    <p class="lead">جالها ${esc(num(story.count))} دبل${size}. كل دبل: يوم الاستلام، وسعر الكيلو، والنولون وباقي المصاريف.</p>
    <div class="days">${cards || "<p>لسه مفيش دبل من الأرض دي.</p>"}</div>
    ${renderReceiptEdit()}`;
}

function renderReceive() {
  if (receiptInvoiceId) return renderReceiptInvoice();
  return renderReceiveForm();
}

function renderReceiveForm() {
  const options = state.fridges.map((fridge) => {
    const load = doublesText(fridgeLoadThousandths(state, fridge.id));
    return `<option value="${fridge.id}">${esc(fridge.name)} · ${esc(load)} من 2</option>`;
  }).join("");
  return `${renderFlash()}
    <h2>استلام دبل</h2>
    <p class="lead">اختَر الأرض من الموردين، واكتب عدد الدبل ووزنه. التلاجة ما تاخدش أكتر من 2 دبل. لو الدبل هيتقسم، اكتب كيلو كل تلاجة من زرار التقسيم.</p>
    <form id="receive-form">
      <div class="grid-3">
        <label>التاريخ<input name="date" type="date" required value="${todayIso()}"></label>
        <div>
          <label>الأرض<select name="landId" required><option value="">اختَر</option>${landOptions()}</select></label>
          <button type="button" class="btn secondary tiny" data-add-supplier>مورد جديد</button>
        </div>
        <label>السواق<input name="driver" maxlength="80" placeholder="اختياري"></label>
        <label>عدد الدبل<input name="doubles" inputmode="decimal" required placeholder="1 أو 1.5"></label>
        <label>الوزن بالطن<input name="tons" inputmode="decimal" placeholder="0"></label>
        <label>و كيلو زيادة<input name="kilos" inputmode="numeric" placeholder="0"></label>
        <label>سعر الاستلام للكيلو<input name="price" inputmode="decimal" required placeholder="0"></label>
        <label>التلاجة<select name="fridgeId" required>${options}</select></label>
      </div>
      <p><button type="button" class="btn secondary" data-split-receive>قسّم الدبل على تلاجات</button></p>
      <p id="receive-meter" class="meter"></p>
      <section class="sheet">
        <h3>حساب العربية</h3>
        <p class="help">النولون والرص والتنزيل والإكرامية والمصاريف ممكن يتكتبوا في يوم غير يوم الدخول.</p>
        <div class="grid-3">
          ${EXPENSE_KINDS.map((kind) => expenseInputs(kind)).join("")}
        </div>
      </section>
      <p><button class="btn" type="submit">سجّل الاستلام</button></p>
    </form>`;
}

function renderSplitReceiveModal(totalKg) {
  const rows = state.fridges.map((fridge) => {
    const load = doublesText(fridgeLoadThousandths(state, fridge.id));
    return `<label>${esc(fridge.name)} · ${esc(load)} من 2
      <input data-split-kg data-fridge="${fridge.id}" inputmode="numeric" placeholder="الكيلو">
    </label>`;
  }).join("");
  return `<div class="modal-back" id="split-receive-modal">
    <form id="split-receive-form" class="sheet modal">
      <div class="wall-summary">
        <h3>تقسيم الدبل</h3>
        <button type="button" class="btn secondary" data-close-split>إغلاق</button>
      </div>
      <p class="form-error flash error" hidden></p>
      <p class="help">الدبل واحد. اكتب كام كيلو في كل تلاجة. المجموع لازم يبقى ${esc(weightText(totalKg))}.</p>
      <div class="grid-2">${rows}</div>
      <p id="split-meter" class="meter"></p>
      <p><button class="btn" type="submit">سجّل التقسيم</button></p>
    </form>
  </div>`;
}

function renderReceiptInvoice() {
  const receipt = state.receipts.find((item) => item.id === receiptInvoiceId);
  if (!receipt) return renderReceiveForm();
  const parts = lotParts(receipt);
  const expenses = state.expenses.filter((item) => item.receiptId === receipt.id);
  const rows = expenses.length
    ? expenses.map((expense) => `<li><span>${esc(EXPENSE_LABELS[expense.kind] || expense.kind)} · ${esc(formatDate(expense.date))}</span><span>${egp(expense.amountPiasters)}</span></li>`).join("")
    : `<li><span>مفيش مصاريف على الاستلام ده</span><span></span></li>`;
  return `${renderFlash()}
    <p class="no-print"><button type="button" class="btn secondary" data-new-receipt>استلام جديد</button></p>
    <h2>فاتورة استلام</h2>
    <p class="lead">${esc(parts.fridge)} · ${esc(parts.land)} · ${esc(parts.dabl)}</p>
    <div class="table-frame">
      <table class="ledger boxed">
        <tbody>
          <tr><th>اليوم</th><td>${esc(formatDate(receipt.date))}</td></tr>
          <tr><th>التلاجة</th><td>${esc(parts.fridge)}</td></tr>
          <tr><th>الأرض</th><td>${esc(lotCaption(receipt.landId))}</td></tr>
          <tr><th>الدبل</th><td>${esc(parts.dabl)} · ${esc(formatThousandths(receipt.doublesThousandths))}</td></tr>
          <tr><th>الوزنة</th><td>${esc(weightText(receipt.kg))}</td></tr>
          <tr><th>سعر الاستلام للكيلو</th><td>${egp(receipt.pricePerKgPiasters)}</td></tr>
          <tr><th>السواق</th><td>${esc(receipt.driver || "—")}</td></tr>
        </tbody>
      </table>
    </div>
    <h3>المصاريف</h3>
    <article class="day-chit"><ul>${rows}</ul></article>
    <p class="no-print">
      <button type="button" class="btn" data-edit-receipt="${receipt.id}">تعديل الاستلام</button>
      <button type="button" class="btn secondary" data-intake-date="${receipt.date}" data-open-intakes>استلامات اليوم ده</button>
    </p>
    <p class="help">لو الأرض أو الوزن أو التلاجة اتكتبوا غلط، عدّل من هنا والتلاجة تتظبط. ارجع خطوة فوق يرجّع آخر حركة.</p>
    ${renderReceiptEdit()}`;
}

function renderReceiveSupplierModal() {
  return `<div class="modal-back" id="receive-supplier-modal">
    <form id="receive-supplier-form" class="sheet modal">
      <div class="wall-summary">
        <h3>مورد جديد</h3>
        <button type="button" class="btn secondary" data-close-receive-supplier>إغلاق</button>
      </div>
      <p class="form-error flash error" hidden></p>
      <div class="grid-2">
        <label>اسم المورد<input name="name" maxlength="80" required></label>
        <label>التليفون<input name="phone" maxlength="30"></label>
        <label>اسم الأرض<input name="land" maxlength="80" required></label>
        <label>كام فدان<input name="size" maxlength="40" placeholder="مثلاً 5"></label>
      </div>
      <p><button class="btn" type="submit">سجّل المورد</button></p>
    </form>
  </div>`;
}

function expenseInputs(kind) {
  return `<div>
    <label>${EXPENSE_LABELS[kind]} جنيه<input name="${kind}Amount" inputmode="decimal" placeholder="0"></label>
    <label>يوم ${EXPENSE_LABELS[kind]}<input name="${kind}Date" type="date" value="${todayIso()}"></label>
  </div>`;
}

function traderOptions(selectedId = "") {
  const traders = [...state.traders].sort((a, b) => a.name.localeCompare(b.name, "ar"));
  const blank = `<option value="">اختَر البياع</option>`;
  return blank + traders.map((trader) => {
    const selected = trader.id === selectedId ? " selected" : "";
    return `<option value="${trader.id}"${selected}>${esc(trader.name)}</option>`;
  }).join("");
}

function traderField() {
  return `<div class="trader-pick">
    <label>البياع<select name="traderId" required>${traderOptions()}</select></label>
    <button type="button" class="btn secondary" data-new-trader>بياع جديد</button>
  </div>`;
}

function renderNewTraderModal() {
  return `<div class="modal-back" id="new-trader-modal">
    <form id="new-trader-form" class="sheet modal">
      <div class="wall-summary">
        <h3>بياع جديد</h3>
        <button type="button" class="btn secondary" data-close-new-trader>إغلاق</button>
      </div>
      <p class="form-error flash error" hidden></p>
      <div class="grid-2">
        <label>اسم البياع<input name="name" maxlength="80" required></label>
        <label>التليفون<input name="phone" maxlength="30"></label>
      </div>
      <p><button class="btn" type="submit">سجّل البياع</button></p>
    </form>
  </div>`;
}

function renderOldDebtModal(trader, debt = null) {
  return `<div class="modal-back" id="old-debt-modal">
    <form id="old-debt-form" class="sheet modal" data-trader="${trader.id}" data-debt="${debt?.id || ""}">
      <div class="wall-summary">
        <h3>${debt ? "تعديل مديونية قديمة على" : "مديونية قديمة على"} ${esc(trader.name)}</h3>
        <button type="button" class="btn secondary" data-close-old-debt>إغلاق</button>
      </div>
      <p class="help">فلوس كانت عليه من قبل الدفتر. بتزوّد اللي عليه، وتبان في حسابه إنها مديونية قديمة مش شراء جديد.</p>
      <p class="form-error flash error" hidden></p>
      <div class="grid-2">
        <label>المبلغ جنيه<input name="amount" inputmode="decimal" required value="${debt ? piastersToInput(debt.amountPiasters) : ""}"></label>
        <label>التاريخ<input name="date" type="date" required value="${debt?.date || todayIso()}"></label>
      </div>
      <label>ملاحظة<input name="note" maxlength="120" placeholder="اختياري" value="${esc(debt?.note)}"></label>
      <p class="row">
        <button class="btn" type="submit">${debt ? "احفظ التعديل" : "ضيف المديونية"}</button>
        ${debt ? `<button type="button" class="btn secondary" data-remove-old-debt="${debt.id}">امسح المديونية</button>` : ""}
      </p>
    </form>
  </div>`;
}

function renderSell() {
  const lots = sellGroups().map((receipts) => {
    const left = receipts.reduce((sum, receipt) => sum + lotRemainingKg(state, receipt.id), 0);
    const doubles = receipts.reduce((sum, receipt) => sum + lotOccupiedThousandths(state, receipt.id), 0);
    const group = receipts.map((receipt) => receipt.id).join(",");
    return `<form class="sheet sell-card">
      <h3>${esc(groupTitle(receipts))}</h3>
      <p class="help">باقي ${esc(weightText(left))} · ${esc(doublesText(doubles))} دبل من الأرض دي</p>
      <div class="grid-2">
        <label>التاريخ<input name="date" type="date" required value="${todayIso()}"></label>
        ${traderField()}
        <label>الدفع<select name="payType">
          <option value="credit" selected>أجل</option>
          <option value="cash">كاش</option>
        </select></label>
        <label>دفعة مع البيع<input name="paidNow" inputmode="decimal" placeholder="للأجل"></label>
        <label>صافي كيلو<input data-net data-group="${group}" inputmode="numeric" placeholder="اللي خارج من التلاجة"></label>
        <label>سعر البيع للكيلو<input data-sell-price data-group="${group}" inputmode="decimal" placeholder="0"></label>
        <label>مصاريف العمالة<input name="labor" inputmode="decimal" placeholder="اختياري، على البياع"></label>
      </div>
      <p class="meter" data-sell-meter></p>
      <p><button class="btn" type="submit">سجّل البيع</button></p>
    </form>`;
  }).join("");
  return `${renderFlash()}
    <h2>بيع</h2>
    <p class="lead">كل تلاجة تتسجل لوحدها. الصافي هو اللي خارج واللي عليه فلوس الموز. مصاريف العمالة اختيارية، ولو البيع أجل بتتحمل على البياع.</p>
    ${lots || "<p>مفيش موز في التلاجات.</p>"}`;
}

function latestSettlement(id) {
  const list = state.settlements || [];
  for (let index = list.length - 1; index >= 0; index -= 1) {
    if (list[index].traderId === id) return list[index];
  }
  return null;
}

function renderSettlementSlip(id) {
  const slip = (state.settlements || []).find((item) => item.id === id);
  if (!slip) return `<p>فاتورة التصفية مش موجودة.</p>`;
  const trader = state.traders.find((item) => item.id === slip.traderId);
  const remaining = slip.remainingPiasters === 0 ? "خالص" : egp(slip.remainingPiasters);
  const back = traderId ? "رجوع للحساب" : "رجوع للفهرس";
  return `<p class="no-print"><button type="button" class="btn secondary" data-settlement-back>${back}</button></p>
    <div class="statement-actions no-print">
      <button type="button" class="btn" data-print>اطبع أو PDF</button>
    </div>
    <h2>فاتورة تصفية</h2>
    <p class="lead">${esc(trader?.name || "")}</p>
    <p class="help">${esc(formatDate(slip.date))}${trader?.phone ? ` · <bdi dir="ltr">${esc(trader.phone)}</bdi>` : ""}</p>
    <div class="table-frame">
      <table class="ledger boxed">
        <tbody>
          <tr><td>كان عليه</td><td>${egp(slip.owedPiasters)}</td></tr>
          <tr><td>دفع</td><td>${slip.paymentPiasters ? egp(slip.paymentPiasters) : "—"}</td></tr>
          <tr><td>اتخصم</td><td>${slip.discountPiasters ? egp(slip.discountPiasters) : "—"}</td></tr>
          <tr><td>المتبقي</td><td><strong>${remaining}</strong></td></tr>
        </tbody>
      </table>
    </div>
    <div class="signature-row">
      <div class="signature">
        <span class="signature-line"></span>
        <span>إمضاء سعيد السنهوي</span>
      </div>
      <div class="signature">
        <span class="signature-line"></span>
        <span>إمضاء المحاسب</span>
      </div>
    </div>`;
}

function renderTraders() {
  if (settlementSlipId) return renderSettlementSlip(settlementSlipId);
  if (traderId) return renderTrader(traderId);
  const rows = state.traders.map((trader) => {
    const balance = traderBalance(state, trader.id);
    const status = balance > 0 ? "لسه عليه" : balance < 0 ? "له رصيد" : "صفّى، مفيش عليه";
    const klass = balance > 0 ? "owe" : "clear";
    const latest = latestSettlement(trader.id);
    const slipButton = latest
      ? `<button type="button" class="btn secondary" data-settlement="${latest.id}">فاتورة التصفية</button>`
      : "";
    const oldDebtButton = `<button type="button" class="btn secondary" data-old-debt="${trader.id}">مديونية قديمة</button>`;
    const settleButton = balance > 0
      ? `<button type="button" class="btn secondary" data-settle="${trader.id}">صفّي</button>`
      : "";
    const action = `${settleButton}${oldDebtButton}${slipButton}`;
    return `<tr data-trader-row data-name="${esc(trader.name)}">
      <td><button type="button" class="link" data-open-trader="${trader.id}">${esc(trader.name)}</button></td>
      <td class="${klass}">${status}</td>
      <td class="${klass}">${balance === 0 ? "—" : egp(balance)}</td>
      <td>${esc(trader.phone || "")}</td>
      <td>${action}</td>
    </tr>`;
  }).join("");
  const owing = state.traders.filter((trader) => traderBalance(state, trader.id) > 0).length;
  return `${renderFlash()}
    <div class="wall-summary">
      <h2>فهرس البياعين</h2>
      <p class="help">${num(owing)} بياع عليهم فلوس من ${num(state.traders.length)}</p>
    </div>
    <label>دور على بياع<input id="trader-search" placeholder="اسم المحل"></label>
    <table class="ledger">
      <thead><tr><th>البياع</th><th>الحالة</th><th>المتبقي</th><th>التليفون</th><th>التصفية</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="5">لسه مفيش بياعين.</td></tr>`}</tbody>
    </table>
    <p id="search-empty" class="help" hidden>مفيش بياع بالاسم ده.</p>
    ${renderSettlePanel()}
    <form id="trader-form" class="settings row">
      <label>اسم البياع<input name="name" required maxlength="80"></label>
      <label>التليفون<input name="phone" maxlength="30"></label>
      <button class="btn" type="submit">سجّل بياع</button>
    </form>`;
}

function renderSettlePanel() {
  if (!settleId) return "";
  const trader = state.traders.find((item) => item.id === settleId);
  if (!trader) return "";
  const balance = traderBalance(state, trader.id);
  if (balance <= 0) return "";
  return `<form id="settle-form" class="sheet settle" data-trader="${trader.id}" data-balance="${balance}">
    <div class="wall-summary">
      <h3>تصفية ${esc(trader.name)}</h3>
      <button type="button" class="btn secondary" data-settle-close>إلغاء</button>
    </div>
    <p class="help">عليه دلوقتي ${egp(balance)}</p>
    <label>تاريخ التصفية<input name="date" type="date" required value="${todayIso()}"></label>
    <fieldset>
      <legend>هيدفع كام</legend>
      <div class="choice">
        <label><input type="radio" name="mode" value="all" checked> صفّى الحساب كله</label>
        <label><input type="radio" name="mode" value="part"> دفع جزء</label>
      </div>
    </fieldset>
    <div id="part-box" hidden>
      <label>المبلغ المدفوع جنيه<input name="payment" id="settle-payment" inputmode="decimal"></label>
    </div>
    <fieldset>
      <legend>الخصم</legend>
      <div class="choice">
        <label><input type="radio" name="discountMode" value="none" checked> من غير خصم</label>
        <label><input type="radio" name="discountMode" value="yes"> هخصمه</label>
      </div>
    </fieldset>
    <div id="discount-box" hidden>
      <div class="row">
        <button type="button" class="btn secondary" data-settle-discount="50">٥٠ جنيه</button>
        <button type="button" class="btn secondary" data-settle-discount="100">١٠٠ جنيه</button>
        <label>مبلغ الخصم جنيه<input name="discount" id="settle-discount" inputmode="decimal"></label>
      </div>
    </div>
    <p id="settle-result" class="meter"></p>
    <button class="btn" type="submit">سجّل التصفية</button>
  </form>`;
}

function saleNet(sale) {
  return sale.lines.reduce((sum, line) => sum + line.netKg, 0);
}

function saleLands(sale) {
  const names = sale.lines.map((line) => {
    const receipt = state.receipts.find((item) => item.id === line.receiptId);
    return receipt ? lotCaption(receipt.landId) : "";
  }).filter(Boolean);
  return [...new Set(names)].join("، ");
}

function saleDabls(sale) {
  const receipts = sale.lines.map((line) => state.receipts.find((item) => item.id === line.receiptId));
  return combinedDablLabel(receipts);
}

function debtEvents(traderId) {
  const events = [
    ...(state.oldDebts || [])
      .filter((item) => item.traderId === traderId)
      .map((item) => ({ date: item.date, sort: 0, label: `مديونية قديمة، مش شراء جديد${item.note ? ` · ${item.note}` : ""}`, owed: item.amountPiasters, labor: 0, paid: 0, oldDebtId: item.id })),
    ...state.sales
      .filter((sale) => sale.traderId === traderId && sale.payType !== "cash")
      .map((sale) => ({ date: sale.date, sort: 1, label: "تحصيلة", owed: sale.totalPiasters, labor: sale.laborPiasters || 0, paid: 0 })),
    ...(state.looseSales || [])
      .filter((sale) => sale.traderId === traderId && sale.payType && sale.payType !== "cash")
      .map((sale) => ({ date: sale.date, sort: 1, label: sale.boxesPiasters ? `بيعة فرط، منها صناديق ${egp(sale.boxesPiasters)}` : "بيعة فرط", owed: looseDue(sale), labor: sale.laborPiasters || 0, paid: 0 })),
    ...state.payments
      .filter((item) => item.traderId === traderId)
      .map((item) => ({ date: item.date, sort: 3, label: item.note ? `دفعة · ${item.note}` : "دفعة", owed: 0, labor: 0, paid: item.amountPiasters })),
    ...state.discounts
      .filter((item) => item.traderId === traderId)
      .map((item) => ({ date: item.date, sort: 2, label: item.note ? `خصم · ${item.note}` : "خصم", owed: 0, labor: 0, paid: item.amountPiasters })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.sort - b.sort);
  let running = 0;
  return events.map((event) => {
    running += event.owed + (event.labor || 0) - event.paid;
    return { ...event, running };
  });
}

function balanceText(traderId) {
  const balance = traderBalance(state, traderId);
  if (balance === 0) return "الحساب خالص.";
  return balance > 0 ? `المتبقي عليه ${egp(balance)}.` : `بقى له رصيد ${egp(-balance)}.`;
}

function debtRows(traderId) {
  return debtEvents(traderId).map((event) => `<tr>
      <td>${esc(formatDate(event.date))}</td>
      <td>${esc(event.label)}</td>
      <td>${event.owed ? egp(event.owed) : "—"}</td>
      <td>${event.labor ? egp(event.labor) : "—"}</td>
      <td>${event.paid ? egp(event.paid) : "—"}</td>
      <td>${event.running === 0 ? "—" : egp(event.running)}</td>
      <td class="no-print">${event.oldDebtId ? `<button type="button" class="btn secondary" data-edit-old-debt="${event.oldDebtId}">تعديل</button>` : ""}</td>
    </tr>`).join("");
}

function whatsAppButton(trader) {
  return `<button type="button" class="btn secondary" data-whatsapp="${trader.id}">واتساب</button>`;
}

function loosePriceText(sale) {
  const same = sale.lines.every((line) => line.pricePerKgPiasters === sale.lines[0].pricePerKgPiasters);
  return same ? egp(sale.lines[0].pricePerKgPiasters) : "—";
}

function traderTaken(trader) {
  const regular = state.sales.filter((sale) => sale.traderId === trader.id).map((sale) => {
    const net = saleNet(sale);
    return {
      date: sale.date,
      cells: [formatDate(sale.date), saleDabls(sale), saleLands(sale), weightText(net), egp(sale.pricePerKgPiasters), egp(sale.totalPiasters)],
      html: `<tr>
        <td>${esc(formatDate(sale.date))}</td>
        <td>${esc(saleDabls(sale))}</td>
        <td>${esc(saleLands(sale))}</td>
        <td>${esc(weightText(net))}</td>
        <td>${egp(sale.pricePerKgPiasters)}</td>
        <td>${egp(sale.totalPiasters)}</td>
        <td class="no-print"><button type="button" class="btn secondary" data-edit-sale="${sale.id}">تعديل</button></td>
      </tr>`,
    };
  });
  const loose = (state.looseSales || []).filter((sale) => sale.traderId === trader.id).map((sale) => {
    const kg = sale.lines.reduce((sum, line) => sum + line.kg, 0);
    const cells = [formatDate(sale.date), looseDabls(sale), saleLands(sale), weightText(kg), loosePriceText(sale), egp(sale.goodsPiasters)];
    return {
      date: sale.date,
      cells,
      html: `<tr>
        <td>${esc(cells[0])}</td>
        <td>${esc(cells[1])}</td>
        <td>${esc(cells[2])}</td>
        <td>${esc(cells[3])}</td>
        <td>${esc(cells[4])}</td>
        <td>${esc(cells[5])}</td>
        <td class="no-print"></td>
      </tr>`,
    };
  });
  return [...regular, ...loose].sort((a, b) => a.date.localeCompare(b.date));
}

function statementSheets(trader) {
  const taken = traderTaken(trader).map((row) => row.cells);
  const owed = debtEvents(trader.id).map((event) => [
    formatDate(event.date),
    event.label,
    event.owed ? egp(event.owed) : "—",
    event.labor ? egp(event.labor) : "—",
    event.paid ? egp(event.paid) : "—",
    event.running === 0 ? "—" : egp(event.running),
  ]);
  return {
    taken: taken.length ? taken : [["لسه مفيش تحصيلة", "", "", "", "", ""]],
    owed: owed.length ? owed : [["مفيش عليه فلوس", "", "", "", "", ""]],
  };
}

async function statementBlob(trader) {
  await document.fonts.load("700 28px Tajawal");
  await document.fonts.load("400 20px Tajawal");
  const balance = traderBalance(state, trader.id);
  const sheets = statementSheets(trader);
  const takenHeads = ["اليوم", "الدبل", "الأرض", "الكيلو", "سعر الكيلو", "الفلوس"];
  const owedHeads = ["اليوم", "الحركة", "عليه", "العمالة", "منه", "المتبقي"];
  const widths = [220, 200, 200, 150, 170, 180];
  const owedWidths = [200, 360, 160, 160, 160, 160];
  const tableWidth = Math.max(widths.reduce((sum, width) => sum + width, 0), owedWidths.reduce((sum, width) => sum + width, 0));
  const rowHeight = 46;
  const pad = 28;
  const rows = 3 + sheets.taken.length + 2 + sheets.owed.length;
  const height = pad * 2 + 78 + rows * rowHeight + 24;
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = (tableWidth + pad * 2) * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  ctx.fillStyle = "#fbfcfc";
  ctx.fillRect(0, 0, tableWidth + pad * 2, height);
  ctx.direction = "rtl";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#1a2421";
  ctx.font = "700 28px Tajawal";
  ctx.fillText(`كشف ${trader.name}`, tableWidth + pad - 8, pad + 18);
  ctx.font = "400 20px Tajawal";
  const phone = (trader.phone || "").trim();
  ctx.fillText(phone ? `رقم المحل ${phone}` : "من غير رقم", tableWidth + pad - 8, pad + 50);
  ctx.fillText(balance === 0 ? "خالص، مفيش متبقي" : `المتبقي ${egp(balance)}`, tableWidth + pad - 8, pad + 76);

  const paintTable = (title, heads, body, columnWidths, top) => {
    ctx.font = "700 22px Tajawal";
    ctx.fillStyle = "#1a2421";
    ctx.fillText(title, tableWidth + pad - 8, top + 16);
    let y = top + 34;
    const paintRow = (cells, header, alt) => {
      let x = pad + tableWidth;
      cells.forEach((value, index) => {
        const width = columnWidths[index];
        x -= width;
        ctx.fillStyle = header ? "#14372a" : alt ? "#e7f1f3" : "#ffffff";
        ctx.fillRect(x, y, width, rowHeight);
        ctx.strokeStyle = "#8aa3ad";
        ctx.strokeRect(x, y, width, rowHeight);
        ctx.fillStyle = header ? "#f4f7f4" : "#1a2421";
        ctx.font = header ? "700 18px Tajawal" : "400 18px Tajawal";
        ctx.fillText(String(value ?? ""), x + width - 10, y + rowHeight / 2, width - 20);
      });
      y += rowHeight;
    };
    paintRow(heads, true, false);
    body.forEach((row, index) => paintRow(row, false, index % 2 === 1));
    return y + 8;
  };

  let y = pad + 96;
  y = paintTable("اللي خده", takenHeads, sheets.taken, widths, y);
  paintTable("اللي عليه", owedHeads, sheets.owed, owedWidths, y);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw exposed("صورة الحساب ما اتعملتش");
  return blob;
}

async function shareStatementImage(trader) {
  const blob = await statementBlob(trader);
  const file = new File([blob], `كشف-${trader.name}.png`, { type: "image/png" });
  const payload = { files: [file], title: `كشف ${trader.name}`, text: `كشف ${trader.name}` };
  if (navigator.canShare && navigator.canShare(payload)) {
    try {
      await navigator.share(payload);
      return;
    } catch (error) {
      if (error?.name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  setFlash("ok", "صورة الجدول اتحفظت. ارفقها في واتساب على رقم المحل.");
  render();
}

function renderTrader(id) {
  const trader = state.traders.find((item) => item.id === id);
  if (!trader) return `<p>البياع مش موجود.</p>`;
  const balance = traderBalance(state, trader.id);
  const rows = traderTaken(trader).map((row) => row.html).join("");
  const owed = debtRows(trader.id);
  const headline = balance > 0 ? "متبقي عليه" : balance < 0 ? "له رصيد" : "خالص، مفيش متبقي";
  return `${renderFlash()}
    <p class="no-print"><button type="button" class="btn secondary" data-nav="traders">رجوع للفهرس</button></p>
    <div class="statement-actions no-print">
      <button type="button" class="btn" data-print>اطبع أو PDF</button>
      ${whatsAppButton(trader)}
      <button type="button" class="btn secondary" data-old-debt="${trader.id}">مديونية قديمة</button>
    </div>
    <p class="help no-print">واتساب يبعت صورة الجدولين. من الموبايل اختَر واتساب في المشاركة، ومن الكمبيوتر الصورة بتتنزل وتترفق في الشات.</p>
    <div class="balance-hero">
      <div>
        <h2>${esc(trader.name)}</h2>
        <p class="help">${headline}</p>
      </div>
      <strong class="${balance > 0 ? "owe" : "clear"}">${balance === 0 ? "خالص" : egp(balance)}</strong>
    </div>
    <h3>اللي خده</h3>
    <p class="help">البياع يشوف الأرض، والكيلو، وسعر الكيلو، والفلوس.</p>
    <div class="table-frame">
      <table class="ledger boxed">
        <thead><tr><th>اليوم</th><th>الدبل</th><th>الأرض</th><th>الكيلو</th><th>سعر الكيلو</th><th>الفلوس</th><th class="no-print">تعديل</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="7">لسه مفيش تحصيلة.</td></tr>`}</tbody>
      </table>
    </div>
    <h3>اللي عليه</h3>
    <p class="help">الكاش مش هنا لأنه مدفوع. الأجل، ومنه بيعة الفرط، بيزيد اللي عليه. المديونية القديمة فلوس من قبل الدفتر، ومكتوب جنبها كده. عمود العمالة داخل في المتبقي، والدفعة والخصم بينقصوه.</p>
    <div class="table-frame">
      <table class="ledger boxed">
        <thead><tr><th>اليوم</th><th>الحركة</th><th>عليه</th><th>العمالة</th><th>منه</th><th>المتبقي</th><th class="no-print">تعديل</th></tr></thead>
        <tbody>${owed || `<tr><td colspan="7">مفيش عليه فلوس.</td></tr>`}</tbody>
      </table>
    </div>
    <form id="payment-form" class="sheet no-print" data-trader="${trader.id}">
      <h3>دفعة</h3>
      <div class="row">
        <label>التاريخ<input name="date" type="date" required value="${todayIso()}"></label>
        <label>المبلغ جنيه<input name="amount" inputmode="decimal" required></label>
        <label>ملاحظة<input name="note" maxlength="120"></label>
        <button class="btn" type="submit" ${balance <= 0 ? "disabled" : ""}>سجّل الدفعة</button>
      </div>
    </form>
    <form id="discount-form" class="sheet no-print" data-trader="${trader.id}">
      <h3>خصم</h3>
      <div class="row">
        <label>التاريخ<input name="date" type="date" required value="${todayIso()}"></label>
        <label>المبلغ جنيه<input name="amount" id="discount-amount" inputmode="decimal" required></label>
        <button type="button" class="btn secondary" data-discount="50">٥٠ جنيه</button>
        <button type="button" class="btn secondary" data-discount="100">١٠٠ جنيه</button>
        <button class="btn" type="submit" ${balance <= 0 ? "disabled" : ""}>سجّل الخصم</button>
      </div>
    </form>
    ${renderEditModal()}`;
}

function renderEditModal() {
  const sale = state.sales.find((item) => item.id === editSaleId);
  if (!sale || sale.traderId !== traderId) return "";
  const lines = sale.lines.map((line) => {
    const receipt = state.receipts.find((item) => item.id === line.receiptId);
    const fridge = state.fridges.find((item) => item.id === receipt?.fridgeId);
    const available = lotRemainingKg(state, line.receiptId, sale.id);
    return `<div>
      <p class="help">${esc(dablLabel(receipt))} · ${esc(fridge?.name || "")} · متاح ${esc(weightText(available))} غير البيعة دي</p>
      <label>صافي كيلو<input data-net data-receipt="${line.receiptId}" inputmode="numeric" value="${line.netKg}"></label>
    </div>`;
  }).join("");
  return `<div class="modal-back">
    <form id="edit-sale-form" class="sheet modal" data-sale="${sale.id}">
      <div class="wall-summary">
        <h3>تعديل التحصيلة</h3>
        <button type="button" class="btn secondary" data-close-edit>إغلاق</button>
      </div>
      <p class="form-error flash error" hidden></p>
      <div class="grid-2">
        <label>التاريخ<input name="date" type="date" required value="${sale.date}"></label>
        <label>الدفع<select name="payType">
          <option value="cash" ${sale.payType === "cash" ? "selected" : ""}>كاش</option>
          <option value="credit" ${sale.payType === "credit" || sale.payType === "installment" ? "selected" : ""}>أجل</option>
        </select></label>
        <label>سعر الكيلو<input name="price" inputmode="decimal" value="${piastersToInput(sale.pricePerKgPiasters)}"></label>
        <label>مصاريف العمالة<input name="labor" inputmode="decimal" value="${sale.laborPiasters ? piastersToInput(sale.laborPiasters) : ""}" placeholder="اختياري"></label>
      </div>
      ${lines}
      <label>فلوس التحصيلة<input name="total" inputmode="decimal" value="${piastersToInput(sale.totalPiasters)}"></label>
      <p class="help">الصافي هو اللي خارج من التلاجة واللي عليه الفلوس. وعلى البياع لو الأجل.</p>
      <button class="btn" type="submit">احفظ التعديل</button>
    </form>
  </div>`;
}

function renderExpenses() {
  if (expenseLandId && !landById(state, expenseLandId)) expenseLandId = null;
  const land = expenseLandId ? landById(state, expenseLandId) : null;
  const ids = land ? new Set(state.receipts.filter((receipt) => receipt.landId === land.id).map((receipt) => receipt.id)) : null;
  const expenses = ids ? state.expenses.filter((expense) => ids.has(expense.receiptId)) : state.expenses;
  const buckets = new Map();
  for (const expense of expenses) {
    if (!buckets.has(expense.date)) {
      const bucket = { date: expense.date, total: 0 };
      for (const kind of EXPENSE_KINDS) bucket[kind] = 0;
      buckets.set(expense.date, bucket);
    }
    const bucket = buckets.get(expense.date);
    if (bucket[expense.kind] == null) bucket[expense.kind] = 0;
    bucket[expense.kind] += expense.amountPiasters;
    bucket.total += expense.amountPiasters;
  }
  const days = [...buckets.values()].sort((a, b) => a.date.localeCompare(b.date));
  const dayCards = days.map((day) => {
    const labels = expenses.filter((expense) => expense.date === day.date).map((expense) => {
      const receipt = state.receipts.find((item) => item.id === expense.receiptId);
      return receipt ? dablLabel(receipt) : "";
    }).filter(Boolean);
    const dabls = [...new Set(labels)].join("، ");
    return `<article class="day-chit">
      <h3>${esc(formatDate(day.date))}</h3>
      <ul>
        <li><span>الدبل</span><span>${esc(dabls)}</span></li>
        ${EXPENSE_KINDS.map((kind) => `<li><span>${EXPENSE_LABELS[kind]}</span><span>${day[kind] ? egp(day[kind]) : "—"}</span></li>`).join("")}
        <li><span>جملة اليوم</span><strong>${egp(day.total)}</strong></li>
      </ul>
    </article>`;
  }).join("");
  const lands = [...state.lands].sort((a, b) => a.name.localeCompare(b.name, "ar"));
  const landButtons = [`<button type="button" class="btn${land ? " secondary" : ""} tiny" data-expense-land="">كل الأراضي</button>`]
    .concat(lands.map((item) => {
      const current = land && item.id === land.id ? "" : " secondary";
      return `<button type="button" class="btn${current} tiny" data-expense-land="${item.id}">${esc(item.name)}</button>`;
    })).join("");
  const trucks = state.receipts.filter((receipt) => !ids || ids.has(receipt.id)).sort(compareLots).map((receipt) => {
    const fridge = state.fridges.find((item) => item.id === receipt.fridgeId);
    const dates = receiptExpenseDays(state, receipt.id);
    const lines = expenses.filter((expense) => expense.receiptId === receipt.id).map((expense) =>
      `<li><span>${esc(dablLabel(receipt))} · ${EXPENSE_LABELS[expense.kind]} · ${esc(formatDate(expense.date))}</span><span>${egp(expense.amountPiasters)}</span></li>`,
    ).join("");
    return `<article class="truck-block">
      <h3>${esc(dablLabel(receipt))} · ${esc(formatDate(receipt.date))} · ${esc(fridge?.name || "")}</h3>
      <p class="help">حمولة ${esc(formatThousandths(receipt.doublesTenths * 100))} دبل · ${esc(weightText(receipt.kg))} · المصروف في ${num(dates.length)} ${dates.length === 1 ? "يوم" : "أيام"}</p>
      <ul class="plain-list">${lines || "<li>لسه مفيش مصروف</li>"}</ul>
      <form class="late-expense row" data-receipt="${receipt.id}">
        <label>نوع<select name="kind">
          ${EXPENSE_KINDS.map((kind) => `<option value="${kind}">${EXPENSE_LABELS[kind]}</option>`).join("")}
        </select></label>
        <label>اليوم<input name="date" type="date" required value="${todayIso()}"></label>
        <label>المبلغ جنيه<input name="amount" inputmode="decimal" required></label>
        <button class="btn secondary" type="submit">أضف على الدبل</button>
      </form>
    </article>`;
  }).join("");
  const empty = land ? "مفيش مصاريف على الأرض دي." : "لسه مفيش مصاريف.";
  return `${renderFlash()}
    <h2>مصاريف الدبل</h2>
    <div class="row">${landButtons}</div>
    <p class="lead">${land ? `مصاريف أرض ${esc(land.name)}، يوم بيوم.` : "النولون والرص والتنزيل والإكرامية والمصاريف. الدخان وغيره يتكتب مصاريف."}</p>
    <div class="days">${dayCards || `<p>${empty}</p>`}</div>
    ${trucks}`;
}

function renderWeight() {
  const books = weightBooks(state);
  const rows = state.fridges.map((fridge) => {
    let inbound = 0;
    let outbound = 0;
    let shifted = 0;
    for (const movement of state.movements) {
      if (movement.dir === "in" && movement.fridgeId === fridge.id) inbound += movement.kg;
      else if (movement.dir === "out" && movement.fridgeId === fridge.id) outbound += movement.kg;
      else if (movement.dir === "shift" && movement.fromFridgeId === fridge.id) shifted += movement.kg;
      else if (movement.dir === "shift" && movement.toFridgeId === fridge.id) inbound += movement.kg;
    }
    return `<tr>
      <td>${esc(fridge.name)}</td>
      <td>${esc(weightText(inbound))}</td>
      <td>${esc(weightText(outbound))}</td>
      <td>${esc(weightText(shifted))}</td>
      <td>${esc(weightText(fridgeRemainingKg(state, fridge.id)))}</td>
    </tr>`;
  }).join("");
  return `${renderFlash()}
    <h2>الوزن</h2>
    <p class="lead">الصافي هو اللي خارج من التلاجة، والفلوس عليه.</p>
    <div class="check">
      <div><span>داخل</span><strong>${esc(weightText(books.inbound))}</strong></div>
      <div><span>خارج</span><strong>${esc(weightText(books.outbound))}</strong></div>
      <div><span>موجود</span><strong>${esc(weightText(books.onHand))}</strong></div>
    </div>
    <p class="match ${books.ok ? "clear" : "owe"}">${books.ok ? "داخل = الخارج + الموجود" : "في فرق في الدفتر"}</p>
    ${books.problems.length ? `<ul class="problems">${books.problems.map((problem) => `<li>${esc(problem)}</li>`).join("")}</ul>` : ""}
    <table class="ledger">
      <thead><tr><th>التلاجة</th><th>دخل</th><th>خارج</th><th>مترحّل</th><th>متبقي</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function renderSuppliers() {
  const cards = state.suppliers.map((supplier) => {
    const lands = state.lands.filter((land) => land.supplierId === supplier.id);
    const heading = editSupplierId === supplier.id
      ? `<form id="supplier-rename-form" class="rename" data-supplier="${supplier.id}">
          <label>اسم المورد<input name="name" maxlength="80" required value="${esc(supplier.name)}"></label>
          <label>التليفون<input name="phone" maxlength="30" value="${esc(supplier.phone)}"></label>
          <button class="btn tiny" type="submit">احفظ</button>
          <button type="button" class="btn secondary tiny" data-close-supplier>إلغاء</button>
        </form>`
      : `<div class="wall-summary">
          <h3>${esc(supplier.name)}</h3>
          <button type="button" class="btn secondary tiny" data-edit-supplier="${supplier.id}">تعديل</button>
        </div>
        <p class="help">${supplier.phone ? `<bdi dir="ltr">${esc(supplier.phone)}</bdi>` : "من غير تليفون"}</p>`;
    const rows = lands.map((land) => {
      if (editLandId === land.id) {
        return `<li><form id="land-rename-form" class="rename" data-land="${land.id}">
          <input name="name" maxlength="80" required value="${esc(land.name)}" aria-label="اسم الأرض">
          <input name="size" maxlength="40" value="${esc(landSizeText(land.size))}" aria-label="كام فدان" placeholder="مثلاً 5">
          <button class="btn tiny" type="submit">احفظ</button>
          <button type="button" class="btn secondary tiny" data-close-land>إلغاء</button>
        </form></li>`;
      }
      return `<li>
        <span>${esc(land.name)}${land.size ? ` · ${esc(landSizeText(land.size))}` : ""}</span>
        <span class="row">
          <button type="button" class="btn secondary tiny" data-land-history="${land.id}">فهرس   الأرض</button>
          <button type="button" class="btn secondary tiny" data-edit-land="${land.id}">تعديل</button>
        </span>
      </li>`;
    }).join("");
    return `<article class="sheet">
      ${heading}
      <ul class="plain-list lot-list">${rows || "<li><span>لسه مفيش أرض</span></li>"}</ul>
      <form class="land-form row" data-supplier="${supplier.id}">
        <label>أرض جديدة<input name="name" maxlength="80" required></label>
        <label>كام فدان<input name="size" maxlength="40" placeholder="مثلاً 5"></label>
        <button class="btn secondary" type="submit">ضيف أرض</button>
      </form>
    </article>`;
  }).join("");
  return `${renderFlash()}
    <h2>الموردين</h2>
    <p class="lead">الاسم والتليفون والأرض يتحفظوا هنا. استلام الدبل يختار الأرض من القائمة، من غير ما تكتبها كل مرة.</p>
    ${cards || "<p>لسه مفيش موردين.</p>"}
    <form id="supplier-form" class="settings">
      <h3>مورد جديد</h3>
      <div class="grid-2">
        <label>اسم المورد<input name="name" maxlength="80" required></label>
        <label>التليفون<input name="phone" maxlength="30"></label>
        <label>اسم الأرض<input name="land" maxlength="80" required></label>
        <label>كام فدان<input name="size" maxlength="40" placeholder="مثلاً 5"></label>
      </div>
      <p><button class="btn" type="submit">سجّل المورد</button></p>
    </form>`;
}

function looseDabls(sale) {
  const receipts = sale.lines.map((line) => state.receipts.find((item) => item.id === line.receiptId));
  return combinedDablLabel(receipts);
}

function renderLooseInvoice(id) {
  const sale = (state.looseSales || []).find((item) => item.id === id);
  if (!sale) return `<p>الفاتورة مش موجودة.</p>`;
  const groups = [];
  for (const line of sale.lines) {
    const receipt = state.receipts.find((item) => item.id === line.receiptId);
    const key = `${receipt?.fridgeId}|${receipt?.landId}|${line.pricePerKgPiasters}`;
    let group = groups.find((item) => item.key === key);
    if (!group) {
      group = { key, receipts: [], kg: 0, boxes: 0, boxPrice: 0, price: line.pricePerKgPiasters, total: 0 };
      groups.push(group);
    }
    group.receipts.push(receipt);
    group.kg += line.kg;
    group.boxes += line.boxes;
    if (line.boxes > 0) group.boxPrice = line.boxPricePiasters;
    group.total += line.totalPiasters;
  }
  const rows = groups.map((group) => {
    const parts = lotParts(group.receipts[0]);
    const nums = [...new Set(group.receipts.map((item) => item?.dablNo).filter((item) => item > 0))].sort((a, b) => a - b);
    const dabl = nums.length ? `دبل ${nums.map((item) => num(item)).join(" + ")}` : parts.dabl;
    return `<tr>
      <td>${esc(parts.fridge)}</td>
      <td>${esc(parts.land)}</td>
      <td>${esc(dabl)}</td>
      <td>${esc(weightText(group.kg))}</td>
      <td>${egp(group.price)}</td>
      <td>${num(group.boxes)}</td>
      <td>${group.boxes ? egp(group.boxPrice) : "—"}</td>
      <td>${egp(group.total)}</td>
    </tr>`;
  }).join("");
  const trader = state.traders.find((item) => item.id === sale.traderId);
  const pay = PAY_LABELS[sale.payType] || "";
  return `${renderFlash()}
    <p class="no-print"><button type="button" class="btn secondary" data-loose-back>رجوع للبيعة</button></p>
    <div class="statement-actions no-print">
      <button type="button" class="btn" data-print>اطبع الفاتورة</button>
    </div>
    <h2>فاتورة بيعة فرط</h2>
    <p class="help">${esc(formatDate(sale.date))}${trader ? ` · ${esc(trader.name)}` : ""}${pay ? ` · ${esc(pay)}` : ""}</p>
    <div class="table-frame">
      <table class="ledger boxed">
        <thead><tr><th>التلاجة</th><th>الأرض</th><th>الدبل</th><th>الكيلو</th><th>سعر الكيلو</th><th>الصناديق</th><th>سعر الصندوق</th><th>الفلوس</th></tr></thead>
        <tbody>
          ${rows}
          <tr><td colspan="7">الموز</td><td>${egp(sale.goodsPiasters)}</td></tr>
          <tr><td colspan="7">الصناديق</td><td>${egp(sale.boxesPiasters)}</td></tr>
          <tr><td colspan="7">مصاريف العمالة</td><td>${sale.laborPiasters ? egp(sale.laborPiasters) : "—"}</td></tr>
          <tr><td colspan="7"><strong>${sale.payType === "cash" ? "المدفوع كاش" : "على البياع"}</strong></td><td><strong>${egp(looseDue(sale) + (sale.laborPiasters || 0))}</strong></td></tr>
        </tbody>
      </table>
    </div>
    <p class="help">اللي يتسجل على البياع هو الكيلو × سعر الكيلو، والصناديق، ومصاريف العمالة. الكاش مدفوع ومش بيتسجل في اللي عليه.</p>`;
}

function renderLoose() {
  if (looseInvoiceId) return renderLooseInvoice(looseInvoiceId);
  const lots = sellGroups();
  const cards = lots.map((receipts) => {
    const left = receipts.reduce((sum, receipt) => sum + lotRemainingKg(state, receipt.id), 0);
    const group = receipts.map((receipt) => receipt.id).join(",");
    return `<form class="sheet loose-card">
      <h3>${esc(groupTitle(receipts))}</h3>
      <p class="help">باقي ${esc(weightText(left))} في الدبل ده</p>
      <div class="grid-2">
        <label>التاريخ<input name="date" type="date" required value="${todayIso()}"></label>
        ${traderField()}
        <label>الدفع<select name="payType">
          <option value="credit" selected>أجل</option>
          <option value="cash">كاش</option>
        </select></label>
        <label>دفعة مع البيع<input name="paidNow" inputmode="decimal" placeholder="للأجل"></label>
      </div>
      <div class="grid-2" data-group="${group}">
        <label>الكيلو<input data-loose-kg inputmode="numeric" placeholder="اللي هيطلع"></label>
        <label>سعر الكيلو<input data-loose-price inputmode="decimal" placeholder="0"></label>
        <label>عدد الصناديق<input data-loose-boxes inputmode="numeric" placeholder="0"></label>
        <label>سعر الصندوق<input data-loose-box-price inputmode="decimal" placeholder="0"></label>
        <label>مصاريف العمالة<input name="labor" inputmode="decimal" placeholder="اختياري، على البياع"></label>
      </div>
      <p class="form-error flash error" role="status" hidden></p>
      <div class="card-actions">
        <p class="meter" data-loose-meter></p>
        <button class="btn" type="submit">سجّل البيعة</button>
      </div>
    </form>`;
  }).join("");
  const saved = [...(state.looseSales || [])].reverse().map((sale) => {
    const trader = state.traders.find((item) => item.id === sale.traderId);
    return `<tr>
      <td>${esc(formatDate(sale.date))}</td>
      <td>${esc(trader?.name || "—")}</td>
      <td>${esc(PAY_LABELS[sale.payType] || "—")}</td>
      <td>${esc(looseDabls(sale))}</td>
      <td>${egp(looseDue(sale))}</td>
      <td><button type="button" class="btn secondary" data-loose-invoice="${sale.id}">الفاتورة</button></td>
    </tr>`;
  }).join("");
  return `${renderFlash()}
    <h2>بيعة فرط</h2>
    <p class="lead">موز آخر الدبل، لبياع. كل تلاجة تتسجل لوحدها. اللي يتسجل عليه هو الكيلو × سعر الكيلو، ومعاه الصناديق بسعرها. مصاريف العمالة اختيارية وبتتحمل عليه لو الأجل.</p>
    ${cards || "<p>مفيش موز فاضل في الدبلات.</p>"}
    <h3>فواتير البيعة</h3>
    <p class="help">الفاتورة تتطبع، وتتحفظ هنا لتابة الفواتير.</p>
    <div class="table-frame">
      <table class="ledger boxed">
        <thead><tr><th>اليوم</th><th>البياع</th><th>الدفع</th><th>الدبل</th><th>الفلوس</th><th class="no-print">الفاتورة</th></tr></thead>
        <tbody>${saved || `<tr><td colspan="6">لسه مفيش بيعة.</td></tr>`}</tbody>
      </table>
    </div>`;
}

function percentToTenths(raw) {
  const text = String(raw ?? "").trim().replace("٫", ".").replace(",", ".");
  if (!text) return 0;
  if (!/^\d+(\.\d)?$/.test(text)) return null;
  const [whole, fraction = "0"] = text.split(".");
  const tenths = Number(whole) * 10 + Number(fraction);
  return tenths > 1000 ? null : tenths;
}

function tenthsToPercent(tenths) {
  const whole = Math.floor(tenths / 10);
  const rest = tenths % 10;
  return rest ? `${whole}.${rest}` : String(whole);
}

function renderDay() {
  const date = dayDate || todayIso();
  const receipts = [...state.receipts].sort(compareLots);
  const receiptId = receipts.some((receipt) => receipt.id === dayReceiptId) ? dayReceiptId : (receipts[0]?.id || "");
  const options = receipts.map((receipt) => {
    const fridge = state.fridges.find((item) => item.id === receipt.fridgeId);
    const selected = receipt.id === receiptId ? " selected" : "";
    return `<option value="${receipt.id}"${selected}>${esc(dablLabel(receipt))} · ${esc(fridge?.name || "")}</option>`;
  }).join("");
  const invoice = receiptId ? dablDayInvoice(state, receiptId, date) : null;
  const receipt = invoice?.receipt;
  const fridge = state.fridges.find((item) => item.id === receipt?.fridgeId);
  const saleRows = invoice?.lines.length
    ? invoice.lines.map((line) => `<tr>
        <td>${esc(weightText(line.kg))}</td>
        <td>${egp(line.pricePerKgPiasters)}</td>
        <td>${egp(line.totalPiasters)}</td>
      </tr>`).join("")
    : `<tr><td colspan="3">مفيش بيع من الدبل ده في اليوم ده.</td></tr>`;
  const costRows = (invoice?.expenses || []).map((expense) => {
    const editing = editDayExpenseKind === expense.kind;
    const value = expense.amountPiasters ? egp(expense.amountPiasters) : "—";
    const control = editing
      ? `<form id="day-expense-edit" class="rename no-print" data-kind="${expense.kind}" data-receipt="${receipt.id}" data-date="${date}">
          <input name="amount" inputmode="decimal" value="${expense.amountPiasters ? piastersToInput(expense.amountPiasters) : ""}" aria-label="${EXPENSE_LABELS[expense.kind]}">
          <button class="btn tiny" type="submit">احفظ</button>
          <button type="button" class="btn secondary tiny" data-close-day-expense>إلغاء</button>
        </form>`
      : `<button type="button" class="btn secondary tiny no-print" data-edit-day-expense="${expense.kind}">تعديل</button>`;
    return `<tr>
      <td>${EXPENSE_LABELS[expense.kind]}</td>
      <td><span class="expense-value"><span class="${editing ? "print-only" : ""}">${esc(value)}</span>${control}</span></td>
    </tr>`;
  }).join("");
  const percent = invoice ? tenthsToPercent(invoice.commissionTenths) : "";
  return `${renderFlash()}
    <h2>فاتورة اليوم</h2>
    <p class="lead">بيع اليوم من دبل واحد. نفس سعر الكيلو بيتجمع. المصاريف اللي تاريخها اليوم ده، والعمولة، تتخصم من حق البيع.</p>
    <form id="day-pick" class="row no-print">
      <label>اليوم<input name="date" type="date" required value="${date}"></label>
      <label>الدبل<select name="receiptId" required>${options}</select></label>
    </form>
    ${invoice ? `<article id="day-sheet">
      <h3>فاتورة ${esc(formatDate(date))}</h3>
      <p class="help">${esc(dablLabel(receipt))} · من ${esc(fridge?.name || "")}</p>
      <h3>البيع</h3>
      <p class="help">الكيلو هنا الصافي، لأن الفلوس على الصافي. نفس السعر في اليوم ده بيتجمع.</p>
      <div class="table-frame">
        <table class="ledger boxed">
          <thead><tr><th>الكيلو</th><th>سعر الكيلو</th><th>الفلوس</th></tr></thead>
          <tbody>
            ${saleRows}
            <tr><td colspan="2"><strong>حق البيع</strong></td><td><strong>${egp(invoice.basePiasters)}</strong></td></tr>
          </tbody>
        </table>
      </div>
      <h3>اللي يتخصم</h3>
      <div class="table-frame">
        <table class="ledger boxed">
          <tbody>
            ${costRows}
            <tr><td id="day-commission-line">العمولة ${percent === "0" ? "0" : percent}% من ${egp(invoice.basePiasters)}</td><td id="day-commission-amount">${invoice.commissionPiasters ? egp(invoice.commissionPiasters) : "—"}</td></tr>
            <tr><td>جملة الخصم</td><td id="day-deduction-line">${egp(invoice.deductionPiasters)}</td></tr>
          </tbody>
        </table>
      </div>
      <p class="match ${invoice.netPiasters < 0 ? "owe" : "clear"}">الباقي <strong id="day-net-line">${egp(invoice.netPiasters)}</strong></p>
      <form id="day-commission" class="row no-print" data-receipt="${receipt.id}" data-date="${date}" data-base="${invoice.basePiasters}" data-costs="${invoice.expensePiasters}">
        <label>العمولة %<input name="percent" inputmode="decimal" placeholder="5 أو 6" value="${invoice.commissionTenths ? percent : ""}"></label>
      </form>
      <form id="day-expense" class="row no-print" data-receipt="${receipt.id}" data-date="${date}">
        <label>على الفاتورة<select name="kind">
          ${EXPENSE_KINDS.map((kind) => `<option value="${kind}">${EXPENSE_LABELS[kind]}</option>`).join("")}
        </select></label>
        <label>المبلغ جنيه<input name="amount" inputmode="decimal" required></label>
        <button class="btn secondary" type="submit">أضف على اليوم</button>
      </form>
      <p class="help no-print">النولون والرص والتنزيل والمصاريف ممكن يتكتبوا في الاستلام، أو هنا على فاتورة اليوم. الدخان وغيره يتكتب مصاريف. العمولة نسبة من حق البيع، مش مبلغ ثابت.</p>
      <p class="no-print"><button type="button" class="btn" data-print>اطبع الفاتورة</button></p>
    </article>` : "<p>لسه مفيش دبل.</p>"}`;
}

function renderIntakes() {
  const date = intakeDate || todayIso();
  const originals = state.receipts.filter((receipt) => !receipt.sourceReceiptId);
  const days = [...new Set(originals.map((receipt) => receipt.date))].sort((a, b) => b.localeCompare(a));
  const loads = originals.filter((receipt) => receipt.date === date).sort((a, b) => {
    const fridgeA = state.fridges.findIndex((fridge) => fridge.id === a.fridgeId);
    const fridgeB = state.fridges.findIndex((fridge) => fridge.id === b.fridgeId);
    return fridgeA - fridgeB || compareLots(a, b);
  });
  const dayButtons = days.map((day) => {
    const current = day === date ? "" : " secondary";
    return `<button type="button" class="btn${current} tiny" data-intake-date="${day}">${esc(formatDate(day))}</button>`;
  }).join("");
  const cards = loads.map((receipt) => {
    const driver = receipt.driver ? ` · السواق ${esc(receipt.driver)}` : "";
    return `<article class="day-chit">
      <h3>${esc(sellLotTitle(receipt))}</h3>
      <p class="help">${esc(formatThousandths(receipt.doublesThousandths))} دبل · ${esc(weightText(receipt.kg))}${driver}</p>
      <p class="expense-value"><span>سعر الكيلو</span><span>${egp(receipt.pricePerKgPiasters)}</span></p>
      <p class="no-print">
        <button type="button" class="btn secondary tiny" data-receipt-invoice="${receipt.id}">فاتورة الاستلام</button>
        <button type="button" class="btn tiny" data-edit-receipt="${receipt.id}">تعديل الاستلام</button>
      </p>
    </article>`;
  }).join("");
  return `${renderFlash()}
    <h2>استلامات اليوم</h2>
    <p class="lead">اختَر اليوم، وتظهر استلاماته. التعديل موجود هنا حتى لو سبت الصفحة ورجعت.</p>
    <form id="intake-pick" class="row no-print">
      <label>يوم الاستلام<input name="date" type="date" value="${date}"></label>
    </form>
    <div class="row no-print">${dayButtons}</div>
    <div class="days">${cards || "<p>مفيش استلام في اليوم ده.</p>"}</div>
    ${renderReceiptEdit()}`;
}

const views = {
  fridges: renderFridges,
  history: renderHistory,
  land: renderLandHistory,
  receive: renderReceive,
  intakes: renderIntakes,
  sell: renderSell,
  loose: renderLoose,
  suppliers: renderSuppliers,
  traders: renderTraders,
  expenses: renderExpenses,
  day: renderDay,
  match: renderWeight,
};

function describeSettle(draft) {
  if (draft.discount == null || (!draft.payAll && draft.typed == null)) return { ok: false, text: "اكتب المبلغ بالجنيه." };
  const discount = draft.withDiscount ? draft.discount : 0;
  if (draft.withDiscount && discount === 0) return { ok: false, text: "اكتب مبلغ الخصم، أو سيبه من غير خصم." };
  const payment = draft.payAll ? draft.balance - discount : draft.typed;
  if (discount > draft.balance || payment < 0 || payment + discount > draft.balance) {
    return { ok: false, text: "الدفعة والخصم أكبر من اللي عليه." };
  }
  if (payment === 0 && discount === 0) return { ok: false, text: "اكتب الدفعة أو الخصم." };
  const discountText = discount > 0 ? `خصم ${egp(discount)}. ` : "من غير خصم. ";
  if (payment + discount === draft.balance) {
    const paid = payment > 0 ? `هيدفع ${egp(payment)}. ` : "الخصم لوحده قافل الحساب. ";
    return { ok: true, text: `${paid}${discountText}صفّى الحساب كله، ومفيش هيبقى عليه فلوس.` };
  }
  const paid = payment > 0 ? `هيدفع ${egp(payment)}. ` : "من غير دفعة. ";
  return { ok: true, text: `${paid}${discountText}ما صفّاش كله، ولسه عليه ${egp(draft.balance - payment - discount)}.` };
}

function settleDraft(form) {
  const payAll = form.mode.value === "all";
  const withDiscount = form.discountMode.value === "yes";
  return {
    balance: Number(form.dataset.balance),
    payAll,
    withDiscount,
    discount: withDiscount ? poundsToPiasters(form.discount.value) : 0,
    typed: payAll ? 0 : poundsToPiasters(form.payment.value),
  };
}

function updateSettlePreview() {
  const form = document.querySelector("#settle-form");
  const result = document.querySelector("#settle-result");
  if (!form || !result) return;
  document.querySelector("#part-box").hidden = form.mode.value !== "part";
  document.querySelector("#discount-box").hidden = form.discountMode.value !== "yes";
  const outcome = describeSettle(settleDraft(form));
  result.className = `meter ${outcome.ok && outcome.text.includes("مفيش هيبقى") ? "good" : "bad"}`;
  result.textContent = outcome.text;
}

function settleOutcome(name, result) {
  if (result.cleared) {
    const discount = result.discount > 0 ? ` خصم ${egp(result.discount)}.` : "";
    return `${name} صفّى الحساب كله.${discount} مفيش عليه فلوس.`;
  }
  const bits = [];
  if (result.payment > 0) bits.push(`دفع ${egp(result.payment)}`);
  if (result.discount > 0) bits.push(`اتخصم ${egp(result.discount)}`);
  return `${name} ما صفّاش كله. ${bits.join(" و")}. لسه عليه ${egp(result.remaining)}.`;
}

function exposed(message) {
  const error = new Error(message);
  error.expose = true;
  return error;
}

function catchForm(error, form) {
  const message = error.expose ? error.message : "حصل خطأ واتسجلتش الحركة";
  const slot = form?.querySelector?.(".form-error");
  if (slot) {
    slot.hidden = false;
    slot.textContent = message;
    return;
  }
  const screen = document.querySelector("#screen");
  screen.querySelector(":scope > .flash")?.remove();
  const note = document.createElement("div");
  note.className = "flash error";
  note.setAttribute("role", "status");
  note.textContent = message;
  screen.prepend(note);
}

function updateTransferMeter() {
  const form = document.querySelector("#transfer-form");
  const meter = document.querySelector("#transfer-meter");
  if (!form || !meter) return;
  const tenths = doublesToTenths(form.doubles.value);
  const tons = tonsToKg(form.tons.value);
  const kilos = kilosToKg(form.kilos.value);
  const fridge = state.fridges.find((item) => item.id === form.fridgeId.value);
  if (tenths == null || tons == null || kilos == null || !fridge) {
    meter.className = "meter bad";
    meter.textContent = "اكتب الدبل والوزن والتلاجة.";
    return;
  }
  const kg = tons + kilos;
  const moved = tenths === Number(form.dataset.shownTenths) ? Number(form.dataset.thousandths) : tenths * 100;
  const next = fridgeLoadThousandths(state, fridge.id) + moved;
  const room = next <= FRIDGE_DOUBLE_TENTHS * 100;
  const maxKg = Number(form.dataset.kg);
  meter.className = `meter ${room && kg > 0 && kg <= maxKg ? "good" : "bad"}`;
  meter.textContent = `${fridge.name} هتبقى ${doublesText(next)} دبل من 2، والوزن المترحّل ${weightText(kg)}.`;
  if (!room) meter.textContent += " أكتر من 2 دبل.";
  if (kg > maxKg) meter.textContent += " الوزن أكتر من الباقي.";
}

function onTransferSubmit(form) {
  const tenths = doublesToTenths(form.doubles.value);
  const tons = tonsToKg(form.tons.value);
  const kilos = kilosToKg(form.kilos.value);
  if (tenths == null) throw exposed("عدد الدبل مش مفهوم. مثال 1 أو 1.5");
  if (tons == null || kilos == null) throw exposed("الوزن مش مفهوم");
  postTransfer(state, {
    date: form.date.value,
    receiptId: form.dataset.receipt,
    fridgeId: form.fridgeId.value,
    doublesTenths: tenths,
    kg: tons + kilos,
  });
  save();
  transferReceiptId = null;
  setFlash("ok", "الدبل اترحّل بوزنه وأرضه.");
}

function updateReceiveMeter() {
  const form = document.querySelector("#receive-form");
  const meter = document.querySelector("#receive-meter");
  if (!form || !meter) return;
  const tenths = doublesToTenths(form.doubles.value);
  const tons = tonsToKg(form.tons.value);
  const kilos = kilosToKg(form.kilos.value);
  const fridge = state.fridges.find((item) => item.id === form.fridgeId.value);
  if (tenths == null || tons == null || kilos == null || !fridge) {
    meter.className = "meter bad";
    meter.textContent = "اكتب الدبل والوزن.";
    return;
  }
  const kg = tons + kilos;
  const used = fridgeLoadThousandths(state, fridge.id);
  const next = used + tenths * 100;
  const room = next <= FRIDGE_DOUBLE_TENTHS * 100;
  meter.className = `meter ${room && kg > 0 && !(tenths === 20 && kg < 2) ? "good" : "bad"}`;
  meter.textContent = `${fridge.name} هتبقى ${doublesText(next)} دبل من 2، والوزن الداخل ${weightText(kg)}.`;
  if (!room) meter.textContent += " أكتر من 2 دبل.";
  else if (tenths === 20 && kg < 2) meter.textContent = "الوزن مش كفاية لدبلين.";
  else if (tenths === 20) meter.textContent += " هيتسجلوا دبلين، كل واحد لوحده، والوزن يتقسم عليهم.";
}

function receiveTotalKg(form) {
  const tons = tonsToKg(form?.tons?.value);
  const kilos = kilosToKg(form?.kilos?.value);
  if (tons == null || kilos == null) return null;
  return tons + kilos;
}

function readSplitParts(form) {
  const parts = [];
  for (const input of form.querySelectorAll("[data-split-kg]")) {
    const kg = kilosToKg(input.value);
    if (kg == null) return null;
    if (kg === 0) continue;
    parts.push({ fridgeId: input.dataset.fridge, kg });
  }
  return parts;
}

function updateSplitMeter() {
  const form = document.querySelector("#split-receive-form");
  const meter = document.querySelector("#split-meter");
  const receive = document.querySelector("#receive-form");
  if (!form || !meter || !receive) return;
  const total = receiveTotalKg(receive);
  const parts = readSplitParts(form);
  if (total == null || parts == null) {
    meter.className = "meter bad";
    meter.textContent = "الكيلو مش مفهوم.";
    return;
  }
  const sum = parts.reduce((totalKg, part) => totalKg + part.kg, 0);
  const ok = parts.length >= 2 && sum === total;
  meter.className = `meter ${ok ? "good" : "bad"}`;
  meter.textContent = ok
    ? `المجموع ${weightText(sum)}، زي وزن الاستلام. الدبل واحد ومتقسم على ${num(parts.length)} تلاجات.`
    : `المجموع ${weightText(sum)} من ${weightText(total)}.`;
}

function onSplitReceive(receive, form) {
  const expenses = expenseFromForm(receive);
  if (expenses.some((expense) => expense.amount == null)) throw exposed("مبلغ المصروف مش مفهوم");
  const tenths = doublesToTenths(receive.doubles.value);
  const total = receiveTotalKg(receive);
  const price = poundsToPiasters(receive.price.value);
  const parts = readSplitParts(form);
  if (tenths == null) throw exposed("عدد الدبل مش مفهوم. مثال 1 أو 1.5");
  if (total == null || parts == null) throw exposed("الكيلو مش مفهوم");
  if (price == null || price < 0) throw exposed("سعر الاستلام مش مفهوم");
  if (!receive.landId.value) throw exposed("اختَر الأرض من الموردين");
  if (parts.length < 2) throw exposed("اكتب كيلو في تلاجتين على الأقل");
  const sum = parts.reduce((totalKg, part) => totalKg + part.kg, 0);
  if (sum !== total) throw exposed(`مجموع الكيلو ${weightText(sum)}، ووزن الاستلام ${weightText(total)}`);
  const entered = expenses.filter((expense) => expense.amount > 0).map((expense) => ({
    kind: expense.kind,
    date: expense.date,
    amountPiasters: expense.amount,
  }));
  const ids = postSplitReceipt(state, {
    date: receive.date.value,
    landId: receive.landId.value,
    driver: receive.driver.value,
    doublesTenths: tenths,
    pricePerKgPiasters: price,
    expenses: entered,
    parts,
  });
  save();
  document.querySelector("#split-receive-modal")?.remove();
  const made = ids.map((id) => state.receipts.find((item) => item.id === id));
  receiptInvoiceId = null;
  view = "fridges";
  setFlash("ok", `${dablNumberName(made[0])} اتسجل دبل واحد، والكيلو اتقسم على ${made.map((item) => state.fridges.find((fridge) => fridge.id === item.fridgeId)?.name || "تلاجة").join(" و ")}.`);
}

function splitNet(ids, netKg) {
  let left = netKg;
  const lines = [];
  for (const id of ids) {
    if (left <= 0) break;
    const room = lotRemainingKg(state, id);
    if (room < 1) continue;
    const take = Math.min(room, left);
    lines.push({ receiptId: id, netKg: take });
    left -= take;
  }
  if (left > 0) return null;
  return lines;
}

function readSaleLines(form) {
  const lines = [];
  for (const input of form.querySelectorAll("[data-net]")) {
    const netKg = kilosToKg(input.value);
    if (netKg == null) return null;
    const group = input.dataset.group || input.dataset.receipt || "";
    const priceInput = [...form.querySelectorAll("[data-sell-price]")].find((item) => (item.dataset.group || item.dataset.receipt) === group);
    const price = priceInput ? poundsToPiasters(priceInput.value) : null;
    if (priceInput && price == null) return null;
    if (netKg === 0 && (!priceInput || price === 0)) continue;
    const row = input.dataset.group
      ? { ids: input.dataset.group.split(","), netKg }
      : { receiptId: input.dataset.receipt, netKg };
    if (priceInput) row.pricePerKgPiasters = price;
    lines.push(row);
  }
  return lines;
}

function expandSaleLines(cards) {
  const lines = [];
  for (const card of cards) {
    if (!card.ids) {
      lines.push(card);
      continue;
    }
    if (card.netKg < 1) throw exposed("اكتب الصافي، كيلو على الأقل.");
    const split = splitNet(card.ids, card.netKg);
    if (!split) throw exposed("اللي في التلاجة أقل من الصافي");
    for (const line of split) {
      if (card.pricePerKgPiasters != null) line.pricePerKgPiasters = card.pricePerKgPiasters;
      lines.push(line);
    }
  }
  return lines;
}

function laborFromForm(form) {
  const labor = poundsToPiasters(form.labor?.value ?? "");
  if (labor == null || labor < 0) return null;
  return labor;
}

function updateSellMeter(form) {
  const card = form || document.querySelector(".sell-card");
  if (form) paintSellMeter(form);
  else document.querySelectorAll(".sell-card").forEach(paintSellMeter);
  return card;
}

function paintSellMeter(form) {
  const meter = form.querySelector("[data-sell-meter]");
  if (!meter) return;
  const lines = readSaleLines(form);
  const labor = laborFromForm(form);
  if (!lines || labor == null) {
    meter.className = "meter bad";
    meter.textContent = "اكتب الصافي وسعر الكيلو.";
    return;
  }
  const net = lines.reduce((sum, line) => sum + line.netKg, 0);
  if (net < 1) {
    meter.className = "meter";
    meter.textContent = labor ? `مصاريف العمالة ${egp(labor)}. اكتب الصافي عشان البيع يتسجل.` : "اكتب الصافي، ده اللي خارج من التلاجة.";
    return;
  }
  if (lines.some((line) => line.pricePerKgPiasters == null || line.pricePerKgPiasters < 1)) {
    meter.className = "meter bad";
    meter.textContent = "اكتب سعر البيع للكيلو جنب الصافي.";
    return;
  }
  const money = lines.reduce((sum, line) => sum + line.netKg * line.pricePerKgPiasters, 0);
  const onTrader = money + labor;
  const cash = form.payType.value === "cash";
  meter.className = "meter good";
  const laborText = labor ? `، ومنها عمالة ${egp(labor)}` : "";
  meter.textContent = cash
    ? `الصافي ${weightText(net)}. المدفوع ${egp(onTrader)}${laborText}.`
    : `الصافي ${weightText(net)}. على البياع ${egp(onTrader)}${laborText}.`;
}

function expenseFromForm(form) {
  return EXPENSE_KINDS.map((kind) => ({
    kind,
    amount: poundsToPiasters(form[`${kind}Amount`].value),
    date: form[`${kind}Date`].value,
  }));
}

function onReceiveSubmit(form) {
  const expenses = expenseFromForm(form);
  if (expenses.some((expense) => expense.amount == null)) throw exposed("مبلغ المصروف مش مفهوم");
  const tenths = doublesToTenths(form.doubles.value);
  const tons = tonsToKg(form.tons.value);
  const kilos = kilosToKg(form.kilos.value);
  const price = poundsToPiasters(form.price.value);
  if (tenths == null) throw exposed("عدد الدبل مش مفهوم. مثال 1 أو 1.5");
  if (tons == null || kilos == null) throw exposed("الوزن مش مفهوم");
  if (price == null || price < 0) throw exposed("سعر الاستلام مش مفهوم");
  const totalKg = tons + kilos;
  const count = tenths === 20 ? 2 : 1;
  if (count === 2 && totalKg < 2) throw exposed("الوزن مش كفاية لدبلين");
  const fridge = state.fridges.find((item) => item.id === form.fridgeId.value);
  if (fridge && fridgeLoadThousandths(state, fridge.id) + tenths * 100 > FRIDGE_DOUBLE_TENTHS * 100) {
    throw exposed(`${fridge.name} مش هتسَع الدبل ده. أقصى حاجة 2 دبل`);
  }
  const shares = count === 2 ? [Math.floor(totalKg / 2), totalKg - Math.floor(totalKg / 2)] : [totalKg];
  const entered = expenses.filter((expense) => expense.amount > 0).map((expense) => ({
    kind: expense.kind,
    date: expense.date,
    amountPiasters: expense.amount,
  }));
  const batch = count === 2 ? crypto.randomUUID() : "";
  const ids = shares.map((kg, index) => postReceipt(state, {
    date: form.date.value,
    landId: form.landId.value,
    driver: form.driver.value,
    fridgeId: form.fridgeId.value,
    doublesTenths: count === 2 ? 10 : tenths,
    kg,
    pricePerKgPiasters: price,
    expenses: index === 0 ? entered : [],
    receiveBatchId: batch,
  }));
  save();
  const made = ids.map((id) => state.receipts.find((item) => item.id === id));
  if (made.length === 2) {
    receiptInvoiceId = null;
    view = "fridges";
    setFlash("ok", `${groupTitle(made)} اتسجلوا في ${fridge?.name || "التلاجة"}، كل دبل لوحده. الوزن اتقسم عليهم.`);
    return;
  }
  receiptInvoiceId = ids[0];
  view = "receive";
  setFlash("ok", `${sellLotTitle(made[0])} اتسجل. لو في غلط، عدّله من فاتورة الاستلام.`);
}

function chosenTrader(form) {
  const trader = form.traderId.value;
  if (!state.traders.some((item) => item.id === trader)) throw exposed("اختَر البياع");
  return trader;
}

function onSellSubmit(form) {
  const paid = poundsToPiasters(form.paidNow.value);
  const labor = laborFromForm(form);
  const cards = readSaleLines(form);
  if (paid == null || labor == null || !cards) throw exposed("السعر أو الوزن أو العمالة مش مفهوم");
  if (cards.some((card) => card.pricePerKgPiasters == null || card.pricePerKgPiasters < 1)) {
    throw exposed("اكتب سعر البيع للكيلو جنب الصافي");
  }
  const lines = expandSaleLines(cards);
  const groups = new Map();
  for (const line of lines) {
    if (!groups.has(line.pricePerKgPiasters)) groups.set(line.pricePerKgPiasters, []);
    groups.get(line.pricePerKgPiasters).push(line);
  }
  const trader = chosenTrader(form);
  const payType = form.payType.value;
  const creditPaid = payType === "cash" ? 0 : paid;
  const goods = lines.reduce((sum, line) => sum + line.netKg * line.pricePerKgPiasters, 0);
  const preview = traderBalance(state, trader) + goods + (payType === "cash" ? 0 : labor);
  const entries = [...groups.entries()];
  if (payType !== "cash" && creditPaid > preview) throw exposed("المدفوع أكبر من اللي هيبقى على البياع");
  entries.forEach(([price, groupLines], index) => {
      const posted = postSale(state, {
        date: form.date.value,
        traderId: trader,
        payType,
        pricePerKgPiasters: price,
        laborPiasters: index === entries.length - 1 ? labor : 0,
        paidNowPiasters: index === entries.length - 1 ? creditPaid : 0,
        lines: groupLines.map((line) => ({
          receiptId: line.receiptId,
          netKg: line.netKg,
        })),
      });
      if (posted.settlementId) {
        traderId = trader;
        settlementSlipId = posted.settlementId;
        view = "traders";
      }
    });
  save();
  const sold = combinedDablLabel(lines.map((line) => state.receipts.find((item) => item.id === line.receiptId)));
  setFlash("ok", `البيع اتسجل من ${sold}. الصافي خرج من التلاجة.`);
}

function readLooseLines(form) {
  const lines = [];
  for (const section of form.querySelectorAll("[data-group]")) {
    const kg = kilosToKg(section.querySelector("[data-loose-kg]").value);
    const price = poundsToPiasters(section.querySelector("[data-loose-price]").value);
    const boxes = kilosToKg(section.querySelector("[data-loose-boxes]").value);
    const boxPrice = poundsToPiasters(section.querySelector("[data-loose-box-price]").value);
    if (kg == null || price == null || boxes == null || boxPrice == null) return null;
    if (kg === 0 && boxes === 0) continue;
    let left = kg;
    let first = true;
    for (const id of section.dataset.group.split(",")) {
      if (left <= 0) break;
      const room = lotRemainingKg(state, id);
      const take = Math.min(room, left);
      if (take < 1) continue;
      lines.push({
        receiptId: id,
        kg: take,
        pricePerKgPiasters: price,
        boxes: first ? boxes : 0,
        boxPricePiasters: first ? boxPrice : 0,
      });
      first = false;
      left -= take;
    }
    if (left > 0) return { error: "الكيلو أكبر من الموجود في الدبل" };
  }
  return lines;
}

function updateLooseMeter(form) {
  if (form) paintLooseMeter(form);
  else document.querySelectorAll(".loose-card").forEach(paintLooseMeter);
}

function paintLooseMeter(form) {
  const meter = form.querySelector("[data-loose-meter]");
  const kg = kilosToKg(form.querySelector("[data-loose-kg]").value);
  const price = poundsToPiasters(form.querySelector("[data-loose-price]").value);
  const boxes = kilosToKg(form.querySelector("[data-loose-boxes]").value);
  const boxPrice = poundsToPiasters(form.querySelector("[data-loose-box-price]").value);
  const labor = laborFromForm(form);
  meter.className = "meter";
  if (kg == null || price == null || boxes == null || boxPrice == null || labor == null) {
    meter.className = "meter bad";
    meter.textContent = labor == null ? "مصاريف العمالة مش مفهومة." : "الرقم مش مفهوم.";
    return;
  }
  if (kg === 0 && boxes === 0 && labor === 0) {
    meter.textContent = "اكتب الكيلو وسعره.";
    return;
  }
  const due = kg * price + boxes * boxPrice + labor;
  const laborText = labor ? ` + عمالة ${egp(labor)}` : "";
  const boxesText = boxes ? ` + ${num(boxes)} صندوق × ${egp(boxPrice)}` : "";
  meter.textContent = `${num(kg)} كيلو × ${egp(price)}${boxesText}${laborText} = ${egp(due)} ${form.payType.value === "cash" ? "مدفوع كاش" : "على البياع"}.`;
}

function onLooseSubmit(form) {
  const lines = readLooseLines(form);
  const paid = poundsToPiasters(form.paidNow.value);
  const labor = laborFromForm(form);
  if (!lines || paid == null || labor == null) throw exposed("الكيلو أو السعر أو الدفعة أو العمالة مش مفهوم");
  if (lines.error) throw exposed(lines.error);
  const trader = chosenTrader(form);
  const sale = postLooseSale(state, {
    date: form.date.value,
    traderId: trader,
    payType: form.payType.value,
    laborPiasters: labor,
    paidNowPiasters: form.payType.value === "cash" ? 0 : paid,
    lines,
  });
  save();
  const name = state.traders.find((item) => item.id === trader).name;
  const due = egp(looseDue(sale) + sale.laborPiasters);
  const paidText = paid > 0 && sale.payType !== "cash" ? ` ودفع منهم ${egp(paid)}.` : "";
  stayOnLoose(form, `${sale.payType === "cash" ? `البيعة اتسجلت كاش من ${name}` : `البيعة اتسجلت أجل على ${name}`}: ${due}.${paidText} الفاتورة تحت في «فواتير البيعة».`);
}

// بعد التسجيل نفضل في نفس الصفحة: الكارد اللي اتسجل يفضى، والمكتوب في الكروت التانية يفضل.
function stayOnLoose(form, message) {
  const groupOf = (card) => card.querySelector("[data-group]").dataset.group;
  const done = groupOf(form);
  const drafts = new Map([...document.querySelectorAll(".loose-card")]
    .filter((card) => card !== form)
    .map((card) => [groupOf(card), [...card.querySelectorAll("input, select")].map((field) => field.value)]));
  render();
  let target = document.querySelector("#screen");
  for (const card of document.querySelectorAll(".loose-card")) {
    if (groupOf(card) === done) target = card;
    const values = drafts.get(groupOf(card));
    if (values) card.querySelectorAll("input, select").forEach((field, index) => { field.value = values[index]; });
  }
  updateLooseMeter();
  const note = document.createElement("div");
  note.className = "flash";
  note.setAttribute("role", "status");
  note.textContent = message;
  target.prepend(note);
  note.scrollIntoView({ block: "center" });
}

function render() {
  document.querySelector("#screen").innerHTML = views[view]();
  const undo = document.querySelector("#undo-step");
  if (undo) undo.hidden = undoStack.length === 0;
  document.querySelectorAll("nav [data-nav]").forEach((button) => {
    button.setAttribute("aria-current", button.dataset.nav === (view === "history" ? "fridges" : view) ? "page" : "false");
  });
  renderStatus();
  if (view === "receive") updateReceiveMeter();
  if (view === "sell") updateSellMeter();
  if (view === "loose") updateLooseMeter();
  if (view === "traders") updateSettlePreview();
  if (view === "fridges" && transferReceiptId) updateTransferMeter();
}

document.addEventListener("click", (event) => {
  if (event.target.closest("#undo-step")) {
    if (!undoStack.length) return;
    document.querySelector("#undo-modal")?.remove();
    document.querySelector("#screen").insertAdjacentHTML("beforeend", renderUndoModal());
    document.querySelector("[data-undo-close]").focus();
    return;
  }
  if (event.target.closest("[data-undo-confirm]")) {
    undoLast();
    return;
  }
  if (event.target.closest("[data-undo-close]")) {
    document.querySelector("#undo-modal")?.remove();
    return;
  }
  if (event.target.closest("[data-pull-remote]")) {
    pullFromServer("اتحمّلت آخر حركات من الأجهزة التانية.").catch(() => {
      syncProblem = "offline";
      renderSync();
    });
    return;
  }
  if (event.target.closest("[data-split-receive]")) {
    const receive = document.querySelector("#receive-form");
    const total = receiveTotalKg(receive);
    const tenths = doublesToTenths(receive?.doubles?.value);
    const meter = document.querySelector("#receive-meter");
    if (!receive || tenths == null || total == null || total < 2 || !receive.landId.value) {
      if (meter) {
        meter.className = "meter bad";
        meter.textContent = "اكتب الأرض وعدد الدبل والوزن قبل التقسيم.";
      }
      return;
    }
    if (!document.querySelector("#split-receive-modal")) {
      document.querySelector("#screen").insertAdjacentHTML("beforeend", renderSplitReceiveModal(total));
      updateSplitMeter();
      document.querySelector("#split-receive-form [data-split-kg]")?.focus();
    }
    return;
  }
  if (event.target.closest("[data-close-split]")) {
    document.querySelector("#split-receive-modal")?.remove();
    return;
  }
  if (event.target.closest("[data-new-trader]")) {
    traderPickForm = event.target.closest("form");
    if (!document.querySelector("#new-trader-modal")) {
      document.querySelector("#screen").insertAdjacentHTML("beforeend", renderNewTraderModal());
      document.querySelector("#new-trader-form [name='name']")?.focus();
    }
    return;
  }
  const oldDebtButton = event.target.closest("[data-old-debt]");
  if (oldDebtButton) {
    const trader = state.traders.find((item) => item.id === oldDebtButton.dataset.oldDebt);
    if (!trader) return;
    document.querySelector("#old-debt-modal")?.remove();
    document.querySelector("#screen").insertAdjacentHTML("beforeend", renderOldDebtModal(trader));
    document.querySelector("#old-debt-form [name='amount']").focus();
    return;
  }
  const editOldDebt = event.target.closest("[data-edit-old-debt]");
  if (editOldDebt) {
    const debt = (state.oldDebts || []).find((item) => item.id === editOldDebt.dataset.editOldDebt);
    const trader = state.traders.find((item) => item.id === debt?.traderId);
    if (!trader) return;
    document.querySelector("#old-debt-modal")?.remove();
    document.querySelector("#screen").insertAdjacentHTML("beforeend", renderOldDebtModal(trader, debt));
    document.querySelector("#old-debt-form [name='amount']").focus();
    return;
  }
  const removeDebt = event.target.closest("[data-remove-old-debt]");
  if (removeDebt) {
    if (!removeDebt.dataset.armed) {
      removeDebt.dataset.armed = "1";
      removeDebt.textContent = "أكّد المسح";
      return;
    }
    try {
      const debt = removeOldDebt(state, removeDebt.dataset.removeOldDebt);
      save();
      setFlash("ok", `المديونية القديمة ${egp(debt.amountPiasters)} اتمسحت. ${balanceText(debt.traderId)}`);
      render();
    } catch (error) {
      catchForm(error, removeDebt.closest("form"));
    }
    return;
  }
  if (event.target.closest("[data-close-old-debt]")) {
    document.querySelector("#old-debt-modal")?.remove();
    return;
  }
  if (event.target.closest("[data-close-new-trader]")) {
    document.querySelector("#new-trader-modal")?.remove();
    return;
  }
  if (event.target.closest("[data-add-supplier]")) {
    if (!document.querySelector("#receive-supplier-modal")) {
      document.querySelector("#screen").insertAdjacentHTML("beforeend", renderReceiveSupplierModal());
    }
    return;
  }
  if (event.target.closest("[data-close-receive-supplier]")) {
    document.querySelector("#receive-supplier-modal")?.remove();
    return;
  }
  if (event.target.closest("[data-print]")) {
    const commission = document.querySelector("#day-commission");
    if (commission && !persistDayCommission()) {
      setFlash("error", "نسبة العمولة مش مفهومة. مثال 5 أو 6.");
      render();
      return;
    }
    window.print();
    return;
  }
  if (event.target.closest("[data-settlement-back]")) {
    settlementSlipId = null;
    render();
    return;
  }
  const settlementSlip = event.target.closest("[data-settlement]");
  if (settlementSlip) {
    settlementSlipId = settlementSlip.dataset.settlement;
    settleId = null;
    render();
    return;
  }
  if (event.target.closest("[data-loose-back]")) {
    looseInvoiceId = null;
    render();
    return;
  }
  const looseInvoice = event.target.closest("[data-loose-invoice]");
  if (looseInvoice) {
    looseInvoiceId = looseInvoice.dataset.looseInvoice;
    render();
    return;
  }
  const whatsApp = event.target.closest("[data-whatsapp]");
  if (whatsApp) {
    const trader = state.traders.find((item) => item.id === whatsApp.dataset.whatsapp);
    if (!trader) return;
    shareStatementImage(trader).catch((error) => {
      if (error?.name === "AbortError") return;
      catchForm(error);
    });
    return;
  }
  const nav = event.target.closest("[data-nav]");
  if (nav && event.target.closest("nav, #screen")) {
    view = nav.dataset.nav;
    if (view === "traders") traderId = null;
    else settleId = null;
    if (view !== "traders") editSaleId = null;
    if (view !== "history") historyFridgeId = null;
    if (view !== "land") {
      historyLandId = null;
      editLandLoadId = null;
      editReceiptId = null;
    }
    if (view !== "day") editDayExpenseKind = null;
    if (view !== "fridges") clearFridgeId = null;
    editFridgeId = null;
    transferReceiptId = null;
    looseInvoiceId = null;
    receiptInvoiceId = null;
    settlementSlipId = null;
    if (view !== "suppliers") {
      editSupplierId = null;
      editLandId = null;
    }
    history.replaceState(null, "", `#${view}`);
    render();
    return;
  }
  const editDayExpense = event.target.closest("[data-edit-day-expense]");
  if (editDayExpense) {
    editDayExpenseKind = editDayExpense.dataset.editDayExpense;
    render();
    return;
  }
  if (event.target.closest("[data-close-day-expense]")) {
    editDayExpenseKind = null;
    render();
    return;
  }
  const editFridge = event.target.closest("[data-edit-fridge]");
  if (editFridge) {
    editFridgeId = editFridge.dataset.editFridge;
    transferReceiptId = null;
    render();
    return;
  }
  if (event.target.closest("[data-close-fridge]")) {
    editFridgeId = null;
    render();
    return;
  }
  const transferButton = event.target.closest("[data-transfer]");
  if (transferButton) {
    transferReceiptId = transferButton.dataset.transfer;
    editFridgeId = null;
    render();
    return;
  }
  if (event.target.closest("[data-close-transfer]")) {
    transferReceiptId = null;
    render();
    return;
  }
  const editSupplier = event.target.closest("[data-edit-supplier]");
  if (editSupplier) {
    editSupplierId = editSupplier.dataset.editSupplier;
    editLandId = null;
    render();
    return;
  }
  if (event.target.closest("[data-close-supplier]")) {
    editSupplierId = null;
    render();
    return;
  }
  const editLand = event.target.closest("[data-edit-land]");
  if (editLand) {
    editLandId = editLand.dataset.editLand;
    editSupplierId = null;
    render();
    return;
  }
  if (event.target.closest("[data-close-land]")) {
    editLandId = null;
    render();
    return;
  }
  const historyButton = event.target.closest("[data-history]");
  if (historyButton) {
    historyFridgeId = historyButton.dataset.history;
    clearFridgeId = null;
    view = "history";
    render();
    return;
  }
  const clearAsk = event.target.closest("[data-clear-fridge]");
  if (clearAsk) {
    clearFridgeId = clearAsk.dataset.clearFridge;
    render();
    return;
  }
  if (event.target.closest("[data-close-clear]")) {
    clearFridgeId = null;
    render();
    return;
  }
  const clearConfirm = event.target.closest("[data-clear-confirm]");
  if (clearConfirm) {
    const fridge = state.fridges.find((item) => item.id === clearConfirm.dataset.clearConfirm);
    try {
      clearFridge(state, { fridgeId: clearConfirm.dataset.clearConfirm, date: todayIso() });
      save();
      clearFridgeId = null;
      setFlash("ok", `${fridge?.name || "التلاجة"} اتصفرّت، والدبل الباقي خرج منها.`);
    } catch (error) {
      clearFridgeId = null;
      setFlash("error", error.expose ? error.message : "حصل خطأ واتسجلتش الحركة");
    }
    render();
    return;
  }
  const landHistory = event.target.closest("[data-land-history]");
  if (landHistory) {
    historyLandId = landHistory.dataset.landHistory;
    editLandLoadId = null;
    editReceiptId = null;
    view = "land";
    render();
    return;
  }
  const editLandWeight = event.target.closest("[data-edit-land-weight]");
  if (editLandWeight) {
    editLandLoadId = editLandWeight.dataset.editLandWeight;
    render();
    return;
  }
  if (event.target.closest("[data-close-land-weight]")) {
    editLandLoadId = null;
    render();
    return;
  }
  const editReceipt = event.target.closest("[data-edit-receipt]");
  if (editReceipt) {
    editReceiptId = editReceipt.dataset.editReceipt;
    editLandLoadId = null;
    render();
    return;
  }
  if (event.target.closest("[data-close-receipt]")) {
    editReceiptId = null;
    render();
    return;
  }
  const openReceipt = event.target.closest("[data-receipt-invoice]");
  if (openReceipt) {
    receiptInvoiceId = openReceipt.dataset.receiptInvoice;
    editReceiptId = null;
    view = "receive";
    history.replaceState(null, "", "#receive");
    render();
    return;
  }
  if (event.target.closest("[data-new-receipt]")) {
    receiptInvoiceId = null;
    editReceiptId = null;
    render();
    return;
  }
  const landFilter = event.target.closest("[data-expense-land]");
  if (landFilter) {
    expenseLandId = landFilter.dataset.expenseLand || null;
    render();
    return;
  }
  const intakeDay = event.target.closest("[data-intake-date]");
  if (intakeDay) {
    intakeDate = intakeDay.dataset.intakeDate;
    editReceiptId = null;
    if (intakeDay.hasAttribute("data-open-intakes")) {
      view = "intakes";
      receiptInvoiceId = null;
      history.replaceState(null, "", "#intakes");
    }
    render();
    return;
  }
  const opener = event.target.closest("[data-open-trader]");
  if (opener) {
    traderId = opener.dataset.openTrader;
    settleId = null;
    editSaleId = null;
    render();
    return;
  }
  const settleButton = event.target.closest("[data-settle]");
  if (settleButton) {
    settleId = settleButton.dataset.settle;
    traderId = null;
    render();
    return;
  }
  if (event.target.closest("[data-settle-close]")) {
    settleId = null;
    render();
    return;
  }
  const settleDiscount = event.target.closest("[data-settle-discount]");
  if (settleDiscount) {
    const yes = document.querySelector("#settle-form input[value='yes']");
    const input = document.querySelector("#settle-discount");
    if (yes) yes.checked = true;
    if (input) input.value = settleDiscount.dataset.settleDiscount;
    updateSettlePreview();
    return;
  }
  const discount = event.target.closest("[data-discount]");
  if (discount) {
    const input = document.querySelector("#discount-amount");
    if (input) input.value = discount.dataset.discount;
    return;
  }
  const edit = event.target.closest("[data-edit-sale]");
  if (edit) {
    editSaleId = edit.dataset.editSale;
    render();
    return;
  }
  if (event.target.closest("[data-close-edit]")) {
    editSaleId = null;
    render();
  }
});

function updateDayPreview() {
  const form = document.querySelector("#day-commission");
  if (!form) return;
  const tenths = percentToTenths(form.percent.value);
  const line = document.querySelector("#day-commission-line");
  const amount = document.querySelector("#day-commission-amount");
  const deduction = document.querySelector("#day-deduction-line");
  const net = document.querySelector("#day-net-line");
  if (tenths == null) {
    if (line) line.textContent = "نسبة العمولة مش مفهومة";
    return;
  }
  const base = Number(form.dataset.base);
  const costs = Number(form.dataset.costs);
  const commission = commissionPiasters(base, tenths);
  const off = costs + commission;
  const left = base - off;
  const shown = tenthsToPercent(tenths);
  if (line) line.textContent = `العمولة ${shown}% من ${egp(base)}`;
  if (amount) amount.textContent = commission ? egp(commission) : "—";
  if (deduction) deduction.textContent = egp(off);
  if (net) net.textContent = egp(left);
}

function persistDayCommission() {
  const form = document.querySelector("#day-commission");
  if (!form) return true;
  const tenths = percentToTenths(form.percent.value);
  if (tenths == null) return false;
  setDayCommission(state, form.dataset.receipt, form.dataset.date, tenths);
  save();
  updateDayPreview();
  return true;
}

document.addEventListener("input", (event) => {
  if (event.target.closest("#split-receive-form")) updateSplitMeter();
  if (event.target.closest("#receive-form")) updateReceiveMeter();
  const sellCard = event.target.closest(".sell-card");
  if (sellCard) updateSellMeter(sellCard);
  const looseCard = event.target.closest(".loose-card");
  if (looseCard) updateLooseMeter(looseCard);
  if (event.target.closest("#day-commission")) updateDayPreview();
  if (event.target.closest("#transfer-form")) updateTransferMeter();
  if (event.target.closest("#settle-form")) updateSettlePreview();
  const editForm = event.target.closest("#edit-sale-form");
  if (editForm && event.target.name !== "total") {
    const price = poundsToPiasters(editForm.price.value);
    const lines = readSaleLines(editForm);
    if (price != null && lines) {
      const net = lines.reduce((sum, line) => sum + line.netKg, 0);
      editForm.total.value = piastersToInput(net * price);
    }
  }
  if (event.target.id === "trader-search") {
    const query = event.target.value.trim();
    let visible = 0;
    document.querySelectorAll("[data-trader-row]").forEach((row) => {
      const match = !query || row.dataset.name.includes(query);
      row.hidden = !match;
      if (match) visible += 1;
    });
    const empty = document.querySelector("#search-empty");
    if (empty) empty.hidden = visible !== 0;
  }
});

document.addEventListener("change", (event) => {
  const sellCard = event.target.closest(".sell-card");
  if (sellCard) updateSellMeter(sellCard);
  const looseCard = event.target.closest(".loose-card");
  if (looseCard) updateLooseMeter(looseCard);
  if (event.target.closest("#settle-form")) updateSettlePreview();
  if (event.target.closest("#day-commission")) persistDayCommission();
  const dayPick = event.target.closest("#day-pick");
  if (dayPick) {
    persistDayCommission();
    editDayExpenseKind = null;
    dayDate = dayPick.date.value;
    dayReceiptId = dayPick.receiptId.value;
    render();
    return;
  }
  const intakePick = event.target.closest("#intake-pick");
  if (intakePick) {
    intakeDate = intakePick.date.value;
    editReceiptId = null;
    render();
  }
});

document.addEventListener("submit", (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  try {
    if (form.id === "new-trader-form") {
      const name = form.name.value.trim();
      if (state.traders.some((item) => item.name.trim() === name)) throw exposed("البياع ده موجود في القائمة");
      const trader = addTrader(state, { name, phone: form.phone.value });
      save();
      document.querySelectorAll("form.sell-card select[name='traderId'], form.loose-card select[name='traderId']").forEach((select) => {
        const keep = select.closest("form") === traderPickForm ? trader.id : select.value;
        select.innerHTML = traderOptions(keep);
      });
      traderPickForm = null;
      document.querySelector("#new-trader-modal")?.remove();
      return;
    }
    if (form.id === "fridge-form") {
      addFridge(state, form.name.value);
      save();
      setFlash("ok", "التلاجة اتضافت.");
      render();
      return;
    }
    if (form.id === "fridge-rename-form") {
      renameFridge(state, form.dataset.fridge, form.name.value);
      save();
      editFridgeId = null;
      setFlash("ok", "اسم التلاجة اتعدل.");
      render();
      return;
    }
    if (form.id === "transfer-form") {
      onTransferSubmit(form);
      render();
      return;
    }
    if (form.id === "supplier-form" || form.id === "receive-supplier-form") {
      const supplier = addSupplier(state, { name: form.name.value, phone: form.phone.value });
      let land;
      try {
        land = addLand(state, { supplierId: supplier.id, name: form.land.value, size: form.size.value });
      } catch (error) {
        state.suppliers = state.suppliers.filter((item) => item.id !== supplier.id);
        throw error;
      }
      save();
      if (form.id === "receive-supplier-form") {
        const select = document.querySelector("#receive-form select[name='landId']");
        if (select) {
          const option = new Option(lotCaption(land.id), land.id, true, true);
          select.add(option);
        }
        document.querySelector("#receive-supplier-modal")?.remove();
        return;
      }
      setFlash("ok", "المورد والأرض اتسجلوا.");
      render();
      return;
    }
    if (form.id === "supplier-rename-form") {
      updateSupplier(state, form.dataset.supplier, { name: form.name.value, phone: form.phone.value });
      save();
      editSupplierId = null;
      setFlash("ok", "بيانات المورد اتعدلت.");
      render();
      return;
    }
    if (form.id === "land-weight-form") {
      const tons = tonsToKg(form.tons.value);
      const kilos = kilosToKg(form.kilos.value);
      if (tons == null || kilos == null || tons + kilos < 1) throw exposed("اكتب الوزنة بالطن والكيلو");
      updateReceiptKg(state, form.dataset.receipt, tons + kilos);
      save();
      editLandLoadId = null;
      setFlash("ok", "الوزنة اتعدلت، والتلاجة اتظبطت عليها.");
      render();
      return;
    }
    if (form.id === "receipt-edit-form") {
      const tenths = doublesToTenths(form.doubles.value);
      const tons = tonsToKg(form.tons.value);
      const kilos = kilosToKg(form.kilos.value);
      const price = poundsToPiasters(form.price.value);
      if (tenths == null) throw exposed("عدد الدبل مش مفهوم. مثال 1 أو 1.5");
      if (tons == null || kilos == null || tons + kilos < 1) throw exposed("اكتب الوزنة بالطن والكيلو");
      if (price == null || price < 0) throw exposed("سعر الاستلام مش مفهوم");
      updateReceipt(state, form.dataset.receipt, {
        date: form.date.value,
        landId: form.landId.value,
        driver: form.driver.value,
        fridgeId: form.fridgeId.value,
        doublesTenths: tenths,
        kg: tons + kilos,
        pricePerKgPiasters: price,
      });
      save();
      editReceiptId = null;
      const updated = state.receipts.find((item) => item.id === form.dataset.receipt);
      if (view === "intakes" && updated) intakeDate = updated.date;
      setFlash("ok", "الاستلام اتعدل، والتلاجة اتظبطت عليه.");
      render();
      return;
    }
    if (form.id === "land-rename-form") {
      updateLand(state, form.dataset.land, { name: form.name.value, size: form.size.value });
      save();
      editLandId = null;
      setFlash("ok", "الأرض اتعدلت.");
      render();
      return;
    }
    if (form.classList.contains("land-form")) {
      addLand(state, { supplierId: form.dataset.supplier, name: form.name.value, size: form.size.value });
      save();
      setFlash("ok", "الأرض اتضافت للمورد.");
      render();
      return;
    }
    if (form.id === "split-receive-form") {
      const receive = document.querySelector("#receive-form");
      if (!receive) throw exposed("الاستلام مش مفتوح");
      onSplitReceive(receive, form);
      render();
      return;
    }
    if (form.id === "receive-form") {
      onReceiveSubmit(form);
      render();
      return;
    }
    if (form.classList.contains("sell-card")) {
      onSellSubmit(form);
      render();
      return;
    }
    if (form.classList.contains("loose-card")) {
      onLooseSubmit(form);
      return;
    }
    if (form.id === "day-expense") {
      const amount = poundsToPiasters(form.amount.value);
      if (amount == null || amount < 1) throw exposed("اكتب المبلغ");
      postExpense(state, {
        receiptId: form.dataset.receipt,
        kind: form.kind.value,
        date: form.dataset.date,
        amountPiasters: amount,
      });
      save();
      setFlash("ok", "المصروف اتضاف على فاتورة اليوم.");
      render();
      return;
    }
    if (form.id === "day-expense-edit") {
      const amount = poundsToPiasters(form.amount.value);
      if (amount == null) throw exposed("المبلغ مش مفهوم");
      setDayExpense(state, {
        receiptId: form.dataset.receipt,
        date: form.dataset.date,
        kind: form.dataset.kind,
        amountPiasters: amount,
      });
      save();
      editDayExpenseKind = null;
      setFlash("ok", "القيمة اتعدلت.");
      render();
      return;
    }
    if (form.id === "trader-form") {
      addTrader(state, { name: form.name.value, phone: form.phone.value });
      save();
      setFlash("ok", "البياع اتسجل.");
      render();
      return;
    }
    if (form.id === "edit-sale-form") {
      const price = poundsToPiasters(form.price.value);
      const total = poundsToPiasters(form.total.value);
      const lines = readSaleLines(form);
      if (price == null || total == null || !lines) throw exposed("السعر أو الوزن أو الفلوس مش مفهومين");
      const labor = laborFromForm(form);
      if (labor == null) throw exposed("مصاريف العمالة مش مفهوم");
      updateSale(state, form.dataset.sale, {
        date: form.date.value,
        payType: form.payType.value === "installment" ? "credit" : form.payType.value,
        pricePerKgPiasters: price,
        laborPiasters: labor,
        totalPiasters: total,
        lines,
      });
      save();
      editSaleId = null;
      setFlash("ok", "التحصيلة اتعدلت على البياع والتلاجة.");
      render();
      return;
    }
    if (form.id === "settle-form") {
      const draft = settleDraft(form);
      const preview = describeSettle(draft);
      if (!preview.ok) throw exposed(preview.text);
      const result = settleTrader(state, {
        traderId: form.dataset.trader,
        date: form.date.value,
        payAll: draft.payAll,
        paymentPiasters: draft.payAll ? 0 : draft.typed,
        discountPiasters: draft.withDiscount ? draft.discount : 0,
      });
      save();
      const trader = state.traders.find((item) => item.id === form.dataset.trader);
      settleId = null;
      settlementSlipId = result.settlementId;
      setFlash("ok", settleOutcome(trader.name, result));
      render();
      return;
    }
    if (form.id === "old-debt-form") {
      const amount = poundsToPiasters(form.amount.value);
      if (amount == null) throw exposed("مبلغ المديونية مش مفهوم");
      const input = { traderId: form.dataset.trader, date: form.date.value, amountPiasters: amount, note: form.note.value };
      if (form.dataset.debt) updateOldDebt(state, form.dataset.debt, input);
      else postOldDebt(state, input);
      save();
      const trader = state.traders.find((item) => item.id === form.dataset.trader);
      setFlash("ok", `${form.dataset.debt ? "المديونية القديمة اتعدلت وبقت" : "اتضافت مديونية قديمة"} ${egp(amount)} على ${trader.name}. ${balanceText(trader.id)}`);
      render();
      return;
    }
    if (form.id === "payment-form") {
      const amount = poundsToPiasters(form.amount.value);
      if (amount == null) throw exposed("مبلغ الدفعة مش مفهوم");
      settlementSlipId = postPayment(state, {
        traderId: form.dataset.trader,
        date: form.date.value,
        amountPiasters: amount,
        note: form.note.value,
      });
      save();
      const left = traderBalance(state, form.dataset.trader);
      setFlash("ok", left === 0 ? "الحساب اتصفر." : `اتسجلت الدفعة. المتبقي ${egp(left)}.`);
      render();
      return;
    }
    if (form.id === "discount-form") {
      const amount = poundsToPiasters(form.amount.value);
      if (amount == null) throw exposed("مبلغ الخصم مش مفهوم");
      settlementSlipId = postDiscount(state, {
        traderId: form.dataset.trader,
        date: form.date.value,
        amountPiasters: amount,
        note: "",
      });
      save();
      const left = traderBalance(state, form.dataset.trader);
      setFlash("ok", left === 0 ? "بعد الخصم الحساب خالص." : `اتسجل الخصم. المتبقي ${egp(left)}.`);
      render();
      return;
    }
    if (form.classList.contains("late-expense")) {
      const amount = poundsToPiasters(form.amount.value);
      if (amount == null) throw exposed("مبلغ المصروف مش مفهوم");
      postExpense(state, {
        receiptId: form.dataset.receipt,
        kind: form.kind.value,
        date: form.date.value,
        amountPiasters: amount,
      });
      save();
      setFlash("ok", "المصروف اتضاف.");
      render();
    }
  } catch (error) {
    catchForm(error, form);
  }
});

let ledgerStarted = false;
let listenersReady = false;

async function startLedger() {
  const error = document.querySelector("#login-error");
  try {
    await load();
  } catch (problem) {
    if (problem.auth) {
      showGate();
      return;
    }
    showGate(problem.message === "bad-ledger"
      ? "الدفتر اللي على السيرفر شكله مش مظبوط، وما اتلمسش. كلّم اللي مسؤول عن السيرفر."
      : "مش قادر أوصل للسيرفر. اتأكد من النت وجرّب تاني.");
    return;
  }
  ledgerStarted = true;
  error.hidden = true;
  document.querySelector("#gate").hidden = true;
  document.querySelector("#app").hidden = false;
  const hash = location.hash.replace("#", "");
  if (views[hash] && hash !== "history" && hash !== "land") view = hash;
  render();
  renderSync();
  if (listenersReady) return;
  listenersReady = true;
  window.addEventListener("hashchange", () => {
    const next = location.hash.replace("#", "");
    if (!views[next] || next === "history" || next === "land") return;
    view = next;
    if (view !== "traders") traderId = null;
    if (view !== "history") historyFridgeId = null;
    if (view !== "land") {
      historyLandId = null;
      editLandLoadId = null;
      editReceiptId = null;
    }
    if (view !== "day") editDayExpenseKind = null;
    if (view !== "fridges") clearFridgeId = null;
    editFridgeId = null;
    transferReceiptId = null;
    looseInvoiceId = null;
    receiptInvoiceId = null;
    settlementSlipId = null;
    if (view !== "suppliers") {
      editSupplierId = null;
      editLandId = null;
    }
    render();
  });
  setInterval(checkRemote, 20000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkRemote();
  });
  window.addEventListener("online", () => {
    if (dirty) sync();
  });
  window.addEventListener("beforeunload", (event) => {
    if (dirty || syncing) event.preventDefault();
  });
}

function showGate(message) {
  ledgerStarted = false;
  document.querySelector("#app").hidden = true;
  document.querySelector("#gate").hidden = false;
  const error = document.querySelector("#login-error");
  error.hidden = !message;
  error.textContent = message || "";
}

function showPassword(visible) {
  const button = document.querySelector("#toggle-password");
  document.querySelector("#login-password").type = visible ? "text" : "password";
  button.title = visible ? "خبّي كلمة السر" : "اظهر كلمة السر";
  button.setAttribute("aria-label", button.title);
}

document.querySelector("#toggle-password").addEventListener("click", () => {
  showPassword(document.querySelector("#login-password").type === "password");
});

document.querySelector("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  // ترجع مخفية قبل الإرسال، عشان المتصفح يعرض يحفظها ككلمة سر.
  showPassword(false);
  const form = event.target;
  const button = form.querySelector("button[type='submit']");
  const error = document.querySelector("#login-error");
  const pendingSave = dirty ? savedSnapshot : null;
  button.disabled = true;
  try {
    const response = await api("POST", "/api/login", {
      email: form.email.value.trim().toLowerCase(),
      password: form.password.value,
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      error.hidden = false;
      error.textContent = body.error || "البريد أو كلمة السر مش صح.";
      return;
    }
    form.reset();
    error.hidden = true;
    if (pendingSave) {
      // كان فيه حركة مستنية لما الجلسة خلصت: ابعتها الأول، وبعدين حمّل الدفتر.
      savedSnapshot = pendingSave;
      dirty = true;
      await sync();
    }
    await startLedger();
  } catch {
    error.hidden = false;
    error.textContent = "مش قادر أوصل للسيرفر. اتأكد من النت وجرّب تاني.";
  } finally {
    button.disabled = false;
  }
});

document.querySelector("[data-logout]").addEventListener("click", async () => {
  if ((dirty || syncing) && !confirm("فيه حركة لسه ما اتحفظتش. تخرج برضه؟")) return;
  try {
    await api("POST", "/api/logout", {});
  } catch {
    /* حتى لو النت فاصل، اقفل الشاشة */
  }
  dirty = false;
  showGate();
});

api("GET", "/api/me")
  .then((response) => (response.ok ? startLedger() : showGate()))
  .catch(() => showGate("مش قادر أوصل للسيرفر. اتأكد من النت وجرّب تاني."));
