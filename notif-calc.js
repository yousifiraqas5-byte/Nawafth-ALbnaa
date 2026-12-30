/* ============================================================
   notif-calc.js — منطق مركز إدارة الإشعارات (دوال نقية بلا DOM ولا Firebase)
   ------------------------------------------------------------
   يُختبر في Node:  node tests/notif-calc.test.js     — وفي المتصفح: window.NotifCalc

   مستند الإعدادات (Firestore):  settings/notifications
     { paused, dedupeMinutes, retentionDays,
       hours: { enabled, from:"08:00", to:"16:00" },
       types: { <typeKey>: { enabled, priority, inApp, toast, push, to:{ mode:"all"|"custom", roles:[], uids:[] } } } }
   * نوع الإشعار: الحقل type في مستند notifications. أما type="activity" فمفتاحه "activity:<القسم>".
   * أي نوع غير مسجّل هنا يُكتشف تلقائياً من السجل ويظهر بالمركز بإعدادات افتراضية (بدون تعديل كود).
   * الإعدادات الافتراضية = السلوك القديم بالضبط (كل شيء مفعّل للجميع).
   ============================================================ */
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.NotifCalc = factory();
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    var PRIORITIES = { normal: "عادي", important: "مهم", urgent: "عاجل" };
    // أدوار المستلمين: admin = حساب المدير، والباقي من الأدوار الجاهزة بالصلاحيات (perm-calc.js)
    var ROLES = { admin: "المدير", manager: "مدير أقسام", engineer: "مهندس", technician: "فني", viewer: "مشاهد", custom: "صلاحيات مخصّصة" };
    var SECTION_NAMES = {
        storage: "المخازن", kitchen: "المطبخ", medical: "الأجهزة الطبية", reports: "التقارير اليومية", purchases: "المشتريات", tasks: "المهام",
        fuel: "خزانات الكاز", water: "معالجة المياه", mechanics: "الميكانيك", buildings: "أبنية المستشفى", ems: "أعمال EMS",
        medwaste: "النفايات الطبية", oxygen: "الأوكسجين", electricity: "الكهرباء", withdrawals: "سحب مواد", attendance: "جدول الدوام", elevators: "المصاعد"
    };

    // الأنواع الموجودة فعلياً بالنظام (script.js → notify، و activity-log.js). push: هل يدعمها الـ Worker حالياً
    var BASE_TYPES = [
        { key: "task",      name: "المهام (قديم)", desc: "إشعارات المهام القديمة قبل تقسيمها لأنواع", icon: "✅", push: true },
        { key: "task_added",    name: "إضافة مهمة",        desc: "عند إضافة مهمة جديدة لمهندس", icon: "➕", push: true },
        { key: "task_done",     name: "إنجاز مهمة",        desc: "عند تأشير مهمة كمنجزة (مع ملاحظة أو بدونها)", icon: "✅", push: true },
        { key: "task_note",     name: "ملاحظة على مهمة",   desc: "عند إضافة ملاحظة أو تحديث على مهمة", icon: "📝", push: true },
        { key: "task_deferred", name: "تأجيل مهمة",        desc: "عند تأجيل مهمة", icon: "⏸️", push: true },
        { key: "task_inquiry",  name: "استفسار على مهمة", desc: "استفسار موجّه لمهندس محدد (يصله وللمدير فقط)", icon: "❓", push: false },
        { key: "task_status",   name: "تغيير حالة مهمة",   desc: "عند إعادة فتح مهمة أو تغيير حالتها", icon: "🔄", push: true },
        { key: "purchase",  name: "المشتريات", desc: "عند طلب شراء جديد أو تجهيز طلب", icon: "🛒", push: true },
        { key: "medical",   name: "الأجهزة الطبية", desc: "عند تسجيل جهاز جديد أو تحديث حالة عطل", icon: "🩺", push: true },
        { key: "report",    name: "التقارير اليومية", desc: "عند تسجيل تقرير يومي جديد", icon: "📋", push: false },
        { key: "material",  name: "المخازن", desc: "عند إضافة مادة أو سحبها من المخزن", icon: "📦", push: false },
        { key: "general",   name: "إشعارات عامة", desc: "إشعارات النظام العامة", icon: "🔔", push: false }
    ];
    // إضافة مستخدم لشيء بقسم (تظهر فقط لمن حدّده المدير بـ «يصلني إشعار من»)
    var ACTIVITY_SECTIONS = ["storage", "kitchen", "reports", "purchases", "tasks", "fuel", "water", "mechanics", "buildings", "ems", "medwaste", "oxygen", "electricity", "withdrawals", "medical", "elevators", "attendance"];

    function typeKey(n) {
        if (!n) return "general";
        if (n.type === "activity") return "activity:" + (n.section || "");
        return n.type || "general";
    }

    function typeMeta(key) {
        var i, b;
        for (i = 0; i < BASE_TYPES.length; i++) if (BASE_TYPES[i].key === key) return BASE_TYPES[i];
        if (String(key).indexOf("activity:") === 0) {
            var sec = key.slice(9);
            return { key: key, name: "إضافة مستخدم — " + (SECTION_NAMES[sec] || sec || "قسم"), icon: "➕", push: false, activity: true, desc: "عندما يضيف مستخدم آخر بيانات بهذا القسم (تصل لمن حدّده المدير)" };
        }
        b = { key: key, name: "نوع جديد: " + key, desc: "نوع اكتُشف تلقائياً من الإشعارات", icon: "🔔", push: false, discovered: true };
        return b;
    }

    // كل الأنواع المعروفة: الأساسية + أقسام النشاط + ما اكتُشف من السجل/الإعدادات
    function allTypes(settings, rows) {
        var seen = {}, out = [];
        function add(k) { if (!k || seen[k]) return; seen[k] = 1; out.push(typeMeta(k)); }
        BASE_TYPES.forEach(function (t) { add(t.key); });
        ACTIVITY_SECTIONS.forEach(function (s) { add("activity:" + s); });
        Object.keys((settings && settings.types) || {}).forEach(add);
        (rows || []).forEach(function (r) { add(typeKey(r)); });
        return out;
    }

    function defaultSettings() {
        return { paused: false, dedupeMinutes: 0, retentionDays: 0, hours: { enabled: false, from: "08:00", to: "16:00" }, types: {} };
    }

    function strList(a) { return Array.isArray(a) ? a.filter(function (x) { return typeof x === "string" && x; }) : []; }

    // تنظيف مستند الإعدادات (مصدره Firestore) إلى شكل مضمون
    function normalize(raw) {
        var d = defaultSettings();
        raw = raw && typeof raw === "object" ? raw : {};
        d.paused = raw.paused === true;
        d.dedupeMinutes = Math.max(0, Math.min(1440, Math.floor(Number(raw.dedupeMinutes) || 0)));
        d.retentionDays = Math.max(0, Math.min(3650, Math.floor(Number(raw.retentionDays) || 0)));
        var h = raw.hours && typeof raw.hours === "object" ? raw.hours : {};
        d.hours = { enabled: h.enabled === true, from: validTime(h.from) || "08:00", to: validTime(h.to) || "16:00" };
        var t = raw.types && typeof raw.types === "object" ? raw.types : {};
        Object.keys(t).forEach(function (k) { d.types[k] = typeConf({ types: t }, k); });
        return d;
    }

    function validTime(s) { return typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : ""; }

    function typeConf(settings, key) {
        var c = (settings && settings.types && settings.types[key]) || {};
        var to = c.to && typeof c.to === "object" ? c.to : {};
        return {
            enabled: c.enabled !== false,
            priority: PRIORITIES[c.priority] ? c.priority : "normal",
            inApp: c.inApp !== false,
            toast: c.toast !== false,
            push: c.push !== false,
            to: { mode: to.mode === "custom" ? "custom" : "all", roles: strList(to.roles), uids: strList(to.uids) }
        };
    }

    function toMin(hhmm) { var p = String(hhmm).split(":"); return Number(p[0]) * 60 + Number(p[1]); }

    // خارج ساعات الدوام؟ (يدعم نافذة تعبر منتصف الليل)
    function outsideHours(settings, now) {
        var h = settings && settings.hours;
        if (!h || h.enabled !== true) return false;
        var d = now instanceof Date ? now : new Date(now);
        var m = d.getHours() * 60 + d.getMinutes(), a = toMin(h.from), b = toMin(h.to);
        if (a === b) return false;
        var inside = a < b ? (m >= a && m < b) : (m >= a || m < b);
        return !inside;
    }

    // هل يُنشأ هذا الإشعار أصلاً؟ (عند الإرسال)
    function allowSend(settings, key) {
        if (settings && settings.paused === true) return false;
        return typeConf(settings, key).enabled;
    }

    // هل يُرسل Push الآن؟ (يدعمه النوع + مفعّل + خارج وقت الصمت + ليس موقوفاً)
    function pushAllowed(settings, key, now) {
        if (!allowSend(settings, key)) return false;
        var c = typeConf(settings, key);
        if (!c.push) return false;
        return !outsideHours(settings, now || new Date());
    }

    // منع التكرار: نفس النوع+العنوان+النص خلال dedupeMinutes
    function isDuplicate(settings, key, title, body, recent, nowMs) {
        var mins = settings && settings.dedupeMinutes;
        if (!mins) return false;
        var lim = (nowMs || Date.now()) - mins * 60000;
        return (recent || []).some(function (r) {
            return typeKey(r) === key && r.title === title && r.body === body && msOf(r) >= lim;
        });
    }

    function msOf(n) {
        var t = n && n.createdAt;
        if (!t) return Date.now();
        if (typeof t.toMillis === "function") return t.toMillis();
        if (typeof t.seconds === "number") return t.seconds * 1000;
        return Number(t) || new Date(t).getTime() || 0;
    }

    // مستخدم: { uid, role, isAdmin, muted:[typeKeys] }
    function isRecipient(conf, user) {
        if (conf.to.mode !== "custom") return true;
        if (!user) return false;
        if (user.uid && conf.to.uids.indexOf(user.uid) !== -1) return true;
        if (user.isAdmin && conf.to.roles.indexOf("admin") !== -1) return true;
        return !!user.role && conf.to.roles.indexOf(user.role) !== -1;
    }

    function expired(settings, n, nowMs) {
        var days = settings && settings.retentionDays;
        if (!days) return false;
        return msOf(n) < (nowMs || Date.now()) - days * 86400000;
    }

    // هل يظهر الإشعار داخل النظام لهذا المستخدم؟
    function visibleFor(settings, n, user, nowMs) {
        var key = typeKey(n), c = typeConf(settings, key);
        if (!c.enabled || !c.inApp) return false;
        if (user && Array.isArray(user.muted) && user.muted.indexOf(key) !== -1) return false;
        if (!isRecipient(c, user)) return false;
        // إشعار موجّه لجهة محددة (مثل استفسار مهمة): لا يراه إلا من في audience والمدير
        if (n && Array.isArray(n.audience) && n.audience.length) {
            var em = String((user && user.email) || "").toLowerCase();
            if (!(user && user.isAdmin) && n.audience.map(function (x) { return String(x).toLowerCase(); }).indexOf(em) === -1) return false;
        }
        return !expired(settings, n, nowMs);
    }

    // هل تُعرض نافذة منبثقة (Toast)؟
    function toastAllowed(settings, n, user, now) {
        if (!visibleFor(settings, n, user, now instanceof Date ? now.getTime() : now)) return false;
        if (!typeConf(settings, typeKey(n)).toast) return false;
        return !outsideHours(settings, now || new Date());
    }

    // مستلمو إشعار حسب الإعدادات الحالية (للسجل). users: [{uid, role, isAdmin, muted, name, email}]
    function recipientsOf(settings, n, users) {
        var c = typeConf(settings, typeKey(n));
        if (!c.enabled || !c.inApp) return [];
        return (users || []).filter(function (u) {
            if (n.byUid && u.uid === n.byUid) return false;
            if (u.muted && u.muted.indexOf(typeKey(n)) !== -1) return false;
            return isRecipient(c, u);
        });
    }

    // حالة الإشعار: failed | sent | unread/read (لمستخدم محدّد بعلامة آخر اطلاع seenMs)
    function statusOf(n, seenMs) {
        if (n.pushStatus === "failed") return "failed";
        if (seenMs && msOf(n) <= seenMs) return "read";
        return n.pushStatus === "sent" ? "sent" : "unread";
    }
    var STATUS_LABELS = { sent: "مرسل", read: "مقروء", unread: "غير مقروء", failed: "فشل الإرسال" };

    function filterLog(rows, f, seenMs) {
        f = f || {};
        var q = String(f.q || "").toLowerCase();
        return (rows || []).filter(function (r) {
            if (f.type && typeKey(r) !== f.type) return false;
            if (f.status) {
                var st = statusOf(r, seenMs);
                if (f.status === "sent" ? !(r.pushStatus === "sent") : st !== f.status) return false;
            }
            if (q && (String(r.title || "") + " " + String(r.body || "")).toLowerCase().indexOf(q) === -1) return false;
            return true;
        });
    }

    function stats(rows, seenMs) {
        var s = { total: 0, pushSent: 0, read: 0, unread: 0, failed: 0, byType: {} };
        (rows || []).forEach(function (r) {
            s.total++;
            var k = typeKey(r); s.byType[k] = (s.byType[k] || 0) + 1;
            if (r.pushStatus === "sent") s.pushSent++;
            if (r.pushStatus === "failed") s.failed++;
            if (seenMs && msOf(r) <= seenMs) s.read++; else s.unread++;
        });
        s.top = Object.keys(s.byType).map(function (k) { return { key: k, n: s.byType[k] }; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 5);
        return s;
    }

    // مشاكل الأنواع: فشل إرسال خارج النظام، أو مستلمون «محدّدون» بلا أي مستلم، أو نوع مفعّل بلا أي قناة عرض
    function problems(settings, rows) {
        var out = [], fails = {};
        (rows || []).forEach(function (r) { if (r.pushStatus === "failed") { var k = typeKey(r); fails[k] = (fails[k] || 0) + 1; } });
        Object.keys(fails).forEach(function (k) { out.push({ key: k, kind: "push", text: "فشل إرسال " + fails[k] + " إشعار خارج النظام" }); });
        allTypes(settings, rows).forEach(function (m) {
            var c = typeConf(settings, m.key);
            if (!c.enabled) return;
            if (c.to.mode === "custom" && !c.to.roles.length && !c.to.uids.length) out.push({ key: m.key, kind: "norecip", text: "المستلمون «محدّدون» لكن لم يُختر أحد — لن يصل لأحد" });
            if (!c.inApp && !(c.push && m.push)) out.push({ key: m.key, kind: "nochannel", text: "مفعّل لكن بلا أي طريقة عرض" });
        });
        return out;
    }

    // وصف تغييرين للإعدادات للتدقيق (من → إلى)
    function diffSettings(a, b) {
        a = normalize(a); b = normalize(b);
        var out = [];
        if (a.paused !== b.paused) out.push(b.paused ? "إيقاف كل الإشعارات مؤقتاً" : "إعادة تفعيل كل الإشعارات");
        if (a.dedupeMinutes !== b.dedupeMinutes) out.push("منع التكرار: " + a.dedupeMinutes + " ← " + b.dedupeMinutes + " دقيقة");
        if (a.retentionDays !== b.retentionDays) out.push("مدة بقاء الإشعار: " + a.retentionDays + " ← " + b.retentionDays + " يوم");
        if (JSON.stringify(a.hours) !== JSON.stringify(b.hours)) out.push("ساعات الدوام: " + (b.hours.enabled ? b.hours.from + "–" + b.hours.to : "معطّلة"));
        var keys = {}; Object.keys(a.types).concat(Object.keys(b.types)).forEach(function (k) { keys[k] = 1; });
        Object.keys(keys).forEach(function (k) {
            var x = typeConf(a, k), y = typeConf(b, k);
            if (JSON.stringify(x) !== JSON.stringify(y)) out.push("«" + typeMeta(k).name + "»: " + (x.enabled !== y.enabled ? (y.enabled ? "تفعيل" : "تعطيل") : "تعديل الإعدادات"));
        });
        return out;
    }

    return {
        PRIORITIES: PRIORITIES, ROLES: ROLES, BASE_TYPES: BASE_TYPES, ACTIVITY_SECTIONS: ACTIVITY_SECTIONS, SECTION_NAMES: SECTION_NAMES, STATUS_LABELS: STATUS_LABELS,
        typeKey: typeKey, typeMeta: typeMeta, allTypes: allTypes, defaultSettings: defaultSettings, normalize: normalize, typeConf: typeConf,
        outsideHours: outsideHours, allowSend: allowSend, pushAllowed: pushAllowed, isDuplicate: isDuplicate, isRecipient: isRecipient,
        visibleFor: visibleFor, toastAllowed: toastAllowed, recipientsOf: recipientsOf, statusOf: statusOf, filterLog: filterLog, stats: stats,
        diffSettings: diffSettings, problems: problems, msOf: msOf
    };
});
