/**
 * السنهوي — دفتر موز بالجملة.
 *
 * الدبل وحدة الحمولة عند صاحب الدفتر، مش ميزان ثابت. التلاجة تسَع 2 دبل
 * على الأكثر، والدبل الواحد يتوزن كل مرة بالكيلو.
 * الوزن الصحيح بالكيلو. الفلوس بالقرش (1 جنيه = 100 قرش) من غير float.
 * الصافي هو الكيلو الخارج من التلاجة، والفلوس عليه. مفيش قايم ومفيش فرق عصاية.
 * استلام الدبل ممكن يتقسم على أكتر من تلاجة. الكيلو لكل تلاجة، ومجموع الحصص دبل واحد.
 * الكاش مدفوع، والأجل دين. مصاريف العمالة اختيارية على البيعة وبيعة الفرط، ولو الأجل بتتحمل على البياع من غير ما تدخل في فلوس الموز.
 * بيعة الفرط موز آخر الدبل. الكيلو يخرج من الدبل. اللي يتسجل على البياع = الكيلو × سعر الكيلو + الصناديق × سعر الصندوق.
 * رقم الدبل يتحدد على الأرض: أول دبل من الأرض دبل 1، والتاني دبل 2. نفس الرقم يتكرر لأرض تانية.
 * فاتورة اليوم لدبل واحد: بيع اليوم يتجمع حسب سعر الكيلو، والعمولة نسبة من حق البيع، والمصاريف اللي تاريخها اليوم ده تتخصم.
 * بيانات البياعين والموردين، ومنها التليفون، على الجهاز فقط ومن غير أرقام كروت. ده مش إقرار ضريبي.
 */

export const EXPENSE_KINDS = ["nolon", "stack", "unload", "tip", "outlay"];

export const EXPENSE_LABELS = {
  nolon: "النولون",
  stack: "الرص",
  unload: "التنزيل",
  tip: "إكرامية السواق",
  outlay: "المصاريف",
};

const PAY_TYPES = ["cash", "credit"];

export const FRIDGE_DOUBLE_TENTHS = 20;
const THOUSANDTHS_PER_TENTH = 100;

export function createState() {
  return {
    version: 12,
    nextFridgeNo: 1,
    fridges: [],
    suppliers: [],
    lands: [],
    receipts: [],
    movements: [],
    expenses: [],
    traders: [],
    sales: [],
    payments: [],
    discounts: [],
    oldDebts: [],
    looseSales: [],
    settlements: [],
    daySheets: [],
  };
}

function dropQayem(state) {
  for (const sale of state.sales || []) {
    for (const line of sale.lines || []) {
      if (!Number.isInteger(line.netKg) && Number.isInteger(line.qayemKg)) line.netKg = line.qayemKg;
      delete line.qayemKg;
    }
  }
  for (const movement of state.movements || []) {
    if (movement.saleId && Number.isInteger(movement.netKg)) movement.kg = movement.netKg;
    if (movement.dir === "out" && !Number.isInteger(movement.netKg)) movement.netKg = movement.kg;
    delete movement.qayemKg;
  }
}

export function migrateState(state) {
  if (!state || state.version === 12) return state;
  if (state.version === 3) {
    for (const sale of state.sales || []) {
      if (sale.payType === "installment") sale.payType = "credit";
      sale.installmentCount = null;
      for (const line of sale.lines || []) {
        line.qayemKg = line.netKg + (line.qayemKg || 0);
      }
    }
    for (const movement of state.movements || []) {
      if (movement.dir === "out") movement.qayemKg = movement.kg;
    }
    state.version = 4;
  }
  if (state.version === 4 || state.version === 5) {
    assignDablNumbers(state);
    state.version = 6;
  }
  if (state.version === 6) {
    if (!Array.isArray(state.looseSales)) state.looseSales = [];
    state.version = 7;
  }
  if (state.version === 7) {
    if (!Array.isArray(state.settlements)) state.settlements = [];
    state.version = 8;
  }
  if (state.version === 8) {
    if (!Array.isArray(state.daySheets)) state.daySheets = [];
    state.version = 9;
  }
  if (state.version === 9) {
    for (const expense of state.expenses || []) {
      if (expense.kind === "fromHim") expense.kind = "outlay";
    }
    state.version = 10;
  }
  if (state.version === 10) {
    assignDablNumbers(state);
    state.version = 11;
  }
  if (state.version === 11) {
    dropQayem(state);
    state.version = 12;
    return state;
  }
  return null;
}

function assignDablNumbers(state) {
  const originals = [...(state.receipts || [])]
    .filter((receipt) => !receipt.sourceReceiptId && !receipt.splitRootId)
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
  const counters = new Map();
  for (const receipt of originals) {
    const next = (counters.get(receipt.landId) || 0) + 1;
    counters.set(receipt.landId, next);
    receipt.dablNo = next;
  }
  const byId = new Map((state.receipts || []).map((receipt) => [receipt.id, receipt]));
  const rootNo = (receipt, seen = new Set()) => {
    if (!receipt?.sourceReceiptId || seen.has(receipt.id)) return receipt?.dablNo;
    seen.add(receipt.id);
    const source = byId.get(receipt.sourceReceiptId);
    return source ? rootNo(source, seen) : receipt.dablNo;
  };
  for (const receipt of state.receipts || []) {
    if (receipt.sourceReceiptId) receipt.dablNo = rootNo(receipt);
  }
  for (const receipt of state.receipts || []) {
    if (!receipt.splitRootId) continue;
    const root = byId.get(receipt.splitRootId);
    if (root?.dablNo) receipt.dablNo = root.dablNo;
  }
}

function nextDablNo(state, landId) {
  let max = 0;
  for (const receipt of state.receipts) {
    if (receipt.landId !== landId || receipt.sourceReceiptId) continue;
    if (Number.isInteger(receipt.dablNo) && receipt.dablNo > max) max = receipt.dablNo;
  }
  return max + 1;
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
  const fridge = {
    id: uid(),
    name: fridgeName(name, `تلاجة ${state.nextFridgeNo}`),
  };
  state.nextFridgeNo += 1;
  state.fridges.push(fridge);
  return fridge;
}

function fridgeName(name, fallback) {
  const trimmed = (name ?? "").trim();
  const chosen = trimmed || fallback;
  if (!chosen) fail("اكتب اسم التلاجة");
  if (chosen.length > 40) fail("اسم التلاجة طويل");
  return chosen;
}

export function renameFridge(state, fridgeId, name) {
  const fridge = state.fridges.find((item) => item.id === fridgeId);
  if (!fridge) fail("التلاجة مش موجودة");
  fridge.name = fridgeName(name, "");
  return fridge;
}

export function addSupplier(state, input) {
  const name = (input.name ?? "").trim();
  if (!name) fail("اكتب اسم المورد");
  if (name.length > 80) fail("اسم المورد طويل");
  const phone = (input.phone ?? "").trim();
  if (phone.length > 30) fail("رقم التليفون طويل");
  const supplier = { id: uid(), name, phone };
  state.suppliers.push(supplier);
  return supplier;
}

