const assert = require("node:assert/strict");
const { test, before, after, beforeEach } = require("node:test");
const { createFakeSupabase, installFakeSupabase } = require("./helpers/fake-supabase");

const ADMIN = "aaaaaaaa-1111-4111-8111-111111111111";
const CREATOR = "bbbbbbbb-2222-4222-8222-222222222222";
const MEMBER = "cccccccc-3333-4333-8333-333333333333";

process.env.SUPER_ADMIN_ID = ADMIN;
process.env.SUPABASE_URL = "http://127.0.0.1:1";
process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-de-test";
for (const name of ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "KPAY_PAYOUTS_ENABLED", "FIREBASE_PROJECT_ID", "RETURN_REMINDER_EMAIL_ENABLED"]) {
    process.env[name] = "";
}

const tables = {};
const db = createFakeSupabase({
    tables,
    sessions: { admin: ADMIN, createur: CREATOR, membre: MEMBER },
    rpc: {
        member_storage_files: ({ p_user_id, p_limit }) =>
            tables.files.filter((file) => file.name.includes(p_user_id)).slice(0, p_limit),
    },
    storage: {
        from: (bucket) => ({
            async remove(names) {
                if (tables.storageDown) return { data: null, error: new Error("stockage indisponible") };
                tables.files = tables.files.filter((file) => file.bucket_id !== bucket || !names.includes(file.name));
                return { data: names.map((name) => ({ name })), error: null };
            },
            async createSignedUrl(path) {
                return { data: { signedUrl: `https://stockage.test/${bucket}/${path}` }, error: null };
            },
        }),
    },
});
installFakeSupabase(db);
const app = require("../server/monetization-server.js");
const { createAccountDeletion } = require("../server/account-deletion.js");

let server;
before(() => new Promise((resolve) => { server = app.listen(0, "127.0.0.1", resolve); }));
after(() => server.close());

const support = (amount, status = "succeeded") => ({
    id: `t${Math.random()}`, to_user_id: CREATOR, type: "support", status,
    amount_gross: amount, amount_net_creator: amount * 0.75, created_at: new Date().toISOString(),
});
const withdrawal = (id, amount, status, extra = {}) => ({
    id, creator_id: CREATOR, amount_usd: amount, requested_amount: amount, provider: "VODACOM_MPESA_COD",
    wallet_number: "+243810000000", account_name: "Béa", status, created_at: new Date().toISOString(), ...extra,
});
const W1 = "11111111-aaaa-4aaa-8aaa-111111111111";

beforeEach(() => {
    for (const key of Object.keys(tables)) delete tables[key];
    Object.assign(tables, {
        users: [{ id: CREATOR, name: "Béa" }, { id: MEMBER, name: "Cyr" }, { id: ADMIN, name: "Équipe" }],
        creator_payout_settings: [{ id: "p1", user_id: CREATOR, provider: "VODACOM_MPESA_COD", account_name: "Béa", wallet_number: "+243810000000", status: "active" }],
        transactions: [support(40)], // 30 USD nets
        withdrawal_requests: [],
        notifications: [],
        files: [],
    });
});

async function call(method, path, body, token) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
        method,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
}
const overview = async () => (await call("GET", "/api/monetization/overview", null, "createur")).body.wallet;

test("le solde compte tous les soutiens et tous les retraits", async () => {
    tables.transactions = Array.from({ length: 1500 }, () => support(4)); // 4 500 USD nets
    tables.withdrawal_requests = Array.from({ length: 40 }, (_, i) => withdrawal(`w${i}`, 100, "paid"));
    const wallet = await overview();
    assert.equal(wallet.lifetimeNetRevenue, 4500);
    assert.equal(wallet.paidWithdrawals, 4000);
    assert.equal(wallet.availableBalance, 500);
    assert.equal(wallet.maximumWithdrawalUsd, 495);
});

