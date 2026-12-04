/**
 * السنهاوي — دفتر موز بالجملة.
 *
 * الدبل وحدة الحمولة عند صاحب الدفتر، مش ميزان ثابت. التلاجة تسَع 2 دبل
 * على الأكثر، والدبل الواحد يتوزن كل مرة بالكيلو.
 * الوزن الصحيح بالكيلو. الفلوس بالقرش (1 جنيه = 100 قرش) من غير float.
 * القايم عصا الموز: بيخرج من التلاجة مع الصافي، وبيتخصم من المخزون،
 * ومش بيتحط على التاجر. الفرق ده يظهر في الفاتورة.
 * بيانات التجار على الجهاز فقط، ومن غير أرقام كروت. ده مش إقرار ضريبي.
 */

export const EXPENSE_KINDS = ["nolon", "stack", "tip"];

export const EXPENSE_LABELS = {
  nolon: "النولون",
  stack: "الرص",
  tip: "إكرامية السواق",
};

const PAY_TYPES = ["cash", "credit", "installment"];

export const FRIDGE_DOUBLE_TENTHS = 20;
const THOUSANDTHS_PER_TENTH = 100;

export function createState() {
  return {
    version: 2,
    nextFridgeNo: 1,
    fridges: [],
    receipts: [],
    movements: [],
    expenses: [],
    traders: [],
    sales: [],
    payments: [],
    discounts: [],
  };
}

export function uid() {
  return crypto.randomUUID();
}

function fail(message) {
  const error = new Error(message);
  error.expose = true;
  throw error;
}

export function isIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function integer(value, label) {
  if (!Number.isInteger(value)) fail(`${label} لازم يكون رقم صحيح`);
  return value;
}

export function formatDoublesTenths(tenths) {
  const whole = Math.floor(Math.abs(tenths) / 10);
  const frac = Math.abs(tenths) % 10;
  const body = frac ? `${whole}.${frac}` : String(whole);
  return tenths < 0 ? `-${body}` : body;
}

export function formatThousandths(thousandths) {
  return formatDoublesTenths(Math.round(thousandths / THOUSANDTHS_PER_TENTH));
}

export function addFridge(state, name) {
  const trimmed = (name ?? "").trim();
  const fridge = {
    id: uid(),
    name: trimmed || `تلاجة ${state.nextFridgeNo}`,
  };
  state.nextFridgeNo += 1;
  state.fridges.push(fridge);
  return fridge;
}

export function addTrader(state, input) {
  const name = (input.name ?? "").trim();
  if (!name) fail("اكتب اسم التاجر");
  if (name.length > 80) fail("اسم التاجر طويل");
  const phone = (input.phone ?? "").trim();
  if (phone.length > 30) fail("رقم التليفون طويل");
  const trader = { id: uid(), name, phone };
  state.traders.push(trader);
  return trader;
}

export function lotRemainingKg(state, receiptId, exceptSaleId = null) {
  const receipt = state.receipts.find((item) => item.id === receiptId);
  if (!receipt) return 0;
  let out = 0;
  for (const movement of state.movements) {
    if (movement.dir !== "out" || movement.receiptId !== receiptId) continue;
    if (exceptSaleId && movement.saleId === exceptSaleId) continue;
    out += movement.kg;
  }
  return receipt.kg - out;
}

export function lotOccupiedThousandths(receipt, remainingKg) {
  if (!receipt.kg || remainingKg <= 0 || !receipt.doublesTenths) return 0;
  return Math.round((receipt.doublesTenths * THOUSANDTHS_PER_TENTH * remainingKg) / receipt.kg);
}

export function fridgeLoadThousandths(state, fridgeId, exceptSaleId = null) {
  let total = 0;
  for (const receipt of state.receipts) {
    if (receipt.fridgeId !== fridgeId) continue;
    total += lotOccupiedThousandths(receipt, lotRemainingKg(state, receipt.id, exceptSaleId));
  }
  return total;
}

