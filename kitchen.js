/* kitchen.js — مخزن المطبخ: إدخال يومي (وارد / مصروف / راجع) بنفس منطق ملف الإكسل store.
 *   الرصيد = رصيد أول المدة + الوارد + الراجع − المصروف
 * التخزين (وثيقة لكل شهر حتى تبقى القراءات قليلة):
 *   kitchen_meta/items       { m: { k1: { n: الاسم, u: الوحدة, o: رصيد أول المدة, c: الصنف (رمز من CATS), f: 1 إذا عُدّل بالموقع } } }
 *   kitchen_months/2026-10   { month, d: { d29: { s: 1 إذا دخل بالموقع, by, in: {سطر}, out: {سطر}, ret: {سطر} } } }
 *   السطر: { i: المادة, q: الكمية, n: الجهة/الملاحظة, e: تاريخ الانتهاء (للوارد) }
 *   معرّف السطر: m<المادة> السطر الأساسي، a<المادة> مصروف تلقائي من وارد نفس اليوم، s… جهة إضافية، x… من الإكسل. */
(function (root) {
    "use strict";
    var TYPES = ["in", "out", "ret"], AR = { in: "الوارد", out: "المصروف", ret: "الراجع" };

    // ---------- دوال نقية (تُختبر في Node) ----------
    function norm(t) {
        return String(t == null ? "" : t).trim().toLowerCase().replace(/\s+/g, " ").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/[\u064B-\u0652\u0640]/g, "");
    }
    function r3(n) { return Math.round(n * 1000) / 1000; }
    function pad(n) { return String(n).padStart(2, "0"); }
    function clean(t) { return String(t == null ? "" : t).replace(/\s+/g, " ").trim(); }
    // رقم ≥ 0 من نص (أرقام عربية وفاصلة آلاف)؛ فارغ = 0؛ خطأ = null
    function parseQty(raw) {
        var t = String(raw == null ? "" : raw).trim();
        if (!t) return 0;
        t = t.replace(/[٠-٩]/g, function (c) { return c.charCodeAt(0) - 0x0660; }).replace(/[۰-۹]/g, function (c) { return c.charCodeAt(0) - 0x06F0; }).replace(/٫/g, ".").replace(/[٬،]/g, ",");
        if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
        if (!/^\d*\.?\d+$/.test(t)) return null;
        var n = r3(parseFloat(t)); return isFinite(n) ? n : null;
    }
    // كل الأيام مرتبة من الأقدم: [{ date, s, in, out, ret }]
    function daysOf(months) {
        var out = [];
        Object.keys(months).sort().forEach(function (m) {
            var d = months[m].d || {};
            Object.keys(d).sort().forEach(function (k) {
                var x = d[k], row = { date: m + "-" + k.slice(1), s: x.s, by: x.by, in: x.in || {}, out: x.out || {}, ret: x.ret || {} };
                if (TYPES.some(function (t) { return Object.keys(row[t]).length; })) out.push(row);
            });
        });
        return out;
    }
    function totals(items, days) {
        var T = {};
        Object.keys(items).forEach(function (k) { T[k] = { in: 0, out: 0, ret: 0, open: items[k].o || 0 }; });
        days.forEach(function (d) { TYPES.forEach(function (t) { Object.keys(d[t]).forEach(function (l) { var x = d[t][l]; if (T[x.i]) T[x.i][t] += x.q; }); }); });
        Object.keys(T).forEach(function (k) { var x = T[k]; TYPES.forEach(function (t) { x[t] = r3(x[t]); }); x.bal = r3(x.open + x.in + x.ret - x.out); });
        return T;
    }
    // المواد المعتادة لنوع الحركة قبل اليوم: { المادة: { c: كم يوم, last: آخر كمية, at } } من آخر 30 يوم مسجل
    function habits(days, type, date) {
        var H = {};
        days.filter(function (d) { return d.date < date && Object.keys(d[type]).length; }).slice(-30).forEach(function (d) {
            var sum = {};
            Object.keys(d[type]).forEach(function (l) { var x = d[type][l]; sum[x.i] = r3((sum[x.i] || 0) + x.q); });
            Object.keys(sum).forEach(function (i) { var h = H[i] || (H[i] = { c: 0 }); h.c++; h.last = sum[i]; h.at = d.date; });
        });
        return H;
    }
    // مواد وارِدها ينصرف كله بنفس اليوم عادةً (خضرة، صمون): 70% فأكثر من آخر 10 مرات
    function sameDay(days, date) {
        var S = {}, out = {};
        days.forEach(function (d) {
            if (d.date >= date) return;
            var a = {}, b = {};
            Object.keys(d.in).forEach(function (l) { var x = d.in[l]; a[x.i] = (a[x.i] || 0) + x.q; });
            Object.keys(d.out).forEach(function (l) { var x = d.out[l]; b[x.i] = (b[x.i] || 0) + x.q; });
            Object.keys(a).forEach(function (i) { (S[i] = S[i] || []).push(b[i] === a[i] ? 1 : 0); });
        });
        Object.keys(S).forEach(function (i) { var l = S[i].slice(-10); if (l.length >= 3 && l.reduce(function (x, y) { return x + y; }, 0) / l.length >= .7) out[i] = true; });
        return out;
    }
    // معدل الصرف اليومي الصافي لآخر 30 يوماً تقويمياً حتى آخر يوم مسجل
    function dailyUse(days) {
        var U = {}; if (!days.length) return U;
        var last = days[days.length - 1].date, p = last.split("-"), f = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] - 29)).toISOString().slice(0, 10);
        days.forEach(function (d) { if (d.date < f) return; ["out", "ret"].forEach(function (t) { Object.keys(d[t]).forEach(function (l) { var x = d[t][l]; U[x.i] = (U[x.i] || 0) + (t === "out" ? x.q : -x.q); }); }); });
        Object.keys(U).forEach(function (k) { U[k] = U[k] / 30; });
        return U;
    }
    // صلاحيات قريبة: نفترض صرف الأقدم أولاً، فالباقي من أحدث الوجبات
    function expiring(days, T, until) {
        var left = {}, out = [];
        Object.keys(T).forEach(function (k) { left[k] = T[k].bal; });
        for (var n = days.length - 1; n >= 0; n--) Object.keys(days[n].in).forEach(function (l) {
            var x = days[n].in[l]; if (!(left[x.i] > 0)) return;
            var q = Math.min(left[x.i], x.q); left[x.i] = r3(left[x.i] - q);
            if (x.e && x.e <= until) out.push({ i: x.i, q: q, e: x.e, date: days[n].date });
        });
        return out.sort(function (a, b) { return a.e < b.e ? -1 : 1; });
    }
    // sheets: { info, in, out, ret } صفوف خام بلا العنوان؛ التاريخ رقم تسلسلي Excel. items: المواد الحالية
    function fromExcel(sheets, items) {
        var list = {}, byName = {}, max = 0, issues = [], months = {}, merged = [], added = [], count = { in: 0, out: 0, ret: 0 }, days = {}, inFile = {};
        Object.keys(items || {}).forEach(function (k) { list[k] = Object.assign({}, items[k]); byName[norm(items[k].n)] = k; max = Math.max(max, +k.slice(1) || 0); });
        function iso(v) {
            if (typeof v === "number" && v > 30000 && v < 80000) return new Date(Math.round((Math.floor(v) - 25569) * 864e5)).toISOString().slice(0, 10);
            return "";
        }
        function item(name, unit) {
            var k = byName[norm(name)];
            if (!k) { k = "k" + (++max); byName[norm(name)] = k; list[k] = { n: clean(name), u: clean(unit) || "عدد", o: 0 }; }
            return k;
        }
        sheets.info.forEach(function (r) {
            if (!clean(r[0])) return;
            var k = item(r[0], r[1]), o = typeof r[2] === "number" ? r[2] : 0;
            if (inFile[k]) { merged.push(clean(r[0])); if (!list[k].f) list[k].o = r3(list[k].o + o); return; }
            inFile[k] = 1; if (!list[k].f) { list[k].o = o; list[k].u = clean(r[1]) || list[k].u; }
        });
        TYPES.forEach(function (t) {
            var prev = "";
            sheets[t].forEach(function (r, n) {
                if (!clean(r[1])) return;
                var date = iso(r[0]), no = n + 2;
                if (!date) { date = prev; if (!date) { issues.push({ t: t, row: no, date: "", name: clean(r[1]), why: "بلا تاريخ، ما انضافت" }); return; } issues.push({ t: t, row: no, date: date, name: clean(r[1]), why: "بلا تاريخ، انضافت على يوم السطر اللي قبلها" }); }
                prev = date;
                if (typeof r[3] !== "number" || !(r[3] > 0)) { issues.push({ t: t, row: no, date: date, name: clean(r[1]), why: "بلا كمية، ما انضافت" }); return; }
                if (!byName[norm(r[1])]) added.push(clean(r[1]));
                var k = item(r[1], r[2]), m = date.slice(0, 7), d = "d" + date.slice(8), line = { i: k, q: r3(r[3]), n: clean(r[4]) };
                if (t === "in") line.e = iso(r[5]);
                var M = months[m] || (months[m] = {}), D = M[d] || (M[d] = {});
                (D[t] = D[t] || {})["x" + no] = line; count[t]++; days[date] = 1;
            });
        });
        return { items: list, months: months, issues: issues, merged: merged, added: added, count: count, days: Object.keys(days).sort() };
    }
    // دمج الملف مع الموجود: اليوم المدخل أو المعدل بالموقع (s) يبقى كما هو
    function mergeMonths(cur, file) {
        var out = {}, kept = [];
        Object.keys(file).forEach(function (m) {
            var d = Object.assign({}, (cur[m] || {}).d);
            Object.keys(file[m]).forEach(function (k) { if (d[k] && d[k].s) kept.push(m + "-" + k.slice(1)); else d[k] = file[m][k]; });
            out[m] = { month: m, d: d };
        });
        return { months: out, kept: kept };
    }
    // المواد فقط: رصيد أول المدة = آخر رصيد بالملف؛ الناقص بالحساب يبدأ من صفر
    function balancesOnly(file) {
        var T = totals(file.items, daysOf(mergeMonths({}, file.months).months)), out = {}, neg = [];
        Object.keys(file.items).forEach(function (k) { var x = file.items[k], b = T[k].bal; if (x.f) { out[k] = x; return; } if (b < 0) neg.push(x.n + " " + b); out[k] = { n: x.n, u: x.u, o: Math.max(0, b) }; if (x.c) out[k].c = x.c; });
        return { items: out, neg: neg };
    }
    // جدول المواد لفترة: وارد ومصروف وراجع كل مادة، ورصيدها بنهاية الفترة
    function rangeTable(items, days, from, to) {
        var A = totals(items, days.filter(function (d) { return d.date <= to; })), B = totals(items, days.filter(function (d) { return d.date >= from && d.date <= to; }));
        return Object.keys(items).filter(function (i) { return B[i].in || B[i].out || B[i].ret; }).map(function (i) { return { i: i, in: B[i].in, out: B[i].out, ret: B[i].ret, bal: A[i].bal }; }).sort(function (a, b) { return (b.out > 0) - (a.out > 0) || items[a.i].n.localeCompare(items[b.i].n, "ar"); });
    }
    // الصرف الصافي (المصروف − الراجع) لكل وحدة قياس وحدها، حتى ما ينقارن الكيلو بالعدد
    function spend(items, days, from) {
        var U = {}, dest = {}, l = days.filter(function (d) { return d.date >= from; }), T = totals(items, l);
        Object.keys(items).forEach(function (i) { var q = r3(T[i].out - T[i].ret); if (q > 0) (U[items[i].u] = U[items[i].u] || []).push({ n: items[i].n, q: q }); });
        l.forEach(function (d) { Object.keys(d.out).forEach(function (k) { var n = d.out[k].n; if (n) dest[n] = (dest[n] || 0) + 1; }); });
        return {
            days: l.length, count: Object.keys(U).reduce(function (n, u) { return n + U[u].length; }, 0),
            units: Object.keys(U).map(function (u) { return { u: u, list: U[u].sort(function (a, b) { return b.q - a.q; }) }; }).sort(function (a, b) { return b.list.length - a.list.length; }),
            dests: Object.keys(dest).map(function (n) { return { n: n, q: dest[n] }; }).sort(function (a, b) { return b.q - a.q; })
        };
    }
    var Calc = { rangeTable: rangeTable, spend: spend, balancesOnly: balancesOnly, norm: norm, parseQty: parseQty, daysOf: daysOf, totals: totals, habits: habits, sameDay: sameDay, dailyUse: dailyUse, expiring: expiring, fromExcel: fromExcel, mergeMonths: mergeMonths };
    if (typeof module === "object" && module.exports) { module.exports = Calc; return; }
    root.KitchenCalc = Calc;

    // ---------- الواجهة ----------
    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js", META = "kitchen_meta", COL = "kitchen_months", SEC = "kitchen";
    var MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];
    var DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
    var ICON = { prev: "m9 5 7 7-7 7", next: "m15 5-7 7 7 7", x: "M6 6l12 12M18 6 6 18", plus: "M12 5v14M5 12h14", menu: "M4 7h16M4 12h16M4 17h16", print: "M7 9V4h10v5M7 18H4v-8h16v8h-3M7 14h10v6H7z", file: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6", chart: "M4 20h16M7 16v-5M12 16V6M17 16v-8", send: "M21 3 10 14M21 3l-7 18-4-7-7-4z", box: "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8", log: "M5 4h14v16H5zM9 9h6M9 13h6M9 17h3", up: "M12 19V5M6 11l6-6 6 6" };
    var items = {}, months = {}, days = [], T = {}, HA = {}, same = {}, use = {}, pending = null, saving = false;
    // أوراق ملف الإكسل بنفس الأسماء والترتيب
    var SHEETS = [["main", "المخزن"], ["ret", "الراجع"], ["out", "المصروف"], ["in", "المشتريات"], ["info", "معلومات"]];
    var CATS = [["veg", "خضروات وفواكه"], ["meat", "لحوم ودجاج"], ["frozen", "مجمدات جاهزة"], ["dairy", "ألبان وبيض"], ["dry", "تمن وبقوليات وزيت"], ["spice", "بهارات"], ["sauce", "صلصات ومخللات"], ["drink", "شاي وسكر ومشروبات"], ["sweet", "حلويات ومربى"], ["pack", "سفري وتغليف"], ["clean", "تنظيف"], ["", "بلا صنف"]];
    var CATN = {}; CATS.forEach(function (c) { CATN[c[0]] = c[1]; });
    var st = { cat: null, view: "main", q: "", bf: "all", month: "", max: 100, span: "m", add: {}, fresh: "", loaded: false, failed: false };

    function $(id) { return document.getElementById(id); }
    function esc(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
    function svg(n) { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + ICON[n] + '"/></svg>'; }
    function msg(t, k) { if (typeof showMessage === "function") showMessage(t, k || "success"); }
    function fmt(n) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: 3 }); }
    function iso(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
    function today() { return iso(new Date()); }
    function shift(date, n) { var p = date.split("-"); return iso(new Date(+p[0], +p[1] - 1, +p[2] + n)); }
    function dmy(d) { return d.split("-").reverse().join("/"); }
    function dayName(d) { var p = d.split("-"); return DAYS[new Date(+p[0], +p[1] - 1, +p[2]).getDay()]; }
    function monthName(k) { return MONTHS[+k.slice(5) - 1] + " " + k.slice(0, 4); }
    function can(a) { return typeof root.permCan === "function" ? root.permCan(SEC, a) : true; }
    function guard(fn, a) { return typeof requireLoginForWrite === "function" ? requireLoginForWrite(fn, SEC, a) : true; }
    function me() { var v = (root.permDisplayName && root.permDisplayName()) || ""; return root.permPersonName ? root.permPersonName(v) : v; }
    function log(a, t) { try { root.ActivityLog.log(SEC, a, t); } catch (e) {} }
    function why(e) { return e && e.code === "permission-denied" ? "ما عندك صلاحية، أو قواعد Firestore الجديدة بعدها ما منشورة." : "ما انحفظ. اللي كتبته باقي هنا، تأكد من الإنترنت وحاول مرة ثانية."; }
    function getFs() { return import(FS_URL); }

    function reindex() { days = daysOf(months); T = totals(items, days); use = dailyUse(days); hab(); }
    function hab() { var t1 = shift(today(), 1); TYPES.forEach(function (t) { HA[t] = habits(days, t, t1); }); same = sameDay(days, t1); }

    async function load() {
        if (!root.firebaseDb) return;
        try {
            var fs = await getFs(), db = root.firebaseDb, r = await Promise.all([fs.getDoc(fs.doc(db, META, "items")), fs.getDocs(fs.collection(db, COL))]);
            items = (r[0].exists() && r[0].data().m) || {}; months = {};
            r[1].forEach(function (d) { months[d.id] = d.data(); });
            st.failed = false;
        } catch (e) { console.error("kitchen load", e); st.failed = true; }
        st.loaded = true; reindex(); draw();
    }
    root.openKitchen = function () {
        showPage("kitchenPage");
        st.view = "main"; st.q = st.month = st.fresh = ""; st.bf = "all"; st.cat = null; st.max = 100; st.add = { d: today() };
        draw(); load();
    };

    // ---------- الحفظ: كل سطر ينحفظ وحده بمجرد الإضافة ----------
    // ops: [{ d: التاريخ, t: النوع, id, v: السطر أو null للمسح }]
    async function write(ops) {
        if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error("offline");
        var fs = await getFs(), M = {}, by = me();
        ops.forEach(function (o) {
            var m = o.d.slice(0, 7), k = "d" + o.d.slice(8), D = M[m] || (M[m] = {}), X = D[k] || (D[k] = { s: 1, by: by });
            (X[o.t] = X[o.t] || {})[o.id] = o.v || fs.deleteField();
        });
        var b = fs.writeBatch(root.firebaseDb);
        Object.keys(M).forEach(function (m) { b.set(fs.doc(root.firebaseDb, COL, m), { month: m, d: M[m], updatedAt: fs.serverTimestamp() }, { merge: true }); });
        await b.commit();
        ops.forEach(function (o) {
            var m = o.d.slice(0, 7), k = "d" + o.d.slice(8), A = months[m] || (months[m] = { month: m, d: {} }); A.d = A.d || {};
            var X = A.d[k] || (A.d[k] = {}), L = X[o.t] || (X[o.t] = {}); X.s = 1; X.by = by;
            if (o.v) L[o.id] = o.v; else delete L[o.id];
        });
        reindex();
    }
    function overdraw(i, less) { var b = r3(T[i].bal - less); return less > 0 && b < 0 && !root.confirm("المصروف أكثر من الموجود:\n" + items[i].n + ": المتبقي يصير " + fmt(b) + "\nتريد تحفظه هيج؟"); }

    // ---------- الرسم ----------
    function draw() {
        var c = $("kitchenContent"); if (!c) return;
        var it = function (n, label, fn) { return '<button type="button" onclick="' + fn + '">' + svg(n) + label + "</button>"; }, imp = can("add") && can("edit"), q = function (n, label, fn) { return '<button type="button" class="kt-btn is-quiet" onclick="' + fn + '">' + (n ? svg(n) : "") + label + "</button>"; };
        c.className = "v-" + st.view;
        c.innerHTML = '<header class="kt-head"><h2>مخزن المطبخ</h2><div class="kt-acts">' + (imp && st.view === "main" ? q("up", "إضافة من Excel", "ktFilePick()") : "") + q("chart", "الإحصائيات", "ktView('stat')") + q("print", "طباعة", "ktPrint()") + q("", "PDF", "ktSend()") + q("", "Excel", "ktExcel()") + "</div>" +
            '<details class="kt-menu"><summary aria-label="القائمة">' + svg("menu") + '</summary><div onclick="this.parentNode.open=false">' + it("send", "إرسال PDF بالواتساب", "ktSend()") + it("chart", "الإحصائيات", "ktView('stat')") + it("print", "طباعة", "ktPrint()") + it("file", "تنزيل Excel", "ktExcel()") + (imp ? it("up", "إضافة من Excel", "ktFilePick()") : "") + "</div></details>" + (imp ? '<input type="file" id="ktFile" accept=".xlsx,.xls" hidden onchange="ktImport(this)">' : "") + "</header>" +
            '<div class="kt-tabs" role="tablist">' + SHEETS.map(function (t) { return '<button type="button" role="tab" aria-selected="' + (st.view === t[0]) + '" onclick="ktView(\'' + t[0] + "')\">" + t[1] + "</button>"; }).join("") + '</div><div id="ktBody"></div>';
        var b = $("ktBody");
        if (!st.loaded) { b.innerHTML = '<p class="kt-empty">جارٍ التحميل…</p>'; return; }
        if (st.failed) { b.innerHTML = '<p class="kt-empty">تعذر تحميل المطبخ. تأكد من الإنترنت، ثم افتح القسم مرة ثانية.</p>'; return; }
        if (!Object.keys(items).length) { b.innerHTML = '<div class="kt-empty"><p>بعد ماكو مواد. أضف أول مادة، أو اختر ملف الإكسل حتى تنضاف كل المواد والحركات القديمة.</p>' + (can("add") ? '<button type="button" class="kt-btn" onclick="ktItem()">مادة جديدة</button> ' : "") + (imp ? '<button type="button" class="kt-btn is-quiet" onclick="ktFilePick()">إضافة من Excel</button>' : "") + "</div>"; return; }
        if (st.view === "stat") statView(b); else sheetView(b);
    }
    root.ktFilePick = function () { $("ktFile").click(); };
    root.ktView = function (v) { st.view = v; st.q = st.month = st.fresh = ""; st.bf = "all"; st.cat = null; st.max = 100; st.add = { d: st.add.d || today() }; draw(); root.scrollTo(0, 0); };
    document.addEventListener("click", function (e) { var m = document.querySelector(".kt-menu[open]"); if (m && !m.contains(e.target)) m.open = false; if ($("ktSug") && !e.target.closest("#ktSug, #ktA")) $("ktSug").hidden = true; });

    // ---------- الأوراق ----------
    function isMove() { return TYPES.indexOf(st.view) !== -1; }
    var COLS = {
        main: ["اسم المادة", "الوحدة", "رصيد أول المدة", "الوارد", "الصادر", "الراجع", "المتبقي"], ret: ["التاريخ", "اسم المادة", "الوحدة", "الكمية"], out: ["التاريخ", "اسم المادة", "الوحدة", "الكمية", "رقم القائمة أو الجهة"],
        in: ["التاريخ", "اسم المادة", "الوحدة", "الكمية", "ملاحظات", "تاريخ الانتهاء"], info: ["الاسم", "الصنف", "الوحدة", "رصيد أول المدة"]
    };
    // الموبايل يخفي أعمدة، فالخانة العريضة تمتد على الظاهر فقط
    function span() { var b = $("ktBody"), n = COLS[st.view].length; return b && b.clientWidth <= 720 ? { main: 5, info: 4 }[st.view] || 3 : n; }
    root.addEventListener("resize", function () { if (COLS[st.view]) document.querySelectorAll("#ktBody .kt-sheet td[colspan]").forEach(function (d) { d.colSpan = span(); }); });
    function sheetView(b) {
        var v = st.view, F = v === "main" ? stockRows().count : null;
        var pick = F ? '<select id="ktPick" aria-label="عرض">' + [["all", "كل المواد"], ["", "الموجود"], ["low", "قرب يخلص"], ["neg", "ناقص بالحساب"], ["exp", "قرب تنتهي صلاحيته"]].map(function (x) { return '<option value="' + x[0] + '"' + (st.bf === x[0] ? " selected" : "") + ">" + x[1] + " (" + F[x[0]] + ")</option>"; }).join("") + "</select>" :
            isMove() ? '<select id="ktPick" aria-label="الشهر"><option value="">كل الأشهر</option>' + Object.keys(months).concat(today().slice(0, 7)).filter(function (x, i, a) { return a.indexOf(x) === i; }).sort().reverse().map(function (m) { return '<option value="' + m + '"' + (st.month === m ? " selected" : "") + ">" + monthName(m) + "</option>"; }).join("") + "</select>" : "";
        b.innerHTML = (v === "main" || v === "info" ? '<div class="kt-cats" id="ktCats" role="group" aria-label="الأصناف"></div>' : "") + '<div class="kt-bar"><input type="search" id="ktSearch" autocomplete="off" aria-label="بحث عن مادة" placeholder="بحث عن مادة">' + pick + '</div><div class="kt-panel"><table class="kt-sheet s-' + v + '"><thead><tr>' + COLS[v].map(function (h, n) { return '<th class="c' + n + '">' + h + "</th>"; }).join("") + "</tr></thead>" +
            (v !== "main" && can("add") ? '<tbody><tr class="kt-newrow"><td colspan="' + span() + '">' + addForm(v) + "</td></tr></tbody>" : "") + '<tbody id="ktRows"></tbody></table></div><div id="ktMore"></div><div id="ktSug" hidden></div>' +
            (v === "main" ? '<p class="kt-tip">المتبقي ينحسب وحده: أول المدة + الوارد + الراجع − الصادر. اضغط على المادة حتى تشوف حركاتها.</p>' : (v === "info" ? can("edit") : can("edit") || can("delete")) ? '<p class="kt-tip">اضغط على أي سطر حتى تعدله' + (v === "info" ? "" : " أو تمسحه") + ".</p>" : "") + '<datalist id="ktDests">' + dests() + "</datalist>";
        var s = $("ktSearch"); s.value = st.q;
        s.addEventListener("input", function () { st.q = s.value; st.max = 100; rows(); });
        if ($("ktPick")) $("ktPick").addEventListener("change", function () { if (v === "main") st.bf = this.value; else st.month = this.value; st.max = 100; rows(); });
        if ($("ktCats")) { catsDraw(); $("ktCats").addEventListener("click", function (e) { var x = e.target.closest("button"); if (!x) return; st.cat = x.dataset.c === "*" ? null : x.dataset.c; st.max = 100; if (v === "info" && $("ktIC") && st.cat !== null) $("ktIC").value = st.cat; catsDraw(); rows(); }); }
        if ($("ktAdd")) addBind(v);
        $("ktRows").addEventListener("click", function (e) { var t = e.target.closest("tr[data-i]"); if (t) open(t); });
        $("ktRows").addEventListener("keydown", function (e) { var t = e.target.closest("tr[data-i]"); if (t && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); open(t); } });
        function open(t) { if (v === "main") root.ktCard(t.dataset.i); else if (v === "info") { if (can("edit")) root.ktItem(t.dataset.i); else root.ktCard(t.dataset.i); } else if (can("edit") || can("delete")) editLine(t.dataset.d, v, t.dataset.l); else root.ktCard(t.dataset.i); }
        rows();
    }
    // حركات ورقة وحدة، الأحدث أولاً: المضاف بالموقع قبل أسطر الإكسل بنفس اليوم
    function lines(t) {
        var out = [], q = norm(st.q), key = function (id) { return id[0] === "s" ? "9" + id : id[0] === "x" ? "1" + id.slice(1).padStart(7, "0") : "5" + id; };
        for (var n = days.length - 1; n >= 0; n--) {
            var d = days[n]; if (st.month && d.date.slice(0, 7) !== st.month) continue;
            Object.keys(d[t]).sort(function (a, b) { return key(a) < key(b) ? 1 : -1; }).forEach(function (l) { var x = d[t][l]; if (items[x.i] && (!q || norm(items[x.i].n + " " + (x.n || "")).indexOf(q) !== -1)) out.push({ d: d.date, l: l, x: x }); });
        }
        return out;
    }
    function dcell(d) { return d.slice(8) + "/" + d.slice(5, 7) + '<span class="yr">/' + d.slice(0, 4) + "</span>"; }
    function catOf(i) { return CATN[items[i].c] && items[i].c || ""; }
    function catsDraw() {
        var n = {}; Object.keys(items).forEach(function (i) { var c = catOf(i); n[c] = (n[c] || 0) + 1; });
        $("ktCats").innerHTML = '<button type="button" data-c="*" aria-pressed="' + (st.cat === null) + '">الكل</button>' + CATS.filter(function (c) { return n[c[0]]; }).map(function (c) { return '<button type="button" data-c="' + c[0] + '" aria-pressed="' + (st.cat === c[0]) + '">' + c[1] + "</button>"; }).join("");
    }
    function catOptions(v) { return CATS.map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === (v || "") ? " selected" : "") + ">" + (c[0] ? c[1] : "اختر الصنف") + "</option>"; }).join(""); }
    // المواد مجموعة حسب الصنف، والأكثر صرفاً أولاً: [{ c, list }]
    function byCat(list) {
        return CATS.map(function (c) { return { c: c[0], list: list.filter(function (x) { return catOf(x.i) === c[0]; }).sort(function (a, b) { return b.t.out - a.t.out || +a.i.slice(1) - +b.i.slice(1); }) }; }).filter(function (g) { return g.list.length; });
    }
    function countText(n) { return n + (n > 2 && n < 11 ? " مواد" : " مادة"); }
    function infoIds() { var q = norm(st.q); return Object.keys(items).filter(function (i) { return (!q || norm(items[i].n).indexOf(q) !== -1) && (st.cat === null || catOf(i) === st.cat); }).sort(function (a, b) { return +a.slice(1) - +b.slice(1); }); }
    function rows() {
        var v = st.view, all, h, n0 = function (x) { return "<td" + (x ? "" : ' class="is-zero"') + ">" + fmt(x) + "</td>"; }, tr = function (i, more, cls) { return '<tr tabindex="0" role="button" data-i="' + i + '"' + (more || "") + (cls ? ' class="' + cls + '"' : "") + ">"; };
        if (v === "main") {
            var row = function (x, k) { var t = x.t; return tr(x.i, "", k % 2 ? "is-alt" : "") + "<td><b>" + esc(x.n) + "</b>" + (st.bf === "exp" && x.e ? "<small>" + fmt(x.e.q) + (x.e.e < today() ? " انتهى " : " ينتهي ") + dmy(x.e.e) + "</small>" : "") + '</td><td class="c1">' + esc(x.u) + "</td>" + n0(t.open).replace("<td", '<td data-c="2"') + n0(t.in) + n0(t.out) + n0(t.ret) + '<td class="is-left' + (t.bal < 0 ? " is-bad" : t.bal ? "" : " is-zero") + '"><b dir="ltr">' + fmt(t.bal) + "</b></td></tr>"; };
            all = []; h = st.bf === "exp" ? stockRows().list.map(row) : byCat(stockRows().list).map(function (g) { return '<tr class="kt-group"><td colspan="' + span() + '"><b>' + CATN[g.c] + "</b> <span>" + countText(g.list.length) + "</span></td></tr>" + g.list.map(row).join(""); });
        } else if (v === "info") {
            all = infoIds(); h = all.slice(0, st.max).map(function (i) { return tr(i, "", i === st.fresh ? "is-fresh" : "") + "<td><b>" + esc(items[i].n) + "</b></td><td" + (catOf(i) ? "" : ' class="is-zero"') + ">" + CATN[catOf(i)] + "</td><td>" + esc(items[i].u) + "</td>" + n0(items[i].o || 0) + "</tr>"; });
        } else {
            all = lines(v); h = all.slice(0, st.max).map(function (r) {
                var x = r.x, it = items[x.i];
                return tr(x.i, ' data-d="' + r.d + '" data-l="' + esc(r.l) + '"', r.l === st.fresh ? "is-fresh" : "") + '<td class="c0">' + dcell(r.d) + "</td><td><b>" + esc(it.n) + "</b>" + (x.n || x.e ? '<small class="' + (v === "ret" ? "" : "ph") + '">' + esc([x.n, x.e ? "ينتهي " + dmy(x.e) : ""].filter(Boolean).join("، ")) + "</small>" : "") + '</td><td class="c2">' + esc(it.u) + '</td><td class="c3"><b>' + fmt(x.q) + "</b> <i>" + esc(it.u) + "</i></td>" + (v === "ret" ? "" : '<td class="c4">' + esc(x.n) + "</td>") + (v === "in" ? '<td class="c5">' + (x.e ? dmy(x.e) : "") + "</td>" : "") + "</tr>";
            });
        }
        $("ktRows").innerHTML = h.join("") || '<tr><td class="kt-empty" colspan="' + span() + '">' + (st.q ? "ماكو مادة بهذا الاسم." : "ماكو شي هنا بعد.") + "</td></tr>";
        $("ktMore").innerHTML = all.length > st.max ? '<button type="button" class="kt-new" onclick="ktMore()">عرض المزيد (باقي ' + fmt(all.length - st.max) + ")</button>" : "";
    }
    root.ktMore = function () { st.max += 200; rows(); };

    // سطر الإضافة: نفس أعمدة الورقة
    function addForm(v) {
        if (v === "info") return '<form id="ktAdd" class="f-info" novalidate><input id="ktIN" maxlength="80" autocomplete="off" aria-label="اسم المادة" placeholder="مادة جديدة"><select id="ktIC" aria-label="الصنف">' + catOptions(st.cat) + '</select><select id="ktIU" aria-label="الوحدة">' + units().map(function (u) { return "<option>" + esc(u) + "</option>"; }).join("") + '</select><div class="f-end"><input id="ktIO" inputmode="decimal" autocomplete="off" aria-label="رصيد أول المدة" placeholder="0"><button class="kt-btn">إضافة</button></div></form>';
        return '<form id="ktAdd" class="f-' + v + '" novalidate><label class="f-date"><span id="ktDT"></span><input type="date" id="ktD" max="' + today() + '" aria-label="التاريخ" onclick="try{this.showPicker()}catch(e){}"></label><input id="ktA" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="ktSug" aria-label="اسم المادة" placeholder="اكتب المادة"><span class="f-unit" id="ktAU">تلقائي</span><input id="ktQ" inputmode="decimal" autocomplete="off" aria-label="الكمية" placeholder="0">' +
            '<div class="f-end">' + (v === "ret" ? "" : '<input id="ktNote" ' + (v === "out" ? 'list="ktDests" ' : "") + 'maxlength="80" autocomplete="off" aria-label="' + COLS[v][4] + '" placeholder="' + (v === "out" ? "رقم القائمة أو الجهة" : "ملاحظات") + '">') + (v === "in" ? '<label class="f-exp"><span>الانتهاء</span><input type="date" id="ktE" aria-label="تاريخ الانتهاء"></label>' : "") + '<button class="kt-btn" id="ktSubmit">إضافة</button></div>' +
            (v === "in" ? '<label class="f-auto" id="ktAutoL" hidden><input type="checkbox" id="ktAuto">ينصرف كله بنفس اليوم (ينضاف للمصروف هم)</label>' : "") + '<p class="f-hint" id="ktHint" role="status"></p></form>';
    }
    function units() { return ["عدد", "كيلو", "كارتون", "كيس", "باكيت", "طبقة", "علبة", "رولة", "لتر"].concat(Object.keys(items).map(function (k) { return items[k].u; })).filter(function (u, n, a) { return a.indexOf(u) === n; }); }
    function addBind(v) {
        var f = $("ktAdd");
        if (v === "info") {
            f.addEventListener("submit", async function (e) {
                e.preventDefault(); if (saving) return; saving = true;
                var k = await saveItem("", $("ktIC").value, $("ktIN").value, $("ktIU").value, $("ktIO").value, function (t) { msg(t, "error"); }); saving = false;
                if (k) { st.fresh = k; st.q = $("ktSearch").value = $("ktIN").value = $("ktIO").value = ""; st.max = 9999; catsDraw(); rows(); $("ktIN").focus(); var z = document.querySelector("#ktRows .is-fresh"); if (z) z.scrollIntoView({ block: "center" }); }
            }); return;
        }
        var A = st.add, a = $("ktA"), q = $("ktQ"), sug = $("ktSug"), at = 0, found = [];
        var date = function () { $("ktD").value = A.d; $("ktDT").innerHTML = dcell(A.d); };
        var hint = function () {
            var n = parseQty(q.value), p = $("ktHint"); q.classList.toggle("is-bad", n === null);
            if (!A.i) { p.textContent = ""; return; }
            var b = T[A.i].bal, z = r3(b + (v === "out" ? -(n || 0) : v === "in" && $("ktAuto").checked ? 0 : n || 0));
            p.innerHTML = 'المتبقي <bdi dir="ltr">' + fmt(b) + "</bdi> " + esc(items[A.i].u) + (n ? '، بعدها <b dir="ltr" class="' + (z < 0 ? "is-low" : "") + '">' + fmt(z) + "</b>" : "");
        };
        var choose = function (i) {
            A.i = i; a.value = items[i].n; sug.hidden = true; a.setAttribute("aria-expanded", "false"); $("ktAU").textContent = items[i].u; $("ktAU").classList.add("is-set");
            if (v === "in") { $("ktAutoL").hidden = !can("add"); $("ktAuto").checked = !!same[i]; }
            hint(); q.focus();
        };
        var fresh = function () { root.ktItem("", clean(a.value), choose); };
        var show = function () {
            var t = norm(a.value), rank = function (i) { return HA[v][i] ? HA[v][i].c : 0; };
            found = Object.keys(items).filter(function (i) { return norm(items[i].n).indexOf(t) !== -1; }).sort(function (x, y) { return (t ? (norm(items[x].n).indexOf(t) ? 1 : 0) - (norm(items[y].n).indexOf(t) ? 1 : 0) : 0) || rank(y) - rank(x) || (items[x].n < items[y].n ? -1 : 1); }).slice(0, 8);
            var exact = found.some(function (i) { return norm(items[i].n) === t; }); at = 0;
            sug.innerHTML = found.map(function (i, n) { return '<button type="button" tabindex="-1" data-i="' + i + '"' + (n ? "" : ' class="is-at"') + "><b>" + esc(items[i].n) + '</b><span><bdi dir="ltr">' + fmt(T[i].bal) + "</bdi> " + esc(items[i].u) + "</span></button>"; }).join("") + (t && !exact ? '<button type="button" tabindex="-1" class="is-add">' + svg("plus") + "إضافة «" + esc(clean(a.value)) + "» مادة جديدة</button>" : "");
            var r1 = a.getBoundingClientRect(), r2 = $("ktBody").getBoundingClientRect(), w = Math.max(r1.width, Math.min(300, r2.width));
            sug.style.top = r1.bottom - r2.top + 4 + "px"; sug.style.width = w + "px"; sug.style.left = Math.max(0, r1.right - r2.left - w) + "px"; sug.hidden = !sug.innerHTML; a.setAttribute("aria-expanded", String(!sug.hidden));
        };
        date();
        $("ktD").addEventListener("change", function () { A.d = this.value && this.value <= today() ? this.value : today(); date(); });
        a.addEventListener("input", function () { A.i = ""; $("ktAU").textContent = "تلقائي"; $("ktAU").classList.remove("is-set"); if (v === "in") $("ktAutoL").hidden = true; hint(); show(); });
        a.addEventListener("focus", function () { if (!A.i) show(); });
        a.addEventListener("keydown", function (e) {
            if (e.key === "Escape") { sug.hidden = true; return; }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); var l = sug.children; if (!l.length || sug.hidden) return; l[at].classList.remove("is-at"); at = (at + (e.key === "ArrowDown" ? 1 : l.length - 1)) % l.length; l[at].classList.add("is-at"); return; }
            if ((e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) && !A.i && norm(a.value)) { e.preventDefault(); if (found[at]) choose(found[at]); else fresh(); }
        });
        // ضغطة اللمس لا تسحب المؤشر من الخانة قبل الاختيار
        sug.addEventListener("mousedown", function (e) { e.preventDefault(); });
        sug.addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b) return; if (b.dataset.i) choose(b.dataset.i); else { sug.hidden = true; fresh(); } });
        q.addEventListener("input", hint); if (v === "in") $("ktAuto").addEventListener("change", hint);
        f.addEventListener("submit", async function (e) {
            e.preventDefault(); if (saving) return;
            if (!A.i) { var ex = Object.keys(items).find(function (i) { return norm(items[i].n) === norm(a.value); }); if (ex) A.i = ex; else { msg("اختر المادة من القائمة أول.", "error"); a.focus(); show(); return; } }
            var n = parseQty(q.value), i = A.i; if (!n) { msg(n === null ? "الكمية مو رقم صحيح." : "اكتب الكمية.", "error"); q.focus(); return; }
            if (!guard(function () {}, "add")) return;
            if (v === "out" && overdraw(i, n)) return;
            var id = "s" + Date.now().toString(36), x = { i: i, q: n, n: $("ktNote") ? clean($("ktNote").value) : "" }, ops = [{ d: A.d, t: v, id: id, v: x }], auto = v === "in" && $("ktAuto").checked;
            if (v === "in") { x.e = $("ktE").value || ""; if (auto) ops.push({ d: A.d, t: "out", id: id, v: { i: i, q: n, n: "" } }); }
            saving = true; $("ktSubmit").disabled = true;
            try {
                await write(ops); log("add", "المطبخ، " + AR[v] + " " + dmy(A.d) + ": " + items[i].n + " " + fmt(n) + " " + items[i].u);
                msg("انضاف: " + items[i].n + " " + fmt(n) + " " + items[i].u + (auto ? "، وانضاف للمصروف هم" : ""));
                if (st.view === v && $("ktAdd")) {
                    st.fresh = id; A.i = ""; st.q = $("ktSearch").value = ""; if (st.month && st.month !== A.d.slice(0, 7)) st.month = $("ktPick").value = "";
                    a.value = q.value = ""; if ($("ktNote")) $("ktNote").value = ""; if (v === "in") { $("ktE").value = ""; $("ktAuto").checked = false; $("ktAutoL").hidden = true; }
                    $("ktAU").textContent = "تلقائي"; $("ktAU").classList.remove("is-set"); hint(); rows(); a.focus();
                }
            } catch (x2) { console.error("kitchen add", x2); msg(why(x2), "error"); }
            saving = false; if ($("ktSubmit")) $("ktSubmit").disabled = false;
        });
    }
    // تعديل سطر أو مسحه
    function editLine(d, t, l) {
        var x = (((months[d.slice(0, 7)] || {}).d || {})["d" + d.slice(8)] || {})[t]; x = x && x[l]; if (!x) return;
        var it = items[x.i], ed = can("edit"), dis = ed ? "" : " disabled";
        var o = modal(it.n, '<p class="kt-sum"><span>' + { in: "المشتريات", out: "المصروف", ret: "الراجع" }[t] + '</span><span>المتبقي <b dir="ltr">' + fmt(T[x.i].bal) + "</b> " + esc(it.u) + '</span></p><div class="p-dates"><label>الكمية (' + esc(it.u) + ')<input id="ktEQ" inputmode="decimal" autocomplete="off" value="' + x.q + '"' + dis + '></label><label>التاريخ<input type="date" id="ktED" max="' + today() + '" value="' + d + '"' + dis + "></label></div>" +
            '<label>' + (t === "out" ? "رقم القائمة أو الجهة" : "ملاحظات") + '<input id="ktEN" maxlength="80"' + (t === "out" ? ' list="ktDests"' : "") + ' value="' + esc(x.n || "") + '"' + dis + "></label>" + (t === "in" ? '<label>تاريخ الانتهاء<input type="date" id="ktEE" value="' + esc(x.e || "") + '"' + dis + "></label>" : "") + '<p class="kt-err" id="ktErr" role="alert"></p><button type="button" class="kt-link" id="ktEC">كل حركات المادة</button>',
            (ed ? '<button class="kt-btn">حفظ</button>' : "") + (can("delete") ? '<button type="button" class="kt-btn is-quiet is-del" id="ktEX">مسح السطر</button>' : ""));
        var run = async function (ops, act, text) {
            if (saving) return; saving = true;
            try { await write(ops); log(act, "المطبخ، " + AR[t] + " " + dmy(d) + ": " + it.n + " " + text); root.ktClose(); st.fresh = act === "edit" ? ops[ops.length - 1].id : ""; rows(); msg(act === "edit" ? "تم التعديل" : "انمسح السطر"); }
            catch (e) { console.error("kitchen edit", e); if ($("ktErr")) $("ktErr").textContent = why(e); }
            saving = false;
        };
        $("ktEC").onclick = function () { root.ktCard(x.i); };
        if ($("ktEX")) $("ktEX").onclick = function () { if (guard(function () {}, "delete") && root.confirm("تمسح " + it.n + " " + fmt(x.q) + " " + it.u + " من " + AR[t] + " بيوم " + dmy(d) + "؟")) run([{ d: d, t: t, id: l, v: null }], "delete", fmt(x.q)); };
        o.firstChild.addEventListener("submit", function () {
            if (!ed) return;
            var n = parseQty($("ktEQ").value), nd = $("ktED").value, v = { i: x.i, q: n, n: clean($("ktEN").value) };
            if (!n || !nd || nd > today()) { $("ktErr").textContent = !n ? "الكمية لازم تكون رقم أكبر من صفر." : "اختر تاريخ لحد اليوم."; return; }
            if (!guard(function () {}, "edit") || overdraw(x.i, t === "out" ? n - x.q : x.q - n)) return;
            if (t === "in") v.e = $("ktEE").value || "";
            // نقل لتاريخ ثاني: معرّف جديد حتى ما يغطي سطر موجود بذاك اليوم
            if (nd === d) run([{ d: d, t: t, id: l, v: v }], "edit", fmt(x.q) + " صارت " + fmt(n)); else { var id = "s" + Date.now().toString(36); run([{ d: d, t: t, id: l, v: null }, { d: nd, t: t, id: id, v: v }], "edit", "انتقلت إلى " + dmy(nd)); }
        });
        if (ed) { $("ktEQ").focus(); $("ktEQ").select(); }
    }
    // الجهات المكتوبة سابقاً، الأكثر استعمالاً أولاً
    function dests() {
        var c = {}; days.forEach(function (d) { Object.keys(d.out).forEach(function (l) { var n = d.out[l].n; if (n) c[n] = (c[n] || 0) + 1; }); });
        return Object.keys(c).sort(function (a, b) { return c[b] - c[a]; }).slice(0, 30).map(function (n) { return '<option value="' + esc(n) + '">'; }).join("");
    }
    // ---------- الإحصائيات ----------
    var SPANS = [["1", "اليوم"], ["7", "7 أيام"], ["m", "هذا الشهر"], ["", "الكل"]];
    root.ktSpan = function (v) { st.span = v; draw(); };
    function statView(b) {
        var from = st.span === "1" ? today() : st.span === "7" ? shift(today(), -6) : st.span === "m" ? today().slice(0, 7) + "-01" : "", s = spend(items, days, from), low = Object.keys(items).filter(function (i) { return use[i] > 0 && !same[i] && Math.floor(T[i].bal / use[i]) <= 3; }).sort(function (x, y) { return T[x].bal / use[x] - T[y].bal / use[y]; });
        var bars = function (title, l, unit) {
            return '<section class="kt-panel s-box"><h3>' + title + "</h3>" + l.slice(0, 8).map(function (x) { return '<div class="s-row"><div><span>' + esc(x.n) + "</span><b>" + fmt(x.q) + " " + esc(unit) + '</b></div><i style="width:' + Math.max(2, Math.round(x.q / l[0].q * 100)) + '%"></i></div>'; }).join("") + (l.length > 8 ? '<p class="s-more">و' + (l.length - 8) + " غيرها</p>" : "") + "</section>";
        };
        b.innerHTML = '<div class="s-seg">' + SPANS.map(function (x) { return '<button type="button" aria-pressed="' + (st.span === x[0]) + '" onclick="ktSpan(\'' + x[0] + "')\">" + x[1] + "</button>"; }).join("") + '</div><div class="s-nums"><div><b>' + s.days + "</b><span>يوم مسجل</span></div><div><b>" + s.count + "</b><span>مادة انصرفت</span></div><div><b" + (low.length ? ' class="is-low"' : "") + ">" + low.length + "</b><span>قربت تخلص</span></div></div>" +
            (low.length ? '<section class="kt-panel s-box"><h3>قربت تخلص</h3>' + low.slice(0, 10).map(function (i) { var n = Math.max(0, Math.floor(T[i].bal / use[i])); return '<div class="s-low"><span>' + esc(items[i].n) + '</span><b><bdi dir="ltr">' + fmt(T[i].bal) + "</bdi> " + esc(items[i].u) + "</b><small>" + (T[i].bal <= 0 ? "خلصت" : n === 0 ? "أقل من يوم" : n === 1 ? "تكفي يوم" : n === 2 ? "تكفي يومين" : "تكفي " + n + " أيام") + "</small></div>"; }).join("") + (low.length > 10 ? '<p class="s-more">و' + (low.length - 10) + " غيرها برصيد المواد</p>" : "") + "</section>" : "") +
            s.units.slice(0, 4).map(function (u) { return bars("أكثر صرف بوحدة " + esc(u.u), u.list, u.u); }).join("") + (s.dests.length ? bars("أكثر الجهات استلاماً", s.dests, "حركة") : "") + (s.count ? "" : '<p class="kt-empty">ماكو مصروف بهاي الفترة.</p>');
    }

    // ---------- إرسال PDF ليوم أو أكثر عبر نافذة المشاركة ----------
    function sendDays() { var f = $("ktFrom").value, t = $("ktTo").value; return f && t && f <= t ? days.filter(function (d) { return d.date >= f && d.date <= t; }) : []; }
    root.ktSend = function () {
        var o = modal("إرسال PDF بالواتساب", '<div class="s-seg" id="ktQuick">' + [["اليوم", 0, 0], ["أمس", 1, 1], ["اليوم وأمس", 1, 0]].map(function (x) { return '<button type="button" data-f="' + shift(today(), -x[1]) + '" data-t="' + shift(today(), -x[2]) + '" onclick="ktDays(this.dataset.f,this.dataset.t)">' + x[0] + "</button>"; }).join("") +
            '</div><div class="p-dates"><label>من يوم<input type="date" id="ktFrom" max="' + today() + '" onchange="ktDays()"></label><label>إلى يوم<input type="date" id="ktTo" max="' + today() + '" onchange="ktDays()"></label></div><p id="ktCount" role="status"></p>', '<button type="button" class="kt-btn" id="ktGo" onclick="ktPdf()">إرسال</button><button type="button" class="kt-btn is-quiet" onclick="ktClose()">رجوع</button>');
        var d = isMove() && st.add.d ? st.add.d : today(); root.ktDays(d, d); return o;
    };
    root.ktDays = function (f, t) {
        if (f) { $("ktFrom").value = f; $("ktTo").value = t; }
        f = $("ktFrom").value; t = $("ktTo").value;
        document.querySelectorAll("#ktQuick button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.f === f && b.dataset.t === t); });
        var l = sendDays(), n = l.length ? rangeTable(items, l, f, t).length : 0; $("ktGo").disabled = !n;
        $("ktCount").textContent = f > t ? "تاريخ البداية بعد النهاية." : n ? "بالملف " + n + (n < 11 && n > 2 ? " مواد" : " مادة") + (l.length > 1 ? " من " + (l.length === 2 ? "يومين مسجلين" : l.length + (l.length < 11 ? " أيام مسجلة" : " يوم مسجل")) : "") : "ماكو حركات محفوظة بهذا التاريخ.";
    };
    function pdfModel(f, t) {
        var l = sendDays(), z = function (v) { return v ? fmt(v) : ""; }, sec = function (a, b, head) { return { heading: head, columns: ["المادة", "الوحدة", "الوارد", "المصروف", "الراجع", "الرصيد"], rows: rangeTable(items, days, a, b).map(function (x) { return [items[x.i].n, items[x.i].u, z(x.in), z(x.out), z(x.ret), fmt(x.bal)]; }) }; };
        var S = l.length <= 7 ? l.map(function (d) { return sec(d.date, d.date, dayName(d.date) + " " + dmy(d.date)); }) : [sec(f, t, "مجموع الفترة")], notes = [];
        l.forEach(function (d) { TYPES.forEach(function (k) { Object.keys(d[k]).forEach(function (id) { var x = d[k][id]; if (x.n && items[x.i]) notes.push([dmy(d.date), AR[k], items[x.i].n, fmt(x.q), items[x.i].u, x.n]); }); }); });
        if (notes.length) S.push({ heading: "الجهات والملاحظات", columns: ["التاريخ", "الحركة", "المادة", "الكمية", "الوحدة", "الجهة أو الملاحظة"], rows: notes });
        return { title: "حركة مخزن المطبخ — " + (f === t ? dayName(f) + " " + dmy(f) : dmy(f) + " إلى " + dmy(t)), subtitle: "الرصيد محسوب لنهاية " + (l.length <= 7 ? "كل يوم" : "الفترة"), sections: S.filter(function (s) { return s.rows.length; }) };
    }
    root.ktPdf = function () {
        var f = $("ktFrom").value, t = $("ktTo").value, b = $("ktGo"); if (!sendDays().length) return;
        b.disabled = true; b.textContent = "جارٍ التجهيز…";
        root.ReportKit.pdf(pdfModel(f, t), "مخزن المطبخ " + f + (f === t ? "" : " إلى " + t)).then(root.ktClose, function (e) { console.error(e); msg("تعذر إنشاء ملف PDF", "error"); root.ktClose(); });
    };

    // ---------- الرصيد ----------
    function stockRows() {
        var q = norm(st.q), soon = {}; expiring(days, T, shift(today(), 60)).forEach(function (x) { if (!soon[x.i]) soon[x.i] = x; });
        var list = Object.keys(items).map(function (i) { var t = T[i], u = use[i] || 0; return { i: i, n: items[i].n, u: items[i].u, t: t, d: u > 0 && t.bal > 0 ? Math.floor(t.bal / u) : null, e: soon[i] }; });
        var F = { "": function (x) { return x.t.bal !== 0; }, low: function (x) { return x.t.bal > 0 && x.d !== null && x.d <= 3; }, neg: function (x) { return x.t.bal < 0; }, exp: function (x) { return !!x.e; }, all: function () { return true; } };
        var out = { count: {}, list: [] }; Object.keys(F).forEach(function (k) { out.count[k] = list.filter(F[k]).length; });
        out.list = list.filter(function (x) { return (!q || norm(x.n).indexOf(q) !== -1) && (st.cat === null || catOf(x.i) === st.cat) && F[st.bf](x); }).sort(function (a, b) { return st.bf === "exp" ? (a.e.e < b.e.e ? -1 : 1) : +a.i.slice(1) - +b.i.slice(1); });
        return out;
    }
    // ---------- النوافذ ----------
    function modal(title, body, foot) {
        root.ktClose();
        var o = document.createElement("div"); o.className = "kt-overlay"; o.id = "ktOverlay";
        o.innerHTML = '<form class="kt-modal" role="dialog" aria-modal="true" aria-label="' + esc(title) + '" novalidate><header><h3>' + esc(title) + '</h3><button type="button" class="kt-icon" aria-label="إغلاق" onclick="ktClose()">' + svg("x") + '</button></header><div class="kt-mbody">' + body + "</div>" + (foot ? "<footer>" + foot + "</footer>" : "") + "</form>";
        o.addEventListener("keydown", function (e) { if (e.key === "Escape") root.ktClose(); });
        o.addEventListener("click", function (e) { if (e.target === o) root.ktClose(); });
        o.firstChild.addEventListener("submit", function (e) { e.preventDefault(); });
        document.body.appendChild(o); o.querySelector("header button").focus(); return o;
    }
    root.ktClose = function () { var o = $("ktOverlay"); if (o) o.remove(); };
    // بطاقة المادة: آخر حركاتها
    root.ktCard = function (i) {
        var x = items[i], t = T[i], mv = [];
        for (var n = days.length - 1; n >= 0 && mv.length < 60; n--) TYPES.forEach(function (k) { Object.keys(days[n][k]).forEach(function (l) { var v = days[n][k][l]; if (v.i === i) mv.push([days[n].date, k, v]); }); });
        modal(x.n, '<p class="kt-sum"><span>أول المدة <b>' + fmt(t.open) + "</b></span><span>الوارد <b>" + fmt(t.in) + "</b></span><span>المصروف <b>" + fmt(t.out) + "</b></span><span>الراجع <b>" + fmt(t.ret) + '</b></span><span class="is-main">المتبقي <b dir="ltr">' + fmt(t.bal) + "</b> " + esc(x.u) + '</span></p><table class="kt-table is-mv"><tbody>' +
            mv.map(function (m) { return "<tr><td>" + dmy(m[0]) + '</td><td><span class="kt-kind is-' + m[1] + '">' + AR[m[1]] + "</span></td><td><b>" + fmt(m[2].q) + "</b></td><td>" + esc([m[2].n, m[2].e ? "ينتهي " + dmy(m[2].e) : ""].filter(Boolean).join("، ")) + "</td></tr>"; }).join("") + "</tbody></table>" + (mv.length >= 60 ? '<p class="kt-tip">آخر الحركات فقط.</p>' : ""),
            can("edit") ? '<button type="button" class="kt-btn is-quiet" onclick="ktItem(\'' + i + "')\">تعديل المادة</button>" : "");
    };
    // يرجع معرّف المادة إذا انحفظت، وإلا يعرض السبب عبر fail
    async function saveItem(id, cat, name, unit, open, fail) {
        var n = clean(name), op = parseQty(open), dup = Object.keys(items).find(function (k) { return k !== id && norm(items[k].n) === norm(n); });
        if (!n || dup || op === null) { fail(!n ? "اكتب اسم المادة." : dup ? "هاي المادة موجودة: " + items[dup].n : "رصيد أول المدة لازم يكون رقم."); return ""; }
        if (!guard(function () {}, id ? "edit" : "add")) return "";
        var k = id || "k" + (Object.keys(items).reduce(function (m, z) { return Math.max(m, +z.slice(1) || 0); }, 0) + 1), v = { n: n, u: unit, o: op, c: cat, f: 1 }, up = {}; up[k] = v;
        try {
            var fs = await getFs(); await fs.setDoc(fs.doc(root.firebaseDb, META, "items"), { m: up, updatedAt: fs.serverTimestamp() }, { merge: true });
            items[k] = v; log(id ? "edit" : "add", "مادة مطبخ: " + n); reindex(); msg("تم حفظ المادة"); return k;
        } catch (e) { console.error("kitchen item", e); fail(why(e)); return ""; }
    }
    root.ktItem = function (id, name, then) {
        if (!guard(function () { root.ktItem(id, name, then); }, id ? "edit" : "add")) return;
        var x = id ? items[id] : { n: name || "", u: "عدد", o: "" };
        var o = modal(id ? "تعديل المادة" : "مادة جديدة", '<label>اسم المادة<input id="ktN" maxlength="80" value="' + esc(x.n) + '"></label><label>الصنف<select id="ktC">' + catOptions(x.c || (st.view === "info" || st.view === "main" ? st.cat : "")) + '</select></label><label>الوحدة<select id="ktU">' + units().map(function (u) { return "<option" + (u === x.u ? " selected" : "") + ">" + esc(u) + "</option>"; }).join("") + '</select></label><label>رصيد أول المدة<input id="ktO" inputmode="decimal" value="' + esc(x.o || "") + '"></label><p class="kt-err" id="ktErr" role="alert"></p>',
            '<button class="kt-btn">حفظ المادة</button><button type="button" class="kt-btn is-quiet" onclick="ktClose()">رجوع</button>');
        o.firstChild.addEventListener("submit", async function () {
            if (saving) return; saving = true;
            var k = await saveItem(id, $("ktC").value, $("ktN").value, $("ktU").value, $("ktO").value, function (t) { if ($("ktErr")) $("ktErr").textContent = t; }); saving = false;
            if (!k) return; root.ktClose(); if (then) then(k); else draw();
        });
        $("ktN").focus();
    };

    // ---------- Excel ----------
    function xlsx() {
        return new Promise(function (ok, no) { if (root.XLSX) return ok(root.XLSX); var s = document.createElement("script"); s.src = "vendor/xlsx.full.min.js"; s.onload = function () { ok(root.XLSX); }; s.onerror = function () { no(new Error("xlsx")); }; document.head.appendChild(s); });
    }
    root.ktImport = async function (inp) {
        var f = inp.files[0]; inp.value = ""; if (!f || !guard(function () { msg("اختر الملف مرة ثانية"); }, "edit")) return;
        msg("جارٍ قراءة الملف…");
        try {
            var X = await xlsx(), wb = X.read(await f.arrayBuffer(), { type: "array" }), get = function (n) { var k = wb.SheetNames.find(function (s) { return norm(s) === norm(n); }); return k && X.utils.sheet_to_json(wb.Sheets[k], { header: 1, raw: true, blankrows: true }).slice(1); };
            var s = { info: get("معلومات"), in: get("المشتريات"), out: get("المصروف"), ret: get("الراجع") };
            if (!s.info || !s.in || !s.out || !s.ret) { msg("الملف لازم بيه أوراق: معلومات، المشتريات، المصروف، الراجع", "error"); return; }
            pending = fromExcel(s, items); pending.mix = mergeMonths(months, pending.months); pending.only = balancesOnly(pending);
        } catch (e) { console.error("kitchen import", e); msg("ما كدرت أقرأ الملف", "error"); return; }
        var p = pending;
        modal("إضافة من Excel", '<p class="kt-sum"><span>المواد <b>' + Object.keys(p.items).length + "</b></span><span>الوارد <b>" + fmt(p.count.in) + "</b></span><span>المصروف <b>" + fmt(p.count.out) + "</b></span><span>الراجع <b>" + fmt(p.count.ret) + "</b></span></p><p>من " + dmy(p.days[0]) + " إلى " + dmy(p.days[p.days.length - 1]) + ".</p>" + (p.mix.kept.length ? "<p>" + p.mix.kept.length + " يوم مدخل بالموقع يبقى مثل ما هو.</p>" : "") +
            (days.length ? "" : '<fieldset class="kt-opt"><legend>شنو تضيف؟</legend><label><input type="radio" name="ktMode" value="all" checked><span><b>المواد وكل الحركات القديمة</b>وتشتغل «آخر مرة» والمواد المعتادة من أول يوم</span></label><label><input type="radio" name="ktMode" value="items"><span><b>المواد وآخر رصيد إلها فقط</b>بدون الحركات القديمة' + (p.only.neg.length ? "، والناقص بالحساب يبدأ من صفر: " + esc(p.only.neg.join("، ")) : "") + "</span></label></fieldset>") + issuesHtml(p), '<button type="button" class="kt-btn" id="ktDo" onclick="ktImportDo()">إضافة</button><button type="button" class="kt-btn is-quiet" onclick="ktClose()">رجوع</button>');
    };
    function issuesHtml(p) {
        return (p.issues.length ? "<details><summary>" + p.issues.length + " سطر بيه نقص بالملف</summary><ul>" + p.issues.map(function (x) { return "<li>" + AR[x.t] + "، سطر " + x.row + (x.date ? "، " + dmy(x.date) : "") + "، " + esc(x.name) + ": " + x.why + "</li>"; }).join("") + "</ul></details>" : "") +
            (p.added.length ? "<details><summary>" + p.added.length + " مادة ما كانت بقائمة «معلومات» وانضافت</summary><p>" + esc(p.added.join("، ")) + "</p></details>" : "");
    }
    root.ktImportDo = async function () {
        var p = pending; if (!p) return; $("ktDo").disabled = true;
        var mode = document.querySelector('[name="ktMode"]:checked'), only = mode && mode.value === "items", list = only ? p.only.items : p.items, mix = only ? {} : p.mix.months;
        try {
            var fs = await getFs(), db = root.firebaseDb, b = fs.writeBatch(db);
            b.set(fs.doc(db, META, "items"), { m: list, updatedAt: fs.serverTimestamp() }, { merge: true });
            Object.keys(mix).forEach(function (m) { b.set(fs.doc(db, COL, m), Object.assign({ updatedAt: fs.serverTimestamp() }, mix[m])); });
            await b.commit();
            items = list; Object.assign(months, mix); pending = null; reindex(); st.view = "main"; root.ktClose(); draw(); msg("تمت إضافة الملف");
            log("add", "مخزن المطبخ من Excel: " + (only ? Object.keys(list).length + " مادة" : p.days.length + " يوم"));
        } catch (e) { console.error("kitchen import save", e); $("ktDo").disabled = false; msg(why(e), "error"); }
    };
    // نفس أوراق ملف الإكسل
    root.ktExcel = async function () {
        try {
            var X = await xlsx(), wb = X.utils.book_new(), dt = function (d) { var p = d.split("-"); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])) / 864e5 + 25569; };
            var add = function (n, head, rows, dc) { var ws = X.utils.aoa_to_sheet([head].concat(rows)); ws["!cols"] = head.map(function (h, i) { return { wch: /المادة/.test(h) ? 34 : 14 }; }); rows.forEach(function (r, y) { dc.forEach(function (c) { var z = ws[X.utils.encode_cell({ r: y + 1, c: c })]; if (z && z.t === "n") z.z = "dd/mm/yyyy"; }); }); X.utils.book_append_sheet(wb, ws, n); };
            var K = Object.keys(items), mv = function (t) { var o = []; days.forEach(function (d) { Object.keys(d[t]).forEach(function (l) { var x = d[t][l]; if (items[x.i]) o.push([dt(d.date), items[x.i].n, items[x.i].u, x.q, x.n || ""].concat(t === "in" ? [x.e ? dt(x.e) : ""] : [])); }); }); return o; };
            add("المخزن", ["المادة", "الوحدة", "رصيد أول المدة", "الوارد", "المصروف", "الراجع", "المتبقي"], K.map(function (i) { var t = T[i]; return [items[i].n, items[i].u, t.open, t.in, t.out, t.ret, t.bal]; }), []);
            add("الراجع", ["التاريخ", "المادة", "الوحدة", "الكمية", "ملاحظات"], mv("ret"), [0]); add("المصروف", ["التاريخ", "المادة", "الوحدة", "الكمية", "الجهة"], mv("out"), [0]);
            add("المشتريات", ["التاريخ", "المادة", "الوحدة", "الكمية", "ملاحظات", "تاريخ الانتهاء"], mv("in"), [0, 5]); add("معلومات", ["المادة", "الوحدة", "رصيد أول المدة", "الصنف"], K.map(function (i) { return [items[i].n, items[i].u, items[i].o || 0, catOf(i) ? CATN[catOf(i)] : ""]; }), []);
            wb.Workbook = { Views: [{ RTL: true }] }; X.writeFile(wb, "kitchen-store_" + today() + ".xlsx");
        } catch (e) { console.error(e); msg("تعذر إنشاء ملف Excel", "error"); }
    };
    root.ktPrint = function () {
        if (isMove()) {
            // المعروض حالياً؛ وبلا شهر أو بحث: آخر يوم مسجل
            var l = lines(st.view); if (!st.month && !st.q && l.length) { var d0 = l[0].d; l = l.filter(function (r) { return r.d === d0; }); }
            root.ReportKit.print({ title: "مخزن المطبخ — " + SHEETS.filter(function (s) { return s[0] === st.view; })[0][1], subtitle: st.month ? monthName(st.month) : l.length && !st.q ? dayName(l[0].d) + " " + dmy(l[0].d) : st.q, sections: [{ heading: "الحركات", columns: COLS[st.view], rows: l.map(function (r) { var x = r.x, a = [dmy(r.d), items[x.i].n, items[x.i].u, fmt(x.q)]; if (st.view !== "ret") a.push(x.n || ""); if (st.view === "in") a.push(x.e ? dmy(x.e) : ""); return a; }) }] });
        } else root.ReportKit.print({ title: "رصيد مخزن المطبخ", subtitle: days.length ? "لحد " + dmy(days[days.length - 1].date) : "", sections: byCat(stockRows().list).map(function (g) { return { heading: CATN[g.c], columns: ["المادة", "الوحدة", "أول المدة", "الوارد", "المصروف", "الراجع", "المتبقي"], rows: g.list.map(function (x) { var t = x.t; return [x.n, x.u, fmt(t.open), fmt(t.in), fmt(t.out), fmt(t.ret), fmt(t.bal)]; }) }; }) });
    };
})(typeof window !== "undefined" ? window : this);
