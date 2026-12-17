/* company-settings.js — إدارة قائمة المهندسين من الواجهة (المدير فقط).
 * تُحفظ في Firestore: settings/company = { engineers: ["م. يوسف", ...] }
 * - إن لم يوجد المستند يبقى الوضع كما هو (القائمة الثابتة بـ index.html).
 * - حذف مهندس من القائمة يُخفي بطاقته فقط؛ مهامه تبقى محفوظة ولا تُحذف. */
(function (root, factory) {
    var api = factory(root);
    if (typeof module === "object" && module.exports) module.exports = api; else root.CompanySettings = api;
})(typeof self !== "undefined" ? self : this, function (root) {
    "use strict";
    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

    // تنظيف القائمة: نص غير فارغ، بلا تكرار، حتى 40 اسماً بطول 40 حرفاً
    function normalizeEngineers(list) {
        var out = [], seen = {};
        (Array.isArray(list) ? list : []).forEach(function (x) {
            var n = String(x == null ? "" : x).replace(/\s+/g, " ").trim().slice(0, 40);
            if (n && !seen[n]) { seen[n] = 1; out.push(n); }
        });
        return out.slice(0, 40);
    }
    var api = { normalizeEngineers: normalizeEngineers };
    if (!(root && root.document)) return api;

    var D = root.document;
    function esc(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
    function jsq(t) { return String(t).replace(/\\/g, "\\\\").replace(/'/g, "\\'"); }
    function msg(t, k) { if (typeof root.showMessage === "function") root.showMessage(t, k); }
    function isAdmin() { return !!(root.PermState && root.PermState.isAdmin); }

    var current = null; // القائمة المطبّقة حالياً

    function cardHtml(name) {
        return '<button type="button" class="engineer-card" onclick="openEngineerTasks(\'' + jsq(name) + '\')" data-engineer="' + esc(name) + '">' +
            '<div class="engineer-icon">👨‍💼</div><div class="engineer-name">' + esc(name) + "</div>" +
            '<div class="engineer-stats"><span class="engineer-stat">المضاف: <b class="engineer-added-count">0</b></span>' +
            '<span class="engineer-stat done">المنجز: <b class="engineer-done-count">0</b></span></div></button>';
    }

    function applyList(list) {
        current = list.slice();
        var grid = D.querySelector(".engineers-grid"); if (!grid) return;
        grid.innerHTML = list.map(cardHtml).join("\n");
        try { if (typeof root.updateEngineerStats === "function") root.updateEngineerStats(); } catch (e) {}
    }

    async function load() {
        try {
            var db = root.firebaseDb; if (!db) return false;
            var fs = await import(FS_URL);
            var snap = await fs.getDoc(fs.doc(db, "settings", "company"));
            if (!snap.exists()) return true;
            var list = normalizeEngineers((snap.data() || {}).engineers);
            if (list.length) applyList(list);
            return true;
        } catch (e) { return false; }
    }

    function currentFromDom() {
        return Array.prototype.map.call(D.querySelectorAll(".engineers-grid .engineer-card[data-engineer]"), function (c) { return c.getAttribute("data-engineer"); });
    }

    var draft = [];
    function renderModal() {
        var host = D.getElementById("csList"); if (!host) return;
        host.innerHTML = draft.length ? draft.map(function (n, i) {
            return '<li class="cs-item"><span>' + esc(n) + '</span><button type="button" title="حذف من القائمة" aria-label="حذف ' + esc(n) + '" onclick="CompanySettings.remove(' + i + ')">🗑</button></li>';
        }).join("") : '<li class="al-empty">القائمة فارغة.</li>';
    }
    api.remove = function (i) { draft.splice(i, 1); renderModal(); };
    api.add = function () {
        var inp = D.getElementById("csNew"); var n = normalizeEngineers([inp.value])[0];
        if (!n) return;
        if (draft.indexOf(n) !== -1) { msg("الاسم موجود مسبقاً", "error"); return; }
        draft.push(n); inp.value = ""; renderModal();
    };
    api.close = function () { var o = D.getElementById("csOverlay"); if (o) o.remove(); };
    api.openEngineers = function () {
        if (!isAdmin()) { msg("هذه الشاشة للمدير فقط.", "error"); return; }
        api.close();
        draft = (current && current.length ? current : currentFromDom()).slice();
        var o = D.createElement("div"); o.id = "csOverlay"; o.className = "waterx-overlay";
        o.addEventListener("click", function (e) { if (e.target === o) api.close(); });
        o.innerHTML = '<div class="waterx-modal" role="dialog" aria-modal="true"><div class="waterx-head"><span>👨‍💼 إدارة المهندسين</span><button type="button" class="waterx-close" aria-label="إغلاق" onclick="CompanySettings.close()">✕</button></div>' +
            '<div class="waterx-body"><p class="waterx-hint">هذه القائمة تظهر ببطاقات صفحة المهام. حذف اسم من هنا يُخفي بطاقته فقط، ومهامه القديمة تبقى محفوظة.</p>' +
            '<ul class="cs-list" id="csList"></ul><div class="cs-add"><input id="csNew" type="text" maxlength="40" placeholder="اسم مهندس جديد (مثال: م. سامر)" onkeydown="if(event.key===\'Enter\'){event.preventDefault();CompanySettings.add();}"><button type="button" onclick="CompanySettings.add()">＋ إضافة</button></div></div>' +
            '<div class="waterx-foot"><button type="button" onclick="CompanySettings.save()">حفظ</button><button type="button" class="is-secondary" onclick="CompanySettings.close()">إلغاء</button></div></div>';
        D.body.appendChild(o); renderModal();
    };
    api.save = async function () {
        if (!isAdmin()) return;
        var list = normalizeEngineers(draft);
        if (!list.length) { msg("لا يمكن حفظ قائمة فارغة", "error"); return; }
        try {
            var db = root.firebaseDb, fs = await import(FS_URL);
            await fs.setDoc(fs.doc(db, "settings", "company"), { engineers: list, updatedAt: fs.serverTimestamp(), updatedBy: (root.firebaseAuth && root.firebaseAuth.currentUser && root.firebaseAuth.currentUser.email) || "" }, { merge: true });
            applyList(list); api.close(); msg("تم حفظ قائمة المهندسين");
            try { if (root.ActivityLog) root.ActivityLog.log("tasks", "edit", "تعديل قائمة المهندسين: " + list.join("، ")); } catch (e) {}
        } catch (e) { console.error(e); msg("تعذر الحفظ: " + (e.code || e.message), "error"); }
    };

    api.load = load;
    // نحمّل القائمة بعد جاهزية Firebase
    var tries = 0, iv = setInterval(function () {
        tries++;
        if (root.firebaseDb && typeof root.updateEngineerStats === "function") { clearInterval(iv); load(); }
        else if (tries > 40) clearInterval(iv);
    }, 500);
    return api;
});
