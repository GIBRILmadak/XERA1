const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const { createPartnerApiRouter } = require("../server/partner-api.js");

const token = `xera_live_1234abcd_${"A".repeat(43)}`;
const key = {
    id: "key-1",
    partner_id: "partner-1",
    key_hash: crypto.createHash("sha256").update(token).digest("hex"),
    integration_slug: "findin-rdc",
    environment: "live",
    scopes: ["projects:read", "submissions:read"],
    rate_limit_per_minute: 120,
    expires_at: null,
    revoked_at: null,
};
const partner = {
    id: "partner-1",
    integration_slug: "findin-rdc",
    status: "active",
    allowed_scopes: ["projects:read", "submissions:read", "submissions:review"],
    max_rate_limit_per_minute: 600,
};

function makeSupabase({ scopes = key.scopes, requestCount = 1 } = {}) {
    const configuredKey = { ...key, scopes };
    return {
        from(table) {
            const filters = {};
            let operation = "select";
            const query = {
                select() { return this; },
                eq(column, value) { filters[column] = value; return this; },
                or() { return this; },
                not() { return this; },
                neq() { return this; },
                order() { return this; },
                limit() { return this; },
                update() { operation = "update"; return this; },
                maybeSingle() {
                    if (table === "xera_partner_api_keys") {
                        const matches = filters.key_prefix === "xera_live_1234abcd";
                        return Promise.resolve({ data: matches ? configuredKey : null, error: null });
                    }
                    if (table === "xera_api_partners") {
                        return Promise.resolve({ data: filters.id === partner.id ? partner : null, error: null });
                    }
                    return Promise.resolve({ data: null, error: null });
                },
                then(resolve, reject) {
                    const result = operation === "update"
                        ? { data: null, error: null }
                        : { data: [], error: null };
                    return Promise.resolve(result).then(resolve, reject);
                },
            };
            return query;
        },
        async rpc(name) {
            assert.equal(name, "consume_xera_partner_api_rate_limit");
            return { data: requestCount, error: null };
        },
    };
}

async function withApi(config, callback) {
    const app = express();
    app.use(express.json());
    app.use("/api/v1", createPartnerApiRouter({ supabase: makeSupabase(config) }));
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
    });
    try {
        const { port } = server.address();
        return await callback(`http://127.0.0.1:${port}/api/v1`);
    } finally {
        await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
}

async function main() {
    await withApi({}, async (baseUrl) => {
        const health = await fetch(`${baseUrl}/health`);
        assert.equal(health.status, 200);
        assert.deepEqual(await health.json(), { ok: true, api: "XERA1 Partner API", version: "v1" });

        const unauthorized = await fetch(`${baseUrl}/projects`);
        assert.equal(unauthorized.status, 401);
        assert.equal(unauthorized.headers.get("cache-control"), "no-store");

        const response = await fetch(`${baseUrl}/projects`, {
            headers: { authorization: `Bearer ${token}` },
        });
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("x-ratelimit-limit"), "120");
        assert.ok(response.headers.get("x-request-id"));
        assert.deepEqual(await response.json(), {
            data: [],
            pagination: { limit: 25, has_more: false, next_cursor: null },
            request_id: response.headers.get("x-request-id"),
        });
    });

    await withApi({ scopes: ["submissions:read"] }, async (baseUrl) => {
        const response = await fetch(`${baseUrl}/projects`, {
            headers: { authorization: `Bearer ${token}` },
        });
        assert.equal(response.status, 403);
        assert.equal((await response.json()).error.code, "INSUFFICIENT_SCOPE");
    });

    await withApi({ requestCount: 121 }, async (baseUrl) => {
        const response = await fetch(`${baseUrl}/projects`, {
            headers: { authorization: `Bearer ${token}` },
        });
        assert.equal(response.status, 429);
        assert.equal(response.headers.get("x-ratelimit-remaining"), "0");
        assert.ok(Number(response.headers.get("retry-after")) > 0);
    });

    console.log("partner API tests passed");
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
