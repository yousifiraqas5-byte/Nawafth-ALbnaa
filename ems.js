/* ============================================================
 * ems.js — قسم «أعمال EMS»: عرض (للقراءة فقط) لسجل الأعمال اليومية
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
        Deferred: { ar: "مؤجل", cls: "defer" }
    };
    var PRIORITY = { Low: "منخفضة", Normal: "عادية", High: "عالية", Urgent: "عاجلة" };

    var state = {
        tab: "works",
        from: "", to: "",
        status: "", building: "", system: "", q: "",
        rows: [], shown: [],
        notes: [], notesSystem: "",
        loaded: false, loading: false, notesLoaded: false,
        error: ""
    };

    // ---------- أدوات ----------
    function esc(t) {
        return String(t === null || t === undefined ? "" : t).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }
    function iso(d) {
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }
    function fd(s) { return s ? String(s).split("-").reverse().join("-") : "—"; }
    function authed() { return typeof isAuthed === "function" && isAuthed(); }
    function msg(m, type) { if (typeof showMessage === "function") showMessage(m, type || "success"); }
    function cmp(a, b) { return String(a || "").localeCompare(String(b || ""), "ar", { numeric: true }); }
    function st(r) { return STATUS[r.status] || { ar: r.status || "—", cls: "prog" }; }
    function days(from, to) { return Math.round((new Date(to + "T00:00:00") - new Date(from + "T00:00:00")) / 86400000); }

    function setRange(kind) {
        var t = new Date(), f = new Date();
        if (kind === "week") f.setDate(f.getDate() - 6);
        else if (kind === "month") f = new Date(t.getFullYear(), t.getMonth(), 1);
        else if (kind === "year") f = new Date(t.getFullYear(), 0, 1);
        state.from = iso(f); state.to = iso(t);
    }

    async function fsApi() {
        var db = window.firebaseDb;
        if (!db) { msg("حدث خطأ في الاتصال بقاعدة البيانات", "error"); return null; }
        return { db: db, fs: await import(FS_URL) };
    }

    // ---------- التحميل ----------
    async function loadWorks() {
        if (!authed()) { state.loaded = false; state.error = "login"; return; }
        var api = await fsApi(); if (!api) return;
        state.loading = true; state.error = "";
        renderAll();
        try {
            var fs = api.fs;
            var q = fs.query(fs.collection(api.db, WORK), fs.where("date", ">=", state.from), fs.where("date", "<=", state.to));
            var snap = await fs.getDocs(q);
            state.rows = snap.docs.map(function (d) { var o = d.data(); o.id = d.id; return o; });
            state.loaded = true;
        } catch (err) {
            console.error(err);
            state.loaded = false; state.error = String((err && err.message) || err);
        }
        state.loading = false;
    }

    async function loadNotes() {
        if (!authed()) return;
        var api = await fsApi(); if (!api) return;
        try {
            var snap = await api.fs.getDocs(api.fs.collection(api.db, NOTES));
            state.notes = snap.docs.map(function (d) { var o = d.data(); o.id = d.id; return o; });
            state.notesLoaded = true;
            if (!state.notesSystem) {
                var names = noteSystems();
                state.notesSystem = names[0] || "";
            }
        } catch (err) {
            console.error(err);
            state.error = String((err && err.message) || err);
        }
    }

    // ---------- الصفحة ----------
    window.openEms = async function () {
        showPage("emsPage");
        if (!state.from) setRange("week");
        state.tab = "works";
        await loadWorks();
        renderAll();
    };

    window.emsSetTab = async function (tab) {
        state.tab = tab;
        if (tab === "notes" && !state.notesLoaded) { renderAll(); await loadNotes(); }
        renderAll();
    };

    window.emsRange = async function (kind) { setRange(kind); await loadWorks(); renderAll(); };

    window.emsDates = async function () {
        var f = document.getElementById("emsFrom"), t = document.getElementById("emsTo");
        if (!f || !t || !f.value || !t.value) return;
        state.from = f.value <= t.value ? f.value : t.value;
        state.to = f.value <= t.value ? t.value : f.value;
        await loadWorks(); renderAll();
    };

    window.emsFilter = function () {
        state.status = val("emsStatus"); state.building = val("emsBuilding"); state.system = val("emsSystem"); state.q = val("emsQ");
        renderResults();
    };
    function val(id) { var e = document.getElementById(id); return e ? e.value : ""; }

    window.emsSetSystem = function (name) { state.notesSystem = name; renderAll(); };

    function noteSystems() {
        var seen = {};
        state.notes.forEach(function (n) { if (n.system) seen[n.system] = 1; });
        return Object.keys(seen).sort(cmp);
    }

    function renderAll() {
        var host = document.getElementById("emsContent");
        if (!host) return;
        var tabs = '<div class="ems-tabs">' +
            '<button type="button" class="ems-tab' + (state.tab === "works" ? " is-active" : "") + '" onclick="emsSetTab(\'works\')">📋 سجل الأعمال</button>' +
            '<button type="button" class="ems-tab' + (state.tab === "notes" ? " is-active" : "") + '" onclick="emsSetTab(\'notes\')">📝 ملاحظات المنظومات</button>' +
            "</div>";

        if (!authed()) {
            host.innerHTML = tabs + '<p class="ems-muted">سجّل الدخول لعرض بيانات EMS.</p>';
            return;
        }
        if (state.tab === "notes") { host.innerHTML = tabs + uploadHtml() + notesHtml(); return; }

        if (!state.loaded) {
            var text = state.loading ? "جارٍ التحميل…"
                : state.error ? "تعذر تحميل البيانات." + (/permission/i.test(state.error)
                    ? " السبب: قواعد Firestore لم تُنشر بعد لمجموعتي emsWorkLog و emsSystemNotes (الصق firestore.rules المحدّث في Firebase Console ثم اضغط نشر)."
                    : " (" + esc(state.error) + ")") : "";
            host.innerHTML = tabs + '<p class="ems-muted">' + text + "</p>" +
                (state.error ? '<button type="button" class="ems-btn is-secondary" onclick="openEms()">إعادة المحاولة</button>' : "");
            return;
        }

        host.innerHTML = tabs + uploadHtml() + barHtml() + '<div id="emsResults"></div>';
        renderResults();
    }

    // ---------- رفع ملف EMS (يدوي) ----------
    var EMS_WRITERS = ["yousif.altaee9@gmail.com", "ems-sync@nawafth.local"];
    function canUpload() {
        var u = (typeof currentUser !== "undefined" && currentUser) || (window.firebaseAuth && window.firebaseAuth.currentUser);
        var em = (window.permViewAsEmail && window.permViewAsEmail()) || (u && u.email ? String(u.email).toLowerCase() : "");
        return EMS_WRITERS.indexOf(em) !== -1 || !!(window.permIsAdmin && window.permIsAdmin());
    }
    function uploadHtml() {
        if (!canUpload()) return "";
        return '<div class="ems-upload">' +
            '<button type="button" class="ems-btn" onclick="document.getElementById(\'emsFile\').click()">📤 رفع ملف EMS</button>' +
            '<input type="file" id="emsFile" accept=".json,application/json" style="display:none" onchange="emsUpload(this)">' +
            '<span class="ems-muted" id="emsUpMsg">من برنامج EMS: سجل الأعمال ← تصدير، ثم ارفع الملف هنا. الرفع المتكرر يحدّث ولا يكرر.</span></div>';
    }
    function upMsg(t) { var e = document.getElementById("emsUpMsg"); if (e) e.textContent = t; }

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
            await loadWorks(); await loadNotes(); renderAll();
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

    function barHtml() {
        var statusOpts = '<option value="">كل الحالات</option>' + ["InProgress", "Completed", "PartiallyCompleted", "Deferred"].map(function (k) {
            return '<option value="' + k + '"' + (state.status === k ? " selected" : "") + ">" + STATUS[k].ar + "</option>";
        }).join("");
        return '<div class="ems-filters">' +
            '<label>من <input type="date" id="emsFrom" value="' + esc(state.from) + '" onchange="emsDates()"></label>' +
            '<label>إلى <input type="date" id="emsTo" value="' + esc(state.to) + '" onchange="emsDates()"></label>' +
            '<span class="ems-quick"><button type="button" class="ems-btn is-secondary" onclick="emsRange(\'week\')">7 أيام</button>' +
            '<button type="button" class="ems-btn is-secondary" onclick="emsRange(\'month\')">هذا الشهر</button>' +
            '<button type="button" class="ems-btn is-secondary" onclick="emsRange(\'year\')">هذه السنة</button></span>' +
            '<select id="emsStatus" onchange="emsFilter()">' + statusOpts + "</select>" +
            '<select id="emsBuilding" onchange="emsFilter()">' + options(distinct("building"), state.building, "كل البنايات") + "</select>" +
            '<select id="emsSystem" onchange="emsFilter()">' + options(distinct("system"), state.system, "كل المنظومات") + "</select>" +
            '<input type="search" id="emsQ" placeholder="بحث…" value="' + esc(state.q) + '" oninput="emsFilter()">' +
            "</div>";
    }

    function matches(r) {
        if (state.status) {
            var s = state.status;
            var ok = r.status === s || (s === "InProgress" && r.status === "NotStarted");
            if (!ok) return false;
        }
        if (state.building && r.building !== state.building) return false;
        if (state.system && r.system !== state.system) return false;
        if (state.q) {
            var hay = [r.details, r.building, r.floor, r.apartment, r.system, r.person, r.notes, r.accomplished, r.remaining, r.deferralReason, r.actionTaken, r.actionRequired]
                .join(" ").toLowerCase();
            if (hay.indexOf(state.q.trim().toLowerCase()) < 0) return false;
        }
        return true;
    }

    function renderResults() {
        var host = document.getElementById("emsResults");
        if (!host) return;
        var list = state.rows.filter(matches).sort(function (a, b) {
            return a.date < b.date ? 1 : a.date > b.date ? -1 : cmp(a.building, b.building);
        });
        state.shown = list;
        var c = { Completed: 0, InProgress: 0, PartiallyCompleted: 0, Deferred: 0 };
        list.forEach(function (r) { var k = r.status === "NotStarted" ? "InProgress" : r.status; if (c[k] !== undefined) c[k]++; });
        var chips = '<div class="ems-chips">' +
            chip(list.length, "الأعمال", "") + chip(c.Completed, "مكتمل", "done") + chip(c.InProgress, "جاري", "prog") +
            chip(c.PartiallyCompleted, "منجز جزئياً", "part") + chip(c.Deferred, "مؤجل", "defer") + "</div>";

        if (!list.length) { host.innerHTML = chips + '<p class="ems-muted">لا توجد أعمال بهذه الفلاتر في الفترة المختارة.</p>'; return; }

        var rows = list.map(function (r, i) {
            var s = st(r);
            var place = [r.building, r.floor, r.apartment ? "شقة " + r.apartment : ""].filter(Boolean).join(" • ");
            var carried = r.firstDate && r.firstDate !== r.date ? '<div class="ems-sub">منقول من ' + fd(r.firstDate) + " (منذ " + days(r.firstDate, r.date) + " يوم)</div>" : "";
            return '<tr onclick="emsDetails(' + i + ')">' +
                '<td class="ems-details">' + esc(r.details || "—") + carried + "</td>" +
                "<td>" + fd(r.date) + "</td>" +
                "<td>" + esc(place || "—") + "</td>" +
                "<td>" + esc(r.system || "—") + "</td>" +
                "<td>" + esc(r.person || "—") + "</td>" +
                '<td><span class="ems-badge ' + s.cls + '">' + esc(s.ar) + "</span></td>" +
                "<td>" + esc(PRIORITY[r.priority] || "—") + "</td></tr>";
        }).join("");
        host.innerHTML = chips + '<div class="ems-wrap"><table class="ems-table"><thead><tr>' +
            "<th>التفاصيل</th><th>التاريخ</th><th>الموقع</th><th>المنظومة</th><th>الشخص المعني</th><th>الحالة</th><th>الأولوية</th>" +
            "</tr></thead><tbody>" + rows + "</tbody></table></div>" +
            '<p class="ems-muted">اضغط على أي عمل لعرض تفاصيله الكاملة. البيانات للعرض فقط وتأتي من برنامج EMS.</p>';
    }
    function chip(n, label, cls) {
        return '<div class="ems-chip ' + cls + '"><b>' + n + "</b><span>" + label + "</span></div>";
    }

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
        if (!state.notesLoaded) return '<p class="ems-muted">' + (state.error ? "تعذر تحميل الملاحظات: " + esc(state.error) : "جارٍ التحميل…") + "</p>";
        var names = noteSystems();
        if (!names.length) return '<p class="ems-muted">لا توجد ملاحظات بعد.</p>';
        var pills = names.map(function (n) {
            return '<button type="button" class="ems-tab' + (n === state.notesSystem ? " is-active" : "") + '" data-s="' + esc(n) + '" onclick="emsSetSystem(this.dataset.s)">' + esc(n) + "</button>";
        }).join("");
        var list = state.notes.filter(function (n) { return n.system === state.notesSystem; })
            .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
        var items = list.map(function (n) {
            return '<div class="ems-note"><div class="ems-sub">' + fd(n.date) + "</div><div>" + esc(n.text) + "</div></div>";
        }).join("");
        return '<div class="ems-tabs">' + pills + "</div>" + (items || '<p class="ems-muted">لا توجد ملاحظات لهذه المنظومة.</p>');
    }
})();