export function fridgeRemainingKg(state, fridgeId) {
  let total = 0;
  for (const receipt of state.receipts) {
    if (receipt.fridgeId === fridgeId) total += lotRemainingKg(state, receipt.id);
  }
  return total;
}

export function fridgeLots(state, fridgeId) {
  return state.receipts
    .filter((receipt) => receipt.fridgeId === fridgeId)
    .map((receipt) => {
      const remainingKg = lotRemainingKg(state, receipt.id);
      return {
        ...receipt,
        remainingKg,
        remainingThousandths: lotOccupiedThousandths(receipt, remainingKg),
      };
    })
    .filter((receipt) => receipt.remainingKg > 0);
}

function assertExpense(expense) {
  if (!EXPENSE_KINDS.includes(expense.kind)) fail("نوع المصروف غير معروف");
  const amount = integer(expense.amountPiasters, "مبلغ المصروف");
  if (amount < 0) fail("مبلغ المصروف لا يكون بالسالب");
  if (amount === 0) return null;
  if (!isIsoDate(expense.date)) fail("تاريخ المصروف غير صالح");
  return { kind: expense.kind, date: expense.date, amountPiasters: amount };
}

export function postReceipt(state, input) {
  if (!isIsoDate(input.date)) fail("تاريخ الاستلام غير صالح");
  const land = (input.land ?? "").trim();
  if (!land) fail("اكتب الأرض أو الموزع");
  if (land.length > 80) fail("اسم الأرض طويل");
  const driver = (input.driver ?? "").trim();
  if (driver.length > 80) fail("اسم السواق طويل");
  const fridge = state.fridges.find((item) => item.id === input.fridgeId);
  if (!fridge) fail("اختَر التلاجة");
  const doublesTenths = integer(input.doublesTenths, "عدد الدبل");
  if (doublesTenths < 1 || doublesTenths > FRIDGE_DOUBLE_TENTHS) fail("الدبل من 0.1 إلى 2");
  const kg = integer(input.kg, "الوزن");
  if (kg < 1) fail("اكتب وزن الدبل");
  const pricePerKgPiasters = integer(input.pricePerKgPiasters, "سعر الاستلام");
  if (pricePerKgPiasters < 1) fail("سعر الكيلو لازم يكون أكتر من صفر");
  const note = (input.note ?? "").trim();
  if (note.length > 200) fail("الملاحظة طويلة");
  const used = fridgeLoadThousandths(state, fridge.id);
  const incoming = doublesTenths * THOUSANDTHS_PER_TENTH;
  if (used + incoming > FRIDGE_DOUBLE_TENTHS * THOUSANDTHS_PER_TENTH) {
    fail(`${fridge.name} مش هتسَع الدبل ده. أقصى حاجة 2 دبل`);
  }
  const expenses = (input.expenses ?? []).map(assertExpense).filter(Boolean);
  const receiptId = uid();
  const receipt = {
    id: receiptId,
    date: input.date,
    land,
    driver,
    fridgeId: fridge.id,
    doublesTenths,
    kg,
    pricePerKgPiasters,
    note,
  };
  state.receipts.push(receipt);
  state.movements.push({
    id: uid(),
    dir: "in",
    date: input.date,
    fridgeId: fridge.id,
    receiptId,
    kg,
    doublesTenths,
  });
  for (const expense of expenses) {
    state.expenses.push({ id: uid(), receiptId, ...expense });
  }
  return receiptId;
}

export function postExpense(state, input) {
  const receipt = state.receipts.find((item) => item.id === input.receiptId);
  if (!receipt) fail("الاستلام مش موجود");
  const expense = assertExpense(input);
  if (!expense) fail("اكتب المبلغ");
  state.expenses.push({ id: uid(), receiptId: receipt.id, ...expense });
}

