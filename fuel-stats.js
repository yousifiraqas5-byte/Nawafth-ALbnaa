/* ============================================================
 * fuel-stats.js — إحصائيات صرف الكاز الشهرية للبويلرات (خزان 3 و4)
 * ------------------------------------------------------------
 * جدول الصرفيات الشهرية أدخله المستخدم (سجل تاريخي ثابت، لا يمس أي بيانات بـ Firestore).
 * لإضافة شهر جديد: أضف سطراً لمصفوفة FuelStats.MONTHLY أدناه {y, m, liters}.
 * ============================================================ */
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory(null);
    else root.FuelStats = factory(root);
})(typeof self !== "undefined" ? self : this, function (root) {
    "use strict";
    var MONTH_NAMES = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];
    var MONTHLY = [
        { y: 2026, m: 5, liters: 2500 },
        { y: 2026, m: 6, liters: 2500 },
        { y: 2026, m: 7, liters: 2430 },
        { y: 2026, m: 8, liters: 5220 },
        { y: 2026, m: 9, liters: 3195 },
        { y: 2026, m: 10, liters: 2385 },
        { y: 2026, m: 11, liters: 5535 }
    ];

    function summarize(rows) {
        rows = (rows || []).filter(function (r) { return r && isFinite(r.liters); });
        var total = rows.reduce(function (s, r) { return s + r.liters; }, 0);
        var max = rows.reduce(function (b, r) { return !b || r.liters > b.liters ? r : b; }, null);
        var min = rows.reduce(function (b, r) { return !b || r.liters < b.liters ? r : b; }, null);
        return { count: rows.length, total: total, avg: rows.length ? total / rows.length : 0, max: max, min: min };
    }
    function fmt(n) { return (Math.round(Number(n) * 10) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 }); }
    var api = { MONTH_NAMES: MONTH_NAMES, MONTHLY: MONTHLY, summarize: summarize, fmt: fmt };
    if (!root) return api;

    function esc(t) { return typeof escapeHTML === "function" ? escapeHTML(t) : String(t == null ? "" : t); }
    function mName(r) { return MONTH_NAMES[r.m - 1] + " " + r.y; }

    root.closeFuelStats = function () {
        var el = document.getElementById("fstatOverlay"); if (el) el.remove();
        document.removeEventListener("keydown", onKey);
    };
    function onKey(e) { if (e.key === "Escape") root.closeFuelStats(); }

    root.openFuelStats = function () {
        root.closeFuelStats();
        var rows = MONTHLY.slice().sort(function (a, b) { return a.y - b.y || a.m - b.m; }), s = summarize(rows), top = s.max ? s.max.liters : 1;
        var o = document.createElement("div");
        o.id = "fstatOverlay"; o.className = "fuelx-overlay";
        o.addEventListener("click", function (e) { if (e.target === o) root.closeFuelStats(); });
        o.innerHTML = '<div class="fuelx-modal" role="dialog" aria-modal="true" dir="rtl">' +
            '<div class="fuelx-head"><div><div class="fuelx-title">📈 إحصائيات الكاز</div><div class="fuelx-sub">صرفيات الكاز الشهرية للبويلرات — خزان 3 و4 (باللتر)</div></div><button type="button" class="fuelx-close" aria-label="إغلاق" onclick="closeFuelStats()">✕</button></div>' +
            '<div class="fuelx-body">' +
            '<div class="fstat-cards"><div><b>' + fmt(s.total) + '</b><span>إجمالي الصرف (لتر)</span></div><div><b>' + fmt(s.avg) + '</b><span>المعدل الشهري</span></div>' +
            (s.max ? '<div><b>' + fmt(s.max.liters) + '</b><span>الأعلى: ' + esc(MONTH_NAMES[s.max.m - 1]) + "</span></div>" : "") +
            (s.min ? '<div><b>' + fmt(s.min.liters) + '</b><span>الأقل: ' + esc(MONTH_NAMES[s.min.m - 1]) + "</span></div>" : "") + "</div>" +
            '<table class="fstat-table"><thead><tr><th>الشهر</th><th>الكمية (لتر)</th><th>النسبة</th></tr></thead><tbody>' +
            rows.map(function (r) {
                var pct = Math.round(r.liters / top * 100);
                return "<tr><td>" + esc(r.m) + " — " + esc(MONTH_NAMES[r.m - 1]) + "<small> " + r.y + '</small></td><td class="fstat-num">' + fmt(r.liters) + '</td><td><div class="fstat-bar"><i style="width:' + pct + '%"></i></div></td></tr>';
            }).join("") +
            '</tbody><tfoot><tr><td>المجموع</td><td class="fstat-num">' + fmt(s.total) + "</td><td></td></tr></tfoot></table>" +
            '<p class="fstat-note">الأرقام سجل شهري مُدخل يدوياً للبويلرات (خزان 3 و4)، وهي منفصلة عن تقرير الصرف المحسوب من القراءات.</p></div></div>';
        document.body.appendChild(o);
        document.addEventListener("keydown", onKey);
    };
    return api;
});
