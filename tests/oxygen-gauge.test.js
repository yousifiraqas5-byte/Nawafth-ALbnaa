const assert = require("node:assert/strict"), G = require("../oxygen-gauge.js");
assert.equal(G.angle(0), -134.79); assert.equal(G.angle(9849), 91.47); assert.equal(G.angle(20000), 91.47); assert.equal(G.angle(-5), -134.79); assert.equal(G.angle("x"), -134.79);
assert.ok(Math.abs(G.angle(8420) - 58.29) < .1 && Math.abs(G.angle(3655) + 41.31) < .1);   // عقرب الصورتين
for (let v = 50, p = G.angle(0); v < 9849; v += 50) { const a = G.angle(v); assert.ok(a > p); p = a; }
console.log("oxygen-gauge: ok");
assert.equal(G.barAngle(0), -133.8); assert.equal(G.barAngle(25), 134.4); assert.equal(G.barAngle(99), 134.4); assert.equal(G.barAngle(10), -23.61);
assert.ok(Math.abs(G.barAngle(14.1) - 19.6) < .3);   // عقرب صورة كيج الضغط
assert.equal(G.step(8420, -1), 8400); assert.equal(G.step(8400, -1), 8350); assert.equal(G.step(8420, 1), 8450); assert.equal(G.step(0, -1), 0); assert.equal(G.step(9800, 1), 9849); assert.equal(G.step(9849, -1), 9800);
