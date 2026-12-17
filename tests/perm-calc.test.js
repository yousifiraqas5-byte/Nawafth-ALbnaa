// تشغيل: node tests/perm-calc.test.js
const assert = require("assert");
const P = require("../perm-calc.js");
let passed = 0, failed = 0;
function t(name, fn) { try { fn(); passed++; console.log("  ✓ " + name); } catch (e) { failed++; console.log("  ✗ " + name + "\n    " + e.message); } }

const user = (perms, extra) => Object.assign({ signedIn: true, isAdmin: false, enforce: true, perms: perms }, extra);
const grant = (o) => ({ sections: o });

console.log("الصلاحيات");
t("المدير يملك كل شيء حتى مع الفرض وبلا مستند صلاحيات", () => {
  for (const s of P.sectionKeys()) for (const a of P.ACTIONS)
    assert.strictEqual(P.can({ signedIn: true, isAdmin: true, enforce: true, perms: null }, s, a), true);
});
t("مستخدم بصلاحية العرض فقط: يعرض ولا يضيف/يعدّل/يحذف", () => {
  const u = user(grant({ storage: { view: true } }));
  assert.strictEqual(P.can(u, "storage", "view"), true);
  for (const a of ["add", "edit", "delete"]) assert.strictEqual(P.can(u, "storage", a), false);
});
t("إضافة وتعديل بلا حذف", () => {
  const u = user(grant({ reports: { view: true, add: true, edit: true } }));
  assert.strictEqual(P.can(u, "reports", "add"), true);
  assert.strictEqual(P.can(u, "reports", "edit"), true);
  assert.strictEqual(P.can(u, "reports", "delete"), false);
});
t("صلاحية قسم لا تمنح قسماً آخر", () => {
  const u = user(grant({ reports: { view: true, add: true, edit: true, delete: true } }));
  assert.strictEqual(P.can(u, "fuel", "view"), false);
  assert.strictEqual(P.can(u, "storage", "add"), false);
});
t("كل صلاحية مستقلة: التعديل لا يعني العرض تلقائياً", () => {
  const u = user(grant({ tasks: { edit: true } }));
  assert.strictEqual(P.can(u, "tasks", "view"), false);
  assert.strictEqual(P.can(u, "tasks", "edit"), true);
});
t("مستخدم جديد (بلا مستند) مع الفرض: لا شيء", () => {
  const u = user(null);
  for (const s of P.sectionKeys()) for (const a of P.ACTIONS) assert.strictEqual(P.can(u, s, a), false);
});
t("مع الفرض: غير المسجّل لا يملك شيئاً", () => {
  assert.strictEqual(P.can({ signedIn: false, enforce: true, perms: grant({ tasks: { view: true } }) }, "tasks", "view"), false);
});
t("بدون فرض (الوضع الانتقالي): السلوك القديم — العرض للجميع والكتابة للمسجّل", () => {
  assert.strictEqual(P.can({ signedIn: false, enforce: false }, "tasks", "view"), true);
  assert.strictEqual(P.can({ signedIn: false, enforce: false }, "tasks", "add"), false);
  assert.strictEqual(P.can({ signedIn: true, enforce: false }, "tasks", "delete"), true);
});
t("عملية غير معروفة مرفوضة", () => { assert.strictEqual(P.can({ signedIn: true, isAdmin: true }, "tasks", "drop"), false); });
t("المدير بالبريد (حروف كبيرة/مسافات)", () => {
  assert.strictEqual(P.isAdminEmail(" Yousif.Altaee9@gmail.com "), true);
  assert.strictEqual(P.isAdminEmail("other@x.com"), false);
  assert.strictEqual(P.isAdminEmail(null), false);
});
t("المواد: المطبخ مقابل المخازن", () => {
  assert.strictEqual(P.materialSection("kitchen"), "kitchen");
  assert.strictEqual(P.materialSection("main"), "storage");
  assert.strictEqual(P.materialSection(undefined), "storage");
});
t("normalize تتجاهل الأقسام/العمليات المجهولة والقيم غير true", () => {
  const n = P.normalize({ sections: { tasks: { view: "yes", add: true, hack: true }, evil: { view: true } } });
  assert.strictEqual(n.tasks.view, false); assert.strictEqual(n.tasks.add, true);
  assert.strictEqual(n.evil, undefined); assert.strictEqual(n.tasks.hack, undefined);
});
t("سحب كل الصلاحيات ثم toStored = فارغ", () => {
  assert.deepStrictEqual(P.toStored(P.emptySections()), {});
  assert.strictEqual(P.summary(P.emptySections()), 0);
});
t("تغيير البريد لا يؤثر: الصلاحيات مرتبطة بـ uid لا بالبريد (can لا تقرأ البريد)", () => {
  const perms = grant({ tasks: { view: true, add: true } });
  assert.strictEqual(P.can(user(perms, { email: "old@x.com" }), "tasks", "add"), true);
  assert.strictEqual(P.can(user(perms, { email: "new@x.com" }), "tasks", "add"), true);
});
t("المستخدم العادي لا يصبح مديراً بمنحه كل الصلاحيات (لا يغيّر isAdmin)", () => {
  const all = {}; P.sectionKeys().forEach(k => all[k] = { view: true, add: true, edit: true, delete: true });
  assert.strictEqual(P.can(user(grant(all)), "tasks", "delete"), true);
  assert.strictEqual(P.isAdminEmail("user@x.com"), false);
});
console.log("\nالنتيجة: " + passed + " نجح، " + failed + " فشل");
process.exit(failed ? 1 : 0);