test("une demande est enregistrée, l'équipe est prévenue, 5 USD restent", async () => {
    assert.equal((await call("POST", "/api/monetization/withdrawals", { amount: 4 }, "createur")).status, 400);
    assert.equal((await call("POST", "/api/monetization/withdrawals", { amount: 26 }, "createur")).status, 400);
    const asked = await call("POST", "/api/monetization/withdrawals", { amount: 25 }, "createur");
    assert.equal(asked.status, 200);
    assert.equal(asked.body.withdrawal.status, "pending");
    assert.equal((await overview()).availableBalance, 5);
    assert.deepEqual(
        tables.notifications.map((row) => [row.user_id, row.type, row.message]),
        [[ADMIN, "withdrawal_requested", "Béa demande un retrait de $25.00."]],
    );
});

test("deux demandes simultanées ne vident pas le portefeuille", async () => {
    const answers = await Promise.all([1, 2, 3].map(() => call("POST", "/api/monetization/withdrawals", { amount: 20 }, "createur")));
    assert.ok(answers.filter((answer) => answer.status === 200).length <= 1);
    const active = tables.withdrawal_requests.filter((row) => row.status === "pending");
    assert.ok(active.length <= 1);
    assert.ok((await overview()).balance >= 5);
});

test("un compte de retrait absent ou inactif bloque la demande", async () => {
    tables.creator_payout_settings[0].status = "inactive";
    assert.equal((await call("POST", "/api/monetization/withdrawals", { amount: 10 }, "createur")).status, 400);
    tables.creator_payout_settings = [];
    assert.equal((await call("POST", "/api/monetization/withdrawals", { amount: 10 }, "createur")).status, 400);
    assert.deepEqual(tables.withdrawal_requests, []);
});

test("seule l'équipe traite un retrait, avec une référence ou un motif", async () => {
    tables.withdrawal_requests = [withdrawal(W1, 12, "pending")];
    const act = (body, token = "admin") => call("POST", "/api/admin/withdrawal-requests/status", { request_id: W1, ...body }, token);
    assert.equal((await act({ status: "paid", operator_ref_id: "MP26A93" }, "createur")).status, 403);
    assert.equal((await act({ status: "paid" })).status, 400);
    assert.equal((await act({ status: "rejected" })).status, 400);
    assert.equal((await act({ status: "annulé" })).status, 400);
    assert.equal((await act({ status: "processing" })).status, 200);
    assert.equal((await act({ status: "paid", operator_ref_id: "MP26A93" })).status, 200);
    assert.equal((await act({ status: "rejected", note: "trop tard" })).status, 409);
    assert.deepEqual(
        tables.notifications.map((row) => [row.user_id, row.type, row.message]),
        [
            [CREATOR, "withdrawal_processing", "Votre retrait de $12.00 est en cours de traitement."],
            [CREATOR, "withdrawal_paid", "Votre retrait de $12.00 est payé. Référence de l’opérateur : MP26A93."],
        ],
    );
});

test("un refus rend l'argent et donne le motif au créateur", async () => {
    tables.withdrawal_requests = [withdrawal(W1, 12, "pending", { admin_note: "note interne" })];
    const before = await call("GET", "/api/monetization/overview", null, "createur");
    assert.equal(before.body.withdrawals[0].adminNote, "", "les notes internes ne sont pas montrées");
    await call("POST", "/api/admin/withdrawal-requests/status", { request_id: W1, status: "rejected", note: "Numéro erroné." }, "admin");
    const result = await call("GET", "/api/monetization/overview", null, "createur");
    assert.equal(result.body.wallet.availableBalance, 30);
    assert.equal(result.body.withdrawals[0].adminNote, "Numéro erroné.");
    assert.equal(tables.notifications[0].message, "Votre retrait de $12.00 est refusé. Motif : Numéro erroné. Le montant reste dans votre portefeuille.");
});

