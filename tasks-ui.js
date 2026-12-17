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
    function el(id) { return document.getElementById(id); }
    function guard(fn, action) { return typeof requireLoginForWrite === "function" ? requireLoginForWrite(fn, "tasks", action) : true; }

    // ---------- الإحصائيات ----------
    var STAT_DEFS = [
        ["total", "إجمالي المهام", "all", "st-total"], ["pending", "قيد التنفيذ", "pending", "st-pending"],
        ["completed", "مكتملة", "completed", "st-done"], ["overdue", "متأخرة", "overdue", "st-late"], ["deferred", "مؤجلة", "deferred", "st-defer"]
    ];
    function statsHtml(s, clickable) {
        return '<div class="tu-stats">' + STAT_DEFS.map(function (d) {
            return '<' + (clickable ? 'button type="button" data-tab="' + d[2] + '"' : "div") + ' class="tu-stat ' + d[3] + '"><b>' + s[d[0]] + "</b><span>" + d[1] + "</span></" + (clickable ? "button" : "div") + ">";
        }).join("") + "</div>";
    }
    function renderOverall() {
        var host = el("tuOverall"); if (!host) return;
        host.innerHTML = '<div class="tu-over-t">إحصائيات كل المهام</div>' + statsHtml(C.stats(list(), today()), false);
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
            '<select id="tuStatus" title="تصفية حسب الحالة"><option value="all">كل الحالات</option><option value="pending">قيد التنفيذ</option><option value="deferred">مؤجلة</option><option value="overdue">متأخرة</option><option value="completed">مكتملة</option></select>' +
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

    var TAB_DEFS = [["all", "جميع المهام"], ["pending", "قيد التنفيذ"], ["completed", "المكتملة"], ["deferred", "المؤجلة"], ["overdue", "المتأخرة"]];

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
        var stCls = od ? "overdue" : st, stTxt = od ? C.STATUS_LABEL.overdue : C.STATUS_LABEL[st];
        return '<article class="tu-card tu-p-' + p + (od ? " is-overdue" : "") + (st === "completed" ? " is-done" : "") + (task.pinned ? " is-pinned" : "") + '" data-id="' + esc(task.id) + '">' +
            '<button type="button" class="tu-check" data-act="toggle" title="' + (st === "completed" ? "إرجاع للتنفيذ" : "تم الإنجاز") + '" aria-label="إنجاز">' + (st === "completed" ? "✔" : "") + "</button>" +
            '<div class="tu-body"><div class="tu-title">' + (task.pinned ? '<span class="tu-pin" title="مثبّتة">📌</span> ' : "") + esc(task.text) + '</div><div class="tu-meta">' + meta + "</div></div>" +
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
            '<button data-m="pin">' + (t.pinned ? "📍 إلغاء التثبيت" : "📌 تثبيت بالأعلى") + "</button>" +
            '<button data-m="details">🔎 التفاصيل وسجل التعديلات</button>' +
            '<button data-m="delete" class="tu-danger">🗑 حذف المهمة</button>';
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
        try {
            var fs = await import(FS);
            var data = Object.assign({}, fields, { updatedAt: fs.serverTimestamp(), history: fs.arrayUnion({ at: Date.now(), by: who(), act: act, text: text }) });
            await fs.updateDoc(fs.doc(db, "tasks", id), data);
            try { var _t = byId(id); if (window.ActivityLog) window.ActivityLog.log("tasks", "edit", (text || act) + (_t ? " — " + _t.text : "")); } catch (e) {}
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
        var t = byId(id); if (!t) return;
        var fs = await import(FS);
        if (s === "completed") {
            var ok = await upd(id, { status: "completed", completedAt: fs.serverTimestamp() }, "status", "تغيير الحالة إلى: مكتملة");
            if (ok) {
                if (typeof notify === "function") notify("تم إنجاز مهمة", "أنجز " + t.engineer + ": " + t.text, "task");
                msg("تم نقل المهمة إلى المكتملة");
            }
        } else if (s === "pending") {
            if (await upd(id, { status: "pending", completedAt: null, deferredUntil: null }, "status", "تغيير الحالة إلى: قيد التنفيذ")) msg("أُعيدت المهمة إلى قيد التنفيذ");
        }
    }

    function togglePin(id) {
        if (!guard(function () { togglePin(id); }, "edit")) return;
        var t = byId(id); if (!t) return;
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
        var t = byId(id); if (!t) return;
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
        var t = byId(id); if (!t) return;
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
        var t = byId(id); if (!t) return;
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

    function detailsDialog(id) {
        var t = byId(id); if (!t) return;
        var st = C.status(t), od = C.isOverdue(t, today()), p = C.prio(t);
        var row = function (k, v) { return v ? '<div class="tu-r"><span>' + k + "</span><b>" + v + "</b></div>" : ""; };
        var hist = C.history(t).map(function (h) {
            var d = new Date(h.at || 0);
            return '<li><b>' + esc(h.text || "") + "</b><span>" + d.toLocaleString("ar-IQ", { dateStyle: "short", timeStyle: "short" }) + (h.by ? " — " + esc(h.by) : "") + "</span></li>";
        }).join("");
        modal("تفاصيل المهمة",
            '<p class="tu-full">' + esc(t.text) + "</p>" +
            row("المهندس", esc(t.engineer)) + row("الحالة", od ? "متأخرة" : C.STATUS_LABEL[st]) + row("الأولوية", C.PRIORITY_LABEL[p]) +
            row("تاريخ الإضافة", C.fmtMs(C.toMs(t.createdAt))) + row("موعد الإنجاز", C.fmtDate(t.dueDate)) +
            row("مؤجلة إلى", st === "deferred" ? C.fmtDate(t.deferredUntil) : "") + row("تاريخ الإنجاز", st === "completed" ? C.fmtMs(C.toMs(t.completedAt)) : "") +
            row("مثبّتة", t.pinned ? "نعم" : "") +
            '<div class="tu-hh">سجل التعديلات</div><ul class="tu-hist">' + (hist || "<li>لا يوجد سجل</li>") + "</ul>",
            '<button type="button" class="tu-btn tu-ghost" data-x>إغلاق</button>');
    }

    // ---------- واجهة عامة ----------
    window.TasksUI = {
        render: function () {
            var e = typeof currentEngineer !== "undefined" ? currentEngineer : "";
            if (state.engineer !== e) { state.engineer = e; state.tab = "all"; state.q = ""; state.priority = ""; var s = el("tuSearch"); if (s) s.value = ""; var p = el("tuPrio"); if (p) p.value = ""; closeMenu(); }
            renderAll(); renderOverall();
        },
        renderOverall: renderOverall
    };
})();
