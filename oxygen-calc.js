// حساب صرف الأوكسجين السائل بين تاريخين من سجل القراءات (دوال نقية قابلة للاختبار)
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory(); else root.OxygenCalc = factory();
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";
    function sortRows(rows) {
        return rows.slice().sort(function (a, b) {
            if (a.date !== b.date) return String(a.date) < String(b.date) ? -1 : 1;
            return (a.ts || 0) - (b.ts || 0);
        });
    }
    function dn(iso) { return Math.round(new Date(iso + "T00:00:00Z").getTime() / 86400000); }
    // from/to بصيغة YYYY-MM-DD (شاملة). تُحسب كل الفترات بين قراءتين متتاليتين (حتى لو خارج التاريخين)
    // ويُؤخذ منها الجزء الواقع داخل [from,to] بالنسبة لعدد الأيام، فيغطي الحساب الفترة المختارة كاملة.
    //  - طريقة ملف الغازات: الصرف = مجموع كل النزولات بين القراءات ويشمل التنفيس والهدر (يُعرضان كتفصيل منه).
    //  - صعود = تعبئة (تُحسب إذا وقعت قراءتها داخل الفترة). سطر «هدر اثناء التعبئة» يُجمع كهدر ويُستثنى من السلسلة.
    //  - estimated = true إذا اقتُطع جزء من فترة بين قراءتين (توزيع تقديري على الأيام).
    function summarize(rows, from, to) {
        var all = sortRows((rows || []).filter(function (r) { return r && isFinite(r.liters) && r.date; }));
        var inR = function (d) { return (!from || d >= from) && (!to || d <= to); };
        var res = { count: 0, consumption: 0, venting: 0, waste: 0, refillLitres: 0, refills: 0, days: 0, perDay: null, estimated: false, effFrom: null, effTo: null };
        var chain = [];
        all.forEach(function (r) {
            if (inR(r.date)) res.count++;
            if (/هدر/.test(r.notes || "")) { if (inR(r.date)) res.waste += Number(r.liters); } else chain.push(r);
        });
        var lo = from ? dn(from) : -Infinity, hi = to ? dn(to) : Infinity;
        for (var i = 1; i < chain.length; i++) {
            var a = chain[i - 1], b = chain[i];
            var d = Number(b.liters) - Number(a.liters);
            var span = dn(b.date) - dn(a.date);
            if (d > 0) { if (inR(b.date)) { res.refillLitres += d; res.refills++; } continue; }
            if (d === 0) continue;
            var venting = /بعد\s*تنفيس/.test(b.notes || "");
            if (span <= 0) {
                if (inR(b.date)) { res.consumption += -d; if (venting) res.venting += -d; }
                continue;
            }
            var ov = Math.min(dn(b.date), hi) - Math.max(dn(a.date), lo);
            if (ov <= 0) continue;
            var part = (-d) * ov / span;
            if (ov < span) res.estimated = true;
            res.consumption += part; if (venting) res.venting += part;
        }
        // الأيام المغطاة: مجموع تداخل الفترات (ذات المدة > 0) مع الفترة المختارة
        for (var j = 1; j < chain.length; j++) {
            var sp = dn(chain[j].date) - dn(chain[j - 1].date);
            if (sp <= 0) continue;
            var o = Math.min(dn(chain[j].date), hi) - Math.max(dn(chain[j - 1].date), lo);
            if (o > 0) res.days += o;
        }
        res.consumption = Math.round(res.consumption + res.waste); res.venting = Math.round(res.venting);
        if (chain.length) {
            res.effFrom = from && from > chain[0].date ? from : chain[0].date;
            res.effTo = to && to < chain[chain.length - 1].date ? to : chain[chain.length - 1].date;
        }
        if (res.days > 0) res.perDay = Math.round(res.consumption / res.days);
        return res;
    }
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    function addDays(iso, n) { var d = new Date(dn(iso) * 86400000 + n * 86400000); return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); }
    // ترتيب القراءات المستوردة من ملفك = تسلسل الملف (ts صغير = رقم السطر)؛ والقراءات المضافة لاحقاً بعدها حسب التاريخ
    function seqSort(rows) {
        return rows.slice().sort(function (a, b) {
            var ga = (a.ts || 0) < 1e6 ? 0 : 1, gb = (b.ts || 0) < 1e6 ? 0 : 1;
            if (ga !== gb) return ga - gb;
            if (ga === 0) return (a.ts || 0) - (b.ts || 0);
            if (a.date !== b.date) return String(a.date) < String(b.date) ? -1 : 1;
            return (a.ts || 0) - (b.ts || 0);
        });
    }
    var SPECIAL = /(قبل|بعد)\s*تنفيس|بعد\s*التعبئة|هدر/;
    // نقاط الحساب: «لهنا حسبت» إن وُجدت بالشهر، وإلا أول قراءة عادية من اليوم 10 فما بعد (بلا ملاحظة تنفيس/تعبئة/هدر)
    function checkpoints(all) {
        var explicit = [];
        all.forEach(function (r, idx) { if (/لهنا\s*حسبت/.test(r.notes || "")) explicit.push(idx); });
        if (explicit.length >= 2) return explicit; // كما في ملفك: الحساب بين نقاط «لهنا حسبت» فقط
        var byMonth = {};
        all.forEach(function (r, idx) {
            if (SPECIAL.test(r.notes || "")) return;
            var key = r.date.slice(0, 7);
            if (!byMonth[key] && Number(r.date.slice(8, 10)) >= 10) byMonth[key] = idx;
        });
        return Object.keys(byMonth).sort().map(function (k) { return byMonth[k]; });
    }
    // فترة بين نقطتي حساب: الصرف = مجموع النزولات (+ الهدر)، والتعبئة = كل صعود (+ الهدر قبلها)
    function period(all, ia, ib) {
        var p = { from: all[ia].date, to: all[ib].date, consumption: 0, venting: 0, waste: 0, refills: 0, refillLitres: 0 };
        var prev = Number(all[ia].liters), pendWaste = 0;
        for (var k = ia + 1; k <= ib; k++) {
            var r = all[k], L = Number(r.liters);
            if (/هدر/.test(r.notes || "")) { p.consumption += L; p.waste += L; pendWaste += L; continue; }
            var d = L - prev;
            if (d < 0) { p.consumption += -d; if (/بعد\s*تنفيس/.test(r.notes || "")) p.venting += -d; }
            else if (d > 0) { p.refills++; p.refillLitres += d + pendWaste; pendWaste = 0; }
            prev = L;
        }
        p.days = dn(p.to) - dn(p.from);
        p.perDay = p.days > 0 ? Math.round(p.consumption / p.days) : null;
        return p;
    }
    // إحصائيات كل السجل بطريقة الفترات بين نقاط الحساب (≈10 من كل شهر)
    function stats(rows) {
        var all = seqSort((rows || []).filter(function (r) { return r && isFinite(r.liters) && r.date; }));
        var out = { periods: [], total: null, maxPeriod: null, minPeriod: null, avgRefill: null, refillGapDays: null, last: null, daysLeft: null, recentPerDay: null };
        var plain = all.filter(function (r) { return !/هدر/.test(r.notes || ""); });
        out.last = plain[plain.length - 1] || null;
        var cps = checkpoints(all);
        for (var i = 1; i < cps.length; i++) {
            var p = period(all, cps[i - 1], cps[i]);
            if (p.days > 0) out.periods.push(p);
        }
        if (!out.periods.length) return out;
        var t = { consumption: 0, days: 0, refills: 0, refillLitres: 0, venting: 0, waste: 0 };
        out.periods.forEach(function (p) {
            Object.keys(t).forEach(function (k) { t[k] += p[k]; });
            if (!out.maxPeriod || p.consumption > out.maxPeriod.consumption) out.maxPeriod = p;
            if (!out.minPeriod || p.consumption < out.minPeriod.consumption) out.minPeriod = p;
        });
        t.perDay = t.days > 0 ? Math.round(t.consumption / t.days) : null;
        t.from = out.periods[0].from; t.to = out.periods[out.periods.length - 1].to;
        out.total = t;
        if (t.refills) out.avgRefill = Math.round(t.refillLitres / t.refills);
        if (t.refills > 0 && t.days > 0) out.refillGapDays = Math.round(t.days / t.refills);
        var rec = out.periods.slice(-3), rc = 0, rd = 0;
        rec.forEach(function (p) { rc += p.consumption; rd += p.days; });
        out.recentPerDay = rd > 0 ? Math.round(rc / rd) : null;
        if (out.recentPerDay > 0 && out.last) out.daysLeft = Math.round(Number(out.last.liters) / out.recentPerDay);
        return out;
    }
    // صفوف «التعبئة» المدخلة يدوياً (type = "refill"): معلومة منفصلة لا تدخل في حساب الصرف أعلاه
    function isRefill(r) { return !!r && r.type === "refill"; }
    function refillTotals(rows, from, to) {
        var t = { count: 0, litres: 0, waste: 0 };
        (rows || []).forEach(function (r) {
            if (!isRefill(r) || !r.date) return;
            if ((from && r.date < from) || (to && r.date > to)) return;
            var a = Number(r.refillLiters), w = Number(r.wasteLiters);
            if (!isFinite(a) || a <= 0) return;
            t.count++; t.litres += a; if (isFinite(w) && w > 0) t.waste += w;
        });
        return t;
    }
    return { summarize: summarize, sortRows: sortRows, stats: stats, isRefill: isRefill, refillTotals: refillTotals };
});
