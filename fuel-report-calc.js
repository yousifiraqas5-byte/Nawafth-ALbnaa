/* ============================================================
   fuel-report-calc.js — حسابات تقرير صرف الكاز للبويلرات (دوال نقية)
   ------------------------------------------------------------
   المصدر: سجل قراءات الخزانات الموجود أصلاً (fuelTankReadings) — لا سجل جديد.
   كل قراءة تحمل deltaL = (الكمية الحالية − كمية القراءة السابقة لنفس الخزان).
   «عملية صرف» = قراءة نقصت فيها الكمية (deltaL < 0)، وكمية الصرف = −deltaL.
   القراءات التي زادت فيها الكمية (توريد) أو التي لا قراءة سابقة لها لا تُحسب صرفاً.
   تُحسب المجاميع بأعشار اللتر (أعداد صحيحة) لتفادي أخطاء الفاصلة العشرية،
   فيتطابق مجموع الأيام ومجموع البويلرات ومجموع التفاصيل تماماً.
   يُختبر:  node tests/fuel-report-calc.test.js     وفي المتصفح: window.FuelReportCalc
   ============================================================ */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        root.FuelReportCalc = factory();
    }
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    var BOILER_IDS = ["boiler1", "boiler2"];
    var DAY_MS = 86400000;

    function isNum(v) { return typeof v === "number" && isFinite(v); }

    function pad(n) { return String(n).padStart(2, "0"); }

    // تاريخ محلي بصيغة yyyy-mm-dd
    function dateKey(d) {
        return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
    }

    // Date | {seconds} | {toDate()} | رقم ms | نص  ->  Date أو null
    function toDate(v) {
        if (!v) return null;
        if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
        if (typeof v.toDate === "function") return v.toDate();
        if (isNum(v.seconds)) return new Date(v.seconds * 1000);
        if (isNum(v)) return new Date(v);
        var d = new Date(v);
        return isNaN(d.getTime()) ? null : d;
    }

    // "2026-12-01" -> 2026-12-01 00:00 بالتوقيت المحلي (لا UTC)
    function parseDateInput(text) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || "").trim());
        if (!m) return null;
        var y = +m[1], mo = +m[2], da = +m[3];
        var d = new Date(y, mo - 1, da, 0, 0, 0, 0);
        if (d.getFullYear() !== y || d.getMonth() !== mo - 1 || d.getDate() !== da) return null;
        return d;
    }

    // حدود الفترة: من بداية يوم البداية إلى نهاية يوم النهاية (الطرفان ضمن الفترة)
    function periodBounds(fromStr, toStr) {
        var from = parseDateInput(fromStr), to = parseDateInput(toStr);
        if (!from || !to) return { ok: false, error: "أدخل تاريخ البداية وتاريخ النهاية بشكل صحيح" };
        if (from.getTime() > to.getTime()) return { ok: false, error: "تاريخ البداية يجب أن يكون قبل تاريخ النهاية أو مساوياً له" };
        var end = new Date(to.getFullYear(), to.getMonth(), to.getDate(), 23, 59, 59, 999);
        var days = Math.round((new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime() -
            new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime()) / DAY_MS) + 1;
        return { ok: true, start: from, end: end, days: days, fromKey: dateKey(from), toKey: dateKey(to) };
    }

    // التغيّر في كمية القراءة بأعشار اللتر (null إن لم يكن معروفاً)
    function deltaTenths(r) {
        if (!r) return null;
        if (isNum(r.deltaL)) return Math.round(r.deltaL * 10);
        if (isNum(r.volumeL) && isNum(r.prevVolumeL)) return Math.round((r.volumeL - r.prevVolumeL) * 10);
        return null;
    }

    // opts: { fromStr, toStr, tankIds (null = كل الخزانات) }
    function build(readings, opts) {
        opts = opts || {};
        var b = periodBounds(opts.fromStr, opts.toStr);
        if (!b.ok) return { ok: false, error: b.error };

        var tankSet = opts.tankIds && opts.tankIds.length ? opts.tankIds : null;
        var startMs = b.start.getTime(), endMs = b.end.getTime();

        var ops = [], supplied = 0, unknown = 0, inRange = 0;
        (readings || []).forEach(function (r) {
            var d = toDate(r && r.createdAt);
            if (!d) return;
            var t = d.getTime();
            if (t < startMs || t > endMs) return;                       // خارج الفترة: لا يُحتسب
            if (tankSet && tankSet.indexOf(r.tankId) === -1) return;
            inRange++;
            var dt = deltaTenths(r);
            if (dt === null) { unknown++; return; }
            if (dt >= 0) { if (dt > 0) supplied++; return; }
            ops.push({
                id: r.id || null, date: d, dateKey: dateKey(d), tankId: r.tankId || "",
                tankName: r.tankName || r.tankId || "", by: r.createdBy || "",
                tenths: -dt, qty: -dt / 10,
                prevL: isNum(r.prevVolumeL) ? r.prevVolumeL : null, volumeL: isNum(r.volumeL) ? r.volumeL : null
            });
        });
        ops.sort(function (a, c) { return a.date.getTime() - c.date.getTime(); });

        var totalT = 0, byDayMap = {}, byTankMap = {};
        ops.forEach(function (o) {
            totalT += o.tenths;
            var dk = byDayMap[o.dateKey] || (byDayMap[o.dateKey] = { key: o.dateKey, tenths: 0, count: 0 });
            dk.tenths += o.tenths; dk.count++;
            var tk = byTankMap[o.tankId] || (byTankMap[o.tankId] = { tankId: o.tankId, tankName: o.tankName, tenths: 0, count: 0 });
            tk.tenths += o.tenths; tk.count++;
        });

        var byDay = Object.keys(byDayMap).sort().map(function (k) {
            var x = byDayMap[k]; return { key: x.key, qty: x.tenths / 10, count: x.count };
        });
        var byTank = Object.keys(byTankMap).sort().map(function (k) {
            var x = byTankMap[k]; return { tankId: x.tankId, tankName: x.tankName, qty: x.tenths / 10, count: x.count };
        });

        var total = totalT / 10;
        return {
            ok: true, fromKey: b.fromKey, toKey: b.toKey, days: b.days,
            total: total, count: ops.length,
            avgPerDay: b.days > 0 ? Math.round(totalT / b.days) / 10 : 0,   // متوسط الصرف اليومي على كل أيام الفترة
            activeDays: byDay.length,
            ops: ops, byDay: byDay, byTank: byTank,
            notes: { readingsInPeriod: inRange, supplyReadings: supplied, unknownDelta: unknown }
        };
    }

    return {
        BOILER_IDS: BOILER_IDS, dateKey: dateKey, toDate: toDate, parseDateInput: parseDateInput,
        periodBounds: periodBounds, deltaTenths: deltaTenths, build: build
    };
});
