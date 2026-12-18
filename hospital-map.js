// خريطة المستشفى التفاعلية داخل «ابنية المستشفى»: صورة المخطط لكل طابق + مناطق البنايات قابلة للضغط.
// البيانات: hospital-map-data.js (window.HOSPITAL_MAP). تُستدعى من renderHospitalBuildings في script.js.
(function () {
    "use strict";
    var zoom = 1;
    var shown = false;   // الخريطة مخفية افتراضياً وتظهر بزر «إظهار الخريطة»
    var ZOOMS = [1, 1.6, 2.4, 3.4];

    function esc(t) {
        return String(t === null || t === undefined ? "" : t).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }
    function pts(poly) { return poly.map(function (p) { return p[0] + "," + p[1]; }).join(" "); }

    // opts: { floorKey, items:[{kind,num,name}], active:{kind,num}|null, statusOf(item)->"ok|maint|issue|", onPick(kind,num) }
    function render(opts) {
        var host = document.getElementById("hbMap");
        var D = window.HOSPITAL_MAP;
        if (!host || !D) return;
        var floorKey = opts.floorKey;
        var img = D.images[floorKey];
        if (!img) { host.hidden = true; host.innerHTML = ""; return; } // السطح: لا توجد خريطة
        host.hidden = false;
        if (!shown) {
            host.innerHTML = '<div class="hm-bar"><span class="hm-hint">خريطة المستشفى والمخططات التفصيلية</span>' +
                '<button type="button" class="hm-toggle" id="hmToggle">🗺️ إظهار الخريطة</button></div>';
            host.querySelector("#hmToggle").addEventListener("click", function () { shown = true; render(opts); });
            return;
        }
        var set = floorKey === "ground" ? "ground" : "upper";
        var byNum = {};
        (opts.items || []).forEach(function (it) { byNum[String(it.num).toUpperCase()] = it; });
        var activeNum = opts.active ? String(opts.active.num).toUpperCase() : "";
        var prevScroll = host.querySelector(".hm-scroll");
        var sl = prevScroll ? prevScroll.scrollLeft : 0, st = prevScroll ? prevScroll.scrollTop : 0;

        var zones = Object.keys(D.zones).map(function (k) {
            var it = byNum[k] || { kind: "b", num: k, name: "" };
            var stt = opts.statusOf ? opts.statusOf(it) : "";
            var label = (it.kind === "r" ? "سطح " : "بناية ") + it.num + (it.name ? " — " + it.name : "");
            var cls = "hm-z" + (stt ? " st-" + stt : "") + (k === activeNum ? " is-active" : "") + (it.kind === "r" ? " is-roof" : "");
            return '<polygon class="' + cls + '" data-kind="' + esc(it.kind) + '" data-num="' + esc(it.num) + '" points="' + pts(D.zones[k][set]) +
                '" tabindex="0" role="button" aria-label="' + esc(label) + '"><title>' + esc(label) + "</title></polygon>";
        }).join("");

        var P = D.plans || null;
        var rel = (P && activeNum && P.byBuilding[activeNum]) || [];
        var chips = P ? '<div class="hm-plans"><span class="hm-plans-t">المخططات التفصيلية' + (rel.length ? " — المناسبة لهذه البناية بالأزرق" : "") + ':</span>' +
            P.parts.map(function (p) {
                return '<button type="button" class="hm-part' + (rel.indexOf(p) >= 0 ? " is-rel" : "") + '" data-part="' + p + '" title="' + esc(P.labels[p] || p) + '">' + p + "</button>";
            }).join("") + "</div>" : "";
        host.innerHTML =
            '<div class="hm-bar"><span class="hm-hint">اضغط على أي بناية في الخريطة لعرض تفاصيلها</span>' +
            '<button type="button" class="hm-toggle" id="hmToggle">إخفاء الخريطة</button>' +
            '<span class="hm-zoom"><button type="button" data-z="-1" aria-label="تصغير">−</button><b>' + Math.round(zoom * 100) + '%</b>' +
            '<button type="button" data-z="1" aria-label="تكبير">+</button></span></div>' +
            '<div class="hm-scroll"><svg class="hm-svg" viewBox="0 0 ' + D.size[0] + " " + D.size[1] + '" style="width:' + (zoom * 100) + '%" xmlns="http://www.w3.org/2000/svg">' +
            '<image href="' + esc(img) + '" x="0" y="0" width="' + D.size[0] + '" height="' + D.size[1] + '"/>' + zones + "</svg></div>" + chips;

        host.querySelector("#hmToggle").addEventListener("click", function () { shown = false; render(opts); });
        var sc = host.querySelector(".hm-scroll");
        sc.scrollLeft = sl; sc.scrollTop = st;
        function pick(el) {
            if (el && el.getAttribute && el.getAttribute("data-num") && typeof opts.onPick === "function") {
                opts.onPick(el.getAttribute("data-kind"), el.getAttribute("data-num"));
            }
        }
        host.querySelector(".hm-svg").addEventListener("click", function (e) { pick(e.target.closest ? e.target.closest("polygon") : e.target); });
        host.querySelector(".hm-svg").addEventListener("keydown", function (e) {
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(e.target); }
        });
        Array.prototype.forEach.call(host.querySelectorAll(".hm-part"), function (b) {
            b.addEventListener("click", function () { openPlan(floorKey, b.getAttribute("data-part")); });
        });
        Array.prototype.forEach.call(host.querySelectorAll(".hm-zoom button"), function (b) {
            b.addEventListener("click", function () {
                var i = ZOOMS.indexOf(zoom); if (i < 0) i = 0;
                i = Math.max(0, Math.min(ZOOMS.length - 1, i + Number(b.getAttribute("data-z"))));
                zoom = ZOOMS[i];
                render(opts);
            });
        });
    }


    // ---------- عارض المخطط التفصيلي (ملء الشاشة) ----------
    var FLOOR_NAMES = { ground: "الطابق الأرضي", first: "الطابق الأول", second: "الطابق الثاني" };
    var pv = { floor: "", part: "", z: 1 };
    var PZ = [1, 1.6, 2.4, 3.4, 4.8];
    function closePlan() {
        var o = document.getElementById("hmPlanView"); if (o) o.remove();
        document.removeEventListener("keydown", onKey);
    }
    function onKey(e) { if (e.key === "Escape") closePlan(); }
    function drawPlan() {
        var D = window.HOSPITAL_MAP, P = D.plans;
        var o = document.getElementById("hmPlanView");
        if (!o) {
            o = document.createElement("div"); o.id = "hmPlanView"; o.className = "hm-pv"; document.body.appendChild(o);
            document.addEventListener("keydown", onKey);
        }
        var sc = o.querySelector(".hm-pv-scroll"), sl = sc ? sc.scrollLeft : 0, st = sc ? sc.scrollTop : 0;
        var title = (FLOOR_NAMES[pv.floor] || "") + " — Part " + pv.part + " — " + (P.labels[pv.part] || "");
        o.innerHTML = '<div class="hm-pv-bar"><b>' + esc(title) + '</b><span class="hm-pv-ctl">' +
            '<button type="button" data-z="-1" aria-label="تصغير">−</button><i>' + Math.round(pv.z * 100) + '%</i>' +
            '<button type="button" data-z="1" aria-label="تكبير">+</button>' +
            '<button type="button" class="hm-pv-x" aria-label="إغلاق">✕</button></span></div>' +
            '<div class="hm-pv-scroll"><img alt="" draggable="false" src="' + esc(P.dir + pv.floor + "-" + pv.part + ".webp") + '" style="width:' + (pv.z * 100) + '%"></div>';
        sc = o.querySelector(".hm-pv-scroll"); sc.scrollLeft = sl; sc.scrollTop = st;
        o.querySelector(".hm-pv-x").addEventListener("click", closePlan);
        Array.prototype.forEach.call(o.querySelectorAll("[data-z]"), function (b) {
            b.addEventListener("click", function () {
                var i = PZ.indexOf(pv.z); if (i < 0) i = 0;
                pv.z = PZ[Math.max(0, Math.min(PZ.length - 1, i + Number(b.getAttribute("data-z"))))];
                drawPlan();
            });
        });
        // سحب بالماوس/الإصبع للتنقل داخل المخطط
        var drag = null;
        sc.addEventListener("pointerdown", function (e) { drag = { x: e.clientX, y: e.clientY, l: sc.scrollLeft, t: sc.scrollTop }; sc.setPointerCapture && sc.setPointerCapture(e.pointerId); sc.classList.add("is-drag"); });
        sc.addEventListener("pointermove", function (e) { if (!drag) return; sc.scrollLeft = drag.l - (e.clientX - drag.x); sc.scrollTop = drag.t - (e.clientY - drag.y); });
        function end() { drag = null; sc.classList.remove("is-drag"); }
        sc.addEventListener("pointerup", end); sc.addEventListener("pointercancel", end);
    }
    function openPlan(floor, part) {
        if (!window.HOSPITAL_MAP || !window.HOSPITAL_MAP.plans) return;
        pv.floor = floor; pv.part = part; pv.z = 1;
        drawPlan();
    }

    window.HospitalMap = { render: render, openPlan: openPlan, reset: function () { shown = false; } };
})();
