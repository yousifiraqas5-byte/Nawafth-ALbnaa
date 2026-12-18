// ---- تزامن الأقسام: كل بطاقة قسم بالواجهة لها صلاحية، وكل صلاحية لها بطاقة ومجموعة ----
// عند إضافة قسم/بطاقة جديدة يفشل هذا الاختبار حتى تُحدَّث perm-calc.js (SECTIONS) و permissions.js (OPENERS) وقواعد Firestore.
(function () {
  const fs = require("fs"), path = require("path");
  const root = path.join(__dirname, "..");
  const P = require("../perm-calc.js");
  const perms = fs.readFileSync(path.join(root, "permissions.js"), "utf8");
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const rules = fs.readFileSync(path.join(root, "firestore.rules"), "utf8");
  let ok = 0, bad = 0; const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };

  const block = perms.slice(perms.indexOf("var OPENERS = {"), perms.indexOf("};", perms.indexOf("var OPENERS = {")));
  const openers = {}; block.replace(/(\w+):\s*"(\w+)"/g, (m, fn, key) => { openers[fn] = key; return m; });
  const keys = P.sectionKeys();

  t("كل OPENERS تشير لقسم معرّف", Object.values(openers).every(k => keys.includes(k)));
  keys.forEach(k => t("للقسم " + k + " فتّاح (opener) واحد على الأقل", Object.values(openers).includes(k)));
  P.SECTIONS.forEach(s => t("للقسم " + s.key + " اسم ومجموعة", !!s.name && !!s.group));
  t("لا مفاتيح مكررة", new Set(keys).size === keys.length);

  // كل onclick يفتح قسماً في بطاقات الواجهة معروف الصلاحية (باستثناء التنقل الداخلي وفتّاح مركز «النظام» وأقسام الميكانيك الفرعية)
  const NAV = new Set(["openSystem", "mechSubOpen", "mechOpenDept", "goHome", "openPermissions", "openNotifications", "openMechanics"]);
  const cards = [...html.matchAll(/class="main-card[^"]*"[^>]*?onclick="(\w+)\(/gs)].map(m => m[1]);
  const unknown = [...new Set(cards)].filter(fn => /^open/.test(fn) && !NAV.has(fn) && !openers[fn]);
  t("كل بطاقة open* لها صلاحية: " + unknown.join(","), unknown.length === 0);
  t("الميكانيك له فتّاح", !!openers.openMechanics);

  // قواعد Firestore تعرف الأقسام المستخدمة (canRead/canWrite/hasPerm)
  const used = [...new Set([...rules.matchAll(/(?:canRead|canWrite|hasPerm|isPublic)\('(\w+)'/g)].map(m => m[1]))];
  const ruleOnly = used.filter(k => !keys.includes(k));
  t("أقسام قواعد Firestore كلها معرّفة بالواجهة: " + ruleOnly.join(","), ruleOnly.length === 0);
  const missingRule = keys.filter(k => !used.includes(k) && !["ems", "electricity"].includes(k));
  t("كل قسم له قاعدة بـ Firestore: " + missingRule.join(","), missingRule.length === 0);

  console.log("تزامن الأقسام: ", ok, "نجح،", bad, "فشل"); if (bad) process.exit(1);
})();
