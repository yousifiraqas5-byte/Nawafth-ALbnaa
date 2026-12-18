/* ============================================================
 * water.js — قسم «معالجة المياه» (فلاتر، ملح، مواد كيميائية، إضافات)
 * مستقل عن script.js: يستخدم من الموقع فقط الدوال العامة
 * showPage / showMessage / requireLoginForWrite / isAuthed ومتغير window.firebaseDb.
 * المجموعات في Firestore:
 *   water_entries  — الحركات (شراء / صرف أو تبديل)
 *   water_options  — وثيقة لكل فئة: النوعيات المتاحة + الكمية المطلوبة فعلياً
 * ============================================================ */
(function () {
    "use strict";

    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
    var ENTRIES = "water_entries";
    var OPTIONS = "water_options";
    var W = window.WaterCalc;

    var state = { view: "tables", fType: "", cat: "filters", options: {}, entries: [], loaded: false, loading: false, error: false, errorText: "" };

    // ---------- أدوات ----------
    function esc(t) {
        return String(t === null || t === undefined ? "" : t).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }
    function fmt(n) {
        if (n === null || n === undefined || n === "" || isNaN(Number(n))) return "—";
        return Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 });
    }
    function fd(s) { return s ? String(s).split("-").reverse().join("-") : "—"; }
    function todayISO() {
        var d = new Date();
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }
    function msg(m, type) { if (typeof showMessage === "function") showMessage(m, type || "success"); }
    function authed() { return typeof isAuthed === "function" && isAuthed(); }
    function guard(fn, action) { return typeof requireLoginForWrite === "function" ? requireLoginForWrite(fn, "water", action || "edit") : true; }
    function userName() {
        try { if (typeof currentUser !== "undefined" && currentUser) return (window.permDisplayName && window.permDisplayName()) || currentUser.displayName || currentUser.email || "مستخدم"; } catch (e) {}
        return "مستخدم";
    }
    function cat() { return W.CATEGORIES.filter(function (c) { return c.id === state.cat; })[0]; }
    function clone(o) { return JSON.parse(JSON.stringify(o)); }

    function typesOf(catId) {
        var list = clone(state.options[catId] || W.DEFAULT_OPTIONS[catId] || []);
        // نوعيات ظهرت في الحركات ولم تُعرَّف (تُعرض كي لا تضيع)
        state.entries.forEach(function (e) {
            if (e.category === catId && e.type && !W.findType(list, e.type)) list.push({ name: e.type, unit: "عدد", required: 0 });
        });
        return list;
    }
    // آخر حركة من نفس النوع (شراء/صرف) لنفس النوعية — لتعبئة النموذج تلقائياً
    function lastEntry(catId, typeName, kind) {
        var list = entriesOf(catId).filter(function (e) { return e.type === typeName && e.kind === kind; });
        if (!list.length) return null;
        list.sort(function (a, b) { return String(b.date || "") < String(a.date || "") ? -1 : String(b.date || "") > String(a.date || "") ? 1 : 0; });
        return list[0];
    }
    function entriesOf(catId) { return state.entries.filter(function (e) { return e.category === catId; }); }

    // ---------- Firestore ----------
    async function fsApi() {
        var db = window.firebaseDb;
        if (!db) { msg("حدث خطأ في الاتصال بقاعدة البيانات", "error"); return null; }
        var fs = await import(FS_URL);
        return { db: db, fs: fs };
    }

    async function loadAll() {
        if (state.loading) return;
        state.loading = true; state.error = false;
        try {
            var api = await fsApi(); if (!api) { state.error = true; return; }
            var fs = api.fs, db = api.db;
            var results = await Promise.all([fs.getDocs(fs.collection(db, ENTRIES)), fs.getDocs(fs.collection(db, OPTIONS))]);
            state.entries = []; state.options = {};
            results[0].forEach(function (d) { state.entries.push(Object.assign({ id: d.id }, d.data())); });
            results[1].forEach(function (d) { var v = d.data(); if (v && Array.isArray(v.types)) state.options[d.id] = v.types; });
            state.loaded = true;
        } catch (e) {
            console.error("water load:", e);
            state.error = true;
            state.errorText = (e && (e.code || e.message)) || "";
            msg("تعذر تحميل بيانات معالجة المياه. تحقق من الاتصال ومن نشر قواعد Firestore.", "error");
        } finally { state.loading = false; }
    }

    async function saveOptions(catId, types) {
        var api = await fsApi(); if (!api) return false;
        try {
            await api.fs.setDoc(api.fs.doc(api.db, OPTIONS, catId), { types: types, updatedAt: api.fs.serverTimestamp() });
            state.options[catId] = types;
            return true;
        } catch (e) { console.error(e); msg("تعذر حفظ النوعيات (تحقق من القواعد وتسجيل الدخول)", "error"); return false; }
    }

    // ---------- الصفحة ----------
    window.openWater = async function () {
        showPage("waterPage");
        renderWater();
        await loadAll();
        renderWater();
    };

    window.waterSetCat = function (id) { state.cat = id; renderWater(); };
    window.WaterState = { get: function () { return state; } }; // للقراءة فقط (يستعمله تقرير water-report.js)

    function renderWater() {
        var host = document.getElementById("waterContent");
        if (!host) return;
        var c = cat();
        var tabs = W.CATEGORIES.map(function (k) {
            return '<button type="button" class="water-tab' + (k.id === state.cat ? " is-active" : "") + '" onclick="waterSetCat(\'' + k.id + '\')">' + k.icon + " " + esc(k.name) + "</button>";
        }).join("");

        if (!state.loaded) {
            host.innerHTML = '<div class="water-tabs">' + tabs + "</div>" +
                '<p class="water-muted">' + (state.loading ? "جارٍ التحميل…" : (state.error ? "تعذر تحميل البيانات." + (/permission/i.test(state.errorText) ? " السبب: قواعد Firestore لم تُنشر بعد لمجموعتي water_entries و water_options (الصق firestore.rules المحدّث في Firebase Console ثم اضغط نشر)." : (state.errorText ? " (" + esc(state.errorText) + ")" : "")) : "")) + "</p>" +
                (state.error ? '<button type="button" class="water-btn is-secondary" onclick="openWater()">إعادة المحاولة</button>' : "");
            return;
        }

        var types = typesOf(state.cat);
        var entries = entriesOf(state.cat);
        var rows = W.summarize(state.cat, types, entries, new Date());

        var actions = '<div class="water-actions">' +
            '<button type="button" class="water-btn is-secondary" onclick="waterOpenTypes(true)">＋ نوعية جديدة</button>' +
            '<button type="button" class="water-btn is-secondary" onclick="waterOpenTypes()">⚙️ تعديل النوعيات</button>' +
            (!state.entries.length && window.WATER_SEED ? '<button type="button" class="water-btn" onclick="waterImportSeed()">📥 استيراد بيانات الإكسل (' + window.WATER_SEED.length + " حركة)</button>" : "") +
            '<span class="water-view"><button type="button" class="' + (state.view === "tables" ? "is-on" : "") + '" onclick="waterSetView(\'tables\')">📊 جداول</button>' +
            '<button type="button" class="' + (state.view === "cards" ? "is-on" : "") + '" onclick="waterSetView(\'cards\')">🗂 بطاقات</button></span>' +
            '<button type="button" class="water-btn is-secondary" onclick="WaterReport.open()">📑 تقرير</button>' +
            "</div>";

        if (state.view === "tables") {
            host.innerHTML = '<div class="water-tabs">' + tabs + "</div>" + actions + tablesHtml(c, rows, entries);
            return;
        }

        var cards = rows.map(function (r, i) {
            var short = r.required > 0 && r.shortage > 0;
            var badge = r.required <= 0 ? '<span class="water-badge none">المطلوب غير محدد</span>'
                : (short ? '<span class="water-badge short">ناقص ' + fmt(r.shortage) + " " + esc(r.unit) + "</span>" : '<span class="water-badge ok">مكتمل</span>');
            var u = " " + esc(r.unit);
            // نعرض الأسطر التي لها قيمة فقط
            var stats = [["المشتريات", fmt(r.purchased) + u], ["المصروف", fmt(r.used) + u]];
            if (r.lastPurchaseDate) stats.push(["آخر شراء", fd(r.lastPurchaseDate) + (r.lastPurchaseQty ? " (" + fmt(r.lastPurchaseQty) + ")" : "")]);
            if (r.lastUnitPrice !== null) stats.push(["آخر سعر مفرد", fmt(r.lastUnitPrice)]);
            if (r.spent > 0) stats.push(["إجمالي الشراء", fmt(r.spent)]);
            if (c.trackRate) {
                stats.push(["الصرف اليومي", r.dailyRate !== null ? fmt(r.dailyRate) + u + "/يوم" : "—"]);
                stats.push(["تكفي لمدة", r.daysLeft !== null ? fmt(r.daysLeft) + " يوم" : "—"]);
            }
            var statsHtml = stats.map(function (x) { return '<div class="water-row"><span>' + x[0] + "</span><b>" + x[1] + "</b></div>"; }).join("");
            return '<div class="water-card' + (short ? " is-short" : "") + '">' +
                '<div class="water-card-head"><div class="water-card-name">' + esc(r.name) + "</div>" + badge + "</div>" +
                '<div class="water-stock">' + fmt(r.stock) + " <small>" + esc(r.unit) + " متوفر</small></div>" +
                '<div class="water-card-btns"><button type="button" class="water-btn" onclick="waterOpenForm(\'purchase\',' + i + ')">＋ شراء</button>' +
                '<button type="button" class="water-btn is-warn" onclick="waterOpenForm(\'usage\',' + i + ')">− ' + esc(c.usageLabel) + "</button></div>" +
                '<details class="water-more"><summary>التفاصيل والكمية المطلوبة</summary><div class="water-stats">' + statsHtml + "</div>" +
                '<div class="water-req"><label>المطلوب فعلياً</label><span><input type="number" min="0" step="any" value="' + (r.required || "") + '" placeholder="0" onchange="waterSetRequired(' + i + ', this.value)"> ' + esc(r.unit) + "</span></div></details>" +
                "</div>";
        }).join("");

        host.innerHTML = '<div class="water-tabs">' + tabs + "</div>" + actions +
            '<div class="water-cards">' + (cards || '<p class="water-muted">لا توجد نوعيات. أضفها من «النوعيات والكمية المطلوبة».</p>') + "</div>" +
            '<h3 class="water-h">سجل الحركات</h3>' + entriesTable(entries) +
            (c.trackRate ? '<p class="water-muted">الصرف اليومي مُقدَّر من الفاصل بين الشراءات (كمية الشراء السابق ÷ الأيام حتى الشراء التالي، متوسط آخر 3 فواصل).</p>' : "");
    }

    // ---------- عرض الجداول ----------
    window.waterSetView = function (v) { state.view = v; renderWater(); };
    window.waterSetFilter = function (v) { state.fType = v; renderWater(); };
    window.waterShowAllTables = function () { logLimit = 100000; renderWater(); };

    function dateKey(e) { return e.date || ""; }
    function byDateDesc(a, b) { var x = dateKey(a), y = dateKey(b); return x < y ? 1 : x > y ? -1 : 0; }
    function table(head, rowsHtml, extraCls) {
        return '<div class="water-wrap"><table class="water-table water-grid' + (extraCls ? " " + extraCls : "") + '"><thead><tr>' +
            head.map(function (x) { return "<th>" + x + "</th>"; }).join("") + "</tr></thead><tbody>" + rowsHtml + "</tbody></table></div>";
    }
    // آخر حالة (فلاتر): من أحدث تبديل مسجّل لكل نوعية
    function lastCondition(typeName, entries) {
        var us = entries.filter(function (e) { return e.kind === "usage" && e.type === typeName && e.date; }).sort(byDateDesc);
        return us.length && us[0].condition ? us[0].condition : "";
    }
    function condClass(c) { return c === "جيد" ? "c-good" : c === "مقبول" ? "c-ok" : c === "سيء" ? "c-bad" : c === "سيء جداً" ? "c-worse" : ""; }

    function summaryTable(c, rows, entries) {
        var isF = c.id === "filters", rate = !!c.trackRate;
        var head = ["النوعية", "المتوفر", "المطلوب", "الحالة", "المشتريات", "المصروف", "آخر شراء", "آخر " + c.usageLabel];
        if (isF) head.push("حالة آخر تبديل");
        if (rate) head.push("الصرف اليومي", "تكفي لمدة");
        head.push("إجراءات");
        var body = rows.map(function (r, i) {
            var short = r.required > 0 && r.shortage > 0;
            var st = r.required <= 0 ? '<span class="water-badge none">غير محدد</span>' : (short ? '<span class="water-badge short">ناقص ' + fmt(r.shortage) + "</span>" : '<span class="water-badge ok">مكتمل</span>');
            var u = " <small>" + esc(r.unit) + "</small>";
            var cells = [
                '<td class="nm">' + esc(r.name) + "</td>",
                '<td class="num stock' + (r.stock <= 0 ? " zero" : "") + '">' + fmt(r.stock) + u + "</td>",
                '<td class="num"><input type="number" min="0" step="any" value="' + (r.required || "") + '" placeholder="0" onchange="waterSetRequired(' + i + ', this.value)"></td>',
                "<td>" + st + "</td>",
                '<td class="num">' + fmt(r.purchased) + "</td>", '<td class="num">' + fmt(r.used) + "</td>",
                "<td>" + (r.lastPurchaseDate ? fd(r.lastPurchaseDate) + (r.lastPurchaseQty ? ' <small>(' + fmt(r.lastPurchaseQty) + ")</small>" : "") : "—") + "</td>",
                "<td>" + (r.lastUsageDate ? fd(r.lastUsageDate) : "—") + "</td>"
            ];
            if (isF) { var cd = lastCondition(r.name, entries); cells.push("<td>" + (cd ? '<span class="water-cond ' + condClass(cd) + '">' + esc(cd) + "</span>" : "—") + "</td>"); }
            if (rate) { cells.push('<td class="num">' + (r.dailyRate !== null ? fmt(r.dailyRate) : "—") + "</td>", '<td class="num">' + (r.daysLeft !== null ? fmt(r.daysLeft) + " يوم" : "—") + "</td>"); }
            cells.push('<td class="act"><button type="button" class="water-mini" onclick="waterOpenForm(\'purchase\',' + i + ')">＋ شراء</button>' +
                '<button type="button" class="water-mini is-rep" title="تكرار آخر شراء" aria-label="تكرار آخر شراء" onclick="waterOpenForm(\'purchase\',' + i + ',true)">↻</button>' +
                '<button type="button" class="water-mini is-warn" onclick="waterOpenForm(\'usage\',' + i + ')">− ' + esc(c.usageLabel) + "</button>" +
                '<button type="button" class="water-mini is-rep" title="تكرار آخر ' + esc(c.usageLabel) + '" aria-label="تكرار آخر ' + esc(c.usageLabel) + '" onclick="waterOpenForm(\'usage\',' + i + ',true)">↻</button></td>');
            return "<tr" + (short ? ' class="is-short"' : "") + ">" + cells.join("") + "</tr>";
        }).join("");
        return '<h3 class="water-h">ملخص المخزون</h3>' + table(head, body, "water-summary");
    }

    function purchasesTable(list, shownAll) {
        var any = function (f) { return list.some(f); };
        var cols = [["date", "التاريخ", true], ["type", "النوعية", true],
            ["qty", "الكمية", true],
            ["unitPrice", "سعر المفرد", any(function (e) { return e.unitPrice; })],
            ["total", "المبلغ", any(function (e) { return W.purchaseTotal(e); })],
            ["transport", "أجور النقل", any(function (e) { return e.transport; })],
            ["supplier", "المجهز", any(function (e) { return e.supplier; })],
            ["notes", "ملاحظات", any(function (e) { return e.notes; })]].filter(function (x) { return x[2]; });
        var sum = 0, tr = 0;
        list.forEach(function (e) { sum += W.purchaseTotal(e) || 0; tr += Number(e.transport) || 0; });
        var rowsHtml = list.slice(0, logLimit).map(function (e) {
            var v = {
                date: fd(e.date), type: esc(e.type),
                qty: fmt(e.qty) + (e.sizeL ? " × " + fmt(e.sizeL) + " لتر" : ""),
                unitPrice: e.unitPrice ? fmt(e.unitPrice) : "—", total: W.purchaseTotal(e) ? fmt(W.purchaseTotal(e)) : "—",
                transport: e.transport ? fmt(e.transport) : "—", supplier: esc(e.supplier || "—"), notes: esc(e.notes || "")
            };
            return "<tr>" + cols.map(function (c) {
                return "<td" + (c[0] === "notes" ? ' class="wrap"' : c[0] === "type" ? ' class="nm"' : (c[0] === "qty" || c[0] === "unitPrice" || c[0] === "total" || c[0] === "transport" ? ' class="num"' : "")) + ">" + v[c[0]] + "</td>";
            }).join("") + '<td><button type="button" class="water-del" title="حذف" onclick="waterDeleteEntry(\'' + esc(e.id) + '\')">🗑</button></td></tr>';
        }).join("");
        var foot = '<tr class="water-tot"><td colspan="' + (cols.length + 1) + '">' + list.length + " عملية شراء" + (sum ? " · مجموع المبالغ: <b>" + fmt(sum) + "</b>" : "") + (tr ? " · مجموع النقل: <b>" + fmt(tr) + "</b>" : "") + "</td></tr>";
        return table(cols.map(function (c) { return c[1]; }).concat([""]), rowsHtml + foot, "water-log-t");
    }

    function usageTable(c, list) {
        var any = function (f) { return list.some(f); };
        var cols = [["date", "التاريخ", true], ["type", "النوعية", true],
            ["qty", "الكمية", true],
            ["section", "القسم", any(function (e) { return e.section; })],
            ["cond", "الحالة", any(function (e) { return e.condition; })],
            ["ro", "ماء RO (لتر)", any(function (e) { return e.roLiters; })],
            ["conc", "التركيز (مل/لتر)", any(function (e) { return e.ml && e.roLiters; })],
            ["notes", "ملاحظات", any(function (e) { return e.notes; })]].filter(function (x) { return x[2]; });
        var rowsHtml = list.slice(0, logLimit).map(function (e) {
            var t = W.findType(typesOf(e.category), e.type) || {};
            var isMl = e.ml !== undefined && e.ml !== null && e.ml !== "";
            var conc = isMl ? W.concentration(e.ml, e.roLiters) : null;
            var v = {
                date: fd(e.date), type: esc(e.type), qty: isMl ? fmt(e.ml) + " مل" : fmt(e.qty) + " " + esc(t.unit || "عدد"),
                section: esc(e.section || "—"), cond: e.condition ? '<span class="water-cond ' + condClass(e.condition) + '">' + esc(e.condition) + "</span>" : "—",
                ro: e.roLiters ? fmt(e.roLiters) : "—", conc: conc !== null ? fmt(conc) : "—", notes: esc(e.notes || "")
            };
            return "<tr>" + cols.map(function (k) {
                return "<td" + (k[0] === "notes" ? ' class="wrap"' : k[0] === "type" ? ' class="nm"' : (k[0] === "qty" || k[0] === "ro" || k[0] === "conc" ? ' class="num"' : "")) + ">" + v[k[0]] + "</td>";
            }).join("") + '<td><button type="button" class="water-del" title="حذف" onclick="waterDeleteEntry(\'' + esc(e.id) + '\')">🗑</button></td></tr>';
        }).join("");
        var foot = '<tr class="water-tot"><td colspan="' + (cols.length + 1) + '">' + list.length + " عملية</td></tr>";
        return table(cols.map(function (k) { return k[1]; }).concat([""]), rowsHtml + foot, "water-log-t");
    }

    function tablesHtml(c, rows, entries) {
        var out = summaryTable(c, rows, entries);
        var typeOpts = '<option value="">كل النوعيات</option>' + rows.map(function (r) { return '<option value="' + esc(r.name) + '"' + (state.fType === r.name ? " selected" : "") + ">" + esc(r.name) + "</option>"; }).join("");
        var f = entries.filter(function (e) { return !state.fType || e.type === state.fType; }).sort(byDateDesc);
        var P = f.filter(function (e) { return e.kind === "purchase"; }), U = f.filter(function (e) { return e.kind === "usage"; });
        out += '<div class="water-filter"><label>تصفية الحركات حسب النوعية <select onchange="waterSetFilter(this.value)">' + typeOpts + "</select></label></div>";
        out += '<h3 class="water-h">المشتريات <span class="water-cnt">' + P.length + "</span></h3>" + (P.length ? purchasesTable(P) : '<p class="water-muted">لا توجد مشتريات.</p>');
        out += '<h3 class="water-h">' + (c.id === "filters" ? "تبديلات الفلاتر" : c.id === "additives" ? "الإضافات المستخدمة" : "المصروف") + ' <span class="water-cnt">' + U.length + "</span></h3>" + (U.length ? usageTable(c, U) : '<p class="water-muted">لا توجد حركات مسجّلة.</p>');
        if (Math.max(P.length, U.length) > logLimit) out += '<button type="button" class="water-btn is-secondary" onclick="waterShowAllTables()">عرض كل الحركات</button>';
        if (c.trackRate) out += '<p class="water-muted">الصرف اليومي مُقدَّر من الفاصل بين الشراءات (كمية الشراء السابق ÷ الأيام حتى الشراء التالي، متوسط آخر 3 فواصل).</p>';
        return out;
    }

    var logLimit = 12;
    window.waterShowAll = function () { logLimit = 100000; renderWater(); };
    function entriesTable(entries) {
        if (!entries.length) return '<p class="water-muted">لا توجد حركات بعد. استخدم زر «شراء» أو «' + esc(cat().usageLabel) + '» في أي بطاقة.</p>';
        var sorted = entries.slice().sort(function (a, b) {
            var da = a.date || "", db = b.date || "";
            return da < db ? 1 : da > db ? -1 : 0;
        });
        var totalSpent = 0, totalTransport = 0;
        entries.forEach(function (e) { if (e.kind === "purchase") { totalSpent += W.purchaseTotal(e); totalTransport += Number(e.transport) || 0; } });
        var shown = sorted.slice(0, logLimit);
        var items = shown.map(function (e) {
            var isP = e.kind === "purchase";
            var t = W.findType(typesOf(e.category), e.type) || {};
            var unit = t.unit || "عدد";
            var amount, sub = [];
            if (isP) {
                amount = "+ " + fmt(e.qty) + (e.sizeL ? " × " + fmt(e.sizeL) + " لتر" : "");
                if (W.purchaseTotal(e)) sub.push("المبلغ " + fmt(W.purchaseTotal(e)));
                if (e.unitPrice) sub.push("المفرد " + fmt(e.unitPrice));
                if (e.transport) sub.push("نقل " + fmt(e.transport));
                if (e.supplier) sub.push(e.supplier);
            } else if (e.ml !== undefined && e.ml !== null && e.ml !== "") {
                amount = "− " + fmt(e.ml) + " مل";
                if (e.roLiters) sub.push("ماء RO " + fmt(e.roLiters) + " لتر");
                var conc = W.concentration(e.ml, e.roLiters); if (conc !== null) sub.push("التركيز " + fmt(conc) + " مل/لتر");
            } else {
                amount = "− " + fmt(e.qty) + " " + unit;
                if (e.section) sub.push(e.section);
                if (e.condition) sub.push("الحالة: " + e.condition);
            }
            if (e.notes) sub.push(e.notes);
            return '<div class="water-log-item"><div class="water-log-main"><div class="water-log-title">' + esc(e.type) + '</div>' +
                '<div class="water-log-sub">' + fd(e.date) + " · " + (isP ? "شراء" : esc(cat().usageLabel)) + (sub.length ? " · " + esc(sub.join(" · ")) : "") + "</div></div>" +
                '<div class="water-log-amt ' + (isP ? "water-kind-p" : "water-kind-u") + '">' + esc(amount) + "</div>" +
                '<button type="button" class="water-del" title="حذف" onclick="waterDeleteEntry(\'' + esc(e.id) + '\')">🗑</button></div>';
        }).join("");
        return '<div class="water-log">' + items + "</div>" +
            (sorted.length > shown.length ? '<button type="button" class="water-btn is-secondary" onclick="waterShowAll()">عرض كل الحركات (' + sorted.length + ")</button>" : "") +
            '<div class="water-total">مجموع المشتريات: <b>' + fmt(totalSpent) + "</b>" + (totalTransport ? " · أجور النقل: <b>" + fmt(totalTransport) + "</b>" : "") + "</div>";
    }

    // ---------- النوافذ ----------
    function openModal(title, bodyHtml, footHtml) {
        closeModal();
        var o = document.createElement("div");
        o.id = "waterxOverlay"; o.className = "waterx-overlay";
        o.addEventListener("click", function (e) { if (e.target === o) closeModal(); });
        o.innerHTML = '<div class="waterx-modal" role="dialog" aria-modal="true"><div class="waterx-head"><span>' + esc(title) + '</span><button type="button" class="waterx-close" aria-label="إغلاق" onclick="waterCloseModal()">✕</button></div><div class="waterx-body">' + bodyHtml + '</div><div class="waterx-foot">' + footHtml + "</div></div>";
        document.body.appendChild(o);
    }
    function closeModal() { var o = document.getElementById("waterxOverlay"); if (o) o.remove(); }
    window.waterCloseModal = closeModal;

    function $(id) { return document.getElementById(id); }
    function val(id) { var el = $(id); return el ? el.value.trim() : ""; }

    var formKind = "purchase";

    window.waterOpenForm = function (kind, idx, repeat) {
        if (!guard(function () { window.waterOpenForm(kind, idx, repeat); }, "add")) return;
        formKind = kind;
        var c = cat(), t = typesOf(state.cat)[idx];
        if (!t) return;
        var unit = t.unit || "عدد";
        var html = '<input type="hidden" id="wxIdx" value="' + idx + '">' +
            '<div class="waterx-row"><label>التاريخ</label><input type="date" id="wxDate" value="' + todayISO() + '"></div>';
        if (kind === "purchase") {
            html += '<div class="waterx-row"><label>العدد</label><input type="number" id="wxQty" min="0" step="any" inputmode="decimal" oninput="waterOnPriceInput()"></div>' +
                (unit === "لتر" ? '<div class="waterx-row"><label>حجم الوحدة الواحدة (لتر)</label><input type="number" id="wxSize" min="0" step="any" inputmode="decimal"></div>' : "") +
                '<div class="waterx-two"><div class="waterx-row"><label>سعر المفرد</label><input type="number" id="wxPrice" min="0" step="any" inputmode="decimal" oninput="waterOnPriceInput()"></div>' +
                '<div class="waterx-row"><label>السعر الكلي</label><input type="number" id="wxTotal" min="0" step="any" inputmode="decimal" oninput="this.dataset.manual=1"></div></div>' +
                '<details class="waterx-more"><summary>تفاصيل إضافية (النقل، المجهز، ملاحظات)</summary>' +
                '<div class="waterx-row"><label>أجور النقل</label><input type="number" id="wxTransport" min="0" step="any" inputmode="decimal"></div>' +
                '<div class="waterx-row"><label>المجهز</label><input type="text" id="wxSupplier"></div>' +
                '<div class="waterx-row"><label>ملاحظات</label><textarea id="wxNotes" rows="2"></textarea></div></details>';
        } else if (state.cat === "additives") {
            html += '<div class="waterx-two"><div class="waterx-row"><label>الكمية المستخدمة (مل)</label><input type="number" id="wxMl" min="0" step="any" inputmode="decimal" oninput="waterOnPriceInput()"></div>' +
                '<div class="waterx-row"><label>ماء RO (لتر)</label><input type="number" id="wxRo" min="0" step="any" inputmode="decimal" oninput="waterOnPriceInput()"></div></div>' +
                '<p class="waterx-hint" id="wxConc"></p>' +
                '<details class="waterx-more"><summary>ملاحظات</summary><div class="waterx-row"><textarea id="wxNotes" rows="2"></textarea></div></details>';
        } else {
            html += '<div class="waterx-row"><label>الكمية (' + esc(unit) + ')</label><input type="number" id="wxQty" min="0" step="any" inputmode="decimal"></div>';
            if (state.cat === "filters") {
                var secs = {};
                entriesOf("filters").forEach(function (e) { if (e.section) secs[e.section] = 1; });
                html += '<div class="waterx-row"><label>القسم / المكان</label><input type="text" id="wxSection" list="wxSecList" placeholder="مثال: فلاتر مطبخ"><datalist id="wxSecList">' +
                    Object.keys(secs).map(function (x) { return '<option value="' + esc(x) + '">'; }).join("") + "</datalist></div>" +
                    '<div class="waterx-row"><label>حالة الفلتر القديم</label><div class="waterx-chips">' +
                    W.CONDITIONS.map(function (x) { return '<button type="button" class="waterx-chip" onclick="waterPickCond(this)">' + esc(x) + "</button>"; }).join("") + '</div><input type="hidden" id="wxCond"></div>';
            }
            html += '<details class="waterx-more"><summary>ملاحظات</summary><div class="waterx-row"><textarea id="wxNotes" rows="2"></textarea></div></details>';
        }
        openModal((kind === "purchase" ? "＋ شراء" : "− " + c.usageLabel) + " — " + t.name, html,
            '<button type="button" onclick="waterSaveEntry()">حفظ</button><button type="button" class="is-secondary" onclick="waterCloseModal()">إلغاء</button>');
        var prev = lastEntry(state.cat, t.name, kind);
        if (prev) prefillForm(prev, !!repeat);
        else if (repeat) msg("لا توجد حركة سابقة لتكرارها", "error");
        var first = $("wxQty") || $("wxMl"); if (first) first.focus();
    };

    // تعبئة النموذج من آخر حركة. repeat=true ينسخ الكمية أيضاً؛ وإلا فقط القيم الثابتة (السعر/المجهز/النقل/القسم...)
    function prefillForm(p, repeat) {
        var set = function (id, v) { var el = $(id); if (el && v !== undefined && v !== null && v !== "") el.value = v; };
        var more = document.querySelector(".waterx-more");
        if (formKind === "purchase") {
            set("wxPrice", p.unitPrice); set("wxSize", p.sizeL);
            set("wxTransport", p.transport); set("wxSupplier", p.supplier);
            if (more && (p.transport || p.supplier)) more.open = true;
            if (repeat) {
                set("wxQty", p.qty);
                var q = Number(p.qty), u = Number(p.unitPrice);
                if (isFinite(q) && isFinite(u) && p.unitPrice !== undefined && p.unitPrice !== null) { window.waterOnPriceInput(); }
                else if (p.totalPrice) { set("wxTotal", p.totalPrice); $("wxTotal").dataset.manual = 1; }
            }
        } else if (state.cat === "additives") {
            set("wxRo", p.roLiters);
            if (repeat) set("wxMl", p.ml);
        } else {
            set("wxSection", p.section);
            if (repeat) set("wxQty", p.qty);
        }
        var d = p.date ? fd(p.date) : "";
        var note = '<p class="waterx-hint waterx-prev">' + (repeat ? "↻ نُسخت من آخر حركة" : "✓ عُبّئت القيم من آخر حركة") + (d ? " (" + esc(d) + ")" : "") + " — عدّل ما يلزم</p>";
        var body = document.querySelector(".waterx-body");
        if (body) body.insertAdjacentHTML("afterbegin", note);
        window.waterOnPriceInput();
    }

    window.waterPickCond = function (btn) {
        var on = btn.classList.contains("is-on");
        document.querySelectorAll(".waterx-chip").forEach(function (b) { b.classList.remove("is-on"); });
        if (!on) btn.classList.add("is-on");
        $("wxCond").value = on ? "" : btn.textContent;
    };

    window.waterOnPriceInput = function () {
        var tot = $("wxTotal");
        if (tot && !tot.dataset.manual) {
            var q = parseFloat(val("wxQty")), p = parseFloat(val("wxPrice"));
            tot.value = (isFinite(q) && isFinite(p)) ? String(Math.round(q * p * 100) / 100) : "";
        }
        var conc = $("wxConc");
        if (conc) {
            var c = W.concentration(val("wxMl"), val("wxRo"));
            conc.textContent = c !== null ? "التركيز: " + fmt(c) + " مل/لتر" : "";
        }
    };

    window.waterSaveEntry = async function () {
        if (!guard(function () { window.waterSaveEntry(); }, "add")) return;
        var types = typesOf(state.cat);
        var typeName = (types[Number($("wxIdx").value)] || {}).name;
        if (!typeName) return msg("النوعية غير صالحة", "error");

        var date = val("wxDate");
        if (!date) return msg("اختر التاريخ", "error");
        var e = { category: state.cat, kind: formKind, type: typeName, date: date, notes: val("wxNotes") || null };
        var n = function (id) { var v = parseFloat(val(id)); return isFinite(v) ? v : null; };

        if (formKind === "purchase") {
            e.qty = n("wxQty");
            if (!(e.qty > 0)) return msg("أدخل العدد", "error");
            e.sizeL = n("wxSize"); e.unitPrice = n("wxPrice"); e.totalPrice = n("wxTotal");
            if (e.totalPrice === null && e.unitPrice !== null) e.totalPrice = Math.round(e.qty * e.unitPrice * 100) / 100;
            e.transport = n("wxTransport"); e.supplier = val("wxSupplier") || null;
        } else if (state.cat === "additives") {
            e.ml = n("wxMl");
            if (!(e.ml > 0)) return msg("أدخل الكمية بالمل", "error");
            e.roLiters = n("wxRo");
        } else {
            e.qty = n("wxQty");
            if (!(e.qty > 0)) return msg("أدخل الكمية", "error");
            if (state.cat === "filters") { e.section = val("wxSection") || null; e.condition = val("wxCond") || null; }
        }
        Object.keys(e).forEach(function (k) { if (e[k] === null) delete e[k]; });

        var api = await fsApi(); if (!api) return;
        try {
            e.createdBy = userName(); e.createdAt = api.fs.serverTimestamp();
            var ref = await api.fs.addDoc(api.fs.collection(api.db, ENTRIES), e);
            state.entries.push(Object.assign({ id: ref.id }, e, { createdAt: null }));
            try { if (window.ActivityLog) window.ActivityLog.log("water", "add", (formKind === "purchase" ? "شراء " : cat().usageLabel + " ") + e.type + " — " + (e.qty !== undefined ? e.qty : (e.ml + " مل")) + " بتاريخ " + fd(e.date)); } catch (x) {}
            closeModal(); renderWater(); msg("تم الحفظ");
        } catch (err) { console.error(err); msg("تعذر الحفظ (تحقق من تسجيل الدخول وقواعد Firestore)", "error"); }
    };

    window.waterDeleteEntry = async function (id) {
        if (!guard(function () { window.waterDeleteEntry(id); }, "delete")) return;
        if (!confirm("حذف هذه الحركة نهائياً؟")) return;
        var api = await fsApi(); if (!api) return;
        var _old = state.entries.filter(function (e) { return e.id === id; })[0];
        try {
            await api.fs.deleteDoc(api.fs.doc(api.db, ENTRIES, id));
            try { if (window.ActivityLog && _old) window.ActivityLog.log("water", "delete", "حذف حركة " + (_old.kind === "purchase" ? "شراء" : "صرف") + " " + _old.type + " — " + (_old.qty !== undefined ? _old.qty : "") + " بتاريخ " + fd(_old.date)); } catch (x) {}
            state.entries = state.entries.filter(function (e) { return e.id !== id; });
            renderWater(); msg("تم الحذف");
        } catch (err) { console.error(err); msg("تعذر الحذف", "error"); }
    };

    // ---------- النوعيات والكمية المطلوبة ----------
    window.waterSetRequired = async function (idx, value) {
        if (!guard(function () { window.waterSetRequired(idx, value); }, "edit")) { renderWater(); return; }
        var types = typesOf(state.cat);
        if (!types[idx]) return;
        var v = parseFloat(value);
        types[idx].required = isFinite(v) && v > 0 ? v : 0;
        if (await saveOptions(state.cat, types)) {
            try { if (window.ActivityLog) window.ActivityLog.log("water", "edit", "الكمية المطلوبة لـ " + types[idx].name + " = " + types[idx].required); } catch (x) {}
            msg("تم حفظ الكمية المطلوبة");
        }
        renderWater();
    };

    function typeRowHtml(t, locked) {
        return '<div class="waterx-type-row"><input type="text" class="wt-name" value="' + esc(t.name) + '"' + (locked ? " readonly" : ' placeholder="اسم النوعية"') + ">" +
            '<select class="wt-unit"' + (locked ? " disabled" : "") + '><option value="عدد"' + (t.unit === "عدد" ? " selected" : "") + '>عدد</option><option value="لتر"' + (t.unit === "لتر" ? " selected" : "") + ">لتر</option></select>" +
            '<input type="number" class="wt-req" min="0" step="any" value="' + (t.required || "") + '" placeholder="المطلوب">' +
            (locked ? "<span></span>" : '<button type="button" title="حذف" onclick="this.parentNode.remove()">🗑</button>') + "</div>";
    }

    window.waterOpenTypes = function (addNew) {
        if (!guard(function () { window.waterOpenTypes(addNew); }, "edit")) return;
        var types = typesOf(state.cat);
        var html = '<p class="waterx-hint">النوعيات المتاحة لهذه الفئة، مع الكمية المطلوبة فعلياً لكل نوعية. اسم النوعية المسجَّلة لا يُعدَّل حتى لا تنفصل عن حركاتها.</p>' +
            '<div class="waterx-type-row waterx-hint"><span>النوعية</span><span>الوحدة</span><span>المطلوب</span><span></span></div>' +
            '<div id="wtList">' + types.map(function (t) { return typeRowHtml(t, true); }).join("") + "</div>" +
            '<button type="button" class="water-btn is-secondary" onclick="waterAddTypeRow()">＋ نوعية جديدة</button>';
        openModal("النوعيات المتاحة — " + cat().name, html,
            '<button type="button" onclick="waterSaveTypes()">حفظ</button><button type="button" class="is-secondary" onclick="waterCloseModal()">إلغاء</button>');
        if (addNew) { window.waterAddTypeRow(); var ins = document.querySelectorAll("#wtList .wt-name"); if (ins.length) ins[ins.length - 1].focus(); }
    };
    window.waterAddTypeRow = function () { $("wtList").insertAdjacentHTML("beforeend", typeRowHtml({ name: "", unit: "عدد", required: 0 }, false)); };

    window.waterSaveTypes = async function () {
        if (!guard(function () { window.waterSaveTypes(); }, "edit")) return;
        var list = [], seen = {}, bad = false;
        document.querySelectorAll("#wtList .waterx-type-row").forEach(function (row) {
            var name = row.querySelector(".wt-name").value.trim();
            if (!name) return;
            if (seen[name]) { bad = true; return; }
            seen[name] = 1;
            var r = parseFloat(row.querySelector(".wt-req").value);
            list.push({ name: name, unit: row.querySelector(".wt-unit").value, required: isFinite(r) && r > 0 ? r : 0 });
        });
        if (bad) return msg("يوجد اسم نوعية مكرر", "error");
        // لا نسمح بحذف نوعية لها حركات
        var removed = typesOf(state.cat).filter(function (t) { return !seen[t.name] && entriesOf(state.cat).some(function (e) { return e.type === t.name; }); });
        if (removed.length) return msg("لا يمكن حذف نوعية لها حركات: " + removed[0].name, "error");
        if (await saveOptions(state.cat, list)) {
            try { if (window.ActivityLog) window.ActivityLog.log("water", "edit", "تعديل نوعيات " + cat().name); } catch (x) {}
            closeModal(); renderWater(); msg("تم حفظ النوعيات");
        }
    };

    // ---------- استيراد بيانات الإكسل ----------
    window.waterImportSeed = async function () {
        if (!guard(function () { window.waterImportSeed(); }, "add")) return;
        if (!window.WATER_SEED || !confirm("استيراد " + window.WATER_SEED.length + " حركة من ملف الإكسل؟ (آمن للتكرار: لا تتكرر الحركات)")) return;
        var api = await fsApi(); if (!api) return;
        try {
            var batch = api.fs.writeBatch(api.db);
            window.WATER_SEED.forEach(function (e) {
                var data = Object.assign({}, e); delete data.id;
                data.createdBy = "استيراد الإكسل"; data.createdAt = api.fs.serverTimestamp();
                batch.set(api.fs.doc(api.db, ENTRIES, e.id), data);
            });
            W.CATEGORIES.forEach(function (k) {
                if (!state.options[k.id]) batch.set(api.fs.doc(api.db, OPTIONS, k.id), { types: W.DEFAULT_OPTIONS[k.id], updatedAt: api.fs.serverTimestamp() });
            });
            await batch.commit();
            state.loaded = false; await loadAll(); renderWater();
            msg("تم استيراد البيانات");
        } catch (err) { console.error(err); msg("تعذر الاستيراد (تحقق من تسجيل الدخول وقواعد Firestore)", "error"); }
    };
})();
