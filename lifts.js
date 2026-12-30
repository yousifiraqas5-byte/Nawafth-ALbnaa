/* lifts.js — المصاعد: قائمة المصاعد وحالتها، الأعطال، والإحصائيات. الصيانة تتسجل كعطل.
 * التخزين:
 *   elevators/list      { m: { h1: { p: المكان h|g, n: الاسم, kg: الحمولة, fl: عدد الطوابق (0 = غير معروف), s: ""|ok|stop|rep, v: الصيانة كل كم شهر, b: رمز البناية مثل B.14, note, off: { d, t: السبب, by } إذا خارج الخدمة أو ""، x: 1 إذا انحذف } } }
 *   elevator_log/{id}   عطل:   { k: "f", e: المصعد, d: التاريخ, s: stop|rep|run, f: رقم الطابق (0 الأرضي) أو "", t: الوصف, by, at, c: رمز الخطأ, done: تاريخ التصليح, fix: شنو انعمل, fixBy: الفني, all: 1 إذا انفحصت جميع المصاعد }
 *                       صيانة: { k: "m", e, d, t: شنو انعمل, w: منو سواها, by, at }
 *                       حركة:  { k: "s", e, d, a: الحالة قبل, b: الحالة بعد (off|ok|rep|stop|""), t: السبب, od: تاريخ التوقيف عند الإرجاع, by, at }
 * القائمة الأساسية DEF ثابتة هنا وما ينحفظ بالقاعدة إلا المصعد اللي يتعدل. */