export function updateSupplier(state, supplierId, input) {
  const supplier = state.suppliers.find((item) => item.id === supplierId);
  if (!supplier) fail("المورد مش موجود");
  const name = (input.name ?? "").trim();
  if (!name) fail("اكتب اسم المورد");
  if (name.length > 80) fail("اسم المورد طويل");
  const phone = (input.phone ?? "").trim();
  if (phone.length > 30) fail("رقم التليفون طويل");
  supplier.name = name;
  supplier.phone = phone;
  return supplier;
}

export function addLand(state, input) {
  const supplier = state.suppliers.find((item) => item.id === input.supplierId);
  if (!supplier) fail("اختَر المورد");
  const land = { id: uid(), supplierId: supplier.id, ...cleanLand(input) };
  state.lands.push(land);
  return land;
}

export function updateLand(state, landId, input) {
  const land = state.lands.find((item) => item.id === landId);
  if (!land) fail("الأرض مش موجودة");
  Object.assign(land, cleanLand(input));
  return land;
}

export function landSizeText(size) {
  const text = String(size ?? "").trim();
  if (!text || text.includes("فدان")) return text;
  return `${text} فدان`;
}

function cleanLand(input) {
  const name = (input.name ?? "").trim();
  if (!name) fail("اكتب اسم الأرض");
  if (name.length > 80) fail("اسم الأرض طويل");
  const size = landSizeText(input.size);
  if (size.length > 40) fail("حجم الأرض طويل");
  return { name, size };
}

export function landById(state, landId) {
  return state.lands.find((land) => land.id === landId) ?? null;
}

export function supplierById(state, supplierId) {
  return state.suppliers.find((supplier) => supplier.id === supplierId) ?? null;
}

export function landTitle(state, landId) {
  return landById(state, landId)?.name || "أرض";
}

export function addTrader(state, input) {
  const name = (input.name ?? "").trim();
  if (!name) fail("اكتب اسم البياع");
  if (name.length > 80) fail("اسم البياع طويل");
  const phone = (input.phone ?? "").trim();
  if (phone.length > 30) fail("رقم التليفون طويل");
  const trader = { id: uid(), name, phone };
  state.traders.push(trader);
  return trader;
}

function receiptDoubles(receipt) {
  return receipt.doublesThousandths ?? receipt.doublesTenths * THOUSANDTHS_PER_TENTH;
}

export function lotBalance(state, receiptId, exceptSaleId = null, untilDate = null) {
  const receipt = state.receipts.find((item) => item.id === receiptId);
  if (!receipt) return { kg: 0, thousandths: 0 };
  const events = [];
  for (const movement of state.movements) {
    if (untilDate && movement.date > untilDate) continue;
    if (movement.dir === "out" && movement.receiptId === receiptId) {
      if (exceptSaleId && movement.saleId === exceptSaleId) continue;
      events.push({
        date: movement.date,
        sort: movement.finishId ? 4 : 3,
        id: movement.id,
        kind: movement.finishId ? "drop" : "sale",
        kg: movement.kg,
        thousandths: movement.finishId ? (movement.doublesThousandths || 0) : 0,
      });
    } else if (movement.dir === "shift" && movement.fromReceiptId === receiptId) {
      events.push({
        date: movement.date,
        sort: 2,
        id: movement.id,
        kind: "shift",
        kg: movement.kg,
        thousandths: movement.doublesThousandths,
      });
    }
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || a.sort - b.sort || a.id.localeCompare(b.id));
  let kg = receipt.kg;
  let thousandths = receiptDoubles(receipt);
  for (const event of events) {
    if (event.kind === "shift" || event.kind === "drop") {
      thousandths -= event.thousandths;
      kg -= event.kg;
    } else if (kg > 0 && thousandths > 0) {
      thousandths -= Math.round((thousandths * event.kg) / kg);
      kg -= event.kg;
    } else {
      kg -= event.kg;
    }
  }
  return { kg, thousandths: Math.max(0, thousandths) };
}

export function updateReceiptKg(state, receiptId, kg) {
  const receipt = state.receipts.find((item) => item.id === receiptId);
  if (!receipt || receipt.sourceReceiptId) fail("الدبل مش موجود");
  const next = integer(kg, "الوزن");
  if (next < 1) fail("اكتب وزن الدبل");
  let gone = 0;
  for (const movement of state.movements) {
    if (movement.dir === "out" && movement.receiptId === receipt.id) gone += movement.kg;
    if (movement.dir === "shift" && movement.fromReceiptId === receipt.id) gone += movement.kg;
  }
  if (next < gone) fail(`الوزن أقل من اللي خرج من التلاجة. الخارج ${gone} كيلو`);
  const inbound = state.movements.find((movement) => movement.dir === "in" && movement.receiptId === receipt.id);
  if (!inbound) fail("دخول الدبل مش موجود");
  receipt.kg = next;
  inbound.kg = next;
}

export function updateReceipt(state, receiptId, input) {
  const receipt = state.receipts.find((item) => item.id === receiptId);
  if (!receipt || receipt.sourceReceiptId) fail("الدبل مش موجود");
  if (!isIsoDate(input.date)) fail("تاريخ الاستلام غير صالح");
  const land = landById(state, input.landId);
  if (!land) fail("اختَر الأرض من الموردين");
  const driver = (input.driver ?? "").trim();
  if (driver.length > 80) fail("اسم السواق طويل");
  const fridge = state.fridges.find((item) => item.id === input.fridgeId);
  if (!fridge) fail("اختَر التلاجة");
  const doublesTenths = integer(input.doublesTenths, "عدد الدبل");
  if (doublesTenths < 1 || doublesTenths > FRIDGE_DOUBLE_TENTHS) fail("الدبل من 0.1 إلى 2");
  const kg = integer(input.kg, "الوزن");
  if (kg < 1) fail("اكتب وزن الدبل");
  const pricePerKgPiasters = integer(input.pricePerKgPiasters, "سعر الاستلام");
  if (pricePerKgPiasters < 0) fail("سعر الاستلام لا يكون بالسالب");
  let gone = 0;
  for (const movement of state.movements) {
    if (movement.dir === "out" && movement.receiptId === receipt.id) gone += movement.kg;
    if (movement.dir === "shift" && movement.fromReceiptId === receipt.id) gone += movement.kg;
  }
  if (kg < gone) fail(`الوزن أقل من اللي خرج من التلاجة. الخارج ${gone} كيلو`);
  const incoming = doublesTenths * THOUSANDTHS_PER_TENTH;
  let used = 0;
  for (const other of state.receipts) {
    if (other.fridgeId !== fridge.id || other.id === receipt.id) continue;
    used += lotOccupiedThousandths(state, other.id);
  }
  if (used + incoming > FRIDGE_DOUBLE_TENTHS * THOUSANDTHS_PER_TENTH) {
    fail(`${fridge.name} مش هتسَع الدبل ده. أقصى حاجة 2 دبل`);
  }
  const landChanged = receipt.landId !== land.id;
  receipt.date = input.date;
  receipt.landId = land.id;
  receipt.driver = driver;
  receipt.fridgeId = fridge.id;
  receipt.doublesTenths = doublesTenths;
  receipt.doublesThousandths = incoming;
  receipt.kg = kg;
  receipt.pricePerKgPiasters = pricePerKgPiasters;
  for (const movement of state.movements) {
    if (movement.receiptId === receipt.id && movement.dir === "in") {
      movement.date = receipt.date;
      movement.fridgeId = fridge.id;
      movement.kg = kg;
      movement.doublesTenths = doublesTenths;
    } else if (movement.receiptId === receipt.id && movement.dir === "out") {
      movement.fridgeId = fridge.id;
    } else if (movement.dir === "shift" && movement.fromReceiptId === receipt.id) {
      movement.fromFridgeId = fridge.id;
    }
  }
  if (landChanged) assignDablNumbers(state);
}

