const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const { createDmCallsRouter } = require("../server/dm-calls-api.js");

async function withApi(options, callback) {
    const supabase = {
        auth: {
            async getUser(token) {
                return token === "valid-session"
                    ? { data: { user: { id: "user-123" } }, error: null }
                    : { data: { user: null }, error: new Error("invalid token") };
            },
        },
    };
    const app = express();
    app.use("/api/dm-calls", createDmCallsRouter({ supabase, ...options }));
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
    });
    try {
        await callback(`http://127.0.0.1:${server.address().port}/api/dm-calls/ice-servers`);
    } finally {
        await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
}

async function main() {
    await withApi({ env: {}, now: () => 1_800_000_000_000 }, async (url) => {
        const response = await fetch(url);
        assert.equal(response.status, 401);
        const valid = await fetch(url, { headers: { Authorization: "Bearer valid-session" } });
        assert.equal(valid.status, 200);
        assert.deepEqual((await valid.json()).iceServers, [{ urls: "stun:stun.l.google.com:19302" }]);
        assert.match(valid.headers.get("cache-control"), /no-store/);
    });

    const secret = "test-turn-shared-secret";
    await withApi({
        env: { DM_TURN_URLS: "turns:turn.xera1.test:5349, invalid, turn:relay.xera1.test:3478?transport=udp", DM_TURN_SHARED_SECRET: secret },
        now: () => 1_800_000_000_000,
    }, async (url) => {
        const response = await fetch(url, { headers: { Authorization: "Bearer valid-session" } });
        const { iceServers, turnConfigured } = await response.json();
        assert.equal(turnConfigured, true);
        assert.equal(iceServers.length, 2);
        assert.deepEqual(iceServers[1].urls, ["turns:turn.xera1.test:5349", "turn:relay.xera1.test:3478?transport=udp"]);
        assert.equal(iceServers[1].username, "1800003600:user-123");
        assert.equal(
            iceServers[1].credential,
            crypto.createHmac("sha1", secret).update(iceServers[1].username).digest("base64"),
        );
        assert.equal(JSON.stringify(iceServers).includes(secret), false);
    });
    console.log("DM calls API tests passed");
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
