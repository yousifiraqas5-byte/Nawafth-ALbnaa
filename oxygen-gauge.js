/* oxygen-gauge.js — كيج مستوى خزان الأوكسجين: وجه العداد من صورته الحقيقية والعقرب يتحرك حسب آخر قراءة.
 * زوايا التدريج الأوسط (O2) مقاسة من الصورة نفسها حول محور العقرب، لأن التدريج غير متساوٍ.
 * تحقق: عقرب صورتي 26/5/2026 يقرأ 8420 و3655، والمسجل بالسجل 8400 و3650. */
(function (root) {
    "use strict";
    var L = [0, 500, 1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000, 5500, 6000, 6500, 7000, 7500, 8000, 8500, 9000, 9500, 9849];
    var A = [-134.79, -120.48, -106.21, -91.97, -77.66, -66.67, -55.71, -44.72, -33.71, -22.99, -12.28, -1.55, 9.14, 19.06, 28.98, 38.93, 48.87, 60.09, 70.96, 82.07, 91.47];
    // لتر ← زاوية العقرب بالدرجات من الأعلى (خارج التدريج يقف على حده)
    function angle(liters) {
        var v = Math.min(L[L.length - 1], Math.max(0, Number(liters) || 0)), i = 1;
        while (v > L[i]) i++;
        return A[i - 1] + (A[i] - A[i - 1]) * (v - L[i - 1]) / (L[i] - L[i - 1]);
    }
    // كيج الضغط 0–25 بار: زوايا الأرقام الكبيرة مقاسة من صورته، وبينها التدريج متساوٍ
    var P = [-133.8, -77.08, -23.61, 29.05, 81.75, 134.4];
    function barAngle(bar) {
        var v = Math.min(25, Math.max(0, Number(bar) || 0)) / 5, i = Math.min(4, Math.floor(v));
        return P[i] + (P[i + 1] - P[i]) * (v - i);
    }
    // خطوة السهم: أقرب مضاعف لـ50 باتجاه السهم، ضمن حدود الكيج
    function step(liters, dir) {
        var v = Number(liters) || 0, max = L[L.length - 1];
        v = dir > 0 ? (Math.floor(v / 50) + 1) * 50 : (Math.ceil(v / 50) - 1) * 50;
        return Math.min(max, Math.max(0, v));
    }
    var api = { angle: angle, barAngle: barAngle, step: step };
    if (typeof module === "object" && module.exports) { module.exports = api; return; }
    var last = null, lastBar = null;
    // انطلاقة فتح الصفحة: العقرب من الصفر إلى القراءة. إعادة الرسم أثناءها تُكملها من نفس اللحظة (تأخير سالب) ولا تقطعها.
    var SWEEP_MS = 2400, sweepAt = 0;
    function elapsed() { var e = sweepAt ? Date.now() - sweepAt : SWEEP_MS; return e >= 0 && e < SWEEP_MS ? e : -1; }
    function sweepCss() { var e = elapsed(); return e < 0 ? "" : ";animation-duration:" + SWEEP_MS + "ms;animation-delay:-" + e + "ms"; }
    api.sweep = function () { sweepAt = Date.now(); last = null; lastBar = null; };
    // نسبة تقدم الانطلاقة 0..1 (1 = انتهت) لتحريك الرقم مع العقرب
    api.sweepProgress = function () { var e = elapsed(); return e < 0 ? 1 : 1 - Math.pow(1 - e / SWEEP_MS, 3); };
    // تحميل الصور قبل الانطلاقة حتى لا تتحرك وهي غير ظاهرة (بحد أقصى ثانيتين)
    api.preload = function () {
        var all = ["oxygen-gauge-face.webp", "oxygen-gauge-needle.webp"].map(function (u) {
            return new Promise(function (ok) { var i = new Image(); i.onload = i.onerror = ok; i.src = u; });
        });
        return Promise.race([Promise.all(all), new Promise(function (ok) { setTimeout(ok, 2000); })]);
    };
    // from: القراءة السابقة، حتى يتحرك العقرب منها إلى القراءة الجديدة
    api.html = function (liters) {
        var a = angle(liters), b = last === null || elapsed() >= 0 ? angle(0) : last; last = a;
        return '<div class="oxg" role="img" aria-label="عداد مستوى الأوكسجين: ' + Math.round(liters) + ' لتر"><img class="oxg-face" src="oxygen-gauge-face.webp" alt="" width="1176" height="1176"><img class="oxg-needle" src="oxygen-gauge-needle.webp" alt="" style="--from:' + b.toFixed(2) + "deg;--to:" + a.toFixed(2) + "deg" + sweepCss() + '"></div>';
    };
    // تحريك عقرب معروض بلا إعادة رسم الصفحة
    api.move = function (box, liters) {
        var n = box && box.querySelector(".oxg-needle"); if (!n) return;
        last = angle(liters); sweepAt = 0; n.classList.add("is-live"); n.style.setProperty("--to", last.toFixed(2) + "deg");
    };
    // bar غير مسجل: الوجه وحده بلا عقرب، حتى لا يظهر ضغط غير حقيقي
    api.barHtml = function (bar) {
        var has = typeof bar === "number" && isFinite(bar), h = '<div class="oxg is-bar" role="img" aria-label="' + (has ? "عداد الضغط: " + bar + " بار" : "عداد الضغط: غير مسجل") + '"><img class="oxg-face" src="oxygen-pressure-face.webp" alt="" width="856" height="856">';
        if (has) { var a = barAngle(bar), b = lastBar === null || elapsed() >= 0 ? barAngle(0) : lastBar; lastBar = a; h += '<img class="oxg-needle" src="oxygen-pressure-needle.webp" alt="" style="--from:' + b.toFixed(2) + "deg;--to:" + a.toFixed(2) + "deg" + sweepCss() + '">'; }
        return h + "</div>";
    };
    root.OxygenGauge = api;
})(typeof window !== "undefined" ? window : this);
