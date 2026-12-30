// منطق الأدوار القابلة للتعديل + التحديد الجماعي + العدّاد + تعطيل الحساب (قواعد)
(function () {
  const fs = require("fs"), path = require("path");
  const P = require("../perm-calc.js");
  const rules = fs.readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8");
  let ok = 0, bad = 0; const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
  const max = P.maxGrantable();
  t("أقصى عدد = أقسام قابلة للكتابة×4 + عرض-فقط×1", max === (P.SECTIONS.filter(s => !s.viewOnly).length * 4 + P.SECTIONS.filter(s => s.viewOnly).length));
  const v = P.roleSections("viewer"), m = P.roleSections("manager"), e = P.roleSections("engineer");
  t("عدّاد المشاهد = عدد الأقسام", P.countGranted(v) === P.SECTIONS.length);
  t("المدير أكثر من المهندس والمهندس أكثر من المشاهد", P.countGranted(m) > P.countGranted(e) && P.countGranted(e) > P.countGranted(v));
  t("المدير = الحد الأقصى", P.countGranted(m) === max);
  const all = P.bulk(P.emptySections(), "all"), none = P.bulk(all, "none"), read = P.bulk(all, "read");
  t("تحديد الكل = الحد الأقصى", P.countGranted(all) === max);
  t("إلغاء الكل = صفر", P.countGranted(none) === 0);
  t("قراءة فقط = عرض لكل قسم فقط", P.countGranted(read) === P.SECTIONS.length && P.SECTIONS.every(s => read[s.key].view && !read[s.key].add && !read[s.key].edit && !read[s.key].delete));
  t("قسم العرض-فقط لا يُمنح كتابة بالتحديد الكل", all.ems.view && !all.ems.add && !all.ems.delete);
  const g = P.groupNames()[0], gp = P.bulk(P.emptySections(), "all", g);
  t("التحديد الجماعي لمجموعة لا يمسّ غيرها", P.SECTIONS.every(s => s.group === g ? gp[s.key].view : !gp[s.key].view));
  t("المجموعات معروفة", P.groupNames().join() === "الأقسام الرئيسية,النظام");
  const tc = P.roleSections("technician");
  t("دور فني: عرض لكل الأقسام + إضافة فقط بالفنية (بلا تعديل/حذف)", P.countGranted(tc) > P.countGranted(v) && P.countGranted(tc) < P.countGranted(e) && P.SECTIONS.every(s => !tc[s.key].edit && !tc[s.key].delete) && tc.tasks.add === true && tc.purchases.add === false);
  t("اكتشاف دور فني", P.detectRole(P.normalize({ sections: tc })) === "technician");
  // تعديل دور
  const before = P.countGranted(P.roleSections("viewer"));
  P.setRoleOverrides({ viewer: { sections: P.toStored(P.bulk(P.emptySections(), "read")) } });
  t("تعديل الدور يُسجَّل", P.hasRoleOverride("viewer") && !P.hasRoleOverride("engineer"));
  P.setRoleOverrides({ viewer: { sections: { storage: { view: true, add: true, edit: false, delete: false } } } });
  const vv = P.roleSections("viewer");
  t("قالب معدّل: المخازن فيها إضافة والباقي بلا عرض", vv.storage.add === true && vv.fuel.view === false);
  t("اكتشاف الدور يتبع القالب المعدّل", P.detectRole(P.normalize({ sections: { storage: { view: true, add: true } } })) === "viewer");
  P.setRoleOverrides({ ems: { sections: { ems: { delete: true } } }, manager: { sections: { ems: { view: true, delete: true } } } });
  t("العرض-فقط لا يقبل كتابة حتى بالقالب المعدّل", P.roleSections("manager").ems.delete === false);
  t("دور غير قابل للتعديل يُتجاهل", !P.hasRoleOverride("ems"));
  P.setRoleOverrides({});
  t("استرجاع الافتراضي", P.countGranted(P.roleSections("viewer")) === before && !P.hasRoleOverride("viewer"));
  // قواعد تعطيل الحساب
  t("قواعد: isDisabled معرّفة", /function isDisabled\(\)/.test(rules));
  t("قواعد: canWrite يمنع المعطّل", /function canWrite[\s\S]{0,120}isMember\(\)/.test(rules) && /function isMember[\s\S]{0,160}!isDisabled\(\)/.test(rules));
  t("قواعد: hasPerm يمنع المعطّل", /function hasPerm[\s\S]{0,120}!isDisabled\(\)/.test(rules));
  t("قواعد: المدير غير مشمول بالتعطيل", /function isDisabled\(\)[\s\S]{0,120}!isOwner\(\)/.test(rules));
  t("قواعد: المدير العام isOwner منفصل", /function isOwner\(\)/.test(rules) && /function isAdmin\(\)[\s\S]{0,60}isOwner\(\) \|\| isDelegate\(\)/.test(rules));
  t("قواعد: المدير المساعد يعتمد fullAdmin وغير معطّل", /function isDelegate\(\)[\s\S]{0,260}fullAdmin[\s\S]{0,120}disabled/.test(rules));
  const pm = rules.slice(rules.indexOf("match /permissions/{userId}"), rules.indexOf("match /settings/{documentId}"));
  t("قواعد permissions: المساعد لا يكتب حساب المدير العام (إنشاء/تعديل/حذف)", /allow create:[\s\S]*isOwnerEmail\(request\.resource/.test(pm) && /allow update:[\s\S]*isOwnerEmail\(resource\.data/.test(pm) && /allow delete:[\s\S]*isOwnerEmail\(resource\.data/.test(pm));
  t("قواعد permissions: لا write مفتوح للمساعد", !/allow write: if isAdmin\(\)/.test(pm));
  console.log("منطق واجهة الصلاحيات: ", ok, "نجح،", bad, "فشل"); if (bad) process.exit(1);
})();
