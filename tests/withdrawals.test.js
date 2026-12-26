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
console.log("withdrawals: ok");
