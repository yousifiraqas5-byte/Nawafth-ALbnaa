const assert = require("node:assert/strict"), C = require("../withdrawals.js");
assert.equal(C.parseQty("١٢٫٥"), 12.5); assert.equal(C.parseQty("1,000"), 1000); assert.equal(C.parseQty("0"), null); assert.equal(C.parseQty("-3"), null); assert.equal(C.parseQty("3 م"), null); assert.equal(C.parseQty("1,5"), null);
const rows = [
  { id: "a", date: "2026-12-01", receiver: "أحمد", dest: "المولدات", items: [{ name: "فلتر زيت", qty: 2, unit: "قطعة" }] },
  { id: "b", date: "2026-12-20", receiver: "علي", items: [{ name: "فلتر  زيت", qty: 3, unit: "قطعة" }, { name: "كيبل", qty: 0.1, unit: "متر" }, { name: "كيبل", qty: 0.2, unit: "رول" }] },
  { id: "c", date: "2026-11-20", receiver: "علي", items: [{ name: "كيبل", qty: 5, unit: "متر" }] }];
assert.deepEqual(C.filterRows(rows, { month: "2026-12" }).map(r => r.id), ["b", "a"]);
assert.deepEqual(C.filterRows(rows, { q: "احمد" }).map(r => r.id), ["a"]); assert.deepEqual(C.filterRows(rows, { q: "كيبل" }).map(r => r.id), ["b", "c"]);
rows.push({ id: "g", kind: "give", date: "2026-12-22", receiver: "سعد", items: [{ name: "فلتر زيت", qty: 4, unit: "قطعة" }, { name: "كيبل", qty: 6, unit: "متر" }] });
const it = C.byItem(rows), f = it.find(x => x.name.includes("زيت")); assert.deepEqual([f.taken, f.given, f.left, f.last], [5, 4, 1, "2026-12-22"]); assert.equal(it.length, 3);
const k = C.itemKey({ name: "كيبل", unit: "متر" }); assert.equal(C.leftMap(rows)[k], -0.9); assert.equal(C.leftMap(rows, "g")[k], 5.1);
assert.deepEqual(C.filterRows(rows, { kind: "give" }).map(r => r.id), ["g"]); assert.equal(C.filterRows(rows, { kind: "take" }).length, 3);
console.log("withdrawals: ok");
