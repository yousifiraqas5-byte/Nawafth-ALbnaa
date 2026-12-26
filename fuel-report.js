/* ============================================================
 * fuel-report.js — تقرير كميات الكاز المصروفة للبويلرات خلال فترة
 * ------------------------------------------------------------
 * يعتمد على سجل القراءات الموجود (fuelTankReadings) دون إنشاء سجل جديد
 * ولا تعديل أي بيانات (قراءة فقط). الحسابات في fuel-report-calc.js.
 * الطباعة/PDF: نافذة طباعة عربية RTL (PDF عبر «حفظ كـ PDF» في نافذة الطباعة).
 * Excel: ملف xlsx حقيقي عبر vendor/xlsx.full.min.js.
 * ============================================================ */
(function () {
    "use strict";

    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
    var DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
    var last = null;            // آخر تقرير معروض { report, scopeLabel, preparedAt }

    function esc(t) { return typeof escapeHTML === "function" ? escapeHTML(t) : String(t == null ? "" : t); }
    function msg(t, k) { if (typeof showMessage === "function") showMessage(t, k); }
    function pad(n) { return String(n).padStart(2, "0"); }
    function fmtQty(n) {
        var v = Math.round((Number(n) || 0) * 10) / 10;
        return v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 1 });
    }
    function fmtDate(d) { return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear(); }
    function fmtKey(k) { var p = k.split("-"); return p[2] + "/" + p[1] + "/" + p[0]; }
    function fmtTime(d) { var h = d.getHours(), h12 = h % 12 === 0 ? 12 : h % 12; return h12 + ":" + pad(d.getMinutes()) + (h < 12 ? " ص" : " م"); }
    function dayName(key) { var p = key.split("-"); return DAYS[new Date(+p[0], +p[1] - 1, +p[2]).getDay()]; }
    function tankLabel(tankId, fallback) {
        try {
            var def = typeof fuelFindDef === "function" ? fuelFindDef(tankId) : null;
            if (def && typeof fuelTankFullName === "function") return fuelTankFullName(def);
        } catch (e) { /* نستخدم الاسم المخزَّن */ }
        return fallback || tankId;
    }
    function todayKey() { return FuelReportCalc.dateKey(new Date()); }
    function monthStartKey() { var n = new Date(); return n.getFullYear() + "-" + pad(n.getMonth() + 1) + "-01"; }

    // ---------- النافذة ----------
    window.closeFuelReport = function () {
        var el = document.getElementById("frptOverlay");
        if (el) el.remove();
        document.removeEventListener("keydown", escHandler);
    };
    function escHandler(e) { if (e.key === "Escape") window.closeFuelReport(); }

    window.openFuelReport = function () {
        window.closeFuelReport();
        last = null;
        var overlay = document.createElement("div");
        overlay.id = "frptOverlay";
        overlay.className = "fuelx-overlay";
        overlay.addEventListener("click", function (e) { if (e.target === overlay) window.closeFuelReport(); });
        overlay.innerHTML =
            '<div class="fuelx-modal" role="dialog" aria-modal="true">' +
              '<div class="fuelx-head"><div><div class="fuelx-title">تقرير صرف الكاز</div>' +
              '<div class="fuelx-sub">من سجل القراءات الحالي — لا يعدّل أي بيانات</div></div>' +
              '<button type="button" class="fuelx-close" aria-label="إغلاق" onclick="closeFuelReport()">✕</button></div>' +
              '<div class="fuelx-body">' +
                '<div class="frpt-bar">' +
                  '<label>من تاريخ<input type="date" id="frptFrom" value="' + monthStartKey() + '"></label>' +
                  '<label>إلى تاريخ<input type="date" id="frptTo" value="' + todayKey() + '"></label>' +
                  '<label>الخزانات<select id="frptScope"><option value="boilers">البويلرات (3 و4)</option><option value="all">كل الخزانات</option></select></label>' +
                  '<button type="button" class="frpt-btn" id="frptGo" onclick="fuelReportRun()">عرض التقرير</button>' +
                '</div>' +
                '<div id="frptErr" class="frpt-err" hidden></div>' +
                '<div id="frptOut"></div>' +
              '</div>' +
            '</div>';
        document.body.appendChild(overlay);
        document.addEventListener("keydown", escHandler);
    };

    function showErr(t) {
        var e = document.getElementById("frptErr");
        if (!e) return;
        e.textContent = t || "";
        e.hidden = !t;
    }

    // ---------- تحميل القراءات للفترة (قراءة فقط) ----------
    async function loadReadings(b) {
        var database = typeof getFirestoreDB === "function" ? getFirestoreDB() : null;
        if (!database) throw new Error("قاعدة البيانات غير جاهزة");
        var fs = await import(FS_URL);
        var q = fs.query(
            fs.collection(database, "fuelTankReadings"),
            fs.where("createdAt", ">=", b.start),
            fs.where("createdAt", "<=", b.end),
            fs.orderBy("createdAt", "asc")
        );
        var snap = await fs.getDocs(q);
        var rows = [];
        snap.forEach(function (d) { rows.push(Object.assign({ id: d.id }, d.data())); });
        return rows;
    }

    window.fuelReportRun = async function () {
        var from = document.getElementById("frptFrom").value;
        var to = document.getElementById("frptTo").value;
        var scope = document.getElementById("frptScope").value;
        showErr("");
        var b = FuelReportCalc.periodBounds(from, to);
        if (!b.ok) { showErr(b.error); return; }

        var btn = document.getElementById("frptGo");
        var out = document.getElementById("frptOut");
        if (btn) btn.disabled = true;
        out.innerHTML = '<p class="frpt-muted">جارٍ تحميل البيانات…</p>';
        try {
            var rows = await loadReadings(b);
            var report = FuelReportCalc.build(rows, {
                fromStr: from, toStr: to, tankIds: scope === "boilers" ? FuelReportCalc.BOILER_IDS : null
            });
            if (!report.ok) { showErr(report.error); out.innerHTML = ""; return; }
            last = { report: report, scopeLabel: scope === "boilers" ? "البويلرات" : "كل الخزانات", preparedAt: new Date() };
            out.innerHTML = reportHtml(last, true);
        } catch (e) {
            console.error("خطأ تقرير الكاز:", e);
            out.innerHTML = "";
            showErr("تعذر تحميل البيانات: " + (e.code || e.message || "خطأ غير معروف"));
        } finally {
            if (btn) btn.disabled = false;
        }
    };

    // ---------- بناء الواجهة / الطباعة ----------
    function reportHtml(L, withActions) {
        var r = L.report;
        var head =
            '<div class="frpt-cards">' +
              '<div class="frpt-cardx"><small>الفترة</small><b style="font-size:14px">' + fmtKey(r.fromKey) + " ← " + fmtKey(r.toKey) + "</b></div>" +
              '<div class="frpt-cardx"><small>إجمالي الكاز المصروف</small><b>' + fmtQty(r.total) + " لتر</b></div>" +
              '<div class="frpt-cardx"><small>عدد عمليات الصرف</small><b>' + r.count + "</b></div>" +
              '<div class="frpt-cardx"><small>متوسط الصرف اليومي (' + r.days + ' يوم)</small><b>' + fmtQty(r.avgPerDay) + " لتر</b></div>" +
            "</div>" +
            '<p class="frpt-muted">النطاق: ' + esc(L.scopeLabel) + " — تاريخ إعداد التقرير: " + fmtDate(L.preparedAt) + " " + fmtTime(L.preparedAt) +
            " — أيام فيها صرف: " + r.activeDays + " من " + r.days + "</p>";

        if (!r.count) {
            return head + '<p class="frpt-muted"><b>لا توجد عمليات صرف مسجّلة ضمن هذه الفترة.</b></p>' + noteHtml(r) +
                (withActions ? actionsHtml(false) : "");
        }

        var dayRows = r.byDay.map(function (d) {
            return "<tr><td>" + fmtKey(d.key) + "</td><td>" + dayName(d.key) + "</td><td>" + d.count + "</td><td>" + fmtQty(d.qty) + "</td></tr>";
        }).join("") + '<tr class="frpt-total"><td colspan="2">الإجمالي</td><td>' + r.count + "</td><td>" + fmtQty(r.total) + "</td></tr>";

        var tankRows = r.byTank.map(function (t) {
            return "<tr><td>" + esc(tankLabel(t.tankId, t.tankName)) + "</td><td>" + t.count + "</td><td>" + fmtQty(t.qty) + "</td></tr>";
        }).join("") + '<tr class="frpt-total"><td>الإجمالي النهائي</td><td>' + r.count + "</td><td>" + fmtQty(r.total) + "</td></tr>";

        var opRows = r.ops.map(function (o, i) {
            return "<tr><td>" + (i + 1) + "</td><td>" + fmtDate(o.date) + "</td><td>" + fmtTime(o.date) + "</td><td>" +
                esc(tankLabel(o.tankId, o.tankName)) + "</td><td>" + fmtQty(o.qty) + "</td><td>" +
                (o.prevL === null ? "—" : fmtQty(o.prevL)) + "</td><td>" + (o.volumeL === null ? "—" : fmtQty(o.volumeL)) + "</td><td>" +
                esc((window.permPersonName ? permPersonName(o.by) : o.by) || "—") + "</td></tr>";
        }).join("");

        return head +
            '<div class="frpt-h">إجمالي الصرف لكل يوم</div><div class="frpt-wrap"><table class="frpt-table" id="frptDayTable"><thead><tr><th>التاريخ</th><th>اليوم</th><th>عدد العمليات</th><th>الكمية (لتر)</th></tr></thead><tbody>' + dayRows + "</tbody></table></div>" +
            '<div class="frpt-h">إجمالي الصرف لكل بويلر</div><div class="frpt-wrap"><table class="frpt-table" id="frptTankTable"><thead><tr><th>الخزان / البويلر</th><th>عدد العمليات</th><th>الكمية (لتر)</th></tr></thead><tbody>' + tankRows + "</tbody></table></div>" +
            '<div class="frpt-h">تفاصيل عمليات الصرف</div><div class="frpt-wrap"><table class="frpt-table" id="frptOpsTable"><thead><tr><th>#</th><th>التاريخ</th><th>الوقت</th><th>الخزان / البويلر</th><th>الكمية المصروفة (لتر)</th><th>الكمية قبل (لتر)</th><th>الكمية بعد (لتر)</th><th>سجّلها</th></tr></thead><tbody>' + opRows + "</tbody></table></div>" +
            noteHtml(r) + (withActions ? actionsHtml(true) : "");
    }

    function noteHtml(r) {
        var n = r.notes, parts = [];
        parts.push("عملية الصرف = قراءة نقصت فيها كمية الخزان عن القراءة السابقة؛ كميتها = مقدار النقص.");
        if (n.supplyReadings) parts.push("قراءات توريد (زيادة) في الفترة لم تُحسب صرفاً: " + n.supplyReadings + ".");
        if (n.unknownDelta) parts.push("قراءات بلا قراءة سابقة (لا يمكن احتساب الصرف): " + n.unknownDelta + ".");
        return '<p class="frpt-muted">' + parts.map(esc).join(" ") + "</p>";
    }

    function actionsHtml(has) {
        return '<div class="frpt-actions">' +
            '<button type="button" class="frpt-btn is-secondary" onclick="fuelReportPrint()">🖨️ طباعة</button>' +
            '<button type="button" class="frpt-btn is-secondary" onclick="fuelReportPrint(true)">📄 تصدير PDF</button>' +
            '<button type="button" class="frpt-btn is-secondary" onclick="fuelReportExcel()">📊 تصدير Excel</button></div>';
    }

    // طباعة / PDF: نافذة RTL منسّقة. PDF = «حفظ كـ PDF» من نافذة الطباعة.
    window.fuelReportPrint = function (asPdf) {
        if (!last) return;
        var w = window.open("", "_blank");
        if (!w) { msg("اسمح بالنوافذ المنبثقة للطباعة", "error"); return; }
        var css = "body{font-family:Tahoma,Arial,sans-serif;direction:rtl;padding:18px;color:#111}" +
            "h1{font-size:20px;margin:0 0 4px}.sub{color:#555;font-size:13px;margin:0 0 10px}" +
            ".frpt-cards{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}.frpt-cardx{border:1px solid #999;border-radius:8px;padding:8px 12px}" +
            ".frpt-cardx small{display:block;color:#555;font-size:11px}.frpt-cardx b{font-size:16px}" +
            ".frpt-h{font-size:14px;font-weight:700;margin:14px 0 4px}.frpt-muted{color:#555;font-size:12px}" +
            "table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #444;padding:4px 6px;text-align:right}th{background:#e5e7eb}" +
            "tr.frpt-total td{background:#fef08a;font-weight:700}tr{page-break-inside:avoid}";
        w.document.write('<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>تقرير صرف الكاز</title><style>' + css + "</style></head><body>" +
            "<h1>تقرير صرف الكاز — شركة نوافذ البناء</h1><p class=\"sub\">" + (asPdf ? "لحفظه PDF: اختر «حفظ كـ PDF» (Save as PDF) في نافذة الطباعة." : "") + "</p>" +
            reportHtml(last, false) + "</body></html>");
        w.document.close();
        w.focus();
        w.print();
    };

    // ---------- Excel ----------
    function ensureXlsx() {
        return new Promise(function (resolve, reject) {
            if (window.XLSX) return resolve();
            var s = document.createElement("script");
            s.src = "vendor/xlsx.full.min.js";
            s.onload = function () { resolve(); };
            s.onerror = function () { reject(new Error("تعذر تحميل مكتبة Excel")); };
            document.head.appendChild(s);
        });
    }

    window.fuelReportExcel = async function () {
        if (!last) return;
        try {
            await ensureXlsx();
            var r = last.report, L = last;
            var wb = XLSX.utils.book_new();
            function sheet(name, aoa, cols) {
                var ws = XLSX.utils.aoa_to_sheet(aoa);
                ws["!cols"] = cols.map(function (w) { return { wch: w }; });
                ws["!views"] = [{ rightToLeft: true }];
                XLSX.utils.book_append_sheet(wb, ws, name);
            }
            sheet("الملخص", [
                ["تقرير صرف الكاز — شركة نوافذ البناء"],
                ["تاريخ إعداد التقرير", fmtDate(L.preparedAt) + " " + fmtTime(L.preparedAt)],
                ["الفترة: من", fmtKey(r.fromKey)], ["الفترة: إلى", fmtKey(r.toKey)],
                ["نطاق الخزانات", L.scopeLabel],
                ["إجمالي الكاز المصروف (لتر)", r.total], ["عدد عمليات الصرف", r.count],
                ["عدد أيام الفترة", r.days], ["أيام فيها صرف", r.activeDays], ["متوسط الصرف اليومي (لتر)", r.avgPerDay]
            ], [32, 28]);
            var day = [["التاريخ", "اليوم", "عدد العمليات", "الكمية (لتر)"]];
            r.byDay.forEach(function (d) { day.push([fmtKey(d.key), dayName(d.key), d.count, d.qty]); });
            day.push(["الإجمالي", "", r.count, r.total]);
            sheet("الصرف اليومي", day, [14, 12, 14, 14]);
            var tk = [["الخزان / البويلر", "عدد العمليات", "الكمية (لتر)"]];
            r.byTank.forEach(function (t) { tk.push([tankLabel(t.tankId, t.tankName), t.count, t.qty]); });
            tk.push(["الإجمالي النهائي", r.count, r.total]);
            sheet("لكل بويلر", tk, [36, 14, 14]);
            var ops = [["#", "التاريخ", "الوقت", "الخزان / البويلر", "الكمية المصروفة (لتر)", "الكمية قبل (لتر)", "الكمية بعد (لتر)", "سجّلها"]];
            r.ops.forEach(function (o, i) {
                ops.push([i + 1, fmtDate(o.date), fmtTime(o.date), tankLabel(o.tankId, o.tankName), o.qty,
                    o.prevL === null ? "" : o.prevL, o.volumeL === null ? "" : o.volumeL, (window.permPersonName ? permPersonName(o.by) : o.by) || ""]);
            });
            sheet("التفاصيل", ops, [5, 12, 10, 36, 20, 16, 16, 24]);
            XLSX.writeFile(wb, "fuel-dispatch-report_" + r.fromKey + "_" + r.toKey + ".xlsx");
        } catch (e) {
            console.error(e);
            msg("تعذر تصدير Excel: " + (e.message || e), "error");
        }
    };
})();