function lotSpent(balance) {
  if (balance.kg <= 0 && balance.thousandths <= 0) return false;
  if (balance.kg <= 0 || balance.thousandths <= 0) return true;
  return Math.round(balance.thousandths / THOUSANDTHS_PER_TENTH) <= 0;
}

export function releaseFinishedLots(state, date, receiptIds = null) {
  if (!isIsoDate(date)) fail("تاريخ التصفير غير صالح");
  const ids = receiptIds || state.receipts.map((receipt) => receipt.id);
  let changed = false;
  for (const receiptId of ids) {
    const receipt = state.receipts.find((item) => item.id === receiptId);
    if (!receipt) continue;
    const balance = lotBalance(state, receipt.id);
    if (!lotSpent(balance)) continue;
    state.movements.push({
      id: uid(),
      dir: "out",
      date,
      fridgeId: receipt.fridgeId,
      receiptId: receipt.id,
      finishId: uid(),
      kg: Math.max(0, balance.kg),
      netKg: Math.max(0, balance.kg),
      doublesThousandths: Math.max(0, balance.thousandths),
    });
    changed = true;
  }
  return changed;
}

export function lotRemainingKg(state, receiptId, exceptSaleId = null) {
  return lotBalance(state, receiptId, exceptSaleId).kg;
}

export function lotOccupiedThousandths(state, receiptId, exceptSaleId = null) {
  return lotBalance(state, receiptId, exceptSaleId).thousandths;
}

