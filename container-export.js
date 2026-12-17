/* تصدير سجل الحاوية إلى Excel — في أي وقت (ملف xlsx حقيقي عبر vendor/xlsx.full.min.js) */
(function () {
    "use strict";

    function loadXlsx() {
        return new Promise(function (resolve, reject) {
            if (window.XLSX) return resolve(window.XLSX);
            var s = document.createElement("script");
            s.src = "vendor/xlsx.full.min.js";
            s.onload = function () { window.XLSX ? resolve(window.XLSX) : reject(new Error("XLSX غير متاح")); };
            s.onerror = function () { reject(new Error("تعذر تحميل مكتبة Excel")); };
            document.head.appendChild(s);
        });
    }

    function round2(n) { return Math.round(n * 100) / 100; }

    function dateKey(m) {
        if (m.actionDate) return m.actionDate;
        var t = m.createdAt;
        try {
            var d = t && t.seconds ? new Date(t.seconds * 1000) : new Date(t);
            if (isNaN(d)) return "";
            return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
        } catch (e) { return ""; }
    }

    function fmt(k) { var p = String(k).split("-"); return p.length === 3 ? p[2] + "-" + p[1] + "-" + p[0] : k; }

    function nowStamp() {
        var d = new Date(), z = function (x) { return String(x).padStart(2, "0"); };
        return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate());
    }

    // يبني الصفوف (دالة نقية للاختبار)
    function build(movements) {
        var map = {}, order = [];
        movements.forEach(function (m) {
            var key = (m.item || "").trim() + "|" + (m.unit || "").trim();
            if (!map[key]) { map[key] = { item: m.item || "", unit: m.unit || "", added: 0, withdrawn: 0 }; order.push(key); }
            var q = parseFloat(m.quantity) || 0;
            if (m.actionType === "withdraw") map[key].withdrawn += q; else map[key].added += q;
        });
        var balance = order.map(function (k) {
            var r = map[k];
            return [r.item, r.unit, round2(r.added), round2(r.withdrawn), round2(r.added - r.withdrawn)];
        });
        var sorted = movements.slice().sort(function (a, b) {
            var x = dateKey(a), y = dateKey(b);
            return x < y ? -1 : x > y ? 1 : 0;
        });
        var details = sorted.map(function (m) {
            var w = m.actionType === "withdraw";
            return [m.item || "", m.unit || "", w ? "سحب" : "إضافة", round2((w ? -1 : 1) * (parseFloat(m.quantity) || 0)), fmt(dateKey(m)), m.notes || ""];
        });
        return { balance: balance, details: details };
    }

    async function exportExcel(name, movements) {
        var XLSX = await loadXlsx();
        var b = build(movements);
        var wb = XLSX.utils.book_new();
        var s1 = XLSX.utils.aoa_to_sheet([["المادة", "الوحدة", "الوارد", "المسحوب", "الرصيد الحالي"]].concat(b.balance));
        s1["!cols"] = [{ wch: 28 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 14 }];
        var s2 = XLSX.utils.aoa_to_sheet([["المادة", "الوحدة", "النوع", "الكمية", "تاريخ العملية", "ملاحظات"]].concat(b.details));
        s2["!cols"] = [{ wch: 28 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 14 }, { wch: 34 }];
        XLSX.utils.book_append_sheet(wb, s1, "الرصيد");
        XLSX.utils.book_append_sheet(wb, s2, "الحركات");
        wb.Workbook = { Views: [{ RTL: true }] };
        XLSX.writeFile(wb, name + "_" + nowStamp() + ".xlsx");
    }

    window.ContainerExport = { build: build, exportExcel: exportExcel };
})();
