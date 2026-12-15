/**
 * Envoi des notifications push : navigateur (Web Push) et application Android /
 * iOS (Firebase). Un seul endroit décide qui reçoit quoi, dans quelle langue, et
 * garantit qu'une notification ne part qu'une fois.
 *
 * Les textes viennent de client/src/lib/notificationText.mjs, partagé avec
 * l'application.
 */

const webpush = require("web-push");

const DAY_MS = 24 * 60 * 60 * 1000;
// Une ligne plus ancienne n'est plus envoyée : un push en retard n'a pas d'intérêt.
const RECENT_MS = 15 * 60 * 1000;
const MAX_ROWS = 500;
const QUERY_CHUNK = 100;
const SEND_CONCURRENCY = 20;
const SEND_TIMEOUT_MS = 10000;
const FCM_CHUNK = 500;
const DELIVERY_RETENTION_DAYS = 8;
const ANDROID_CHANNEL = "xera1_updates";

// Suivre puis ne plus suivre, encourager puis retirer : un seul push par geste,
// même répété (tant que la trace de l'envoi est conservée).
const ONCE_PER_ACTOR_TYPES = new Set(["follow", "encouragement", "like"]);

// Seuls les services push des navigateurs : sans cette liste, une adresse
// inventée ferait appeler n'importe quel serveur par le nôtre.
const PUSH_HOSTS =
    /^(?:fcm\.googleapis\.com|android\.googleapis\.com|jmt17\.google\.com|(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)+notify\.windows\.com|(?:[a-z0-9-]+\.)*push\.apple\.com)$/i;

function isAllowedPushEndpoint(value) {
    try {
        const url = new URL(String(value || ""));
        return (
            url.protocol === "https:" &&
            !url.port &&
            !url.username &&
            !url.password &&
            PUSH_HOSTS.test(url.hostname) &&
            url.href.length <= 2048
        );
    } catch {
        return false;
    }
}

function chunk(list, size) {
    const parts = [];
    for (let i = 0; i < list.length; i += size) parts.push(list.slice(i, i + size));
    return parts;
}

const unique = (values) => [...new Set(values.filter(Boolean))];

