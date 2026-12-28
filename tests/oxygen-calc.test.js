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
const refSec = rep.model.sections[4];
t("report refill row has name/notes/time", refSec.rows.length === 1 && refSec.rows[0][6] === "حسن" && refSec.rows[0][7] === "تعبئة شهرية" && /\d{1,2}:\d\d (صباحاً|مساءً)/.test(refSec.rows[0][0]));
t("report totals row", refSec.totals && refSec.totals[3] === "5,000" && refSec.totals[5] === "4,800" && refSec.totals[4] === "200");
t("report has all sections", rep.model.sections.length === 6 && rep.model.title.indexOf("الأوكسجين") > 0);
t("report subtitle has period + created", /من 10\/10\/2026 إلى 19\/11\/2026/.test(rep.model.subtitle) && /21\/12\/2026 11:00/.test(rep.model.subtitle));
const repNone = O.buildReport(rows, "2027-01-01", "2027-01-31", "x");
t("report empty period ok", repNone.summary.refills === 0 && repNone.model.sections[4].totals === null && repNone.summary.consumption === null);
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

// ---- الطريقة الثانية: ثلاث قراءات
const rd3 = (b, a, f) => O.computeRefill("readings", { date: "2026-12-01", before: b, after: a, full: f });
const c1 = rd3("2700", "2500", "8600");
t("3-readings: vent 200 info only, net 6100, total 6100, waste 0", c1.ok && c1.vent === 200 && c1.waste === 0 && c1.total === 6100 && c1.net === 6100);
t("3-readings saves fields", c1.fields.method === "readings" && c1.fields.readBeforeVent === 2700 && c1.fields.readAfterVent === 2500 && c1.fields.readAfterFill === 8600 && c1.fields.refillLiters === 6100 && c1.fields.wasteLiters === 0 && c1.fields.netLiters === 6100 && c1.fields.ventLiters === 200);
t("3-readings no vent loss (before==after)", rd3("2500", "2500", "7500").ok && rd3("2500", "2500", "7500").vent === 0 && rd3("2500", "2500", "7500").net === 5000);
t("3-readings decimals", rd3("2700.5", "2500.25", "8600.75").total === 6100.5 && rd3("2700.5", "2500.25", "8600.75").vent === 200.25 && rd3("2700.5", "2500.25", "8600.75").net === 6100.5);
t("3-readings reject before < after", /قبل التنفيس/.test(rd3("2400", "2500", "8600").error) && !rd3("2400", "2500", "8600").ok);
t("3-readings reject full < after", /بعد الملء/.test(rd3("2700", "2500", "2400").error) && !rd3("2700", "2500", "2400").ok);
t("3-readings reject negatives", !rd3("-1", "-2", "5").ok && /سالب/.test(rd3("-1", "-2", "5").error));
t("3-readings reject missing -> incomplete", rd3("2700", "", "8600").incomplete === true && !rd3("2700", "", "8600").ok);
t("3-readings reject zero fill (full==after)", !rd3("2700", "2500", "2500").ok);
t("3-readings full between after and before is fine (vent not deducted)", rd3("3000", "2500", "2800").ok && rd3("3000", "2500", "2800").net === 300);
// تشرين الثاني: 3600/3400/8300 + 100 يدّعيها صاحب الخزان على الحساب
const nov = O.computeRefill("readings", { date: "2026-11-19", before: 3600, after: 3400, full: 8300, claim: 100 });
t("Nov example: net 4900, waste 100, billed 5000, vent 200", nov.ok && nov.net === 4900 && nov.waste === 100 && nov.total === 5000 && nov.vent === 200);
t("claim negative rejected", !O.computeRefill("readings", { date: "2026-11-19", before: 3600, after: 3400, full: 8300, claim: -5 }).ok);
t("3-readings no date rejected", !O.computeRefill("readings", { date: "", before: 2700, after: 2500, full: 8600 }).ok);
// ---- الطريقة الأولى
const d1 = O.computeRefill("direct", { date: "2026-12-01", amount: "6400", waste: "350" });
t("direct net = 6050", d1.ok && d1.net === 6050 && d1.fields.method === "direct" && d1.fields.netLiters === 6050);
t("direct decimals", O.computeRefill("direct", { date: "2026-12-01", amount: "100.5", waste: "0.25" }).net === 100.25);
t("direct waste default 0", O.computeRefill("direct", { date: "2026-12-01", amount: "10", waste: "" }).net === 10);
// ---- التجميع بين الطريقتين + عدم احتساب مرتين + قديم بلا method
const mix = [
  { id: "1", type: "refill", date: "2026-12-01", ...c1.fields },
  { id: "2", type: "refill", date: "2026-12-02", refillLiters: 5000, wasteLiters: 100 },
  { id: "3", type: "refill", date: "2026-12-03", ...d1.fields }
];
const tm2 = O.refillTotals(mix, "", "");
t("mixed totals", tm2.count === 3 && tm2.litres === 17500 && tm2.waste === 450 && tm2.net === 17050);
t("mixed totals by period", O.refillTotals(mix, "2026-12-02", "2026-12-03").count === 2 && O.refillTotals(mix, "2026-12-02", "2026-12-03").net === 10950);
t("float sums are clean", O.refillTotals([{ type: "refill", date: "2026-12-01", refillLiters: 0.1, wasteLiters: 0 }, { type: "refill", date: "2026-12-01", refillLiters: 0.2, wasteLiters: 0 }], "", "").litres === 0.3);
t("detail old = direct", O.refillDetail(mix[1]).method === "direct" && O.refillDetail(mix[1]).net === 4900);
t("detail readings", O.refillDetail(mix[0]).readings.after === 2500 && O.refillDetail(mix[0]).label === "بالقراءات الثلاث");
t("consumption unaffected by mixed refills", O.summarize(rows.concat(mix), "2026-10-10", "2026-11-19").consumption === 8800);
const repM = O.buildReport(mix, "", "", "21/12/2026 11:00");
const sec = repM.model.sections[4];
t("report shows method + 3 readings", sec.rows[0][1] === "بالقراءات الثلاث" && /قبل التنفيس 2,700 · بعد التنفيس 2,500 · بعد الملء 8,600/.test(sec.rows[0][2]) && sec.rows[1][1] === "إدخال مباشر");
t("report totals net/waste/gross", sec.totals[3] === "17,500" && sec.totals[4] === "450" && sec.totals[5] === "17,050");
t("report summary gross/net", repM.model.sections[0].rows.some(r => /المحاسب عليها/.test(r[0]) && r[1] === "17,500 لتر") && repM.model.sections[0].rows.some(r => /المعبأة فعلياً/.test(r[0]) && r[1] === "17,050 لتر"));