function cleanLines(state, rows, exceptSaleId) {
  if (!Array.isArray(rows) || rows.length === 0) fail("حدد التلاجة والأرض");
  const seen = new Set();
  const clean = [];
  for (const row of rows) {
    const netKg = integer(row.netKg, "الصافي");
    const qayemKg = integer(row.qayemKg ?? 0, "القايم");
    if (netKg === 0 && qayemKg === 0) continue;
    if (netKg < 0 || qayemKg < 0) fail("الوزن لا يكون بالسالب");
    if (netKg < 1) fail("الصافي لازم يكون كيلو على الأقل");
    const receipt = state.receipts.find((item) => item.id === row.receiptId);
    if (!receipt) fail("الدبل مش موجود");
    if (seen.has(receipt.id)) fail("نفس الأرض متكررة في البيعة");
    seen.add(receipt.id);
    const available = lotRemainingKg(state, receipt.id, exceptSaleId);
    if (netKg + qayemKg > available) {
      fail(`اللي في ${receipt.land} أقل من الصافي والقايم`);
    }
    clean.push({ receiptId: receipt.id, netKg, qayemKg });
  }
  if (clean.length === 0) fail("اكتب وزن الصافي");
  return clean;
}

function pushSaleMovements(state, sale) {
  for (const line of sale.lines) {
    const receipt = state.receipts.find((item) => item.id === line.receiptId);
    state.movements.push({
      id: uid(),
      dir: "out",
      date: sale.date,
      fridgeId: receipt.fridgeId,
      receiptId: receipt.id,
      saleId: sale.id,
      kg: line.netKg + line.qayemKg,
      netKg: line.netKg,
      qayemKg: line.qayemKg,
    });
  }
}

function readSaleMoney(input, netKg) {
  const price = integer(input.pricePerKgPiasters, "سعر البيع");
  if (price < 1) fail("سعر البيع لازم يكون أكتر من صفر");
  const computed = netKg * price;
  const total = input.totalPiasters == null ? computed : integer(input.totalPiasters, "فلوس التحصيلة");
  if (total < 0) fail("فلوس التحصيلة لا تكون بالسالب");
  return { price, total };
}

function readPayType(input) {
  if (!PAY_TYPES.includes(input.payType)) fail("طريقة الدفع غير معروفة");
  let installmentCount = null;
  if (input.payType === "installment") {
    installmentCount = integer(input.installmentCount, "عدد الأقساط");
    if (installmentCount < 2 || installmentCount > 36) fail("عدد الأقساط من 2 إلى 36");
  }
  return { payType: input.payType, installmentCount };
}

export function traderBalance(state, traderId) {
  let balance = 0;
  for (const sale of state.sales) {
    if (sale.traderId === traderId && sale.payType !== "cash") balance += sale.totalPiasters;
  }
  for (const payment of state.payments) {
    if (payment.traderId === traderId) balance -= payment.amountPiasters;
  }
  for (const discount of state.discounts) {
    if (discount.traderId === traderId) balance -= discount.amountPiasters;
  }
  return balance;
}

export function postSale(state, input) {
  if (!isIsoDate(input.date)) fail("تاريخ البيع غير صالح");
  const trader = state.traders.find((item) => item.id === input.traderId);
  if (!trader) fail("اختَر التاجر");
  const lines = cleanLines(state, input.lines, null);
  const netKg = lines.reduce((sum, line) => sum + line.netKg, 0);
  const money = readSaleMoney(input, netKg);
  const pay = readPayType(input);
  const paidNow = integer(input.paidNowPiasters ?? 0, "المدفوع الآن");
  if (paidNow < 0) fail("المدفوع لا يكون بالسالب");
  if (pay.payType === "cash") {
    if (paidNow !== 0) fail("بيع الكاش يتسجل مدفوع بالكامل من غير دفعة منفصلة");
  } else if (paidNow > traderBalance(state, trader.id) + money.total) {
    fail("المدفوع أكبر من اللي هيبقى على التاجر");
  }
  const sale = {
    id: uid(),
    date: input.date,
    traderId: trader.id,
    payType: pay.payType,
    installmentCount: pay.installmentCount,
    pricePerKgPiasters: money.price,
    totalPiasters: money.total,
    lines,
  };
  state.sales.push(sale);
  pushSaleMovements(state, sale);
  if (paidNow > 0) {
    state.payments.push({
      id: uid(),
      date: input.date,
      traderId: trader.id,
      amountPiasters: paidNow,
      note: "دفعة مع البيع",
    });
  }
  return sale.id;
}

