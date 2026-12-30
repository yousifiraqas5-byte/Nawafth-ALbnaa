/* ============================================================
 * medical-ui.js — إضافات قسم «الأجهزة الطبية» (الواجهة إنكليزية مثل القسم):
 *   1) بحث داخل اختيار الجهاز بنموذج العطل. القائمة الأصلية #faultDevice تبقى مصدر القيمة والتحقق وهي مخفية.
 *   2) إحصائيات الأعطال والجرد.
 *   3) إضافة جهاز جديد: ينحفظ بـ medical_devices ويندمج مع جرد الإكسل، أو يُستخدم لعطل واحد فقط.
 * يستخدم من script.js: medicalFaultsCache و medicalInventoryState ودوال التوحيد.
 * الدوال النقية: node tests/medical-ui.test.js
 * ============================================================ */
(function (root) {
    "use strict";
    var DAY = 86400000;
    function ms(t) { return !t ? 0 : typeof t.toMillis === "function" ? t.toMillis() : typeof t.seconds === "number" ? t.seconds * 1000 : +new Date(t) || 0; }
    // كل كلمات البحث لازم تطابق، بأي ترتيب
    function find(list, q, match) {
        var words = String(q || "").trim().split(/\s+/).filter(Boolean);
        return list.filter(function (r) { return words.every(function (w) { return match(r, w); }); });
    }
    function group(list, key, weight) {
        var map = {};
        list.forEach(function (x) {
            var name = String(key(x) || "").replace(/\s+/g, " ").trim(), k = name.toLowerCase(); if (!k) return;
            (map[k] || (map[k] = { name: name, n: 0 })).n += weight ? weight(x) : 1;
        });
        return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.n - a.n || a.name.localeCompare(b.name); });
    }
    // span: "month" | "year" | "" لكل الفترات، حسب تاريخ تسجيل العطل
    function faultStats(faults, span, now, status) {
        var d = new Date(now), from = span === "month" ? +new Date(d.getFullYear(), d.getMonth(), 1) : span === "year" ? +new Date(d.getFullYear(), 0, 1) : 0;
        var list = faults.filter(function (f) { return !from || !ms(f.createdAt) || ms(f.createdAt) >= from; }), done = list.filter(function (f) { return status(f.status) === "COMPLETE"; });
        var times = done.map(function (f) { return ms(f.completedAt) - ms(f.createdAt); }).filter(function (t, i) { return ms(done[i].createdAt) && ms(done[i].completedAt) && t >= 0; });
        var open = list.filter(function (f) { return status(f.status) !== "COMPLETE"; });
        var months = [];
        for (var i = 5; i >= 0; i--) {
            var a = +new Date(d.getFullYear(), d.getMonth() - i, 1), b = +new Date(d.getFullYear(), d.getMonth() - i + 1, 1);
            months.push({ at: a, n: faults.filter(function (f) { var t = ms(f.createdAt); return t >= a && t < b; }).length });
        }
        return {
            total: list.length, open: open.length, done: done.length, rate: list.length ? Math.round(done.length / list.length * 100) : 0,
            avg: times.length ? times.reduce(function (x, y) { return x + y; }, 0) / times.length / DAY : null,
            devices: group(list, function (f) { return f.device; }), places: group(list, function (f) { return f.location; }), brands: group(list, function (f) { return f.brand; }), months: months,
            waiting: open.filter(function (f) { return ms(f.createdAt); }).sort(function (a, b) { return ms(a.createdAt) - ms(b.createdAt); }).map(function (f) { return { device: f.device, ticket: f.ticketID, id: f.id, days: Math.max(0, Math.floor((now - ms(f.createdAt)) / DAY)) }; })
        };
    }
    function duration(days) { return days === null ? "—" : days < 1 ? Math.max(1, Math.round(days * 24)) + " h" : (Math.round(days * 10) / 10) + (days < 1.05 ? " day" : " days"); }
    // سجل جهاز مضاف بنفس شكل سجلات الإكسل
    function device(v, norm) {
        var c = function (t) { return String(t == null ? "" : t).replace(/\s+/g, " ").trim(); }, r = { ref: "", excelRow: "", name: c(v.name), brand: c(v.brand), origin: c(v.origin), qty: c(v.qty) };
        r.searchName = norm(r.name); r.searchBrand = norm(r.brand); r.searchOrigin = norm(r.origin); r.searchAll = norm(r.name + " " + r.brand + " " + r.origin);
        return r;
    }
    function same(list, r) { return list.find(function (x) { return !x.once && x.searchName === r.searchName && x.searchBrand === r.searchBrand && x.searchOrigin === r.searchOrigin; }); }
    var Calc = { device: device, same: same, find: find, group: group, faultStats: faultStats, duration: duration };
    if (typeof module === "object" && module.exports) { module.exports = Calc; return; }

    function $(id) { return document.getElementById(id); }
    function esc(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }

    // ---------- 1) البحث عن الجهاز ----------
    var at = 0, shown = [];
    function records() {
        var ids = {}; Array.prototype.forEach.call($("faultDevice").options, function (o) { if (o.value) ids[o.value] = 1; });
        return medicalInventoryState.records.filter(function (r) { return ids[r.id]; }).sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }); });
    }
    function label() { var s = $("faultDevice"), r = s.value && medicalInventoryState.records.find(function (x) { return x.id === s.value; }); return r ? r.name : ""; }
    function close() { $("mdList").hidden = true; $("mdSearch").setAttribute("aria-expanded", "false"); }
    function open() {
        var q = $("mdSearch").value.trim() === label() ? "" : $("mdSearch").value, box = $("mdList");
        shown = find(records(), q, matchesMedicalInventoryQuery); at = 0;
        box.innerHTML = '<p>' + (shown.length ? shown.length + (shown.length === 1 ? " device" : " devices") : "No device matches your search.") + "</p>" + shown.map(function (r, i) {
            var sub = [r.brand, r.origin].filter(Boolean).join(" · ");
            return '<button type="button" role="option" tabindex="-1" data-id="' + esc(r.id) + '"' + (i ? "" : ' class="is-at"') + "><b>" + esc(r.name) + "</b>" + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</button>";
        }).join("") + '<button type="button" class="md-new" data-new="1" tabindex="-1">+ Add new device</button>';
        box.hidden = false; box.scrollTop = 0; $("mdSearch").setAttribute("aria-expanded", "true");
    }
    function choose(id) {
        var s = $("faultDevice"); s.value = id; onDeviceSelectChange(); clearFaultFieldError(s); sync(); close();
    }
    function sync() {
        var s = $("faultDevice"), i = $("mdSearch"); if (!s || !i) return;
        i.disabled = s.disabled; i.placeholder = s.disabled && s.options[0] ? s.options[0].textContent : "Search device, brand or country...";
        if (document.activeElement !== i || s.value) i.value = label();
        $("mdClear").hidden = !s.value;
    }
    function mountPicker() {
        var s = $("faultDevice"); if (!s || $("mdSearch")) return;
        s.classList.add("md-native"); s.tabIndex = -1; s.setAttribute("aria-hidden", "true");
        s.insertAdjacentHTML("afterend", '<div class="md-pick"><input type="text" id="mdSearch" class="medical-input" role="combobox" aria-expanded="false" aria-controls="mdList" aria-label="Device Name" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="button" id="mdClear" aria-label="Clear device" hidden>×</button></div><div id="mdList" role="listbox" aria-label="Devices" hidden></div>');
        var i = $("mdSearch"), list = $("mdList"), lab = document.querySelector('label[for="faultDevice"]'); if (lab) lab.htmlFor = "mdSearch";
        // التحقق يركّز القائمة الأصلية: نحوّله لخانة البحث
        s.addEventListener("focus", function () { i.focus(); });
        i.addEventListener("focus", function () { if (s.value) i.select(); open(); if (root.innerWidth < 760) setTimeout(function () { if (document.activeElement === i) i.closest(".fault-field").scrollIntoView({ block: "start", behavior: "smooth" }); }, 300); });
        i.addEventListener("click", function () { if (list.hidden) open(); });
        i.addEventListener("input", function () { if (s.value) { s.value = ""; onDeviceSelectChange(); $("mdClear").hidden = true; } open(); });
        i.addEventListener("keydown", function (e) {
            if (e.key === "Escape") { close(); return; }
            if (e.key === "Enter") { e.preventDefault(); if (!list.hidden && shown[at]) choose(shown[at].id); return; }
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            e.preventDefault(); if (list.hidden) { open(); return; } if (!shown.length) return;
            var b = list.querySelectorAll("button"); b[at].classList.remove("is-at"); at = (at + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length; b[at].classList.add("is-at"); b[at].scrollIntoView({ block: "nearest" });
        });
        // الخروج بلا اختيار: يرجع اسم الجهاز المختار أو يفرغ
        i.addEventListener("blur", function () { setTimeout(function () { if (document.activeElement !== i) { close(); i.value = label(); } }, 150); });
        list.addEventListener("mousedown", function (e) { if (e.target.closest("button")) e.preventDefault(); });
        list.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b && b.dataset.new) { var t = s.value ? "" : i.value.trim(); close(); root.openMedicalDeviceForm(t, true); } else if (b) { choose(b.dataset.id); i.blur(); } });
        $("mdClear").addEventListener("click", function () { choose(""); i.value = ""; i.focus(); });
        new MutationObserver(sync).observe(s, { childList: true, attributes: true, attributeFilter: ["disabled"] });
        sync();
    }

    // ---------- 2) الإحصائيات ----------
    var span = "";
    function bars(title, list, empty) {
        return '<section class="ms-box"><h4>' + title + "</h4>" + (list.length ? list.slice(0, 8).map(function (x) { return '<div class="ms-row"><span>' + esc(x.name) + "</span><b>" + x.n + '</b><i style="width:' + Math.max(3, x.n / list[0].n * 100) + '%"></i></div>'; }).join("") + (list.length > 8 ? "<small>+" + (list.length - 8) + " more</small>" : "") : "<small>" + empty + "</small>") + "</section>";
    }
    function drawStats() {
        var box = $("medicalStats"); if (!box || box.hidden) return;
        var s = faultStats(medicalFaultsCache, span, Date.now(), normalizeFaultStatus), inv = medicalInventoryState, max = Math.max.apply(null, s.months.map(function (m) { return m.n; }).concat(1));
        var tile = function (v, l, c) { return '<div class="ms-tile ' + (c || "") + '"><b>' + v + "</b><span>" + l + "</span></div>"; }, qty = function (r) { var n = parseFloat(String(r.qty).replace(/,/g, "")); return n > 0 ? n : 1; };
        var ready = inv.status === "ready", rec = ready ? inv.records.filter(function (r) { return !r.once && FAULT_DEVICE_SELECTOR_EXCLUDED_NAMES.indexOf(r.searchName) === -1; }) : [];
        box.innerHTML = '<div class="ms-head"><h3>Statistics</h3><div class="ms-seg" role="group" aria-label="Period">' + [["month", "This month"], ["year", "This year"], ["", "All time"]].map(function (x) { return '<button type="button" aria-pressed="' + (span === x[0]) + '" onclick="medicalStatsSpan(\'' + x[0] + "')\">" + x[1] + "</button>"; }).join("") + "</div></div>" +
            '<div class="ms-tiles">' + tile(s.total, "Faults") + tile(s.open, "Open", s.open ? "is-open" : "") + tile(s.done, "Completed", "is-done") + tile(s.total ? s.rate + "%" : "—", "Completion rate") + tile(duration(s.avg), "Average repair time") + "</div>" +
            (s.total ? '<div class="ms-boxes">' + bars("Devices with most faults", s.devices, "") + bars("Faults by location", s.places, "No location recorded.") + bars("Faults by brand", s.brands, "No brand recorded.") +
                '<section class="ms-box"><h4>Faults, last 6 months</h4><div class="ms-months">' + s.months.map(function (m) { return "<div><b>" + m.n + '</b><i style="height:' + Math.round(m.n / max * 74 + 2) + 'px"></i><span>' + new Date(m.at).toLocaleString("en", { month: "short" }) + "</span></div>"; }).join("") + "</div></section>" +
                (s.waiting.length ? '<section class="ms-box"><h4>Longest open</h4>' + s.waiting.slice(0, 6).map(function (w) { return '<button type="button" class="ms-wait" onclick="scrollToFaultCard(\'' + esc(w.id) + "')\"><span>" + esc(w.device || "Unnamed device") + "<small>" + esc(w.ticket || "") + "</small></span><b>" + (w.days === 0 ? "Today" : w.days === 1 ? "1 day" : w.days + " days") + "</b></button>"; }).join("") + "</section>" : "") + "</div>" : '<p class="ms-none">No faults recorded in this period.</p>') +
            '<div class="ms-head"><h3>Device inventory</h3></div>' + (ready ? '<div class="ms-tiles">' + tile(rec.length, "Inventory lines") + tile(rec.reduce(function (n, r) { return n + qty(r); }, 0).toLocaleString("en-US"), "Total quantity") + tile(group(rec, function (r) { return r.brand; }).length, "Brands") + "</div>" + '<div class="ms-boxes">' + bars("Quantity by brand", group(rec, function (r) { return r.brand; }, qty), "") + bars("Quantity by country", group(rec, function (r) { return COUNTRY[r.searchOrigin] || r.origin; }, qty), "") + "</div>" : '<p class="ms-none">' + (inv.status === "error" ? "Could not load the Excel inventory." : "Loading inventory...") + "</p>");
        if (!ready && inv.status !== "error") onMedicalInventoryReady(drawStats);
    }
    // نفس الدولة مكتوبة بشكلين بملف الإكسل
    var COUNTRY = { tur: "Turkey", prc: "China" };
    root.medicalStatsSpan = function (v) { span = v; drawStats(); };
    root.toggleMedicalStats = function () {
        var b = $("medicalStats"), on = b.hidden; b.hidden = !on; $("medicalStatsBtn").setAttribute("aria-expanded", String(on));
        if (on) { drawStats(); b.scrollIntoView({ behavior: "smooth", block: "start" }); }
    };

    // ---------- 3) إضافة جهاز ----------
    var FS = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js", COL = "medical_devices", forFault = false, busy = false;
    function refresh() {
        var st = medicalInventoryState, t = computeMedicalInventoryTotals(st.records.filter(function (r) { return !r.once; }));
        st.totalCount = t.total; st.brandCount = t.brands; st.countryCount = t.countries;
        populateFaultDeviceSelect(); renderMedicalInventory(); drawStats(); sync();
    }
    function put(id, v) { var r = device(v, normalizeMedicalText); r.id = "dev-" + id; r.docId = id; medicalInventoryState.records.push(r); return r; }
    async function loadDevices() {
        var db = getFirestoreDB(); if (!db) return;
        try {
            var fs = await import(FS), snap = await fs.getDocs(fs.collection(db, COL)), st = medicalInventoryState;
            if (st.status !== "ready") return;
            st.records = st.records.filter(function (r) { return !r.docId; });
            snap.forEach(function (d) { if (d.data().name) put(d.id, d.data()); });
            refresh();
        } catch (e) { console.error("medical devices", e); }
    }
    function rowTools(r) {
        return ' <span class="md-tag">Added</span>' + (!root.permCan || root.permCan("medical", "delete") ? '<button type="button" class="md-del" onclick="deleteMedicalDevice(\'' + esc(r.docId) + "')\" aria-label=\"Delete " + esc(r.name) + '">Delete</button>' : "");
    }
    root.deleteMedicalDevice = async function (id) {
        var r = medicalInventoryState.records.find(function (x) { return x.docId === id; }); if (!r || !requireLoginForWrite(null, "medical", "delete")) return;
        if (!root.confirm('Delete "' + r.name + '" from the device list? Faults already recorded for it stay.')) return;
        try {
            var fs = await import(FS); await fs.deleteDoc(fs.doc(getFirestoreDB(), COL, id));
            medicalInventoryState.records = medicalInventoryState.records.filter(function (x) { return x.docId !== id; }); refresh(); showMessage("Device deleted.");
        } catch (e) { console.error(e); showMessage("Could not delete the device. Please try again.", "error"); }
    };
    function form() {
        var d = $("mdForm"); if (d) return d;
        document.body.insertAdjacentHTML("beforeend", '<dialog id="mdForm" dir="ltr" aria-labelledby="mdFormT"><form novalidate><h3 id="mdFormT">Add Device</h3>' +
            '<label><span>Device Name <i>*</i></span><input id="mdfName" maxlength="200" autocomplete="off"></label><p id="mdfErr" role="alert"></p>' +
            '<div><label>Brand<input id="mdfBrand" maxlength="100" autocomplete="off"></label><label>Country of Origin<input id="mdfOrigin" maxlength="100" autocomplete="off"></label></div>' +
            '<label id="mdfQtyL">Quantity<input id="mdfQty" inputmode="numeric" maxlength="6" autocomplete="off"></label>' +
            '<label class="md-keep" id="mdfKeepL"><input type="checkbox" id="mdfKeep" checked><span>Save to the device list<small>Turn off to use it for this fault only.</small></span></label>' +
            '<div class="md-acts"><button type="submit" id="mdfOk">Save Device</button><button type="button" id="mdfNo">Cancel</button></div></form></dialog>');
        d = $("mdForm");
        $("mdfNo").onclick = function () { d.close(); };
        $("mdfKeep").onchange = labels; $("mdfName").oninput = function () { $("mdfErr").textContent = ""; };
        d.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); save(); });
        return d;
    }
    function labels() { var k = $("mdfKeep").checked; $("mdfOk").textContent = k ? "Save Device" : "Use Once"; $("mdfQtyL").hidden = !k; }
    root.openMedicalDeviceForm = function (name, fault) {
        if (!requireLoginForWrite(function () { root.openMedicalDeviceForm(name, fault); }, "medical", "add")) return;
        if (medicalInventoryState.status !== "ready") {
            if (medicalInventoryState.status === "error") { showMessage("Could not load the device list. Open Device Inventory and press Reload.", "error"); return; }
            showMessage("Loading the device list..."); onMedicalInventoryReady(function () { root.openMedicalDeviceForm(name, fault); });
            if (medicalInventoryState.status === "idle") loadMedicalInventory(false); return;
        }
        var d = form(); d.querySelector("form").reset(); forFault = !!fault; $("mdfErr").textContent = ""; $("mdfName").value = name || ""; $("mdfKeepL").hidden = !forFault; labels();
        d.showModal(); $(name ? "mdfBrand" : "mdfName").focus();
    };
    async function save() {
        if (busy) return;
        var v = { name: $("mdfName").value, brand: $("mdfBrand").value, origin: $("mdfOrigin").value, qty: $("mdfQty").value.replace(/[٠-٩]/g, function (c) { return "٠١٢٣٤٥٦٧٨٩".indexOf(c); }) }, r = device(v, normalizeMedicalText), st = medicalInventoryState, err = $("mdfErr"), keep = !forFault || $("mdfKeep").checked;
        if (!r.name) { err.textContent = "Device Name is required."; $("mdfName").focus(); return; }
        if (keep && r.qty && !/^[1-9]\d*$/.test(r.qty)) { err.textContent = "Quantity must be a whole number."; $("mdfQty").focus(); return; }
        var old = same(st.records, r);
        if (old) { if (forFault) { $("mdForm").close(); choose(old.id); showMessage("This device is already in the list, so it was selected."); } else err.textContent = "This device is already in the list."; return; }
        if (!keep) { r.id = "once-" + Date.now(); r.once = true; st.records.push(r); refresh(); choose(r.id); $("mdForm").close(); return; }
        busy = true; $("mdfOk").disabled = true; $("mdfOk").textContent = "Saving...";
        try {
            var fs = await import(FS), ref = await fs.addDoc(fs.collection(getFirestoreDB(), COL), { name: r.name, brand: r.brand, origin: r.origin, qty: r.qty, createdBy: typeof authUserUid === "string" ? authUserUid : "", createdAt: fs.serverTimestamp() });
            var n = put(ref.id, r); refresh(); if (forFault) choose(n.id); $("mdForm").close(); showMessage("Device saved to the list.");
            if (root.ActivityLog && root.ActivityLog.log) root.ActivityLog.log("medical", "add", "جهاز طبي بالقائمة: " + r.name);
        } catch (e) { console.error(e); err.textContent = "Could not save the device. Please try again."; }
        finally { busy = false; $("mdfOk").disabled = false; labels(); }
    }

    root.MedicalUI = { sync: sync, stats: drawStats, loadDevices: loadDevices, rowTools: rowTools };
    if (medicalInventoryState.status === "ready") loadDevices();
    mountPicker();
})(typeof window !== "undefined" ? window : this);
