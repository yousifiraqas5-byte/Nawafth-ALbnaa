// قسم «الأوكسجين» — سجل قراءات مستوى الأوكسجين السائل (باللتر) من العداد الميكانيكي
// المجموعة في Firestore: oxygen_readings { liters, date (YYYY-MM-DD), notes?, createdBy, createdAt }
(function () {
    "use strict";
    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
    var COL = "oxygen_readings";
    var state = { logFilter: "all", q: "", showStats: false, showUse: false, showFills: false, from: "", to: "", rows: [], loaded: false, loading: false, error: false, errorText: "" };

    function esc(t) {
        return String(t === null || t === undefined ? "" : t).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }
    function fmt(n) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
    function fd(s) { return s ? String(s).split("-").reverse().join("/") : "—"; }   // DD/MM/YYYY
    function todayISO() {
        var d = new Date();
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }
    function msg(m, type) { if (typeof showMessage === "function") showMessage(m, type || "success"); }
    function guard(fn, action) { return typeof requireLoginForWrite === "function" ? requireLoginForWrite(fn, "oxygen", action || "add") : true; }
    // حساب ممنوح «عرض» فقط بالأوكسجين: يشوف الكيج وسجل الحركات وبس
    function viewOnly() {
        if (window.PermState && !window.PermState.loaded) return false;   // الصلاحيات بعدها ما وصلت
        try { return typeof window.permCan === "function" && typeof currentUser !== "undefined" && !!currentUser && !["add", "edit", "delete"].some(function (a) { return window.permCan("oxygen", a); }); } catch (e) { return false; }
    }
    // اسم من أضاف الحركة (الحسابات القديمة المسجلة بالبريد تظهر باسمها، لا بالبريد)
    function byName(v) { v = String(v || "").trim(); return v.indexOf("@") < 0 ? v : window.permPersonName ? window.permPersonName(v) : ""; }
    function gaugeOnly() { return !!(window.permOxGaugeOnly && window.permOxGaugeOnly()); }
    function viewMode() { return gaugeOnly() ? "gauge" : viewOnly() ? "view" : entryOnly() ? "entry" : "full"; }
    // «إضافة» بلا تعديل ولا حذف: مسجّل قراءات — الكيج بأسهمه وأزرار الإضافة والسجل، بلا بطاقات وإحصائيات وتقرير
    function entryOnly() {
        if (typeof window.permCan !== "function" || (window.PermState && !window.PermState.loaded) || typeof currentUser === "undefined" || !currentUser) return false;
        return window.permCan("oxygen", "add") && !window.permCan("oxygen", "edit") && !window.permCan("oxygen", "delete");
    }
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
                state.rows.push({ id: d.id, liters: v.liters, bar: v.bar, date: v.date, notes: v.notes, by: v.createdBy, type: v.type, refillLiters: v.refillLiters, wasteLiters: v.wasteLiters, method: v.method, netLiters: v.netLiters, readBeforeVent: v.readBeforeVent, readAfterVent: v.readAfterVent, readAfterFill: v.readAfterFill, ventLiters: v.ventLiters,
                    ts: v.ts != null ? v.ts : (v.createdAt && v.createdAt.toMillis ? v.createdAt.toMillis() : 0) });
            });
            state.loaded = true;
        } catch (e) {
            console.error("oxygen load:", e);
            state.error = true; state.errorText = (e && (e.code || e.message)) || "";
        } finally { state.loading = false; }
    }

    // تُستدعى بعد وصول الصلاحيات: نعيد الرسم فقط إذا تغيّر وضع العرض
    window.oxygenPermsChanged = function () { if (state.loaded && state.ro !== undefined && state.ro !== viewMode()) render(); };
    window.OxygenState = { get: function () { return state; }, render: render }; // للاختبار والقراءة فقط

    window.openOxygen = async function () {
        showPage("oxygenPage");
        var G = window.OxygenGauge, first = !state.loaded;
        if (!first && G) G.sweep();
        render();
        if (!first) countUp();
        await Promise.all([load(), first && G ? G.preload() : null]);
        if (first && G) G.sweep();
        render();
        countUp();
    };
    // الرقم يصعد من الصفر مع عقرب الكيج عند فتح الصفحة، وينتهي على القراءة المسجلة بالضبط
    var countRaf = 0;
    function countUp() {
        var G = window.OxygenGauge; cancelAnimationFrame(countRaf);
        if (!G || !state.loaded || (window.matchMedia && matchMedia("(prefers-reduced-motion:reduce)").matches)) return;
        (function tick() {
            var lit = document.getElementById("oxNowLit"), cur = sorted()[0];
            if (!lit || !cur || draft !== null) return;
            var p = G.sweepProgress();
            lit.textContent = fmt(p >= 1 ? cur.liters : Math.round(cur.liters * p / 10) * 10);
            if (p < 1) countRaf = requestAnimationFrame(tick);
        })();
    }

    // بطاقات الإحصاء: تتبع الفترة المحددة (من/إلى) وتخرج من نفس دالة التقرير فتتطابق معه
    function cardsHtml() {
        var C = window.OxygenCalc, ov = C.overview(state.rows, state.from, state.to), rt = ov.refill;
        var per = ((state.from || state.to) ? C.periodLabel(state.from, state.to) : "كل الفترة") + " · المسجلة بزر التعبئة";
        var card = function (k, v, sub, cls) { return '<div class="ox-card' + (cls ? " " + cls : "") + '"><small>' + k + '</small><b>' + v + '</b><em>' + (sub || "") + '</em></div>'; };
        var lr = ov.lastRefill, who = lr && lr.by && String(lr.by).indexOf("@") < 0 ? " · " + esc(lr.by) : "";
        return '<div class="ox-cards">' +
            card("آخر عملية تعبئة", lr ? "+" + fmt(lr.refillLiters) + " لتر" : "—", lr ? esc(C.stamp(lr)) + who : "لا توجد تعبئات", "is-fill") +
            card("الكمية المعبأة فعلياً", fmt(rt.net) + " لتر", rt.count + " عملية · " + esc(per), "is-net") +
            card("هدر صاحب الخزان (المدّعى)", fmt(rt.waste) + " لتر", (rt.wastePct !== null ? rt.wastePct + "% من المحاسب عليه · " : "") + esc(per), "is-waste") +
            card("الكمية المحاسب عليها", fmt(rt.litres) + " لتر", esc(per), "is-fill") + '</div>';
    }
    // جدول التعبئة لكل شهر (يتحدث تلقائياً من القراءات ومن التعبئات المسجلة)
    // جدول الاستهلاك الشهري (من 10 إلى 10)
    function monthlyUseHtml() {
        var C = window.OxygenCalc, mu = C.monthlyUse(state.rows);
        if (!mu.months.length) return "";
        var h = '<details class="ox-monthly" open><summary>📆 الاستهلاك الشهري (من 10 إلى 10)</summary><div class="ox-wrap"><table class="ox-table ox-mtable ox-utable"><thead><tr><th>الشهر</th><th>الفترة (من ← إلى)</th><th>الأيام</th><th>الكمية المستهلكة</th><th>لتر / يوم</th></tr></thead><tbody>';
        mu.months.forEach(function (m) {
            h += "<tr" + (m.live ? ' class="is-live"' : "") + "><td>" + esc(m.label) + (m.approx ? " *" : "") + (m.live ? ' <small class="ox-by">جارٍ — يتحدث لحد يوم 10 (' + esc(fd(m.target)) + ")</small>" : "") + "</td><td>" + esc(fd(m.from)) + " ← " + (m.to ? esc(fd(m.to)) : "—") + "</td><td>" + m.days + "</td><td>" + (m.consumption !== null ? "<b>" + fmt(m.consumption) + "</b> لتر" : '<span class="ox-muted">ما كو قراءة بعد</span>') + "</td><td>" + (m.perDay !== null ? fmt(m.perDay) : "—") + "</td></tr>";
        });
        h += '<tr class="ox-mtot"><td>الإجمالي</td><td></td><td>' + mu.total.days + "</td><td>" + fmt(mu.total.consumption) + " لتر</td><td>" + (mu.total.perDay !== null ? fmt(mu.total.perDay) : "—") + "</td></tr></tbody></table></div>";
        return h + '<p class="ox-muted" style="font-size:12px">' + (mu.hasLive ? "الشهر الجاري يُحسب حتى آخر قراءة ويتحدث مع كل قراءة جديدة إلى أن تصل قراءة قريبة من يوم 10.<br>" : "") + (mu.hasApprox ? "* تقريبي: قبل أول «لهنا حسبت» بالملف، فاعتمدت أقرب قراءة ليوم 10 (من 7 إلى 13).<br>" : "") + 'كل شهر من يوم 10 إلى يوم 10 الذي بعده (بين قراءتي «لهنا حسبت»)، ويُسمّى باسم الشهر الذي يبدأ فيه. الكمية المستهلكة = مجموع النزول بين القراءات (يشمل التنفيس والهدر)، وتُستثنى قفزات التعبئة.</p></details>';
    }
    function monthlyHtml() {
        var C = window.OxygenCalc, d = new Date(), upto = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
        var mf = C.monthlyFills(state.rows, { upto: upto });
        if (!mf.months.length) return "";
        var h = '<details class="ox-monthly" open><summary>📅 التعبئة لكل شهر</summary><div class="ox-wrap"><table class="ox-table ox-mtable"><thead><tr><th>الشهر</th><th>عدد التعبئات</th><th>الكمية المعبأة فعلياً</th><th>هدر صاحب الخزان (المدّعى)</th><th>الكمية المحاسب عليها</th><th>التفاصيل</th></tr></thead><tbody>';
        mf.months.forEach(function (m) {
            h += '<tr' + (m.count ? "" : ' class="is-empty"') + "><td>" + esc(m.label) + "</td><td>" + m.count + "</td><td>" + (m.count ? fmt(m.net) + " لتر" : "—") + "</td><td>" +
                (m.waste ? fmt(m.waste) + " لتر" : "—") + "</td><td>" + (m.count ? "<b>" + fmt(m.litres) + "</b> لتر" : "—") + "</td><td>" + (m.count ? esc(C.monthDetail(m)) : "لا توجد تعبئة") + "</td></tr>";
        });
        h += '<tr class="ox-mtot"><td>الإجمالي (قراءات + مسجلة)</td><td>' + mf.total.count + "</td><td>" + fmt(mf.total.net) + " لتر</td><td>" + fmt(mf.total.waste) + " لتر</td><td>" + fmt(mf.total.litres) + " لتر</td><td></td></tr></tbody></table></div>";
        var notes = [];
        if (mf.hasInitial) notes.push("* تعبئة أولية: أول قراءة بالسجل، بافتراض أن الخزان كان فارغاً قبلها.");
        if (mf.smallSkipped) notes.push("استُبعد " + mf.smallSkipped + " صعود صغير (أقل من 1,000 لتر) لأنه غالباً تصحيح قراءة مو تعبئة.");
        notes.push("الكمية المحاسب عليها = الكمية المعبأة فعلياً + هدر صاحب الخزان (المدّعى). تنفيس الضغط لا يدخل بالحساب.");
        notes.push("هذا الجدول شامل: يجمع التعبئات المستنتجة من صعود القراءات والمسجلة بزر «إضافة كمية (تعبئة)» (بلا تكرار). أما البطاقات والتقرير فتخص التعبئات المسجلة بالزر فقط.");
        return h + '<p class="ox-muted" style="font-size:12px">' + notes.map(esc).join("<br>") + "</p></details>";
    }
    var _focusSearch = false;
    function restoreSearchFocus() {
        if (!_focusSearch) return; _focusSearch = false;
        var el = document.getElementById("oxSearch"); if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} }
    }
    window.oxygenSetFilter = function (v) { state.logFilter = v; render(); };
    window.oxygenSetSearch = function (v) { state.q = v; _focusSearch = true; render(); };

    // أسهم الكيج: تحرك العقرب 50 لتر بكل ضغطة (والضغط المستمر يكمل). لا يُحفظ شيء إلا بزر الحفظ
    function stepBtn(dir) {
        var t = dir > 0 ? "زيادة 50 لتر" : "تنزيل 50 لتر";
        return '<button type="button" class="ox-arrow" data-dir="' + dir + '" title="' + t + '" aria-label="' + t + '">' + (dir > 0 ? "▶" : "◀") + "</button>";
    }
    var draft = null, holdT = 0;
    function showDraft(v) {
        var cur = sorted()[0], lit = document.getElementById("oxNowLit"), box = document.getElementById("oxDraft");
        if (!cur || !lit || !box) return;
        draft = v === cur.liters ? null : v;
        lit.textContent = fmt(v); lit.classList.toggle("is-draft", draft !== null); box.hidden = draft === null;
        if (window.OxygenGauge) window.OxygenGauge.move(document.querySelector("#oxygenContent .oxg"), v);
    }
    function stepBy(dir) { var cur = sorted()[0]; if (cur) showDraft(window.OxygenGauge.step(draft === null ? cur.liters : draft, dir)); }
    function stopHold() { clearTimeout(holdT); holdT = 0; }
    document.addEventListener("pointerdown", function (e) {
        var b = e.target.closest && e.target.closest(".ox-arrow"); if (!b || e.button) return;
        stopHold(); delete b.dataset.held; var dir = Number(b.dataset.dir);
        (function rep(wait) { holdT = setTimeout(function () { if (!b.isConnected) return stopHold(); b.dataset.held = "1"; stepBy(dir); rep(90); }, wait); })(450);
    });
    ["pointerup", "pointercancel", "blur"].forEach(function (n) { window.addEventListener(n, stopHold); });
    document.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest(".ox-arrow"); if (!b) return;
        if (b.dataset.held) { delete b.dataset.held; return; }   // انتهى ضغط مستمر
        stepBy(Number(b.dataset.dir));
    });
    window.oxygenToggleBar = function () { state.showBar = !state.showBar; render(); };
    window.oxygenDraftSave = function () { if (draft !== null) window.oxygenAdd(draft); };
    window.oxygenDraftReset = function () { var cur = sorted()[0]; if (cur) showDraft(cur.liters); };

    // آخر قراءة مسجل معها الضغط
    function barBox(rows) {
        if (!window.OxygenGauge || !window.OxygenGauge.barHtml) return "";
        var r = rows.filter(function (x) { return typeof x.bar === "number"; })[0];
        return "<div>" + window.OxygenGauge.barHtml(r ? r.bar : null) + (r ? '<div class="ox-big">' + r.bar + '<span>بار</span></div><small>الضغط بتاريخ ' + fd(r.date) + (window.OxygenCalc.timeOf(r.ts) ? " " + window.OxygenCalc.timeOf(r.ts) : "") + "</small>" : "<small>لم يُسجَّل الضغط بعد، اكتبه مع القراءة القادمة</small>") + "</div>";
    }

    function render() {
        var host = document.getElementById("oxygenContent");
        if (!host) return;
        if (!state.loaded) {
            host.innerHTML = '<p class="ox-muted">' + (state.loading ? "جارٍ التحميل…" :
                (state.error ? "تعذر تحميل البيانات." + (/permission/i.test(state.errorText) ? " السبب: قواعد Firestore لم تُنشر بعد لمجموعة oxygen_readings (الصق firestore.rules المحدّث في Firebase Console ثم اضغط نشر)." : "") : "")) + "</p>" +
                (state.error ? '<button type="button" class="ox-btn is-secondary" onclick="openOxygen()">إعادة المحاولة</button>' : "");
            return;
        }
        var rows = sorted(), cur = rows[0], mode = state.ro = viewMode(), ro = mode !== "full", add = mode === "full" || mode === "entry"; draft = null;
        var html = '<div class="ox-now"><small>آخر قراءة للأوكسجين السائل</small>' +
            '<div class="oxg-pair"><div>' + (cur && window.OxygenGauge ? window.OxygenGauge.html(cur.liters) : "") +
            '<div class="ox-step">' + (cur && add ? stepBtn(-1) : "") + '<div class="ox-big"><b id="oxNowLit">' + (cur ? fmt(cur.liters) : "—") + '</b><span>لتر</span></div>' + (cur && add ? stepBtn(1) : "") + '</div>' +
            '<div class="ox-draft" id="oxDraft" hidden><button type="button" class="ox-btn" onclick="oxygenDraftSave()">حفظ كقراءة جديدة</button> <button type="button" class="ox-btn is-secondary" onclick="oxygenDraftReset()">رجوع للمسجلة</button></div>' +
            '<small>' + (cur ? "بتاريخ " + fd(cur.date) + (window.OxygenCalc.timeOf(cur.ts) ? " " + window.OxygenCalc.timeOf(cur.ts) : "") : "لا توجد قراءات بعد") + '</small></div>' + (cur && !ro && state.showBar ? barBox(rows) : "") + '</div></div>';
        if (mode === "gauge") { host.innerHTML = html; return; }   // الكيج والكمية فقط
        if (mode === "entry") html += '<div style="margin-bottom:6px"><button type="button" class="ox-btn" onclick="oxygenAdd()">＋ إضافة قراءة</button></div>';
        if (!ro) html += cardsHtml() +
            '<div style="margin-bottom:6px"><button type="button" class="ox-btn" onclick="oxygenAdd()">＋ إضافة قراءة</button> <button type="button" class="ox-btn is-fill" onclick="oxygenAddRefill()">＋ إضافة كمية (تعبئة)</button> <button type="button" class="ox-btn is-secondary" onclick="oxygenReport()">📄 تصدير تقرير PDF</button> ' +
            (rows.length > 1 ? '<button type="button" class="ox-btn is-secondary" onclick="oxygenToggleStats()">📊 ' + (state.showStats ? "إخفاء الإحصائيات" : "الإحصائيات") + '</button>' : "") +
            (rows.length > 1 ? ' <button type="button" class="ox-btn is-secondary" onclick="oxygenToggleFills()">📅 ' + (state.showFills ? "إخفاء التعبئة لكل شهر" : "التعبئة لكل شهر") + '</button>' : "") +
            (rows.length > 1 ? ' <button type="button" class="ox-btn is-secondary" onclick="oxygenToggleUse()">📆 ' + (state.showUse ? "إخفاء الاستهلاك الشهري" : "الاستهلاك الشهري") + '</button>' : "") +
            (cur ? ' <button type="button" class="ox-btn is-secondary" onclick="oxygenToggleBar()">⏱ ' + (state.showBar ? "إخفاء كيج الضغط" : "كيج الضغط") + '</button>' : "") +
            (!rows.length && window.OXYGEN_SEED ? ' <button type="button" class="ox-btn is-secondary" onclick="oxygenImport()">استيراد القراءات السابقة (' + window.OXYGEN_SEED.length + ')</button>' : "") + '</div>';
        if (!ro && state.showStats) html += statsHtml(rows);
        if (!ro && state.showFills) html += monthlyHtml();
        if (!ro && state.showUse) html += monthlyUseHtml();
        if (!ro) html += autoRangeHtml() + '<details class="ox-monthly"' + ((state.from || state.to) ? " open" : "") + '><summary style="font-size:13px;font-weight:600">حساب فترة يدوية بين تاريخين (اختياري)</summary>' +
            '<div class="ox-range"><label>من <input type="date" id="oxFrom" value="' + esc(state.from) + '"></label>' +
            '<label>إلى <input type="date" id="oxTo" value="' + esc(state.to) + '"></label>' +
            '<button type="button" class="ox-btn" onclick="oxygenRange()">احسب</button></div>' + rangeResult(state.from, state.to) + '</details>';
        var q = String(state.q || "").trim().toLowerCase();
        var refs = state.rows.filter(isRefill).sort(function (a, b) { return a.date !== b.date ? (String(a.date) < String(b.date) ? 1 : -1) : (b.ts || 0) - (a.ts || 0); });
        // مسجّل القراءات يرى سجل الشهر الحالي فقط
        var month = mode === "entry" ? todayISO().slice(0, 7) : "", inMonth = function (r) { return !month || String(r.date).slice(0, 7) === month; };
        refs = refs.filter(inMonth);
        var refsAll = refs.length;
        var qd = q.replace(/-/g, "/");
        if (q) refs = refs.filter(function (r) { return String(r.date).indexOf(q) >= 0 || fd(r.date).indexOf(qd) >= 0 || String(r.by || "").toLowerCase().indexOf(q) >= 0; });
        var fl = state.logFilter;
        html += '<h3 class="ox-h">' + (ro ? "سجل الحركات" + (month ? " (هذا الشهر)" : "") : "السجل") + '</h3><div class="ox-filter"><select id="oxFilter" onchange="oxygenSetFilter(this.value)">' +
            ['all|جميع العمليات', 'readings|القراءات فقط', 'refills|عمليات التعبئة فقط'].map(function (o) { var p = o.split("|"); return '<option value="' + p[0] + '"' + (fl === p[0] ? " selected" : "") + ">" + p[1] + "</option>"; }).join("") +
            '</select><input type="search" id="oxSearch" placeholder="بحث في التعبئات: تاريخ أو اسم المُدخِل" value="' + esc(state.q) + '" oninput="oxygenSetSearch(this.value)"></div>';
        if (fl !== "readings") {
            if (!refs.length) {
                html += '<p class="ox-muted">' + (refsAll ? "لا توجد عمليات تعبئة مطابقة للبحث." : "لا توجد عمليات تعبئة مسجّلة.") + '</p>';
            } else {
                html += '<div class="ox-wrap"><table class="ox-table ox-refills"><thead><tr><th>التاريخ والوقت</th><th>العملية</th><th>الهدر</th><th>ملاحظات</th><th></th></tr></thead><tbody>';
                refs.forEach(function (r) {
                    var who = byName(r.by);
                    var tm = window.OxygenCalc.timeOf(r.ts), w = Number(r.wasteLiters) > 0 ? Number(r.wasteLiters) : 0, det = window.OxygenCalc.refillDetail(r);
                    html += "<tr><td>" + esc(fd(r.date)) + (tm ? " <small>" + tm + "</small>" : "") + (who ? '<small class="ox-by is-name">' + esc(who) + "</small>" : "") + '</td><td><b class="ox-up">تعبئة +' + fmt(r.refillLiters) + '</b> لتر<small class="ox-by">الصافي: ' + fmt(Number(r.refillLiters) - w) + ' لتر · ' + esc(det.label) + '</small>' +
                        (det.readings ? '<small class="ox-by">قبل التنفيس ' + fmt(det.readings.before) + ' · بعد التنفيس ' + fmt(det.readings.after) + ' · بعد الملء ' + fmt(det.readings.full) + (Number(r.ventLiters) > 0 ? ' · تنفيس ' + fmt(r.ventLiters) : "") + '</small>' : "") + '</td><td class="ox-wastec">الهدر: ' +
                        fmt(w) + " لتر</td><td>" + esc(r.notes || "") +
                        '</td><td>' + (ro ? "" : '<button type="button" class="ox-btn is-del" onclick="oxygenDelete(\'' + esc(r.id) + '\')">حذف</button>') + '</td></tr>';
                });
                html += "</tbody></table></div>";
            }
        }
        if (fl === "refills") { host.innerHTML = html; restoreSearchFocus(); return; }
        html += '<h3 class="ox-h">سجل القراءات</h3>';
        if (!rows.some(inMonth)) {
            html += '<p class="ox-muted">' + (month ? "لا توجد قراءات مسجّلة هذا الشهر." : "لا توجد قراءات مسجّلة.") + '</p>';
        } else {
            html += '<div class="ox-wrap"><table class="ox-table"><thead><tr><th>التاريخ</th><th>اللتر</th><th>الفرق عن السابقة</th><th>ملاحظات</th><th></th></tr></thead><tbody>';
            rows.forEach(function (r, i) {
                if (!inMonth(r)) return;
                var prev = rows[i + 1], diff = "—";
                if (prev) {
                    var d = r.liters - prev.liters;
                    diff = '<span class="' + (d >= 0 ? "ox-up" : "ox-down") + '">' + (d > 0 ? "+" : "") + fmt(d) + '</span>';
                    // قراءة «بعد تنفيس الضغط» بعد «قبل تنفيس الضغط»: النزول بينهما هدر أثناء التعبئة
                    if (d < 0 && /بعد\s*تنفيس/.test(r.notes || "") && /قبل\s*تنفيس/.test(prev.notes || "")) diff += '<small class="ox-by">هدر أثناء التعبئة</small>';
                }
                var who = byName(r.by);   // اسم المسجِّل (لا يُعرض البريد الإلكتروني)
                var rtm = window.OxygenCalc.timeOf(r.ts);
                html += "<tr><td>" + esc(fd(r.date)) + (rtm ? " <small>" + rtm + "</small>" : "") + (who ? '<small class="ox-by is-name">' + esc(who) + "</small>" : "") + "</td><td><b>" + fmt(r.liters) + "</b>" + (typeof r.bar === "number" ? '<small class="ox-by">' + r.bar + " بار</small>" : "") + "</td><td>" + diff + 
                    "</td><td>" + esc(r.notes || "") + '</td><td>' + (ro ? "" : '<button type="button" class="ox-btn is-del" onclick="oxygenDelete(\'' + esc(r.id) + '\')">حذف</button>') + '</td></tr>';
            });
            html += "</tbody></table></div>";
        }
        restoreSearchFocus();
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
            (rtAll.waste ? tile("إجمالي الهدر (مدخل)", fmt(rtAll.waste) + " لتر" + (rtAll.wastePct !== null ? " (" + rtAll.wastePct + "%)" : "")) : "") +
            (rtAll.count ? tile("صافي الكميات المضافة", fmt(rtAll.net) + " لتر") : "") +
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

    // الصرف التلقائي: من آخر يوم حسبنا فيه إلى أقرب قراءة ليوم 10 (مثلاً 11 أو 12)، بدون كتابة تواريخ
    function autoRangeHtml() {
        var ap = window.OxygenCalc.autoPeriod(readingsOnly());
        var h = '<h3 class="ox-h">الصرف من آخر حساب (تلقائي)</h3>';
        if (!ap) return h + '<p class="ox-muted">ما كو نقطة حساب سابقة («لهنا حسبت») حتى يبدأ الحساب منها.</p>';
        if (!ap.end) return h + '<p class="ox-muted">آخر يوم حسبنا فيه: <b>' + esc(fd(ap.start)) + '</b>. ما كو قراءة بعده بعد؛ أضف قراءة وراح يُحسب الصرف تلقائياً حتى أقرب قراءة ليوم 10.</p>';
        return h + '<p class="ox-muted" style="margin:0 0 6px">من <b>' + esc(fd(ap.start)) + '</b> إلى <b>' + esc(fd(ap.end)) + '</b> — ' +
            (ap.open ? "لم نصل ليوم 10 (" + esc(fd(ap.target)) + ") بعد، فالحساب لحد آخر قراءة (مؤقت يتحدث مع كل قراءة جديدة)." : "أقرب قراءة ليوم 10 (" + esc(fd(ap.target)) + ").") + '</p>' + rangeResult(ap.start, ap.end);
    }
    function rangeResult(from, to) {
        if (!from && !to) return "";
        if (from && to && from > to) return '<p class="ox-muted">تاريخ البداية بعد تاريخ النهاية.</p>';
        var r = window.OxygenCalc.summarize(readingsOnly(), from, to);
        var rt = window.OxygenCalc.refillTotals(state.rows, from, to);
        var line = function (k, v) { return '<div class="ox-line"><span>' + k + '</span><b>' + v + '</b></div>'; };
        var rtLines = rt.count ? line("عدد عمليات التعبئة", rt.count + " عملية") + line("الكمية المعبأة فعلياً", fmt(rt.net) + " لتر") +
            line("هدر صاحب الخزان (المدّعى)", fmt(rt.waste) + " لتر" + (rt.wastePct !== null ? " (" + rt.wastePct + "% من المحاسب عليه)" : "")) + line("الكمية المحاسب عليها", fmt(rt.litres) + " لتر") :
            line("عمليات التعبئة", "لا توجد ضمن هذه الفترة");
        if (!(r.days > 0 || r.consumption > 0)) return rt.count ? '<div class="ox-res">' + rtLines + '<small class="ox-muted">لا توجد قراءات كافية لحساب الصرف ضمن هذه الفترة.</small></div>' : '<div class="ox-res">' + rtLines + '<small class="ox-muted">لا توجد قراءات كافية لحساب الصرف ضمن هذه الفترة.</small></div>';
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
    window.oxygenToggleFills = function () { state.showFills = !state.showFills; render(); };
    window.oxygenToggleUse = function () { state.showUse = !state.showUse; render(); };
    window.oxygenToggleStats = function () { state.showStats = !state.showStats; render(); };

    window.oxygenRange = function () {
        var f = document.getElementById("oxFrom"), t = document.getElementById("oxTo");
        state.from = f ? f.value : ""; state.to = t ? t.value : "";
        render();
    };

    window.oxygenAdd = function (liters) {
        if (!guard(function () { window.oxygenAdd(liters); }, "add")) return;
        var m = document.createElement("div");
        m.className = "ox-modal";
        m.innerHTML = '<div class="ox-box"><h3>إضافة قراءة أوكسجين</h3>' +
            '<label>التاريخ</label><input type="date" id="oxDate" value="' + todayISO() + '">' +
            '<label>المستوى (لتر)</label><input type="number" inputmode="numeric" min="0" max="100000" id="oxLit" placeholder="مثال: 4300">' +
            '<label>الضغط (بار، اختياري)</label><input type="number" inputmode="decimal" min="0" max="25" step="0.1" id="oxBar" placeholder="مثال: 14">' +
            '<label>ملاحظات (اختياري)</label><input type="text" id="oxNotes">' +
            '<div class="ox-err" id="oxErr"></div>' +
            '<div class="ox-row"><button class="ox-save" id="oxSave">حفظ</button><button class="ox-cancel" id="oxCancel">إلغاء</button></div></div>';
        document.body.appendChild(m);
        if (typeof liters === "number") m.querySelector("#oxLit").value = liters;
        m.querySelector(typeof liters === "number" ? "#oxBar" : "#oxLit").focus();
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
            var rawBar = m.querySelector("#oxBar").value, badBar = m.querySelector("#oxBar").validity.badInput, bar = Math.round(Number(rawBar) * 10) / 10;
            if (badBar || (rawBar !== "" && (!isFinite(bar) || bar < 0 || bar > 25))) { err.textContent = "الضغط لازم يكون بين 0 و25 بار."; return; }
            var e = { liters: v, date: date, createdBy: userName(), ts: Date.now() };
            if (rawBar !== "") e.bar = bar;
            var notes = m.querySelector("#oxNotes").value.trim();
            if (notes) e.notes = notes;
            var api = await fsApi(); if (!api) return;
            try {
                e.createdAt = api.fs.serverTimestamp();
                var ref = await api.fs.addDoc(api.fs.collection(api.db, COL), e);
                state.rows.push({ id: ref.id, liters: v, bar: e.bar, date: date, notes: e.notes, by: e.createdBy, ts: Date.now() });
                try { if (window.ActivityLog) window.ActivityLog.log("oxygen", "add", "قراءة أوكسجين " + fmt(v) + " لتر" + (e.bar != null ? " وضغط " + e.bar + " بار" : "") + " بتاريخ " + fd(date)); } catch (x) {}
                close(); render(); msg("تم الحفظ");
            } catch (ex) { console.error(ex); err.textContent = "تعذر الحفظ (تحقق من تسجيل الدخول وقواعد Firestore)."; }
        };
    };

    window.oxygenAddRefill = function () {
        if (!guard(function () { window.oxygenAddRefill(); }, "add")) return;
        var C = window.OxygenCalc, method = "direct";
        var m = document.createElement("div");
        m.className = "ox-modal";
        var num = function (id, ph) { return '<input type="number" inputmode="decimal" step="any" min="0" max="100000" id="' + id + '" placeholder="' + ph + '">'; };
        m.innerHTML = '<div class="ox-box"><h3>إضافة كمية أوكسجين (تعبئة)</h3>' +
            '<div class="ox-seg"><button type="button" class="is-on" data-m="direct">إدخال الكمية مباشرة</button><button type="button" data-m="readings">الحساب من ثلاث قراءات</button></div>' +
            '<label>تاريخ التعبئة</label><input type="date" id="oxRDate" value="' + todayISO() + '">' +
            '<div id="oxPDirect"><label>كمية التعبئة (لتر)</label>' + num("oxRLit", "مثال: 5000") +
            '<label>كمية الهدر (لتر، اختياري)</label>' + num("oxRWaste", "0") + '</div>' +
            '<div id="oxPRead" style="display:none"><label>القراءة قبل التنفيس (لتر)</label>' + num("oxRBefore", "مثال: 2700") +
            '<label>القراءة بعد التنفيس (لتر)</label>' + num("oxRAfter", "مثال: 2500") +
            '<label>القراءة بعد الملء (لتر)</label>' + num("oxRFull", "مثال: 8600") +
            '<label>هدر يدّعيه صاحب الخزان / إضافي على الحساب (لتر، اختياري)</label>' + num("oxRClaim", "0") + '</div>' +
            '<label>ملاحظات (اختياري)</label><input type="text" id="oxRNotes">' +
            '<div class="ox-calc" id="oxRCalc"></div>' +
            '<div class="ox-err" id="oxRErr"></div>' +
            '<div class="ox-row"><button class="ox-save" id="oxRSave">حفظ</button><button class="ox-cancel" id="oxRCancel">إلغاء</button></div></div>';
        document.body.appendChild(m);
        var $ = function (id) { return m.querySelector("#" + id); };
        function close() { m.remove(); }
        function current() {
            return C.computeRefill(method, method === "readings" ?
                { date: $("oxRDate").value, before: $("oxRBefore").value, after: $("oxRAfter").value, full: $("oxRFull").value, claim: $("oxRClaim").value } :
                { date: $("oxRDate").value, amount: $("oxRLit").value, waste: $("oxRWaste").value });
        }
        // النتائج تظهر مباشرة أثناء الإدخال بدون زر حساب
        function refresh() {
            var c = current(), box = $("oxRCalc"), err = $("oxRErr");
            err.textContent = "";
            if (c.error && !c.incomplete && c.total === null) { box.innerHTML = ""; err.textContent = c.error; return; }
            if (c.total === null || (c.error && c.incomplete)) { box.innerHTML = '<small class="ox-muted">' + (method === "readings" ? "أدخل القراءات الثلاث لتظهر النتائج." : "أدخل كمية التعبئة لتظهر النتيجة.") + '</small>'; return; }
            box.innerHTML = '<div class="ox-cr"><span>إجمالي الكمية المعبأة</span><b>' + fmt(c.total) + ' لتر</b></div>' +
                '<div class="ox-cr is-waste"><span>إجمالي الهدر</span><b>' + fmt(c.waste) + ' لتر</b></div>' +
                '<div class="ox-cr is-net"><span>صافي الكمية المضافة</span><b>' + fmt(c.net) + ' لتر</b></div>' +
                (method === "readings" && c.vent !== null ? '<div class="ox-cr is-vent"><span>تنفيس الضغط (معلومة، لا يُخصم)</span><b>' + fmt(c.vent) + ' لتر</b></div>' : "");
            if (c.error) err.textContent = c.error;
        }
        m.querySelectorAll(".ox-seg button").forEach(function (b) {
            b.onclick = function () {
                method = b.getAttribute("data-m");
                m.querySelectorAll(".ox-seg button").forEach(function (x) { x.classList.toggle("is-on", x === b); });
                $("oxPDirect").style.display = method === "direct" ? "" : "none";
                $("oxPRead").style.display = method === "readings" ? "" : "none";
                refresh();
            };
        });
        m.querySelectorAll("input").forEach(function (i) { i.addEventListener("input", refresh); });
        refresh();
        $("oxRLit").focus();
        $("oxRCancel").onclick = close;
        m.addEventListener("click", function (e) { if (e.target === m) close(); });
        $("oxRSave").onclick = async function () {
            var err = $("oxRErr"), btn = $("oxRSave");
            var c = current();
            if (!c.ok) { err.textContent = c.error; return; }
            var date = $("oxRDate").value;
            var e = Object.assign({ type: "refill", date: date, createdBy: userName(), ts: Date.now() }, c.fields);
            var notes = $("oxRNotes").value.trim();
            if (notes) e.notes = notes;
            var api = await fsApi(); if (!api) return;
            if (btn.disabled) return;
            btn.disabled = true;
            try {
                e.createdAt = api.fs.serverTimestamp();
                var ref = await api.fs.addDoc(api.fs.collection(api.db, COL), e);
                var row = Object.assign({ id: ref.id, date: date, notes: e.notes, by: e.createdBy, ts: e.ts, type: "refill" }, c.fields);
                state.rows.push(row);
                try { if (window.ActivityLog) window.ActivityLog.log("oxygen", "add", "تعبئة أوكسجين (" + (c.method === "readings" ? "بالقراءات" : "مباشرة") + ") إجمالي " + fmt(c.total) + " لتر، هدر " + fmt(c.waste) + "، صافي " + fmt(c.net) + " بتاريخ " + fd(date)); } catch (x) {}
                close(); render(); msg("تم الحفظ");
            } catch (ex) { console.error(ex); btn.disabled = false; err.textContent = "تعذر الحفظ (تحقق من تسجيل الدخول وقواعد Firestore)."; }
        };
    };

    // تقرير PDF: خيارات الفترة ← معاينة ← طباعة/حفظ PDF (ReportKit). يحتاج صلاحية عرض القسم.
    function nowText() { var d = new Date(), z = function (n) { return String(n).padStart(2, "0"); }; return fd(todayISO()) + " " + z(d.getHours()) + ":" + z(d.getMinutes()); }
    window.oxygenReport = function () {
        if (typeof window.permCan === "function" && !window.permCan("oxygen", "view")) { msg("ليست لديك صلاحية عرض وتصدير تقارير الأوكسجين", "error"); return; }
        if (!window.ReportKit || !window.OxygenCalc) { msg("أدوات التقارير غير جاهزة، أعد تحميل الصفحة", "error"); return; }
        var m = document.createElement("div");
        m.className = "ox-modal";
        m.innerHTML = '<div class="ox-box ox-rbox"><h3>تصدير تقرير PDF — الأوكسجين</h3>' +
            '<label>من تاريخ</label><input type="date" id="oxPFrom" value="' + esc(state.from) + '">' +
            '<label>إلى تاريخ</label><input type="date" id="oxPTo" value="' + esc(state.to) + '">' +
            '<p class="ox-muted" style="font-size:12px;margin:8px 0 0">اترك التاريخين فارغين لتقرير كل الفترة.</p>' +
            '<div class="ox-err" id="oxPErr"></div><div id="oxPPrev"></div>' +
            '<div class="ox-row"><button class="ox-save" id="oxPView">معاينة</button><button class="ox-save is-print" id="oxPPrint" style="display:none">🖨 تنزيل / مشاركة PDF</button><button class="ox-cancel" id="oxPClose">إغلاق</button></div></div>';
        document.body.appendChild(m);
        function close() { m.remove(); }
        var cur = null;
        m.querySelector("#oxPClose").onclick = close;
        m.addEventListener("click", function (e) { if (e.target === m) close(); });
        m.querySelector("#oxPView").onclick = function () {
            var f = m.querySelector("#oxPFrom").value, t = m.querySelector("#oxPTo").value, err = m.querySelector("#oxPErr");
            err.textContent = "";
            if (f && t && f > t) { err.textContent = "تاريخ البداية بعد تاريخ النهاية."; return; }
            cur = window.OxygenCalc.buildReport(state.rows, f, t, nowText());
            var logo = ""; try { logo = new URL("icon.png", location.href).href; } catch (x) {}
            var host = m.querySelector("#oxPPrev");
            host.innerHTML = '<iframe class="ox-pframe" title="معاينة التقرير"></iframe>';
            var fr = host.firstChild; fr.srcdoc = window.ReportKit.buildHtml(cur.model, logo);
            m.querySelector("#oxPPrint").style.display = "";
        };
        m.querySelector("#oxPPrint").onclick = function () {
            if (!cur) return;
            window.ReportKit.print(cur.model);
            try { if (window.ActivityLog) window.ActivityLog.log("oxygen", "export", "تصدير تقرير PDF للأوكسجين — " + cur.model.subtitle.split(" · ")[0]); } catch (x) {}
        };
    };

    // استيراد مرة واحدة للقراءات السابقة (فقط والسجل فارغ)
    window.oxygenImport = async function () {
        if (!guard(function () { window.oxygenImport(); }, "add")) return;
        var seed = window.OXYGEN_SEED || [];
        if (!seed.length) return;
        if (readingsOnly().length) { msg("الاستيراد متاح فقط والقراءات فارغة (التعبئات لا تُحتسب)", "error"); return; }   // التعبئات لا تمنع الاستيراد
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