export function updateSale(state, saleId, input) {
  const sale = state.sales.find((item) => item.id === saleId);
  if (!sale) fail("التحصيلة مش موجودة");
  if (!isIsoDate(input.date)) fail("تاريخ البيع غير صالح");
  const lines = cleanLines(state, input.lines, sale.id);
  const netKg = lines.reduce((sum, line) => sum + line.netKg, 0);
  const money = readSaleMoney(input, netKg);
  const pay = readPayType(input);
  sale.date = input.date;
  sale.payType = pay.payType;
  sale.installmentCount = pay.installmentCount;
  sale.pricePerKgPiasters = money.price;
  sale.totalPiasters = money.total;
  sale.lines = lines;
  state.movements = state.movements.filter((movement) => movement.saleId !== sale.id);
  pushSaleMovements(state, sale);
  return sale.id;
}

export function postPayment(state, input) {
  const trader = state.traders.find((item) => item.id === input.traderId);
  if (!trader) fail("التاجر مش موجود");
  if (!isIsoDate(input.date)) fail("تاريخ الدفعة غير صالح");
  const amount = integer(input.amountPiasters, "مبلغ الدفعة");
  if (amount < 1) fail("اكتب مبلغ الدفعة");
  const balance = traderBalance(state, trader.id);
  if (amount > balance) fail("الدفعة أكبر من المتبقي على التاجر");
  const note = (input.note ?? "").trim();
  if (note.length > 120) fail("الملاحظة طويلة");
  state.payments.push({
    id: uid(),
    date: input.date,
    traderId: trader.id,
    amountPiasters: amount,
    note,
  });
}

export function postDiscount(state, input) {
  const trader = state.traders.find((item) => item.id === input.traderId);
  if (!trader) fail("التاجر مش موجود");
  if (!isIsoDate(input.date)) fail("تاريخ الخصم غير صالح");
  const amount = integer(input.amountPiasters, "مبلغ الخصم");
  if (amount < 1) fail("اكتب مبلغ الخصم");
  const balance = traderBalance(state, trader.id);
  if (amount > balance) fail("الخصم أكبر من المتبقي على التاجر");
  const note = (input.note ?? "").trim();
  if (note.length > 120) fail("الملاحظة طويلة");
  state.discounts.push({
    id: uid(),
    date: input.date,
    traderId: trader.id,
    amountPiasters: amount,
    note,
  });
}

export function settleTrader(state, input) {
  const trader = state.traders.find((item) => item.id === input.traderId);
  if (!trader) fail("التاجر مش موجود");
  if (!isIsoDate(input.date)) fail("تاريخ التصفية غير صالح");
  const balance = traderBalance(state, trader.id);
  if (balance <= 0) fail("التاجر مش عليه فلوس");
  const discount = integer(input.discountPiasters ?? 0, "مبلغ الخصم");
  if (discount < 0) fail("الخصم لا يكون بالسالب");
  if (discount > balance) fail("الخصم أكبر من المتبقي على التاجر");
  const payment = input.payAll
    ? balance - discount
    : integer(input.paymentPiasters ?? 0, "مبلغ الدفعة");
  if (!input.payAll && payment < 0) fail("الدفعة لا تكون بالسالب");
  if (payment + discount > balance) fail("الدفعة والخصم أكبر من المتبقي على التاجر");
  if (payment === 0 && discount === 0) fail("اكتب الدفعة أو الخصم");
  const note = (input.note ?? "").trim();
  if (note.length > 120) fail("الملاحظة طويلة");
  if (discount > 0) {
    state.discounts.push({
      id: uid(),
      date: input.date,
      traderId: trader.id,
      amountPiasters: discount,
      note: note || "خصم في التصفية",
    });
  }
  if (payment > 0) {
    state.payments.push({
      id: uid(),
      date: input.date,
      traderId: trader.id,
      amountPiasters: payment,
      note: note || (payment + discount === balance ? "تصفية الحساب" : "دفعة من التصفية"),
    });
  }
  const remaining = balance - payment - discount;
  return { payment, discount, remaining, cleared: remaining === 0 };
}

