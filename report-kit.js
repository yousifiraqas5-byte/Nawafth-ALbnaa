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

    // ملف PDF حقيقي بلا مكتبات: كل صفحة A4 تُرسم على canvas (المتصفح يشكّل العربي) وتُحفظ صورة داخل الملف
    function pdfBytes(pages, w, h) {
        var parts = [], len = 0, off = [], n = pages.length;
        function add(x) { var b = x; if (typeof x === "string") { b = new Uint8Array(x.length); for (var i = 0; i < x.length; i++) b[i] = x.charCodeAt(i); } parts.push(b); len += b.length; }
        function obj(k, x) { off[k] = len; add(k + " 0 obj\n" + x + "\nendobj\n"); }
        add("%PDF-1.4\n");
        obj(1, "<</Type/Catalog/Pages 2 0 R>>");
        obj(2, "<</Type/Pages/Count " + n + "/Kids[" + pages.map(function (_, i) { return (3 + i * 3) + " 0 R"; }).join(" ") + "]>>");
        pages.forEach(function (url, i) {
            var k = 3 + i * 3, img = atob(url.split(",")[1]), body = "q 595 0 0 842 0 0 cm /I Do Q";
            obj(k, "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</I " + (k + 1) + " 0 R>>>>/Contents " + (k + 2) + " 0 R>>");
            off[k + 1] = len; add((k + 1) + " 0 obj\n<</Type/XObject/Subtype/Image/Width " + w + "/Height " + h + "/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length " + img.length + ">>stream\n"); add(img); add("\nendstream\nendobj\n");
            obj(k + 2, "<</Length " + body.length + ">>stream\n" + body + "\nendstream");
        });
        var x = len, c = 3 + n * 3;
        add("xref\n0 " + c + "\n0000000000 65535 f \n"); for (var q = 1; q < c; q++) add(String(off[q]).padStart(10, "0") + " 00000 n \n");
        add("trailer<</Size " + c + "/Root 1 0 R>>\nstartxref\n" + x + "\n%%EOF");
        return new Blob(parts, { type: "application/pdf" });
    }
    function drawPages(model, logo) {
        var W = 1240, H = 1754, M = 70, R = W - M, FONT = '"Noto Sans Arabic","Segoe UI",Tahoma,Arial,sans-serif', pages = [], cv, c, y;
        function font(px, bold) { c.font = (bold ? "700 " : "400 ") + px + "px " + FONT; }
        function text(t, x, yy, color, align) { c.fillStyle = color; c.textAlign = align || "right"; c.fillText(t, x, yy); }
        function close() { font(18); text(String(pages.length + 1), W / 2, H - 34, "#6b7280", "center"); pages.push(cv.toDataURL("image/jpeg", .88)); }
        function open() { cv = document.createElement("canvas"); cv.width = W; cv.height = H; c = cv.getContext("2d"); c.direction = "rtl"; c.textBaseline = "middle"; c.fillStyle = "#fff"; c.fillRect(0, 0, W, H); y = M; }
        function wrap(t, w) {
            var out = [], line = "";
            String(t).split(/[ \n]+/).forEach(function (word) { var a = line ? line + " " + word : word; if (line && c.measureText(a).width > w) { out.push(line); line = word; } else line = a; });
            out.push(line); return out;
        }
        open();
        if (logo) c.drawImage(logo, R - 100, y, 100, 100);
        font(36, true); text(COMPANY, R - (logo ? 120 : 0), y + 32, "#14603b"); font(21); text(COMPANY_EN, R - (logo ? 120 : 0), y + 74, "#6b7280"); text(niceDate(), M, y + 32, "#6b7280", "left");
        y += 116; c.fillStyle = "#14724e"; c.fillRect(M, y, R - M, 5); y += 44;
        font(33, true); text(model.title, R, y, "#0f3d29"); y += 40; if (model.subtitle) { font(21); text(model.subtitle, R, y, "#6b7280"); y += 22; }
        (model.sections || []).forEach(function (s) {
            // الأعمدة الفارغة كلها لا تُطبع
            var keep = s.columns.map(function (_, i) { return i; }).filter(function (i) { return s.rows.some(function (r) { return r[i] !== "" && r[i] != null; }); });
            var head = keep.map(function (i) { return s.columns[i]; }), body = s.rows.map(function (r) { return keep.map(function (i) { return (r[i] == null ? "" : String(r[i])).replace(/^(\d+:\d\d) /, "$1\u00a0"); }); }), pad = 20;
            font(20, true);
            var min = [], nat = [];
            head.forEach(function (h, i) { nat[i] = min[i] = 0; [h].concat(body.map(function (r) { return r[i]; })).forEach(function (t) { nat[i] = Math.max(nat[i], c.measureText(t).width + pad); t.split(/[ \n]+/).forEach(function (x) { min[i] = Math.max(min[i], c.measureText(x).width + pad); }); }); });
            var sum = function (a) { return a.reduce(function (p, q) { return p + q; }, 0); }, A = R - M, a = sum(min), b = sum(nat);
            var ws = b <= A ? nat.map(function (n) { return n * A / b; }) : a >= A ? min.map(function (n) { return n * A / a; }) : min.map(function (m, i) { return m + (nat[i] - m) * (A - a) / (b - a); });
            function row(cells, kind) {
                font(20, kind === "head");
                var ls = cells.map(function (t, i) { return wrap(t, ws[i] - pad + 1); }), h = Math.max.apply(null, ls.map(function (l) { return l.length; })) * 28 + 14, x = R;
                if (y + h > H - 80) { close(); open(); if (kind !== "head") row(head, "head"); font(20); }
                ls.forEach(function (l, i) {
                    c.fillStyle = kind === "head" ? "#14724e" : kind ? "#f5f9f7" : "#fff"; c.fillRect(x - ws[i], y, ws[i], h);
                    c.strokeStyle = "#cfdad4"; c.lineWidth = 1.5; c.strokeRect(x - ws[i], y, ws[i], h);
                    l.forEach(function (t, k) { text(t, x - ws[i] / 2, y + h / 2 + (k - (l.length - 1) / 2) * 28, kind === "head" ? "#fff" : "#1f2937", "center"); });
                    x -= ws[i];
                });
                y += h;
            }
            if (y > H - 260) { close(); open(); }
            y += 38; font(25, true); text(s.heading, R, y, "#14603b"); y += 26;
            row(head, "head"); body.forEach(function (r, i) { row(r, i % 2 ? "alt" : ""); });
            if (s.note) { y += 24; font(18); text(s.note, R, y, "#6b7280"); }
        });
        close();
        return { pages: pages, w: W, h: H };
    }
    // بالموبايل يفتح نافذة المشاركة (واتساب، حفظ بالملفات)، وبغيره ينزّل الملف
    async function pdfModel(model, fileBase) {
        var logo = await new Promise(function (ok) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = function () { ok(null); }; i.src = "icon.png"; setTimeout(function () { ok(null); }, 1500); });
        var d = drawPages(model, logo), blob = pdfBytes(d.pages, d.w, d.h), name = fileBase + ".pdf";
        try {
            var file = new File([blob], name, { type: "application/pdf" });
            if (window.matchMedia("(pointer:coarse)").matches && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; }
        } catch (e) { if (e && e.name === "AbortError") return; }
        var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
    }

    var api = { buildHtml: buildHtml, print: printModel, excel: excelModel, pdf: pdfModel, esc: esc };
    if (typeof module === "object" && module.exports) module.exports = api; else window.ReportKit = api;
})();
