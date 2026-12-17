// تشغيل: node tests/fuel-report-calc.test.js
const assert = require("assert");
const R = require("../fuel-report-calc.js");
let passed = 0, failed = 0;
function t(name, fn) { try { fn(); passed++; console.log("  ✓ " + name); } catch (e) { failed++; console.log("  ✗ " + name + "\n    " + e.message); } }

const at = (y, m, d, h = 12, mi = 0, s = 0, ms = 0) => new Date(y, m - 1, d, h, mi, s, ms);
const rd = (id, tankId, date, deltaL, by = "علي") => ({ id, tankId, tankName: tankId === "boiler1" ? "الخزان 3" : "الخزان 4", createdAt: date, deltaL, createdBy: by });

console.log("تقرير صرف الكاز");
t("تاريخ البداية والنهاية ضمن الفترة، وما خارجها لا يُحتسب", () => {
  const rs = [
    rd("a", "boiler1", at(2026, 11, 30, 23, 59, 59, 999), -50),    // قبل الفترة
    rd("b", "boiler1", at(2026, 12, 1, 0, 0, 0, 0), -100),         // أول لحظة من يوم البداية
    rd("c", "boiler2", at(2026, 12, 17, 23, 59, 59, 999), -200),   // آخر لحظة من يوم النهاية
    rd("d", "boiler1", at(2026, 12, 18, 0, 0, 0, 0), -400)         // بعد الفترة
  ];
  const r = R.build(rs, { fromStr: "2026-12-01", toStr: "2026-12-17", tankIds: R.BOILER_IDS });
  assert.deepStrictEqual(r.ops.map(o => o.id), ["b", "c"]);
  assert.strictEqual(r.total, 300); assert.strictEqual(r.count, 2); assert.strictEqual(r.days, 17);
});
t("التوريد (زيادة) والقراءة الأولى بلا سابق لا تُحسب صرفاً", () => {
  const rs = [rd("a", "boiler1", at(2026, 12, 2), 500), rd("b", "boiler1", at(2026, 12, 3), null), rd("c", "boiler1", at(2026, 12, 4), -80)];
  const r = R.build(rs, { fromStr: "2026-12-01", toStr: "2026-12-10", tankIds: R.BOILER_IDS });
  assert.strictEqual(r.total, 80); assert.strictEqual(r.notes.supplyReadings, 1); assert.strictEqual(r.notes.unknownDelta, 1);
});
t("دقة الكسور العشرية: 0.1+0.2 = 0.3 تماماً", () => {
  const rs = [rd("a", "boiler1", at(2026, 12, 1), -0.1), rd("b", "boiler1", at(2026, 12, 1, 13), -0.2), rd("c", "boiler2", at(2026, 12, 2), -0.7)];
  const r = R.build(rs, { fromStr: "2026-12-01", toStr: "2026-12-02", tankIds: null });
  assert.strictEqual(r.total, 1); assert.strictEqual(r.byDay[0].qty, 0.3);
});
t("مجموع الأيام = مجموع البويلرات = المجموع النهائي = مجموع التفاصيل", () => {
  const rs = [];
  for (let i = 0; i < 40; i++) rs.push(rd("r" + i, i % 3 ? "boiler1" : "boiler2", at(2026, 12, 1 + (i % 10), 8 + (i % 9)), -(i * 7.3 + 1.1)));
  const r = R.build(rs, { fromStr: "2026-12-01", toStr: "2026-12-10", tankIds: R.BOILER_IDS });
  const sum = a => Math.round(a.reduce((s, x) => s + Math.round(x * 10), 0)) / 10;
  assert.strictEqual(sum(r.byDay.map(x => x.qty)), r.total);
  assert.strictEqual(sum(r.byTank.map(x => x.qty)), r.total);
  assert.strictEqual(sum(r.ops.map(x => x.qty)), r.total);
  assert.strictEqual(r.byDay.reduce((s, x) => s + x.count, 0), r.count);
});
t("فترة بلا عمليات: أصفار بلا أخطاء", () => {
  const r = R.build([], { fromStr: "2026-12-01", toStr: "2026-12-17", tankIds: R.BOILER_IDS });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.total, 0); assert.strictEqual(r.count, 0);
  assert.deepStrictEqual(r.byDay, []); assert.strictEqual(r.avgPerDay, 0);
});
t("فلتر الخزانات: البويلرات فقط", () => {
  const rs = [rd("a", "boiler1", at(2026, 12, 2), -10), rd("g", "hospitalGenerator", at(2026, 12, 2), -999), rd("b", "boiler2", at(2026, 12, 2), -5)];
  assert.strictEqual(R.build(rs, { fromStr: "2026-12-01", toStr: "2026-12-05", tankIds: R.BOILER_IDS }).total, 15);
  assert.strictEqual(R.build(rs, { fromStr: "2026-12-01", toStr: "2026-12-05", tankIds: null }).total, 1014);
});
t("حساب التغيّر من الكمية السابقة إن غاب deltaL", () => {
  const r = R.build([{ id: "x", tankId: "boiler1", createdAt: at(2026, 12, 2), volumeL: 700, prevVolumeL: 1000 }], { fromStr: "2026-12-01", toStr: "2026-12-05", tankIds: null });
  assert.strictEqual(r.total, 300);
});
t("المتوسط اليومي على كل أيام الفترة", () => {
  const r = R.build([rd("a", "boiler1", at(2026, 12, 1), -170)], { fromStr: "2026-12-01", toStr: "2026-12-10", tankIds: null });
  assert.strictEqual(r.avgPerDay, 17); assert.strictEqual(r.activeDays, 1);
});
t("تواريخ غير صحيحة ومقلوبة تُرفض", () => {
  assert.strictEqual(R.build([], { fromStr: "2026-12-17", toStr: "2026-12-01" }).ok, false);
  assert.strictEqual(R.build([], { fromStr: "", toStr: "2026-12-01" }).ok, false);
  assert.strictEqual(R.build([], { fromStr: "2026-02-30", toStr: "2026-03-01" }).ok, false);
});
t("يوم واحد (من = إلى) صحيح", () => {
  const r = R.build([rd("a", "boiler1", at(2026, 12, 5, 0, 0), -10)], { fromStr: "2026-12-05", toStr: "2026-12-05", tankIds: null });
  assert.strictEqual(r.days, 1); assert.strictEqual(r.total, 10);
});
t("يقبل طوابع Firestore (seconds / toDate)", () => {
  const d = at(2026, 12, 3);
  const r = R.build([
    { id: "1", tankId: "boiler1", createdAt: { seconds: Math.floor(d.getTime() / 1000) }, deltaL: -5 },
    { id: "2", tankId: "boiler1", createdAt: { toDate: () => d }, deltaL: -6 }
  ], { fromStr: "2026-12-01", toStr: "2026-12-05", tankIds: null });
  assert.strictEqual(r.total, 11);
});
t("ترتيب العمليات حسب التاريخ تصاعدياً واسم المسجِّل محفوظ", () => {
  const r = R.build([rd("b", "boiler1", at(2026, 12, 4), -1, "سارة"), rd("a", "boiler1", at(2026, 12, 2), -1, "علي")], { fromStr: "2026-12-01", toStr: "2026-12-05", tankIds: null });
  assert.deepStrictEqual(r.ops.map(o => o.id), ["a", "b"]); assert.strictEqual(r.ops[1].by, "سارة");
});
console.log("\nالنتيجة: " + passed + " نجح، " + failed + " فشل");
process.exit(failed ? 1 : 0);
