/* ============================================================
 * medwaste-stats.js — إحصائيات النفايات الطبية (حساب + عرض).
 * بدون Firestore: يقرأ نفس بيانات window.MW_DATA المعروضة بالجدول.
 *   MWStats.compute(days)  → إحصائيات شهر (دالة نقية بلا DOM)
 *   MWStats.dash(year, month, data) → لوحة الشهر (أرقام + رسم يومي + أقسام)
 *   MWStats.html(year, month, data) → كتلة HTML للإحصائيات
 * ============================================================ */
(function () {
    "use strict";

    var MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];
    var DAYS = ["الاحد", "الاثنين", "الثلاثاء", "الاربعاء", "الخميس", "الجمعة", "السبت"];

    function esc(t) {
        return String(t === null || t === undefined ? "" : t).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }
    function r2(n) { return Math.round(n * 100) / 100; }
    function n0(n) { return Number(n) || 0; }
    function fmt(n) { return String(r2(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }

    // الاسم المعتمد للقسم: يوحّد الهمزات و«ال» التعريف والكتابة الناقصة (أستشارية، ولادة، الانع...)
    // الكتابة الناقصة تُكمَّل فقط إذا طابقت بداية قسم واحد لا غير؛ وأي اسم آخر يبقى كما كُتب
    var KNOWN = ["الطوارئ", "العمليات", "الردهات", "المختبر", "الاستشارية", "الولادة", "الانعاش", "الخدج", "النواظير", "صالة الولادة", "العناية المركزة"];
    function deptKey(t) { return t.replace(/[أإآ]/g, "ا").replace(/ه$/, "ة").replace(/^ال/, ""); }
    // أقسام أضافها المدير (settings/medwasteDepts.list)
    var custom = [];
    function setCustom(list) { custom = (Array.isArray(list) ? list : []).map(String).filter(function (d) { return d && KNOWN.indexOf(d) < 0; }); }
    // القائمة المسموحة للإدخال («العناية المركزة» مقبولة للقديم لكن لا تُقترح: يبقى «الانعاش»)
    function deptList() { return KNOWN.filter(function (d) { return d !== "العناية المركزة"; }).concat(custom); }
    function isKnown(name) { return KNOWN.indexOf(name) >= 0 || custom.indexOf(name) >= 0; }
    function cleanDept(name) {
        var s = String(name || "").replace(/\s+/g, " ").trim(), k = deptKey(s);
        if (!k) return s;
        var same = KNOWN.concat(custom).filter(function (d) { return deptKey(d) === k; });
        if (same.length) return same[0];
        var part = KNOWN.concat(custom).filter(function (d) { return deptKey(d).indexOf(k) === 0; });
        return part.length === 1 ? part[0] : s;
    }

    // توحيد أسماء الأقسام المتشابهة
    function dept(name) {
        var s = cleanDept(name);
        if (!s) return "";
        if (s.indexOf("الردهات") === 0) return "الردهات";
        if (s.indexOf("المختبر") === 0) return "المختبر";
        if (s === "الناظور" || s === "النواظير") return "النواظير";
        return s;
    }

    function dayLabel(d) {
        var p = d.split("-");
        var dt = new Date(+p[0], +p[1] - 1, +p[2]);
        return DAYS[dt.getDay()] + " " + (+p[2]) + "/" + (+p[1]);
    }

    // days: [{d:"YYYY-MM-DD", rows:[[shift, dept, bags, boxes, weight], ...]}]
    function compute(days) {
        var res = { bags: 0, boxes: 0, weight: 0, dayCount: 0, noWeight: 0, daily: [], depts: {}, shifts: {}, hasShift: false };
        (days || []).forEach(function (day) {
            var t = { d: day.d, bags: 0, boxes: 0, weight: 0 }, cur = "";
            (day.rows || []).forEach(function (r) {
                var a = n0(r[2]), b = n0(r[3]), w = n0(r[4]);
                if (r[0]) cur = String(r[0]);
                var dn = dept(r[1]);
                if (!dn && !a && !b && !w) return;
                t.bags += a; t.boxes += b; t.weight += w;
                if ((a || b) && !w) res.noWeight++;
                if (dn) {
                    var x = res.depts[dn] || (res.depts[dn] = { bags: 0, boxes: 0, weight: 0, days: {} });
                    x.bags += a; x.boxes += b; x.weight += w; x.days[day.d] = 1;
                }
                var sk = cur || "";
                if (sk) res.hasShift = true;
                var s = res.shifts[sk || "—"] || (res.shifts[sk || "—"] = { bags: 0, boxes: 0, weight: 0 });
                s.bags += a; s.boxes += b; s.weight += w;
            });
            if (t.bags || t.boxes || t.weight) {
                res.dayCount++;
                res.daily.push(t);
                res.bags += t.bags; res.boxes += t.boxes; res.weight += t.weight;
            }
        });
        res.weight = r2(res.weight);
        res.avgWeight = res.dayCount ? r2(res.weight / res.dayCount) : 0;
        res.avgBags = res.dayCount ? r2(res.bags / res.dayCount) : 0;
        res.avgBoxes = res.dayCount ? r2(res.boxes / res.dayCount) : 0;
        var withW = res.daily.filter(function (x) { return x.weight > 0; });
        res.maxDay = withW.length ? withW.reduce(function (m, x) { return x.weight > m.weight ? x : m; }) : null;
        res.minDay = withW.length ? withW.reduce(function (m, x) { return x.weight < m.weight ? x : m; }) : null;
        res.deptList = Object.keys(res.depts).map(function (k) {
            var x = res.depts[k], dc = Object.keys(x.days).length;
            return { name: k, bags: x.bags, boxes: x.boxes, weight: r2(x.weight), days: dc, avgWeight: dc ? r2(x.weight / dc) : 0, share: res.weight ? x.weight / res.weight * 100 : 0 };
        }).sort(function (a, b) { return b.weight - a.weight; });
        return res;
    }

    function pct(cur, prev) {
        if (!prev) return null;
        return r2((cur - prev) / prev * 100);
    }

    function monthKey(y, m) { return y + "-" + String(m + 1).padStart(2, "0"); }

    // ---------- العرض ----------
    function delta(p) {
        if (p === null) return "";
        var up = p > 0, cls = p === 0 ? "" : up ? " mws-up" : " mws-down";
        return '<span class="mws-delta' + cls + '">' + (p > 0 ? "▲ +" : p < 0 ? "▼ " : "") + p + "%</span>";
    }

    // معدل يومي للشهر الحالي مقابل السابق (المعدل لا المجموع، لأن الشهر الحالي قد لا يكون مكتملاً)
    function prevStats(year, month, data) {
        var pm = month === 0 ? [year - 1, 11] : [year, month - 1];
        var days = (data || {})[monthKey(pm[0], pm[1])];
        return days && days.length ? { name: MONTHS[pm[1]], s: compute(days) } : null;
    }

    // لوحة الشهر: الأرقام الرئيسية، الوزن اليومي، والأقسام
    function dash(year, month, data) {
        var s = compute((data || {})[monthKey(year, month)]);
        if (!s.dayCount) return "";
        var prev = prevStats(year, month, data);
        function fact(label, value, key) {
            var p = prev ? pct(s[key], prev.s[key]) : null;
            return "<div><dt>" + label + "</dt><dd>" + value + (p === null ? "" : delta(p)) + "</dd></div>";
        }
        var out = '<section class="mwd-hero"><div class="mwd-total"><span class="mwd-k">الوزن الكلي</span>' +
            '<b>' + fmt(s.weight) + "<small>كغم</small></b><span class=\"mwd-k\">في " + s.dayCount + " يوم مسجّل</span></div>" +
            '<dl class="mwd-facts">' +
            "<div><dt>الأكياس</dt><dd>" + fmt(s.bags) + "</dd></div><div><dt>صناديق الأمان</dt><dd>" + fmt(s.boxes) + "</dd></div>" +
            fact("معدل الوزن يومياً", fmt(s.avgWeight) + "<small>كغم</small>", "avgWeight") + fact("معدل الأكياس يومياً", fmt(s.avgBags), "avgBags") + "</dl>" +
            (prev ? '<p class="mwd-cmp">الأسهم تقارن المعدل اليومي مع ' + esc(prev.name) + "</p>" : "") + "</section>";

        // الوزن اليومي: كل أيام الشهر حتى آخر يوم مسجّل، حتى تظهر الأيام الناقصة فراغاً
        var by = {}; s.daily.forEach(function (x) { by[x.d] = x; });
        var last = +s.daily[s.daily.length - 1].d.split("-")[2], n = Math.max(last, 10);
        var top = s.maxDay ? s.maxDay.weight : 0, mag = Math.pow(10, Math.floor(Math.log(top || 1) / Math.LN10));
        var max = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map(function (k) { return k * mag; }).filter(function (k) { return k >= top; })[0] || 1;
        var bars = "";
        for (var d = 1; d <= n; d++) {
            var iso = monthKey(year, month) + "-" + String(d).padStart(2, "0"), x = by[iso];
            var tip = x ? dayLabel(iso) + ": " + fmt(x.weight) + " كغم، " + x.bags + " كيس، " + x.boxes + " صندوق" : dayLabel(iso) + ": غير مسجّل";
            bars += '<div class="mwd-col' + (d <= 5 ? " is-start" : d > n - 5 ? " is-end" : "") + '" tabindex="0" data-tip="' + esc(tip) + '">' +
                '<i class="' + (s.maxDay && s.maxDay.d === iso ? "is-max" : "") + '" style="height:' + (x && x.weight ? Math.max(1.5, x.weight / max * 100).toFixed(1) : 0) + '%"></i>' +
                "<em" + (d === 1 || d % 5 === 0 ? ' class="on"' : "") + ">" + d + "</em></div>";
        }
        out += '<div class="mwd-two"><section class="mwd-panel"><h3>الوزن اليومي <small>كغم</small></h3>' +
            '<div class="mwd-chart"><span style="bottom:100%">' + fmt(max) + '</span><span style="bottom:50%">' + fmt(max / 2) + '</span><span style="bottom:0">0</span><div class="mwd-bars">' + bars + "</div></div>" +
            (s.maxDay ? '<p class="mwd-ends"><span><i class="is-max"></i>أعلى يوم: <b>' + esc(dayLabel(s.maxDay.d)) + "</b>، " + fmt(s.maxDay.weight) + " كغم</span><span>أقل يوم: <b>" + esc(dayLabel(s.minDay.d)) + "</b>، " + fmt(s.minDay.weight) + " كغم</span></p>" : "") + "</section>";

        var topW = s.deptList.length ? s.deptList[0].weight : 0;
        out += '<section class="mwd-panel"><h3>حسب القسم</h3><ul class="mwd-depts">' + s.deptList.map(function (x) {
            return "<li><span>" + esc(x.name) + "</span><b>" + fmt(x.weight) + " <small>كغم</small></b><em>" + (Math.round(x.share * 10) / 10) + '%</em><i><u style="width:' + (topW ? (x.weight / topW * 100).toFixed(1) : 0) + '%"></u></i></li>';
        }).join("") + "</ul></section></div>";
        if (s.noWeight) out += '<p class="mws-note">' + s.noWeight + " سجل فيه أكياس أو صناديق بدون وزن، وغير محسوب بالوزن.</p>";
        return out;
    }

    // تفاصيل الإحصائيات (تظهر من زر «الإحصائيات»)
    function html(year, month, data) {
        var cur = (data || {})[monthKey(year, month)];
        if (!cur || !cur.length) return "";
        var s = compute(cur);
        if (!s.dayCount) return "";
        var out = '<div class="mws" id="mwStatsBox"><div class="mws-h">إحصائيات ' + esc(MONTHS[month]) + " " + year + "</div>";

        // 1) حسب القسم
        var maxW = s.deptList.length ? s.deptList[0].weight : 0;
        out += '<div class="mws-sub">حسب القسم</div><div class="mw-wrap"><table class="mws-table"><thead><tr><th>القسم</th><th>الأكياس</th><th>الصناديق</th><th>الوزن (كغم)</th><th>النسبة</th><th>معدل الوزن/يوم</th><th></th></tr></thead><tbody>' +
            s.deptList.map(function (d) {
                return "<tr><td>" + esc(d.name) + "</td><td>" + fmt(d.bags) + "</td><td>" + fmt(d.boxes) + "</td><td>" + fmt(d.weight) + "</td><td>" + r2(d.share) + "%</td><td>" + fmt(d.avgWeight) + '</td><td class="mws-barcell"><i style="width:' + (maxW ? Math.round(d.weight / maxW * 100) : 0) + '%"></i></td></tr>';
            }).join("") +
            "</tbody></table></div>";

        // 2) حسب الشفت
        if (s.hasShift) {
            var keys = Object.keys(s.shifts).filter(function (k) { return k !== "—" || s.shifts[k].weight || s.shifts[k].bags; });
            var nameOf = { "ص": "صباحي", "م": "مسائي", "كامل": "كامل اليوم", "—": "بدون شفت" };
            out += '<div class="mws-sub">حسب الشفت</div><div class="mw-wrap"><table class="mws-table"><thead><tr><th>الشفت</th><th>الأكياس</th><th>الصناديق</th><th>الوزن (كغم)</th></tr></thead><tbody>' +
                keys.map(function (k) { var x = s.shifts[k]; return "<tr><td>" + esc(nameOf[k] || k) + "</td><td>" + fmt(x.bags) + "</td><td>" + fmt(x.boxes) + "</td><td>" + fmt(x.weight) + "</td></tr>"; }).join("") +
                "</tbody></table></div>";
        }

        // 3) ملخص السنة
        var rows = [], tot = { days: 0, bags: 0, boxes: 0, weight: 0 }, maxM = 0;
        for (var m = 0; m < 12; m++) {
            var md = (data || {})[monthKey(year, m)];
            if (!md || !md.length) continue;
            var c = compute(md);
            if (!c.dayCount) continue;
            rows.push({ m: m, c: c });
            tot.days += c.dayCount; tot.bags += c.bags; tot.boxes += c.boxes; tot.weight += c.weight;
            if (c.weight > maxM) maxM = c.weight;
        }
        if (rows.length) {
            out += '<div class="mws-sub">ملخص سنة ' + year + '</div><div class="mw-wrap"><table class="mws-table"><thead><tr><th>الشهر</th><th>أيام</th><th>الأكياس</th><th>الصناديق</th><th>الوزن (كغم)</th><th>معدل/يوم</th><th></th></tr></thead><tbody>' +
                rows.map(function (x) {
                    return "<tr" + (x.m === month ? ' class="is-cur"' : "") + "><td>" + esc(MONTHS[x.m]) + "</td><td>" + x.c.dayCount + "</td><td>" + fmt(x.c.bags) + "</td><td>" + fmt(x.c.boxes) + "</td><td>" + fmt(x.c.weight) + "</td><td>" + fmt(x.c.avgWeight) + '</td><td class="mws-barcell"><i style="width:' + (maxM ? Math.round(x.c.weight / maxM * 100) : 0) + '%"></i></td></tr>';
                }).join("") +
                '<tr class="mws-tot"><td>الإجمالي</td><td>' + tot.days + "</td><td>" + fmt(tot.bags) + "</td><td>" + fmt(tot.boxes) + "</td><td>" + fmt(r2(tot.weight)) + "</td><td>" + fmt(tot.days ? r2(tot.weight / tot.days) : 0) + "</td><td></td></tr>" +
                "</tbody></table></div>";
        }
        return out + "</div>";
    }

    window.MWStats = { compute: compute, dash: dash, html: html, dept: dept, cleanDept: cleanDept, setCustomDepts: setCustom, customDepts: function () { return custom.slice(); }, deptList: deptList, isKnownDept: isKnown };
})();
