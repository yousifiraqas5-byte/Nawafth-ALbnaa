// تشغيل: node tests/notif-private-rules.test.js — فحص نصي لقواعد الإشعارات الخاصة
const assert = require("assert"), fs = require("fs"), path = require("path");
const rules = fs.readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8");
const script = fs.readFileSync(path.join(__dirname, "..", "script.js"), "utf8");
let ok = 0, bad = 0;
function t(n, f) { try { f(); ok++; console.log("  ✓ " + n); } catch (e) { bad++; console.log("  ✗ " + n + " — " + e.message); } }
const i = rules.indexOf("match /notifications_private/");
const blk = rules.slice(i, rules.indexOf("match /notificationTokens/"));
t("القاعدة موجودة", () => assert.ok(i > 0));
t("القراءة للمدير أو للمذكور بـ audience فقط", () => { assert.ok(/allow read: if isAdmin\(\)/.test(blk)); assert.ok(/in resource\.data\.get\('audience'/.test(blk)); assert.ok(!/allow read: if true/.test(blk)); });
t("التعديل والحذف للمدير فقط", () => assert.ok(/allow update, delete: if isAdmin\(\)/.test(blk)));
t("الإنشاء يتطلب audience قائمة غير فارغة", () => assert.ok(/audience is list/.test(blk) && /size\(\) > 0/.test(blk)));
t("notify يكتب الموجّه إلى notifications_private ويضيف المدير", () => { assert.ok(/isPrivate \? "notifications_private"/.test(script)); assert.ok(/OWNER_NOTIFY_EMAIL/.test(script)); });
t("المستمع الخاص يستعلم بـ array-contains على بريد المستخدم", () => assert.ok(/where\("audience", "array-contains", email\)/.test(script)));
t("المستمع الخاص لا يلمس currentUser (let معرَّف متأخراً → خطأ TDZ عند البدء)", () => {
  const a = script.indexOf("function startPrivateNotificationsListener"), b = script.indexOf("function startNotificationsListener");
  const body = script.slice(a, b).replace(/\/\/.*$/gm, "");
  assert.ok(a > 0 && b > a); assert.ok(!/(?<![.\w])currentUser\b/.test(body));
});
console.log("\nنجح " + ok + " / فشل " + bad); process.exit(bad ? 1 : 0);
