import {
  EXPENSE_LABELS,
  addFridge,
  addTrader,
  createState,
  demoState,
  expenseDays,
  fridgeCapacity,
  fridgeOnHand,
  integrity,
  onHand,
  planShelves,
  postDiscount,
  postExpense,
  postPayment,
  postReceipt,
  postSale,
  receiptExpenseDays,
  settleTrader,
  shelfCapacityList,
  traderBalance,
  traderStatement,
  updateSettings,
} from "./logic.js";

const STORAGE_KEY = "sanhawi-v1";
const SESSION_KEY = "sanhawi-session";
const ADMIN_EMAIL = "souq@gmail.com";
const ADMIN_PASSWORD = "password";

const PAY_LABELS = {
  cash: "كاش",
  credit: "أجل",
  installment: "أقساط",
};

let state = createState();
let view = "fridges";
let traderId = null;
let settleId = null;
let flash = null;
let resetArmed = false;

const formatNumber = new Intl.NumberFormat("ar-EG", { numberingSystem: "latn" });

function num(value) {
  return formatNumber.format(value);
}

function ratio(current, total) {
  return `<bdi dir="ltr">${num(current)} / ${num(total)}</bdi>`;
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

function cartons(value) {
  return num(value);
}

function formatDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("ar-EG", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(year, month - 1, day));
}

function todayIso() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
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

function fullShelfCount(fridge) {
  const caps = shelfCapacityList(state, fridge);
  let full = 0;
  let partial = 0;
  for (let shelf = 0; shelf < fridge.shelfCount; shelf += 1) {
    const qty = onHand(state, fridge.id, shelf);
    if (qty <= 0) continue;
    if (qty >= caps[shelf]) full += 1;
    else partial += 1;
  }
  return { full, partial, empty: fridge.shelfCount - full - partial };
}

function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function load() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    state = demoState();
    save();
    return;
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.fridges)) throw new Error("bad");
    state = parsed;
  } catch {
    state = demoState();
    save();
  }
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
  const report = integrity(state);
  const stock = report.onShelves;
  line.classList.toggle("warn", !report.ok);
  line.innerHTML = report.ok
    ? `في التلاجات <strong>${num(stock)}</strong> كرتونة، والداخل مطابق.`
    : `في فرق في الكمية. <strong>راجع المطابقة</strong>`;
}

function shelfFields(mode) {
  if (state.fridges.length === 0) return `<p class="help">لسه مفيش تلاجات.</p>`;
  return `<div class="alloc">${state.fridges.map((fridge) => {
    const caps = shelfCapacityList(state, fridge);
    const fields = caps.map((cap, shelf) => {
      const qty = onHand(state, fridge.id, shelf);
      const room = mode === "in" ? cap - qty : qty;
      if (mode === "out" && qty === 0) return "";
      const hint = mode === "in" ? `فاضي ${cartons(room)}` : `موجود ${cartons(qty)}`;
      return `<label>رف ${shelf + 1}
        <input type="number" min="0" max="${room}" step="1" inputmode="numeric" data-fridge="${fridge.id}" data-shelf="${shelf}" ${room === 0 ? "disabled" : ""}>
        <span class="shelf-meta">${hint} من ${cartons(cap)}</span>
      </label>`;
    }).join("");
    const held = fridgeOnHand(state, fridge.id);
    return `<section class="sheet">
      <h3>${esc(fridge.name)}</h3>
      <p class="help">${cartons(held)} كرتونة من ${cartons(fridgeCapacity(state))}</p>
      <div class="shelf-inputs">${fields}</div>
    </section>`;
  }).join("")}</div>`;
}

function readAllocations(form) {
  return [...form.querySelectorAll("[data-fridge]")].map((input) => ({
    fridgeId: input.dataset.fridge,
    shelf: Number(input.dataset.shelf),
    cartons: input.value === "" ? 0 : Number(input.value),
  })).filter((row) => row.cartons !== 0);
}

