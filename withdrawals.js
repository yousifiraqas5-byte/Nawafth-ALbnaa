/* ============================================================
 * withdrawals.js — «سحب مواد» ضمن المخازن: إيداع المواد وسحبها ومنو استلمها
 * المجموعة في Firestore: company_withdrawals — وثيقة لكل حركة (وصل):
 *   { kind: "in" إيداع (دخلت للمخزن) | "take" سحب (طلعت لشخص أو جهة؛ القيمة القديمة "give" تُعامل كسحب),
 *     date: "YYYY-MM-DD", receiver (الشخص المستلم), dest, ref, note, items: [{ name, qty, unit }],
 *     time (HH:MM), store: المخزن اللي طلعت منه أو دخلت إله، createdBy, createdAt, updatedBy, updatedAt }
 * رصيد المادة = الإيداع − السحب (كل الفترات)، ويظهر فقط لمادة لها إيداع.
 * «سحب مواد» هو السجل العام لكل المخازن، وصفحة كل مخزن (wdOpenStore) تعرض مواده وحركاته فقط من نفس السجل (الحقل store).
 * حركات المخازن القديمة (مجموعة materials) تُعرض معها بلا نقل ولا تعديل: معرّفها هنا "m:" + معرّف الوثيقة.
 * الدوال النقية في WithdrawCalc:  node tests/withdrawals.test.js
 * ============================================================ */
