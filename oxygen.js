// قسم «الأوكسجين» — سجل قراءات مستوى الأوكسجين السائل (باللتر) من العداد الميكانيكي
// المجموعة في Firestore: oxygen_readings { liters, date (YYYY-MM-DD), notes?, createdBy, createdAt }
(function () {
    "use strict";
    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
    var COL = "oxygen_readings";
    var state = { showStats: false, from: "", to: "", rows: [], loaded: false, loading: false, error: false, errorText: "" };

    function esc(t) {
        return String(t === null || t === undefined ? "" : t).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }
    function fmt(n) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 }); }
    function fd(s) { return s ? String(s).split("-").reverse().join("-") : "—"; }
    function todayISO() {
        var d = new Date();
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }
    function msg(m, type) { if (typeof showMessage === "function") showMessage(m, type || "success"); }
    function guard(fn, action) { return typeof requireLoginForWrite === "function" ? requireLoginForWrite(fn, "oxygen", action || "add") : true; }
    function userName() {
        try { if (typeof currentUser !== "undefined" && currentUser) return (window.permDisplayName && window.permDisplayName()) || currentUser.displayName || currentUser.email || "مستخدم"; } catch (e) {}
        return "مستخدم";
    }
    async function fsApi() {
        var db = window.firebaseDb;
        if (!db) { msg("حدث خطأ في الاتصال بقاعدة البيانات", "error"); return null; }
        return { db: db, fs: await import(FS_URL) };
    }
    // الأحدث أولاً (حسب التاريخ ثم وقت الإدخال)
    function isRefill(r) { return r && r.type === "refill"; }
    function readingsOnly() { return state.rows.filter(function (r) { return !isRefill(r); }); }
    function sorted() {
        return readingsOnly().sort(function (a, b) {
            if (a.date !== b.date) return String(a.date) < String(b.date) ? 1 : -1;
            return (b.ts || 0) - (a.ts || 0);
        });
    }

    async function load() {
        if (state.loading) return;
        state.loading = true; state.error = false;
        try {
            var api = await fsApi(); if (!api) { state.error = true; return; }
            var snap = await api.fs.getDocs(api.fs.collection(api.db, COL));
            state.rows = [];
            snap.forEach(function (d) {
                var v = d.data() || {};
                state.rows.push({ id: d.id, liters: v.liters, date: v.date, notes: v.notes, by: v.createdBy, type: v.type, refillLiters: v.refillLiters, wasteLiters: v.wasteLiters,
                    ts: v.ts != null ? v.ts : (v.createdAt && v.createdAt.toMillis ? v.createdAt.toMillis() : 0) });
            });
            state.loaded = true;
        } catch (e) {
            console.error("oxygen load:", e);
            state.error = true; state.errorText = (e && (e.code || e.message)) || "";
        } finally { state.loading = false; }
    }

    window.openOxygen = async function () {
        showPage("oxygenPage");
        render();
        await load();
        render();
    };

    function render() {
        var host = document.getElementById("oxygenContent");
        if (!host) return;
        if (!state.loaded) {
            host.innerHTML = '<p class="ox-muted">' + (state.loading ? "جارٍ التحميل…" :
                (state.error ? "تعذر تحميل البيانات." + (/permission/i.test(state.errorText) ? " السبب: قواعد Firestore لم تُنشر بعد لمجموعة oxygen_readings (الصق firestore.rules المحدّث في Firebase Console ثم اضغط نشر)." : "") : "")) + "</p>" +
                (state.error ? '<button type="button" class="ox-btn is-secondary" onclick="openOxygen()">إعادة المحاولة</button>' : "");
            return;
        }
        var rows = sorted(), cur = rows[0];
        var html = '<div class="ox-now"><small>آخر قراءة للأوكسجين السائل</small>' +
            '<div class="ox-big">' + (cur ? fmt(cur.liters) : "—") + '<span>لتر</span></div>' +
            '<small>' + (cur ? "بتاريخ " + fd(cur.date) : "لا توجد قراءات بعد") + '</small></div>' +
            '<div style="margin-bottom:6px"><button type="button" class="ox-btn" onclick="oxygenAdd()">＋ إضافة قراءة</button> <button type="button" class="ox-btn is-fill" onclick="oxygenAddRefill()">＋ إضافة كمية (تعبئة)</button> ' +
            (rows.length > 1 ? '<button type="button" class="ox-btn is-secondary" onclick="oxygenToggleStats()">📊 ' + (state.showStats ? "إخفاء الإحصائيات" : "الإحصائيات") + '</button>' : "") +
            (!rows.length && window.OXYGEN_SEED ? ' <button type="button" class="ox-btn is-secondary" onclick="oxygenImport()">استيراد القراءات السابقة (' + window.OXYGEN_SEED.length + ')</button>' : "") + '</div>';
        if (state.showStats) html += statsHtml(rows);
        html += '<h3 class="ox-h">حساب الصرف بين تاريخين</h3>' +
            '<div class="ox-range"><label>من <input type="date" id="oxFrom" value="' + esc(state.from) + '"></label>' +
            '<label>إلى <input type="date" id="oxTo" value="' + esc(state.to) + '"></label>' +
            '<button type="button" class="ox-btn" onclick="oxygenRange()">احسب</button></div>' + rangeResult();
        var refs = state.rows.filter(isRefill).sort(function (a, b) { return a.date !== b.date ? (String(a.date) < String(b.date) ? 1 : -1) : (b.ts || 0) - (a.ts || 0); });
        if (refs.length) {
            html += '<h3 class="ox-h">سجل التعبئات (الكميات المضافة)</h3><div class="ox-wrap"><table class="ox-table ox-refills"><thead><tr><th>تاريخ الإضافة</th><th>الكمية المضافة</th><th>الهدر</th><th>ملاحظات</th><th></th></tr></thead><tbody>';
            refs.forEach(function (r) {
                var who = r.by && String(r.by).indexOf("@") < 0 ? String(r.by) : "";
                html += "<tr><td>" + esc(fd(r.date)) + (who ? '<small class="ox-by">' + esc(who) + "</small>" : "") + '</td><td><b class="ox-up">+' + fmt(r.refillLiters) + '</b> لتر</td><td>' +
                    (Number(r.wasteLiters) > 0 ? fmt(r.wasteLiters) + " لتر" : "—") + "</td><td>" + esc(r.notes || "") +
                    '</td><td><button type="button" class="ox-btn is-del" onclick="oxygenDelete(\'' + esc(r.id) + '\')">حذف</button></td></tr>';
            });
            html += "</tbody></table></div>";
        }
        html += '<h3 class="ox-h">سجل القراءات</h3>';
        if (!rows.length) {
            html += '<p class="ox-muted">لا توجد قراءات مسجّلة.</p>';
        } else {
            html += '<div class="ox-wrap"><table class="ox-table"><thead><tr><th>التاريخ</th><th>اللتر</th><th>الفرق عن السابقة</th><th>ملاحظات</th><th></th></tr></thead><tbody>';
            rows.forEach(function (r, i) {
                var prev = rows[i + 1], diff = "—";
                if (prev) {
                    var d = r.liters - prev.liters;
                    diff = '<span class="' + (d >= 0 ? "ox-up" : "ox-down") + '">' + (d > 0 ? "+" : "") + fmt(d) + '</span>';
                }
                var who = r.by && String(r.by).indexOf("@") < 0 ? String(r.by) : "";   // اسم المسجِّل (لا يُعرض البريد الإلكتروني)
                html += "<tr><td>" + esc(fd(r.date)) + (who ? '<small class="ox-by">' + esc(who) + "</small>" : "") + "</td><td><b>" + fmt(r.liters) + "</b></td><td>" + diff + 
                    "</td><td>" + esc(r.notes || "") + '</td><td><button type="button" class="ox-btn is-del" onclick="oxygenDelete(\'' + esc(r.id) + '\')">حذف</button></td></tr>';
            });
            html += "</tbody></table></div>";
        }
        host.innerHTML = html;
    }

    function statsHtml(rows) {
        if (!rows.length || !window.OxygenCalc) return "";
        var st = window.OxygenCalc.stats(readingsOnly());
        if (!st.total || !st.periods.length) return '<p class="ox-muted">لا توجد قراءات كافية للإحصائيات.</p>';
        var rtAll = window.OxygenCalc.refillTotals(state.rows, "", "");
        var t = st.total, tile = function (k, v) { return '<div class="ox-tile"><small>' + k + '</small><b>' + v + '</b></div>'; };
        var per = function (p) { return fd(p.from).slice(0, 5) + " ← " + fd(p.to).slice(0, 5); };
        var h = '<h3 class="ox-h">الإحصائيات</h3><div class="ox-tiles">' +
            tile("إجمالي الصرف", fmt(t.consumption) + " لتر") +
            tile("المدة", fmt(t.days) + " يوم (" + fd(t.from) + " ← " + fd(t.to) + ")") +
            tile("المعدل اليومي (كل الفترة)", fmt(t.perDay || 0) + " لتر") +
            (st.recentPerDay ? tile("المعدل اليومي (آخر 3 فترات)", fmt(st.recentPerDay) + " لتر") : "") +
            tile("عدد التعبئات", fmt(t.refills) + " مرة") +
            (st.avgRefill ? tile("متوسط التعبئة", fmt(st.avgRefill) + " لتر") : "") +
            (st.refillGapDays ? tile("كل كم يوم تعبئة", "≈ " + st.refillGapDays + " يوم") : "") +
            (st.daysLeft ? tile("يكفي المستوى الحالي", "≈ " + fmt(st.daysLeft) + " يوم") : "") +
            (rtAll.count ? tile("إجمالي الكميات المضافة (مدخلة)", fmt(rtAll.litres) + " لتر (" + rtAll.count + ")") : "") +
            (rtAll.waste ? tile("إجمالي الهدر (مدخل)", fmt(rtAll.waste) + " لتر") : "") +
            (st.maxPeriod ? tile("أعلى فترة صرفاً", per(st.maxPeriod) + " (" + fmt(st.maxPeriod.consumption) + ")") : "") +
            (st.minPeriod ? tile("أقل فترة صرفاً", per(st.minPeriod) + " (" + fmt(st.minPeriod.consumption) + ")") : "") +
            '</div>';
        var max = Math.max.apply(null, st.periods.map(function (p) { return p.consumption; })) || 1;
        h += '<div class="ox-wrap"><table class="ox-table"><thead><tr><th>الفترة (من ← إلى)</th><th>الأيام</th><th>الصرف (لتر)</th><th></th><th>لتر/يوم</th><th>التعبئة</th><th>منه تنفيس</th><th>منه هدر</th></tr></thead><tbody>';
        st.periods.forEach(function (p) {
            h += "<tr><td>" + esc(fd(p.from)) + " ← " + esc(fd(p.to)) + "</td><td>" + p.days + "</td><td><b>" + fmt(p.consumption) + '</b></td><td style="min-width:110px"><div class="ox-bar"><i style="width:' +
                Math.round(p.consumption / max * 100) + '%"></i></div></td><td>' + (p.perDay !== null ? fmt(p.perDay) : "—") + "</td><td>" +
                (p.refills ? fmt(p.refillLitres) + " (" + p.refills + ")" : "—") + "</td><td>" + (p.venting ? fmt(p.venting) : "—") + "</td><td>" + (p.waste ? fmt(p.waste) : "—") + "</td></tr>";
        });
        return h + '</tbody></table></div><p class="ox-muted" style="font-size:12px">طريقة الحساب مثل ملف الغازات: كل فترة بين قراءتين مكتوب عليهما «لهنا حسبت» (حوالي 10 من كل شهر)، والترتيب حسب تسلسل القراءات في الملف. الصرف = مجموع النزول بين القراءات ويشمل التنفيس والهدر، ولا تُحسب قفزة التعبئة.</p>';
    }

    function rangeResult() {
        if (!state.from && !state.to) return "";
        if (state.from && state.to && state.from > state.to) return '<p class="ox-muted">تاريخ البداية بعد تاريخ النهاية.</p>';
        var r = window.OxygenCalc.summarize(readingsOnly(), state.from, state.to);
        var rt = window.OxygenCalc.refillTotals(state.rows, state.from, state.to);
        var line = function (k, v) { return '<div class="ox-line"><span>' + k + '</span><b>' + v + '</b></div>'; };
        var rtLines = rt.count ? line("الكميات المضافة (تعبئات مدخلة)", fmt(rt.litres) + " لتر (" + rt.count + " مرة)") + (rt.waste ? line("الهدر أثناء التعبئة (مدخل)", fmt(rt.waste) + " لتر") : "") : "";
        if (!(r.days > 0 || r.consumption > 0)) return rt.count ? '<div class="ox-res">' + rtLines + '<small class="ox-muted">لا توجد قراءات كافية لحساب الصرف ضمن هذه الفترة.</small></div>' : '<p class="ox-muted">لا توجد قراءات كافية لحساب الصرف ضمن هذه الفترة.</p>';
        return '<div class="ox-res">' +
            line("الصرف", fmt(r.consumption) + " لتر") +
            (r.perDay !== null ? line("المعدل اليومي", fmt(r.perDay) + " لتر/يوم") : "") +
            line("المدة المحسوبة", r.days + " يوم") +
            (r.refills ? line("التعبئة", fmt(r.refillLitres) + " لتر (" + r.refills + " مرة)") : "") +
            (r.venting ? line("منه تنفيس الضغط", fmt(r.venting) + " لتر") : "") +
            (r.waste ? line("منه هدر أثناء التعبئة", fmt(r.waste) + " لتر") : "") + rtLines +
            '<small class="ox-muted">الفترة: ' + fd(r.effFrom) + " إلى " + fd(r.effTo) +
            (r.estimated ? " — الفترة بين قراءتين تتجاوز التاريخين المختارين فوُزّع صرفها بالنسبة على الأيام (تقديري)." : "") + "</small></div>";
    }
    window.oxygenToggleStats = function () { state.showStats = !state.showStats; render(); };

    window.oxygenRange = function () {
        var f = document.getElementById("oxFrom"), t = document.getElementById("oxTo");
        state.from = f ? f.value : ""; state.to = t ? t.value : "";
        render();
    };

    window.oxygenAdd = function () {
        if (!guard(function () { window.oxygenAdd(); }, "add")) return;
        var m = document.createElement("div");
        m.className = "ox-modal";
        m.innerHTML = '<div class="ox-box"><h3>إضافة قراءة أوكسجين</h3>' +
            '<label>التاريخ</label><input type="date" id="oxDate" value="' + todayISO() + '">' +
            '<label>المستوى (لتر)</label><input type="number" inputmode="numeric" min="0" max="100000" id="oxLit" placeholder="مثال: 4300">' +
            '<label>ملاحظات (اختياري)</label><input type="text" id="oxNotes">' +
            '<div class="ox-err" id="oxErr"></div>' +
            '<div class="ox-row"><button class="ox-save" id="oxSave">حفظ</button><button class="ox-cancel" id="oxCancel">إلغاء</button></div></div>';
        document.body.appendChild(m);
        m.querySelector("#oxLit").focus();
        function close() { m.remove(); }
        m.querySelector("#oxCancel").onclick = close;
        m.addEventListener("click", function (e) { if (e.target === m) close(); });
        m.querySelector("#oxSave").onclick = async function () {
            var err = m.querySelector("#oxErr");
            var date = m.querySelector("#oxDate").value;
            var raw = m.querySelector("#oxLit").value;
            var v = Math.round(Number(raw));
            if (!date) { err.textContent = "اختر التاريخ."; return; }
            if (raw === "" || !isFinite(v) || v < 0 || v > 100000) { err.textContent = "اكتب رقماً صحيحاً باللتر."; return; }
            var e = { liters: v, date: date, createdBy: userName(), ts: Date.now() };
            var notes = m.querySelector("#oxNotes").value.trim();
            if (notes) e.notes = notes;
            var api = await fsApi(); if (!api) return;
            try {
                e.createdAt = api.fs.serverTimestamp();
                var ref = await api.fs.addDoc(api.fs.collection(api.db, COL), e);
                state.rows.push({ id: ref.id, liters: v, date: date, notes: e.notes, by: e.createdBy, ts: Date.now() });
                try { if (window.ActivityLog) window.ActivityLog.log("oxygen", "add", "قراءة أوكسجين " + fmt(v) + " لتر بتاريخ " + fd(date)); } catch (x) {}
                close(); render(); msg("تم الحفظ");
            } catch (ex) { console.error(ex); err.textContent = "تعذر الحفظ (تحقق من تسجيل الدخول وقواعد Firestore)."; }
        };
    };

    window.oxygenAddRefill = function () {
        if (!guard(function () { window.oxygenAddRefill(); }, "add")) return;
        var m = document.createElement("div");
        m.className = "ox-modal";
        m.innerHTML = '<div class="ox-box"><h3>إضافة كمية أوكسجين (تعبئة)</h3>' +
            '<label>تاريخ الإضافة</label><input type="date" id="oxRDate" value="' + todayISO() + '">' +
            '<label>الكمية المضافة (لتر)</label><input type="number" inputmode="numeric" min="1" max="100000" id="oxRLit" placeholder="مثال: 5000">' +
            '<label>الهدر أثناء التعبئة (لتر، اختياري)</label><input type="number" inputmode="numeric" min="0" max="100000" id="oxRWaste" placeholder="0">' +
            '<label>ملاحظات (اختياري)</label><input type="text" id="oxRNotes">' +
            '<div class="ox-err" id="oxRErr"></div>' +
            '<div class="ox-row"><button class="ox-save" id="oxRSave">حفظ</button><button class="ox-cancel" id="oxRCancel">إلغاء</button></div></div>';
        document.body.appendChild(m);
        m.querySelector("#oxRLit").focus();
        function close() { m.remove(); }
        m.querySelector("#oxRCancel").onclick = close;
        m.addEventListener("click", function (e) { if (e.target === m) close(); });
        m.querySelector("#oxRSave").onclick = async function () {
            var err = m.querySelector("#oxRErr"), btn = m.querySelector("#oxRSave");
            var date = m.querySelector("#oxRDate").value;
            var a = Math.round(Number(m.querySelector("#oxRLit").value));
            var wRaw = m.querySelector("#oxRWaste").value, w = wRaw === "" ? 0 : Math.round(Number(wRaw));
            if (!date) { err.textContent = "اختر تاريخ الإضافة."; return; }
            if (!isFinite(a) || a <= 0 || a > 100000) { err.textContent = "اكتب الكمية المضافة باللتر (رقم أكبر من صفر)."; return; }
            if (!isFinite(w) || w < 0 || w > 100000) { err.textContent = "الهدر رقم صحيح أو اتركه فارغاً."; return; }
            var e = { type: "refill", refillLiters: a, wasteLiters: w, date: date, createdBy: userName(), ts: Date.now() };
            var notes = m.querySelector("#oxRNotes").value.trim();
            if (notes) e.notes = notes;
            var api = await fsApi(); if (!api) return;
            btn.disabled = true;
            try {
                e.createdAt = api.fs.serverTimestamp();
                var ref = await api.fs.addDoc(api.fs.collection(api.db, COL), e);
                state.rows.push({ id: ref.id, type: "refill", refillLiters: a, wasteLiters: w, date: date, notes: e.notes, by: e.createdBy, ts: e.ts });
                try { if (window.ActivityLog) window.ActivityLog.log("oxygen", "add", "تعبئة أوكسجين +" + fmt(a) + " لتر" + (w ? " (هدر " + fmt(w) + ")" : "") + " بتاريخ " + fd(date)); } catch (x) {}
                close(); render(); msg("تم الحفظ");
            } catch (ex) { console.error(ex); btn.disabled = false; err.textContent = "تعذر الحفظ (تحقق من تسجيل الدخول وقواعد Firestore)."; }
        };
    };

    // استيراد مرة واحدة للقراءات السابقة (فقط والسجل فارغ)
    window.oxygenImport = async function () {
        if (!guard(function () { window.oxygenImport(); }, "add")) return;
        var seed = window.OXYGEN_SEED || [];
        if (state.rows.length || !seed.length) return;
        if (!confirm("استيراد " + seed.length + " قراءة سابقة من ملف الغازات؟")) return;
        var api = await fsApi(); if (!api) return;
        try {
            var batch = api.fs.writeBatch(api.db), by = userName() + " (استيراد)";
            seed.forEach(function (r) {
                var doc = { liters: r.liters, date: r.date, createdBy: by, ts: r.n, createdAt: api.fs.serverTimestamp() };
                if (r.notes) doc.notes = r.notes;
                batch.set(api.fs.doc(api.fs.collection(api.db, COL)), doc);
            });
            await batch.commit();
            try { if (window.ActivityLog) window.ActivityLog.log("oxygen", "add", "استيراد " + seed.length + " قراءة أوكسجين سابقة"); } catch (x) {}
            state.loaded = false; render(); await load(); render(); msg("تم استيراد القراءات");
        } catch (err) { console.error(err); msg("تعذر الاستيراد (تحقق من تسجيل الدخول وقواعد Firestore)", "error"); }
    };

    window.oxygenDelete = async function (id) {
        if (!guard(function () { window.oxygenDelete(id); }, "delete")) return;
        if (!confirm("حذف هذا السجل نهائياً؟")) return;
        var api = await fsApi(); if (!api) return;
        var old = state.rows.filter(function (r) { return r.id === id; })[0];
        try {
            await api.fs.deleteDoc(api.fs.doc(api.db, COL, id));
            try { if (window.ActivityLog && old) window.ActivityLog.log("oxygen", "delete", isRefill(old) ? "حذف تعبئة أوكسجين " + fmt(old.refillLiters) + " لتر بتاريخ " + fd(old.date) : "حذف قراءة أوكسجين " + fmt(old.liters) + " لتر بتاريخ " + fd(old.date)); } catch (x) {}
            state.rows = state.rows.filter(function (r) { return r.id !== id; });
            render(); msg("تم الحذف");
        } catch (err) { console.error(err); msg("تعذر الحذف", "error"); }
    };
})();
