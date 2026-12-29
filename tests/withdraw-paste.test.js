// أسماء الناس هنا مخترعة؛ الأشكال نفسها أشكال رسائل الكروب
const assert = require("node:assert/strict"), P = require("../withdraw-paste.js");
const ctx = { items: [["أكياس نفايات 70×90 أسود", "عدد"], ["أكياس نفايات 70×90 أصفر", "عدد"], ["أكياس نفايات 145×125 أسود", "عدد"], ["بولبرن عربة", "عدد"], ["فرشة سيم", "عدد"], ["كفوف", "باكيت"]].map(([name, unit]) => ({ name, unit })), dests: ["المولدات"], people: ["سعد ابراهيم"] };
const it = r => r.items.map(i => [i.name, i.qty, i.unit].join("|")).join(" ; "), p = t => P.parse(t, ctx);
let r = p("بولبرن عربه عدد8 الصيانه م/ سالم مخزن المقيم");
assert.deepEqual([it(r), r.receiver, r.dest, r.store, r.kind, r.warn.length], ["بولبرن عربة|8|عدد", "م. سالم", "الصيانة", "مخزن المقيم", "take", 0]);
r = p("أكياس نفايات 70*90 أسود9 أكياس نفايات اصفر 70 90 أصفر عدد 5 وصل مسح 2 إستشاري ابو سعد");
assert.equal(it(r), "أكياس نفايات 70×90 أسود|9|عدد ; أكياس نفايات 70×90 أصفر|5|عدد ; وصل مسح|2|عدد"); assert.deepEqual([r.receiver, r.dest], ["ابو سعد", "الاستشارية"]);
r = p("فرشت سيم 1 مع دهن 7لتر مع فلتر دهن  إلى علي كريم"); assert.equal(it(r), "فرشة سيم|1|عدد ; دهن|7|لتر ; فلتر دهن||عدد"); assert.equal(r.receiver, "علي كريم");
r = p("صبغ أصفر 18 لتر 2سطل رولة صغيرة 1. كاغد جام 1م"); assert.equal(it(r), "صبغ أصفر 18 لتر|2|سطل ; رولة صغيرة|1|عدد ; كاغد جام|1|متر");
r = p("جوي 8 ملم بلاستك عدد ٢٥ مع قرص عدد 1 مخزن 6 الصيانة علي"); assert.equal(it(r), "جوي 8 ملم بلاستك|25|عدد ; قرص|1|عدد"); assert.equal(r.store, "مخزن بناية 6"); assert.match(r.warn[0], /تأكد من المخزن/);
r = p("شطافة عدد 1 قسم الصيانه علي كريم حمام العمليات كرفان6م"); assert.deepEqual([r.receiver, r.dest, r.note, r.store], ["علي كريم", "الصيانة", "حمام العمليات", "مخزن كرفان 6 متر"]);
r = p("بند ورق A 4 إدارة المقر نور مخزن المقيم"); assert.deepEqual([it(r), r.dest, r.receiver], ["بند ورق A4||عدد", "إدارة مقر المستشفى", "نور"]);
r = p("حاسبة 3in1 _8 عدد المستلم علي مخزن المقيم"); assert.deepEqual([it(r), r.receiver], ["حاسبة 3in1 _8||عدد", "علي"]);
r = p("كفوف 1 للمطبخ سعد ابرهيم حاوية 3"); assert.deepEqual([it(r), r.receiver, r.store], ["كفوف|1|باكيت", "سعد ابراهيم", "حاوية رقم 3"]);
r = p("وصول 20 بولبرن عربة"); assert.deepEqual([r.kind, it(r)], ["in", "بولبرن عربة|20|عدد"]);
r = p("أكياس نفايات أسود عدد 4 المولدات علي"); assert.equal(r.items[0].name, "أكياس نفايات أسود"); assert.equal(r.dest, "المولدات"); assert.ok(r.warn.some(w => /اختار الاسم/.test(w)));
["تمام", "مطعم", "نسيت اكتبه", "حدد المخزن مثلاً\nكرفان 6م", "تم حذف هذه الرسالة.", ""].forEach(t => assert.equal(p(t), null, t));
// تقسيم المحادثة (آيفون وأندرويد)، والوقت 24 ساعة
const chat = "[‏26‏/12‏/2026، 1:14:22 م] علي: كفوف 5\n[‏26‏/12‏/2026، 1:23:32 م] علي: كفوف 5 سالم\nمخزن المقيم\n27/12/26, 12:05 ص - علي: كفوف 5\n[‏27‏/12‏/2026، 12:09:00 م] علي: تمام";
assert.deepEqual(P.split(chat).map(m => m.date + " " + m.time), ["2026-12-26 13:14", "2026-12-26 13:23", "2026-12-27 00:05", "2026-12-27 12:09"]);
// سحبة مسجلة تطابق رسالة وحدة فقط: المتشابهتان تبقيان اثنتين
const row = (id, date, time, qty) => ({ id, kind: "take", date, time, items: [{ name: "كفوف", qty, unit: "باكيت" }] });
let x = P.read(chat, ctx, [row("a", "2026-12-26", "13:23", 5)]); assert.deepEqual(x.moves.map(m => m.same && m.same.sure), [undefined, true, undefined]); assert.equal(x.skipped.length, 1);
x = P.read(chat, ctx, [row("b", "2026-12-26", "17:00", 5)]); assert.equal(x.moves[0].same.sure, false);
x = P.read("كفوف 5 سالم", ctx, [row("b", "2026-12-20", "17:00", 5), row("c", "2026-12-26", "17:00", 6)]); assert.deepEqual([x.moves[0].same.row.id, x.moves[0].same.sure], ["b", false]);
console.log("withdraw-paste: ok");
