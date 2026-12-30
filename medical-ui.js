/* ============================================================
 * medical-ui.js — إضافات قسم «الأجهزة الطبية» (الواجهة إنكليزية مثل القسم):
 *   1) بحث داخل اختيار الجهاز بنموذج العطل. القائمة الأصلية #faultDevice تبقى مصدر القيمة والتحقق وهي مخفية.
 *   2) إحصائيات الأعطال والجرد.
 *   4) التصنيف: الأعطال حسب نوع الجهاز (من اسمه) أو القسم (location)، والجرد وبحث الأجهزة والإحصائيات حسب النوع.
 *   3) إضافة جهاز جديد: ينحفظ بـ medical_devices ويندمج مع جرد الإكسل، أو يُستخدم لعطل واحد فقط.
 *   5) المواد المطلوبة: مادة لجهاز أو أكثر أو لأي جهاز، بتاريخ التوصية وتاريخ الوصول.
 *      medical_device_maintenance/{id} { kind: "material", name, qty, devices: [{ n, b }], any: للكل, ordered, arrived: "" أو تاريخ, notes, by }
 *   6) تعديل عطل مسجل بكل حقوله.
 *   7) سلة مهملات الأعطال: 30 يوم ثم مسح نهائي.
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
    // نوع الجهاز من اسمه: أول قاعدة تطابق تفوز، فالترتيب مهم (الأخص قبل الأعم)
    var TYPES = [
        ["Dental", /dental/i],
        ["Ophthalmology", /ophthal|opthal|retinoscope|corneal|biometry|slit lamp|tonometer|refractokerat|lense|phaco|perimetry|eye-test|\boct\b|a\/b scan/i],
        ["Dermatology", /dermoscope|epiluminescence|uv cabinet/i],
        ["ENT", /\bent\b|otoscope|audiometer/i],
        ["Sterilization (CSSD)", /autoclave|steriliz|washer|rinser|water gun|packing device|storage, instrument/i],
        ["Neonatal & Maternity", /neonat|infant|foetal|fetal|phototherapy|bilirubin meter|breast pump|cribs|vacuum extractor|colposcopy|\/ldr/i],
        ["Physiotherapy", /therapy|physio|treadmill(?!.*ecg)|gym|exercis|exercise|eggsercizer|dumb|swiss ball|medicine ball|balance board|bars\b|wheel|wrislets|\btraction|cpm |massage|infra-red|high power laser/i],
        ["Radiology & Imaging", /x-?ray|c-?arm|radiograph|fluoroscop|ultrasound|\becho\b|densitometer|apron|\bmri\b|\bct scan/i],
        ["Cardiology & Neurology", /\becg\b|holter|\beeg\b|\bemg\b|pulmonary function/i],
        ["Laboratory & Blood Bank", /anal[iy][zs]|anayl|centri?f|centerf|microscop(?!.*surg)|pipette|tissue|cryostat|microtome|stainer|shaker|vorte|cogal|cogaul|extraction device|coagul|hba1c|d-dimar|\bpcr\b|bacteria|humalyte|biobase|blood (bank|refrig)|plasma|precision|scales, lab|water, bath|thermometer|roller, tubes|containment|stirrer|laboratory|blood gas|act machine/i],
        ["Surgery & Operating Room", /operating|surg|\bdrill\b|gypsum|tourniquet|instrument set|\bset\b.*|laminectomy|smoke evac|harmonic|an(a)?esthesia|suction|endoscop|broch?oscop|eswl/i],
        ["Critical Care & Monitoring", /ventilator|monitor|defibrillator|infusion|syringe pump|pacemaker|iabp|cpap|warmer|laryngoscope|reanimation|resuscitat|nebulizer|flowmeter|regulator|compression unit|dialysis|renal|glucomet|vien viewer|blunder|sphygmo/i]
    ];
    function deviceType(name) {
        var n = String(name || ""); if (/laryngoscope/i.test(n)) return "Critical Care & Monitoring";
        for (var i = 0; i < TYPES.length; i++) if (TYPES[i][1].test(n)) return TYPES[i][0];
        return "Other";
    }
    // مجموعات مرتبة بالأكثر، و«بلا تصنيف» آخر شي
    function groupFaults(list, by) {
        var last = by === "place" ? "No department" : "Other", map = {}, out = [];
        list.forEach(function (f) {
            var name = by === "place" ? String(f.location || "").replace(/\s+/g, " ").trim() || last : deviceType(f.device), k = name.toLowerCase();
            if (!map[k]) out.push(map[k] = { name: name, list: [] }); map[k].list.push(f);
        });
        return out.sort(function (a, b) { return (a.name === last) - (b.name === last) || b.list.length - a.list.length || a.name.localeCompare(b.name); });
    }
    // المنتظرة أول (الأقدم توصية)، وبعدها الواصلة (الأحدث وصولاً)
    function sortMaterials(list) { return list.slice().sort(function (a, b) { return !!a.arrived - !!b.arrived || (a.arrived ? (a.arrived < b.arrived ? 1 : a.arrived > b.arrived ? -1 : 0) : a.ordered < b.ordered ? -1 : a.ordered > b.ordered ? 1 : 0); }); }
    function daysBetween(a, b) { var f = function (d) { var p = d.split("-"); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }; return Math.round((f(b) - f(a)) / DAY); }
    var Calc = { sortMaterials: sortMaterials, daysBetween: daysBetween, deviceType: deviceType, groupFaults: groupFaults, device: device, same: same, find: find, group: group, faultStats: faultStats, duration: duration };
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
            var sub = [deviceType(r.name), r.brand, r.origin].filter(Boolean).join(" · ");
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
    function statList() { var d = new Date(), from = span === "month" ? +new Date(d.getFullYear(), d.getMonth(), 1) : span === "year" ? +new Date(d.getFullYear(), 0, 1) : 0; return medicalFaultsCache.filter(function (f) { return !from || !ms(f.createdAt) || ms(f.createdAt) >= from; }); }
    function drawStats() {
        var box = $("medicalStats"); if (!box || box.hidden) return;
        var s = faultStats(medicalFaultsCache, span, Date.now(), normalizeFaultStatus), inv = medicalInventoryState, max = Math.max.apply(null, s.months.map(function (m) { return m.n; }).concat(1));
        var tile = function (v, l, c) { return '<div class="ms-tile ' + (c || "") + '"><b>' + v + "</b><span>" + l + "</span></div>"; }, qty = function (r) { var n = parseFloat(String(r.qty).replace(/,/g, "")); return n > 0 ? n : 1; };
        var ready = inv.status === "ready", rec = ready ? inv.records.filter(function (r) { return !r.once && FAULT_DEVICE_SELECTOR_EXCLUDED_NAMES.indexOf(r.searchName) === -1; }) : [];
        box.innerHTML = '<div class="ms-head"><h3>Statistics</h3><div class="ms-seg" role="group" aria-label="Period">' + [["month", "This month"], ["year", "This year"], ["", "All time"]].map(function (x) { return '<button type="button" aria-pressed="' + (span === x[0]) + '" onclick="medicalStatsSpan(\'' + x[0] + "')\">" + x[1] + "</button>"; }).join("") + "</div></div>" +
            '<div class="ms-tiles">' + tile(s.total, "Faults") + tile(s.open, "Open", s.open ? "is-open" : "") + tile(s.done, "Completed", "is-done") + tile(s.total ? s.rate + "%" : "—", "Completion rate") + tile(duration(s.avg), "Average repair time") + "</div>" +
            (s.total ? '<div class="ms-boxes">' + bars("Devices with most faults", s.devices, "") + bars("Faults by device type", group(statList(), function (f) { return deviceType(f.device); }), "") + bars("Faults by department", s.places, "No location recorded.") + bars("Faults by brand", s.brands, "No brand recorded.") +
                '<section class="ms-box"><h4>Faults, last 6 months</h4><div class="ms-months">' + s.months.map(function (m) { return "<div><b>" + m.n + '</b><i style="height:' + Math.round(m.n / max * 74 + 2) + 'px"></i><span>' + new Date(m.at).toLocaleString("en", { month: "short" }) + "</span></div>"; }).join("") + "</div></section>" +
                (s.waiting.length ? '<section class="ms-box"><h4>Longest open</h4>' + s.waiting.slice(0, 6).map(function (w) { return '<button type="button" class="ms-wait" onclick="scrollToFaultCard(\'' + esc(w.id) + "')\"><span>" + esc(w.device || "Unnamed device") + "<small>" + esc(w.ticket || "") + "</small></span><b>" + (w.days === 0 ? "Today" : w.days === 1 ? "1 day" : w.days + " days") + "</b></button>"; }).join("") + "</section>" : "") + "</div>" : '<p class="ms-none">No faults recorded in this period.</p>') +
            '<div class="ms-head"><h3>Device inventory</h3></div>' + (ready ? '<div class="ms-tiles">' + tile(rec.length, "Inventory lines") + tile(rec.reduce(function (n, r) { return n + qty(r); }, 0).toLocaleString("en-US"), "Total quantity") + tile(group(rec, function (r) { return r.brand; }).length, "Brands") + "</div>" + '<div class="ms-boxes">' + bars("Quantity by device type", group(rec, function (r) { return deviceType(r.name); }, qty), "") + bars("Quantity by brand", group(rec, function (r) { return r.brand; }, qty), "") + bars("Quantity by country", group(rec, function (r) { return COUNTRY[r.searchOrigin] || r.origin; }, qty), "") + "</div>" : '<p class="ms-none">' + (inv.status === "error" ? "Could not load the Excel inventory." : "Loading inventory...") + "</p>");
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

    // ---------- 4) تصنيف قائمة الأعطال ----------
    var by = "type", shut = {}; try { by = localStorage.getItem("medGroupBy") || by; } catch (e) {}
    function groupBar() {
        var box = $("pendingFaults"); if (!box) return;
        var bar = $("mgBar"); if (!bar) { box.insertAdjacentHTML("beforebegin", '<div id="mgBar" class="mg-bar"><span>Classify by</span><div class="ms-seg" role="group" aria-label="Classify by"></div></div>'); bar = $("mgBar"); }
        bar.querySelector(".ms-seg").innerHTML = [["type", "Device type"], ["place", "Department"], ["none", "None"]].map(function (x) { return '<button type="button" aria-pressed="' + (by === x[0]) + '" onclick="medicalGroupBy(\'' + x[0] + "')\">" + x[1] + "</button>"; }).join("");
    }
    root.medicalGroupBy = function (v) { by = v; shut = {}; try { localStorage.setItem("medGroupBy", v); } catch (e) {} renderFaultsLists(); };
    function groupHTML(list, card, side) {
        groupBar(); if (by === "none") return list.map(card).join("");
        return groupFaults(list, by).map(function (g) { var k = side + "|" + g.name; return '<details class="mg-group"' + (shut[k] ? "" : " open") + ' data-g="' + esc(k) + '"><summary><b>' + esc(g.name) + "</b><i>" + g.list.length + '</i></summary><div class="requests-grid">' + g.list.map(card).join("") + "</div></details>"; }).join("");
    }
    // جرد الأجهزة: قائمة اختيار النوع، والجدول مقسم بعناوين الأنواع
    var invType = "";
    function invRows(list, row, total) {
        var G = groupFaults(list.map(function (r) { return { device: r.name, r: r }; }), "type"), all = groupFaults(total.map(function (r) { return { device: r.name }; }), "type"), tb = document.querySelector("#deviceInventoryPage .inventory-toolbar"), s = $("mgInv");
        if (!s && tb) { tb.insertAdjacentHTML("afterbegin", '<select id="mgInv" class="inventory-btn" aria-label="Device type"></select>'); s = $("mgInv"); s.onchange = function () { invType = s.value; renderMedicalInventory(); }; }
        if (s) { s.innerHTML = '<option value="">All types (' + total.length + ")</option>" + all.map(function (g) { return '<option value="' + esc(g.name) + '">' + esc(g.name) + " (" + g.list.length + ")</option>"; }).join(""); s.value = invType; }
        if (invType) G = G.filter(function (g) { return g.name === invType; });
        var n = 0, html = G.map(function (g) { return '<tr class="mg-row"><th colspan="5" scope="colgroup">' + esc(g.name) + "<i>" + g.list.length + "</i></th></tr>" + g.list.map(function (x) { return row(x.r, n++); }).join(""); }).join("");
        return { html: html, n: n };
    }
    document.addEventListener("toggle", function (e) { if (e.target.dataset && e.target.dataset.g) shut[e.target.dataset.g] = !e.target.open; }, true);

    // ---------- 5) المواد المطلوبة ----------
    var MAT = "medical_device_maintenance", mats = [], picked = [], editing = null, matOpen = false, matBusy = false;
    function today() { var d = new Date(), z = function (n) { return String(n).padStart(2, "0"); }; return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()); }
    function dmy(d) { return d ? d.split("-").reverse().join("/") : ""; }
    function may(a) { return !root.permCan || root.permCan("medical", a); }
    function me() { var v = (root.permDisplayName && root.permDisplayName()) || ""; return root.permPersonName ? root.permPersonName(v) : v; }
    function note(a, t) { try { root.ActivityLog.log("medical", a, t); } catch (e) {} }
    function key(x) { return (x.n + "|" + x.b).toLowerCase(); }
    async function loadMaterials() {
        var db = getFirestoreDB(); if (!db) return;
        try { var fs = await import(FS), s = await fs.getDocs(fs.query(fs.collection(db, MAT), fs.where("kind", "==", "material"))); mats = []; s.forEach(function (d) { mats.push(Object.assign({}, d.data(), { id: d.id })); }); drawMaterials(); }
        catch (e) { console.error("materials", e); }
    }
    function drawMaterials() {
        var box = $("medicalMaterials"); if (!box) return; box.hidden = !mats.length; if (!mats.length) return;
        var w = mats.filter(function (m) { return !m.arrived; }).length;
        box.innerHTML = '<details' + (matOpen ? " open" : "") + '><summary><b>📦 Materials</b><span>' + w + " waiting · " + (mats.length - w) + ' arrived</span></summary><div class="mm-list">' + sortMaterials(mats).map(function (m) {
            var n = daysBetween(m.ordered, m.arrived || today());
            return '<article class="mm-item' + (m.arrived ? " is-in" : "") + '"><div class="mm-main"><b>' + esc(m.name) + (m.qty ? ' <i>× ' + esc(m.qty) + "</i>" : "") + '</b><div class="mm-tags">' + (m.any ? "<span>Any device</span>" : "") + (m.devices || []).map(function (d) { return "<span>" + esc(d.n) + (d.b ? " · " + esc(d.b) : "") + "</span>"; }).join("") + "</div>" + (m.notes ? "<p>" + esc(m.notes) + "</p>" : "") +
                '</div><dl><div><dt>Ordered</dt><dd>' + dmy(m.ordered) + "</dd></div><div><dt>Arrived</dt><dd>" + (m.arrived ? dmy(m.arrived) : "Waiting" + (n > 0 ? ", " + n + (n === 1 ? " day" : " days") : "")) + '</dd></div></dl><div class="mm-acts">' +
                (may("edit") ? (m.arrived ? "" : '<button type="button" class="is-main" onclick="materialArrived(\'' + esc(m.id) + "')\">Mark as Arrived</button>") + '<button type="button" onclick="openMaterialForm(\'' + esc(m.id) + "')\">Edit</button>" : "") + "</div></article>";
        }).join("") + "</div></details>";
        box.firstChild.addEventListener("toggle", function () { matOpen = this.open; });
    }
    root.materialArrived = async function (id) {
        var m = mats.find(function (x) { return x.id === id; }); if (!m || !requireLoginForWrite(function () { root.materialArrived(id); }, "medical", "edit")) return;
        try { var fs = await import(FS), d = today(); await fs.updateDoc(fs.doc(getFirestoreDB(), MAT, id), { arrived: d, updatedAt: fs.serverTimestamp() }); m.arrived = d; matOpen = true; drawMaterials(); showMessage("Material arrived on " + dmy(d) + "."); note("edit", "وصلت مادة: " + m.name); }
        catch (e) { console.error(e); showMessage("Could not save. Please try again.", "error"); }
    };
    function matForm() {
        var d = $("mmForm"); if (d) return d;
        document.body.insertAdjacentHTML("beforeend", '<dialog id="mmForm" dir="ltr" aria-labelledby="mmT"><form novalidate><h3 id="mmT"></h3>' +
            '<label><span>Material <i>*</i></span><input id="mmName" maxlength="200" autocomplete="off" dir="auto"></label>' +
            '<div><label>Quantity<input id="mmQty" maxlength="30" autocomplete="off"></label><label><span>Order Date <i>*</i></span><input id="mmDate" type="date"></label></div>' +
            '<label class="md-keep"><input type="checkbox" id="mmAny"><span>For any device<small>General material, not tied to one device.</small></span></label>' +
            '<section id="mmDev"><label>Devices (choose one or more)<input id="mmFind" autocomplete="off" placeholder="Search device, brand or type..." dir="auto"></label><div id="mmPick" class="mm-tags"></div><div id="mmList"></div></section>' +
            '<label>Notes<input id="mmNotes" maxlength="300" autocomplete="off" dir="auto"></label>' +
            '<div id="mmArr"><label class="md-keep"><input type="checkbox" id="mmIn"><span>Arrived</span></label><label id="mmInL">Arrival Date<input id="mmInD" type="date"></label></div>' +
            '<p id="mmErr" role="alert"></p><div class="md-acts"><button type="submit" id="mmOk">Save</button><button type="button" id="mmNo">Cancel</button></div><button type="button" id="mmDel" class="mm-del">Delete Material</button></form></dialog>');
        d = $("mmForm"); $("mmNo").onclick = function () { d.close(); }; $("mmAny").onchange = matSync; $("mmFind").oninput = matList; $("mmDel").onclick = matDelete;
        $("mmIn").onchange = function () { if (this.checked && !$("mmInD").value) $("mmInD").value = today(); matSync(); };
        $("mmFind").addEventListener("keydown", function (e) { if (e.key === "Enter") e.preventDefault(); });
        d.addEventListener("click", function (e) {
            var b = e.target.closest("[data-dev],[data-rm],[data-own]"); if (!b) return;
            if (b.dataset.rm) picked = picked.filter(function (x) { return key(x) !== b.dataset.rm; });
            else { var r = b.dataset.dev ? medicalInventoryState.records.find(function (x) { return x.id === b.dataset.dev; }) : null, x = r ? { n: r.name, b: r.brand || "" } : { n: $("mmFind").value.replace(/\s+/g, " ").trim(), b: "" }, has = picked.some(function (y) { return key(y) === key(x); });
                picked = has ? picked.filter(function (y) { return key(y) !== key(x); }) : picked.concat(x); if (!r) $("mmFind").value = ""; }
            $("mmErr").textContent = ""; matList();
        });
        d.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); matSave(); });
        return d;
    }
    function matSync() { $("mmDev").hidden = $("mmAny").checked; $("mmInL").hidden = !$("mmIn").checked; }
    function matList() {
        var q = $("mmFind").value.trim(), st = medicalInventoryState, seen = {}, top = $("mmList").scrollTop;
        $("mmPick").innerHTML = picked.map(function (x) { return '<button type="button" data-rm="' + esc(key(x)) + '" aria-label="Remove ' + esc(x.n) + '">' + esc(x.n) + (x.b ? " · " + esc(x.b) : "") + " ×</button>"; }).join("");
        if (st.status !== "ready") { $("mmList").innerHTML = "<p>Loading the device list...</p>"; return; }
        var l = find(st.records.filter(function (r) { return !r.once; }), q, function (r, w) { return matchesMedicalInventoryQuery(r, w) || deviceType(r.name).toLowerCase().indexOf(w.toLowerCase()) !== -1; }).filter(function (r) { var k = key({ n: r.name, b: r.brand || "" }); return seen[k] ? false : (seen[k] = true); }).sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }); });
        $("mmList").innerHTML = l.map(function (r) { var on = picked.some(function (x) { return key(x) === key({ n: r.name, b: r.brand || "" }); }); return '<button type="button" data-dev="' + esc(r.id) + '" aria-pressed="' + on + '"><i>' + (on ? "✓" : "") + "</i><span><b>" + esc(r.name) + "</b><small>" + esc([deviceType(r.name), r.brand].filter(Boolean).join(" · ")) + "</small></span></button>"; }).join("") + (q ? '<button type="button" data-own="1" class="mm-own">+ Use “' + esc(q) + "”</button>" : "");
        $("mmList").scrollTop = top;
    }
    root.openMaterialForm = function (id) {
        if (!requireLoginForWrite(function () { root.openMaterialForm(id); }, "medical", id ? "edit" : "add")) return;
        var m = editing = id ? mats.find(function (x) { return x.id === id; }) || null : null, d = matForm(), st = medicalInventoryState; d.querySelector("form").reset();
        $("mmT").textContent = m ? "Edit Material" : "Add Materials"; $("mmErr").textContent = ""; $("mmDate").max = $("mmInD").max = today();
        $("mmName").value = m ? m.name : ""; $("mmQty").value = m ? m.qty : ""; $("mmDate").value = m ? m.ordered : today(); $("mmNotes").value = m ? m.notes : ""; $("mmAny").checked = !!(m && m.any); $("mmIn").checked = !!(m && m.arrived); $("mmInD").value = m ? m.arrived : "";
        $("mmArr").hidden = !m; $("mmDel").hidden = !m || !may("delete"); picked = m ? (m.devices || []).slice() : [];
        matSync(); matList(); d.showModal(); d.scrollTop = 0; if (!m) $("mmName").focus();
        if (st.status !== "ready") { onMedicalInventoryReady(matList); if (st.status === "idle") loadMedicalInventory(false); }
    };
    async function matSave() {
        if (matBusy) return; var c = function (i) { return $(i).value.replace(/\s+/g, " ").trim(); }, er = function (t, i) { $("mmErr").textContent = t; if (i) $(i).focus(); };
        var v = { kind: "material", name: c("mmName"), qty: c("mmQty"), any: $("mmAny").checked, devices: $("mmAny").checked ? [] : picked, ordered: $("mmDate").value, arrived: editing && $("mmIn").checked ? $("mmInD").value : "", notes: c("mmNotes") };
        if (!v.name) return er("Material is required.", "mmName"); if (!v.ordered || v.ordered > today()) return er("Choose a valid order date, up to today.", "mmDate");
        if (!v.any && !v.devices.length) return er("Choose at least one device, or turn on “For any device”.");
        if (editing && $("mmIn").checked && (!v.arrived || v.arrived < v.ordered || v.arrived > today())) return er("Arrival date must be between the order date and today.", "mmInD");
        matBusy = true; $("mmOk").disabled = true;
        try {
            var fs = await import(FS), db = getFirestoreDB();
            if (editing) { await fs.updateDoc(fs.doc(db, MAT, editing.id), Object.assign({ updatedAt: fs.serverTimestamp() }, v)); Object.assign(editing, v); }
            else { v.by = me(); var ref = await fs.addDoc(fs.collection(db, MAT), Object.assign({ createdAt: fs.serverTimestamp() }, v)); mats.push(Object.assign({ id: ref.id }, v)); }
            note(editing ? "edit" : "add", "مادة مطلوبة: " + v.name); matOpen = true; drawMaterials(); $("mmForm").close(); showMessage("Material saved."); $("medicalMaterials").scrollIntoView({ behavior: "smooth", block: "start" });
        } catch (e) { console.error(e); er("Could not save the material. Please try again."); }
        finally { matBusy = false; $("mmOk").disabled = false; }
    }
    async function matDelete() {
        var m = editing; if (!m || !requireLoginForWrite(null, "medical", "delete") || !root.confirm('Delete "' + m.name + '"?')) return;
        try { var fs = await import(FS); await fs.deleteDoc(fs.doc(getFirestoreDB(), MAT, m.id)); mats = mats.filter(function (x) { return x !== m; }); drawMaterials(); $("mmForm").close(); showMessage("Material deleted."); note("delete", "مادة مطلوبة: " + m.name); }
        catch (e) { console.error(e); $("mmErr").textContent = "Could not delete the material. Please try again."; }
    }

    // ---------- 6) تعديل عطل مسجل ----------
    var fid = "", fBusy = false;
    function faultDialog() {
        var d = $("mfForm"); if (d) return d;
        var sel = function (id, l) { return '<select id="' + id + '">' + l.map(function (x) { return '<option value="' + x[0] + '">' + x[1] + "</option>"; }).join("") + "</select>"; };
        document.body.insertAdjacentHTML("beforeend", '<dialog id="mfForm" dir="ltr" aria-labelledby="mfT"><form novalidate><h3 id="mfT">Edit Fault</h3>' +
            '<div><label>Status' + sel("mfStatus", [["NEW", "New"], ["IN PROGRESS", "In Progress"], ["AWAITING PARTS", "Awaiting Parts"], ["COMPLETE", "Complete"]]) + "</label><label>Priority" + sel("mfPriority", [["CRITICAL", "Critical"], ["HIGH", "High"], ["MEDIUM", "Medium"], ["LOW", "Low"]]) + "</label></div>" +
            '<label><span>Device Name <i>*</i></span><input id="mfDevice" list="mfDevs" maxlength="200" autocomplete="off"></label><datalist id="mfDevs"></datalist>' +
            '<div><label>Brand<input id="mfBrand" maxlength="100" autocomplete="off"></label><label>Country of Origin<input id="mfOrigin" maxlength="100" autocomplete="off"></label></div>' +
            '<div><label>Department<input id="mfPlace" list="mfPlaces" maxlength="100" autocomplete="off"></label><label>Serial Number<input id="mfSerial" maxlength="100" autocomplete="off"></label></div><datalist id="mfPlaces"></datalist>' +
            '<label>Reported By<input id="mfBy" maxlength="100" autocomplete="off" dir="auto"></label><label><span>Fault Description <i>*</i></span><textarea id="mfDesc" rows="4" maxlength="2000" dir="auto"></textarea></label>' +
            '<p id="mfErr" role="alert"></p><div class="md-acts"><button type="submit" id="mfOk">Save</button><button type="button" id="mfNo">Cancel</button></div></form></dialog>');
        d = $("mfForm"); $("mfNo").onclick = function () { d.close(); };
        // اختيار جهاز من الجرد يملي الماركة والمنشأ
        $("mfDevice").addEventListener("change", function () { var n = normalizeMedicalText(this.value), r = medicalInventoryState.records.find(function (x) { return x.searchName === n; }); if (r) { $("mfBrand").value = r.brand; $("mfOrigin").value = r.origin; } });
        d.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); faultSave(); });
        return d;
    }
    function options(list) { var s = {}; return list.filter(function (x) { x = String(x || "").trim().toLowerCase(); return x && !s[x] && (s[x] = 1); }).map(function (x) { return '<option value="' + esc(x) + '">'; }).join(""); }
    root.editMedicalFault = function (id) {
        if (!requireLoginForWrite(function () { root.editMedicalFault(id); }, "medical", "edit")) return;
        var f = medicalFaultsCache.find(function (x) { return x.id === id; }); if (!f) return;
        var d = faultDialog(), devs = function () { $("mfDevs").innerHTML = options(medicalInventoryState.records.map(function (r) { return r.name; })); }; fid = id; $("mfErr").textContent = "";
        $("mfT").textContent = "Edit Fault " + (f.ticketID || ""); $("mfStatus").value = normalizeFaultStatus(f.status); $("mfPriority").value = normalizeFaultPriority(f.priority);
        [["mfDevice", "device"], ["mfBrand", "brand"], ["mfOrigin", "origin"], ["mfPlace", "location"], ["mfSerial", "serial"], ["mfBy", "reportedBy"], ["mfDesc", "description"]].forEach(function (x) { $(x[0]).value = f[x[1]] || ""; });
        $("mfPlaces").innerHTML = options(DEFAULT_MEDICAL_LOCATIONS.concat(faultLocationsCache, medicalFaultsCache.map(function (x) { return x.location; }))); devs();
        if (medicalInventoryState.status !== "ready") { onMedicalInventoryReady(devs); if (medicalInventoryState.status === "idle") loadMedicalInventory(false); }
        d.showModal(); d.scrollTop = 0;
    };
    async function faultSave() {
        if (fBusy) return; var f = medicalFaultsCache.find(function (x) { return x.id === fid; }), t = function (i) { return $(i).value.trim(); }, er = function (m, i) { $("mfErr").textContent = m; if (i) $(i).focus(); };
        var v = { status: t("mfStatus"), priority: t("mfPriority"), device: t("mfDevice"), brand: t("mfBrand"), origin: t("mfOrigin"), location: t("mfPlace"), serial: t("mfSerial"), reportedBy: t("mfBy"), description: t("mfDesc") };
        if (!v.device) return er("Device Name is required.", "mfDevice"); if (!v.description) return er("Fault Description is required.", "mfDesc"); if (!v.status || !v.priority) return er("Choose the status and priority.", v.status ? "mfPriority" : "mfStatus");
        fBusy = true; $("mfOk").disabled = true;
        try {
            var fs = await import(FS), was = f && normalizeFaultStatus(f.status) === "COMPLETE"; v.updatedAt = fs.serverTimestamp();
            if (v.status === "COMPLETE" && !was) v.completedAt = fs.serverTimestamp(); else if (v.status !== "COMPLETE") v.completedAt = null;
            await fs.updateDoc(fs.doc(getFirestoreDB(), MEDICAL_FAULTS_COLLECTION, fid), v); $("mfForm").close(); showMessage("Fault updated."); note("edit", "عطل جهاز طبي: " + v.device); await getMedicalFaults();
        } catch (e) { console.error(e); er("Could not save the changes. Please try again."); }
        finally { fBusy = false; $("mfOk").disabled = false; }
    }

    // ---------- 7) سلة المهملات: العطل المحذوف يبقى 30 يوم وبعدها ينمسح نهائياً ----------
    var KEEP = 30, purged = {};
    function trashLeft(at, now) { return Math.max(0, KEEP - Math.floor((now - at) / DAY)); }
    function drawTrash() {
        var box = $("medicalTrash"); if (!box) return; var now = Date.now(), old = medicalFaultsTrash.filter(function (f) { return now - f.deletedAt >= KEEP * DAY; });
        if (old.length && may("delete")) old.forEach(function (f) { if (!purged[f.id]) { purged[f.id] = 1; import(FS).then(function (fs) { return fs.deleteDoc(fs.doc(getFirestoreDB(), MEDICAL_FAULTS_COLLECTION, f.id)); }).catch(function (e) { console.warn("trash", e); }); } });
        var l = medicalFaultsTrash.filter(function (f) { return old.indexOf(f) === -1; }).sort(function (a, b) { return b.deletedAt - a.deletedAt; }), was = box.querySelector("details");
        box.hidden = !l.length || !may("delete"); if (box.hidden) { box.innerHTML = ""; return; }
        box.innerHTML = '<details class="mt"' + (was && was.open ? " open" : "") + "><summary><b>🗑️ Trash</b><span>" + l.length + (l.length === 1 ? " fault" : " faults") + ", deleted permanently after 30 days</span></summary>" + l.map(function (f) {
            var n = trashLeft(f.deletedAt, now), d = new Date(f.deletedAt);
            return '<div class="mt-row"><div><b>' + esc(f.device || "Unnamed device") + "</b><small>" + esc([f.ticketID, "Deleted " + d.toLocaleDateString("en-GB"), f.deletedBy && "by " + f.deletedBy, n + (n === 1 ? " day left" : " days left")].filter(Boolean).join(" · ")) + '</small><p dir="auto">' + esc(f.description || "") + '</p></div><button type="button" onclick="medicalTrash(\'' + esc(f.id) + "',1)\">Restore</button><button type=\"button\" class=\"is-del\" onclick=\"medicalTrash('" + esc(f.id) + "',0)\">Delete Now</button></div>";
        }).join("") + "</details>";
    }
    root.medicalTrash = async function (id, back) {
        var f = medicalFaultsTrash.find(function (x) { return x.id === id; }); if (!f || !requireLoginForWrite(null, "medical", "delete")) return;
        if (!back && !root.confirm("Delete this fault permanently? It cannot be restored.")) return;
        try {
            var fs = await import(FS), ref = fs.doc(getFirestoreDB(), MEDICAL_FAULTS_COLLECTION, id);
            if (back) await fs.updateDoc(ref, { deletedAt: fs.deleteField(), deletedBy: fs.deleteField() }); else await fs.deleteDoc(ref);
            showMessage(back ? "Fault restored." : "Fault deleted permanently."); note(back ? "edit" : "delete", (back ? "استرجاع عطل: " : "مسح عطل نهائياً: ") + f.device); await getMedicalFaults();
        } catch (e) { console.error(e); showMessage("Could not complete this. Please try again.", "error"); }
    };

    root.MedicalUI = { trash: drawTrash, loadMaterials: loadMaterials, invRows: invRows, clearType: function () { invType = ""; }, groupHTML: groupHTML, deviceType: deviceType, sync: sync, stats: drawStats, loadDevices: loadDevices, rowTools: rowTools };
    if (medicalInventoryState.status === "ready") { renderMedicalInventory(); loadDevices(); }
    if (medicalFaultsCache.length) renderFaultsLists();
    drawTrash();
    mountPicker();
    if ($("medicalDevicesPage") && $("medicalDevicesPage").offsetParent) loadMaterials();
})(typeof window !== "undefined" ? window : this);
