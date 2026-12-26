// توحيد أسماء أقسام النفايات الطبية (المكرر والكتابة الناقصة) بلا تغيير المجاميع
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const ctx = { window: {} }; vm.createContext(ctx);
["medwaste-data.js", "medwaste-stats.js"].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, "..", f), "utf8"), ctx));
const S = ctx.window.MWStats, c = S.cleanDept;
const map = { "ولادة": "الولادة", "الولادة": "الولادة", "أستشارية": "الاستشارية", "استشاريه": "الاستشارية", "خدج": "الخدج", "الخ": "الخدج", "الانع": "الانعاش", " الأنعاش ": "الانعاش",
  "صالة الولادة": "صالة الولادة", "الع": "الع", "الردهات ط1": "الردهات ط1", "كامل": "كامل", "المختبر + مصرف الدم": "المختبر + مصرف الدم", "": "", "ال": "ال", "الناظور": "الناظور", "قسم جديد": "قسم جديد" };
Object.keys(map).forEach(k => assert.strictEqual(c(k), map[k], k));
const r = S.compute([{ d: "2026-12-01", rows: [["ص", "الولادة", 1, 0, 305.67], ["", "ولادة", 1, 0, 64.46], ["", "الخدج", 1, 0, 38.72], ["", "خدج", 1, 0, 4.5], ["", "الخ", 1, 0, 8.52], ["", "الانعاش", 1, 0, 55.61], ["", "الانع", 1, 0, 5.7], ["", "الاستشارية", 1, 0, 285.14], ["", "أستشارية", 1, 0, 28.23]] }]);
const w = {}; r.deptList.forEach(x => w[x.name] = x.weight);
assert.deepStrictEqual(w, { "الولادة": 370.13, "الاستشارية": 313.37, "الانعاش": 61.31, "الخدج": 51.74 });
assert.strictEqual(r.weight, 796.55);
// البيانات الثابتة القديمة لا تتغير أسماؤها
Object.values(ctx.window.MW_DATA).forEach(m => m.forEach(d => d.rows.forEach(x => assert.strictEqual(c(x[1]), String(x[1]).trim()))));
console.log("medwaste-dept: ok");
