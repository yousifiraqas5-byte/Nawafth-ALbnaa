// قسم الكهرباء: قائمة الأقسام الفرعية. القسم الأول: البوردات (منقول من برنامج EMS).
(function () {
    "use strict";
    var FLOORS = ["أرضي", "أول", "ثاني", "ثالث"];
    var LOC = /\/\s*(\d+|-)\s*\/\s*(\d+)(?!\d)/;
    var st = { q: "", f: "all" };

    function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
    function host() { return document.getElementById("electricityContent"); }

    function rows() {
        var done = window.ELEC_MAINTAINED || {}, notes = window.ELEC_NOTES || {};
        return (window.ELEC_BOARDS || []).map(function (b) {
            var id = b[1], bld = "—", fl = "—";
            if (/^(DPE|EPE|DPUM|EPUM|DPU|EPU)/.test(id)) {
                var m = LOC.exec(id);
                if (m) { bld = m[1] === "-" ? "غير محدد" : m[1]; var f = +m[2]; fl = FLOORS[f] || ("طابق " + f); }
            }
            return { no: b[0], id: id, fed: b[2], v: b[3], kw: b[4], main: b[5] === 1, bld: bld, fl: fl, date: done[id] || "", note: notes[id] || "" };
        });
    }

    function sections() {
        var all = rows(), n = all.filter(function (r) { return r.date; }).length;
        host().innerHTML =
            '<section class="main-grid" style="padding:8px 0 18px;">' +
            '<button type="button" class="main-card" onclick="elecOpenBoards()">' +
            '<div class="card-top"><div class="main-icon green">🔌</div><div class="card-arrow">←</div></div>' +
            '<div class="card-text"><h3>البوردات</h3><p>' + all.length + ' بورد · تمت صيانة ' + n + '</p></div></button>' +
            '<button type="button" class="main-card" onclick="elecOpenNotes()">' +
            '<div class="card-top"><div class="main-icon green">📝</div><div class="card-arrow">←</div></div>' +
            '<div class="card-text"><h3>الملاحظات</h3><p>ملاحظات مهندسي الكهرباء</p></div></button></section>';
    }

    function table() {
        var all = rows(), q = st.q.trim().toLowerCase();
        var list = all.filter(function (r) {
            if (st.f === "main" && !r.main) return false;
            if (st.f === "sub" && r.main) return false;
            if (st.f === "done" && !r.date) return false;
            if (st.f === "left" && r.date) return false;
            return !q || r.id.toLowerCase().indexOf(q) >= 0 || r.fed.toLowerCase().indexOf(q) >= 0;
        });
        var el = document.getElementById("elTbody");
        el.innerHTML = list.map(function (r) {
            return '<tr class="' + (r.date ? "is-done" : "") + '" data-id="' + esc(r.id) + '"><td>' + r.no + '</td><td class="el-id" dir="ltr">' + esc(r.id) + '</td>' +
                '<td dir="ltr">' + esc(r.fed) + '</td><td>' + esc(r.bld) + '</td><td>' + esc(r.fl) + '</td><td>' + r.v + '</td><td>' + r.kw + '</td>' +
                '<td>' + (r.main ? "رئيسية" : "فرعية") + '</td><td>' + (r.date ? '<span class="el-ok">✔ ' + r.date + '</span>' + (r.note ? '<br><small>' + esc(r.note) + '</small>' : "") : '<span class="el-no">—</span>') + '</td></tr>';
        }).join("") || '<tr><td colspan="9" class="el-none">لا توجد نتائج</td></tr>';
        document.getElementById("elShown").textContent = "المعروض: " + list.length;
    }

    function byId(id) { var a = rows(); for (var i = 0; i < a.length; i++) if (a[i].id === id) return a[i]; return null; }
    function raw(id) { var a = window.ELEC_BOARDS || []; for (var i = 0; i < a.length; i++) if (a[i][1] === id) return a[i]; return null; }
    
    function closeDetail() { var d = document.getElementById("elDetail"); if (d) d.remove(); document.removeEventListener("keydown", onKey); }
    function onKey(e) { if (e.key === "Escape") closeDetail(); }

    function detail(id) {
        var r = byId(id), b = raw(id);
        if (!r || !b) return;
        closeDetail();
        var all = rows();
        var kids = all.filter(function (x) { return x.fed === r.id; });
        var parent = byId(r.fed);
        var item = function (k, v, ltr) { return '<div class="el-kv"><span>' + k + '</span><b' + (ltr ? ' dir="ltr"' : "") + '>' + v + '</b></div>'; };
        var link = function (x) { return '<button type="button" class="el-link" data-id="' + esc(x.id) + '" dir="ltr">' + esc(x.id) + '</button>'; };
        var html =
            '<div class="el-sheet" role="dialog" aria-modal="true">' +
            '<div class="el-sheet-head"><div><div class="el-sheet-sub">بورد رقم ' + r.no + ' · ' + (r.main ? "رئيسي" : "فرعي") + '</div><h3 dir="ltr">' + esc(r.id) + '</h3></div>' +
            '<button type="button" class="el-x" aria-label="إغلاق">✕</button></div>' +
            '<div class="el-state ' + (r.date ? "ok" : "no") + '">' + (r.date ? '✔ تمت الصيانة بتاريخ ' + r.date : 'لم تتم صيانته بعد') + (r.note ? '<small>' + esc(r.note) + '</small>' : "") + '</div>' +
            '<div class="el-grid">' +
            item("البناية", esc(r.bld)) + item("الطابق", esc(r.fl)) +
            item("الفولت", r.v + " V", true) + item("القدرة", r.kw + " kW", true) +
            item("التيار التصميمي Ib", b[6] ? b[6] + " A" : "—", true) + item("التيار الاسمي In", b[7] ? b[7] + " A" : "—", true) +
            item("النوع", r.main ? "رئيسي (مستوى 1)" : "فرعي (مستوى " + b[5] + ")") +
            '</div>' +
            '<div class="el-sec"><span>يُغذّى من</span>' + (parent ? link(parent) : '<b dir="ltr">' + esc(r.fed || "—") + '</b>') + '</div>' +
            '<div class="el-sec"><span>يُغذّي (' + kids.length + ')</span>' + (kids.length ? '<div class="el-links">' + kids.map(function (k) { return link(k); }).join("") + '</div>' : '<b>لا يغذّي بوردات أخرى</b>') + '</div>' +
            '</div>';
        var wrap = document.createElement("div");
        wrap.id = "elDetail"; wrap.className = "el-modal"; wrap.innerHTML = html;
        document.body.appendChild(wrap);
        wrap.addEventListener("click", function (e) {
            if (e.target === wrap || e.target.closest(".el-x")) { closeDetail(); return; }
            var l = e.target.closest(".el-link");
            if (l) detail(l.getAttribute("data-id"));
        });
        document.addEventListener("keydown", onKey);
    }

    window.elecOpenBoards = function () {
        var all = rows(), d = all.filter(function (r) { return r.date; }).length, m = all.filter(function (r) { return r.main; }).length;
        var cnt = { all: all.length, main: m, sub: all.length - m, done: d, left: all.length - d };
        var chips = [["all", "الكل"], ["main", "رئيسية"], ["sub", "فرعية"], ["done", "تمت الصيانة"], ["left", "المتبقي"]];
        host().innerHTML =
            '<button type="button" class="el-back" onclick="elecSections()">→ أقسام الكهرباء</button>' +
            '<h3 class="el-title">🔌 البوردات</h3>' +
            '<div class="el-stats"><div><b>' + all.length + '</b><span>الكل</span></div><div><b>' + m + '</b><span>رئيسية</span></div><div><b>' + (all.length - m) + '</b><span>فرعية</span></div>' +
            '<div class="ok"><b>' + d + '</b><span>تمت الصيانة</span></div><div class="warn"><b>' + (all.length - d) + '</b><span>المتبقي</span></div></div>' +
            '<input id="elSearch" class="el-search" type="search" placeholder="ابحث باسم البورد أو مصدر التغذية" value="' + esc(st.q) + '">' +
            '<div class="el-chips">' + chips.map(function (c) { return '<button type="button" class="el-chip' + (st.f === c[0] ? " on" : "") + '" data-f="' + c[0] + '"><span>' + c[1] + '</span><i class="el-n">' + cnt[c[0]] + '</i></button>'; }).join("") + '</div>' +
            '<div id="elShown" class="el-shown"></div>' +
            '<div class="el-wrap"><table class="el-table"><thead><tr><th>#</th><th>اسم البورد</th><th>يُغذّى من</th><th>البناية</th><th>الطابق</th><th>الفولت</th><th>kW</th><th>النوع</th><th>الصيانة</th></tr></thead><tbody id="elTbody"></tbody></table></div>';
        document.getElementById("elSearch").addEventListener("input", function (e) { st.q = e.target.value; table(); });
        Array.prototype.forEach.call(host().querySelectorAll(".el-chip"), function (b) {
            b.addEventListener("click", function () { st.f = b.getAttribute("data-f"); window.elecOpenBoards(); });
        });
        document.getElementById("elTbody").addEventListener("click", function (e) {
            var tr = e.target.closest("tr[data-id]"); if (tr) detail(tr.getAttribute("data-id"));
        });
        table();
    };
    // ---------- الملاحظات (Firestore: electricity_notes) ----------
    var NCOL = "electricity_notes", FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
    function nCan(a) { return typeof window.permCan === "function" ? window.permCan("electricity", a) : true; }
    function nUser() {
        try { if (typeof currentUser !== "undefined" && currentUser) return (window.permDisplayName && window.permDisplayName()) || currentUser.displayName || currentUser.email || "مستخدم"; } catch (e) {}
        return "مستخدم";
    }
    function nMsg(m, t) { if (typeof showMessage === "function") showMessage(m, t || "success"); }
    async function nApi() { var db = window.firebaseDb; if (!db) return null; return { db: db, fs: await import(FS_URL) }; }
    function nDate(ms) {
        var d = new Date(ms || 0), p = function (x) { return String(x).padStart(2, "0"); };
        return d.getFullYear() + "/" + p(d.getMonth() + 1) + "/" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
    }
    async function nLoad() {
        var box = document.getElementById("elNotesList"); if (!box) return;
        try {
            var a = await nApi(); if (!a) { box.innerHTML = '<div class="el-none">تعذّر الاتصال بقاعدة البيانات</div>'; return; }
            var snap = await a.fs.getDocs(a.fs.collection(a.db, NCOL)), out = [];
            snap.forEach(function (d) { var v = d.data() || {}; out.push({ id: d.id, text: v.text || "", by: v.by || "", at: v.at || 0 }); });
            out.sort(function (x, y) { return y.at - x.at; });
            box.innerHTML = out.map(function (n) {
                return '<div class="el-note"><div class="el-note-head"><b>' + esc(n.by) + '</b><span>' + nDate(n.at) + '</span>' +
                    (nCan("delete") ? '<button type="button" class="el-note-del" data-id="' + esc(n.id) + '" aria-label="حذف">🗑</button>' : "") +
                    '</div><div class="el-note-text">' + esc(n.text) + '</div></div>';
            }).join("") || '<div class="el-none">لا توجد ملاحظات بعد</div>';
        } catch (e) {
            console.warn("electricity notes", e);
            box.innerHTML = '<div class="el-none">تعذّر تحميل الملاحظات' + (e && e.code === "permission-denied" ? " — لا تملك صلاحية العرض أو لم تُنشر قاعدة electricity_notes" : "") + '</div>';
        }
    }
    async function nAdd() {
        var ta = document.getElementById("elNoteText"); if (!ta) return;
        var text = ta.value.trim();
        if (!text) { nMsg("اكتب الملاحظة أولاً", "error"); return; }
        if (typeof requireLoginForWrite === "function" && !requireLoginForWrite(null, "electricity", "add")) return;
        try {
            var a = await nApi(); if (!a) throw new Error("no-db");
            await a.fs.addDoc(a.fs.collection(a.db, NCOL), { text: text, by: nUser(), uid: (window.firebaseAuth && window.firebaseAuth.currentUser) ? window.firebaseAuth.currentUser.uid : "", at: Date.now() });
            ta.value = ""; nMsg("تمت إضافة الملاحظة"); nLoad();
            try { window.ActivityLog.log("electricity", "add", "ملاحظة: " + text); } catch (x) {}
        } catch (e) {
            console.warn("electricity note add", e);
            nMsg("تعذّر الحفظ" + (e && e.code === "permission-denied" ? " — لا تملك صلاحية الإضافة" : ""), "error");
        }
    }
    async function nDel(id) {
        if (!nCan("delete")) { nMsg("لا تملك صلاحية الحذف", "error"); return; }
        if (!window.confirm("حذف هذه الملاحظة؟")) return;
        try {
            var a = await nApi(); if (!a) throw new Error("no-db");
            await a.fs.deleteDoc(a.fs.doc(a.db, NCOL, id)); nMsg("تم حذف الملاحظة"); nLoad();
        } catch (e) { console.warn(e); nMsg("تعذّر الحذف", "error"); }
    }
    window.elecOpenNotes = function () {
        closeDetail();
        host().innerHTML =
            '<button type="button" class="el-back" onclick="elecSections()">→ أقسام الكهرباء</button>' +
            '<h3 class="el-title">📝 ملاحظات الكهرباء</h3>' +
            (nCan("add") ? '<div class="el-note-form"><textarea id="elNoteText" rows="4" placeholder="اكتب ملاحظتك هنا..."></textarea>' +
                '<button type="button" id="elNoteAdd" class="el-note-btn">إضافة ملاحظة</button></div>'
                : '<div class="el-none">عرض فقط — لا تملك صلاحية إضافة ملاحظات</div>') +
            '<div id="elNotesList"><div class="el-none">جارٍ التحميل...</div></div>';
        var b = document.getElementById("elNoteAdd"); if (b) b.addEventListener("click", nAdd);
        document.getElementById("elNotesList").addEventListener("click", function (e) {
            var d = e.target.closest(".el-note-del"); if (d) nDel(d.getAttribute("data-id"));
        });
        nLoad();
    };
    window.elecSections = function () { closeDetail(); sections(); };
    window.openElectricity = function () { showPage("electricityPage"); if (host()) sections(); };
})();
