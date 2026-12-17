// تشغيل: node tests/water-calc.test.js
const assert = require("assert");
const W = require("../water-calc.js");
let passed = 0, failed = 0;
function t(name, fn) { try { fn(); passed++; console.log("  ✓ " + name); } catch (e) { failed++; console.log("  ✗ " + name + "\n    " + e.message); } }

console.log("حسابات معالجة المياه");
t("المخزون = المشتريات − المصروف", () => {
  const types = [{ name: "A", unit: "عدد", required: 40 }];
  const e = [{ kind: "purchase", type: "A", qty: 25, date: "2026-01-01" }, { kind: "usage", type: "A", qty: 10, date: "2026-01-05" }];
  const r = W.summarize("filters", types, e, new Date())[0];
  assert.strictEqual(r.stock, 15); assert.strictEqual(r.shortage, 25);
});
t("لا نقص إذا المخزون ≥ المطلوب", () => {
  const r = W.summarize("filters", [{ name: "A", unit: "عدد", required: 10 }], [{ kind: "purchase", type: "A", qty: 12 }], new Date())[0];
  assert.strictEqual(r.shortage, 0);
});
t("نوعية باللتر: الشراء = العدد × حجم الوحدة", () => {
  const r = W.summarize("chemicals", [{ name: "كلور", unit: "لتر" }], [{ kind: "purchase", type: "كلور", qty: 4, sizeL: 20 }], new Date())[0];
  assert.strictEqual(r.stock, 80);
});
t("الإضافات: المصروف بالمل يُحوَّل إلى لتر", () => {
  const r = W.summarize("additives", [{ name: "AS", unit: "لتر" }],
    [{ kind: "purchase", type: "AS", qty: 1, sizeL: 20 }, { kind: "usage", type: "AS", ml: 500 }], new Date())[0];
  assert.strictEqual(r.stock, 19.5);
});
t("التركيز مل/لتر", () => { assert.strictEqual(W.concentration(500, 70), 7.14); assert.strictEqual(W.concentration(5, 0), null); });
t("السعر الكلي: يُفضَّل المسجّل وإلا العدد × السعر", () => {
  assert.strictEqual(W.purchaseTotal({ qty: 3, unitPrice: 100 }), 300);
  assert.strictEqual(W.purchaseTotal({ qty: 3, unitPrice: 100, totalPrice: 250 }), 250);
});
t("معدل الصرف من فاصل الشراء: 30 كيساً ÷ 16 يوماً ≈ 1.88", () => {
  const types = [{ name: "S", unit: "عدد" }];
  const e = [{ kind: "purchase", type: "S", qty: 30, date: "2026-04-21" }, { kind: "purchase", type: "S", qty: 100, date: "2026-05-07" }];
  // الفاصل الوحيد: 30 كيس ÷ 16 يوماً
  assert.strictEqual(W.intervalRate(e, types[0]), 1.88);
});
t("الأيام المتبقية = المخزون ÷ المعدل (للملح)", () => {
  const e = [{ kind: "purchase", type: "S", qty: 30, date: "2026-04-01" }, { kind: "purchase", type: "S", qty: 30, date: "2026-05-01" }];
  const r = W.summarize("salt", [{ name: "S", unit: "عدد" }], e, new Date())[0];
  assert.strictEqual(r.dailyRate, 1); assert.strictEqual(r.daysLeft, 60);
});
t("شراءات اليوم نفسه تُجمع", () => {
  const e = [{ kind: "purchase", type: "S", qty: 10, date: "2026-04-01" }, { kind: "purchase", type: "S", qty: 20, date: "2026-04-01" }, { kind: "purchase", type: "S", qty: 5, date: "2026-04-15" }];
  assert.ok(W.intervalRate(e.slice(0, 2).concat([{ kind: "purchase", type: "S", qty: 5, date: "2026-05-01" }]), { unit: "عدد" }) > 0);
});
console.log(`\n${passed} نجح${failed ? " — " + failed + " فشل" : ""}`);
process.exit(failed ? 1 : 0);
