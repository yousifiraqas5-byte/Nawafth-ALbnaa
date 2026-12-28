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
    function checkpoints(all, early) {
        var explicit = [];
        all.forEach(function (r, idx) { if (/لهنا\s*حسبت/.test(r.notes || "")) explicit.push(idx); });
        if (explicit.length >= 2) {
            // الأشهر قبل أول «لهنا حسبت» (عند الطلب فقط): أقرب قراءة عادية ليوم 10 (بحدود 7–13) من كل شهر، وتُعلَّم «تقريبي»
            if (early) {
                var firstDate = all[explicit[0]].date, best = {};
                all.forEach(function (r, idx) {
                    if (idx >= explicit[0] || r.date >= firstDate || SPECIAL.test(r.notes || "")) return;
                    var dd = Math.abs(Number(r.date.slice(8, 10)) - 10);
                    if (dd > 3) return;
                    var key = r.date.slice(0, 7);
                    if (key >= firstDate.slice(0, 7)) return;   // شهر أول «لهنا حسبت» نقطته هي نفسها
                    if (!best[key] || dd < best[key].dd) best[key] = { dd: dd, idx: idx };
                });
                var pre = Object.keys(best).sort().map(function (k) { return best[k].idx; });
                return pre.concat(explicit);
            }
            return explicit; // كما في ملفك: الحساب بين نقاط «لهنا حسبت» فقط
        }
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
    function stats(rows, opts) {
        var all = seqSort((rows || []).filter(function (r) { return r && isFinite(r.liters) && r.date; }));
        var out = { periods: [], total: null, maxPeriod: null, minPeriod: null, avgRefill: null, refillGapDays: null, last: null, daysLeft: null, recentPerDay: null };
        var plain = all.filter(function (r) { return !/هدر/.test(r.notes || ""); });
        out.last = plain[plain.length - 1] || null;
        var cps = checkpoints(all, opts && opts.early);
        for (var i = 1; i < cps.length; i++) {
            var p = period(all, cps[i - 1], cps[i]);
            p.approx = !(/لهنا\s*حسبت/.test(all[cps[i - 1]].notes || "") && /لهنا\s*حسبت/.test(all[cps[i]].notes || ""));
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
    function r2(x) { return Math.round(x * 100) / 100; }
    function isRefill(r) { return !!r && r.type === "refill"; }
    function refillTotals(rows, from, to) {
        var t = { count: 0, litres: 0, waste: 0, vent: 0, wasteAll: 0, net: 0, wastePct: null };
        (rows || []).forEach(function (r) {
            if (!isRefill(r) || !r.date) return;
            if ((from && r.date < from) || (to && r.date > to)) return;
            var a = Number(r.refillLiters), w = Number(r.wasteLiters);
            if (!isFinite(a) || a <= 0) return;
            t.count++; t.litres += a; if (isFinite(w) && w > 0) t.waste += w; if (Number(r.ventLiters) > 0) t.vent += Number(r.ventLiters);
        });
        t.litres = r2(t.litres); t.waste = r2(t.waste); t.vent = r2(t.vent); t.wasteAll = r2(t.waste + t.vent); t.net = r2(t.litres - t.waste);
        t.wastePct = t.litres > 0 ? Math.round(t.waste / t.litres * 1000) / 10 : null;
        return t;
    }
    function num(x) { return (x === "" || x === null || x === undefined) ? NaN : Number(x); }
    var MAXL = 100000;
    // حساب وتحقق عملية التعبئة بإحدى الطريقتين. method: "direct" | "readings"
    //  direct:   v = { date, amount, waste }              ← الصافي = التعبئة − الهدر
    //  readings: v = { date, before, after, full, claim? }
    //            الصافي = بعد الملء − بعد التنفيس (ما وصل فعلاً للخزان)
    //            تنفيس الضغط = قبل − بعد التنفيس (معلومة فقط، لا يُخصم من الصافي لأنه استهلاك/تنفيس لا من التعبئة)
    //            هدر المجهّز (اختياري) = ما يدّعيه صاحب الخزان أثناء التعبئة، يُضاف على الحساب: الإجمالي المعبأ = الصافي + الهدر
    // يعيد { ok, incomplete, error, total, waste, net, vent, fields } — fields هي ما يُحفظ بالوثيقة
    function computeRefill(method, v) {
        v = v || {};
        var out = { ok: false, incomplete: false, error: "", method: method, total: null, waste: null, net: null, vent: null, fields: null };
        if (method === "readings") {
            var b = num(v.before), a = num(v.after), f = num(v.full);
            var cl = (v.claim === "" || v.claim === null || v.claim === undefined) ? 0 : Number(v.claim);
            if (!isFinite(b) || !isFinite(a) || !isFinite(f)) { out.incomplete = true; out.error = "أدخل القراءات الثلاث (قبل التنفيس، بعد التنفيس، بعد الملء)."; return out; }
            if (b < 0 || a < 0 || f < 0 || cl < 0) { out.error = "لا يُسمح بالقيم السالبة."; return out; }
            if (b > MAXL || a > MAXL || f > MAXL || cl > MAXL) { out.error = "القيمة كبيرة جداً."; return out; }
            if (!isFinite(cl)) { out.error = "هدر المجهّز رقم صحيح أو اتركه فارغاً."; return out; }
            if (b < a) { out.error = "القراءة قبل التنفيس يجب ألا تقل عن القراءة بعد التنفيس."; return out; }
            if (f < a) { out.error = "القراءة بعد الملء يجب ألا تقل عن القراءة بعد التنفيس."; return out; }
            out.net = r2(f - a); out.waste = r2(cl); out.total = r2(out.net + out.waste); out.vent = r2(b - a);
            if (out.net <= 0) { out.error = "كمية التعبئة يجب أن تكون أكبر من صفر."; return out; }
            out.fields = { method: "readings", readBeforeVent: r2(b), readAfterVent: r2(a), readAfterFill: r2(f), ventLiters: out.vent, refillLiters: out.total, wasteLiters: out.waste, netLiters: out.net };
        } else {
            var t = num(v.amount), w = (v.waste === "" || v.waste === null || v.waste === undefined) ? 0 : Number(v.waste);
            if (!isFinite(t)) { out.incomplete = true; out.error = "اكتب الكمية المضافة باللتر (رقم أكبر من صفر)."; return out; }
            if (t <= 0 || t > MAXL) { out.error = "اكتب الكمية المضافة باللتر (رقم أكبر من صفر)."; return out; }
            if (!isFinite(w) || w < 0 || w > MAXL) { out.error = "الهدر رقم صحيح (صفر أو أكثر) أو اتركه فارغاً."; return out; }
            if (w > t) { out.error = "كمية الهدر لا يمكن أن تتجاوز كمية التعبئة."; return out; }
            out.total = r2(t); out.waste = r2(w); out.net = r2(t - w);
            out.fields = { method: "direct", refillLiters: out.total, wasteLiters: out.waste, netLiters: out.net };
        }
        if (!v.date) { out.error = "اختر تاريخ الإضافة."; out.fields = null; return out; }
        out.ok = true; return out;
    }
    // توافق مع الاستدعاء القديم
    function validateRefill(date, amount, waste) {
        var c = computeRefill("direct", { date: date, amount: amount, waste: waste });
        return c.ok ? "" : c.error;
    }
    // تفاصيل عملية محفوظة (قديمة بلا method تُعتبر إدخالاً مباشراً)
    function refillDetail(r) {
        var total = Number(r.refillLiters), waste = Number(r.wasteLiters) > 0 ? Number(r.wasteLiters) : 0;
        var d = { method: r.method === "readings" ? "readings" : "direct", total: total, waste: waste, net: r2(total - waste), readings: null };
        d.label = d.method === "readings" ? "بالقراءات الثلاث" : "إدخال مباشر";
        if (d.method === "readings" && isFinite(Number(r.readBeforeVent)) && isFinite(Number(r.readAfterVent)) && isFinite(Number(r.readAfterFill)))
            d.readings = { before: Number(r.readBeforeVent), after: Number(r.readAfterVent), full: Number(r.readAfterFill) };
        return d;
    }
    function z2(n) { return (n < 10 ? "0" : "") + n; }
    function timeOf(ts) {
        if (!(Number(ts) > 1e9)) return "";
        var d = new Date(Number(ts)), h = d.getHours(); return (h % 12 || 12) + ":" + z2(d.getMinutes()) + (h < 12 ? " صباحاً" : " مساءً");
    }
    function fnum(n) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
    function fdate(s) { return s ? String(s).split("-").reverse().join("/") : "—"; }
    function inRange(d, from, to) { return !((from && d < from) || (to && d > to)); }
    function shownName(by) { return by && String(by).indexOf("@") < 0 ? String(by) : "—"; }
    var MONTHS_AR = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];
    function monthLabel(ym) { var p = String(ym).split("-"); return MONTHS_AR[Number(p[1]) - 1] + " " + p[0]; }
    function nextYm(ym) { var y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)) + 1; if (m > 12) { m = 1; y++; } return y + "-" + z2(m); }
    // جدول التعبئة لكل شهر. مصدران لا يتكرران:
    //  - «من القراءات»: كل صعود في المستوى بين قراءتين (أكبر من minFill) = تعبئة، و«هدر اثناء التعبئة» قبلها يُضاف للمعبأ الإجمالي ويُخصم منه (الصافي = الصعود)
    //  - «مسجلة»: عمليات زر «إضافة كمية (تعبئة)»؛ وإذا وُجدت تعبئة مسجلة بنفس اليوم (±يوم) تُهمل تعبئة القراءات المقابلة لها
    //  - أول قراءة بالسجل تُعدّ «تعبئة أولية» (opts.initial !== false) بافتراض أن الخزان كان فارغاً قبلها
    function monthlyFills(rows, opts) {
        opts = opts || {};
        var minFill = opts.minFill == null ? 1000 : opts.minFill, all = rows || [];
        var seq = seqSort(all.filter(function (r) { return r && !isRefill(r) && isFinite(r.liters) && r.liters !== null && r.date; }));
        var fills = [], prev = null, pend = 0, small = 0, vents = [], ventB = null;
        seq.forEach(function (r) {
            var nt = r.notes || "";
            // تنفيس الضغط = القراءة قبل التنفيس − القراءة بعد التنفيس (من ملاحظات القراءات)
            if (/قبل\s*(ال)?تنفيس/.test(nt)) ventB = Number(r.liters);
            else if (/بعد\s*(ال)?تنفيس/.test(nt) && ventB !== null) { if (ventB >= Number(r.liters)) vents.push({ date: r.date, litres: ventB - Number(r.liters), before: ventB, after: Number(r.liters) }); ventB = null; }
            if (/هدر/.test(r.notes || "")) { pend += Number(r.liters); return; }
            if (!prev) { if (opts.initial !== false) fills.push({ date: r.date, litres: Number(r.liters), waste: 0, src: "initial" }); }
            else if (Number(r.liters) > Number(prev.liters)) {
                var d = Number(r.liters) - Number(prev.liters);
                if (d >= minFill) fills.push({ date: r.date, litres: d + pend, waste: pend, src: "readings" }); else small++;   // المعبأ الإجمالي = الصعود + الهدر أثناء التعبئة؛ الصافي = الصعود
                pend = 0;
            }
            prev = r;
        });
        var rec = all.filter(function (r) { return isRefill(r) && r.date && Number(r.refillLiters) > 0; }).map(function (r) {
            return { date: r.date, litres: Number(r.refillLiters), waste: Number(r.wasteLiters) > 0 ? Number(r.wasteLiters) : 0, src: "recorded" };
        });
        all.forEach(function (r) { if (isRefill(r) && r.date && Number(r.ventLiters) > 0) vents.push({ date: r.date, litres: Number(r.ventLiters), before: isFinite(Number(r.readBeforeVent)) ? Number(r.readBeforeVent) : null, after: isFinite(Number(r.readAfterVent)) ? Number(r.readAfterVent) : null }); });
        var dedup = fills.filter(function (f) {
            return !rec.some(function (x) { return f.src === "readings" && Math.abs(dn(x.date) - dn(f.date)) <= 1; });
        });
        var list = dedup.concat(rec).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
        var out = { months: [], total: { count: 0, litres: 0, waste: 0, net: 0, vent: 0, wasteAll: 0 }, smallSkipped: small, hasInitial: list.some(function (f) { return f.src === "initial"; }) };
        if (!list.length && !vents.length) return out;
        var dates = list.map(function (f) { return f.date; }).concat(vents.map(function (v) { return v.date; })).sort();
        var first = dates[0].slice(0, 7), last = dates[dates.length - 1].slice(0, 7);
        if (opts.upto && opts.upto > last) last = opts.upto;
        if (opts.from && opts.from.slice(0, 7) > first) first = opts.from.slice(0, 7);
        if (opts.to && opts.to.slice(0, 7) < last) last = opts.to.slice(0, 7);
        for (var ym = first; ym <= last; ym = nextYm(ym)) {
            var items = list.filter(function (f) { return f.date.slice(0, 7) === ym && inRange(f.date, opts.from, opts.to); });
            var m = { ym: ym, label: monthLabel(ym), count: items.length, litres: 0, waste: 0, net: 0, vent: 0, ventBefore: "", ventAfter: "", items: items };
            var vb = [], va = [];
            items.forEach(function (f) { m.litres += f.litres; m.waste += f.waste; });
            vents.forEach(function (v) { if (v.date.slice(0, 7) === ym && inRange(v.date, opts.from, opts.to)) { m.vent += v.litres; if (v.before !== null) vb.push(fnum(v.before)); if (v.after !== null) va.push(fnum(v.after)); } });
            m.ventBefore = vb.join(" / "); m.ventAfter = va.join(" / ");
            m.litres = r2(m.litres); m.waste = r2(m.waste); m.net = r2(m.litres - m.waste); m.vent = r2(m.vent);
            m.wasteAll = r2(m.waste + m.vent);   // الهدر المعروض = هدر المجهّز + تنفيس الضغط (قبل − بعد)؛ الصافي = المعبأ − هدر المجهّز فقط
            out.months.push(m);
            out.total.count += m.count; out.total.litres += m.litres; out.total.waste += m.waste; out.total.vent += m.vent; out.total.wasteAll += m.wasteAll;
        }
        out.total.wasteAll = r2(out.total.wasteAll); out.total.vent = r2(out.total.vent); out.total.litres = r2(out.total.litres); out.total.waste = r2(out.total.waste); out.total.net = r2(out.total.litres - out.total.waste);
        return out;
    }
    function monthDetail(m) {
        return m.items.map(function (f) { return fdate(f.date).slice(0, 5) + ": " + fnum(f.litres) + (f.waste ? " (هدر " + fnum(f.waste) + ")" : "") + (f.src === "initial" ? " *" : ""); }).join(" · ");
    }
    // الاستهلاك الشهري من 10 إلى 10: كل فترة بين نقطتي حساب («لهنا حسبت» ≈ يوم 10) تُسمّى باسم الشهر الذي تبدأ فيه
    // الصرف = مجموع النزول بين القراءات (يشمل التنفيس والهدر)، والتعبئة لا تُحسب صرفاً
    function monthlyUse(rows, opts) {
        opts = opts || {};
        var st = stats(rows, { early: true }), out = { months: [], total: { consumption: 0, days: 0, perDay: null }, hasApprox: false };
        st.periods.forEach(function (p) {
            if ((opts.from && p.to < opts.from) || (opts.to && p.to > opts.to)) return;
            var ym = p.from.slice(0, 7);
            out.months.push({ ym: ym, label: monthLabel(ym), month: Number(ym.slice(5, 7)), from: p.from, to: p.to, days: p.days, consumption: p.consumption, perDay: p.perDay, venting: p.venting, refillLitres: p.refillLitres, refills: p.refills, approx: !!p.approx });
            if (p.approx) out.hasApprox = true;
            out.total.consumption += p.consumption; out.total.days += p.days;
        });
        // الشهر الجاري: من آخر حساب حتى أقرب قراءة ليوم 10 (مفتوح ويتحدث مع كل قراءة جديدة إلى أن تصل قراءة يوم 10)
        var ap = opts.live === false ? null : autoPeriod(rows);
        if (ap) {
            var rd = (rows || []).filter(function (r) { return r && !isRefill(r) && isFinite(r.liters) && r.liters !== null && r.date; });
            ap.list.forEach(function (it) {
                if ((opts.to && it.start > opts.to) || (opts.from && it.end && it.end < opts.from)) return;
                var ym = it.start.slice(0, 7), sm = it.end ? summarize(rd, it.start, it.end) : null;
                var cons = sm ? sm.consumption : null, days = sm ? sm.days : 0;
                out.months.push({ ym: ym, label: monthLabel(ym), month: Number(ym.slice(5, 7)), from: it.start, to: it.end, days: days, consumption: cons,
                    perDay: sm && days > 0 ? Math.round(cons / days) : null, venting: sm ? sm.venting : 0, refillLitres: sm ? sm.refillLitres : 0, refills: sm ? sm.refills : 0, approx: false, live: it.open, target: it.target });
                if (it.open) out.hasLive = true;
                if (cons !== null) { out.total.consumption += cons; out.total.days += days; }
            });
        }
        out.total.perDay = out.total.days > 0 ? Math.round(out.total.consumption / out.total.days) : null;
        return out;
    }
    // الفترة التلقائية: من آخر نقطة حساب («لهنا حسبت») إلى أقرب قراءة ليوم 10 من الشهر التالي (مثلاً 11 أو 12)
    // إن وُجدت قراءة بحدود يوم 10 أو بعده تُغلق الفترة ويبدأ حساب الشهر الذي بعده من نهايتها؛ وإلا تكون الفترة «مفتوحة» حتى آخر قراءة
    function autoPeriod(rows) {
        var all = seqSort((rows || []).filter(function (r) { return r && !isRefill(r) && isFinite(r.liters) && r.liters !== null && r.date; }));
        var cps = checkpoints(all);
        if (!cps.length) return null;
        var start = all[cps[cps.length - 1]].date;
        var plain = all.filter(function (r) { return !SPECIAL.test(r.notes || ""); });
        var out = { start: start, end: null, target: null, open: true, endReading: null, completed: 0, list: [] };
        for (var guard = 0; guard < 36; guard++) {
            var y = Number(start.slice(0, 4)), m = Number(start.slice(5, 7)) + 1;
            if (m > 12) { m = 1; y++; }
            var target = y + "-" + pad(m) + "-10";
            var after = plain.filter(function (r) { return r.date > start; });
            var reached = after.some(function (r) { return dn(r.date) >= dn(target) - 2; });
            out.target = target;
            if (!reached) {
                var lastR = after[after.length - 1];
                // فترة جديدة بلا أي قراءة بعد: تبقى نتيجة الفترة المغلقة الأخيرة هي المعروضة، وتُضاف الجديدة (فارغة) للقائمة فقط
                if (!(lastR || !out.completed)) { out.list.push({ start: start, end: null, target: target, open: true }); return out; }
                out.start = start; out.end = lastR ? lastR.date : null; out.endReading = lastR || null; out.open = true;
                out.list.push({ start: start, end: out.end, target: target, open: true });
                return out;
            }
            var best = null;
            after.forEach(function (r) { var d = Math.abs(dn(r.date) - dn(target)); if (!best || d < best.d || (d === best.d && r.date > best.r.date)) best = { d: d, r: r }; });
            out.start = start; out.end = best.r.date; out.endReading = best.r; out.open = false; out.completed++;
            out.list.push({ start: start, end: best.r.date, target: target, open: false });
            start = best.r.date;
        }
        return out;
    }
    function newest(list) {
        var best = null;
        list.forEach(function (r) { if (!best || r.date > best.date || (r.date === best.date && (r.ts || 0) >= (best.ts || 0))) best = r; });
        return best;
    }
    // الأرقام المعروضة في البطاقات وفي التقرير تخرج كلها من هنا (فتتطابق دائماً)
    function overview(rows, from, to) {
        var all = rows || [];
        var readings = all.filter(function (r) { return r && !isRefill(r) && isFinite(r.liters) && r.liters !== null && r.date; });
        var refills = all.filter(function (r) { return isRefill(r) && r.date && Number(r.refillLiters) > 0; });
        var sm = summarize(readings, from, to);
        var rt = refillTotals(all, from, to);
        return { lastReading: newest(readings), lastRefill: newest(refills), refill: rt, consumption: (sm.days > 0 || sm.consumption > 0) ? sm.consumption : null, summary: sm, readingsInRange: readings.filter(function (r) { return inRange(r.date, from, to); }).length };
    }
    function stamp(r) { var tm = timeOf(r.ts); return fdate(r.date) + (tm ? " " + tm : ""); }
    function periodLabel(from, to) { return (from || to) ? ("من " + (from ? fdate(from) : "البداية") + " إلى " + (to ? fdate(to) : "اليوم")) : "كل الفترة"; }
    // نموذج تقرير PDF (يُعرض عبر ReportKit)
    function buildReport(rows, from, to, nowText) {
        var all = rows || [], ov = overview(all, from, to), rt = ov.refill;
        var chron = function (a, b) { return a.date !== b.date ? (a.date < b.date ? -1 : 1) : (a.ts || 0) - (b.ts || 0); };
        var rd = all.filter(function (r) { return r && !isRefill(r) && isFinite(r.liters) && r.liters !== null && r.date && inRange(r.date, from, to); }).sort(chron);
        var refs = all.filter(function (r) { return isRefill(r) && r.date && inRange(r.date, from, to) && Number(r.refillLiters) > 0; }).sort(chron);
        var periodText = periodLabel(from, to);
        var summaryRows = [
            ["القسم", "قسم الأوكسجين"],
            ["الفترة الزمنية", periodText],
            ["آخر قراءة مسجلة", ov.lastReading ? fnum(ov.lastReading.liters) + " لتر — " + stamp(ov.lastReading) : "—"],
            ["آخر عملية تعبئة", ov.lastRefill ? "+" + fnum(ov.lastRefill.refillLiters) + " لتر — " + stamp(ov.lastRefill) : "—"],
            ["عدد عمليات التعبئة", String(rt.count)],
            ["الكمية المعبأة فعلياً", fnum(rt.net) + " لتر"],
            ["هدر صاحب الخزان (المدّعى)", fnum(rt.waste) + " لتر" + (rt.wastePct !== null ? " (" + rt.wastePct + "% من المحاسب عليه)" : "")],
            ["الكمية المحاسب عليها", fnum(rt.litres) + " لتر"],
            ["إجمالي الصرف (حسب معادلة النظام)", ov.consumption !== null ? fnum(ov.consumption) + " لتر" : "لا توجد قراءات كافية"]
        ];
        var moves = rd.map(function (r) { return { t: r.date, ts: r.ts || 0, row: [stamp(r), "قراءة", fnum(r.liters) + " لتر", "—", shownName(r.by), r.notes || "—"] }; })
            .concat(refs.map(function (r) {
                var w = Number(r.wasteLiters) > 0 ? Number(r.wasteLiters) : 0;
                return { t: r.date, ts: r.ts || 0, row: [stamp(r), "تعبئة", "+" + fnum(r.refillLiters) + " لتر", fnum(w) + " لتر", shownName(r.by), r.notes || "—"] };
            })).sort(function (a, b) { return a.t !== b.t ? (a.t < b.t ? -1 : 1) : a.ts - b.ts; });
        var model = {
            title: "تقرير قسم الأوكسجين", subtitle: periodText + " · أُنشئ: " + nowText, printDate: nowText.split(" ")[0],
            css: "@page{size:A4;margin:14mm 0 16mm;@bottom-center{content:\"صفحة \" counter(page) \" من \" counter(pages);font-size:10px;color:#6b7280}}.pgs{height:0!important}",
            sections: [
                { heading: "ملخص الفترة", columns: ["البند", "القيمة"], rows: summaryRows },
                { heading: "كشف الحركة الزمني (قراءات وتعبئات)", columns: ["التاريخ والوقت", "العملية", "المستوى / الكمية", "الهدر", "المُدخِل", "ملاحظات"],
                  rows: moves.map(function (m) { return m.row; }),
                  totals: moves.length ? ["الإجماليات", rt.count + " تعبئة", "+" + fnum(rt.litres) + " لتر", fnum(rt.waste) + " لتر", "الصافي: " + fnum(rt.net) + " لتر", "الصرف: " + (ov.consumption !== null ? fnum(ov.consumption) + " لتر" : "—")] : null },
                (function () {
                    var mf = monthlyFills(all, { from: from, to: to });
                    return { heading: "التعبئة لكل شهر", columns: ["الشهر", "عدد التعبئات", "الكمية المعبأة فعلياً (لتر)", "هدر صاحب الخزان المدّعى (لتر)", "الكمية المحاسب عليها (لتر)", "التفاصيل"],
                        rows: mf.months.map(function (m) { return [m.label, String(m.count), fnum(m.net), fnum(m.waste), fnum(m.litres), monthDetail(m) || "لا توجد تعبئة"]; }),
                        totals: mf.months.length ? ["الإجمالي", String(mf.total.count), fnum(mf.total.net), fnum(mf.total.waste), fnum(mf.total.litres), ""] : null,
                        note: (mf.hasInitial ? "* التعبئة الأولية: أول قراءة بالسجل، بافتراض أن الخزان كان فارغاً قبلها. " : "") + "الكمية المحاسب عليها = الكمية المعبأة فعلياً + هدر صاحب الخزان المدّعى. تنفيس الضغط لا يدخل بالحساب." };
                })(),
                (function () {
                    var mu = monthlyUse(all, { from: from, to: to });
                    return { heading: "الاستهلاك الشهري (من 10 إلى 10)", columns: ["الشهر", "من ← إلى", "الأيام", "الكمية المستهلكة (لتر)", "لتر / يوم"],
                        rows: mu.months.map(function (m) { return [m.label + (m.approx ? " *" : "") + (m.live ? " (جارٍ)" : ""), fdate(m.from) + " ← " + (m.to ? fdate(m.to) : "—"), String(m.days), m.consumption !== null ? fnum(m.consumption) : "—", m.perDay !== null ? fnum(m.perDay) : "—"]; }),
                        totals: mu.months.length ? ["الإجمالي", "", String(mu.total.days), fnum(mu.total.consumption), mu.total.perDay !== null ? fnum(mu.total.perDay) : "—"] : null,
                        note: (mu.hasLive ? "(جارٍ) = الشهر الحالي، محسوب حتى آخر قراءة ويتحدث مع كل قراءة جديدة إلى أن تصل قراءة يوم 10. " : "") + (mu.hasApprox ? "* تقريبي: قبل أول «لهنا حسبت» بالملف، فاعتمدت أقرب قراءة ليوم 10 (من 7 إلى 13). " : "") + "كل شهر يُحسب من يوم 10 إلى يوم 10 الذي بعده (بين قراءتي «لهنا حسبت»)، ويُسمّى باسم الشهر الذي يبدأ فيه. الكمية المستهلكة = مجموع النزول بين القراءات (يشمل التنفيس والهدر)، وتُستثنى قفزات التعبئة." };
                })(),
                { heading: "سجل عمليات التعبئة (الطريقة والقراءات والحسابات)", columns: ["التاريخ والوقت", "الطريقة", "القراءات (لتر)", "الإجمالي المعبأ", "الهدر", "الصافي", "المُدخِل", "ملاحظات"],
                  rows: refs.map(function (r) {
                      var d = refillDetail(r);
                      var rtxt = d.readings ? "قبل التنفيس " + fnum(d.readings.before) + " · بعد التنفيس " + fnum(d.readings.after) + " · بعد الملء " + fnum(d.readings.full) + (Number(r.ventLiters) > 0 ? " · تنفيس " + fnum(r.ventLiters) : "") : "—";
                      return [stamp(r), d.label, rtxt, fnum(d.total), fnum(d.waste), fnum(d.net), shownName(r.by), r.notes || "—"];
                  }),
                  totals: refs.length ? ["الإجمالي (" + rt.count + " عملية)", "", "", fnum(rt.litres), fnum(rt.waste), fnum(rt.net), "", ""] : null },
                { heading: "القراءات المسجلة خلال الفترة", columns: ["التاريخ والوقت", "المستوى (لتر)", "ملاحظات", "المُدخِل"],
                  rows: rd.map(function (r) { return [stamp(r), fnum(r.liters) + " لتر", r.notes || "—", shownName(r.by)]; }) }
            ]
        };
        return { model: model, summary: { refill: rt, consumption: ov.consumption, readings: rd.length, refills: refs.length, moves: moves.length } };
    }
    return { summarize: summarize, sortRows: sortRows, stats: stats, isRefill: isRefill, refillTotals: refillTotals, validateRefill: validateRefill, computeRefill: computeRefill, refillDetail: refillDetail, timeOf: timeOf, buildReport: buildReport, monthlyFills: monthlyFills, monthlyUse: monthlyUse, autoPeriod: autoPeriod, monthDetail: monthDetail, overview: overview, fdate: fdate, stamp: stamp, periodLabel: periodLabel };
});