function renderFridges() {
  const report = integrity(state);
  const fullFridges = state.fridges.filter((fridge) => fridgeOnHand(state, fridge.id) >= fridgeCapacity(state)).length;
  const fullShelves = state.fridges.reduce((sum, fridge) => sum + fullShelfCount(fridge).full, 0);
  const cards = state.fridges.map((fridge) => {
    const caps = shelfCapacityList(state, fridge);
    const held = fridgeOnHand(state, fridge.id);
    const racks = fullShelfCount(fridge);
    const racksHtml = caps.map((cap, shelf) => {
      const qty = onHand(state, fridge.id, shelf);
      const fill = cap === 0 ? 0 : Math.min(100, Math.round((qty / cap) * 100));
      return `<div class="rack" title="رف ${shelf + 1}: ${qty} من ${cap}">
        <span class="bananas" style="--fill:${fill}%"></span>
        <span class="rack-label">رف ${shelf + 1} · ${num(qty)}</span>
      </div>`;
    }).join("");
    return `<article class="fridge">
      <header>
        <h3>${esc(fridge.name)}</h3>
        <p>${ratio(held, fridgeCapacity(state))}</p>
      </header>
      ${racksHtml}
      <footer>
        <span>مليان ${num(racks.full)} · ناقص ${num(racks.partial)} · فاضي ${num(racks.empty)}</span>
      </footer>
    </article>`;
  }).join("");
  return `${renderFlash()}
    <div class="wall-summary">
      <h2>التلاجات</h2>
      <p class="help">${num(state.fridges.length)} تلاجات · ${fullFridges === 0 ? "ولا واحدة وصلت عربيتين" : `${num(fullFridges)} مليانة عربيتين`} · ${num(fullShelves)} رف مليان · ${num(report.onShelves)} كرتونة موز</p>
    </div>
    <p class="lead">كل تلاجة تسَع عربيتين جامبو. الرف الأصفر هو الموز الموجود فعلًا.</p>
    <div class="wall">${cards || `<p>لسه مفيش تلاجات.</p>`}</div>
    <form id="fridge-form" class="settings row">
      <label>اسم التلاجة<input name="name" maxlength="40" placeholder="تلاجة جديدة"></label>
      <button class="btn" type="submit">ضيف تلاجة</button>
    </form>
    <form id="settings-form" class="settings">
      <p class="help">افتراض للتجربة، مش مقياس سوق: العربية الجامبو الكاملة = العدد ده كرتونة. التلاجة القديمة سعتها تتحدث مع الرقم، والرفوف الجديدة بس هي اللي تاخد عدد الرفوف.</p>
      <div class="row">
        <label>كراتين الجامبو<input name="cartonsPerJumbo" type="number" min="1" step="1" value="${state.settings.cartonsPerJumbo}"></label>
        <label>رفوف التلاجة الجديدة<input name="shelvesForNew" type="number" min="1" max="20" step="1" value="${state.settings.shelvesForNew}"></label>
        <button class="btn secondary" type="submit">احفظ السعة</button>
      </div>
    </form>
    <p class="footnote">البيانات دي على المتصفح في الجهاز ده. أسعار وكميات التجربة أرقام شكل، نعدّلها مع بعض.</p>
    ${resetControl()}`;
}

function resetControl() {
  if (!resetArmed) return `<p><button type="button" class="btn ghost" data-reset-ask>ابدأ من غير بيانات التجربة</button></p>`;
  return `<p><button type="button" class="btn ghost" data-reset-confirm>أكّد مسح البيانات</button></p>`;
}