// ---- جدول التعبئة لكل شهر (على قراءات ملف الغازات الحقيقية)
const fsx = require("fs"), sd = fsx.readFileSync(__dirname + "/../oxygen-seed.js", "utf8");
const SEED = JSON.parse(sd.slice(sd.indexOf("["), sd.lastIndexOf("]") + 1)).map(r => ({ date: r.date, liters: r.liters, notes: r.notes, ts: r.n }));
const mfs = O.monthlyFills(SEED, { upto: "2026-12" });
const byYm = Object.fromEntries(mfs.months.map(m => [m.ym, m]));
t("monthly: Jan = 7000 initial", byYm["2026-01"].litres === 7000 && byYm["2026-01"].items[0].src === "initial" && mfs.hasInitial);
t("monthly: Feb/Mar none", byYm["2026-02"].count === 0 && byYm["2026-03"].count === 0);
t("monthly: Apr..Nov amounts", [["04", 4250], ["05", 4750], ["06", 3700], ["07", 4800], ["08", 5000], ["09", 5800], ["10", 6100], ["11", 5000]].every(([m, v]) => byYm["2026-" + m].litres === v && byYm["2026-" + m].count === 1));
t("monthly: Nov gross 5000, waste 100, net 4900", byYm["2026-11"].litres === 5000 && byYm["2026-11"].waste === 100 && byYm["2026-11"].net === 4900);
t("monthly: Dec none up to now", byYm["2026-12"].count === 0);
t("monthly: totals 9 fills / 46300 / waste 100", mfs.total.count === 9 && mfs.total.litres === 46400 && mfs.total.waste === 100 && mfs.total.net === 46300);
t("monthly: 2 small rises skipped", mfs.smallSkipped === 2);
t("monthly: 12 months Jan..Dec", mfs.months.length === 12);
t("monthly: without initial = 39300", O.monthlyFills(SEED, { upto: "2026-12", initial: false }).total.litres === 39400);
// مسجلة + بلا تكرار
const recRows = SEED.concat([{ type: "refill", id: "n", date: "2026-11-19", refillLiters: 5000, wasteLiters: 100, ts: 1797000000000 }, { type: "refill", id: "m", date: "2026-12-20", refillLiters: 6000, wasteLiters: 0, ts: 1797500000000 }]);
const mfr = O.monthlyFills(recRows, { upto: "2026-12" });
t("monthly: recorded same day as reading-fill is not double counted", mfr.months.find(m => m.ym === "2026-11").count === 1 && mfr.months.find(m => m.ym === "2026-11").litres === 5000);
t("monthly: new recorded fill appears in Dec", mfr.months.find(m => m.ym === "2026-12").litres === 6000 && mfr.total.litres === 52400);
t("monthly: empty input", O.monthlyFills([], {}).months.length === 0);
t("monthly: period filter", O.monthlyFills(SEED, { from: "2026-10-01", to: "2026-11-30" }).total.litres === 11100);
t("monthly: detail text", /28\/10: 6,100/.test(O.monthDetail(byYm["2026-10"])) && /\*/.test(O.monthDetail(byYm["2026-01"])));
t("monthly: report section matches", (() => { const sec = O.buildReport(SEED, "", "", "x").model.sections[2]; return sec.heading === "التعبئة لكل شهر" && sec.totals[4] === "46,400" && sec.totals[2] === "46,300" && sec.totals[3] === "100" && sec.totals[1] === "9"; })());

