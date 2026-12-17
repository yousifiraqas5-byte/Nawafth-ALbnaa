/* ============================================================
 * medwaste.js — قسم «النفايات الطبية»
 * مستقل عن script.js: يستخدم showPage فقط.
 * البيانات في medwaste-data.js (window.MW_DATA) حسب الشهر "YYYY-MM":
 *   [{ d: "YYYY-MM-DD", rows: [[الشفت, القسم, الأكياس, الصناديق, الوزن], ...] }]
 * عند فتح القسم أو تغيير الشهر يظهر الجدول مباشرة (بدون زر)؛ يعرض جدول الشهر المختار (بياناته إن وُجدت، وإلا جدول فارغ بنفس الشكل).
 * لإضافة شهر جديد: أضف مفتاحه في MW_DATA. لا يحفظ شيئاً في Firestore.
 * ============================================================ */
(function () {
    "use strict";

    var MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];
    var DAYS = ["الاحد", "الاثنين", "الثلاثاء", "الاربعاء", "الخميس", "الجمعة", "السبت"];
    var HEAD = ["التاريخ", "اليوم", "الشفت", "القسم", "عدد الاكياس", "عدد صناديق الامان", "وزن الاكياس والصناديق"];
    // هيكل الجدول الفارغ لشهر ما فيه بيانات (مأخوذ من نمط الأيام العادية)
    var BLANK_MORNING = ["الطوارئ", "العمليات", "الردهات", "المختبر"];
    var BLANK_EVENING = ["الطوارئ", "العمليات", "الاستشارية"];

    var state = { year: 0, month: 0, html: "", generated: false };

    function esc(t) {
        return String(t === null || t === undefined ? "" : t).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }
    function num(n) { return Math.round(n * 100) / 100; }

    function blankDay(y, m, d) {
        var dow = new Date(y, m, d).getDay();
        var rows = [];
        BLANK_MORNING.forEach(function (p, i) { rows.push([i === 0 ? "ص" : "", p, "", "", ""]); });
        if (dow !== 5) BLANK_EVENING.forEach(function (p, i) { rows.push([i === 0 ? "م" : "", p, "", "", ""]); });
        return { d: y + "-" + String(m + 1).padStart(2, "0") + "-" + String(d).padStart(2, "0"), rows: rows };
    }

    function monthDays(y, m) {
        var key = y + "-" + String(m + 1).padStart(2, "0");
        var data = (window.MW_DATA || {})[key];
        if (data && data.length) return { days: data, hasData: true };
        var n = new Date(y, m + 1, 0).getDate(), days = [];
        for (var d = 1; d <= n; d++) days.push(blankDay(y, m, d));
        return { days: days, hasData: false };
    }

    function tableHtml(days) {
        var out = "<tr>" + HEAD.map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("") + "</tr>";
        var G = { a: 0, b: 0, w: 0 };
        days.forEach(function (day) {
            var p = day.d.split("-"), dt = new Date(+p[0], +p[1] - 1, +p[2]);
            var t = { a: 0, b: 0, w: 0 };
            day.rows.forEach(function (r, i) {
                out += "<tr><td>" + (i === 0 ? (+p[2]) + "/" + (+p[1]) + "/" + p[0] : "") + "</td><td>" + (i === 0 ? DAYS[dt.getDay()] : "") + "</td><td>" +
                    esc(r[0]) + "</td><td>" + esc(r[1]) + "</td><td>" + esc(r[2]) + "</td><td>" + esc(r[3]) + "</td><td>" + esc(r[4]) + "</td></tr>";
                t.a += Number(r[2]) || 0; t.b += Number(r[3]) || 0; t.w += Number(r[4]) || 0;
            });
            out += '<tr class="mw-total"><td></td><td></td><td></td><td>المجموع</td><td>' + t.a + "</td><td>" + t.b + "</td><td>" + num(t.w) + "</td></tr>";
            G.a += t.a; G.b += t.b; G.w += t.w;
        });
        return { html: '<table class="mw-table"><thead>' + out.split("</tr>")[0] + "</tr></thead><tbody>" + out.substring(out.indexOf("</tr>") + 5) + "</tbody></table>", g: G };
    }

    function render() {
        var host = document.getElementById("medWasteContent");
        if (!host) return;
        var now = new Date(), yearOpts = "";
        for (var y = now.getFullYear() - 2; y <= now.getFullYear() + 1; y++) {
            yearOpts += '<option value="' + y + '"' + (y === state.year ? " selected" : "") + ">" + y + "</option>";
        }
        var monthOpts = MONTHS.map(function (n, i) {
            return '<option value="' + i + '"' + (i === state.month ? " selected" : "") + ">" + n + "</option>";
        }).join("");

        host.innerHTML =
            '<div class="mw-bar">' +
            '<label>الشهر <select id="mwMonth" onchange="mwPick()">' + monthOpts + "</select></label>" +
            '<label>السنة <select id="mwYear" onchange="mwPick()">' + yearOpts + "</select></label>" +
            '<button type="button" class="mw-btn is-secondary" onclick="mwPrint()"' + (state.generated ? "" : " disabled") + ">طباعة</button>" +
            "</div>" +
            state.html;
    }

    window.mwPick = function () {
        state.month = Number(document.getElementById("mwMonth").value);
        state.year = Number(document.getElementById("mwYear").value);
        build();
    };

    function build() {
        var md = monthDays(state.year, state.month);
        var t = tableHtml(md.days);
        var title = "أوزان النفايات الطبية — " + MONTHS[state.month] + " " + state.year;
        var sum = md.hasData
            ? '<div class="mw-sum">إجمالي الشهر: الأكياس <b>' + t.g.a + "</b> — الصناديق <b>" + t.g.b + "</b> — الوزن <b>" + num(t.g.w) + "</b> كغم</div>"
            : '<p class="mw-muted">لا توجد أوزان مسجّلة لهذا الشهر — هذا جدول فارغ بنفس الشكل.</p>';
        state.html = '<div class="mw-title">' + esc(title) + "</div>" + sum + '<div class="mw-wrap">' + t.html + "</div>";
        state.generated = true;
        render();
    }

    window.mwPrint = function () {
        if (!state.generated) return;
        var w = window.open("", "_blank");
        if (!w) { if (typeof showMessage === "function") showMessage("اسمح بالنوافذ المنبثقة للطباعة", "error"); return; }
        var css = "body{font-family:Tahoma,Arial,sans-serif;direction:rtl;padding:16px}" +
            ".mw-title{font-size:16px;font-weight:800;margin:6px 0}.mw-sum{margin:0 0 8px;font-size:13px}" +
            "table{width:100%;border-collapse:collapse;font-size:12px}" +
            "th,td{border:1px solid #444;padding:4px 6px;text-align:center;height:18px}th{background:#bdd7ee}" +
            ".mw-total td{background:#ffff00;font-weight:700}tr{page-break-inside:avoid}";
        w.document.write('<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>النفايات الطبية</title><style>' + css + "</style></head><body>" + state.html + "</body></html>");
        w.document.close();
        w.focus();
        w.print();
    };

    window.openMedWaste = function () {
        showPage("medWastePage");
        if (!state.year) {
            // يفتح مباشرة على آخر شهر فيه أوزان مسجّلة (وإلا الشهر الحالي)
            var keys = Object.keys(window.MW_DATA || {}).sort(), n = new Date();
            if (keys.length) { var k = keys[keys.length - 1].split("-"); state.year = +k[0]; state.month = +k[1] - 1; }
            else { state.year = n.getFullYear(); state.month = n.getMonth(); }
        }
        build();
    };
})();
