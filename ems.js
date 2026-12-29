/* ============================================================
 * ems.js — قسم «أعمال EMS» ضمن النظام: نفس واجهة برنامج EMS، عرض (للقراءة فقط) لسجل الأعمال اليومية
 * وملاحظات المنظومات المرفوعة من برنامج EMS (WPF) إلى Firestore.
 * مستقل عن script.js: يستخدم فقط showPage / showMessage / isAuthed
 * ومتغير window.firebaseDb.
 * المجموعات في Firestore (تُكتب من برنامج EMS أو صفحة ems-import.html):
 *   emsWorkLog      — وثيقة لكل سجل يوم لعمل (id = ems-<رقم السجل>)
 *   emsSystemNotes  — ملاحظات المنظومات
 * ============================================================ */
(function () {
    "use strict";

    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
    var WORK = "emsWorkLog";
    var NOTES = "emsSystemNotes";

    var STATUS = {
        Completed: { ar: "مكتمل", cls: "done" },
        InProgress: { ar: "جاري", cls: "prog" },
        NotStarted: { ar: "جاري", cls: "prog" },
        PartiallyCompleted: { ar: "منجز جزئياً", cls: "part" },
        Deferred: { ar: "مؤجل", cls: "defer" },
        Cancelled: { ar: "ملغى", cls: "cancel" }
    };
    var PRIORITY = { Low: "منخفضة", Normal: "عادية", High: "عالية", Urgent: "عاجلة" };

    var DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
    var MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];
    var TITLES = { works: "سجل الأعمال اليومية", cal: "التقويم", stats: "إحصائيات", nosys: "أعمال بدون منظومة", notes: "ملاحظات المنظومات" };
    var SORTS = [["", "الافتراضي"], ["first", "تاريخ الترحيل"], ["priority", "درجة الأهمية"], ["building", "البناية"], ["system", "المنظومة"], ["person", "الشخص المعني"], ["status", "الحالة"], ["details", "التفاصيل"]];
    var ICON = {
        cal: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4", note: "M5 4h14v11l-5 5H5zM14 20v-5h5", home: "M4 11l8-7 8 7v9H4zM10 20v-5h4v5", bolt: "M13 3L5 14h6l-1 7 8-11h-6z", cart: "M3 4h3l2 11h10l2-8H7M9 20h.1M17 20h.1",
        doc: "M6 3h9l4 4v14H6zM9 12h7M9 16h7", up: "M12 16V5M7 10l5-5 5 5M5 20h14", menu: "M4 7h16M4 12h16M4 17h16", back: "M9 5l7 7-7 7", carry: "M9 6l-4 4 4 4M5 10h9a5 5 0 0 1 5 5v3"
    };

    var state = {
        tab: "works", day: "", month: "", all: false,
        status: "", building: "", system: "", q: "", sort: "", desc: false, page: 1, per: 100,
        rows: [], shown: [], byDay: {}, byMonth: {}, lastDay: null,
        notes: [], notesSystem: "", notesLoaded: false,
        loading: false, error: "", run: 0
    };

    // ---------- أدوات ----------
    function esc(t) {
        return String(t === null || t === undefined ? "" : t).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }
    function svg(k) { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + ICON[k] + '"/></svg>'; }
    function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
    function today() { return iso(new Date()); }
    function at(s) { var p = s.split("-"); return new Date(+p[0], +p[1] - 1, +(p[2] || 1)); }
    function fd(s) { return s ? String(s).slice(0, 10) : "—"; }
    function dayName(s) { return DAYS[at(s).getDay()]; }
    function monthName(m) { return MONTHS[+m.slice(5) - 1] + " " + m.slice(0, 4); }
    function authed() { return typeof isAuthed === "function" && isAuthed(); }
    function can(k) { return typeof window.permCan === "function" ? window.permCan(k, "view") : true; }
    function msg(m, type) { if (typeof showMessage === "function") showMessage(m, type || "success"); }
    function cmp(a, b) { return String(a || "").localeCompare(String(b || ""), "ar", { numeric: true }); }
    function st(r) { return STATUS[r.status] || { ar: r.status || "—", cls: "prog" }; }
    function kind(r) { return r.status === "NotStarted" ? "InProgress" : r.status; }
    function days(from, to) { return Math.round((at(to) - at(from)) / 86400000); }
    function since(n) { return "منذ " + (n === 1 ? "يوم" : n === 2 ? "يومين" : n <= 10 ? n + " أيام" : n + " يوماً"); }
    function place(r) { return [r.building, r.floor, r.apartment ? "شقة " + r.apartment : ""].filter(Boolean).join(" • "); }
    function num(r) { return +String(r.id || "").replace(/\D/g, "") || 0; }
    // العمل المرحّل يتكرر كل يوم: نأخذ آخر سجل له فقط
    function unique(rows) {
        var seen = {};
        rows.forEach(function (r) {
            var k = [r.details, r.firstDate || r.date, r.building, r.floor, r.apartment, r.system].join("|"), o = seen[k];
            if (!o || r.date > o.date || (r.date === o.date && num(r) > num(o))) seen[k] = r;
        });
        return Object.keys(seen).map(function (k) { return seen[k]; });
    }
    function sortRows(list, key, desc) {
        var pr = { Urgent: 0, High: 1, Normal: 2, Low: 3 }, base = function (a, b) { return cmp(b.date, a.date) || cmp(b.firstDate || b.date, a.firstDate || a.date) || num(b) - num(a); };
        var by = !key ? base : function (a, b) {
            if (key === "priority") return (pr[a.priority] === undefined ? 9 : pr[a.priority]) - (pr[b.priority] === undefined ? 9 : pr[b.priority]) || base(a, b);
            var x = key === "first" ? a.firstDate || a.date : key === "status" ? st(a).ar : a[key], y = key === "first" ? b.firstDate || b.date : key === "status" ? st(b).ar : b[key];
            return (x ? 0 : 1) - (y ? 0 : 1) || cmp(x, y) || base(a, b);
        };
        var out = list.slice().sort(by); return desc ? out.reverse() : out;
    }
    window.EmsCalc = { unique: unique, sortRows: sortRows, since: since };

    async function fsApi() {
        var db = window.firebaseDb;
        if (!db) { msg("حدث خطأ في الاتصال بقاعدة البيانات", "error"); return null; }
        return { db: db, fs: await import(FS_URL) };
    }

    // ---------- التحميل: اليوم وحده، أو الشهر عند الحاجة ----------
    function wantMonth() { return state.tab !== "works" || state.all; }
    async function fetchRange(from, to) {
        var api = await fsApi(); if (!api) throw new Error("لا يوجد اتصال");
        var fs = api.fs, snap = await fs.getDocs(fs.query(fs.collection(api.db, WORK), fs.where("date", ">=", from), fs.where("date", "<=", to)));
        return snap.docs.map(function (d) { var o = d.data(); o.id = d.id; return o; });
    }
    async function findLastDay() {
        var api = await fsApi(); if (!api) return "";
        var fs = api.fs, snap = await fs.getDocs(fs.query(fs.collection(api.db, WORK), fs.where("date", "<=", today()), fs.orderBy("date", "desc"), fs.limit(1)));
        return snap.docs.length ? String(snap.docs[0].data().date) : "";
    }
    async function reload() {
        if (!authed()) { state.error = "login"; renderAll(); return; }
        var run = ++state.run;
        state.error = ""; state.page = 1;
        try {
            if (state.tab === "notes") { if (!state.notesLoaded) { state.loading = true; renderAll(); await loadNotes(); } }
            else if (wantMonth()) {
                var m = state.month;
                if (!state.byMonth[m]) { state.loading = true; renderAll(); state.byMonth[m] = await fetchRange(m + "-01", m + "-31"); }
                if (run !== state.run) return;
                state.rows = state.byMonth[m];
            } else {
                var d = state.day, got = state.byDay[d] || (state.byMonth[d.slice(0, 7)] || []).filter(function (r) { return r.date === d; });
                if (!state.byDay[d] && !state.byMonth[d.slice(0, 7)]) { state.loading = true; renderAll(); got = await fetchRange(d, d); }
                state.byDay[d] = got;
                if (state.lastDay === null) state.lastDay = got.length && d === today() ? d : await findLastDay();
                if (run !== state.run) return;
                state.rows = got;
            }
        } catch (err) { console.error("ems", err); if (run !== state.run) return; state.rows = []; state.error = String((err && err.message) || err); }
        if (run !== state.run) return;
        state.loading = false; renderAll();
    }
    async function loadNotes() {
        var api = await fsApi(); if (!api) return;
        var snap = await api.fs.getDocs(api.fs.collection(api.db, NOTES));
        state.notes = snap.docs.map(function (d) { var o = d.data(); o.id = d.id; return o; });
        state.notesLoaded = true;
        if (!state.notesSystem) state.notesSystem = noteSystems()[0] || "";
    }

    // ---------- الأوامر ----------
    window.openEms = async function () {
        showPage("emsPage");
        state.tab = "works"; state.all = false; state.day = today(); state.month = state.day.slice(0, 7);
        state.status = state.building = state.system = state.q = "";
        await reload();
        // اليوم بعده ما مرفوع: افتح آخر يوم مرفوع حتى لا تظهر صفحة فارغة
        if (!state.error && state.tab === "works" && state.day === today() && !state.rows.length && state.lastDay && state.lastDay < state.day) window.emsDay(state.lastDay);
    };
    window.emsSetTab = function (tab) { state.tab = tab; state.status = state.building = state.system = state.q = ""; if (tab !== "works") state.month = state.day.slice(0, 7); window.scrollTo(0, 0); return reload(); };
    window.emsDay = function (d) { if (!d) return; state.tab = "works"; state.day = d; state.month = d.slice(0, 7); state.all = false; state.status = ""; return reload(); };
    window.emsStep = function (n) {
        if (wantMonth()) { var a = at(state.month); a.setMonth(a.getMonth() + n); state.month = iso(a).slice(0, 7); if (state.tab === "works") state.day = state.month + "-01"; return reload(); }
        var d = at(state.day); d.setDate(d.getDate() + n); return window.emsDay(iso(d));
    };
    window.emsToday = function () { if (state.all || state.tab !== "works") { state.month = today().slice(0, 7); state.day = today(); return reload(); } return window.emsDay(today()); };
    window.emsAll = function (on) { state.all = on; state.month = state.day.slice(0, 7); return reload(); };
    window.emsStatusPick = function (k) { state.status = state.status === k ? "" : k; state.page = 1; renderResults(); };
    window.emsFilter = function () { state.building = val("emsBuilding"); state.system = val("emsSystem"); state.q = val("emsQ"); state.page = 1; renderResults(); };
    window.emsSort = function (k) { state.sort = k; renderResults(); };
    window.emsDir = function () { state.desc = !state.desc; renderResults(); };
    window.emsPer = function (n) { state.per = +n; state.page = 1; renderResults(); };
    window.emsGo = function (n) { state.page += n; renderResults(); };
    window.emsSetSystem = function (name) { state.notesSystem = name; renderAll(); };
    window.emsMenu = function (on) { var e = document.querySelector("#emsPage .ems-side"); if (e) e.classList.toggle("is-open", on); };
    function val(id) { var e = document.getElementById(id); return e ? e.value : ""; }

    function noteSystems() {
        var seen = {};
        state.notes.forEach(function (n) { if (n.system) seen[n.system] = 1; });
        return Object.keys(seen).sort(cmp);
    }

    // ---------- الواجهة ----------
    function sideHtml() {
        var it = function (i, t, fn, on) { return '<button type="button" class="ems-nav' + (on ? " is-on" : "") + '"' + (on ? ' aria-current="page"' : "") + ' onclick="emsMenu(false);' + fn + '">' + svg(i) + t + "</button>"; };
        var links = (can("buildings") ? it("home", "البنايات", "openHospitalBuildings()") : "") + (can("electricity") ? it("bolt", "الكهرباء", "openElectricity()") : "") + (can("purchases") ? it("cart", "المشتريات", "openPurchases()") : "");
        var who = document.getElementById("headerUserName"), name = who ? who.textContent.trim() : "";
        return '<div class="ems-shade" onclick="emsMenu(false)"></div><nav class="ems-side" aria-label="أقسام EMS"><div class="ems-logo">EMS</div><p>نظام إدارة المؤسسة</p>' +
            "<h6>سجل الأعمال</h6>" + it("cal", "سجل الأعمال اليومية", "emsSetTab('works')", state.tab !== "notes") + it("note", "ملاحظات المنظومات", "emsSetTab('notes')", state.tab === "notes") +
            (links ? "<h6>أقسام الموقع</h6>" + links : "") + "<h6>الرجوع</h6>" + it("back", "النظام", "openSystem()") + it("home", "الرئيسية", "goHome()") + (name ? '<div class="ems-who">' + esc(name) + "</div>" : "") + "</nav>";
    }
    function renderAll() {
        var host = document.getElementById("emsContent"); if (!host) return;
        var body;
        if (!authed()) body = '<p class="ems-muted">سجّل الدخول لعرض بيانات EMS.</p>';
        else if (state.loading) body = '<p class="ems-muted">جارٍ التحميل…</p>';
        else if (state.error) body = '<p class="ems-muted">تعذر تحميل البيانات. تأكد من الإنترنت وحاول مرة ثانية.</p><button type="button" class="ems-btn" onclick="emsRetry()">إعادة المحاولة</button>';
        else body = state.tab === "notes" ? notesHtml() : state.tab === "cal" ? calHtml() : state.tab === "stats" ? statsHtml() : '<div id="emsResults"></div>';
        var tabs = state.tab === "notes" ? "" : '<div class="ems-tabs" role="tablist">' + ["works", "cal", "stats", "nosys"].map(function (k) { return '<button type="button" role="tab" aria-selected="' + (state.tab === k) + '" class="ems-btn' + (state.tab === k ? " is-on" : "") + '" onclick="emsSetTab(\'' + k + "')\">" + TITLES[k] + "</button>"; }).join("") + "</div>";
        host.innerHTML = '<div class="ems">' + sideHtml() + '<div class="ems-main"><header class="ems-top"><button type="button" class="ems-back" onclick="openSystem()">' + svg("back") + 'رجوع</button><button type="button" class="ems-burger" aria-label="القائمة" onclick="emsMenu(true)">' + svg("menu") + "</button><h2>" + TITLES[state.tab] + "</h2><span>شركة نوافذ البناء</span></header>" +
            '<div class="ems-body">' + tabs + (authed() && state.tab !== "notes" ? barHtml() : "") + body + "</div></div></div>";
        if (document.getElementById("emsResults")) renderResults();
    }
    window.emsRetry = function () { return reload(); };

    function barHtml() {
        var month = wantMonth(), w = state.tab === "works", up = w && canUpload();
        var h = '<div class="ems-panel"><div class="ems-row"><button type="button" class="ems-btn" onclick="emsStep(-1)">' + (month ? "الشهر السابق" : "اليوم السابق") + "</button>" +
            (month ? '<b class="ems-day">' + monthName(state.month) + "</b>" : '<input type="date" id="emsDate" aria-label="التاريخ" value="' + state.day + '" onchange="emsDay(this.value)"><b class="ems-day">' + dayName(state.day) + "</b>") +
            '<button type="button" class="ems-btn" onclick="emsStep(1)">' + (month ? "الشهر التالي" : "اليوم التالي") + '</button><button type="button" class="ems-btn" onclick="emsToday()">' + (month ? "هذا الشهر" : "اليوم") + "</button>" +
            (w && !state.all ? '<button type="button" class="ems-btn is-on" onclick="emsReport()">' + svg("doc") + "التقرير اليومي</button>" : "") +
            (up ? '<button type="button" class="ems-btn" onclick="document.getElementById(\'emsFile\').click()">' + svg("up") + 'رفع ملف EMS</button><input type="file" id="emsFile" accept=".json,application/json" hidden onchange="emsUpload(this)">' : "") +
            (w ? '<label class="ems-check"><input type="checkbox"' + (state.all ? " checked" : "") + ' onchange="emsAll(this.checked)">عرض كل أيام الشهر</label>' : "") + "</div>";
        if (w || state.tab === "nosys") h += '<div class="ems-row"><input type="search" id="emsQ" placeholder="بحث" aria-label="بحث" value="' + esc(state.q) + '" oninput="emsFilter()"><select id="emsBuilding" aria-label="البناية" onchange="emsFilter()">' + options(distinct("building"), state.building, "كل البنايات") + "</select>" +
            (w ? '<select id="emsSystem" aria-label="المنظومة" onchange="emsFilter()">' + options(distinct("system"), state.system, "كل المنظومات") + "</select>" : "") + "</div>";
        return h + '<p class="ems-muted" id="emsUpMsg" role="status" hidden></p></div>';
    }
    // ---------- رفع ملف EMS (يدوي) ----------
    var EMS_WRITERS = ["yousif.altaee9@gmail.com", "ems-sync@nawafth.local"];
    function canUpload() {
        var u = (typeof currentUser !== "undefined" && currentUser) || (window.firebaseAuth && window.firebaseAuth.currentUser);
        var em = (window.permViewAsEmail && window.permViewAsEmail()) || (u && u.email ? String(u.email).toLowerCase() : "");
        return EMS_WRITERS.indexOf(em) !== -1 || !!(window.permIsAdmin && window.permIsAdmin());
    }
    function upMsg(t) { var e = document.getElementById("emsUpMsg"); if (e) { e.textContent = t; e.hidden = !t; } }

    // يبني الوثائق من محتوى الملف (دالة نقية للاختبار)
    function parseExport(text) {
        var d = JSON.parse(text);
        if (!d || d.source !== "EMS") throw new Error("هذا الملف ليس تصدير EMS");
        var w = Array.isArray(d.workEntries) ? d.workEntries : [];
        var n = Array.isArray(d.systemNotes) ? d.systemNotes : [];
        var ok = function (x) { return x && x.id && /^[A-Za-z0-9_-]+$/.test(String(x.id)); };
        return { works: w.filter(ok), notes: n.filter(ok), skipped: (w.length - w.filter(ok).length) + (n.length - n.filter(ok).length), exportedAt: d.exportedAt || "" };
    }
    window.emsParseExport = parseExport;

    window.emsUpload = async function (input) {
        var file = input && input.files && input.files[0];
        if (!file) return;
        try {
            if (!canUpload()) throw new Error("الرفع مسموح للمدير والمدير المساعد فقط");
            var data = parseExport(await file.text());
            var total = data.works.length + data.notes.length;
            if (!total) throw new Error("الملف لا يحتوي أعمالاً");
            var api = await fsApi(); if (!api) return;
            var fs = api.fs, u = window.firebaseAuth && window.firebaseAuth.currentUser;
            var by = u && u.email ? u.email : "";
            var jobs = [];
            data.works.forEach(function (x) { jobs.push([WORK, x]); });
            data.notes.forEach(function (x) { jobs.push([NOTES, x]); });
            var done = 0;
            for (var i = 0; i < jobs.length; i += 400) {
                var b = fs.writeBatch(api.db);
                jobs.slice(i, i + 400).forEach(function (j) {
                    var o = {}; for (var k in j[1]) if (k !== "id") o[k] = j[1][k];
                    o.importedAt = fs.serverTimestamp(); o.importedBy = by;
                    b.set(fs.doc(api.db, j[0], String(j[1].id)), o, { merge: true });
                });
                await b.commit();
                done += Math.min(400, jobs.length - i);
                upMsg("جارٍ الرفع… " + done + " / " + total);
            }
            msg("تم رفع " + data.works.length + " عمل و " + data.notes.length + " ملاحظة");
            upMsg("✅ رُفع " + data.works.length + " عمل و " + data.notes.length + " ملاحظة" + (data.skipped ? " (تجاهل " + data.skipped + " سجل بلا رقم صالح)" : ""));
            state.byDay = {}; state.byMonth = {}; state.lastDay = null; state.notesLoaded = false; await reload();
        } catch (e) {
            msg("فشل الرفع: " + (e && e.message ? e.message : e), "error");
            upMsg("❌ " + (e && e.message ? e.message : e));
        } finally { if (input) input.value = ""; }
    };

    function options(list, current, all) {
        return '<option value="">' + all + "</option>" + list.map(function (x) {
            return '<option value="' + esc(x) + '"' + (x === current ? " selected" : "") + ">" + esc(x) + "</option>";
        }).join("");
    }
    function distinct(key) {
        var seen = {};
        state.rows.forEach(function (r) { if (r[key]) seen[r[key]] = 1; });
        return Object.keys(seen).sort(cmp);
    }
    function matches(r) {
        if (state.building && r.building !== state.building) return false;
        if (state.system && r.system !== state.system) return false;
        if (state.q.trim()) {
            var hay = [r.details, r.building, r.floor, r.apartment, r.system, r.person, r.notes, r.accomplished, r.remaining, r.deferralReason, r.actionTaken, r.actionRequired].join(" ").toLowerCase();
            if (hay.indexOf(state.q.trim().toLowerCase()) < 0) return false;
        }
        return true;
    }
    function tally(list) { var c = {}; list.forEach(function (r) { var k = kind(r); c[k] = (c[k] || 0) + 1; }); return c; }
    function cards(list, pick) {
        var c = tally(list), l = [["", "عدد السجلات", list.length, ""], ["Completed", "مكتمل", c.Completed, "done"], ["PartiallyCompleted", "منجز جزئياً", c.PartiallyCompleted, "part"], ["InProgress", "جاري", c.InProgress, "prog"], ["Deferred", "مؤجل", c.Deferred, "defer"]];
        if (c.Cancelled) l.push(["Cancelled", "ملغى", c.Cancelled, "cancel"]);
        return '<div class="ems-cards">' + l.map(function (x) {
            var t = "<span>" + (pick || x[0] ? x[1] : "عدد الأعمال") + "</span><b>" + (x[2] || 0) + "</b>";
            return pick ? '<button type="button" class="ems-card ' + x[3] + (state.status === x[0] ? " is-on" : "") + '" aria-pressed="' + (state.status === x[0]) + '" onclick="emsStatusPick(\'' + x[0] + "')\">" + t + "</button>" : '<div class="ems-card ' + x[3] + '">' + t + "</div>";
        }).join("") + "</div>";
    }
    function badge(r) { var s = st(r); return '<span class="ems-badge ' + s.cls + '">' + esc(s.ar) + "</span>"; }
    function moved(r) { return r.deferUntil ? { d: r.deferUntil, t: "مؤجل إلى هذا اليوم" } : r.firstDate && r.firstDate < r.date ? { d: r.firstDate, t: since(days(r.firstDate, r.date)) } : null; }

    function visible() { return (state.tab === "nosys" ? unique(state.rows).filter(function (r) { return !r.system; }) : state.rows).filter(matches); }
    function renderResults() {
        var host = document.getElementById("emsResults"); if (!host) return;
        var found = visible(), list = sortRows(found.filter(function (r) { return !state.status || kind(r) === state.status; }), state.sort, state.desc);
        var pages = Math.max(1, Math.ceil(list.length / state.per)); state.page = Math.min(Math.max(1, state.page), pages);
        var part = list.slice((state.page - 1) * state.per, state.page * state.per); state.shown = part;
        var h = cards(found, true) + '<div class="ems-sort"><h3>' + (state.tab === "nosys" ? "أعمال " + monthName(state.month) + " بدون منظومة" : state.all ? "أعمال " + monthName(state.month) : "الأعمال المسجلة في هذا اليوم") + '</h3><label>ترتيب حسب <select onchange="emsSort(this.value)">' + SORTS.map(function (o) { return '<option value="' + o[0] + '"' + (state.sort === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + '</select></label><button type="button" class="ems-btn is-sq" aria-label="عكس الترتيب" onclick="emsDir()">' + (state.desc ? "▲" : "▼") + "</button></div>";
        if (!part.length) {
            var last = state.tab === "works" && !state.all && !state.rows.length && state.lastDay && state.lastDay !== state.day;
            host.innerHTML = h + '<div class="ems-empty"><p>' + (state.rows.length ? "ماكو أعمال بهذا البحث." : state.tab === "works" && !state.all ? "ماكو أعمال مرفوعة لهذا اليوم. ارفعها من برنامج EMS." : "ماكو أعمال بهذا الشهر.") + "</p>" + (last ? '<button type="button" class="ems-btn is-on" onclick="emsDay(\'' + state.lastDay + "')\">افتح آخر يوم مرفوع: " + state.lastDay + "</button>" : "") + "</div>"; return;
        }
        host.innerHTML = h + (state.tab === "works" && !state.all && state.day < today() && state.day === state.lastDay ? '<p class="ems-note">هذا آخر يوم مرفوع من برنامج EMS.</p>' : "") +
            '<div class="ems-wrap"><table class="ems-table"><thead><tr><th>التفاصيل</th><th>التاريخ</th><th>تاريخ الترحيل أو التأجيل</th><th>درجة الأهمية</th><th>البناية</th><th>المنظومة</th><th>الشخص المعني</th><th>الحالة</th></tr></thead><tbody>' + part.map(function (r, i) {
                var m = moved(r);
                return '<tr onclick="emsDetails(' + i + ')"><td class="ems-details"><button type="button">' + esc(r.details || "—") + '</button></td><td class="ems-date">' + fd(r.date) + "</td><td>" + (m ? '<span class="ems-moved">' + fd(m.d) + svg("carry") + "</span><small>" + m.t + "</small>" : "") + "</td><td>" + (PRIORITY[r.priority] ? '<span class="ems-badge p-' + r.priority + '">' + PRIORITY[r.priority] + "</span>" : "") + "</td><td>" + esc(place(r)) + "</td><td>" + esc(r.system) + "</td><td>" + esc(r.person) + "</td><td>" + badge(r) + "</td></tr>";
            }).join("") + '</tbody></table><div class="ems-list">' + part.map(function (r, i) {
                var m = moved(r), sub = [state.all || state.tab === "nosys" ? fd(r.date) : "", place(r), r.system, r.person, m ? (r.deferUntil ? "مؤجل إلى " + fd(m.d) : "مرحّل من " + fd(m.d) + " (" + m.t + ")") : "", r.priority === "High" || r.priority === "Urgent" ? "أهمية " + PRIORITY[r.priority] : ""].filter(Boolean).join(" · ");
                return '<button type="button" onclick="emsDetails(' + i + ')"><span><b>' + esc(r.details || "—") + "</b>" + badge(r) + "</span>" + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</button>";
            }).join("") + '</div><footer class="ems-foot"><span>صفحة ' + state.page + " من " + pages + " — " + list.length + " نتيجة</span>" + (pages > 1 ? '<span class="ems-row"><button type="button" class="ems-btn" ' + (state.page < 2 ? "disabled " : "") + 'onclick="emsGo(-1)">السابق</button><button type="button" class="ems-btn" ' + (state.page >= pages ? "disabled " : "") + 'onclick="emsGo(1)">التالي</button></span>' : "") +
            '<label>لكل صفحة <select onchange="emsPer(this.value)">' + [50, 100, 200].map(function (n) { return "<option" + (n === state.per ? " selected" : "") + ">" + n + "</option>"; }).join("") + "</select></label></footer></div>";
    }

    function calHtml() {
        var m = state.month, n = new Date(+m.slice(0, 4), +m.slice(5), 0).getDate(), first = at(m).getDay(), by = {}, h = "", t = today();
        state.rows.forEach(function (r) { (by[r.date] = by[r.date] || []).push(r); });
        DAYS.forEach(function (d) { h += '<b class="ems-wd">' + d + "</b>"; });
        for (var i = 0; i < first; i++) h += "<i></i>";
        for (var d = 1; d <= n; d++) {
            var x = m + "-" + String(d).padStart(2, "0"), l = by[x] || [], c = tally(l);
            h += '<button type="button" class="' + (x === t ? "is-now" : "") + (l.length ? "" : " is-none") + '" aria-label="' + dayName(x) + " " + x + "، " + l.length + ' عمل" onclick="emsDay(\'' + x + "')\"><b>" + d + "</b>" + (l.length ? "<span>" + l.length + " عمل</span>" + (c.Completed ? '<small class="done">' + c.Completed + " مكتمل</small>" : "") : "") + "</button>";
        }
        return '<div class="ems-cal">' + h + "</div>";
    }
    function statsHtml() {
        var list = unique(state.rows); if (!list.length) return '<div class="ems-empty"><p>ماكو أعمال بهذا الشهر.</p></div>';
        var box = function (title, key) {
            var c = {}, none = 0; list.forEach(function (r) { if (r[key]) c[r[key]] = (c[r[key]] || 0) + 1; else none++; });
            var l = Object.keys(c).sort(function (a, b) { return c[b] - c[a] || cmp(a, b); }), top = l.length ? c[l[0]] : 1;
            return '<section class="ems-box"><h3>' + title + "</h3>" + (l.length ? l.slice(0, 10).map(function (k) { return '<div class="ems-stat"><span>' + esc(k) + "</span><b>" + c[k] + '</b><i style="width:' + Math.max(2, c[k] / top * 100) + '%"></i></div>'; }).join("") : "") + (l.length > 10 ? "<small>و" + (l.length - 10) + " غيرها</small>" : "") + (none ? "<small>" + none + " عمل بلا تحديد</small>" : "") + "</section>";
        };
        return cards(list, false) + '<p class="ems-muted">العمل المرحّل لعدة أيام ينحسب مرة وحدة، بآخر حالة إله.</p><div class="ems-boxes">' + box("حسب المنظومة", "system") + box("حسب البناية", "building") + box("حسب الشخص المعني", "person") + "</div>";
    }

    // التقرير اليومي: ملف PDF (بالموبايل يفتح المشاركة)
    window.emsReport = function () {
        var l = sortRows(state.rows, "", false); if (!l.length) { msg("ماكو أعمال بهذا اليوم.", "error"); return; }
        var c = tally(l), sum = ["عدد السجلات " + l.length].concat(["Completed", "PartiallyCompleted", "InProgress", "Deferred", "Cancelled"].filter(function (k) { return c[k]; }).map(function (k) { return STATUS[k].ar + " " + c[k]; })).join("، ");
        return window.ReportKit.pdf({ title: "التقرير اليومي — سجل الأعمال", subtitle: dayName(state.day) + " " + state.day + "، " + sum, sections: [{ heading: "الأعمال", columns: ["ت", "التفاصيل", "البناية", "المنظومة", "الشخص المعني", "مرحّل من", "الحالة"], rows: l.map(function (r, i) { return [i + 1, r.details || "", place(r), r.system || "", r.person || "", r.firstDate && r.firstDate < r.date ? r.firstDate : "", st(r).ar]; }) }] }, "تقرير الأعمال اليومي " + state.day)
            .catch(function (e) { console.error(e); msg("تعذر إنشاء ملف PDF", "error"); });
    };

    window.emsDetails = function (i) {
        var r = state.shown[i];
        if (!r) return;
        var s = st(r);
        var fields = [
            ["التفاصيل", r.details], ["التاريخ", fd(r.date)],
            ["بدأ بتاريخ", r.firstDate && r.firstDate !== r.date ? fd(r.firstDate) : ""],
            ["الحالة", s.ar], ["الأولوية", PRIORITY[r.priority] || ""],
            ["البناية", r.building], ["الطابق", r.floor], ["رقم الشقة", r.apartment],
            ["المنظومة", r.system], ["الشخص المعني", r.person],
            ["المنجز", r.accomplished], ["المتبقي", r.remaining],
            ["الإجراء المتخذ", r.actionTaken], ["الإجراء المطلوب", r.actionRequired],
            ["مؤجل إلى", r.deferUntil ? fd(r.deferUntil) : ""], ["سبب التأجيل", r.deferralReason],
            ["ملاحظات", r.notes], ["أضافه", r.createdBy]
        ].filter(function (f) { return f[1]; });
        var html = fields.map(function (f) { return '<div class="ems-field"><span>' + f[0] + "</span><div>" + esc(f[1]) + "</div></div>"; }).join("");
        var m = document.createElement("div");
        m.className = "ems-modal"; m.id = "emsModal";
        m.innerHTML = '<div class="ems-modal-box"><div class="ems-modal-head"><b>تفاصيل العمل</b>' +
            '<button type="button" class="ems-x" onclick="emsCloseModal()">✕</button></div>' + html + "</div>";
        m.addEventListener("click", function (e) { if (e.target === m) window.emsCloseModal(); });
        document.body.appendChild(m);
    };
    window.emsCloseModal = function () { var m = document.getElementById("emsModal"); if (m) m.remove(); };

    function notesHtml() {
        var names = noteSystems(); if (!names.length) return '<div class="ems-empty"><p>لا توجد ملاحظات بعد.</p></div>';
        var list = state.notes.filter(function (n) { return n.system === state.notesSystem; }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
        return '<div class="ems-tabs">' + names.map(function (n) { return '<button type="button" class="ems-btn' + (n === state.notesSystem ? " is-on" : "") + '" data-s="' + esc(n) + '" onclick="emsSetSystem(this.dataset.s)">' + esc(n) + "</button>"; }).join("") + "</div>" +
            (list.map(function (n) { return '<article class="ems-box"><small>' + fd(n.date) + "</small><p>" + esc(n.text) + "</p></article>"; }).join("") || '<p class="ems-muted">لا توجد ملاحظات لهذه المنظومة.</p>');
    }
})();
