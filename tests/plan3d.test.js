// مجسم المستشفى: فحص ملف الرفع، وإن القاعدة ما تنقرا إلا من حساب معرّف، وإن بيانات المخطط ما موجودة بالمستودع
const fs = require("fs"), path = require("path"), root = path.join(__dirname, "..");
global.window = {}; require("../plan3d.js");
let bad = 0; const t = (n, c) => { if (!c) { bad++; console.log("✗", n); } };
const f = s => { try { window.plan3dCheckFile(s); return true; } catch (e) { return false; } };
t("ملف صحيح", f('{"r":[[[],1,0,[0,0,1,0,1,1]]],"w":[],"f":[],"v":[]}'));
const g = (s, k) => { try { window.plan3dCheckFile(s, k); return true; } catch (e) { return false; } }, F = k => '{' + (k ? '"k":"' + k + '",' : '') + '"r":[[[],1,0,[0,0,1,0,1,1]]],"w":[],"f":[],"v":[]}';
t("ملف الأرضي للأرضي", g(F(), "ground")); t("ملف الأول للأول", g(F("first"), "first")); t("ما ينقبل ملف طابق بمكان طابق", !g(F(), "first") && !g(F("first"), "ground"));
t("نص مو JSON", !f("abc")); t("JSON غير مجسم", !f('{"a":1}')); t("بلا غرف", !f('{"r":[],"w":[],"f":[],"v":[]}')); t("null", !f("null"));
const r = fs.readFileSync(path.join(root, "firestore.rules"), "utf8"), b = r.slice(r.indexOf("match /hospital_models/")).split("}")[1] || "";
t("القراءة لحساب معرّف وغير معطّل", /allow read:[^;]*exists\(myPermPath\(\)\)[^;]*!isDisabled\(\)[^;]*canRead\('plan3d'\)/.test(b)); t("إخفاء المجسم عن حساب معيّن", /get\('hidePlan3d', false\) != true/.test(b)); t("الكتابة للمدير فقط", /allow write: if isAdmin\(\);/.test(b));
t("بلا بيانات مخطط بالمستودع", !fs.readdirSync(root).some(x => /floor.*\.json|\.dwg$/i.test(x)));
console.log("plan3d:", bad ? "فشل" : "ok"); if (bad) process.exit(1);
