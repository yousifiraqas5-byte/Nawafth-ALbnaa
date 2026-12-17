const C = require("../company-settings.js");
let ok = 0, bad = 0; const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
t("trim + dedupe", JSON.stringify(C.normalizeEngineers(["  م. علي ", "م. علي", "أ. حسين", ""])) === JSON.stringify(["م. علي", "أ. حسين"]));
t("non-array → []", C.normalizeEngineers(null).length === 0 && C.normalizeEngineers("x").length === 0);
t("long name clipped", C.normalizeEngineers(["x".repeat(100)])[0].length === 40);
t("max 40", C.normalizeEngineers(Array.from({ length: 60 }, (_, i) => "n" + i)).length === 40);
t("non-string safe", C.normalizeEngineers([5, null, undefined, "ok"]).join("|") === "5|ok");
console.log("النتيجة:", ok, "نجح،", bad, "فشل"); process.exit(bad ? 1 : 0);
