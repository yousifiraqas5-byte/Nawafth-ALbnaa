/* notif-center.js — مركز إدارة الإشعارات (داخل شاشة الصلاحيات)
 * يعمل فوق نظام الإشعارات القائم (script.js notify + activity-log.js) دون نظام مكرر:
 *   - الإعدادات: settings/notifications   - سجل التعديلات: notif_audit   - اطلاع كل مستخدم: notif_reads/{uid}
 *   - كتم نوع لمستخدم: permissions/{uid}.notifMuted   - صلاحيات المركز: permissions/{uid}.notifPerms {view,edit,log}
 * المنطق النقي في notif-calc.js (مُختبر). هنا الربط بـ Firestore والواجهة (تبويبات + بطاقات + لوحة جانبية للتفاصيل).
 * عند فشل أي تحميل تُعرض رسالة واضحة مع «إعادة المحاولة» — لا تُعرض بيانات وهمية أبداً. */
(function () {
    "use strict";
    var N = window.NotifCalc;
    if (!N) return;
    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
    var D = document;
    var settings = N.defaultSettings(), settingsErr = "", settingsLoaded = false, started = false;
    var ui = { tab: "overview", users: [], perms: {}, rows: [], reads: {}, audit: [], errs: [], drawer: null, gen: null, logFilter: { type: "", status: "", q: "" }, logUser: "", userQ: "", typeQ: "", loading: false };

    function esc(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
    function msg(t, k) { if (typeof showMessage === "function") showMessage(t, k); }
    function db() { return window.firebaseDb; }
    function ctx() { return (window.permNotifCtx && window.permNotifCtx()) || { uid: null, isAdmin: false, role: "", muted: [], perms: {} }; }
    function can(kind) { var c = ctx(); return !!(c.isAdmin || (c.perms && c.perms[kind] === true)); }
    function canEdit() { return can("edit") && !settingsErr; }
    function clone(o) { return JSON.parse(JSON.stringify(o)); }
    function fmtDt(ms) { if (!ms) return "—"; var d = new Date(ms), z = function (x) { return String(x).padStart(2, "0"); }; return z(d.getDate()) + "-" + z(d.getMonth() + 1) + "-" + d.getFullYear() + " " + z(d.getHours()) + ":" + z(d.getMinutes()); }
    function me() { var c = ctx(); return { uid: c.uid, email: c.email, isAdmin: c.isAdmin, role: c.role, muted: c.muted }; }
    function errText(e) {
        var code = (e && (e.code || e.message)) || "خطأ";
        if (/permission/i.test(code)) return "permission-denied — قواعد Firestore لا تسمح بهذه العملية (انشر القواعد المحدّثة أو راجع صلاحيات الحساب)";
        if (/unavailable|network|offline/i.test(code)) return "تعذّر الاتصال بالخادم (تحقق من الإنترنت)";
        return String(code);
    }

    // ---------- واجهة برمجية يستخدمها script.js و activity-log.js ----------
    window.NotifCenter = {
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
        if (started || !db() || !(window.firebaseAuth && window.firebaseAuth.currentUser)) return;   // الإعدادات للأعضاء: تبدأ بعد الدخول
        started = true;
        try {
            var fs = await import(FS_URL);
            fs.onSnapshot(fs.doc(db(), "settings", "notifications"), function (s) {
                settings = N.normalize(s.exists() ? s.data() : null); settingsErr = ""; settingsLoaded = true;
                changed(); if (D.getElementById("ncOverlay")) render();
            }, function (e) { started = false; settingsErr = errText(e); settingsLoaded = false; if (D.getElementById("ncOverlay")) render(); });
        } catch (e) { started = false; }
    }
    D.addEventListener("lazy-ready", start);
    if (window.__lazyDone) start();

    // ---------- تحميل البيانات (كل مصدر يُسجَّل خطؤه باسمه) ----------
    async function loadAll() {
        ui.loading = true; ui.errs = []; render();
        var fs = await import(FS_URL), d = db(), admin = ctx().isAdmin, logOk = can("log"), jobs = [];
        ui.users = []; ui.perms = {}; ui.reads = {}; ui.rows = []; ui.audit = [];
        function job(label, p, fn) { jobs.push(p.then(fn).catch(function (e) { ui.errs.push({ what: label, text: errText(e) }); })); }
        job("إعدادات الإشعارات", fs.getDoc(fs.doc(d, "settings", "notifications")), function (s) { settings = N.normalize(s.exists() ? s.data() : null); settingsErr = ""; settingsLoaded = true; });
        if (admin) {
            job("قائمة المستخدمين", fs.getDocs(fs.collection(d, "users")), function (s) { s.forEach(function (x) { ui.users.push(Object.assign({ id: x.id }, x.data())); }); });
            job("صلاحيات المستخدمين", fs.getDocs(fs.collection(d, "permissions")), function (s) { s.forEach(function (x) { ui.perms[x.id] = x.data(); }); });
        }
        if (logOk) {
            job("سجل الإشعارات", fs.getDocs(fs.query(fs.collection(d, "notifications"), fs.orderBy("createdAt", "desc"), fs.limit(200))), function (s) { s.forEach(function (x) { ui.rows.push(Object.assign({ id: x.id }, x.data())); }); });
            job("حالة القراءة", fs.getDocs(fs.collection(d, "notif_reads")), function (s) { s.forEach(function (x) { ui.reads[x.id] = x.data(); }); });
            job("سجل التعديلات", fs.getDocs(fs.query(fs.collection(d, "notif_audit"), fs.orderBy("at", "desc"), fs.limit(100))), function (s) { s.forEach(function (x) { ui.audit.push(Object.assign({ id: x.id }, x.data())); }); });
        }
        await Promise.all(jobs);
        ui.loading = false;
        if (ui.errs.some(function (e) { return e.what === "إعدادات الإشعارات"; })) settingsErr = ui.errs.filter(function (e) { return e.what === "إعدادات الإشعارات"; })[0].text;
        changed(); render();
    }
    window.ncRetry = function () { loadAll(); };
    function failed(label) { return ui.errs.filter(function (e) { return e.what === label; })[0]; }

    function userList() {
        return ui.users.map(function (u) {
            var p = ui.perms[u.id] || {}, role = "";
            try { role = window.PermCalc ? (window.PermCalc.isAdminEmail(u.email) ? "admin" : (window.PermCalc.detectRole(window.PermCalc.normalize(p)) || "custom")) : ""; } catch (e) {}
            return { uid: u.id, email: u.email || "", name: p.appName || u.displayName || u.email || u.id, role: role, isAdmin: role === "admin", muted: Array.isArray(p.notifMuted) ? p.notifMuted : [] };
        });
    }
    function nameOf(uid) { var u = userList().filter(function (x) { return x.uid === uid; })[0]; return u ? u.name : ""; }

    // ---------- الفتح والإغلاق ----------
    function close() { var o = D.getElementById("ncOverlay"); if (o) o.remove(); }
    async function open() {
        if (!can("view") && !can("edit") && !can("log")) { msg("لا تملك صلاحية إدارة الإشعارات.", "error"); return; }
        close(); start();
        var o = D.createElement("div"); o.id = "ncOverlay"; o.className = "waterx-overlay nc-overlay";
        o.addEventListener("click", function (e) { if (e.target === o) close(); });
        o.innerHTML = '<div class="waterx-modal nc-modal" role="dialog" aria-modal="true" dir="rtl"><div class="waterx-head"><span>🔔 إدارة الإشعارات</span><button type="button" class="waterx-close" aria-label="إغلاق" onclick="NotifCenter.close()">×</button></div><div class="nc-shell" id="ncShell"></div><div id="ncDrawerHost"></div></div>';
        D.body.appendChild(o);
        ui.tab = (can("view") || can("edit")) ? "overview" : "log"; ui.drawer = null; ui.gen = null; ui.logUser = ctx().uid || "";
        await loadAll();
    }

    // ---------- الهيكل ----------
    var TABS = [["overview", "نظرة عامة", "🏠", "any"], ["types", "أنواع الإشعارات", "🔔", "view"], ["users", "حسب المستخدم", "👥", "admin"], ["log", "سجل الإشعارات", "📜", "log"], ["general", "إعدادات عامة", "⚙️", "view"], ["audit", "سجل التعديلات", "📝", "log"]];
    function tabOk(t) { if (t[3] === "any") return true; if (t[3] === "admin") return ctx().isAdmin; if (t[3] === "view") return can("view") || can("edit"); return can(t[3]); }
    window.ncTab = function (t) { ui.tab = t; ui.drawer = null; render(); };

    function typesInfo() {
        var list = N.allTypes(settings, ui.rows), on = 0;
        list.forEach(function (m) { if (N.typeConf(settings, m.key).enabled) on++; });
        return { list: list, total: list.length, on: on, off: list.length - on, problems: N.problems(settings, ui.rows) };
    }

    function render() {
        var shell = D.getElementById("ncShell"); if (!shell) return;
        var tabs = TABS.filter(tabOk);
        if (!tabs.some(function (t) { return t[0] === ui.tab; })) ui.tab = tabs[0][0];
        var info = typesInfo(), keep = shell.querySelector(".nc-content"), st = keep ? keep.scrollTop : 0;
        var stat = function (n, l, cls, tab) { return '<button type="button" class="nc-stat ' + cls + '" onclick="ncTab(\'' + tab + '\')"><b>' + n + "</b><span>" + l + "</span></button>"; };
        var h = '<div class="nc-stats">' + stat(info.total, "أنواع الإشعارات", "", "types") + stat(info.on, "مفعّلة", "is-ok", "types") + stat(info.off, "معطّلة", info.off ? "is-off" : "", "types") + stat(info.problems.length, "بها مشاكل", info.problems.length ? "is-bad" : "", "overview") + "</div>" +
            '<div class="nc-tabs" role="tablist">' + tabs.map(function (t) { return '<button type="button" role="tab" class="nc-tab' + (ui.tab === t[0] ? " is-on" : "") + '" onclick="ncTab(\'' + t[0] + '\')"><span>' + t[2] + "</span>" + t[1] + "</button>"; }).join("") + "</div>" + banners() +
            '<div class="nc-content">' + ({ overview: vOverview, types: vTypes, users: vUsers, log: vLog, general: vGeneral, audit: vAudit }[ui.tab])(info) + "</div>";
        shell.innerHTML = h;
        var c = shell.querySelector(".nc-content"); if (c) c.scrollTop = st;
        if (ui.tab === "log") renderLogList();
        renderDrawer();
    }

    function banners() {
        var h = "";
        if (ui.loading) h += '<div class="nc-banner is-info">⏳ جارٍ تحميل البيانات…</div>';
        if (ui.errs.length) h += '<div class="nc-banner is-err"><b>تعذّر تحميل بعض البيانات — لا تُعرض بيانات بديلة:</b><ul>' + ui.errs.map(function (e) { return "<li><b>" + esc(e.what) + ":</b> " + esc(e.text) + "</li>"; }).join("") + '</ul><button type="button" class="perms-btn" onclick="ncRetry()">🔄 إعادة المحاولة</button></div>';
        else if (settingsErr) h += '<div class="nc-banner is-err"><b>تعذّر قراءة إعدادات الإشعارات:</b> ' + esc(settingsErr) + '<br><button type="button" class="perms-btn" onclick="ncRetry()">🔄 إعادة المحاولة</button></div>';
        if (!ui.loading && settings.paused) h += '<div class="nc-banner is-warn">⏸️ كل الإشعارات موقوفة مؤقتاً حالياً. <button type="button" class="nc-link nc-edit" onclick="ncPause(false)">إعادة التفعيل</button></div>';
        if (!ui.loading && !settingsErr && !canEdit() && ctx().uid && ui.tab !== "log" && ui.tab !== "audit" && ui.tab !== "overview") h += '<div class="nc-banner is-info">عرض فقط — لا تملك صلاحية تعديل الإعدادات.</div>';
        return h;
    }

    // ---------- نظرة عامة ----------
    function vOverview(info) {
        var h = '<div class="nc-cards2"><div class="nc-panel"><h4>الحالة</h4><p>' + (settings.paused ? "⏸️ الإشعارات موقوفة مؤقتاً" : "✅ الإشعارات تعمل") + "</p><p class=\"nc-muted\">منع التكرار: " + (settings.dedupeMinutes ? settings.dedupeMinutes + " دقيقة" : "غير مفعّل") + " · مدة البقاء: " + (settings.retentionDays ? settings.retentionDays + " يوم" : "للأبد") + " · أوقات الدوام: " + (settings.hours.enabled ? settings.hours.from + "–" + settings.hours.to : "غير مفعّلة") + '</p><div class="nc-btns"><button type="button" class="perms-btn is-secondary" onclick="ncTab(\'types\')">أنواع الإشعارات</button><button type="button" class="perms-btn is-secondary" onclick="ncTab(\'general\')">إعدادات عامة</button></div></div>';
        h += '<div class="nc-panel"><h4>المشاكل (' + info.problems.length + ")</h4>" + (info.problems.length ? '<ul class="nc-plist">' + info.problems.map(function (p) { return '<li><button type="button" class="nc-link" onclick="ncOpenType(\'' + esc(p.key) + "')\">" + N.typeMeta(p.key).icon + " " + esc(N.typeMeta(p.key).name) + "</button><span>" + esc(p.text) + "</span></li>"; }).join("") + "</ul>" : '<p class="nc-muted">لا توجد مشاكل مكتشفة 👍</p>') + "</div></div>";
        if (can("log")) {
            var f = failed("سجل الإشعارات");
            var s = N.stats(ui.rows, (ui.reads[ui.logUser] || {}).seen || 0);
            h += '<div class="nc-panel"><h4>آخر 200 إشعار</h4>' + (f ? '<p class="nc-muted">تعذّر تحميل السجل (انظر الرسالة أعلاه).</p>' : '<div class="nc-mini"><span><b>' + s.total + "</b> إجمالي</span><span><b>" + s.pushSent + "</b> أُرسلت خارج النظام</span><span><b>" + s.failed + "</b> فشل</span><span><b>" + s.unread + "</b> غير مقروءة لديك</span></div>" +
                (s.top.length ? '<p class="nc-muted">الأكثر استخداماً: ' + s.top.map(function (t) { return esc(N.typeMeta(t.key).name) + " (" + t.n + ")"; }).join("، ") + "</p>" : "")) + "</div>";
        }
        return h;
    }

    // ---------- أنواع الإشعارات (بطاقات) ----------
    window.ncTypeQ = function (v) { ui.typeQ = v; var g = D.getElementById("ncTypeGrid"); if (g) g.innerHTML = typeCards(); };
    function typeCards() {
        var q = ui.typeQ.trim().toLowerCase(), info = typesInfo(), ed = canEdit();
        var list = info.list.filter(function (m) { return !q || (m.name + " " + m.key + " " + (m.desc || "")).toLowerCase().indexOf(q) !== -1; });
        if (!list.length) return '<p class="nc-empty">لا توجد أنواع مطابقة.</p>';
        return list.map(function (m) {
            var c = N.typeConf(settings, m.key), k = esc(m.key), bad = info.problems.some(function (p) { return p.key === m.key; });
            return '<div class="nc-tcard' + (c.enabled ? "" : " is-off") + (bad ? " has-bad" : "") + '"><div class="nc-tcard-top"><span class="nc-ico">' + m.icon + '</span><label class="nc-switch" title="' + (c.enabled ? "إيقاف" : "تشغيل") + '"><input type="checkbox" ' + (c.enabled ? "checked " : "") + (ed ? "" : "disabled ") + "onchange=\"ncQuick('" + k + "',this.checked)\"><i></i></label></div>" +
                "<h4>" + esc(m.name) + "</h4><p>" + esc(m.desc || "") + '</p><div class="nc-tcard-foot"><span class="nc-prio is-' + c.priority + '">' + esc(N.PRIORITIES[c.priority]) + "</span>" + (bad ? '<span class="nc-badge is-bad">⚠ مشكلة</span>' : "") + (m.discovered ? '<span class="nc-badge">جديد</span>' : "") +
                "<button type=\"button\" class=\"nc-gear\" onclick=\"ncOpenType('" + k + "')\">⚙️ إعدادات</button></div></div>";
        }).join("");
    }
    function vTypes() {
        return '<div class="nc-bar"><input type="search" placeholder="ابحث عن نوع إشعار…" value="' + esc(ui.typeQ) + '" oninput="ncTypeQ(this.value)"></div><div class="nc-grid" id="ncTypeGrid">' + typeCards() + "</div>";
    }

    // حفظ الإعدادات (دائماً من نسخة المحفوظ + التغيير فقط، حتى لا تختلط تعديلات الألسنة)
    async function saveSettings(next, okText) {
        if (!can("edit")) return false;
        next = N.normalize(next);
        var items = N.diffSettings(settings, next);
        try {
            var fs = await import(FS_URL), c = ctx();
            await fs.setDoc(fs.doc(db(), "settings", "notifications"), Object.assign({}, next, { updatedAt: fs.serverTimestamp(), updatedBy: c.uid || "" }));
            settings = next; settingsErr = ""; changed();
            msg(okText || "تم حفظ إعدادات الإشعارات");
            if (items.length) {
                try { await fs.addDoc(fs.collection(db(), "notif_audit"), { at: fs.serverTimestamp(), uid: c.uid || "", by: (window.permDisplayName && window.permDisplayName()) || c.email || "", items: items }); ui.audit.unshift({ at: Date.now(), by: (window.permDisplayName && window.permDisplayName()) || c.email || "", items: items }); }
                catch (e2) { msg("حُفظت الإعدادات لكن تعذّر تسجيل التعديل بالسجل: " + errText(e2), "error"); }
            }
            return true;
        } catch (e) { msg("تعذر الحفظ: " + errText(e), "error"); return false; }
    }
    window.ncQuick = async function (key, on) {
        var next = clone(settings); next.types = next.types || {}; next.types[key] = N.typeConf(next, key); next.types[key].enabled = !!on;
        await saveSettings(next, (on ? "تم تفعيل «" : "تم تعطيل «") + N.typeMeta(key).name + "»");
        render();
    };
    window.ncPause = async function (on) { var next = clone(settings); next.paused = !!on; await saveSettings(next, on ? "تم إيقاف كل الإشعارات مؤقتاً" : "تمت إعادة تفعيل كل الإشعارات"); ui.gen = null; render(); };

    // ---------- اللوحة الجانبية: إعدادات نوع ----------
    window.ncOpenType = function (key) { ui.tab = ui.tab === "overview" ? ui.tab : ui.tab; ui.drawer = { kind: "type", key: key, conf: clone(N.typeConf(settings, key)) }; render(); };
    window.ncCloseDrawer = function () { ui.drawer = null; renderDrawer(); };
    function renderDrawer() {
        var host = D.getElementById("ncDrawerHost"); if (!host) return;
        var dr = ui.drawer;
        if (!dr) { host.innerHTML = ""; return; }
        var ed = canEdit();
        if (dr.kind === "type") {
            var m = N.typeMeta(dr.key), c = dr.conf, roles = ["admin", "manager", "engineer", "viewer", "custom"], users = userList(), k = esc(dr.key);
            var dirty = JSON.stringify(c) !== JSON.stringify(N.typeConf(settings, dr.key));
            var rec = c.to.mode === "custom" ? '<div class="nc-recip"><b>الأدوار</b><div class="nc-chips">' + roles.map(function (r) { return '<label class="nc-chip"><input type="checkbox" ' + (c.to.roles.indexOf(r) !== -1 ? "checked " : "") + (ed ? "" : "disabled ") + "onchange=\"ncDr('role','" + r + "',this.checked)\"><span>" + esc(N.ROLES[r]) + "</span></label>"; }).join("") + "</div><b>مستخدمون محدّدون</b>" +
                (users.length ? '<div class="nc-chips">' + users.map(function (u) { return '<label class="nc-chip"><input type="checkbox" ' + (c.to.uids.indexOf(u.uid) !== -1 ? "checked " : "") + (ed ? "" : "disabled ") + "onchange=\"ncDr('uid','" + esc(u.uid) + "',this.checked)\"><span>" + esc(u.name) + "</span></label>"; }).join("") + "</div>" : '<p class="nc-muted">اختيار مستخدمين محددين متاح للمدير فقط' + (failed("قائمة المستخدمين") ? " (تعذّر تحميل القائمة)" : "") + ".</p>") + "</div>" : "";
            var d = ed ? "" : "disabled ";
            host.innerHTML = '<div class="nc-drawer-bg" onclick="ncCloseDrawer()"></div><aside class="nc-drawer" role="dialog" aria-label="إعدادات ' + esc(m.name) + '"><div class="nc-drawer-head"><span class="nc-ico">' + m.icon + "</span><div><h3>" + esc(m.name) + "</h3><small>" + esc(m.desc || "") + '</small></div><button type="button" class="waterx-close" onclick="ncCloseDrawer()" aria-label="إغلاق">×</button></div>' +
                '<div class="nc-drawer-body">' +
                '<div class="nc-field nc-field-row"><div><b>تفعيل الإشعار</b><small>إيقافه يمنع إنشاء هذا النوع من الإشعارات</small></div><label class="nc-switch"><input type="checkbox" ' + (c.enabled ? "checked " : "") + d + "onchange=\"ncDr('enabled',null,this.checked)\"><i></i></label></div>" +
                '<div class="nc-field"><b>الأولوية</b><div class="nc-seg">' + Object.keys(N.PRIORITIES).map(function (p) { return '<button type="button" class="' + (c.priority === p ? "is-on is-" + p : "") + '" ' + d + "onclick=\"ncDr('priority','" + p + "')\">" + esc(N.PRIORITIES[p]) + "</button>"; }).join("") + "</div></div>" +
                '<div class="nc-field"><b>طريقة وصول الإشعار</b>' +
                '<label class="nc-check"><input type="checkbox" ' + (c.inApp ? "checked " : "") + d + "onchange=\"ncDr('inApp',null,this.checked)\"> 🔔 داخل النظام (قائمة الإشعارات)</label>" +
                '<label class="nc-check"><input type="checkbox" ' + (c.toast ? "checked " : "") + d + "onchange=\"ncDr('toast',null,this.checked)\"> 💬 نافذة منبثقة عند وصوله</label>" +
                '<label class="nc-check' + (m.push ? "" : " is-dim") + '"><input type="checkbox" ' + (c.push && m.push ? "checked " : "") + (m.push ? d : "disabled ") + "onchange=\"ncDr('push',null,this.checked)\"> 📱 خارج النظام (إشعار الهاتف)" + (m.push ? "" : " — غير مدعوم لهذا النوع حالياً") + "</label></div>" +
                '<div class="nc-field"><b>المستلمون</b><div class="nc-seg"><button type="button" class="' + (c.to.mode === "all" ? "is-on" : "") + '" ' + d + 'onclick="ncDr(\'mode\',\'all\')">الجميع</button><button type="button" class="' + (c.to.mode === "custom" ? "is-on" : "") + '" ' + d + 'onclick="ncDr(\'mode\',\'custom\')">محدّدون</button></div>' + rec + "</div></div>" +
                '<div class="nc-drawer-foot">' + (ed ? '<button type="button" class="perms-btn" ' + (dirty ? "" : "disabled ") + 'onclick="ncDrSave()">💾 حفظ</button><button type="button" class="perms-btn is-secondary" ' + (dirty ? "" : "disabled ") + 'onclick="ncDrUndo()">↩️ تراجع عن التعديلات</button><button type="button" class="perms-btn is-secondary" onclick="ncDrDefault()">استرجاع الافتراضي</button>' : "") + '<button type="button" class="perms-btn is-secondary" onclick="ncCloseDrawer()">إغلاق</button><small>' + (dirty ? "توجد تعديلات غير محفوظة" : "") + "</small></div></aside>";
        } else if (dr.kind === "user") {
            var u = userList().filter(function (x) { return x.uid === dr.uid; })[0];
            if (!u) { host.innerHTML = ""; return; }
            var muted = dr.muted, dirtyU = JSON.stringify(muted.slice().sort()) !== JSON.stringify(u.muted.slice().sort());
            host.innerHTML = '<div class="nc-drawer-bg" onclick="ncCloseDrawer()"></div><aside class="nc-drawer" role="dialog"><div class="nc-drawer-head"><span class="nc-ico">👤</span><div><h3>' + esc(u.name) + "</h3><small>" + esc(u.email) + " — " + esc(N.ROLES[u.role] || "") + '</small></div><button type="button" class="waterx-close" onclick="ncCloseDrawer()" aria-label="إغلاق">×</button></div><div class="nc-drawer-body"><p class="nc-muted">حدّد الأنواع التي تصل لهذا المستخدم. غير المحدّد لا يصله ولا يظهر عنده.</p>' +
                '<div class="nc-btns"><button type="button" class="nc-link" onclick="ncUserAll(true)">تحديد الكل</button><button type="button" class="nc-link" onclick="ncUserAll(false)">إلغاء الكل</button></div>' +
                N.allTypes(settings, ui.rows).map(function (m) {
                    var c2 = N.typeConf(settings, m.key), blocked = !c2.enabled || !N.isRecipient(c2, u);
                    return '<label class="nc-check' + (blocked ? " is-dim" : "") + '"><input type="checkbox" ' + (muted.indexOf(m.key) === -1 ? "checked " : "") + "onchange=\"ncUserType('" + esc(m.key) + "',this.checked)\"> " + m.icon + " " + esc(m.name) + (blocked ? " <small>(مستثنى بإعدادات النوع)</small>" : "") + "</label>";
                }).join("") + '</div><div class="nc-drawer-foot"><button type="button" class="perms-btn" ' + (dirtyU ? "" : "disabled ") + 'onclick="ncUserSave()">💾 حفظ</button><button type="button" class="perms-btn is-secondary" ' + (dirtyU ? "" : "disabled ") + 'onclick="ncUserUndo()">↩️ تراجع</button><button type="button" class="perms-btn is-secondary" onclick="ncCloseDrawer()">إغلاق</button></div></aside>';
        }
    }
    window.ncDr = function (f, v, on) {
        var c = ui.drawer.conf;
        if (f === "enabled" || f === "inApp" || f === "toast" || f === "push") c[f] = !!on;
        else if (f === "priority") c.priority = v;
        else if (f === "mode") c.to.mode = v;
        else if (f === "role" || f === "uid") { var a = f === "role" ? c.to.roles : c.to.uids, i = a.indexOf(v); if (on && i === -1) a.push(v); if (!on && i !== -1) a.splice(i, 1); }
        renderDrawer();
    };
    window.ncDrUndo = function () { ui.drawer.conf = clone(N.typeConf(settings, ui.drawer.key)); renderDrawer(); };
    window.ncDrDefault = function () { ui.drawer.conf = clone(N.typeConf(N.defaultSettings(), ui.drawer.key)); renderDrawer(); };
    window.ncDrSave = async function () {
        var next = clone(settings), key = ui.drawer.key; next.types = next.types || {}; next.types[key] = clone(ui.drawer.conf);
        if (await saveSettings(next, "تم حفظ إعدادات «" + N.typeMeta(key).name + "»")) { ui.drawer = null; render(); } else renderDrawer();
    };

    // ---------- حسب المستخدم ----------
    window.ncUserQ = function (v) { ui.userQ = v; var g = D.getElementById("ncUserGrid"); if (g) g.innerHTML = userCards(); };
    function userCards() {
        var q = ui.userQ.trim().toLowerCase(), types = N.allTypes(settings, ui.rows).length;
        var list = userList().filter(function (u) { return !u.isAdmin && (!q || (u.name + " " + u.email).toLowerCase().indexOf(q) !== -1); });
        if (!list.length) return '<p class="nc-empty">لا يوجد مستخدمون مطابقون.</p>';
        return list.map(function (u) {
            return '<button type="button" class="nc-ucard" onclick="ncOpenUser(\'' + esc(u.uid) + '\')"><span class="nc-avatar">' + esc((u.name || "?").charAt(0)) + "</span><span class=\"nc-ucard-main\"><b>" + esc(u.name) + "</b><small>" + esc(u.email) + '</small></span><span class="nc-prio">' + (types - u.muted.length) + " / " + types + " أنواع</span></button>";
        }).join("");
    }
    function vUsers() {
        var f = failed("قائمة المستخدمين") || failed("صلاحيات المستخدمين");
        if (f) return '<p class="nc-empty">تعذّر تحميل المستخدمين — استخدم «إعادة المحاولة» أعلاه.</p>';
        return '<div class="nc-bar"><input type="search" placeholder="ابحث باسم أو بريد…" value="' + esc(ui.userQ) + '" oninput="ncUserQ(this.value)"></div><div class="nc-ulist" id="ncUserGrid">' + userCards() + "</div>";
    }
    window.ncOpenUser = function (uid) { var u = userList().filter(function (x) { return x.uid === uid; })[0]; if (!u) return; ui.drawer = { kind: "user", uid: uid, muted: u.muted.slice() }; renderDrawer(); };
    window.ncUserType = function (k, receives) { var m = ui.drawer.muted, i = m.indexOf(k); if (!receives && i === -1) m.push(k); if (receives && i !== -1) m.splice(i, 1); renderDrawer(); };
    window.ncUserAll = function (on) { ui.drawer.muted = on ? [] : N.allTypes(settings, ui.rows).map(function (m) { return m.key; }); renderDrawer(); };
    window.ncUserUndo = function () { var u = userList().filter(function (x) { return x.uid === ui.drawer.uid; })[0]; ui.drawer.muted = u.muted.slice(); renderDrawer(); };
    window.ncUserSave = async function () {
        var dr = ui.drawer, u = userList().filter(function (x) { return x.uid === dr.uid; })[0]; if (!u) return;
        try {
            var fs = await import(FS_URL), c = ctx();
            await fs.setDoc(fs.doc(db(), "permissions", u.uid), { notifMuted: dr.muted }, { merge: true });
            ui.perms[u.uid] = Object.assign({}, ui.perms[u.uid] || {}, { notifMuted: dr.muted.slice() });
            msg("تم حفظ إشعارات " + u.name);
            try {
                var added = dr.muted.filter(function (k) { return u.muted.indexOf(k) === -1; }).length, removed = u.muted.filter(function (k) { return dr.muted.indexOf(k) === -1; }).length;
                await fs.addDoc(fs.collection(db(), "notif_audit"), { at: fs.serverTimestamp(), uid: c.uid || "", by: (window.permDisplayName && window.permDisplayName()) || c.email || "", items: ["إشعارات المستخدم " + u.name + ": أُوقف " + added + " نوع وأُعيد " + removed + " نوع"] });
            } catch (e2) { msg("حُفظت الإعدادات لكن تعذّر تسجيل التعديل بالسجل: " + errText(e2), "error"); }
            if (typeof window.permsReload === "function") window.permsReload();
            ui.drawer = null; render();
        } catch (e) { msg("تعذر الحفظ: " + errText(e), "error"); }
    };

    // ---------- سجل الإشعارات ----------
    function seenOf(uid) { return (ui.reads[uid] && ui.reads[uid].seen) || 0; }
    function logUserOpts() { var us = userList(), o = {}; if (!us.length) { o[ctx().uid || ""] = "أنا"; return o; } us.forEach(function (u) { o[u.uid] = u.name; }); return o; }
    function opts(o, v) { return Object.keys(o).map(function (k) { return '<option value="' + esc(k) + '"' + (String(v) === k ? " selected" : "") + ">" + esc(o[k]) + "</option>"; }).join(""); }
    window.ncLog = function (k, v) { ui.logFilter[k] = v; renderLogList(); };
    window.ncLogUser = function (v) { ui.logUser = v; render(); };
    function vLog() {
        var f = failed("سجل الإشعارات");
        if (f) return '<p class="nc-empty">تعذّر تحميل السجل — استخدم «إعادة المحاولة» أعلاه.</p>';
        var types = { "": "كل الأنواع" }; N.allTypes(settings, ui.rows).forEach(function (m) { types[m.key] = m.name; });
        var sts = { "": "كل الحالات", sent: "مرسل (خارج النظام)", read: "مقروء", unread: "غير مقروء", failed: "فشل الإرسال" };
        return '<div class="nc-bar nc-filters"><input type="search" placeholder="بحث بالنص…" value="' + esc(ui.logFilter.q) + '" oninput="ncLog(\'q\',this.value)"><select onchange="ncLog(\'type\',this.value)">' + opts(types, ui.logFilter.type) + '</select><select onchange="ncLog(\'status\',this.value)">' + opts(sts, ui.logFilter.status) + "</select>" +
            '<label>القراءة لدى <select onchange="ncLogUser(this.value)">' + opts(logUserOpts(), ui.logUser) + '</select></label></div><p class="nc-muted" id="ncLogCount"></p><ul class="nc-log" id="ncLogList"></ul>';
    }
    function renderLogList() {
        var host = D.getElementById("ncLogList"); if (!host) return;
        var seen = seenOf(ui.logUser), list = N.filterLog(ui.rows, ui.logFilter, seen), us = userList();
        host.innerHTML = list.length ? list.slice(0, 150).map(function (r) {
            var key = N.typeKey(r), m = N.typeMeta(key), st = N.statusOf(r, seen), rec = N.recipientsOf(settings, r, us);
            return '<li class="nc-li"><span class="nc-ico">' + m.icon + '</span><div class="nc-li-main"><b>' + esc(r.title || "") + "</b><p>" + esc(r.body || "") + "</p><small>" + esc(m.name) + " · " + fmtDt(N.msOf(r)) + (r.byUid ? " · من: " + esc(nameOf(r.byUid) || "—") : "") + " · " + esc(N.PRIORITIES[r.priority] || "عادي") + (us.length ? " · المستلمون: " + rec.length : "") + "</small>" +
                (us.length && rec.length ? "<details><summary>من يصلهم</summary>" + esc(rec.map(function (u) { return u.name; }).join("، ")) + "</details>" : "") + '</div><span class="nc-st is-' + st + '">' + N.STATUS_LABELS[st] + "</span></li>";
        }).join("") : '<li class="nc-empty">لا توجد إشعارات مطابقة.</li>';
        var c = D.getElementById("ncLogCount"); if (c) c.textContent = list.length + " من " + ui.rows.length + " (آخر 200 إشعار)";
    }

    // ---------- إعدادات عامة ----------
    function genDraft() { if (!ui.gen) ui.gen = { paused: settings.paused, dedupeMinutes: settings.dedupeMinutes, retentionDays: settings.retentionDays, hours: clone(settings.hours) }; return ui.gen; }
    function genDirty() { var g = ui.gen; return !!g && JSON.stringify([g.paused, g.dedupeMinutes, g.retentionDays, g.hours]) !== JSON.stringify([settings.paused, settings.dedupeMinutes, settings.retentionDays, settings.hours]); }
    function vGeneral() {
        var g = genDraft(), ed = canEdit() ? "" : "disabled ", dirty = genDirty();
        return '<div class="nc-cards2"><div class="nc-panel"><h4>⏸️ التحكم العام</h4><p class="nc-muted">إيقاف كل الإشعارات مؤقتاً يمنع إنشاء أي إشعار جديد ولا يحذف القديم. يُطبَّق فوراً.</p>' +
            (settings.paused ? '<button type="button" class="perms-btn" ' + ed + 'onclick="ncPause(false)">▶️ إعادة تفعيل كل الإشعارات</button>' : '<button type="button" class="perms-btn is-danger" ' + ed + 'onclick="ncPause(true)">⏸️ إيقاف كل الإشعارات مؤقتاً</button>') + "</div>" +
            '<div class="nc-panel"><h4>🔁 منع التكرار</h4><label class="nc-inl">منع نفس الإشعار خلال <input class="nc-num" type="number" min="0" max="1440" ' + ed + 'value="' + g.dedupeMinutes + '" onchange="ncGen(\'dedupeMinutes\',this.value)"> دقيقة</label><p class="nc-muted">0 = بدون منع.</p></div>' +
            '<div class="nc-panel"><h4>🗓️ مدة بقاء الإشعار</h4><label class="nc-inl">يبقى بالقائمة <input class="nc-num" type="number" min="0" max="3650" ' + ed + 'value="' + g.retentionDays + '" onchange="ncGen(\'retentionDays\',this.value)"> يوم</label><p class="nc-muted">0 = للأبد. الإخفاء من العرض فقط والسجل يبقى محفوظاً.</p></div>' +
            '<div class="nc-panel"><h4>🕗 أوقات الدوام</h4><label class="nc-check"><input type="checkbox" ' + (g.hours.enabled ? "checked " : "") + ed + 'onchange="ncGenHours(\'enabled\',this.checked)"> تفعيل (خارج الدوام تُمنع النوافذ المنبثقة والإرسال خارج النظام، وتبقى الإشعارات بالقائمة)</label><div class="nc-inl"><label>من <input type="time" ' + ed + 'value="' + esc(g.hours.from) + '" onchange="ncGenHours(\'from\',this.value)"></label><label>إلى <input type="time" ' + ed + 'value="' + esc(g.hours.to) + '" onchange="ncGenHours(\'to\',this.value)"></label></div></div></div>' +
            '<div class="nc-savebar"><button type="button" class="perms-btn" ' + (dirty && !ed ? "" : "disabled ") + 'onclick="ncGenSave()">💾 حفظ التغييرات</button><button type="button" class="perms-btn is-secondary" ' + (dirty ? "" : "disabled ") + 'onclick="ncGenUndo()">↩️ تراجع</button><small>' + (dirty ? "توجد تغييرات غير محفوظة" : "كل شيء محفوظ") + "</small></div>";
    }
    window.ncGen = function (f, v) { genDraft()[f] = Math.max(0, Math.floor(Number(v) || 0)); render(); };
    window.ncGenHours = function (f, v) { genDraft().hours[f] = v; render(); };
    window.ncGenUndo = function () { ui.gen = null; render(); };
    window.ncGenSave = async function () {
        var g = genDraft(), next = clone(settings); next.paused = g.paused; next.dedupeMinutes = g.dedupeMinutes; next.retentionDays = g.retentionDays; next.hours = clone(g.hours);
        if (await saveSettings(next, "تم حفظ الإعدادات العامة")) ui.gen = null;
        render();
    };

    // ---------- سجل التعديلات ----------
    function vAudit() {
        if (failed("سجل التعديلات")) return '<p class="nc-empty">تعذّر تحميل سجل التعديلات — استخدم «إعادة المحاولة» أعلاه.</p>';
        return '<p class="nc-muted">كل تعديل على إعدادات الإشعارات (من عدّل وماذا وتاريخه). لا يمكن تعديل هذا السجل أو حذفه.</p><ul class="nc-log">' + (ui.audit.length ? ui.audit.map(function (a) {
            return '<li class="nc-li"><span class="nc-ico">📝</span><div class="nc-li-main"><b>' + esc(a.by || a.uid || "—") + "</b><p>" + esc((a.items || []).join(" • ")) + "</p><small>" + fmtDt(N.msOf({ createdAt: a.at })) + "</small></div></li>";
        }).join("") : '<li class="nc-empty">لا توجد تعديلات مسجّلة بعد.</li>') + "</ul>";
    }
})();