(function (root) {
    "use strict";

    // ---------- الحسابات (بلا DOM ولا Firebase) ----------
    function norm(t) {
        return String(t == null ? "" : t).trim().toLowerCase().replace(/\s+/g, " ").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[\u064B-\u0652]/g, "");
    }
    // رقم موجب من نص (أرقام عربية، وفاصلة آلاف مثل 1,000)، وإلا null
    function parseQty(raw) {
        var t = String(raw == null ? "" : raw).trim()
            .replace(/[٠-٩]/g, function (c) { return c.charCodeAt(0) - 0x0660; }).replace(/[۰-۹]/g, function (c) { return c.charCodeAt(0) - 0x06F0; })
            .replace(/٫/g, ".").replace(/[٬،]/g, ",");
        if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
        if (!/^\d*\.?\d+$/.test(t)) return null;
        var n = Math.round(parseFloat(t) * 1000) / 1000;
        return n > 0 && isFinite(n) ? n : null;
    }
    function ms(r) { var c = r.createdAt; return !c ? 0 : typeof c.toMillis === "function" ? c.toMillis() : +new Date(c); }
    // أوقات رسائل كروب الواتساب للحركات اللي انضافت منه
    var WA_TIME = { "wa-20261226-1": "12:08", "wa-20261226-5": "12:08", "wa-20261226-2": "12:16", "wa-20261226-3": "12:17", "wa-20261226-4": "12:18", "wa-20261226-6": "12:40", "wa-20261226-7": "13:04" };
    // وقت الحركة HH:MM: المكتوب، وإلا وقت التسجيل إذا انسجلت بنفس يومها، وإلا فارغ
    function timeOf(r) {
        if (r.time || WA_TIME[r.id]) return r.time || WA_TIME[r.id];
        var t = ms(r); if (!t) return "";
        var d = new Date(t), z = function (n) { return String(n).padStart(2, "0"); };
        return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()) === r.date ? z(d.getHours()) + ":" + z(d.getMinutes()) : "";
    }
    function time12(t) { if (!t) return ""; var h = +t.slice(0, 2); return (h % 12 || 12) + ":" + t.slice(3) + (h < 12 ? " ص" : " م"); }
    function sortRows(rows) {
        return rows.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (timeOf(b) || "99").localeCompare(timeOf(a) || "99") || ms(b) - ms(a); });
    }
    function isIn(r) { return r.kind === "in"; }
    // f: { month: "YYYY-MM" أو "" للكل, kind: "in" | "take" | "", q: نص البحث }
    function filterRows(rows, f) {
        var q = norm(f.q);
        return sortRows(rows.filter(function (r) {
            if (f.month && r.date.slice(0, 7) !== f.month) return false;
            if (f.kind && isIn(r) !== (f.kind === "in")) return false;
            return !q || norm([r.receiver, r.dest, r.store, r.ref, r.note].concat(r.items.map(function (i) { return i.name; })).join(" ")).indexOf(q) !== -1;
        }));
    }
    function r3(n) { return Math.round(n * 1000) / 1000; }
    function itemKey(i) { return norm(i.name) + "|" + norm(i.unit); }
    // لكل مادة: الإيداع والسحب والرصيد. المادة بوحدتين مختلفتين تبقى سطرين لأن الكميات لا تُجمع.
    function byItem(rows, q) {
        var map = {}; q = norm(q);
        sortRows(rows).forEach(function (r) {
            r.items.forEach(function (i) {
                var k = itemKey(i), g = isIn(r);
                var x = map[k] || (map[k] = { key: k, name: i.name, unit: i.unit, ins: 0, outs: 0, left: null, last: r.date, moves: [], stores: [] });
                if (g) x.ins = r3(x.ins + i.qty); else x.outs = r3(x.outs + i.qty);
                x.left = x.ins ? r3(x.ins - x.outs) : null;
                // المخازن اللي تحركت منها المادة؛ حركة بلا مخزن مكتوب اسمها فارغ
                var sn = String(r.store || "").trim(), so = x.stores.find(function (y) { return norm(y.name) === norm(sn); });
                if (!so) x.stores.push(so = { name: sn, ins: 0, outs: 0 });
                if (g) so.ins = r3(so.ins + i.qty); else so.outs = r3(so.outs + i.qty);
                x.moves.push({ in: g, date: r.date, qty: i.qty, receiver: r.receiver, dest: r.dest, time: timeOf(r), note: r.note, store: r.store });
            });
        });
        return Object.keys(map).map(function (k) { return map[k]; })
            .filter(function (x) { return !q || norm(x.name).indexOf(q) !== -1; })
            .sort(function (a, b) { return a.last < b.last ? 1 : a.last > b.last ? -1 : b.moves.length - a.moves.length; });
    }
    // أصناف تبويب «المواد»: الصنف من اسم المادة (بلا خزن)، وأول قاعدة تطابق هي المعتمدة. مادة ما انعرفت تروح «أخرى»؛ أضف كلمتها هنا
    var CATS = [
        ["bags", "أكياس نفايات", /نفايات|^اكياس|^كيس/],
        ["safe", "كفوف وكمامات", /كفوف|كمام|قفاز|خوذ|نظارات|بدله/],
        ["paint", "صبغ ولوازمه", /صبغ|كاغد|تيب ورقي|معجون|تنر/],
        ["water", "صحيات", /شطاف|زاوي|حنفي|خلاط|سيفون|مغسل|مرحاض|طواف|صونده|انبوب|بوري/],
        ["office", "قرطاسية وحاسبات", /طابع|ورق|كابس|حبر|قلم|اقلام|دفتر|فايل|حاسب|ماوس|كيبورد/],
        ["clean", "تنظيف", /مسح|ماسح|قاصر|زاهي|مواعين|بخاخ جام|خاولي|كلينكس|مناديل|صابون|معقم|ديتول|مكنس|منظف/],
        ["build", "بناء وإنشاء", /بورسلين|سيراميك|كاشي|سيلكون|سمنت|رمل|جص|بورك|طابوق|شيش/],
        ["elec", "كهربائيات", /كهرب|كيبل|واير|لمب|كلوب|انار|سويج|قاطع|بطاري/],
        ["mech", "عدد وميكانيك", /بولبرن|جوي|قرص|دهن|زيت|فلتر|قايش|برغي|براغي|صامول|واشر|ماطور|مضخ|فرشه سيم|مفك|درنفيس|سبان|مطرق|دريل/],
        ["", "أخرى", /^/]
    ];
    function catOf(name) { var n = norm(name); return CATS.find(function (c) { return c[2].test(n); })[0]; }
    // مثل المطبخ: [{ c, name, list }] بترتيب CATS وبلا الأصناف الفارغة، والأكثر سحباً أولاً
    function byCat(items) {
        return CATS.map(function (c) { return { c: c[0], name: c[1], list: items.filter(function (x) { return catOf(x.name) === c[0]; }).sort(function (a, b) { return b.outs - a.outs; }) }; }).filter(function (g) { return g.list.length; });
    }
    // الرصيد الحالي لكل مادة لها إيداع، مع استثناء حركة قيد التعديل
    function leftMap(rows, exceptId) {
        var out = {};
        byItem(rows.filter(function (r) { return r.id !== exceptId; })).forEach(function (x) { if (x.left !== null) out[x.key] = x.left; });
        return out;
    }
    function sameTime(rows) {
        var ins = rows.filter(isIn), outs = rows.filter(function (r) { return !isIn(r); }), list = [];
        function shares(a, b) { return a.items.some(function (i) { return b.items.some(function (j) { return itemKey(i) === itemKey(j); }); }); }
        ins.forEach(function (g, n) {
            list.push(g);
            outs = outs.filter(function (r) {
                if (!shares(r, g) || ins.slice(n + 1).some(function (x) { return shares(r, x); })) return true;
                list.push(r); return false;
            });
        });
        return list.concat(outs);
    }
    // حركات كل يوم مع بعضها: اليوم الأحدث أولاً، وداخل اليوم حسب الوقت من الأقدم (الجدول يعكسها فيعرض آخر وقت أولاً). بنفس الوقت: الإيداع وتحته سحوبات مادته، ثم الباقي
    function byDay(rows) {
        var out = [];
        sortRows(rows).forEach(function (r) {
            var d = out[out.length - 1];
            if (!d || d.date !== r.date) out.push(d = { date: r.date, rows: [] });
            d.rows.unshift(r);
        });
        out.forEach(function (d) {
            var groups = [];
            d.rows.forEach(function (r) { var t = timeOf(r), g = groups[groups.length - 1]; if (g && g.t === t) g.rows.push(r); else groups.push({ t: t, rows: [r] }); });
            d.rows = groups.reduce(function (all, g) { return all.concat(sameTime(g.rows)); }, []);
        });
        return out;
    }
    // رصيد كل مادة بعد كل حركة: { "id|ترتيب المادة": الرصيد }. قبل أول إيداع ما إلها رصيد.
    function afterMap(rows) {
        var sum = {}, has = {}, out = {};
        byDay(rows).reverse().forEach(function (d) {
            d.rows.forEach(function (r) {
                r.items.forEach(function (i, n) {
                    var k = itemKey(i);
                    if (isIn(r)) has[k] = true;
                    sum[k] = r3((sum[k] || 0) + (isIn(r) ? i.qty : -i.qty));
                    if (has[k]) out[r.id + "|" + n] = sum[k];
                });
            });
        });
        return out;
    }
    // إحصائيات السحب: عدد السحوبات، والمواد حسب مرات السحب مع مجموع كميتها، والمستلمين
    function stats(rows) {
        var outs = rows.filter(function (r) { return !isIn(r); }), it = {}, who = {}, desc = function (o) { return Object.keys(o).map(function (k) { return o[k]; }).sort(function (a, b) { return b.times - a.times || (b.qty || 0) - (a.qty || 0); }); };
        outs.forEach(function (r) {
            r.items.forEach(function (i) { var k = itemKey(i), x = it[k] || (it[k] = { name: i.name, unit: i.unit, times: 0, qty: 0 }); x.times++; x.qty = r3(x.qty + i.qty); });
            if (r.receiver) { var w = norm(r.receiver), p = who[w] || (who[w] = { name: r.receiver, times: 0 }); p.times++; }
        });
        return { count: outs.length, items: desc(it), people: desc(who) };
    }
    // حركات مخزن واحد؛ store فارغ = كل المخازن
    function ofStore(rows, store) { var k = norm(store); return k ? rows.filter(function (r) { return norm(r.store) === k; }) : rows; }
    // وثيقة قديمة من materials ← حركة بنفس شكل السجل، أو null إذا ناقصة
    function fromMaterial(id, m, store) {
        var qty = Math.round(parseFloat(m.quantity) * 1000) / 1000, t = ms(m), date = m.actionDate;
        if (!date && t) { var d = new Date(t), z = function (n) { return String(n).padStart(2, "0"); }; date = d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()); }
        if (!store || !(qty > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return null;
        return { id: "m:" + id, old: true, kind: m.actionType === "withdraw" ? "take" : "in", date: date, receiver: "", dest: "", store: store, ref: "", note: m.notes || "", createdAt: m.createdAt, items: [{ name: String(m.item || "").trim(), qty: qty, unit: String(m.unit || "").trim() }] };
    }
    var Calc = { catOf: catOf, byCat: byCat, stats: stats, ofStore: ofStore, fromMaterial: fromMaterial, norm: norm, parseQty: parseQty, filterRows: filterRows, byItem: byItem, leftMap: leftMap, itemKey: itemKey, byDay: byDay, afterMap: afterMap, timeOf: timeOf, time12: time12 };
    if (typeof module === "object" && module.exports) { module.exports = Calc; return; }
    root.WithdrawCalc = Calc;

    // ---------- الواجهة ----------
    // الحركات المضافة من كروب «مخزن تسليم مواد» حُفظت كلها سحباً وبلا تحديد المستلم؛ تُصحَّح مرة واحدة هنا.
    var FIX = {
        "wa-20261226-1": { kind: "in" },
        "wa-20261226-2": { receiver: "ابو ليث", dest: "الاستشارية", note: "سلّمها بو امجد كهربائي" },
        "wa-20261226-3": { receiver: "", note: "سلّمها بو امجد كهربائي" },
        "wa-20261226-4": { receiver: "", note: "سلّمها بو امجد كهربائي" }
    };

    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js", COL = "company_withdrawals", SEC = "withdrawals", LIMIT = 1000;
    var MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];
    var DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
    var UNITS = ["قطعة", "متر", "كغم", "لتر", "علبة", "كارتون", "رول", "كيس", "باكيت", "سيت", "طن", "عدد"];
    var ICON = {
        prev: "m9 5 7 7-7 7", next: "m15 5-7 7 7 7", print: "M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7z", edit: "M4 20h4L19 9l-4-4L4 16z",
        trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5", x: "M6 6l12 12M18 6 6 18", chat: "M4 5h16v11H10l-4 4v-4H4zM8 9h8M8 12h5", up: "M12 19V5M6 11l6-6 6 6", down: "M12 5v14M6 13l6 6 6-6", menu: "M4 7h16M4 12h16M4 17h16", filter: "M4 6h16M7 12h10M10 18h4", chart: "M4 20h16M7 16v-5M12 16V6M17 16v-8", send: "M21 3 10 14M21 3l-7 18-4-7-7-4z", file: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"
    };
    var formKind = "take", leftNow = {}, outsNow = {};
    var rows = [], st = { store: "", month: "", q: "", tab: "", kind: "", view: "", span: "m", cat: null, loaded: false, failed: false }, editing = null, saving = false;

    function $(id) { return document.getElementById(id); }
    function esc(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
    function msg(t, k) { if (typeof showMessage === "function") showMessage(t, k || "success"); }
    function svg(n) { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + ICON[n] + '"/></svg>'; }
    function fmt(n) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: 3 }); }
    function pad(n) { return String(n).padStart(2, "0"); }
    function today() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
    function nowTime() { var d = new Date(); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
    function dmy(iso) { return iso.split("-").reverse().join("/"); }
    function dayName(iso) { var p = iso.split("-"); return DAYS[new Date(+p[0], +p[1] - 1, +p[2]).getDay()]; }
    var MON = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
    function longDate(iso) { var p = iso.split("-"); return +p[2] + " " + MON[+p[1] - 1] + " " + p[0]; }
    function monthName(k) { return k ? MONTHS[+k.slice(5) - 1] + " " + k.slice(0, 4) : "كل الفترات"; }
    function can(a) { return typeof root.permCan === "function" ? root.permCan(SEC, a) : true; }
    function guard(fn, a) { return requireLoginForWrite(fn, SEC, a); }
    function person(v) { return typeof root.permPersonName === "function" ? root.permPersonName(v) : String(v || ""); }
    function me() { return person((root.permDisplayName && root.permDisplayName()) || (typeof currentUser !== "undefined" && currentUser && (currentUser.displayName || currentUser.email)) || ""); }
    function log(a, t) { try { root.ActivityLog.log(SEC, a, t); } catch (e) {} }
    function uniq(list) { var seen = {}; return list.filter(function (x) { var k = norm(x); return k && !seen[k] && (seen[k] = 1); }); }
    function summary(r) { return r.items.map(function (i) { return i.name + " " + fmt(i.qty) + " " + i.unit; }).join("، "); }

    async function load() {
        if (!root.firebaseDb) return;
        try {
            var fs = await import(FS_URL);
            var snap = await fs.getDocs(fs.query(fs.collection(root.firebaseDb, COL), fs.orderBy("date", "desc"), fs.limit(LIMIT)));
            var out = [];
            snap.forEach(function (d) {
                var v = d.data(), fix = FIX[d.id];
                if (!v || !v.date || !Array.isArray(v.items)) return;
                if (fix && !v.fixed && (!v.updatedBy || fix.kind)) {
                    v = Object.assign({}, v, fix);
                    if (can("edit")) fs.updateDoc(fs.doc(root.firebaseDb, COL, d.id), Object.assign({ fixed: true }, fix)).catch(function (e) { console.warn("withdrawals fix", e); });
                }
                // الأسماء فقط: لا يظهر البريد
                out.push(Object.assign({}, v, { id: d.id, receiver: person(v.receiver), createdBy: person(v.createdBy), updatedBy: person(v.updatedBy) }));
            });
            fixBearings(out, fs); await addGroups(out, fs);
            rows = out.concat(await loadOld(fs)); st.failed = false;
        } catch (e) { console.error("withdrawals load", e); st.failed = true; }
        st.loaded = true;
        draw();
    }

    // حركات صفحات المخازن القديمة. فشلها أو غياب صلاحيتها لا يمنع عرض السجل
    function places() { return typeof INVENTORY_LOCATIONS === "undefined" ? {} : INVENTORY_LOCATIONS; }
    async function loadOld(fs) {
        var out = [], P = places();
        if (typeof root.permCan === "function" && !root.permCan("storage", "view")) return out;
        try {
            var snap = await fs.getDocs(fs.collection(root.firebaseDb, "materials"));
            snap.forEach(function (d) {
                var m = d.data() || {}, p = m.location !== "kitchen" && P[m.location], r = p && fromMaterial(d.id, m, p.name);
                if (r) out.push(r);
            });
        } catch (e) { console.warn("withdrawals materials", e); }
        return out;
    }
    function view() { return ofStore(rows, st.store); }

    // بولبرن العربة (2026-12-26): الواصل 20 والخارج 4. كانت مسجّلة إيداع 4 فقط. مرة واحدة (split على الوثيقة).
    function fixBearings(out, fs) {
        var src = out.find(function (r) { return r.id === "wa-20261226-1" && !r.split; });
        if (!src) return;
        var name = "بولبرن عربة", unit = (src.items[0] && src.items[0].unit) || "عدد";
        var up = { kind: "in", items: [{ name: name, qty: 20, unit: unit }], note: "", split: true };
        Object.assign(src, up);
        var hasOut = out.some(function (r) { return !isIn(r) && r.items.some(function (i) { return norm(i.name) === norm(name); }); });
        var give = { kind: "take", date: src.date, receiver: "", dest: "", ref: "", note: "", items: [{ name: name, qty: 4, unit: unit }], createdBy: src.createdBy };
        if (!hasOut) out.push(Object.assign({ id: "wa-20261226-5", createdAt: src.createdAt }, give));
        if (!can("edit") || !can("add")) return;
        var b = fs.writeBatch(root.firebaseDb);
        b.update(fs.doc(root.firebaseDb, COL, src.id), Object.assign({ fixed: true }, up));
        if (!hasOut) b.set(fs.doc(root.firebaseDb, COL, "wa-20261226-5"), Object.assign({}, give, { createdAt: fs.serverTimestamp() }));
        b.commit().catch(function (e) { console.warn("withdrawals split", e); });
    }

    // حركات من كروب «مخزن تسليم مواد»: تنضاف مرة واحدة من حساب المدير. وثيقة العلامة بلا تاريخ فلا تظهر بالسجل،
    // وتمنع رجوع الحركة لو انحذفت.
    var GROUPS = [{ mark: "seed-20261226-b", list: [
        { id: "wa-20261226-6", receiver: "علي احسان", dest: "قسم الطوارئ", time: "12:40", items: [{ name: "رول طابعة", qty: 10, unit: "عدد" }] },
        { id: "wa-20261226-7", receiver: "حسن حبيب", dest: "", time: "13:04", items: [{ name: "فرشة سيم", qty: 1, unit: "عدد" }, { name: "دهن", qty: 7, unit: "لتر" }, { name: "فلتر دهن", qty: 1, unit: "عدد" }] }
    ] }, { mark: "seed-20261226-c", list: [
        { id: "wa-20261226-8", receiver: "", dest: "", time: "13:14", note: "سلّمها بو امجد كهربائي", items: [{ name: "أكياس نفايات 70×90 أسود", qty: 25, unit: "عدد" }, { name: "أكياس نفايات 70×90 أصفر", qty: 20, unit: "عدد" }, { name: "أكياس نفايات 145×125 أسود", qty: 1, unit: "عدد" }] }
    ] }, { mark: "seed-20261226-d", list: [
        { id: "wa-20261226-9", receiver: "محمد ابراهيم", dest: "المطبخ", store: "مخزن المقيم", time: "13:25", note: "سلّمها بو امجد كهربائي", items: [{ name: "كمامات", qty: 1, unit: "باكيت" }, { name: "كفوف M أسود", qty: 1, unit: "باكيت" }] },
        { id: "wa-20261226-10", receiver: "شدهان", dest: "إدارة مقر المستشفى", store: "مخزن المقيم", time: "13:27", note: "سلّمها بو امجد كهربائي", items: [{ name: "أكياس نفايات 70×90 أسود", qty: 2, unit: "عدد" }] }
    ] }, { mark: "seed-20261226-e", list: [
        { id: "wa-20261226-11", receiver: "احمد الشمري", dest: "الحدائق", store: "مخزن المقيم", time: "13:34", note: "سلّمها بو امجد كهربائي", items: [{ name: "أكياس نفايات 145×125 أسود", qty: 2, unit: "عدد" }] }
    // مطابقة الواتساب بطلب المستخدم: 1:23 سحبة ثانية والاسم إلها، البولبرن 12:08، ورول الطابعة رسالته محذوفة
    ] }, { mark: "seed-20261226-f", patch: { "wa-20261226-8": { receiver: "" } }, list: [
        { id: "wa-20261226-12", receiver: "احمد الفورمن", dest: "", time: "13:23", note: "سلّمها بو امجد كهربائي", items: [{ name: "أكياس نفايات 70×90 أسود", qty: 25, unit: "عدد" }, { name: "أكياس نفايات 70×90 أصفر", qty: 20, unit: "عدد" }, { name: "أكياس نفايات 145×125 أسود", qty: 1, unit: "عدد" }] }
    // خطوة منفصلة: علامة f انحفظت قبل ما تنضاف هاي التعديلات
    ] }, { mark: "seed-20261226-g", drop: ["wa-20261226-6"], patch: { "wa-20261226-1": { time: "12:08" }, "wa-20261226-5": { time: "12:08" } }, list: [
    // حركتا البولبرن مسجلتان يدوياً بمعرّفات جديدة، فالبحث بالمادة والوقت لا بالمعرّف
    ] }, { mark: "seed-20261226-h", list: [], find: function (r) {
        return r.date === "2026-12-26" && /^13:1[78]$/.test(timeOf(r)) && r.items.length === 1 && norm(r.items[0].name) === norm("بولبرن عربة");
    }, set: { time: "12:08" } }, { mark: "seed-20261226-i", list: [
        // المطعم: من رد بالكروب على نفس الرسالة
        { id: "wa-20261226-13", receiver: "", dest: "المطعم", store: "مخزن المقيم", time: "15:00", note: "سلّمها بو امجد كهربائي", items: [{ name: "كلينكس صالة", qty: 6, unit: "عدد" }] }
    ] }, { mark: "seed-20261227-a", list: [
        { id: "wa-20261227-1", date: "2026-12-27", receiver: "م. محمد", dest: "الصيانة", store: "مخزن المقيم", time: "14:29", note: "سلّمها بو امجد كهربائي", items: [{ name: "بولبرن عربة", qty: 8, unit: "عدد" }] }
    ] }, { mark: "seed-20261227-b", list: [
        { id: "wa-20261227-2", date: "2026-12-27", receiver: "احمد الفورمن", dest: "", store: "مخزن المقيم", time: "14:33", note: "سلّمها بو امجد كهربائي", items: [{ name: "أكياس نفايات 70×90 أسود", qty: 20, unit: "عدد" }, { name: "أكياس نفايات 70×90 أصفر", qty: 20, unit: "عدد" }, { name: "أكياس نفايات 145×125", qty: 1, unit: "عدد" }, { name: "أكياس نفايات أحمر", qty: 1, unit: "عدد" }] }
    // من هنا بطلب المستخدم: التسليم باسم ابو جعفر، وكل مادة بحركة لوحدها
    ] }, { mark: "seed-20261228-a", list: [
        { id: "wa-20261228-1", date: "2026-12-28", receiver: "م. محمد", dest: "الصيانة", store: "مخزن المقيم", time: "08:41", note: "سلّمها ابو جعفر", items: [{ name: "بولبرن عربة", qty: 8, unit: "عدد" }] },
        { id: "wa-20261228-2", date: "2026-12-28", receiver: "احمد الفورمن", dest: "", store: "مخزن المقيم", time: "11:38", note: "سلّمها ابو جعفر", items: [{ name: "أكياس نفايات 70×90 أصفر", qty: 20, unit: "عدد" }] },
        { id: "wa-20261228-3", date: "2026-12-28", receiver: "احمد الفورمن", dest: "", store: "مخزن المقيم", time: "11:38", note: "سلّمها ابو جعفر", items: [{ name: "أكياس نفايات أسود", qty: 25, unit: "عدد" }] },
        { id: "wa-20261228-4", date: "2026-12-28", receiver: "احمد الفورمن", dest: "", store: "مخزن المقيم", time: "11:38", note: "سلّمها ابو جعفر. الكمية ما مكتوبة بالرسالة، انحسبت 1", items: [{ name: "قاصر بطل ابو الربع", qty: 1, unit: "عدد" }] },
        { id: "wa-20261228-5", date: "2026-12-28", receiver: "احمد الفورمن", dest: "", store: "مخزن المقيم", time: "11:38", note: "سلّمها ابو جعفر", items: [{ name: "خاولي مسح جام", qty: 1, unit: "عدد" }] },
        { id: "wa-20261228-6", date: "2026-12-28", receiver: "", dest: "", store: "", time: "13:54", note: "سلّمها ابو جعفر", items: [{ name: "صبغ أصفر جوتن 18 لتر", qty: 2, unit: "سطل" }] },
        { id: "wa-20261228-7", date: "2026-12-28", receiver: "", dest: "", store: "", time: "13:54", note: "سلّمها ابو جعفر", items: [{ name: "رولة صبغ كبيرة", qty: 1, unit: "عدد" }] },
        { id: "wa-20261228-8", date: "2026-12-28", receiver: "", dest: "", store: "", time: "13:54", note: "سلّمها ابو جعفر", items: [{ name: "رولة صبغ صغيرة", qty: 1, unit: "عدد" }] },
        { id: "wa-20261228-9", date: "2026-12-28", receiver: "", dest: "", store: "", time: "13:54", note: "سلّمها ابو جعفر", items: [{ name: "كاغد جام", qty: 1, unit: "متر" }] },
        { id: "wa-20261228-10", date: "2026-12-28", receiver: "محمد ابراهيم", dest: "المطعم", store: "", time: "13:54", note: "سلّمها ابو جعفر", items: [{ name: "أكياس نفايات 145×125 أسود", qty: 2, unit: "عدد" }] },
        { id: "wa-20261228-11", date: "2026-12-28", receiver: "احمد الشمري", dest: "الحدائق", store: "", time: "13:54", note: "سلّمها ابو جعفر", items: [{ name: "أكياس نفايات 145×125 أسود", qty: 2, unit: "عدد" }] },
        { id: "wa-20261228-12", date: "2026-12-28", receiver: "استاذ خالد", dest: "إدارة المقر", store: "", time: "13:54", note: "سلّمها ابو جعفر", items: [{ name: "ورق A4", qty: 1, unit: "بند" }] }
    ] }, { mark: "seed-20261228-b", dedupe: true, patch: { "wa-20261228-6": { note: "" }, "wa-20261228-7": { note: "" }, "wa-20261228-8": { note: "" }, "wa-20261228-9": { note: "" }, "wa-20261228-10": { note: "" }, "wa-20261228-11": { note: "" }, "wa-20261228-12": { note: "" }, "wa-20261228-1": { note: "سلّمها بو امجد كهربائي" }, "wa-20261228-2": { note: "سلّمها بو امجد كهربائي" }, "wa-20261228-3": { note: "سلّمها بو امجد كهربائي" }, "wa-20261228-4": { note: "سلّمها بو امجد كهربائي. الكمية ما مكتوبة بالرسالة، انحسبت 1" }, "wa-20261228-5": { note: "سلّمها بو امجد كهربائي" } }, list: [
        // رسائل الأحد 27/12 اللي فاتت (8:50 ص و3:20 م). «مخزن 6» بالرسالة = مخزن بناية 6
        { id: "wa-20261227-3", date: "2026-12-27", receiver: "مصطفى هاشم", dest: "الصيانة", store: "مخزن بناية 6", time: "08:50", note: "سلّمها بو امجد كهربائي", items: [{ name: "جوي 8 ملم بلاستك", qty: 25, unit: "عدد" }] },
        { id: "wa-20261227-4", date: "2026-12-27", receiver: "مصطفى هاشم", dest: "الصيانة", store: "مخزن بناية 6", time: "08:50", note: "سلّمها بو امجد كهربائي", items: [{ name: "قرص كوسرة موس", qty: 1, unit: "عدد" }] },
        { id: "wa-20261227-5", date: "2026-12-27", receiver: "احمد سالم الصباغ", dest: "", store: "مخزن المقيم", time: "15:20", note: "سلّمها بو امجد كهربائي", items: [{ name: "تيب ورقي عريض حراري", qty: 20, unit: "عدد" }] }
    // بطلب المستخدم: الاثنين 28/12 بلا اسم مسلّم
    ] }, { mark: "seed-20261228-c", patch: { "wa-20261228-1": { note: "" }, "wa-20261228-2": { note: "" }, "wa-20261228-3": { note: "" }, "wa-20261228-5": { note: "" }, "wa-20261228-4": { note: "الكمية ما مكتوبة بالرسالة، انحسبت 1" } }, list: [
    // سحوبات 1:54 م: المخزن ما مكتوب بالرسالة، فتبقى بلا مخزن (بالسجل العام فقط)
    ] }, { mark: "seed-20261228-d", list: [], find: function (r) {
        return /^wa-20261228-([6-9]|1[0-2])$/.test(r.id) && r.store === "مخزن المقيم";
    }, set: { store: "" } }];
    // حسابا المهندس يوسف (الاسم المعروض يتغيّر من شاشة الصلاحيات فلا يُعتمد عليه)
    var OWNERS = ["yousif.altaee9@gmail.com", "yousifiraqas5@gmail.com"];
    function isOwnerAccount() { return typeof currentUser !== "undefined" && !!currentUser && OWNERS.indexOf(String(currentUser.email || "").toLowerCase()) >= 0; }
    async function addGroups(out, fs) {
        if (!isOwnerAccount() || !can("add")) return;
        for (var k = 0; k < GROUPS.length; k++) {
            var G = GROUPS[k];
            if (out.some(function (r) { return G.list.some(function (g) { return g.id === r.id; }); })) continue;
            try {
                var db = root.firebaseDb, mark = fs.doc(db, COL, G.mark);
                if ((await fs.getDoc(mark)).exists()) continue;
                var b = fs.writeBatch(db), now = Date.now(), list = G.list.filter(function (g) {
                    // dedupe: لا تنضاف حركة مسجلة يدوياً لنفس الشخص واليوم والمادة والكمية
                    return !G.dedupe || !out.some(function (r) {
                        return r.date === g.date && norm(r.receiver) === norm(g.receiver) && r.items.some(function (i) { return norm(i.name) === norm(g.items[0].name) && i.qty === g.items[0].qty; });
                    });
                }), add = list.map(function (g, n) {
                    var d = Object.assign({ kind: "take", date: "2026-12-26", ref: "", note: "", createdBy: me() }, g, { createdAt: new Date(now + n) }); delete d.id;
                    b.set(fs.doc(db, COL, g.id), d); return Object.assign({ id: g.id }, d);
                });
                var old = out.filter(function (r) { return G.find ? G.find(r) : G.patch && G.patch[r.id]; }), fix = function (r) { return G.set || G.patch[r.id]; };
                old.forEach(function (r) { b.update(fs.doc(db, COL, r.id), fix(r)); });
                (G.drop || []).forEach(function (id) { b.delete(fs.doc(db, COL, id)); });
                b.set(mark, { done: true });
                await b.commit();
                old.forEach(function (r) { Object.assign(r, fix(r)); });
                (G.drop || []).forEach(function (id) { var n = out.findIndex(function (r) { return r.id === id; }); if (n >= 0) out.splice(n, 1); });
                Array.prototype.push.apply(out, add);
            } catch (e) { console.warn("withdrawals group", e); msg("ما انضافت حركات الكروب. " + why(e), "error"); }
        }
    }

    function start(store, back, fn) {
        showPage("withdrawalsPage");
        st.store = store; st.q = ""; st.kind = ""; st.cat = null;
        // المخزن: مواده الموجودة فوق وحركاته تحتها بنفس الصفحة، لكل الفترات. السجل العام: حركات الشهر
        st.month = store ? "" : today().slice(0, 7); st.tab = st.view = ""; st.span = "m";
        var b = document.querySelector("#withdrawalsPage .navigation button");
        if (b) { b.textContent = "→ " + back; b.setAttribute("onclick", fn + "()"); }
        mount(); draw(); load();
    }
    root.openWithdrawals = function () { start("", "المخازن", "openStorage"); };
    // يرجع false إذا المستخدم ما يكدر يستعمل السجل، فتُفتح صفحة المخزن القديمة
    root.wdOpenStore = function (key) {
        var p = places()[key], sto = function (a) { return typeof root.permCan === "function" ? root.permCan("storage", a) : true; };
        if (!p || !can("view") || (sto("add") && !can("add"))) return false;
        if (p.group === "containers") start(p.name, "الحاويات", "openContainers"); else start(p.name, "المخازن", "openStorage");
        return true;
    };

    // الإطار الثابت يُبنى مرة عند الفتح، فلا يضيع البحث عند تحديث النتائج
    function mount() {
        var item = function (n, label, fn) { return '<button type="button" onclick="' + fn + '">' + svg(n) + label + "</button>"; };
        $("withdrawalsContent").className = st.store ? "has-store" : "";
        // رأس الموبايل (مخفي بالحاسبة): الاسم وقائمة. سحب وإضافة بشريط ثابت جوه الشاشة
        $("withdrawalsContent").innerHTML = '<div class="wd-top"><h2>' + esc(st.store || "سحب مواد") + "</h2>" + 
            '<details class="wd-menu"><summary aria-label="القائمة">' + svg("menu") + '</summary><div onclick="this.parentNode.open=false">' + (canPaste() ? item("chat", "رسائل الواتساب", "wdPaste()") : "") + item("send", "إرسال PDF بالواتساب", "wdSend()") + item("chart", "الإحصائيات", "wdView('stat')") + item("filter", "اختيار الشهر", "wdFilter()") + item("print", "طباعة كشف", "wdPrint()") + item("file", "ملف Excel", "wdExcel()") + '</div></details></div>' +
            '<div class="wd-stat"><span id="wdStat"></span><button type="button" onclick="wdView(\'\')">رجوع للحركات</button></div>' +
            '<header class="wd-head"><h2>' + esc(st.store || "سحب مواد") + '</h2><div class="wd-acts">' +
            (canPaste() ? '<button type="button" class="wd-btn is-quiet" onclick="wdPaste()">' + svg("chat") + 'رسائل الواتساب</button>' : "") +
            '<button type="button" class="wd-btn is-quiet" onclick="wdPrint()">' + svg("print") + 'طباعة</button><button type="button" class="wd-btn is-quiet" onclick="wdSend()">PDF</button><button type="button" class="wd-btn is-quiet" onclick="wdExcel()">Excel</button>' +
            (can("add") ? '<button type="button" class="wd-btn" onclick="wdForm(\'take\')">' + svg("up") + 'سحب</button><button type="button" class="wd-btn is-in" onclick="wdForm(\'in\')">' + svg("down") + (st.store ? "إضافة" : "إيداع") + '</button>' : "") + '</div></header>' +
            '<div class="wd-tools"><div class="wd-tabs" role="tablist"><button type="button" role="tab" data-t="" onclick="wdTab(\'\')">السجل اليومي</button><button type="button" role="tab" data-t="take" onclick="wdTab(\'take\')">سحب</button><button type="button" role="tab" data-t="in" onclick="wdTab(\'in\')">' + (st.store ? "إضافة" : "إيداع") + '</button>' + (st.store ? '<button type="button" role="tab" class="wd-mtab" data-t="mat" onclick="wdView(\'mat\')">المواد</button>' : '<button type="button" role="tab" data-t="items" onclick="wdTab(\'items\')">المواد</button>') + '<button type="button" role="tab" class="wd-dtab" data-t="stat" onclick="wdView(\'stat\')">الإحصائيات</button></div>' +
            '<div class="wd-pick"><button type="button" class="wd-icon" aria-label="الشهر السابق" onclick="wdStep(-1)">' + svg("prev") + '</button><select id="wdMonth" aria-label="الفترة" onchange="wdMonthPick(this.value)"></select><button type="button" class="wd-icon" aria-label="الشهر التالي" onclick="wdStep(1)">' + svg("next") + "</button></div>" +
            '<input type="search" id="wdSearch" aria-label="بحث" placeholder="ابحث عن مادة أو اسم أو جهة' + (st.store ? "" : " أو مخزن") + '" oninput="wdSearch(this.value)"></div>' + (st.store ? '<div id="wdStock"></div>' : "") + '<div id="wdStats"></div><div id="wdBody"></div>';
        // خارج withdrawalsContent حتى يثبت على الشاشة
        var bar = $("wdBar") || document.createElement("div"); bar.id = "wdBar"; bar.hidden = !can("add");
        bar.innerHTML = '<button type="button" class="wd-btn" onclick="wdForm(\'take\')">' + svg("up") + 'سحب</button><button type="button" class="wd-btn is-in" onclick="wdForm(\'in\')">' + svg("down") + (st.store ? "إضافة" : "إيداع") + "</button>";
        $("withdrawalsPage").appendChild(bar);
    }

    function draw() {
        if (!$("wdBody")) return;
        var cur = today().slice(0, 7), months = uniq([st.month, cur].concat(rows.map(function (r) { return r.date.slice(0, 7); }))).filter(Boolean).sort().reverse();
        $("wdMonth").innerHTML = '<option value="">كل الفترات</option>' + months.map(function (m) { return '<option value="' + m + '"' + (m === st.month ? " selected" : "") + ">" + monthName(m) + "</option>"; }).join("");
        document.querySelectorAll("#withdrawalsPage [data-t]").forEach(function (b) { b.setAttribute("aria-selected", b.dataset.t === (st.view === "stat" ? "stat" : st.store && st.view === "mat" ? "mat" : st.tab)); });

        var mine = view(), period = filterRows(mine, { month: st.month }), ins = period.filter(isIn).length, all = byItem(mine);
        var stat = st.view === "stat", mat = !stat && (st.store ? st.view === "mat" : st.tab === "items");
        $("withdrawalsContent").classList.toggle("is-mat", mat); $("withdrawalsContent").classList.toggle("is-stat", stat); $("wdStats").innerHTML = stat && st.loaded ? statsHtml() : "";
        $("wdStat").innerHTML = stat ? "إحصائيات السحب" : mat ? "مجموع كل الفترات" : !st.loaded ? "" : "<b>" + (period.length - ins) + "</b> سحب · <b>" + ins + "</b> " + kindName({ kind: "in" }) + " · " + esc(monthName(st.month)) + (st.kind ? " · يعرض " + kindName({ kind: st.kind }) + " فقط" : "");
        var body = $("wdBody");
        if (st.store && (!st.loaded || st.failed)) $("wdStock").innerHTML = "";
        if (!st.loaded) { body.innerHTML = '<p class="wd-empty">جارٍ التحميل…</p>'; return; }
        if (st.failed) { body.innerHTML = '<p class="wd-empty">تعذر تحميل الحركات. تأكد من الاتصال ومن نشر قواعد Firestore، ثم افتح القسم مرة ثانية.</p>'; return; }
        if (st.store) $("wdStock").innerHTML = matHtml(all);
        body.innerHTML = st.tab === "items" ? matHtml(byItem(mine, st.q)) : listHtml(filterRows(mine, st));
    }
    // مخازن الموقع + الكرفان؛ وأي اسم ينكتب ينضاف للاختيارات. آخر مخزن استعمله نفس الجهاز ينحط وحده
    var STORES = ["مخزن المقيم", "مخزن كرفان 6 متر", "حاوية رقم 1", "حاوية رقم 2", "حاوية رقم 3", "حاوية رقم 4", "حاوية رقم 5", "حاوية رقم 6", "القاعة", "مخزن بناية 6"], STORE_KEY = "wdStore";
    function lastStore() { try { return localStorage.getItem(STORE_KEY) || ""; } catch (e) { return ""; } }
    function kindName(r) { return isIn(r) ? (st.store ? "إضافة" : "إيداع") : "سحب"; }
    function emptyHtml() {
        return '<div class="wd-empty"><p>' + (st.q ? "ماكو نتيجة لهذا البحث." : "ماكو " + (st.kind === "in" ? kindName({ kind: "in" }) + " مسجل" : st.kind === "take" ? "سحب مسجل" : "حركات مسجلة") + (st.month ? " بـ" + monthName(st.month) + "." : " بعد.")) + "</p>" +
            (!st.q && can("add") ? '<button type="button" class="wd-btn" onclick="wdForm(\'' + (st.kind || "take") + '\')">' + (st.kind === "in" ? "تسجيل إيداع" : "تسجيل سحب") + '</button>' : "") + "</div>";
    }
    // جدول الحركات. wide = الحاسبة (عمود لكل معلومة)، وإلا الموبايل: المادة، الكمية، المستلم، الوقت. الضغط على الطلب يفتح التعديل والحذف
    function tableHtml(list, after, wide) {
        var small = function (x, c) { return x ? '<small class="' + (c || "") + '">' + x + "</small>" : ""; };
        var btn = function (r, n, label, fn, cls) { return '<button type="button" class="' + (cls || "") + '" onclick="' + fn + "('" + esc(r.id) + "')\">" + svg(n) + label + "</button>"; };
        var cols = wide ? ["المادة", "الكمية"].concat(st.store ? [] : ["المخزن"], ["المستلم", "الجهة", "سلّمها", "النوع", "الوقت"]) : ["المادة", "الكمية", "المستلم", "الوقت"];
        return '<table class="' + (wide ? "wd-table" : "wd-phone") + '"><thead><tr><th>' + cols.join("</th><th>") + "</th></tr></thead>" + byDay(list).map(function (d) {
            return '<tbody><tr><th colspan="' + cols.length + '" scope="rowgroup" class="p-day"><div><b>' + dayName(d.date) + "</b><span>" + longDate(d.date) + "</span><em>عدد الطلبات: " + d.rows.length + "</em></div></th></tr></tbody>" + d.rows.slice().reverse().map(function (r) {   // الأحدث وقتاً فوق
                var canEdit = can("edit") && !r.old, canDel = r.old ? !root.permCan || root.permCan("storage", "delete") : can("delete"), ops = canEdit || canDel, t = timeOf(r), span = ' rowspan="' + r.items.length + '"';
                // «سلّمها فلان» من الملاحظة تطلع مع المستلم، وباقي الملاحظة تحت المادة
                var by = /^سلّمها\s+([^.،]+)[.،]?\s*(.*)$/.exec(r.note || ""), note = by ? by[2] : r.note || "", who = r.receiver ? esc(r.receiver) : '<span class="is-none">غير محدد</span>';
                var kind = ops ? '<button type="button" class="wd-kind" aria-expanded="false" title="خيارات الطلب">' + kindName(r) + "</button>" : '<span class="wd-kind">' + kindName(r) + "</span>", td = function (x, c) { return "<td" + span + ' class="' + (c || "") + '">' + (x || '<span class="is-dash">–</span>') + "</td>"; };
                var rest = wide ? (st.store ? "" : td(esc(r.store || ""))) + td(who) + td(esc(r.dest || ""), "is-sub") + td(by && esc(by[1]), "is-sub") + td(kind) + td(t && time12(t), "is-sub p-time") :
                    "<td" + span + ">" + who + small(esc(r.dest || "")) + small(by && "من " + esc(by[1])) + '</td><td class="p-time"' + span + ">" + (t ? "<time>" + time12(t) + "</time>" : "") + kind + "</td>";
                return '<tbody class="p-move is-' + (isIn(r) ? "in" : "out") + '"' + (ops ? ' onclick="wdOpen(this)"' : "") + ">" + r.items.map(function (i, k) {
                    var n = after[r.id + "|" + k];
                    return '<tr><td class="p-name">' + esc(i.name) + (k ? "" : small(!wide && !st.store && esc(r.store || "")) + small(r.ref && "وصل " + esc(r.ref)) + small(esc(note))) + '</td><td class="p-qty"><b>' + fmt(i.qty) + "</b> " + esc(i.unit) + (n === undefined ? "" : small("الرصيد " + fmt(n), n < 0 ? "is-bad" : "is-left")) + "</td>" + (k ? "" : rest) + "</tr>";
                }).join("") + (ops ? '<tr class="p-ops" onclick="event.stopPropagation()"><td colspan="' + cols.length + '"><div>' + (canEdit ? btn(r, "edit", "تعديل", "wdEdit") : "") + (canDel ? btn(r, "trash", "حذف", "wdDelete", "is-danger") : "") + "</div></td></tr>" : "") + "</tbody>";
            }).join("");
        }).join("") + "</table>";
    }
    function listHtml(list) {
        if (!list.length) return emptyHtml();
        var after = afterMap(view());
        return '<div class="wd-panel wd-scroll">' + tableHtml(list, after, true) + tableHtml(list, after) + "</div>" + (rows.length >= LIMIT ? '<p class="wd-empty">يعرض آخر ' + LIMIT + " حركة.</p>" : "");
    }
    // جدول المواد بنفس شكل جدول الحركات: المضاف الكلي والسحب الكلي والرصيد لكل الفترات. الضغط على المادة يفتح حركاتها وأزرارها
    // المادة بلا إضافة مسجلة: شكد موجود منها غير معروف، فالرصيد شرطة لا سالب
    function matHtml(items) {
        if (!items.length) return st.q || !st.store ? emptyHtml() : '<div class="wd-panel"><p class="wd-empty">ماكو مواد مسجلة بهذا المخزن.' + (can("add") ? " اضغط «إضافة» واكتب الموجود بيه." : "") + "</p></div>";
        var dash = '<span class="is-dash">–</span>', add = st.store ? "إضافة" : "إيداع", groups = byCat(items);
        // الصنف المختار، وإلا الكل (مثلاً إذا البحث ما بيه شي من الصنف)
        var on = groups.some(function (g) { return g.c === st.cat; }) ? st.cat : null, shown = on === null ? groups : groups.filter(function (g) { return g.c === on; });
        var unknown = shown.some(function (g) { return g.list.some(function (x) { return x.left === null; }); });
        var chip = function (c, name) { return '<button type="button" aria-pressed="' + (c === on) + '" onclick="wdCat(' + (c === null ? "null" : "'" + c + "'") + ')">' + name + "</button>"; };
        // السجل العام: مخزن المادة. إذا بأكثر من مخزن، كل واحد وشكد انسحب منه أو انضاف إله
        var where = function (x) {
            return x.stores.map(function (y) { return "<div>" + (y.name ? esc(y.name) : '<span class="is-none">غير محدد</span>') + (x.stores.length > 1 ? " <small>" + [y.outs && "سحب " + fmt(y.outs), y.ins && add + " " + fmt(y.ins)].filter(Boolean).join("، ") + "</small>" : "") + "</div>"; }).join("");
        }, cols = st.store ? 5 : 6;
        return '<div class="wd-cats" role="group" aria-label="أصناف المواد">' + chip(null, "الكل") + groups.map(function (g) { return chip(g.c, g.name); }).join("") + "</div>" +
            '<div class="wd-panel wd-scroll"><table class="wd-mat' + (st.store ? "" : " is-all") + '"><thead><tr><th>المادة</th>' + (st.store ? "" : '<th class="m-store">المخزن</th>') + '<th>المضاف الكلي</th><th>السحب الكلي</th><th>الرصيد</th><th class="m-last">آخر حركة</th></tr></thead>' + shown.map(function (g) { return '<tbody><tr><th colspan="' + cols + '" scope="rowgroup" class="m-cat"><b>' + g.name + "</b> <span>" + g.list.length + (g.list.length > 2 && g.list.length < 11 ? " مواد" : " مادة") + "</span></th></tr></tbody>" + g.list.map(function (x, k) {
            var z = x.moves[0];
            return '<tbody class="p-move' + (k % 2 ? " is-alt" : "") + '" onclick="wdOpen(this)"><tr><td class="p-name"><button type="button" class="wd-kind" aria-expanded="false">' + esc(x.name) + "</button><small>" + esc(x.unit) + "</small>" + (st.store ? "" : '<div class="m-at">' + where(x) + "</div>") + "</td>" + (st.store ? "" : '<td class="m-store">' + where(x) + "</td>") + '<td class="m-in">' + (x.ins ? fmt(x.ins) : dash) + '</td><td class="m-out">' + (x.outs ? fmt(x.outs) : dash) + '</td><td class="m-left' + (x.left < 0 ? " is-bad" : "") + '">' + (x.left === null ? dash : '<b dir="ltr">' + fmt(x.left) + "</b>") + '</td><td class="m-last">' + (z ? dmy(z.date) + (z.receiver ? "، " + esc(z.receiver) : "") : "") + "</td></tr>" +
                '<tr class="p-ops" onclick="event.stopPropagation()"><td colspan="' + cols + '">' + (can("add") ? '<div data-key="' + esc(x.key) + '"><button type="button" onclick="wdForm(\'take\',null,this.parentNode.dataset.key)">' + svg("up") + 'سحب</button><button type="button" onclick="wdForm(\'in\',null,this.parentNode.dataset.key)">' + svg("down") + (x.left === null ? add + " رصيد" : add) + "</button></div>" : "") + "<ul>" +
                x.moves.map(function (m) { return "<li><span>" + kindName({ kind: m.in ? "in" : "take" }) + " " + dmy(m.date) + (m.time ? " " + time12(m.time) : "") + (m.receiver ? "، استلمها " + esc(m.receiver) : "") + (m.dest ? "، " + esc(m.dest) : "") + (!st.store && m.store ? "، " + esc(m.store) : "") + (m.note ? "، " + esc(m.note) : "") + '</span><b dir="ltr">' + (m.in ? "+" : "−") + fmt(m.qty) + "</b></li>"; }).join("") + "</ul></td></tr></tbody>";
        }).join(""); }).join("") + "</table></div>" + (unknown ? '<p class="wd-sub">الشرطة بالرصيد يعني المادة انسحب منها وما مسجل شكد مضاف. اضغط على المادة وسجل «' + add + ' رصيد» حتى ينحسب.</p>' : "");
    }

    // بالموبايل: الضغط على الطلب يفتح أزراره
    root.wdOpen = function (el) { el.querySelector(".wd-kind").setAttribute("aria-expanded", String(el.classList.toggle("is-open"))); };
    root.wdCat = function (c) {
        st.cat = c; draw();
        var b = document.querySelector('#withdrawalsPage .wd-cats [aria-pressed="true"]'); if (b) b.scrollIntoView({ inline: "center", block: "nearest" });   // شريط الموبايل
    };
    root.wdTab = function (t) { st.view = ""; st.tab = t; st.kind = t === "items" ? "" : t; draw(); };
    // الشاشات: "" الحركات، "mat" المواد، "stat" الإحصائيات
    root.wdView = function (v) {
        st.view = v; st.tab = st.kind = "";
        draw(); root.scrollTo(0, 0);
    };
    var SPANS = [["1", "اليوم"], ["7", "7 أيام"], ["m", "هذا الشهر"], ["", "الكل"]];
    root.wdSpan = function (v) { st.span = v; draw(); };
    function ago(n) { var d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
    function statsHtml() {
        var from = st.span === "1" ? today() : st.span === "7" ? ago(6) : st.span === "m" ? today().slice(0, 7) + "-01" : "", s = stats(view().filter(function (r) { return r.date >= from; }));
        var times = function (n) { return n === 1 ? "مرة" : n === 2 ? "مرتين" : n + (n < 11 ? " مرات" : " مرة"); };
        var bars = function (title, list, sub) {
            var max = list.length ? list[0].times : 1;
            return '<section class="wd-panel s-box"><h3>' + title + "</h3>" + list.slice(0, 8).map(function (x) { return '<div class="s-row"><div><span>' + esc(x.name) + (sub ? " <small>" + sub(x) + "</small>" : "") + "</span><b>" + times(x.times) + '</b></div><i style="width:' + Math.max(3, Math.round(x.times / max * 100)) + '%"></i></div>'; }).join("") + (list.length > 8 ? '<p class="s-more">و' + (list.length - 8) + " غيرها بقائمة المواد أو الحركات</p>" : "") + "</section>";
        };
        return '<div class="wd-seg">' + SPANS.map(function (x) { return '<button type="button" aria-pressed="' + (st.span === x[0]) + '" onclick="wdSpan(\'' + x[0] + '\')">' + x[1] + "</button>"; }).join("") + "</div>" +
            (s.count ? '<div class="s-nums"><div><b>' + s.count + "</b><span>سحب</span></div><div><b>" + s.items.length + "</b><span>مادة مختلفة</span></div><div><b>" + s.people.length + "</b><span>مستلم</span></div></div>" +
                bars("أكثر المواد سحباً", s.items, function (x) { return "المجموع " + fmt(x.qty) + " " + esc(x.unit); }) + (s.people.length ? bars("أكثر المستلمين", s.people) : "") : '<p class="wd-empty">ماكو سحب بهاي الفترة.</p>');
    }
    root.wdFilter = function () { if (st.view) root.wdView(""); $("withdrawalsContent").classList.toggle("is-filter"); };
    document.addEventListener("click", function (e) { var m = document.querySelector(".wd-menu[open]"); if (m && !m.contains(e.target)) m.open = false; });
    root.wdSearch = function (q) { st.q = q; draw(); };
    root.wdMonthPick = function (m) { st.month = m; draw(); };
    root.wdStep = function (d) {
        var k = st.month || today().slice(0, 7), t = new Date(+k.slice(0, 4), +k.slice(5) - 1 + (st.month ? d : 0), 1);
        st.month = t.getFullYear() + "-" + pad(t.getMonth() + 1); draw();
    };

    // ---------- نموذج التسجيل والتعديل ----------
    function rowHtml(i) {
        i = i || { name: "", qty: "", unit: UNITS[0] };
        return '<div class="wd-row"><input class="n" list="wdNames" maxlength="80" aria-label="اسم المادة" placeholder="اسم المادة" value="' + esc(i.name) + '"><input class="q" inputmode="decimal" autocomplete="off" aria-label="الكمية" placeholder="الكمية" value="' + esc(i.qty) + '"><input class="u" list="wdUnits" maxlength="20" aria-label="الوحدة" placeholder="الوحدة" value="' + esc(i.unit) + '"><button type="button" class="wd-icon is-danger" aria-label="حذف المادة" onclick="wdRowDel(this)">' + svg("x") + '</button><p class="wd-left"></p></div>';
    }
    function dl(id, list) { return '<datalist id="' + id + '">' + list.map(function (x) { return '<option value="' + esc(x) + '">'; }).join("") + "</datalist>"; }
    root.wdEdit = function (id) { var r = rows.find(function (x) { return x.id === id; }); if (r) root.wdForm(isIn(r) ? "in" : "take", id); };
    root.wdForm = function (kind, id, key, fill) {
        if (!guard(function () { root.wdForm(kind, id, key, fill); }, id ? "edit" : "add")) return;
        var r = id ? rows.find(function (x) { return x.id === id; }) : null;
        if (id && !r) return;
        var pick = key ? byItem(view()).find(function (x) { return x.key === key; }) : null;
        editing = id || null; var v = r || fill;
        root.wdClose();
        var o = document.createElement("div"); o.className = "wd-overlay"; o.id = "wdOverlay";
        o.innerHTML = '<form class="wd-modal" role="dialog" aria-modal="true" aria-labelledby="wdFormT" novalidate><header><h3 id="wdFormT">' + (r ? "تعديل الحركة" : "تسجيل حركة") + '</h3><button type="button" class="wd-icon" aria-label="إغلاق" onclick="wdBack()">' + svg("x") + "</button></header><div class=\"wd-fields\">" + (fill ? '<div class="wd-src"><p>' + esc(fill.text) + "</p>" + warnHtml(fill) + "</div>" : "") +
            '<div class="wd-seg" role="group" aria-label="نوع الحركة"><button type="button" data-k="take" onclick="wdKind(\'take\')">سحب</button><button type="button" data-k="in" onclick="wdKind(\'in\')">إيداع</button></div>' +
            '<div class="wd-grid"><div class="wd-when"><label>التاريخ<input type="date" id="wdDate" max="' + today() + '" value="' + esc(v && v.date || today()) + '"></label><label>الوقت<input type="time" id="wdTime" value="' + (r ? timeOf(r) : fill && fill.time || nowTime()) + '"></label></div><label>الشخص المستلم<input id="wdReceiver" list="wdPeople" maxlength="60" value="' + esc(v ? v.receiver : kind === "in" ? me() : "") + '"></label>' +
            '<label><span id="wdWhere"></span><input id="wdDest" list="wdDests" maxlength="80" value="' + esc(v ? v.dest : "") + '"></label><label><span id="wdStoreL"></span><input id="wdStore" list="wdStores" maxlength="60" placeholder="مثال: مخزن كرفان 6 متر" value="' + esc(v ? v.store : st.store || lastStore()) + '"></label><label>رقم الوصل (اختياري)<input id="wdRef" maxlength="30" value="' + esc(r ? r.ref : "") + '"></label></div>' +
            '<fieldset><legend>المواد</legend><div id="wdRows">' + ((v ? v.items : [pick ? { name: pick.name, unit: pick.unit, qty: "" } : null]).map(rowHtml).join("")) + '</div><button type="button" class="wd-add" onclick="wdRowAdd()">إضافة مادة جديدة</button><div id="wdPick"></div></fieldset>' +
            '<label>ملاحظة (اختياري)<input id="wdNote" maxlength="300" value="' + esc(v ? v.note : "") + '"></label>' +
            dl("wdNames", byItem(rows).map(function (x) { return x.name; })) + dl("wdUnits", uniq(UNITS.concat(byItem(rows).map(function (x) { return x.unit; })))) + dl("wdPeople", uniq(rows.map(function (x) { return x.receiver; }))) + dl("wdStores", uniq(rows.map(function (x) { return x.store; }).concat(STORES))) + dl("wdDests", uniq(rows.map(function (x) { return x.dest; }))) +
            '<p class="wd-err" id="wdErr" role="alert"></p></div><footer><button class="wd-btn" id="wdSave">حفظ</button><button type="button" class="wd-btn is-quiet" onclick="wdBack()">رجوع</button></footer></form>';
        fromPaste = fill || null;
        o.firstChild.addEventListener("submit", save);
        // Enter داخل المواد يضيف سطراً جديداً بدل الحفظ
        o.addEventListener("keydown", function (e) {
            if (e.key === "Escape") root.wdBack();
            if (e.key === "Enter" && e.target.closest(".wd-row") && e.target.tagName === "INPUT") { e.preventDefault(); root.wdRowAdd(); }
        });
        o.addEventListener("input", function (e) {
            // كتابة اسم مادة موجودة تجيب وحدتها حتى ينقص السحب من رصيدها نفسه
            if (e.target.classList.contains("n")) {
                var n = norm(e.target.value), hit = byItem(rows).filter(function (x) { return norm(x.name) === n; }), u = e.target.closest(".wd-row").querySelector(".u");
                if (hit.length && !hit.some(function (x) { return norm(x.unit) === norm(u.value); })) u.value = hit[0].unit;
            }
            showLeft();
        });
        document.body.appendChild(o);
        balances();
        $("wdStore").addEventListener("input", balances);
        root.wdKind(kind);
        // من الواتساب: يبقى نص الرسالة ظاهراً فوق للمقارنة
        if (fill) $("wdSave").focus(); else ($("wdReceiver").value ? o.querySelector(pick ? ".wd-row .q" : ".wd-row .n") : $("wdReceiver")).focus();
    };
    // ---------- لصق من الواتساب ----------
    // القراءة بـ withdraw-paste.js. كل حركة تنفتح بنفس نموذج التسجيل، وما تنحفظ إلا بزر الحفظ. حالياً لحساب صاحب الموقع فقط.
    var fromPaste = null, paste = { text: "", res: null };
    function canPaste() { return isOwnerAccount() && can("add") && !!root.WithdrawPaste; }
    function warnHtml(m) {
        var w = (m.same ? [(m.same.sure ? "مسجلة قبل: " : "يمكن مسجلة قبل: ") + dmy(m.same.row.date) + " " + time12(timeOf(m.same.row)) + (m.same.row.receiver ? "، " + m.same.row.receiver : "")] : []).concat(m.warn);
        return w.length ? "<ul>" + w.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : "";
    }
    root.wdBack = function () { var back = fromPaste; root.wdClose(); if (back) root.wdPaste(); };
    root.wdPaste = function () {
        if (!canPaste()) return;
        root.wdClose();
        var o = document.createElement("div"); o.className = "wd-overlay"; o.id = "wdOverlay";
        o.innerHTML = '<div class="wd-modal" role="dialog" aria-modal="true" aria-labelledby="wdPasteT"><header><h3 id="wdPasteT">رسائل الواتساب</h3><button type="button" class="wd-icon" aria-label="إغلاق" onclick="wdClose()">' + svg("x") + '</button></header><div class="wd-fields">' +
            '<label class="wd-btn wd-file">اختيار ملف الدردشة<input type="file" accept=".zip,.txt,application/zip,text/plain" onchange="wdPasteFile(this)"></label><label>أو الصق رسالة وحدة أو أكثر<textarea id="wdText" rows="4" placeholder="مثال: بولبرن عربة عدد 8 الصيانة م. محمد مخزن المقيم">' + esc(paste.text) + '</textarea></label><button type="button" class="wd-btn" onclick="wdPasteRead()">قراءة الرسائل</button><div id="wdFound" aria-live="polite"></div></div></div>';
        o.addEventListener("keydown", function (e) { if (e.key === "Escape") root.wdClose(); });
        document.body.appendChild(o);
        if (paste.res) drawPaste(); else $("wdText").focus();
    };
    // ملف «تصدير الدردشة» (zip أو txt): ينقرأ بالمتصفح فقط وما ينرفع لأي مكان
    root.wdPasteFile = async function (input) {
        var f = input.files && input.files[0]; input.value = "";
        if (!f) return;
        try {
            var buf = await f.arrayBuffer(), h = new Uint8Array(buf.slice(0, 2)), text = h[0] === 0x50 && h[1] === 0x4b ? await root.EngReports.unzipText(buf) : new TextDecoder().decode(buf);
            if (!$("wdText")) return;
            $("wdText").value = text; root.wdPasteRead();
        } catch (e) {
            console.error("withdrawals chat file", e);
            if ($("wdFound")) $("wdFound").innerHTML = '<p class="wd-err">' + (e.message === "no-unzip" ? "متصفحك ما يفتح zip. افتح الملف واختار ‎_chat.txt" : "ما انقرأ الملف. اختار ملف تصدير الدردشة من واتساب.") + "</p>";
        }
    };
    root.wdPasteRead = function () {
        paste.text = $("wdText").value;
        if (!paste.text.trim()) { paste.res = null; $("wdFound").innerHTML = '<p class="wd-err">الصق الرسالة أول.</p>'; return; }
        // بلا السجل ما نعرف المسجل قبل، فلا نعرض «جديدة» بالغلط
        if (!st.loaded || st.failed) { $("wdFound").innerHTML = '<p class="wd-err">السجل بعده ما محمّل. انتظر لحظة وجرب مرة ثانية.</p>'; return; }
        paste.res = root.WithdrawPaste.read(paste.text, { items: byItem(rows), dests: uniq(rows.filter(function (r) { return !isIn(r); }).map(function (r) { return r.dest; })), people: uniq(rows.map(function (r) { return r.receiver; })) }, rows, timeOf);
        drawPaste();
    };
    function drawPaste() {
        var R = paste.res, fresh = [], old = [];
        R.moves.forEach(function (m, n) { (m.done || (m.same && m.same.sure) ? old : fresh).push(n); });
        function card(n) {
            var m = R.moves[n], state = m.done ? "انحفظت" : m.same ? (m.same.sure ? "مسجلة قبل" : "يمكن مسجلة قبل") : "جديدة";
            return '<li class="' + (m.done || m.same ? "is-old" : "") + '"><div><b>' + state + "</b> <span>" + [kindName(m), m.date ? dmy(m.date) : "", time12(m.time)].filter(Boolean).join(" ") + "</span></div><p>" +
                m.items.map(function (i) { return "<strong>" + esc(i.name) + "</strong> " + (i.qty === null ? "؟" : fmt(i.qty)) + " " + esc(i.unit); }).join("، ") + "</p><small>" + esc([m.receiver, m.dest, m.store].filter(Boolean).join("، ")) + "</small>" + (m.done ? "" : warnHtml(m) + '<button type="button" class="wd-btn' + (m.same ? " is-quiet" : "") + '" onclick="wdPasteOpen(' + n + ')">مراجعة وحفظ</button>') + "</li>";
        }
        $("wdFound").innerHTML = (R.moves.length ? '<p class="wd-count">' + (fresh.length ? "تحتاج مراجعة: " + fresh.length : "ماكو حركات جديدة") + "</p>" : '<p class="wd-err">ما لكيت سحب بهذا النص. تأكد من الرسالة، أو سجلها من «تسجيل سحب».</p>') +
            (fresh.length ? '<ul class="wd-found">' + fresh.map(card).join("") + "</ul>" : "") +
            (old.length ? '<details class="wd-more2"><summary>مسجلة: ' + old.length + '</summary><ul class="wd-found">' + old.map(card).join("") + "</ul></details>" : "") +
            (R.skipped.length ? '<details class="wd-more2"><summary>رسائل بلا سحب: ' + R.skipped.length + "</summary><ul>" + R.skipped.map(function (s) { return "<li>" + esc(s.text) + "</li>"; }).join("") + "</ul></details>" : "");
    }
    root.wdPasteOpen = function (n) {
        var m = paste.res && paste.res.moves[n]; if (!m || m.done) return;
        paste.text = $("wdText") ? $("wdText").value : paste.text;
        root.wdForm(m.kind, null, null, Object.assign({}, m, { move: m, items: m.items.map(function (i) { return { name: i.name, qty: i.qty === null ? "" : i.qty, unit: i.unit }; }) }));
    };
    // الرصيد يُحسب من المخزن المكتوب بالنموذج؛ بلا مخزن = كل الحركات
    function balances() {
        var base = ofStore(rows, $("wdStore").value).filter(function (x) { return x.id !== editing; });
        leftNow = leftMap(base); outsNow = {};
        byItem(base).forEach(function (x) { outsNow[x.key] = x.outs; });
    }
    root.wdKind = function (k) {
        var mine = me(), w = $("wdReceiver");
        if (!editing && k !== formKind) { if (k === "in" && !w.value) w.value = mine; else if (k !== "in" && w.value === mine) w.value = ""; }
        formKind = k;
        document.querySelectorAll(".wd-seg [data-k]").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.k === k); });
        $("wdStoreL").textContent = k === "in" ? "دخلت لأي مخزن" : "طلعت من أي مخزن";
        $("wdWhere").textContent = k === "in" ? "المصدر (اختياري)" : "الجهة (اختياري)";
        $("wdDest").placeholder = k === "in" ? "مثال: الشركة" : "مثال: المطبخ";
        $("wdSave").textContent = k === "in" ? "حفظ الإيداع" : "حفظ السحب";
        showLeft();
    };
    // قائمة المواد الموجودة برصيدها: ضغطة تضيف المادة للنموذج
    function drawPick() {
        var used = {}, list = byItem(ofStore(rows, $("wdStore").value)).filter(function (x) { return formKind === "in" || x.left === null || x.left > 0; });
        document.querySelectorAll("#wdRows .wd-row").forEach(function (el) { used[itemKey({ name: el.querySelector(".n").value, unit: el.querySelector(".u").value })] = 1; });
        list = list.filter(function (x) { return !used[x.key]; });
        $("wdPick").innerHTML = list.length ? '<p>أو اختر من المواد الموجودة</p><div>' + list.slice(0, 60).map(function (x) {
            return '<button type="button" data-key="' + esc(x.key) + '" onclick="wdPickItem(this.dataset.key)">' + esc(x.name) + " <small>" + (x.left === null ? "بلا رصيد" : fmt(leftNow[x.key] === undefined ? x.left : leftNow[x.key]) + " " + esc(x.unit)) + "</small></button>";
        }).join("") + "</div>" : "";
    }
    root.wdPickItem = function (key) {
        var x = byItem(rows).find(function (i) { return i.key === key; }); if (!x) return;
        var row = Array.prototype.filter.call(document.querySelectorAll("#wdRows .wd-row"), function (el) { return !el.querySelector(".n").value.trim(); })[0];
        if (!row) { $("wdRows").insertAdjacentHTML("beforeend", rowHtml()); row = $("wdRows").lastElementChild; }
        row.querySelector(".n").value = x.name; row.querySelector(".u").value = x.unit; row.querySelector(".q").focus(); showLeft();
    };
    // عند السحب: رصيد المادة تحت كل سطر (إن كان لها إيداع)
    function showLeft() {
        document.querySelectorAll("#wdRows .wd-row").forEach(function (el) {
            var name = el.querySelector(".n").value.trim(), unit = el.querySelector(".u").value.trim() || UNITS[0], p = el.querySelector(".wd-left"), n = leftNow[itemKey({ name: name, unit: unit })], q = parseQty(el.querySelector(".q").value) || 0;
            var old = formKind === "in" && name && n === undefined ? outsNow[itemKey({ name: name, unit: unit })] : 0;
            // أول إيداع لمادة انسحب منها قبل: الرصيد = الإيداع − السحب القديم
            if (old) { p.className = "wd-left"; p.textContent = "انسحب منها قبل " + fmt(old) + " " + unit + (q ? "، فيصير الرصيد " + fmt(r3(q - old)) : ". اكتب الموجود الآن زائد " + fmt(old)); return; }
            if (formKind === "in" || !name || n === undefined) { p.textContent = ""; return; }
            p.className = "wd-left" + (q > n ? " is-bad" : "");
            p.textContent = "الرصيد " + fmt(n) + " " + unit + (q ? "، ويبقى " + fmt(r3(n - q)) : "");
        });
        drawPick();
    }
    root.wdClose = function () { fromPaste = null; var o = $("wdOverlay"); if (o) o.remove(); };
    root.wdRowAdd = function () { $("wdRows").insertAdjacentHTML("beforeend", rowHtml()); $("wdRows").lastElementChild.querySelector(".n").focus(); showLeft(); };
    root.wdRowDel = function (b) { var r = b.closest(".wd-row"); if ($("wdRows").children.length > 1) r.remove(); else r.querySelectorAll(".n,.q").forEach(function (i) { i.value = ""; }); showLeft(); };

    function read() {
        var out = { kind: formKind, date: $("wdDate").value, time: $("wdTime").value, receiver: $("wdReceiver").value.trim(), dest: $("wdDest").value.trim(), store: $("wdStore").value.trim(), ref: $("wdRef").value.trim(), note: $("wdNote").value.trim(), items: [] };
        if (!/^\d{4}-\d{2}-\d{2}$/.test(out.date) || out.date > today()) return "اختر تاريخ صحيح، مو بعد اليوم.";
        if (!out.receiver) return "اكتب اسم الشخص المستلم.";
        var err = "";
        document.querySelectorAll("#wdRows .wd-row").forEach(function (el, i) {
            var v = function (c) { return el.querySelector(c).value.trim(); }, name = v(".n"), raw = v(".q"), qty = parseQty(raw);
            if (err || (!name && !raw)) return;
            if (!name) err = "اكتب اسم المادة بالسطر " + (i + 1) + ".";
            else if (qty === null) err = "اكتب كمية صحيحة للمادة «" + name + "».";
            else out.items.push({ name: name, qty: qty, unit: v(".u") || UNITS[0] });
        });
        return err || (out.items.length ? out : "أضف مادة وحدة على الأقل.");
    }
    function why(e) { return e && e.code === "permission-denied" ? "ما عندك صلاحية، أو قواعد Firestore الجديدة بعدها ما منشورة." : "ما انحفظ. تأكد من الإنترنت وحاول مرة ثانية."; }
    async function save(e) {
        e.preventDefault();
        var id = editing, data = read(), err = $("wdErr"), btn = $("wdSave");
        if (saving) return;
        if (!guard(function () { root.wdForm(formKind, id); }, id ? "edit" : "add")) return;
        if (typeof data === "string") { err.textContent = data; return; }
        if (data.kind !== "in") {
            var need = {}, over = [];
            data.items.forEach(function (i) { var k = itemKey(i); need[k] = need[k] || { i: i, q: 0 }; need[k].q = r3(need[k].q + i.qty); });
            Object.keys(need).forEach(function (k) { if (need[k].q > leftNow[k]) over.push(need[k].i.name + ": السحب " + fmt(need[k].q) + " والرصيد " + fmt(leftNow[k]) + " " + need[k].i.unit); });
            if (over.length && !root.confirm("الكمية أكثر من الرصيد:\n" + over.join("\n") + "\nتريد تحفظها هيج؟")) return;
        }
        saving = true; btn.disabled = true; err.textContent = "";
        try {
            if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error("offline");
            var fs = await import(FS_URL), db = root.firebaseDb, now = new Date();
            if (id) {
                await fs.updateDoc(fs.doc(db, COL, id), Object.assign({}, data, { updatedBy: me(), updatedAt: fs.serverTimestamp() }));
                rows = rows.map(function (r) { return r.id === id ? Object.assign({}, r, data, { updatedBy: me() }) : r; });
            } else if (fromPaste && data.items.length > 1) {
                // من الواتساب: كل مادة بحركة لوحدها، وتنحفظ كلها سوية
                var bt = fs.writeBatch(db), adds = data.items.map(function (i, n) {
                    var d = Object.assign({}, data, { items: [i], createdBy: me(), createdAt: new Date(+now + n) }), rf = fs.doc(fs.collection(db, COL));
                    bt.set(rf, d); return Object.assign({ id: rf.id }, d);
                });
                await bt.commit(); rows = rows.concat(adds);
            } else {
                var ref = await fs.addDoc(fs.collection(db, COL), Object.assign({}, data, { createdBy: me(), createdAt: fs.serverTimestamp() }));
                rows.push(Object.assign({ id: ref.id, createdBy: me(), createdAt: now }, data));
            }
            log(id ? "edit" : "add", kindName(data) + " " + dmy(data.date) + " — " + data.receiver + ": " + summary(data));
            if (!id) try { localStorage.setItem(STORE_KEY, data.store); } catch (x) {}
            var src = fromPaste; root.wdClose();
            if (st.month) st.month = data.date.slice(0, 7);
            if (src) { src.move.done = true; root.wdPaste(); }
            draw(); msg(id ? "تم حفظ التعديل" : data.kind === "in" ? "تم تسجيل الإيداع" : "تم تسجيل السحب");
        } catch (x) { console.error("withdrawals save", x); err.textContent = why(x); btn.disabled = false; }
        saving = false;
    }
    root.wdDelete = async function (id) {
        var r = rows.find(function (x) { return x.id === id; });
        if (!r || !(r.old ? requireLoginForWrite(function () { root.wdDelete(id); }, "storage", "delete") : guard(function () { root.wdDelete(id); }, "delete"))) return;
        if (!root.confirm("حذف " + kindName(r) + " " + (r.receiver || "") + " بتاريخ " + dmy(r.date) + "؟\n" + summary(r) + "\nما تكدر ترجعها بعد الحذف.")) return;
        try {
            var fs = await import(FS_URL);
            await fs.deleteDoc(r.old ? fs.doc(root.firebaseDb, "materials", id.slice(2)) : fs.doc(root.firebaseDb, COL, id));
            rows = rows.filter(function (x) { return x.id !== id; });
            log("delete", "حذف " + kindName(r) + " " + dmy(r.date) + " — " + r.receiver + ": " + summary(r));
            draw(); msg("تم الحذف");
        } catch (x) { console.error("withdrawals delete", x); msg(why(x), "error"); }
    };

    // ---------- الطباعة و Excel ----------
    // pick: { list, label } لتقرير أيام محددة، وإلا المعروض حالياً
    function model(pick) {
        var list = pick ? pick.list : filterRows(view(), st), left = leftMap(view()), det = [];
        byDay(list).reverse().forEach(function (d) { d.rows.forEach(function (r) { r.items.forEach(function (i) { det.push([dmy(r.date), time12(timeOf(r)), kindName(r), i.name, i.qty, i.unit, r.store || "", r.receiver || "", r.dest || "", r.ref || ""]); }); }); });
        return {
            title: "كشف " + (pick ? (list.some(isIn) ? "سحب وإيداع المواد" : "سحب المواد") : st.kind === "in" ? "إيداع المواد" : st.kind ? "سحب المواد" : "سحب وإيداع المواد") + (st.store ? " — " + st.store : "") + " — " + (pick ? pick.label : monthName(st.month)), subtitle: list.length + " حركة" + (!pick && st.q ? "، بحث: " + st.q : ""),
            sections: [{ heading: "التفاصيل", columns: ["التاريخ", "الوقت", "النوع", "المادة", "الكمية", "الوحدة", "المخزن", "المستلم", "الجهة أو المصدر", "رقم الوصل"], rows: det },
                { heading: "مجموع المواد", columns: ["المادة", "الوحدة", "الإيداع", "السحب", "الرصيد الآن"], rows: byItem(list).map(function (x) { return [x.name, x.unit, x.ins, x.outs, left[x.key] === undefined ? "بلا إيداع" : left[x.key]]; }), note: "الرصيد محسوب من كل الفترات." }]
        };
    }
    function some() { if (filterRows(view(), st).length) return true; msg("ماكو حركات بهذه الفترة", "error"); return false; }
    root.wdPrint = function () { if (some()) root.ReportKit.print(model()); };
    function fileBase() { return (st.store ? st.store.replace(/\s+/g, "-") : "company-withdrawals") + (st.month ? "_" + st.month : ""); }
    // إرسال PDF: يوم أو يومين أو أي فترة، ثم نافذة المشاركة ويُختار منها الواتساب
    function sendRows() { var f = $("wdFrom").value, t = $("wdTo").value; return f && t && f <= t ? sortRows(view().filter(function (r) { return r.date >= f && r.date <= t; })) : []; }
    root.wdSend = function () {
        root.wdClose(); editing = null;
        var o = document.createElement("div"); o.className = "wd-overlay"; o.id = "wdOverlay";
        o.innerHTML = '<div class="wd-modal" role="dialog" aria-modal="true" aria-labelledby="wdSendT"><header><h3 id="wdSendT">إرسال PDF بالواتساب</h3><button type="button" class="wd-icon" aria-label="إغلاق" onclick="wdClose()">' + svg("x") + '</button></header><div class="wd-fields"><div class="wd-seg" id="wdQuick">' +
            [["اليوم", 0, 0], ["أمس", 1, 1], ["اليوم وأمس", 1, 0]].map(function (x) { return '<button type="button" data-f="' + ago(x[1]) + '" data-t="' + ago(x[2]) + '" onclick="wdDays(this.dataset.f,this.dataset.t)">' + x[0] + "</button>"; }).join("") +
            '</div><div class="wd-when is-even"><label>من يوم<input type="date" id="wdFrom" max="' + today() + '" onchange="wdDays()"></label><label>إلى يوم<input type="date" id="wdTo" max="' + today() + '" onchange="wdDays()"></label></div><p id="wdCount" role="status"></p></div><footer><button type="button" class="wd-btn" id="wdSendGo" onclick="wdPdf()">إرسال</button><button type="button" class="wd-btn is-quiet" onclick="wdClose()">رجوع</button></footer></div>';
        o.addEventListener("keydown", function (e) { if (e.key === "Escape") root.wdClose(); });
        document.body.appendChild(o); root.wdDays(today(), today());
    };
    root.wdDays = function (f, t) {
        if (f) { $("wdFrom").value = f; $("wdTo").value = t; }
        f = $("wdFrom").value; t = $("wdTo").value;
        document.querySelectorAll("#wdQuick button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.f === f && b.dataset.t === t); });
        var n = sendRows().length; $("wdSendGo").disabled = !n;
        $("wdCount").textContent = f > t ? "تاريخ البداية بعد النهاية." : n ? "بالملف " + (n === 1 ? "حركة وحدة" : n === 2 ? "حركتين" : n + (n < 11 ? " حركات" : " حركة")) + (st.store ? " من " + st.store : "") : "ماكو حركات بهذا التاريخ.";
    };
    root.wdPdf = function () {
        var list = sendRows(), f = $("wdFrom").value, t = $("wdTo").value, btn = $("wdSendGo"); if (!list.length) return;
        var label = f === t ? dayName(f) + " " + dmy(f) : dmy(f) + " إلى " + dmy(t), name = (st.store || "سحب مواد") + " " + f + (f === t ? "" : " إلى " + t);
        btn.disabled = true; btn.textContent = "جارٍ التجهيز…";
        root.ReportKit.pdf(model({ list: list, label: label }), name).then(root.wdClose, function (e) { console.error(e); msg("تعذر إنشاء ملف PDF", "error"); root.wdClose(); });
    };
    root.wdExcel = function () { if (some()) root.ReportKit.excel(model(), fileBase()).catch(function (e) { console.error(e); msg("تعذر إنشاء ملف Excel", "error"); }); };
    root.wdSlip = function (id) {
        var r = rows.find(function (x) { return x.id === id; }); if (!r) return;
        root.ReportKit.print({
            title: "وصل " + kindName(r) + " مواد", subtitle: ["التاريخ: " + dayName(r.date) + " " + dmy(r.date) + (timeOf(r) ? "، " + time12(timeOf(r)) : ""), "المستلم: " + (r.receiver || "........................"), r.store ? "المخزن: " + r.store : "", r.dest ? (isIn(r) ? "المصدر: " : "الجهة: ") + r.dest : "", r.ref ? "رقم الوصل: " + r.ref : ""].filter(Boolean).join("   |   "),
            sections: [{ heading: "المواد", columns: ["ت", "المادة", "الكمية", "الوحدة"], rows: r.items.map(function (i, n) { return [n + 1, i.name, fmt(i.qty), i.unit]; }), note: r.note ? "ملاحظة: " + r.note : "" }]
        });
    };
})(typeof window !== "undefined" ? window : this);
