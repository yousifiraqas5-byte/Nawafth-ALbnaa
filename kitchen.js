/* kitchen.js — مخزن المطبخ: إدخال يومي (وارد / مصروف / راجع) بنفس منطق ملف الإكسل store.
 *   الرصيد = رصيد أول المدة + الوارد + الراجع − المصروف
 * التخزين (وثيقة لكل شهر حتى تبقى القراءات قليلة):
 *   kitchen_meta/items       { m: { k1: { n: الاسم, u: الوحدة, o: رصيد أول المدة, f: 1 إذا عُدّل بالموقع } } }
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
        Object.keys(file.items).forEach(function (k) { var x = file.items[k], b = T[k].bal; if (x.f) { out[k] = x; return; } if (b < 0) neg.push(x.n + " " + b); out[k] = { n: x.n, u: x.u, o: Math.max(0, b) }; });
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
    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js", META = "kitchen_meta", COL = "kitchen_months", SEC = "kitchen", DRAFT = "kitchenDraft";
    var MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];
    var DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
    var ICON = { prev: "m9 5 7 7-7 7", next: "m15 5-7 7 7 7", x: "M6 6l12 12M18 6 6 18", plus: "M12 5v14M5 12h14", menu: "M4 7h16M4 12h16M4 17h16", print: "M7 9V4h10v5M7 18H4v-8h16v8h-3M7 14h10v6H7z", file: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6", chart: "M4 20h16M7 16v-5M12 16V6M17 16v-8", send: "M21 3 10 14M21 3l-7 18-4-7-7-4z", box: "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8", log: "M5 4h14v16H5zM9 9h6M9 13h6M9 17h3", up: "M12 19V5M6 11l6-6 6 6" };
    var items = {}, months = {}, days = [], T = {}, H = {}, HA = {}, same = {}, use = {}, draft = {}, rowsNow = [], pending = null, saving = false;
    var st = { view: "day", date: "", type: "out", q: "", bq: "", bf: "", month: "", span: "m", loaded: false, failed: false };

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
    var MON = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
    function longDate(d) { var p = d.split("-"); return +p[2] + " " + MON[+p[1] - 1] + " " + p[0]; }
    function monthName(k) { return MONTHS[+k.slice(5) - 1] + " " + k.slice(0, 4); }
    function can(a) { return typeof root.permCan === "function" ? root.permCan(SEC, a) : true; }
    function guard(fn, a) { return typeof requireLoginForWrite === "function" ? requireLoginForWrite(fn, SEC, a) : true; }
    function me() { var v = (root.permDisplayName && root.permDisplayName()) || ""; return root.permPersonName ? root.permPersonName(v) : v; }
    function log(a, t) { try { root.ActivityLog.log(SEC, a, t); } catch (e) {} }
    function why(e) { return e && e.code === "permission-denied" ? "ما عندك صلاحية، أو قواعد Firestore الجديدة بعدها ما منشورة." : "ما انحفظ. اللي كتبته باقي هنا، تأكد من الإنترنت وحاول مرة ثانية."; }
    function getFs() { return import(FS_URL); }

    function saved(date, type) { var d = ((months[date.slice(0, 7)] || {}).d || {})["d" + date.slice(8)]; return (d && d[type]) || {}; }
    function reindex() { days = daysOf(months); T = totals(items, days); use = dailyUse(days); hab(); }
    function hab() { TYPES.forEach(function (t) { HA[t] = habits(days, t, st.date); }); H = HA[st.type]; same = sameDay(days, st.date); }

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
        st.view = "day"; st.date = today(); st.type = "out"; st.q = st.bq = st.bf = ""; st.month = st.date.slice(0, 7);
        try { draft = JSON.parse(localStorage.getItem(DRAFT)) || {}; } catch (e) { draft = {}; }
        draw(); load();
    };
    root.ktOpenOld = function () { showInventory("kitchen"); };

    // ---------- المسودة: كل اللي ينكتب يبقى محفوظاً على الجهاز لحد الحفظ ----------
    function dr(date, type) { return ((draft[date] || {})[type]) || {}; }
    function setDraft(id, patch, type) {
        type = type || st.type;
        var D = draft[st.date] || (draft[st.date] = {}), X = D[type] || (D[type] = {});
        X[id] = Object.assign({}, X[id] || (function () { var s = saved(st.date, type)[id]; return s ? { i: s.i, q: String(s.q), n: s.n || "", e: s.e || "" } : {}; })(), patch);
        keep();
    }
    function keep() { try { localStorage.setItem(DRAFT, JSON.stringify(draft)); } catch (e) {} }
    function changed(date, type) {
        var s = saved(date, type), d = dr(date, type), so = saved(date, "out"), out = [];
        Object.keys(d).forEach(function (id) {
            var x = d[id], o = s[id], q = parseQty(x.q);
            var auto = type === "in" && x.a !== undefined && !!x.a !== !!so["a" + x.i];
            if (o ? (q !== o.q || (x.n || "") !== (o.n || "") || (x.e || "") !== (o.e || "") || auto) : q !== 0) out.push({ id: id, x: x, q: q, old: o });
        });
        return out;
    }
    function changes(date) { return TYPES.reduce(function (n, t) { return n + changed(date, t).length; }, 0); }
    // أثر المسودة على الرصيد لليوم المعروض
    function delta(item) {
        var n = 0, so = saved(st.date, "out");
        TYPES.forEach(function (t) {
            changed(st.date, t).forEach(function (c) {
                if (c.x.i !== item) return;
                var dq = (c.q || 0) - (c.old ? c.old.q : 0); n += t === "out" ? -dq : dq;
            });
        });
        changed(st.date, "in").forEach(function (c) { if (c.x.i === item) { var was = so["a" + item] ? so["a" + item].q : 0, on = c.x.a !== undefined ? c.x.a : !!was; n -= (on ? c.q || 0 : 0) - was; } });
        return r3(n);
    }
    function balance(i) { return r3((T[i] ? T[i].bal : 0) + delta(i)); }

    // ---------- الرسم ----------
    function draw() {
        var c = $("kitchenContent"); if (!c) return;
        var tabs = [["day", "إدخال اليوم"], ["stock", "الرصيد"], ["log", "السجل"]];
        var it = function (n, label, fn) { return '<button type="button" onclick="' + fn + '">' + svg(n) + label + "</button>"; };
        c.className = "v-" + st.view;
        // رأس الموبايل (مخفي بالحاسبة): كل الأزرار بقائمة وحدة
        c.innerHTML = '<div class="kt-top"><h2>' + ({ day: "مخزن المطبخ", stock: "رصيد المطبخ", log: "سجل المطبخ", stat: "إحصائيات المطبخ" })[st.view] + '</h2><details class="kt-menu"><summary aria-label="القائمة">' + svg("menu") + '</summary><div onclick="this.parentNode.open=false">' +
            it("send", "إرسال PDF بالواتساب", "ktSend()") + it("box", "رصيد كل المواد", "ktView('stock')") + it("chart", "الإحصائيات", "ktView('stat')") + it("log", "سجل الأيام", "ktView('log')") + it("print", "طباعة", "ktPrint()") + it("file", "تنزيل Excel", "ktExcel()") +
            (can("add") && can("edit") ? it("up", "إضافة من Excel", "document.getElementById('ktFile').click()") : "") + '</div></details></div>' + (st.view === "day" ? "" : '<button type="button" class="kt-link kt-back" onclick="ktView(\'day\')">رجوع لليوم</button>') + '<header class="kt-head"><h2>مخزن المطبخ</h2><div class="kt-tabs" role="tablist">' + tabs.map(function (t) { return '<button type="button" role="tab" aria-selected="' + (st.view === t[0]) + '" onclick="ktView(\'' + t[0] + "')\">" + t[1] + "</button>"; }).join("") + '</div><div class="kt-acts">' +
            '<button type="button" class="kt-btn is-quiet" onclick="ktPrint()">طباعة</button><button type="button" class="kt-btn is-quiet" onclick="ktExcel()">تنزيل Excel</button>' +
            (can("add") && can("edit") ? '<button type="button" class="kt-btn is-quiet" onclick="document.getElementById(\'ktFile\').click()">إضافة من Excel</button><input type="file" id="ktFile" accept=".xlsx,.xls" hidden onchange="ktImport(this)">' : "") + '</div></header><div id="ktBody"></div>';
        var b = $("ktBody"); barDraw();
        if (!st.loaded) { b.innerHTML = '<p class="kt-empty">جارٍ التحميل…</p>'; return; }
        if (st.failed) { b.innerHTML = '<p class="kt-empty">تعذر تحميل المطبخ. تأكد من الإنترنت، ثم افتح القسم مرة ثانية.</p>'; return; }
        if (!Object.keys(items).length) { b.innerHTML = '<div class="kt-empty"><p>بعد ماكو مواد. أضف أول مادة، أو اختر ملف الإكسل حتى تنضاف كل المواد والحركات القديمة.</p>' + (can("add") ? '<button type="button" class="kt-btn" onclick="ktItem()">مادة جديدة</button> ' : "") + (can("add") && can("edit") ? '<button type="button" class="kt-btn is-quiet" onclick="document.getElementById(\'ktFile\').click()">إضافة من Excel</button>' : "") + "</div>"; return; }
        if (st.view === "stock") stockView(b); else if (st.view === "log") logView(b); else if (st.view === "stat") statView(b); else dayView(b);
        barDraw();
    }
    root.ktView = function (v) { st.view = v; draw(); root.scrollTo(0, 0); };
    document.addEventListener("click", function (e) { var m = document.querySelector(".kt-menu[open]"); if (m && !m.contains(e.target)) m.open = false; });

    function dayView(b) {
        b.innerHTML = '<div class="kt-bar"><div class="kt-date"><button type="button" class="kt-icon" aria-label="اليوم السابق" onclick="ktStep(-1)">' + svg("prev") + '</button><label><b id="ktDayName"></b><span id="ktLong"></span><input type="date" id="ktDate" aria-label="التاريخ" onchange="ktGo(this.value)"></label><button type="button" class="kt-icon" id="ktNext" aria-label="اليوم التالي" onclick="ktStep(1)">' + svg("next") + '</button><button type="button" class="kt-link" id="ktToday" onclick="ktGo()">ارجع لليوم</button></div>' +
            '<div class="kt-seg" role="group" aria-label="نوع الحركة">' + ["in", "out", "ret"].map(function (t) { return '<button type="button" class="is-' + t + '" data-k="' + t + '" onclick="ktType(\'' + t + "')\">" + AR[t] + " <i></i></button>"; }).join("") + "</div>" +
            '<input type="search" id="ktSearch" autocomplete="off" aria-label="بحث عن مادة" placeholder="اكتب أول حروف المادة"></div><div class="kt-panel" id="ktSheet"></div><div id="ktGrid"></div><div class="kt-save" id="ktSave" hidden><span></span><button type="button" class="kt-btn is-quiet" onclick="ktUndo()">تراجع</button><button type="button" class="kt-btn" id="ktSaveBtn" onclick="ktSave()">حفظ</button></div><datalist id="ktDests">' + dests() + "</datalist>";
        var s = $("ktSearch"); s.value = st.q;
        s.addEventListener("input", function () { st.q = s.value; sheet(); });
        s.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); var f = document.querySelector("#ktSheet .q"); if (f && norm(st.q)) { f.focus(); f.select(); } } });
        var p = $("ktSheet");
        p.addEventListener("input", onInput); p.addEventListener("change", onInput);
        p.addEventListener("focusin", function (e) { if (e.target.classList.contains("q")) e.target.select(); });
        p.addEventListener("keydown", onKey);
        sheet();
    }
    // الجهات المكتوبة سابقاً، الأكثر استعمالاً أولاً
    function dests() {
        var c = {}; days.forEach(function (d) { Object.keys(d.out).forEach(function (l) { var n = d.out[l].n; if (n) c[n] = (c[n] || 0) + 1; }); });
        return Object.keys(c).sort(function (a, b) { return c[b] - c[a]; }).slice(0, 30).map(function (n) { return '<option value="' + esc(n) + '">'; }).join("");
    }
    root.ktStep = function (n) { root.ktGo(shift(st.date, n)); };
    root.ktGo = function (d) { d = d || today(); if (d > today()) d = today(); st.date = d; st.q = ""; hab(); if (st.view !== "day") { st.view = "day"; draw(); } else { $("ktSearch").value = ""; sheet(); } };
    root.ktType = function (t) { st.type = t; st.q = ""; $("ktSearch").value = ""; hab(); sheet(); };

    // أسطر الجدول: مواد اليوم + المعتادة؛ ومع البحث كل المواد المطابقة
    function buildRows() {
        var S = saved(st.date, st.type), D = dr(st.date, st.type), L = {}, map = {}, q = norm(st.q);
        Object.keys(S).forEach(function (id) { L[id] = { i: S[id].i, q: String(S[id].q), n: S[id].n || "", e: S[id].e || "" }; });
        Object.keys(D).forEach(function (id) { L[id] = Object.assign({}, L[id], D[id]); });
        Object.keys(L).forEach(function (id) { var x = L[id]; if (items[x.i]) (map[x.i] = map[x.i] || []).push(Object.assign({ id: id }, x)); });
        var rank = function (i) { return H[i] ? H[i].c : 0; }, ids;
        if (q) ids = Object.keys(items).filter(function (i) { return norm(items[i].n).indexOf(q) !== -1; }).sort(function (a, b) { var x = norm(items[a].n).indexOf(q) ? 1 : 0, y = norm(items[b].n).indexOf(q) ? 1 : 0; return x - y || rank(b) - rank(a) || (items[a].n < items[b].n ? -1 : 1); }).slice(0, 25);
        else {
            var usual = can("add") ? Object.keys(H).filter(function (i) { return items[i] && !items[i].x && H[i].c >= (st.type === "out" ? 4 : 3); }) : [];
            if (!usual.length && can("add")) usual = Object.keys(items).slice(0, 60);
            ids = usual.concat(Object.keys(map).filter(function (i) { return usual.indexOf(i) === -1; })).sort(function (a, b) { return rank(b) - rank(a) || (items[a].n < items[b].n ? -1 : 1); });
        }
        return ids.map(function (i) {
            // السطر الأساسي أولاً، ثم الجهات الإضافية
            var ls = (map[i] || []).sort(function (a, b) { return (a.n ? 1 : 0) - (b.n ? 1 : 0) || (a.id < b.id ? -1 : 1); });
            if (!ls.length || (ls[0].n && ls[0].id[0] !== "m")) ls.unshift({ id: "m" + i, i: i, q: "", n: "", e: "" });
            return { i: i, lines: ls };
        });
    }
    function sheet() {
        var t = st.type, p = $("ktSheet"), w = can("add");
        $("ktDate").value = st.date; $("ktDate").max = today(); $("ktDayName").textContent = dayName(st.date); $("ktLong").textContent = longDate(st.date);
        $("ktNext").disabled = st.date >= today(); $("ktToday").hidden = st.date === today();
        rowsNow = buildRows();
        var note = { in: "المواد اللي وصلت اليوم", out: "المواد اللي طلعت للمطبخ", ret: "المواد اللي رجعت للمخزن" }[t], full = rowsNow.length;
        p.className = "kt-panel is-" + t;
        p.innerHTML = '<div class="kt-cols"><span>المادة</span><span>الكمية</span><span>آخر مرة</span><span>الرصيد</span><span>' + (t === "in" ? "ينصرف كله اليوم" : "") + "</span></div>" + rowsNow.map(rowHtml).join("") +
            (!full ? '<p class="kt-empty">' + (st.q ? "ماكو مادة بهذا الاسم." : note + " تطلع هنا. ابحث عن المادة من فوق.") + "</p>" : "") +
            (st.q && w && !Object.keys(items).some(function (i) { return norm(items[i].n) === norm(st.q); }) ? '<button type="button" class="kt-new" onclick="ktItem()">' + svg("plus") + "إضافة «" + esc(st.q.trim()) + "» مادة جديدة</button>" : "") +
            (!st.q && full ? '<p class="kt-tip">أي مادة ثانية ابحث عنها من فوق.</p>' : "");
        status();
    }
    function rowHtml(r) {
        var x = items[r.i], h = H[r.i], t = st.type;
        return '<div class="kt-row" data-i="' + r.i + '">' + r.lines.map(function (l, n) { return lineHtml(r, l, n, x, h, t); }).join("") + "</div>";
    }
    function lineHtml(r, l, n, x, h, t) {
        var old = !!saved(st.date, t)[l.id], ro = !(old ? can("edit") : can("add")), auto = l.id[0] === "a", first = !n, hasOut = !!saved(st.date, "out")["a" + r.i];
        var extra = "";
        if (t === "in" && first) {
            var on = l.a !== undefined ? l.a : hasOut;
            extra = '<label class="kt-check"><input type="checkbox" class="a"' + (on ? " checked" : "") + (ro ? " disabled" : "") + "><span>ينصرف كله اليوم</span></label>" + (l.e || l.xe ? '<label class="kt-exp">الانتهاء <input type="date" class="e" value="' + esc(l.e) + '"' + (ro ? " disabled" : "") + "></label>" : ro ? "" : '<button type="button" class="kt-link" data-act="exp">تاريخ انتهاء</button>');
        } else if (auto) extra = '<span class="kt-auto">من وارد اليوم</span>';
        else if (l.n || !first) extra = '<input class="n" list="ktDests" maxlength="80" placeholder="' + (t === "out" ? "لمن؟ مثلاً: سكن اطباء" : "ملاحظة") + '" aria-label="الجهة أو الملاحظة" value="' + esc(l.n) + '"' + (ro ? " disabled" : "") + ">";
        else if (t === "out" && !ro) extra = '<button type="button" class="kt-link" data-act="dest">جهة ثانية</button>';
        return '<div class="kt-line" data-l="' + esc(l.id) + '">' + (first ? "<b>" + esc(x.n) + "</b>" : '<b class="is-sub">' + esc(x.n) + "</b>") +
            '<span class="kt-q"><input class="q" placeholder=" " inputmode="decimal" autocomplete="off" aria-label="كمية ' + esc(x.n) + '" value="' + esc(l.q === "0" ? "" : l.q) + '"' + (ro || auto ? " disabled" : "") + "><small>" + esc(x.u) + "</small></span>" +
            "<span class=\"kt-last\">" + (first && h ? (ro ? fmt(h.last) : '<button type="button" data-act="last" title="' + dmy(h.at) + '" aria-label="نفس آخر مرة ' + fmt(h.last) + '">' + fmt(h.last) + "</button>") : "") + "</span>" +
            '<span class="kt-bal">' + (first ? balHtml(r.i) : "") + '</span><span class="kt-extra">' + extra + "</span></div>";
    }
    function balHtml(i) { var b = balance(i); return '<i class="' + (b < 0 ? "is-bad" : b ? "" : "is-zero") + '">' + fmt(b) + "</i>"; }
    function status() {
        document.querySelectorAll(".kt-seg button").forEach(function (b) {
            var k = b.dataset.k, s = saved(st.date, k), D = dr(st.date, k), seen = {};
            Object.keys(s).forEach(function (id) { if (!D[id] || parseQty(D[id].q) !== 0) seen[s[id].i] = 1; });
            Object.keys(D).forEach(function (id) { if (parseQty(D[id].q)) seen[D[id].i] = 1; });
            b.setAttribute("aria-pressed", k === st.type); b.lastElementChild.textContent = Object.keys(seen).length || "";
        });
        var n = changes(st.date), bar = $("ktSave"); bar.hidden = !n;
        bar.firstElementChild.textContent = n + (n === 1 ? " تغيير" : " تغييرات") + " بيوم " + dmy(st.date) + " بعدها ما محفوظة";
        gridDraw(); barDraw();
    }
    function onInput(e) {
        var ln = e.target.closest(".kt-line"); if (!ln) return;
        var i = ln.parentNode.dataset.i, id = ln.dataset.l, c = e.target.classList, p = { i: i };
        if (c.contains("q")) {
            p.q = e.target.value; e.target.classList.toggle("is-bad", parseQty(p.q) === null);
            // أول كتابة لوارد مادة تنصرف عادةً بنفس اليوم: يتأشر تلقائياً
            var box = ln.querySelector(".a");
            if (box && !saved(st.date, "in")[id] && (dr(st.date, "in")[id] || {}).a === undefined && same[i] && parseQty(p.q)) { box.checked = true; p.a = true; }
        } else if (c.contains("a")) p.a = e.target.checked; else if (c.contains("n")) p.n = e.target.value; else if (c.contains("e")) p.e = e.target.value; else return;
        setDraft(id, p);
        ln.parentNode.querySelector(".kt-bal").innerHTML = balHtml(i); status();
    }
    function onKey(e) {
        if (!e.target.matches("input.q, input.n") || ["Enter", "ArrowDown", "ArrowUp"].indexOf(e.key) === -1) return;
        if (e.target.matches(".n") && e.key !== "Enter") return;
        e.preventDefault();
        var s = $("ktSearch");
        if (e.key === "Enter" && norm(st.q)) { st.q = s.value = ""; sheet(); s.focus(); return; }
        var all = Array.prototype.slice.call(document.querySelectorAll("#ktSheet input.q:not(:disabled)")), at = all.indexOf(e.target.matches(".q") ? e.target : e.target.closest(".kt-line").querySelector(".q")), to = all[at + (e.key === "ArrowUp" ? -1 : 1)];
        if (to) to.focus(); else if (e.key === "Enter") s.focus();
    }
    document.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest("#ktSheet [data-act]"); if (!b) return;
        var ln = b.closest(".kt-line"), row = ln.parentNode, i = row.dataset.i, id = ln.dataset.l, f = ln.querySelector(".q");
        if (b.dataset.act === "last") { f.value = String(H[i].last); f.dispatchEvent(new Event("input", { bubbles: true })); return; }
        if (b.dataset.act === "exp") { setDraft(id, { i: i, q: f.value, xe: 1 }); redraw(i); var x = row = document.querySelector('.kt-row[data-i="' + i + '"] .e'); if (x) x.focus(); return; }
        var nid = "s" + Date.now().toString(36); setDraft(nid, { i: i, q: "", n: "" }); redraw(i);
        document.querySelector('.kt-line[data-l="' + nid + '"] .q').focus();
    });
    function redraw(i) { rowsNow = buildRows(); var r = rowsNow.find(function (x) { return x.i === i; }), el = document.querySelector('#ktSheet .kt-row[data-i="' + i + '"]'); if (r && el) el.outerHTML = rowHtml(r); status(); }
    root.ktUndo = function () { if (!root.confirm("تمسح اللي كتبته وبعده ما محفوظ بيوم " + dmy(st.date) + "؟")) return; delete draft[st.date]; keep(); sheet(); };

    root.ktSave = async function () {
        if (saving) return;
        var date = st.date, all = {}, need = {}, bad = "", touched = {};
        TYPES.forEach(function (t) {
            all[t] = changed(date, t);
            all[t].forEach(function (c) {
                if (c.q === null) bad = bad || items[c.x.i].n + " (" + AR[t] + ")";
                need[!c.old ? "add" : c.q === 0 ? "delete" : "edit"] = 1; touched[c.x.i] = 1;
            });
        });
        if (bad) { msg("الكمية مو رقم صحيح: " + bad, "error"); return; }
        var acts = Object.keys(need); if (!acts.length) return;
        for (var a = 0; a < acts.length; a++) if (!guard(root.ktSave, acts[a])) return;
        var neg = Object.keys(touched).filter(function (i) { return balance(i) < 0 && balance(i) < T[i].bal; });
        if (neg.length && !root.confirm("المصروف أكثر من الموجود:\n" + neg.map(function (i) { return items[i].n + ": الرصيد يصير " + fmt(balance(i)); }).join("\n") + "\nتريد تحفظها هيج؟")) return;
        saving = true; $("ktSaveBtn").disabled = true; barDraw();
        try {
            if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error("offline");
            var fs = await getFs(), m = date.slice(0, 7), k = "d" + date.slice(8), up = { s: 1, by: me() }, so = saved(date, "out"), next = {};
            TYPES.forEach(function (t) { next[t] = Object.assign({}, saved(date, t)); });
            var put = function (t, id, v) { (up[t] = up[t] || {})[id] = v || fs.deleteField(); if (v) next[t][id] = v; else delete next[t][id]; };
            TYPES.forEach(function (t) {
                all[t].forEach(function (c) {
                    var x = c.x, v = { i: x.i, q: c.q, n: clean(x.n) }; if (t === "in") v.e = x.e || "";
                    put(t, c.id, c.q ? v : null);
                    if (t === "in") { var on = x.a !== undefined ? x.a : !!so["a" + x.i]; if (on && c.q) put("out", "a" + x.i, { i: x.i, q: c.q, n: "" }); else if (so["a" + x.i]) put("out", "a" + x.i, null); }
                });
            });
            var d = {}; d[k] = up;
            await fs.setDoc(fs.doc(root.firebaseDb, COL, m), { month: m, d: d, updatedAt: fs.serverTimestamp() }, { merge: true });
            var M = months[m] || (months[m] = { month: m, d: {} }); M.d = M.d || {}; M.d[k] = Object.assign({ s: 1, by: up.by }, next);
            var n = all.in.length + all.out.length + all.ret.length;
            delete draft[date]; keep(); reindex(); sheet(); msg("تم حفظ " + n + (n === 1 ? " مادة" : " مواد"));
            log(need.add ? "add" : need.edit ? "edit" : "delete", "مخزن المطبخ " + dmy(date) + ": " + TYPES.filter(function (t) { return all[t].length; }).map(function (t) { return AR[t] + " " + all[t].length; }).join("، "));
        } catch (e) { console.error("kitchen save", e); msg(why(e), "error"); if ($("ktSaveBtn")) $("ktSaveBtn").disabled = false; }
        saving = false; if ($("ktSaveBtn")) $("ktSaveBtn").disabled = false; barDraw();
    };

    // ---------- الموبايل: جدول واحد لليوم (وارد، مصروف، راجع، الرصيد) ----------
    var gridIds = [];
    function onPhone() { var g = $("ktGrid"); return !!g && g.offsetParent !== null; }
    // أسطر مادة لنوع واحد: المحفوظ وفوقه المسودة، والسطر الأساسي أولاً
    function linesOf(i, t) {
        var S = saved(st.date, t), D = dr(st.date, t), L = {};
        Object.keys(S).forEach(function (id) { if (S[id].i === i) L[id] = { id: id, q: String(S[id].q), n: S[id].n || "", e: S[id].e || "" }; });
        Object.keys(D).forEach(function (id) { if (D[id].i === i) L[id] = Object.assign({ id: id, q: "", n: "", e: "" }, L[id], D[id]); });
        var ls = Object.keys(L).map(function (k) { return L[k]; }).filter(function (l) { return l.id[0] !== "a"; }).sort(function (a, b) { return (a.n ? 1 : 0) - (b.n ? 1 : 0) || (a.id < b.id ? -1 : 1); });
        if (!ls.length || (ls[0].n && ls[0].id[0] !== "m")) ls.unshift({ id: "m" + i, q: "", n: "", e: "" });
        return ls;
    }
    // المصروف التلقائي من وارد نفس اليوم، مثل ما راح ينحفظ
    function autoOut(i) {
        var was = saved(st.date, "out")["a" + i], ch = changed(st.date, "in").filter(function (c) { return c.x.i === i; }).pop();
        if (!ch) return was ? was.q : 0;
        return (ch.x.a !== undefined ? ch.x.a : !!was) ? ch.q || 0 : 0;
    }
    function dayQty(i, t) { return r3(linesOf(i, t).reduce(function (n, l) { return n + (parseQty(l.q) || 0); }, 0) + (t === "out" ? autoOut(i) : 0)); }
    function isLow(i) { var b = balance(i); return b < 0 || (!same[i] && use[i] > 0 && Math.floor(b / use[i]) <= 3); }
    function gridDraw() {
        var g = $("ktGrid"); if (!g) return;
        var q = norm(st.q), seen = {}, rank = function (i) { return TYPES.reduce(function (n, t) { return n + (HA[t][i] ? HA[t][i].c : 0); }, 0); };
        TYPES.forEach(function (t) { [saved(st.date, t), dr(st.date, t)].forEach(function (L) { Object.keys(L).forEach(function (id) { if (items[L[id].i]) seen[L[id].i] = 1; }); }); });
        var ids = Object.keys(items).filter(function (i) { return q ? norm(items[i].n).indexOf(q) !== -1 : seen[i] || (can("add") && !items[i].x && ((HA.out[i] && HA.out[i].c >= 4) || (HA.in[i] && HA.in[i].c >= 3))); });
        if (!ids.length && !q && can("add")) ids = Object.keys(items).slice(0, 60);
        gridIds = ids.sort(function (a, b) { return rank(b) - rank(a) || (items[a].n < items[b].n ? -1 : 1); }).slice(0, q ? 40 : 400);
        var cell = function (i, t) { var v = dayQty(i, t), ch = changed(st.date, t).some(function (c) { return c.x.i === i; }); return '<td data-k="' + t + '" class="is-' + t + (v ? "" : " is-none") + (ch ? " is-new" : "") + '">' + (v ? fmt(v) : "–") + "</td>"; };
        g.innerHTML = (gridIds.length ? '<table><thead><tr><th>المادة</th><th>وارد</th><th>مصروف</th><th>راجع</th><th>الرصيد</th></tr></thead><tbody>' + gridIds.map(function (i) {
            return '<tr data-i="' + i + '"><td><button type="button"><b>' + esc(items[i].n) + "</b> <small>" + esc(items[i].u) + "</small></button></td>" + TYPES.map(function (t) { return cell(i, t); }).join("") + '<td class="g-bal' + (isLow(i) ? " is-low" : "") + '"><span dir="ltr">' + fmt(balance(i)) + "</span></td></tr>";
        }).join("") + "</tbody></table>" : '<p class="kt-empty">' + (q ? "ماكو مادة بهذا الاسم." : "ماكو حركات بهذا اليوم.") + "</p>") +
            (q && can("add") && !Object.keys(items).some(function (i) { return norm(items[i].n) === q; }) ? '<button type="button" class="kt-new" onclick="ktItem()">' + svg("plus") + "إضافة «" + esc(st.q.trim()) + "» مادة جديدة</button>" : "");
        if (!g.onclick) g.onclick = function (e) { var tr = e.target.closest("tr[data-i]"), td = e.target.closest("td[data-k]"); if (tr) root.ktOpen(tr.dataset.i, td ? td.dataset.k : ""); };
    }
    function barDraw() {
        var bar = $("ktBar"); if (!bar) { bar = document.createElement("div"); bar.id = "ktBar"; $("kitchenPage").appendChild(bar); }
        var n = st.date ? changes(st.date) : 0; bar.hidden = st.view !== "day" || !st.loaded || st.failed || !Object.keys(items).length || !(n || can("add"));
        bar.innerHTML = n ? '<button type="button" class="kt-btn" onclick="ktSave()"' + (saving ? " disabled" : "") + ">" + (saving ? "جارٍ الحفظ…" : "حفظ (" + n + (n === 1 ? " تغيير)" : " تغييرات)")) + '</button><button type="button" class="kt-btn is-quiet" onclick="ktUndo()">تراجع</button>' + (can("add") ? '<button type="button" class="kt-btn is-quiet is-sq" aria-label="إضافة حركة" onclick="ktPick()">' + svg("plus") + "</button>" : "")
            : '<button type="button" class="kt-btn" onclick="ktPick()">' + svg("plus") + "إضافة حركة</button>";
    }
    // اختيار مادة من كل المواد
    root.ktPick = function () {
        var o = modal("إضافة حركة", '<input type="search" id="ktPq" autocomplete="off" aria-label="بحث عن مادة" placeholder="اكتب اسم المادة"><div id="ktPl"></div>', ""), s = $("ktPq");
        o.classList.add("is-top");
        var fill = function () {
            var q = norm(s.value), rank = function (i) { return (HA.out[i] ? HA.out[i].c : 0) + (HA.in[i] ? HA.in[i].c : 0); };
            var l = Object.keys(items).filter(function (i) { return q ? norm(items[i].n).indexOf(q) !== -1 : !items[i].x; }).sort(function (a, b) { return rank(b) - rank(a) || (items[a].n < items[b].n ? -1 : 1); });
            $("ktPl").innerHTML = l.slice(0, 40).map(function (i) { return '<button type="button" onclick="ktOpen(\'' + i + "','')\"><b>" + esc(items[i].n) + "</b><span>الرصيد " + '<bdi dir="ltr">' + fmt(balance(i)) + "</bdi> " + esc(items[i].u) + "</span></button>"; }).join("") +
                (s.value.trim() && !l.some(function (i) { return norm(items[i].n) === q; }) ? '<button type="button" class="is-add" id="ktPn">' + svg("plus") + "إضافة «" + esc(s.value.trim()) + "» مادة جديدة</button>" : "");
            if ($("ktPn")) $("ktPn").onclick = function () { st.q = s.value; root.ktItem(); };
        };
        s.addEventListener("input", fill); fill(); s.focus();
    };
    // نافذة المادة: كل حركاتها بهذا اليوم. تنحفظ مسودة، والحفظ من الشريط
    root.ktOpen = function (i, k) {
        if (!can("add") && !can("edit")) { root.ktCard(i); return; }
        var x = items[i], at = gridIds.indexOf(i), nx = at !== -1 ? gridIds[at + 1] : "";
        var line = function (t, l, n) {
            var old = !!saved(st.date, t)[l.id], dis = (old ? can("edit") : can("add")) ? "" : " disabled", h = HA[t][i];
            return '<div class="p-line" data-t="' + t + '" data-l="' + esc(l.id) + '"><input class="q" inputmode="decimal" autocomplete="off" placeholder="0" aria-label="' + AR[t] + '" value="' + esc(l.q === "0" ? "" : l.q) + '"' + dis + "><small>" + esc(x.u) + "</small>" +
                (n || l.n ? '<input class="n" list="ktDests" maxlength="80" aria-label="الجهة أو الملاحظة" placeholder="' + (t === "out" ? "لمن؟" : "ملاحظة") + '" value="' + esc(l.n) + '"' + dis + ">" : h && !dis ? '<button type="button" data-p="last">آخر مرة ' + fmt(h.last) + "</button>" : "") + "</div>";
        };
        var box = function (t) {
            var ls = linesOf(i, t), m = ls[0], more = "";
            if (t === "in") more = '<div class="p-more" data-t="in" data-l="' + esc(m.id) + '"><label><input type="checkbox" class="a"' + ((m.a !== undefined ? m.a : !!saved(st.date, "out")["a" + i]) ? " checked" : "") + (can("add") ? "" : " disabled") + ">ينصرف كله اليوم</label><label>الانتهاء" + '<input type="date" class="e" value="' + esc(m.e) + '"' + (can("add") ? "" : " disabled") + "></label></div>";
            if (t === "out") more = '<p class="p-auto"></p>' + (can("add") ? '<button type="button" class="kt-link" data-p="dest">جهة ثانية</button>' : "");
            return '<section class="is-' + t + '"><h4>' + AR[t] + "</h4><div>" + ls.map(function (l, n) { return line(t, l, n); }).join("") + more + "</div></section>";
        };
        var o = modal(x.n, '<p class="p-bal"></p>' + TYPES.map(box).join(""), '<button type="button" class="kt-btn" data-p="done">تم</button>' + (nx ? '<button type="button" class="kt-btn is-quiet" data-p="next">التالي: ' + esc(items[nx].n) + "</button>" : "") + '<button type="button" class="kt-link" data-p="card">حركات المادة</button>');
        o.classList.add("is-top", "is-item");
        var live = function () {
            var a = autoOut(i); o.querySelector(".p-bal").innerHTML = 'الرصيد <b dir="ltr" class="' + (isLow(i) ? "is-low" : "") + '">' + fmt(balance(i)) + "</b> " + esc(x.u);
            o.querySelector(".p-auto").textContent = a ? "وياها " + fmt(a) + " من وارد اليوم" : ""; status();
        };
        var edit = function (e) {
            var ln = e.target.closest("[data-l]"); if (!ln) return;
            var c = e.target.classList, t = ln.dataset.t, id = ln.dataset.l, p = { i: i };
            if (c.contains("q")) {
                p.q = e.target.value; c.toggle("is-bad", parseQty(p.q) === null);
                var ck = o.querySelector(".a");
                if (t === "in" && id === o.querySelector(".p-more").dataset.l && !saved(st.date, "in")[id] && (dr(st.date, "in")[id] || {}).a === undefined && same[i] && parseQty(p.q)) { ck.checked = true; p.a = true; }
            } else if (c.contains("a")) p.a = e.target.checked; else if (c.contains("n")) p.n = e.target.value; else if (c.contains("e")) p.e = e.target.value; else return;
            setDraft(id, p, t); live();
        };
        o.addEventListener("input", edit); o.addEventListener("change", function (e) { if (e.target.matches(".a, .e")) edit(e); });
        o.addEventListener("focusin", function (e) { if (e.target.classList.contains("q")) e.target.select(); });
        o.addEventListener("click", function (e) {
            var b = e.target.closest("[data-p]"); if (!b) return;
            if (b.dataset.p === "last") { var f = b.parentNode.querySelector(".q"); f.value = String(HA[b.parentNode.dataset.t][i].last); f.dispatchEvent(new Event("input", { bubbles: true })); }
            else if (b.dataset.p === "dest") { b.insertAdjacentHTML("beforebegin", line("out", { id: "s" + Date.now().toString(36), q: "", n: "" }, 1)); b.previousElementSibling.querySelector(".q").focus(); }
            else if (b.dataset.p === "card") root.ktCard(i);
            else if (b.dataset.p === "next") root.ktOpen(nx, (o.contains(document.activeElement) && last) || k || "out");
            else root.ktClose();
        });
        var last = k; o.addEventListener("focusin", function (e) { var l = e.target.closest(".p-line"); if (l) last = l.dataset.t; });
        o.firstChild.addEventListener("submit", function () { root.ktClose(); });
        live(); var go = o.querySelector('.p-line[data-t="' + (k || "out") + '"] .q'); if (go && !go.disabled) go.focus();
    };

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
        if (changes(today())) msg("عندك تغييرات ما محفوظة، وما راح تطلع بالملف", "warning");
        var o = modal("إرسال PDF بالواتساب", '<div class="s-seg" id="ktQuick">' + [["اليوم", 0, 0], ["أمس", 1, 1], ["اليوم وأمس", 1, 0]].map(function (x) { return '<button type="button" data-f="' + shift(today(), -x[1]) + '" data-t="' + shift(today(), -x[2]) + '" onclick="ktDays(this.dataset.f,this.dataset.t)">' + x[0] + "</button>"; }).join("") +
            '</div><div class="p-dates"><label>من يوم<input type="date" id="ktFrom" max="' + today() + '" onchange="ktDays()"></label><label>إلى يوم<input type="date" id="ktTo" max="' + today() + '" onchange="ktDays()"></label></div><p id="ktCount" role="status"></p>', '<button type="button" class="kt-btn" id="ktGo" onclick="ktPdf()">إرسال</button><button type="button" class="kt-btn is-quiet" onclick="ktClose()">رجوع</button>');
        var d = st.view === "day" ? st.date : today(); root.ktDays(d, d); return o;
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
        var q = norm(st.bq), soon = {}; expiring(days, T, shift(today(), 60)).forEach(function (x) { if (!soon[x.i]) soon[x.i] = x; });
        var list = Object.keys(items).map(function (i) { var t = T[i], u = use[i] || 0; return { i: i, n: items[i].n, u: items[i].u, t: t, d: u > 0 && t.bal > 0 ? Math.floor(t.bal / u) : null, e: soon[i] }; });
        var F = { "": function (x) { return x.t.bal !== 0; }, low: function (x) { return x.t.bal > 0 && x.d !== null && x.d <= 3; }, neg: function (x) { return x.t.bal < 0; }, exp: function (x) { return !!x.e; }, all: function () { return true; } };
        var out = { count: {}, list: [] }; Object.keys(F).forEach(function (k) { out.count[k] = list.filter(F[k]).length; });
        out.list = list.filter(function (x) { return q ? norm(x.n).indexOf(q) !== -1 : F[st.bf](x); }).sort(function (a, b) {
            if (st.bf === "exp") return a.e.e < b.e.e ? -1 : 1;
            return (a.t.bal < 0 ? 0 : 1) - (b.t.bal < 0 ? 0 : 1) || (use[b.i] || 0 ? 1 : 0) - (use[a.i] || 0 ? 1 : 0) || a.n.localeCompare(b.n, "ar");
        });
        return out;
    }
    function stockView(b) {
        b.innerHTML = '<div class="kt-bar"><div class="kt-chips" id="ktChips"></div><input type="search" id="ktBq" autocomplete="off" aria-label="بحث عن مادة" placeholder="ابحث عن مادة">' + (can("add") ? '<button type="button" class="kt-btn is-quiet" onclick="ktItem()">مادة جديدة</button>' : "") + '</div><div class="kt-panel"><table class="kt-table"><thead><tr><th>المادة</th><th>الوحدة</th><th>أول المدة</th><th>الوارد</th><th>المصروف</th><th>الراجع</th><th>المتبقي</th><th>يكفي تقريباً</th></tr></thead><tbody id="ktStock"></tbody></table></div><p class="kt-tip">«يكفي تقريباً» محسوب من معدل الصرف بآخر 30 يوم مسجل.</p>';
        var s = $("ktBq"); s.value = st.bq; s.addEventListener("input", function () { st.bq = s.value; stock(); });
        stock();
    }
    function stock() {
        var r = stockRows(), C = [["", "الموجود"], ["low", "قرب يخلص"], ["neg", "ناقص بالحساب"], ["exp", "قرب تنتهي صلاحيته"], ["all", "كل المواد"]];
        $("ktChips").innerHTML = C.map(function (c) { return '<button type="button" aria-pressed="' + (st.bf === c[0]) + '" onclick="ktFilter(\'' + c[0] + "')\">" + c[1] + " <i>" + r.count[c[0]] + "</i></button>"; }).join("");
        $("ktStock").innerHTML = r.list.map(function (x) {
            var t = x.t, n = function (v) { return "<td" + (v ? "" : ' class="is-zero"') + ">" + fmt(v) + "</td>"; };
            return '<tr tabindex="0" role="button" onclick="ktCard(\'' + x.i + "')\" onkeydown=\"if(event.key==='Enter')this.click()\"><td>" + esc(x.n) + "</td><td>" + esc(x.u) + "</td>" + n(t.open) + n(t.in) + n(t.out) + n(t.ret) + '<td class="kt-left' + (t.bal < 0 ? " is-bad" : "") + '"><b dir="ltr">' + fmt(t.bal) + "</b></td><td class=\"kt-days" + (x.d !== null && x.d <= 3 ? " is-low" : "") + '">' + (st.bf === "exp" && x.e ? fmt(x.e.q) + " " + (x.e.e < today() ? "انتهى " : "ينتهي ") + dmy(x.e.e) : x.d === null ? "" : x.d < 1 ? "أقل من يوم" : x.d === 1 ? "يوم" : x.d === 2 ? "يومين" : x.d <= 10 ? x.d + " أيام" : x.d + " يوم") + "</td></tr>";
        }).join("") || '<tr><td colspan="8" class="kt-empty">ماكو مواد هنا.</td></tr>';
    }
    root.ktFilter = function (f) { st.bf = f; st.bq = $("ktBq").value = ""; stock(); };

    // ---------- السجل: كل أيام الشهر، حتى اليوم المنسي يبين ----------
    function logView(b) {
        var ms = Object.keys(months).concat(today().slice(0, 7), st.month).filter(function (x, i, a) { return a.indexOf(x) === i; }).sort().reverse(), by = {}, y = +st.month.slice(0, 4), mo = +st.month.slice(5), n = new Date(y, mo, 0).getDate(), first = days.length ? days[0].date : today(), h = "";
        days.forEach(function (d) { by[d.date] = d; });
        for (var i = n; i >= 1; i--) {
            var date = st.month + "-" + pad(i), d = by[date]; if (date > today() || (date < first && !d)) continue;
            h += '<tr tabindex="0" role="button" onclick="ktGo(\'' + date + "')\" onkeydown=\"if(event.key==='Enter')this.click()\"" + (d ? "" : ' class="is-miss"') + "><td><b>" + dmy(date) + "</b> " + dayName(date) + "</td>" + (d ? ["in", "out", "ret"].map(function (t) { var c = Object.keys(d[t]).length; return '<td class="' + (c ? "is-" + t : "is-zero") + '">' + c + "</td>"; }).join("") + "<td>" + esc(d.by || "") + "</td>" : '<td colspan="4">ما مسجل بيه شي</td>') + "</tr>";
        }
        b.innerHTML = '<div class="kt-bar"><select id="ktMonth" aria-label="الشهر" onchange="ktMonthPick(this.value)">' + ms.map(function (m) { return '<option value="' + m + '"' + (m === st.month ? " selected" : "") + ">" + monthName(m) + "</option>"; }).join("") + '</select></div><div class="kt-panel"><table class="kt-table is-log"><thead><tr><th>اليوم</th><th>الوارد</th><th>المصروف</th><th>الراجع</th><th>سجّله</th></tr></thead><tbody>' + (h || '<tr><td colspan="5" class="kt-empty">ماكو أيام مسجلة بهذا الشهر.</td></tr>') + '</tbody></table></div><p class="kt-tip">الأرقام عدد الحركات. اضغط على اليوم حتى تشوفه أو تعدله. <button type="button" class="kt-link" onclick="ktOpenOld()">سجل المطبخ السابق بالموقع</button></p>';
    }
    root.ktMonthPick = function (m) { st.month = m; draw(); };

    // ---------- النوافذ ----------
    function modal(title, body, foot) {
        root.ktClose();
        var o = document.createElement("div"); o.className = "kt-overlay"; o.id = "ktOverlay";
        o.innerHTML = '<form class="kt-modal" role="dialog" aria-modal="true" aria-label="' + esc(title) + '" novalidate><header><h3>' + esc(title) + '</h3><button type="button" class="kt-icon" aria-label="إغلاق" onclick="ktClose()">' + svg("x") + '</button></header><div class="kt-mbody">' + body + "</div>" + (foot ? "<footer>" + foot + "</footer>" : "") + "</form>";
        o.addEventListener("keydown", function (e) { if (e.key === "Escape") root.ktClose(); });
        o.addEventListener("click", function (e) { if (e.target === o) root.ktClose(); });
        o.firstChild.addEventListener("submit", function (e) { e.preventDefault(); });
        document.body.appendChild(o); return o;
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
    root.ktItem = function (id) {
        if (!guard(function () { root.ktItem(id); }, id ? "edit" : "add")) return;
        var x = id ? items[id] : { n: st.view === "day" ? clean(st.q) : clean(st.bq), u: "عدد", o: "" }, units = Object.keys(items).map(function (k) { return items[k].u; }).concat(["عدد", "كيلو", "كارتون", "كيس", "باكيت", "طبقة", "علبة", "رولة", "لتر"]).filter(function (u, n, a) { return a.indexOf(u) === n; });
        var o = modal(id ? "تعديل المادة" : "مادة جديدة", '<label>اسم المادة<input id="ktN" maxlength="80" value="' + esc(x.n) + '"></label><label>الوحدة<select id="ktU">' + units.concat(units.indexOf(x.u) < 0 ? [x.u] : []).map(function (u) { return "<option" + (u === x.u ? " selected" : "") + ">" + esc(u) + "</option>"; }).join("") + '</select></label><label>رصيد أول المدة<input id="ktO" inputmode="decimal" value="' + esc(x.o || "") + '"></label><p class="kt-err" id="ktErr" role="alert"></p>',
            '<button class="kt-btn">حفظ المادة</button><button type="button" class="kt-btn is-quiet" onclick="ktClose()">رجوع</button>');
        o.firstChild.addEventListener("submit", async function () {
            var n = clean($("ktN").value), op = parseQty($("ktO").value), dup = Object.keys(items).find(function (k) { return k !== id && norm(items[k].n) === norm(n); });
            if (!n || dup || op === null) { $("ktErr").textContent = !n ? "اكتب اسم المادة." : dup ? "هاي المادة موجودة: " + items[dup].n : "رصيد أول المدة لازم يكون رقم."; return; }
            var k = id || "k" + (Object.keys(items).reduce(function (m, z) { return Math.max(m, +z.slice(1) || 0); }, 0) + 1), v = { n: n, u: $("ktU").value, o: op, f: 1 }, up = {}; up[k] = v;
            try {
                var fs = await getFs(); await fs.setDoc(fs.doc(root.firebaseDb, META, "items"), { m: up, updatedAt: fs.serverTimestamp() }, { merge: true });
                items[k] = v; log(id ? "edit" : "add", "مادة مطبخ: " + n); root.ktClose(); reindex();
                if (st.view === "day" && !id && onPhone()) { st.q = $("ktSearch").value = ""; sheet(); root.ktOpen(k, "in"); }
                else if (st.view === "day" && !id && $("ktSheet")) { st.q = $("ktSearch").value = n; sheet(); var f = document.querySelector("#ktSheet .q"); if (f) f.focus(); } else { st.q = st.view === "day" ? n : ""; draw(); }
                msg("تم حفظ المادة");
            } catch (e) { console.error("kitchen item", e); $("ktErr").textContent = why(e); }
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
            items = list; Object.assign(months, mix); pending = null; reindex(); st.view = "stock"; root.ktClose(); draw(); msg("تمت إضافة الملف");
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
            add("المشتريات", ["التاريخ", "المادة", "الوحدة", "الكمية", "ملاحظات", "تاريخ الانتهاء"], mv("in"), [0, 5]); add("معلومات", ["المادة", "الوحدة", "رصيد أول المدة"], K.map(function (i) { return [items[i].n, items[i].u, items[i].o || 0]; }), []);
            wb.Workbook = { Views: [{ RTL: true }] }; X.writeFile(wb, "kitchen-store_" + today() + ".xlsx");
        } catch (e) { console.error(e); msg("تعذر إنشاء ملف Excel", "error"); }
    };
    root.ktPrint = function () {
        if (st.view === "day") {
            var col = ["ت", "المادة", "الكمية", "الوحدة", "الجهة أو الملاحظة"];
            root.ReportKit.print({ title: "حركة مخزن المطبخ", subtitle: dayName(st.date) + " " + dmy(st.date), sections: TYPES.map(function (t) { var s = saved(st.date, t); return { heading: AR[t], columns: col, rows: Object.keys(s).map(function (l, n) { var x = s[l]; return [n + 1, items[x.i].n, fmt(x.q), items[x.i].u, x.n || ""]; }) }; }) });
        } else root.ReportKit.print({ title: "رصيد مخزن المطبخ", subtitle: days.length ? "لحد " + dmy(days[days.length - 1].date) : "", sections: [{ heading: "المواد", columns: ["المادة", "الوحدة", "أول المدة", "الوارد", "المصروف", "الراجع", "المتبقي"], rows: stockRows().list.map(function (x) { var t = x.t; return [x.n, x.u, fmt(t.open), fmt(t.in), fmt(t.out), fmt(t.ret), fmt(t.bal)]; }) }] });
    };
})(typeof window !== "undefined" ? window : this);
