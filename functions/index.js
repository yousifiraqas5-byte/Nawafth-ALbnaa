// ============================================================
// شركة نوافذ البناء - Cloud Functions
// مسؤولة عن إرسال الإشعارات (Push) إلى أجهزة الموبايل
// عندما يتم إنشاء إشعار جديد في مجموعة notifications
//
// لرفع هذه الدوال إلى Firebase:
//   1) firebase login
//   2) firebase init functions  (اختر المشروع nawafth-albnaa)
//   3) cd functions && npm install
//   4) npm run deploy
// ============================================================

const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");
const { getAuth } = require("firebase-admin/auth");
const { onCall, HttpsError } = require("firebase-functions/v2/https");

initializeApp();

const db = getFirestore();
const messaging = getMessaging();
const MAX_TOKENS_PER_REQUEST = 500;

function getStringValue(value, fallback) {
    if (typeof value !== "string") {
        return fallback;
    }

    const trimmed = value.trim();
    return trimmed || fallback;
}

function getRegisteredTokens(snapshot) {
    const seen = new Set();

    return snapshot.docs.flatMap((document) => {
        const data = document.data() || {};
        const token = getStringValue(data.token, document.id).trim();

        if (
            !token ||
            token.length <= 20 ||
            token.length > 1000 ||
            seen.has(token)
        ) {
            return [];
        }

        seen.add(token);
        return [{ id: document.id, token }];
    });
}

function getChunks(items, size) {
    const chunks = [];

    for (let index = 0; index < items.length; index += size) {
        chunks.push(items.slice(index, index + size));
    }

    return chunks;
}

exports.sendNotificationToDevices = onDocumentCreated(
    "notifications/{notificationId}",
    async (event) => {
        if (!event.data) {
            console.warn("تم تجاهل حدث إشعار بدون بيانات");
            return;
        }

        const data = event.data.data() || {};
        const title = getStringValue(data.title, "إشعار جديد");
        const body = getStringValue(data.body, "تحديث جديد في تطبيق شركة نوافذ البناء");
        const notificationType = getStringValue(data.type, "general");
        const notificationId = event.params?.notificationId || "";

        // منع التكرار: Cloud Functions تضمن التنفيذ «مرة واحدة على الأقل» وقد تعيد نفس الحدث،
        // لذلك نسجّل معرّف الحدث (event.id) بـ create() الذي يفشل إن كان موجوداً.
        // الإعادة لنفس الحدث تتوقف هنا ولا يُرسل Push ثانية. لا يُحذف أي إشعار قديم.
        try {
            await db.collection("pushDeliveries").doc(event.id).create({
                notificationId: notificationId,
                createdAt: new Date()
            });
        } catch (guardError) {
            if (guardError && (guardError.code === 6 || /already exists/i.test(String(guardError.message)))) {
                console.log("تم تجاهل إعادة تنفيذ لنفس الحدث:", event.id);
                return;
            }
            throw guardError;
        }

        const tokensSnapshot = await db
            .collection("notificationTokens")
            .get();

        const registrations = getRegisteredTokens(tokensSnapshot);

        if (registrations.length === 0) {
            console.log("لا توجد أجهزة مسجلة للاشعارات حالياً");
            return;
        }

        let successCount = 0;
        let failureCount = 0;
        const invalidDocumentIds = [];

        const batches = getChunks(registrations, MAX_TOKENS_PER_REQUEST);

        for (const batch of batches) {
            // رسالة «بيانات فقط» (بدون حقل notification): وإلا يعرض المتصفح إشعاراً تلقائياً
            // ويعرض الـ service worker إشعاراً ثانياً فيصل الإشعار مرتين.
            // العرض يتم مرة واحدة من firebase-messaging-sw.js (وفي الواجهة المفتوحة من onMessage).
            const response = await messaging.sendEachForMulticast({
                data: {
                    title: title,
                    body: body,
                    type: notificationType,
                    notificationId: notificationId
                },
                tokens: batch.map((registration) => registration.token)
            });

            successCount += response.successCount || 0;
            failureCount += response.failureCount || 0;

            if (response.responses && response.responses.length) {
                response.responses.forEach((result, index) => {
                    if (result.success) {
                        return;
                    }

                    const reason = result.error && result.error.code;

                    if (
                        reason === "messaging/registration-token-not-registered" ||
                        reason === "messaging/invalid-registration-token"
                    ) {
                        const registration = batch[index];

                        if (registration) {
                            invalidDocumentIds.push(registration.id);
                        }
                    }
                });
            }
        }

        if (invalidDocumentIds.length) {
            await Promise.all(
                invalidDocumentIds.map((documentId) =>
                    db.collection("notificationTokens")
                        .doc(documentId)
                        .delete()
                )
            );
        }

        console.log(
            "تم إرسال الإشعارات:",
            JSON.stringify({
                notificationId: notificationId,
                registeredDevices: registrations.length,
                successCount: successCount,
                failureCount: failureCount,
                removedInvalidTokens: invalidDocumentIds.length
            })
        );
    }
);


// ============================================================
// مزامنة المستخدمين المسجّلين في Firebase Authentication إلى مجموعة users
// (يستدعيها المدير فقط من شاشة «إدارة الصلاحيات» بزر المزامنة).
// الغرض: ظهور كل الحسابات المسجّلة حتى التي لم تفتح التطبيق بعد.
// - لا تنشئ حسابات، ولا تعدّل الصلاحيات، ولا تحذف شيئاً.
// - تستخدم merge فلا تمسح بيانات موجودة.
// ============================================================
const ADMIN_EMAILS = ["yousif.altaee9@gmail.com"];

exports.syncAuthUsers = onCall(async (request) => {
    const email = request.auth && request.auth.token && request.auth.token.email;

    if (!request.auth || !email || !ADMIN_EMAILS.includes(String(email).toLowerCase())) {
        throw new HttpsError("permission-denied", "هذه العملية للمدير فقط");
    }

    let synced = 0;
    let pageToken = undefined;

    do {
        const page = await getAuth().listUsers(1000, pageToken);
        const batch = db.batch();

        page.users.forEach((user) => {
            const ref = db.collection("users").doc(user.uid);
            batch.set(ref, {
                uid: user.uid,
                email: user.email || "",
                displayName: user.displayName || "",
                status: user.disabled ? "disabled" : "active",
                createdAt: user.metadata && user.metadata.creationTime ? new Date(user.metadata.creationTime) : null,
                lastSignInAt: user.metadata && user.metadata.lastSignInTime ? new Date(user.metadata.lastSignInTime) : null
            }, { merge: true });
        });

        await batch.commit();
        synced += page.users.length;
        pageToken = page.pageToken;
    } while (pageToken);

    console.log("تمت مزامنة المستخدمين:", synced);
    return { ok: true, synced: synced };
});
