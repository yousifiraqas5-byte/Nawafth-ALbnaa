/* notif-center.js — مركز إدارة الإشعارات (داخل شاشة الصلاحيات)
 * يعمل فوق نظام الإشعارات القائم (script.js notify + activity-log.js) دون نظام مكرر:
 *   - الإعدادات: settings/notifications   - سجل التعديلات: notif_audit   - اطلاع كل مستخدم: notif_reads/{uid}
 *   - كتم نوع لمستخدم محدّد: permissions/{uid}.notifMuted   - صلاحيات المركز: permissions/{uid}.notifPerms {view,edit,log}
 * المنطق النقي في notif-calc.js (مُختبر). هنا الربط بـ Firestore والواجهة. */
(function () {
    "use strict";
    var N = window.NotifCalc;
    if (!N) return;
    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
    var D = document;
    var settings = N.defaultSettings(), started = false, unsub = null;
    var ui = { tab: "types", draft: null, users: [], perms: {}, rows: [], reads: {}, audit: [], logFilter: { type: "", status: "", q: "" }, logUser: "", muteUser: "", loaded: false, openRecip: {} };

    function esc(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
    function msg(t, k) { if (typeof showMessage === "function") showMessage(t, k); }
    function db() { return window.firebaseDb; }
    function ctx() { return (window.permNotifCtx && window.permNotifCtx()) || { uid: null, isAdmin: false, role: "", muted: [], perms: {} }; }
    function can(kind) { var c = ctx(); return !!(c.isAdmin || (c.perms && c.perms[kind] === true)); }
    function clone(o) { return JSON.parse(JSON.stringify(o)); }
    function fmtDt(ms) { if (!ms) return "—"; var d = new Date(ms), z = function (x) { return String(x).padStart(2, "0"); }; return z(d.getDate()) + "-" + z(d.getMonth() + 1) + "-" + d.getFullYear() + " " + z(d.getHours()) + ":" + z(d.getMinutes()); }
    function me() { var c = ctx(); return { uid: c.uid, isAdmin: c.isAdmin, role: c.role, muted: c.muted }; }

    // ---------- واجهة برمجية يستخدمها script.js و activity-log.js ----------
    var api = window.NotifCenter = {
        settings: function () { return settings; },
        allowSend: function (key) { return N.allowSend(settings, key); },
        priority: function (key) { return N.typeConf(settings, key).priority; },
        pushAllowed: function (key) { return N.pushAllowed(settings, key, new Date()); },
        isDuplicate: function (key, title, body, recent) { return N.isDuplicate(settings, key, title, body, recent, Date.now()); },
        visible: function (n) { return N.visibleFor(settings, n, me(), Date.now()); },
        toastAllowed: function (n) { return N.toastAllowed(settings, n, me(), new Date()); },
        recordPush: async function (id, status) {
            try { var fs = await import(FS_URL); await fs.updateDoc(fs.doc(db(), "notifications", id), { pushStatus: status }); } catch (e) { /* صامت */ }
        },
        markRead: async function (ms) {
            try {
                var c = ctx(); if (!c.uid || !db()) return;
                var fs = await import(FS_URL);
                await fs.setDoc(fs.doc(db(), "notif_reads", c.uid), { uid: c.uid, seen: ms || Date.now(), name: (window.permDisplayName && window.permDisplayName()) || "" });
            } catch (e) { /* صامت */ }
        },
        start: start, open: open, close: close
    };

    function changed() { try { if (typeof refreshNotificationsView === "function") refreshNotificationsView(); } catch (e) {} }

    async function start() {
        if (started || !db()) return;
        started = true;
        try {
            var fs = await import(FS_URL);
            unsub = fs.onSnapshot(fs.doc(db(), "settings", "notifications"), function (s) {
                settings = N.normalize(s.exists() ? s.data() : null);
                changed();
                if (D.getElementById("ncOverlay") && !ui.dirty) { ui.draft = clone(settings); render(); }
            }, function () { /* بلا صلاحية/اتصال: تبقى الافتراضات (= السلوك القديم) */ });
        } catch (e) { started = false; }
    }
    D.addEventListener("lazy-ready", start);
    if (window.__lazyDone) start();

    // ---------- تحميل بيانات المركز ----------
    async function loadAll() {
        var fs = await import(FS_URL), d = db();
        var admin = ctx().isAdmin, logOk = can("log");
        var jobs = [];
        ui.users = []; ui.perms = {}; ui.reads = {}; ui.rows = []; ui.audit = [];
        if (admin) {
            jobs.push(fs.getDocs(fs.collection(d, "users")).then(function (s) { s.forEach(function (x) { ui.users.push(Object.assign({ id: x.id }, x.data())); }); }));
            jobs.push(fs.getDocs(fs.collection(d, "permissions")).then(function (s) { s.forEach(function (x) { ui.perms[x.id] = x.data(); }); }));
        }
        if (logOk) {
            jobs.push(fs.getDocs(fs.query(fs.collection(d, "notifications"), fs.orderBy("createdAt", "desc"), fs.limit(200))).then(function (s) { s.forEach(function (x) { ui.rows.push(Object.assign({ id: x.id }, x.data())); }); }));
            jobs.push(fs.getDocs(fs.collection(d, "notif_reads")).then(function (s) { s.forEach(function (x) { ui.reads[x.id] = x.data(); }); }));
            jobs.push(fs.getDocs(fs.query(fs.collection(d, "notif_audit"), fs.orderBy("at", "desc"), fs.limit(100))).then(function (s) { s.forEach(function (x) { ui.audit.push(Object.assign({ id: x.id }, x.data())); }); }));
        }
        await Promise.all(jobs.map(function (p) { return p.catch(function (e) { ui.err = (e && (e.code || e.message)) || "خطأ"; }); }));
        ui.loaded = true;
    }

    function userList() {
        return ui.users.map(function (u) {
            var p = ui.perms[u.id] || {}, role = "";
            try { role = window.PermCalc ? (window.PermCalc.isAdminEmail(u.email) ? "admin" : (window.PermCalc.detectRole(window.PermCalc.normalize(p)) || "custom")) : ""; } catch (e) {}
            return { uid: u.id, id: u.id, email: u.email || "", name: p.appName || u.displayName || u.email || u.id, role: role, isAdmin: role === "admin", muted: Array.isArray(p.notifMuted) ? p.notifMuted : [] };
        });
    }
    function nameOf(uid) { var u = userList().filter(function (x) { return x.uid === uid; })[0]; return u ? u.name : ""; }

    // ---------- الفتح والإغلاق ----------
    function close() { var o = D.getElementById("ncOverlay"); if (o) o.remove(); }
    async function open() {
        if (!can("view") && !can("edit") && !can("log")) { msg("لا تملك صلاحية إدارة الإشعارات.", "error"); return; }
        close(); start();
        var o = D.createElement("div"); o.id = "ncOverlay"; o.className = "waterx-overlay";
        o.addEventListener("click", function (e) { if (e.target === o) close(); });
        o.innerHTML = '<div class="waterx-modal nc-modal" role="dialog" aria-modal="true" dir="rtl"><div class="waterx-head"><span>🔔 إدارة الإشعارات</span><button type="button" class="waterx-close" aria-label="إغلاق" onclick="NotifCenter.close()">×</button></div><div class="waterx-body" id="ncBody"><p class="waterx-hint">جارٍ التحميل…</p></div></div>';
        D.body.appendChild(o);
        ui.dirty = false; ui.draft = clone(settings); ui.tab = can("view") || can("edit") ? "types" : "log";
        ui.loaded = false; ui.err = "";
        await loadAll();
        if (!ui.logUser) ui.logUser = ctx().uid || "";
        render();
    }

    // ---------- الرسم ----------
    var TABS = [["types", "الأنواع", "view"], ["users", "حسب المستخدم", "admin"], ["settings", "الإعدادات", "view"], ["log", "السجل", "log"], ["dash", "اللوحة", "log"], ["audit", "التعديلات", "log"]];
    function tabAllowed(t) { if (t[2] === "admin") return ctx().isAdmin; if (t[2] === "view") return can("view") || can("edit"); return can(t[2]); }
    window.ncTab = function (t) { ui.tab = t; render(); };

    function render() {
        var body = D.getElementById("ncBody"); if (!body) return;
        var canEdit = can("edit");
        var tabs = TABS.filter(tabAllowed);
        if (!tabs.some(function (t) { return t[0] === ui.tab; })) ui.tab = tabs.length ? tabs[0][0] : "types";
        var html = '<div class="nc-tabs">' + tabs.map(function (t) { return '<button type="button" class="nc-tab' + (ui.tab === t[0] ? " is-on" : "") + '" onclick="ncTab(\'' + t[0] + '\')">' + t[1] + "</button>"; }).join("") + "</div>";
        if (ui.err) html += '<p class="nc-warn">تعذّر تحميل بعض البيانات (' + esc(ui.err) + ') — تأكد من نشر قواعد Firestore المحدّثة.</p>';
        if (settings.paused) html += '<p class="nc-warn">⏸️ كل الإشعارات موقوفة مؤقتاً حالياً.</p>';
        if (!canEdit && (ui.tab === "types" || ui.tab === "settings" || ui.tab === "users")) html += '<p class="nc-note">عرض فقط — لا تملك صلاحية تعديل الإعدادات.</p>';
        var fn = { types: tTypes, users: tUsers, settings: tSettings, log: tLog, dash: tDash, audit: tAudit }[ui.tab];
        html += fn(canEdit);
        // الحفاظ على موضع التمرير والتركيز في حقول البحث
        var st = body.scrollTop; body.innerHTML = html; body.scrollTop = st;
        if (!canEdit) Array.prototype.forEach.call(body.querySelectorAll(".nc-edit"), function (el) { el.disabled = true; });
    }

    function sel(opts, val, onchange, cls) {
        return '<select class="nc-edit ' + (cls || "") + '" onchange="' + onchange + '">' + Object.keys(opts).map(function (k) { return '<option value="' + esc(k) + '"' + (String(val) === k ? " selected" : "") + ">" + esc(opts[k]) + "</option>"; }).join("") + "</select>";
    }
    function dirtyBar() {
        return '<div class="nc-save"><button type="button" class="perms-btn nc-edit" onclick="ncSave()">💾 حفظ التغييرات</button><button type="button" class="perms-btn is-secondary nc-edit" onclick="ncReset()">تراجع</button><small>' + (ui.dirty ? "توجد تغييرات غير محفوظة" : "كل شيء محفوظ") + "</small></div>";
    }

    function tTypes() {
        var list = N.allTypes(ui.draft, ui.rows);
        var roles = ["admin", "manager", "engineer", "viewer", "custom"];
        var users = userList();
        var rowsH = list.map(function (m) {
            var c = N.typeConf(ui.draft, m.key), k = esc(m.key);
            var rec = c.to.mode === "custom" ? ('<div class="nc-recip">' + roles.map(function (r) { return '<label><input class="nc-edit" type="checkbox" ' + (c.to.roles.indexOf(r) !== -1 ? "checked " : "") + "onchange=\"ncRole('" + k + "','" + r + "',this.checked)\"> " + esc(N.ROLES[r]) + "</label>"; }).join("") +
                (users.length ? '<div class="nc-users">' + users.map(function (u) { return '<label><input class="nc-edit" type="checkbox" ' + (c.to.uids.indexOf(u.uid) !== -1 ? "checked " : "") + "onchange=\"ncUid('" + k + "','" + esc(u.uid) + "',this.checked)\"> " + esc(u.name) + "</label>"; }).join("") + "</div>" : '<small class="nc-note">اختيار مستخدمين محددين متاح للمدير فقط.</small>') + "</div>") : "";
            return '<div class="nc-type' + (c.enabled ? "" : " is-off") + '"><div class="nc-type-head"><span class="nc-ico">' + m.icon + '</span><b>' + esc(m.name) + "</b>" + (m.discovered ? '<span class="nc-badge">مكتشف تلقائياً</span>' : "") +
                '<label class="nc-sw"><input class="nc-edit" type="checkbox" ' + (c.enabled ? "checked " : "") + "onchange=\"ncSet('" + k + "','enabled',this.checked)\"><span>" + (c.enabled ? "مفعّل" : "معطّل") + "</span></label></div>" +
                '<div class="nc-type-opts">' +
                "<label>الأولوية " + sel(N.PRIORITIES, c.priority, "ncSet('" + k + "','priority',this.value)") + "</label>" +
                '<label><input class="nc-edit" type="checkbox" ' + (c.inApp ? "checked " : "") + "onchange=\"ncSet('" + k + "','inApp',this.checked)\"> داخل النظام</label>" +
                '<label><input class="nc-edit" type="checkbox" ' + (c.toast ? "checked " : "") + "onchange=\"ncSet('" + k + "','toast',this.checked)\"> منبثق</label>" +
                '<label title="' + (m.push ? "" : "الإرسال خارج النظام مدعوم حالياً للمهام والمشتريات والأجهزة الطبية فقط") + '"><input class="nc-edit" type="checkbox" ' + (c.push && m.push ? "checked " : "") + (m.push ? "" : "disabled ") + "onchange=\"ncSet('" + k + "','push',this.checked)\"> خارج النظام" + (m.push ? "" : " (غير مدعوم)") + "</label>" +
                "<label>المستلمون " + sel({ all: "الجميع", custom: "محدّدون" }, c.to.mode, "ncMode('" + k + "',this.value)") + "</label></div>" + rec + "</div>";
        }).join("");
        return '<p class="nc-note">هذه كل أنواع الإشعارات الموجودة بالنظام. أي نوع جديد يظهر هنا تلقائياً عند أول إشعار منه.</p>' + rowsH + dirtyBar();
    }

    function touch() { ui.dirty = true; }
    function tc(key) {
        ui.draft.types = ui.draft.types || {};
        if (!ui.draft.types[key]) ui.draft.types[key] = N.typeConf(ui.draft, key);
        return ui.draft.types[key];
    }
    window.ncSet = function (k, f, v) { tc(k)[f] = v; touch(); render(); };
    window.ncMode = function (k, v) { tc(k).to.mode = v; touch(); render(); };
    window.ncRole = function (k, r, on) { var a = tc(k).to.roles, i = a.indexOf(r); if (on && i === -1) a.push(r); if (!on && i !== -1) a.splice(i, 1); touch(); render(); };
    window.ncUid = function (k, u, on) { var a = tc(k).to.uids, i = a.indexOf(u); if (on && i === -1) a.push(u); if (!on && i !== -1) a.splice(i, 1); touch(); render(); };
    window.ncReset = function () { ui.draft = clone(settings); ui.dirty = false; render(); };

    function tSettings() {
        var d = ui.draft, h = d.hours;
        return '<div class="nc-card"><b>التحكم العام</b><div class="nc-row">' +
            (d.paused ? '<button type="button" class="perms-btn nc-edit" onclick="ncPause(false)">▶️ إعادة تفعيل كل الإشعارات</button>' : '<button type="button" class="perms-btn is-danger nc-edit" onclick="ncPause(true)">⏸️ إيقاف كل الإشعارات مؤقتاً</button>') +
            '</div><small class="nc-note">الإيقاف المؤقت يمنع إنشاء أي إشعار جديد ولا يحذف القديم. يُطبَّق فوراً.</small></div>' +
            '<div class="nc-card"><b>منع التكرار ومدة البقاء</b>' +
            '<div class="nc-row"><label>منع تكرار نفس الإشعار خلال <input class="nc-edit nc-num" type="number" min="0" max="1440" value="' + d.dedupeMinutes + '" onchange="ncNum(\'dedupeMinutes\',this.value)"> دقيقة <small>(0 = بدون)</small></label></div>' +
            '<div class="nc-row"><label>مدة بقاء الإشعار بالقائمة <input class="nc-edit nc-num" type="number" min="0" max="3650" value="' + d.retentionDays + '" onchange="ncNum(\'retentionDays\',this.value)"> يوم <small>(0 = للأبد؛ الإخفاء من العرض فقط، السجل محفوظ)</small></label></div></div>' +
            '<div class="nc-card"><b>أوقات الدوام</b><div class="nc-row"><label><input class="nc-edit" type="checkbox" ' + (h.enabled ? "checked " : "") + 'onchange="ncHours(\'enabled\',this.checked)"> تفعيل: خارج الدوام تُمنع النوافذ المنبثقة والإرسال خارج النظام (تبقى داخل القائمة)</label></div>' +
            '<div class="nc-row"><label>من <input class="nc-edit" type="time" value="' + esc(h.from) + '" onchange="ncHours(\'from\',this.value)"></label><label>إلى <input class="nc-edit" type="time" value="' + esc(h.to) + '" onchange="ncHours(\'to\',this.value)"></label></div></div>' + dirtyBar();
    }
    window.ncNum = function (f, v) { ui.draft[f] = Math.max(0, Math.floor(Number(v) || 0)); touch(); render(); };
    window.ncHours = function (f, v) { ui.draft.hours[f] = v; touch(); render(); };
    window.ncPause = function (on) { ui.draft.paused = !!on; ui.dirty = true; ncSave(); };

    window.ncSave = async function () {
        if (!can("edit")) return;
        var next = N.normalize(ui.draft), items = N.diffSettings(settings, next);
        try {
            var fs = await import(FS_URL), c = ctx();
            await fs.setDoc(fs.doc(db(), "settings", "notifications"), Object.assign({}, next, { updatedAt: fs.serverTimestamp(), updatedBy: c.uid || "" }));
            if (items.length) await fs.addDoc(fs.collection(db(), "notif_audit"), { at: fs.serverTimestamp(), uid: c.uid || "", by: (window.permDisplayName && window.permDisplayName()) || c.email || "", items: items });
            settings = next; ui.draft = clone(next); ui.dirty = false; changed(); msg("تم حفظ إعدادات الإشعارات");
            if (can("log")) { try { await loadAll(); } catch (e) {} }
        } catch (e) { msg("تعذر الحفظ: " + ((e && (e.code || e.message)) || "") + " — تأكد من نشر قواعد Firestore المحدّثة", "error"); }
        render();
    };

    // ---------- حسب المستخدم (للمدير) ----------
    function tUsers() {
        var us = userList().filter(function (u) { return !u.isAdmin; });
        if (!ui.muteUser && us.length) ui.muteUser = us[0].uid;
        var u = us.filter(function (x) { return x.uid === ui.muteUser; })[0];
        var h = '<p class="nc-note">اختر مستخدماً وحدّد أنواع الإشعارات التي تصله. غير المحدّد = لا يصله ولا يظهر عنده. (يعمل مع إعدادات «المستلمون» لكل نوع.)</p><div class="nc-row"><label>المستخدم ' +
            '<select onchange="ncPickMute(this.value)">' + us.map(function (x) { return '<option value="' + esc(x.uid) + '"' + (x.uid === ui.muteUser ? " selected" : "") + ">" + esc(x.name) + " — " + esc(x.email) + "</option>"; }).join("") + "</select></label></div>";
        if (!u) return h + '<p class="nc-note">لا يوجد مستخدمون.</p>';
        h += '<div class="nc-mute">' + N.allTypes(settings, ui.rows).map(function (m) {
            var c = N.typeConf(settings, m.key), off = u.muted.indexOf(m.key) !== -1, blocked = !c.enabled || !N.isRecipient(c, u);
            return '<label class="' + (blocked ? "is-dim" : "") + '"><input type="checkbox" ' + (off ? "" : "checked ") + "onchange=\"ncMute('" + esc(m.key) + "',this.checked)\"> " + m.icon + " " + esc(m.name) + (blocked ? " <small>(مستثنى بإعدادات النوع)</small>" : "") + "</label>";
        }).join("") + "</div>";
        return h;
    }
    window.ncPickMute = function (v) { ui.muteUser = v; render(); };
    window.ncMute = async function (key, receives) {
        var u = userList().filter(function (x) { return x.uid === ui.muteUser; })[0]; if (!u) return;
        var set = u.muted.slice(), i = set.indexOf(key);
        if (!receives && i === -1) set.push(key);
        if (receives && i !== -1) set.splice(i, 1);
        try {
            var fs = await import(FS_URL), c = ctx();
            await fs.setDoc(fs.doc(db(), "permissions", u.uid), { notifMuted: set }, { merge: true });
            ui.perms[u.uid] = Object.assign({}, ui.perms[u.uid] || {}, { notifMuted: set });
            await fs.addDoc(fs.collection(db(), "notif_audit"), { at: fs.serverTimestamp(), uid: c.uid || "", by: (window.permDisplayName && window.permDisplayName()) || c.email || "", items: ["«" + N.typeMeta(key).name + "» " + (receives ? "يصل" : "لا يصل") + " للمستخدم " + u.name] });
            if (typeof window.permsReload === "function") window.permsReload();
        } catch (e) { msg("تعذر الحفظ: " + ((e && (e.code || e.message)) || ""), "error"); }
        render();
    };

    // ---------- السجل ----------
    function seenOf(uid) { return (ui.reads[uid] && ui.reads[uid].seen) || 0; }
    function logUserOpts() {
        var us = userList(); var o = {};
        if (!us.length) { o[ctx().uid || ""] = "أنا"; return o; }
        us.forEach(function (u) { o[u.uid] = u.name; });
        return o;
    }
    window.ncLog = function (k, v) { ui.logFilter[k] = v; renderLogList(); };
    window.ncLogUser = function (v) { ui.logUser = v; render(); };
    function logRows() { return N.filterLog(ui.rows, ui.logFilter, seenOf(ui.logUser)); }

    function tLog() {
        var types = {}; types[""] = "كل الأنواع"; N.allTypes(settings, ui.rows).forEach(function (m) { types[m.key] = m.name; });
        var sts = { "": "كل الحالات", sent: "مرسل (خارج النظام)", read: "مقروء", unread: "غير مقروء", failed: "فشل الإرسال" };
        var f = ui.logFilter;
        return '<div class="nc-row nc-filters"><input type="search" placeholder="بحث بالنص…" value="' + esc(f.q) + '" oninput="ncLog(\'q\',this.value)">' +
            sel(types, f.type, "ncLog('type',this.value)").replace("nc-edit", "") + sel(sts, f.status, "ncLog('status',this.value)").replace("nc-edit", "") +
            '<label>حالة القراءة لدى ' + sel(logUserOpts(), ui.logUser, "ncLogUser(this.value)").replace("nc-edit", "") + "</label></div>" +
            '<p class="waterx-hint" id="ncLogCount"></p><ul class="nc-log" id="ncLogList"></ul>' + (setTimeout(renderLogList, 0) && "");
    }
    function renderLogList() {
        var host = D.getElementById("ncLogList"); if (!host) return;
        var seen = seenOf(ui.logUser), list = logRows(), us = userList();
        host.innerHTML = list.length ? list.slice(0, 150).map(function (r) {
            var key = N.typeKey(r), m = N.typeMeta(key), st = N.statusOf(r, seen), rec = N.recipientsOf(settings, r, us);
            return '<li class="nc-li"><span class="nc-ico">' + m.icon + '</span><div class="nc-li-main"><b>' + esc(r.title || "") + "</b><p>" + esc(r.body || "") + "</p><small>" + esc(m.name) + " · " + fmtDt(N.msOf(r)) +
                (r.byUid ? " · من: " + esc(nameOf(r.byUid) || "—") : "") + " · " + esc(N.PRIORITIES[r.priority] || "عادي") + (us.length ? " · المستلمون: " + rec.length : "") + "</small>" +
                (us.length && rec.length ? '<details><summary>من يصلهم</summary>' + esc(rec.map(function (u) { return u.name; }).join("، ")) + "</details>" : "") + '</div><span class="nc-st is-' + st + '">' + N.STATUS_LABELS[st] + "</span></li>";
        }).join("") : '<li class="nc-empty">لا توجد إشعارات مطابقة.</li>';
        var c = D.getElementById("ncLogCount"); if (c) c.textContent = list.length + " من " + ui.rows.length + " (آخر 200 إشعار)";
    }

    function tDash() {
        var s = N.stats(ui.rows, seenOf(ui.logUser));
        var card = function (n, l, cls) { return '<div class="nc-stat ' + (cls || "") + '"><b>' + n + "</b><span>" + l + "</span></div>"; };
        var max = s.top.length ? s.top[0].n : 1;
        return '<div class="nc-row"><label>القراءة لدى ' + sel(logUserOpts(), ui.logUser, "ncLogUser(this.value)").replace("nc-edit", "") + "</label></div>" +
            '<div class="nc-stats">' + card(s.total, "إجمالي الإشعارات") + card(s.pushSent, "أُرسلت خارج النظام") + card(s.read, "مقروءة") + card(s.unread, "غير مقروءة") + card(s.failed, "فشل إرسالها", s.failed ? "is-bad" : "") + "</div>" +
            '<div class="nc-card"><b>أكثر الأنواع استخداماً</b>' + (s.top.length ? s.top.map(function (t) { return '<div class="nc-bar"><span>' + esc(N.typeMeta(t.key).name) + '</span><i style="width:' + Math.round(t.n / max * 100) + '%"></i><em>' + t.n + "</em></div>"; }).join("") : '<p class="nc-note">لا بيانات.</p>') + "</div>";
    }

    function tAudit() {
        return '<p class="nc-note">كل تعديل على إعدادات الإشعارات (من عدّل وماذا وتاريخه). لا يمكن تعديل هذا السجل أو حذفه.</p><ul class="nc-log">' + (ui.audit.length ? ui.audit.map(function (a) {
            return '<li class="nc-li"><span class="nc-ico">📝</span><div class="nc-li-main"><b>' + esc(a.by || a.uid || "—") + "</b><p>" + esc((a.items || []).join(" • ")) + "</p><small>" + fmtDt(N.msOf({ createdAt: a.at })) + "</small></div></li>";
        }).join("") : '<li class="nc-empty">لا توجد تعديلات مسجّلة.</li>') + "</ul>";
    }
})();
