/* ============================================================
 * engineer-reports.js — تقارير المهندسين (قسم التقارير): كل اسم وتقاريره حسب التاريخ المكتوب بالتقرير، من كروب «تقارير الصيانة»
 * المصدر: ملف تصدير المحادثة من واتساب (zip أو txt) يستورده المدير من الموقع. التقارير لا تُحفظ بملفات الموقع
 * (الموقع ومستودعه مكشوفان)، بل في مجموعة reports المحمية بنفس صلاحية القسم:
 *   wa_index             { wa: true, v: 2, people: [{ k, n, w: عدد الأعمال, top: أكثر 3 مواضيع, first, last, months: { "YYYY-MM": العدد } }] }
 *   wa_<k>_<YYYY-MM>     { wa: true, person: k, month, list: [{ d: تاريخ النشر, t: "HH:MM", x: النص }] }
 * هذه الوثائق بلا حقل date، فلا تدخل باستعلام «التقارير اليومية» العادية في script.js.
 * إعادة الاستيراد تضيف الجديد فقط ولا تكرر ولا تحذف.   الدوال النقية: node tests/engineer-reports.test.js
 * ============================================================ */
(function (root) {
    "use strict";

    // k ثابت لأنه جزء من معرّفات الوثائق. match: الاسم كما يظهر بالكروب
    var PEOPLE = [
        { k: "yousif", n: "مهندس يوسف", s: "الميكانيك والصيانة", match: /^(yousif|(مهندس|م\.?) يوسف)/i },
        { k: "abuyaser", n: "ابو ياسر الكهربائي", s: "الكهرباء", match: /^ابو ياسر/ },
        { k: "ahmed", n: "مهندس احمد معد", s: "تكنولوجيا المعلومات", match: /احمد معد/ },
        { k: "noor", n: "مهندس نور رياض", s: "الأجهزة الطبية", match: /نور رياض/ },
        { k: "hussein", n: "حسين رضا", s: "السستم والاستشارية", match: /^حسين رضا/ },
        { k: "bidar", n: "مهندس بيدر", s: "تكنولوجيا المعلومات", match: /بيدر/ },
        { k: "ibrahim", n: "دكتور ابراهيم المؤيد", s: "النفايات والصيدلية", match: /ابراهيم المؤيد/ },
        { k: "mkhalid", n: "مهندس محمد خالد", s: "الكهرباء", match: /محمد خالد/ },
        { k: "anmar", n: "مهندس انمار", s: "الأعمال المدنية", match: /انمار/ },
        { k: "bilal", n: "مهندس بلال", s: "تكنولوجيا المعلومات", match: /مهندس بلال/ }
    ];
    // بالكروب لكن رسائلهم توجيهات وتذكير وإعادة نشر، مو تقاريرهم
    var SKIP = /^(مهندس زيد|ادارية نوافذ|تقارير الصيانة)/;

    function clean(s) { return String(s).replace(/[\u202f\u00a0]/g, " ").replace(/[\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff\r]/g, ""); }
    function key(t) { return t.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 400); }
    // نص التقرير بلا مخلفات واتساب (وسائط، «تم التعديل»، نجوم الخط العريض)
    function tidy(t) {
        return t.replace(/<تم تعديل هذه الرسالة>/g, "").replace(/لم يتم إدراج (الصورة|الفيديوهات|الملف الصوتي|المستند|الملصق)[^\n]*/g, "")
            .replace(/\\([.\-*_()])/g, "$1").replace(/\*([^*\n]+)\*/g, "$1").replace(/^\[\d+\/\d+\/\d+، [^\]\n]*\][^\n]*$/gm, "").replace(/^[⸻\s]+$/gm, "").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim().replace(/^(و?عليكم السلام|السلام عليكم)[^\n]*\n+/, "").trim();
    }
    function isReport(t) {
        if (/تم حذف هذه الرسالة|لقد حذ|لقد غي|لقد أضفت|مشفرة تمام/.test(t.slice(0, 80))) return false;
        var lines = t.split("\n").filter(function (l) { return l.trim(); }).length, n = marked(t), titled = TITLE.test(t);
        if (/تعديل التوقيت/.test(t.split("\n")[0])) return false;
        if (/يرجى|يرجا|الرجاء|رجاء|ممنوع|إلى جميع|الى جميع/.test(t) && !n) return false;
        if (t.length < 45) return false;
        return n >= 2 || (titled && (lines >= 2 || t.length > 60)) || lines >= 4 || (lines >= 3 && /\d\s*[\/._\-]\s*\d/.test(t));
    }
    // الأعمال نفسها: كل سطر مرقّم أو منقّط مع تكملته، وبلا ترقيم كل سطر عمل
    var NUM = /^[ \t]*[\d٠-٩]{1,2}[ \t]*[.\-)–_](?![ \t]*[\d٠-٩]{1,2}[ \t]*[.\-\/_][ \t]*[\d٠-٩]{2})/, DOT = /^[ \t]*[•\-*.–][ \t]*[\p{L}\d]/u;
    function items(t) {
        var lines = t.split("\n"), re = lines.some(function (l) { return NUM.test(l); }) ? NUM : lines.some(function (l) { return DOT.test(l); }) ? DOT : null, out = [];
        if (!re) return plain(t).filter(real);
        lines.forEach(function (l) { if (re.test(l)) out.push(l); else if (out.length && real(l)) out[out.length - 1] += "\n" + l; });
        out = out.map(function (l) { return l.replace(re === NUM ? /^[ \t]*[\d٠-٩]{1,2}[ \t]*[.\-)–_]\s*/ : /^[ \t]*[•\-*.–]\s*/, ""); }).filter(real);
        return out;
    }
    // سطر فارغ أو عنوان شفت/فترة أو تاريخ ليس عملاً
    function real(l) { return /\p{L}{2}/u.test(l) && !/^[^\p{L}]*(ال)?(شفت|فترة|أعمال|اعمال|تاريخ|صباحي|مسائي|يوم)[^\n]{0,14}$/u.test(l); }
    // عدد الأعمال المكتوبة = الأسطر المرقّمة أو المنقّطة
    function tasks(t) { return items(t).length; }
    // بلا ترقيم: كل سطر عمل، ما عدا العنوان وأسطر اليوم والتاريخ
    function plain(t) {
        return t.split("\n").filter(function (l, i) { return l.trim() && !(i === 0 && TITLE.test(l)) && !/^\s*(ل?يوم|اليوم|التاريخ|نواقص)?[\s:]*(السبت|الاحد|الأحد|الاثنين|الثلاثاء|الاربعاء|الأربعاء|الخميس|الجمعة)?[\s\d٠-٩\/._:\-]*$/.test(l); });
    }
    var TITLE = /^[^\p{L}\d]*(ال)?(تقرير|موقف)/u;
    function marked(t) {
        var num = (t.match(/^[ \t]*[\d٠-٩]{1,2}[ \t]*[.\-)–_](?![ \t]*[\d٠-٩]{1,2}[ \t]*[.\-\/_][ \t]*[\d٠-٩]{2})/gm) || []).length;
        return num || (t.match(/^[ \t]*[•\-*.–][ \t]*[\p{L}\d]/gmu) || []).length;
    }
    // ---------- تاريخ التقرير المكتوب بداخله ----------
    // يُحسب من النص عند العرض، فيشمل المحفوظ سابقاً. d يبقى تاريخ النشر كما هو
    var WD = [/ا[لأا]*[أا]حد(?!\p{L})/u, /ا[لأإا]*[ثت]نين/, /الثلاث|الاثلاث/, /[أا]ربعا/, /خميس/, /الجمع[ةه]/, /السبت/];
    function west(t) { return t.replace(/[٠-٩]/g, function (c) { return c.charCodeAt(0) - 1632; }); }
    function iso(y, m, d) { var t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : ""; }
    function ago(post, n) { return new Date(Date.parse(post) - n * 864e5).toISOString().slice(0, 10); }
    function written(x, post) {
        var head = west(x).split("\n").filter(function (l) { return l.trim(); }).slice(0, 6).filter(function (l) { return !/^\s*(\d{1,2}\s*[.\-)–_]\s*[^\d\s]|[•\-*–]\s*\p{L})/u.test(l); });
        var raw = null, line = "", best = "", i, days = [];
        head.forEach(function (l) {
            var m = raw ? null : /(?<![\d.\/])(\d{4}|\d{1,2})\s*[\/\\.\-_–]\s*(\d{1,2})(?:\s*[\/\\.\-_–]\s*(\d{4}|\d{1,2}))?(?!\d)/.exec(l);
            if (m) { raw = m; line = l; }
        });
        if (raw) {   // يوم/شهر/سنة أو سنة/شهر/يوم أو شهر/يوم: الأقرب ليوم النشر وقبله
            var a = +raw[1], b = +raw[2], c = raw[3] ? +raw[3] : 0, y = c > 31 ? c : c > 23 ? 2000 + c : +post.slice(0, 4);
            (a > 31 ? [[a, b, c], [a, c, b]] : [[y, b, a], [y, a, b], [y - 1, b, a]]).forEach(function (v) {
                var d = iso(v[0], v[1], v[2]);
                if (d && d <= post && d >= ago(post, 7) && d > best) best = d;
            });
            // «24/9 - 26» تقرير لأكثر من يوم: آخر يوم مكتوب
            var more = a > 31 && c ? /^(?:\s*[-–]\s*\d{1,2})+(?!\d)/.exec(line.slice(line.indexOf(raw[0]) + raw[0].length)) : null;
            if (best && more) { var last = +more[0].match(/\d+/g).pop(); for (i = 0; i <= 7; i++) if (+ago(post, i).slice(8) === last && ago(post, i) > best) best = ago(post, i); }
            if (best) return best;
        } else line = head.filter(function (l) { return /يومي?\s*\d/.test(l); })[0] || "";
        // شهر أو سنة مكتوبة غلط، أو تقرير لأكثر من يوم (20-21): آخر يوم مكتوب ضمن أسبوع النشر
        if (raw && +raw[1] > 31 && raw[3]) days = [+raw[3]]; else days = (line.match(/\d+/g) || []).map(Number);
        for (i = 0; i <= 7; i++) if (days.indexOf(+ago(post, i).slice(8)) >= 0) return ago(post, i);
        // اسم اليوم فقط
        var names = head.join("\n");
        for (i = 0; i < 7; i++) if (WD[new Date(ago(post, i)).getUTCDay()].test(names)) return ago(post, i);
        return post;
    }
    // نسخة للعرض: d = التاريخ المكتوب، p = تاريخ النشر
    function dated(list) {
        var out = [];
        list.forEach(function (r) { parts(r.x).forEach(function (x) { out.push({ d: written(x, r.d), p: r.d, t: r.t, x: x }); }); });
        return out;
    }
    // رسالة واحدة بداخلها تقارير أيام متعددة: تُفصل عند كل سطر تاريخ كامل
    function parts(x) {
        var out = [[]], n = 0;
        x.split("\n").forEach(function (l) {
            var w = west(l);
            if (n > 3 && w.length < 90 && /\d{4}\s*[\/.\-]\s*\d{1,2}\s*[\/.\-]\s*\d{1,2}|\d{1,2}\s*[\/.\-]\s*\d{1,2}\s*[\/.\-]\s*\d{4}/.test(w) && /^[^\p{L}\d]*(يوم|ليوم|تقرير|التقرير|الخاص|موقف|\d+\s*[\/.\-][\s\d\/.\-]+$)/u.test(w)) { out.push([]); n = 0; }
            if (l.trim()) n++;
            out[out.length - 1].push(l);
        });
        return out.map(function (a) { return a.join("\n").trim(); }).filter(Boolean);
    }

    // نص المحادثة ← { الاسم المختصر: [{ d, t, x }] } بترتيب النشر، بلا تكرار
    function parse(raw) {
        var s = clean(raw), re = /^\[(\d+)\/(\d+)\/(\d+)، (\d+):(\d+)(?::\d+)? (ص|م)\] ([^:\n]+): /gm, m, heads = [];
        while ((m = re.exec(s))) heads.push({ at: m.index, body: re.lastIndex, m: m });
        var out = {}, seen = {}, other = {}, z = function (n) { return String(n).padStart(2, "0"); };
        heads.forEach(function (h, i) {
            var g = h.m, by = g[7].trim(), x = tidy(s.slice(h.body, i + 1 < heads.length ? heads[i + 1].at : s.length));
            if (SKIP.test(by) || !isReport(x)) return;
            var p = PEOPLE.filter(function (q) { return q.match.test(by); })[0], id = key(x);
            if (!p) { other[by] = (other[by] || 0) + 1; return; }
            if (seen[id]) return;
            seen[id] = 1;
            (out[p.k] = out[p.k] || []).push({ d: g[3] + "-" + z(g[2]) + "-" + z(g[1]), t: z(+g[4] % 12 + (g[6] === "م" ? 12 : 0)) + ":" + g[5], x: x });
        });
        return { messages: heads.length, people: out, other: other };
    }
    function sortList(l) { return l.sort(function (a, b) { return (a.d + (a.p || "") + a.t).localeCompare(b.d + (b.p || "") + b.t); }); }
    // دمج الجديد مع المحفوظ: يرجع الوثائق التي تغيّرت فقط + الفهرس الجديد
    function merge(old, people) {
        var docs = {}, changed = {}, added = 0, index = [];
        old.forEach(function (d) { docs[d.person + "_" + d.month] = d.list.slice(); });
        Object.keys(people).forEach(function (k) {
            people[k].forEach(function (r) {
                var id = k + "_" + r.d.slice(0, 7), l = docs[id] = docs[id] || [], kx = key(r.x);
                if (l.some(function (o) { return key(o.x) === kx; })) return;
                l.push(r); changed[id] = 1; added++;
            });
        });
        PEOPLE.forEach(function (p) {
            var months = {}, all = [];
            Object.keys(docs).forEach(function (id) { if (id.indexOf(p.k + "_") === 0) all = all.concat(dated(docs[id])); });
            if (!all.length) return;
            sortList(all); all.forEach(function (r) { var m = r.d.slice(0, 7); months[m] = (months[m] || 0) + 1; }); var ws = works(p.k, all);
            index.push({ k: p.k, n: p.n, w: ws.length, top: count(ws, "topic").slice(0, 3).map(function (t) { return t[0]; }), first: all[0].d, last: all[all.length - 1].d, months: months });
        });
        return { added: added, index: index, docs: Object.keys(changed).map(function (id) { return { id: "wa_" + id, person: id.slice(0, -8), month: id.slice(-7), list: sortList(docs[id]) }; }) };
    }
    // الأيام الأحدث أولاً (التاريخ المكتوب)، وداخل اليوم حسب وقت النشر
    function byDay(list) {
        var out = [], map = {};
        sortList(list.slice()).forEach(function (r) { if (!map[r.d]) out.unshift(map[r.d] = { d: r.d, items: [] }); map[r.d].items.push(r); });
        return out;
    }
    // إحصائيات شخص من قائمة تقاريره. الانقطاع = أطول عدد أيام بين تقريرين متتاليين
    function stats(list) {
        var days = byDay(list).map(function (g) { return g.d; }).reverse(), n = 0, gap = { n: 0, from: "", to: "" }, months = {};
        list.forEach(function (r) { var c = tasks(r.x), m = r.d.slice(0, 7); n += c; months[m] = months[m] || { reports: 0, tasks: 0 }; months[m].reports++; months[m].tasks += c; });
        for (var i = 1; i < days.length; i++) { var g = Math.round((Date.parse(days[i]) - Date.parse(days[i - 1])) / 864e5); if (g > gap.n) gap = { n: g, from: days[i - 1], to: days[i] }; }
        return { reports: list.length, days: days.length, tasks: n, perReport: list.length ? Math.round(n / list.length * 10) / 10 : 0, gap: gap, months: months, first: days[0] || "", last: days[days.length - 1] || "" };
    }
    // إحصائيات المحتوى: كم عمل بكل موضوع وإجراء ومكان، مرتبة من الأكثر. b = العمل بلا تكرار الحساب
    function works(k, list) {
        var T = topics(), out = [];
        list.forEach(function (r) { items(r.x).forEach(function (x) { out.push({ d: r.d, x: x, topic: T.topic(k, x), action: T.action(x), place: T.places(x) }); }); });
        return out;
    }
    function topics() { return root.EngTopics || require("./engineer-topics.js"); }
    function count(ws, f) {
        var c = {}, other = topics().OTHER;
        ws.forEach(function (w) { [].concat(w[f]).forEach(function (n) { if (n) c[n] = (c[n] || 0) + 1; }); });
        return Object.keys(c).map(function (n) { return [n, c[n]]; }).sort(function (a, b) { return (a[0] === other) - (b[0] === other) || b[1] - a[1]; });
    }
    function total(p) { return Object.keys(p.months).reduce(function (a, m) { return a + p.months[m]; }, 0); }

    // أول ملف نصي داخل zip (بلا مكتبات)
    async function unzipText(buf) {
        var v = new DataView(buf), u = new Uint8Array(buf), e = u.length - 22;
        while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
        if (e < 0) throw new Error("bad-zip");
        var n = v.getUint16(e + 10, true), at = v.getUint32(e + 16, true);
        for (var i = 0; i < n; i++) {
            var nl = v.getUint16(at + 28, true), name = new TextDecoder().decode(u.subarray(at + 46, at + 46 + nl)), size = v.getUint32(at + 20, true), how = v.getUint16(at + 10, true), off = v.getUint32(at + 42, true);
            if (/\.txt$/i.test(name)) {
                var st = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true), part = u.slice(st, st + size);
                if (how === 0) return new TextDecoder().decode(part);
                if (typeof DecompressionStream === "undefined") throw new Error("no-unzip");
                return new Response(new Blob([part]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
            }
            at += 46 + nl + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
        }
        throw new Error("no-chat");
    }

    var Calc = { parse: parse, merge: merge, byDay: byDay, stats: stats, written: written, dated: dated, works: works, count: count, items: items, tasks: tasks, total: total, isReport: isReport, tidy: tidy, unzipText: unzipText, PEOPLE: PEOPLE };
    if (typeof module === "object" && module.exports) { module.exports = Calc; return; }

    // ---------- الواجهة ----------
    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js", COL = "reports";
    var DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
    var MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];
    var st = { people: null, failed: false, who: "", month: "", all: true, f: null, works: null, more: {}, q: "", lists: {}, busy: false };

    function $(id) { return document.getElementById(id); }
    function esc(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
    function msg(t, k) { if (typeof showMessage === "function") showMessage(t, k || "success"); }
    function dmy(d) { return d.split("-").reverse().join("/"); }
    function dayName(d) { var p = d.split("-"); return DAYS[new Date(+p[0], +p[1] - 1, +p[2]).getDay()]; }
    function monthName(m) { return MONTHS[+m.slice(5) - 1] + " " + m.slice(0, 4); }
    function time12(t) { var h = +t.slice(0, 2); return (h % 12 || 12) + ":" + t.slice(3) + (h < 12 ? " ص" : " م"); }
    function admin() { return typeof root.permIsAdmin === "function" && root.permIsAdmin(); }
    function spec(k) { var p = PEOPLE.filter(function (x) { return x.k === k; })[0]; return p ? p.s : ""; }
    function person() { return (st.people || []).filter(function (p) { return p.k === st.who; })[0]; }

    async function loadIndex() {
        try {
            var fs = await import(FS_URL), s = await fs.getDoc(fs.doc(root.firebaseDb, COL, "wa_index"));
            st.people = s.exists() ? s.data().people || [] : []; st.failed = false;
            if (st.people.length && s.data().v !== 2) refreshIndex(fs);
        } catch (e) { console.error("engineer reports", e); st.failed = true; }
        draw();
    }
    // فهرس محفوظ بتواريخ النشر (قبل الإصدار 176): يُعاد حسابه، ويحفظه المدير مرة واحدة
    async function refreshIndex(fs) {
        try {
            var snap = await fs.getDocs(fs.query(fs.collection(root.firebaseDb, COL), fs.where("wa", "==", true))), old = [];
            snap.forEach(function (d) { if (d.data().person) old.push(d.data()); });
            var m = merge(old, {}); if (!m.index.length) return;
            st.people = m.index; if (!st.who) draw();
            if (admin()) await fs.setDoc(fs.doc(root.firebaseDb, COL, "wa_index"), { wa: true, v: 2, people: m.index, updatedAt: fs.serverTimestamp() });
        } catch (e) { console.warn("engineer reports index", e); }
    }
    async function loadPerson(k) {
        if (st.lists[k]) return;
        try {
            var fs = await import(FS_URL), snap = await fs.getDocs(fs.query(fs.collection(root.firebaseDb, COL), fs.where("person", "==", k))), all = [];
            snap.forEach(function (d) { all = all.concat(d.data().list || []); });
            st.lists[k] = dated(all); st.works = null; sortList(st.lists[k]);
            var p = (st.people || []).filter(function (x) { return x.k === k; })[0], s = stats(st.lists[k]);
            if (p && s.reports) {   // الأعداد من التقارير نفسها حتى لو الفهرس قديم
                p.first = s.first; p.last = s.last; p.months = {};
                Object.keys(s.months).forEach(function (m) { p.months[m] = s.months[m].reports; });
                if (!p.months[st.month] && st.who === k) st.month = p.last.slice(0, 7);
            }
        } catch (e) { console.error("engineer reports", e); msg("تعذر تحميل التقارير", "error"); }
        if (st.who === k) draw();
    }

    function peopleHtml() {
        if (st.failed) return '<p class="er-empty">تعذر تحميل تقارير المهندسين. تأكد من الاتصال وافتح القسم مرة ثانية.</p>';
        if (!st.people) return '<p class="er-empty">جارٍ التحميل…</p>';
        if (!st.people.length) return '<p class="er-empty">لا توجد تقارير مستوردة بعد.' + (admin() ? " اضغط «استيراد من واتساب» واختر ملف محادثة كروب تقارير الصيانة." : "") + "</p>";
        return '<div class="er-people">' + st.people.slice().sort(function (a, b) { return total(b) - total(a); }).map(function (p) {
            return '<button type="button" class="er-person" onclick="EngReports.open(\'' + p.k + "')\"><span><b>" + esc(p.n) + "</b><small>" + esc((p.top || []).join("، ") || spec(p.k)) + "</small></span><span class=\"er-n\"><b>" + total(p) + "</b><small>تقرير" + (p.w ? "، " + p.w.toLocaleString("en-US") + " عمل" : "") + "<br>آخرها " + dmy(p.last) + "</small></span></button>";
        }).join("") + "</div>";
    }
    function nextMonth(m) { var y = +m.slice(0, 4), n = +m.slice(5) + 1; return n > 12 ? y + 1 + "-01" : y + "-" + String(n).padStart(2, "0"); }
    function statsHtml(p) {
        var list = st.lists[p.k]; if (!list) return "";
        var s = stats(list), top = 0, bars = "", box = function (l, v, sub) { return "<div><dt>" + l + "</dt><dd>" + v + (sub ? "<small>" + sub + "</small>" : "") + "</dd></div>"; };
        Object.keys(s.months).forEach(function (m) { top = Math.max(top, s.months[m].reports); });
        for (var m = s.first.slice(0, 7), end = s.last.slice(0, 7); m && m <= end; m = nextMonth(m)) {
            var c = s.months[m] ? s.months[m].reports : 0;
            bars += '<button type="button" class="' + (m === st.month ? "is-on" : "") + '"' + (c ? "" : " disabled") + ' aria-label="' + monthName(m) + "، " + c + ' تقرير" onclick="EngReports.month(\'' + m + "')\"><b>" + c + '</b><i style="height:' + (c / top * 72).toFixed(0) + 'px"></i><span>' + +m.slice(5) + "</span></button>";
        }
        return '<section class="er-stats"><dl>' + box("التقارير", s.reports) + box("أيام التقارير", s.days) + box("الأعمال المكتوبة", s.tasks.toLocaleString("en-US"), "معدل " + s.perReport + " بالتقرير") +
            box("أطول انقطاع", s.gap.n > 1 ? s.gap.n + " يوم" : "—", s.gap.n > 1 ? dmy(s.gap.from) + " إلى " + dmy(s.gap.to) : "") + "</dl>" +
            '<h4>التقارير بكل شهر</h4><div class="er-bars">' + bars + "</div></section>" + contentHtml(p);
    }
    function scope() { return (st.works || []).filter(function (w) { return st.all || w.d.slice(0, 7) === st.month; }); }
    function contentHtml(p) {
        if (!st.works) st.works = works(p.k, st.lists[p.k]);
        var ws = scope(), group = function (f, title, max) {
            var l = count(ws, f), top = l.reduce(function (a, x) { return Math.max(a, x[1]); }, 1), open = st.more[f], shown = open ? l : l.slice(0, max);
            if (!l.length) return "";
            return "<h4>" + title + '</h4><div class="er-topics">' + shown.map(function (x) {
                var on = st.f && st.f.f === f && st.f.n === x[0];
                return '<button type="button" aria-pressed="' + on + '" onclick="EngReports.pick(\'' + f + "','" + x[0] + '\')"><span>' + esc(x[0]) + "</span><b>" + x[1] + "<small>" + (x[1] / ws.length < .01 ? "أقل من 1" : Math.round(x[1] / ws.length * 100)) + '%</small></b><i style="width:' + Math.max(1.5, x[1] / top * 100).toFixed(1) + '%"></i></button>';
            }).join("") + "</div>" + (l.length > max ? '<button type="button" class="er-more" onclick="EngReports.more(\'' + f + "')\">" + (open ? "عرض أقل" : "عرض الكل (" + l.length + ")") + "</button>" : "");
        };
        return '<section class="er-stats"><header class="er-head"><h3>إحصائيات الأعمال</h3><div class="er-scope"><button type="button" aria-pressed="' + st.all + '" onclick="EngReports.scope(true)">كل المدة</button><button type="button" aria-pressed="' + !st.all + '" onclick="EngReports.scope(false)">' + monthName(st.month) + "</button></div></header>" +
            '<p class="er-hint">' + ws.length.toLocaleString("en-US") + " عمل، مصنفة تلقائياً حسب المكتوب. اضغط على أي سطر حتى تطلع أعماله.</p>" + group("topic", "نوع الشغل", 8) + group("action", "شنو سوّى", 5) + group("place", "وين (المكتوب مكانه فقط)", 6) + "</section>";
    }
    function daysHtml() {
        var list = st.lists[st.who], q = st.q.trim().toLowerCase();
        if (!list) return '<p class="er-empty">جارٍ التحميل…</p>';
        if (st.f && !q) return pickedHtml();
        // البحث بكل الأشهر، وبلا بحث يُعرض الشهر المختار
        var days = byDay(list.filter(function (r) { return q ? r.x.toLowerCase().indexOf(q) >= 0 : r.d.slice(0, 7) === st.month; }));
        if (!days.length) return '<p class="er-empty">' + (q ? "ماكو نتيجة لهذا البحث." : "ماكو تقارير بهذا الشهر.") + "</p>";
        return days.map(function (g, i) {
            return '<details class="er-day"' + (i === 0 || (q && days.length < 6) ? " open" : "") + "><summary><b>" + dayName(g.d) + "</b> <span>" + dmy(g.d) + "</span>" + (g.items.length > 1 ? "<small>" + g.items.length + " تقارير</small>" : "") + "</summary>" +
                g.items.map(function (r) { return '<article><time>نُشر ' + (r.p !== r.d ? dayName(r.p) + " " + dmy(r.p) + "، " : "") + time12(r.t) + "</time><p>" + esc(r.x) + "</p></article>"; }).join("") + "</details>";
        }).join("");
    }
    // أعمال الموضوع المختار، مجمعة حسب اليوم، والأحدث أولاً
    function pickedHtml() {
        var f = st.f, ws = scope().filter(function (w) { return [].concat(w[f.f]).indexOf(f.n) >= 0; }).reverse(), out = "", day = "";
        ws.slice(0, st.limit).forEach(function (w) { if (w.d !== day) { out += (day ? "</ul>" : "") + "<h5>" + dayName(w.d) + " <span>" + dmy(w.d) + "</span></h5><ul>"; day = w.d; } out += "<li>" + esc(w.x) + "</li>"; });
        return '<section class="er-picked"><header class="er-head"><div><h3>' + esc(f.n) + "</h3><p>" + ws.length + " عمل، " + (st.all ? "كل المدة" : monthName(st.month)) + '</p></div><button type="button" class="er-more" onclick="EngReports.pick()">رجوع للتقارير</button></header>' + out + (day ? "</ul>" : "") +
            (ws.length > st.limit ? '<button type="button" class="er-more" onclick="EngReports.moreWorks()">عرض المزيد (' + (ws.length - st.limit) + ")</button>" : "") + "</section>";
    }
    function draw() {
        var box = $("engReports"), site = $("siteReports"), back = document.querySelector("#reportsPage .navigation button"), p = person();
        if (!box) return;
        if (site) site.hidden = !!p;
        if (back) { back.textContent = p ? "→ التقارير" : "→ النظام"; back.setAttribute("onclick", p ? "EngReports.back()" : "openSystem()"); }
        if (!p) {
            box.innerHTML = '<header class="er-head"><h3>تقارير المهندسين</h3>' + (admin() ? '<label class="er-import' + (st.busy ? " is-busy" : "") + '">' + (st.busy ? "جارٍ الاستيراد…" : "استيراد من واتساب") + '<input type="file" accept=".zip,.txt,application/zip,text/plain"' + (st.busy ? " disabled" : "") + ' onchange="EngReports.importFile(this)"></label>' : "") + "</header>" + peopleHtml();
            return;
        }
        box.innerHTML = '<header class="er-head"><div><h3>' + esc(p.n) + "</h3><p>" + esc(spec(p.k)) + "، " + total(p) + " تقرير، من " + dmy(p.first) + " إلى " + dmy(p.last) + "</p></div></header>" + statsHtml(p) +
            '<div class="er-tools"><select aria-label="الشهر" onchange="EngReports.month(this.value)">' + Object.keys(p.months).sort().reverse().map(function (m) { return '<option value="' + m + '"' + (m === st.month ? " selected" : "") + ">" + monthName(m) + " (" + p.months[m] + ")</option>"; }).join("") + "</select>" +
            '<input type="search" aria-label="بحث" placeholder="ابحث بكل تقاريره" value="' + esc(st.q) + '" oninput="EngReports.search(this.value)"></div><div id="erDays">' + daysHtml() + "</div>";
    }

    function reset(k) { st.who = k; st.q = ""; st.all = true; st.f = null; st.works = null; st.more = {}; st.limit = 60; }

    async function importFile(input) {
        var f = input.files && input.files[0]; input.value = "";
        if (!f || st.busy) return;
        if (!requireLoginForWrite(function () {}, "reports", "add") || !admin()) return;
        st.busy = true; draw();
        try {
            var buf = await f.arrayBuffer(), h = new Uint8Array(buf, 0, 2), text = h[0] === 0x50 && h[1] === 0x4b ? await unzipText(buf) : new TextDecoder().decode(buf);
            var r = parse(text), fs = await import(FS_URL), db = root.firebaseDb;
            if (!Object.keys(r.people).length) throw new Error("no-reports");
            var snap = await fs.getDocs(fs.query(fs.collection(db, COL), fs.where("wa", "==", true))), old = [];
            snap.forEach(function (d) { if (d.data().person) old.push(d.data()); });
            var m = merge(old, r.people);
            if (m.added) {
                if (!root.confirm("لكيت " + m.added + " تقرير جديد لـ" + m.index.length + " أسماء. تريد تضيفها؟")) return;
                var b = fs.writeBatch(db);
                m.docs.forEach(function (d) { b.set(fs.doc(db, COL, d.id), { wa: true, person: d.person, month: d.month, list: d.list }); });
                b.set(fs.doc(db, COL, "wa_index"), { wa: true, v: 2, people: m.index, updatedAt: fs.serverTimestamp() });
                await b.commit();
                try { root.ActivityLog.log("reports", "edit", "استيراد " + m.added + " تقرير من واتساب"); } catch (e) {}
            }
            st.people = m.index; st.lists = {};
            var un = Object.keys(r.other);
            msg((m.added ? "انضاف " + m.added + " تقرير" : "ماكو تقارير جديدة بهذا الملف") + (un.length ? ". أسماء غير معروفة ما انضافت: " + un.join("، ") : ""));
        } catch (e) {
            console.error("engineer reports import", e);
            msg(e.message === "no-reports" || e.message === "no-chat" || e.message === "bad-zip" ? "ما لكيت تقارير بهذا الملف. اختر ملف تصدير محادثة واتساب (zip)." : e.message === "no-unzip" ? "متصفحك ما يفتح zip. فك الضغط واختر ملف _chat.txt" : e.code === "permission-denied" ? "ما عندك صلاحية إضافة تقارير" : "ما انحفظت التقارير. تأكد من الإنترنت وحاول مرة ثانية.", "error");
        } finally { st.busy = false; draw(); }
    }

    root.EngReports = { unzipText: unzipText,
        Calc: Calc, importFile: importFile,
        show: function () { reset(""); draw(); loadIndex(); },
        back: function () { reset(""); draw(); root.scrollTo(0, 0); },
        open: function (k) { reset(k); var p = person(); if (!p) return; st.month = p.last.slice(0, 7); draw(); root.scrollTo(0, 0); loadPerson(k); },
        month: function (m) { st.month = m; st.q = ""; st.f = null; draw(); },
        scope: function (all) { st.all = all; draw(); },
        more: function (f) { st.more[f] = !st.more[f]; draw(); },
        moreWorks: function () { st.limit += 60; $("erDays").innerHTML = daysHtml(); },
        pick: function (f, n) {
            st.f = f && !(st.f && st.f.f === f && st.f.n === n) ? { f: f, n: n } : null; st.q = ""; st.limit = 60; draw();
            if (st.f) $("erDays").scrollIntoView({ behavior: "smooth", block: "start" });
        },
        search: function (q) { st.q = q; $("erDays").innerHTML = daysHtml(); }
    };
})(typeof window !== "undefined" ? window : this);
