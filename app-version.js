// رقم الإصدار وتاريخ آخر تحديث — يُحدَّث تلقائياً بالأمر: node tools/bump-version.js
window.APP_VERSION = {
  version: "1.1.173",
  date: "2026-12-27",
  time: "02:33"
};

(function () {
  function render() {
    var v = window.APP_VERSION;
    if (!v) return;
    var host = document.getElementById("viewSwitch") || document.querySelector(".app-footer");
    if (!host) return;
    var p = v.date.split("-");
    var el = document.getElementById("appVersionLine");
    if (!el) { el = document.createElement("small"); el.id = "appVersionLine"; host.appendChild(el); }
    el.style.cssText = "display:block;flex-basis:100%;text-align:center;margin-top:2px;color:#cfe8dc;font-size:11px;direction:rtl;";
    el.textContent = "الإصدار " + String(v.version).split(".").pop() + " · آخر تحديث " + p[2] + "-" + p[1] + "-" + p[0] + " " + v.time;
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", render); else render();
})();

// تنبيه الإصدار الجديد: الموقع المضاف لشاشة الآيفون يبقى مفتوحاً بالخلفية على نسخته القديمة.
// عند الرجوع إليه (وكل 10 دقائق) نقارن بالإصدار المنشور ونعرض زر تحديث، بلا تحديث تلقائي حتى لا يضيع نموذج مفتوح.
(function () {
  if (typeof fetch !== "function" || !/^https?:$/.test(location.protocol)) return;
  var last = 0;
  function num(v) { return Number(String(v).split(".").pop()) || 0; }
  function show(v) {
    if (document.getElementById("appUpdateBar")) return;
    var b = document.createElement("button");
    b.id = "appUpdateBar"; b.type = "button";
    b.textContent = "نزل إصدار جديد (" + num(v) + ") — اضغط هنا للتحديث";
    b.style.cssText = "position:fixed;inset-inline:12px;bottom:calc(14px + env(safe-area-inset-bottom));z-index:99999;min-height:50px;padding:10px 16px;border:0;border-radius:14px;background:#14724e;color:#fff;font:inherit;font-size:15px;font-weight:800;box-shadow:0 8px 24px rgba(0,0,0,.3);cursor:pointer;direction:rtl";
    // رابط جديد حتى لا يرجع المتصفح الصفحة المخزونة
    b.onclick = function () { location.replace(location.pathname + "?v=" + num(v)); };
    document.body.appendChild(b);
  }
  function check() {
    if (typeof window.permIsAdmin !== "function" || !window.permIsAdmin()) return;   // التنبيه للمدير فقط
    if (document.visibilityState !== "visible" || Date.now() - last < 30000) return;
    last = Date.now();
    fetch("app-version.js?t=" + last, { cache: "no-store" }).then(function (r) { return r.ok ? r.text() : ""; }).then(function (t) {
      var m = /version:\s*"([\d.]+)"/.exec(t);
      if (m && num(m[1]) > num(window.APP_VERSION.version)) show(m[1]);
    }).catch(function () {});
  }
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pageshow", check);
  document.addEventListener("lazy-ready", function () { setTimeout(check, 4000); });   // بعد وصول الصلاحيات
  setInterval(check, 600000);
})();
