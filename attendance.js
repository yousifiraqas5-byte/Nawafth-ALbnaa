/* ============================================================
 * attendance.js — «جدول الدوام» ضمن النظام: جدول شهري، سطر لكل موظف وخانة لكل يوم
 * المجموعة في Firestore: attendance
 *   staff      { people: { <id>: { n: الاسم, j: العمل, o: الترتيب, off: true إذا رُفع من الجدول,
 *                fx: [{ c: رمز الشفت الثابت, a: من تاريخ, b: إلى تاريخ (غير داخل، وفارغ = مستمر) }] } } }
 *   الشفت الثابت يُحسب عند العرض لكل الأيام ما عدا الجمعة، والمكتوب بالخانة يغلبه. "-" = خانة ممسوحة عمداً فوق شفت ثابت
 *   دور الجمعة = شفتين. كل من يداوم الجمعة (ولو ليلي فقط) يستحق يوم تعويض (t). الباقي له = الجمع التي مرّت − أيام التعويض المسجلة، بكل الأشهر
 *   YYYY-MM    { month, days: { <id>: { "1": "m", "2": "v", ... } } }     الرموز في CODES
 * كل تغيير يُدمج (merge) بخانته فقط، فلا يمسح شغل مستخدم آخر بنفس الوقت.
 * الموظف المرفوع يبقى ظاهراً بالأشهر التي له دوام فيها.
 * لا تُكتب أسماء الموظفين هنا: المستودع مكشوف.   الدوال النقية: node tests/attendance.test.js
 * ============================================================ */
