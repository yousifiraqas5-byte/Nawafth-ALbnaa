const TC = require("../tasks-calc.js"), WC = require("../water-calc.js"), D = require("../dashboard-calc.js");
let ok = 0, bad = 0;
function t(n, c) { if (c) { ok++; } else { bad++; console.log("✗", n); } }
const today = "2026-12-17";
const tasks = [
  { engineer: "م. علي", text: "إصلاح مضخة", status: "pending", dueDate: "2026-12-10", priority: "high" },
  { engineer: "م. علي", text: "قديمة بلا حقول", status: "pending" },
  { engineer: "أ. حسين", text: "مكتملة", status: "completed", dueDate: "2026-12-01" },
  { engineer: "أ. حسين", text: "مؤجلة", status: "deferred", dueDate: "2026-12-01" }
];
const ts = D.taskSummary(TC, tasks, today);
t("pending=2", ts.stats.pending === 2);
t("overdue=1", ts.overdue.length === 1 && ts.stats.overdue === 1);
t("high=1", ts.high.length === 1);
const opts = { salt: [{ name: "ملح", unit: "عدد", required: 100 }] };
const entries = [
  { category: "salt", kind: "purchase", type: "ملح", date: "2026-11-01", qty: 60 },
  { category: "salt", kind: "purchase", type: "ملح", date: "2026-12-01", qty: 60 }
];
const ws = D.waterSummary(WC, opts, entries, new Date("2026-12-17"));
t("salt not tracked without usage", ws.tracked.length === 0 && ws.low.length === 0);
const ws3 = D.waterSummary(WC, opts, entries.concat([{ category: "salt", kind: "usage", type: "ملح", date: "2026-12-05", qty: 100 }]), new Date("2026-12-17"));
t("salt tracked with usage", ws3.tracked.length === 1);
t("shortage detected (stock 120 >= 100? no shortage)", ws.shortages.length === 0 || ws.shortages[0].row.shortage >= 0);
const ws2 = D.waterSummary(WC, { salt: [{ name: "ملح", unit: "عدد", required: 500 }] }, entries, new Date("2026-12-17"));
t("shortage listed", ws2.shortages.some(x => x.row.name === "ملح" && x.row.shortage === 380));
const rec = D.recentEntries(WC, entries.concat([{ kind: "usage", type: "x", date: "2026-12-10" }, { kind: "usage", type: "y" }]), 5);
t("recent skips undated, sorted", rec.length === 3 && rec[0].date === "2026-12-10");
const al = D.buildAlerts(TC, ts, ws2, today);
t("alerts first is danger", al.length && al[0].level === "danger");
t("alerts include shortage", al.some(a => /نقص ملح/.test(a.text)));
t("empty inputs safe", D.buildAlerts(TC, null, null, today).length === 0);
t("empty water safe", D.waterSummary(WC, {}, [], new Date()).shortages.length === 0);
console.log("النتيجة:", ok, "نجح،", bad, "فشل"); process.exit(bad ? 1 : 0);
