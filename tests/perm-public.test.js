// ---- أقسام مفتوحة للجميع (publicSections) ----
(function () {
    var assert = require("assert");
    var P = require("../perm-calc.js");
    var base = { enforce: true, publicSections: ["tasks", "fuel"], perms: null };
    var user = Object.assign({ signedIn: true, isAdmin: false }, base);
    var guest = Object.assign({ signedIn: false, isAdmin: false }, base);
    assert.strictEqual(P.can(user, "tasks", "view"), true, "قسم مفتوح: عرض");
    assert.strictEqual(P.can(user, "tasks", "add"), true, "قسم مفتوح: كتابة للمسجّل");
    assert.strictEqual(P.can(guest, "tasks", "view"), true, "قسم مفتوح: عرض للزائر");
    assert.strictEqual(P.can(guest, "tasks", "add"), false, "قسم مفتوح: الزائر لا يكتب");
    assert.strictEqual(P.can(user, "storage", "view"), false, "قسم غير مفتوح يبقى مخفياً");
    assert.strictEqual(P.can(guest, "storage", "view"), false, "قسم غير مفتوح مخفي عن الزائر");
    assert.strictEqual(P.can(user, "fuel", "view"), true, "الكاز: عرض مفتوح");
    assert.strictEqual(P.can(user, "fuel", "edit"), false, "الكاز: التعديل بصلاحية فقط");
    var withGrant = Object.assign({}, user, { perms: { sections: { storage: { view: true } } } });
    assert.strictEqual(P.can(withGrant, "storage", "view"), true, "مخفي لكن ممنوح صراحة");
    assert.strictEqual(P.can(Object.assign({}, user, { enforce: false, publicSections: [] }), "storage", "view"), true, "بدون فرض: مفتوح");
    assert.deepStrictEqual(P.normalizePublic(["tasks", "x", "tasks", "fuel"]), ["tasks", "fuel"]);
    assert.deepStrictEqual(P.normalizePublic(null), []);
    console.log("  ✓ أقسام مفتوحة للجميع: كل الفحوصات نجحت");
})();
