/* report-kit.js — أدوات تقارير مشتركة: طباعة/حفظ PDF بترويسة الشركة + تصدير Excel
 * النموذج (model): { title, subtitle, sections: [{ heading, columns: [..], rows: [[..]], totals?: [..] , note? }] }
 */
(function () {
    "use strict";
    var COMPANY = "شركة نوافذ البناء", COMPANY_EN = "Nawafth ALbnaa Company";

    function esc(t) { return String(t === null || t === undefined ? "" : t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
    function stamp() { var d = new Date(), z = function (x) { return String(x).padStart(2, "0"); }; return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()); }
    function niceDate() { return stamp().split("-").reverse().join("-"); }

    // HTML كامل للطباعة (دالة نقية — تُختبر في Node)
    function buildHtml(model, logoUrl) {
        var secs = (model.sections || []).map(function (s) {
            if (s.html) return (s.heading ? "<h2>" + esc(s.heading) + "</h2>" : "") + s.html;   // جدول جاهز (يُدرج كما هو)
            if (!s.rows || !s.rows.length) return '<h2>' + esc(s.heading) + '</h2><p class="empty">لا توجد بيانات.</p>';
            var head = "<tr>" + s.columns.map(function (c) { return "<th>" + esc(c) + "</th>"; }).join("") + "</tr>";
            var body = s.rows.map(function (r) { return "<tr>" + r.map(function (c) { return "<td>" + esc(c) + "</td>"; }).join("") + "</tr>"; }).join("");
            var tot = s.totals ? '<tr class="tot">' + s.totals.map(function (c) { return "<td>" + esc(c) + "</td>"; }).join("") + "</tr>" : "";
            return "<h2>" + esc(s.heading) + "</h2><table><thead>" + head + "</thead><tbody>" + body + tot + "</tbody></table>" + (s.note ? '<p class="note">' + esc(s.note) + "</p>" : "");
        }).join("");
        return '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>' + esc(model.title) + '</title><style>' +
            '@page{size:A4;margin:0}*{box-sizing:border-box}body{padding:0 14mm;font-family:"Noto Sans Arabic","Segoe UI",Tahoma,Arial,sans-serif;color:#1f2937;font-size:12px;margin:0}' +
            '.lh{display:flex;align-items:center;gap:12px;border-bottom:3px solid #14724e;padding-bottom:10px;margin-bottom:14px}' +
            '.lh img{width:58px;height:58px;object-fit:contain}.lh .co{flex:1}.lh .co b{display:block;font-size:18px;color:#14603b}.lh .co span{color:#6b7280;font-size:11px}' +
            '.lh .dt{text-align:left;font-size:11px;color:#6b7280}h1{font-size:19px;margin:0 0 2px;color:#0f3d29}.sub{color:#6b7280;margin:0 0 6px}' +
            'h2{font-size:14px;margin:16px 0 6px;color:#14603b;border-right:4px solid #14724e;padding-right:8px;page-break-after:avoid}' +
            'table{width:100%;border-collapse:collapse;margin-bottom:6px}th,td{border:1px solid #d5e0da;padding:5px 7px;text-align:center}th{background:#e6f2ec;color:#0f3d29}' +
            'tr:nth-child(even) td{background:#fafcfb}tr.tot td{background:#fff6d6;font-weight:700}tr{page-break-inside:avoid}.note{color:#6b7280;font-size:11px;margin:2px 0 8px}.empty{color:#9ca3af}' +
            '.sign{display:flex;justify-content:space-between;margin-top:36px;font-size:12px}.sign div{width:42%;border-top:1px solid #9ca3af;padding-top:6px;text-align:center;color:#4b5563}' +
            'table.pg,table.pg>thead>tr>td,table.pg>tbody>tr>td,table.pg>tfoot>tr>td{border:0!important;padding:0!important;background:none!important;text-align:inherit}table.pg>tbody>tr{page-break-inside:auto}.pgs{height:14mm}' +
            (model.css || "") + '</style></head><body><table class="pg"><thead><tr><td><div class="pgs"></div></td></tr></thead><tbody><tr><td><div class="lh">' + (logoUrl ? '<img src="' + esc(logoUrl) + '" alt="">' : "") +
            '<div class="co"><b>' + COMPANY + "</b><span>" + COMPANY_EN + '</span></div><div class="dt">تاريخ الطباعة<br>' + (model.printDate || niceDate()) + "</div></div>" +
            "<h1>" + esc(model.title) + "</h1>" + (model.subtitle ? '<p class="sub">' + esc(model.subtitle) + "</p>" : "") + secs +
            '<div class="sign"><div>إعداد: ........................</div><div>توقيع المسؤول: ........................</div></div></td></tr></tbody><tfoot><tr><td><div class="pgs"></div></td></tr></tfoot></table></body></html>';
    }

    // طباعة / حفظ PDF عبر إطار مخفي (لا يحتاج نافذة منبثقة)
    function printModel(model) {
        var logo = ""; try { logo = new URL("icon.png", location.href).href; } catch (e) {}
        var f = document.createElement("iframe");
        f.setAttribute("aria-hidden", "true");
        f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
        document.body.appendChild(f);
        var doc = f.contentWindow.document;
        doc.open(); doc.write(buildHtml(model, logo)); doc.close();
        var done = false;
        function go() {
            if (done) return; done = true;
            try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { console.error(e); }
            setTimeout(function () { if (f.parentNode) f.parentNode.removeChild(f); }, 60000);
        }
        var img = doc.querySelector("img");
        if (img && !img.complete) { img.onload = img.onerror = go; setTimeout(go, 1500); } else setTimeout(go, 200);
    }

    function loadXlsx() {
        return new Promise(function (resolve, reject) {
            if (window.XLSX) return resolve(window.XLSX);
            var s = document.createElement("script"); s.src = "vendor/xlsx.full.min.js";
            s.onload = function () { window.XLSX ? resolve(window.XLSX) : reject(new Error("XLSX غير متاح")); };
            s.onerror = function () { reject(new Error("تعذر تحميل مكتبة Excel")); };
            document.head.appendChild(s);
        });
    }
    function sheetName(n, used) {
        var base = String(n).replace(/[\\\/\?\*\[\]:]/g, " ").slice(0, 28) || "ورقة", name = base, i = 2;
        while (used[name]) name = base.slice(0, 25) + " " + (i++);
        used[name] = 1; return name;
    }
    async function excelModel(model, fileBase) {
        var X = await loadXlsx(), wb = X.utils.book_new(), used = {};
        (model.sections || []).forEach(function (s) {
            var aoa = [[model.title], [model.subtitle || ""], [], s.columns].concat(s.rows || []);
            if (s.totals) aoa.push(s.totals);
            var ws = X.utils.aoa_to_sheet(aoa);
            ws["!cols"] = s.columns.map(function (c, i) { var w = String(c).length; (s.rows || []).forEach(function (r) { w = Math.max(w, String(r[i] === undefined ? "" : r[i]).length); }); return { wch: Math.min(40, w + 4) }; });
            X.utils.book_append_sheet(wb, ws, sheetName(s.heading, used));
        });
        wb.Workbook = { Views: [{ RTL: true }] };
        X.writeFile(wb, fileBase + "_" + stamp() + ".xlsx");
    }

    var api = { buildHtml: buildHtml, print: printModel, excel: excelModel, esc: esc };
    if (typeof module === "object" && module.exports) module.exports = api; else window.ReportKit = api;
})();
