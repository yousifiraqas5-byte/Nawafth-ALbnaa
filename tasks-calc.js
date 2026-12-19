/* ============================================================
 * tasks-calc.js — منطق لوحة المهام (دوال نقية بلا DOM ولا Firebase)
 * حقول المهمة في Firestore (مجموعة tasks) — القديمة كما هي:
 *   engineer, text, status ("pending" | "completed"), createdAt, completedAt
 * وحقول جديدة اختيارية (المهام القديمة بدونها تعمل كما هي):
 *   priority ("high"|"medium"|"low")، dueDate ("YYYY-MM-DD")، pinned (bool)،
 *   deferredUntil ("YYYY-MM-DD")، status يقبل أيضاً "deferred"، history[]
 * ============================================================ */
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.TasksCalc = factory();
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    var PRIORITIES = ["high", "medium", "low"];
    var PRIORITY_LABEL = { high: "عالية", medium: "متوسطة", low: "منخفضة" };
    var STATUS_LABEL = { pending: "قيد التنفيذ", completed: "مكتملة", deferred: "مؤجلة", overdue: "متأخرة" };
    var DAY = 86400000;

    function toMs(ts) {
        if (!ts) return null;
        if (typeof ts === "number") return ts;
        if (typeof ts.toDate === "function") { try { return ts.toDate().getTime(); } catch (e) { return null; } }
        if (typeof ts.seconds === "number") return ts.seconds * 1000;
        var t = new Date(ts).getTime();
        return isNaN(t) ? null : t;
    }
    function pad(n) { return String(n).padStart(2, "0"); }
    function isoOf(ms) { var d = new Date(ms); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
    function fmtDate(iso) { return iso ? String(iso).split("-").reverse().join("/") : ""; }
    function fmtMs(ms) { return ms ? fmtDate(isoOf(ms)) : "—"; }

    function prio(t) { return PRIORITIES.indexOf(t && t.priority) !== -1 ? t.priority : "medium"; }
    function status(t) { return t && t.status === "completed" ? "completed" : t && t.status === "deferred" ? "deferred" : "pending"; }
    function isOverdue(t, todayIso) { return status(t) === "pending" && !!t.dueDate && String(t.dueDate) < todayIso; }
    function daysBetweenIso(a, b) { // b - a بالأيام
        var pa = a.split("-"), pb = b.split("-");
        return Math.round((Date.UTC(+pb[0], +pb[1] - 1, +pb[2]) - Date.UTC(+pa[0], +pa[1] - 1, +pa[2])) / DAY);
    }
    function daysSince(t, nowMs) {
        var c = toMs(t && t.createdAt);
        if (c === null) return 0; // مهمة قيد الحفظ (الطابع الزمني لم يصل بعد)
        return Math.max(0, daysBetweenIso(isoOf(c), isoOf(nowMs)));
    }
    function overdueDays(t, todayIso) { return isOverdue(t, todayIso) ? daysBetweenIso(String(t.dueDate), todayIso) : 0; }

    function stats(tasks, todayIso) {
        var s = { total: 0, pending: 0, completed: 0, overdue: 0, deferred: 0 };
        (tasks || []).forEach(function (t) {
            s.total++;
            var st = status(t);
            if (st === "completed") s.completed++;
            else if (st === "deferred") s.deferred++;
            else { s.pending++; if (isOverdue(t, todayIso)) s.overdue++; }
        });
        return s;
    }

    // التبويبات: all = كل المهام غير المكتملة (المكتملة مخفية افتراضياً)
    function inTab(t, tab, todayIso) {
        var st = status(t);
        if (tab === "inquiry") return !!t && t.inquiryOpen === true && st !== "completed";
        if (tab === "completed") return st === "completed";
        if (tab === "pending") return st === "pending";
        if (tab === "deferred") return st === "deferred";
        if (tab === "overdue") return isOverdue(t, todayIso);
        return st !== "completed";
    }
    function counts(tasks, todayIso) {
        var c = { all: 0, pending: 0, completed: 0, deferred: 0, overdue: 0, inquiry: 0 };
        (tasks || []).forEach(function (t) { Object.keys(c).forEach(function (k) { if (inTab(t, k, todayIso)) c[k]++; }); });
        return c;
    }

    function filter(tasks, o, todayIso) {
        var q = String((o && o.q) || "").trim().toLowerCase();
        return (tasks || []).filter(function (t) {
            if (!inTab(t, (o && o.tab) || "all", todayIso)) return false;
            if (o && o.priority && prio(t) !== o.priority) return false;
            if (q && String(t.text || "").toLowerCase().indexOf(q) === -1) return false;
            return true;
        });
    }

    // المثبّتة أولاً دائماً، ثم الترتيب المختار. sort: created | due ، dir: desc (الأحدث) | asc (الأقدم)
    function sort(tasks, o) {
        var by = (o && o.sort) === "due" ? "due" : "created", mul = (o && o.dir) === "asc" ? 1 : -1;
        function key(t) {
            if (by === "due") return t.dueDate ? new Date(t.dueDate + "T00:00:00").getTime() : null;
            var c = toMs(t.createdAt); return c === null ? Date.now() : c;
        }
        return (tasks || []).slice().sort(function (a, b) {
            var pa = a.pinned ? 1 : 0, pb = b.pinned ? 1 : 0;
            if (pa !== pb) return pb - pa;
            var ka = key(a), kb = key(b);
            if (ka === null && kb === null) return 0;
            if (ka === null) return 1;      // بلا موعد: دائماً بالأسفل
            if (kb === null) return -1;
            return (ka - kb) * mul;
        });
    }

    // سجل المهمة: ما حُفظ + سطري الإنشاء/الإنجاز المشتقّين للمهام القديمة (التي لا سجل لها)
    function history(t) {
        var h = Array.isArray(t && t.history) ? t.history.slice() : [];
        var hasCreate = h.some(function (x) { return x && x.act === "create"; });
        var c = toMs(t && t.createdAt);
        if (!hasCreate && c !== null) h.push({ at: c, by: "", act: "create", text: "إضافة المهمة" });
        var done = toMs(t && t.completedAt);
        if (done !== null && status(t) === "completed" && !h.some(function (x) { return x && (x.act === "done" || x.act === "donenote" || (x.act === "status" && /مكتملة/.test(x.text || ""))) && Math.abs((x.at || 0) - done) < 120000; }))
            h.push({ at: done, by: "", act: "status", text: "تم الإنجاز" });
        return h.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    }

    // ---------- مسار تنفيذ المهمة (حقل wf الاختياري؛ المهام القديمة بلا wf تُعرض «جديدة») ----------
    var WF_LABEL = { new: "جديدة", inprogress: "قيد التنفيذ", waiting: "بانتظار إجراء", completed: "مكتملة" };
    var WF_SETTABLE = ["inprogress", "waiting"];   // ما يختاره المهندس يدوياً مع الملاحظة
    var NOTE_MAX = 1000;
    function wf(t) {
        if (status(t) === "completed") return "completed";
        return t && WF_LABEL[t.wf] && t.wf !== "completed" ? t.wf : "new";
    }
    function clip(x, n) { x = String(x == null ? "" : x).replace(/\s+/g, " ").trim(); return x.length > n ? x.slice(0, n - 1) + "…" : x; }

    // يبني نتيجة إجراء المهندس: { error } أو { fields, entry, notify }
    //  kind: "done" (تم إنجاز المهمة) | "note" (ملاحظة بلا إنجاز) | "donenote" (إنجاز مع ملاحظة إلزامية)
    //  o: { by, byUid, note, wf (اختياري مع الملاحظة), at }
    // الجهة التي يُوجَّه لها «الاستفسار» (يظهر إشعارها لها وللمدير فقط)
    var INQUIRY_TARGET = { name: "م. زيد", email: "zaidalhaddad88@gmail.com" };
    function buildAction(task, kind, o) {
        o = o || {};
        var by = String(o.by || "").trim(), at = o.at || Date.now(), note = String(o.note == null ? "" : o.note).trim();
        if (!task) return { error: "المهمة غير موجودة" };
        if (!by) return { error: "تعذّر تحديد اسم المهندس" };
        if (kind !== "done" && kind !== "note" && kind !== "donenote" && kind !== "inquiry" && kind !== "partial") return { error: "إجراء غير معروف" };
        if (status(task) === "completed" && kind !== "note") return { error: "المهمة مكتملة بالفعل" };
        var remaining = String(o.remaining == null ? "" : o.remaining).trim();
        if (kind === "partial") {
            if (!note) return { error: "اكتب ما تم إنجازه" };
            if (!remaining) return { error: "اكتب المتبقي من المهمة" };
            if (remaining.length > NOTE_MAX) return { error: "النص أطول من " + NOTE_MAX + " حرفاً" };
        }
        if ((kind === "note" || kind === "donenote" || kind === "inquiry") && !note) return { error: kind === "donenote" ? "الملاحظة إلزامية عند الإنجاز مع ملاحظة" : kind === "inquiry" ? "اكتب نص الاستفسار أولاً" : "اكتب الملاحظة أولاً" };
        if (note.length > NOTE_MAX) return { error: "الملاحظة أطول من " + NOTE_MAX + " حرفاً" };
        var base = { at: at, by: by, byUid: o.byUid || "" };
        var fields, entry, label;
        if (kind === "partial") {
            fields = { partialDone: clip(note, 300), partialRemaining: clip(remaining, 300), partialAt: at, partialBy: by };
            if (status(task) !== "completed") fields.wf = "inprogress";
            entry = Object.assign({}, base, { act: "partial", text: "إنجاز جزئي — تم: " + note + " | المتبقي: " + remaining, done: note, remaining: remaining });
            label = "إنجاز جزئي لمهمة";
        } else if (kind === "inquiry") {
            fields = { inquiryOpen: true, inquiryTo: INQUIRY_TARGET.email, inquiryBy: by, inquiryAt: at, inquiryText: clip(note, 300) };
            entry = Object.assign({}, base, { act: "inquiry", text: "استفسار إلى " + INQUIRY_TARGET.name + ": " + note });
            label = "استفسار إلى " + INQUIRY_TARGET.name;
        } else if (kind === "note") {
            fields = {};
            if (task.inquiryOpen === true && o.canAnswer === true) { fields.inquiryOpen = false; fields.inquiryAnsweredBy = by; fields.inquiryAnsweredAt = at; }
            if (o.wf && WF_SETTABLE.indexOf(o.wf) !== -1 && status(task) !== "completed") fields.wf = o.wf;
            entry = Object.assign({}, base, { act: "note", text: note });
            if (fields.wf) entry.wf = fields.wf;
            label = "ملاحظة جديدة";
        } else {
            fields = { status: "completed", wf: "completed", completedBy: by, completedByUid: o.byUid || "" };
            entry = Object.assign({}, base, { act: kind === "done" ? "done" : "donenote", text: kind === "done" ? "تم إنجاز المهمة" : "تم إنجاز المهمة — " + note });
            if (kind === "donenote") entry.note = note;
            label = kind === "done" ? "تم إنجاز مهمة" : "إنجاز مهمة مع ملاحظة";
        }
        fields.lastUpdate = { at: at, by: by, act: entry.act, text: clip(kind === "done" ? "تم إنجاز المهمة" : kind === "partial" ? "جزئي — المتبقي: " + remaining : note, 120) };
        return {
            fields: fields, entry: entry,
            audience: kind === "inquiry" ? [INQUIRY_TARGET.email] : null,
            answered: kind === "note" && fields.inquiryOpen === false,
            notify: { title: label, body: by + " — " + (task.engineer || "") + ": " + clip(task.text, 70) + (kind === "partial" ? " | تم: " + clip(note, 60) + " | المتبقي: " + clip(remaining, 60) : note ? " | " + clip(note, 90) : "") }
        };
    }

    // آخر تحديث: الحقل المحفوظ، وإلا آخر عنصر بالسجل
    function lastUpdate(t) {
        if (t && t.lastUpdate && t.lastUpdate.at) return t.lastUpdate;
        var h = history(t);
        if (!h.length) return null;
        var x = h[0];
        return { at: x.at, by: x.by || "", act: x.act, text: x.text || "" };
    }

    // هل يحق لهذا الحساب تنفيذ إجراءات على مهام هذا المهندس؟ (نفس منطق قواعد Firestore)
    //  map: ربط المهندسين بالبريد (null = لم يُفعَّل الربط بعد → السلوك القديم)
    function canActOn(map, email, isAdmin, engineer) {
        if (isAdmin) return true;
        if (map === null || map === undefined) return true;
        var e = String(map[engineer] || "").trim().toLowerCase();
        return !!e && e === String(email || "").trim().toLowerCase();
    }

    return {
        canActOn: canActOn, INQUIRY_TARGET: INQUIRY_TARGET, WF_LABEL: WF_LABEL, WF_SETTABLE: WF_SETTABLE, NOTE_MAX: NOTE_MAX, wf: wf, buildAction: buildAction, lastUpdate: lastUpdate,
        PRIORITIES: PRIORITIES, PRIORITY_LABEL: PRIORITY_LABEL, STATUS_LABEL: STATUS_LABEL,
        toMs: toMs, isoOf: isoOf, fmtDate: fmtDate, fmtMs: fmtMs, prio: prio, status: status, isOverdue: isOverdue,
        daysSince: daysSince, overdueDays: overdueDays, stats: stats, inTab: inTab, counts: counts,
        filter: filter, sort: sort, history: history
    };
});
