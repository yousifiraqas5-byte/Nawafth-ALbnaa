// عداد الأوكسجين السائل في الهيدر — آخر قراءة باللتر (يحدّثها المدير يدوياً من العداد الميكانيكي)
(function () {
    "use strict";
    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
    var btn, last = null;

    function isAdmin() {
        var a = window.firebaseAuth, u = a && a.currentUser;
        return !!(u && window.PermCalc && PermCalc.isAdminEmail(u.email));
    }
    function fmt(n) { return Number(n).toLocaleString("en-US"); }
    function dateTxt(ms) {
        if (!ms) return "";
        var d = new Date(ms);
        return d.getDate() + "/" + (d.getMonth() + 1) + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    }
    function render() {
        if (!btn) return;
        var admin = isAdmin();
        btn.classList.toggle("is-admin", admin);
        btn.title = admin ? "اضغط لتحديث القراءة" : "آخر قراءة لخزان الأوكسجين";
        btn.innerHTML = '<span class="ox-ic">🫧 أوكسجين</span>' +
            '<span class="ox-val">' + (last ? fmt(last.liters) : "—") + '</span>' +
            '<span class="ox-unit">لتر</span>' +
            (last && last.at ? '<span class="ox-date">' + dateTxt(last.at) + '</span>' : "");
    }
    function openEditor() {
        if (!isAdmin()) return;
        var m = document.createElement("div");
        m.className = "ox-modal";
        m.innerHTML = '<div class="ox-box"><h3>قراءة الأوكسجين (لتر)</h3>' +
            '<input type="number" inputmode="numeric" min="0" max="100000" id="oxIn" placeholder="مثال: 4300">' +
            '<div class="ox-err" id="oxErr"></div>' +
            '<div class="ox-row"><button class="ox-save" id="oxSave">حفظ</button><button class="ox-cancel" id="oxCancel">إلغاء</button></div></div>';
        document.body.appendChild(m);
        var inp = m.querySelector("#oxIn");
        if (last) inp.value = last.liters;
        inp.focus();
        function close() { m.remove(); }
        m.querySelector("#oxCancel").onclick = close;
        m.addEventListener("click", function (e) { if (e.target === m) close(); });
        m.querySelector("#oxSave").onclick = async function () {
            var v = Math.round(Number(inp.value));
            var err = m.querySelector("#oxErr");
            if (!isFinite(v) || inp.value === "" || v < 0 || v > 100000) { err.textContent = "اكتب رقماً صحيحاً باللتر."; return; }
            try {
                var fs = await import(FS_URL);
                var u = window.firebaseAuth.currentUser;
                await fs.setDoc(fs.doc(window.firebaseDb, "settings", "oxygen"), { liters: v, at: Date.now(), by: u.email || "" });
                close();
            } catch (e) { err.textContent = "تعذر الحفظ: " + (e && e.message || e); }
        };
    }
    async function start() {
        var header = document.querySelector(".app-header");
        if (!header) return;
        btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ox-counter";
        btn.onclick = openEditor;
        header.appendChild(btn);
        render();
        for (var i = 0; i < 100 && !window.firebaseDb; i++) await new Promise(function (r) { setTimeout(r, 100); });
        if (!window.firebaseDb) return;
        try {
            var fs = await import(FS_URL);
            fs.onSnapshot(fs.doc(window.firebaseDb, "settings", "oxygen"), function (s) {
                last = s.data() || null; render();
            }, function () {});
            if (window.firebaseAuth) window.firebaseAuth.onAuthStateChanged ? window.firebaseAuth.onAuthStateChanged(render) : 0;
        } catch (e) {}
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
