/* ============================================================
   perm-calc.js — منطق الصلاحيات (دوال نقية بلا DOM ولا Firebase)
   ------------------------------------------------------------
   يُختبر في Node:  node tests/perm-calc.test.js
   وفي المتصفح متغير عام: window.PermCalc

   نموذج البيانات (Firestore):
     permissions/{uid} = { uid, email, sections: { <قسم>: {view,add,edit,delete} }, updatedAt, updatedBy }
     settings/access   = { enforce: true|false, publicSections: [قسم, ...] }  (أقسام مفتوحة للجميع مع الفرض)
     users/{uid}       = { uid, email, displayName, lastLoginAt, createdAt, status }

   الوضع الانتقالي (enforce = false، وهو الافتراضي):
     السلوك الحالي كما هو — أي مستخدم مسجّل يكتب، والقراءة مفتوحة.
   عند تفعيل الفرض (enforce = true) من شاشة الإدارة:
     لا يُسمح لغير المدير إلا بما مُنح له صراحةً لكل قسم ولكل عملية.
   ============================================================ */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        root.PermCalc = factory();
    }
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    // المدير الحالي (نفس البريد المستخدم أصلاً في قواعد Firestore لخزانات الكاز و EMS)
    var ADMIN_EMAILS = ["yousif.altaee9@gmail.com"];

    var ACTIONS = ["view", "add", "edit", "delete"];
    var ACTION_LABELS = { view: "عرض", add: "إضافة", edit: "تعديل", delete: "حذف" };

    // viewOnly: أقسام تُعرض فقط (بياناتها لا تُكتب من الموقع)
    var SECTIONS = [
        { key: "storage",   name: "المخازن" },
        { key: "kitchen",   name: "المطبخ" },
        { key: "medical",   name: "الأجهزة الطبية" },
        { key: "reports",   name: "التقارير اليومية" },
        { key: "purchases", name: "المشتريات" },
        { key: "tasks",     name: "المهام" },
        { key: "fuel",      name: "خزانات الكاز" },
        { key: "water",     name: "معالجة المياه" },
        { key: "mechanics", name: "الميكانيك ومكافحة الحريق" },
        { key: "buildings", name: "أبنية المستشفى" },
        { key: "ems",       name: "أعمال EMS", viewOnly: true },
        { key: "medwaste",  name: "النفايات الطبية", viewOnly: true }
    ];

    function sectionKeys() { return SECTIONS.map(function (s) { return s.key; }); }

    function isAdminEmail(email) {
        return typeof email === "string" && ADMIN_EMAILS.indexOf(email.trim().toLowerCase()) !== -1;
    }

    // تنظيف مستند الصلاحيات: يبقي الأقسام المعروفة والعمليات الأربع فقط، وقيمها true/false فقط
    function normalize(doc) {
        var out = {};
        var src = doc && typeof doc === "object" && doc.sections && typeof doc.sections === "object" ? doc.sections : {};
        sectionKeys().forEach(function (k) {
            var s = src[k] && typeof src[k] === "object" ? src[k] : {};
            var o = {};
            ACTIONS.forEach(function (a) { o[a] = s[a] === true; });
            out[k] = o;
        });
        return out;
    }

    // هل يملك المستخدم صلاحية معيّنة؟
    //  ctx = { signedIn, isAdmin, enforce, perms }  (perms = ناتج normalize أو مستند خام)
    // هذا هو نفس منطق قواعد Firestore (firestore.rules) حرفياً:
    //  - المدير: كل شيء.
    //  - بدون فرض: العرض للجميع، والكتابة لأي مستخدم مسجّل.
    //  - مع الفرض: فقط ما مُنح صراحةً (ويلزم تسجيل الدخول).
    function can(ctx, section, action) {
        ctx = ctx || {};
        if (ACTIONS.indexOf(action) === -1) return false;
        if (ctx.isAdmin && ctx.signedIn) return true;
        if (!ctx.enforce) {
            return action === "view" ? true : !!ctx.signedIn;
        }
        // أقسام «مفتوحة للجميع» (يحددها المدير): العرض لكل أحد، والكتابة لأي مستخدم مسجّل
        // (باستثناء خزانات الكاز: الكتابة فيها تبقى بصلاحية صريحة فقط، مثل قواعد Firestore)
        if (ctx.publicSections && ctx.publicSections.indexOf(section) !== -1) {
            if (action === "view") return true;
            if (ctx.signedIn && section !== "fuel") return true;
        }
        if (!ctx.signedIn) return false;
        var p = ctx.perms && ctx.perms.sections ? normalize(ctx.perms) : (ctx.perms || {});
        return !!(p[section] && p[section][action] === true);
    }

    // تنظيف قائمة الأقسام المفتوحة للجميع (الأقسام المعروفة فقط، بدون تكرار)
    function normalizePublic(list) {
        var keys = sectionKeys(), out = [];
        (Array.isArray(list) ? list : []).forEach(function (k) {
            if (keys.indexOf(k) !== -1 && out.indexOf(k) === -1) out.push(k);
        });
        return out;
    }

    // اسم القسم للمواد (المخازن والمطبخ يشتركان في مجموعة materials ويُفرَّقان بحقل location)
    function materialSection(location) {
        return location === "kitchen" ? "kitchen" : "storage";
    }

    // عدد الأقسام التي لها أي صلاحية (للعرض في القائمة)
    function summary(permsNormalized) {
        var p = permsNormalized || {};
        return sectionKeys().filter(function (k) {
            return p[k] && ACTIONS.some(function (a) { return p[k][a]; });
        }).length;
    }

    // سحب كل الصلاحيات
    function emptySections() {
        return normalize({});
    }

    // تحويل الاختيارات من الشاشة إلى مستند يُخزَّن
    function toStored(normalizedSections) {
        var out = {};
        sectionKeys().forEach(function (k) {
            var s = normalizedSections[k] || {};
            var any = ACTIONS.some(function (a) { return s[a] === true; });
            if (!any) return;                       // لا نخزّن أقساماً فارغة
            out[k] = {};
            ACTIONS.forEach(function (a) { out[k][a] = s[a] === true; });
        });
        return out;
    }

    return {
        ADMIN_EMAILS: ADMIN_EMAILS, ACTIONS: ACTIONS, ACTION_LABELS: ACTION_LABELS, SECTIONS: SECTIONS,
        sectionKeys: sectionKeys, isAdminEmail: isAdminEmail, normalize: normalize, can: can,
        materialSection: materialSection, normalizePublic: normalizePublic, summary: summary, emptySections: emptySections, toStored: toStored
    };
});
