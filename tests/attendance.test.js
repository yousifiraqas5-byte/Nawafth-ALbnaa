const assert = require("node:assert/strict"), C = require("../attendance.js");
assert.equal(C.daysIn("2026-02"), 28); assert.equal(C.daysIn("2028-02"), 29); assert.equal(C.shift("2026-12", 1), "2027-01"); assert.equal(C.shift("2026-01", -1), "2025-12"); assert.equal(C.weekday("2026-12", 27), 0);
const P = { a: { n: "أ", o: 2 }, b: { n: "ب", o: 1 }, c: { n: "ج", o: 0, off: true }, d: { n: "د", off: true } }, D = { a: { 1: "m", 2: "a", 3: "n" }, b: { 1: "v" }, c: { 1: "e" } };
const R = C.rowsOf(P, D, "2026-12"); assert.deepEqual(R.map(r => r.id), ["b", "a", "c"]);
assert.deepEqual(C.totals(D.a), { work: 2, m: 1, e: 0, n: 1, f: 0, r: 0, v: 0, t: 0, a: 1 }); assert.equal(C.present(R, 1), 2); assert.equal(C.present(R, 9), 0);
assert.deepEqual(C.parseNames("1. أحمد علي - فني كهرباء\n\nأحمد  علي\nمحمد\nسعد، سائق", ["محمد"]), [{ n: "أحمد علي", j: "فني كهرباء" }, { n: "سعد", j: "سائق" }]);
assert.deepEqual(C.fill("2026-12", 1, 5, "m", [5], { 2: "v" }, false), { 1: "m", 3: "m", 5: "m" });      // 4/12 جمعة
assert.deepEqual(C.fill("2026-12", 1, 3, "m", [], { 1: "m", 2: "v" }, true), { 2: "m", 3: "m" }); assert.equal(Object.keys(C.fill("2026-02", 1, 31, "m", [], {}, false)).length, 28);
const M = C.model("2026-12", R).sections[0]; assert.equal(M.columns.length, 37); assert.ok(M.rows.every(r => r.length === 37)); assert.equal(M.totals.length, 37); assert.equal(M.rows[1][32], 2);
const nr = { n: "ن", fx: C.setFixed([], "e", "2026-12-27") }; assert.deepEqual(C.marksOf(nr, "2026-12", { 28: "v", 29: "-" }), { 27: "e", 28: "v", 30: "e", 31: "e" });
assert.equal(Object.keys(C.marksOf(nr, "2027-01", {})).length, 26); assert.deepEqual(C.marksOf(nr, "2026-11", {}), {});      // بلا 5 جمع
nr.fx = C.setFixed(nr.fx, "m", "2027-01-10"); assert.equal(C.fixedOn(nr, "2027-01", 9), "e"); assert.equal(C.fixedOn(nr, "2027-01", 10), "m"); assert.equal(C.setFixed(nr.fx, "", "2027-01-10").length, 1);
assert.equal(C.totals({ 25: "f", 26: "m" }).work, 3);
assert.deepEqual(C.owed({ "2026-12": { a: { 25: "f" }, b: { 25: "f", 28: "t" } }, "2027-01": { a: { 1: "f", 8: "f" } } }, "2027-01-01"), { a: 2, b: 0 });
assert.deepEqual([C.worth("n"), C.worth("en"), C.worth("f"), C.worth("v")], [1, 2, 2, 0]);
assert.equal(C.totals({ 25: "en" }).work, 2); assert.deepEqual(C.owed({ "2026-12": { a: { 25: "n", 24: "m" } } }, "2026-12-27"), { a: 1 });
assert.deepEqual([C.paint("n", "e", "2026-12", 25), C.paint("en", "e", "2026-12", 25), C.paint("f", "m", "2026-12", 25), C.paint("m", "e", "2026-12", 24), C.paint("n", "v", "2026-12", 25)], ["en", "n", "m", "e", "v"]);
const fr = C.fridays({ "2026-12": { a: { 25: "n", 24: "m" }, b: { 25: "f" } }, "2027-02": { a: { 5: "f", 13: "m" } } }, "2026-12");
assert.deepEqual(fr.map(f => f.m.slice(5) + "-" + f.d), ["12-4", "12-11", "12-18", "12-25", "01-1", "01-8", "01-15", "01-22", "01-29", "02-5"]); assert.deepEqual(fr[3].who.map(w => w.id), ["b", "a"]);
console.log("attendance ok");
