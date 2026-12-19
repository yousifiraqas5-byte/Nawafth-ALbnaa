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
  assert.deepStrictEqual(C.counts(L, TODAY), { all: 3, pending: 2, completed: 1, deferred: 1, overdue: 1, inquiry: 0 });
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

console.log("\nإجراءات المهندس (إنجاز / ملاحظة / إنجاز مع ملاحظة)");
t("المهمة القديمة بلا wf تُعرض «جديدة» والمكتملة «مكتملة»", () => {
  assert.strictEqual(C.wf(mk({})), "new"); assert.strictEqual(C.wf(mk({ wf: "inprogress" })), "inprogress");
  assert.strictEqual(C.wf(mk({ wf: "waiting" })), "waiting"); assert.strictEqual(C.wf(mk({ status: "completed" })), "completed");
  assert.strictEqual(C.wf(mk({ wf: "garbage" })), "new");
});
t("إنجاز: يغيّر الحالة لمكتملة ويسجّل اسم المهندس والوقت", () => {
  const r = C.buildAction(mk({}), "done", { by: "م. علي", byUid: "u1", at: 1000 });
  assert.ok(!r.error); assert.strictEqual(r.fields.status, "completed"); assert.strictEqual(r.fields.wf, "completed");
  assert.strictEqual(r.fields.completedBy, "م. علي"); assert.strictEqual(r.entry.at, 1000); assert.strictEqual(r.entry.by, "م. علي"); assert.strictEqual(r.entry.act, "done");
  assert.strictEqual(r.fields.lastUpdate.by, "م. علي"); assert.ok(r.notify.title.indexOf("إنجاز") !== -1);
});
t("ملاحظة: لا تغيّر الحالة، وتحفظ الاسم والوقت، والنص إلزامي", () => {
  const r = C.buildAction(mk({}), "note", { by: "م. علي", note: "بانتظار قطع الغيار", at: 5 });
  assert.ok(!r.error); assert.strictEqual(r.fields.status, undefined); assert.strictEqual(r.fields.wf, undefined);
  assert.strictEqual(r.entry.act, "note"); assert.strictEqual(r.entry.text, "بانتظار قطع الغيار");
  assert.ok(C.buildAction(mk({}), "note", { by: "م. علي", note: "   " }).error);
});
t("ملاحظة مع تغيير المسار إلى «بانتظار إجراء» أو «قيد التنفيذ» فقط", () => {
  assert.strictEqual(C.buildAction(mk({}), "note", { by: "a", note: "x", wf: "waiting" }).fields.wf, "waiting");
  assert.strictEqual(C.buildAction(mk({}), "note", { by: "a", note: "x", wf: "inprogress" }).fields.wf, "inprogress");
  assert.strictEqual(C.buildAction(mk({}), "note", { by: "a", note: "x", wf: "completed" }).fields.wf, undefined);
  assert.strictEqual(C.buildAction(mk({ status: "completed" }), "note", { by: "a", note: "x", wf: "waiting" }).fields.wf, undefined);
});
t("إنجاز مع ملاحظة: الملاحظة إلزامية وتُحفظ ضمن السجل", () => {
  assert.ok(C.buildAction(mk({}), "donenote", { by: "a", note: "" }).error);
  const r = C.buildAction(mk({}), "donenote", { by: "a", note: "تم تبديل الكونتاكتر", at: 7 });
  assert.ok(!r.error); assert.strictEqual(r.fields.status, "completed"); assert.strictEqual(r.entry.note, "تم تبديل الكونتاكتر"); assert.strictEqual(r.entry.act, "donenote");
});
t("لا إنجاز مكرر، وبلا اسم مهندس أو بملاحظة طويلة جداً يُرفض", () => {
  assert.ok(C.buildAction(mk({ status: "completed" }), "done", { by: "a" }).error);
  assert.ok(C.buildAction(mk({}), "done", { by: "" }).error);
  assert.ok(C.buildAction(mk({}), "note", { by: "a", note: "x".repeat(1001) }).error);
  assert.ok(C.buildAction(mk({}), "weird", { by: "a" }).error);
  assert.ok(C.buildAction(null, "done", { by: "a" }).error);
});
t("الإجراء لا يمس الحقول الحساسة (المهندس المسند، النص، الإنشاء)", () => {
  ["done", "note", "donenote"].forEach(k => {
    const r = C.buildAction(mk({}), k, { by: "a", note: "n" });
    ["engineer", "text", "createdAt", "history"].forEach(f => assert.strictEqual(r.fields[f], undefined, k + ":" + f));
  });
});
t("السجل: إنجاز المهندس لا يتكرر كسطر مشتق", () => {
  const at = new Date("2026-12-19T10:00:00").getTime();
  const h = C.history(mk({ status: "completed", completedAt: at, history: [{ at: at, by: "a", act: "done", text: "تم إنجاز المهمة" }] }));
  assert.strictEqual(h.filter(x => /الإنجاز|إنجاز/.test(x.text)).length, 1);
});
t("آخر تحديث: من الحقل المحفوظ، وإلا من آخر سجل (للمهام القديمة)", () => {
  assert.strictEqual(C.lastUpdate(mk({ lastUpdate: { at: 9, by: "م. علي", text: "x" } })).by, "م. علي");
  const old = C.lastUpdate(mk({ history: [{ at: 5, act: "create", text: "إنشاء" }, { at: 8, by: "b", act: "edit", text: "تعديل" }] }));
  assert.strictEqual(old.by, "b");
});
console.log("\nربط المهندس بحسابه");
t("قبل تفعيل الربط: السلوك القديم (الكل ينفّذ)", () => { assert.strictEqual(C.canActOn(null, "a@x.com", false, "م. نور"), true); });
t("بعد الربط: مهندس نور يؤشّر على مهامه فقط لا على مهام يوسف", () => {
  const map = { "م. نور": "noor@x.com", "م. يوسف": "yousif@x.com" };
  assert.strictEqual(C.canActOn(map, "noor@x.com", false, "م. نور"), true);
  assert.strictEqual(C.canActOn(map, "noor@x.com", false, "م. يوسف"), false);
  assert.strictEqual(C.canActOn(map, "NOOR@x.com ", false, "م. نور"), true);
});
t("مهندس غير مربوط: لا ينفّذ عليه أحد غير المدير", () => {
  const map = { "م. نور": "noor@x.com" };
  assert.strictEqual(C.canActOn(map, "noor@x.com", false, "م. علي"), false);
  assert.strictEqual(C.canActOn(map, "admin@x.com", true, "م. علي"), true);
});
t("حساب بلا بريد أو بريد فارغ بالربط لا يطابق", () => {
  assert.strictEqual(C.canActOn({ "م. نور": "" }, "", false, "م. نور"), false);
  assert.strictEqual(C.canActOn({}, "a@x.com", false, "م. نور"), false);
});
t("تبويب الاستفسار", () => {
  const ts = [{ id: "1", status: "pending" }, { id: "4", inquiryOpen: true, status: "pending" }, { id: "5", inquiryOpen: true, status: "completed" }];
  assert.strictEqual(C.counts(ts, "2026-12-19").inquiry, 1);
  assert.deepStrictEqual(C.filter(ts, { tab: "inquiry" }, "2026-12-19").map(x => x.id), ["4"]);
});
t("استفسار: نص إلزامي، يفتح الاستفسار، موجّه لزيد، لا يُنجز المهمة", () => {
  const task = { id: "a", engineer: "م. نور", text: "فحص", status: "pending" };
  assert.ok(C.buildAction(task, "inquiry", { by: "نور", note: "" }).error);
  const r = C.buildAction(task, "inquiry", { by: "نور", note: "هل الفحص مطلوب غداً؟" });
  assert.strictEqual(r.fields.inquiryOpen, true); assert.strictEqual(r.fields.status, undefined);
  assert.deepStrictEqual(r.audience, [C.INQUIRY_TARGET.email]); assert.strictEqual(r.entry.act, "inquiry");
});
t("ملاحظة من زيد/المدير تُغلق الاستفسار، وملاحظة غيرهم لا تُغلقه", () => {
  const task = { id: "a", engineer: "م. نور", text: "فحص", status: "pending", inquiryOpen: true };
  assert.strictEqual(C.buildAction(task, "note", { by: "زيد", note: "نعم", canAnswer: true }).fields.inquiryOpen, false);
  assert.strictEqual(C.buildAction(task, "note", { by: "نور", note: "ملاحظة" }).fields.inquiryOpen, undefined);
});
t("إنجاز جزئي: يتطلب الحقلين ويبقي المهمة مفتوحة", () => {
  const task = { id: "a", engineer: "م. نور", text: "تركيب", status: "pending", wf: "new" };
  assert.ok(C.buildAction(task, "partial", { by: "نور", note: "", remaining: "س" }).error);
  assert.ok(C.buildAction(task, "partial", { by: "نور", note: "س", remaining: "" }).error);
  const r = C.buildAction(task, "partial", { by: "نور", note: "تركيب الأنابيب", remaining: "العزل" });
  assert.ok(!r.error);
  assert.strictEqual(r.fields.status, undefined);
  assert.strictEqual(r.fields.wf, "inprogress");
  assert.strictEqual(r.fields.partialRemaining, "العزل");
  assert.strictEqual(r.entry.act, "partial");
  assert.ok(r.entry.text.indexOf("العزل") !== -1 && r.entry.text.indexOf("تركيب الأنابيب") !== -1);
  assert.ok(C.buildAction({ status: "completed", engineer: "x", text: "y" }, "partial", { by: "n", note: "a", remaining: "b" }).error);
});
console.log("\nنجح " + passed + " / فشل " + failed); process.exit(failed ? 1 : 0);
