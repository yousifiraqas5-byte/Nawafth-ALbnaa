// ============================================================
// جدول توريد الكاز: سجل الحمولات الواصلة وتوزيع كل حمولة على الخزانات
// fuelDeliveries/{auto}: { date: "YYYY-MM-DD", driver, tanks: { [tankId]: لتر },
//                          totalL, createdAt, createdBy, updatedAt, updatedBy }
// هذا الجدول سجل توريد فقط؛ لا يغيّر قراءات الخزانات (القراءات تُدخل بالقياس).
// ============================================================

const FUEL_DELIVERIES_COLLECTION = "fuelDeliveries";
const FUEL_DELIVERIES_LIMIT = 1000;
const FUEL_DELIVERY_MAX_L = 1000000;
// ترتيب أعمدة الخزانات (من اليمين إلى اليسار) كما في الجدول الورقي
const FUEL_DELIVERY_COLUMNS = ["tank1", "tank2", "tank3", "complexGenerator", "boiler1", "boiler2", "hospitalGenerator"];

let fuelDeliveries = [];
let fuelDeliveriesLoaded = false;
let fuelDeliveriesFailed = false;
let fuelDeliveriesLoading = false;
let fuelDlEditingId = null;
let fuelDlSaving = false;

function fuelDlColumns() {
    return FUEL_DELIVERY_COLUMNS.map(fuelFindDef).filter(Boolean);
}

function fuelTodayString() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function fuelDlDateText(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
    return m ? m[3] + "/" + m[2] + "/" + m[1] : "—";
}

function openFuelDeliveries() {
    renderFuelDeliveries();
    getFuelDeliveries();
}

async function getFuelDeliveries(force) {
    if (fuelDeliveriesLoading) return;
    if (!force && fuelDeliveriesLoaded) return;
    const db = getFirestoreDB();
    if (!db) return;

    fuelDeliveriesLoading = true;
    try {
        const fs = await import(FUEL_FIRESTORE_URL);
        const q = fs.query(
            fs.collection(db, FUEL_DELIVERIES_COLLECTION),
            fs.orderBy("date", "asc"),
            fs.limit(FUEL_DELIVERIES_LIMIT)
        );
        const snap = await fs.getDocs(q);
        const rows = [];
        snap.forEach(function (d) { rows.push(Object.assign({ id: d.id }, d.data())); });
        fuelDeliveries = rows;
        fuelDeliveriesLoaded = true;
        fuelDeliveriesFailed = false;
    } catch (error) {
        console.error("تعذر تحميل جدول توريد الكاز:", error);
        fuelDeliveriesFailed = true;
    } finally {
        fuelDeliveriesLoading = false;
    }
    renderFuelDeliveries();
}

// نموذج الإضافة يُبنى مرة واحدة حتى لا تضيع القيم المكتوبة عند إعادة الرسم
function buildFuelDlForm() {
    const box = document.getElementById("fuelDlForm");
    if (!box || box.childElementCount) return;
    const inputs = fuelDlColumns().map(function (def) {
        const note = fuelTankFullName(def).replace(def.name, "").replace(/^[\s—-]+/, "");
        return '<label><span>' + escapeHTML(def.name) + ' <span class="fuel-muted">' + (note ? escapeHTML(note) + ' · ' : '') + formatFuelNumber(def.nominalL) + ' لتر</span></span>' +
            '<input type="text" inputmode="decimal" autocomplete="off" id="fuelDlQty_' + def.id + '" placeholder="0" oninput="updateFuelDlTotal()">' +
            '</label>';
    }).join("");
    box.innerHTML =
        '<div class="fuel-panel">' +
            '<h4 class="fuel-dl-form-title" id="fuelDlFormTitle">إضافة حمولة جديدة</h4>' +
            '<div class="fuel-dl-form-top">' +
                '<label>التاريخ<input type="date" id="fuelDlDate"></label>' +
                '<label>اسم السائق<input type="text" id="fuelDlDriver" maxlength="80" autocomplete="off" placeholder="مثال: السيد/تنكر"></label>' +
            '</div>' +
            '<div class="fuel-muted">الكمية الواصلة لكل خزان (لتر) — اترك الخزانات التي لم تستلم فارغة:</div>' +
            '<div class="fuel-dl-qty-grid">' + inputs + '</div>' +
            '<div class="fuel-dl-total">الكمية الواصلة (المجموع): <strong id="fuelDlTotal">0</strong> لتر</div>' +
            '<div class="fuel-dl-actions">' +
                '<button type="button" class="fuel-btn" id="fuelDlSave" onclick="saveFuelDelivery()">حفظ الحمولة</button>' +
                '<button type="button" class="fuel-btn is-secondary" id="fuelDlCancel" onclick="resetFuelDlForm()" hidden>إلغاء التعديل</button>' +
            '</div>' +
        '</div>';
    resetFuelDlForm();
}

