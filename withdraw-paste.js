/* withdraw-paste.js — قراءة رسائل كروب «مخزن تسليم مواد» وتحويلها لحركات سحب جاهزة للمراجعة.
 * دوال نقية بلا DOM ولا Firebase، وما تحفظ شي: الواجهة بـ withdrawals.js.  node tests/withdraw-paste.test.js
 * تقبل رسالة وحدة منسوخة، أو عدة رسائل، أو محادثة كاملة. الشي غير الواضح ينكتب بـ warn حتى ينتبه له المستخدم. */
(function (root, factory) {
    var api = factory();
    if (typeof module === "object" && module.exports) module.exports = api; else root.WithdrawPaste = api;
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";
    function norm(t) {
        return String(t == null ? "" : t).trim().toLowerCase().replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ");
    }
    function clean(t) {
        return String(t == null ? "" : t).replace(/\r/g, "").replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, "").replace(/[\u00A0\u202F]/g, " ")
            .replace(/[٠-٩]/g, function (c) { return c.charCodeAt(0) - 0x0660; }).replace(/[۰-۹]/g, function (c) { return c.charCodeAt(0) - 0x06F0; }).replace(/٫/g, ".");
    }
    function z(n) { return String(n).padStart(2, "0"); }

    // ---------- تقسيم النص إلى رسائل ----------
    // آيفون: [26/12/2026، 1:04:03 م] الاسم: النص     أندرويد: 26/12/2026، 1:04 م - الاسم: النص
    var HEAD = /^\[?(\d{1,2})\/(\d{1,2})\/(\d{2,4})[،,]?\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(ص|م|am|pm)?\s*(?:\]|\s-)\s*([^:\n]{1,60}):\s?(.*)$/i;
    function split(text) {
        var out = [], cur = null, loose = [];
        clean(text).split("\n").forEach(function (line) {
            var m = HEAD.exec(line.trim());
            if (m) {
                var h = +m[4], ap = (m[6] || "").toLowerCase();
                if ((ap === "م" || ap === "pm") && h < 12) h += 12;
                if ((ap === "ص" || ap === "am") && h === 12) h = 0;
                out.push(cur = { date: (m[3].length === 2 ? "20" + m[3] : m[3]) + "-" + z(m[2]) + "-" + z(m[1]), time: z(h) + ":" + m[5], sender: m[7].trim(), text: m[8] });
            } else if (cur) cur.text += "\n" + line; else loose.push(line);
        });
        var t = loose.join("\n").trim();
        if (t) out.unshift({ date: "", time: "", sender: "", text: t });
        return out.map(function (x) { x.text = x.text.trim(); return x; }).filter(function (x) { return x.text; });
    }

    // ---------- الكلمات المعروفة ----------
    var UNITS = { "قطعه": "قطعة", "متر": "متر", "م": "متر", "كغم": "كغم", "كيلو": "كغم", "لتر": "لتر", "علبه": "علبة", "كارتون": "كارتون", "كارتونه": "كارتون", "رول": "رول", "كيس": "كيس", "باكيت": "باكيت", "باكيتات": "باكيت", "سيت": "سيت", "طن": "طن", "سطل": "سطل", "بطل": "بطل", "درزن": "درزن", "بند": "بند", "عدد": "عدد" };
    var MEASURE = { "ملم": 1, "سم": 1, "انج": 1, "واط": 1, "امبير": 1, "فولت": 1 };   // قياس من اسم المادة، مو كمية
    var DESTS = [["اداره مقر المستشفي", "إدارة مقر المستشفى"], ["اداره المقر", "إدارة المقر"], ["اداره المستشفي", "إدارة المستشفى"], ["المطبخ"], ["المطعم"], ["المحرقه", "المحرقة"], ["الاستشاريه", "الاستشارية"], ["استشاريه", "الاستشارية"], ["استشاري", "الاستشارية"], ["الاستشاري", "الاستشارية"], ["الصيانه", "الصيانة"], ["الحدائق"], ["الكفتيريا"], ["الكافتريا", "الكفتيريا"], ["الطوارئ"], ["قسم الطوارئ"], ["العمليات"], ["المختبر"], ["الصيدليه", "الصيدلية"], ["الاشعه", "الأشعة"], ["الردهات"], ["التنظيف"], ["الكهرباء"], ["الميكانيك"]];
    var PLACE = /^(حمام|حمامات|غرفه|صاله|ردهه|طابق|الطابق|بنايه|البنايه|البوابه|ممر|سطح)$/;
    var COLOR = /^(اسود|اصفر|احمر|ازرق|اخضر|ابيض|رصاصي|برتقالي|شفاف)$/;
    var SKIP = /^(لم يتم ادراج|تم حذف هذه الرساله|لقد حذفت|لقد ازلت|لقد انشات|الرسائل والمكالمات|.{0,50} اضاف |.*(غادر|omitted$|end-to-end encrypted))/;

    // المخزن يطلع من النص أولاً لأن بيه أرقام («كرفان 6م») تنحسب كمية بالغلط
    var STORES = [[/مخزن\s+المقيم/, "مخزن المقيم"], [/(?:مخزن\s+)?كرفان\s*6\s*(?:متر|م(?![\u0621-\u064A]))/, "مخزن كرفان 6 متر"], [/مخزن\s+(?:بناي[ةه]\s*)?6(?!\d)/, "مخزن بناية 6"], [/(?:مخزن\s+)?حاوي[ةه]\s*(?:رقم\s*)?([1-6])(?!\d)/, "حاوية رقم $1"], [/(?:مخزن\s+)القاع[ةه]/, "القاعة"]];
    function takeStore(t) {
        for (var i = 0; i < STORES.length; i++) {
            var m = STORES[i][0].exec(t);
            if (m) return { store: STORES[i][1].replace("$1", m[1] || ""), sure: !/^مخزن\s+6$/.test(m[0].trim()), text: t.slice(0, m.index) + " " + t.slice(m.index + m[0].length) };
        }
        return { store: "", sure: true, text: t };
    }
    function tokens(t) {
        return t.replace(/\bA\s*([345])\b/gi, "A$1").replace(/(\d)\s*[*×xX]\s*(\d)/g, "$1×$2").replace(/(^|[^\d×.])(\d{2,3})\s+(\d{2,3})(?![\d×.])/g, "$1$2×$3")
            .replace(/([\u0621-\u064A])(\d)/g, "$1 $2").replace(/(\d)([\u0621-\u064A])/g, "$1 $2")
            .replace(/(\d)\.(?=\s|$)/g, "$1 | ").replace(/[\n،,؛;]+/g, " | ").replace(/(^|\s)م\s*[\/.]\s*(?=[\u0621-\u064A])/g, "$1م. ").replace(/(^|\s)[\/\\\-–:.]+(?=\s|$)/g, " ")
            .split(/\s+/).filter(Boolean);
    }
    function isNum(w) { return /^\d+(\.\d+)?$/.test(w || ""); }
    function unitOf(w) { return UNITS[norm(w)]; }

    // ---------- الأسماء المسجلة قبل ----------
    // «فرشت» و«فرشة» نفس الكلمة
    function words(name) { return uniq(norm(name).split(" ").filter(Boolean).map(function (w) { return w.length > 3 ? w.replace(/ت$/, "ه") : w; })); }
    // «ابرهيم» و«ابراهيم» نفس الاسم: الألف داخل الكلمة لا تفرق
    function person(name) { return norm(name).replace(/([^\s])ا/g, "$1"); }
    function uniq(l) { return l.filter(function (x, i) { return l.indexOf(x) === i; }); }
    function inside(a, b) { return a.every(function (w) { return b.indexOf(w) >= 0; }); }
    // نفس الكلمات بأي ترتيب = نفس المادة. وإذا كلمات الرسالة جزء من اسم واحد فقط، نأخذه وننبّه.
    function known(name, items) {
        var w = words(name), same = items.filter(function (i) { var k = words(i.name); return k.length === w.length && inside(w, k); });
        if (same.length) return { item: same[0], exact: true };
        if (w.length < 2) return null;
        var part = items.filter(function (i) { return inside(w, words(i.name)); });
        part = part.filter(function (i, n) { return part.findIndex(function (j) { return norm(j.name) === norm(i.name); }) === n; });
        return part.length === 1 ? { item: part[0], exact: false } : part.length ? { many: part } : null;
    }
    function tidy(list) {
        var seen = {}, w = list.filter(function (x) { var c = norm(x); if (!COLOR.test(c)) return true; if (seen[c]) return false; return (seen[c] = 1); });
        // «أكياس نفايات اصفر 70×90» ← «أكياس نفايات 70×90 اصفر»
        var n = w.findIndex(function (x, i) { return COLOR.test(norm(x)) && /^\d+×\d+$/.test(w[i + 1] || ""); });
        if (n >= 0) w.splice(n, 2, w[n + 1], w[n]);
        return w.join(" ");
    }
    // أول جهة معروفة بالكلمات: { at, len, name }
    function findDest(list, dests) {
        var n = list.map(norm);
        for (var at = 0; at < n.length; at++) for (var len = Math.min(4, n.length - at); len > 0; len--) {
            var s = n.slice(at, at + len).join(" "), hit = dests[s] || dests[s.replace(/^لل/, "ال")];
            if (hit) return { at: at, len: len, name: hit };
        }
        return null;
    }

    // نص رسالة وحدة ← { kind, items, receiver, dest, store, note, warn } أو null إذا مو حركة
    function parse(text, ctx) {
        ctx = ctx || {};
        var items = ctx.items || [], raw = clean(text).trim(), warn = [], dests = {}, kind = "take", note = "", receiver = "", dest = "";
        if (!raw || SKIP.test(norm(raw))) return null;
        DESTS.forEach(function (d) { dests[d[0]] = d[1] || d[0]; });
        (ctx.dests || []).forEach(function (d) { var k = norm(d); if (k && !dests[k]) dests[k] = d; });
        var S = takeStore(raw); if (!S.sure) warn.push("بالرسالة «مخزن 6»، تأكد من المخزن");
        var body = S.text;
        if (/^\s*(وصول|واصل|استلام|تم استلام)\s/.test(body)) {
            kind = "in";
            var ls = body.trim().split("\n"); body = ls[0].replace(/^\s*(وصول|واصل|تم استلام|استلام)\s/, "");
            if (ls.length > 1) warn.push("بالرسالة سطر ثاني، سجله بحركة وحده إذا يحتاج");
        }
        var T = tokens(body), out = [], buf = [], i = 0;
        function push(qty, unit) { if (buf.length) out.push({ w: buf, qty: qty, unit: unit }); buf = []; }
        while (i < T.length) {
            var w = T[i], n = norm(w);
            if (w === "|" || (!buf.length && (n === "مع" || n === "و"))) { i++; continue; }
            if (n === "عدد" && buf.length) {
                if (isNum(T[i + 1])) { var u1 = unitOf(T[i + 2]); push(+T[i + 1], u1 || ""); i += u1 ? 3 : 2; } else { push(null, ""); i++; }
                continue;
            }
            if (isNum(w)) {
                var u = unitOf(T[i + 1]), nx = T[i + (u ? 2 : 1)];
                if (MEASURE[norm(T[i + 1])]) { buf.push(w, T[i + 1]); i += 2; continue; }
                if (!buf.length) { // «20 بولبرن عربة»: الرقم قبل الاسم
                    var q = +w, j = i + (u ? 2 : 1), nm = [];
                    while (j < T.length && !isNum(T[j]) && T[j] !== "|" && norm(T[j]) !== "عدد") nm.push(T[j++]);
                    var d0 = findDest(nm, dests); if (d0) { j -= nm.length - d0.at; nm = nm.slice(0, d0.at); }
                    buf = nm; push(q, u || ""); i = Math.max(j, i + 1); continue;
                }
                // «صبغ 18 لتر 2 سطل» أو «جوي 25 عدد 4»: الرقم الأول من الاسم
                if (isNum(nx) || (norm(nx) === "عدد" && isNum(T[i + (u ? 3 : 2)]))) { buf.push(w); if (u) buf.push(T[i + 1]); i += u ? 2 : 1; continue; }
                push(+w, u || ""); i += u ? 2 : 1; continue;
            }
            buf.push(w); i++;
        }
        // الباقي بعد آخر كمية: مادة بلا عدد («مع بخاخ جام») ثم الجهة والمستلم
        var tail = buf, loose = false;
        if (tail.length) {
            var before = T.slice(0, T.length - tail.length), prev = norm(before[before.length - 1]);
            loose = !out.length || prev === "مع" || prev === "و";
        }
        tail = tail.slice();
        function cut(re) { var k = tail.findIndex(function (x) { return re.test(norm(x)); }); if (k < 0) return null; var r = tail.slice(k + 1); tail = tail.slice(0, k); return r; }
        var D, who = cut(/^(المستلم|الي|بيد|استلمها)$/);
        if (who) receiver = who.join(" ");
        if (loose && tail.length) {
            D = findDest(tail, dests);
            var nameW = D ? tail.slice(0, D.at) : tail; tail = D ? tail.slice(D.at) : [];
            if (nameW.length && norm(nameW[nameW.length - 1]) === "قسم") nameW = nameW.slice(0, -1);
            if (nameW.length) out.push({ w: nameW, qty: null, unit: "" });
        }
        // مكان الشغل («حمام العمليات») ملاحظة، مو جهة ولا اسم
        function place(list) { var k = list.findIndex(function (x) { return PLACE.test(norm(x)); }); if (k < 0) return list; note = list.slice(k).join(" "); return list.slice(0, k); }
        tail = place(tail);
        D = findDest(tail, dests);
        if (D) { dest = D.name; tail.splice(D.at, D.len); }
        tail = tail.filter(function (x) { return norm(x) !== "قسم"; });
        if (receiver) { var R = place(receiver.split(" ")); var D2 = !dest && findDest(R, dests); if (D2) { dest = D2.name; R.splice(D2.at, D2.len); } receiver = R.join(" "); if (tail.length) note = [tail.join(" "), note].filter(Boolean).join("، "); }
        else receiver = tail.join(" ");
        // الاسم المسجل قبل أولى من كتابة الرسالة («محمد ابرهيم»)
        var p = (ctx.people || []).find(function (x) { return person(x) === person(receiver); }); if (p) receiver = p;

        var hasQty = out.some(function (o) { return o.qty !== null; }), hasKnown = false;
        // «قاصر بطل ... خاولي مسح جام عدد 1»: اسمان مسجلان ملصوقان = مادتان، والعدد للأخيرة
        out = out.reduce(function (all, o) {
            for (var k = 2; k < o.w.length - 1; k++) {
                var a = known(o.w.slice(0, k).join(" "), items), b = known(o.w.slice(k).join(" "), items);
                if (a && a.exact && b && b.exact) return all.concat({ w: o.w.slice(0, k), qty: null, unit: "" }, { w: o.w.slice(k), qty: o.qty, unit: o.unit });
            }
            return all.concat(o);
        }, []);
        var list = out.map(function (o) {
            if (!o.unit && o.w.length > 1 && norm(o.w[0]) === "بند") o = { w: o.w.slice(1), qty: o.qty, unit: "بند" };
            var name = tidy(o.w), k = known(name, items), r = { name: name, qty: o.qty, unit: o.unit || "عدد" };
            if (k && k.many) warn.push("«" + name + "» ممكن " + k.many.slice(0, 3).map(function (i) { return "«" + i.name + "»"; }).join(" أو ") + "، اختار الاسم");
            else if (k) {
                hasKnown = true; r.name = k.item.name;
                if (!o.unit) r.unit = k.item.unit;
                if (!k.exact) warn.push("«" + name + "» اعتبرتها «" + k.item.name + "»");
            }
            if (r.qty === null) warn.push("«" + r.name + "» بلا عدد");
            return r;
        });
        // كلام عادي: لا كمية ولا مادة معروفة ولا مخزن ولا جهة
        if (!list.length || (!hasQty && !hasKnown && !(S.store && dest) && !/(^|\s)عدد(\s|$)/.test(raw))) return null;
        if (list.some(function (r) { return r.qty === 0; })) list.forEach(function (r) { if (r.qty === 0) r.qty = null; });
        if (!receiver && kind === "take") warn.push("المستلم ما مكتوب");
        if (!S.store) warn.push("المخزن ما مكتوب");
        return { kind: kind, items: list, receiver: receiver, dest: dest, store: S.store, note: note, warn: warn };
    }

    // ---------- المسجل قبل ----------
    function mins(t) { return t ? +t.slice(0, 2) * 60 + +t.slice(3) : null; }
    function sameItem(i, j) { var x = words(i.name), y = words(j.name); return (i.qty === null || i.qty === j.qty) && (inside(x, y) || inside(y, x)); }
    // اسمان مكتوبان وما بيناتهم كلمة مشتركة = شخصان
    function sameWho(a, b) { if (!a || !b) return true; var y = person(b).split(" "); return person(a).split(" ").some(function (w) { return w.length > 2 && y.indexOf(w) >= 0; }); }
    // المقارنة مادة مادة، لأن رسالة وحدة ممكن تكون مسجلة بعدة حركات. كل مادة مسجلة تنحسب لرسالة وحدة فقط.
    // same: { row, sure } إذا كل الرسالة مسجلة (sure = نفس اليوم والوقت). وإذا قسم منها فقط، تبقى الناقصة وينذكر المسجل بـ warn.
    function match(list, rows, timeOf) {
        var used = {}, T = timeOf || function (r) { return r.time || ""; };
        function gap(m, r) { var a = mins(m.time), b = mins(T(r)); return a === null || b === null ? 9999 : Math.abs(a - b); }
        function find(m, i, sure, taken) {
            var best = null;
            rows.forEach(function (r) {
                if ((r.kind === "in" ? "in" : "take") !== m.kind || (m.date && r.date !== m.date) || (sure && (!m.date || gap(m, r) > 5)) || !sameWho(m.receiver, r.receiver)) return;
                r.items.forEach(function (j, n) {
                    var key = r.id + "|" + n; if (used[key] || taken[key] || !sameItem(i, j)) return;
                    var c = { key: key, row: r, gap: gap(m, r), exact: norm(i.name) === norm(j.name) ? 0 : 1 };
                    if (!best || c.row.date > best.row.date || (c.row.date === best.row.date && (c.gap - best.gap || c.exact - best.exact) < 0)) best = c;
                });
            });
            return best;
        }
        [true, false].forEach(function (sure) {
            list.forEach(function (m) {
                if (m.same || (!sure && m.part)) return;
                var taken = {}, hit = m.items.map(function (i) { var c = find(m, i, sure, taken); if (c) taken[c.key] = 1; return c; }), got = hit.filter(Boolean);
                if (!got.length || (!sure && got.length < hit.length)) return;
                Object.keys(taken).forEach(function (k) { used[k] = 1; });
                if (got.length === hit.length) { m.same = { row: got[0].row, sure: sure }; return; }
                m.part = m.items.filter(function (i, n) { return hit[n]; });
                m.items = m.items.filter(function (i, n) { return !hit[n]; });
                m.warn = m.warn.concat("من نفس الرسالة مسجل قبل: " + m.part.map(function (i) { return i.name; }).join("، "));
            });
        });
        return list;
    }
    // النص كله ← { moves: الحركات بترتيب الرسائل, skipped: رسائل ما بيها حركة }
    function read(text, ctx, rows, timeOf) {
        var moves = [], skipped = [];
        split(text).forEach(function (m) {
            var p = parse(m.text, ctx);
            if (p) moves.push(Object.assign(p, { date: m.date, time: m.time, sender: m.sender, text: m.text }));
            else if (!SKIP.test(norm(m.text))) skipped.push(m);
        });
        return { moves: match(moves, rows || [], timeOf), skipped: skipped };
    }
    return { split: split, parse: parse, match: match, read: read };
});
