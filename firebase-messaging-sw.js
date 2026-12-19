// ============================================================
// شركة نوافذ البناء
// Firebase Messaging Service Worker
// مسؤول عن استقبال الإشعارات عندما يكون التطبيق في الخلفية
// ============================================================

importScripts("https://www.gstatic.com/firebasejs/12.19.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/12.19.0/firebase-messaging-compat.js");

firebase.initializeApp({
    apiKey: "AIzaSyBFvj67nyPbUgze8WJ4MxEMA4Ncj8tQ-z8",
    authDomain: "nawafth-albnaa.firebaseapp.com",
    projectId: "nawafth-albnaa",
    storageBucket: "nawafth-albnaa.firebasestorage.app",
    messagingSenderId: "627282438766",
    appId: "1:627282438766:web:d9ac1f126b9b2252aa547f",
    measurementId: "G-QC9ZTEQHGH"
});

const messaging = firebase.messaging();

// استقبال الإشعار في الخلفية وعرضه
messaging.onBackgroundMessage(function (payload) {
    console.log("تم استلام إشعار في الخلفية:", payload);

    // الإرسال الآن «بيانات فقط» (data.title / data.body) كي لا يظهر الإشعار مرتين
    const n = payload.notification || {};
    const d = payload.data || {};

    const title = n.title || d.title || "شركة نوافذ البناء";

    const body = n.body || d.body || "تحديث جديد في تطبيق الشركة";

    // بيانات إضافية (مثل faultId للأجهزة الطبية) تُحفظ مع الإشعار
    // لاستخدامها عند الضغط عليه لفتح العنصر الصحيح مباشرة.
    const options = {
        body: body,
        icon: "icon.png",
        badge: "icon.png",
        vibrate: [200, 100, 200],
        dir: "rtl",
        lang: "ar",
        data: payload.data || {}
    };

    // منع التكرار: إن وصل الإشعار نفسه من أكثر من مُرسِل (Cloud Function و Worker مثلاً)
    // أو أُعيد إرساله، يُعرض مرة واحدة فقط. المفتاح = نص الإشعار، والنافذة 20 ثانية.
    const key = "n-" + hashText(title + "|" + body);
    options.tag = key;
    options.renotify = false;
    options.data = Object.assign({}, options.data, { _shownAt: Date.now() });

    // نُرجع الوعد حتى يبقى الـ service worker حياً إلى أن يُعرض الإشعار
    return (
        self.registration.getNotifications({ tag: key }).then(function (existing) {
            const recent = existing.some(function (n) {
                const t = n.data && n.data._shownAt;
                return t && Date.now() - t < 20000;
            });
            if (recent) {
                console.log("تم تجاهل إشعار مكرر:", title);
                return;
            }
            return self.registration.showNotification(title, options);
        })
    );
});

function hashText(text) {
    let h = 0;
    for (let i = 0; i < text.length; i++) {
        h = (h * 31 + text.charCodeAt(i)) | 0;
    }
    return String(h >>> 0);
}


// عند الضغط على الإشعار: فتح التطبيق، وإن كان مرتبطًا بعطل جهاز طبي
// (faultId ضمن data) يُفتح العطل الصحيح مباشرة — إما عبر رسالة إلى
// تبويب مفتوح أصلاً، أو عبر رابط يحمل faultId عند فتح تبويب جديد.
self.addEventListener("notificationclick", function (event) {
    event.notification.close();

    const data = event.notification.data || {};
    const faultId = data.faultId || null;

    const page = data.page || (faultId ? null : data.type) || null;

    const targetPath = faultId
        ? "index.html?openMedical=1&faultId=" + encodeURIComponent(faultId)
        : (page ? "index.html?openPage=" + encodeURIComponent(page) : "index.html");

    event.waitUntil(
        clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (clientList) {
            for (var i = 0; i < clientList.length; i++) {
                var client = clientList[i];
                if ("focus" in client) {
                    if (faultId && "postMessage" in client) {
                        client.postMessage({ type: "OPEN_MEDICAL_FAULT", faultId: faultId });
                    }
                    if (!faultId && page && "postMessage" in client) {
                        client.postMessage({ type: "OPEN_PAGE", page: page });
                    }
                    return client.focus();
                }
            }
            return clients.openWindow(targetPath);
        })
    );
});