(function (root) {
    "use strict";
    // work: يُحسب دواماً. s: الحرف داخل الخانة
    var CODES = [
        { k: "m", s: "ص", n: "صباحي", h: "7 إلى 3", work: true }, { k: "e", s: "م", n: "مسائي", h: "3 إلى 11", work: true }, { k: "n", s: "ل", n: "ليلي", h: "11 إلى 7", work: true },
        { k: "f", s: "ج", n: "دور الجمعة", h: "شفتين", work: true, x: 2 },
        { k: "r", s: "ر", n: "راحة" }, { k: "v", s: "إ", n: "إجازة" }, { k: "t", s: "ت", n: "تعويض", h: "بدل الجمعة" }, { k: "a", s: "غ", n: "غياب" }
    ];
    var BY = {}; CODES.forEach(function (c) { BY[c.k] = c; });
    // محتوى الخانة: رمز واحد، أو شفتين بيوم الجمعة ("en" = مسائي وليلي)
    function parts(v) { return String(v || "").split("").map(function (k) { return BY[k]; }).filter(Boolean); }
    function works(v) { return parts(v).some(function (c) { return c.work; }); }
    // دور الجمعة شفتين، وغيره حسب المكتوب: ليلي الجمعة وحده شفت واحد
    function worth(v) { return !works(v) ? 0 : v === "f" ? 2 : parts(v).length; }
    // كتابة شفت بخانة الجمعة: يُضاف للموجود (آخر شفتين)، وإعادة ضغط الموجود تشيله. باقي الأيام: استبدال
    function paint(cur, k, m, d) {
        if (weekday(m, d) !== 5 || "men".indexOf(k) < 0 || !/^[men]+$/.test(cur)) return k;
        if (cur.indexOf(k) >= 0) return cur.replace(k, "");
        return (cur.slice(-1) + k).split("").sort(function (a, b) { return "men".indexOf(a) - "men".indexOf(b); }).join("");
    }
    var DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
    var MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];

    function daysIn(m) { return new Date(+m.slice(0, 4), +m.slice(5), 0).getDate(); }
    function weekday(m, d) { return new Date(+m.slice(0, 4), +m.slice(5) - 1, d).getDay(); }
    function shift(m, by) { var d = new Date(+m.slice(0, 4), +m.slice(5) - 1 + by, 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); }
    function monthName(m) { return MONTHS[+m.slice(5) - 1] + " " + m.slice(0, 4); }
    function iso(m, d) { return m + "-" + String(d).padStart(2, "0"); }
    function fixedOn(p, m, d) {
        if (weekday(m, d) === 5) return "";
        var x = iso(m, d), f = ((p && p.fx) || []).filter(function (r) { return x >= r.a && (!r.b || x < r.b); })[0];
        return f ? f.c : "";
    }
    // دوام الموظف الفعلي بالشهر = الشفت الثابت + المكتوب فوقه
    function marksOf(p, m, own) {
        var out = {};
        for (var d = 1; d <= daysIn(m); d++) { var c = (own || {})[d] || fixedOn(p, m, d); if (c && c !== "-") out[d] = c; }
        return out;
    }
    // تغيير الشفت الثابت من يوم معيّن: السابق يبقى محفوظاً لأيامه
    function setFixed(fx, code, day) {
        var out = (fx || []).filter(function (r) { return r.a < day; }).map(function (r) { return { c: r.c, a: r.a, b: r.b && r.b < day ? r.b : day }; });
        if (code) out.push({ c: code, a: day, b: "" });
        return out;
    }
    function current(p) { var l = ((p && p.fx) || []).filter(function (r) { return !r.b; })[0]; return l ? l.c : ""; }
    // موظفو الشهر بالترتيب ومع دوامهم (k): الحاليون + من رُفع وله دوام بهذا الشهر
    function rowsOf(people, days, m) {
        return Object.keys(people || {}).map(function (id) { var p = people[id]; return { id: id, n: p.n, j: p.j || "", o: p.o || 0, off: !!p.off, k: marksOf(p, m, (days || {})[id]) }; })
            .filter(function (r) { return !r.off || Object.keys(r.k).length; })
            .sort(function (a, b) { return a.off - b.off || a.o - b.o || (a.id < b.id ? -1 : 1); });
    }
    function totals(marks) {
        var t = { work: 0 }; CODES.forEach(function (c) { t[c.k] = 0; });
        Object.keys(marks || {}).forEach(function (d) { parts(marks[d]).forEach(function (c) { t[c.k]++; }); t.work += worth(marks[d]); });
        return t;
    }
    // months: { "YYYY-MM": days } ← { id: أيام التعويض الباقية } لحد تاريخ upto. التعويض المسجل لأيام جاية يُخصم أيضاً
    function owed(months, upto) {
        var out = {};
        Object.keys(months).forEach(function (m) {
            Object.keys(months[m]).forEach(function (id) {
                Object.keys(months[m][id]).forEach(function (d) {
                    var c = months[m][id][d];
                    if (works(c) && (c === "f" || weekday(m, +d) === 5) && iso(m, d) <= upto) out[id] = (out[id] || 0) + 1;
                    if (c === "t") out[id] = (out[id] || 0) - 1;
                });
            });
        });
        return out;
    }
    // كل الجمع من أول الشهر الأقدم (المسجل أو الحالي) لحد آخر جمعة مسجلة: [{ m, d, who: [{ id, v }] }]. الفارغة تظهر حتى تُكمل
    function fridays(months, nowMonth) {
        var keys = Object.keys(months).filter(function (m) { return Object.keys(months[m]).some(function (id) { return Object.keys(months[m][id]).some(function (d) { return weekday(m, +d) === 5 && works(months[m][id][d]); }); }); }).concat(nowMonth).sort(), out = [], last = -1;
        for (var m = keys[0]; m <= keys[keys.length - 1]; m = shift(m, 1)) {
            for (var d = 1; d <= daysIn(m); d++) {
                if (weekday(m, d) !== 5) continue;
                var x = months[m] || {}, who = Object.keys(x).filter(function (id) { return works(x[id][d]); }).map(function (id) { return { id: id, v: x[id][d] }; });
                who.sort(function (a, b) { return worth(b.v) - worth(a.v); });
                out.push({ m: m, d: d, who: who }); if (who.length || m === nowMonth) last = out.length;
            }
        }
        return out.slice(0, last);
    }
    function present(rows, d) { return rows.filter(function (r) { return works(r.k[d]); }).length; }
    // أسماء ملصوقة: سطر لكل موظف، والعمل بعد شرطة أو فاصلة (اختياري). يتخطى المكرر والموجود
    function parseNames(text, have) {
        var seen = {}, key = function (s) { return s.replace(/\s+/g, " ").trim(); }, out = [];
        (have || []).forEach(function (n) { seen[key(n)] = 1; });
        String(text).split("\n").forEach(function (l) {
            var p = l.replace(/^\s*[\d٠-٩]+\s*[.\-)]\s*/, "").split(/\s+[-–]\s+|[،,\t]/), n = key(p[0]).slice(0, 60);
            if (!n || seen[n]) return;
            seen[n] = 1; out.push({ n: n, j: key(p.slice(1).join(" ")).slice(0, 60) });
        });
        return out;
    }
    // تعبئة مدة: { رقم اليوم: الرمز }. skip = أيام الأسبوع المستثناة. لا تمس المكتوب إلا مع over
    function fill(m, from, to, code, skip, marks, over) {
        var out = {};
        for (var d = Math.max(1, from); d <= Math.min(to, daysIn(m)); d++) {
            if (skip.indexOf(weekday(m, d)) >= 0 || (!over && (marks || {})[d])) continue;
            if ((marks || {})[d] !== code) out[d] = code;
        }
        return out;
    }
    function model(m, rows) {
        var n = daysIn(m), nums = []; for (var d = 1; d <= n; d++) nums.push(d);
        return {
            title: "جدول الدوام — " + monthName(m), subtitle: CODES.map(function (c) { return c.s + (c.x ? "×2" : "") + " = " + c.n + (c.h ? " (" + c.h + ")" : ""); }).join("   "),
            css: "@page{size:A4 landscape}body{padding:0 7mm;font-size:10px}th,td{padding:4px 1px}td:nth-child(1){text-align:right;padding-right:5px;white-space:nowrap}",
            sections: [{
                heading: monthName(m), columns: ["الاسم"].concat(nums, ["شفتات", "راحة", "إجازة", "تعويض", "غياب"]),
                rows: rows.map(function (r) {
                    var k = r.k, t = totals(k);
                    return [r.n].concat(nums.map(function (d) { return parts(k[d]).map(function (c) { return c.s; }).join("+") + (parts(k[d]).length === 1 && worth(k[d]) === 2 ? "×2" : ""); }), [t.work, t.r, t.v, t.t, t.a]);
                }),
                totals: ["المداومون"].concat(nums.map(function (d) { return present(rows, d) || ""; }), ["", "", "", "", ""])
            }]
        };
    }
    var Calc = { CODES: CODES, daysIn: daysIn, weekday: weekday, shift: shift, rowsOf: rowsOf, marksOf: marksOf, fixedOn: fixedOn, setFixed: setFixed, owed: owed, totals: totals, present: present, fridays: fridays, paint: paint, worth: worth, parseNames: parseNames, fill: fill, model: model };
    if (typeof module === "object" && module.exports) { module.exports = Calc; return; }

    // ---------- الواجهة ----------
    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js", COL = "attendance", SEC = "attendance";
    var st = { month: "", people: null, days: null, all: {}, fri: false, pen: "", failed: false, off: null, logged: {} };

    function $(id) { return document.getElementById(id); }
    function esc(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
    function msg(t, k) { if (typeof showMessage === "function") showMessage(t, k || "success"); }
    function can(a) { return typeof root.permCan === "function" ? root.permCan(SEC, a) : true; }
    function editor() { return can("edit") || can("add"); }
    function guard() { return requireLoginForWrite(function () {}, SEC, can("edit") ? "edit" : "add"); }
    function today() { var d = new Date(); return { m: d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"), d: d.getDate() }; }
    function rows() { return rowsOf(st.people, st.days, st.month); }
    function fail(e) {
        console.error("attendance", e);
        msg(e && e.code === "permission-denied" ? "ما عندك صلاحية تعديل جدول الدوام." : "ما انحفظ التغيير. تأكد من الاتصال وحاول مرة ثانية.", "error");
    }
    // مرة واحدة بالجلسة لكل شهر، حتى لا يمتلئ سجل النشاط بكل خانة
    function log(t) { if (st.logged[t]) return; st.logged[t] = 1; try { root.ActivityLog.log(SEC, "edit", t); } catch (e) {} }

    async function listen() {
        // كل الأشهر سوية (وثيقة صغيرة لكل شهر): رصيد التعويض يحتاجها، والتنقل بين الأشهر فوري
        if (st.off) { st.off(); st.off = null; }
        try {
            var fs = await import(FS_URL), db = root.firebaseDb;
            if (st.off) st.off();
            st.off = fs.onSnapshot(fs.collection(db, COL), function (s) {
                var people = {}, all = {};
                s.forEach(function (d) { if (d.id === "staff") people = d.data().people || {}; else all[d.id] = d.data().days || {}; });
                st.people = people; st.all = all; st.days = all[st.month] || {}; st.failed = false; draw();
            }, function (e) { console.error("attendance", e); st.failed = true; st.off = null; draw(); });
        } catch (e) { console.error("attendance", e); st.failed = true; draw(); }
    }
    // changes: { يوم: رمز أو "" للمسح }
    async function saveDays(id, changes) {
        var m = st.month;
        try {
            var fs = await import(FS_URL), o = {}, p = {};
            Object.keys(changes).forEach(function (d) { o[d] = changes[d] || (fixedOn(st.people[id], m, +d) ? "-" : fs.deleteField()); });
            p[id] = o;
            await fs.setDoc(fs.doc(root.firebaseDb, COL, m), { month: m, days: p, updatedAt: fs.serverTimestamp() }, { merge: true });
            log("دوام " + monthName(m));
        } catch (e) { fail(e); }
    }
    async function savePeople(map) {
        try {
            var fs = await import(FS_URL);
            await fs.setDoc(fs.doc(root.firebaseDb, COL, "staff"), { people: map, updatedAt: fs.serverTimestamp() }, { merge: true });
            log("أسماء جدول الدوام"); return true;
        } catch (e) { fail(e); return false; }
    }

    function tableHtml(list) {
        var n = daysIn(st.month), t = today(), left = owed(st.all, iso(t.m, t.d)), now = t.m === st.month ? t.d : 0, ed = editor(), h = "", d;
        var cls = function (d) { return (weekday(st.month, d) === 5 ? " fri" : "") + (d === now ? " now" : ""); };
        for (d = 1; d <= n; d++) h += '<th scope="col" class="d' + cls(d) + '"><small>' + DAYS[weekday(st.month, d)].replace("ال", "").slice(0, 3) + "</small>" + d + "</th>";
        h = '<thead><tr><th scope="col" class="who">الموظف</th>' + h + '<th scope="col" class="t">شفتات</th><th scope="col" class="t">راحة</th><th scope="col" class="t">إجازة</th><th scope="col" class="t">تعويض</th><th scope="col" class="t">غياب</th></tr></thead><tbody>';
        list.forEach(function (r) {
            var k = r.k, s = totals(k), name = "<b>" + esc(r.n) + "</b>" + (r.j || r.off ? "<small>" + esc(r.off ? "مرفوع من الجدول" : r.j) + "</small>" : "") + (left[r.id] > 0 ? '<small class="owed">باقي له ' + (left[r.id] === 1 ? "يوم" : left[r.id] === 2 ? "يومين" : left[r.id] + " أيام") + " تعويض</small>" : "");
            h += '<tr><th scope="row" class="who">' + (ed ? '<button type="button" data-p="' + r.id + '">' + name + "</button>" : "<span>" + name + "</span>") + "</th>";
            for (d = 1; d <= n; d++) {
                var c = parts(k[d]), two = worth(k[d]) === 2;
                h += '<td class="d' + cls(d) + '">' + (ed ? '<button type="button" data-r="' + r.id + '" data-d="' + d + '"' : "<span") + ' class="' + (c.length ? "c-" + c[0].k : "") + (two ? " two" : "") + '" aria-label="' + esc(r.n) + "، " + d + "، " + (c.length ? c.map(function (x) { return x.n; }).join(" و") + (two ? "، شفتين" : "") : "فارغ") + '">' + c.map(function (x) { return x.s; }).join("+") + (two ? "<small>شفتين</small>" : "") + (ed ? "</button>" : "</span>") + "</td>";
            }
            h += '<td class="t"><b>' + s.work + '</b></td><td class="t">' + s.r + '</td><td class="t">' + s.v + '</td><td class="t">' + s.t + '</td><td class="t' + (s.a ? " bad" : "") + '">' + s.a + "</td></tr>";
        });
        h += '</tbody><tfoot><tr><th scope="row" class="who"><span><b>المداومون</b></span></th>';
        for (d = 1; d <= n; d++) h += '<td class="d' + cls(d) + '">' + (present(list, d) || "") + "</td>";
        return '<div class="at-wrap"><table class="at-table">' + h + '<td colspan="5"></td></tr></tfoot></table></div>';
    }
    // الجمعة الجاية (أو اليوم إذا جمعة لا تُكرر): منو عليه الدور، ولو كانت بالشهر الجاي
    function fridayHtml() {
        var x = new Date(), z; x.setDate(x.getDate() + ((5 - x.getDay() + 7) % 7 || 7));
        z = iso(x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0"), x.getDate());
        var m = st.all[z.slice(0, 7)] || {}, who = Object.keys(m).filter(function (id) { return works(m[id][+z.slice(8)]) && st.people[id]; }).map(function (id) { var v = m[id][+z.slice(8)]; return st.people[id].n + " (" + shiftText(v) + ")"; });
        return who.length ? '<p class="at-next"><i class="c-f">ج</i><span><b>الجمعة الجاية ' + +z.slice(8) + "/" + +z.slice(5, 7) + ":</b> " + esc(who.join("، ")) + "</span></p>" : "";
    }
    function shiftText(v) { return v === "f" ? "شفتين" : parts(v).map(function (c) { return c.n; }).join(" و"); }
    function fridaysHtml() {
        var t = today(), now = iso(t.m, t.d), next = true;
        return '<section class="at-fri"><h3>جدول الجمع</h3><ol>' + fridays(st.all, t.m).map(function (f) {
            var x = iso(f.m, f.d), who = f.who.filter(function (w) { return st.people[w.id]; }), up = x >= now && next && who.length; if (up) next = false;
            return "<li" + (up ? ' class="next"' : x < now ? ' class="past"' : "") + "><time>" + f.d + "/" + +f.m.slice(5) + "/" + f.m.slice(0, 4) + "</time><span>" + (who.length ? who.map(function (w) { return "<b>" + esc(st.people[w.id].n) + "</b> " + shiftText(w.v); }).join("، ") : '<em>ما مسجل أحد</em>') + "</span></li>";
        }).join("") + "</ol></section>";
    }
    function todayHtml(list) {
        var t = today(); if (t.m !== st.month) return "";
        var out = CODES.map(function (c) {
            var who = list.filter(function (r) { return parts(r.k[t.d]).indexOf(c) >= 0; });
            return who.length ? '<p><i class="c-' + c.k + '">' + c.s + "</i><span><b>" + c.n + (c.h ? "، " + c.h : "") + ":</b> " + esc(who.map(function (r) { return r.n; }).join("، ")) + "</span></p>" : "";
        }).join("");
        out += fridayHtml();
        return out ? '<section class="at-today"><h3>دوام اليوم، ' + DAYS[weekday(t.m, t.d)] + " " + t.d + "/" + +t.m.slice(5) + "</h3>" + out + "</section>" : "";
    }
    function draw() {
        var box = $("attendanceContent"); if (!box || !st.month) return;
        var ed = editor(), wrap = box.querySelector(".at-wrap"), left = wrap && wrap.dataset.m === st.month ? wrap.scrollLeft : null, focus = document.activeElement && box.contains(document.activeElement) ? document.activeElement.dataset : null;
        var ready = st.people && st.days, list = ready ? rows() : [];
        var h = '<header class="at-head"><h2>جدول الدوام</h2><div class="at-acts">' + (ed && ready ? '<button type="button" class="at-btn" data-a="add">إضافة موظفين</button>' : "") +
            (list.length ? '<button type="button" class="at-btn is-quiet" data-a="fri" aria-expanded="' + st.fri + '">' + (st.fri ? "إخفاء الجمع" : "جدول الجمع") + '</button><button type="button" class="at-btn is-quiet" data-a="print">طباعة / PDF</button><button type="button" class="at-btn is-quiet" data-a="excel">Excel</button>' : "") + "</div></header>" +
            '<div class="at-month"><button type="button" data-a="prev">السابق</button><b aria-live="polite">' + monthName(st.month) + '</b><button type="button" data-a="next">التالي</button></div>';
        if (st.failed) h += '<p class="at-empty">تعذر تحميل جدول الدوام. تأكد من الاتصال ومن صلاحيتك، وافتح القسم مرة ثانية.</p>';
        else if (!ready) h += '<p class="at-empty">جارٍ التحميل…</p>';
        else if (!list.length) h += '<p class="at-empty">' + (ed ? "الجدول فارغ. اضغط «إضافة موظفين» واكتب الأسماء، كل اسم بسطر." : "لا يوجد موظفون بهذا الجدول بعد.") + "</p>";
        else {
            if (st.fri) h += fridaysHtml();
            h += todayHtml(list);
            if (ed) h += '<p class="at-hint" id="atHint">' + hint() + "</p>";
            h += '<div class="at-pens"' + (ed ? ' role="group" aria-label="نوع الدوام"' : "") + ">" + CODES.map(function (c) {
                var inner = '<i class="c-' + c.k + '">' + c.s + "</i><span>" + c.n + (c.h ? "<small>" + c.h + "</small>" : "") + "</span>";
                return ed ? '<button type="button" data-pen="' + c.k + '" aria-pressed="' + (st.pen === c.k) + '">' + inner + "</button>" : "<div>" + inner + "</div>";
            }).join("") + (ed ? '<button type="button" data-pen="x" aria-pressed="' + (st.pen === "x") + '"><i></i><span>مسح</span></button>' : "") + "</div>" + tableHtml(list);
        }
        box.innerHTML = h;
        wrap = box.querySelector(".at-wrap");
        if (wrap) {
            wrap.dataset.m = st.month;
            if (left !== null) wrap.scrollLeft = left;
            else { var now = wrap.querySelector("thead .now"); if (now) { var w = wrap.getBoundingClientRect(), c = now.getBoundingClientRect(), who = wrap.querySelector(".who").offsetWidth; wrap.scrollLeft += c.right - (w.right - who) + 44; } }
        }
        if (focus) { var f = focus.r ? box.querySelector('[data-r="' + focus.r + '"][data-d="' + focus.d + '"]') : focus.pen ? box.querySelector('[data-pen="' + focus.pen + '"]') : focus.a ? box.querySelector('[data-a="' + focus.a + '"]') : null; if (f) f.focus({ preventScroll: true }); }
    }
    function hint() {
        return st.pen === "x" ? "المسح مفعّل: اضغط على الخانة حتى تنمسح." : st.pen ? "«" + BY[st.pen].n + "» مفعّل: اضغط على الأيام حتى تنكتب." : "اختر نوع الدوام، وبعدها اضغط على الأيام. ولتعبئة الشهر كله لموظف اضغط على اسمه.";
    }

    // ---------- النوافذ ----------
    function dialog(title, body, onSubmit) {
        var old = $("atDialog"); if (old) old.remove();
        var d = document.createElement("dialog"); d.id = "atDialog"; d.className = "at-dialog"; d.setAttribute("aria-label", title);
        d.innerHTML = '<form method="dialog"><header><h3>' + esc(title) + '</h3><button type="button" class="at-x" aria-label="إغلاق">✕</button></header>' + body + "</form>";
        d.querySelector(".at-x").onclick = function () { d.close(); };
        d.addEventListener("close", function () { d.remove(); });
        d.querySelector("form").onsubmit = function (e) { e.preventDefault(); onSubmit(d, e.submitter); };
        document.body.appendChild(d); d.showModal(); return d;
    }
    function addForm() {
        dialog("إضافة موظفين", '<label>الأسماء، كل اسم بسطر<textarea name="t" rows="8" required placeholder="أحمد علي - فني كهرباء&#10;محمد حسن"></textarea></label><p class="at-hint">العمل اختياري، ويُكتب بعد شرطة.</p><footer><button type="submit" class="at-btn">إضافة</button></footer>', async function (d) {
            var cur = Object.keys(st.people).filter(function (id) { return !st.people[id].off; }).map(function (id) { return st.people[id].n; });
            var add = parseNames(d.querySelector("textarea").value, cur), map = {};
            if (!add.length) { msg("ماكو أسماء جديدة. الأسماء المكتوبة موجودة بالجدول.", "error"); return; }
            var top = Object.keys(st.people).reduce(function (a, id) { return Math.max(a, st.people[id].o || 0); }, 0), base = Date.now().toString(36);
            add.forEach(function (p, i) {
                // من رُفع سابقاً يرجع بنفس سجله
                var back = Object.keys(st.people).filter(function (id) { return st.people[id].off && st.people[id].n === p.n; })[0];
                map[back || "p" + base + i] = { n: p.n, j: p.j || (back ? st.people[back].j || "" : ""), o: top + i + 1, off: false };
            });
            d.close();
            if (await savePeople(map)) msg("تمت إضافة " + add.length + (add.length > 10 ? " موظفاً." : add.length > 2 ? " موظفين." : add.length === 2 ? " موظف." : " موظف."));
        });
    }
    function personForm(id) {
        var p = st.people[id], n = daysIn(st.month), own = marksOf(p, st.month, st.days[id]), fx = current(p), opts = CODES.map(function (c) { return '<option value="' + c.k + '">' + c.n + "</option>"; }).join("") + '<option value="">مسح</option>';
        var d = dialog(p.n, '<fieldset><legend>تعبئة ' + monthName(st.month) + '</legend><div class="at-grid"><label>نوع الدوام<select name="c">' + opts + '</select></label><label>من يوم<input name="f" type="number" inputmode="numeric" min="1" max="' + n + '" value="1"></label><label>إلى يوم<input name="t" type="number" inputmode="numeric" min="1" max="' + n + '" value="' + n + '"></label></div>' +
            '<label class="at-check"><input type="checkbox" name="fri" checked>بلا الجمعة</label><label class="at-check"><input type="checkbox" name="sat">بلا السبت</label><label class="at-check"><input type="checkbox" name="over">استبدال المكتوب بهذه الأيام</label><button type="submit" class="at-btn" value="fill">تعبئة</button></fieldset>' +
            '<fieldset><legend>بيانات الموظف</legend><div class="at-grid two"><label>الاسم<input name="n" maxlength="60" value="' + esc(p.n) + '"></label><label>العمل<input name="j" maxlength="60" value="' + esc(p.j || "") + '"></label></div><label>شفت ثابت<select name="x"><option value="">بلا شفت ثابت</option>' + CODES.slice(0, 3).map(function (c) { return '<option value="' + c.k + '"' + (fx === c.k ? " selected" : "") + ">" + c.n + "، " + c.h + "</option>"; }).join("") + '</select></label><p class="at-hint">ينزل تلقائياً كل شهر من اليوم فصاعداً، ما عدا الجمع.</p><div class="at-acts"><button type="submit" class="at-btn is-quiet" value="save">حفظ البيانات</button><button type="submit" class="at-btn is-bad" value="off">' + (p.off ? "إرجاع للجدول" : "رفع من الجدول") + "</button></div></fieldset>",
        async function (dl, by) {
            var f = dl.querySelector("form").elements, v = by ? by.value : "fill", map = {}, now = iso(today().m, today().d);
            if (v === "fill") {
                var from = +f.f.value, to = +f.t.value, c = f.c.value;
                if (!(from >= 1 && to >= from)) { msg("تأكد من الأيام: «من» لازم يكون قبل «إلى».", "error"); return; }
                var ch = fill(st.month, from, to, c, (f.fri.checked ? [5] : []).concat(f.sat.checked ? [6] : []), own, f.over.checked || !c);
                if (!c) Object.keys(ch).forEach(function (k) { if (!own[k]) delete ch[k]; });
                var cnt = Object.keys(ch).length;
                if (!cnt) { msg("ماكو أيام فارغة بهذه المدة. أشّر «استبدال المكتوب» إذا تريد تغيّرها.", "error"); return; }
                dl.close(); saveDays(id, ch); return;
            }
            if (v === "off") map[id] = p.off ? { off: false } : { off: true, fx: setFixed(p.fx, "", now) };
            else { var nm = f.n.value.trim(); if (!nm) { msg("اكتب اسم الموظف.", "error"); return; } map[id] = { n: nm, j: f.j.value.trim() }; if (f.x.value !== fx) map[id].fx = setFixed(p.fx, f.x.value, now); }
            dl.close();
            if (await savePeople(map)) msg(v === "save" ? "تم الحفظ." : p.off ? "رجع للجدول." : "انرفع من الجدول. الأشهر اللي مسجل بيها دوامه تبقى محفوظة.");
        });
        d.querySelector("select").focus();
    }

    function click(e) {
        var b = e.target.closest("button"); if (!b) return;
        var s = b.dataset;
        if (s.a === "prev" || s.a === "next") { st.month = shift(st.month, s.a === "next" ? 1 : -1); if (st.days) st.days = st.all[st.month] || {}; draw(); }
        else if (s.a === "fri") { st.fri = !st.fri; draw(); }
        else if (s.a === "print") root.ReportKit.print(model(st.month, rows(), st.days));
        else if (s.a === "excel") root.ReportKit.excel(model(st.month, rows(), st.days), "جدول_الدوام_" + st.month).catch(function (x) { console.error(x); msg("تعذر تصدير Excel. حاول مرة ثانية.", "error"); });
        else if (s.a === "add") { if (guard()) addForm(); }
        else if (s.pen) { st.pen = st.pen === s.pen ? "" : s.pen; draw(); }
        else if (s.p) { if (guard()) personForm(s.p); }
        else if (s.r) {
            if (!st.pen) { msg("اختر نوع الدوام أولاً (صباحي، مسائي…).", "error"); return; }
            var cur = marksOf(st.people[s.r], st.month, st.days[s.r])[s.d] || "", nx = st.pen === "x" ? "" : paint(cur, st.pen, st.month, +s.d), ch = {};
            if (cur === nx || !guard()) return;
            ch[s.d] = nx; saveDays(s.r, ch);
        }
    }

    root.openAttendance = function () {
        showPage("attendancePage");
        var box = $("attendanceContent"); if (!box.dataset.on) { box.dataset.on = "1"; box.addEventListener("click", click); }
        st.month = today().m; st.days = null; st.failed = false; st.pen = "";
        draw(); listen();
    };
})(typeof self !== "undefined" ? self : this);
