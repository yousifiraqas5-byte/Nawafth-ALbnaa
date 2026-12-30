// رقم الإصدار وتاريخ آخر تحديث — يُحدَّث تلقائياً بالأمر: node tools/bump-version.js
window.APP_VERSION = {
  version: "1.1.254",
  date: "2026-12-30",
  time: "12:30"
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
// عند الفتح والرجوع إليه (وكل 5 دقائق) نقارن بالإصدار المنشور ويتحدث وحده لكل المستخدمين.
// إذا المستخدم يكتب أو فاتح نافذة أو لمس الشاشة قبل لحظات: يظهر شريط التحديث، ويتحدث وحده أول ما يصير آمن.
(function () {
  if (typeof fetch !== "function" || !/^https?:$/.test(location.protocol)) return;
  var last = 0;
  // رابط جديد حتى لا يرجع المتصفح الصفحة المخزونة
  // الاستضافة تسمح للمتصفح يحتفظ بالملفات 10 دقائق: نجيب رقم الإصدار والتنسيقات من جديد أولاً، والسكربتات تتبع رقم الإصدار.
  var going = false;
  function reload() {
    if (going) return; going = true;
    var go = function () { location.replace(location.pathname + "?v=" + Date.now()); };
    var files = ["app-version.js"].concat([].map.call(document.querySelectorAll('link[rel="stylesheet"]'), function (l) { return l.href; }).filter(function (h) { return h.indexOf(location.origin) === 0; }));
    // السكربتات الثابتة بالصفحة (مثل activity-log.js) رابطها بلا رقم الإصدار الحالي، فتبقى مخزونة إن لم نجلبها هنا
    [].forEach.call(document.querySelectorAll("script[src]"), function (x) {
      if (x.src.indexOf(location.origin) === 0 && x.src.indexOf("?v=" + window.APP_VERSION.version) === -1 && files.indexOf(x.src) === -1) files.push(x.src);
    });
    setTimeout(go, 8000);   // نت ضعيف: لا ينتظر أكثر
    Promise.all(files.map(function (f) { return fetch(f, { cache: "reload" }).then(function (r) { return r.arrayBuffer(); }).catch(function () {}); })).then(go);
  }
  // زر «تحديث» تحت جرس الإشعارات: لكل المستخدمين
  function button() {
    var host = document.querySelector(".header-notifications"), b = document.getElementById("appReloadBtn");
    if (!host || b) return;
    b = document.createElement("div");
    b.id = "appReloadBtn"; b.style.cssText = "position:absolute;top:100%;left:0;width:44px;margin-top:16px;display:flex;justify-content:center";
    b.innerHTML = '<a role="button" tabindex="0" aria-label="تحديث الموقع" style="display:flex;flex-direction:column;align-items:center;gap:4px;color:#fff;font-size:11px;font-weight:800;line-height:1.2;white-space:nowrap;cursor:pointer"><i style="display:flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:50%;background:rgba(255,255,255,.16)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6"/></svg></i><span>تحديث</span></a>';
    var a = b.firstChild, go = function () { a.lastChild.textContent = "لحظة…"; reload(); };
    a.onclick = go; a.onkeydown = function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } };
    host.appendChild(b);
  }
  setInterval(button, 1500);
  function num(v) { return Number(String(v).split(".").pop()) || 0; }
  function show(v) {
    if (document.getElementById("appUpdateBar")) return;
    var b = document.createElement("button");
    b.id = "appUpdateBar"; b.type = "button";
    b.textContent = "نزل إصدار جديد (" + num(v) + ") — اضغط هنا للتحديث";
    b.style.cssText = "position:fixed;inset-inline:12px;bottom:calc(14px + env(safe-area-inset-bottom));z-index:99999;min-height:50px;padding:10px 16px;border:0;border-radius:14px;background:#14724e;color:#fff;font:inherit;font-size:15px;font-weight:800;box-shadow:0 8px 24px rgba(0,0,0,.3);cursor:pointer;direction:rtl";
    b.onclick = reload;
    document.body.appendChild(b);
  }
  // ---------- هل التحديث الآن آمن؟ ----------
  var edited = [], lastTouch = 0, pickAt = 0, waiting = "";
  var FIELD = "input,textarea,select,[contenteditable='true']";
  function shown(el) { return !!(el && el.isConnected && el.getClientRects().length && getComputedStyle(el).visibility !== "hidden"); }
  function onEdit(e) { var t = e.target; if (t && t.matches && t.matches(FIELD) && t.type !== "search" && edited.indexOf(t) === -1) edited.push(t); }
  function onTouch(e) {
    lastTouch = Date.now();
    var t = e.target, l = t && t.closest && t.closest("label"), f = l && l.control ? l.control : t;
    if (f && f.type === "file") pickAt = Date.now();   // اختيار صورة/ملف يخفي الصفحة ثم يرجعها
  }
  document.addEventListener("input", onEdit, true);
  document.addEventListener("change", onEdit, true);
  ["pointerdown", "keydown", "click"].forEach(function (n) { document.addEventListener(n, onTouch, true); });
  function busy() {
    if (Date.now() - lastTouch < 20000) return true;      // حفظ جارٍ أو تصفّح
    if (Date.now() - pickAt < 300000) return true;
    var a = document.activeElement;
    if (a && a.matches && a.matches(FIELD) && shown(a)) return true;
    if ([].some.call(document.querySelectorAll('[aria-modal="true"],[role="dialog"],dialog[open],[class*="overlay"],[class*="-modal"]'), function (m) {
      return shown(m) && (m.getAttribute("aria-modal") === "true" || m.tagName === "DIALOG" || getComputedStyle(m).position === "fixed");
    })) return true;
    edited = edited.filter(shown);
    return edited.some(function (f) { return f.type === "checkbox" || f.type === "radio" ? f.checked !== f.defaultChecked : !!(f.value || f.textContent || "").trim(); });
  }
  // مرة واحدة فقط لكل إصدار، حتى لا يدور بالتحديث إذا الاستضافة بعدها ترجع القديم
  function autoReload(v) {
    try {
      if (sessionStorage.getItem("autoUpdatedTo") === v) return false;
      sessionStorage.setItem("autoUpdatedTo", v);
      if (sessionStorage.getItem("autoUpdatedTo") !== v) return false;
    } catch (e) { return false; }
    reload();
    return true;
  }
  function apply() {
    if (!waiting || going || document.visibilityState !== "visible") return;
    if (!busy() && autoReload(waiting)) return;
    show(waiting);
  }
  function check() {
    if (document.visibilityState !== "visible" || Date.now() - last < 30000) return;
    last = Date.now();
    fetch("app-version.js?t=" + last, { cache: "no-store" }).then(function (r) { return r.ok ? r.text() : ""; }).then(function (t) {
      var m = /version:\s*"([\d.]+)"/.exec(t);
      if (m && num(m[1]) > num(window.APP_VERSION.version)) { waiting = m[1]; apply(); }
    }).catch(function () {});
  }
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pageshow", check);
  setInterval(check, 300000);
  setInterval(apply, 10000);
})();
