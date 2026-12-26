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

    var extra = {}; // أيام مضافة من الموقع (Firestore) حسب الشهر "YYYY-MM"
    var loaded = {}; // أشهر سبق تحميلها من Firestore للمقارنة وملخص السنة
    var state = { year: 0, month: 0, html: "", stats: "", dash: "", showStats: false, generated: false };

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

    // أيام الشهر = البيانات الثابتة + الأيام المضافة من الموقع (المضافة تغلب نفس التاريخ)
    function dataFor(key) {
        var base = (window.MW_DATA || {})[key] || [], ex = extra[key] || [];
        if (!ex.length) return base;
        var map = {};
        base.forEach(function (d) { map[d.d] = d; });
        ex.forEach(function (d) { if (d.rows && d.rows.length) map[d.d] = d; else delete map[d.d]; });
        return Object.keys(map).sort().map(function (k) { return map[k]; });
    }
    function allData() {
        var out = {}, all = window.MW_DATA || {};
        Object.keys(all).forEach(function (k) { out[k] = all[k]; });
        Object.keys(extra).forEach(function (k) { out[k] = dataFor(k); });
        return out;
    }

    function monthDays(y, m) {
        var key = y + "-" + String(m + 1).padStart(2, "0");
        var data = dataFor(key);
        if (data && data.length) return { days: data, hasData: true };
        var n = new Date(y, m + 1, 0).getDate(), days = [];
        for (var d = 1; d <= n; d++) days.push(blankDay(y, m, d));
        return { days: days, hasData: false };
    }

    function dotsOn() {
        if (typeof window.permCan !== "function") return true;
        return window.permCan("medwaste", "edit") || window.permCan("medwaste", "delete");
    }
    function dots(iso, shift) {
        return ' <button type="button" class="mw-dots" aria-label="خيارات" onclick="mwMenu(event,\'' + iso + '\',\'' + (shift || "") + '\')">⋮</button>';
    }

    // اسم من أدخل الشفت (يظهر داخل خانة ص / م)؛ للأيام القديمة بلا اسم شفت يُستعمل آخر من حدّث اليوم
    function who(day, shift) {
        var nm = (day.sb && day.sb[shift]) || day.by;
        return nm && String(nm).indexOf("@") < 0 ? '<small class="mw-by">' + esc(nm) + "</small>" : "";
    }

    function tableHtml(days) {
        var withDots = dotsOn();
        var out = "<tr>" + HEAD.map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("") + "</tr>";
        var G = { a: 0, b: 0, w: 0 };
        days.forEach(function (day) {
            var p = day.d.split("-"), dt = new Date(+p[0], +p[1] - 1, +p[2]);
            var t = { a: 0, b: 0, w: 0 };
            day.rows.forEach(function (r, i) {
                out += "<tr" + (i === 0 ? ' class="mw-first"' : "") + "><td>" + (i === 0 ? (+p[2]) + "/" + (+p[1]) + "/" + p[0] + (withDots ? dots(day.d, "") : "") : "") + "</td><td>" + (i === 0 ? DAYS[dt.getDay()] : "") + "</td><td>" +
                    esc(r[0]) + (withDots && r[0] ? dots(day.d, r[0]) : "") + (r[0] ? who(day, r[0]) : "") + "</td><td>" + esc(r[1]) + "</td><td>" + esc(r[2]) + "</td><td>" + esc(r[3]) + "</td><td>" + esc(r[4]) + "</td></tr>";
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
        var now = new Date(), yearOpts = "", lim = limited();
        for (var y = now.getFullYear() - 2; y <= now.getFullYear() + 1; y++) {
            if (lim && y !== state.year) continue;
            yearOpts += '<option value="' + y + '"' + (y === state.year ? " selected" : "") + ">" + y + "</option>";
        }
        var monthOpts = MONTHS.map(function (n, i) {
            if (lim && i !== state.month) return "";
            return '<option value="' + i + '"' + (i === state.month ? " selected" : "") + ">" + n + "</option>";
        }).join("");

        var step = function (d, label, path) {
            return lim ? "" : '<button type="button" class="mwd-step" aria-label="' + label + '" title="' + label + '" onclick="mwStep(' + d + ')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg></button>';
        };
        host.innerHTML =
            '<header class="mwd-head"><div class="mwd-pick">' + step(-1, "الشهر السابق", "m9 5 7 7-7 7") +
            '<select id="mwMonth" aria-label="الشهر" onchange="mwPick()"' + (lim ? " disabled" : "") + '>' + monthOpts + "</select>" +
            '<select id="mwYear" aria-label="السنة" onchange="mwPick()"' + (lim ? " disabled" : "") + '>' + yearOpts + "</select>" +
            step(1, "الشهر التالي", "m15 5-7 7 7 7") + "</div>" +
            '<div class="mwd-acts"><button type="button" class="mw-btn" onclick="mwAdd()">إضافة نفايات اليوم</button>' +
            '<button type="button" class="mw-btn is-secondary" aria-pressed="' + state.showStats + '" onclick="mwStats()"' + (state.stats ? "" : " disabled") + ">الإحصائيات</button>" +
            '<span class="mw-exp"><button type="button" class="mw-expbtn" id="mwExpBtn" aria-haspopup="menu" aria-expanded="false" onclick="mwExpToggle(event)"' + (state.generated || dotsOn() ? "" : " disabled") + ">" +
              '<span class="mw-expbtn-ic">⬇</span><span class="mw-expbtn-t">تصدير</span><span class="mw-expbtn-ch">▾</span></button>' +
            '<div class="mw-exp-menu" id="mwExpMenu" role="menu" hidden>' +
              '<div class="mw-exp-h">تصدير الجدول</div>' +
              '<button type="button" role="menuitem" class="mw-exp-i"' + (state.generated ? "" : " disabled") + ' onclick="mwExpPick(mwPrint)"><span class="mw-exp-ic is-print">🖨️</span><span><b>طباعة</b><small>بترويسة الشركة والشعار</small></span></button>' +
              '<button type="button" role="menuitem" class="mw-exp-i"' + (state.generated ? "" : " disabled") + ' onclick="mwExpPick(mwPdf)"><span class="mw-exp-ic is-pdf">📄</span><span><b>PDF</b><small>حفظ كملف للمشاركة</small></span></button>' +
              '<button type="button" role="menuitem" class="mw-exp-i"' + (state.generated ? "" : " disabled") + ' onclick="mwExpPick(mwExcel)"><span class="mw-exp-ic is-xl">📊</span><span><b>Excel</b><small>جدول قابل للتعديل</small></span></button>' +
              (dotsOn() ? '<div class="mw-exp-sep"></div><button type="button" role="menuitem" class="mw-exp-i is-trash" onclick="mwExpPick(mwTrash)"><span class="mw-exp-ic is-trash">🗑️</span><span><b>سلة المحذوفات</b><small>استرجاع المحذوف خلال أسبوع</small></span></button>' : "") +
            '</div></span>' +
            "</div></header>" +
            state.dash +
            (state.showStats ? state.stats || "" : "") +
            state.html;
    }

    // قائمة التصدير (طباعة / PDF / Excel / سلة المحذوفات)
    function expClose() {
        var mn = document.getElementById("mwExpMenu"), bt = document.getElementById("mwExpBtn");
        if (mn) mn.hidden = true; if (bt) { bt.setAttribute("aria-expanded", "false"); bt.classList.remove("is-open"); }
        document.removeEventListener("click", expOutside, true);
        document.removeEventListener("keydown", expKey, true);
    }
    function expOutside(e) { var w = e.target.closest && e.target.closest(".mw-exp"); if (!w) expClose(); }
    function expKey(e) { if (e.key === "Escape") expClose(); }
    window.mwExpToggle = function (ev) {
        if (ev) ev.stopPropagation();
        var mn = document.getElementById("mwExpMenu"), bt = document.getElementById("mwExpBtn"); if (!mn || !bt) return;
        if (!mn.hidden) { expClose(); return; }
        mn.hidden = false; mn.style.transform = "";
        bt.setAttribute("aria-expanded", "true"); bt.classList.add("is-open");
        // إبقاء القائمة داخل الشاشة
        var r = mn.getBoundingClientRect(), vw = document.documentElement.clientWidth, dx = 0;
        if (r.left < 8) dx = 8 - r.left; else if (r.right > vw - 8) dx = (vw - 8) - r.right;
        if (dx) mn.style.transform = "translateX(" + dx + "px)";
        document.addEventListener("click", expOutside, true);
        document.addEventListener("keydown", expKey, true);
    };
    window.mwExpPick = function (fn) { expClose(); if (typeof fn === "function") fn(); };

    window.mwStats = function () {
        state.showStats = !state.showStats;
        render();
        if (!state.showStats) return;
        var box = document.getElementById("mwStatsBox");
        if (box) box.scrollIntoView({ behavior: "smooth", block: "start" });
        // ملخص السنة يحتاج كل أشهرها، والأشهر الحديثة محفوظة بـ Firestore لا بالملف الثابت
        for (var m = 0; m <= state.month; m++) loadOther(state.year, m);
    };
    window.mwStep = function (d) {
        var t = new Date(state.year, state.month + d, 1), now = new Date().getFullYear();
        if (t.getFullYear() < now - 2 || t.getFullYear() > now + 1) return;
        state.year = t.getFullYear(); state.month = t.getMonth();
        build();
    };

    // تحميل شهر غير المعروض (مرة واحدة) ثم تحديث الأرقام. المستخدم المقيَّد بالشهر الحالي لا يحمّل غيره.
    function loadOther(y, m) {
        var t = new Date(y, m, 1), key = window.MWCore.key(t.getFullYear(), t.getMonth());
        if (limited() || loaded[key] || !window.MWEntry || !window.MWEntry.load || key === window.MWCore.key(state.year, state.month)) return;
        loaded[key] = true;
        window.MWEntry.load(t.getFullYear(), t.getMonth()).then(function (days) {
            if (!days) { delete loaded[key]; return; }
            if (!days.length) return;
            extra[key] = days;
            build(true);
        });
    }

    window.mwPick = function () {
        state.month = Number(document.getElementById("mwMonth").value);
        state.year = Number(document.getElementById("mwYear").value);
        build();
    };

    function limited() { return !!(window.permMwCurrentOnly && window.permMwCurrentOnly()); }
    function clampMonth() {
        if (!limited()) return;
        var n = new Date(); state.year = n.getFullYear(); state.month = n.getMonth();
    }

    function build(skipLoad) {
        clampMonth();
        var md = monthDays(state.year, state.month);
        var t = tableHtml(md.days);
        var all = allData(), has = md.hasData && !!window.MWStats;
        state.stats = has ? window.MWStats.html(state.year, state.month, all) : "";
        state.dash = has ? window.MWStats.dash(state.year, state.month, all) : "";
        state.html = '<section class="mwd-panel"><h3>جدول ' + esc(MONTHS[state.month] + " " + state.year) + "</h3>" +
            (md.hasData ? "" : '<p class="mw-muted">لا توجد أوزان مسجّلة لهذا الشهر. هذا جدول فارغ بنفس الشكل.</p>') +
            '<div class="mw-wrap">' + t.html + "</div></section>";
        state.generated = true;
        render();
        // تحميل الأيام المضافة من الموقع لهذا الشهر ثم إعادة الرسم
        if (!skipLoad && window.MWEntry && window.MWEntry.load) {
            var y = state.year, m = state.month, key = y + "-" + String(m + 1).padStart(2, "0");
            window.MWEntry.load(y, m).then(function (days) {
                if (!days || y !== state.year || m !== state.month) return;
                extra[key] = days;
                loaded[key] = true;
                if (days.length) build(true);
            });
            loadOther(y, m - 1); // للمقارنة مع الشهر السابق
        }
    }

    window.MWCore = {
        key: function (y, m) { return y + "-" + String(m + 1).padStart(2, "0"); },
        dayOf: function (iso) {
            var p = iso.split("-"), k = p[0] + "-" + p[1], a = dataFor(k);
            for (var i = 0; i < a.length; i++) if (a[i].d === iso) return a[i];
            return null;
        },
        blankDay: blankDay,
        hasStatic: function (iso) { return ((window.MW_DATA || {})[iso.slice(0, 7)] || []).some(function (x) { return x.d === iso; }); },
        isStored: function (iso) { return (extra[iso.slice(0, 7)] || []).some(function (x) { return x.d === iso; }); },
        removeDay: function (iso) { var k = iso.slice(0, 7); extra[k] = (extra[k] || []).filter(function (x) { return x.d !== iso; }); },
        setDay: function (day) {
            var k = day.d.slice(0, 7), a = (extra[k] || []).filter(function (x) { return x.d !== day.d; });
            a.push(day); a.sort(function (x, y) { return x.d < y.d ? -1 : 1; }); extra[k] = a;
        },
        refresh: function () { var p = state; if (p.year) build(true); },
        goto: function (iso) { var p = iso.split("-"); state.year = +p[0]; state.month = +p[1] - 1; build(); },
        departments: function () {
            var set = {}, all = allData();
            BLANK_MORNING.concat(BLANK_EVENING).forEach(function (d) { set[d] = 1; });
            Object.keys(all).forEach(function (k) { all[k].forEach(function (d) { d.rows.forEach(function (r) { if (r[1] && !/^الردهات\s/.test(String(r[1])) && r[1] !== "العناية المركزة") set[r[1]] = 1; }); }); });   // الردهات الفرعية (ط1، ط2، الجراحة...) لا تُقترح: نبقي «الردهات» فقط، و«العناية المركزة» لا تُقترح (يبقى «الانعاش»)
            return Object.keys(set);
        }
    };

    // الطباعة: نفس ترويسة التقارير (شعار + اسم الشركة + تاريخ الطباعة) ثم جدول الشهر كما يظهر بالشاشة
    window.mwPrint = function () {
        if (!state.generated) return;
        if (!window.ReportKit || !window.ReportKit.print) {
            if (typeof showMessage === "function") showMessage("أداة التقارير غير محمّلة، حدّث الصفحة وحاول مرة ثانية", "error");
            return;
        }
        var md = monthDays(state.year, state.month), t = tableHtml(md.days);
        window.ReportKit.print({
            title: "أوزان النفايات الطبية — " + MONTHS[state.month] + " " + state.year,
            subtitle: md.hasData ? "إجمالي الشهر: الأكياس " + t.g.a + " — الصناديق " + t.g.b + " — الوزن " + num(t.g.w) + " كغم" : "لا توجد أوزان مسجّلة لهذا الشهر — جدول فارغ بنفس الشكل.",
            css: "table{font-size:11px}th{background:#bdd7ee;color:#111}th,td{border-color:#444;padding:3px 5px;height:17px}tr:nth-child(even) td{background:#fff}.mw-total td{background:#ffff00!important;font-weight:700}.mw-dots{display:none}",
            sections: [{ heading: "", html: t.html }]
        });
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
        // يفتح دائماً على الشهر الحالي
        var n = new Date();
        state.year = n.getFullYear(); state.month = n.getMonth();
        build();
    };
})();
