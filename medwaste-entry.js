/* ============================================================
 * medwaste-entry.js — إضافة نفايات اليوم (قسم النفايات الطبية)
 * المجموعة في Firestore: medwaste_days — وثيقة لكل يوم، معرّفها التاريخ YYYY-MM-DD
 *   { d, rows: [{s: الشفت, p: القسم, a: الأكياس, b: الصناديق, w: الوزن}], updatedBy, updatedAt }
 * الحفظ يستبدل صفوف ذلك اليوم بالكامل (حتى لو كان اليوم في البيانات الثابتة).
 * ============================================================ */
(function () {
    "use strict";
    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
    var COL = "medwaste_days";
    var TRASH = "medwaste_trash";           // سلة المحذوفات: تُحذف نهائياً بعد أسبوع
    var KEEP_MS = 7 * 24 * 3600 * 1000;

    function esc(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
    function msg(m, t) { if (typeof showMessage === "function") showMessage(m, t || "success"); }
    function cleanDept(p) { return window.MWStats && window.MWStats.cleanDept ? window.MWStats.cleanDept(p) : String(p || "").trim(); }
    function todayISO() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
    function guard(fn, action) { return typeof requireLoginForWrite === "function" ? requireLoginForWrite(fn, "medwaste", action || "add") : true; }
    function userName() {
        try { if (typeof currentUser !== "undefined" && currentUser) return (window.permDisplayName && window.permDisplayName()) || currentUser.displayName || currentUser.email || "مستخدم"; } catch (e) {}
        return "مستخدم";
    }
    async function api() {
        var db = window.firebaseDb;
        if (!db) return null;
        return { db: db, fs: await import(FS_URL) };
    }
    function isAdmin() { return typeof window.permIsAdmin === "function" && window.permIsAdmin(); }
    // حذف شفت: المدير أي يوم؛ غيره (بصلاحية الحذف) شفتات اليوم الحالي وما بعده فقط. حذف اليوم: المدير فقط.
    function canDelShift(iso) { return isAdmin() || (can("delete") && iso >= todayISO()); }
    function can(action) { return typeof window.permCan === "function" ? window.permCan("medwaste", action) : true; }
    function toRow(r) { return { s: r[0] || "", p: r[1] || "", a: r[2] === "" ? "" : r[2], b: r[3] === "" ? "" : r[3], w: r[4] === "" ? "" : r[4] }; }

    // اسم من أدخل كل شفت (ص/م): يبقى اسم المُدخِل الأصلي ما لم يتغيّر محتوى الشفت، فيُسجَّل اسم من عدّله
    function shiftSig(rows, k) {
        var cur = "", out = [];
        rows.forEach(function (r) { if (r.s) cur = r.s; if (cur === k) out.push([r.p, r.a, r.b, r.w].join("|")); });
        return out.join(";");
    }
    function authorsFor(iso, rows) {
        var ex = window.MWCore.dayOf(iso), exRows = ex ? ex.rows.map(toRow) : [], exSb = (ex && ex.sb) || {}, me = userName(), sb = {};
        ["ص", "م"].forEach(function (k) {
            var now = shiftSig(rows, k); if (!now) return;
            var old = exSb[k] || (ex && ex.by) || "";
            sb[k] = (old && now === shiftSig(exRows, k)) ? old : me;
        });
        return sb;
    }

    // الأقسام المعتمدة: الأساسية + ما أضافه المدير. غير المدير يختار منها فقط ولا يكتب اسماً جديداً.
    var DEPTS_DOC = "medwasteDepts", deptsLoaded = false;
    async function loadDepts(a) {
        if (deptsLoaded) return;
        try {
            var s = await a.fs.getDoc(a.fs.doc(a.db, "settings", DEPTS_DOC));
            window.MWStats.setCustomDepts(s.exists() ? s.data().list : []);
            deptsLoaded = true;
        } catch (e) { console.warn("medwaste depts", e); }
    }
    async function addDepts(a, names) {
        await a.fs.setDoc(a.fs.doc(a.db, "settings", DEPTS_DOC), { list: a.fs.arrayUnion.apply(null, names) }, { merge: true });
        window.MWStats.setCustomDepts(window.MWStats.customDepts().concat(names));
    }

    // تحميل أيام الشهر المضافة من الموقع (يرجع null عند الفشل — يبقى الجدول بالبيانات الثابتة)
    async function load(y, m) {
        try {
            var a = await api(); if (!a) return null;
            await loadDepts(a);
            var start = y + "-" + String(m + 1).padStart(2, "0") + "-01", end = y + "-" + String(m + 1).padStart(2, "0") + "-31";
            var q = a.fs.query(a.fs.collection(a.db, COL), a.fs.where("d", ">=", start), a.fs.where("d", "<=", end));
            var snap = await a.fs.getDocs(q), out = [];
            snap.forEach(function (doc) {
                var v = doc.data();
                if (!v || !v.d || !v.rows) return;
                out.push({ d: v.d, by: v.updatedBy || "", sb: v.shiftBy || {}, rows: v.rows.map(function (r) { return [r.s || "", cleanDept(r.p), r.a === undefined ? "" : r.a, r.b === undefined ? "" : r.b, r.w === undefined ? "" : r.w]; }) });
            });
            out.sort(function (x, y2) { return x.d < y2.d ? -1 : 1; });
            return out;
        } catch (e) { console.warn("medwaste load", e); return null; }
    }

    // صف واحد بالنموذج (بدون عمود شفت: الشفت يُختار أعلى الجدول تحت التاريخ)
    function rowHtml(r) {
        var cell;
        if (isAdmin()) cell = '<input class="mwe-p" list="mweDepts" value="' + esc(r[1]) + '" placeholder="القسم">';
        else {
            var list = window.MWStats.deptList();
            if (r[1] && list.indexOf(r[1]) < 0) list.push(r[1]);   // اسم قديم محفوظ بهذا اليوم يبقى كما هو
            cell = '<select class="mwe-p" aria-label="القسم"><option value="">اختر القسم</option>' + list.map(function (d) {
                return '<option value="' + esc(d) + '"' + (d === r[1] ? " selected" : "") + ">" + esc(d) + "</option>";
            }).join("") + "</select>";
        }
        return '<tr><td>' + cell + '</td>' +
            '<td><input class="mwe-a" type="number" inputmode="numeric" min="0" step="1" value="' + esc(r[2]) + '"></td>' +
            '<td><input class="mwe-b" type="number" inputmode="numeric" min="0" step="1" value="' + esc(r[3]) + '"></td>' +
            '<td><input class="mwe-w" type="number" inputmode="decimal" min="0" step="0.01" value="' + esc(r[4]) + '"></td>' +
            '<td><button type="button" class="mwe-del" aria-label="حذف الصف">✕</button></td></tr>';
    }

    function rowsFor(iso) {
        var core = window.MWCore, ex = core.dayOf(iso);
        if (ex) return ex.rows.map(function (r) { return [r[0], r[1], r[2], r[3], r[4]]; });
        var p = iso.split("-");
        return core.blankDay(+p[0], +p[1] - 1, +p[2]).rows;
    }

    // تقسيم صفوف اليوم إلى مجموعات حسب الشفت ("" = بلا شفت، "ص"، "م")
    function groupRows(rows) {
        var g = { "": [], "ص": [], "م": [] }, cur = "";
        rows.forEach(function (r) {
            if (r[0] === "ص" || r[0] === "م") cur = r[0];
            g[cur].push(r);
        });
        return g;
    }

    // مستخدم مقيّد بالشهر الحالي: لا يضيف إلا بتواريخ هذا الشهر
    function isLimited() { return !!(window.permMwCurrentOnly && window.permMwCurrentOnly()); }
    function monthRange() {
        var n = new Date(), y = n.getFullYear(), m = n.getMonth(), z = function (x) { return String(x).padStart(2, "0"); };
        var last = new Date(y, m + 1, 0).getDate();
        return { min: y + "-" + z(m + 1) + "-01", max: y + "-" + z(m + 1) + "-" + z(last) };
    }
    function monthLimitAttrs() {
        if (!isLimited()) return "";
        var r = monthRange(); return ' min="' + r.min + '" max="' + r.max + '"';
    }

    window.mwAdd = function (presetIso) {
        if (!window.MWCore) return;
        if (!guard(function () { window.mwAdd(presetIso); }, "add")) return;
        var m = document.createElement("div");
        m.className = "mwe-modal";
        var dl = window.MWStats.deptList().map(function (d) { return '<option value="' + esc(d) + '">'; }).join("");
        m.innerHTML = '<div class="mwe-box"><div class="mwe-head"><h3>إضافة نفايات اليوم</h3><button type="button" class="mwe-x" aria-label="إغلاق">✕</button></div>' +
            '<label class="mwe-l">التاريخ</label><input type="date" id="mweDate"' + monthLimitAttrs() + ' value="' + (typeof presetIso === "string" && presetIso ? presetIso : todayISO()) + '">' +
            '<label class="mwe-l">الشفت</label><div class="mwe-seg" id="mweSeg"></div>' +
            '<div class="mwe-note" id="mweNote"></div>' +
            '<datalist id="mweDepts">' + dl + '</datalist>' +
            '<div class="mwe-wrap"><table class="mwe-table"><thead><tr><th>القسم</th><th>الأكياس</th><th>الصناديق</th><th>الوزن (كغم)</th><th></th></tr></thead><tbody id="mweBody"></tbody></table></div>' +
            '<button type="button" class="mwe-addrow" id="mweAddRow">+ إضافة صف</button>' +
            '<div class="mwe-err" id="mweErr"></div>' +
            '<div class="mwe-act"><button type="button" class="mwe-save" id="mweSave">حفظ</button><button type="button" class="mwe-cancel" id="mweCancel">إلغاء</button></div>' +
            '</div>';
        document.body.appendChild(m);
        var body = m.querySelector("#mweBody"), dateEl = m.querySelector("#mweDate"), note = m.querySelector("#mweNote"), err = m.querySelector("#mweErr"), seg = m.querySelector("#mweSeg");
        var groups = { "": [], "ص": [], "م": [] }, cur = "ص";
        var NAMES = { "ص": "صباحي", "م": "مسائي", "": "بلا شفت" };

        function readBody() {   // يلتقط صفوف الشفت المعروض (كلها، حتى الفارغة)
            var out = [];
            Array.prototype.forEach.call(body.querySelectorAll("tr"), function (tr) {
                out.push(["", tr.querySelector(".mwe-p").value, tr.querySelector(".mwe-a").value, tr.querySelector(".mwe-b").value, tr.querySelector(".mwe-w").value]);
            });
            return out;
        }
        function filled(rows) { return rows.filter(function (r) { return r[2] !== "" || r[3] !== "" || r[4] !== ""; }).length; }
        function drawSeg() {
            var keys = ["ص", "م"]; if (groups[""].length) keys.push("");
            seg.innerHTML = keys.map(function (k) {
                var n = filled(k === cur ? readBody() : groups[k]);
                return '<button type="button" class="mwe-segb' + (k === cur ? " on" : "") + '" data-k="' + k + '">' + NAMES[k] + (n ? ' <i>' + n + '</i>' : "") + '</button>';
            }).join("");
        }
        function show() {
            if (!groups[cur].length && cur !== "") {   // شفت بلا صفوف: نعرض نفس أقسام الشفت الآخر جاهزة
                var other = groups[cur === "م" ? "ص" : "م"];
                var names = other.length ? other.map(function (r) { return r[1]; }) : window.MWStats.deptList();
                groups[cur] = names.map(function (n) { return ["", n, "", "", ""]; });
            }
            body.innerHTML = groups[cur].map(rowHtml).join(""); drawSeg();
        }
        function fill() {
            var iso = dateEl.value || todayISO(), has = window.MWCore.dayOf(iso);
            groups = groupRows(rowsFor(iso));
            cur = groups["ص"].length || !groups[""].length ? "ص" : "";
            show();
            note.textContent = has ? "هذا اليوم مسجّل مسبقاً — الحفظ يستبدل صفوفه بما تكتبه هنا." : "يوم جديد — اختر الشفت ثم اكتب أرقام كل قسم (الصفوف الجاهزة حسب القسم).";
        }
        function close() { m.remove(); }
        fill();
        dateEl.onchange = fill;
        m.querySelector(".mwe-x").onclick = close;
        m.querySelector("#mweCancel").onclick = close;
        m.addEventListener("click", function (e) {
            if (e.target === m) close();
            var d = e.target.closest(".mwe-del"); if (d) { d.closest("tr").remove(); drawSeg(); }
            var sb = e.target.closest(".mwe-segb");
            if (sb && sb.getAttribute("data-k") !== cur) { groups[cur] = readBody(); cur = sb.getAttribute("data-k"); show(); }
        });
        body.addEventListener("input", drawSeg);
        m.querySelector("#mweAddRow").onclick = function () { body.insertAdjacentHTML("beforeend", rowHtml(["", "", "", "", ""])); };
        m.querySelector("#mweSave").onclick = async function () {
            err.textContent = "";
            var iso = dateEl.value;
            if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) { err.textContent = "اختر التاريخ."; return; }
            if (isLimited()) { var rg = monthRange(); if (iso < rg.min || iso > rg.max) { err.textContent = "مسموح لك بتواريخ الشهر الحالي فقط."; return; } }
            groups[cur] = readBody();
            var rows = [], bad = false;
            ["", "ص", "م"].forEach(function (k) {
                var first = true;
                groups[k].forEach(function (r) {
                    var p = cleanDept(r[1]), a = r[2], b = r[3], w = r[4];
                    if (a === "" && b === "" && w === "") return; // صف بلا أرقام لا يُحفظ
                    if (!p) { bad = true; return; }
                    if ([a, b, w].some(function (x) { return x !== "" && !(Number(x) >= 0); })) { bad = true; return; }
                    rows.push({ s: first ? k : "", p: p, a: a === "" ? "" : Number(a), b: b === "" ? "" : Number(b), w: w === "" ? "" : Math.round(Number(w) * 100) / 100 });
                    first = false;
                });
            });
            if (bad) { err.textContent = "تأكد من اسم القسم وأن الأرقام غير سالبة."; return; }
            if (!rows.length) { err.textContent = "اكتب رقماً واحداً على الأقل (أكياس أو صناديق أو وزن)."; return; }
            if (window.MWCore.isStored(iso) && !guard(function () {}, "edit")) { err.textContent = "ليست لديك صلاحية تعديل نفايات يوم مسجّل."; return; }
            // قسم جديد: للمدير فقط وبعد التأكيد (الأسماء المحفوظة سابقاً بنفس اليوم مقبولة)
            var before = window.MWCore.dayOf(iso), old = before ? before.rows.map(function (r) { return r[1]; }) : [], fresh = [];
            rows.forEach(function (r) { if (!window.MWStats.isKnownDept(r.p) && old.indexOf(r.p) < 0 && fresh.indexOf(r.p) < 0) fresh.push(r.p); });
            if (fresh.length && !isAdmin()) { err.textContent = "القسم «" + fresh.join("، ") + "» غير موجود بالقائمة. إضافة قسم جديد للمدير فقط."; return; }
            if (fresh.length && !window.confirm("إضافة قسم جديد للقائمة: " + fresh.join("، ") + "؟")) return;
            var a = await api();
            if (!a) { err.textContent = "حدث خطأ في الاتصال بقاعدة البيانات."; return; }
            var btn = m.querySelector("#mweSave"); btn.disabled = true;
            try {
                if (fresh.length) await addDepts(a, fresh);
                var sb = authorsFor(iso, rows);
                await a.fs.setDoc(a.fs.doc(a.db, COL, iso), { d: iso, rows: rows, updatedBy: userName(), shiftBy: sb, updatedAt: a.fs.serverTimestamp() });
                window.MWCore.setDay({ d: iso, by: userName(), sb: sb, rows: rows.map(function (r) { return [r.s, r.p, r.a, r.b, r.w]; }) });
                try { if (window.ActivityLog) window.ActivityLog.log("medwaste", "add", "نفايات طبية بتاريخ " + iso.split("-").reverse().join("-")); } catch (x) {}
                close(); window.MWCore.goto(iso); msg("تم حفظ نفايات اليوم");
            } catch (ex) { console.error(ex); btn.disabled = false; err.textContent = "تعذر الحفظ (تحقق من تسجيل الدخول وقواعد Firestore)."; }
        };
    };

    // ---------- قائمة الثلاث نقاط بالجدول ----------
    function closeMenu() { var o = document.getElementById("mwMenu"); if (o) o.remove(); document.removeEventListener("click", closeMenu, true); }
    window.mwMenu = function (ev, iso, shift) {
        ev.stopPropagation(); ev.preventDefault();
        closeMenu();
        var items = [];
        if (can("edit") || can("add")) items.push(["edit", "✏️ تعديل اليوم"]);
        if (shift && canDelShift(iso)) items.push(["shift", "🗑️ حذف شفت (" + shift + ")"]);
        if (isAdmin()) items.push(["day", "🗑️ حذف اليوم"]);
        if (!items.length) return;
        var box = document.createElement("div");
        box.id = "mwMenu"; box.className = "mwe-menu";
        box.innerHTML = items.map(function (it) { return '<button type="button" data-a="' + it[0] + '"' + (it[0] !== "edit" ? ' class="is-del"' : "") + ">" + it[1] + "</button>"; }).join("");
        document.body.appendChild(box);
        var r = ev.currentTarget.getBoundingClientRect(), w = box.offsetWidth || 160;
        var left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
        box.style.left = left + "px"; box.style.top = (r.bottom + window.scrollY + 4) + "px";
        box.addEventListener("click", function (e) {
            var b = e.target.closest("button"); if (!b) return;
            var act = b.getAttribute("data-a"); closeMenu();
            if (act === "edit") window.mwAdd(iso);
            else if (act === "shift") delShift(iso, shift);
            else if (act === "day") delDay(iso);
        });
        setTimeout(function () { document.addEventListener("click", closeMenu, true); }, 0);
    };

    function dateLabel(iso) { return iso.split("-").reverse().join("-"); }

    // يحفظ حالة يوم (صفوف فارغة = إخفاء اليوم). يرجع true عند النجاح
    async function writeDay(iso, rows) {
        var a = await api();
        if (!a) { msg("حدث خطأ في الاتصال بقاعدة البيانات", "error"); return false; }
        try {
            if (!rows.length && !window.MWCore.hasStatic(iso)) {
                await a.fs.deleteDoc(a.fs.doc(a.db, COL, iso));            // يوم من الموقع فقط: حذف الوثيقة
                window.MWCore.removeDay(iso);
            } else {
                var sb2 = authorsFor(iso, rows);
                await a.fs.setDoc(a.fs.doc(a.db, COL, iso), { d: iso, rows: rows, updatedBy: userName(), shiftBy: sb2, updatedAt: a.fs.serverTimestamp() });
                window.MWCore.setDay({ d: iso, by: userName(), sb: sb2, rows: rows.map(function (r) { return [r.s, r.p, r.a, r.b, r.w]; }) });
            }
            return true;
        } catch (ex) { console.error(ex); msg("تعذر الحفظ/الحذف (تحقق من الصلاحية وقواعد Firestore)", "error"); return false; }
    }

    // يحفظ نسخة المحذوف بالسلة (يرجع false عند الفشل فيُلغى الحذف)
    async function toTrash(kind, iso, shift, rows) {
        var a = await api();
        if (!a) return false;
        try {
            var now = Date.now();
            await a.fs.addDoc(a.fs.collection(a.db, TRASH), { kind: kind, d: iso, shift: shift || "", rows: rows, deletedBy: userName(), ts: now, expiresAt: now + KEEP_MS });
            return true;
        } catch (ex) { console.error(ex); msg("تعذر نقل المحذوف إلى السلة، لم يتم الحذف", "error"); return false; }
    }

    async function delDay(iso) {
        if (!isAdmin()) { msg("حذف اليوم للمدير فقط.", "error"); return; }
        if (!confirm("تأكيد الحذف\n\nسيتم حذف نفايات يوم " + dateLabel(iso) + " بالكامل ولا يمكن التراجع.\n\nهل تريد المتابعة؟")) return;
        var dayNow = window.MWCore.dayOf(iso);
        if (!dayNow) return;
        if (!(await toTrash("day", iso, "", dayNow.rows.map(toRow)))) return;
        if (await writeDay(iso, [])) {
            try { if (window.ActivityLog) window.ActivityLog.log("medwaste", "delete", "حذف نفايات طبية ليوم " + dateLabel(iso)); } catch (x) {}
            window.MWCore.goto(iso); msg("تم حذف اليوم — موجود بسلة المحذوفات لمدة أسبوع");
        }
    }

    async function delShift(iso, shift) {
        if (!guard(function () {}, "delete")) return;
        if (!canDelShift(iso)) { msg("لا يمكنك حذف شفت من يوم سابق (للمدير فقط).", "error"); return; }
        var day = window.MWCore.dayOf(iso); if (!day) return;
        var cur = "", keep = [], gone = [], removed = 0;
        day.rows.forEach(function (r) {
            if (r[0]) cur = r[0];
            if (cur === shift) { removed++; gone.push(toRow(r)); return; }
            keep.push(toRow(r));
        });
        if (!removed) return;
        if (!keep.length && !isAdmin()) { msg("هذا آخر شفت باليوم — حذف اليوم كاملاً للمدير فقط.", "error"); return; }
        if (!confirm("تأكيد الحذف\n\nسيتم حذف شفت (" + shift + ") من يوم " + dateLabel(iso) + " (" + removed + " صفوف) ولا يمكن التراجع.\n\nهل تريد المتابعة؟")) return;
        if (!(await toTrash("shift", iso, shift, gone))) return;
        if (await writeDay(iso, keep)) {
            try { if (window.ActivityLog) window.ActivityLog.log("medwaste", "delete", "حذف شفت " + shift + " من نفايات " + dateLabel(iso)); } catch (x) {}
            window.MWCore.goto(iso); msg("تم حذف الشفت — موجود بسلة المحذوفات لمدة أسبوع");
        }
    }

    // ---------- سلة المحذوفات ----------
    function sums(rows) {
        var t = { a: 0, b: 0, w: 0 };
        rows.forEach(function (r) { t.a += Number(r.a) || 0; t.b += Number(r.b) || 0; t.w += Number(r.w) || 0; });
        t.w = Math.round(t.w * 100) / 100; return t;
    }
    function leftText(exp) {
        var d = Math.ceil((exp - Date.now()) / 86400000);
        return d <= 1 ? "يُحذف نهائياً خلال يوم" : "يُحذف نهائياً بعد " + d + " أيام";
    }
    async function loadTrash(a) {
        var snap = await a.fs.getDocs(a.fs.collection(a.db, TRASH)), live = [], dead = [];
        snap.forEach(function (doc) {
            var v = doc.data(); v.id = doc.id;
            if ((v.expiresAt || 0) <= Date.now()) dead.push(v); else live.push(v);
        });
        // تنظيف ما انتهت مدته (أسبوع) — بصمت
        dead.forEach(function (v) { a.fs.deleteDoc(a.fs.doc(a.db, TRASH, v.id)).catch(function () {}); });
        live.sort(function (x, y) { return (y.ts || 0) - (x.ts || 0); });
        return live;
    }

    window.mwTrash = async function () {
        if (!can("delete") && !can("edit") && !isAdmin()) return;
        var a = await api();
        if (!a) { msg("حدث خطأ في الاتصال بقاعدة البيانات", "error"); return; }
        var m = document.createElement("div");
        m.className = "mwe-modal";
        m.innerHTML = '<div class="mwe-box"><div class="mwe-head"><h3>🗑️ سلة المحذوفات</h3><button type="button" class="mwe-x" aria-label="إغلاق">✕</button></div>' +
            '<div class="mwe-note">المحذوفات تبقى هنا أسبوعاً ثم تُحذف نهائياً تلقائياً.</div><div id="mweTrashList">جارٍ التحميل…</div></div>';
        document.body.appendChild(m);
        function close() { m.remove(); }
        m.querySelector(".mwe-x").onclick = close;
        m.addEventListener("click", function (ev) { if (ev.target === m) close(); });
        var listEl = m.querySelector("#mweTrashList"), items = [];
        function draw() {
            if (!items.length) { listEl.innerHTML = '<div class="mwe-note">السلة فارغة.</div>'; return; }
            listEl.innerHTML = items.map(function (v) {
                var t = sums(v.rows || []);
                return '<div class="mwe-trash-item"><div class="mwe-trash-top"><b>' + (v.kind === "shift" ? "شفت (" + esc(v.shift) + ") — " : "يوم كامل — ") + esc(dateLabel(v.d)) + '</b></div>' +
                    '<div class="mwe-trash-sub">أكياس ' + t.a + ' · صناديق ' + t.b + ' · وزن ' + t.w + ' كغم · ' + (v.rows || []).length + ' صفوف</div>' +
                    '<div class="mwe-trash-sub">حذفه ' + esc(v.deletedBy || "") + ' · ' + leftText(v.expiresAt) + '</div>' +
                    '<div class="mwe-trash-act"><button type="button" class="mwe-restore" data-id="' + esc(v.id) + '">↩️ استعادة</button>' +
                    (isAdmin() ? '<button type="button" class="mwe-purge" data-id="' + esc(v.id) + '">حذف نهائي</button>' : "") + '</div></div>';
            }).join("");
        }
        try { items = await loadTrash(a); draw(); } catch (ex) { console.error(ex); listEl.textContent = "تعذر تحميل السلة (تحقق من الصلاحية وقواعد Firestore)."; return; }
        listEl.addEventListener("click", async function (ev) {
            var b = ev.target.closest("button"); if (!b) return;
            var id = b.getAttribute("data-id"), v = items.filter(function (x) { return x.id === id; })[0]; if (!v) return;
            if (b.classList.contains("mwe-purge")) {
                if (!isAdmin() || !confirm("حذف نهائي\n\nلا يمكن التراجع عن هذا الحذف. المتابعة؟")) return;
                try { await a.fs.deleteDoc(a.fs.doc(a.db, TRASH, id)); items = items.filter(function (x) { return x.id !== id; }); draw(); msg("تم الحذف النهائي"); } catch (ex) { console.error(ex); msg("تعذر الحذف النهائي", "error"); }
            } else if (b.classList.contains("mwe-restore")) {
                if (!guard(function () {}, "edit")) return;
                var cur = window.MWCore.dayOf(v.d), exist = cur ? cur.rows.map(toRow) : [], back = (v.rows || []).map(function (r) { return { s: r.s || "", p: r.p || "", a: r.a === undefined ? "" : r.a, b: r.b === undefined ? "" : r.b, w: r.w === undefined ? "" : r.w }; });
                var rows;
                if (v.kind === "shift") {
                    if (back.length) back[0].s = v.shift;
                    rows = v.shift === "ص" ? back.concat(exist) : exist.concat(back);
                } else { rows = exist.length ? exist.concat(back) : back; }
                if (await writeDay(v.d, rows)) {
                    try { await a.fs.deleteDoc(a.fs.doc(a.db, TRASH, id)); } catch (x) {}
                    items = items.filter(function (x) { return x.id !== id; }); draw();
                    window.MWCore.goto(v.d); msg("تمت الاستعادة");
                }
            }
        });
    };

    window.MWEntry = { load: load, _authorsFor: authorsFor };
})();
