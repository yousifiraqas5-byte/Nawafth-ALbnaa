const assert = require("node:assert/strict"), C = require("../withdrawals.js");
assert.equal(C.parseQty("١٢٫٥"), 12.5); assert.equal(C.parseQty("1,000"), 1000); assert.equal(C.parseQty("0"), null); assert.equal(C.parseQty("-3"), null); assert.equal(C.parseQty("3 م"), null); assert.equal(C.parseQty("1,5"), null);
const rows = [
  { id: "a", date: "2026-12-01", receiver: "أحمد", dest: "المولدات", items: [{ name: "فلتر زيت", qty: 2, unit: "قطعة" }] },
  { id: "b", date: "2026-12-20", receiver: "علي", items: [{ name: "فلتر  زيت", qty: 3, unit: "قطعة" }, { name: "كيبل", qty: 0.1, unit: "متر" }, { name: "كيبل", qty: 0.2, unit: "رول" }] },
  { id: "c", date: "2026-11-20", receiver: "علي", items: [{ name: "كيبل", qty: 5, unit: "متر" }] }];
assert.deepEqual(C.filterRows(rows, { month: "2026-12" }).map(r => r.id), ["b", "a"]);
assert.deepEqual(C.filterRows(rows, { q: "احمد" }).map(r => r.id), ["a"]); assert.deepEqual(C.filterRows(rows, { q: "كيبل" }).map(r => r.id), ["b", "c"]);
rows.push({ id: "g", kind: "in", date: "2026-12-20", receiver: "سعد", items: [{ name: "فلتر زيت", qty: 9, unit: "قطعة" }] });
const it = C.byItem(rows), f = it.find(x => x.name.includes("زيت")); assert.deepEqual([f.ins, f.outs, f.left, f.last], [9, 5, 4, "2026-12-20"]); assert.equal(it.length, 3); assert.equal(it.find(x => x.name === "كيبل").left, null);
const k = C.itemKey({ name: "فلتر زيت", unit: "قطعة" }); assert.deepEqual(C.leftMap(rows), { [k]: 4 }); assert.equal(C.leftMap(rows, "a")[k], 6); assert.deepEqual(C.leftMap(rows, "g"), {});
assert.deepEqual(C.filterRows(rows, { kind: "in" }).map(r => r.id), ["g"]); assert.equal(C.filterRows(rows, { kind: "take" }).length, 3);
assert.deepEqual(C.byDay(rows).map(d => d.rows.map(r => r.id).join()), ["g,b", "a", "c"]);
// الرصيد بعد كل حركة: قبل الإيداع فارغ، وآخر رصيد يساوي الرصيد الحالي
const m = (id, kind, date, qty, t) => ({ id, kind, date, createdAt: t, items: [{ name: "بولبرن", qty, unit: "عدد" }] });
const run = [m("w0", "take", "2026-12-01", 1, 1), m("w2", "take", "2026-12-26", 3, 9), m("w1", "take", "2026-12-26", 4, 5), m("d1", "in", "2026-12-26", 20, 7), m("d2", "in", "2026-12-27", 5, 10)];
assert.deepEqual(C.afterMap(run), { "d1|0": 19, "w1|0": 15, "w2|0": 12, "d2|0": 17 });
assert.deepEqual(C.byDay(run).map(d => d.rows.map(r => r.id).join()), ["d2", "d1,w1,w2", "w0"]); assert.equal(Object.values(C.leftMap(run))[0], 17);
const other = { id: "z", kind: "take", date: "2026-12-26", createdAt: 1, items: [{ name: "كفوف", qty: 1, unit: "عدد" }] };
assert.equal(C.byDay(run.concat(other))[1].rows.map(r => r.id).join(), "d1,w1,w2,z");
assert.equal(C.byDay([m("a", "in", "2026-12-26", 5, 1), m("b", "in", "2026-12-26", 5, 2), other, m("w", "take", "2026-12-26", 7, 3)])[0].rows.map(r => r.id).join(), "a,b,w,z");
const tm = (id, kind, time, name) => ({ id, kind, date: "2026-12-26", time, items: [{ name, qty: 1, unit: "عدد" }] });
assert.equal(C.byDay([tm("c", "take", "13:04", "دهن"), tm("a", "in", "12:08", "بولبرن"), tm("n", "take", "", "س"), tm("x", "take", "12:08", "كفوف"), tm("b", "take", "12:08", "بولبرن"), tm("d", "in", "12:40", "رول")])[0].rows.map(r => r.id).join(), "a,b,x,d,c,n");
assert.deepEqual([C.time12("00:05"), C.time12("12:08"), C.time12("13:04"), C.time12("")], ["12:05 ص", "12:08 م", "1:04 م", ""]);
assert.equal(C.timeOf({ id: "q", date: "2026-12-26", createdAt: new Date(2026, 11, 26, 9, 5) }), "09:05"); assert.equal(C.timeOf({ id: "q", date: "2026-12-25", createdAt: new Date(2026, 11, 26, 9, 5) }), "");
console.log("withdrawals: ok");
// صفحة المخزن: حركات مخزنه فقط، والحركات القديمة (materials) تدخل بنفس الشكل
const so = [{ id: "1", store: "مخزن المقيم" }, { id: "2", store: "القاعة" }, { id: "3" }];
assert.deepEqual(C.ofStore(so, "مخزن  المقيم").map(r => r.id), ["1"]); assert.equal(C.ofStore(so, "").length, 3);
const old = C.fromMaterial("x", { item: " دهن ", unit: "لتر", quantity: "7", actionType: "withdraw", actionDate: "2026-10-01", notes: "س" }, "القاعة");
assert.deepEqual([old.id, old.kind, old.date, old.store, old.items[0]], ["m:x", "take", "2026-10-01", "القاعة", { name: "دهن", qty: 7, unit: "لتر" }]);
assert.equal(C.fromMaterial("x", { quantity: "0", actionDate: "2026-10-01" }, "القاعة"), null); assert.equal(C.fromMaterial("x", { quantity: 1 }, "القاعة"), null);
const sx = C.stats([{ kind: "take", receiver: "احمد", items: [{ name: "دهن", qty: 2, unit: "لتر" }, { name: "كفوف", qty: 5, unit: "عدد" }] }, { kind: "take", receiver: "أحمد", items: [{ name: "دهن", qty: 1.5, unit: "لتر" }] }, { kind: "take", receiver: "", items: [{ name: "كفوف", qty: 1, unit: "باكيت" }] }, { kind: "in", receiver: "س", items: [{ name: "دهن", qty: 9, unit: "لتر" }] }]);
assert.deepEqual([sx.count, sx.items[0], sx.items.length, sx.people], [3, { name: "دهن", unit: "لتر", times: 2, qty: 3.5 }, 3, [{ name: "احمد", times: 2 }]]);
// أصناف المواد: كل المواد المسجلة لحد 30/12/2026 بصنفها، والباقي «أخرى»
const cats = { bags: ["أكياس نفايات 70×90 أسود", "أكياس نفايات أحمر"], safe: ["كفوف L أزرق", "كمامات"], paint: ["رولة صبغ صغيرة", "صبغ أصفر جوتن 18 لتر", "كاغد جام", "تيب ورقي عريض حراري"], water: ["شطافة", "قفل زاوية"], office: ["رول طابعة", "ورق A4", "كلبس كابسة", "حاسبة 3in1 corei _8"],
  clean: ["وصل مسح أرضية", "وصل مسح", "ماسحه مع العودة", "عود ماسحه", "قاصر صحت 5 لتر", "قاصر بطل ابو الربع", "سيم مواعين", "بخاخ جام ايزي", "خاولي مسح جام", "كلينكس صالة", "زاهي طوري"], build: ["بورسلين أبيض", "بورسلين جوزي", "سيلكون شفاف"], mech: ["بولبرن عربة", "جوي 8 ملم بلاستك", "قرص كوسرة موس", "فرشة سيم", "دهن", "فلتر دهن"], "": ["شي غير معروف"] };
Object.keys(cats).forEach(c => cats[c].forEach(n => assert.equal(C.catOf(n), c, n)));
assert.deepEqual(C.byCat([{ name: "دهن" }, { name: "كفوف" }, { name: "بولبرن" }]).map(g => [g.c, g.list.length]), [["safe", 1], ["mech", 2]]);
// مخازن المادة: نفس المخزن بمسافة زائدة واحد، والحركة بلا مخزن اسمها فارغ
const sm = (id, store, kind, qty) => ({ id, kind, store, date: "2026-12-30", items: [{ name: "كفوف", qty, unit: "باكيت" }] });
assert.deepEqual(C.byItem([sm("1", "القاعة", "take", 2), sm("2", " القاعة ", "in", 5), sm("3", undefined, "take", 1)])[0].stores.sort((a, b) => b.outs - a.outs), [{ name: "القاعة", ins: 5, outs: 2 }, { name: "", ins: 0, outs: 1 }]);
