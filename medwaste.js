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

    var state = { year: 0, month: 0, html: "", stats: "", showStats: false, generated: false };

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
            '<button type="button" class="mw-btn' + (state.showStats ? "" : " is-secondary") + '" onclick="mwStats()"' + (state.stats ? "" : " disabled") + ">📊 الإحصائيات</button>" +
            '<button type="button" class="mw-btn is-secondary" onclick="mwPrint()"' + (state.generated ? "" : " disabled") + ">طباعة</button>" +
            '<button type="button" class="mw-btn is-secondary" onclick="mwExcel()"' + (state.generated ? "" : " disabled") + ">📥 تصدير Excel</button>" +
            '<button type="button" class="mw-btn is-secondary" onclick="mwPdf()"' + (state.generated ? "" : " disabled") + ">📄 تصدير PDF</button>" +
            "</div>" +
            (state.showStats ? state.stats || "" : "") +
            state.html;
    }

    window.mwStats = function () {
        state.showStats = !state.showStats;
        render();
    };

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
        var stats = md.hasData && window.MWStats ? window.MWStats.html(state.year, state.month, window.MW_DATA || {}) : "";
        state.stats = stats;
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

    // ---------- تصدير Excel ----------
    function loadXlsx() {
        return new Promise(function (resolve, reject) {
            if (window.XLSX) return resolve(window.XLSX);
            var sc = document.createElement("script");
            sc.src = "vendor/xlsx.full.min.js";
            sc.onload = function () { window.XLSX ? resolve(window.XLSX) : reject(new Error("XLSX غير متاح")); };
            sc.onerror = function () { reject(new Error("تعذر تحميل مكتبة Excel")); };
            document.head.appendChild(sc);
        });
    }

    // يبني صفوف الورقتين من نفس بيانات الجدول المعروض (دالة بلا DOM)
    function buildSheets(days) {
        var rows = [HEAD.slice()], daily = [["التاريخ", "اليوم", "عدد الاكياس", "عدد صناديق الامان", "الوزن (كغم)"]];
        var G = { a: 0, b: 0, w: 0 };
        days.forEach(function (day) {
            var p = day.d.split("-"), dt = new Date(+p[0], +p[1] - 1, +p[2]);
            var label = (+p[2]) + "/" + (+p[1]) + "/" + p[0], dn = DAYS[dt.getDay()];
            var t = { a: 0, b: 0, w: 0 };
            day.rows.forEach(function (r, i) {
                var a = r[2] === "" || r[2] == null ? "" : Number(r[2]), b = r[3] === "" || r[3] == null ? "" : Number(r[3]), w = r[4] === "" || r[4] == null ? "" : Number(r[4]);
                rows.push([i === 0 ? label : "", i === 0 ? dn : "", r[0] || "", r[1] || "", a, b, w]);
                t.a += Number(r[2]) || 0; t.b += Number(r[3]) || 0; t.w += Number(r[4]) || 0;
            });
            rows.push(["", "", "", "المجموع", t.a, t.b, num(t.w)]);
            daily.push([label, dn, t.a, t.b, num(t.w)]);
            G.a += t.a; G.b += t.b; G.w += t.w;
        });
        daily.push(["إجمالي الشهر", "", G.a, G.b, num(G.w)]);
        return { rows: rows, daily: daily, total: G };
    }

    window.mwExcel = async function () {
        if (!state.generated) return;
        try {
            var XLSX = await loadXlsx();
            var md = monthDays(state.year, state.month), b = buildSheets(md.days);
            var wb = XLSX.utils.book_new();
            var s1 = XLSX.utils.aoa_to_sheet(b.rows);
            s1["!cols"] = [{ wch: 12 }, { wch: 10 }, { wch: 8 }, { wch: 14 }, { wch: 12 }, { wch: 18 }, { wch: 22 }];
            var s2 = XLSX.utils.aoa_to_sheet(b.daily);
            s2["!cols"] = [{ wch: 14 }, { wch: 10 }, { wch: 14 }, { wch: 18 }, { wch: 14 }];
            XLSX.utils.book_append_sheet(wb, s1, "الجدول");
            XLSX.utils.book_append_sheet(wb, s2, "المجاميع اليومية");
            wb.Workbook = { Views: [{ RTL: true }] };
            XLSX.writeFile(wb, "medical-waste_" + state.year + "-" + String(state.month + 1).padStart(2, "0") + ".xlsx");
        } catch (e) {
            if (typeof showMessage === "function") showMessage("تعذر إنشاء ملف Excel: " + (e.message || e), "error");
        }
    };

    // ---------- تصدير PDF (نفس تنسيق تقارير الموقع: ترويسة الشركة + جداول + خانات التوقيع) ----------
    window.mwPdf = function () {
        if (!state.generated) return;
        if (!window.ReportKit || !window.ReportKit.print) {
            if (typeof showMessage === "function") showMessage("أداة التقارير غير محمّلة، حدّث الصفحة وحاول مرة ثانية", "error");
            return;
        }
        var md = monthDays(state.year, state.month), b = buildSheets(md.days);
        var daily = b.daily.slice(1, -1), g = b.daily[b.daily.length - 1];
        window.ReportKit.print({
            title: "أوزان النفايات الطبية — " + MONTHS[state.month] + " " + state.year,
            subtitle: md.hasData ? "إجمالي الشهر: الأكياس " + b.total.a + " — الصناديق " + b.total.b + " — الوزن " + num(b.total.w) + " كغم" : "لا توجد أوزان مسجّلة لهذا الشهر",
            sections: [
                { heading: "المجاميع اليومية", columns: b.daily[0], rows: daily, totals: g },
                { heading: "الجدول التفصيلي", columns: HEAD.slice(), rows: b.rows.slice(1) }
            ]
        });
    };

    window.openMedWaste = function () {
        showPage("medWastePage");
        state.showStats = false; // الإحصائيات تظهر فقط عند الضغط على زرها
        if (!state.year) {
            // يفتح مباشرة على آخر شهر فيه أوزان مسجّلة (وإلا الشهر الحالي)
            var keys = Object.keys(window.MW_DATA || {}).sort(), n = new Date();
            if (keys.length) { var k = keys[keys.length - 1].split("-"); state.year = +k[0]; state.month = +k[1] - 1; }
            else { state.year = n.getFullYear(); state.month = n.getMonth(); }
        }
        build();
    };
})();
