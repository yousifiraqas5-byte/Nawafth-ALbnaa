/* ============================================================
 * medwaste-stats.js — إحصائيات النفايات الطبية (حساب + عرض).
 * بدون Firestore: يقرأ نفس بيانات window.MW_DATA المعروضة بالجدول.
 *   MWStats.compute(days)  → إحصائيات شهر (دالة نقية بلا DOM)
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

    // توحيد أسماء الأقسام المتشابهة
    function dept(name) {
        var s = String(name || "").trim();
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
    function card(label, value, sub, cls) {
        return '<div class="mws-card' + (cls ? " " + cls : "") + '"><span class="mws-l">' + esc(label) + '</span><b class="mws-v">' + value + "</b>" + (sub ? '<span class="mws-s">' + sub + "</span>" : "") + "</div>";
    }
    function delta(p) {
        if (p === null) return "";
        var up = p > 0, cls = p === 0 ? "" : up ? " mws-up" : " mws-down";
        return '<span class="mws-delta' + cls + '">' + (p > 0 ? "▲ +" : p < 0 ? "▼ " : "") + p + "%</span>";
    }

    function html(year, month, data) {
        var cur = (data || {})[monthKey(year, month)];
        if (!cur || !cur.length) return "";
        var s = compute(cur);
        if (!s.dayCount) return "";
        var pm = month === 0 ? [year - 1, 11] : [year, month - 1];
        var prevDays = (data || {})[monthKey(pm[0], pm[1])];
        var ps = prevDays && prevDays.length ? compute(prevDays) : null;
        var out = '<div class="mws"><div class="mws-h">📊 إحصائيات ' + esc(MONTHS[month]) + " " + year + "</div>";

        // 1) البطاقات
        out += '<div class="mws-cards">' +
            card("إجمالي الأكياس", fmt(s.bags), ps ? delta(pct(s.avgBags, ps.avgBags)) + " معدل يومي عن " + esc(MONTHS[pm[1]]) : "") +
            card("صناديق الأمان", fmt(s.boxes), ps ? delta(pct(s.avgBoxes, ps.avgBoxes)) + " معدل يومي عن " + esc(MONTHS[pm[1]]) : "") +
            card("الوزن الكلي (كغم)", fmt(s.weight), ps ? delta(pct(s.avgWeight, ps.avgWeight)) + " معدل يومي عن " + esc(MONTHS[pm[1]]) : "", "mws-main") +
            card("أيام مسجّلة", s.dayCount, "") +
            card("معدل الوزن يومياً", fmt(s.avgWeight) + " كغم", "") +
            card("معدل الأكياس يومياً", fmt(s.avgBags), "صناديق: " + fmt(s.avgBoxes)) +
            (s.maxDay ? card("أعلى يوم", fmt(r2(s.maxDay.weight)) + " كغم", esc(dayLabel(s.maxDay.d))) : "") +
            (s.minDay ? card("أقل يوم", fmt(r2(s.minDay.weight)) + " كغم", esc(dayLabel(s.minDay.d))) : "") +
            "</div>";
        if (s.noWeight) out += '<p class="mws-note">ملاحظة: ' + s.noWeight + " سجل فيه أكياس أو صناديق بدون وزن (غير محسوب بالوزن).</p>";

        // 2) حسب القسم
        var maxW = s.deptList.length ? s.deptList[0].weight : 0;
        out += '<div class="mws-sub">حسب القسم</div><div class="mw-wrap"><table class="mws-table"><thead><tr><th>القسم</th><th>الأكياس</th><th>الصناديق</th><th>الوزن (كغم)</th><th>النسبة</th><th>معدل الوزن/يوم</th><th></th></tr></thead><tbody>' +
            s.deptList.map(function (d) {
                return "<tr><td>" + esc(d.name) + "</td><td>" + fmt(d.bags) + "</td><td>" + fmt(d.boxes) + "</td><td>" + fmt(d.weight) + "</td><td>" + r2(d.share) + "%</td><td>" + fmt(d.avgWeight) + '</td><td class="mws-barcell"><i style="width:' + (maxW ? Math.round(d.weight / maxW * 100) : 0) + '%"></i></td></tr>';
            }).join("") +
            "</tbody></table></div>";

        // 3) حسب الشفت
        if (s.hasShift) {
            var keys = Object.keys(s.shifts).filter(function (k) { return k !== "—" || s.shifts[k].weight || s.shifts[k].bags; });
            var nameOf = { "ص": "صباحي", "م": "مسائي", "كامل": "كامل اليوم", "—": "بدون شفت" };
            out += '<div class="mws-sub">حسب الشفت</div><div class="mw-wrap"><table class="mws-table"><thead><tr><th>الشفت</th><th>الأكياس</th><th>الصناديق</th><th>الوزن (كغم)</th></tr></thead><tbody>' +
                keys.map(function (k) { var x = s.shifts[k]; return "<tr><td>" + esc(nameOf[k] || k) + "</td><td>" + fmt(x.bags) + "</td><td>" + fmt(x.boxes) + "</td><td>" + fmt(x.weight) + "</td></tr>"; }).join("") +
                "</tbody></table></div>";
        }

        // 4) رسم الأيام
        var maxD = s.daily.reduce(function (m, x) { return x.weight > m ? x.weight : m; }, 0);
        out += '<div class="mws-sub">الوزن اليومي (كغم)</div><div class="mws-chart">' +
            s.daily.map(function (x) {
                var h = maxD ? Math.max(3, Math.round(x.weight / maxD * 100)) : 3;
                var dn = +x.d.split("-")[2];
                return '<div class="mws-col" title="' + esc(dayLabel(x.d)) + " — " + fmt(r2(x.weight)) + ' كغم، أكياس ' + x.bags + '"><span class="mws-bar' + (s.maxDay && x.d === s.maxDay.d ? " is-max" : "") + '" style="height:' + h + '%"></span><em>' + dn + "</em></div>";
            }).join("") + "</div>";

        // 5) ملخص السنة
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

    window.MWStats = { compute: compute, html: html, dept: dept };
})();
