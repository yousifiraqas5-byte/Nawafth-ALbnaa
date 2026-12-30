/* activity-log.js — سجل النشاط: من أضاف/عدّل/حذف وبأي قسم ومتى.
 * التسجيل «أطلق وانسَ»: أي فشل لا يُوقف العملية الأصلية ولا يُظهر خطأ للمستخدم.
 * القراءة للمدير فقط (قواعد Firestore: activity_log). لا تعديل ولا حذف للسجل. */
(function (root, factory) {
    var api = factory(root);
    if (typeof module === "object" && module.exports) module.exports = api; else root.ActivityLog = api;
})(typeof self !== "undefined" ? self : this, function (root) {
    "use strict";
    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
    var COL = "activity_log";
    var SECTION_NAMES = { storage: "المخازن", kitchen: "المطبخ", elevators: "المصاعد", plan3d: "خريطة المستشفى", medical: "الأجهزة الطبية", reports: "التقارير اليومية", purchases: "المشتريات", tasks: "المهام", fuel: "خزانات الكاز", water: "معالجة المياه", mechanics: "الميكانيك", buildings: "أبنية المستشفى", ems: "أعمال EMS", oxygen: "الأوكسجين", electricity: "الكهرباء", medwaste: "النفايات الطبية", withdrawals: "سحب مواد", attendance: "جدول الدوام" };
    var ACTION_NAMES = { add: "إضافة", edit: "تعديل", delete: "حذف", export: "تصدير" };

    function clip(s, n) { s = String(s == null ? "" : s).replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; }

    // دالة نقية: تبني مستند السجل
    function buildEntry(user, section, action, text) {
        if (!user || !user.uid) return null;
        if (!SECTION_NAMES[section] || !ACTION_NAMES[action]) return null;
        return { uid: user.uid, by: String(user.email || user.displayName || ""), section: section, action: action, text: clip(text, 200) };
    }

    // تصفية وترتيب للعرض (دالة نقية)
    function filterRows(rows, f) {
        f = f || {};
        return (rows || []).filter(function (r) {
            return (!f.section || r.section === f.section) && (!f.action || r.action === f.action) &&
                (!f.q || (String(r.by) + " " + String(r.text)).toLowerCase().indexOf(String(f.q).toLowerCase()) !== -1);
        });
    }

    function tsMs(t) { if (!t) return 0; if (typeof t.toMillis === "function") return t.toMillis(); if (typeof t.seconds === "number") return t.seconds * 1000; return Number(t) || 0; }

    var api = { buildEntry: buildEntry, filterRows: filterRows, SECTION_NAMES: SECTION_NAMES, ACTION_NAMES: ACTION_NAMES, tsMs: tsMs };
    if (!(root && root.document)) return api;

    // ---------- المتصفح ----------
    var D = root.document;
    function esc(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
    function user() { return root.firebaseAuth && root.firebaseAuth.currentUser; }

    api.log = async function (section, action, text) {
        try {
            var u = user(), db = root.firebaseDb;
            var entry = buildEntry(u, section, action, text);
            if (!entry || !db) return;
            try { var nm = root.permDisplayName && root.permDisplayName(); if (nm) entry.by = String(nm); } catch (e) {}
            var fs = await import(FS_URL);
            entry.at = fs.serverTimestamp();
            await fs.addDoc(fs.collection(db, COL), entry);
            // إشعار «أضاف مستخدم آخر شيئاً» لمن فعّل له المدير ذلك (يُفلتر عند العرض). المهام والمشتريات وأعطال الأجهزة الطبية لها إشعاراتها الخاصة.
            // المصاعد: التصليح والتعديل والحذف لها إشعار هم، مو الإضافة بس
            var head = (action === "add" ? "إضافة جديدة" : action === "delete" ? "حذف" : "تعديل") + " — " + (SECTION_NAMES[section] || section);
            if ((action === "add" || section === "elevators") && ["tasks", "purchases"].indexOf(section) === -1 && u && u.uid &&
                (!root.NotifCenter || (root.NotifCenter.allowSend("activity:" + section) && !root.NotifCenter.isDuplicate("activity:" + section, head, ((root.permDisplayName && root.permDisplayName()) || "مستخدم") + ": " + entry.text, root.__notifRaw || [])))) {
                try {
                    var who = (root.permDisplayName && root.permDisplayName()) || "مستخدم";
                    if (root.pushToManagers) root.pushToManagers(head, who + ": " + entry.text, section);
                    await fs.addDoc(fs.collection(db, "notifications"), {
                        title: head,
                        body: who + ": " + entry.text,
                        type: "activity", section: section, byUid: u.uid, priority: root.NotifCenter ? root.NotifCenter.priority("activity:" + section) : "normal",
                        createdAt: fs.serverTimestamp()
                    });
                } catch (e2) { /* صامت */ }
            }
        } catch (e) { /* صامت عمداً */ }
    };

    var rows = [], flt = { section: "", action: "", q: "" };
    function fmtDt(ms) { if (!ms) return "—"; var d = new Date(ms), z = function (x) { return String(x).padStart(2, "0"); }; return z(d.getDate()) + "-" + z(d.getMonth() + 1) + "-" + d.getFullYear() + " " + z(d.getHours()) + ":" + z(d.getMinutes()); }

    function renderList() {
        var host = D.getElementById("alList"); if (!host) return;
        var list = filterRows(rows, flt);
        host.innerHTML = list.length ? list.map(function (r) {
            return '<li class="al-item"><span class="al-act ' + esc(r.action) + '">' + esc(ACTION_NAMES[r.action] || r.action) + '</span><div class="al-main"><b>' + esc(SECTION_NAMES[r.section] || r.section) + "</b> — " + esc(r.text) +
                '<small>' + esc(r.by) + " · " + fmtDt(tsMs(r.at)) + "</small></div></li>";
        }).join("") : '<li class="al-empty">لا توجد سجلات مطابقة.</li>';
        var c = D.getElementById("alCount"); if (c) c.textContent = list.length + " من " + rows.length;
    }

    api.setFilter = function (k, v) { flt[k] = v; renderList(); };
    api.close = function () { var o = D.getElementById("alOverlay"); if (o) o.remove(); };

    api.open = async function () {
        api.close();
        var o = D.createElement("div"); o.id = "alOverlay"; o.className = "waterx-overlay";
        o.addEventListener("click", function (e) { if (e.target === o) api.close(); });
        o.innerHTML = '<div class="waterx-modal al-modal" role="dialog" aria-modal="true"><div class="waterx-head"><span>📜 سجل النشاط</span><button type="button" class="waterx-close" aria-label="إغلاق" onclick="ActivityLog.close()">✕</button></div>' +
            '<div class="waterx-body"><div class="al-filters"><select onchange="ActivityLog.setFilter(\'section\',this.value)"><option value="">كل الأقسام</option>' +
            Object.keys(SECTION_NAMES).map(function (k) { return '<option value="' + k + '">' + SECTION_NAMES[k] + "</option>"; }).join("") + '</select>' +
            '<select onchange="ActivityLog.setFilter(\'action\',this.value)"><option value="">كل العمليات</option><option value="add">إضافة</option><option value="edit">تعديل</option><option value="delete">حذف</option><option value="export">تصدير</option></select>' +
            '<input type="search" placeholder="بحث بالاسم أو النص…" oninput="ActivityLog.setFilter(\'q\',this.value)"></div>' +
            '<p class="waterx-hint" id="alCount">جارٍ التحميل…</p><ul class="al-list" id="alList"></ul></div></div>';
        D.body.appendChild(o);
        try {
            var db = root.firebaseDb, fs = await import(FS_URL);
            var snap = await fs.getDocs(fs.query(fs.collection(db, COL), fs.orderBy("at", "desc"), fs.limit(200)));
            rows = []; snap.forEach(function (d) { rows.push(Object.assign({ id: d.id }, d.data())); });
            flt = { section: "", action: "", q: "" };
            renderList();
        } catch (e) {
            var c = D.getElementById("alCount");
            if (c) c.textContent = "تعذر تحميل السجل. تأكد من نشر قواعد Firestore المحدّثة (activity_log) ومن أنك المدير.";
        }
    };
    return api;
});