function resetFuelDlForm() {
    fuelDlEditingId = null;
    const date = document.getElementById("fuelDlDate");
    if (date) date.value = fuelTodayString();
    const driver = document.getElementById("fuelDlDriver");
    if (driver) driver.value = "";
    fuelDlColumns().forEach(function (def) {
        const el = document.getElementById("fuelDlQty_" + def.id);
        if (el) el.value = "";
    });
    const title = document.getElementById("fuelDlFormTitle");
    if (title) title.textContent = "إضافة حمولة جديدة";
    const save = document.getElementById("fuelDlSave");
    if (save) save.textContent = "حفظ الحمولة";
    const cancel = document.getElementById("fuelDlCancel");
    if (cancel) cancel.hidden = true;
    updateFuelDlTotal();
}

// قراءة قيم النموذج مع التحقق (null عند وجود خطأ بعد إظهار الرسالة)
function readFuelDlForm() {
    const date = (document.getElementById("fuelDlDate") || {}).value || "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        showMessage("اختر تاريخ الحمولة", "error");
        return null;
    }
    const driver = ((document.getElementById("fuelDlDriver") || {}).value || "").trim().slice(0, 80);
    const tanks = {};
    let total = 0;
    for (const def of fuelDlColumns()) {
        const raw = ((document.getElementById("fuelDlQty_" + def.id) || {}).value || "").trim();
        if (raw === "") continue;
        const p = FuelCalc.parseInput(raw);
        if (!p.ok) {
            showMessage("كمية " + def.name + ": " + p.error, "error");
            return null;
        }
        if (p.value > FUEL_DELIVERY_MAX_L) {
            showMessage("كمية " + def.name + " كبيرة جداً، تحقق من الرقم", "error");
            return null;
        }
        if (p.value > 0) {
            tanks[def.id] = Math.round(p.value * 10) / 10;
            total += tanks[def.id];
        }
    }
    if (!Object.keys(tanks).length) {
        showMessage("أدخل كمية لخزان واحد على الأقل", "error");
        return null;
    }
    return { date: date, driver: driver, tanks: tanks, totalL: Math.round(total * 10) / 10 };
}

function updateFuelDlTotal() {
    const el = document.getElementById("fuelDlTotal");
    if (!el) return;
    let total = 0;
    fuelDlColumns().forEach(function (def) {
        const input = document.getElementById("fuelDlQty_" + def.id);
        if (!input || input.value.trim() === "") return;
        const p = FuelCalc.parseInput(input.value);
        if (p.ok) total += p.value;
    });
    el.textContent = formatFuelNumber(total);
}

async function saveFuelDelivery() {
    if (fuelDlSaving) return;
    if (!requireLoginForWrite(function () { saveFuelDelivery(); }, "fuel", fuelDlEditingId ? "edit" : "add")) return;
    if (!fuelEngineReady()) return;

    const data = readFuelDlForm();
    if (!data) return;
    const db = getFirestoreDB();
    if (!db) return;

    const who = fuelWho();
    const editingId = fuelDlEditingId;
    fuelDlSaving = true;
    const btn = document.getElementById("fuelDlSave");
    if (btn) btn.disabled = true;

    try {
        const fs = await import(FUEL_FIRESTORE_URL);
        if (editingId) {
            await withFuelTimeout(fs.updateDoc(fs.doc(db, FUEL_DELIVERIES_COLLECTION, editingId), Object.assign({}, data, {
                updatedAt: fs.serverTimestamp(), updatedBy: who
            })), FUEL_SAVE_TIMEOUT_MS);
        } else {
            await withFuelTimeout(fs.addDoc(fs.collection(db, FUEL_DELIVERIES_COLLECTION), Object.assign({}, data, {
                createdAt: fs.serverTimestamp(), createdBy: who
            })), FUEL_SAVE_TIMEOUT_MS);
            try { window.ActivityLog.log("fuel", "add", "حمولة كاز جديدة بجدول التوريد"); } catch (x) {}
        }
        showMessage(editingId ? "تم تعديل الحمولة" : "تمت إضافة الحمولة إلى جدول التوريد", "success");
        resetFuelDlForm();
        await getFuelDeliveries(true);
    } catch (error) {
        handleFuelSaveError(error, "حفظ الحمولة");
    } finally {
        fuelDlSaving = false;
        const b = document.getElementById("fuelDlSave");
        if (b) b.disabled = false;
    }
}

