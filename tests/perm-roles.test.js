// ---- الأدوار الجاهزة ----
(function () {
  const P = require("../perm-calc.js");
  let ok = 0, bad = 0; const t = (n, c) => { if (c) ok++; else { bad++; console.log("✗", n); } };
  const v = P.roleSections("viewer"), e = P.roleSections("engineer"), m = P.roleSections("manager");
  t("viewer: عرض فقط", P.sectionKeys().every(k => v[k].view && !v[k].add && !v[k].edit && !v[k].delete));
  t("engineer: يضيف ويعدّل بالمياه ولا يحذف", e.water.add && e.water.edit && !e.water.delete);
  t("engineer: المشتريات عرض فقط", e.purchases.view && !e.purchases.add);
  t("manager: يحذف بالمياه", m.water.delete && m.tasks.delete);
  t("الأقسام العرض-فقط لا تُكتب لأي دور", ["viewer", "engineer", "manager"].every(r => !P.roleSections(r).ems.add && !P.roleSections(r).medwaste.edit));
  t("detectRole يتعرّف على كل دور", ["viewer", "engineer", "manager"].every(r => P.detectRole(P.normalize({ sections: P.roleSections(r) })) === r));
  t("detectRole مخصّص = null", P.detectRole(P.normalize({ sections: { water: { view: true, add: true } } })) === null);
  t("can: مهندس مع الفرض يكتب بالمياه فقط", P.can({ signedIn: true, enforce: true, perms: { sections: P.roleSections("engineer") } }, "water", "add") === true &&
    P.can({ signedIn: true, enforce: true, perms: { sections: P.roleSections("engineer") } }, "purchases", "add") === false);
  console.log("الأدوار: ", ok, "نجح،", bad, "فشل"); if (bad) process.exit(1);
})();
