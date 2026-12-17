/* viewmode.js — خيار العرض أعلى الموقع: «حاسبة» أو «موبايل» (يختاره المستخدم ويُحفظ على جهازه) */
(function () {
    "use strict";
    var KEY = "nawafth_view_mode";

    function saved() {
        try { var v = localStorage.getItem(KEY); return v === "desktop" || v === "mobile" ? v : "mobile"; } catch (e) { return "mobile"; }
    }
    function apply(mode) {
        var root = document.documentElement;
        root.classList.remove("view-desktop", "view-mobile");
        root.classList.add("view-" + mode);
        // على الموبايل الحقيقي: «حاسبة» تعرض الصفحة بعرض كامل (قابلة للتكبير)، و«موبايل» بعرض الجهاز
        var meta = document.querySelector('meta[name="viewport"]');
        if (meta) {
            meta.setAttribute("content", mode === "desktop"
                ? "width=1100, initial-scale=1.0"
                : "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no");
        }
        var b = document.querySelectorAll("#viewSwitch button");
        for (var i = 0; i < b.length; i++) b[i].classList.toggle("is-active", b[i].getAttribute("data-mode") === mode);
    }

    window.setViewMode = function (mode) {
        try { localStorage.setItem(KEY, mode); } catch (e) {}
        apply(mode);
    };

    apply(saved());
    document.addEventListener("DOMContentLoaded", function () { apply(saved()); });
})();
