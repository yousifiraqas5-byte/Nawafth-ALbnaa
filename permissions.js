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
        openStorage: "storage", openContainers: "storage", openWarehouse: "storage", openWithdrawals: "withdrawals", openKitchen: "kitchen", openFuelTanks: "fuel", openWater: "water", openOxygen: "oxygen", openElectricity: "electricity",
        openEms: "ems", openMedWaste: "medwaste", openMedicalDevices: "medical", openMechanics: "mechanics",
        openHospitalBuildings: "buildings", openReports: "reports", openPurchases: "purchases", openTasks: "tasks", openAttendance: "attendance", openLifts: "elevators", openPlan3d: "plan3d"
    };

    var state = {
        loaded: false, enforce: false, publicSections: [], publicDraft: null, signedIn: false, uid: null, email: null,
        isAdmin: false, perms: null,
        users: [], permsByUid: {}, selectedUid: null, draft: null, filter: "",
        disabled: false, isOwner: false, view: "users", roleSel: null, roleDraft: null, closedGroups: {}, savedMsg: ""
    };
    window.PermState = state;

    function db() { return window.firebaseDb || (typeof getFirestoreDB === "function" ? getFirestoreDB() : null); }   // script.js قد يصل بعد أول استدعاء
    function esc(t) { return typeof escapeHTML === "function" ? escapeHTML(t) : String(t == null ? "" : t); }
    function msg(t, kind) { if (typeof showMessage === "function") showMessage(t, kind); }
    function sectionName(key) {
        var s = PermCalc.SECTIONS.filter(function (x) { return x.key === key; })[0];
        return s ? s.name : key;
    }

    // ---------- واجهة برمجية عامة يستخدمها script.js ----------
    window.permCan = function (section, action) {
        // «إخفاء الخريطة» عن حساب معيّن يغلب «مفتوح للجميع» (نفس الشرط بقواعد Firestore)
        if (section === "plan3d" && !state.isAdmin && state.perms && state.perms.hidePlan3d === true) return false;
        return PermCalc.can({
            signedIn: state.signedIn && !(state.disabled && !state.isAdmin), isAdmin: state.isAdmin, enforce: state.enforce, publicSections: state.publicSections, perms: state.perms
        }, section, action);
    };

    // تُستدعى من requireLoginForWrite بعد التأكد من تسجيل الدخول
    window.permIsAdmin = function () { return !!state.isAdmin; };

    // الاسم الذي يحدده المدير لهذا الحساب (يظهر داخل البرنامج بدل البريد). فارغ إن لم يُحدَّد.
    // قيد «النفايات الطبية: الشهر الحالي فقط» (يحدده المدير لمستخدم معيّن؛ المدير نفسه غير مقيّد)
    // مشاهد شاشة الصلاحيات (قراءة فقط): يحدده المدير لمستخدم معيّن
    // مدير مساعد: يمنحه المدير العام (fullAdmin) ما لم يُعطَّل حسابه — قواعد Firestore تطبق نفس الشرط
    function isDelegateDoc(p) { return !!p && p.fullAdmin === true && p.disabled !== true; }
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

    // قيد «الأوكسجين: الكيج فقط» (الكيج والكمية الحالية بلا سجل ولا أزرار)
    window.permOxGaugeOnly = function () { return !state.isAdmin && !!(state.perms && state.perms.oxGaugeOnly === true); };

    window.permMwCurrentOnly = function () {
        return !state.isAdmin && !!(state.perms && state.perms.mwCurrentOnly === true);
    };

    // ---------- «شوف الموقع مثله»: المدير العام يشاهد الموقع بصلاحيات حساب آخر (مشاهدة فقط) ----------
    // لا يدخل بحساب الشخص ولا يحتاج كلمة سره: تُحمَّل صلاحياته للواجهة، والكتابة مقفلة في firestore-readonly.js.
    // المتاح لهم: المدير العام، ومن منحه المدير viewAs وكان يفتح شاشة الصلاحيات أصلاً (مدير مساعد أو مشاهد)
    function mayViewAs(owner, p) { return !!owner || (!!p && p.viewAs === true && p.disabled !== true && (p.fullAdmin === true || p.viewPerms === true)); }
    function viewAsId() { try { return sessionStorage.getItem("viewAs") || ""; } catch (e) { return ""; } }
    window.permViewAsEmail = function () { return state.viewAs ? state.viewAs.email : ""; };
    window.permsViewAs = function (uid) {
        var u = userById(uid);
        if (!mayViewAs(state.isOwner, state.perms) || state.viewAs || !u || uid === state.uid || PermCalc.isAdminEmail(u.email)) return;
        if (!(window.HTMLScriptElement && HTMLScriptElement.supports && HTMLScriptElement.supports("importmap"))) { msg("المتصفح قديم. حدّثه حتى يشتغل وضع المشاهدة.", "error"); return; }
        try { sessionStorage.setItem("viewAs", uid); } catch (e) { msg("المتصفح يمنع التخزين، ما يشتغل وضع المشاهدة.", "error"); return; }
        location.reload();
    };
    window.permsViewAsExit = function () { try { sessionStorage.removeItem("viewAs"); } catch (e) {} location.reload(); };
    function viewAsBar() {
        if (!state.viewAs || document.getElementById("viewAsBar")) return;
        var b = document.createElement("div"); b.id = "viewAsBar"; b.className = "viewas-bar"; b.setAttribute("role", "status");
        b.innerHTML = "<span>👁️ تشوف الموقع مثل <b>" + esc(state.viewAs.name) + "</b>" + (state.disabled ? " (الحساب معطّل)" : "") + "، للمشاهدة فقط</span>" + '<button type="button" onclick="permsViewAsExit()">رجوع لحسابي</button>';
        document.body.appendChild(b); document.body.classList.add("has-viewas");
    }
    // true إذا بدأ وضع المشاهدة. أي خلل (غير مسموح له، أو الكتابة غير مقفلة، أو الحساب غير موجود) = خروج منه
    async function startViewAs(fs, database, id, mine) {
        if (!mayViewAs(state.isOwner, mine) || !window.__fsReadonly) return false;
        var r = await Promise.all([fs.getDoc(fs.doc(database, "permissions", id)), fs.getDoc(fs.doc(database, "users", id))]);
        var p = r[0].exists() ? r[0].data() : null, u = r[1].exists() ? r[1].data() : null, email = String((u && u.email) || (p && p.email) || "");
        if ((!p && !u) || PermCalc.isAdminEmail(email)) return false;
        state.viewAs = { uid: id, email: email.toLowerCase(), name: (p && p.appName) || (u && u.displayName) || email.split("@")[0] || id };
        state.uid = id; state.email = email; state.isOwner = false; state.perms = p;
        state.disabled = !!(p && p.disabled === true); state.isAdmin = isDelegateDoc(p);
        return true;
    }

    var OWNER_NAME = "مهندس يوسف"; // اسم المدير العام إن لم يحدد لنفسه اسماً من شاشة الصلاحيات
    window.permDisplayName = function () {
        var n = state.perms && typeof state.perms.appName === "string" ? state.perms.appName.trim() : "";
        return n || (PermCalc.isAdminEmail(state.email) ? OWNER_NAME : "");
    };

    // اسم للعرض بدل البريد في السجلات القديمة: المدير باسمه، وغيره الجزء الأول من بريده
    window.permPersonName = function (v) {
        v = String(v == null ? "" : v).trim();
        if (v.indexOf("@") < 1) return v;
        return PermCalc.isAdminEmail(v) ? OWNER_NAME : v.split("@")[0];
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
        state.isOwner = !!user && PermCalc.isAdminEmail(user.email);
        state.isAdmin = state.isOwner;
        state.perms = null;
        state.disabled = false;
        var asId = viewAsId();
        if (asId && !user && state.viewAs) { window.permsViewAsExit(); return; }   // تسجيل خروج أثناء المشاهدة
        if (asId) state.isAdmin = false;   // لا تظهر واجهة المدير قبل تحميل صلاحيات الحساب المشاهَد

        // عرض فوري من آخر صلاحيات محفوظة بهذا المتصفح (للواجهة فقط؛ القواعد في Firebase هي الحماية الفعلية)
        // ثم يُتحقق من Firebase بالخلفية ويُصحَّح العرض إن تغيّرت
        try {
            var cached = JSON.parse(localStorage.getItem("permsCache:" + key) || "null");
            if (!asId && cached && cached.v === 1) {
                state.enforce = cached.enforce === true;
                state.publicSections = PermCalc.normalizePublic(cached.publicSections || []);
                state.perms = cached.perms || null;
                state.disabled = !!(state.perms && state.perms.disabled === true);
                state.isAdmin = state.isOwner || isDelegateDoc(state.perms);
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
                if (lastAuthKey === key && !state.loaded && !asId) { state.loaded = true; applyUi(); }
            }, 3000);
        }

        try {
            var fs = await import(FS_URL);

            // قراءة الإعدادات وصلاحيات المستخدم بالتوازي (أسرع من الانتظار المتتالي)
            var pAccess = fs.getDoc(fs.doc(database, "settings", "access"));
            var pRoles = fs.getDoc(fs.doc(database, "settings", "roles"));
            pRoles.catch(function () {});
            var pPerms = user ? fs.getDoc(fs.doc(database, "permissions", user.uid)) : null;
            if (pPerms) pPerms.catch(function () {});
            pAccess.catch(function () {});

            // هل الفرض مفعّل؟ (قراءة مفتوحة حتى للزائر)
            try {
                var s = await pAccess;
                state.enforce = s.exists() && s.data().enforce === true;
                state.publicSections = PermCalc.normalizePublic(s.exists() ? s.data().publicSections : []);
            } catch (e) { console.warn("تعذر قراءة إعدادات الوصول:", e); }

            // قوالب الأدوار المعدَّلة من شاشة الأدوار (إن وُجدت)
            try {
                var rs = await pRoles;
                PermCalc.setRoleOverrides(rs.exists() ? rs.data().roles : {});
            } catch (e) { /* الافتراضي */ }

            if (user && asId) {
                var started = false;
                try { var own = await pPerms; started = await startViewAs(fs, database, asId, own.exists() ? own.data() : null); } catch (e) { console.warn("وضع المشاهدة:", e); }
                if (!started) { window.permsViewAsExit(); return; }
            } else if (user) {
                // صلاحيات هذا المستخدم (مرتبطة بـ uid)
                try {
                    var p = await pPerms;
                    state.perms = p.exists() ? p.data() : null;
                    state.disabled = !!(state.perms && state.perms.disabled === true);
                    state.isAdmin = state.isOwner || isDelegateDoc(state.perms);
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
        if (asId) { viewAsBar(); return; }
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
                if (!window.permCan(OPENERS[fn], "view") && !(fn === "openStorage" && window.permCan("purchases", "view"))) {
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
        try { if (window.oxygenPermsChanged) window.oxygenPermsChanged(); } catch (e) {}
        try { if (typeof refreshNotificationsView === "function") refreshNotificationsView(); } catch (e) {}
        // زر «ربط المهندسين بالحسابات» يظهر للمدير فقط: نعيد رسمه بعد معرفة هل المستخدم مدير
        try { if (window.TasksUI && window.TasksUI.renderOverall) window.TasksUI.renderOverall(); } catch (e) {}
        try { if (typeof updateHeaderAuthUI === "function" && typeof currentUser !== "undefined" && currentUser) updateHeaderAuthUI(); } catch (e) {}
        // بعد معرفة الصلاحيات نُظهر الأقسام (قبلها تكون مخفية حتى لا تظهر ثم تختفي)
        if (state.loaded) document.documentElement.classList.add("perms-ready");

        var cards = document.querySelectorAll(".main-card[onclick], .storage-card[onclick], .perm-card[onclick]");
        var anyVisible = false;
        Array.prototype.forEach.call(cards, function (card) {
            var m = (card.getAttribute("onclick") || "").match(/^\s*([A-Za-z0-9_]+)\s*\(/);
            var section = m && OPENERS[m[1]];
            if (!section) return;                              // بطاقات أخرى (مثل الصلاحيات نفسها) لا تُمسّ
            var ok = window.permCan(section, "view");
            // المشتريات داخل المخازن: من عنده المشتريات فقط تبقى له بطاقة المخازن بالرئيسية، ومواد المخازن مخفية عنه
            if (section === "storage" && card.classList.contains("main-card") && window.permCan("purchases", "view")) ok = true;
            // الخريطة داخل «ابنية المستشفى»؛ بطاقته بالرئيسية تبقى فقط لمن لا يرى الأبنية
            if (section === "plan3d" && card.classList.contains("main-card") && window.permCan("buildings", "view")) ok = false;
            card.style.display = ok ? "" : "none";
            if (ok && card.closest("#homePage")) anyVisible = true;
        });

        // بطاقة "النظام" تظهر إن وُجد عرض لأي من أقسامها
        var sysOk = ["buildings", "mechanics", "electricity", "reports", "attendance", "ems"].some(function (k) { return window.permCan(k, "view"); }) || state.isAdmin || isViewer() || hasNotifAccess();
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

    // ======================================================================
    // الواجهة الجديدة: لوحة بأربعة أقسام مستقلة (المستخدمون / الأدوار / صلاحيات الأقسام / الإشعارات)
    // ======================================================================
    var VIEWS = [
        { id: "users",   icon: "👥", name: "إدارة المستخدمين",         sub: "الحسابات والحالة" },
        { id: "roles",   icon: "🧩", name: "الأدوار الوظيفية",         sub: "قوالب الصلاحيات" },
        { id: "sections", icon: "🔐", name: "صلاحيات الأقسام والعمليات", sub: "عرض / إضافة / تعديل / حذف" },
        { id: "notifs",  icon: "🔔", name: "إعدادات الإشعارات",        sub: "من يستلم ماذا" }
    ];
    // أنواع الإشعارات التي يتحكم بها المدير لكل مستخدم (المهام التفصيلية + العمل اليومي أولاً)
    var EVENT_TYPES = ["task_added", "task_done", "task_note", "task_deferred", "task_status", "task_inquiry", "report"];
    var OTHER_TYPES = ["purchase", "medical", "material", "general", "task"];
    function typeMetaOf(k) { return (window.NotifCalc && NotifCalc.typeMeta) ? NotifCalc.typeMeta(k) : { key: k, name: k, icon: "🔔", desc: "" }; }
    function evtName(k) { return k === "report" ? "العمل اليومي (التقارير)" : typeMetaOf(k).name; }

    function userById(id) { return state.users.filter(function (x) { return x.id === id; })[0]; }
    function userLabel(u) {
        var p = state.permsByUid[u.id] || {};
        return p.appName || u.displayName || u.email || u.id;
    }
    function isDisabledUser(u) { var p = state.permsByUid[u.id]; return !!(p && p.disabled === true) || u.status === "disabled"; }
    function roleNameOf(u) {
        if (PermCalc.isAdminEmail(u.email)) return { id: "admin", name: "مدير النظام" };
        if ((state.permsByUid[u.id] || {}).fullAdmin === true) return { id: "subadmin", name: "مدير مساعد" };
        var n = PermCalc.normalize(state.permsByUid[u.id]);
        if (!PermCalc.summary(n)) return { id: "none", name: "بدون صلاحيات" };
        var r = PermCalc.detectRole(n);
        if (!r) return { id: "custom", name: "صلاحيات مخصّصة" };
        return { id: r, name: PermCalc.ROLES.filter(function (x) { return x.id === r; })[0].name };
    }
    function savedBanner() { return state.savedMsg ? '<div class="perms-saved" role="status">✅ ' + esc(state.savedMsg) + "</div>" : ""; }
    function flash(t) { state.savedMsg = t; msg(t); }

    function tabsHtml() {
        return '<nav class="perms-tabs" role="tablist">' + VIEWS.map(function (v) {
            return '<button type="button" role="tab" class="perms-tab' + (state.view === v.id ? " is-on" : "") + '" aria-selected="' + (state.view === v.id) + '" onclick="permsView(\'' + v.id + '\')">' +
                '<span class="perms-tab-ico">' + v.icon + '</span><span class="perms-tab-txt"><b>' + v.name + "</b><small>" + v.sub + "</small></span></button>";
        }).join("") + "</nav>";
    }

    function enforceStrip() {
        return '<div class="perms-strip ' + (state.enforce ? "is-on" : "is-off") + '"><span>' + (state.enforce ? "🔒 فرض الصلاحيات: مفعّل — كل مستخدم يعمل ضمن ما مُنح له" : "🔓 فرض الصلاحيات: غير مفعّل — أي مستخدم مسجّل يستطيع الكتابة حالياً") + "</span>" +
            '<button type="button" class="perms-btn is-sm ' + (state.enforce ? "is-secondary" : "") + '" onclick="permsToggleEnforce()">' + (state.enforce ? "إيقاف الفرض" : "تفعيل الفرض") + "</button></div>";
    }

    // ---------- 1) المستخدمون ----------
    function usersViewHtml() {
        var q = state.filter.trim().toLowerCase();
        var users = state.users.filter(function (u) {
            return !q || String(u.email || "").toLowerCase().indexOf(q) !== -1 || String(u.displayName || "").toLowerCase().indexOf(q) !== -1 ||
                String((state.permsByUid[u.id] || {}).appName || "").toLowerCase().indexOf(q) !== -1;
        });
        var withPerms = Object.keys(state.permsByUid).filter(function (k) { return PermCalc.summary(PermCalc.normalize(state.permsByUid[k])) > 0; }).length;
        var disabledN = state.users.filter(isDisabledUser).length;
        var rows = users.map(function (u) {
            var admin = PermCalc.isAdminEmail(u.email), r = roleNameOf(u), off = isDisabledUser(u);
            var cnt = admin ? PermCalc.maxGrantable() : PermCalc.countGranted(PermCalc.normalize(state.permsByUid[u.id]));
            var roleCls = (admin || r.id === "subadmin") ? "is-admin" : (r.id === "none" ? "" : (r.id === "custom" ? "is-custom" : "is-ok"));
            return "<tr class=\"" + (off ? "is-disabled" : "") + '">' +
                '<td data-label="المستخدم"><b>' + esc(userLabel(u)) + "</b><small>" + esc(u.email || "(بدون بريد)") + "</small></td>" +
                '<td data-label="الدور"><span class="perms-badge ' + roleCls + '">' + esc(r.name) + "</span>" + (admin || r.id === "none" || r.id === "subadmin" ? "" : " <small>" + cnt + " صلاحية</small>") + "</td>" +
                '<td data-label="الحالة">' + (off ? '<span class="perms-badge is-off">معطّل</span>' : '<span class="perms-badge is-ok">نشط</span>') + "<small>آخر دخول: " + fmtDate(u.lastLoginAt || u.lastSignInAt) + "</small></td>" +
                '<td data-label="إجراءات" class="perms-acts">' +
                  '<button type="button" class="perms-btn is-sm" onclick="permsEditUser(\'' + esc(u.id) + '\',\'sections\')">✏️ الصلاحيات</button>' +
                  '<button type="button" class="perms-btn is-sm is-secondary" onclick="permsEditUser(\'' + esc(u.id) + '\',\'notifs\')">🔔 الإشعارات</button>' +
                  ((!admin && u.id !== state.uid && !state.viewAs && mayViewAs(state.isOwner, state.perms)) ? '<button type="button" class="perms-btn is-sm is-secondary is-viewas" title="تشوف الموقع بصلاحياته، للمشاهدة فقط" onclick="permsViewAs(\'' + esc(u.id) + '\')">👁️ شوف الموقع مثله</button>' : "") +
                  ((!admin && state.isOwner) ? '<button type="button" class="perms-btn is-sm is-secondary" title="يكدر يشوف الموقع بصلاحيات باقي الحسابات، للمشاهدة فقط" onclick="permsToggleViewAs(\'' + esc(u.id) + '\')">' + ((state.permsByUid[u.id] || {}).viewAs === true ? "🚫 إلغاء مشاهدة الحسابات" : "🔓 اسمحله يشوف الحسابات") + "</button>" : "") +
                  ((!admin && state.isOwner) ? '<button type="button" class="perms-btn is-sm is-secondary" title="يعمل كالمدير تماماً عدا تعديل المدير العام" onclick="permsToggleFullAdmin(\'' + esc(u.id) + '\')">' + (r.id === "subadmin" ? "👑 إلغاء المدير المساعد" : "👑 صلاحيات كاملة") + "</button>" : "") +
                  (admin ? "" : '<button type="button" class="perms-btn is-sm ' + (off ? "" : "is-danger") + '" onclick="permsToggleDisabled(\'' + esc(u.id) + '\')">' + (off ? "✔️ تفعيل الحساب" : "⛔ تعطيل") + "</button>") +
                "</td></tr>";
        }).join("");
        return '<div class="perms-card">' +
            '<div class="perms-bar"><input id="permsSearch" type="search" placeholder="ابحث بالاسم أو البريد…" value="' + esc(state.filter) + '" oninput="permsSearch(this.value)">' +
              '<button type="button" class="perms-btn is-secondary" onclick="permsSync()">🔄 مزامنة</button>' +
              '<button type="button" class="perms-btn is-secondary" onclick="ActivityLog.open()">📜 سجل النشاط</button>' +
              '<button type="button" class="perms-btn is-secondary" onclick="CompanySettings.openEngineers()">👨‍💼 المهندسون</button></div>' +
            '<p class="perms-muted">' + state.users.length + " مستخدم — " + withPerms + " لديهم صلاحيات" + (disabledN ? " — " + disabledN + " معطّل" : "") + ". المستخدم الذي لم يفتح الموقع بعد يظهر بزر المزامنة.</p>" +
            '<div class="perms-table-wrap"><table class="perms-table perms-utable"><thead><tr><th>المستخدم</th><th>الدور الوظيفي</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>' +
            (rows || '<tr><td colspan="4" class="perms-muted">لا يوجد مستخدمون مطابقون.</td></tr>') + "</tbody></table></div></div>";
    }

    // ---------- 2) الأدوار ----------
    function roleCardsHtml() {
        var max = PermCalc.maxGrantable();
        var cards = PermCalc.ROLES.map(function (r) {
            var n = PermCalc.countGranted(PermCalc.roleSections(r.id));
            var users = state.users.filter(function (u) { return roleNameOf(u).id === r.id; }).length;
            return '<button type="button" class="perms-rolecard' + (state.roleSel === r.id ? " is-on" : "") + '" onclick="permsRoleSelect(\'' + r.id + '\')">' +
                '<span class="perms-rc-ico">' + ({ viewer: "👁️", technician: "🔧", engineer: "🛠️", manager: "🗂️" }[r.id] || "👤") + "</span><b>" + esc(r.name) + "</b><small>" + esc(r.desc) + "</small>" +
                '<span class="perms-badge is-ok">' + n + " / " + max + " صلاحية</span><small>" + users + " مستخدم</small>" + (PermCalc.hasRoleOverride(r.id) ? '<small class="perms-edited">معدَّل</small>' : "") + "</button>";
        }).join("");
        cards += '<button type="button" class="perms-rolecard' + (state.roleSel === "admin" ? " is-on" : "") + '" onclick="permsRoleSelect(\'admin\')"><span class="perms-rc-ico">👑</span><b>مدير النظام</b><small>كل الصلاحيات دائماً ولا تُقيَّد</small><span class="perms-badge is-admin">' + max + " / " + max + " صلاحية</span><small>" + state.users.filter(function (u) { return PermCalc.isAdminEmail(u.email); }).length + " مستخدم</small></button>";
        return '<div class="perms-rolegrid">' + cards + "</div>";
    }
    function rolesViewHtml() {
        var sel = state.roleSel, body = "";
        if (sel === "admin") {
            body = '<div class="perms-card"><b>👑 مدير النظام</b><p class="perms-muted">حساب المدير يملك كل الصلاحيات في كل الأقسام دائماً، ولا يمكن تقييدها أو تعديلها من هنا (هذا حماية للنظام).</p></div>';
        } else if (sel && state.roleDraft) {
            var r = PermCalc.ROLES.filter(function (x) { return x.id === sel; })[0];
            body = '<div class="perms-card"><div class="perms-row"><div><b>' + esc(r.name) + "</b><p class=\"perms-muted\">عدّل صلاحيات هذا الدور. التعديل يغيّر القالب الذي يُطبَّق عند اختيار الدور لأي مستخدم، ويمكنك تطبيقه فوراً على من يحملونه حالياً عند الحفظ.</p></div>" +
                '<span class="perms-badge is-ok" id="permsCount">' + PermCalc.countGranted(state.roleDraft) + " / " + PermCalc.maxGrantable() + " صلاحية</span></div>" +
                bulkBarHtml("permsRoleBulk") + permTableHtml(state.roleDraft, "permsRoleToggle", "permsRoleBulk") +
                '<div class="perms-actions"><button type="button" class="perms-btn" onclick="permsRoleSave()">💾 حفظ الدور</button>' +
                (PermCalc.hasRoleOverride(sel) ? '<button type="button" class="perms-btn is-secondary" onclick="permsRoleReset()">↩️ استرجاع الافتراضي</button>' : "") + "</div>" + savedBanner() + "</div>";
        } else {
            body = '<p class="perms-muted perms-hint">اختر دوراً من البطاقات أعلاه لعرض صلاحياته وتعديلها.</p>';
        }
        return roleCardsHtml() + body;
    }

    // ---------- أدوات الجدول المشتركة ----------
    function bulkBarHtml(fn, group) {
        var g = group ? ",'" + esc(group) + "'" : "";
        return '<div class="perms-bulk"><button type="button" class="perms-btn is-sm is-secondary" onclick="' + fn + "('all'" + g + ')">☑️ تحديد الكل</button>' +
            '<button type="button" class="perms-btn is-sm is-secondary" onclick="' + fn + "('none'" + g + ')">⬜ إلغاء الكل</button>' +
            '<button type="button" class="perms-btn is-sm is-secondary" onclick="' + fn + "('read'" + g + ')">👁️ قراءة فقط</button></div>';
    }
    function permTableHtml(d, toggleFn, bulkFn, extras) {
        var head = "<tr><th>اسم القسم</th>" + PermCalc.ACTIONS.map(function (a) { return "<th>" + PermCalc.ACTION_LABELS[a] + "</th>"; }).join("") + "</tr>";
        return PermCalc.groupNames().map(function (g) {
            var secs = PermCalc.SECTIONS.filter(function (s) { return s.group === g; });
            var on = secs.reduce(function (n, s) { return n + PermCalc.ACTIONS.filter(function (a) { return d[s.key][a]; }).length; }, 0);
            var rows = secs.map(function (s) {
                return "<tr><td>" + esc(s.name) + (s.viewOnly ? ' <small class="perms-muted">(عرض فقط)</small>' : "") + "</td>" + PermCalc.ACTIONS.map(function (a) {
                    var disabled = s.viewOnly && a !== "view";
                    return '<td data-label="' + PermCalc.ACTION_LABELS[a] + '"><input type="checkbox" ' + (d[s.key][a] ? "checked " : "") + (disabled ? "disabled " : "") +
                        'onchange="' + toggleFn + "('" + s.key + "','" + a + "',this.checked)\"></td>";
                }).join("") + "</tr>" + ((extras && extras[s.key]) ? '<tr class="perms-extra"><td colspan="' + (PermCalc.ACTIONS.length + 1) + '">' + extras[s.key] + "</td></tr>" : "");
            }).join("");
            return '<details class="perms-group-d" data-g="' + esc(g) + '" ' + (state.closedGroups[g] ? "" : "open ") + 'ontoggle="permsGroupToggle(this)"><summary><span>📁 ' + esc(g) + '</span><span class="perms-badge">' + secs.length + " أقسام</span></summary>" +
                bulkBarHtml(bulkFn, g) +
                '<div class="perms-table-wrap"><table class="perms-table perms-ptable"><thead>' + head + "</thead><tbody>" + rows + "</tbody></table></div></details>";
        }).join("");
    }
    window.permsGroupToggle = function (el) { state.closedGroups[el.getAttribute("data-g")] = !el.open; };
    function refreshCount(d) { var el = document.getElementById("permsCount"); if (el) el.textContent = PermCalc.countGranted(d) + " / " + PermCalc.maxGrantable() + " صلاحية"; }

    window.permsRoleSelect = function (id) {
        state.roleSel = id; state.savedMsg = "";
        state.roleDraft = id === "admin" ? null : PermCalc.normalize({ sections: PermCalc.roleSections(id) });
        render();
    };
    window.permsRoleToggle = function (sec, act, on) { if (state.roleDraft && state.roleDraft[sec]) { state.roleDraft[sec][act] = !!on; refreshCount(state.roleDraft); } };
    window.permsRoleBulk = function (mode, group) { if (!state.roleDraft) return; state.roleDraft = PermCalc.bulk(state.roleDraft, mode, group); render(); };

    async function writeRoles(roles, okText) {
        var database = db(); if (!database || !state.isAdmin) return false;
        try {
            var fs = await import(FS_URL);
            await fs.setDoc(fs.doc(database, "settings", "roles"), { roles: roles, updatedAt: fs.serverTimestamp(), updatedBy: state.email || "" }, { merge: false });
            PermCalc.setRoleOverrides(roles);
            return true;
        } catch (e) { console.error(e); msg("تعذر حفظ الأدوار: " + (e.code || e.message), "error"); return false; }
    }
    function currentRoleDocs() {
        var out = {};
        PermCalc.EDITABLE_ROLES.forEach(function (id) { if (PermCalc.hasRoleOverride(id)) out[id] = { sections: PermCalc.toStored(PermCalc.normalize({ sections: PermCalc.roleSections(id) })) }; });
        return out;
    }
    // تطبيق قالب دور على من يحملونه حالياً (قبل التعديل)
    async function applyRoleToHolders(roleId, holders, newSections) {
        var database = db(), fs = await import(FS_URL), n = 0;
        for (var i = 0; i < holders.length; i++) {
            var u = holders[i];
            try {
                await fs.setDoc(fs.doc(database, "permissions", u.id), { sections: newSections, updatedAt: fs.serverTimestamp(), updatedBy: state.email || "" }, { merge: true });
                state.permsByUid[u.id] = Object.assign({}, state.permsByUid[u.id] || {}, { sections: newSections });
                n++;
            } catch (e) { console.error(e); }
        }
        return n;
    }
    window.permsRoleSave = async function () {
        var id = state.roleSel; if (!id || id === "admin" || !state.roleDraft) return;
        var holders = state.users.filter(function (u) { return roleNameOf(u).id === id && !PermCalc.isAdminEmail(u.email); });
        var stored = PermCalc.toStored(state.roleDraft);
        var docs = currentRoleDocs(); docs[id] = { sections: stored };
        if (!(await writeRoles(docs, ""))) return;
        var applied = 0;
        if (holders.length && window.confirm("تم حفظ قالب الدور. هل تطبّق الصلاحيات الجديدة فوراً على " + holders.length + " مستخدم يحملون هذا الدور حالياً؟\n(إن ضغطت إلغاء يبقون بصلاحياتهم القديمة وتظهر لهم «صلاحيات مخصّصة»)")) applied = await applyRoleToHolders(id, holders, stored);
        state.roleDraft = PermCalc.normalize({ sections: PermCalc.roleSections(id) });
        flash("تم حفظ الدور" + (applied ? " وتطبيقه على " + applied + " مستخدم" : ""));
        render();
    };
    window.permsRoleReset = async function () {
        var id = state.roleSel; if (!id || !PermCalc.hasRoleOverride(id)) return;
        if (!window.confirm("استرجاع الصلاحيات الافتراضية لهذا الدور؟")) return;
        var docs = currentRoleDocs(); delete docs[id];
        if (!(await writeRoles(docs, ""))) return;
        state.roleDraft = PermCalc.normalize({ sections: PermCalc.roleSections(id) });
        flash("تم استرجاع الدور الافتراضي"); render();
    };

    // ---------- 3) صلاحيات الأقسام والعمليات ----------
    function userPickHtml(excludeAdmin) {
        var opts = state.users.filter(function (u) { return !excludeAdmin || !PermCalc.isAdminEmail(u.email); }).map(function (u) {
            return '<option value="' + esc(u.id) + '"' + (u.id === state.selectedUid ? " selected" : "") + ">" + esc(userLabel(u) + (u.email && userLabel(u) !== u.email ? " — " + u.email : "")) + "</option>";
        }).join("");
        return '<div class="perms-pickrow"><label for="permsPick">المستخدم:</label><select id="permsPick" class="perms-pick" onchange="permsPick(this.value)"><option value="">— اختر مستخدماً —</option>' + opts + "</select></div>";
    }
    window.permsPick = function (uid) {
        state.selectedUid = uid || null; state.savedMsg = "";
        state.draft = uid ? PermCalc.normalize(state.permsByUid[uid]) : null;
        render();
    };
    window.permsEditUser = function (uid, view) { state.view = view; window.permsPick(uid); window.scrollTo && window.scrollTo(0, 0); };

    function sectionsViewHtml() {
        var pick = userPickHtml(false), u = state.selectedUid ? userById(state.selectedUid) : null;
        var pubCard = publicCardHtml();
        if (!u) return '<div class="perms-card">' + pick + '<p class="perms-muted perms-hint">اختر مستخدماً لتعديل صلاحياته.</p></div>' + pubCard;
        var p = state.permsByUid[u.id] || {};
        var nameBox = '<div class="perms-name"><label for="permsAppName">الاسم داخل البرنامج</label><input id="permsAppName" type="text" maxlength="40" placeholder="مثال: م. يوسف" value="' + esc(p.appName || "") + '">' +
            '<button type="button" class="perms-btn is-sm is-secondary" onclick="permsSaveName()">حفظ الاسم</button></div>';
        if (PermCalc.isAdminEmail(u.email)) {
            return '<div class="perms-card">' + pick + "<b>" + esc(u.email) + "</b>" + (state.isOwner ? nameBox : "") + '<p class="perms-muted">حساب المدير العام: يملك كل الصلاحيات دائماً ولا يمكن تقييدها أو تعديلها من هنا.</p></div>' + pubCard;
        }
        var d = state.draft, curRole = PermCalc.detectRole(d), off = isDisabledUser(u);
        var roleBtns = PermCalc.ROLES.map(function (r) {
            return '<button type="button" class="perms-btn is-sm is-role' + (curRole === r.id ? " is-on" : "") + '" title="' + esc(r.desc) + '" onclick="permsApplyRole(\'' + r.id + '\')">' + esc(r.name) + "</button>";
        }).join("");
        return '<div class="perms-card">' + pick +
            '<div class="perms-row"><div><b>' + esc(u.email || "") + "</b>" + (off ? ' <span class="perms-badge is-off">معطّل</span>' : "") + '<p class="perms-muted">UID: <code>' + esc(u.id) + "</code></p></div>" +
              '<span class="perms-badge is-ok" id="permsCount">' + PermCalc.countGranted(d) + " / " + PermCalc.maxGrantable() + " صلاحية</span></div>" +
            nameBox +
            '<div class="perms-roles"><span class="perms-muted">دور جاهز:</span> ' + roleBtns + '<span class="perms-muted perms-role-now">' + (curRole ? "الدور الحالي: " + esc(PermCalc.ROLES.filter(function (r) { return r.id === curRole; })[0].name) : "صلاحيات مخصّصة") + "</span></div>" +
            '<label class="perms-limit"><input type="checkbox" id="permsViewOnly" ' + (p.viewPerms ? "checked " : "") + '> يشاهد شاشة الصلاحيات (قراءة فقط، بدون تعديل)</label>' +
            bulkBarHtml("permsBulk") + permTableHtml(d, "permsToggle", "permsBulk", { oxygen: '<label class="perms-limit perms-sub"><input type="checkbox" id="permsOxOnly" ' + (p.oxGaugeOnly ? "checked " : "") + '> ↳ يشوف الكيج والكمية الحالية فقط (بلا سجل ولا أزرار)</label>', medwaste: '<label class="perms-limit perms-sub"><input type="checkbox" id="permsMwOnly" ' + (p.mwCurrentOnly ? "checked " : "") + '> ↳ يرى الشهر الحالي فقط (لا يفتح الأشهر الأخرى)</label>', plan3d: '<label class="perms-limit perms-sub"><input type="checkbox" id="permsNo3d" ' + (p.hidePlan3d ? "checked " : "") + '> ↳ إخفاء الخريطة عن هذا الحساب (حتى لو القسم مفتوح للجميع)</label>' }) +
            '<div class="perms-actions"><button type="button" class="perms-btn" onclick="permsSave()">💾 حفظ الصلاحيات</button>' +
              '<button type="button" class="perms-btn is-danger" onclick="permsRevokeAll()">سحب كل الصلاحيات</button></div>' + savedBanner() + "</div>" + pubCard;
    }
    window.permsBulk = function (mode, group) { if (!state.draft) return; state.draft = PermCalc.bulk(state.draft, mode, group); render(); };

    // ---------- 4) الإشعارات ----------
    function notifsViewHtml() {
        var pick = userPickHtml(false), u = state.selectedUid ? userById(state.selectedUid) : null;
        var top = '<div class="perms-card"><div class="perms-row"><div><b>🔔 إعدادات الإشعارات لكل مستخدم</b><p class="perms-muted">اختر المستخدم ثم حدّد أنواع الإشعارات التي تصله ومن يُشعَر بإضافاتهم. الإعدادات العامة (إيقاف مؤقت، أولوية، ساعات الدوام) من مركز الإشعارات.</p></div>' +
            '<button type="button" class="perms-btn is-secondary" onclick="NotifCenter.open()">⚙️ مركز الإشعارات</button></div>' + pick + "</div>";
        if (!u) return top + '<p class="perms-muted perms-hint">اختر مستخدماً لضبط إشعاراته.</p>';
        var muted = Array.isArray((state.permsByUid[u.id] || {}).notifMuted) ? state.permsByUid[u.id].notifMuted : [];
        function row(k) {
            var m = typeMetaOf(k);
            return '<label class="perms-evt"><input type="checkbox" class="permsEvt" value="' + esc(k) + '" ' + (muted.indexOf(k) === -1 ? "checked " : "") + '><span class="perms-evt-ico">' + (k === "report" ? "📋" : m.icon) + "</span><span><b>" + esc(evtName(k)) + "</b><small>" + esc(k === "report" ? "عند تسجيل تقرير يومي جديد" : (m.desc || "")) + "</small></span></label>";
        }
        var n = notifPermsOf(state.permsByUid[u.id]);
        function cb(id, on, t) { return '<label class="perms-limit"><input type="checkbox" id="' + id + '" ' + (on ? "checked " : "") + "> " + t + "</label>"; }
        return top + '<div class="perms-card"><div class="perms-row"><b>أحداث تصل ' + esc(userLabel(u)) + '</b><span><button type="button" class="perms-btn is-sm is-secondary" onclick="permsEvtAll(true)">الكل</button> <button type="button" class="perms-btn is-sm is-secondary" onclick="permsEvtAll(false)">لا شيء</button></span></div>' +
            '<p class="perms-muted">المعلَّم = يصله الإشعار. غير المعلَّم = لا يصله ولا يظهر عنده.</p><div class="perms-evtgrid">' + EVENT_TYPES.map(row).join("") + "</div>" +
            '<details class="perms-group-d"><summary><span>أنواع أخرى</span></summary><div class="perms-evtgrid">' + OTHER_TYPES.map(row).join("") + "</div></details></div>" +
            notifyPickerHtml(u) +
            '<div class="perms-card"><b>🛠️ إدارة مركز الإشعارات</b><div class="perms-notifperm">' + cb("permsNpView", n.view, "عرض الإعدادات") + cb("permsNpEdit", n.edit, "تعديل الإعدادات") + cb("permsNpLog", n.log, "إدارة السجل واللوحة") + "</div></div>" +
            '<div class="perms-actions"><button type="button" class="perms-btn" onclick="permsNotifSave()">💾 حفظ إعدادات الإشعارات</button></div>' + savedBanner();
    }
    window.permsEvtAll = function (on) { Array.prototype.forEach.call(document.querySelectorAll("input.permsEvt"), function (i) { i.checked = !!on; }); };
    window.permsNotifSave = function () {
        var u = state.selectedUid ? userById(state.selectedUid) : null; if (!u) return;
        var old = state.permsByUid[u.id] || {};
        var shown = [], muted = Array.isArray(old.notifMuted) ? old.notifMuted.slice() : [];
        Array.prototype.forEach.call(document.querySelectorAll("input.permsEvt"), function (i) {
            shown.push(i.value);
            var at = muted.indexOf(i.value);
            if (!i.checked && at === -1) muted.push(i.value);
            if (i.checked && at !== -1) muted.splice(at, 1);
        });
        var sections = old.sections && typeof old.sections === "object" ? old.sections : {};
        writePerms(u.id, u.email, sections, "تم حفظ إعدادات إشعارات " + userLabel(u), undefined, undefined, undefined, readNotifyInput(), readNotifPermsInput(), muted);
    };

    // ---------- تعطيل/تفعيل الحساب ----------
    window.permsToggleDisabled = function (uid) {
        var u = userById(uid); if (!u || PermCalc.isAdminEmail(u.email) || !state.isAdmin) return;
        var off = isDisabledUser(u);
        if (!window.confirm((off ? "تفعيل حساب " : "تعطيل حساب ") + (u.email || "المستخدم") + "؟" + (off ? "" : "\nلن يستطيع الإضافة أو التعديل أو الحذف حتى تعيد تفعيله.") )) return;
        var old = state.permsByUid[uid] || {};
        var sections = old.sections && typeof old.sections === "object" ? old.sections : {};
        writePerms(uid, u.email, sections, (off ? "تم تفعيل حساب " : "تم تعطيل حساب ") + (u.email || "المستخدم"), undefined, undefined, undefined, undefined, undefined, undefined, !off);
    };

    // منح/سحب «مدير مساعد»: كل صلاحيات المدير عدا التحكم بحساب المدير العام (للمدير العام فقط)
    window.permsToggleFullAdmin = function (uid) {
        var u = userById(uid); if (!u || !state.isOwner || PermCalc.isAdminEmail(u.email)) return;
        var on = (state.permsByUid[uid] || {}).fullAdmin === true;
        if (!window.confirm((on ? "سحب صلاحيات المدير المساعد من " : "منح صلاحيات كاملة (مدير مساعد) لـ ") + (u.email || "المستخدم") + "؟" + (on ? "" : "\nسيعمل كالمدير تماماً (يعدّل الصلاحيات والإعدادات) عدا أنه لا يستطيع تعديل أو سحب صلاحيات المدير العام."))) return;
        var old = state.permsByUid[uid] || {};
        var sections = old.sections && typeof old.sections === "object" ? old.sections : {};
        writePerms(uid, u.email, sections, (on ? "تم سحب صلاحيات المدير المساعد من " : "تم منح صلاحيات المدير المساعد لـ ") + (u.email || "المستخدم"), undefined, undefined, undefined, undefined, undefined, undefined, undefined, !on);
    };

    // السماح لحساب باستخدام «شوف الموقع مثله» (المدير العام فقط يمنحه)
    window.permsToggleViewAs = function (uid) {
        var u = userById(uid); if (!u || !state.isOwner || PermCalc.isAdminEmail(u.email)) return;
        var old = state.permsByUid[uid] || {}, on = old.viewAs === true, who = old.appName || u.email || "المستخدم";
        if (!window.confirm(on ? "إلغاء «شوف الموقع مثله» من " + who + "؟" + (old.fullAdmin === true ? "" : "\nتبقى عنده مشاهدة شاشة الصلاحيات، وتشيلها من صلاحياته.")
            : "السماح لـ " + who + " يشوف الموقع بصلاحيات باقي الحسابات؟\nللمشاهدة فقط، بلا أي حفظ." + (old.fullAdmin === true || old.viewPerms === true ? "" : "\nوتنفتحله شاشة الصلاحيات للقراءة فقط."))) return;
        var sections = old.sections && typeof old.sections === "object" ? old.sections : {};
        writePerms(uid, u.email, sections, (on ? "تم إلغاء مشاهدة الحسابات من " : "صار يكدر يشوف الحسابات: ") + who, undefined, undefined, !on && old.fullAdmin !== true ? true : undefined, undefined, undefined, undefined, undefined, undefined, !on);
    };

    window.permsView = function (v) { state.view = v; state.savedMsg = ""; render(); };

    function render() {
        var box = document.getElementById("permsContent");
        if (!box) return;
        var body = state.view === "roles" ? rolesViewHtml() : state.view === "sections" ? sectionsViewHtml() : state.view === "notifs" ? notifsViewHtml() : usersViewHtml();
        box.innerHTML = enforceStrip() + tabsHtml() + '<section class="perms-view" id="permsView-' + state.view + '">' + body + "</section>";
        if (!state.isAdmin) applyReadOnly(box);
        var s = document.getElementById("permsSearch");
        if (s && state.filter) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
    }

    // المشاهد (غير المدير): يرى القوائم فقط. الكتابة ممنوعة أيضاً من قواعد Firestore.
    function applyReadOnly(box) {
        Array.prototype.forEach.call(box.querySelectorAll("input:not(#permsSearch), select:not(.perms-pick), textarea"), function (el) { el.disabled = true; });
        Array.prototype.forEach.call(box.querySelectorAll("button.perms-btn:not(.is-viewas)"), function (b) { b.style.display = "none"; });
        Array.prototype.forEach.call(box.querySelectorAll(".perms-actions, .perms-roles, .perms-bulk"), function (b) { b.style.display = "none"; });
        var s = box.querySelector(".perms-tabs"); if (s && !box.querySelector(".perms-ro-note")) s.insertAdjacentHTML("beforebegin", '<p class="perms-muted perms-ro-note">وضع المشاهدة فقط: لا يمكنك تعديل الصلاحيات.</p>');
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
        if (state.draft && state.draft[section]) { state.draft[section][action] = !!checked; refreshCount(state.draft); }
    };

    async function writePerms(uid, email, sections, okText, appName, mwOnly, viewPerms, notifyFrom, notifPerms, notifMutedNew, disabledNew, fullAdminNew, viewAsNew, oxOnlyNew, no3dNew) {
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
            var nMuted = Array.isArray(notifMutedNew) ? notifMutedNew : (Array.isArray(oldP.notifMuted) ? oldP.notifMuted : []);
            var nDisabled = disabledNew === undefined ? oldP.disabled === true : !!disabledNew;
            var nFull = fullAdminNew === undefined ? oldP.fullAdmin === true : !!fullAdminNew;
            var nViewAs = viewAsNew === undefined ? oldP.viewAs === true : !!viewAsNew;
            var nOx = oxOnlyNew === undefined ? oldP.oxGaugeOnly === true : !!oxOnlyNew;
            var n3d = no3dNew === undefined ? oldP.hidePlan3d === true : !!no3dNew;
            await fs.setDoc(fs.doc(database, "permissions", uid), {
                oxGaugeOnly: nOx, hidePlan3d: n3d, viewAs: nViewAs, uid: uid, email: email || "", sections: sections, appName: appName, mwCurrentOnly: !!mwOnly, viewPerms: !!viewPerms, notifyFrom: notifyFrom, notifyOthers: false, notifPerms: nPerms, notifMuted: nMuted, disabled: nDisabled, fullAdmin: nFull,
                updatedAt: fs.serverTimestamp(), updatedBy: state.email || ""
            });
            state.permsByUid[uid] = { oxGaugeOnly: nOx, hidePlan3d: n3d, viewAs: nViewAs, uid: uid, email: email, sections: sections, appName: appName, mwCurrentOnly: !!mwOnly, viewPerms: !!viewPerms, notifyFrom: notifyFrom, notifyOthers: false, notifPerms: nPerms, notifMuted: nMuted, disabled: nDisabled, fullAdmin: nFull };
            if (uid === state.uid) { state.perms = state.permsByUid[uid]; try { if (typeof updateHeaderAuthUI === "function") updateHeaderAuthUI(); } catch (e) {} }
            state.draft = PermCalc.normalize(state.permsByUid[uid]);
            flash(okText);
            render();
        } catch (e) {
            console.error(e);
            msg("تعذر حفظ الصلاحيات: " + (e.code || e.message), "error");
        }
    }

    window.permsSave = function () {
        var u = state.users.filter(function (x) { return x.id === state.selectedUid; })[0];
        if (!u || PermCalc.isAdminEmail(u.email)) return;
        var ox = document.getElementById("permsOxOnly"), no3d = document.getElementById("permsNo3d");
        writePerms(u.id, u.email, PermCalc.toStored(state.draft), "تم حفظ صلاحيات " + (u.email || "المستخدم"), readNameInput(), readMwInput(), readViewInput(), readNotifyInput(), readNotifPermsInput(), undefined, undefined, undefined, undefined, ox ? ox.checked : undefined, no3d ? no3d.checked : undefined);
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
