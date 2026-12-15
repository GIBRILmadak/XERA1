const assert = require("node:assert/strict");
const { test } = require("node:test");
const express = require("express");
const webpush = require("web-push");
const { createPushService, isAllowedPushEndpoint } = require("../server/push-service");
const { createPushRouter } = require("../server/push-api");
const { createNativePushRouter } = require("../server/native-push-api");
const { createFakeSupabase } = require("./helpers/fake-supabase");

const uuid = (n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const AMANI = uuid(1);
const BEA = uuid(2);
const CYR = uuid(3);
const now = () => new Date().toISOString();
const minutesAgo = (n) => new Date(Date.now() - n * 60000).toISOString();
const endpoint = (name) => `https://fcm.googleapis.com/fcm/send/${name}`;
const KEYS = {
    p256dh: Buffer.alloc(65, 4).toString("base64url"),
    auth: Buffer.alloc(16, 7).toString("base64url"),
};
const silent = { warn() {}, error() {}, info() {} };

function setup({ devices, tokens = [], env, ...tables } = {}) {
    const db = createFakeSupabase({
        sessions: { "session-amani": AMANI, "session-bea": BEA },
        rpc: { push_unread_counts: ({ p_user_ids }) => p_user_ids.map((user_id) => ({ user_id, unread: 3 })) },
        tables: {
            users: [{ id: AMANI, name: "Amani" }, { id: BEA, name: "Béa" }, { id: CYR, name: "Cyr" }],
            push_subscriptions: devices || [
                { endpoint: endpoint("bea-fr"), user_id: BEA, keys: KEYS, lang: "fr", show_preview: true },
                { endpoint: endpoint("bea-en"), user_id: BEA, keys: KEYS, lang: "en", show_preview: false },
                { endpoint: endpoint("cyr"), user_id: CYR, keys: KEYS },
            ],
            device_push_tokens: tokens,
            ...tables,
        },
    });
    const sent = [];
    const answers = new Map();
    const mobile = [];
    const keys = webpush.generateVAPIDKeys();
    const push = createPushService({
        supabase: db,
        env: env || { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey },
        logger: silent,
        messageGraceMs: 0,
        webPush: {
            setVapidDetails: webpush.setVapidDetails,
            async sendNotification(subscription, body, options) {
                const failure = answers.get(subscription.endpoint);
                if (failure) throw Object.assign(new Error("refus"), failure);
                sent.push({ to: subscription.endpoint.split("/").pop(), options, ...JSON.parse(body) });
            },
        },
        nativeMessaging: tokens.length
            ? {
                  async sendEachForMulticast(message) {
                      mobile.push(message);
                      return {
                          successCount: message.tokens.filter((token) => token !== "mort").length,
                          responses: message.tokens.map((token) =>
                              token === "mort"
                                  ? { error: { code: "messaging/registration-token-not-registered" } }
                                  : {},
                          ),
                      };
                  },
              }
            : null,
    });
    return { db, push, sent, answers, mobile };
}

const follow = (extra = {}) => ({
    id: uuid("a"),
    user_id: BEA,
    type: "follow",
    message: "Amani a commencé à vous suivre",
    link: `/profile?user=${AMANI}`,
    actor_id: AMANI,
    read: false,
    created_at: now(),
    ...extra,
});

test("seuls les services push des navigateurs sont acceptés", () => {
    for (const url of [
        endpoint("x"),
        "https://updates.push.services.mozilla.com/wpush/v2/x",
        "https://wns2-par02p.notify.windows.com/w/?token=x",
        "https://web.push.apple.com/x",
    ]) assert.equal(isAllowedPushEndpoint(url), true, url);
    for (const url of [
        "http://fcm.googleapis.com/x",
        "https://fcm.googleapis.com.piege.test/x",
        "https://fcm.googleapis.com:8443/x",
        "https://user:pass@fcm.googleapis.com/x",
        "https://169.254.169.254/latest",
        "https://localhost/x",
        "pas une adresse",
        "",
    ]) assert.equal(isAllowedPushEndpoint(url), false, url);
});

test("chaque appareil reçoit la notification dans sa langue, une seule fois", async () => {
    const { push, sent } = setup({ notifications: [follow()] });
    await Promise.all([
        push.deliverNotifications({ ids: [uuid("a")] }),
        push.deliverNotifications({ ids: [uuid("a")] }),
        push.deliverNotifications({ actorId: AMANI }),
    ]);
    assert.deepEqual(sent.map((item) => item.to).sort(), ["bea-en", "bea-fr"]);
    const fr = sent.find((item) => item.to === "bea-fr");
    const en = sent.find((item) => item.to === "bea-en");
    assert.deepEqual([fr.title, fr.body, fr.url, fr.unread], ["Nouvel abonné", "Amani a commencé à vous suivre", `/u/${AMANI}`, 3]);
    assert.deepEqual([en.title, en.body, en.lang], ["New follower", "Amani started following you", "en"]);
    assert.ok(fr.options.vapidDetails.publicKey);
});

test("ni ancienne, ni déjà lue, ni venant d'une personne bloquée, ni envoyée à soi-même", async () => {
    const { push, sent } = setup({
        user_blocks: [{ blocker_id: BEA, blocked_user_id: CYR }],
        notifications: [
            follow({ id: uuid("a"), created_at: minutesAgo(30) }),
            follow({ id: uuid("b"), read: true }),
            follow({ id: uuid("c"), actor_id: CYR }),
            follow({ id: uuid("d"), actor_id: BEA }),
        ],
    });
    await push.deliverNotifications({ ids: ["a", "b", "c", "d"].map(uuid) });
    assert.deepEqual(sent, []);
});

test("suivre, ne plus suivre, suivre encore : un seul push", async () => {
    const { push, sent } = setup({ notifications: [follow({ id: uuid("a") }), follow({ id: uuid("b") })] });
    await push.deliverNotifications({ ids: [uuid("a")] });
    await push.deliverNotifications({ ids: [uuid("b")] });
    assert.equal(sent.filter((item) => item.to === "bea-fr").length, 1);
});

test("un message privé respecte la sourdine, la lecture et l'aperçu masqué", async () => {
    const message = { id: uuid("e"), conversation_id: uuid("9"), sender_id: AMANI, body: "Rendez-vous à 15 h", message_kind: "text", deleted_at: null, created_at: now() };
    const person = { conversation_id: uuid("9"), user_id: BEA, last_read_at: minutesAgo(5), muted: false };
    const author = { conversation_id: uuid("9"), user_id: AMANI, last_read_at: now(), muted: false };

    const open = setup({ dm_messages: [message], dm_participants: [person, author] });
    await open.push.deliverMessages({ ids: [message.id] });
    await open.push.deliverMessages({ senderId: AMANI });
    assert.equal(open.sent.length, 2);
    assert.equal(open.sent.find((item) => item.to === "bea-fr").body, "Rendez-vous à 15 h");
    assert.equal(open.sent.find((item) => item.to === "bea-en").body, "Sent you a message");
    assert.equal(open.sent[0].options.urgency, "high");
    assert.equal(open.sent[0].url, `/messages/${uuid("9")}`);

    const muted = setup({ dm_messages: [message], dm_participants: [{ ...person, muted: true }, author] });
    await muted.push.deliverMessages({ ids: [message.id] });
    const read = setup({ dm_messages: [message], dm_participants: [{ ...person, last_read_at: new Date(Date.now() + 1000).toISOString() }, author] });
    await read.push.deliverMessages({ ids: [message.id] });
    const blocked = setup({ dm_messages: [message], dm_participants: [person, author], user_blocks: [{ blocker_id: BEA, blocked_user_id: AMANI }] });
    await blocked.push.deliverMessages({ ids: [message.id] });
    assert.deepEqual([muted.sent, read.sent, blocked.sent], [[], [], []]);
});

test("un appareil parti est oublié, une panne passagère ne l'efface pas", async () => {
    const { db, push, answers } = setup({ notifications: [follow()] });
    answers.set(endpoint("bea-fr"), { statusCode: 410 });
    answers.set(endpoint("bea-en"), { statusCode: 503 });
    await push.deliverNotifications({ ids: [uuid("a")] });
    assert.deepEqual(db.tables.push_subscriptions.map((row) => row.endpoint.split("/").pop()).sort(), ["bea-en", "cyr"]);
});

test("un abonnement pris avec d'anciennes clés est oublié lui aussi", async () => {
    const { db, push, answers } = setup({ notifications: [follow()] });
    answers.set(endpoint("bea-fr"), { statusCode: 403, body: "the VAPID credentials in the authorization header do not correspond to the credentials used to create the subscriptions." });
    answers.set(endpoint("bea-en"), { statusCode: 403, body: "quota" });
    await push.deliverNotifications({ ids: [uuid("a")] });
    assert.deepEqual(db.tables.push_subscriptions.map((row) => row.endpoint.split("/").pop()).sort(), ["bea-en", "cyr"]);
});

test("l'application Android reçoit le même contenu, et les jetons morts partent", async () => {
    const { db, push, mobile } = setup({
        devices: [],
        tokens: [
            { token: "vivant", user_id: BEA, platform: "android", lang: "en", show_preview: true },
            { token: "mort", user_id: BEA, platform: "android", lang: "en", show_preview: true },
        ],
        notifications: [follow()],
    });
    await push.deliverNotifications({ ids: [uuid("a")] });
    assert.equal(mobile.length, 1);
    assert.deepEqual(mobile[0].notification, { title: "New follower", body: "Amani started following you" });
    assert.equal(mobile[0].data.link, `/u/${AMANI}`);
    assert.equal(mobile[0].android.notification.channelId, "xera1_updates");
    assert.equal(mobile[0].apns.payload.aps.badge, 3);
    assert.deepEqual(db.tables.device_push_tokens.map((row) => row.token), ["vivant"]);
});

test("sans la migration, la base et l'application n'envoient rien en double, le serveur prévient quand même", async () => {
    const { db, push, sent } = setup({ notifications: [follow()] });
    db.failWith("push_deliveries", { code: "42P01", message: 'relation "push_deliveries" does not exist' });
    await push.deliverNotifications({ ids: [uuid("a")] });
    assert.equal(sent.length, 0);
    await push.notifyNow({ id: uuid("f"), user_id: BEA, type: "support", message: "Amani vous a envoyé $5.00 de soutien.", created_at: now() });
    assert.equal(sent.length, 2);
});

test("une panne de la base ne fait jamais échouer l'appelant", async () => {
    const { db, push } = setup();
    db.failWith("push_deliveries", { code: "57014", message: "timeout" });
    assert.deepEqual(await push.notifyNow({ id: uuid("f"), user_id: BEA, type: "support", message: "x", created_at: now() }), { sent: 0 });
});

test("sans clés VAPID ni Firebase, rien n'est lu ni envoyé", async () => {
    const { db, push } = setup({ env: {}, notifications: [follow()] });
    assert.equal(push.isReady(), false);
    await push.deliverNotifications({ ids: [uuid("a")] });
    await push.deliverMessages({ senderId: AMANI });
    assert.deepEqual(db.calls, []);
});

test("les rappels visent les appareils qui les acceptent, une fois par jour", async () => {
    const { push, sent } = setup();
    const reminders = [{ userId: BEA, type: "daily_post", data: { project: "Four solaire", url: "/creer/preuve" } }];
    const allowed = new Set([endpoint("bea-en")]);
    await push.deliverReminders(reminders, allowed);
    await push.deliverReminders(reminders, allowed);
    assert.deepEqual(sent.map((item) => [item.to, item.title]), [["bea-en", "A quick reminder"]]);
});

test("les anciennes traces d'envoi sont effacées", async () => {
    const { db, push } = setup({
        push_deliveries: [
            { kind: "message", ref_id: "ancien", created_at: minutesAgo(60 * 24 * 9) },
            { kind: "message", ref_id: "récent", created_at: now() },
        ],
    });
    assert.deepEqual(await push.purgeOldDeliveries(), { deleted: 1 });
    assert.deepEqual(db.tables.push_deliveries.map((row) => row.ref_id), ["récent"]);
});

// ---------------------------------------------------------------- Routes

async function withRoutes(options, run) {
    const context = setup(options);
    const app = express();
    app.use(express.json());
    const authenticateRequest = async (req) => {
        const token = String(req.headers.authorization || "").replace(/^Bearer /, "");
        const { data } = await context.db.auth.getUser(token);
        return data.user ? { user: data.user } : { error: { status: 401, message: "Token manquant." } };
    };
    app.use("/api/push", createPushRouter({ supabase: context.db, push: context.push, authenticateRequest }));
    app.use("/api/push", createNativePushRouter({ supabase: context.db }));
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const call = async (method, path, body, token) => {
        const response = await fetch(`http://127.0.0.1:${server.address().port}/api/push${path}`, {
            method,
            headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
            body: body && JSON.stringify(body),
        });
        return { status: response.status, body: await response.json(), cache: response.headers.get("cache-control") };
    };
    try {
        await run({ ...context, call });
    } finally {
        server.close();
    }
}

test("l'abonnement appartient à la personne connectée, quoi que dise la requête", async () => {
    await withRoutes({ devices: [] }, async ({ call, db }) => {
        const body = {
            userId: CYR,
            subscription: { endpoint: endpoint("neuf"), keys: KEYS },
            lang: "en-US",
            timezone: "Africa/Kinshasa",
            showPreview: false,
            reminders: false,
        };
        assert.equal((await call("POST", "/subscribe", body)).status, 401);
        assert.equal((await call("POST", "/subscribe", body, "session-bea")).status, 200);
        const [row] = db.tables.push_subscriptions;
        assert.deepEqual(
            [row.user_id, row.lang, row.reminder_timezone, row.show_preview, row.reminder_enabled],
            [BEA, "en", "Africa/Kinshasa", false, false],
        );

        // Un autre compte se connecte sur le même navigateur : l'appareil change de main.
        await call("POST", "/subscribe", body, "session-amani");
        assert.deepEqual(db.tables.push_subscriptions.map((item) => item.user_id), [AMANI]);
        await call("DELETE", "/subscribe", { endpoint: endpoint("neuf") }, "session-bea");
        assert.equal(db.tables.push_subscriptions.length, 1, "un autre compte ne peut pas l'effacer");
        await call("DELETE", "/subscribe", { endpoint: endpoint("neuf") }, "session-amani");
        assert.equal(db.tables.push_subscriptions.length, 0);
    });
});

test("une adresse ou des clés inventées sont refusées", async () => {
    await withRoutes({ devices: [] }, async ({ call, db }) => {
        for (const subscription of [
            { endpoint: "https://interne.exemple.test/admin", keys: KEYS },
            { endpoint: endpoint("x"), keys: { p256dh: "AAAA", auth: KEYS.auth } },
            { endpoint: endpoint("x"), keys: { p256dh: KEYS.p256dh, auth: "AAAA" } },
            { endpoint: endpoint("x") },
            null,
        ]) assert.equal((await call("POST", "/subscribe", { subscription }, "session-bea")).status, 400);
        assert.deepEqual(db.tables.push_subscriptions, []);
    });
});

test("l'envoi en attente ne révèle rien et n'accepte que des identifiants", async () => {
    await withRoutes({ notifications: [follow()] }, async ({ call, sent }) => {
        assert.equal((await call("POST", "/dispatch", {})).status, 401);
        assert.equal((await call("POST", "/dispatch", { notificationIds: ["1 OR 1=1"] })).status, 401);
        const unknown = await call("POST", "/dispatch", { notificationIds: [uuid("f")] });
        const known = await call("POST", "/dispatch", { notificationIds: [uuid("a")] });
        assert.deepEqual([unknown.status, unknown.body], [known.status, known.body]);
        assert.equal(known.cache, "no-store");
        assert.equal(sent.length, 2);
    });
});

test("après une action, l'application fait partir ses propres notifications seulement", async () => {
    await withRoutes({ notifications: [follow({ id: uuid("a") }), follow({ id: uuid("b"), actor_id: CYR })] }, async ({ call, sent }) => {
        assert.equal((await call("POST", "/dispatch", {}, "session-amani")).status, 200);
        assert.equal(sent.length, 2);
        assert.ok(sent.every((item) => item.body.startsWith("Amani")));
    });
});

test("l'essai ne part que vers ses propres appareils, et pas en rafale", async () => {
    await withRoutes({}, async ({ call, sent }) => {
        const first = await call("POST", "/test", {}, "session-bea");
        assert.deepEqual([first.status, first.body.sent], [200, 2]);
        assert.deepEqual(sent.map((item) => item.to).sort(), ["bea-en", "bea-fr"]);
        assert.equal((await call("POST", "/test", {}, "session-bea")).status, 429);
    });
});

test("la clé publique est lisible sans connexion, l'appareil mobile reste géré", async () => {
    await withRoutes({}, async ({ call, db, push }) => {
        const config = await call("GET", "/config");
        assert.deepEqual(config.body, { enabled: true, publicKey: push.publicKey });
        const token = "jeton-firebase-1234567890";
        assert.equal((await call("POST", "/register-device", { token, platform: "android", lang: "en" }, "session-bea")).status, 200);
        assert.deepEqual([db.tables.device_push_tokens[0].user_id, db.tables.device_push_tokens[0].lang], [BEA, "en"]);
    });
});