test("on ne paie ni deux fois, ni plus que le solde", async () => {
    tables.withdrawal_requests = [withdrawal(W1, 50, "pending")];
    const pay = (extra = {}) => call("POST", "/api/admin/withdrawal-requests/status", { request_id: W1, status: "paid", operator_ref_id: "MP1234", ...extra }, "admin");
    assert.equal((await pay()).status, 409);
    tables.withdrawal_requests = [withdrawal(W1, 10, "processing", { kpay_withdrawal_id: "k1" })];
    assert.equal((await pay()).status, 409);
    assert.equal(tables.withdrawal_requests[0].status, "processing");
});

test("les anciennes routes ouvertes n'existent plus", async () => {
    for (const [method, path] of [
        ["GET", `/api/creator-revenue/${CREATOR}`],
        ["POST", "/api/monetization/support"],
        ["POST", "/api/notifications/create"],
    ]) assert.equal((await call(method, path, method === "POST" ? { user_id: MEMBER, type: "x", message: "x" } : null, "membre")).status, 404, path);
    assert.deepEqual(tables.notifications, []);
    assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/server/monetization-server.js`)).status, 404);
});

test("la synchronisation KPay exige le secret des tâches planifiées", async () => {
    const previous = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "secret";
    try {
        assert.equal((await call("GET", "/api/cron/sweep-kpay-payouts")).status, 401);
        assert.equal((await call("GET", "/api/cron/sweep-kpay-payouts", null, "secret")).status, 200);
    } finally {
        if (previous === undefined) delete process.env.CRON_SECRET;
        else process.env.CRON_SECRET = previous;
    }
});

test("supprimer son compte efface le profil, la connexion et les fichiers", async () => {
    tables.files = [
        { bucket_id: "media", name: `content/${MEMBER}/1.webp` },
        { bucket_id: "dm-media", name: `conv/${MEMBER}/2.webm` },
        { bucket_id: "media", name: `content/${CREATOR}/3.webp` },
    ];
    assert.equal((await call("POST", "/api/account/delete", { userId: CREATOR }, "membre")).status, 403);
    assert.equal((await call("POST", "/api/account/delete", {})).status, 401);
    const gone = await call("POST", "/api/account/delete", { reason: "privacy" }, "membre");
    assert.deepEqual([gone.status, gone.body], [200, { ok: true, filesPending: false }]);
    assert.ok(!tables.users.some((user) => user.id === MEMBER));
    assert.ok(db.deletedAuthUsers.includes(MEMBER));
    assert.deepEqual(tables.files.map((file) => file.name), [`content/${CREATOR}/3.webp`]);
    assert.deepEqual(tables.account_deletion_jobs, []);
});

test("si l'effacement des fichiers échoue, la tâche quotidienne le termine", async () => {
    tables.files = Array.from({ length: 1200 }, (_, i) => ({ bucket_id: "media", name: `content/${MEMBER}/${i}.webp` }));
    tables.storageDown = true;
    const gone = await call("POST", "/api/account/delete", {}, "membre");
    assert.deepEqual([gone.status, gone.body.filesPending], [200, true]);
    assert.equal(tables.account_deletion_jobs.length, 1);

    const deletion = createAccountDeletion({ supabase: db, logger: { warn() {}, error() {} } });
    await deletion.resumeDeletions();
    assert.equal(tables.account_deletion_jobs[0].attempts, 1);
    tables.storageDown = false;
    assert.deepEqual(await deletion.resumeDeletions(), { pending: 0, finished: 1 });
    assert.deepEqual([tables.files.length, tables.account_deletion_jobs.length], [0, 0]);
});

test("la pièce jointe d'un message signalé ne s'ouvre que pour l'équipe", async () => {
    tables.dm_reports = [{ id: W1, message_snapshot: { media_path: "conv/x/1.webp", media_type: "image" } }];
    const path = `/api/admin/message-reports/${W1}/media`;
    assert.equal((await call("GET", path, null, "membre")).status, 403);
    const link = await call("GET", path, null, "admin");
    assert.deepEqual(link.body, { url: "https://stockage.test/dm-media/conv/x/1.webp", type: "image" });
});
