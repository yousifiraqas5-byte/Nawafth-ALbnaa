/* ============================================================
 * water-calc.js — حسابات قسم «معالجة المياه» (دوال نقية بلا DOM)
 * يعمل في المتصفح (window.WaterCalc) وفي Node للاختبارات.
 * ------------------------------------------------------------
 * النموذج:
 *  - الفئات: filters (فلاتر) / salt (ملح) / chemicals (مواد كيميائية) / additives (إضافات)
 *  - كل فئة لها «نوعيات متاحة» (types)، لكل نوعية: name, unit ("عدد" | "لتر"), required (الكمية المطلوبة فعلياً)
 *  - الحركات (entries): kind = "purchase" | "usage"
 *      purchase: date, type, qty (العدد), sizeL (حجم الوحدة بالتر، اختياري), unitPrice, totalPrice, transport, supplier, notes
 *      usage:    date, type, qty (أو ml للإضافات)، section, condition, roLiters, notes
 *  - base = الكمية بوحدة النوعية (عدد أو لتر) وتُحسب عند الحفظ ويُعاد حسابها هنا.
 * ============================================================ */
(function (root, factory) {
    var api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.WaterCalc = api;
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    var CATEGORIES = [
        { id: "filters",   name: "الفلاتر",           icon: "🧪", trackRate: false, usageLabel: "تبديل" },
        { id: "salt",      name: "الملح",             icon: "🧂", trackRate: true,  usageLabel: "صرف" },
        { id: "chemicals", name: "المواد الكيميائية", icon: "⚗️", trackRate: true,  usageLabel: "صرف" },
        { id: "additives", name: "الإضافات",          icon: "💧", trackRate: false, usageLabel: "إضافة" }
    ];

    var CONDITIONS = ["جيد", "مقبول", "سيء", "سيء جداً"];

    var DEFAULT_OPTIONS = {
        filters: [
            { name: "فلاتر الكاترج", unit: "عدد", required: 0 },
            { name: "فلاتر التعقيم", unit: "عدد", required: 0 },
            { name: "فلتر منظومة منزلية", unit: "عدد", required: 0 },
            { name: "فلتر أولي 50 سم", unit: "عدد", required: 0 },
            { name: "فلتر CTO+UPF 50 سم", unit: "عدد", required: 0 }
        ],
        salt: [{ name: "ملح (كيس 25 كيلو) NaCl كلوريد الصوديوم", unit: "عدد", required: 0 }],
        chemicals: [
            { name: "كلور", unit: "لتر", required: 0 },
            { name: "ممبرين 250 لتر/ساعة", unit: "عدد", required: 0 }
        ],
        additives: [{ name: "Antiscalant — أنتي سكالانت", unit: "لتر", required: 0 }]
    };

    function isNum(v) { return typeof v === "number" && isFinite(v); }
    function num(v) {
        if (isNum(v)) return v;
        if (v === null || v === undefined || v === "") return null;
        var n = Number(String(v).replace(/,/g, "").trim());
        return isFinite(n) ? n : null;
    }
    function round(v, d) { var p = Math.pow(10, d || 0); return Math.round(v * p) / p; }

    // "YYYY-MM-DD" -> Date (منتصف النهار UTC لتفادي انزياح المنطقة الزمنية)
    function parseDate(s) {
        if (!s) return null;
        var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
        if (!m) return null;
        return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
    }
    function daysBetween(a, b) { return (b.getTime() - a.getTime()) / 86400000; }

    function findType(types, name) {
        for (var i = 0; i < (types || []).length; i++) if (types[i].name === name) return types[i];
        return null;
    }

    // مجموع المبلغ الكلي لحركة شراء (السعر الكلي إن وُجد وإلا العدد × سعر المفرد)
    function purchaseTotal(e) {
        var t = num(e.totalPrice);
        if (t !== null) return t;
        var q = num(e.qty), p = num(e.unitPrice);
        return (q !== null && p !== null) ? q * p : 0;
    }

    // الكمية بوحدة النوعية
    function entryBase(e, typeDef) {
        var unitL = typeDef && typeDef.unit === "لتر";
        if (e.kind === "purchase") {
            var q = num(e.qty) || 0;
            if (unitL) { var s = num(e.sizeL); return q * (s !== null && s > 0 ? s : 1); }
            return q;
        }
        // usage
        if (e.category === "additives" || e.ml !== undefined && e.ml !== null && e.ml !== "") {
            var ml = num(e.ml); if (ml !== null) return ml / 1000;   // مل -> لتر
        }
        return num(e.qty) || 0;
    }

    // التركيز مل/لتر
    function concentration(ml, roLiters) {
        var m = num(ml), r = num(roLiters);
        if (m === null || r === null || r <= 0) return null;
        return round(m / r, 2);
    }

    // معدل الصرف اليومي من الفاصل بين الشراءات (كما في ملف الإكسل):
    // كمية الشراء السابق ÷ الأيام حتى الشراء التالي، ومتوسط آخر 3 فواصل.
    function intervalRate(purchases, typeDef) {
        var pts = purchases.map(function (p) { return { d: parseDate(p.date), b: entryBase(p, typeDef) }; })
            .filter(function (p) { return p.d && p.b > 0; })
            .sort(function (a, b) { return a.d - b.d; });
        // نجمع الشراءات في نفس اليوم
        var merged = [];
        pts.forEach(function (p) {
            var last = merged[merged.length - 1];
            if (last && daysBetween(last.d, p.d) === 0) last.b += p.b; else merged.push({ d: p.d, b: p.b });
        });
        var rates = [];
        for (var i = 1; i < merged.length; i++) {
            var days = daysBetween(merged[i - 1].d, merged[i].d);
            if (days > 0) rates.push(merged[i - 1].b / days);
        }
        if (!rates.length) return null;
        var recent = rates.slice(-3);
        var sum = recent.reduce(function (a, b) { return a + b; }, 0);
        return round(sum / recent.length, 2);
    }

    // ملخص لكل نوعية
    function summarize(category, types, entries, now) {
        var cat = CATEGORIES.filter(function (c) { return c.id === category; })[0] || {};
        return (types || []).map(function (t) {
            var mine = (entries || []).filter(function (e) { return e.type === t.name; });
            var purchases = mine.filter(function (e) { return e.kind === "purchase"; });
            var usages = mine.filter(function (e) { return e.kind === "usage"; });
            var purchased = 0, used = 0, spent = 0, transport = 0;
            purchases.forEach(function (p) { purchased += entryBase(p, t); spent += purchaseTotal(p); transport += num(p.transport) || 0; });
            usages.forEach(function (u) { used += entryBase(Object.assign({ category: category }, u), t); });
            var datedP = purchases.filter(function (p) { return parseDate(p.date); })
                .sort(function (a, b) { return parseDate(b.date) - parseDate(a.date); });
            var datedU = usages.filter(function (u) { return parseDate(u.date); })
                .sort(function (a, b) { return parseDate(b.date) - parseDate(a.date); });
            var required = num(t.required) || 0;
            var stock = round(purchased - used, 3);
            var rate = cat.trackRate ? intervalRate(purchases, t) : null;
            return {
                name: t.name, unit: t.unit || "عدد", required: required,
                purchased: round(purchased, 3), used: round(used, 3), stock: stock,
                shortage: round(Math.max(0, required - stock), 3),
                lastPurchaseDate: datedP.length ? datedP[0].date : null,
                lastPurchaseQty: datedP.length ? num(datedP[0].qty) : null,
                lastUnitPrice: datedP.length && num(datedP[0].unitPrice) !== null ? num(datedP[0].unitPrice) : null,
                lastUsageDate: datedU.length ? datedU[0].date : null,
                spent: round(spent, 0), transport: round(transport, 0), purchaseCount: purchases.length,
                dailyRate: rate,
                daysLeft: rate && rate > 0 && stock > 0 ? round(stock / rate, 1) : null
            };
        });
    }

    return {
        CATEGORIES: CATEGORIES, CONDITIONS: CONDITIONS, DEFAULT_OPTIONS: DEFAULT_OPTIONS,
        parseDate: parseDate, findType: findType, purchaseTotal: purchaseTotal, entryBase: entryBase,
        concentration: concentration, intervalRate: intervalRate, summarize: summarize
    };
});
