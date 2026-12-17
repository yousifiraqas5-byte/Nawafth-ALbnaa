/* polish.js — تحسينات صغيرة للواجهة: إظهار/إخفاء كلمة المرور */
(function () {
    "use strict";
    window.toggleAuthPass = function (btn) {
        var box = btn && btn.parentNode, input = box && box.querySelector("input");
        if (!input) return;
        var show = input.type === "password";
        input.type = show ? "text" : "password";
        btn.textContent = show ? "🙈" : "👁";
        btn.setAttribute("aria-label", show ? "إخفاء كلمة المرور" : "إظهار كلمة المرور");
    };
})();
