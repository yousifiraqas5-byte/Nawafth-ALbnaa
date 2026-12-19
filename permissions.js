/* ============================================================
   permissions.js — إدارة الصلاحيات حسب المستخدم والقسم (الواجهة والربط)
   ------------------------------------------------------------
   يعتمد على: perm-calc.js (المنطق) + script.js (getFirestoreDB, showMessage,
   showPage, escapeHTML, currentUser, handleAuthStateChanged).
   البيانات في Firestore:
     permissions/{uid}  settings/access  users/{uid}
   التطبيق الفعلي للمنع يتم في firestore.rules؛ ما هنا يضيف رسائل واضحة وإخفاء
   الأقسام غير المسموحة فقط.
   ============================================================ */
(function () {
    "use strict";

    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
    var FN_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-functions.js";

    // أزرار الصفحة الرئيسية -> القسم
    var OPENERS = {
        openStorage: "storage", openKitchen: "kitchen", openFuelTanks: "fuel", openWater: "water", openOxygen: "oxygen", openElectricity: "electricity",
        openEms: "ems", openMedWaste: "medwaste", openMedicalDevices: "medical", openMechanics: "mechanics",
        openHospitalBuildings: "buildings", openReports: "reports", openPurchases: "purchases", openTasks: "tasks"
    };

    var state = {
        loaded: false, enforce: false, publicSections: [], publicDraft: null, signedIn: false, uid: null, email: null,
        isAdmin: false, perms: null,
        users: [], permsByUid: {}, selectedUid: null, draft: null, filter: ""
    };
    window.PermState = state;

    function db() { return typeof getFirestoreDB === "function" ? getFirestoreDB() : null; }
    function esc(t) { return typeof escapeHTML === "function" ? escapeHTML(t) : String(t == null ? "" : t); }
    function msg(t, kind) { if (typeof showMessage === "function") showMessage(t, kind); }
    function sectionName(key) {
        var s = PermCalc.SECTIONS.filter(function (x) { return x.key === key; })[0];
        return s ? s.name : key;
    }

    // ---------- واجهة برمجية عامة يستخدمها script.js ----------
    window.permCan = function (section, action) {
        return PermCalc.can({
            signedIn: state.signedIn, isAdmin: state.isAdmin, enforce: state.enforce, publicSections: state.publicSections, perms: state.perms
        }, section, action);
    };

    // تُستدعى من requireLoginForWrite بعد التأكد من تسجيل الدخول
    window.permIsAdmin = function () { return !!state.isAdmin; };

    // الاسم الذي يحدده المدير لهذا الحساب (يظهر داخل البرنامج بدل البريد). فارغ إن لم يُحدَّد.
    // قيد «النفايات الطبية: الشهر الحالي فقط» (يحدده المدير لمستخدم معيّن؛ المدير نفسه غير مقيّد)
    // مشاهد شاشة الصلاحيات (قراءة فقط): يحدده المدير لمستخدم معيّن
    function isViewer() { return !state.isAdmin && !!(state.perms && state.perms.viewPerms === true); }
    // صلاحيات «إدارة الإشعارات» (يمنحها المدير): view / edit / log
    function notifPermsOf(doc) { var n = doc && doc.notifPerms && typeof doc.notifPerms === "object" ? doc.notifPerms : {}; return { view: n.view === true, edit: n.edit === true, log: n.log === true }; }
    function hasNotifAccess() { var n = notifPermsOf(state.perms); return !state.isAdmin && (n.view || n.edit || n.log); }
    // سياق المستخدم الحالي لمركز الإشعارات (الدور + المكتوم + صلاحيات المركز)
    window.permNotifCtx = function () {
        var role = "";
        try { role = state.isAdmin ? "admin" : (state.perms ? (PermCalc.detectRole(PermCalc.normalize(state.perms)) || "custom") : ""); } catch (e) {}
        return { uid: state.uid, email: state.email, isAdmin: !!state.isAdmin, role: role,
                 muted: state.perms && Array.isArray(state.perms.notifMuted) ? state.perms.notifMuted : [], perms: state.isAdmin ? { view: true, edit: true, log: true } : notifPermsOf(state.perms) };
    };
    window.permsReload = function () { loadAdminData(); };
    // يستلم إشعاراً عندما يضيف مستخدم آخر شيئاً (يحدده المدير لكل مستخدم)
    // هل يصل هذا المستخدم إشعار عند إضافة المستخدم fromUid؟ (القائمة التي يحددها المدير؛ وللتوافق: القديم «الكل»)
    window.permNotifyFrom = function (fromUid) {
        if (state.isAdmin && fromUid) return true; // المدير لا يملك مستند صلاحيات، فيصله إشعار إضافة كل المستخدمين (يمكن ضبط الأنواع من إدارة الإشعارات)
        var pp = state.perms;
        if (!pp || !fromUid) return false;
        if (Array.isArray(pp.notifyFrom)) return pp.notifyFrom.indexOf(fromUid) !== -1;
        return pp.notifyOthers === true;
    };
    window.permCanViewPerms = function () { return !!state.isAdmin || isViewer(); };

    window.permMwCurrentOnly = function () {
        return !state.isAdmin && !!(state.perms && state.perms.mwCurrentOnly === true);
    };

    window.permDisplayName = function () {
        var n = state.perms && typeof state.perms.appName === "string" ? state.perms.appName.trim() : "";
        return n;
    };

    window.permCheckWrite = function (section, action) {
        if (!section) return true;
        if (window.permCan(section, action || "edit")) return true;
        var labels = PermCalc.ACTION_LABELS;
        msg("ليست لديك صلاحية (" + (labels[action || "edit"] || "تعديل") + ") في قسم «" + sectionName(section) + "». تواصل مع المدير.", "error");
        return false;
    };

    // ---------- تحميل الحالة عند تغيّر المستخدم ----------
    var lastAuthKey; // لمنع التحميل المزدوج (يُستدعى مبكراً ثم من script.js)
    window.permsApplyUi = function () { applyUi(); };
    window.permsOnAuth = async function (user) {
        var key = user ? user.uid : "";
        if (lastAuthKey === key) { if (state.loaded) applyUi(); return; }
        lastAuthKey = key;
        state.signedIn = !!user;
        state.uid = user ? user.uid : null;
        state.email = user ? (user.email || "") : null;
        state.isAdmin = !!user && PermCalc.isAdminEmail(user.email);
        state.perms = null;

        // عرض فوري من آخر صلاحيات محفوظة بهذا المتصفح (للواجهة فقط؛ القواعد في Firebase هي الحماية الفعلية)
        // ثم يُتحقق من Firebase بالخلفية ويُصحَّح العرض إن تغيّرت
        try {
            var cached = JSON.parse(localStorage.getItem("permsCache:" + key) || "null");
            if (cached && cached.v === 1) {
                state.enforce = cached.enforce === true;
                state.publicSections = PermCalc.normalizePublic(cached.publicSections || []);
                state.perms = cached.perms || null;
                state.loaded = true;
                applyUi();
            }
        } catch (e) { /* التخزين غير متاح: نكمل بالتحميل العادي */ }

        var database = db();
        if (!database) { state.loaded = true; applyUi(); return; }

        // إن تأخّر Firebase (شبكة بطيئة/أول دخول بلا نسخة محفوظة) لا نترك المستخدم أمام «جارٍ التحميل» أكثر من ثوانٍ:
        // نعرض الأقسام حسب المعروف حالياً ثم يُصحَّح العرض تلقائياً عند وصول الصلاحيات الفعلية.
        if (!state.loaded) {
            setTimeout(function () {
                if (lastAuthKey === key && !state.loaded) { state.loaded = true; applyUi(); }
            }, 3000);
        }

        try {
            var fs = await import(FS_URL);

            // قراءة الإعدادات وصلاحيات المستخدم بالتوازي (أسرع من الانتظار المتتالي)
            var pAccess = fs.getDoc(fs.doc(database, "settings", "access"));
            var pPerms = user ? fs.getDoc(fs.doc(database, "permissions", user.uid)) : null;
            if (pPerms) pPerms.catch(function () {});
            pAccess.catch(function () {});

            // هل الفرض مفعّل؟ (قراءة مفتوحة حتى للزائر)
            try {
                var s = await pAccess;
                state.enforce = s.exists() && s.data().enforce === true;
                state.publicSections = PermCalc.normalizePublic(s.exists() ? s.data().publicSections : []);
            } catch (e) { console.warn("تعذر قراءة إعدادات الوصول:", e); }

            if (user) {
                // صلاحيات هذا المستخدم (مرتبطة بـ uid)
                try {
                    var p = await pPerms;
                    state.perms = p.exists() ? p.data() : null;
                } catch (e) { console.warn("تعذر قراءة الصلاحيات:", e); }

                // ملف تعريف المستخدم: يُكتب في الخلفية دون تأخير عرض الأقسام
                try {
                    var profile = {
                        uid: user.uid, email: user.email || "", displayName: user.displayName || "",
                        lastLoginAt: fs.serverTimestamp()
                    };
                    fs.setDoc(fs.doc(database, "users", user.uid), profile, { merge: true })
                        .catch(function (e) { console.warn("تعذر تحديث ملف المستخدم:", e); });
                } catch (e) { console.warn("تعذر تحديث ملف المستخدم:", e); }
            }
        } catch (e) {
            console.error("خطأ تحميل الصلاحيات:", e);
        }

        state.loaded = true;
        applyUi();
        try {
            localStorage.setItem("permsCache:" + key, JSON.stringify({
                v: 1, enforce: state.enforce, publicSections: state.publicSections, perms: state.perms
            }));
        } catch (e) { /* تجاهل */ }
    };

    // ---------- تطبيق الواجهة: إخفاء الأقسام غير المسموحة وتغليف الفتح ----------
    function wrapOpeners() {
        Object.keys(OPENERS).forEach(function (fn) {
            var orig = window[fn];
            if (typeof orig !== "function" || orig.__permWrapped) return;
            var wrapped = function () {
                if (!window.permCan(OPENERS[fn], "view")) {
                    msg("ليست لديك صلاحية عرض قسم «" + sectionName(OPENERS[fn]) + "».", "error");
                    return;
                }
                return orig.apply(this, arguments);
            };
            wrapped.__permWrapped = true;
            window[fn] = wrapped;
        });
    }

    function applyUi() {
        wrapOpeners();
        try { if (typeof refreshNotificationsView === "function") refreshNotificationsView(); } catch (e) {}
        // زر «ربط المهندسين بالحسابات» يظهر للمدير فقط: نعيد رسمه بعد معرفة هل المستخدم مدير
        try { if (window.TasksUI && window.TasksUI.renderOverall) window.TasksUI.renderOverall(); } catch (e) {}
        try { if (typeof updateHeaderAuthUI === "function" && typeof currentUser !== "undefined" && currentUser) updateHeaderAuthUI(); } catch (e) {}
        // بعد معرفة الصلاحيات نُظهر الأقسام (قبلها تكون مخفية حتى لا تظهر ثم تختفي)
        if (state.loaded) document.documentElement.classList.add("perms-ready");

        var cards = document.querySelectorAll(".main-card[onclick]");
        var anyVisible = false;
        Array.prototype.forEach.call(cards, function (card) {
            var m = (card.getAttribute("onclick") || "").match(/^\s*([A-Za-z0-9_]+)\s*\(/);
            var section = m && OPENERS[m[1]];
            if (!section) return;                              // بطاقات أخرى (مثل الصلاحيات نفسها) لا تُمسّ
            var ok = window.permCan(section, "view");
            card.style.display = ok ? "" : "none";
            if (ok && card.closest("#homePage")) anyVisible = true;
        });

        // بطاقة "النظام" تظهر إن وُجد عرض لأي من أقسامها
        var sysOk = ["purchases", "kitchen", "reports"].some(function (k) { return window.permCan(k, "view"); });
        Array.prototype.forEach.call(document.querySelectorAll('.main-card[onclick^="openSystem("]'), function (c) {
            c.style.display = sysOk ? "" : "none";
            if (sysOk) anyVisible = true;
        });

        var adminCard = document.getElementById("permissionsCard");
        if (adminCard) adminCard.style.display = (state.isAdmin || isViewer() || hasNotifAccess()) ? "" : "none";

        // رسالة توضيحية عند الفرض
        var notice = document.getElementById("permsNotice");
        var grid = document.querySelector("#homePage .main-grid") || document.querySelector(".main-grid");
        if (state.enforce && !state.isAdmin && !anyVisible) {
            if (!notice && grid && grid.parentNode) {
                notice = document.createElement("div");
                notice.id = "permsNotice";
                notice.className = "perms-notice";
                grid.parentNode.insertBefore(notice, grid);
            }
            if (notice) {
                notice.textContent = state.signedIn
                    ? "لا توجد أقسام مفعّلة لحسابك حالياً. تواصل مع المدير لمنحك الصلاحيات."
                    : "تم تفعيل نظام الصلاحيات. سجّل الدخول لعرض الأقسام المتاحة لك.";
                notice.style.display = "";
            }
        } else if (notice) {
            notice.style.display = "none";
        }
    }

    // ============================================================
    // شاشة إدارة الصلاحيات (للمدير فقط)
    // ============================================================
    window.openPermissions = function () {
        if (!state.isAdmin && !isViewer() && !hasNotifAccess()) { msg("هذه الشاشة للمدير فقط.", "error"); return; }
        showPage("permissionsPage");
        if (hasNotifAccess() && !isViewer()) {
            var nb = document.getElementById("permsContent");
            if (nb) nb.innerHTML = '<div class="perms-card"><p class="perms-muted">لديك صلاحية إدارة الإشعارات فقط.</p><div class="perms-actions"><button type="button" class="perms-btn" onclick="NotifCenter.open()">🔔 إدارة الإشعارات</button></div></div>';
            return;
        }
        loadAdminData();
    };

    async function loadAdminData() {
        var box = document.getElementById("permsContent");
        if (box) box.innerHTML = '<p class="perms-muted">جارٍ تحميل المستخدمين…</p>';
        var database = db();
        if (!database) return;
        try {
            var fs = await import(FS_URL);
            var res = await Promise.all([
                fs.getDocs(fs.collection(database, "users")),
                fs.getDocs(fs.collection(database, "permissions"))
            ]);
            state.users = [];
            res[0].forEach(function (d) { state.users.push(Object.assign({ id: d.id }, d.data())); });
            state.permsByUid = {};
            res[1].forEach(function (d) { state.permsByUid[d.id] = d.data(); });
            state.users.sort(function (a, b) { return String(a.email || "").localeCompare(String(b.email || "")); });
            render();
        } catch (e) {
            console.error(e);
            if (box) box.innerHTML = '<p class="perms-muted">تعذر تحميل المستخدمين: ' + esc(e.code || e.message) +
                " — تأكد من نشر قواعد Firestore الجديدة.</p>";
        }
    }

    function fmtDate(ts) {
        var d = ts && ts.toDate ? ts.toDate() : null;
        if (!d) return "—";
        return d.getFullYear() + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + String(d.getDate()).padStart(2, "0");
    }

    // بطاقة «الأقسام المفتوحة للجميع»
    function publicCardHtml() {
        var d = state.publicDraft || state.publicSections;
        var boxes = PermCalc.SECTIONS.map(function (s) {
            return '<label class="perms-pub-item"><input type="checkbox" ' + (d.indexOf(s.key) !== -1 ? "checked " : "") +
                'onchange="permsTogglePublic(\'' + s.key + '\', this.checked)"> ' + esc(s.name) + "</label>";
        }).join("");
        return '<div class="perms-card"><b>الأقسام المفتوحة للجميع</b>' +
            '<p class="perms-muted">الأقسام المعلَّمة يراها ويستخدمها الجميع. غير المعلَّمة تبقى مخفية عن الآخرين، ولا يراها إلا من تعطيه صلاحية العرض من القائمة تحت. ' +
            "(تعمل عند تفعيل الفرض. خزانات الكاز: العرض مفتوح، والتعديل بصلاحية فقط.)</p>" +
            '<div class="perms-pub-grid">' + boxes + "</div>" +
            '<button type="button" class="perms-btn" onclick="permsSavePublic()">حفظ الأقسام المفتوحة</button></div>';
    }

    window.permsTogglePublic = function (key, checked) {
        var d = (state.publicDraft || state.publicSections).slice();
        var i = d.indexOf(key);
        if (checked && i === -1) d.push(key);
        if (!checked && i !== -1) d.splice(i, 1);
        state.publicDraft = d;
    };

    window.permsSavePublic = async function () {
        var database = db();
        if (!database || !state.isAdmin) return;
        var list = PermCalc.normalizePublic(state.publicDraft || state.publicSections);
        try {
            var fs = await import(FS_URL);
            await fs.setDoc(fs.doc(database, "settings", "access"), {
                publicSections: list, updatedAt: fs.serverTimestamp(), updatedBy: state.email || ""
            }, { merge: true });
            state.publicSections = list;
            state.publicDraft = null;
            msg("تم حفظ الأقسام المفتوحة للجميع");
            applyUi();
            render();
        } catch (e) {
            console.error(e);
            msg("تعذر الحفظ: " + (e.code || e.message), "error");
        }
    };

    function render() {
        var box = document.getElementById("permsContent");
        if (!box) return;

        var q = state.filter.trim().toLowerCase();
        var users = state.users.filter(function (u) {
            return !q || String(u.email || "").toLowerCase().indexOf(q) !== -1 || String(u.displayName || "").toLowerCase().indexOf(q) !== -1;
        });

        var rows = users.map(function (u) {
            var isAdminUser = PermCalc.isAdminEmail(u.email);
            var n = PermCalc.summary(PermCalc.normalize(state.permsByUid[u.id]));
            var badge = isAdminUser ? '<span class="perms-badge is-admin">مدير</span>'
                : (n ? '<span class="perms-badge is-ok">' + n + " قسم</span>" : '<span class="perms-badge">بدون صلاحيات</span>');
            var status = u.status === "disabled" ? '<span class="perms-badge is-off">معطّل</span>' : "";
            return '<button type="button" class="perms-user' + (u.id === state.selectedUid ? " is-selected" : "") +
                '" onclick="permsSelect(\'' + esc(u.id) + '\')">' +
                '<span class="perms-user-main"><b>' + esc(u.email || "(بدون بريد)") + "</b>" +
                ((state.permsByUid[u.id] && state.permsByUid[u.id].appName) ? '<small class="perms-appname">الاسم: ' + esc(state.permsByUid[u.id].appName) + "</small>" : "") +
                '<small>' + esc(u.displayName || "") + (u.displayName ? " · " : "") + "آخر دخول: " + fmtDate(u.lastLoginAt || u.lastSignInAt) + "</small></span>" +
                '<span>' + badge + status + "</span></button>";
        }).join("");

        var withPerms = Object.keys(state.permsByUid).filter(function (k) {
            return PermCalc.summary(PermCalc.normalize(state.permsByUid[k])) > 0;
        }).length;

        box.innerHTML =
            '<div class="perms-card">' +
              '<div class="perms-row"><div><b>فرض الصلاحيات: ' + (state.enforce ? '<span class="perms-on">مفعّل</span>' : '<span class="perms-off">غير مفعّل (الوضع الحالي المفتوح)</span>') + "</b>" +
              '<p class="perms-muted">' + (state.enforce
                    ? "كل مستخدم يعمل فقط ضمن ما مُنح له. المدير يملك كل شيء."
                    : "ما زال أي مستخدم مسجّل يستطيع الإضافة والتعديل كما كان. حدّد صلاحيات المستخدمين أولاً ثم فعّل الفرض.") + "</p></div>" +
              '<button type="button" class="perms-btn ' + (state.enforce ? "is-secondary" : "") + '" onclick="permsToggleEnforce()">' +
                (state.enforce ? "إيقاف الفرض" : "تفعيل الفرض") + "</button></div>" +
            "</div>" +
            publicCardHtml() +
            '<div class="perms-bar">' +
              '<input id="permsSearch" type="search" placeholder="ابحث بالبريد الإلكتروني…" value="' + esc(state.filter) + '" oninput="permsSearch(this.value)">' +
              '<button type="button" class="perms-btn is-secondary" onclick="permsSync()">🔄 مزامنة المستخدمين</button>' +
              '<button type="button" class="perms-btn is-secondary" onclick="ActivityLog.open()">📜 سجل النشاط</button>' +
              '<button type="button" class="perms-btn is-secondary" onclick="NotifCenter.open()">🔔 إدارة الإشعارات</button>' +
              '<button type="button" class="perms-btn is-secondary" onclick="CompanySettings.openEngineers()">👨‍💼 المهندسون</button>' +
            "</div>" +
            '<p class="perms-muted">' + state.users.length + " مستخدم — " + withPerms + " لديهم صلاحيات. المستخدمون الذين لم يفتحوا التطبيق بعد يظهرون بزر المزامنة.</p>" +
            '<div class="perms-list">' + (rows || '<p class="perms-muted">لا يوجد مستخدمون مطابقون.</p>') + "</div>" +
            '<div id="permsEditor">' + editorHtml() + "</div>";

        if (!state.isAdmin) applyReadOnly(box);

        // إبقاء المؤشر في خانة البحث بعد إعادة الرسم
        var s = document.getElementById("permsSearch");
        if (s && state.filter) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
    }

    // المشاهد (غير المدير): يرى القوائم فقط. الكتابة ممنوعة أيضاً من قواعد Firestore.
    function applyReadOnly(box) {
        Array.prototype.forEach.call(box.querySelectorAll("input:not(#permsSearch), select, textarea"), function (el) { el.disabled = true; });
        Array.prototype.forEach.call(box.querySelectorAll("button.perms-btn"), function (b) { b.style.display = "none"; });
        Array.prototype.forEach.call(box.querySelectorAll(".perms-actions, .perms-roles"), function (b) { b.style.display = "none"; });
        var s = box.querySelector(".perms-bar"); if (s && !box.querySelector(".perms-ro-note")) s.insertAdjacentHTML("beforebegin", '<p class="perms-muted perms-ro-note">وضع المشاهدة فقط: لا يمكنك تعديل الصلاحيات.</p>');
    }

    function editorHtml() {
        if (!state.selectedUid) return "";
        var u = state.users.filter(function (x) { return x.id === state.selectedUid; })[0];
        if (!u) return "";
        if (PermCalc.isAdminEmail(u.email)) {
            return '<div class="perms-card"><b>' + esc(u.email) + '</b>' + '<div class="perms-name"><label for="permsAppName">الاسم داخل البرنامج</label>' +
              '<input id="permsAppName" type="text" maxlength="40" placeholder="مثال: م. يوسف" value="' + esc(((state.permsByUid[u.id] || {}).appName) || "") + '">' +
              '<button type="button" class="perms-btn is-secondary" onclick="permsSaveName()">حفظ الاسم</button></div>' +
              notifyPickerHtml(u) +
              '<p class="perms-muted">حساب المدير: يملك كل الصلاحيات دائماً ولا يمكن تقييدها أو تعديلها من هنا.</p></div>';
        }
        var d = state.draft;
        var head = "<tr><th>القسم</th>" + PermCalc.ACTIONS.map(function (a) { return "<th>" + PermCalc.ACTION_LABELS[a] + "</th>"; }).join("") + "</tr>";
        var lastGroup = null;
        var body = PermCalc.SECTIONS.map(function (s) {
            var gh = "";
            if (s.group && s.group !== lastGroup) {
                lastGroup = s.group;
                gh = '<tr class="perms-group"><td colspan="' + (PermCalc.ACTIONS.length + 1) + '">' + esc(s.group) + "</td></tr>";
            }
            return gh + "<tr><td>" + esc(s.name) + "</td>" + PermCalc.ACTIONS.map(function (a) {
                var disabled = s.viewOnly && a !== "view";
                return '<td><input type="checkbox" ' + (d[s.key][a] ? "checked " : "") + (disabled ? "disabled " : "") +
                    'onchange="permsToggle(\'' + s.key + "','" + a + "',this.checked)\"></td>";
            }).join("") + "</tr>";
        }).join("");
        var curRole = PermCalc.detectRole(d);
        var roleBtns = PermCalc.ROLES.map(function (r) {
            return '<button type="button" class="perms-btn is-role' + (curRole === r.id ? " is-on" : "") + '" title="' + esc(r.desc) + '" onclick="permsApplyRole(\'' + r.id + '\')">' + esc(r.name) + "</button>";
        }).join("");
        var roleHtml = '<div class="perms-roles"><span class="perms-muted">دور جاهز:</span> ' + roleBtns + '<span class="perms-muted perms-role-now">' + (curRole ? "الدور الحالي: " + esc(PermCalc.ROLES.filter(function (r) { return r.id === curRole; })[0].name) : "صلاحيات مخصّصة") + "</span></div>";
        return '<div class="perms-card">' +
            '<div class="perms-row"><div><b>' + esc(u.email || "") + '</b><p class="perms-muted">معرّف الحساب (UID): <code>' + esc(u.id) + "</code></p></div></div>" +
            '<div class="perms-name"><label for="permsAppName">الاسم داخل البرنامج</label>' +
              '<input id="permsAppName" type="text" maxlength="40" placeholder="مثال: م. يوسف" value="' + esc(((state.permsByUid[u.id] || {}).appName) || "") + '">' +
              '<button type="button" class="perms-btn is-secondary" onclick="permsSaveName()">حفظ الاسم</button></div>' +
              notifyPickerHtml(u) +
            notifPermsHtml(u) +
            '<label class="perms-limit"><input type="checkbox" id="permsViewOnly" ' + (((state.permsByUid[u.id] || {}).viewPerms) ? "checked " : "") + '> يشاهد شاشة الصلاحيات (قراءة فقط، بدون تعديل)</label>' +
            '<label class="perms-limit"><input type="checkbox" id="permsMwOnly" ' + (((state.permsByUid[u.id] || {}).mwCurrentOnly) ? "checked " : "") + '> النفايات الطبية: يرى الشهر الحالي فقط (لا يفتح الأشهر الأخرى)</label>' +
            roleHtml +
            '<div class="perms-table-wrap"><table class="perms-table"><thead>' + head + "</thead><tbody>" + body + "</tbody></table></div>" +
            '<div class="perms-actions">' +
              '<button type="button" class="perms-btn" onclick="permsSave()">حفظ الصلاحيات</button>' +
              '<button type="button" class="perms-btn is-danger" onclick="permsRevokeAll()">سحب كل الصلاحيات</button>' +
            "</div></div>";
    }

    // تطبيق دور جاهز على المسودة (لا يُحفظ حتى يضغط المدير «حفظ الصلاحيات»)
    window.permsApplyRole = function (roleId) {
        if (!state.draft || !state.selectedUid) return;
        state.draft = PermCalc.normalize({ sections: PermCalc.roleSections(roleId) });
        render();
        msg("طُبّق الدور على المسودة — اضغط «حفظ الصلاحيات» للتثبيت");
    };

    window.permsSearch = function (v) { state.filter = v || ""; render(); };

    window.permsSelect = function (uid) {
        state.selectedUid = uid;
        state.draft = PermCalc.normalize(state.permsByUid[uid]);
        render();
        var ed = document.getElementById("permsEditor");
        if (ed && ed.scrollIntoView) ed.scrollIntoView({ behavior: "smooth", block: "nearest" });
    };

    window.permsToggle = function (section, action, checked) {
        if (state.draft && state.draft[section]) state.draft[section][action] = !!checked;
    };

    async function writePerms(uid, email, sections, okText, appName, mwOnly, viewPerms, notifyFrom, notifPerms) {
        var database = db();
        if (!database || !state.isAdmin) return;
        try {
            var fs = await import(FS_URL);
            if (appName === undefined) appName = (state.permsByUid[uid] && state.permsByUid[uid].appName) || "";
            if (notifyFrom === undefined) notifyFrom = notifyListOf(uid);
            if (viewPerms === undefined) viewPerms = !!(state.permsByUid[uid] && state.permsByUid[uid].viewPerms);
            if (mwOnly === undefined) mwOnly = !!(state.permsByUid[uid] && state.permsByUid[uid].mwCurrentOnly);
            var oldP = state.permsByUid[uid] || {};
            var nPerms = notifPerms === undefined ? notifPermsOf(oldP) : notifPerms;
            var nMuted = Array.isArray(oldP.notifMuted) ? oldP.notifMuted : [];
            await fs.setDoc(fs.doc(database, "permissions", uid), {
                uid: uid, email: email || "", sections: sections, appName: appName, mwCurrentOnly: !!mwOnly, viewPerms: !!viewPerms, notifyFrom: notifyFrom, notifyOthers: false, notifPerms: nPerms, notifMuted: nMuted,
                updatedAt: fs.serverTimestamp(), updatedBy: state.email || ""
            });
            state.permsByUid[uid] = { uid: uid, email: email, sections: sections, appName: appName, mwCurrentOnly: !!mwOnly, viewPerms: !!viewPerms, notifyFrom: notifyFrom, notifyOthers: false, notifPerms: nPerms, notifMuted: nMuted };
            if (uid === state.uid) { state.perms = state.permsByUid[uid]; try { if (typeof updateHeaderAuthUI === "function") updateHeaderAuthUI(); } catch (e) {} }
            state.draft = PermCalc.normalize(state.permsByUid[uid]);
            msg(okText);
            render();
        } catch (e) {
            console.error(e);
            msg("تعذر حفظ الصلاحيات: " + (e.code || e.message), "error");
        }
    }

    window.permsSave = function () {
        var u = state.users.filter(function (x) { return x.id === state.selectedUid; })[0];
        if (!u || PermCalc.isAdminEmail(u.email)) return;
        writePerms(u.id, u.email, PermCalc.toStored(state.draft), "تم حفظ صلاحيات " + (u.email || "المستخدم"), readNameInput(), readMwInput(), readViewInput(), readNotifyInput(), readNotifPermsInput());
    };

    // قائمة من يُشعَر بإضافتهم لهذا المستخدم (القديم «الكل» يتحول لقائمة بكل الآخرين)
    function notifyListOf(uid) {
        var d = state.permsByUid[uid] || {};
        if (Array.isArray(d.notifyFrom)) return d.notifyFrom.slice();
        if (d.notifyOthers === true) return state.users.filter(function (x) { return x.id !== uid; }).map(function (x) { return x.id; });
        return [];
    }

    function readNotifyInput() {
        var box = document.getElementById("permsNotifyBox");
        if (!box) return undefined;
        return Array.prototype.filter.call(box.querySelectorAll("input.permsNotifyU"), function (i) { return i.checked; }).map(function (i) { return i.value; });
    }

    window.permsNotifyAll = function (on) {
        Array.prototype.forEach.call(document.querySelectorAll("#permsNotifyBox input.permsNotifyU"), function (i) { i.checked = !!on; });
    };

    function notifPermsHtml(u) {
        var n = notifPermsOf(state.permsByUid[u.id]);
        function cb(id, on, t) { return '<label class="perms-limit"><input type="checkbox" id="' + id + '" ' + (on ? "checked " : "") + '> ' + t + "</label>"; }
        return '<div class="perms-notifperm"><span class="perms-muted">🔔 إدارة الإشعارات:</span>' + cb("permsNpView", n.view, "عرض الإعدادات") + cb("permsNpEdit", n.edit, "تعديل الإعدادات") + cb("permsNpLog", n.log, "إدارة السجل واللوحة") + "</div>";
    }

    function notifyPickerHtml(u) {
        var sel = notifyListOf(u.id);
        var others = state.users.filter(function (x) { return x.id !== u.id; });
        var items = others.map(function (x) {
            var nm = (state.permsByUid[x.id] || {}).appName;
            return '<label class="perms-pub-item"><input type="checkbox" class="permsNotifyU" value="' + esc(x.id) + '" ' + (sel.indexOf(x.id) !== -1 ? "checked " : "") + '> ' +
                esc(nm ? nm + " — " + (x.email || "") : (x.email || x.id)) + "</label>";
        }).join("");
        return '<div class="perms-notify" id="permsNotifyBox"><b>يصله إشعار عندما يضيف هؤلاء شيئاً:</b> ' +
            '<button type="button" class="perms-btn is-secondary" onclick="permsNotifyAll(true)">الكل</button> ' +
            '<button type="button" class="perms-btn is-secondary" onclick="permsNotifyAll(false)">لا أحد</button>' +
            '<div class="perms-pub-grid">' + (items || '<span class="perms-muted">لا يوجد مستخدمون آخرون.</span>') + "</div></div>";
    }

    function readViewInput() {
        var el = document.getElementById("permsViewOnly");
        return el ? !!el.checked : undefined;
    }

    function readNotifPermsInput() {
        var v = document.getElementById("permsNpView");
        if (!v) return undefined;
        return { view: !!v.checked, edit: !!document.getElementById("permsNpEdit").checked, log: !!document.getElementById("permsNpLog").checked };
    }

    function readMwInput() {
        var el = document.getElementById("permsMwOnly");
        return el ? !!el.checked : undefined;
    }

    function readNameInput() {
        var el = document.getElementById("permsAppName");
        return el ? el.value.trim().slice(0, 40) : undefined;
    }

    // حفظ الاسم وحده (يعمل لأي حساب بما فيها المدير؛ يُبقي الصلاحيات كما هي)
    window.permsSaveName = function () {
        var u = state.users.filter(function (x) { return x.id === state.selectedUid; })[0];
        if (!u) return;
        var old = state.permsByUid[u.id] || {};
        var sections = old.sections && typeof old.sections === "object" ? old.sections : {};
        writePerms(u.id, u.email, sections, "تم حفظ اسم " + (u.email || "المستخدم"), readNameInput() || "", undefined, undefined, readNotifyInput(), readNotifPermsInput());
    };

    window.permsRevokeAll = function () {
        var u = state.users.filter(function (x) { return x.id === state.selectedUid; })[0];
        if (!u || PermCalc.isAdminEmail(u.email)) return;
        if (!window.confirm("سحب كل صلاحيات " + (u.email || "هذا المستخدم") + "؟")) return;
        writePerms(u.id, u.email, {}, "تم سحب كل صلاحيات " + (u.email || "المستخدم"));
    };

    window.permsToggleEnforce = async function () {
        var database = db();
        if (!database || !state.isAdmin) return;
        var turnOn = !state.enforce;
        var text = turnOn
            ? "تفعيل الفرض: بعدها لن يستطيع أي مستخدم (غير المدير) العرض أو الإضافة أو التعديل أو الحذف إلا حسب ما مُنح له. هل حدّدت صلاحيات المستخدمين؟ متابعة؟"
            : "إيقاف الفرض: يرجع النظام للوضع المفتوح (أي مستخدم مسجّل يكتب). متابعة؟";
        if (!window.confirm(text)) return;
        try {
            var fs = await import(FS_URL);
            await fs.setDoc(fs.doc(database, "settings", "access"), {
                enforce: turnOn, updatedAt: fs.serverTimestamp(), updatedBy: state.email || ""
            }, { merge: true });
            state.enforce = turnOn;
            msg(turnOn ? "تم تفعيل فرض الصلاحيات" : "تم إيقاف فرض الصلاحيات");
            applyUi();
            render();
        } catch (e) {
            console.error(e);
            msg("تعذر تغيير الإعداد: " + (e.code || e.message), "error");
        }
    };

    // مزامنة كل حسابات Firebase Authentication إلى users (تحتاج نشر الدالة syncAuthUsers)
    window.permsSync = async function () {
        if (!state.isAdmin) return;
        try {
            var fn = await import(FN_URL);
            var functions = fn.getFunctions(window.firebaseApp);
            var res = await fn.httpsCallable(functions, "syncAuthUsers")({});
            msg("تمت مزامنة " + ((res.data && res.data.synced) || 0) + " مستخدم");
            loadAdminData();
        } catch (e) {
            console.error(e);
            msg("المزامنة التلقائية غير متاحة حالياً — هذا لا يضر. أي مستخدم يسجّل دخوله للموقع يظهر هنا لحاله، وتقدر تعطيه صلاحيات واسماً.", "error");
        }
    };

    // ربط الحالة: إن كان script.js قد استدعى handleAuthStateChanged قبل تحميل هذا الملف
    document.addEventListener("DOMContentLoaded", function () { applyUi(); });
    // شبكة أمان: إن تأخر Firebase أو فشل، لا تبقى الصفحة فارغة للأبد
    setTimeout(function () { document.documentElement.classList.add("perms-ready"); applyUi(); }, 20000);
})();
