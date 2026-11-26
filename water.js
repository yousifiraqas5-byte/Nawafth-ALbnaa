/* ============================================================
 * water.js — قسم «معالجة المياه» (فلاتر، ملح، مواد كيميائية، إضافات)
 * مستقل عن script.js: يستخدم من الموقع فقط الدوال العامة
 * showPage / showMessage / requireLoginForWrite / isAuthed ومتغير window.firebaseDb.
 * المجموعات في Firestore:
 *   water_entries  — الحركات (شراء / صرف أو تبديل)
 *   water_options  — وثيقة لكل فئة: النوعيات المتاحة + الكمية المطلوبة فعلياً
 * ============================================================ */
(function () {
    "use strict";

    var FS_URL = "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
    var ENTRIES = "water_entries";
    var OPTIONS = "water_options";
    var W = window.WaterCalc;

    var state = { cat: "filters", options: {}, entries: [], loaded: false, loading: false, error: false, errorText: "" };

    // ---------- أدوات ----------
    function esc(t) {
        return String(t === null || t === undefined ? "" : t).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }
    function fmt(n) {
        if (n === null || n === undefined || n === "" || isNaN(Number(n))) return "—";
        return Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 });
    }
    function fd(s) { return s ? String(s).split("-").reverse().join("-") : "—"; }
    function todayISO() {
        var d = new Date();
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }
    function msg(m, type) { if (typeof showMessage === "function") showMessage(m, type || "success"); }
    function authed() { return typeof isAuthed === "function" && isAuthed(); }
    function guard(fn) { return typeof requireLoginForWrite === "function" ? requireLoginForWrite(fn) : true; }
    function userName() {
        try { if (typeof currentUser !== "undefined" && currentUser) return currentUser.displayName || currentUser.email || "مستخدم"; } catch (e) {}
        return "مستخدم";
    }
    function cat() { return W.CATEGORIES.filter(function (c) { return c.id === state.cat; })[0]; }
    function clone(o) { return JSON.parse(JSON.stringify(o)); }

    function typesOf(catId) {
        var list = clone(state.options[catId] || W.DEFAULT_OPTIONS[catId] || []);
        // نوعيات ظهرت في الحركات ولم تُعرَّف (تُعرض كي لا تضيع)
        state.entries.forEach(function (e) {
            if (e.category === catId && e.type && !W.findType(list, e.type)) list.push({ name: e.type, unit: "عدد", required: 0 });
        });
        return list;
    }
    function entriesOf(catId) { return state.entries.filter(function (e) { return e.category === catId; }); }

    // ---------- Firestore ----------
    async function fsApi() {
        var db = window.firebaseDb;
        if (!db) { msg("حدث خطأ في الاتصال بقاعدة البيانات", "error"); return null; }
        var fs = await import(FS_URL);
        return { db: db, fs: fs };
    }

    async function loadAll() {
        if (state.loading) return;
        state.loading = true; state.error = false;
        try {
            var api = await fsApi(); if (!api) { state.error = true; return; }
            var fs = api.fs, db = api.db;
            var results = await Promise.all([fs.getDocs(fs.collection(db, ENTRIES)), fs.getDocs(fs.collection(db, OPTIONS))]);
            state.entries = []; state.options = {};
            results[0].forEach(function (d) { state.entries.push(Object.assign({ id: d.id }, d.data())); });
            results[1].forEach(function (d) { var v = d.data(); if (v && Array.isArray(v.types)) state.options[d.id] = v.types; });
            state.loaded = true;
        } catch (e) {
            console.error("water load:", e);
            state.error = true;
            state.errorText = (e && (e.code || e.message)) || "";
            msg("تعذر تحميل بيانات معالجة المياه. تحقق من الاتصال ومن نشر قواعد Firestore.", "error");
        } finally { state.loading = false; }
    }

    async function saveOptions(catId, types) {
        var api = await fsApi(); if (!api) return false;
        try {
            await api.fs.setDoc(api.fs.doc(api.db, OPTIONS, catId), { types: types, updatedAt: api.fs.serverTimestamp() });
            state.options[catId] = types;
            return true;
        } catch (e) { console.error(e); msg("تعذر حفظ النوعيات (تحقق من القواعد وتسجيل الدخول)", "error"); return false; }
    }

    // ---------- الصفحة ----------
    window.openWater = async function () {
        showPage("waterPage");
        renderWater();
        await loadAll();
        renderWater();
    };

    window.waterSetCat = function (id) { state.cat = id; renderWater(); };

    function renderWater() {
        var host = document.getElementById("waterContent");
        if (!host) return;
        var c = cat();
        var tabs = W.CATEGORIES.map(function (k) {
            return '<button type="button" class="water-tab' + (k.id === state.cat ? " is-active" : "") + '" onclick="waterSetCat(\'' + k.id + '\')">' + k.icon + " " + esc(k.name) + "</button>";
        }).join("");

        if (!state.loaded) {
            host.innerHTML = '<div class="water-tabs">' + tabs + "</div>" +
                '<p class="water-muted">' + (state.loading ? "جارٍ التحميل…" : (state.error ? "تعذر تحميل البيانات." + (/permission/i.test(state.errorText) ? " السبب: قواعد Firestore لم تُنشر بعد لمجموعتي water_entries و water_options (الصق firestore.rules المحدّث في Firebase Console ثم اضغط نشر)." : (state.errorText ? " (" + esc(state.errorText) + ")" : "")) : "")) + "</p>" +
                (state.error ? '<button type="button" class="water-btn is-secondary" onclick="openWater()">إعادة المحاولة</button>' : "");
            return;
        }

        var types = typesOf(state.cat);
        var entries = entriesOf(state.cat);
        var rows = W.summarize(state.cat, types, entries, new Date());

        var actions = '<div class="water-actions">' +
            '<button type="button" class="water-btn" onclick="waterOpenForm(\'purchase\')">＋ إضافة شراء</button>' +
            '<button type="button" class="water-btn is-warn" onclick="waterOpenForm(\'usage\')">− تسجيل ' + esc(c.usageLabel) + "</button>" +
            '<button type="button" class="water-btn is-secondary" onclick="waterOpenTypes()">⚙️ النوعيات والكمية المطلوبة</button>' +
            (!state.entries.length && window.WATER_SEED ? '<button type="button" class="water-btn is-secondary" onclick="waterImportSeed()">📥 استيراد بيانات الإكسل (' + window.WATER_SEED.length + " حركة)</button>" : "") +
            "</div>";

        var cards = rows.map(function (r, i) {
            var short = r.required > 0 && r.shortage > 0;
            var badge = r.required <= 0 ? '<span class="water-badge none">لم تُحدَّد الكمية المطلوبة</span>'
                : (short ? '<span class="water-badge short">ناقص ' + fmt(r.shortage) + " " + esc(r.unit) + "</span>" : '<span class="water-badge ok">مكتمل</span>');
            var rate = r.dailyRate !== null ? fmt(r.dailyRate) + " " + esc(r.unit) + "/يوم" : "—";
            var left = r.daysLeft !== null ? fmt(r.daysLeft) + " يوم" : "—";
            return '<div class="water-card' + (short ? " is-short" : "") + '">' +
                '<div class="water-card-name">' + esc(r.name) + "</div>" +
                '<div class="water-stock">' + fmt(r.stock) + " <small>" + esc(r.unit) + " متوفر</small></div>" + badge +
                '<div class="water-req"><label>المطلوب فعلياً:</label><input type="number" min="0" step="any" value="' + (r.required || "") + '" placeholder="0" onchange="waterSetRequired(' + i + ', this.value)"> ' + esc(r.unit) + "</div>" +
                '<div class="water-grid2">' +
                "<span>المشتريات: <b>" + fmt(r.purchased) + "</b></span><span>المصروف: <b>" + fmt(r.used) + "</b></span>" +
                "<span>آخر شراء: <b>" + fd(r.lastPurchaseDate) + "</b></span><span>الكمية: <b>" + fmt(r.lastPurchaseQty) + "</b></span>" +
                "<span>آخر سعر مفرد: <b>" + fmt(r.lastUnitPrice) + "</b></span><span>إجمالي الشراء: <b>" + fmt(r.spent) + "</b></span>" +
                (c.trackRate ? "<span>الصرف اليومي: <b>" + rate + "</b></span><span>تكفي لـ: <b>" + left + "</b></span>" : "") +
                "</div></div>";
        }).join("");

        host.innerHTML = '<div class="water-tabs">' + tabs + "</div>" + actions +
            '<div class="water-cards">' + (cards || '<p class="water-muted">لا توجد نوعيات. أضفها من «النوعيات والكمية المطلوبة».</p>') + "</div>" +
            '<h3 class="water-h">سجل الحركات</h3>' + entriesTable(entries) +
            (c.trackRate ? '<p class="water-muted">الصرف اليومي مُقدَّر من الفاصل بين الشراءات (كمية الشراء السابق ÷ الأيام حتى الشراء التالي، متوسط آخر 3 فواصل).</p>' : "");
    }

    function entriesTable(entries) {
        if (!entries.length) return '<p class="water-muted">لا توجد حركات بعد.</p>';
        var sorted = entries.slice().sort(function (a, b) {
            var da = a.date || "", db = b.date || "";
            return da < db ? 1 : da > db ? -1 : 0;
        });
        var totalSpent = 0, totalTransport = 0;
        var trs = sorted.map(function (e) {
            var isP = e.kind === "purchase";
            var t = W.findType(typesOf(e.category), e.type) || {};
            var unit = t.unit || "عدد";
            var qtyTxt, detail = "";
            if (isP) {
                qtyTxt = fmt(e.qty) + (e.sizeL ? " × " + fmt(e.sizeL) + " لتر" : "");
                totalSpent += W.purchaseTotal(e); totalTransport += Number(e.transport) || 0;
                detail = esc(e.supplier || "");
            } else if (e.ml !== undefined && e.ml !== null && e.ml !== "") {
                qtyTxt = fmt(e.ml) + " مل";
                var conc = W.concentration(e.ml, e.roLiters);
                detail = (e.roLiters ? "ماء RO: " + fmt(e.roLiters) + " لتر" : "") + (conc !== null ? " · التركيز " + fmt(conc) + " مل/لتر" : "");
            } else {
                qtyTxt = fmt(e.qty) + " " + esc(unit);
                detail = esc([e.section, e.condition ? "الحالة: " + e.condition : ""].filter(Boolean).join(" · "));
            }
            return "<tr><td>" + fd(e.date) + '</td><td class="' + (isP ? "water-kind-p" : "water-kind-u") + '">' + (isP ? "شراء" : esc(cat().usageLabel)) + "</td>" +
                '<td class="wrap">' + esc(e.type) + "</td><td>" + qtyTxt + "</td>" +
                "<td>" + (isP ? fmt(e.unitPrice) : "—") + "</td><td>" + (isP ? fmt(W.purchaseTotal(e)) : "—") + "</td><td>" + (isP ? fmt(e.transport) : "—") + "</td>" +
                '<td class="wrap">' + detail + '</td><td class="wrap">' + esc(e.notes || "") + "</td>" +
                '<td><button type="button" class="water-del" title="حذف" onclick="waterDeleteEntry(\'' + esc(e.id) + '\')">🗑</button></td></tr>';
        }).join("");
        return '<div class="water-wrap"><table class="water-table"><thead><tr><th>التاريخ</th><th>الحركة</th><th>النوعية</th><th>العدد / الكمية</th><th>سعر المفرد</th><th>السعر الكلي</th><th>أجور النقل</th><th>المجهز / التفاصيل</th><th>ملاحظات</th><th></th></tr></thead><tbody>' +
            trs + "</tbody></table></div>" +
            '<div class="water-total">مجموع المشتريات: <b>' + fmt(totalSpent) + "</b> · مجموع أجور النقل: <b>" + fmt(totalTransport) + "</b></div>";
    }

    // ---------- النوافذ ----------
    function openModal(title, bodyHtml, footHtml) {
        closeModal();
        var o = document.createElement("div");
        o.id = "waterxOverlay"; o.className = "waterx-overlay";
        o.addEventListener("click", function (e) { if (e.target === o) closeModal(); });
        o.innerHTML = '<div class="waterx-modal" role="dialog" aria-modal="true"><div class="waterx-head"><span>' + esc(title) + '</span><button type="button" class="waterx-close" aria-label="إغلاق" onclick="waterCloseModal()">✕</button></div><div class="waterx-body">' + bodyHtml + '</div><div class="waterx-foot">' + footHtml + "</div></div>";
        document.body.appendChild(o);
    }
    function closeModal() { var o = document.getElementById("waterxOverlay"); if (o) o.remove(); }
    window.waterCloseModal = closeModal;

    function $(id) { return document.getElementById(id); }
    function val(id) { var el = $(id); return el ? el.value.trim() : ""; }

    var formKind = "purchase";

    window.waterOpenForm = function (kind) {
        if (!guard(function () { window.waterOpenForm(kind); })) return;
        formKind = kind;
        var c = cat(), types = typesOf(state.cat);
        var typeOpts = types.map(function (t, i) { return '<option value="' + i + '">' + esc(t.name) + "</option>"; }).join("") + '<option value="new">➕ نوعية جديدة…</option>';
        var html = '<div class="waterx-row"><label>التاريخ</label><input type="date" id="wxDate" value="' + todayISO() + '"></div>' +
            '<div class="waterx-row"><label>النوعية</label><select id="wxType" onchange="waterOnTypeChange()">' + typeOpts + "</select></div>" +
            '<div id="wxNewType" hidden><div class="waterx-two"><div class="waterx-row"><label>اسم النوعية الجديدة</label><input type="text" id="wxNewName" placeholder="مثال: فلتر 20 بوصة"></div>' +
            '<div class="waterx-row"><label>الوحدة</label><select id="wxNewUnit"><option value="عدد">عدد</option><option value="لتر">لتر</option></select></div></div></div>';
        if (kind === "purchase") {
            html += '<div class="waterx-two"><div class="waterx-row"><label>العدد</label><input type="number" id="wxQty" min="0" step="any" oninput="waterOnPriceInput()"></div>' +
                '<div class="waterx-row" id="wxSizeRow" hidden><label>حجم الوحدة (لتر)</label><input type="number" id="wxSize" min="0" step="any"></div></div>' +
                '<div class="waterx-two"><div class="waterx-row"><label>سعر المفرد</label><input type="number" id="wxPrice" min="0" step="any" oninput="waterOnPriceInput()"></div>' +
                '<div class="waterx-row"><label>السعر الكلي</label><input type="number" id="wxTotal" min="0" step="any" oninput="this.dataset.manual=1"></div></div>' +
                '<div class="waterx-two"><div class="waterx-row"><label>أجور النقل</label><input type="number" id="wxTransport" min="0" step="any"></div>' +
                '<div class="waterx-row"><label>المجهز</label><input type="text" id="wxSupplier"></div></div>';
        } else if (state.cat === "additives") {
            html += '<div class="waterx-two"><div class="waterx-row"><label>الكمية المستخدمة (مل)</label><input type="number" id="wxMl" min="0" step="any" oninput="waterOnPriceInput()"></div>' +
                '<div class="waterx-row"><label>ماء RO (لتر)</label><input type="number" id="wxRo" min="0" step="any" oninput="waterOnPriceInput()"></div></div>' +
                '<p class="waterx-hint" id="wxConc"></p>';
        } else {
            html += '<div class="waterx-row"><label id="wxQtyLabel">الكمية</label><input type="number" id="wxQty" min="0" step="any"></div>';
            if (state.cat === "filters") {
                var secs = {};
                entriesOf("filters").forEach(function (e) { if (e.section) secs[e.section] = 1; });
                html += '<div class="waterx-row"><label>القسم / المكان</label><input type="text" id="wxSection" list="wxSecList" placeholder="مثال: فلاتر مطبخ"><datalist id="wxSecList">' +
                    Object.keys(secs).map(function (s) { return '<option value="' + esc(s) + '">'; }).join("") + "</datalist></div>" +
                    '<div class="waterx-row"><label>حالة الفلتر أثناء التبديل</label><select id="wxCond"><option value="">—</option>' +
                    W.CONDITIONS.map(function (x) { return "<option>" + esc(x) + "</option>"; }).join("") + "</select></div>";
            }
        }
        html += '<div class="waterx-row"><label>ملاحظات</label><textarea id="wxNotes" rows="2"></textarea></div>';
        openModal((kind === "purchase" ? "إضافة شراء — " : "تسجيل " + c.usageLabel + " — ") + c.name, html,
            '<button type="button" onclick="waterSaveEntry()">حفظ</button><button type="button" class="is-secondary" onclick="waterCloseModal()">إلغاء</button>');
        window.waterOnTypeChange();
    };

    function selectedType() {
        var v = $("wxType").value;
        if (v === "new") return null;
        return typesOf(state.cat)[Number(v)] || null;
    }

    window.waterOnTypeChange = function () {
        var isNew = $("wxType").value === "new";
        $("wxNewType").hidden = !isNew;
        var t = selectedType();
        var unit = isNew ? ($("wxNewUnit") ? $("wxNewUnit").value : "عدد") : (t ? t.unit : "عدد");
        var size = $("wxSizeRow"); if (size) size.hidden = !(unit === "لتر");
        var ql = $("wxQtyLabel"); if (ql) ql.textContent = "الكمية (" + unit + ")";
        var nu = $("wxNewUnit"); if (nu && !nu.dataset.bound) { nu.dataset.bound = 1; nu.addEventListener("change", window.waterOnTypeChange); }
    };

    window.waterOnPriceInput = function () {
        var tot = $("wxTotal");
        if (tot && !tot.dataset.manual) {
            var q = parseFloat(val("wxQty")), p = parseFloat(val("wxPrice"));
            tot.value = (isFinite(q) && isFinite(p)) ? String(Math.round(q * p * 100) / 100) : "";
        }
        var conc = $("wxConc");
        if (conc) {
            var c = W.concentration(val("wxMl"), val("wxRo"));
            conc.textContent = c !== null ? "التركيز: " + fmt(c) + " مل/لتر" : "";
        }
    };

    window.waterSaveEntry = async function () {
        if (!guard(function () { window.waterSaveEntry(); })) return;
        var types = typesOf(state.cat);
        var typeName, newType = null;
        if ($("wxType").value === "new") {
            typeName = val("wxNewName");
            if (!typeName) return msg("اكتب اسم النوعية الجديدة", "error");
            if (W.findType(types, typeName)) return msg("هذه النوعية موجودة مسبقاً", "error");
            newType = { name: typeName, unit: val("wxNewUnit") || "عدد", required: 0 };
        } else { typeName = selectedType().name; }

        var date = val("wxDate");
        if (!date) return msg("اختر التاريخ", "error");
        var e = { category: state.cat, kind: formKind, type: typeName, date: date, notes: val("wxNotes") || null };
        var n = function (id) { var v = parseFloat(val(id)); return isFinite(v) ? v : null; };

        if (formKind === "purchase") {
            e.qty = n("wxQty");
            if (!(e.qty > 0)) return msg("أدخل العدد", "error");
            e.sizeL = n("wxSize"); e.unitPrice = n("wxPrice"); e.totalPrice = n("wxTotal");
            if (e.totalPrice === null && e.unitPrice !== null) e.totalPrice = Math.round(e.qty * e.unitPrice * 100) / 100;
            e.transport = n("wxTransport"); e.supplier = val("wxSupplier") || null;
        } else if (state.cat === "additives") {
            e.ml = n("wxMl");
            if (!(e.ml > 0)) return msg("أدخل الكمية بالمل", "error");
            e.roLiters = n("wxRo");
        } else {
            e.qty = n("wxQty");
            if (!(e.qty > 0)) return msg("أدخل الكمية", "error");
            if (state.cat === "filters") { e.section = val("wxSection") || null; e.condition = val("wxCond") || null; }
        }
        Object.keys(e).forEach(function (k) { if (e[k] === null) delete e[k]; });

        var api = await fsApi(); if (!api) return;
        try {
            if (newType) {
                var list = clone(state.options[state.cat] || W.DEFAULT_OPTIONS[state.cat] || []);
                list.push(newType);
                if (!(await saveOptions(state.cat, list))) return;
            }
            e.createdBy = userName(); e.createdAt = api.fs.serverTimestamp();
            var ref = await api.fs.addDoc(api.fs.collection(api.db, ENTRIES), e);
            state.entries.push(Object.assign({ id: ref.id }, e, { createdAt: null }));
            closeModal(); renderWater(); msg("تم الحفظ");
        } catch (err) { console.error(err); msg("تعذر الحفظ (تحقق من تسجيل الدخول وقواعد Firestore)", "error"); }
    };

    window.waterDeleteEntry = async function (id) {
        if (!guard(function () { window.waterDeleteEntry(id); })) return;
        if (!confirm("حذف هذه الحركة نهائياً؟")) return;
        var api = await fsApi(); if (!api) return;
        try {
            await api.fs.deleteDoc(api.fs.doc(api.db, ENTRIES, id));
            state.entries = state.entries.filter(function (e) { return e.id !== id; });
            renderWater(); msg("تم الحذف");
        } catch (err) { console.error(err); msg("تعذر الحذف", "error"); }
    };

    // ---------- النوعيات والكمية المطلوبة ----------
    window.waterSetRequired = async function (idx, value) {
        if (!guard(function () { window.waterSetRequired(idx, value); })) { renderWater(); return; }
        var types = typesOf(state.cat);
        if (!types[idx]) return;
        var v = parseFloat(value);
        types[idx].required = isFinite(v) && v > 0 ? v : 0;
        if (await saveOptions(state.cat, types)) msg("تم حفظ الكمية المطلوبة");
        renderWater();
    };

    function typeRowHtml(t, locked) {
        return '<div class="waterx-type-row"><input type="text" class="wt-name" value="' + esc(t.name) + '"' + (locked ? " readonly" : ' placeholder="اسم النوعية"') + ">" +
            '<select class="wt-unit"' + (locked ? " disabled" : "") + '><option value="عدد"' + (t.unit === "عدد" ? " selected" : "") + '>عدد</option><option value="لتر"' + (t.unit === "لتر" ? " selected" : "") + ">لتر</option></select>" +
            '<input type="number" class="wt-req" min="0" step="any" value="' + (t.required || "") + '" placeholder="المطلوب">' +
            (locked ? "<span></span>" : '<button type="button" title="حذف" onclick="this.parentNode.remove()">🗑</button>') + "</div>";
    }

    window.waterOpenTypes = function () {
        if (!guard(function () { window.waterOpenTypes(); })) return;
        var types = typesOf(state.cat);
        var html = '<p class="waterx-hint">النوعيات المتاحة لهذه الفئة، مع الكمية المطلوبة فعلياً لكل نوعية. اسم النوعية المسجَّلة لا يُعدَّل حتى لا تنفصل عن حركاتها.</p>' +
            '<div class="waterx-type-row waterx-hint"><span>النوعية</span><span>الوحدة</span><span>المطلوب</span><span></span></div>' +
            '<div id="wtList">' + types.map(function (t) { return typeRowHtml(t, true); }).join("") + "</div>" +
            '<button type="button" class="water-btn is-secondary" onclick="waterAddTypeRow()">＋ نوعية جديدة</button>';
        openModal("النوعيات المتاحة — " + cat().name, html,
            '<button type="button" onclick="waterSaveTypes()">حفظ</button><button type="button" class="is-secondary" onclick="waterCloseModal()">إلغاء</button>');
    };
    window.waterAddTypeRow = function () { $("wtList").insertAdjacentHTML("beforeend", typeRowHtml({ name: "", unit: "عدد", required: 0 }, false)); };

    window.waterSaveTypes = async function () {
        if (!guard(function () { window.waterSaveTypes(); })) return;
        var list = [], seen = {}, bad = false;
        document.querySelectorAll("#wtList .waterx-type-row").forEach(function (row) {
            var name = row.querySelector(".wt-name").value.trim();
            if (!name) return;
            if (seen[name]) { bad = true; return; }
            seen[name] = 1;
            var r = parseFloat(row.querySelector(".wt-req").value);
            list.push({ name: name, unit: row.querySelector(".wt-unit").value, required: isFinite(r) && r > 0 ? r : 0 });
        });
        if (bad) return msg("يوجد اسم نوعية مكرر", "error");
        // لا نسمح بحذف نوعية لها حركات
        var removed = typesOf(state.cat).filter(function (t) { return !seen[t.name] && entriesOf(state.cat).some(function (e) { return e.type === t.name; }); });
        if (removed.length) return msg("لا يمكن حذف نوعية لها حركات: " + removed[0].name, "error");
        if (await saveOptions(state.cat, list)) { closeModal(); renderWater(); msg("تم حفظ النوعيات"); }
    };

    // ---------- استيراد بيانات الإكسل ----------
    window.waterImportSeed = async function () {
        if (!guard(function () { window.waterImportSeed(); })) return;
        if (!window.WATER_SEED || !confirm("استيراد " + window.WATER_SEED.length + " حركة من ملف الإكسل؟ (آمن للتكرار: لا تتكرر الحركات)")) return;
        var api = await fsApi(); if (!api) return;
        try {
            var batch = api.fs.writeBatch(api.db);
            window.WATER_SEED.forEach(function (e) {
                var data = Object.assign({}, e); delete data.id;
                data.createdBy = "استيراد الإكسل"; data.createdAt = api.fs.serverTimestamp();
                batch.set(api.fs.doc(api.db, ENTRIES, e.id), data);
            });
            W.CATEGORIES.forEach(function (k) {
                if (!state.options[k.id]) batch.set(api.fs.doc(api.db, OPTIONS, k.id), { types: W.DEFAULT_OPTIONS[k.id], updatedAt: api.fs.serverTimestamp() });
            });
            await batch.commit();
            state.loaded = false; await loadAll(); renderWater();
            msg("تم استيراد البيانات");
        } catch (err) { console.error(err); msg("تعذر الاستيراد (تحقق من تسجيل الدخول وقواعد Firestore)", "error"); }
    };
})();