function renderReceive() {
  const full = state.settings.cartonsPerJumbo;
  return `${renderFlash()}
    <h2>استلام عربية</h2>
    <p class="lead">الكراتين المرصوصة على الرفوف لازم تساوي كراتين العربية. من غير كده الاستلام مش بيتسجل.</p>
    <form id="receive-form">
      <div class="grid-3">
        <label>التاريخ<input name="date" type="date" required value="${todayIso()}"></label>
        <label>المورد<input name="supplier" required maxlength="80" placeholder="اسم المزرعة أو المورد"></label>
        <label>السواق<input name="driver" maxlength="80" placeholder="اختياري"></label>
        <label>عدد العربيات الجامبو<input name="jumboCount" type="number" min="1" max="20" step="1" value="1" required></label>
        <label>كراتين العربية<input name="cartons" type="number" min="1" step="1" value="${full}" required></label>
        <label>ملاحظة<input name="note" maxlength="200" placeholder="لو الحمولة مش كاملة"></label>
      </div>
      <p id="receive-meter" class="meter"></p>
      <p><button type="button" class="btn secondary" id="fill-receive">ارص بالترتيب</button></p>
      <h3>رص الموز على الرفوف</h3>
      ${shelfFields("in")}
      <section class="sheet">
        <h3>حساب العربية</h3>
        <p class="help">النولون والرص والإكرامية ممكن يتكتبوا في أيام مختلفة عن يوم دخول العربية. اسيب المبلغ فاضي لو لسه ما اتدفعش.</p>
        <div class="grid-3">
          ${expenseInputs("nolon")}
          ${expenseInputs("stack")}
          ${expenseInputs("tip")}
        </div>
      </section>
      <p><button class="btn" type="submit">سجّل الاستلام</button></p>
    </form>`;
}

function expenseInputs(kind) {
  return `<div>
    <label>${EXPENSE_LABELS[kind]} جنيه<input name="${kind}Amount" inputmode="decimal" placeholder="0"></label>
    <label>يوم ${EXPENSE_LABELS[kind]}<input name="${kind}Date" type="date" value="${todayIso()}"></label>
  </div>`;
}

function renderSell() {
  const options = state.traders.map((trader) => `<option value="${trader.id}">${esc(trader.name)}</option>`).join("");
  return `${renderFlash()}
    <h2>بيع لتاجر</h2>
    <p class="lead">المسحوب من الرفوف لازم يساوي كراتين الفاتورة، ومن غير ما رف يطلع بالسالب.</p>
    <form id="sell-form">
      <div class="grid-3">
        <label>التاريخ<input name="date" type="date" required value="${todayIso()}"></label>
        <label>التاجر<select name="traderId" required><option value="">اختَر</option>${options}</select></label>
        <label>تاجر جديد<input name="newTrader" maxlength="80" placeholder="لو مش في القائمة"></label>
        <label>الدفع<select name="payType">
          <option value="cash">كاش</option>
          <option value="credit">أجل</option>
          <option value="installment">أقساط</option>
        </select></label>
        <label>عدد الأقساط<input name="installmentCount" type="number" min="2" max="36" step="1" value="4"></label>
        <label>كراتين<input name="cartons" type="number" min="1" step="1" required></label>
        <label>سعر الكرتونة جنيه<input name="price" inputmode="decimal" required placeholder="0"></label>
        <label>دفعة مع البيع جنيه<input name="paidNow" inputmode="decimal" placeholder="للأجل والأقساط"></label>
      </div>
      <p class="help">الدفعة مع البيع تنزل على حساب التاجر كله، من الأقدم، مش على الفاتورة دي بس. الكاش يتسجل خالص وما يعملش دين.</p>
      <p id="sell-meter" class="meter"></p>
      <p><button type="button" class="btn secondary" id="fill-sell">اسحب بالترتيب</button></p>
      ${shelfFields("out")}
      <p><button class="btn" type="submit">سجّل البيع</button></p>
    </form>`;
}

