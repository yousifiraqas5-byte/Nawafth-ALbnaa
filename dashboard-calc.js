/* ============================================================
 * dashboard-calc.js — منطق لوحة المعلومات الرئيسية (دوال نقية بلا DOM ولا Firebase)
 * يعتمد على TasksCalc و WaterCalc (يُمرَّران كمعاملات حتى تُختبر في Node)
 * ============================================================ */
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.DashCalc = factory();
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    var LOW_DAYS = 14; // الملح/المادة التي تكفي لأقل من هذه المدة تُعتبر تنبيهاً

    function taskSummary(TC, tasks, todayIso) {
        var s = TC.stats(tasks || [], todayIso);
        var overdue = (tasks || []).filter(function (t) { return TC.isOverdue(t, todayIso); })
            .sort(function (a, b) { return TC.overdueDays(b, todayIso) - TC.overdueDays(a, todayIso); });
        var high = (tasks || []).filter(function (t) { return TC.status(t) === "pending" && TC.prio(t) === "high"; });
        return { stats: s, overdue: overdue, high: high };
    }

    function waterSummary(WC, options, entries, now) {
        var out = { shortages: [], low: [], tracked: [] };
        WC.CATEGORIES.forEach(function (c) {
            var types = (options && options[c.id]) || WC.DEFAULT_OPTIONS[c.id] || [];
            WC.summarize(c.id, types, entries || [], now).forEach(function (r) {
                if (r.required > 0 && r.shortage > 0) out.shortages.push({ cat: c, row: r });
                // «يكفي كم يوم» لا يُعتمد إلا إذا كان الصرف مسجَّلاً (وإلا يبدو المخزون أكبر من الحقيقة)
                if (c.trackRate && r.daysLeft !== null && r.used > 0) {
                    out.tracked.push({ cat: c, row: r });
                    if (r.daysLeft <= LOW_DAYS) out.low.push({ cat: c, row: r });
                }
            });
        });
        out.low.sort(function (a, b) { return a.row.daysLeft - b.row.daysLeft; });
        return out;
    }

    function recentEntries(WC, entries, n) {
        return (entries || []).filter(function (e) { return WC.parseDate(e.date); })
            .sort(function (a, b) { return WC.parseDate(b.date) - WC.parseDate(a.date); })
            .slice(0, n || 5);
    }

    // قائمة التنبيهات مرتبة بالأهمية: danger ثم warn
    function buildAlerts(TC, tSum, wSum, todayIso) {
        var a = [];
        if (tSum) {
            tSum.overdue.slice(0, 3).forEach(function (t) {
                a.push({ level: "danger", go: "tasks", text: "مهمة متأخرة " + TC.overdueDays(t, todayIso) + " يوم: " + clip(t.text, 40) + (t.engineer ? " (" + t.engineer + ")" : "") });
            });
            if (tSum.overdue.length > 3) a.push({ level: "danger", go: "tasks", text: "و" + (tSum.overdue.length - 3) + " مهام متأخرة أخرى" });
            if (tSum.high.length) a.push({ level: "warn", go: "tasks", text: tSum.high.length + " مهمة بأولوية عالية قيد التنفيذ" });
        }
        if (wSum) {
            wSum.low.forEach(function (x) {
                a.push({ level: x.row.daysLeft <= 7 ? "danger" : "warn", go: "water", text: x.row.name + " يكفي حوالي " + Math.round(x.row.daysLeft) + " يوم فقط" });
            });
            wSum.shortages.slice(0, 4).forEach(function (x) {
                a.push({ level: "warn", go: "water", text: "نقص " + x.row.name + ": " + x.row.shortage + " " + x.row.unit });
            });
            if (wSum.shortages.length > 4) a.push({ level: "warn", go: "water", text: "و" + (wSum.shortages.length - 4) + " نواقص أخرى بالمياه" });
        }
        var rank = { danger: 0, warn: 1, info: 2 };
        return a.sort(function (x, y) { return rank[x.level] - rank[y.level]; });
    }

    function clip(s, n) { s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; }

    return { LOW_DAYS: LOW_DAYS, taskSummary: taskSummary, waterSummary: waterSummary, recentEntries: recentEntries, buildAlerts: buildAlerts };
});