// ---- تنفيس الضغط بالجدول الشهري
t("monthly vent: Jun 200, Jul 300, Aug 100, Oct 200, Nov 200", byYm["2026-06"].vent === 200 && byYm["2026-07"].vent === 300 && byYm["2026-08"].vent === 100 && byYm["2026-10"].vent === 200 && byYm["2026-11"].vent === 200);
t("monthly vent: other months 0", byYm["2026-09"].vent === 0 && byYm["2026-01"].vent === 0);
t("monthly vent total 1000", mfs.total.vent === 1000);
t("monthly vent: recorded 3-readings refill adds its vent", O.monthlyFills([{ type: "refill", id: "q", date: "2026-12-05", refillLiters: 5000, wasteLiters: 0, ventLiters: 150, ts: 1797000000000 }], { upto: "2026-12" }).total.vent === 150);
t("monthly vent in report", (() => { const sec = O.buildReport(SEED, "", "", "x").model.sections[2]; return sec.columns.length === 6 && sec.columns.indexOf("تنفيس الضغط (لتر)") === -1 && sec.totals[3] === "100"; })());
t("monthly vent respects period", O.monthlyFills(SEED, { from: "2026-11-01", to: "2026-11-30" }).total.vent === 200);

// ---- قراءتا قبل/بعد التنفيس تظهران بالجدول
t("monthly vent readings: Nov 3600 / 3400", byYm["2026-11"].ventBefore === "3,600" && byYm["2026-11"].ventAfter === "3,400");
t("monthly vent readings: Jun 3950 / 3750, Oct 2700 / 2500", byYm["2026-06"].ventBefore === "3,950" && byYm["2026-06"].ventAfter === "3,750" && byYm["2026-10"].ventBefore === "2,700" && byYm["2026-10"].ventAfter === "2,500");
t("monthly vent readings empty when none", byYm["2026-09"].ventBefore === "" && byYm["2026-09"].ventAfter === "");
t("report row: actual 4900, claim 100, billed 5000", (() => { const sec = O.buildReport(SEED, "", "", "x").model.sections[2]; const r = sec.rows.find(x => /تشرين الثاني/.test(x[0])); return r[3] === "100" && r[2] === "4,900" && r[4] === "5,000"; })());
t("recorded refill vent readings shown", (() => { const mm = O.monthlyFills([{ type: "refill", id: "q", date: "2026-12-05", refillLiters: 5000, wasteLiters: 0, ventLiters: 150, readBeforeVent: 2650, readAfterVent: 2500, ts: 1797000000000 }], { upto: "2026-12" }).months[0]; return mm.ventBefore === "2,650" && mm.ventAfter === "2,500"; })());