export function fridgeLoadThousandths(state, fridgeId, exceptSaleId = null) {
  let total = 0;
  for (const receipt of state.receipts) {
    if (receipt.fridgeId !== fridgeId) continue;
    total += lotOccupiedThousandths(state, receipt.id, exceptSaleId);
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

export function clearFridge(state, input) {
  if (!isIsoDate(input.date)) fail("تاريخ التصفير غير صالح");
  const fridge = state.fridges.find((item) => item.id === input.fridgeId);
  if (!fridge) fail("التلاجة مش موجودة");
  const lots = fridgeLots(state, fridge.id);
  if (lots.length === 0) fail("التلاجة فاضية");
  const clearId = uid();
  for (const lot of lots) {
    state.movements.push({
      id: uid(),
      dir: "out",
      date: input.date,
      fridgeId: fridge.id,
      receiptId: lot.id,
      clearId,
      kg: lot.remainingKg,
      netKg: lot.remainingKg,
      doublesThousandths: lot.remainingThousandths,
    });
  }
  return clearId;
}

export function fridgeLots(state, fridgeId) {
  return state.receipts
    .filter((receipt) => receipt.fridgeId === fridgeId)
    .map((receipt) => {
      const balance = lotBalance(state, receipt.id);
      return {
        ...receipt,
        remainingKg: balance.kg,
        remainingThousandths: balance.thousandths,
      };
    })
    .filter((receipt) => receipt.remainingKg > 0 && Math.round(receipt.remainingThousandths / 100) > 0)
    .sort((a, b) => a.dablNo - b.dablNo || landTitle(state, a.landId).localeCompare(landTitle(state, b.landId), "ar"));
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
  const land = landById(state, input.landId);
  if (!land) fail("اختَر الأرض من الموردين");
  const driver = (input.driver ?? "").trim();
  if (driver.length > 80) fail("اسم السواق طويل");
  const fridge = state.fridges.find((item) => item.id === input.fridgeId);
  if (!fridge) fail("اختَر التلاجة");
  const doublesTenths = integer(input.doublesTenths, "عدد الدبل");
  if (doublesTenths < 1 || doublesTenths > FRIDGE_DOUBLE_TENTHS) fail("الدبل من 0.1 إلى 2");
  const kg = integer(input.kg, "الوزن");
  if (kg < 1) fail("اكتب وزن الدبل");
  const pricePerKgPiasters = integer(input.pricePerKgPiasters, "سعر الاستلام");
  if (pricePerKgPiasters < 0) fail("سعر الاستلام لا يكون بالسالب");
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
    landId: land.id,
    driver,
    fridgeId: fridge.id,
    doublesTenths,
    doublesThousandths: doublesTenths * THOUSANDTHS_PER_TENTH,
    kg,
    pricePerKgPiasters,
    note,
    dablNo: nextDablNo(state, land.id),
    receiveBatchId: typeof input.receiveBatchId === "string" ? input.receiveBatchId.trim().slice(0, 80) : "",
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

function shareThousandths(total, kilos) {
  const weight = kilos.reduce((sum, kg) => sum + kg, 0);
  const raw = kilos.map((kg) => (total * kg) / weight);
  const shares = raw.map((value) => Math.floor(value));
  let left = total - shares.reduce((sum, value) => sum + value, 0);
  const order = raw
    .map((value, index) => ({ index, rest: value - shares[index] }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const item of order) {
    if (left <= 0) break;
    shares[item.index] += 1;
    left -= 1;
  }
  return shares;
}

export function postSplitReceipt(state, input) {
  if (!isIsoDate(input.date)) fail("تاريخ الاستلام غير صالح");
  const land = landById(state, input.landId);
  if (!land) fail("اختَر الأرض من الموردين");
  const driver = (input.driver ?? "").trim();
  if (driver.length > 80) fail("اسم السواق طويل");
  const doublesTenths = integer(input.doublesTenths, "عدد الدبل");
  if (doublesTenths < 1 || doublesTenths > FRIDGE_DOUBLE_TENTHS) fail("الدبل من 0.1 إلى 2");
  const pricePerKgPiasters = integer(input.pricePerKgPiasters, "سعر الاستلام");
  if (pricePerKgPiasters < 0) fail("سعر الاستلام لا يكون بالسالب");
  if (!Array.isArray(input.parts) || input.parts.length < 2) fail("قسّم الدبل على تلاجتين على الأقل");
  const seen = new Set();
  const clean = [];
  for (const part of input.parts) {
    const fridge = state.fridges.find((item) => item.id === part.fridgeId);
    if (!fridge) fail("اختَر التلاجة");
    if (seen.has(fridge.id)) fail("التلاجة متكررة في التقسيم");
    seen.add(fridge.id);
    const kg = integer(part.kg, "الكيلو");
    if (kg < 1) fail("اكتب كيلو كل تلاجة");
    clean.push({ fridge, kg });
  }
  const totalThousandths = doublesTenths * THOUSANDTHS_PER_TENTH;
  const shares = shareThousandths(totalThousandths, clean.map((part) => part.kg));
  clean.forEach((part, index) => {
    part.thousandths = shares[index];
  });
  for (const part of clean) {
    if (Math.round(part.thousandths / THOUSANDTHS_PER_TENTH) < 1) {
      fail(`حصة ${part.fridge.name} أقل من عشر الدبل. زود الكيلو بتاعها.`);
    }
    const used = fridgeLoadThousandths(state, part.fridge.id);
    if (used + part.thousandths > FRIDGE_DOUBLE_TENTHS * THOUSANDTHS_PER_TENTH) {
      fail(`${part.fridge.name} مش هتسَع الجزء ده. أقصى حاجة 2 دبل`);
    }
  }
  const dablNo = nextDablNo(state, land.id);
  const batch = uid();
  const expenses = (input.expenses ?? []).map(assertExpense).filter(Boolean);
  const ids = [];
  clean.forEach((part, index) => {
    const receiptId = uid();
    const rootId = index === 0 ? "" : ids[0];
    state.receipts.push({
      id: receiptId,
      date: input.date,
      landId: land.id,
      driver,
      fridgeId: part.fridge.id,
      doublesTenths: Math.max(1, Math.round(part.thousandths / THOUSANDTHS_PER_TENTH)),
      doublesThousandths: part.thousandths,
      kg: part.kg,
      pricePerKgPiasters,
      note: "",
      dablNo,
      receiveBatchId: batch,
      splitRootId: rootId,
    });
    state.movements.push({
      id: uid(),
      dir: "in",
      date: input.date,
      fridgeId: part.fridge.id,
      receiptId,
      kg: part.kg,
      doublesTenths: Math.max(1, Math.round(part.thousandths / THOUSANDTHS_PER_TENTH)),
    });
    if (index === 0) {
      for (const expense of expenses) state.expenses.push({ id: uid(), receiptId, ...expense });
    }
    ids.push(receiptId);
  });
  return ids;
}

export function postTransfer(state, input) {
  if (!isIsoDate(input.date)) fail("تاريخ الترحيل غير صالح");
  const source = state.receipts.find((item) => item.id === input.receiptId);
  if (!source) fail("الدبل مش موجود");
  const from = state.fridges.find((item) => item.id === source.fridgeId);
  const to = state.fridges.find((item) => item.id === input.fridgeId);
  if (!from || !to) fail("اختَر التلاجة");
  if (to.id === from.id) fail("اختَر تلاجة تانية");
  const balance = lotBalance(state, source.id);
  if (balance.kg < 1 || balance.thousandths < 1) fail("الدبل ده خلص");
  const requestedTenths = integer(input.doublesTenths, "عدد الدبل");
  if (requestedTenths < 1) fail("اكتب عدد الدبل");
  const kg = integer(input.kg, "الوزن");
  if (kg < 1) fail("اكتب وزن الدبل المترحّل");
  if (kg > balance.kg) fail("الوزن المتبقي أقل من كده");
  const maxTenths = Math.max(1, Math.round(balance.thousandths / THOUSANDTHS_PER_TENTH));
  if (requestedTenths > maxTenths) fail("الدبل المتبقي أقل من كده");
  const takesAllDoubles = requestedTenths === maxTenths;
  const takesAllKg = kg === balance.kg;
  if (takesAllDoubles !== takesAllKg) {
    fail(takesAllDoubles ? "لو هتنقل الدبل كله، انقل الوزن الباقي كله" : "لو هتنقل الوزن كله، انقل الدبل الباقي كله");
  }
  const moved = takesAllDoubles ? balance.thousandths : requestedTenths * THOUSANDTHS_PER_TENTH;
  const used = fridgeLoadThousandths(state, to.id);
  if (used + moved > FRIDGE_DOUBLE_TENTHS * THOUSANDTHS_PER_TENTH) {
    fail(`${to.name} مش هتسَع الدبل ده. أقصى حاجة 2 دبل`);
  }
  const receiptId = uid();
  state.receipts.push({
    id: receiptId,
    date: input.date,
    landId: source.landId,
    driver: "",
    fridgeId: to.id,
    doublesTenths: Math.max(1, Math.round(moved / THOUSANDTHS_PER_TENTH)),
    doublesThousandths: moved,
    kg,
    pricePerKgPiasters: source.pricePerKgPiasters,
    note: `ترحيل من ${from.name}`,
    sourceReceiptId: source.id,
    dablNo: source.dablNo || nextDablNo(state, source.landId),
  });
  state.movements.push({
    id: uid(),
    dir: "shift",
    date: input.date,
    fromFridgeId: from.id,
    toFridgeId: to.id,
    fromReceiptId: source.id,
    toReceiptId: receiptId,
    kg,
    doublesThousandths: moved,
    landId: source.landId,
  });
  return receiptId;
}

export function postLooseSale(state, input) {
  if (!isIsoDate(input.date)) fail("تاريخ البيعة غير صالح");
  if (!Array.isArray(state.looseSales)) state.looseSales = [];
  const trader = state.traders.find((item) => item.id === input.traderId);
  if (!trader) fail("اختَر البياع");
  const pay = readPayType(input);
  const paidNow = integer(input.paidNowPiasters ?? 0, "المدفوع الآن");
  if (paidNow < 0) fail("المدفوع لا يكون بالسالب");
  if (!Array.isArray(input.lines) || input.lines.length === 0) fail("اكتب كيلو البيعة");
  const seen = new Set();
  const lines = [];
  for (const row of input.lines) {
    const kg = integer(row.kg, "الكيلو");
    const boxes = integer(row.boxes ?? 0, "عدد الصناديق");
    const price = integer(row.pricePerKgPiasters, "سعر الكيلو");
    const boxPrice = integer(row.boxPricePiasters ?? 0, "سعر الصندوق");
    if (kg === 0 && boxes === 0) continue;
    if (kg < 1) fail("اكتب كيلو البيعة");
    if (price < 1) fail("سعر الكيلو لازم يكون أكتر من صفر");
    if (boxes < 0) fail("عدد الصناديق لا يكون بالسالب");
    if (boxPrice < 0) fail("سعر الصندوق لا يكون بالسالب");
    if (boxes > 0 && boxPrice < 1) fail("اكتب سعر الصندوق");
    const receipt = state.receipts.find((item) => item.id === row.receiptId);
    if (!receipt) fail("الدبل مش موجود");
    if (seen.has(receipt.id)) fail("نفس الدبل متكرر في البيعة");
    seen.add(receipt.id);
    if (kg > lotRemainingKg(state, receipt.id)) fail(`اللي في ${landTitle(state, receipt.landId)} أقل من الكيلو`);
    const goodsPiasters = kg * price;
    const boxesPiasters = boxes * (boxes > 0 ? boxPrice : 0);
    lines.push({
      receiptId: receipt.id,
      kg,
      pricePerKgPiasters: price,
      boxes,
      boxPricePiasters: boxes > 0 ? boxPrice : 0,
      goodsPiasters,
      boxesPiasters,
      totalPiasters: goodsPiasters + boxesPiasters,
    });
  }
  if (lines.length === 0) fail("اكتب كيلو البيعة");
  const goodsPiasters = lines.reduce((sum, line) => sum + line.goodsPiasters, 0);
  const boxesPiasters = lines.reduce((sum, line) => sum + line.boxesPiasters, 0);
  const laborPiasters = readLabor(input);
  if (pay.payType === "cash") {
    if (paidNow !== 0) fail("بيع الكاش يتسجل مدفوع بالكامل من غير دفعة منفصلة");
  } else if (paidNow > traderBalance(state, trader.id) + goodsPiasters + boxesPiasters + laborPiasters) {
    fail("المدفوع أكبر من اللي هيبقى على البياع");
  }
  const sale = {
    id: uid(),
    date: input.date,
    traderId: trader.id,
    payType: pay.payType,
    lines,
    goodsPiasters,
    boxesPiasters,
    laborPiasters,
    totalPiasters: goodsPiasters + boxesPiasters,
  };
  state.looseSales.push(sale);
  for (const line of sale.lines) {
    const receipt = state.receipts.find((item) => item.id === line.receiptId);
    state.movements.push({
      id: uid(),
      dir: "out",
      date: sale.date,
      fridgeId: receipt.fridgeId,
      receiptId: receipt.id,
      looseSaleId: sale.id,
      kg: line.kg,
      netKg: line.kg,
    });
  }
  releaseFinishedLots(state, sale.date, lines.map((line) => line.receiptId));
  let settlementId = null;
  if (paidNow > 0) {
    const owed = traderBalance(state, trader.id);
    state.payments.push({
      id: uid(),
      date: input.date,
      traderId: trader.id,
      amountPiasters: paidNow,
      note: "دفعة مع البيع",
    });
    settlementId = recordSettlement(state, {
      date: input.date,
      traderId: trader.id,
      owedPiasters: owed,
      paymentPiasters: paidNow,
      discountPiasters: 0,
      remainingPiasters: owed - paidNow,
    }).id;
  }
  return { ...sale, settlementId };
}

export function postExpense(state, input) {
  const receipt = state.receipts.find((item) => item.id === input.receiptId);
  if (!receipt) fail("الاستلام مش موجود");
  const expense = assertExpense(input);
  if (!expense) fail("اكتب المبلغ");
  state.expenses.push({ id: uid(), receiptId: receipt.id, ...expense });
}

export function setDayExpense(state, input) {
  const receipt = state.receipts.find((item) => item.id === input.receiptId);
  if (!receipt) fail("الاستلام مش موجود");
  if (!isIsoDate(input.date)) fail("تاريخ المصروف غير صالح");
  if (!EXPENSE_KINDS.includes(input.kind)) fail("نوع المصروف غير معروف");
  const amount = integer(input.amountPiasters, "مبلغ المصروف");
  if (amount < 0) fail("مبلغ المصروف لا يكون بالسالب");
  state.expenses = state.expenses.filter((expense) => !(
    expense.receiptId === receipt.id && expense.date === input.date && expense.kind === input.kind
  ));
  if (amount > 0) {
    state.expenses.push({
      id: uid(),
      receiptId: receipt.id,
      kind: input.kind,
      date: input.date,
      amountPiasters: amount,
    });
  }
}

function cleanLines(state, rows, exceptSaleId) {
  if (!Array.isArray(rows) || rows.length === 0) fail("حدد التلاجة والأرض");
  const seen = new Set();
  const clean = [];
  for (const row of rows) {
    const netKg = integer(row.netKg, "الصافي");
    if (netKg === 0) continue;
    if (netKg < 0) fail("الوزن لا يكون بالسالب");
    if (netKg < 1) fail("الصافي لازم يكون كيلو على الأقل");
    const receipt = state.receipts.find((item) => item.id === row.receiptId);
    if (!receipt) fail("الدبل مش موجود");
    if (seen.has(receipt.id)) fail("نفس الأرض متكررة في البيعة");
    seen.add(receipt.id);
    const available = lotRemainingKg(state, receipt.id, exceptSaleId);
    if (netKg > available) {
      fail(`اللي في ${landTitle(state, receipt.landId)} أقل من الصافي`);
    }
    clean.push({ receiptId: receipt.id, netKg });
  }
  if (clean.length === 0) fail("اكتب وزن الصافي");
  if (clean.reduce((sum, line) => sum + line.netKg, 0) < 1) fail("الصافي لازم يكون كيلو على الأقل");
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
      kg: line.netKg,
      netKg: line.netKg,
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
  if (!PAY_TYPES.includes(input.payType)) fail("الدفع كاش أو أجل");
  return { payType: input.payType, installmentCount: null };
}

function readLabor(input) {
  const labor = integer(input.laborPiasters ?? 0, "مصاريف العمالة");
  if (labor < 0) fail("مصاريف العمالة لا تكون بالسالب");
  return labor;
}

function chargedLabor(sale) {
  return sale.payType && sale.payType !== "cash" ? (sale.laborPiasters || 0) : 0;
}

// فلوس بيعة الفرط على البياع: الموز والصناديق، من غير العمالة.
export function looseDue(sale) {
  return sale.goodsPiasters + (sale.boxesPiasters || 0);
}

export function traderBalance(state, traderId) {
  let balance = 0;
  for (const sale of state.sales) {
    if (sale.traderId === traderId && sale.payType !== "cash") balance += sale.totalPiasters + chargedLabor(sale);
  }
  for (const sale of state.looseSales || []) {
    if (sale.traderId === traderId && sale.payType && sale.payType !== "cash") balance += looseDue(sale) + chargedLabor(sale);
  }
  for (const debt of state.oldDebts || []) {
    if (debt.traderId === traderId) balance += debt.amountPiasters;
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
  if (!trader) fail("اختَر البياع");
  const lines = cleanLines(state, input.lines, null);
  const netKg = lines.reduce((sum, line) => sum + line.netKg, 0);
  const money = readSaleMoney(input, netKg);
  const pay = readPayType(input);
  const laborPiasters = readLabor(input);
  const paidNow = integer(input.paidNowPiasters ?? 0, "المدفوع الآن");
  if (paidNow < 0) fail("المدفوع لا يكون بالسالب");
  if (pay.payType === "cash") {
    if (paidNow !== 0) fail("بيع الكاش يتسجل مدفوع بالكامل من غير دفعة منفصلة");
  } else if (paidNow > traderBalance(state, trader.id) + money.total + laborPiasters) {
    fail("المدفوع أكبر من اللي هيبقى على البياع");
  }
  const sale = {
    id: uid(),
    date: input.date,
    traderId: trader.id,
    payType: pay.payType,
    installmentCount: pay.installmentCount,
    pricePerKgPiasters: money.price,
    laborPiasters,
    totalPiasters: money.total,
    lines,
  };
  state.sales.push(sale);
  pushSaleMovements(state, sale);
  let settlementId = null;
  if (paidNow > 0) {
    const owed = traderBalance(state, trader.id);
    state.payments.push({
      id: uid(),
      date: input.date,
      traderId: trader.id,
      amountPiasters: paidNow,
      note: "دفعة مع البيع",
    });
    settlementId = recordSettlement(state, {
      date: input.date,
      traderId: trader.id,
      owedPiasters: owed,
      paymentPiasters: paidNow,
      discountPiasters: 0,
      remainingPiasters: owed - paidNow,
    }).id;
  }
  releaseFinishedLots(state, input.date, lines.map((line) => line.receiptId));
  return { id: sale.id, settlementId };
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
  sale.laborPiasters = readLabor(input);
  sale.totalPiasters = money.total;
  sale.lines = lines;
  state.movements = state.movements.filter((movement) => movement.saleId !== sale.id);
  pushSaleMovements(state, sale);
  releaseFinishedLots(state, sale.date, lines.map((line) => line.receiptId));
  return sale.id;
}

// فلوس كانت على البياع من قبل الدفتر. بتزوّد رصيده من غير بيع ومن غير حركة وزن.
export function postOldDebt(state, input) {
  const trader = state.traders.find((item) => item.id === input.traderId);
  if (!trader) fail("البياع مش موجود");
  const clean = cleanOldDebt(input);
  if (!Array.isArray(state.oldDebts)) state.oldDebts = [];
  const debt = { id: uid(), traderId: trader.id, ...clean };
  state.oldDebts.push(debt);
  return debt.id;
}

// التعديل والمسح مسموحين حتى لو البياع دفع بعدها: الزيادة بتبقى رصيد ليه.
export function updateOldDebt(state, debtId, input) {
  const debt = (state.oldDebts || []).find((item) => item.id === debtId);
  if (!debt) fail("المديونية مش موجودة");
  Object.assign(debt, cleanOldDebt(input));
  return debt;
}

export function removeOldDebt(state, debtId) {
  const debt = (state.oldDebts || []).find((item) => item.id === debtId);
  if (!debt) fail("المديونية مش موجودة");
  state.oldDebts = state.oldDebts.filter((item) => item.id !== debtId);
  return debt;
}

function cleanOldDebt(input) {
  if (!isIsoDate(input.date)) fail("تاريخ المديونية غير صالح");
  const amount = integer(input.amountPiasters, "مبلغ المديونية");
  if (amount < 1) fail("اكتب مبلغ المديونية");
  const note = (input.note ?? "").trim();
  if (note.length > 120) fail("الملاحظة طويلة");
  return { date: input.date, amountPiasters: amount, note };
}

export function postPayment(state, input) {
  const trader = state.traders.find((item) => item.id === input.traderId);
  if (!trader) fail("البياع مش موجود");
  if (!isIsoDate(input.date)) fail("تاريخ الدفعة غير صالح");
  const amount = integer(input.amountPiasters, "مبلغ الدفعة");
  if (amount < 1) fail("اكتب مبلغ الدفعة");
  const balance = traderBalance(state, trader.id);
  if (amount > balance) fail("الدفعة أكبر من المتبقي على البياع");
  const note = (input.note ?? "").trim();
  if (note.length > 120) fail("الملاحظة طويلة");
  state.payments.push({
    id: uid(),
    date: input.date,
    traderId: trader.id,
    amountPiasters: amount,
    note,
  });
  return recordSettlement(state, {
    date: input.date,
    traderId: trader.id,
    owedPiasters: balance,
    paymentPiasters: amount,
    discountPiasters: 0,
    remainingPiasters: balance - amount,
  }).id;
}

export function postDiscount(state, input) {
  const trader = state.traders.find((item) => item.id === input.traderId);
  if (!trader) fail("البياع مش موجود");
  if (!isIsoDate(input.date)) fail("تاريخ الخصم غير صالح");
  const amount = integer(input.amountPiasters, "مبلغ الخصم");
  if (amount < 1) fail("اكتب مبلغ الخصم");
  const balance = traderBalance(state, trader.id);
  if (amount > balance) fail("الخصم أكبر من المتبقي على البياع");
  const note = (input.note ?? "").trim();
  if (note.length > 120) fail("الملاحظة طويلة");
  state.discounts.push({
    id: uid(),
    date: input.date,
    traderId: trader.id,
    amountPiasters: amount,
    note,
  });
  return recordSettlement(state, {
    date: input.date,
    traderId: trader.id,
    owedPiasters: balance,
    paymentPiasters: 0,
    discountPiasters: amount,
    remainingPiasters: balance - amount,
  }).id;
}

export function settleTrader(state, input) {
  const trader = state.traders.find((item) => item.id === input.traderId);
  if (!trader) fail("البياع مش موجود");
  if (!isIsoDate(input.date)) fail("تاريخ التصفية غير صالح");
  const balance = traderBalance(state, trader.id);
  if (balance <= 0) fail("البياع مش عليه فلوس");
  const discount = integer(input.discountPiasters ?? 0, "مبلغ الخصم");
  if (discount < 0) fail("الخصم لا يكون بالسالب");
  if (discount > balance) fail("الخصم أكبر من المتبقي على البياع");
  const payment = input.payAll
    ? balance - discount
    : integer(input.paymentPiasters ?? 0, "مبلغ الدفعة");
  if (!input.payAll && payment < 0) fail("الدفعة لا تكون بالسالب");
  if (payment + discount > balance) fail("الدفعة والخصم أكبر من المتبقي على البياع");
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
  const settlement = recordSettlement(state, {
    date: input.date,
    traderId: trader.id,
    owedPiasters: balance,
    paymentPiasters: payment,
    discountPiasters: discount,
    remainingPiasters: remaining,
  });
  return { payment, discount, remaining, cleared: remaining === 0, settlementId: settlement.id };
}

function recordSettlement(state, input) {
  if (!Array.isArray(state.settlements)) state.settlements = [];
  const settlement = {
    id: uid(),
    date: input.date,
    traderId: input.traderId,
    owedPiasters: input.owedPiasters,
    paymentPiasters: input.paymentPiasters,
    discountPiasters: input.discountPiasters,
    remainingPiasters: input.remainingPiasters,
  };
  state.settlements.push(settlement);
  return settlement;
}

export function weightBooks(state) {
  let inbound = 0;
  let outbound = 0;
  let shifted = 0;
  for (const movement of state.movements) {
    if (movement.dir === "in") inbound += movement.kg;
    else if (movement.dir === "shift") shifted += movement.kg;
    else if (movement.dir === "out") outbound += movement.kg;
  }
  const onHand = state.fridges.reduce((sum, fridge) => sum + fridgeRemainingKg(state, fridge.id), 0);
  const problems = [];
  const receiptKg = state.receipts.reduce((sum, receipt) => sum + receipt.kg, 0);
  if (inbound !== receiptKg - shifted) problems.push("أذون الاستلام لا تساوي وزن الدخول");
  if (inbound !== outbound + onHand) problems.push("الداخل لا يساوي الخارج زائد الموجود");
  for (const receipt of state.receipts) {
    if (lotRemainingKg(state, receipt.id) < 0) problems.push(`وزن ${landTitle(state, receipt.landId)} بالسالب`);
  }
  return { ok: problems.length === 0, inbound, outbound, onHand, problems };
}

export function expenseDays(state) {
  const days = new Map();
  for (const expense of state.expenses) {
    if (!days.has(expense.date)) {
      const bucket = { date: expense.date, total: 0 };
      for (const kind of EXPENSE_KINDS) bucket[kind] = 0;
      days.set(expense.date, bucket);
    }
    const bucket = days.get(expense.date);
    if (bucket[expense.kind] == null) bucket[expense.kind] = 0;
    bucket[expense.kind] += expense.amountPiasters;
    bucket.total += expense.amountPiasters;
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function commissionPiasters(basePiasters, tenths) {
  if (!Number.isInteger(basePiasters) || !Number.isInteger(tenths) || tenths <= 0 || basePiasters <= 0) return 0;
  const product = basePiasters * tenths;
  const whole = Math.trunc(product / 1000);
  const rest = product % 1000;
  return rest >= 500 ? whole + 1 : whole;
}

export function dablDayInvoice(state, receiptId, date) {
  const receipt = state.receipts.find((item) => item.id === receiptId);
  if (!receipt || !isIsoDate(date)) return null;
  const groups = new Map();
  const addKilos = (price, kg) => {
    if (kg < 1 || price < 1) return;
    groups.set(price, (groups.get(price) || 0) + kg);
  };
  for (const sale of state.sales) {
    if (sale.date !== date) continue;
    for (const line of sale.lines) {
      if (line.receiptId === receiptId) addKilos(sale.pricePerKgPiasters, line.netKg);
    }
  }
  for (const loose of state.looseSales || []) {
    if (loose.date !== date) continue;
    for (const line of loose.lines) {
      if (line.receiptId === receiptId) addKilos(line.pricePerKgPiasters, line.kg);
    }
  }
  const lines = [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([price, kg]) => ({ kg, pricePerKgPiasters: price, totalPiasters: kg * price }));
  const basePiasters = lines.reduce((sum, line) => sum + line.totalPiasters, 0);
  const expenses = EXPENSE_KINDS.map((kind) => ({
    kind,
    amountPiasters: state.expenses
      .filter((expense) => expense.receiptId === receiptId && expense.date === date && expense.kind === kind)
      .reduce((sum, expense) => sum + expense.amountPiasters, 0),
  }));
  const expensePiasters = expenses.reduce((sum, expense) => sum + expense.amountPiasters, 0);
  const sheet = (state.daySheets || []).find((item) => item.receiptId === receiptId && item.date === date);
  const commissionTenths = sheet?.commissionTenths || 0;
  const commission = commissionPiasters(basePiasters, commissionTenths);
  const deductionPiasters = expensePiasters + commission;
  return {
    receipt,
    lines,
    basePiasters,
    expenses,
    expensePiasters,
    commissionTenths,
    commissionPiasters: commission,
    deductionPiasters,
    netPiasters: basePiasters - deductionPiasters,
  };
}

export function setDayCommission(state, receiptId, date, tenths) {
  if (!isIsoDate(date)) fail("تاريخ الفاتورة غير صالح");
  const receipt = state.receipts.find((item) => item.id === receiptId);
  if (!receipt) fail("الدبل مش موجود");
  if (!Number.isInteger(tenths) || tenths < 0 || tenths > 1000) fail("العمولة من 0 إلى 100");
  if (!Array.isArray(state.daySheets)) state.daySheets = [];
  let sheet = state.daySheets.find((item) => item.receiptId === receiptId && item.date === date);
  if (!sheet) {
    sheet = { id: uid(), receiptId, date, commissionTenths: tenths };
    state.daySheets.push(sheet);
  } else sheet.commissionTenths = tenths;
  return sheet;
}

export function receiptExpenseDays(state, receiptId) {
  return [...new Set(
    state.expenses.filter((expense) => expense.receiptId === receiptId).map((expense) => expense.date),
  )].sort();
}

function receiptRoot(state, receipt) {
  const byId = new Map(state.receipts.map((item) => [item.id, item]));
  const seen = new Set();
  let current = receipt;
  while (current?.sourceReceiptId && !seen.has(current.id)) {
    seen.add(current.id);
    const source = byId.get(current.sourceReceiptId);
    if (!source) break;
    current = source;
  }
  return current;
}

export function landStory(state, landId) {
  const land = landById(state, landId);
  if (!land) return null;
  const originals = state.receipts
    .filter((receipt) => receipt.landId === landId && !receipt.sourceReceiptId)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.dablNo || 0) - (b.dablNo || 0));
  const loads = [];
  const seen = new Set();
  for (const receipt of originals) {
    if (seen.has(receipt.id)) continue;
    const batch = receipt.receiveBatchId || "";
    const mates = batch
      ? originals.filter((item) => item.receiveBatchId === batch)
      : [receipt];
    mates.forEach((item) => seen.add(item.id));
    const parts = mates.map((item) => loadPart(state, item));
    const first = parts[0];
    const sameFridge = parts.every((part) => part.fridgeName === first.fridgeName);
    const samePrice = parts.every((part) => part.pricePerKgPiasters === first.pricePerKgPiasters);
    loads.push({
      receiptId: first.receiptId,
      date: first.date,
      dablNo: first.dablNo,
      dablNos: parts.map((part) => part.dablNo),
      parts,
      doublesThousandths: parts.reduce((sum, part) => sum + part.doublesThousandths, 0),
      kg: parts.reduce((sum, part) => sum + part.kg, 0),
      pricePerKgPiasters: samePrice ? first.pricePerKgPiasters : null,
      fridgeName: sameFridge ? first.fridgeName : parts.map((part) => part.fridgeName).filter(Boolean).join(" · "),
      driver: first.driver,
      expenses: parts.flatMap((part) => part.expenses).sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind)),
    });
  }
  return { landId: land.id, name: land.name, size: land.size || "", count: new Set(originals.map((receipt) => receipt.dablNo).filter((no) => no > 0)).size, loads };
}

function loadPart(state, receipt) {
  const ids = new Set(state.receipts.filter((item) => receiptRoot(state, item)?.id === receipt.id).map((item) => item.id));
  const fridge = state.fridges.find((item) => item.id === receipt.fridgeId);
  const expenses = state.expenses
    .filter((expense) => ids.has(expense.receiptId))
    .map((expense) => ({ kind: expense.kind, date: expense.date, amountPiasters: expense.amountPiasters }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
  return {
    receiptId: receipt.id,
    date: receipt.date,
    dablNo: receipt.dablNo,
    doublesThousandths: receiptDoubles(receipt),
    kg: receipt.kg,
    pricePerKgPiasters: receipt.pricePerKgPiasters,
    fridgeName: fridge ? fridge.name : "",
    driver: receipt.driver || "",
    expenses,
  };
}

function splitReceipt(state, receipt) {
  if (!receipt) return false;
  if (receipt.splitRootId) return true;
  return state.receipts.some((item) => item.splitRootId === receipt.id);
}

export function fridgeStory(state, fridgeId) {
  const fridge = state.fridges.find((item) => item.id === fridgeId);
  if (!fridge) return [];
  const events = [];
  for (const receipt of state.receipts) {
    if (receipt.fridgeId !== fridgeId || receipt.sourceReceiptId) continue;
    events.push({
      date: receipt.date,
      sort: 1,
      kind: "in",
      receiptId: receipt.id,
      land: landTitle(state, receipt.landId),
      dablNo: receipt.dablNo,
      splitPart: splitReceipt(state, receipt),
      kg: receipt.kg,
      doublesThousandths: receiptDoubles(receipt),
    });
  }
  for (const movement of state.movements) {
    if (movement.dir !== "shift") continue;
    const otherId = movement.fromFridgeId === fridgeId ? movement.toFridgeId : movement.fromFridgeId;
    if (movement.fromFridgeId !== fridgeId && movement.toFridgeId !== fridgeId) continue;
    const other = state.fridges.find((item) => item.id === otherId);
    const receiptId = movement.fromFridgeId === fridgeId ? movement.fromReceiptId : movement.toReceiptId;
    const receipt = state.receipts.find((item) => item.id === receiptId);
    events.push({
      date: movement.date,
      sort: 2,
      kind: movement.fromFridgeId === fridgeId ? "shift-out" : "shift-in",
      receiptId,
      land: landTitle(state, movement.landId),
      dablNo: receipt?.dablNo,
      splitPart: splitReceipt(state, receipt),
      kg: movement.kg,
      doublesThousandths: movement.doublesThousandths,
      otherName: other ? other.name : "",
    });
  }
  for (const sale of state.sales) {
    const trader = state.traders.find((item) => item.id === sale.traderId);
    for (const line of sale.lines) {
      const receipt = state.receipts.find((item) => item.id === line.receiptId);
      if (!receipt || receipt.fridgeId !== fridgeId) continue;
      events.push({
        date: sale.date,
        sort: 3,
        kind: "out",
        saleId: sale.id,
        receiptId: receipt.id,
        land: landTitle(state, receipt.landId),
        dablNo: receipt.dablNo,
        splitPart: splitReceipt(state, receipt),
        traderName: trader ? trader.name : "",
        netKg: line.netKg,
      });
    }
  }
  for (const loose of state.looseSales || []) {
    for (const line of loose.lines) {
      const receipt = state.receipts.find((item) => item.id === line.receiptId);
      if (!receipt || receipt.fridgeId !== fridgeId) continue;
      events.push({
        date: loose.date,
        sort: 4,
        kind: "loose",
        receiptId: receipt.id,
        land: landTitle(state, receipt.landId),
        dablNo: receipt.dablNo,
        splitPart: splitReceipt(state, receipt),
        kg: line.kg,
        totalPiasters: line.goodsPiasters,
      });
    }
  }
  for (const movement of state.movements) {
    if (!movement.clearId || movement.fridgeId !== fridgeId) continue;
    const receipt = state.receipts.find((item) => item.id === movement.receiptId);
    events.push({
      date: movement.date,
      sort: 5,
      kind: "clear",
      receiptId: movement.receiptId,
      land: landTitle(state, receipt?.landId),
      dablNo: receipt?.dablNo,
      splitPart: splitReceipt(state, receipt),
      kg: movement.kg,
      doublesThousandths: movement.doublesThousandths,
    });
  }
  for (const movement of state.movements) {
    if (!movement.finishId || movement.fridgeId !== fridgeId) continue;
    const receipt = state.receipts.find((item) => item.id === movement.receiptId);
    events.push({
      date: movement.date,
      sort: 6,
      kind: "finish",
      receiptId: movement.receiptId,
      land: landTitle(state, receipt?.landId),
      dablNo: receipt?.dablNo,
      splitPart: splitReceipt(state, receipt),
      kg: movement.kg,
      doublesThousandths: movement.doublesThousandths,
    });
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || a.sort - b.sort || a.receiptId.localeCompare(b.receiptId));
  const days = [];
  let day = null;
  for (const event of events) {
    if (!day || day.date !== event.date) {
      day = { date: event.date, events: [], endKg: 0, endThousandths: 0, lands: [] };
      days.push(day);
    }
    day.events.push(event);
    const present = state.receipts.filter((receipt) => receipt.fridgeId === fridgeId && receipt.date <= day.date);
    day.lands = present.flatMap((receipt) => {
      const balance = lotBalance(state, receipt.id, null, day.date);
      if (balance.kg <= 0) return [];
      return [{ land: landTitle(state, receipt.landId), dablNo: receipt.dablNo, splitPart: splitReceipt(state, receipt), kg: balance.kg, thousandths: balance.thousandths }];
    });
    day.endKg = day.lands.reduce((sum, land) => sum + land.kg, 0);
    day.endThousandths = day.lands.reduce((sum, land) => sum + land.thousandths, 0);
  }
  return days;
}

export function demoState() {
  const next = createState();
  const first = addFridge(next, "تلاجة ١");
  const second = addFridge(next, "تلاجة ٢");
  addFridge(next, "تلاجة ٣");
  const duwekLand = addLand(next, {
    supplierId: addSupplier(next, { name: "الدويك", phone: "01000000011" }).id,
    name: "الدويك",
    size: "12 فدان",
  });
  const sahelLand = addLand(next, {
    supplierId: addSupplier(next, { name: "الساحل", phone: "01000000012" }).id,
    name: "الساحل",
    size: "8 فدان",
  });
  const wadiLand = addLand(next, {
    supplierId: addSupplier(next, { name: "الوادي", phone: "01000000013" }).id,
    name: "الوادي",
    size: "15 فدان",
  });
  const anwar = addTrader(next, { name: "محل الأنوار", phone: "01000000001" });
  const baraka = addTrader(next, { name: "محل البركة", phone: "01000000002" });
  const nile = addTrader(next, { name: "محل النيل", phone: "01000000003" });
  const pounds = (value) => value * 100;
  const duwek = postReceipt(next, {
    date: "2026-12-01",
    landId: duwekLand.id,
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
    landId: sahelLand.id,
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
    landId: wadiLand.id,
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
    lines: [{ receiptId: duwek, netKg: 40 }],
  });
  postSale(next, {
    date: "2026-12-03",
    traderId: baraka.id,
    payType: "credit",
    pricePerKgPiasters: pounds(20),
    paidNowPiasters: pounds(1000),
    lines: [{ receiptId: duwek, netKg: 100 }],
  });
  postSale(next, {
    date: "2026-12-03",
    traderId: nile.id,
    payType: "credit",
    pricePerKgPiasters: pounds(20),
    paidNowPiasters: 0,
    lines: [{ receiptId: sahel, netKg: 80 }],
  });
  postDiscount(next, {
    date: "2026-12-03",
    traderId: nile.id,
    amountPiasters: pounds(50),
    note: "خصم تصفية",
  });
  return next;
}