export function weightBooks(state) {
  let inbound = 0;
  let net = 0;
  let qayem = 0;
  let outbound = 0;
  for (const movement of state.movements) {
    if (movement.dir === "in") inbound += movement.kg;
    else {
      outbound += movement.kg;
      net += movement.netKg;
      qayem += movement.qayemKg;
    }
  }
  const onHand = state.fridges.reduce((sum, fridge) => sum + fridgeRemainingKg(state, fridge.id), 0);
  const problems = [];
  if (inbound !== state.receipts.reduce((sum, receipt) => sum + receipt.kg, 0)) {
    problems.push("أذون الاستلام لا تساوي وزن الدخول");
  }
  if (net + qayem !== outbound) problems.push("الصافي والقايم لا يساويان الوزن الخارج");
  if (inbound !== outbound + onHand) problems.push("الداخل لا يساوي الخارج زائد الموجود");
  for (const receipt of state.receipts) {
    if (lotRemainingKg(state, receipt.id) < 0) problems.push(`وزن ${receipt.land} بالسالب`);
  }
  return { ok: problems.length === 0, inbound, net, qayem, onHand, problems };
}

export function expenseDays(state) {
  const days = new Map();
  for (const expense of state.expenses) {
    if (!days.has(expense.date)) {
      days.set(expense.date, { date: expense.date, nolon: 0, stack: 0, tip: 0, total: 0 });
    }
    const bucket = days.get(expense.date);
    bucket[expense.kind] += expense.amountPiasters;
    bucket.total += expense.amountPiasters;
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function receiptExpenseDays(state, receiptId) {
  return [...new Set(
    state.expenses.filter((expense) => expense.receiptId === receiptId).map((expense) => expense.date),
  )].sort();
}

export function fridgeStory(state, fridgeId) {
  const fridge = state.fridges.find((item) => item.id === fridgeId);
  if (!fridge) return [];
  const events = [];
  for (const receipt of state.receipts) {
    if (receipt.fridgeId !== fridgeId) continue;
    events.push({
      date: receipt.date,
      sort: 1,
      kind: "in",
      receiptId: receipt.id,
      land: receipt.land,
      kg: receipt.kg,
      doublesTenths: receipt.doublesTenths,
      pricePerKgPiasters: receipt.pricePerKgPiasters,
    });
  }
  for (const sale of state.sales) {
    const trader = state.traders.find((item) => item.id === sale.traderId);
    for (const line of sale.lines) {
      const receipt = state.receipts.find((item) => item.id === line.receiptId);
      if (!receipt || receipt.fridgeId !== fridgeId) continue;
      events.push({
        date: sale.date,
        sort: 2,
        kind: "out",
        saleId: sale.id,
        receiptId: receipt.id,
        land: receipt.land,
        traderName: trader ? trader.name : "",
        netKg: line.netKg,
        qayemKg: line.qayemKg,
      });
    }
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || a.sort - b.sort || a.receiptId.localeCompare(b.receiptId));
  const remaining = new Map();
  const days = [];
  let day = null;
  for (const event of events) {
    if (!day || day.date !== event.date) {
      day = { date: event.date, events: [], endKg: 0, endThousandths: 0, lands: [] };
      days.push(day);
    }
    if (event.kind === "in") remaining.set(event.receiptId, event.kg);
    else remaining.set(event.receiptId, (remaining.get(event.receiptId) ?? 0) - event.netKg - event.qayemKg);
    day.events.push(event);
    day.endKg = [...remaining.values()].reduce((sum, kg) => sum + kg, 0);
    day.endThousandths = [...remaining.entries()].reduce((sum, [receiptId, kg]) => {
      const receipt = state.receipts.find((item) => item.id === receiptId);
      return sum + lotOccupiedThousandths(receipt, kg);
    }, 0);
    day.lands = [...remaining.entries()]
      .filter(([, kg]) => kg > 0)
      .map(([receiptId, kg]) => {
        const receipt = state.receipts.find((item) => item.id === receiptId);
        return {
          land: receipt.land,
          kg,
          thousandths: lotOccupiedThousandths(receipt, kg),
        };
      });
  }
  return days;
}

export function demoState() {
  const next = createState();
  const first = addFridge(next, "تلاجة ١");
  const second = addFridge(next, "تلاجة ٢");
  addFridge(next, "تلاجة ٣");
  const anwar = addTrader(next, { name: "محل الأنوار", phone: "01000000001" });
  const baraka = addTrader(next, { name: "محل البركة", phone: "01000000002" });
  const nile = addTrader(next, { name: "محل النيل", phone: "01000000003" });
  const pounds = (value) => value * 100;
  const duwek = postReceipt(next, {
    date: "2026-12-01",
    land: "الدويك",
    driver: "",
    fridgeId: first.id,
    doublesTenths: 10,
    kg: 3000,
    pricePerKgPiasters: pounds(15),
    expenses: [
      { kind: "nolon", date: "2026-12-01", amountPiasters: pounds(2500) },
      { kind: "stack", date: "2026-12-01", amountPiasters: pounds(400) },
      { kind: "tip", date: "2026-12-02", amountPiasters: pounds(100) },
    ],
  });
  const sahel = postReceipt(next, {
    date: "2026-12-02",
    land: "الساحل",
    driver: "",
    fridgeId: first.id,
    doublesTenths: 5,
    kg: 1800,
    pricePerKgPiasters: pounds(14),
    expenses: [
      { kind: "nolon", date: "2026-12-02", amountPiasters: pounds(1800) },
      { kind: "tip", date: "2026-12-03", amountPiasters: pounds(50) },
    ],
  });
  postReceipt(next, {
    date: "2026-12-03",
    land: "الوادي",
    driver: "",
    fridgeId: second.id,
    doublesTenths: 10,
    kg: 2600,
    pricePerKgPiasters: pounds(16),
    expenses: [
      { kind: "nolon", date: "2026-12-03", amountPiasters: pounds(2000) },
    ],
  });
  postSale(next, {
    date: "2026-12-02",
    traderId: anwar.id,
    payType: "cash",
    pricePerKgPiasters: pounds(20),
    paidNowPiasters: 0,
    lines: [{ receiptId: duwek, netKg: 40, qayemKg: 5 }],
  });
  postSale(next, {
    date: "2026-12-03",
    traderId: baraka.id,
    payType: "credit",
    pricePerKgPiasters: pounds(20),
    paidNowPiasters: pounds(1000),
    lines: [{ receiptId: duwek, netKg: 100, qayemKg: 12 }],
  });
  postSale(next, {
    date: "2026-12-03",
    traderId: nile.id,
    payType: "installment",
    installmentCount: 4,
    pricePerKgPiasters: pounds(20),
    paidNowPiasters: 0,
    lines: [{ receiptId: sahel, netKg: 80, qayemKg: 8 }],
  });
  postDiscount(next, {
    date: "2026-12-03",
    traderId: nile.id,
    amountPiasters: pounds(50),
    note: "خصم تصفية",
  });
  return next;
}