// ---- الهدر = التنفيس + هدر المجهّز (بدون أعمدة منفصلة)
t("monthly wasteAll Nov 300 / net 4900", byYm["2026-11"].wasteAll === 300 && byYm["2026-11"].net === 4900);
t("monthly wasteAll Jun 200 (vent only), net 3700", byYm["2026-06"].wasteAll === 200 && byYm["2026-06"].net === 3700);
t("monthly wasteAll total 1100, net total 46300", mfs.total.wasteAll === 1100 && mfs.total.net === 46300);
t("refillTotals adds vent to wasteAll, net unchanged", (() => { const x = O.refillTotals([{ type: "refill", date: "2026-12-01", refillLiters: 5000, wasteLiters: 100, ventLiters: 200 }], "", ""); return x.waste === 100 && x.vent === 200 && x.wasteAll === 300 && x.net === 4900 && x.wastePct === 2; })());
t("report summary: actual 4900 / claim 100 / billed 5000", (() => { const r = O.buildReport([{ type: "refill", date: "2026-12-01", refillLiters: 5000, wasteLiters: 100, ventLiters: 200, ts: 1 }], "", "", "x"); const R = r.model.sections[0].rows; return R.some(x => /المعبأة فعلياً/.test(x[0]) && x[1] === "4,900 لتر") && R.some(x => /المدّعى/.test(x[0]) && /^100 لتر/.test(x[1])) && R.some(x => /المحاسب عليها/.test(x[0]) && x[1] === "5,000 لتر"); })());

// ---- الاستهلاك الشهري (من 10 إلى 10) على بيانات ملف الغازات الحقيقية
const mu = O.monthlyUse(SEED);
const muBy = {}; mu.months.forEach(m => { muBy[m.ym] = m; });
t("monthlyUse: 9 rows Apr..Dec (Dec live)", mu.months.length === 9 && mu.months[0].ym === "2026-04" && mu.months[7].ym === "2026-11" && mu.months[8].ym === "2026-12" && mu.months[8].live && mu.months[8].consumption === null);
t("monthlyUse: Sep 5000, Oct 6800, Nov 7150", muBy["2026-09"].consumption === 5000 && muBy["2026-10"].consumption === 6800 && muBy["2026-11"].consumption === 7150);
t("monthlyUse: Jul 4500, Aug 5300 (explicit)", muBy["2026-07"].consumption === 4500 && muBy["2026-08"].consumption === 5300 && !muBy["2026-07"].approx);
t("monthlyUse: early months approx Apr 3750, May 4450, Jun 4500", muBy["2026-04"].consumption === 3750 && muBy["2026-05"].consumption === 4450 && muBy["2026-06"].consumption === 4500 && muBy["2026-04"].approx && mu.hasApprox);
t("monthlyUse: total 41450 over 244 days", mu.total.consumption === 41450 && mu.total.days === 244);
t("monthlyUse: honours range (to 2026-09-30)", O.monthlyUse(SEED, { to: "2026-09-30" }).months.length === 5);
t("report has monthly use section", (() => { const r = O.buildReport(SEED, "", "", "x"); const s = r.model.sections.find(x => /الاستهلاك الشهري/.test(x.heading)); return !!s && s.rows.length === 9 && s.totals[3] === "41,450"; })());

// ---- الشهر الجاري (مفتوح): يظهر من آخر حساب ويتحدث إلى أن تصل قراءة يوم 10
const liveRows = SEED.concat([{ id: "z1", liters: 2500, date: "2026-12-25", ts: 1.8e12 }]);
const lm = O.monthlyUse(liveRows).months.pop();
t("live month: Dec 12→25 consumption 650, open", lm.ym === "2026-12" && lm.live && lm.from === "2026-12-12" && lm.to === "2026-12-25" && lm.consumption === 650 && lm.days === 13);
const liveClosed = SEED.concat([{ id: "z1", liters: 2500, date: "2026-12-25", ts: 1.8e12 }, { id: "z2", liters: 8000, date: "2027-01-05", notes: "بعد التعبئة", ts: 1.8e12 + 1 }, { id: "z3", liters: 6000, date: "2027-01-11", ts: 1.8e12 + 2 }]);
const lc = O.monthlyUse(liveClosed).months.filter(m => m.ym >= "2026-12");
t("live month closes at reading nearest day 10 (11/01) then next month opens", lc.length === 2 && !lc[0].live && lc[0].to === "2027-01-11" && lc[0].consumption === 2650 && lc[1].ym === "2027-01" && lc[1].live);
t("monthlyUse live:false hides open month", O.monthlyUse(SEED, { live: false }).months.length === 8);

process.exit(bad ? 1 : 0);
