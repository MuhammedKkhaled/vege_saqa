/**
 * السنهاوي — دفتر كمية وفلوس لجملة الموز.
 *
 * Money is integer piasters (1 EGP = 100) so totals never use binary floats.
 * Trader names and balances are personal financial data. This prototype keeps
 * them in the browser only and collects no card numbers (nothing to pass to PCI).
 * It is not an Egyptian e-invoice or tax ledger. A production version needs
 * access control, backups, and a review of tax rules before real use.
 *
 * Stock is an append-only movement list. On-hand is always inbound minus outbound.
 */

export const EXPENSE_KINDS = ["nolon", "stack", "tip"];

export const EXPENSE_LABELS = {
  nolon: "النولون",
  stack: "الرص",
  tip: "إكرامية السواق",
};

const PAY_TYPES = ["cash", "credit", "installment"];

export function createState() {
  return {
    version: 1,
    settings: { cartonsPerJumbo: 400, shelvesForNew: 8 },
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

export function fridgeCapacity(state) {
  return state.settings.cartonsPerJumbo * 2;
}

export function shelfCapacityList(state, fridge) {
  const total = fridgeCapacity(state);
  const count = fridge.shelfCount;
  const base = Math.floor(total / count);
  let remainder = total % count;
  return Array.from({ length: count }, () => {
    const extra = remainder > 0 ? 1 : 0;
    remainder -= extra;
    return base + extra;
  });
}

export function addFridge(state, name) {
  const trimmed = (name ?? "").trim();
  const fridge = {
    id: uid(),
    name: trimmed || `تلاجة ${state.nextFridgeNo}`,
    shelfCount: state.settings.shelvesForNew,
  };
  state.nextFridgeNo += 1;
  state.fridges.push(fridge);
  return fridge;
}

export function updateSettings(state, input) {
  const cartonsPerJumbo = integer(input.cartonsPerJumbo, "كراتين الجامبو");
  const shelvesForNew = integer(input.shelvesForNew, "عدد الرفوف");
  if (cartonsPerJumbo < 1 || cartonsPerJumbo > 100000) fail("كراتين الجامبو خارج المدى");
  if (shelvesForNew < 1 || shelvesForNew > 20) fail("عدد الرفوف من ١ إلى ٢٠");
  state.settings.cartonsPerJumbo = cartonsPerJumbo;
  state.settings.shelvesForNew = shelvesForNew;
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

export function onHand(state, fridgeId, shelf) {
  let total = 0;
  for (const movement of state.movements) {
    if (movement.fridgeId !== fridgeId || movement.shelf !== shelf) continue;
    total += movement.dir === "in" ? movement.cartons : -movement.cartons;
  }
  return total;
}

export function fridgeOnHand(state, fridgeId) {
  const fridge = state.fridges.find((item) => item.id === fridgeId);
  if (!fridge) return 0;
  let total = 0;
  for (let shelf = 0; shelf < fridge.shelfCount; shelf += 1) total += onHand(state, fridgeId, shelf);
  return total;
}

function normalizeAllocations(state, rows, mode) {
  if (!Array.isArray(rows) || rows.length === 0) fail("حدد الرفوف");
  const seen = new Set();
  const clean = [];
  for (const row of rows) {
    const cartons = integer(row.cartons, "كراتين الرف");
    if (cartons === 0) continue;
    if (cartons < 0) fail("كراتين الرف لا تكون بالسالب");
    const fridge = state.fridges.find((item) => item.id === row.fridgeId);
    if (!fridge) fail("التلاجة مش موجودة");
    const shelf = integer(row.shelf, "رقم الرف");
    if (shelf < 0 || shelf >= fridge.shelfCount) fail("رقم الرف خارج التلاجة");
    const key = `${fridge.id}:${shelf}`;
    if (seen.has(key)) fail("نفس الرف متكرر");
    seen.add(key);
    const current = onHand(state, fridge.id, shelf);
    if (mode === "in") {
      const capacity = shelfCapacityList(state, fridge)[shelf];
      if (current + cartons > capacity) {
        fail(`${fridge.name} رف ${shelf + 1} مش هيسع ${cartons} كرتونة`);
      }
    } else if (cartons > current) {
      fail(`${fridge.name} رف ${shelf + 1} فيه ${current} كرتونة بس`);
    }
    clean.push({ fridgeId: fridge.id, shelf, cartons });
  }
  if (clean.length === 0) fail("اكتب كمية على رف واحد على الأقل");
  return clean;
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
  const supplier = (input.supplier ?? "").trim();
  if (!supplier) fail("اكتب اسم المورد");
  if (supplier.length > 80) fail("اسم المورد طويل");
  const driver = (input.driver ?? "").trim();
  if (driver.length > 80) fail("اسم السواق طويل");
  const jumboCount = integer(input.jumboCount, "عدد العربيات");
  if (jumboCount < 1 || jumboCount > 20) fail("عدد العربيات من ١ إلى ٢٠");
  const cartons = integer(input.cartons, "كراتين العربية");
  if (cartons < 1) fail("كراتين العربية لازم تكون أكتر من صفر");
  const allocations = normalizeAllocations(state, input.allocations, "in");
  const packed = allocations.reduce((sum, row) => sum + row.cartons, 0);
  if (packed !== cartons) fail(`المرصوص ${packed} كرتونة والداخل ${cartons}. الاتنين لازم يبقوا رقم واحد`);
  const note = (input.note ?? "").trim();
  if (note.length > 200) fail("الملاحظة طويلة");
  const expenses = (input.expenses ?? []).map(assertExpense).filter(Boolean);
  const receiptId = uid();
  state.receipts.push({
    id: receiptId,
    date: input.date,
    supplier,
    driver,
    jumboCount,
    cartons,
    note,
    allocations,
  });
  for (const row of allocations) {
    state.movements.push({
      id: uid(),
      dir: "in",
      date: input.date,
      fridgeId: row.fridgeId,
      shelf: row.shelf,
      cartons: row.cartons,
      receiptId,
    });
  }
  for (const expense of expenses) {
    state.expenses.push({ id: uid(), receiptId, ...expense });
  }
  return receiptId;
}

export function postExpense(state, input) {
  const receipt = state.receipts.find((item) => item.id === input.receiptId);
  if (!receipt) fail("العربية مش موجودة");
  const expense = assertExpense(input);
  if (!expense) fail("اكتب المبلغ");
  state.expenses.push({ id: uid(), receiptId: receipt.id, ...expense });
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
  if (!PAY_TYPES.includes(input.payType)) fail("طريقة الدفع غير معروفة");
  const cartons = integer(input.cartons, "كراتين البيع");
  if (cartons < 1) fail("كراتين البيع لازم تكون أكتر من صفر");
  const price = integer(input.pricePerCartonPiasters, "سعر الكرتونة");
  if (price < 1) fail("سعر الكرتونة لازم يكون أكتر من صفر");
  const total = cartons * price;
  const allocations = normalizeAllocations(state, input.allocations, "out");
  const pulled = allocations.reduce((sum, row) => sum + row.cartons, 0);
  if (pulled !== cartons) fail(`المسحوب ${pulled} كرتونة والمطلوب ${cartons}`);
  let installmentCount = null;
  if (input.payType === "installment") {
    installmentCount = integer(input.installmentCount, "عدد الأقساط");
    if (installmentCount < 2 || installmentCount > 36) fail("عدد الأقساط من ٢ إلى ٣٦");
  }
  const paidNow = integer(input.paidNowPiasters ?? 0, "المدفوع الآن");
  if (paidNow < 0) fail("المدفوع لا يكون بالسالب");
  if (input.payType === "cash") {
    if (paidNow !== 0) fail("بيع الكاش يتسجل مدفوع بالكامل من غير دفعة منفصلة");
  } else if (paidNow > traderBalance(state, trader.id) + total) {
    fail("المدفوع أكبر من اللي هيبقى على التاجر");
  }
  const saleId = uid();
  state.sales.push({
    id: saleId,
    date: input.date,
    traderId: trader.id,
    cartons,
    pricePerCartonPiasters: price,
    totalPiasters: total,
    payType: input.payType,
    installmentCount,
    allocations,
  });
  for (const row of allocations) {
    state.movements.push({
      id: uid(),
      dir: "out",
      date: input.date,
      fridgeId: row.fridgeId,
      shelf: row.shelf,
      cartons: row.cartons,
      saleId,
    });
  }
  if (paidNow > 0) {
    state.payments.push({
      id: uid(),
      date: input.date,
      traderId: trader.id,
      amountPiasters: paidNow,
      note: "دفعة مع البيع",
    });
  }
  return saleId;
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
  return {
    payment,
    discount,
    remaining,
    cleared: remaining === 0,
  };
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

export function integrity(state) {
  let inbound = 0;
  let outbound = 0;
  for (const movement of state.movements) {
    if (movement.dir === "in") inbound += movement.cartons;
    else outbound += movement.cartons;
  }
  const onShelves = state.fridges.reduce((sum, fridge) => sum + fridgeOnHand(state, fridge.id), 0);
  const receiptCartons = state.receipts.reduce((sum, receipt) => sum + receipt.cartons, 0);
  const soldCartons = state.sales.reduce((sum, sale) => sum + sale.cartons, 0);
  const problems = [];
  if (inbound !== receiptCartons) problems.push("مجموع أذون الاستلام لا يساوي حركة الدخول");
  if (outbound !== soldCartons) problems.push("مجموع فواتير البيع لا يساوي حركة الخروج");
  if (inbound !== outbound + onShelves) problems.push("الداخل لا يساوي الخارج زائد الموجود على الرفوف");
  if (onShelves !== inbound - outbound) problems.push("جمع الرفوف لا يساوي الحركة");
  for (const fridge of state.fridges) {
    const caps = shelfCapacityList(state, fridge);
    for (let shelf = 0; shelf < fridge.shelfCount; shelf += 1) {
      const qty = onHand(state, fridge.id, shelf);
      if (qty < 0) problems.push(`${fridge.name} رف ${shelf + 1} بالسالب`);
      if (qty > caps[shelf]) problems.push(`${fridge.name} رف ${shelf + 1} فوق السعة`);
    }
  }
  return {
    ok: problems.length === 0,
    inbound,
    outbound,
    onShelves,
    problems,
  };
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
  const dates = new Set(
    state.expenses.filter((expense) => expense.receiptId === receiptId).map((expense) => expense.date),
  );
  return [...dates].sort();
}

export function traderStatement(state, traderId) {
  const lines = [];
  for (const sale of state.sales) {
    if (sale.traderId !== traderId) continue;
    lines.push({
      date: sale.date,
      sort: 1,
      label: sale.payType === "cash" ? "بيع كاش" : sale.payType === "installment" ? "بيع أقساط" : "بيع أجل",
      debit: sale.totalPiasters,
      credit: sale.payType === "cash" ? sale.totalPiasters : 0,
      meta: sale,
    });
  }
  for (const payment of state.payments) {
    if (payment.traderId !== traderId) continue;
    lines.push({
      date: payment.date,
      sort: 2,
      label: payment.note ? `دفعة — ${payment.note}` : "دفعة",
      debit: 0,
      credit: payment.amountPiasters,
    });
  }
  for (const discount of state.discounts) {
    if (discount.traderId !== traderId) continue;
    lines.push({
      date: discount.date,
      sort: 3,
      label: discount.note ? `خصم — ${discount.note}` : "خصم",
      debit: 0,
      credit: discount.amountPiasters,
    });
  }
  lines.sort((a, b) => a.date.localeCompare(b.date) || a.sort - b.sort);
  let running = 0;
  for (const line of lines) {
    running += line.debit - line.credit;
    line.running = running;
  }
  return lines;
}

export function demoState() {
  const next = createState();
  const first = addFridge(next, "تلاجة ١");
  const second = addFridge(next, "تلاجة ٢");
  addFridge(next, "تلاجة ٣");
  const anwar = addTrader(next, { name: "محل الأنوار", phone: "01000000001" });
  const baraka = addTrader(next, { name: "محل البركة", phone: "01000000002" });
  const nile = addTrader(next, { name: "محل النيل", phone: "01000000003" });
  const hundred = (pounds) => pounds * 100;

  postReceipt(next, {
    date: "2026-12-01",
    supplier: "مزارع الساحل",
    driver: "",
    jumboCount: 1,
    cartons: 400,
    note: "",
    allocations: [0, 1, 2, 3].map((shelf) => ({ fridgeId: first.id, shelf, cartons: 100 })),
    expenses: [
      { kind: "nolon", date: "2026-12-01", amountPiasters: hundred(2500) },
      { kind: "stack", date: "2026-12-01", amountPiasters: hundred(400) },
      { kind: "tip", date: "2026-12-02", amountPiasters: hundred(100) },
    ],
  });
  postReceipt(next, {
    date: "2026-12-02",
    supplier: "مزارع الوادي",
    driver: "",
    jumboCount: 1,
    cartons: 400,
    note: "",
    allocations: [4, 5, 6, 7].map((shelf) => ({ fridgeId: first.id, shelf, cartons: 100 })),
    expenses: [
      { kind: "nolon", date: "2026-12-02", amountPiasters: hundred(2500) },
      { kind: "stack", date: "2026-12-03", amountPiasters: hundred(400) },
      { kind: "tip", date: "2026-12-03", amountPiasters: hundred(50) },
    ],
  });
  postReceipt(next, {
    date: "2026-12-03",
    supplier: "مزارع الساحل",
    driver: "",
    jumboCount: 1,
    cartons: 200,
    note: "عربية مش قد الحمولة الكاملة المفترضة",
    allocations: [0, 1].map((shelf) => ({ fridgeId: second.id, shelf, cartons: 100 })),
    expenses: [
      { kind: "nolon", date: "2026-12-03", amountPiasters: hundred(1800) },
    ],
  });
  postSale(next, {
    date: "2026-12-02",
    traderId: anwar.id,
    cartons: 40,
    pricePerCartonPiasters: hundred(150),
    payType: "cash",
    paidNowPiasters: 0,
    allocations: [{ fridgeId: first.id, shelf: 0, cartons: 40 }],
  });
  postSale(next, {
    date: "2026-12-03",
    traderId: baraka.id,
    cartons: 30,
    pricePerCartonPiasters: hundred(150),
    payType: "credit",
    paidNowPiasters: hundred(2000),
    allocations: [{ fridgeId: first.id, shelf: 1, cartons: 30 }],
  });
  postSale(next, {
    date: "2026-12-03",
    traderId: nile.id,
    cartons: 20,
    pricePerCartonPiasters: hundred(150),
    payType: "installment",
    installmentCount: 4,
    paidNowPiasters: 0,
    allocations: [{ fridgeId: first.id, shelf: 2, cartons: 20 }],
  });
  postDiscount(next, {
    date: "2026-12-03",
    traderId: nile.id,
    amountPiasters: hundred(50),
    note: "خصم تصفية",
  });
  return next;
}

export function planShelves(state, cartons, mode) {
  const plan = [];
  let left = cartons;
  for (const fridge of state.fridges) {
    const caps = shelfCapacityList(state, fridge);
    for (let shelf = 0; shelf < fridge.shelfCount && left > 0; shelf += 1) {
      const current = onHand(state, fridge.id, shelf);
      const room = mode === "in" ? caps[shelf] - current : current;
      const take = Math.min(Math.max(room, 0), left);
      if (take > 0) {
        plan.push({ fridgeId: fridge.id, shelf, cartons: take });
        left -= take;
      }
    }
  }
  return { plan, left };
}
