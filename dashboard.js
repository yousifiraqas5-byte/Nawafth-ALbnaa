/* dashboard.js — لوحة المعلومات بالصفحة الرئيسية: مهام + مخزون المياه + تنبيهات + آخر الحركات.
 * قراءة فقط. إذا فشلت القراءة (صلاحيات/اتصال) يُخفى الجزء المتأثر بصمت ولا تتأثر الصفحة. */
(function () {
    "use strict";
    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
    var TTL = 45000; // لا نعيد القراءة قبل مرور 45 ثانية
    var last = 0, busy = false, data = { tasks: null, water: null };

    function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
    function todayIso() { return window.TasksCalc.isoOf(Date.now()); }
    function fmtD(iso) { return iso ? String(iso).split("-").reverse().join("/") : ""; }
    function fmtN(n) { return (Math.round(n * 100) / 100).toLocaleString("en-US"); }

    function root() { return document.getElementById("dashRoot"); }

    async function load() {
        if (busy) return; busy = true;
        var db = window.firebaseDb;
        if (!db || !window.TasksCalc || !window.WaterCalc || !window.DashCalc) { busy = false; return false; }
        var fs;
        try { fs = await import(FS_URL); } catch (e) { busy = false; return false; }
        var jobs = [
            fs.getDocs(fs.collection(db, "tasks")).then(function (s) { var a = []; s.forEach(function (d) { a.push(Object.assign({ id: d.id }, d.data())); }); data.tasks = a; }).catch(function () { data.tasks = null; }),
            Promise.all([fs.getDocs(fs.collection(db, "water_entries")), fs.getDocs(fs.collection(db, "water_options"))]).then(function (r) {
                var e = [], o = {};
                r[0].forEach(function (d) { e.push(Object.assign({ id: d.id }, d.data())); });
                r[1].forEach(function (d) { var v = d.data(); if (v && Array.isArray(v.types)) o[d.id] = v.types; });
                data.water = { entries: e, options: o };
            }).catch(function () { data.water = null; })
        ];
        await Promise.all(jobs);
        busy = false; last = Date.now();
        return true;
    }

    function card(cls, icon, num, label, go) {
        return '<button type="button" class="dash-card ' + cls + '" onclick="' + go + '"><span class="dash-ic">' + icon + '</span><b>' + num + '</b><span class="dash-lb">' + label + "</span></button>";
    }

    function render() {
        var host = root(); if (!host) return;
        var TC = window.TasksCalc, WC = window.WaterCalc, D = window.DashCalc, today = todayIso();
        if (!data.tasks && !data.water) { host.innerHTML = ""; host.hidden = true; return; }
        host.hidden = false;
        var tS = data.tasks ? D.taskSummary(TC, data.tasks, today) : null;
        var wS = data.water ? D.waterSummary(WC, data.water.options, data.water.entries, new Date()) : null;

        var cards = "";
        if (tS) {
            cards += card("is-blue", "📝", tS.stats.pending, "مهام قيد التنفيذ", "openTasks()");
            cards += card(tS.stats.overdue ? "is-red" : "is-ok", "⏰", tS.stats.overdue, "مهام متأخرة", "openTasks()");
        }
        if (wS) {
            cards += card(wS.shortages.length ? "is-amber" : "is-ok", "💧", wS.shortages.length, "نواقص معالجة المياه", "openWater()");
            var salt = wS.tracked.filter(function (x) { return x.cat.id === "salt"; })[0];
            if (salt) {
                cards += card(salt.row.daysLeft <= D.LOW_DAYS ? "is-amber" : "is-ok", "🧂", "~" + Math.round(salt.row.daysLeft), "يوم يكفي الملح", "openWater()");
            } else {
                // الصرف غير مسجَّل بالموقع: نعرض الأيام منذ آخر شراء ملح بدل تقدير غير دقيق
                var sr = WC.summarize("salt", (data.water.options && data.water.options.salt) || WC.DEFAULT_OPTIONS.salt, data.water.entries, new Date()).filter(function (r) { return r.lastPurchaseDate; }).sort(function (a, b) { return a.lastPurchaseDate < b.lastPurchaseDate ? 1 : -1; })[0];
                if (sr) {
                    var d0 = WC.parseDate(sr.lastPurchaseDate), days = Math.max(0, Math.round((Date.now() - d0.getTime()) / 86400000));
                    cards += card("is-ok", "🧂", days, "يوم منذ آخر شراء ملح", "openWater()");
                }
            }
        }

        var alerts = D.buildAlerts(TC, tS, wS, today);
        var alertsHtml = alerts.length
            ? alerts.slice(0, 6).map(function (a) { return '<li class="dash-al ' + a.level + '" onclick="' + (a.go === "tasks" ? "openTasks()" : "openWater()") + '"><i></i><span>' + esc(a.text) + "</span></li>"; }).join("")
            : '<li class="dash-al ok"><i></i><span>لا توجد تنبيهات — كل شيء بخير ✅</span></li>';

        var recHtml = "";
        if (data.water) {
            var rec = D.recentEntries(WC, data.water.entries, 5);
            if (rec.length) recHtml = '<div class="dash-h">آخر الحركات (معالجة المياه)</div><ul class="dash-rec">' + rec.map(function (e) {
                var kind = e.kind === "purchase" ? "شراء" : "صرف";
                return '<li onclick="openWater()"><span class="dash-k ' + (e.kind === "purchase" ? "p" : "u") + '">' + kind + "</span><span class=\"dash-t\">" + esc(e.type) + "</span><span class=\"dash-q\">" + fmtN(Number(e.qty) || 0) + '</span><span class="dash-d">' + fmtD(e.date) + "</span></li>";
            }).join("") + "</ul>";
        }

        host.innerHTML = '<div class="dash-top"><h3>ملخص اليوم</h3><span>' + fmtD(today) + '</span><button type="button" class="dash-ref" onclick="DashUI.refresh(true)" aria-label="تحديث">↻</button></div>' +
            '<div class="dash-cards">' + cards + "</div>" +
            '<div class="dash-h">تنبيهات</div><ul class="dash-alerts">' + alertsHtml + "</ul>" + recHtml;
    }

    async function refresh(force) {
        var host = root(); if (!host) return;
        if (!force && Date.now() - last < TTL) return;
        if (!host.innerHTML) { host.hidden = false; host.innerHTML = '<div class="dash-skel"></div>'; }
        var ok = await load();
        if (ok === false) { if (host.querySelector(".dash-skel")) { host.innerHTML = ""; host.hidden = true; } return; }
        render();
    }

    window.DashUI = { refresh: refresh };

    function homeVisible() { var h = document.getElementById("homePage"); return h && h.style.display !== "none" && (h.classList.contains("active") || h.style.display === "block"); }

    function start() {
        var h = document.getElementById("homePage"); if (!h) return;
        // نحاول حتى يجهز Firebase وملفات الحساب
        var tries = 0, iv = setInterval(function () {
            tries++;
            if (window.firebaseDb && window.TasksCalc && window.WaterCalc && window.DashCalc) { clearInterval(iv); refresh(true); }
            else if (tries > 40) clearInterval(iv);
        }, 500);
        // كلما عدنا للصفحة الرئيسية
        new MutationObserver(function () { if (homeVisible()) refresh(false); }).observe(h, { attributes: true, attributeFilter: ["style", "class"] });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