function editFuelDelivery(id) {
    if (!requireLoginForWrite(function () { editFuelDelivery(id); }, "fuel", "edit")) return;
    const row = fuelDeliveries.find(function (r) { return r.id === id; });
    if (!row) return;
    buildFuelDlForm();
    fuelDlEditingId = id;
    document.getElementById("fuelDlDate").value = row.date || fuelTodayString();
    document.getElementById("fuelDlDriver").value = row.driver || "";
    fuelDlColumns().forEach(function (def) {
        const el = document.getElementById("fuelDlQty_" + def.id);
        const v = row.tanks && row.tanks[def.id];
        if (el) el.value = typeof v === "number" && v > 0 ? String(v) : "";
    });
    document.getElementById("fuelDlFormTitle").textContent = "تعديل الحمولة";
    document.getElementById("fuelDlSave").textContent = "حفظ التعديل";
    document.getElementById("fuelDlCancel").hidden = false;
    updateFuelDlTotal();
    const form = document.getElementById("fuelDlForm");
    if (form && form.scrollIntoView) form.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function deleteFuelDelivery(id) {
    if (fuelDlSaving) return;
    if (!requireLoginForWrite(function () { deleteFuelDelivery(id); }, "fuel", "delete")) return;
    const row = fuelDeliveries.find(function (r) { return r.id === id; });
    if (!row) return;
    if (!window.confirm("حذف حمولة " + fuelDlDateText(row.date) + " (" + formatFuelNumber(row.totalL) + " لتر)؟ لا يمكن التراجع.")) return;

    const db = getFirestoreDB();
    if (!db) return;
    fuelDlSaving = true;
    try {
        const fs = await import(FUEL_FIRESTORE_URL);
        await withFuelTimeout(fs.deleteDoc(fs.doc(db, FUEL_DELIVERIES_COLLECTION, id)), FUEL_SAVE_TIMEOUT_MS);
        if (fuelDlEditingId === id) resetFuelDlForm();
        showMessage("تم حذف الحمولة", "success");
        await getFuelDeliveries(true);
    } catch (error) {
        handleFuelSaveError(error, "حذف الحمولة");
    } finally {
        fuelDlSaving = false;
    }
}


// ---------- استيراد الجدول الورقي (يظهر للمحرّر فقط والجدول فارغ) ----------
// الحمولات كما في صورة الجدول الورقي. المعرّفات ثابتة (import-01 …) فلا تتكرر لو ضُغط الزر مرتين.
// ملاحظة: التواريخ 3/5 و5/3 و11/5 قُرئت يوم/شهر (5 مارس، 5 مارس، 11 مايو) وتُصحَّح من زر التعديل.
const FUEL_DELIVERIES_IMPORT = [
    ["2025-10-07", "السيد/تانكي", { boiler1: 2000 }],
    ["2025-10-09", "السيد/تانكي", { boiler1: 2000 }],
    ["2025-10-25", "السيد/تانكي", { tank3: 1000, tank2: 500, tank1: 500 }],
    ["2025-11-10", "السيد/تانكي", { complexGenerator: 2000 }],
    ["2025-12-15", "السيد/تانكي", { tank3: 2000 }],
    ["2025-12-16", "السيد/تانكي", { tank2: 1000, tank1: 1000 }],
    ["2025-12-17", "السيد/تانكي", { boiler1: 2000 }],
    ["2025-12-18", "السيد/تانكي", { tank3: 1000, tank2: 500, tank1: 500 }],
    ["2026-01-04", "السيد/تنكر", { boiler1: 4000 }],
    ["2026-01-21", "السيد/تانكي", { boiler1: 2000 }],
    ["2026-01-22", "السيد/تانكي", { boiler1: 2000 }],
    ["2026-02-18", "السيد/تانكي", { tank3: 2000 }],
    ["2026-02-18", "السيد/تانكي", { hospitalGenerator: 2000 }],
    ["2026-02-18", "يحيى/دعلج", { hospitalGenerator: 9250 }],
    ["2026-03-05", "يحيى/دعلج", { hospitalGenerator: 9250 }],
    ["2026-03-05", "السيد/تنكر", { hospitalGenerator: 10000 }],
    ["2026-03-19", "السيد/تنكر", { hospitalGenerator: 10000 }],
    ["2026-03-19", "السيد/تنكر", { complexGenerator: 10000 }],
    ["2026-03-25", "السيد/تنكر", { boiler1: 10000 }],
    ["2026-03-26", "السيد/تنكر", { boiler2: 10000 }],
    ["2026-05-11", "السيد/تنكر", { hospitalGenerator: 3700, boiler1: 6300 }]
];

async function importFuelDeliveries() {
    if (fuelDlSaving) return;
    if (!requireLoginForWrite(function () { importFuelDeliveries(); }, "fuel", "add")) return;
    if (fuelDeliveries.length) { showMessage("الجدول يحتوي بيانات بالفعل، لا حاجة للاستيراد", "error"); return; }
    if (!window.confirm("سيتم إضافة " + FUEL_DELIVERIES_IMPORT.length + " حمولة من الجدول الورقي. متابعة؟")) return;

    const db = getFirestoreDB();
    if (!db) return;
    fuelDlSaving = true;
    try {
        const fs = await import(FUEL_FIRESTORE_URL);
        const who = fuelWho();
        await withFuelTimeout(Promise.all(FUEL_DELIVERIES_IMPORT.map(function (r, i) {
            const total = Object.keys(r[2]).reduce(function (a, k) { return a + r[2][k]; }, 0);
            const id = "import-" + String(i + 1).padStart(2, "0");
            return fs.setDoc(fs.doc(db, FUEL_DELIVERIES_COLLECTION, id), {
                date: r[0], driver: r[1], tanks: r[2], totalL: total,
                source: "paper-table-import", createdAt: fs.serverTimestamp(), createdBy: who
            });
        })), FUEL_SAVE_TIMEOUT_MS * 2);
        showMessage("تم استيراد " + FUEL_DELIVERIES_IMPORT.length + " حمولة من الجدول الورقي", "success");
        await getFuelDeliveries(true);
    } catch (error) {
        handleFuelSaveError(error, "استيراد الحمولات");
    } finally {
        fuelDlSaving = false;
    }
}

function fuelDlSortedRows() {
    function t(r) {
        const d = window.FuelCalc ? FuelCalc.toDate(r.createdAt) : null;
        return d ? d.getTime() : 0;
    }
    return fuelDeliveries.slice().sort(function (a, b) {
        const da = String(a.date || ""), db2 = String(b.date || "");
        return da < db2 ? -1 : da > db2 ? 1 : t(a) - t(b);
    });
}

// على الموبايل: الصف يعرض التاريخ والكمية فقط، والضغط عليه يُظهر الخزانات والسائق والأزرار (على الحاسبة الجدول كامل)
const FUEL_DL_MORE = '<button type="button" class="fuel-dl-more" aria-expanded="false" aria-label="تفاصيل الخزانات"></button>';
function toggleFuelDlRow(event, tr) {
    if (event.target.closest(".fuel-icon-btn")) return;
    const open = tr.classList.toggle("is-open");
    const btn = tr.querySelector(".fuel-dl-more");
    if (btn) btn.setAttribute("aria-expanded", String(open));
}

function renderFuelDeliveries() {
    const box = document.getElementById("fuelDlTable");
    if (!box || !window.FuelCalc) return;
    buildFuelDlForm();

    const canAdd = fuelCan("add"), canUpdate = fuelCan("edit"), canDelete = fuelCan("delete"), canEdit = canUpdate || canDelete;
    const form = document.getElementById("fuelDlForm");
    if (form) form.hidden = !(canAdd || canUpdate);

    if (fuelDeliveriesFailed) {
        box.innerHTML = '<p class="fuel-muted">تعذر تحميل جدول التوريد. إن كان هذا أول استخدام، تأكد من نشر قواعد Firestore المحدّثة (firestore.rules).</p>';
        return;
    }
    if (!fuelDeliveriesLoaded) {
        box.innerHTML = '<p class="fuel-muted">جارٍ تحميل جدول التوريد…</p>';
        return;
    }

    const cols = fuelDlColumns();
    const rows = fuelDlSortedRows();
    const colTotals = {};
    let grand = 0;

    const head =
        '<tr>' +
            '<th rowspan="2">ت</th>' +
            '<th rowspan="2">التاريخ</th>' +
            '<th rowspan="2">الكمية الواصلة<br>(لتر)</th>' +
            '<th colspan="' + cols.length + '">توزيع الحمولة على الخزانات (لتر)</th>' +
            '<th rowspan="2">اسم السائق</th>' +
            (canEdit ? '<th rowspan="2">إجراء</th>' : '') +
        '</tr><tr>' +
            cols.map(function (d) {
                return '<th class="fuel-dl-tankhead" title="' + escapeHTML(fuelTankFullName(d)) + '">' + escapeHTML(d.name) +
                    '<span>' + formatFuelNumber(d.nominalL) + '</span></th>';
            }).join("") +
        '</tr>';

    const body = rows.map(function (r, i) {
        const total = typeof r.totalL === "number" ? r.totalL : 0;
        grand += total;
        const cells = cols.map(function (d) {
            const v = r.tanks && typeof r.tanks[d.id] === "number" ? r.tanks[d.id] : 0;
            if (v > 0) colTotals[d.id] = (colTotals[d.id] || 0) + v;
            return '<td class="fuel-dl-q' + (v > 0 ? '' : ' is-blank') + '" data-label="' + escapeHTML(d.name) + '">' + (v > 0 ? formatFuelNumber(v) : '') + '</td>';
        }).join("");
        return '<tr onclick="toggleFuelDlRow(event, this)">' +
            '<td class="fuel-dl-no">' + (i + 1) + '</td>' +
            '<td class="fuel-dl-date">' + fuelDlDateText(r.date) + '</td>' +
            '<td class="fuel-dl-total-cell">' + formatFuelNumber(total) + FUEL_DL_MORE + '</td>' +
            cells +
            '<td class="fuel-dl-driver">' + escapeHTML(r.driver || "") + '</td>' +
            (canEdit
                ? '<td class="fuel-dl-row-actions">' +
                    (canUpdate ? '<button type="button" class="fuel-icon-btn" title="تعديل" aria-label="تعديل الحمولة" onclick="editFuelDelivery(\'' + r.id + '\')">' + fuelIcon("edit") + '</button>' : '') +
                    (canDelete ? '<button type="button" class="fuel-icon-btn is-danger" title="حذف" aria-label="حذف الحمولة" onclick="deleteFuelDelivery(\'' + r.id + '\')">' + fuelIcon("trash") + '</button>' : '') +
                  '</td>'
                : '') +
        '</tr>';
    }).join("");

    const foot = rows.length
        ? '<tr onclick="toggleFuelDlRow(event, this)"><td colspan="2" class="fuel-dl-date">المجموع</td><td class="fuel-dl-total-cell">' + formatFuelNumber(grand) + FUEL_DL_MORE + '</td>' +
            cols.map(function (d) { return '<td class="fuel-dl-q' + (colTotals[d.id] ? '' : ' is-blank') + '" data-label="' + escapeHTML(d.name) + '">' + (colTotals[d.id] ? formatFuelNumber(colTotals[d.id]) : '') + '</td>'; }).join("") +
            '<td class="is-blank"></td>' + (canEdit ? '<td class="is-blank"></td>' : '') + '</tr>'
        : '';

    box.innerHTML = rows.length
        ? '<div class="fuel-dl-wrap"><table class="fuel-dl-table"><thead>' + head + '</thead><tbody>' + body + '</tbody><tfoot>' + foot + '</tfoot></table></div>' +
          '<p class="fuel-muted">' + rows.length + ' حمولة — إجمالي الواصل ' + formatFuelLiters(grand) + '</p>'
        : '<div class="fuel-dl-wrap"><table class="fuel-dl-table"><thead>' + head + '</thead></table></div>' +
          '<p class="fuel-muted">لا توجد حمولات مسجلة بعد.' + (canAdd ? ' أضف أول حمولة من النموذج أعلاه، أو استورد بيانات الجدول الورقي دفعة واحدة.' : '') + '</p>' +
          (canAdd ? '<button type="button" class="fuel-btn is-quiet" id="fuelDlImport" onclick="importFuelDeliveries()">استيراد بيانات الجدول الورقي (' + FUEL_DELIVERIES_IMPORT.length + ' حمولة)</button>' : '');
}
