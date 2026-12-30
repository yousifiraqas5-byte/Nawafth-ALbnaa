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

    // ترتيب الأقسام وتجميعها هنا مطابق لواجهة الموقع (الرئيسية ← الكهرباء ← الميكانيك ← النظام).
    // عند إضافة قسم أو نقله أو تغيير اسمه: عدّل هذه القائمة + OPENERS في permissions.js + قواعد Firestore،
    // ويتحقق من ذلك الاختبار tests/perm-sync.test.js.
    // viewOnly: أقسام تُعرض فقط (بياناتها لا تُكتب من الموقع)
    var SECTIONS = [
        { key: "storage",   name: "المخازن",                  group: "الأقسام الرئيسية" },
        { key: "withdrawals", name: "سحب مواد (ضمن المخازن)", group: "الأقسام الرئيسية" },
        { key: "kitchen",   name: "المطبخ",                   group: "الأقسام الرئيسية" },
        { key: "fuel",      name: "خزانات الكاز",              group: "الأقسام الرئيسية" },
        { key: "oxygen",    name: "الأوكسجين",                group: "الأقسام الرئيسية" },
        { key: "medwaste",  name: "النفايات الطبية",           group: "الأقسام الرئيسية" },
        { key: "medical",   name: "الأجهزة الطبية",            group: "الأقسام الرئيسية" },
        { key: "buildings", name: "أبنية المستشفى",            group: "الأقسام الرئيسية" },
        { key: "plan3d",    name: "خريطة المستشفى (ضمن الأبنية)", viewOnly: true, group: "الأقسام الرئيسية" },
        { key: "tasks",     name: "المهام",                   group: "الأقسام الرئيسية" },
        { key: "elevators", name: "المصاعد",                  group: "الأقسام الرئيسية" },
        { key: "electricity", name: "الكهرباء (والبوردات)",    group: "الكهرباء" },
        { key: "mechanics", name: "الميكانيك ومكافحة الحريق",  group: "الميكانيك" },
        { key: "water",     name: "معالجة المياه",             group: "الميكانيك" },
        { key: "purchases", name: "المشتريات",                group: "النظام" },
        { key: "reports",   name: "التقارير اليومية",           group: "النظام" },
        { key: "attendance", name: "جدول الدوام",              group: "النظام" },
        { key: "ems",       name: "أعمال EMS", viewOnly: true, group: "النظام" }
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

    // ---------- الأدوار الجاهزة ----------
    // قوالب تُطبَّق على مسودة صلاحيات المستخدم (ثم يضغط المدير «حفظ»). يمكن تعديل أي خانة بعدها.
    //  viewer   : عرض كل الأقسام فقط.
    //  engineer : عرض الكل + إضافة وتعديل (بلا حذف) في الأقسام الفنية والتقارير والمهام.
    //  manager  : كل العمليات في كل الأقسام القابلة للكتابة (وعرض الأقسام العرض-فقط). ليس مديراً عاماً.
    var ENGINEER_WRITE = ["reports", "tasks", "medical", "mechanics", "water", "oxygen", "electricity", "buildings", "fuel"];
    var ROLES = [
        { id: "viewer", name: "مشاهد", desc: "عرض فقط" },
        { id: "technician", name: "فني", desc: "عرض + إضافة فقط (بلا تعديل أو حذف) بالأقسام الفنية" },
        { id: "engineer", name: "مهندس", desc: "عرض + إضافة وتعديل (بلا حذف) بالأقسام الفنية" },
        { id: "manager", name: "مدير أقسام", desc: "كل العمليات بكل الأقسام" }
    ];
    // قوالب الأدوار المعدَّلة من شاشة الأدوار (settings/roles). الافتراضي = القوالب المبرمجة أعلاه.
    var roleOverrides = {};
    var EDITABLE_ROLES = ["viewer", "technician", "engineer", "manager"];
    function clampViewOnly(n) {
        SECTIONS.forEach(function (s) { if (s.viewOnly && n[s.key]) { n[s.key].add = n[s.key].edit = n[s.key].delete = false; } });
        return n;
    }
    function setRoleOverrides(o) {
        roleOverrides = {};
        EDITABLE_ROLES.forEach(function (id) {
            if (o && o[id] && typeof o[id] === "object") roleOverrides[id] = clampViewOnly(normalize({ sections: o[id].sections || o[id] }));
        });
    }
    function hasRoleOverride(id) { return !!roleOverrides[id]; }
    function defaultRoleSections(roleId) {
        var out = {};
        SECTIONS.forEach(function (s) {
            var o = { view: true, add: false, edit: false, delete: false };
            if (!s.viewOnly) {
                if (roleId === "manager") { o.add = o.edit = o.delete = true; }
                else if (roleId === "engineer" && ENGINEER_WRITE.indexOf(s.key) !== -1) { o.add = o.edit = true; }
                else if (roleId === "technician" && ENGINEER_WRITE.indexOf(s.key) !== -1) { o.add = true; }
            }
            out[s.key] = o;
        });
        return out;
    }
    function roleSections(roleId) {
        if (roleOverrides[roleId]) return JSON.parse(JSON.stringify(roleOverrides[roleId]));
        return defaultRoleSections(roleId);
    }
    // عدد الصلاحيات المفعّلة (كل خانة عرض/إضافة/تعديل/حذف مفعّلة = 1)
    function countGranted(n) {
        var c = 0; n = n || {};
        sectionKeys().forEach(function (k) { ACTIONS.forEach(function (a) { if (n[k] && n[k][a] === true) c++; }); });
        return c;
    }
    // أقصى عدد ممكن (الأقسام القابلة للكتابة 4 خانات، والعرض-فقط خانة واحدة)
    function maxGrantable() {
        var c = 0; SECTIONS.forEach(function (s) { c += s.viewOnly ? 1 : ACTIONS.length; }); return c;
    }
    // تحديد جماعي على مسودة: mode = all | none | read ؛ group اختياري (اسم المجموعة). لا يمس الأقسام خارج المجموعة.
    function bulk(draft, mode, group) {
        var out = normalize({ sections: JSON.parse(JSON.stringify(draft || {})) });
        SECTIONS.forEach(function (s) {
            if (group && s.group !== group) return;
            ACTIONS.forEach(function (a) {
                if (mode === "none") out[s.key][a] = false;
                else if (mode === "read") out[s.key][a] = a === "view";
                else out[s.key][a] = s.viewOnly ? a === "view" : true;
            });
        });
        return out;
    }
    function groupNames() {
        var seen = [], out = [];
        SECTIONS.forEach(function (s) { if (s.group && seen.indexOf(s.group) === -1) { seen.push(s.group); out.push(s.group); } });
        return out;
    }

    // أي دور تطابقه المسودة تماماً (أو null إذا مخصّصة)
    function detectRole(normalizedSections) {
        var cur = normalizedSections || {};
        for (var i = 0; i < ROLES.length; i++) {
            var tpl = roleSections(ROLES[i].id), same = true;
            sectionKeys().forEach(function (k) {
                ACTIONS.forEach(function (a) { if (!!(cur[k] && cur[k][a]) !== tpl[k][a]) same = false; });
            });
            if (same) return ROLES[i].id;
        }
        return null;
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
        ROLES: ROLES, roleSections: roleSections, detectRole: detectRole,
        setRoleOverrides: setRoleOverrides, hasRoleOverride: hasRoleOverride, defaultRoleSections: defaultRoleSections, EDITABLE_ROLES: EDITABLE_ROLES,
        countGranted: countGranted, maxGrantable: maxGrantable, bulk: bulk, groupNames: groupNames,
        materialSection: materialSection, normalizePublic: normalizePublic, summary: summary, emptySections: emptySections, toStored: toStored
    };
});