function renderTraders() {
  if (traderId) return renderTrader(traderId);
  const rows = state.traders.map((trader) => {
    const balance = traderBalance(state, trader.id);
    const status = balance > 0 ? "لسه عليه" : balance < 0 ? "له رصيد" : "صفّى، مفيش عليه";
    const klass = balance > 0 ? "owe" : "clear";
    const action = balance > 0
      ? `<button type="button" class="btn secondary" data-settle="${trader.id}">صفّي</button>`
      : "—";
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
      <h2>فهرس التجار</h2>
      <p class="help">${num(owing)} تاجر عليهم فلوس من ${num(state.traders.length)}</p>
    </div>
    <label>دور على تاجر<input id="trader-search" placeholder="اسم المحل"></label>
    <table class="ledger">
      <thead><tr><th>التاجر</th><th>الحالة</th><th>المتبقي</th><th>التليفون</th><th>التصفية</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="5">لسه مفيش تجار.</td></tr>`}</tbody>
    </table>
    <p id="search-empty" class="help" hidden>مفيش تاجر بالاسم ده.</p>
    ${renderSettlePanel()}
    <form id="trader-form" class="settings row">
      <label>اسم التاجر<input name="name" required maxlength="80"></label>
      <label>التليفون<input name="phone" maxlength="30"></label>
      <button class="btn" type="submit">سجّل تاجر</button>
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

function renderTrader(id) {
  const trader = state.traders.find((item) => item.id === id);
  if (!trader) return `<p>التاجر مش موجود.</p>`;
  const balance = traderBalance(state, trader.id);
  const lines = traderStatement(state, trader.id).map((line) => `<tr>
    <td>${esc(formatDate(line.date))}</td>
    <td>${esc(line.label)}</td>
    <td>${line.debit ? egp(line.debit) : "—"}</td>
    <td>${line.credit ? egp(line.credit) : "—"}</td>
    <td>${egp(line.running)}</td>
  </tr>`).join("");
  const sales = state.sales.filter((sale) => sale.traderId === trader.id && sale.payType === "installment");
  const installmentNote = sales.map((sale) => {
    const share = Math.floor(sale.totalPiasters / sale.installmentCount);
    return `${PAY_LABELS.installment}: ${sale.installmentCount} أقساط، أصل القسط ${egp(share)} قبل الدفاعات والخصم.`;
  }).join(" ");
  const headline = balance > 0 ? "متبقي عليه" : balance < 0 ? "له رصيد" : "خالص، مفيش متبقي";
  return `${renderFlash()}
    <p><button type="button" class="btn secondary" data-nav="traders">رجوع للفهرس</button></p>
    <div class="balance-hero">
      <div>
        <h2>${esc(trader.name)}</h2>
        <p class="help">${headline}</p>
      </div>
      <strong class="${balance > 0 ? "owe" : "clear"}">${balance === 0 ? "خالص" : egp(balance)}</strong>
    </div>
    <p class="help">${esc(installmentNote)}</p>
    <table class="ledger statement">
      <thead><tr><th>اليوم</th><th>البيان</th><th>عليه</th><th>له</th><th>الرصيد</th></tr></thead>
      <tbody>${lines || `<tr><td colspan="5">لسه مفيش حركة.</td></tr>`}</tbody>
    </table>
    <form id="payment-form" class="sheet" data-trader="${trader.id}">
      <h3>دفعة</h3>
      <div class="row">
        <label>التاريخ<input name="date" type="date" required value="${todayIso()}"></label>
        <label>المبلغ جنيه<input name="amount" inputmode="decimal" required></label>
        <label>ملاحظة<input name="note" maxlength="120"></label>
        <button class="btn" type="submit" ${balance <= 0 ? "disabled" : ""}>سجّل الدفعة</button>
      </div>
    </form>
    <form id="discount-form" class="sheet" data-trader="${trader.id}">
      <h3>خصم</h3>
      <div class="row">
        <label>التاريخ<input name="date" type="date" required value="${todayIso()}"></label>
        <label>المبلغ جنيه<input name="amount" id="discount-amount" inputmode="decimal" required></label>
        <button type="button" class="btn secondary" data-discount="50">٥٠ جنيه</button>
        <button type="button" class="btn secondary" data-discount="100">١٠٠ جنيه</button>
        <label>ملاحظة<input name="note" maxlength="120" placeholder="سبب الخصم"></label>
        <button class="btn" type="submit" ${balance <= 0 ? "disabled" : ""}>سجّل الخصم</button>
      </div>
    </form>`;
}

function renderExpenses() {
  const days = expenseDays(state);
  const dayCards = days.map((day) => `<article class="day-chit">
    <h3>${esc(formatDate(day.date))}</h3>
    <ul>
      <li><span>النولون</span><span>${day.nolon ? egp(day.nolon) : "—"}</span></li>
      <li><span>الرص</span><span>${day.stack ? egp(day.stack) : "—"}</span></li>
      <li><span>إكرامية السواق</span><span>${day.tip ? egp(day.tip) : "—"}</span></li>
      <li><span>جملة اليوم</span><strong>${egp(day.total)}</strong></li>
    </ul>
  </article>`).join("");
  const trucks = state.receipts.map((receipt, index) => {
    const dates = receiptExpenseDays(state, receipt.id);
    const lines = state.expenses.filter((expense) => expense.receiptId === receipt.id).map((expense) =>
      `<li><span>${EXPENSE_LABELS[expense.kind]} · ${esc(formatDate(expense.date))}</span><span>${egp(expense.amountPiasters)}</span></li>`,
    ).join("");
    return `<article class="truck-block">
      <h3>عربية ${index + 1} · ${esc(formatDate(receipt.date))} · ${esc(receipt.supplier)}</h3>
      <p class="help">${num(receipt.jumboCount)} جامبو · ${num(receipt.cartons)} كرتونة · المصروف طلع في ${num(dates.length)} ${dates.length === 1 ? "يوم" : "أيام"}</p>
      <ul class="plain-list">${lines || "<li>لسه مفيش مصروف متسجل على العربية دي</li>"}</ul>
      <form class="late-expense row" data-receipt="${receipt.id}">
        <label>نوع<select name="kind">
          <option value="nolon">النولون</option>
          <option value="stack">الرص</option>
          <option value="tip">إكرامية السواق</option>
        </select></label>
        <label>اليوم<input name="date" type="date" required value="${todayIso()}"></label>
        <label>المبلغ جنيه<input name="amount" inputmode="decimal" required></label>
        <button class="btn secondary" type="submit">أضف على العربية</button>
      </form>
    </article>`;
  }).join("");
  const distinct = days.length;
  return `${renderFlash()}
    <h2>النولون والرص والإكرامية</h2>
    <p class="lead">المصاريف دي طلعت في ${num(distinct)} ${distinct === 1 ? "يوم" : "أيام"}. كل عربية تحت، متقسمة على الأيام اللي اتدفعت فيها.</p>
    <div class="days">${dayCards || `<p>لسه مفيش مصاريف.</p>`}</div>
    ${trucks}`;
}

function renderMatch() {
  const report = integrity(state);
  const rows = state.fridges.map((fridge) => {
    let inbound = 0;
    let outbound = 0;
    for (const movement of state.movements) {
      if (movement.fridgeId !== fridge.id) continue;
      if (movement.dir === "in") inbound += movement.cartons;
      else outbound += movement.cartons;
    }
    return `<tr>
      <td>${esc(fridge.name)}</td>
      <td>${cartons(inbound)}</td>
      <td>${cartons(outbound)}</td>
      <td>${cartons(inbound - outbound)}</td>
    </tr>`;
  }).join("");
  return `${renderFlash()}
    <h2>مطابقة الكمية</h2>
    <p class="lead">دي مطابقة كراتين، مش فلوس. النولون وحسابات التجار ليهم صفحات لوحدهم.</p>
    <div class="check">
      <div><span>داخل من العربيات</span><strong>${cartons(report.inbound)}</strong></div>
      <div><span>خارج للتجار</span><strong>${cartons(report.outbound)}</strong></div>
      <div><span>موجود على الرفوف</span><strong>${cartons(report.onShelves)}</strong></div>
    </div>
    <p class="match ${report.ok ? "clear" : "owe"}">${report.ok ? "الداخل = الخارج + الموجود" : "في فرق"}</p>
    ${report.problems.length ? `<ul class="problems">${report.problems.map((problem) => `<li>${esc(problem)}</li>`).join("")}</ul>` : ""}
    <table class="ledger">
      <thead><tr><th>التلاجة</th><th>دخل</th><th>خرج</th><th>متبقي</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    ${resetControl()}`;
}

const views = {
  fridges: renderFridges,
  receive: renderReceive,
  sell: renderSell,
  traders: renderTraders,
  expenses: renderExpenses,
  match: renderMatch,
};

function describeSettle(draft) {
  if (draft.discount == null || (!draft.payAll && draft.typed == null)) {
    return { ok: false, text: "اكتب المبلغ بالجنيه." };
  }
  const discount = draft.withDiscount ? draft.discount : 0;
  if (draft.withDiscount && discount === 0) {
    return { ok: false, text: "اكتب مبلغ الخصم، أو سيبه من غير خصم." };
  }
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

function render() {
  const screen = document.querySelector("#screen");
  screen.innerHTML = views[view]();
  document.querySelectorAll("[data-nav]").forEach((button) => {
    if (button.closest("nav")) button.setAttribute("aria-current", button.dataset.nav === view ? "page" : "false");
  });
  renderStatus();
  if (view === "receive") updateReceiveMeter();
  if (view === "sell") updateSellMeter();
  if (view === "traders") updateSettlePreview();
}

function parseCount(raw, label) {
  if (raw === "" || raw == null) throw exposed(`${label} ناقص`);
  const number = Number(raw);
  if (!Number.isInteger(number)) throw exposed(`${label} لازم يكون رقم صحيح`);
  return number;
}

function exposed(message) {
  const error = new Error(message);
  error.expose = true;
  return error;
}

function catchForm(error) {
  const message = error.expose ? error.message : "حصل خطأ واتسجلتش الحركة";
  const screen = document.querySelector("#screen");
  screen.querySelector(".flash")?.remove();
  const note = document.createElement("div");
  note.className = "flash error";
  note.setAttribute("role", "status");
  note.textContent = message;
  screen.prepend(note);
}

function updateReceiveMeter() {
  const form = document.querySelector("#receive-form");
  const meter = document.querySelector("#receive-meter");
  if (!form || !meter) return;
  const wanted = Number(form.cartons.value);
  const packed = readAllocations(form).reduce((sum, row) => sum + (Number.isInteger(row.cartons) ? row.cartons : 0), 0);
  const jumbo = Number(form.jumboCount.value);
  const expected = jumbo * state.settings.cartonsPerJumbo;
  const left = wanted - packed;
  const loadNote = Number.isInteger(jumbo) && wanted !== expected
    ? ` الحمولة المفترضة للعربيات دي ${cartons(expected)} كرتونة.`
    : "";
  meter.className = `meter ${left === 0 && wanted > 0 ? "good" : "bad"}`;
  meter.textContent = Number.isInteger(wanted)
    ? `مرصوص ${cartons(packed)} من ${cartons(wanted)}. ${left === 0 ? "الكمية متطابقة." : `الباقي ${cartons(left)}.`}${loadNote}`
    : "اكتب كراتين العربية";
}

function updateSellMeter() {
  const form = document.querySelector("#sell-form");
  const meter = document.querySelector("#sell-meter");
  if (!form || !meter) return;
  const wanted = Number(form.cartons.value);
  const pulled = readAllocations(form).reduce((sum, row) => sum + (Number.isInteger(row.cartons) ? row.cartons : 0), 0);
  const price = poundsToPiasters(form.price.value);
  const left = wanted - pulled;
  const money = Number.isInteger(wanted) && price ? ` الجملة ${egp(wanted * price)}.` : "";
  meter.className = `meter ${left === 0 && wanted > 0 ? "good" : "bad"}`;
  meter.textContent = Number.isInteger(wanted)
    ? `مسحوب ${cartons(pulled)} من ${cartons(wanted)}. ${left === 0 ? "الكمية متطابقة." : `الباقي ${cartons(left)}.`}${money}`
    : "اكتب كراتين البيع";
}

function applyPlan(form, plan) {
  for (const input of form.querySelectorAll("[data-fridge]")) input.value = "";
  for (const row of plan) {
    const input = form.querySelector(`[data-fridge="${row.fridgeId}"][data-shelf="${row.shelf}"]`);
    if (input) input.value = String(row.cartons);
  }
}

function expenseFromForm(form) {
  return ["nolon", "stack", "tip"].map((kind) => {
    const amount = poundsToPiasters(form[`${kind}Amount`].value);
    return {
      kind,
      amount,
      date: form[`${kind}Date`].value,
    };
  });
}

function onReceiveSubmit(form) {
  const expenses = expenseFromForm(form);
  if (expenses.some((expense) => expense.amount == null)) throw exposed("مبلغ المصروف مش مفهوم");
  postReceipt(state, {
    date: form.date.value,
    supplier: form.supplier.value,
    driver: form.driver.value,
    jumboCount: parseCount(form.jumboCount.value, "عدد العربيات"),
    cartons: parseCount(form.cartons.value, "كراتين العربية"),
    note: form.note.value,
    allocations: readAllocations(form),
    expenses: expenses.filter((expense) => expense.amount > 0).map((expense) => ({
      kind: expense.kind,
      date: expense.date,
      amountPiasters: expense.amount,
    })),
  });
  save();
  setFlash("ok", "الاستلام اتسجل، والمرصوص ساوي الداخل.");
  view = "fridges";
}

function onSellSubmit(form) {
  const price = poundsToPiasters(form.price.value);
  const paid = poundsToPiasters(form.paidNow.value);
  if (price == null || paid == null) throw exposed("المبلغ مش مفهوم. اكتب جنيه وصحّح قرشين بالكتير");
  let trader = form.traderId.value;
  let created = null;
  if (form.newTrader.value.trim()) {
    created = addTrader(state, { name: form.newTrader.value, phone: "" });
    trader = created.id;
  }
  try {
    postSale(state, {
      date: form.date.value,
      traderId: trader,
      cartons: parseCount(form.cartons.value, "كراتين البيع"),
      pricePerCartonPiasters: price,
      payType: form.payType.value,
      installmentCount: form.payType.value === "installment" ? parseCount(form.installmentCount.value, "عدد الأقساط") : null,
      paidNowPiasters: form.payType.value === "cash" ? 0 : paid,
      allocations: readAllocations(form),
    });
  } catch (error) {
    if (created) state.traders = state.traders.filter((item) => item.id !== created.id);
    throw error;
  }
  save();
  setFlash("ok", "البيع اتسجل، والمسحوب ساوي فاتورة الخروج.");
  view = "match";
}

document.addEventListener("click", (event) => {
  const nav = event.target.closest("[data-nav]");
  if (nav && event.target.closest("nav, #screen")) {
    view = nav.dataset.nav;
    if (view === "traders") traderId = null;
    else settleId = null;
    resetArmed = false;
    history.replaceState(null, "", `#${view}`);
    render();
    return;
  }
  const opener = event.target.closest("[data-open-trader]");
  if (opener) {
    traderId = opener.dataset.openTrader;
    settleId = null;
    render();
    return;
  }
  const settleButton = event.target.closest("[data-settle]");
  if (settleButton) {
    settleId = settleButton.dataset.settle;
    traderId = null;
    render();
    document.querySelector("#settle-form")?.scrollIntoView({ block: "nearest" });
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
  if (event.target.closest("[data-reset-ask]")) {
    resetArmed = true;
    render();
    return;
  }
  if (event.target.closest("[data-reset-confirm]")) {
    localStorage.removeItem(STORAGE_KEY);
    state = createState();
    addFridge(state, "تلاجة ١");
    save();
    traderId = null;
    resetArmed = false;
    view = "fridges";
    setFlash("ok", "الدفتر فاضي، وفيه تلاجة واحدة.");
    render();
    return;
  }
  const discount = event.target.closest("[data-discount]");
  if (discount) {
    const input = document.querySelector("#discount-amount");
    if (input) input.value = discount.dataset.discount;
    return;
  }
  if (event.target.closest("#fill-receive")) {
    const form = document.querySelector("#receive-form");
    const wanted = Number(form.cartons.value);
    if (!Number.isInteger(wanted) || wanted < 1) return;
    const { plan, left } = planShelves(state, wanted, "in");
    applyPlan(form, plan);
    updateReceiveMeter();
    if (left > 0) {
      document.querySelector("#receive-meter").textContent += " مفيش مكان للكمية الباقية.";
    }
    return;
  }
  if (event.target.closest("#fill-sell")) {
    const form = document.querySelector("#sell-form");
    const wanted = Number(form.cartons.value);
    if (!Number.isInteger(wanted) || wanted < 1) return;
    const { plan, left } = planShelves(state, wanted, "out");
    applyPlan(form, plan);
    updateSellMeter();
    if (left > 0) {
      document.querySelector("#sell-meter").textContent += " الموجود في التلاجات أقل من كده.";
    }
  }
});

document.addEventListener("input", (event) => {
  if (event.target.closest("#receive-form")) updateReceiveMeter();
  if (event.target.closest("#sell-form")) updateSellMeter();
  if (event.target.closest("#settle-form")) updateSettlePreview();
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

document.addEventListener("submit", (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  try {
    if (form.id === "fridge-form") {
      addFridge(state, form.name.value);
      save();
      setFlash("ok", "التلاجة اتضافت.");
      render();
      return;
    }
    if (form.id === "settings-form") {
      updateSettings(state, {
        cartonsPerJumbo: parseCount(form.cartonsPerJumbo.value, "كراتين الجامبو"),
        shelvesForNew: parseCount(form.shelvesForNew.value, "عدد الرفوف"),
      });
      save();
      setFlash("ok", "السعة اتحدثت.");
      render();
      return;
    }
    if (form.id === "receive-form") {
      onReceiveSubmit(form);
      render();
      return;
    }
    if (form.id === "sell-form") {
      onSellSubmit(form);
      render();
      return;
    }
    if (form.id === "trader-form") {
      addTrader(state, { name: form.name.value, phone: form.phone.value });
      save();
      setFlash("ok", "التاجر اتسجل.");
      render();
      return;
    }
    if (form.id === "settle-form") {
      const draft = settleDraft(form);
      const preview = describeSettle(draft);
      if (!preview.ok) throw exposed(preview.text);
      const result = settleTrader(state, {
        traderId: form.dataset.trader,
        date: form.date ? form.date.value : todayIso(),
        payAll: draft.payAll,
        paymentPiasters: draft.payAll ? 0 : draft.typed,
        discountPiasters: draft.withDiscount ? draft.discount : 0,
      });
      save();
      const trader = state.traders.find((item) => item.id === form.dataset.trader);
      settleId = null;
      setFlash("ok", settleOutcome(trader.name, result));
      render();
      return;
    }
    if (form.id === "payment-form") {
      const amount = poundsToPiasters(form.amount.value);
      if (amount == null) throw exposed("مبلغ الدفعة مش مفهوم");
      postPayment(state, {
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
      postDiscount(state, {
        traderId: form.dataset.trader,
        date: form.date.value,
        amountPiasters: amount,
        note: form.note.value,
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
      setFlash("ok", "المصروف اتضاف على يوم لوحده.");
      render();
    }
  } catch (error) {
    catchForm(error);
  }
});

let ledgerStarted = false;

function startLedger() {
  document.querySelector("#gate").hidden = true;
  document.querySelector("#app").hidden = false;
  if (ledgerStarted) {
    render();
    return;
  }
  ledgerStarted = true;
  load();
  const hash = location.hash.replace("#", "");
  if (views[hash]) view = hash;
  render();
  window.addEventListener("hashchange", () => {
    const next = location.hash.replace("#", "");
    if (!views[next]) return;
    view = next;
    if (view !== "traders") traderId = null;
    render();
  });
}

function showGate() {
  document.querySelector("#app").hidden = true;
  document.querySelector("#gate").hidden = false;
}

document.querySelector("#login-form button[type='submit']").addEventListener("click", () => {
  const form = document.querySelector("#login-form");
  if (!form.email.value.trim()) form.email.value = ADMIN_EMAIL;
  if (!form.password.value) form.password.value = ADMIN_PASSWORD;
});

document.querySelector("#login-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target;
  if (!form.email.value.trim()) form.email.value = ADMIN_EMAIL;
  if (!form.password.value) form.password.value = ADMIN_PASSWORD;
  const email = form.email.value.trim().toLowerCase();
  const password = form.password.value;
  const error = document.querySelector("#login-error");
  if (email === ADMIN_EMAIL && password === ADMIN_PASSWORD) {
    sessionStorage.setItem(SESSION_KEY, "1");
    error.hidden = true;
    form.reset();
    startLedger();
    return;
  }
  error.hidden = false;
  error.textContent = "البريد أو كلمة السر مش صح.";
});

document.querySelector("[data-logout]").addEventListener("click", () => {
  sessionStorage.removeItem(SESSION_KEY);
  showGate();
});

if (sessionStorage.getItem(SESSION_KEY) === "1") startLedger();
