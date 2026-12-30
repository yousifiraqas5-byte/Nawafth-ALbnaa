// يزيد رقم الإصدار (الرقم الأخير) ويحدّث التاريخ والوقت (بتوقيت بغداد).
// الاستخدام من مجلد المشروع:  node tools/bump-version.js
// للزيادة الأكبر:  node tools/bump-version.js minor   أو   node tools/bump-version.js major
const fs = require("fs"), path = require("path");
const file = path.join(__dirname, "..", "app-version.js");
let s = fs.readFileSync(file, "utf8");
const m = s.match(/version:\s*"(\d+)\.(\d+)\.(\d+)"/);
if (!m) { console.error("لم أجد رقم الإصدار في app-version.js"); process.exit(1); }
let [a, b, c] = [+m[1], +m[2], +m[3]];
const kind = process.argv[2];
if (kind === "major") { a++; b = 0; c = 0; } else if (kind === "minor") { b++; c = 0; } else { c++; }
const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Baghdad", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date()).reduce((o, p) => (o[p.type] = p.value, o), {});
const ver = a + "." + b + "." + c, date = parts.year + "-" + parts.month + "-" + parts.day, time = parts.hour + ":" + parts.minute;
s = s.replace(/version:\s*"[^"]*"/, 'version: "' + ver + '"').replace(/date:\s*"[^"]*"/, 'date: "' + date + '"').replace(/time:\s*"[^"]*"/, 'time: "' + time + '"');
fs.writeFileSync(file, s);
// السكربتات الثابتة بـ index.html تاخذ رقم الإصدار برابطها، حتى ما يبقى جهاز على ملف مخزون قديم (app-version.js يبقى بلا رقم)
const page = path.join(__dirname, "..", "index.html"), html = fs.readFileSync(page, "utf8");
fs.writeFileSync(page, html.replace(/(<script src="(?!app-version\.js|https?:|\/\/)[^"?]+\.js)(\?v=[^"]*)?"/g, '$1?v=' + ver + '"'));
console.log("الإصدار الجديد " + ver + " — " + date + " " + time);