async function mapLimit(list, limit, fn) {
    let next = 0;
    const worker = async () => {
        while (next < list.length) {
            const index = next++;
            await fn(list[index]);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
}

/** La table ou la colonne n'existe pas encore : migration non appliquée. */
function isMissingSchema(error) {
    return (
        ["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205"].includes(error?.code) ||
        /does not exist|schema cache/i.test(String(error?.message || ""))
    );
}

let textsPromise = null;
function loadTexts() {
    textsPromise ??= import("../client/src/lib/notificationText.mjs");
    return textsPromise;
}

function createPushService({
    supabase,
    env = process.env,
    logger = console,
    webPush = webpush,
    nativeMessaging,
    messageGraceMs = 1500,
} = {}) {
    if (!supabase?.from) throw new TypeError("A Supabase client is required for push.");

    // ------------------------------------------------------------ Configuration

    const publicKey = String(env.VAPID_PUBLIC_KEY || "").trim();
    const privateKey = String(env.VAPID_PRIVATE_KEY || "").trim();
    const contact = String(env.PUSH_CONTACT_EMAIL || "hello@xera1.xyz").trim();
    const subject = /^(mailto:|https:)/i.test(contact) ? contact : `mailto:${contact}`;
    let vapidDetails = null;
    if (publicKey && privateKey) {
        try {
            webPush.setVapidDetails(subject, publicKey, privateKey);
            vapidDetails = { subject, publicKey, privateKey };
        } catch (error) {
            logger.warn("[push] clés VAPID refusées :", error?.message || error);
        }
    } else {
        logger.warn(
            "[push] VAPID_PUBLIC_KEY et VAPID_PRIVATE_KEY absentes : les notifications push du navigateur sont désactivées.",
        );
    }

    let messaging = nativeMessaging;
    function getNativeMessaging() {
        if (messaging !== undefined) return messaging;
        messaging = null;
        const { FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY } = env;
        if (!FIREBASE_PROJECT_ID || !FIREBASE_CLIENT_EMAIL || !FIREBASE_PRIVATE_KEY) return messaging;
        try {
            const { initializeApp, cert, getApps } = require("firebase-admin/app");
            const { getMessaging } = require("firebase-admin/messaging");
            const firebaseApp =
                getApps()[0] ||
                initializeApp({
                    credential: cert({
                        projectId: FIREBASE_PROJECT_ID,
                        clientEmail: FIREBASE_CLIENT_EMAIL,
                        privateKey: FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
                    }),
                });
            messaging = getMessaging(firebaseApp);
        } catch (error) {
            logger.warn("[push] Firebase indisponible :", error?.message || error);
        }
        return messaging;
    }

    const isReady = () => Boolean(vapidDetails || getNativeMessaging());

    let schemaWarned = false;
    function warnSchema(error) {
        if (schemaWarned) return;
        schemaWarned = true;
        logger.warn(
            "[push] migration 20261214200100_web_push_notifications.sql à appliquer :",
            error?.message || error,
        );
    }

    // ------------------------------------------------------------ Lectures

    async function selectIn(table, columns, column, values, refine = (query) => query) {
        const rows = [];
        for (const part of chunk(unique(values), QUERY_CHUNK)) {
            const { data, error } = await refine(
                supabase.from(table).select(columns).in(column, part),
            );
            if (error) throw error;
            rows.push(...(data || []));
        }
        return rows;
    }

    async function loadDevices(userIds) {
        const byUser = new Map();
        const add = (userId, device) => {
            if (!byUser.has(userId)) byUser.set(userId, []);
            byUser.get(userId).push(device);
        };
        const settings = (row) => ({
            lang: row.lang === "en" ? "en" : "fr",
            showPreview: row.show_preview !== false,
        });
        const reads = [];
        if (vapidDetails) {
            reads.push(
                selectIn("push_subscriptions", "*", "user_id", userIds).then((rows) => {
                    for (const row of rows) {
                        if (!row.keys?.p256dh || !row.keys?.auth || !isAllowedPushEndpoint(row.endpoint)) continue;
                        add(row.user_id, { type: "web", endpoint: row.endpoint, keys: row.keys, ...settings(row) });
                    }
                }),
            );
        }
        if (getNativeMessaging()) {
            reads.push(
                selectIn("device_push_tokens", "*", "user_id", userIds).then((rows) => {
                    for (const row of rows) {
                        if (row.token) add(row.user_id, { type: "native", token: row.token, ...settings(row) });
                    }
                }),
            );
        }
        const results = await Promise.allSettled(reads);
        for (const result of results) {
            if (result.status === "rejected") {
                if (isMissingSchema(result.reason)) warnSchema(result.reason);
                else logger.warn("[push] lecture des appareils :", result.reason?.message || result.reason);
            }
        }
        return byUser;
    }

    /** Nombre de non-lus par personne, pour la pastille de l'icône (facultatif). */
    async function loadUnreadCounts(userIds) {
        const counts = new Map();
        for (const part of chunk(unique(userIds), QUERY_CHUNK)) {
            const { data, error } = await supabase.rpc("push_unread_counts", { p_user_ids: part });
            if (error) return counts;
            for (const row of data || []) counts.set(row.user_id, Number(row.unread) || 0);
        }
        return counts;
    }

    /** Paires « blocker:blocked » parmi les destinataires et les auteurs. */
    async function loadBlocks(recipientIds, actorIds) {
        if (!recipientIds.length || !actorIds.length) return new Set();
        const authors = new Set(actorIds);
        const rows = await selectIn("user_blocks", "blocker_id, blocked_user_id", "blocker_id", recipientIds);
        return new Set(
            rows
                .filter((row) => authors.has(row.blocked_user_id))
                .map((row) => `${row.blocker_id}:${row.blocked_user_id}`),
        );
    }

    async function loadNames(userIds) {
        const rows = await selectIn("users", "id, name", "id", userIds);
        return new Map(rows.map((row) => [row.id, String(row.name || "").trim()]));
    }

    // ------------------------------------------------------------ Envoi unique

    /** Réserve l'envoi : seules les lignes réellement créées peuvent partir. */
    async function claim(kind, refs) {
        const won = new Set();
        for (const part of chunk(unique(refs), QUERY_CHUNK)) {
            const { data, error } = await supabase
                .from("push_deliveries")
                .upsert(
                    part.map((ref_id) => ({ kind, ref_id })),
                    { onConflict: "kind,ref_id", ignoreDuplicates: true },
                )
                .select("ref_id");
            if (error) throw error;
            for (const row of data || []) won.add(row.ref_id);
        }
        return won;
    }

    async function forgetWeb(endpoint) {
        const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
        if (error) logger.warn("[push] abonnement expiré non supprimé :", error.message);
    }

    async function forgetNative(token) {
        const { error } = await supabase.from("device_push_tokens").delete().eq("token", token);
        if (error) logger.warn("[push] jeton expiré non supprimé :", error.message);
    }

    async function sendWeb(device, payload, options) {
        try {
            await webPush.sendNotification(
                { endpoint: device.endpoint, keys: device.keys },
                JSON.stringify(payload),
                { vapidDetails, timeout: SEND_TIMEOUT_MS, TTL: options.ttl, urgency: options.urgency },
            );
            return true;
        } catch (error) {
            const status = error?.statusCode;
            const otherKey =
                (status === 400 || status === 401 || status === 403) &&
                /mismatch|do not correspond/i.test(String(error?.body || ""));
            // 404 / 410 : l'appareil s'est désabonné. Autre clé : abonnement pris
            // avec d'anciennes clés VAPID, l'application en recréera un.
            if (status === 404 || status === 410 || otherKey) await forgetWeb(device.endpoint);
            else logger.warn("[push] envoi navigateur :", status || "", error?.message || error);
            return false;
        }
    }

    async function sendNative(tokens, payload, options) {
        const client = getNativeMessaging();
        let sent = 0;
        for (const part of chunk(tokens, FCM_CHUNK)) {
            try {
                const response = await client.sendEachForMulticast({
                    tokens: part,
                    notification: { title: payload.title, body: payload.body },
                    data: {
                        link: payload.url,
                        tag: payload.tag,
                        conversationId: payload.conversationId || "",
                    },
                    android: {
                        priority: options.urgency === "low" ? "normal" : "high",
                        ttl: options.ttl * 1000,
                        notification: { channelId: ANDROID_CHANNEL, sound: "default", tag: payload.tag },
                    },
                    apns: {
                        headers: { "apns-collapse-id": payload.tag.slice(0, 64) },
                        payload: {
                            aps: {
                                sound: "default",
                                "thread-id": payload.tag,
                                ...(Number.isFinite(payload.unread) ? { badge: payload.unread } : {}),
                            },
                        },
                    },
                });
                sent += response.successCount || 0;
                const dead = (response.responses || [])
                    .map((result, index) => ({ code: result.error?.code, token: part[index] }))
                    .filter(({ code }) =>
                        ["messaging/registration-token-not-registered", "messaging/invalid-registration-token"].includes(code),
                    );
                for (const { token } of dead) await forgetNative(token);
            } catch (error) {
                logger.warn("[push] envoi mobile :", error?.message || error);
            }
        }
        return sent;
    }

    /**
     * entries : { kind, ref, once?, userId, build(lang, showPreview), urgency, ttl }
     * requireClaim : sans la table des envois, on s'abstient (sinon la base et
     * l'application enverraient chacune le même push).
     */
    async function deliver(entries, { requireClaim = true, filterDevices = null } = {}) {
        if (!entries.length || !isReady()) return { sent: 0 };
        const devices = await loadDevices(entries.map((entry) => entry.userId));
        if (filterDevices) {
            for (const [userId, list] of devices) devices.set(userId, list.filter(filterDevices));
        }
        let ready = entries.filter((entry) => devices.get(entry.userId)?.length);
        if (!ready.length) return { sent: 0 };

        try {
            for (const kind of unique(ready.map((entry) => entry.kind))) {
                const won = await claim(kind, ready.filter((entry) => entry.kind === kind).map((entry) => String(entry.ref)));
                ready = ready.filter((entry) => entry.kind !== kind || won.has(String(entry.ref)));
            }
            const once = ready.filter((entry) => entry.once);
            if (once.length) {
                const won = await claim("notification", once.map((entry) => entry.once));
                ready = ready.filter((entry) => !entry.once || won.has(entry.once));
            }
        } catch (error) {
            if (!isMissingSchema(error)) throw error;
            warnSchema(error);
            if (requireClaim) return { sent: 0 };
        }
        if (!ready.length) return { sent: 0 };

        const unread = await loadUnreadCounts(ready.map((entry) => entry.userId)).catch(() => new Map());
        const jobs = [];
        for (const entry of ready) {
            const natives = new Map();
            for (const device of devices.get(entry.userId)) {
                const payload = { ...entry.build(device.lang, device.showPreview), lang: device.lang };
                if (unread.has(entry.userId)) payload.unread = unread.get(entry.userId);
                const options = { urgency: entry.urgency || "normal", ttl: entry.ttl || DAY_MS / 1000 };
                if (device.type === "web") {
                    jobs.push(() => sendWeb(device, payload, options).then(Number));
                } else {
                    const key = `${device.lang}:${device.showPreview}`;
                    if (!natives.has(key)) natives.set(key, { tokens: [], payload, options });
                    natives.get(key).tokens.push(device.token);
                }
            }
            for (const group of natives.values()) {
                jobs.push(() => sendNative(group.tokens, group.payload, group.options));
            }
        }
        let sent = 0;
        await mapLimit(jobs, SEND_CONCURRENCY, async (job) => {
            sent += await job();
        });
        return { sent };
    }

    // ------------------------------------------------------------ Notifications

    const sinceIso = (ms) => new Date(Date.now() - ms).toISOString();

    async function deliverNotificationRows(rows, options) {
        const eligible = rows.filter(
            (row) =>
                row?.id &&
                row.user_id &&
                row.read !== true &&
                row.user_id !== row.actor_id &&
                Date.now() - Date.parse(row.created_at || Date.now()) < RECENT_MS,
        );
        if (!eligible.length || !isReady()) return { sent: 0 };
        const texts = await loadTexts();
        const actorIds = unique(eligible.map((row) => row.actor_id));
        const [names, blocks] = await Promise.all([
            loadNames(actorIds),
            loadBlocks(unique(eligible.map((row) => row.user_id)), actorIds),
        ]);
        return deliver(
            eligible
                .filter((row) => !blocks.has(`${row.user_id}:${row.actor_id}`))
                .map((row) => ({
                    kind: "notification",
                    ref: row.id,
                    once:
                        row.actor_id && ONCE_PER_ACTOR_TYPES.has(row.type)
                            ? `${row.type}:${row.user_id}:${row.actor_id}:${texts.notificationTarget(row) || ""}`.slice(0, 300)
                            : null,
                    userId: row.user_id,
                    urgency: "normal",
                    build: (lang, showPreview) =>
                        texts.buildNotificationPush(row, { lang, showPreview, actorName: names.get(row.actor_id) }),
                })),
            options,
        );
    }

    async function deliverNotifications({ ids, actorId }) {
        if (!isReady()) return { sent: 0 };
        const recent = (query) => query.gte("created_at", sinceIso(RECENT_MS)).eq("read", false);
        let rows = [];
        if (actorId) {
            const { data, error } = await recent(supabase.from("notifications").select("*").eq("actor_id", actorId))
                .order("created_at", { ascending: false })
                .limit(MAX_ROWS);
            if (error) throw error;
            rows = data || [];
        } else if (ids?.length) {
            rows = await selectIn("notifications", "*", "id", ids.slice(0, MAX_ROWS), recent);
        }
        return deliverNotificationRows(rows);
    }

    /** Notification créée par le serveur lui-même : envoi immédiat, sans jamais bloquer l'appelant. */
    async function notifyNow(row) {
        try {
            return await deliverNotificationRows([row], { requireClaim: false });
        } catch (error) {
            logger.warn("[push] notification non envoyée :", error?.message || error);
            return { sent: 0 };
        }
    }

    // ------------------------------------------------------------ Messages privés

    async function deliverMessages({ ids, senderId }) {
        if (!isReady()) return { sent: 0 };
        const recent = (query) => query.gte("created_at", sinceIso(RECENT_MS)).is("deleted_at", null);
        let messages = [];
        if (senderId) {
            const { data, error } = await recent(supabase.from("dm_messages").select("*").eq("sender_id", senderId))
                .order("created_at", { ascending: false })
                .limit(50);
            if (error) throw error;
            messages = data || [];
        } else if (ids?.length) {
            messages = await selectIn("dm_messages", "*", "id", ids.slice(0, MAX_ROWS), recent);
        }
        if (!messages.length) return { sent: 0 };

        // Si la conversation est ouverte sous les yeux de la personne, elle est
        // marquée lue dans l'instant : inutile de faire sonner son téléphone.
        if (messageGraceMs > 0) await new Promise((resolve) => setTimeout(resolve, messageGraceMs));

        const participants = await selectIn(
            "dm_participants",
            "conversation_id, user_id, last_read_at, muted",
            "conversation_id",
            messages.map((message) => message.conversation_id),
        );
        const senderIds = unique(messages.map((message) => message.sender_id));
        const [names, blocks, texts] = await Promise.all([
            loadNames(senderIds),
            loadBlocks(unique(participants.map((p) => p.user_id)), senderIds),
            loadTexts(),
        ]);
        const entries = [];
        for (const message of messages) {
            for (const person of participants) {
                if (person.conversation_id !== message.conversation_id || person.user_id === message.sender_id) continue;
                if (person.muted === true || blocks.has(`${person.user_id}:${message.sender_id}`)) continue;
                if (person.last_read_at && Date.parse(person.last_read_at) >= Date.parse(message.created_at)) continue;
                entries.push({
                    kind: "message",
                    ref: message.id,
                    userId: person.user_id,
                    urgency: "high",
                    build: (lang, showPreview) =>
                        texts.buildMessagePush(message, { lang, showPreview, senderName: names.get(message.sender_id) }),
                });
            }
        }
        return deliver(entries);
    }

    // ------------------------------------------------------------ Rappels, essai, ménage

    /**
     * reminders : [{ userId, type, data }] ; au plus un par jour et par personne,
     * et seulement sur les appareils (deviceIds) où les rappels sont acceptés.
     */
    async function deliverReminders(reminders, deviceIds) {
        const texts = await loadTexts();
        const today = new Date().toISOString().slice(0, 10);
        return deliver(
            reminders
                .filter((reminder) => texts.buildReminderPush(reminder.type, reminder.data))
                .map((reminder) => ({
                    kind: "notification",
                    ref: `reminder:${today}:${reminder.userId}`,
                    userId: reminder.userId,
                    urgency: "low",
                    ttl: 6 * 60 * 60,
                    build: (lang) => texts.buildReminderPush(reminder.type, reminder.data, lang),
                })),
            { filterDevices: (device) => deviceIds.has(device.endpoint || device.token) },
        );
    }

    /** Essai demandé par la personne elle-même, sur ses propres appareils. */
    async function sendTest(userId, endpoint = null) {
        if (!isReady()) return { sent: 0 };
        const texts = await loadTexts();
        const devices = (await loadDevices([userId])).get(userId) || [];
        let sent = 0;
        for (const device of devices) {
            if (endpoint && device.endpoint !== endpoint && device.token !== endpoint) continue;
            const payload = { ...texts.buildTestPush(device.lang), lang: device.lang, test: true };
            const options = { urgency: "high", ttl: 60 };
            sent += device.type === "web"
                ? Number(await sendWeb(device, payload, options))
                : await sendNative([device.token], payload, options);
        }
        return { sent };
    }

    async function purgeOldDeliveries() {
        const { count, error } = await supabase
            .from("push_deliveries")
            .delete({ count: "exact" })
            .lt("created_at", sinceIso(DELIVERY_RETENTION_DAYS * DAY_MS));
        if (error) {
            if (isMissingSchema(error)) return { deleted: 0, skipped: true };
            throw error;
        }
        return { deleted: count || 0 };
    }

    return {
        publicKey: vapidDetails ? publicKey : "",
        isWebReady: () => Boolean(vapidDetails),
        isNativeReady: () => Boolean(getNativeMessaging()),
        isReady,
        deliverNotifications,
        deliverMessages,
        deliverReminders,
        notifyNow,
        sendTest,
        purgeOldDeliveries,
    };
}

module.exports = { createPushService, isAllowedPushEndpoint, isMissingSchema };