(function (root) {
    "use strict";
    var PLACES = [["h", "المستشفى"], ["g", "المجمع السكني"]], PN = { h: "المستشفى", g: "المجمع السكني" };
    var STATES = { ok: "شغال", run: "شغال بعطل", rep: "بصيانة", stop: "واقف", off: "خارج الخدمة", "": "غير محدد" };
    var FLOORS = ["الأرضي", "الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع", "العاشر"];
    var BLD = { 1: "B.2", 2: "B.2", 3: "B.2", 4: "B.2", 7: "B.1C", 8: "B.1B", 9: "B.14", 10: "B.14", 11: "B.14", 12: "B.14" }, DEF = {};
    (function () {
        for (var i = 1; i <= 12; i++) DEF["h" + i] = { p: "h", n: "مصعد " + i, kg: i === 5 || i === 6 ? 1600 : 1275, fl: 3, s: "", v: 1, b: BLD[i] || "" };
        for (i = 1; i <= 4; i++) DEF["g" + i] = { p: "g", n: "مصعد " + i, kg: 630, fl: 3, s: "", v: 1, b: "" };
    })();

    // مواصفات الشركة من عروض MoviLift بلا أسعار حسب المكان والحمولة. عرض 1275 لمصعد L1B، والإدارة أكدت إن كل مصاعد 1275 بنفس المواصفات
    var SPECS = {
        h1275: { src: "عرض شركة MoviLift لمصعد L1B بتاريخ 11/01/2023، ومعتمد لكل مصاعد 1275 كغم", rows: [["الشركة", "MoviLift، إيطاليا"], ["النوع", "مصعد أسرّة مرضى، بدون غرفة ماكينة"], ["الحمولة", "1,275 كغم، 17 شخص"], ["الوقفات", "3 (G، 1، 2)"], ["مسافة الصعود", "9.2 متر"], ["السرعة", "1 متر بالثانية"], ["الكابينة", "125 × 225 سم، ارتفاع 215 سم"], ["الباب", "110 × 210 سم، جانبي درفتين"], ["بئر المصعد", "210 × 360 سم"], ["الحفرة السفلية", "150 سم"], ["الارتفاع العلوي", "430 سم"], ["الماطور", "Alberto Sassi G400T1، 10 كيلوواط"], ["الإنفرتر", "Gefran ADL300"], ["لوحة التحكم", "MoviLift BR400"], ["الحبال", "Metal Press، 7 حبال 8 ملم"], ["مشغل الباب", "Fermator PM VF5+"], ["منظم السرعة", "SLC 2500HS"], ["السكك", "MARAZZI T90 + T50"], ["جهاز الإنقاذ", "ARD، MoviLift Nups"], ["الكهرباء", "400 فولت، 3 فيز"]] },
        h1600: { src: "عرض شركة MoviLift رقم 2022/005 لمصعدين 1600 كغم بتاريخ 18/01/2022", rows: [["الشركة", "MoviLift، إيطاليا"], ["النوع", "مصعد أسرّة مرضى، بدون غرفة ماكينة"], ["الحمولة", "1,600 كغم، 21 شخص"], ["الوقفات", "3 (G، 1، 2)"], ["مسافة الصعود", "9.4 متر"], ["السرعة", "1 متر بالثانية"], ["المداخل", "بابين متقابلين (180 درجة)"], ["الكابينة", "140 × 240 سم، ارتفاع 225 سم"], ["الباب", "110 × 210 سم، جانبي درفتين"], ["بئر المصعد", "240 × 300 سم"], ["الحفرة السفلية", "150 سم"], ["الارتفاع العلوي", "430 سم"], ["الماطور", "Alberto Sassi أو Montanari (العرض يذكر الاثنين)"], ["الإنفرتر", "Gefran"], ["لوحة التحكم", "MoviLift"], ["الحبال", "Drako"], ["مشغل الباب", "Fermator"], ["منظم السرعة", "SLC"], ["السكك", "MARAZZI"], ["جهاز الإنقاذ", "ARD، MoviLift"], ["الكهرباء", "400 فولت، 3 فيز"]] },
        g630: { src: "عرض شركة MoviLift رقم 2022/006rev1 لأربعة مصاعد 630 كغم بتاريخ 23/01/2023", rows: [["الشركة", "MoviLift، إيطاليا"], ["النوع", "مصعد أشخاص، بدون غرفة ماكينة"], ["الحمولة", "630 كغم، 8 أشخاص"], ["الوقفات", "3 (G، 1، 2)"], ["مسافة الصعود", "7 متر"], ["السرعة", "1 متر بالثانية"], ["الكابينة", "110 × 140 سم، ارتفاع 215 سم"], ["الباب", "90 × 200 سم، جانبي درفتين"], ["بئر المصعد", "180 × 180 سم"], ["الحفرة السفلية", "150 سم"], ["الارتفاع العلوي", "400 سم"], ["الماطور", "Alberto Sassi G200TS، 4.4 كيلوواط"], ["الإنفرتر", "Gefran ADL300"], ["لوحة التحكم", "MoviLift BR100 (حسب العرض، تحتاج تأكيد)"], ["الحبال", "Drako، 5 حبال 6.5 ملم"], ["مشغل الباب", "SELCOM Hydra Plus"], ["منظم السرعة", "SLC 2500HS"], ["السكك", "MARAZZI T82 + T50"], ["جهاز الإنقاذ", "ARD، MoviLift Nups"], ["الكهرباء", "400 فولت، 3 فيز"]] }
    };
    function spec(x) {
        if (!x) return null;
        return SPECS[x.p + (+x.kg || 0)] || null;
    }

    // رموز كنترول MoviLift (BR): [من، إلى، النوع e يرجع وحده | f يحتاج ريست | l عطل قفل، المعنى، الفحص، 1 = خطر]
    // المصدر: MoviLift Controller Installation Manual V1.20 (05/03/2021)، جدول 5.3؛ ومطابق لجدول 4.1 بكتيب BR100 V1.19 (05/02/2021)
    var RS = "افحص مكان المغناطيس وشغل حساس RS", RD = "افحص مكان المغناطيس وشغل حساس RD", BR = "افحص سويچات البريك", KON = "افحص كونتاكترات الحركة", ENC = "افحص الإنكودر وكارت BR-ENC", CAN = "افحص الكارت وتوصيل كيبل CAN";
    var CODES = [
        [0, 31, "e", "قفل باب الطابق ما سد بعد 4 محاولات (رقم الرمز هو رقم الطابق)", "افحص كونتاكت القفل CS بذاك الطابق"],
        [32, 32, "e", "قفل الباب فصل والمصعد يمشي", "افحص دائرة الأمان ولد CS وباراميتر D9"],
        [33, 33, "e", "دائرة أمان الباب ترجف والمصعد يمشي", "لد CS لازم يبقى شاغل بالحركة. باراميتر D28"],
        [36, 36, "e", "ما قرا حساسات IF وICV", "افحص مكان مغناطيس الطوابق"],
        [37, 37, "e", "حساس الصعود RS بغير مكانه", "افحص مكان وشغل حساس RS"],
        [38, 38, "e", "حساس النزول RD بغير مكانه", "افحص مكان وشغل حساس RD"],
        [39, 39, "e", "حساسات IF وICV معكوسة عند الطابق", "IF لازم يكون الأعلى وICV الأسفل"],
        [40, 40, "e", "ما قرا حساس IF بالصعود", "افحص مكان وشغل حساس IF"],
        [41, 41, "e", "ما قرا حساس IF بالنزول", "افحص مكان وشغل حساس IF"],
        [42, 42, "e", "ما قرا حساس ICV بالصعود", "افحص مكان وشغل حساس ICV"],
        [43, 43, "e", "ما قرا حساس ICV بالنزول", "افحص مكان وشغل حساس ICV"],
        [44, 44, "e", "حساس الصعود RS ما اشتغل قبل الطابق الأعلى", RS + "، وعدد الوقفات بباراميتر A2"],
        [45, 45, "e", "حساس النزول RD ما اشتغل قبل الطابق الأسفل", RD + "، وعدد الوقفات بباراميتر A2"],
        [46, 46, "e", "حساس النزول RD ما اشتغل بعد الطابق الأسفل", RD],
        [47, 47, "e", "حساس الصعود RS ما اشتغل بعد الطابق الأعلى", RS],
        [48, 48, "e", "حساس النزول RD ما فصل بالمنطقة السفلى", RD],
        [49, 49, "e", "خلل بحساس الصعود RS بعد الطابق الأعلى", RS],
        [50, 50, "l", "دائرة الأمان انفتحت والمصعد يمشي", "افحص دائرة الأمان كلها ولد EXC قبل الريست", 1],
        [51, 51, "f", "تجاوز وقت الرحلة بالصعود", "افحص سرعة الكابينة ومكان المغناطيس وباراميتر D4"],
        [52, 52, "f", "تجاوز وقت الرحلة بالنزول", "افحص سرعة الكابينة ومكان المغناطيس وباراميتر D4"],
        [53, 53, "e", "السرعة البطيئة طولت بالصعود", "افحص سرعة الكابينة ومكان المغناطيس وباراميتر D2"],
        [54, 54, "e", "السرعة البطيئة طولت بالنزول", "افحص سرعة الكابينة ومكان المغناطيس وباراميتر D2"],
        [55, 55, "f", "السرعة العالية طولت بالصعود", "افحص سرعة الكابينة ومكان المغناطيس وباراميتر D3. يرجع وحده بعد دقيقتين، وإذا تكرر 3 مرات يقفل"],
        [56, 56, "f", "تجاوز الوقت بالنزول", "افحص سرعة الكابينة ومكان المغناطيس وباراميتر D3. يرجع وحده بعد دقيقتين، وإذا تكرر 3 مرات يقفل"],
        [57, 57, "e", "خلل بكونتاكتر السرعة العالية", "افحص حد فتح الباب APG وكونتاكتر الفتح وباراميتر C1 وG5"],
        [58, 58, "e", "خلل بكونتاكتر السرعة البطيئة", "افحص حد الباب CPP وكونتاكتر الفتح وباراميتر C1 وG5"],
        [59, 59, "l", "كونتاكت الباب مجسّر (يبقى موصل والباب مفتوح)", "شيل أي تجسير وافحص كونتاكتات باب الطابق والكابينة", 1],
        [60, 60, "e", "دخل ALT فاصل", "افحص دائرة الأمان ALT"], [61, 61, "e", "دخل ALT1 فاصل", "افحص دائرة الأمان ALT1"], [62, 62, "e", "دخل ALT2 فاصل", "افحص دائرة الأمان ALT2"],
        [63, 63, "e", "الفوتوسيل مفتوح دائماً عند الطابق", "افحص الفوتوسيل على CM1 وCM2"],
        [64, 64, "e", "زر فتح الباب عالق", "افحص زر PAP"],
        [65, 65, "e", "الاستواء غلط بحدود 1 سم", "عاير الإنكودر، باراميتر N11"],
        [66, 66, "e", "الكابينة عبرت مكان الوقوف", "افحص مسافة التبطيء والتحويل من السرعة العالية للبطيئة"],
        [67, 67, "e", "ما يستوي بالطابق الأسفل (6 محاولات ورا بعض)", "افحص الاستواء ومغناطيس الطابق"],
        [68, 68, "e", "ما يستوي بطابق وسطي (6 محاولات ورا بعض)", "افحص الاستواء ومغناطيس الطابق"],
        [69, 69, "e", "يعدل الاستواء وما يوصل للطابق", "افحص باراميتر D15 وموديول الأمان NC80 ومغناطيس SEM وIF وICV"],
        [70, 70, "e", "حساسات RS وRD معكوسة", "افحص مكان وشغل RS وRD"],
        [71, 71, "e", "حساسات RS وRD مفتوحة سوية", "افحص مكان وشغل RS وRD"],
        [72, 72, "l", "ما وصل منطقة الوقوف بعد 4 محاولات", "افحص الاستواء ومغناطيس الطابق الأسفل"],
        [73, 73, "l", "انفتح بئر المصعد", "تأكد ماكو أحد بالبئر قبل الريست", 1],
        [74, 74, "e", "انفتحت الحفرة السفلية", "تأكد ماكو أحد بالحفرة، وبعدها مفتاح الإنقاذ بالطابق الأسفل", 1],
        [75, 75, "e", "حرارة الزيت 60 درجة", "افحص الحساس وباراميتر F1"],
        [76, 76, "e", "حرارة الماطور", "افحص حساس حرارة الماطور وباراميتر F5"],
        [77, 77, "e", "الكابينة ما تحركت خلال دقيقة", "افحص الوزن الزايد ودائرة الأمان"],
        [78, 78, "e", "ما طلع من منطقة الوقوف بالصعود", "يلغي الطلب وينتظر طلب جديد. إذا تكرر افحص الحركة"],
        [79, 79, "e", "ما طلع من منطقة الوقوف بالنزول", "يلغي الطلب وينتظر طلب جديد. إذا تكرر افحص الحركة"],
        [80, 80, "e", "كونتاكتر السرعة العالية TS ما اشتغل بالصعود", KON], [81, 81, "e", "كونتاكتر السرعة البطيئة TD ما اشتغل بالنزول", KON], [82, 82, "e", "كونتاكترات TS وTD عالقة", KON],
        [83, 83, "e", "حد غلق باب الكابينة CPP ما يفصل", "افحص حد الغلق وكونتاكت مراقبة باب الكابينة (C12)"],
        [84, 84, "e", "حد الباب APG يبقى موصل وقت الفتح", "افحص حدود مشغل الباب ومراقبة باب الكابينة"],
        [85, 85, "e", "الباب ما كمل الغلق بالوقت", "افحص كهرباء مشغل الباب وباراميتر C3"],
        [86, 86, "e", "الباب سد بس كونتاكت CS ما وصل", "افحص كونتاكت CS بمشغل الباب"],
        [87, 87, "e", "الباب يفتح ودائرة الأمان بعدها موصلة", "افحص قفل الباب وكهرباء المشغل", 1],
        [88, 88, "e", "الباب ما كمل الفتح بالوقت", "افحص كهرباء مشغل الباب وباراميتر C2"],
        [89, 89, "e", "خطأ بحفظ الذاكرة EEPROM", "أعد الحفظ، وإذا تكرر افحص الكارت"],
        [90, 90, "e", "انقطع الاتصال بكارت CHM0", CAN + " والدب سويچ"], [91, 91, "e", "انقطع الاتصال بكارت CHM1", CAN + " والدب سويچ"], [92, 92, "e", "انقطع الاتصال بكارت CHM2", CAN + " والدب سويچ"], [93, 93, "e", "انقطع الاتصال بكارت CHM3", CAN + " والدب سويچ"],
        [94, 94, "e", "انقطع الاتصال بلوحة الكابينة COP", CAN], [95, 95, "e", "انقطع الاتصال بكارت طلبات الطوابق CHM2S", CAN],
        [96, 96, "e", "زر طلب عالق", "افحص الأزرار وتوصيلها"], [97, 97, "e", "انقطع الاتصال بجهاز nZEN", "افحص التوصيلات"], [98, 98, "e", "انقطع الاتصال بكارت الإنكودر", ENC], [99, 99, "e", "انقطع الاتصال بكارت CHM MAN", "افحص توصيله بالكارت الرئيسي"],
        [103, 103, "l", "خلل بالاستواء والباب مفتوح (AR ما اشتغل)", "افحص موديول الأمان", 1],
        [104, 104, "e", "فحص A3 ما صار خلال 24 ساعة (للهيدروليك)", "افحص كونتاكت CS"],
        [105, 105, "l", "مراقبة البريك: سويچ BR1", BR + " BR1", 1], [106, 106, "l", "مراقبة البريك: سويچ BR2", BR + " BR2", 1],
        [107, 107, "l", "مراقبة البريك: BR1 وBR2 لازم يشتغلون بالحركة", BR + " BR1 وBR2", 1],
        [108, 108, "l", "مراقبة البريك: BR1 وBR2 ما يأشرون والمصعد واقف", BR + " BR1 وBR2", 1],
        [109, 109, "l", "صمام V1 (للهيدروليك)", "افحص الصمام V1"], [110, 110, "l", "صمام V2 (للهيدروليك)", "افحص الصمام V2"],
        [111, 111, "e", "تعلم الإنكودر ما نجح", ENC + "، وأعد التعلم"], [112, 113, "e", "وصل الطابق بمسافة غير المحفوظة، وحساس ZP ناقص", ENC + " وحساس ZP"], [114, 114, "e", "السرعة عالية عند حساسات إعادة الضبط", "افحص باراميتر N17"], [115, 115, "e", "الإنكودر ما متزامن", ENC],
        [116, 116, "e", "نبضات الإنكودر ما تطابق حساس ZP", ENC], [117, 117, "e", "حساس ZP ما انقرا بمكانه", "افحص مغناطيس ZP"], [118, 118, "e", "فرق الإنكودر أكبر من المسموح", ENC + " وباراميتر N10"],
        [120, 120, "e", "الإنكودر واقف عند بداية الحركة", ENC + " وإشارة السرعة من الإنفرتر (IN0)"], [121, 122, "e", "اتجاه الإنكودر معكوس", "اعكس اتجاه الإنكودر"],
        [123, 123, "e", "الفوتوسيل انقطع 50 مرة وقت الغلق", "شوف إذا أكو شي يعيق الباب"],
        [124, 124, "l", "كونتاكت أمان باب الطابق ما يفصل والباب مفتوح", "افحص كونتاكت أمان أبواب الطوابق", 1],
        [125, 125, "e", "نبضات الإنكودر ما توصل بعد منطقة الوقوف", ENC], [126, 126, "e", "الكابينة ما تحركت (نبضات الإنكودر ناقصة)", ENC], [127, 127, "e", "حركة الكابينة غير منتظمة", ENC + " وإشارة السرعة من الإنفرتر"],
        [128, 128, "e", "انقطع الاتصال بموديول Aladin", CAN], [130, 130, "e", "الكارت الرئيسي علّق وعاد التشغيل", "إذا تكرر افحص الكارت والكهرباء"], [131, 131, "e", "لوحة الكابينة COP علّقت وعادت التشغيل", "إذا تكرر افحص الكارت والكهرباء"],
        [132, 132, "e", "بطء ببيانات CAN", "افحص مقاومة الخط 60 أوم والتأريض"],
        [133, 133, "l", "محاولة دخول طابق ممنوع", "افحص منع الدخول بباراميتر C13"],
        [134, 134, "e", "دخل AR ما اشتغل بالاستواء والباب مفتوح", "افحص موديول الأمان داخل لوحة التحكم", 1],
        [135, 135, "e", "عدد تدخلات ستارة الضوء", "افحص شغل ستارة الضوء وتأكد إنها ما ملغية"],
        [136, 136, "e", "باراميترات ما تتوافق ويا بعض", "الرمز الفرعي يبين أي باراميتر: B1 أو D3 أو G5 أو B2"],
        [137, 137, "e", "مراقبة كونتاكت باب الطابق فشلت بعد 4 محاولات", "افحص دائرة الأمان ودخل RES", 1],
        [140, 140, "e", "الكارت ما لگه المودم", "افحص المودم وتوصيله"],
        [150, 150, "e", "الكارت الرئيسي ما لگه الكارت التابع", "افحص التوصيل بين الكارتين"], [151, 151, "e", "الكارت التابع ما لگه الكارت الرئيسي", "افحص التوصيل بين الكارتين"],
        [160, 160, "e", "انقطع الاتصال بالإنفرتر (CAN Open)", "افحص كيبل CAN2 للإنفرتر، والرمز الفرعي يبين السبب"],
        [200, 231, "e", "قفل باب الطابق ما سد بأول 4 محاولات (201 يعني الطابق 1)", "افحص كونتاكتات الأمان والقفل بذاك الطابق"],
        [240, 250, "e", "خلل بموديول الأمان وقت الاستواء والباب مفتوح (حسب الطابق)", "افحص موديول الأمان ودخل AR", 1],
        [255, 255, "n", "ماكو عطل", "ما يحتاج شي"]
    ];
    var KIND = { e: "يرجع وحده", f: "يحتاج ريست", l: "عطل قفل", n: "بلا عطل" };
    // تنظيف الرمز: أرقام عربية وكلمات Error/Fault، وإرجاع معناه إذا موجود بالكتيب
    function codeNo(t) { return String(t == null ? "" : t).replace(/[٠-٩]/g, function (c) { return c.charCodeAt(0) - 0x0660; }).replace(/blocking|error|err|fault/gi, "").replace(/\s+/g, " ").trim(); }
    function code(t) { var n = codeNo(t); if (!/^\d{1,3}$/.test(n)) return null; return CODES.filter(function (c) { return +n >= c[0] && +n <= c[1]; })[0] || null; }

    // ---------- دوال نقية (تُختبر في Node) ----------
    function pad(n) { return String(n).padStart(2, "0"); }
    function clean(t) { return String(t == null ? "" : t).replace(/\s+/g, " ").trim(); }
    function days(a, b) { var f = function (d) { var p = d.split("-"); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }; return Math.round((f(b) - f(a)) / 864e5); }
    // إضافة أشهر مع تثبيت آخر الشهر: 31/01 + شهر = 28/02
    function addMonths(d, n) {
        var p = d.split("-"), m = +p[1] - 1 + n, y = +p[0] + Math.floor(m / 12); m = ((m % 12) + 12) % 12;
        return y + "-" + pad(m + 1) + "-" + pad(Math.min(+p[2], new Date(Date.UTC(y, m + 1, 0)).getUTCDate()));
    }
    function merge(stored) {
        var out = {}, all = Object.assign({}, DEF, stored || {});
        Object.keys(all).forEach(function (k) { var x = Object.assign({}, DEF[k], (stored || {})[k]); if (!x.x) out[k] = x; });
        return out;
    }
    function idNo(k) { return +k.slice(1) || 0; }
    function order(lifts) { return Object.keys(lifts).sort(function (a, b) { return a[0] === b[0] ? idNo(a) - idNo(b) : a[0] === "h" ? -1 : 1; }); }
    // الحالة من الأعطال المفتوحة أولاً (الأسوأ يغلب)، وإذا ماكو عطل فالحالة المؤشرة باليد
    function info(lifts, log, today) {
        var R = {};
        Object.keys(lifts).forEach(function (k) { R[k] = { s: lifts[k].s || "", open: [], last: "", next: "", late: 0, soon: false }; });
        log.forEach(function (x) { var r = R[x.e]; if (!r) return; if (x.k === "f") { if (!x.done) r.open.push(x); } else if (x.k === "m" && x.d > r.last) r.last = x.d; });
        Object.keys(R).forEach(function (k) {
            var r = R[k], W = { run: 1, rep: 2, stop: 3 };
            if (r.open.length) r.s = r.open.slice().sort(function (a, b) { return (W[b.s] || 0) - (W[a.s] || 0); })[0].s;
            if (lifts[k].off) r.s = "off"; // توقيف الإدارة يغلب كل الحالات لحد ما يرجع للخدمة
            if (r.last) { r.next = addMonths(r.last, lifts[k].v || 1); r.late = Math.max(0, days(r.next, today)); r.soon = !r.late && days(today, r.next) <= 7; }
        });
        return R;
    }
    function counts(R) { var c = { all: 0, ok: 0, run: 0, rep: 0, stop: 0, off: 0, "": 0, late: 0 }; Object.keys(R).forEach(function (k) { c.all++; c[R[k].s]++; if (R[k].late && R[k].s !== "off") c.late++; }); return c; }
    // إحصائيات الفترة: الأعطال المسجلة من from، ومعدل أيام التصليح، والأكثر عطلاً
    function stats(lifts, log, from) {
        var F = log.filter(function (x) { return x.k === "f" && x.d >= from && lifts[x.e]; }), M = log.filter(function (x) { return x.k === "m" && x.d >= from && lifts[x.e]; });
        var done = F.filter(function (x) { return x.done; }), by = {};
        F.forEach(function (x) { by[x.e] = (by[x.e] || 0) + 1; });
        return {
            faults: F.length, fixed: done.length, open: F.length - done.length, maint: M.length,
            avg: done.length ? Math.round(done.reduce(function (n, x) { return n + Math.max(0, days(x.d, x.done)); }, 0) / done.length * 10) / 10 : null,
            top: Object.keys(by).map(function (e) { return { e: e, q: by[e] }; }).sort(function (a, b) { return b.q - a.q || (a.e < b.e ? -1 : 1); })
        };
    }
    // السجل مثل دفتر المصاعد: سطر لكل عطل، والصيانة المسجلة سوية لعدة مصاعد سطر واحد
    function book(lifts, log) {
        var G = {}, out = [];
        log.forEach(function (x) {
            if (!lifts[x.e] || x.k === "s") return;
            if (x.k === "f") { out.push({ d: x.d, ids: [x.e], x: x }); return; }
            var key = [x.at, x.d, x.t, x.w].join("|");
            if (G[key]) { G[key].ids.push(x.e); G[key].list.push(x); } else out.push(G[key] = { d: x.d, ids: [x.e], x: x, list: [x] });
        });
        return out;
    }
    // سجل الحركات: كل شي غيّر حالة المصعد (توقيف، إرجاع، عطل، تصليح، صيانة، تغيير باليد)، الأحدث أول.
    // c لون الحركة، t عنوانها، n تفاصيلها، at وقت التسجيل إذا معروف
    function moves(lifts, log) {
        var out = [], noon = function (d) { var p = d.split("-"); return new Date(+p[0], +p[1] - 1, +p[2], 12).getTime(); }, seen = {};
        var push = function (d, at, ids, c, t, n, by, x) { out.push({ d: d, at: at || 0, sort: at || noon(d) + (t === "تصلح" ? 1 : 0), ids: ids, c: c, t: t, n: n || "", by: by || "", x: x }); };
        log.forEach(function (x) {
            if (!lifts[x.e]) return;
            if (x.k === "s") {
                if (x.b === "off") { seen[x.e + x.d] = 1; push(x.d, x.at, [x.e], "off", "توقف عن الخدمة", x.t, x.by, x); }
                else if (x.a === "off") push(x.d, x.at, [x.e], x.b || "ok", "رجع للخدمة", [x.od ? "بعد توقف " + dayCount(days(x.od, x.d)) : "", x.t].filter(Boolean).join("، "), x.by, x);
                else push(x.d, x.at, [x.e], x.b, "صار " + STATES[x.b], x.t, x.by, x);
            } else if (x.k === "f") {
                push(x.d, x.at, [x.e], x.s, "عطل، " + STATES[x.s], reportText(x), x.by, x);
                if (x.done) push(x.done, x.done === x.d && x.at ? x.at + 1 : 0, [x.e], "ok", "تصلح", workText(x), x.fixBy, x);
            }
        });
        book(lifts, log).forEach(function (g) { if (g.x.k === "m") push(g.d, g.x.at, g.ids, "ok", "صيانة", workText(g.x), g.x.w, g.x); });
        // مصعد متوقف من قبل ما يصير السجل
        Object.keys(lifts).forEach(function (k) { var o = lifts[k].off; if (o && o.d && !seen[k + o.d]) push(o.d, 0, [k], "off", "توقف عن الخدمة", o.t, o.by, null); });
        return out.sort(function (a, b) { return a.d === b.d ? b.sort - a.sort : a.d < b.d ? 1 : -1; });
    }
    function dayCount(n) { return n <= 0 ? "أقل من يوم" : n === 1 ? "يوم" : n === 2 ? "يومين" : n + (n > 10 ? " يوم" : " أيام"); }
    // نص التبليغ ونص العمل
    function reportText(x) { return [x.c ? "Error " + x.c : "", x.t].filter(Boolean).join("، "); }
    function workText(x) {
        if (x.k === "m") return x.t || "تم صيانة المصعد";
        return x.done ? (x.fix || "تم التصليح") + (x.all ? "، وفحص جميع المصاعد" : "") : "";
    }
    var Calc = { moves: moves, CODES: CODES, code: code, codeNo: codeNo, spec: spec, book: book, reportText: reportText, workText: workText, DEF: DEF, merge: merge, order: order, info: info, counts: counts, stats: stats, addMonths: addMonths, days: days };
    if (typeof module === "object" && module.exports) { module.exports = Calc; return; }
    root.LiftsCalc = Calc;

    // ---------- الواجهة ----------
    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js", COL = "elevators", LOG = "elevator_log", SEC = "elevators";
<<<<<<< Updated upstream
    var TABS = [["lifts", "المصاعد"], ["faults", "الأعطال"], ["stat", "الإحصائيات"]], SPANS = [["1", "هذا الشهر"], ["3", "3 أشهر"], ["12", "سنة"], ["", "الكل"]];
=======
    var TABS = [["lifts", "المصاعد"], ["faults", "الأعطال"], ["maint", "الصيانة"], ["moves", "الحركات"], ["stat", "الإحصائيات"]], SPANS = [["1", "هذا الشهر"], ["3", "3 أشهر"], ["12", "سنة"], ["", "الكل"]];
>>>>>>> Stashed changes
    var stored = {}, lifts = merge({}), log = [], R = {}, busy = false;
    var st = { view: "lifts", ff: "all", span: "3", failed: "", loaded: false };

    function $(id) { return document.getElementById(id); }
    function esc(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
    function msg(t, k) { if (typeof showMessage === "function") showMessage(t, k || "success"); }
    function today() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
    function dmy(d) { return d ? d.split("-").reverse().join("/") : ""; }
    function kg(k) { return lifts[k].kg ? Number(lifts[k].kg).toLocaleString("en-US") + " كغم" : ""; }
    function full(k) { return lifts[k] ? lifts[k].n + " " + PN[lifts[k].p] + bld(k) : "مصعد محذوف"; }
    function bld(k) { return lifts[k].b ? "، " + lifts[k].b : ""; }
    function floor(f) { return f === "" || f == null ? "" : "الطابق " + (FLOORS[f] || f); }
    function plural(n) { return n === 1 ? "يوم" : n === 2 ? "يومين" : n + (n > 10 ? " يوم" : " أيام"); }
    function can(a) { return typeof root.permCan === "function" ? root.permCan(SEC, a) : true; }
    function dayName(d) { var p = d.split("-"); return ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"][new Date(+p[0], +p[1] - 1, +p[2]).getDay()]; }
    // أسماء الفنيين المسجلين قبل، للاختيار بدل الكتابة
    function techs() { var n = {}; log.forEach(function (x) { var w = x.k === "f" ? x.fixBy : x.w; if (w) n[w] = (n[w] || 0) + 1; }); return '<datalist id="lfTech">' + Object.keys(n).sort(function (a, b) { return n[b] - n[a]; }).map(function (w) { return '<option value="' + esc(w) + '">'; }).join("") + "</datalist>"; }
    function names(ids) {
        if (ids.length === 1) return full(ids[0]);
        if (ids.length === order(lifts).length) return "جميع المصاعد";
        return PLACES.map(function (p) { var l = ids.filter(function (k) { return lifts[k].p === p[0]; }), all = order(lifts).filter(function (k) { return lifts[k].p === p[0]; }).length; return !l.length ? "" : l.length === all ? "كل مصاعد " + p[1] : order(lifts).filter(function (k) { return l.indexOf(k) !== -1; }).map(function (k) { return lifts[k].n; }).join("، ") + " " + p[1]; }).filter(Boolean).join("، ");
    }
    function guard(fn, a) { return typeof requireLoginForWrite === "function" ? requireLoginForWrite(fn, SEC, a) : true; }
    function me() { var v = (root.permDisplayName && root.permDisplayName()) || ""; return root.permPersonName ? root.permPersonName(v) : v; }
    function note(a, t) { try { root.ActivityLog.log(SEC, a, t); } catch (e) {} }
    function badge(s) { return '<span class="lf-bd is-' + (s || "none") + '">' + STATES[s] + "</span>"; }
    function why(e) { return e && e.code === "permission-denied" ? "ما انحفظ: ما عندك صلاحية، أو قواعد القسم بعدها ما منشورة بـ Firebase." : "ما انحفظ. اللي كتبته باقي هنا، تأكد من الإنترنت وحاول مرة ثانية."; }
    function calc() { lifts = merge(stored); log.sort(function (a, b) { return a.d === b.d ? (b.at || 0) - (a.at || 0) : a.d < b.d ? 1 : -1; }); R = info(lifts, log, today()); }

    async function load() {
        if (!root.firebaseDb) return;
        try {
            var fs = await import(FS_URL), db = root.firebaseDb, r = await Promise.all([fs.getDoc(fs.doc(db, COL, "list")), fs.getDocs(fs.collection(db, LOG))]);
            stored = (r[0].exists() && r[0].data().m) || {}; log = [];
            r[1].forEach(function (d) { log.push(Object.assign({}, d.data(), { id: d.id })); });
            st.failed = ""; st.loaded = true;
        } catch (e) { console.error("lifts load", e); st.failed = e && e.code === "permission-denied" ? "rules" : "net"; }
        calc(); draw();
    }
    root.openLifts = function () { showPage("liftsPage"); st.view = "lifts"; st.ff = "all"; calc(); draw(); load(); };

    // ops: [{ lift: المعرّف, v: بيانات المصعد }] أو [{ log: المعرّف أو "", v: الحقول، أو null للمسح }]
    async function write(ops) {
        if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error("offline");
        var fs = await import(FS_URL), db = root.firebaseDb, b = fs.writeBatch(db), m = {}, any = false;
        ops.forEach(function (o) {
            if (o.lift) { m[o.lift] = o.v; any = true; return; }
            var ref = o.log ? fs.doc(db, LOG, o.log) : fs.doc(fs.collection(db, LOG));
            if (!o.v) b.delete(ref); else if (o.log) b.update(ref, o.v); else { o.id = ref.id; b.set(ref, o.v); }
        });
        if (any) b.set(fs.doc(db, COL, "list"), { m: m, updatedAt: fs.serverTimestamp() }, { merge: true });
        await b.commit();
        ops.forEach(function (o) {
            if (o.lift) stored[o.lift] = Object.assign({}, stored[o.lift], o.v);
            else if (!o.v) log = log.filter(function (x) { return x.id !== o.log; });
            else if (o.log) log.forEach(function (x) { if (x.id === o.log) Object.assign(x, o.v); });
            else log.push(Object.assign({ id: o.id }, o.v));
        });
        calc();
    }
    // حفظ من نافذة: يقفل الزر ويعرض الخطأ داخلها
    async function save(ops, action, text, done) {
        if (busy) return; busy = true;
        var s = $("lfSave"); if (s) s.disabled = true;
        try { await write(ops); note(action, text); root.lfClose(); draw(); msg(done); }
        catch (e) { console.error("lifts save", e); if ($("lfErr")) $("lfErr").textContent = why(e); else msg(why(e), "error"); if (s) s.disabled = false; }
        busy = false;
    }

    // ---------- الرسم ----------
    function draw() {
        var box = $("liftsContent"); if (!box) return;
        var add = can("add"), c = counts(R), b = function (a, t, q) { return '<button type="button" class="lf-btn' + (q ? " is-quiet" : "") + '" data-a="' + a + '">' + t + "</button>"; };
        var n = function (k, t, cls) { return k ? '<span class="' + (cls || "") + '"><b>' + k + "</b> " + t + "</span>" : ""; };
        box.innerHTML = '<header class="lf-head"><h2>المصاعد</h2><div class="lf-acts">' + b("pdf", "PDF", 1) + b("excel", "Excel", 1) + b("print", "طباعة", 1) + (add ? b("fault", "تسجيل عطل") : "") + "</div>" +
            '<details class="lf-menu"><summary aria-label="القائمة">☰</summary><div>' + b("pdf", "PDF", 1) + b("excel", "Excel", 1) + b("print", "طباعة", 1) + "</div></details></header>" +
            '<div class="lf-tabs" role="tablist">' + TABS.map(function (t) { return '<button type="button" role="tab" aria-selected="' + (st.view === t[0]) + '" data-tab="' + t[0] + '">' + t[1] + "</button>"; }).join("") + "</div>" +
            (st.failed ? '<p class="lf-warn" role="alert">' + (st.failed === "rules" ? "القسم جاهز بس قاعدة البيانات بعدها ما تسمحله. لازم تنشر قواعد Firestore الجديدة حتى تنحفظ الأعطال." : "ما كدرت أجيب البيانات، تأكد من الإنترنت.") + ' <button type="button" class="lf-link" data-a="reload">حاول مرة ثانية</button></p>' : "") +
            '<div class="lf-sum">' + n(c.all, "مصعد") + n(c.ok, "شغال", "g") + n(c.run, "شغال بعطل", "o") + n(c.rep, "بصيانة", "o") + n(c.stop, "واقف", "r") + n(c.off, "خارج الخدمة", "y") + n(c[""], "غير محدد") +
            (st.view === "lifts" && c[""] && can("edit") && !st.failed ? '<button type="button" class="lf-link" data-a="allok">أشّر غير المحددة شغالة</button>' : "") + "</div>" +
<<<<<<< Updated upstream
            '<div id="lfBody">' + { lifts: doorsView, faults: faultsView, stat: statView }[st.view]() + "</div>" +
=======
            '<div id="lfBody">' + { lifts: doorsView, faults: faultsView, maint: maintView, moves: movesView, stat: statView }[st.view]() + "</div>" +
>>>>>>> Stashed changes
            (add ? '<div class="lf-bar">' + b("fault", "تسجيل عطل") + "</div>" : "");
    }
    function door(k) {
        var r = R[k], c = { ok: "#2f9a4a", run: "#dd9a35", rep: "#dd9a35", stop: "#d2574b", off: "#ffd60a", "": "#8b9891" }[r.s], o = r.s === "stop", w = o ? 22 : 28, f = r.open[0];
        var leaf = function (x) { return '<rect x="' + x + '" y="22" width="' + w + '" height="78" fill="#f7faf8" stroke="#94a39b" stroke-width="1.5"/>'; };
        return '<button type="button" class="lf-door" data-lift="' + k + '"><svg viewBox="0 0 80 104" aria-hidden="true"><rect x="2" y="2" width="76" height="100" rx="6" fill="#dfe6e2" stroke="#b5c1bb" stroke-width="2"/><rect x="27" y="7" width="26" height="9" rx="3" fill="#1c2822"/><circle cx="40" cy="11.5" r="' + (r.s === "off" ? 4 : 3) + '" fill="' + c + '"/>' +
            (o ? '<rect x="33" y="22" width="14" height="78" fill="#3b4843"/>' : "") + leaf(11) + leaf(o ? 47 : 41) + "</svg><b>" + esc(lifts[k].n) + "</b><small>" + kg(k) + "</small>" + (lifts[k].b ? '<bdi class="lf-bld">' + esc(lifts[k].b) + "</bdi>" : "") + badge(r.s) + (f ? '<small class="txt">' + esc(reportText(f)) + "</small>" : "") + (r.s === "off" && lifts[k].off.t ? '<small class="txt">' + esc(lifts[k].off.t) + "</small>" : "") + "</button>";
    }
    function doorsView() {
        var ids = order(lifts);
        return PLACES.map(function (p) {
            var l = ids.filter(function (k) { return lifts[k].p === p[0]; });
            return l.length ? "<h3>" + p[1] + " (" + l.length + ')</h3><div class="lf-panel lf-doors">' + l.map(door).join("") + "</div>" : "";
        }).join("");
    }
    function seg(name, list, cur) { return '<div class="lf-seg">' + list.map(function (x) { return '<button type="button" aria-pressed="' + (cur === x[0]) + '" data-seg="' + name + '" data-v="' + x[0] + '">' + x[1] + "</button>"; }).join("") + "</div>"; }
    function empty(t) { return '<div class="lf-panel lf-empty">' + t + "</div>"; }
    function faultList() { return log.filter(function (x) { return x.k === "f" && lifts[x.e]; }).sort(function (a, b) { return isOpen(b) - isOpen(a); }); } // المفتوحة أولاً، وكل قسم بترتيب التاريخ
    function codeBox(c) { return '<div class="lf-code' + (c[5] ? " is-danger" : "") + '"><b>' + esc(c[3]) + "</b><span>الفحص: " + esc(c[4]) + "</span><small>" + KIND[c[2]] + "</small>" + (c[5] ? "<strong>خطر: وقفوا المصعد ولا ترجعوه قبل ما يفحصه الفني.</strong>" : "") + "</div>"; }
    function codesView() {
        return '<label class="lf-find">ابحث بالرقم أو الكلمة<input id="lfFind" type="search" autocomplete="off" placeholder="مثلاً 108 أو بريك"></label><div class="lf-panel" id="lfCodes">' + codeRows("") + '</div><p class="lf-src">المصدر: كتيب MoviLift Controller Installation Manual، إصدار 1.20 بتاريخ 05/03/2021.</p>';
    }
    function codeRows(q) {
        var n = codeNo(q), l = CODES.filter(function (c) { return !n || (/^\d+$/.test(n) ? +n >= c[0] && +n <= c[1] : (c[3] + " " + c[4]).toLowerCase().indexOf(n.toLowerCase()) !== -1); });
        return l.length ? l.map(function (c) { return '<div class="lf-crow' + (c[5] ? " is-danger" : "") + '"><b class="n"><bdi>' + (c[0] === c[1] ? c[0] : c[0] + "-" + c[1]) + "</bdi></b><div><b>" + esc(c[3]) + "</b><span>" + esc(c[4]) + "</span><small>" + KIND[c[2]] + (c[5] ? "، خطر" : "") + "</small></div></div>"; }).join("") : '<p class="lf-empty">ماكو رمز بهذا الاسم.</p>';
    }
    function isOpen(x) { return x.k === "f" && !x.done; }
    function when(d) { return d ? dayName(d) + " " + dmy(d) : ""; }
    // جدول السجل: بالحاسبة أعمدة، وبالموبايل كل سطر بطاقة بأسماء الخانات. one = سجل مصعد واحد (بلا اسمه)
    function table(list, one) {
        var td = function (c, label, v) { return '<td class="' + c + '" data-l="' + label + '">' + v + "</td>"; };
        return '<div class="lf-panel lf-recs' + (one ? " is-one" : "") + '"><table class="lf-table"><thead><tr>' + (one ? "" : "<th>المصعد</th>") + '<th>التبليغ والعمل</th><th>تاريخ التبليغ</th><th>تاريخ التصليح</th><th>الفني</th></tr></thead><tbody>' + list.map(function (g) {
            var x = g.x, f = x.k === "f", w = f ? x.fixBy : x.w, t = workText(x);
            return '<tr data-log="' + x.id + '" tabindex="0">' + (one ? "" : td("a", "", "<b>" + esc(names(g.ids)) + "</b>")) +
                td("b", "", (f ? "<div>تم التبليغ: " + esc(reportText(x)) + (x.f !== "" && x.f != null ? "، " + floor(x.f) : "") + (code(x.c) ? '<small class="' + (code(x.c)[5] ? "late" : "") + '">' + esc(code(x.c)[3]) + "</small>" : "") + "</div>" : "") + (t ? "<div>" + esc(t) + "</div>" : '<div class="lf-act"><span class="lf-bd is-stop">مفتوح</span>' + badge(x.s) + (can("edit") ? '<button type="button" class="lf-btn is-quiet" data-fix="' + x.id + '">تصلح</button>' : "") + "</div>")) +
                td("d", "تاريخ التبليغ", f ? when(x.d) : "بلا تبليغ") +
                td("d", "تاريخ التصليح", f ? when(x.done) || '<span class="late">بعده' + (days(x.d, today()) > 0 ? "، صارله " + plural(days(x.d, today())) : "") + "</span>" : when(x.d)) +
                td("w", "الفني", esc(w || "")) + "</tr>";
        }).join("") + "</tbody></table></div>";
    }
    function faultsView() {
        var l = book(lifts, faultList()), open = log.filter(function (x) { return lifts[x.e] && isOpen(x); }).length;
        return seg("ff", [["all", "كل الأعطال" + (open ? " (" + open + " مفتوح)" : "")], ["codes", "رموز الأعطال"]], st.ff) + (st.ff === "codes" ? codesView() : l.length ? table(l) : empty("ما مسجل ولا عطل."));
    }
<<<<<<< Updated upstream
=======
    function dueList() { return order(lifts).sort(function (a, b) { var x = R[a].next || "9999", y = R[b].next || "9999"; return x < y ? -1 : x > y ? 1 : 0; }); }
    function maintView() {
        var h = seg("mf", [["log", "السجل"], ["due", "المواعيد"]], st.mf), l;
        if (st.mf === "due") return h + '<div class="lf-panel"><table class="lf-table"><thead><tr><th>المصعد</th><th>آخر صيانة</th><th>الصيانة الجاية</th></tr></thead><tbody>' + dueList().map(function (k) {
            var r = R[k]; return '<tr data-lift="' + k + '" tabindex="0"><td><b>' + esc(lifts[k].n) + "</b><small>" + PN[lifts[k].p] + esc(bld(k)) + "</small></td><td>" + (dmy(r.last) || "ما مسجلة") + "</td><td>" + (r.next ? dmy(r.next) + (r.late ? '<small class="late">متأخرة ' + plural(r.late) + "</small>" : r.soon ? '<small class="soon">قريبة</small>' : "") : "") + "</td></tr>";
        }).join("") + "</tbody></table></div>";
        l = book(lifts, log);
        return h + (l.length ? table(l) : empty("السجل فارغ. سجل أول عطل."));
    }
    function clock(at, d) { // الوقت بس إذا انسجلت الحركة بنفس يومها
        if (!at) return ""; var t = new Date(at); if (t.getFullYear() + "-" + pad(t.getMonth() + 1) + "-" + pad(t.getDate()) !== d) return "";
        return pad(t.getHours() % 12 || 12) + ":" + pad(t.getMinutes()) + (t.getHours() < 12 ? " ص" : " م");
    }
    function movesTable(l, one) {
        var td = function (c, label, v) { return '<td class="' + c + '" data-l="' + label + '">' + v + "</td>"; };
        return '<div class="lf-panel lf-recs' + (one ? " is-one" : "") + '"><table class="lf-table"><thead><tr>' + (one ? "" : "<th>المصعد</th>") + "<th>الحركة</th><th>التاريخ</th><th>منو</th></tr></thead><tbody>" + l.map(function (m) {
            return "<tr" + (m.x ? ' data-log="' + m.x.id + '" tabindex="0"' : ' data-lift="' + m.ids[0] + '" tabindex="0"') + ">" + (one ? "" : td("a", "", "<b>" + esc(names(m.ids)) + "</b>")) +
                td("b", "", '<span class="lf-bd is-' + (m.c || "none") + '">' + esc(m.t) + "</span>" + (m.n ? "<div>" + esc(m.n) + "</div>" : "")) +
                td("d", "التاريخ", when(m.d) + (clock(m.at, m.d) ? "، " + clock(m.at, m.d) : "")) + td("w", "منو", esc(m.by)) + "</tr>";
        }).join("") + "</tbody></table></div>";
    }
    function movesView() { var l = moves(lifts, log); return l.length ? movesTable(l) : empty("ماكو حركات بعد. كل توقيف وإرجاع للخدمة وعطل وتصليح ينزل هنا وحده."); }
    // سطر حركة ينحفظ ويا تغيير الحالة بنفس العملية
    function moveOp(k, to, d, t, more) { return can("add") ? [{ log: "", v: Object.assign({ k: "s", e: k, d: d, a: R[k].s, b: to, t: t || "", by: me(), at: Date.now() }, more) }] : []; }
    function moveCard(x) {
        var m = moves(lifts, [x]).filter(function (y) { return y.x === x; })[0], del = can("delete");
        modal("حركة " + full(x.e), '<dl class="lf-dl"><div><dt>الحركة</dt><dd>' + esc(m.t) + "</dd></div>" + (m.n ? "<div><dt>التفاصيل</dt><dd>" + esc(m.n) + "</dd></div>" : "") + "<div><dt>التاريخ</dt><dd>" + when(m.d) + (clock(m.at, m.d) ? "، " + clock(m.at, m.d) : "") + "</dd></div>" + (m.by ? "<div><dt>منو</dt><dd>" + esc(m.by) + "</dd></div>" : "") + "</dl>" + (del ? '<p class="lf-hint">الحذف يشيل السطر من السجل بس، وما يغير حالة المصعد.</p>' : ""),
            '<button type="button" class="lf-btn is-quiet" data-lift="' + x.e + '">سجل المصعد</button>' + (del ? DEL : ""));
        if ($("lfDel")) $("lfDel").onclick = function () { remove([x]); };
    }
>>>>>>> Stashed changes
    function spanFrom() { return st.span === "" ? "" : st.span === "1" ? today().slice(0, 7) + "-01" : addMonths(today(), -st.span); }
    function statView() {
        var s = stats(lifts, log, spanFrom()), max = s.top.length ? s.top[0].q : 1, n = function (v, t) { return "<div><b>" + v + "</b><span>" + t + "</span></div>"; };
        return seg("span", SPANS, st.span) + '<div class="lf-nums">' + n(s.faults, "عطل") + n(s.fixed, "تصلح") + n(s.open, "بعده مفتوح") + n(s.avg === null ? "ماكو" : s.avg, "معدل أيام التصليح") + "</div>" +
            '<section class="lf-panel lf-top"><h3>أكثر المصاعد عطلاً</h3>' + (s.top.length ? s.top.slice(0, 10).map(function (x) { return '<div class="lf-stat"><div><span>' + esc(full(x.e)) + "</span><b>" + x.q + '</b></div><i><i style="width:' + Math.round(x.q / max * 100) + '%"></i></i></div>'; }).join("") : '<p class="lf-empty">ماكو أعطال مسجلة بهاي الفترة.</p>') + "</section>";
    }

    // ---------- النوافذ ----------
    function modal(title, body, foot) {
        root.lfClose();
        var o = document.createElement("div"); o.className = "lf-overlay"; o.id = "lfOverlay";
        o.innerHTML = '<form class="lf-modal" role="dialog" aria-modal="true" aria-label="' + esc(title) + '" novalidate><header><h3>' + esc(title) + '</h3><button type="button" class="lf-x" data-a="close" aria-label="إغلاق">✕</button></header><div class="lf-mbody">' + body + '<p class="lf-err" id="lfErr" role="alert"></p></div>' + (foot ? "<footer>" + foot + "</footer>" : "") + "</form>";
        o.addEventListener("keydown", function (e) { if (e.key === "Escape") root.lfClose(); });
        o.addEventListener("click", function (e) { if (e.target === o) root.lfClose(); else act(e); });
        o.firstChild.addEventListener("submit", function (e) { e.preventDefault(); });
        document.body.appendChild(o); return o;
    }
    root.lfClose = function () { var o = $("lfOverlay"); if (o) o.remove(); };
    function err(t) { $("lfErr").textContent = t; }
    function options(sel) { return PLACES.map(function (p) { return '<optgroup label="' + p[1] + '">' + order(lifts).filter(function (k) { return lifts[k].p === p[0]; }).map(function (k) { return '<option value="' + k + '"' + (k === sel ? " selected" : "") + ">" + esc(lifts[k].n) + (p[0] === "g" ? " (المجمع)" : "") + "</option>"; }).join("") + "</optgroup>"; }).join(""); }
    function floorOptions(k, f) { var n = k && lifts[k].fl || 0; return '<option value="">غير محدد</option>' + FLOORS.slice(0, n).map(function (t, i) { return '<option value="' + i + '"' + (f === i ? " selected" : "") + ">" + t + "</option>"; }).join(""); }
    function dateField(id, label, v) { return "<label>" + label + '<input type="date" id="' + id + '" max="' + today() + '" value="' + v + '"></label>'; }
    function goodDate(v) { return /^\d{4}-\d\d-\d\d$/.test(v) && v <= today(); }
    var SAVE = '<button type="submit" class="lf-btn" id="lfSave">حفظ</button>', DEL = '<button type="button" class="lf-btn is-quiet is-del" id="lfDel">حذف</button>';

    function faultForm(k, x) {
        if (!guard(function () { faultForm(k, x); }, x ? "edit" : "add")) return;
        var e = x ? x.e : k || "", o = modal(x ? "تعديل العطل" : "تسجيل عطل", '<label>المصعد<select id="lfE">' + (e ? "" : '<option value="">اختر المصعد</option>') + options(e) + "</select></label>" +
            '<fieldset><legend>حالة المصعد</legend><div class="lf-pick">' + [["stop", "واقف"], ["rep", "بصيانة"], ["run", "شغال بعطل"]].map(function (s) { return '<label><input type="radio" name="lfS" value="' + s[0] + '"' + ((x ? x.s : "stop") === s[0] ? " checked" : "") + "><span>" + s[1] + "</span></label>"; }).join("") + "</div></fieldset>" +
            '<label>شنو التبليغ أو العطل<textarea id="lfT" rows="2" maxlength="300">' + esc(x ? x.t : "") + '</textarea></label><div class="lf-two"><label>رمز الخطأ (Error)<input id="lfC" maxlength="20" autocomplete="off" inputmode="numeric" value="' + esc(x && x.c || "") + '"></label><label id="lfFL">الطابق<select id="lfF"></select></label></div><div id="lfCode" aria-live="polite"></div>' + dateField("lfD", "تاريخ التبليغ", x ? x.d : today()) +
            '<label class="lf-check"><input type="checkbox" id="lfDone"' + (x && x.done ? " checked" : "") + '><span>تصلح</span></label><div id="lfFix" class="lf-fix">' + fixFields(x) + "</div>", SAVE + (x && can("delete") ? DEL : ""));
        var fl = function () { var v = $("lfE").value; $("lfF").innerHTML = floorOptions(v, x ? x.f : ""); $("lfFL").hidden = !(v && lifts[v].fl); };
        fl(); $("lfE").addEventListener("change", fl);
        var cd = function () { var v = $("lfC").value, c = code(v); $("lfCode").innerHTML = c ? codeBox(c) : codeNo(v) ? '<p class="lf-hint">هذا الرمز ما موجود بكتيب MoviLift. تأكد من الرقم.</p>' : ""; };
        cd(); $("lfC").addEventListener("input", cd);
        var fx = function () { $("lfFix").hidden = !$("lfDone").checked; }; fx(); $("lfDone").addEventListener("change", fx);
        if ($("lfDel")) $("lfDel").onclick = function () { remove([x]); };
        o.firstChild.addEventListener("submit", function () {
            var v = $("lfE").value, t = clean($("lfT").value), d = $("lfD").value, f = $("lfF").value, c = codeNo($("lfC").value), done = $("lfDone").checked, y;
            if (!v) return err("اختر المصعد."); if (!t && !c) return err("اكتب شنو العطل أو رمز الخطأ."); if (!goodDate(d)) return err("اختر تاريخ صحيح، لحد اليوم."); y = done ? readFix(d) : { done: "", fix: "", fixBy: "", all: 0 }; if (!y) return;
            var rec = { e: v, s: document.querySelector("[name=lfS]:checked").value, t: t, c: c, d: d, f: f === "" ? "" : +f };
            Object.assign(rec, y);
            if (!x) Object.assign(rec, { k: "f", by: me(), at: Date.now() });
            var ops = [{ log: x ? x.id : "", v: rec }];
            if (done && !(x && x.done)) { if (can("edit")) ops.push(okOp(v)); }
            save(ops, x ? "edit" : "add", "عطل " + full(v) + ": " + reportText(rec) + (done ? "، " + workText(Object.assign({ k: "f" }, rec)) : ""), done ? "انحفظ العطل والتصليح" : "انحفظ العطل");
        });
    }
    function okOp(k) { return { lift: k, v: { s: "ok" } }; }
    function fixFields(x) {
        return '<label>شنو انعمل<textarea id="lfFx" rows="2" maxlength="300">' + esc(x && x.done ? x.fix : "تم صيانة المصعد") + '</textarea></label><div class="lf-two"><label>اسم الفني<input id="lfW" maxlength="80" list="lfTech" value="' + esc(x && x.fixBy || "") + '">' + techs() + "</label>" + dateField("lfDd", "تاريخ التصليح", x && x.done || today()) + '</div><label class="lf-check"><input type="checkbox" id="lfAll"' + (x && x.all ? " checked" : "") + "><span>انفحصت جميع المصاعد</span></label>";
    }
    function readFix(d) {
        var v = $("lfDd").value;
        if (!goodDate(v)) { err("اختر تاريخ تصليح صحيح، لحد اليوم."); return null; }
        if (v < d) { err("تاريخ التصليح قبل تاريخ العطل (" + dmy(d) + ")."); return null; }
        return { done: v, fix: clean($("lfFx").value), fixBy: clean($("lfW").value), all: $("lfAll").checked ? 1 : 0 };
    }
    function fixForm(x) {
        if (!guard(function () { fixForm(x); }, "edit")) return;
        var o = modal("تصليح العطل", "<p><b>" + esc(full(x.e)) + "</b><br>" + esc(reportText(x)) + "</p>" + fixFields(x), SAVE);
        o.firstChild.addEventListener("submit", function () {
            var y = readFix(x.d); if (y) save([{ log: x.id, v: y }, okOp(x.e)], "edit", "تصليح " + full(x.e) + ": " + reportText(x), "انحفظ التصليح");
        });
    }
    function remove(g) {
<<<<<<< Updated upstream
        var x = g[0], t = "عطل " + names(g.map(function (y) { return y.e; }));
=======
        var x = g[0], t = ({ f: "عطل ", s: "حركة " }[x.k] || "صيانة ") + names(g.map(function (y) { return y.e; }));
>>>>>>> Stashed changes
        if (guard(function () {}, "delete") && root.confirm("تحذف " + t + " بتاريخ " + dmy(x.d) + "؟")) save(g.map(function (y) { return { log: y.id, v: null }; }), "delete", t + " " + dmy(x.d), "انحذف");
    }
    function liftForm(k) {
        if (!guard(function () { liftForm(k); }, "edit")) return;
        var x = lifts[k], o = modal("تعديل المصعد", "<p>" + PN[x.p] + '</p><div class="lf-two"><label>اسم المصعد<input id="lfN" maxlength="60" value="' + esc(x.n) + '"></label><label>البناية<input id="lfB" maxlength="20" value="' + esc(x.b || "") + '"></label></div>' +
            '<div class="lf-two"><label>الحمولة (كغم)<input id="lfK" inputmode="numeric" maxlength="6" value="' + esc(x.kg || "") + '"></label><label>عدد الطوابق<select id="lfFl"><option value="0">غير محدد</option>' + [2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(function (n) { return '<option' + (n === x.fl ? " selected" : "") + ">" + n + "</option>"; }).join("") + "</select></label></div>" +
            '<div class="lf-two">' +
            (R[k].open.length ? "" : '<label>الحالة<select id="lfSt">' + ["", "ok", "rep", "stop"].map(function (s) { return '<option value="' + s + '"' + (s === (x.s || "") ? " selected" : "") + ">" + STATES[s] + "</option>"; }).join("") + "</select></label>") + "</div>" +
            '<label>ملاحظة (اختياري)<textarea id="lfT" rows="2" maxlength="300">' + esc(x.note || "") + "</textarea></label>", SAVE);
        o.firstChild.addEventListener("submit", function () {
            var n = clean($("lfN").value), w = $("lfK").value.replace(/[٠-٩]/g, function (c) { return c.charCodeAt(0) - 0x0660; }).replace(/[,\s]/g, "");
            if (!n) return err("اكتب اسم المصعد."); if (w && !/^\d+$/.test(w)) return err("الحمولة لازم رقم.");
            if (order(lifts).some(function (i) { return i !== k && lifts[i].p === x.p && clean(lifts[i].n) === n; })) return err("اكو مصعد بنفس الاسم بـ" + PN[x.p] + ".");
<<<<<<< Updated upstream
            save([{ lift: k, v: { p: x.p, n: n, kg: w ? +w : 0, fl: +$("lfFl").value, s: $("lfSt") ? $("lfSt").value : x.s || "", b: clean($("lfB").value), note: clean($("lfT").value) } }], "edit", "مصعد " + n + " " + PN[x.p], "انحفظ المصعد");
=======
            save([{ lift: k, v: { p: x.p, n: n, kg: w ? +w : 0, fl: +$("lfFl").value, s: $("lfSt") ? $("lfSt").value : x.s || "", v: +$("lfV").value, b: clean($("lfB").value), note: clean($("lfT").value) } }].concat($("lfSt") && !x.off && $("lfSt").value !== (x.s || "") ? moveOp(k, $("lfSt").value, today()) : []), "edit", "مصعد " + n + " " + PN[x.p], "انحفظ المصعد");
>>>>>>> Stashed changes
        });
    }
    function specHtml(x) {
        var p = spec(x); if (!p) return "";
        return '<details class="lf-spec"><summary>مواصفات المصعد</summary><dl class="lf-dl">' + p.rows.map(function (r) { return "<div><dt>" + r[0] + "</dt><dd>" + esc(r[1]) + "</dd></div>"; }).join("") + "</dl></details>";
    }
    // توقيف مصعد عن الخدمة أو إرجاعه؛ ما يمس الأعطال ولا الحالة المؤشرة باليد
    function offForm(k) {
        if (!guard(function () { offForm(k); }, "edit")) return;
        var x = lifts[k], open = R[k].open.length;
        if (x.off) {
            var b = modal("إرجاع للخدمة", "<p><b>" + esc(full(k)) + "</b><br>متوقف من " + when(x.off.d) + (x.off.t ? "، " + esc(x.off.t) : "") + "</p>" + (open ? '<p class="late">بعده بيه عطل مفتوح.</p>' : "") + dateField("lfD", "تاريخ الإرجاع", today()) + '<label>ملاحظة (اختياري)<textarea id="lfT" rows="2" maxlength="200"></textarea></label>', SAVE);
            b.firstChild.addEventListener("submit", function () {
                var d = $("lfD").value, t = clean($("lfT").value); if (!goodDate(d)) return err("اختر تاريخ صحيح، لحد اليوم."); if (d < x.off.d) return err("تاريخ الإرجاع قبل تاريخ التوقيف (" + dmy(x.off.d) + ").");
                var had = log.some(function (y) { return y.k === "s" && y.e === k && y.b === "off" && y.d === x.off.d; }), ops = [{ lift: k, v: { off: "" } }];
                if (!had) ops = ops.concat(moveOp(k, "off", x.off.d, x.off.t, { a: "", by: x.off.by || "", at: 0 })); // توقيف قديم انحفظ قبل السجل
                save(ops.concat(moveOp(k, open ? R[k].open[0].s : x.s || "", d, t, { a: "off", od: x.off.d })), "edit", "إرجاع " + full(k) + " للخدمة" + (t ? ": " + t : ""), "رجع المصعد للخدمة");
            });
            return;
        }
        var o = modal("توقيف عن الخدمة", "<p><b>" + esc(full(k)) + "</b></p>" + dateField("lfD", "تاريخ التوقيف", today()) + '<label>السبب (اختياري)<textarea id="lfT" rows="2" maxlength="200"></textarea></label>', SAVE);
        o.firstChild.addEventListener("submit", function () {
            var d = $("lfD").value, t = clean($("lfT").value); if (!goodDate(d)) return err("اختر تاريخ صحيح، لحد اليوم.");
            save([{ lift: k, v: { off: { d: d, t: t, by: me() } } }].concat(moveOp(k, "off", d, t)), "edit", "توقيف " + full(k) + " عن الخدمة" + (t ? ": " + t : ""), "صار المصعد خارج الخدمة");
        });
    }
    // سجل المصعد: كل أعطاله بتواريخها، والمفتوح أول
    function card(k) {
        var x = lifts[k], r = R[k], h = book(lifts, log.filter(function (l) { return l.e === k; })), row = function (a, b) { return b ? "<div><dt>" + a + "</dt><dd>" + b + "</dd></div>" : ""; };
        var mv = moves(lifts, log).filter(function (m) { return m.ids[0] === k && (!m.x || m.x.k === "s"); });
        h = h.filter(function (g) { return isOpen(g.x); }).concat(h.filter(function (g) { return !isOpen(g.x); }));
<<<<<<< Updated upstream
        modal("سجل " + full(k), '<dl class="lf-dl">' + row("الحالة", badge(r.s)) + (x.off ? row("توقف من", when(x.off.d)) + row("سبب التوقيف", esc(x.off.t)) : "") + row("الحمولة", kg(k)) + row("الطوابق", x.fl || "") + row("ملاحظة", esc(x.note || "")) + "</dl>" + specHtml(x) +
            (h.length ? table(h, true) : '<p class="lf-empty">ماكو شي مسجل على هذا المصعد.</p>'),
=======
        modal("سجل " + full(k), '<dl class="lf-dl">' + row("الحالة", badge(r.s)) + (x.off ? row("توقف من", when(x.off.d)) + row("سبب التوقيف", esc(x.off.t)) : "") + row("الحمولة", kg(k)) + row("الطوابق", x.fl || "") + row("آخر صيانة", dmy(r.last)) + row("الصيانة الجاية", r.next ? dmy(r.next) + (r.late ? ' <span class="late">متأخرة ' + plural(r.late) + "</span>" : "") : "") + row("ملاحظة", esc(x.note || "")) + "</dl>" + specHtml(x) + (mv.length ? '<h4 class="lf-h4">حركات الخدمة</h4>' + movesTable(mv, true) + (h.length ? '<h4 class="lf-h4">الأعطال والصيانة</h4>' : "") : "") +
            (h.length ? table(h, true) : mv.length ? "" : '<p class="lf-empty">ماكو شي مسجل على هذا المصعد.</p>'),
>>>>>>> Stashed changes
            (can("add") ? '<button type="button" class="lf-btn" data-a="fault" data-k="' + k + '">تسجيل عطل</button>' : "") + (can("edit") ? '<button type="button" class="lf-btn is-quiet" data-a="off" data-k="' + k + '">' + (x.off ? "إرجاع للخدمة" : "توقيف عن الخدمة") + '</button><button type="button" class="lf-btn is-quiet" data-a="edit" data-k="' + k + '">تعديل</button>' : ""));
    }

    // ---------- PDF / Excel / طباعة: حسب التبويب المفتوح ----------
    function model() {
        var S, d = "بتاريخ " + dmy(today()), ids = order(lifts);
        if (st.view === "faults" && st.ff === "codes") S = [{ heading: "رموز أعطال MoviLift", columns: ["الرمز", "المعنى", "الفحص", "النوع"], rows: CODES.map(function (c) { return [c[0] === c[1] ? c[0] : c[0] + "-" + c[1], c[3], c[4], KIND[c[2]] + (c[5] ? "، خطر" : "")]; }) }];
        else if (st.view === "faults") S = [{ heading: "كل الأعطال", columns: ["المصعد", "العطل", "الطابق", "الحالة", "تاريخ التبليغ", "تاريخ التصليح", "العمل", "الفني"], rows: faultList().map(function (x) { return [full(x.e), reportText(x), x.f === "" || x.f == null ? "" : FLOORS[x.f], x.done ? "تصلح" : "مفتوح، " + STATES[x.s], dmy(x.d), dmy(x.done), workText(x), x.fixBy || ""]; }) }];
<<<<<<< Updated upstream
        else if (st.view === "stat") { var s = stats(lifts, log, spanFrom()); S = [{ heading: SPANS.filter(function (x) { return x[0] === st.span; })[0][1], columns: ["البيان", "العدد"], rows: [["الأعطال", s.faults], ["تصلح", s.fixed], ["بعده مفتوح", s.open], ["معدل أيام التصليح", s.avg === null ? "" : s.avg]] }, { heading: "أكثر المصاعد عطلاً", columns: ["المصعد", "عدد الأعطال"], rows: s.top.map(function (x) { return [full(x.e), x.q]; }) }]; }
        else S = PLACES.map(function (p) { return { heading: p[1], columns: ["المصعد", "الحمولة", "الحالة", "العطل"], rows: ids.filter(function (k) { return lifts[k].p === p[0]; }).map(function (k) { var r = R[k]; return [lifts[k].n + (lifts[k].b ? " (" + lifts[k].b + ")" : ""), kg(k), STATES[r.s] + (lifts[k].off ? " من " + dmy(lifts[k].off.d) : ""), r.open.map(function (f) { return reportText(f); }).join("، ")]; }) }; });
=======
        else if (st.view === "maint" && st.mf === "log") S = [{ heading: "سجل المصاعد", columns: ["المصعد", "التبليغ", "تاريخ التبليغ", "العمل", "تاريخ التصليح", "الفني"], rows: book(lifts, log).map(function (g) { var x = g.x, f = x.k === "f"; return [names(g.ids), f ? reportText(x) : "", f ? when(x.d) : "", workText(x), f ? when(x.done) : when(x.d), (f ? x.fixBy : x.w) || ""]; }) }];
        else if (st.view === "moves") S = [{ heading: "سجل الحركات", columns: ["المصعد", "الحركة", "التفاصيل", "التاريخ", "الوقت", "منو"], rows: moves(lifts, log).map(function (m) { return [names(m.ids), m.t, m.n, when(m.d), clock(m.at, m.d), m.by]; }) }];
        else if (st.view === "stat") { var s = stats(lifts, log, spanFrom()); S = [{ heading: SPANS.filter(function (x) { return x[0] === st.span; })[0][1], columns: ["البيان", "العدد"], rows: [["الأعطال", s.faults], ["تصلح", s.fixed], ["بعده مفتوح", s.open], ["الصيانات", s.maint], ["معدل أيام التصليح", s.avg === null ? "" : s.avg]] }, { heading: "أكثر المصاعد عطلاً", columns: ["المصعد", "عدد الأعطال"], rows: s.top.map(function (x) { return [full(x.e), x.q]; }) }]; }
        else S = PLACES.map(function (p) { return { heading: p[1], columns: ["المصعد", "الحمولة", "الحالة", "العطل", "آخر صيانة", "الصيانة الجاية"], rows: ids.filter(function (k) { return lifts[k].p === p[0]; }).map(function (k) { var r = R[k]; return [lifts[k].n + (lifts[k].b ? " (" + lifts[k].b + ")" : ""), kg(k), STATES[r.s] + (lifts[k].off ? " من " + dmy(lifts[k].off.d) : ""), r.open.map(function (f) { return reportText(f); }).join("، "), dmy(r.last), dmy(r.next) + (r.late ? " متأخرة" : "")]; }) }; });
>>>>>>> Stashed changes
        S = S.filter(function (x) { return x.rows.length; });
        return { title: "المصاعد", subtitle: d, sections: S };
    }
    function out(kind) {
        var m = model(); if (!m.sections.length) return msg("ماكو شي حتى يطلع بالملف.", "error");
        if (kind === "print") return root.ReportKit.print(m);
        root.ReportKit[kind](m, "المصاعد " + today()).catch(function (e) { console.error(e); msg("تعذر إنشاء الملف", "error"); });
    }

    // ---------- النقر ----------
    function byId(id) { return log.filter(function (x) { return x.id === id; })[0]; }
    function act(e) {
        var b = e.target.closest("[data-a],[data-tab],[data-seg],[data-lift],[data-log],[data-fix]"); if (!b) return;
        var d = b.dataset, x;
        if (d.tab) { st.view = d.tab; return draw(); }
        if (d.seg) { st[d.seg] = d.v; return draw(); }
        if (d.lift) return card(d.lift);
        if (d.fix) return fixForm(byId(d.fix));
<<<<<<< Updated upstream
        if (d.log) { x = byId(d.log); if (can("edit")) return faultForm("", x); return card(x.e); }
=======
        if (d.log) { x = byId(d.log); if (x.k === "s") return moveCard(x); if (can("edit")) return x.k === "f" ? faultForm("", x) : maintForm("", (book(lifts, log).filter(function (g) { return g.list && g.list.indexOf(x) !== -1; })[0] || { list: [x] }).list); return card(x.e); }
>>>>>>> Stashed changes
        if (d.a === "close") return root.lfClose();
        if (d.a === "reload") return load();
        if (d.a === "edit") return liftForm(d.k);
        if (d.a === "off") return offForm(d.k);
        if (d.a === "fault") return faultForm(d.k);
        if (d.a === "allok") { if (!guard(function () {}, "edit")) return; var l = order(lifts).filter(function (k) { return !R[k].s; }); if (root.confirm("تأشّر " + l.length + " مصعد إنه شغال؟")) save(l.map(okOp).concat.apply(l.map(okOp), l.map(function (k) { return moveOp(k, "ok", today()); })), "edit", "تأشير " + l.length + " مصعد شغال", "انحفظت الحالة"); return; }
        if (d.a === "pdf" || d.a === "excel" || d.a === "print") out(d.a);
    }
    document.addEventListener("click", function (e) { var m = document.querySelector(".lf-menu[open]"); if (m && !e.target.closest(".lf-menu summary")) m.open = false; if (e.target.closest("#liftsContent")) act(e); });
    document.addEventListener("input", function (e) { if (e.target.id === "lfFind") $("lfCodes").innerHTML = codeRows(e.target.value); });
    document.addEventListener("keydown", function (e) { if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("#liftsContent tr[tabindex]")) { e.preventDefault(); act(e); } });
})(typeof window !== "undefined" ? window : this);
