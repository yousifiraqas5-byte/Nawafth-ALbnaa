// تقارير المهندسين: قراءة تصدير واتساب، الفرز، منع التكرار، الدمج، الإحصائيات (نصوص تجريبية)
const assert = require("node:assert/strict"), C = require("../engineer-reports.js");
const chat = [
  "[\u200f28\u200f/3\u200f/2026، 8:21:36\u202fص] تقارير الصيانة: \u200fالرسائل والمكالمات مشفرة تمامًا بين الطرفين.",
  "[\u200f28\u200f/3\u200f/2026، 3:07:15\u202fم] Yousif: التقرير اليومي ليوم السبت\n28-3-2026\n1-عمل تجريبي أول للاختبار\n2-عمل تجريبي ثاني للاختبار \u200f<تم تعديل هذه الرسالة>",
  "[\u200f28\u200f/3\u200f/2026، 3:32:36\u202fم] مهندس زيد: التقرير اليومي ليوم السبت\n28-3-2026\n1-عمل تجريبي أول للاختبار\n2-عمل تجريبي ثاني للاختبار",
  "\u200f[\u200f28\u200f/3\u200f/2026، 3:33:00\u202fم] Yousif: \u200fلم يتم إدراج الصورة",
  "[\u200f1\u200f/4\u200f/2026، 12:05:00\u202fص] Yousif: وعليكم السلام\nتقرير ليوم الثلاثاء\n1. عمل تجريبي ثالث للاختبار\n2. عمل رابع",
  "[\u200f1\u200f/4\u200f/2026، 9:00:00\u202fص] مهندس نور رياض: تم",
  "[\u200f1\u200f/4\u200f/2026، 9:30:00\u202fص] مهندس بيدر: السلام عليكم\nيرجى التفضل بارسال التقرير اليومي الخاص بالايام المذكورة مع الشكر",
  "[\u200f2\u200f/4\u200f/2026، 9:30:00\u202fص] مهندس جديد: تقرير يوم الخميس\n1. عمل تجريبي للاختبار فقط\n2. عمل تجريبي آخر"
].join("\n");
const r = C.parse(chat);
assert.equal(r.messages, 8); assert.deepEqual(Object.keys(r.people), ["yousif"]); assert.deepEqual(r.other, { "مهندس جديد": 1 });
assert.deepEqual(r.people.yousif.map(x => x.d + " " + x.t), ["2026-03-28 15:07", "2026-04-01 00:05"]);
assert.ok(!/تعديل|السلام/.test(r.people.yousif.map(x => x.x).join())); assert.equal(C.tasks(r.people.yousif[0].x), 2);
assert.equal(C.tasks("تقرير يوم 1/4\nعمل أول\nعمل ثاني"), 2);
const m = C.merge([], r.people);
assert.equal(m.added, 2); assert.deepEqual(m.docs.map(d => d.id), ["wa_yousif_2026-03", "wa_yousif_2026-04"]);
assert.deepEqual(m.index, [{ k: "yousif", n: "مهندس يوسف", first: "2026-03-28", last: "2026-04-01", months: { "2026-03": 1, "2026-04": 1 } }]);
const again = C.merge(m.docs, r.people); assert.equal(again.added, 0); assert.equal(again.docs.length, 0); assert.deepEqual(again.index, m.index);
const s = C.stats(r.people.yousif); assert.deepEqual([s.reports, s.days, s.tasks, s.perReport, s.gap.n], [2, 2, 4, 2, 4]);
assert.deepEqual(C.byDay(r.people.yousif).map(g => g.d), ["2026-04-01", "2026-03-28"]);
console.log("engineer-reports: ok");
