/* water-report.js — تقرير قسم معالجة المياه (PDF / Excel) لشهر محدد أو لكل الفترة */
(function (root, factory) {
    var api = factory(root);
    if (typeof module === "object" && module.exports) module.exports = api; else root.WaterReport = api;
})(typeof self !== "undefined" ? self : this, function (root) {
    "use strict";

    var MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];
    function fmt(n) { return (n === null || n === undefined || n === "" || isNaN(Number(n))) ? "—" : Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
    function fd(s) { return s ? String(s).split("-").reverse().join("-") : "—"; }
    function monthLabel(ym) { var p = String(ym).split("-"); return MONTHS[Number(p[1]) - 1] + " " + p[0]; }
    function inPeriod(e, ym) { return !ym || String(e.date || "").slice(0, 7) === ym; }
    function byDate(a, b) { return String(a.date || "") < String(b.date || "") ? -1 : String(a.date || "") > String(b.date || "") ? 1 : 0; }

    function monthsOf(entries) {
        var m = {};
        (entries || []).forEach(function (e) { var k = String(e.date || "").slice(0, 7); if (/^\d{4}-\d{2}$/.test(k)) m[k] = 1; });
        return Object.keys(m).sort().reverse();
    }

    // opts: { WC, options, entries, month: "YYYY-MM"|"" , cats: [ids]|null }
    function buildModel(o) {
        var WC = o.WC, ym = o.month || "", entries = o.entries || [];
        var cats = WC.CATEGORIES.filter(function (c) { return !o.cats || o.cats.indexOf(c.id) !== -1; });
        var sections = [];
        cats.forEach(function (c) {
            var types = (o.options && o.options[c.id]) || WC.DEFAULT_OPTIONS[c.id] || [];
            var all = entries.filter(function (e) { return e.category === c.id; });
            // نوعيات ظهرت بالحركات ولم تُعرَّف
            types = types.slice();
            all.forEach(function (e) { if (e.type && !WC.findType(types, e.type)) types.push({ name: e.type, unit: "عدد", required: 0 }); });
            var overall = WC.summarize(c.id, types, all, new Date());
            var period = WC.summarize(c.id, types, all.filter(function (e) { return inPeriod(e, ym); }), new Date());
            var rows = overall.map(function (r, i) {
                var p = period[i];
                return [r.name, r.unit, fmt(r.stock), r.required > 0 ? fmt(r.required) : "—", r.required > 0 ? (r.shortage > 0 ? "ناقص " + fmt(r.shortage) : "مكتمل") : "غير محدد", fmt(p.purchased), fmt(p.used)];
            });
            sections.push({
                heading: c.icon + " " + c.name + " — ملخص المخزون", columns: ["النوعية", "الوحدة", "المتوفر (التراكمي)", "المطلوب", "الحالة", ym ? "مشتريات الشهر" : "إجمالي المشتريات", ym ? (c.usageLabel + " الشهر") : ("إجمالي ال" + c.usageLabel)],
                rows: rows, note: "المتوفر = كل المشتريات − كل المصروف المسجَّل حتى اليوم."
            });
            var P = all.filter(function (e) { return e.kind === "purchase" && inPeriod(e, ym); }).sort(byDate);
            var sumQ = 0, sumM = 0, sumT = 0;
            var prow = P.map(function (e) {
                var total = WC.purchaseTotal(e); sumQ += Number(e.qty) || 0; sumM += total || 0; sumT += Number(e.transport) || 0;
                return [fd(e.date), e.type, fmt(e.qty), fmt(e.unitPrice || null), total > 0 ? fmt(total) : "—", fmt(e.transport || null), e.supplier || "—"];
            });
            sections.push({
                heading: c.name + " — المشتريات", columns: ["التاريخ", "النوعية", "العدد", "سعر المفرد", "المبلغ", "أجور النقل", "المجهز"],
                rows: prow, totals: prow.length ? ["المجموع (" + prow.length + " عملية)", "", fmt(sumQ), "", fmt(sumM), fmt(sumT), ""] : null
            });
            var U = all.filter(function (e) { return e.kind === "usage" && inPeriod(e, ym); }).sort(byDate);
            var urow = U.map(function (e) {
                var amount = c.id === "additives" ? (fmt(e.ml) + " مل") : fmt(e.qty);
                return [fd(e.date), e.type, amount, e.section || "—", e.condition || "—", e.notes || "—"];
            });
            sections.push({ heading: c.name + " — " + (c.id === "filters" ? "التبديلات" : c.id === "additives" ? "الإضافات" : "الصرف"), columns: ["التاريخ", "النوعية", "الكمية", "القسم", "الحالة", "ملاحظات"], rows: urow });
        });
        var scope = !o.cats || o.cats.length > 1 ? "كل الفئات" : cats[0].name;
        return { title: "تقرير معالجة المياه", subtitle: (ym ? "الشهر: " + monthLabel(ym) : "كل الفترة") + " · " + scope, sections: sections };
    }

    // ---------- الواجهة (المتصفح فقط) ----------
    function ui() {
        var D = root.document;
        function st() { return root.WaterState && root.WaterState.get(); }
        function close() { var o = D.getElementById("wrepOverlay"); if (o) o.remove(); }
        function build() {
            var s = st(); if (!s || !s.loaded) return null;
            var sel = D.getElementById("wrepMonth").value, scope = D.getElementById("wrepScope").value;
            return buildModel({ WC: root.WaterCalc, options: s.options, entries: s.entries, month: sel, cats: scope === "all" ? null : [s.cat] });
        }
        root.WaterReport.open = function () {
            var s = st();
            if (!s || !s.loaded) { if (root.showMessage) root.showMessage("انتظر تحميل البيانات ثم أعد المحاولة", "error"); return; }
            close();
            var ms = monthsOf(s.entries), cur = root.WaterCalc.CATEGORIES.filter(function (c) { return c.id === s.cat; })[0];
            var o = D.createElement("div"); o.id = "wrepOverlay"; o.className = "waterx-overlay";
            o.addEventListener("click", function (e) { if (e.target === o) close(); });
            o.innerHTML = '<div class="waterx-modal" role="dialog" aria-modal="true"><div class="waterx-head"><span>📑 تقرير معالجة المياه</span><button type="button" class="waterx-close" aria-label="إغلاق" onclick="WaterReport.close()">✕</button></div>' +
                '<div class="waterx-body"><div class="waterx-row"><label>الفترة</label><select id="wrepMonth"><option value="">كل الفترة</option>' +
                ms.map(function (m) { return '<option value="' + m + '">' + monthLabel(m) + "</option>"; }).join("") + "</select></div>" +
                '<div class="waterx-row"><label>المحتوى</label><select id="wrepScope"><option value="all">كل الفئات (فلاتر، ملح، كيميائية، إضافات)</option><option value="cur">' + (cur ? cur.name : "الفئة الحالية") + " فقط</option></select></div>" +
                '<p class="waterx-hint">PDF: تُفتح نافذة الطباعة ← اختر «حفظ بصيغة PDF». التقرير بترويسة الشركة وخانة توقيع.</p></div>' +
                '<div class="waterx-foot"><button type="button" onclick="WaterReport.pdf()">📄 PDF / طباعة</button><button type="button" onclick="WaterReport.xlsx()">📊 Excel</button><button type="button" class="is-secondary" onclick="WaterReport.close()">إغلاق</button></div></div>';
            D.body.appendChild(o);
            if (ms.length) D.getElementById("wrepMonth").value = ms[0];
        };
        root.WaterReport.close = close;
        root.WaterReport.pdf = function () { var m = build(); if (m) root.ReportKit.print(m); };
        root.WaterReport.xlsx = async function () {
            var m = build(); if (!m) return;
            try { await root.ReportKit.excel(m, "water-report"); } catch (e) { console.error(e); if (root.showMessage) root.showMessage("تعذر إنشاء ملف Excel", "error"); }
        };
    }

    var api = { buildModel: buildModel, monthsOf: monthsOf, monthLabel: monthLabel };
    if (root && root.document) { root.WaterReport = api; ui(); }
    return api;
});
