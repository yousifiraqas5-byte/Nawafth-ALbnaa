/* ============================================================
 * tasks-ui.js — واجهة لوحة المهام (تعمل داخل قسم المهام الحالي، بنفس مجموعة tasks)
 * تعتمد على دوال script.js العامة: tasksCache, currentEngineer, getTasks, getFirestoreDB,
 * requireLoginForWrite, showMessage, notify, escapeHTML + المنطق في tasks-calc.js.
 * ============================================================ */
(function () {
    "use strict";

    var FS = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
    var C = window.TasksCalc;
    var state = { tab: "all", q: "", priority: "", sort: "created", dir: "desc", engineer: null };
    var menuFor = null;

    function esc(t) { return typeof escapeHTML === "function" ? escapeHTML(t) : String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
    function msg(m, t) { if (typeof showMessage === "function") showMessage(m, t || "success"); }
    function today() { return C.isoOf(Date.now()); }
    function list() { return typeof tasksCache !== "undefined" ? tasksCache : []; }
    function mine() { var e = typeof currentEngineer !== "undefined" ? currentEngineer : ""; return list().filter(function (t) { return t.engineer === e; }); }
    function byId(id) { return list().filter(function (t) { return t.id === id; })[0]; }
    function who() { var u = window.firebaseAuth && window.firebaseAuth.currentUser; return u && u.email ? u.email : ""; }
    // اسم المنفّذ في السجل: الاسم الذي حدّده المدير لهذا الحساب، وإلا البريد
    function whoName() { try { var n = window.permDisplayName && window.permDisplayName(); if (n) return n; } catch (e) {} return who(); }
    function whoUid() { var u = window.firebaseAuth && window.firebaseAuth.currentUser; return u ? u.uid : ""; }
    function canEdit() { return typeof window.permCan === "function" ? !!window.permCan("tasks", "edit") : true; }
    // ---------- ربط المهندسين بالحسابات ----------
    // settings/taskEngineers = { map: { "م. نور": "email@..." } }. قبل إنشاء هذا الربط يبقى السلوك القديم.
    // بعد إنشائه: لا ينفّذ إجراءات على مهام مهندس إلا حسابه المربوط أو المدير.
    var engMap = null;
    function myEmail() { var va = window.permViewAsEmail && window.permViewAsEmail(); if (va) return va; var u = window.firebaseAuth && window.firebaseAuth.currentUser; return u && u.email ? String(u.email).trim().toLowerCase() : ""; }
    function isAdminUser() { return typeof window.permIsAdmin === "function" && !!window.permIsAdmin(); }
    function mayAct(t) {
        if (!t) return false;
        return C.canActOn(engMap, myEmail(), isAdminUser(), t.engineer);
    }
    function denied(t) {
        if (mayAct(t)) return false;
        var e = engMap && engMap[t.engineer];
        msg("⛔ لا يمكنك التغيير على مهمة مهندس آخر — هذه المهمة مسندة إلى " + t.engineer + (e ? "" : " (غير مربوط بحساب)") + "، والإجراءات عليها له أو للإدارة فقط", "error");
        return true;
    }
    function fmtAt(ms) { return ms ? new Date(ms).toLocaleString("ar-IQ", { dateStyle: "short", timeStyle: "short" }) : ""; }
    function el(id) { return document.getElementById(id); }
    function guard(fn, action) { return typeof requireLoginForWrite === "function" ? requireLoginForWrite(fn, "tasks", action) : true; }

    // ---------- الإحصائيات ----------
    var STAT_DEFS = [
        ["total", "إجمالي المهام", "all", "st-total"], ["pending", "مفتوحة", "pending", "st-pending"],
        ["completed", "مكتملة", "completed", "st-done"], ["overdue", "متأخرة", "overdue", "st-late"], ["deferred", "مؤجلة", "deferred", "st-defer"]
    ];
    function statsHtml(s, clickable) {
        return '<div class="tu-stats">' + STAT_DEFS.map(function (d) {
            return '<' + (clickable ? 'button type="button" data-tab="' + d[2] + '"' : "div") + ' class="tu-stat ' + d[3] + '"><b>' + s[d[0]] + "</b><span>" + d[1] + "</span></" + (clickable ? "button" : "div") + ">";
        }).join("") + "</div>";
    }
    function renderOverall() {
        var host = el("tuOverall"); if (!host) return;
        host.innerHTML = '<div class="tu-over-t">إحصائيات كل المهام</div>' + statsHtml(C.stats(list(), today()), false) +
            (isAdminUser() ? '<button type="button" class="tu-link-eng" data-link-eng>🔗 ربط المهندسين بالحسابات' + (engMap === null ? " (غير مفعّل بعد)" : "") + "</button>" : "");
        var lb = host.querySelector("[data-link-eng]"); if (lb) lb.addEventListener("click", linkDialog);
        startLive();
    }

    // نافذة المدير: لكل مهندس حساب (بريد) واحد
    async function linkDialog() {
        if (!isAdminUser()) { msg("هذه الميزة للمدير فقط", "error"); return; }
        var db = typeof getFirestoreDB === "function" ? getFirestoreDB() : window.firebaseDb;
        if (!db) return;
        var users = [];
        try {
            var fs = await import(FS);
            var snap = await fs.getDocs(fs.collection(db, "users"));
            snap.forEach(function (d) { var v = d.data() || {}; if (v.email) users.push({ email: String(v.email).trim().toLowerCase(), name: v.displayName || v.name || "" }); });
        } catch (e) { msg("تعذر تحميل المستخدمين: " + (e.code || e.message || "خطأ"), "error"); return; }
        users.sort(function (a, b) { return a.email.localeCompare(b.email); });
        var engs = typeof ENGINEERS !== "undefined" ? ENGINEERS : [];
        var cur = engMap || {};
        var rows = engs.map(function (n, i) {
            return '<div class="tu-lr"><b>' + esc(n) + '</b><select data-eng="' + i + '"><option value="">— بدون ربط —</option>' +
                users.map(function (u) { return '<option value="' + esc(u.email) + '"' + (String(cur[n] || "").toLowerCase() === u.email ? " selected" : "") + ">" + esc(u.email) + "</option>"; }).join("") + "</select></div>";
        }).join("");
        var o = modal("ربط المهندسين بالحسابات",
            '<p class="tu-p">بعد الحفظ: كل مهندس يؤشّر وينفّذ إجراءات على مهامه فقط. المهندس غير المربوط لا ينفّذ عليه أحد غير المدير. المهندس يجب أن يكون سجّل الدخول للموقع مرة واحدة ليظهر بريده.</p>' + rows,
            '<button type="button" class="tu-btn" id="tuLSave">حفظ الربط</button><button type="button" class="tu-btn tu-ghost" data-x>إلغاء</button>');
        o.querySelector("#tuLSave").addEventListener("click", async function () {
            var map = {}, used = {}, dup = "";
            o.querySelectorAll("select[data-eng]").forEach(function (sel) {
                var n = engs[+sel.getAttribute("data-eng")], v = sel.value;
                if (!v) return;
                if (used[v]) dup = v; used[v] = true; map[n] = v;
            });
            if (dup) { msg("نفس الحساب مربوط بأكثر من مهندس: " + dup, "error"); return; }
            this.disabled = true;
            try {
                var fs2 = await import(FS);
                await fs2.setDoc(fs2.doc(db, "settings", "taskEngineers"), { map: map, updatedBy: myEmail(), updatedAt: fs2.serverTimestamp() });
                try { if (window.ActivityLog) window.ActivityLog.log("tasks", "edit", "تحديث ربط المهندسين بالحسابات"); } catch (e) {}
                closeModal(); msg("تم حفظ ربط المهندسين");
            } catch (err) { this.disabled = false; msg("تعذر الحفظ: " + (err.code || err.message || "خطأ"), "error"); }
        });
    }

    // ---------- الهيكل (يُبنى مرة واحدة) ----------
    function shell() {
        var root = el("tuRoot"); if (!root) return null;
        if (el("tuBoard")) return root;
        root.innerHTML =
            '<div id="tuStats"></div>' +
            '<div class="tu-tabs" id="tuTabs"></div>' +
            '<div class="tu-tools">' +
            '<input type="search" id="tuSearch" placeholder="🔍 بحث في المهام…" autocomplete="off">' +
            '<select id="tuStatus" title="تصفية حسب الحالة"><option value="all">كل الحالات</option><option value="pending">مفتوحة</option><option value="deferred">مؤجلة</option><option value="overdue">متأخرة</option><option value="completed">مكتملة</option><option value="inquiry">بانتظار جواب م. زيد</option></select>' +
            '<select id="tuPrio" title="تصفية حسب الأولوية"><option value="">كل الأولويات</option><option value="high">عالية</option><option value="medium">متوسطة</option><option value="low">منخفضة</option></select>' +
            '<select id="tuSort" title="ترتيب حسب"><option value="created">ترتيب: تاريخ الإضافة</option><option value="due">ترتيب: موعد الإنجاز</option></select>' +
            '<button type="button" id="tuDir" class="tu-dir" title="اتجاه الترتيب"></button>' +
            "</div>" +
            '<div id="tuBoard"></div>';
        el("tuSearch").addEventListener("input", function () { state.q = this.value; renderBoard(); });
        el("tuStatus").addEventListener("change", function () { state.tab = this.value; renderAll(); });
        el("tuPrio").addEventListener("change", function () { state.priority = this.value; renderBoard(); });
        el("tuSort").addEventListener("change", function () { state.sort = this.value; renderBoard(); });
        el("tuDir").addEventListener("click", function () { state.dir = state.dir === "desc" ? "asc" : "desc"; syncTools(); renderBoard(); });
        root.addEventListener("click", onClick);
        return root;
    }

    function syncTools() {
        var d = el("tuDir");
        if (d) d.textContent = state.dir === "desc" ? "⬇ الأحدث أولاً" : "⬆ الأقدم أولاً";
        var s = el("tuStatus"); if (s) s.value = state.tab;
    }

    var TAB_DEFS = [["all", "جميع المهام"], ["pending", "المفتوحة"], ["completed", "المكتملة"], ["deferred", "المؤجلة"], ["overdue", "المتأخرة"], ["inquiry", "استفسار " + C.INQUIRY_TARGET.name]];

    function renderAll() {
        if (!shell()) return;
        var all = mine(), t = today();
        el("tuStats").innerHTML = statsHtml(C.stats(all, t), true);
        var cn = C.counts(all, t);
        el("tuTabs").innerHTML = TAB_DEFS.map(function (d) {
            return '<button type="button" data-tab="' + d[0] + '" class="tu-tab' + (state.tab === d[0] ? " is-active" : "") + (d[0] === "overdue" && cn.overdue ? " has-late" : "") + '">' + d[1] + ' <i>' + cn[d[0]] + "</i></button>";
        }).join("");
        syncTools();
        renderBoard();
    }

    // ---------- البطاقات ----------
    function cardHtml(task, t) {
        var st = C.status(task), od = C.isOverdue(task, t), p = C.prio(task), now = Date.now();
        var created = C.toMs(task.createdAt), days = C.daysSince(task, now);
        var ago = days === 0 ? "اليوم" : days === 1 ? "منذ يوم" : "منذ " + days + " يوم";
        var meta = '<span title="تاريخ الإضافة">📅 ' + (created ? C.fmtMs(created) : "—") + "</span><span>" + ago + "</span>";
        if (task.dueDate) meta += '<span class="' + (od ? "tu-late-t" : "") + '" title="موعد الإنجاز">⏰ ' + C.fmtDate(task.dueDate) + (od ? " (متأخرة " + C.overdueDays(task, t) + " يوم)" : "") + "</span>";
        if (st === "deferred" && task.deferredUntil) meta += "<span>⏸ إلى " + C.fmtDate(task.deferredUntil) + "</span>";
        if (st === "completed") { var d = C.toMs(task.completedAt); if (d) meta += "<span>✔ أُنجزت " + C.fmtMs(d) + "</span>"; }
        if (task.partialRemaining && st !== "completed") meta += '<span class="tu-inq" title="' + esc("تم: " + (task.partialDone || "")) + '">🟡 المتبقي: ' + esc(task.partialRemaining) + "</span>";
        if (task.inquiryOpen === true && st !== "completed") meta += '<span class="tu-inq" title="' + esc(task.inquiryText || "") + '">❓ بانتظار جواب ' + esc(C.INQUIRY_TARGET.name) + "</span>";
        var w = C.wf(task);
        var stCls = od ? "overdue" : st === "deferred" ? "deferred" : w, stTxt = od ? C.STATUS_LABEL.overdue : st === "deferred" ? C.STATUS_LABEL.deferred : C.WF_LABEL[w];
        var lu = C.lastUpdate(task);
        var luHtml = lu && lu.at ? '<div class="tu-last" title="آخر تحديث">🕒 آخر تحديث: ' + esc(lu.by || "—") + " · " + fmtAt(lu.at) + "</div>" : "";
        return '<article class="tu-card tu-p-' + p + (od ? " is-overdue" : "") + (st === "completed" ? " is-done" : "") + (task.pinned ? " is-pinned" : "") + '" data-id="' + esc(task.id) + '">' +
            '<button type="button" class="tu-check" data-act="toggle" title="' + (st === "completed" ? "إرجاع للتنفيذ" : "تم الإنجاز") + '" aria-label="إنجاز">' + (st === "completed" ? "✔" : "") + "</button>" +
            '<div class="tu-body" data-act="open" role="button" tabindex="0" title="فتح المهمة"><div class="tu-title">' + (task.pinned ? '<span class="tu-pin" title="مثبّتة">📌</span> ' : "") + esc(task.text) + '</div><div class="tu-meta">' + meta + "</div>" + luHtml + "</div>" +
            '<div class="tu-chips"><span class="tu-chip s-' + stCls + '">' + stTxt + '</span><span class="tu-chip p-' + p + '">' + C.PRIORITY_LABEL[p] + "</span></div>" +
            '<button type="button" class="tu-more" data-act="menu" aria-label="خيارات المهمة" title="خيارات">⋮</button></article>';
    }

    function renderBoard() {
        var host = el("tuBoard"); if (!host) return;
        var t = today();
        var rows = C.sort(C.filter(mine(), { tab: state.tab, q: state.q, priority: state.priority }, t), { sort: state.sort, dir: state.dir });
        if (!rows.length) {
            var none = mine().length === 0 ? ["📋", "لا توجد مهام", "اضغط «إضافة مهمة» لإنشاء مهمة جديدة"] :
                state.tab === "completed" ? ["✅", "لا توجد مهام مكتملة", "المهام المكتملة ستظهر هنا"] : ["🔎", "لا توجد نتائج", "غيّر التبويب أو البحث أو التصفية"];
            host.innerHTML = '<div class="tu-empty"><div>' + none[0] + "</div><strong>" + none[1] + "</strong><p>" + none[2] + "</p></div>";
            return;
        }
        host.innerHTML = rows.map(function (x) { return cardHtml(x, t); }).join("");
    }

    // ---------- الأحداث ----------
    function onClick(e) {
        var tab = e.target.closest("[data-tab]");
        if (tab) { state.tab = tab.getAttribute("data-tab"); renderAll(); return; }
        var b = e.target.closest("[data-act]");
        var card = e.target.closest(".tu-card");
        if (!b || !card) return;
        var id = card.getAttribute("data-id"), act = b.getAttribute("data-act");
        if (act === "menu") { openMenu(b, id); return; }
        if (act === "open") { var _ot = byId(id); if (_ot && !mayAct(_ot)) denied(_ot); detailsDialog(id); return; }
        if (act === "toggle") { var t = byId(id); if (t) setStatus(id, C.status(t) === "completed" ? "pending" : "completed"); }
    }

    // ---------- قائمة ⋮ ----------
    function closeMenu() { var m = el("tuMenu"); if (m) m.remove(); menuFor = null; }
    function openMenu(btn, id) {
        if (menuFor === id) { closeMenu(); return; }
        closeMenu();
        var t = byId(id); if (!t) return;
        menuFor = id;
        var m = document.createElement("div");
        m.id = "tuMenu"; m.className = "tu-menu";
        var st = C.status(t);
        m.innerHTML =
            '<button data-m="edit">✏️ تعديل المهمة</button>' +
            '<div class="tu-sub-h">🔄 تغيير الحالة</div>' +
            '<div class="tu-sub">' +
            '<button data-m="s-pending"' + (st === "pending" ? " disabled" : "") + '>▶ قيد التنفيذ</button>' +
            '<button data-m="s-completed"' + (st === "completed" ? " disabled" : "") + '>✔ مكتملة</button>' +
            '<button data-m="s-deferred"' + (st === "deferred" ? " disabled" : "") + '>⏸ مؤجلة</button></div>' +
            '<button data-m="defer">⏳ تأجيل المهمة…</button>' +
            (st !== "completed" ? '<button data-m="inquiry">❓ استفسار إلى ' + esc(C.INQUIRY_TARGET.name) + "</button>" : "") +
            '<button data-m="pin">' + (t.pinned ? "📍 إلغاء التثبيت" : "📌 تثبيت بالأعلى") + "</button>" +
            '<button data-m="details">🔎 التفاصيل وسجل التعديلات</button>' +
            '<button data-m="delete" class="tu-danger">🗑 حذف المهمة</button>';
        if (!mayAct(t)) m.innerHTML = '<button data-m="details">🔎 التفاصيل وسجل التعديلات</button>';
        document.body.appendChild(m);
        var r = btn.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight;
        var left = Math.min(Math.max(8, r.left), window.innerWidth - mw - 8);
        var top = r.bottom + 4; if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 4);
        m.style.left = left + "px"; m.style.top = top + "px";
        m.addEventListener("click", function (ev) {
            var b = ev.target.closest("[data-m]"); if (!b || b.disabled) return;
            var a = b.getAttribute("data-m"); closeMenu(); menuAct(a, id);
        });
    }
    document.addEventListener("click", function (e) { if (menuFor && !e.target.closest("#tuMenu") && !e.target.closest(".tu-more")) closeMenu(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { closeMenu(); closeModal(); } });
    window.addEventListener("scroll", function () { if (menuFor) closeMenu(); }, true);
    window.addEventListener("resize", closeMenu);

    function menuAct(a, id) {
        if (a === "edit") return editDialog(id);
        if (a === "defer") return deferDialog(id);
        if (a === "details") return detailsDialog(id);
        if (a === "inquiry") return actionDialog(id, "inquiry");
        if (a === "delete") return deleteDialog(id);
        if (a === "pin") return togglePin(id);
        if (a.indexOf("s-") === 0) {
            var s = a.slice(2);
            if (s === "deferred") return deferDialog(id);
            return setStatus(id, s);
        }
    }

    // ---------- الكتابة ----------
    async function upd(id, fields, act, text) {
        var db = typeof getFirestoreDB === "function" ? getFirestoreDB() : window.firebaseDb;
        if (!db) return false;
        var _own = byId(id); if (_own && denied(_own)) return false;
        try {
            var fs = await import(FS);
            var data = Object.assign({}, fields, { updatedAt: fs.serverTimestamp(), history: fs.arrayUnion({ at: Date.now(), by: who(), act: act, text: text }) });
            await fs.updateDoc(fs.doc(db, "tasks", id), data);
            try { var _t = byId(id); if (window.ActivityLog) window.ActivityLog.log("tasks", "edit", (text || act) + (_t ? " — " + _t.text : "")); } catch (e) {}
            if ((act === "defer" || act === "status") && typeof notify === "function") {
                try { notify(act === "defer" ? "تأجيل مهمة" : "تغيير حالة مهمة", (_own ? _own.engineer + ": " + _own.text : "") + (text ? " — " + text : ""), act === "defer" ? "task_deferred" : "task_status", { page: "tasks", engineer: _own ? _own.engineer : "", taskId: id }); } catch (e) {}
            }
            await getTasks();
            renderOverall();
            return true;
        } catch (err) {
            console.error("tasks update:", err);
            msg("تعذر حفظ التعديل: " + (err.code || err.message || "خطأ"), "error");
            return false;
        }
    }

    async function setStatus(id, s) {
        if (!guard(function () { setStatus(id, s); }, "edit")) return;
        var t = byId(id); if (!t) return; if (denied(t)) return;
        if (s === "completed") { applyAction(id, "done", "", null); return; }
        if (s === "pending") {
            if (await upd(id, { status: "pending", wf: "inprogress", completedAt: null, completedBy: null, deferredUntil: null }, "status", "تغيير الحالة إلى: قيد التنفيذ")) msg("أُعيدت المهمة إلى قيد التنفيذ");
        }
    }

    // ---------- إجراءات المهندس: إنجاز / ملاحظة / إنجاز مع ملاحظة ----------
    // يضيف سجلاً جديداً دائماً (arrayUnion) ولا يمسّ المهندس المسند ولا نص المهمة
    var busy = false;
    async function applyAction(id, kind, note, wfSel, remaining) {
        if (busy) return false;
        var t = byId(id); if (!t) return false; if (denied(t)) return false;
        var r = C.buildAction(t, kind, { by: whoName(), byUid: whoUid(), note: note, remaining: remaining, wf: wfSel, canAnswer: isAdminUser() || String(myEmail()).toLowerCase() === C.INQUIRY_TARGET.email });
        if (r.error) { msg(r.error, "error"); return false; }
        var db = typeof getFirestoreDB === "function" ? getFirestoreDB() : window.firebaseDb;
        if (!db) return false;
        busy = true;
        try {
            var fs = await import(FS);
            var data = Object.assign({}, r.fields, { updatedAt: fs.serverTimestamp(), history: fs.arrayUnion(r.entry) });
            if (kind === "done" || kind === "donenote") { data.completedAt = fs.serverTimestamp(); data.deferredUntil = null; }
            await fs.updateDoc(fs.doc(db, "tasks", id), data);
            try { if (window.ActivityLog) window.ActivityLog.log("tasks", "edit", r.notify.title + " — " + t.text); } catch (e) {}
            if (typeof notify === "function") notify(r.notify.title, r.notify.body, kind === "inquiry" ? "task_inquiry" : kind === "note" || kind === "partial" ? "task_note" : "task_done", { page: "tasks", engineer: t.engineer, taskId: id, audience: r.audience || undefined });
            msg(kind === "partial" ? "تم تسجيل الإنجاز الجزئي" : kind === "inquiry" ? "أُرسل الاستفسار إلى " + C.INQUIRY_TARGET.name : kind === "note" ? (r.answered ? "تمت إضافة الملاحظة وإغلاق الاستفسار" : "تمت إضافة الملاحظة") : "تم تأشير إنجاز المهمة");
            await getTasks(); renderOverall();
            return true;
        } catch (err) {
            console.error("tasks action:", err);
            msg("تعذر الحفظ: " + (err.code === "permission-denied" ? "لا تملك صلاحية هذا الإجراء" : (err.code || err.message || "خطأ")), "error");
            return false;
        } finally { busy = false; }
    }

    function togglePin(id) {
        if (!guard(function () { togglePin(id); }, "edit")) return;
        var t = byId(id); if (!t) return; if (denied(t)) return;
        var v = !t.pinned;
        upd(id, { pinned: v }, "pin", v ? "تثبيت المهمة بالأعلى" : "إلغاء التثبيت").then(function (ok) { if (ok) msg(v ? "تم تثبيت المهمة" : "أُلغي التثبيت"); });
    }

    // ---------- النوافذ ----------
    function closeModal() { var o = el("tuModal"); if (o) o.remove(); }
    function modal(title, body, buttons) {
        closeModal();
        var o = document.createElement("div");
        o.id = "tuModal"; o.className = "tu-ov";
        o.innerHTML = '<div class="tu-dlg" role="dialog" aria-modal="true"><div class="tu-dh"><strong>' + esc(title) + '</strong><button type="button" class="tu-x" data-x aria-label="إغلاق">×</button></div><div class="tu-db">' + body + '</div><div class="tu-df">' + (buttons || "") + "</div></div>";
        o.addEventListener("mousedown", function (e) { if (e.target === o) closeModal(); });
        o.addEventListener("click", function (e) { if (e.target.closest("[data-x]")) closeModal(); });
        document.body.appendChild(o);
        return o;
    }
    function prioPicker(cur) {
        return '<div class="tu-pp" id="tuPP">' + C.PRIORITIES.map(function (p) { return '<button type="button" data-p="' + p + '" class="p-' + p + (p === cur ? " is-on" : "") + '">' + C.PRIORITY_LABEL[p] + "</button>"; }).join("") + "</div>";
    }
    function wirePicker(o) {
        o.querySelector("#tuPP").addEventListener("click", function (e) {
            var b = e.target.closest("[data-p]"); if (!b) return;
            this.querySelectorAll("button").forEach(function (x) { x.classList.toggle("is-on", x === b); });
        });
    }
    function pickedPrio(o) { var b = o.querySelector("#tuPP .is-on"); return b ? b.getAttribute("data-p") : "medium"; }

    function editDialog(id) {
        if (!guard(function () { editDialog(id); }, "edit")) return;
        var t = byId(id); if (!t) return; if (denied(t)) return;
        var o = modal("تعديل المهمة",
            '<label class="tu-l">تفاصيل المهمة</label><textarea id="tuEText" rows="4">' + esc(t.text) + "</textarea>" +
            '<label class="tu-l">الأولوية</label>' + prioPicker(C.prio(t)) +
            '<label class="tu-l">موعد الإنجاز (اختياري)</label><input type="date" id="tuEDue" value="' + esc(t.dueDate || "") + '">',
            '<button type="button" class="tu-btn" id="tuESave">حفظ</button><button type="button" class="tu-btn tu-ghost" data-x>إلغاء</button>');
        wirePicker(o);
        o.querySelector("#tuESave").addEventListener("click", async function () {
            var text = o.querySelector("#tuEText").value.trim();
            if (!text) { msg("اكتب تفاصيل المهمة", "error"); return; }
            var p = pickedPrio(o), due = o.querySelector("#tuEDue").value || null, notes = [];
            if (text !== t.text) notes.push("النص");
            if (p !== C.prio(t)) notes.push("الأولوية: " + C.PRIORITY_LABEL[p]);
            if ((due || "") !== (t.dueDate || "")) notes.push("الموعد: " + (due ? C.fmtDate(due) : "بلا موعد"));
            if (!notes.length) { closeModal(); return; }
            this.disabled = true;
            if (await upd(id, { text: text, priority: p, dueDate: due }, "edit", "تعديل: " + notes.join("، "))) { closeModal(); msg("تم حفظ التعديل"); } else this.disabled = false;
        });
    }

    function deferDialog(id) {
        if (!guard(function () { deferDialog(id); }, "edit")) return;
        var t = byId(id); if (!t) return; if (denied(t)) return;
        var o = modal("تأجيل المهمة",
            '<p class="tu-p">«' + esc(t.text.length > 80 ? t.text.slice(0, 80) + "…" : t.text) + "»</p>" +
            '<label class="tu-l">تأجيل إلى تاريخ (اختياري)</label><input type="date" id="tuDDate" value="' + esc(t.deferredUntil || "") + '">',
            '<button type="button" class="tu-btn" id="tuDSave">تأجيل</button><button type="button" class="tu-btn tu-ghost" data-x>إلغاء</button>');
        o.querySelector("#tuDSave").addEventListener("click", async function () {
            var d = o.querySelector("#tuDDate").value || null;
            this.disabled = true;
            if (await upd(id, { status: "deferred", deferredUntil: d, completedAt: null }, "defer", "تأجيل المهمة" + (d ? " إلى " + C.fmtDate(d) : ""))) { closeModal(); msg("تم تأجيل المهمة"); } else this.disabled = false;
        });
    }

    function deleteDialog(id) {
        if (!guard(function () { deleteDialog(id); }, "delete")) return;
        var t = byId(id); if (!t) return; if (denied(t)) return;
        var o = modal("حذف المهمة",
            '<p class="tu-p">هل تريد حذف هذه المهمة نهائياً؟ لا يمكن التراجع عن الحذف.</p><p class="tu-quote">' + esc(t.text) + "</p>",
            '<button type="button" class="tu-btn tu-danger-b" id="tuDel">نعم، احذف</button><button type="button" class="tu-btn tu-ghost" data-x>إلغاء</button>');
        o.querySelector("#tuDel").addEventListener("click", async function () {
            this.disabled = true;
            var db = typeof getFirestoreDB === "function" ? getFirestoreDB() : window.firebaseDb;
            try {
                var fs = await import(FS);
                await fs.deleteDoc(fs.doc(db, "tasks", id));
                try { if (window.ActivityLog) window.ActivityLog.log("tasks", "delete", "حذف مهمة — " + t.text); } catch (e) {}
                closeModal(); msg("تم حذف المهمة");
                await getTasks(); renderOverall();
            } catch (err) {
                console.error("tasks delete:", err); this.disabled = false;
                msg("تعذر حذف المهمة: " + (err.code || err.message || "خطأ"), "error");
            }
        });
    }

    function timelineHtml(t) {
        var ICON = { create: "🆕", note: "📝", partial: "🟡", done: "✅", donenote: "✅📝", status: "🔄", inquiry: "❓", edit: "✏️", defer: "⏸", pin: "📌" };
        var h = C.history(t).map(function (x) {
            var cls = x.act === "note" ? " is-note" : (x.act === "done" || x.act === "donenote") ? " is-done" : "";
            var head = x.act === "partial" ? "إنجاز جزئي" : x.act === "note" ? "ملاحظة" : x.act === "inquiry" ? "استفسار" : x.act === "donenote" ? "إنجاز مع ملاحظة" : (x.text || "");
            var body = x.act === "partial" ? '<p class="tu-tl-note"><b>تم:</b> ' + esc(x.done || "") + '<br><b>المتبقي:</b> ' + esc(x.remaining || "") + "</p>" : (x.act === "note" || x.act === "inquiry") ? '<p class="tu-tl-note">' + esc(x.text || "") + "</p>" : (x.act === "donenote" && x.note ? '<p class="tu-tl-note">' + esc(x.note) + "</p>" : "");
            return '<li class="tu-tl' + cls + '"><span class="tu-tl-i">' + (ICON[x.act] || "•") + '</span><div><b>' + esc(head) + "</b>" + body +
                "<span>" + fmtAt(x.at) + (x.by ? " — " + esc(x.by) : "") + "</span></div></li>";
        }).join("");
        return '<div class="tu-hh">السجل الزمني</div><ul class="tu-timeline">' + (h || "<li>لا يوجد سجل</li>") + "</ul>";
    }

    function actionsHtml(t) {
        if (!canEdit()) return '<div class="tu-ro">عرض فقط — لا تملك صلاحية تنفيذ إجراءات على المهام</div>';
        if (!mayAct(t)) return '<div class="tu-ro">هذه المهمة مسندة إلى ' + esc(t.engineer) + ' — التأشير والملاحظات للمهندس المعني أو الإدارة فقط</div>';
        var done = C.status(t) === "completed", dis = done ? " disabled" : "";
        return '<div class="tu-acts">' +
            '<button type="button" class="tu-act a-done" data-do="done"' + dis + '><span>✅</span>إنجاز المهمة</button>' +
            '<button type="button" class="tu-act a-note" data-do="note"><span>📝</span>إضافة ملاحظة</button>' +
            '<button type="button" class="tu-act a-part" data-do="partial"' + dis + '><span>🟡</span>إنجاز جزئي</button>' +
            '<button type="button" class="tu-act a-both" data-do="donenote"' + dis + '><span>✅📝</span>إنجاز مع ملاحظة</button></div>' +
            (done ? '<div class="tu-ro">المهمة مكتملة' + (t.completedBy ? " — أنجزها " + esc(t.completedBy) : "") + " (يمكنك إضافة ملاحظة فقط)</div>" : "");
    }

    function detailsBody(t) {
        var st = C.status(t), od = C.isOverdue(t, today()), p = C.prio(t), w = C.wf(t);
        var row = function (k, v) { return v ? '<div class="tu-r"><span>' + k + "</span><b>" + v + "</b></div>" : ""; };
        var lu = C.lastUpdate(t);
        var chipCls = od ? "overdue" : st === "deferred" ? "deferred" : w, chipTxt = od ? C.STATUS_LABEL.overdue : st === "deferred" ? C.STATUS_LABEL.deferred : C.WF_LABEL[w];
        return '<div class="tu-dstate"><span class="tu-chip s-' + chipCls + '">' + chipTxt + "</span>" +
            (lu && lu.at ? '<span class="tu-last">🕒 آخر تحديث: ' + esc(lu.by || "—") + " · " + fmtAt(lu.at) + "</span>" : "") + "</div>" +
            '<p class="tu-full">' + esc(t.text) + "</p>" + actionsHtml(t) +
            row("المهندس", esc(t.engineer)) + row("الأولوية", C.PRIORITY_LABEL[p]) +
            row("تاريخ الإضافة", C.fmtMs(C.toMs(t.createdAt))) + row("موعد الإنجاز", C.fmtDate(t.dueDate)) +
            row("مؤجلة إلى", st === "deferred" ? C.fmtDate(t.deferredUntil) : "") +
            row("تاريخ الإنجاز", st === "completed" ? C.fmtMs(C.toMs(t.completedAt)) : "") + row("أنجزها", st === "completed" ? esc(t.completedBy || "") : "") +
            row("مثبّتة", t.pinned ? "نعم" : "") + timelineHtml(t);
    }

    function detailsDialog(id) {
        var t = byId(id); if (!t) return;
        var o = modal("تفاصيل المهمة", detailsBody(t), '<button type="button" class="tu-btn tu-ghost" data-x>إغلاق</button>');
        o.setAttribute("data-detail", id);
        o.addEventListener("click", function (e) {
            var b = e.target.closest("[data-do]"); if (!b || b.disabled) return;
            actionDialog(id, b.getAttribute("data-do"));
        });
    }
    // تحديث مباشر لنافذة التفاصيل المفتوحة عند وصول تغيير من Firestore
    function refreshDetails() {
        var o = el("tuModal"); if (!o) return;
        var id = o.getAttribute("data-detail"); if (!id) return;
        var t = byId(id); if (!t) return;
        var b = o.querySelector(".tu-db"); if (b) b.innerHTML = detailsBody(t);
    }

    function actionDialog(id, kind) {
        if (!guard(function () { actionDialog(id, kind); }, "edit")) return;
        var t = byId(id); if (!t) return; if (denied(t)) return;
        var titles = { done: "تأكيد إنجاز المهمة", note: "إضافة ملاحظة", donenote: "إنجاز مع ملاحظة", partial: "إنجاز جزئي", inquiry: "استفسار إلى " + C.INQUIRY_TARGET.name };
        var body = '<p class="tu-quote">' + esc(t.text.length > 120 ? t.text.slice(0, 120) + "…" : t.text) + "</p>";
        if (kind === "done") body += '<p class="tu-p">سيتم تغيير حالة المهمة إلى «مكتملة» وتسجيل التاريخ والوقت واسمك تلقائياً.</p>' +
            '<label class="tu-l">ملاحظة (اختياري)</label><textarea id="tuANote" rows="3" maxlength="' + C.NOTE_MAX + '" placeholder="يمكنك كتابة ملاحظة مع الإنجاز، أو تركها فارغة"></textarea>';
        else if (kind === "partial") {
            body += '<label class="tu-l">ما الذي تم إنجازه؟ (إلزامي)</label><textarea id="tuANote" rows="3" maxlength="' + C.NOTE_MAX + '" placeholder="مثال: تم تركيب الأنابيب وفحص الضغط"></textarea>' +
                '<label class="tu-l">ما المتبقي؟ (إلزامي)</label><textarea id="tuARem" rows="3" maxlength="' + C.NOTE_MAX + '" placeholder="مثال: بقي العزل والتشغيل التجريبي"></textarea>' +
                '<p class="tu-p">تبقى المهمة مفتوحة وتتحول إلى «قيد التنفيذ».</p>';
        } else {
            body += '<label class="tu-l">' + (kind === "inquiry" ? "نص الاستفسار (يصل إلى " + C.INQUIRY_TARGET.name + " والمدير)" : kind === "donenote" ? "ما الذي تم تنفيذه؟ (إلزامي)" : "الملاحظة أو التحديث (سبب التأخير، العائق، سير العمل…)") + '</label>' +
                '<textarea id="tuANote" rows="5" maxlength="' + C.NOTE_MAX + '" placeholder="اكتب هنا…"></textarea>';
            if (kind === "note" && t.inquiryOpen === true && (isAdminUser() || String(myEmail()).toLowerCase() === C.INQUIRY_TARGET.email)) body += '<p class="tu-p">❓ على هذه المهمة استفسار مفتوح — حفظ ملاحظتك يُغلقه.</p>';
            if (kind === "note") body += '<label class="tu-l">حالة المهمة بعد الملاحظة</label><select id="tuAWf"><option value="">بدون تغيير (' + C.WF_LABEL[C.wf(t)] + ')</option>' +
                C.WF_SETTABLE.map(function (k) { return '<option value="' + k + '">' + C.WF_LABEL[k] + "</option>"; }).join("") + "</select>";
        }
        var o = modal(titles[kind], body,
            '<button type="button" class="tu-btn" id="tuASave">' + (kind === "inquiry" ? "إرسال الاستفسار" : kind === "partial" ? "حفظ الإنجاز الجزئي" : kind === "note" ? "حفظ الملاحظة" : kind === "done" ? "نعم، تم الإنجاز" : "إنجاز وحفظ") + '</button><button type="button" class="tu-btn tu-ghost" id="tuABack">رجوع</button>');
        o.querySelector("#tuABack").addEventListener("click", function () { detailsDialog(id); });
        var ta = o.querySelector("#tuANote"); if (ta) ta.focus();
        o.querySelector("#tuASave").addEventListener("click", async function () {
            var note = ta ? ta.value.trim() : "";
            var remTa = o.querySelector("#tuARem"), rem = remTa ? remTa.value.trim() : "";
            if (kind === "partial") {
                if (!note) { msg("اكتب ما تم إنجازه", "error"); ta.focus(); return; }
                if (!rem) { msg("اكتب المتبقي من المهمة", "error"); remTa.focus(); return; }
            }
            if (kind !== "done" && !note) { msg(kind === "donenote" ? "الملاحظة إلزامية عند الإنجاز مع ملاحظة" : kind === "inquiry" ? "اكتب نص الاستفسار أولاً" : "اكتب الملاحظة أولاً", "error"); if (ta) ta.focus(); return; }
            var sel = o.querySelector("#tuAWf");
            this.disabled = true;
            var ok = await applyAction(id, kind === "done" && note ? "donenote" : kind, note, sel ? sel.value : null, rem);
            if (ok) detailsDialog(id); else this.disabled = false;
        });
    }

    // ---------- تحديث مباشر (بدون إعادة تحميل الصفحة) ----------
    var live = null, liveMap = null;
    async function startLive() {
        if (live) return;
        var db = typeof getFirestoreDB === "function" ? getFirestoreDB() : window.firebaseDb;
        if (!db) return;
        try {
            var fs = await import(FS);
            if (!liveMap) liveMap = fs.onSnapshot(fs.doc(db, "settings", "taskEngineers"), function (d) {
                engMap = d.exists() && d.data() && d.data().map && typeof d.data().map === "object" ? d.data().map : null;
                if (el("tuBoard")) renderAll();
                refreshDetails();
            }, function (err) { console.warn("task engineers map:", err && err.code); });
            live = fs.onSnapshot(fs.collection(db, "tasks"), function (snap) {
                var rows = [];
                snap.forEach(function (d) { rows.push(Object.assign({ id: d.id }, d.data())); });
                rows.sort(function (a, b) { return ((b.createdAt && b.createdAt.seconds) || 0) - ((a.createdAt && a.createdAt.seconds) || 0); });
                if (typeof tasksCache !== "undefined") { tasksCache.length = 0; rows.forEach(function (r) { tasksCache.push(r); }); }
                if (typeof updateEngineerStats === "function") updateEngineerStats();
                if (el("tuBoard")) renderAll();
                renderOverall();
                refreshDetails();
            }, function (err) { console.warn("tasks live:", err && err.code); live = null; });
        } catch (e) { console.warn("tasks live", e); live = null; }
    }

    // ---------- واجهة عامة ----------
    window.TasksUI = {
        // فتح تفاصيل مهمة محددة (من الإشعارات)
        openTask: function (id) { if (!byId(id)) return false; detailsDialog(id); return true; },
        // هل يحق لهذا الحساب إضافة مهمة لهذا المهندس؟ (بعد ربط المهندسين: لنفسه فقط، والمدير للجميع)
        canAddFor: function (engineer) { return C.canActOn(engMap, myEmail(), isAdminUser(), engineer); },
        render: function () {
            var e = typeof currentEngineer !== "undefined" ? currentEngineer : "";
            if (state.engineer !== e) { state.engineer = e; state.tab = "all"; state.q = ""; state.priority = ""; var s = el("tuSearch"); if (s) s.value = ""; var p = el("tuPrio"); if (p) p.value = ""; closeMenu(); }
            renderAll(); renderOverall(); startLive();
        },
        renderOverall: renderOverall
    };
})();
