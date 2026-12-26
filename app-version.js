// رقم الإصدار وتاريخ آخر تحديث — يُحدَّث تلقائياً بالأمر: node tools/bump-version.js
window.APP_VERSION = {
  version: "1.1.134",
  date: "2026-12-26",
  time: "13:20"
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
