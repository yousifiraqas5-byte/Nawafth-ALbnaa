/* firestore-readonly.js — وضع «شوف الموقع مثله» (المدير يشاهد الموقع بصلاحيات حساب آخر).
 * خريطة الاستيراد في أول index.html تضع هذا الملف مكان مكتبة Firestore في هذا الوضع فقط:
 * القراءة كما هي، وكل كتابة مرفوضة من المصدر، حتى لا يُحفظ شيء باسم المدير وهو يشاهد. */
export * from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
let clicked = 0, told = 0;
addEventListener("click", () => { clicked = Date.now(); }, true);
function deny() {
    const n = Date.now();
    if (n - clicked < 4000 && n - told > 3000) { told = n; setTimeout(() => { if (typeof window.showMessage === "function") window.showMessage("وضع المشاهدة: لا يُحفظ أي تغيير.", "error"); }, 60); }
    const e = new Error("view-as: read only"); e.code = "view-as-readonly"; return Promise.reject(e);
}
export const setDoc = deny, addDoc = deny, updateDoc = deny, deleteDoc = deny, runTransaction = deny;
export const writeBatch = () => { const b = { set: () => b, update: () => b, delete: () => b, commit: deny }; return b; };
window.__fsReadonly = true;
