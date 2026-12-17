// تشغيل: node tests/tasks-calc.test.js
const assert = require("assert");
const C = require("../tasks-calc.js");
let passed = 0, failed = 0;
function t(name, fn) { try { fn(); passed++; console.log("  ✓ " + name); } catch (e) { failed++; console.log("  ✗ " + name + "\n    " + e.message); } }
const TODAY = "2026-12-17";
const ts = (iso) => ({ seconds: Math.floor(new Date(iso + "T12:00:00").getTime() / 1000) });
const mk = (o) => Object.assign({ id: Math.random().toString(36).slice(2), engineer: "م. علي", text: "مهمة", status: "pending", createdAt: ts("2026-12-10") }, o);

console.log("لوحة المهام");
t("المهام القديمة (بلا حقول جديدة) تعمل: أولوية متوسطة وحالة قيد التنفيذ", () => {
  const old = { status: "pending", text: "x", createdAt: ts("2026-12-01") };
  assert.strictEqual(C.prio(old), "medium"); assert.strictEqual(C.status(old), "pending"); assert.strictEqual(C.isOverdue(old, TODAY), false);
});
t("الإحصائيات: الإجمالي/قيد التنفيذ/المكتملة/المتأخرة/المؤجلة", () => {
  const L = [mk({}), mk({ dueDate: "2026-12-15" }), mk({ dueDate: "2026-12-20" }), mk({ status: "completed" }), mk({ status: "deferred" }), mk({ status: "deferred", dueDate: "2026-01-01" })];
  const s = C.stats(L, TODAY);
  assert.deepStrictEqual(s, { total: 6, pending: 3, completed: 1, overdue: 1, deferred: 2 });
});
t("المتأخرة: فقط قيد التنفيذ وموعدها قبل اليوم (اليوم نفسه ليس تأخيراً)", () => {
  assert.strictEqual(C.isOverdue(mk({ dueDate: "2026-12-17" }), TODAY), false);
  assert.strictEqual(C.isOverdue(mk({ dueDate: "2026-12-16" }), TODAY), true);
  assert.strictEqual(C.isOverdue(mk({ dueDate: "2026-12-16", status: "completed" }), TODAY), false);
  assert.strictEqual(C.isOverdue(mk({ dueDate: "2026-12-16", status: "deferred" }), TODAY), false);
});
t("التبويب الافتراضي يخفي المكتملة ويعرض المؤجلة", () => {
  const L = [mk({}), mk({ status: "completed" }), mk({ status: "deferred" })];
  const r = C.filter(L, { tab: "all" }, TODAY);
  assert.strictEqual(r.length, 2); assert.ok(r.every(x => x.status !== "completed"));
  assert.strictEqual(C.filter(L, { tab: "completed" }, TODAY).length, 1);
  assert.strictEqual(C.filter(L, { tab: "deferred" }, TODAY).length, 1);
  assert.strictEqual(C.filter(L, { tab: "pending" }, TODAY).length, 1);
});
t("عدّادات التبويبات", () => {
  const L = [mk({}), mk({ dueDate: "2026-12-01" }), mk({ status: "completed" }), mk({ status: "deferred" })];
  assert.deepStrictEqual(C.counts(L, TODAY), { all: 3, pending: 2, completed: 1, deferred: 1, overdue: 1 });
});
t("البحث والتصفية بالأولوية", () => {
  const L = [mk({ text: "تصليح المصعد", priority: "high" }), mk({ text: "شراء كابلات", priority: "low" }), mk({ text: "فحص المصعد" })];
  assert.strictEqual(C.filter(L, { tab: "all", q: "المصعد" }, TODAY).length, 2);
  assert.strictEqual(C.filter(L, { tab: "all", priority: "high" }, TODAY).length, 1);
  assert.strictEqual(C.filter(L, { tab: "all", priority: "medium" }, TODAY).length, 1);
  assert.strictEqual(C.filter(L, { tab: "all", q: "  " }, TODAY).length, 3);
});
t("الترتيب: المثبّتة أولاً ثم الأحدث، والعكس", () => {
  const a = mk({ text: "a", createdAt: ts("2026-12-01") }), b = mk({ text: "b", createdAt: ts("2026-12-05") }), c = mk({ text: "c", createdAt: ts("2026-12-03"), pinned: true });
  assert.deepStrictEqual(C.sort([a, b, c], { sort: "created", dir: "desc" }).map(x => x.text), ["c", "b", "a"]);
  assert.deepStrictEqual(C.sort([a, b, c], { sort: "created", dir: "asc" }).map(x => x.text), ["c", "a", "b"]);
});
t("الترتيب بموعد الإنجاز: بلا موعد بالأسفل دائماً", () => {
  const a = mk({ text: "a", dueDate: "2026-12-20" }), b = mk({ text: "b" }), c = mk({ text: "c", dueDate: "2026-12-18" });
  assert.deepStrictEqual(C.sort([a, b, c], { sort: "due", dir: "asc" }).map(x => x.text), ["c", "a", "b"]);
  assert.deepStrictEqual(C.sort([a, b, c], { sort: "due", dir: "desc" }).map(x => x.text), ["a", "c", "b"]);
});
t("الأيام منذ الإضافة وأيام التأخير", () => {
  const now = new Date("2026-12-17T10:00:00").getTime();
  assert.strictEqual(C.daysSince(mk({ createdAt: ts("2026-12-10") }), now), 7);
  assert.strictEqual(C.daysSince(mk({ createdAt: ts("2026-12-17") }), now), 0);
  assert.strictEqual(C.daysSince(mk({ createdAt: null }), now), 0);
  assert.strictEqual(C.overdueDays(mk({ dueDate: "2026-12-14" }), TODAY), 3);
});
t("السجل: مهمة قديمة بلا سجل تحصل على سطر إنشاء وإنجاز مشتقّين", () => {
  const h = C.history(mk({ status: "completed", createdAt: ts("2026-12-01"), completedAt: ts("2026-12-05") }));
  assert.strictEqual(h.length, 2); assert.strictEqual(h[0].text, "تم الإنجاز"); assert.strictEqual(h[1].act, "create");
});
t("السجل المحفوظ يُدمج ولا يُكرَّر الإنشاء", () => {
  const h = C.history(mk({ history: [{ at: 5, act: "create", text: "إنشاء" }, { at: 9, act: "edit", text: "تعديل" }] }));
  assert.deepStrictEqual(h.map(x => x.act), ["edit", "create"]);
});
console.log("\nنجح " + passed + " / فشل " + failed); process.exit(failed ? 1 : 0);
