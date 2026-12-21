const O = require("../oxygen-calc.js");
let bad = 0;
function t(n, c) { if (!c) { bad++; console.log("✗", n); } else console.log("✓", n); }
const rows = [
  { date: "2026-10-10", liters: 6000, ts: 35 },
  { date: "2026-10-28", liters: 2700, ts: 36, notes: "قبل تنفيس الضغط" },
  { date: "2026-10-28", liters: 2500, ts: 37, notes: "بعد تنفيس الضغط" },
  { date: "2026-10-28", liters: 8600, ts: 38, notes: "بعد التعبئة" },
  { date: "2026-11-10", liters: 5300, ts: 39 },
  { date: "2026-11-19", liters: 3600, ts: 40 },
  { date: "2026-11-19", liters: 3400, ts: 41, notes: "بعد تنفيس الضغط" },
  { date: "2026-11-19", liters: 100, ts: 42, notes: "هدر اثناء التعبئة" },
  { date: "2026-11-19", liters: 8300, ts: 43, notes: "بعد التعبئة" }
];
const r = O.summarize(rows, "2026-10-10", "2026-11-19");
// صرف: 6000→2700 =3300 ; 8600→5300=3300 ; 5300→3600=1700  => 8300 ؛ تنفيس 200+200 ؛ تعبئتان 6100+4900
t("consumption 8800 (يشمل التنفيس 400 والهدر 100)", r.consumption === 8800);
t("venting 400", r.venting === 400);
t("waste 100", r.waste === 100);
t("refills 2 / 11000", r.refills === 2 && r.refillLitres === 11000);
t("days 40", r.days === 40 && r.perDay === 220);
const r2 = O.summarize(rows, "2026-10-28", "2026-10-28");
t("single day", r2.consumption === 200 && r2.refills === 1);
t("empty", O.summarize([], "2026-01-01", "2026-02-01").count === 0);
t("no bounds = all", O.summarize(rows).count === 9);
// شهر كامل: 10 تشرين2 → 10 كانون1 مع قراءة لاحقة 12-12 (3150) — الجزء الخارج يُوزَّع بالنسبة
const rows2 = rows.concat([{ date: "2026-12-12", liters: 3150, ts: 44 }]);
const m = O.summarize(rows2, "2026-11-10", "2026-12-10");
// 5300→3600→3400 = 1900 + هدر 100 = 2000 ؛ 8300→3150 = 5150 على 23 يوم، الداخل 21 يوم = 4702
t("month: covers full period 30 days", m.days === 30);
t("month: consumption 2000+4702=6702", m.consumption === 6702);
t("month: estimated flag", m.estimated === true);
t("month: eff dates", m.effFrom === "2026-11-10" && m.effTo === "2026-12-10");
// إحصائيات بطريقة ملف الغازات: الفترات بين نقاط الحساب (لهنا حسبت)
const rows3 = [
  { date: "2026-08-10", liters: 5500, notes: "لهنا حسبت", ts: 1 }, { date: "2026-08-24", liters: 3100, notes: "قبل تنفيس الضغط", ts: 2 },
  { date: "2026-08-24", liters: 3000, notes: "بعد تنفيس الضغط", ts: 3 }, { date: "2026-08-24", liters: 8000, notes: "بعد التعبئة", ts: 4 },
  { date: "2026-09-10", liters: 5200, notes: "لهنا حسبت", ts: 5 }, { date: "2026-09-23", liters: 3400, ts: 6 },
  { date: "2026-09-23", liters: 3250, ts: 7 }, { date: "2026-09-23", liters: 9050, ts: 8 },
  { date: "2026-10-10", liters: 6000, notes: "لهنا حسبت", ts: 9 }, { date: "2026-10-28", liters: 2700, notes: "قبل تنفيس الضغط", ts: 10 },
  { date: "2026-10-28", liters: 2500, notes: "بعد تنفيس الضغط", ts: 11 }, { date: "2026-10-28", liters: 8600, notes: "بعد التعبئة", ts: 12 },
  { date: "2026-11-10", liters: 5300, notes: "لهنا حسبت", ts: 13 }, { date: "2026-11-19", liters: 3600, notes: "قبل تنفيس الضغط", ts: 14 },
  { date: "2026-11-19", liters: 3400, notes: "بعد تنفيس الضغط", ts: 15 }, { date: "2026-11-19", liters: 100, notes: "هدر اثناء التعبئة", ts: 16 },
  { date: "2026-11-19", liters: 8300, notes: "بعد التعبئة", ts: 17 }, { date: "2026-12-12", liters: 3150, notes: "لهنا حسبت", ts: 18 }
];
const st = O.stats(rows3);
t("stats: 4 periods", st.periods.length === 4);
t("stats: Aug-Sep 5300", st.periods[0].consumption === 5300);
t("stats: Sep-Oct 5000", st.periods[1].consumption === 5000);
t("stats: Oct-Nov 6800", st.periods[2].consumption === 6800);
t("stats: Nov-Dec 7150 (hdr 100 inside)", st.periods[3].consumption === 7150 && st.periods[3].waste === 100);
t("stats: total", st.total.consumption === 24250);
t("stats: empty safe", O.stats([]).periods.length === 0 && O.stats([{ date: "2026-01-01", liters: 5 }]).total === null);
// التسلسل لا التاريخ: تواريخ مغلوطة بقراءات غير نقاط الحساب لا تؤثر
const rows4 = rows3.concat([{ date: "2025-05-12", liters: 5400, ts: 0.5 }, { date: "2026-09-05", liters: 5700, ts: 4.5 }]);
const st4 = O.stats(rows4);
t("stats: scrambled dates keep periods", st4.periods.length === 4 && st4.periods[2].consumption === 6800 && st4.periods[3].consumption === 7150);
t("stats: explicit checkpoints only", st4.periods[0].from === "2026-08-10");
// التعبئات المدخلة يدوياً: معلومة منفصلة ولا تغيّر حساب الصرف
const rf = [
  { type: "refill", date: "2026-11-05", refillLiters: 5000, wasteLiters: 100 },
  { type: "refill", date: "2026-12-01", refillLiters: 4000 },
  { type: "refill", date: "2026-12-02", refillLiters: 0 },
  { type: "refill", date: "2026-12-03", refillLiters: "abc" }
];
const rt = O.refillTotals(rf, "", "");
t("refill totals 9000 / waste 100 / 2", rt.litres === 9000 && rt.waste === 100 && rt.count === 2);
const rt2 = O.refillTotals(rf, "2026-12-01", "2026-12-31");
t("refill range", rt2.litres === 4000 && rt2.waste === 0 && rt2.count === 1);
t("refill rows do not change summarize", O.summarize(rows.concat(rf), "2026-10-10", "2026-11-19").consumption === 8800);
t("refill rows ignored by stats", JSON.stringify(O.stats(rows.concat(rf)).total) === JSON.stringify(O.stats(rows).total));

process.exit(bad ? 1 : 0);
