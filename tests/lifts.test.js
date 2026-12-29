const C = require("../lifts.js");
let ok = 0, bad = 0; const t = (n, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) ok++; else { bad++; console.log("✗", n, a, b); } };
const L = C.merge({}), ids = C.order(L);
t("16 مصعد بالترتيب", [ids.length, ids[0], ids[9], ids[11], ids[12]], [16, "h1", "h10", "h12", "g1"]);
t("الحمولات", [1600, 1275, 630].map(k => ids.filter(i => L[i].kg === k)).map((l, n) => n ? l.length : l), [["h5", "h6"], 10, 4]);
t("إضافة أشهر", [C.addMonths("2026-12-12", 1), C.addMonths("2027-01-31", 1), C.addMonths("2026-01-15", -3), C.addMonths("2026-12-31", 12)], ["2027-01-12", "2027-02-28", "2025-10-15", "2027-12-31"]);
t("فرق الأيام", C.days("2026-12-28", "2027-01-02"), 5);
const log = [
  { k: "f", e: "h3", d: "2026-12-01", s: "run", t: "a", done: "" }, { k: "f", e: "h3", d: "2026-12-05", s: "stop", t: "b", done: "" },
  { k: "f", e: "h4", d: "2026-12-01", s: "stop", t: "c", done: "2026-12-04" }, { k: "m", e: "h5", d: "2026-10-01", t: "" }, { k: "m", e: "h5", d: "2026-11-18", t: "" }, { k: "m", e: "h6", d: "2026-12-01", t: "" }, { k: "f", e: "zz", d: "2026-12-01", s: "stop" }];
let R = C.info(L, log, "2026-12-29");
t("الأسوأ يغلب", R.h3.s, "stop"); t("المتصلح ما يأثر", R.h4.s, ""); t("متأخرة", [R.h5.last, R.h5.next, R.h5.late], ["2026-11-18", "2026-12-18", 11]); t("قريبة", [R.h6.late, R.h6.soon], [0, true]); t("بلا صيانة", R.h1.next, "");
t("العدد", C.counts(R), { all: 16, ok: 0, run: 0, rep: 0, stop: 1, "": 15, late: 1 });
const M = C.merge({ h2: { p: "h", n: "x", x: 1 }, h13: { p: "h", n: "جديد", s: "ok" }, h1: { s: "ok" } });
t("حذف وإضافة وتعديل", [M.h2, M.h13.n, M.h1.s, M.h5.kg, Object.keys(M).length], [undefined, "جديد", "ok", 1600, 16]);
const S = C.stats(L, log, "2026-12-01");
t("إحصائيات", [S.faults, S.fixed, S.open, S.maint, S.avg, S.top[0]], [3, 1, 2, 1, 3, { e: "h3", q: 2 }]);
t("البنايات", ids.map(i => L[i].b), ["B.2", "B.2", "B.2", "B.2", "", "", "B.1C", "B.1B", "B.14", "B.14", "B.14", "B.14", "", "", "", ""]);
t("تعديل الحالة وحدها يبقي البناية", C.merge({ h1: { s: "ok" } }).h1.b, "B.2");
const F = { k: "f", e: "h1", d: "2026-12-28", c: "108", t: "", done: "2026-12-28", fix: "تم صيانة المصعد", fixBy: "س", all: 1 };
t("نص الدفتر", [C.reportText(F), C.workText(F), C.workText({ k: "f", done: "" }), C.workText({ k: "m", t: "" })], ["Error 108", "تم صيانة المصعد، وفحص جميع المصاعد", "", "تم صيانة المصعد"]);
const m = (e, at, d) => ({ k: "m", e, at, d: d || "2026-12-20", t: "x", w: "س" }), B = C.book(L, [F, m("h1", 5), m("h2", 5), m("h3", 6), m("h4", 5, "2026-12-21"), m("zz", 5)]);
t("الصيانة المسجلة سوية سطر واحد", B.map(g => g.ids), [["h1"], ["h1", "h2"], ["h3"], ["h4"]]);
t("مواصفات كل مصعد", ids.map(i => { const p = C.spec(L[i]); return p ? p.rows[2][1].split(" ")[0] : ""; }), ["1,275", "1,275", "1,275", "1,275", "1,600", "1,600", "1,275", "1,275", "1,275", "1,275", "1,275", "1,275", "630", "630", "630", "630"]);
t("حمولة بلا عرض", [C.spec({ p: "h", kg: 1000 }), C.spec({ p: "g", kg: 1275 }), C.spec()], [null, null, null]);
t("رموز الأعطال", [C.code("108")[5], C.code("Error ١٠٨")[0], C.code("Blocking Fault 108")[0], C.code("5")[1], C.code("66")[2], C.code("34"), C.code("119"), C.code("999"), C.code(""), C.code("abc")], [1, 108, 108, 31, "e", null, null, null, null, null]);
t("بلا تكرار وبالترتيب", C.CODES.every((c, i, a) => c[0] <= c[1] && (!i || c[0] > a[i - 1][1]) && "efl".includes(c[2]) && c[3] && c[4]), true);
console.log("المصاعد: ", ok, "نجح،", bad, "فشل"); if (bad) process.exit(1);
