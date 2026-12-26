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
    var api = { angle: angle };
    if (typeof module === "object" && module.exports) { module.exports = api; return; }
    var last = null;
    // from: القراءة السابقة، حتى يتحرك العقرب منها إلى القراءة الجديدة
    api.html = function (liters) {
        var a = angle(liters), b = last === null ? angle(0) : last; last = a;
        return '<div class="oxg" role="img" aria-label="عداد مستوى الأوكسجين: ' + Math.round(liters) + ' لتر"><img class="oxg-face" src="oxygen-gauge-face.webp" alt="" width="1176" height="1176"><img class="oxg-needle" src="oxygen-gauge-needle.webp" alt="" style="--from:' + b.toFixed(2) + "deg;--to:" + a.toFixed(2) + 'deg"></div>';
    };
    root.OxygenGauge = api;
})(typeof window !== "undefined" ? window : this);
