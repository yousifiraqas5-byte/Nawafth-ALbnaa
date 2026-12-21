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

// ---- تحقق المدخلات
t("validate ok no waste", O.validateRefill("2026-12-01", "5000", "") === "");
t("validate ok with waste", O.validateRefill("2026-12-01", "5000", "100") === "");
t("validate rejects zero", O.validateRefill("2026-12-01", "0", "") !== "");
t("validate rejects negative", O.validateRefill("2026-12-01", "-5", "") !== "");
t("validate rejects empty amount", O.validateRefill("2026-12-01", "", "") !== "");
t("validate rejects waste > refill", /الهدر/.test(O.validateRefill("2026-12-01", "100", "101")));
t("validate allows waste == refill", O.validateRefill("2026-12-01", "100", "100") === "");
t("validate rejects negative waste", O.validateRefill("2026-12-01", "100", "-1") !== "");
t("validate rejects no date", O.validateRefill("", "100", "") !== "");
// ---- الصافي والنسبة والفترات بلا تعبئة
const rn = O.refillTotals(rf, "", "");
t("net = 8900", rn.net === 8900);
t("waste pct 1.1", rn.wastePct === 1.1);
const none = O.refillTotals(rf, "2027-01-01", "2027-01-31");
t("period without refills", none.count === 0 && none.litres === 0 && none.net === 0 && none.wastePct === null);
// ---- حذف عملية: الأرقام تنزل ولا تتكرر
const rf2 = rf.concat([{ id: "x", type: "refill", date: "2026-12-05", refillLiters: 1000, wasteLiters: 50 }]);
t("add counted once", O.refillTotals(rf2, "", "").litres === 10000 && O.refillTotals(rf2, "", "").count === 3);
const afterDel = rf2.filter(r => r.id !== "x");
t("after delete back to 9000", O.refillTotals(afterDel, "", "").litres === 9000 && O.refillTotals(afterDel, "", "").waste === 100);
// ---- حدود التاريخ شاملة
t("range inclusive edges", O.refillTotals(rf, "2026-11-05", "2026-11-05").litres === 5000);
// ---- التقرير يطابق أرقام التطبيق
const mixed = rows.concat([{ type: "refill", id: "r1", date: "2026-11-01", refillLiters: 5000, wasteLiters: 200, by: "حسن", ts: 1793500000000, notes: "تعبئة شهرية" }]);
const rep = O.buildReport(mixed, "2026-10-10", "2026-11-19", "21/12/2026 11:00");
const sm = O.summarize(rows, "2026-10-10", "2026-11-19");
t("report consumption equals app", rep.summary.consumption === sm.consumption && rep.summary.consumption === 8800);
t("report refill equals totals", rep.summary.refill.litres === 5000 && rep.summary.refill.net === 4800 && rep.summary.refill.waste === 200);
t("report readings count", rep.summary.readings === 9);
const refSec = rep.model.sections[2];
t("report refill row has name/notes/time", refSec.rows.length === 1 && refSec.rows[0][4] === "حسن" && refSec.rows[0][5] === "تعبئة شهرية" && /\d\d:\d\d/.test(refSec.rows[0][0]));
t("report totals row", refSec.totals && refSec.totals[1] === "5,000" && refSec.totals[3] === "4,800");
t("report has all sections", rep.model.sections.length === 4 && rep.model.title.indexOf("الأوكسجين") > 0);
t("report subtitle has period + created", /من 10\/10\/2026 إلى 19\/11\/2026/.test(rep.model.subtitle) && /21\/12\/2026 11:00/.test(rep.model.subtitle));
const repNone = O.buildReport(rows, "2027-01-01", "2027-01-31", "x");
t("report empty period ok", repNone.summary.refills === 0 && repNone.model.sections[2].totals === null && repNone.summary.consumption === null);
// تقرير يتحول لـ HTML عربي RTL بترقيم صفحات
const K = require("../report-kit.js");
const html = K.buildHtml(rep.model, "");
t("pdf html rtl arabic", /dir="rtl"/.test(html) && html.indexOf("تقرير قسم الأوكسجين") > 0 && html.indexOf("لتر") > 0);
t("pdf html page numbers", html.indexOf("counter(page)") > 0 && html.indexOf("counter(pages)") > 0);
t("pdf html has reading+refill data", html.indexOf("تعبئة شهرية") > 0 && html.indexOf("حسن") > 0);

// ---- بطاقات الإحصاء والتقرير من نفس المصدر
const ov = O.overview(mixed, "2026-10-10", "2026-11-19");
t("overview last reading", ov.lastReading && ov.lastReading.liters === 5300 && ov.lastReading.date === "2026-11-19" || ov.lastReading.liters === 8300);
t("overview last refill", ov.lastRefill && ov.lastRefill.refillLiters === 5000);
t("overview totals equal report summary", ov.refill.litres === rep.summary.refill.litres && ov.consumption === rep.summary.consumption);
const mv = rep.model.sections[1];
t("movement has readings + refill (10 rows)", mv.rows.length === 10 && rep.summary.moves === 10);
const iso = r => r[0].split(" ")[0].split("/").reverse().join("-");
t("movement is chronological", mv.rows.every((r, i, a) => i === 0 || iso(r) >= iso(a[i - 1])));
t("movement shows type, name, notes", mv.rows.some(r => r[1] === "تعبئة" && r[4] === "حسن" && r[5] === "تعبئة شهرية") && mv.rows.some(r => r[1] === "قراءة"));
t("movement totals match", mv.totals[2] === "+5,000 لتر" && mv.totals[3] === "200 لتر" && mv.totals[4] === "الصافي: 4,800 لتر" && mv.totals[5] === "الصرف: 8,800 لتر");
t("summary has last reading and refill rows", rep.model.sections[0].rows.some(r => r[0] === "آخر قراءة مسجلة") && rep.model.sections[0].rows.some(r => r[0] === "آخر عملية تعبئة"));
t("dates are DD/MM/YYYY", O.fdate("2026-12-05") === "05/12/2026" && !/\d{4}-\d{2}-\d{2}/.test(JSON.stringify(rep.model.sections)));
t("report printDate set", rep.model.printDate === "21/12/2026" && K.buildHtml(rep.model, "").indexOf("21/12/2026") > 0);
const ovEmpty = O.overview([], "", "");
t("overview empty safe", ovEmpty.lastReading === null && ovEmpty.lastRefill === null && ovEmpty.refill.count === 0 && ovEmpty.consumption === null);

process.exit(bad ? 1 : 0);
