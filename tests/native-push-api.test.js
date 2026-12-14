const assert = require("node:assert/strict");
const express = require("express");
const { createNativePushRouter } = require("../server/native-push-api.js");

const validToken = "fcm-device-token-12345678901234567890";
const users = new Map([
    ["user-session-a", { id: "user-a" }],
    ["user-session-b", { id: "user-b" }],
]);
const tokens = new Map();

const supabase = {
    auth: {
        async getUser(token) {
            const user = users.get(token);
            return user
                ? { data: { user }, error: null }
                : { data: { user: null }, error: new Error("invalid token") };
        },
    },
    from(table) {
        assert.equal(table, "device_push_tokens");
        return {
            async upsert(row) {
                tokens.set(row.token, row);
                return { error: null };
            },
            delete() {
                const filters = {};
                const query = {
                    eq(column, value) {
                        filters[column] = value;
                        return this;
                    },
                    then(resolve, reject) {
                        if (tokens.get(filters.token)?.user_id === filters.user_id) {
                            tokens.delete(filters.token);
                        }
                        return Promise.resolve({ error: null }).then(resolve, reject);
                    },
                };
                return query;
            },
        };
    },
};

async function withApi(callback) {
    const app = express();
    app.use(express.json());
    app.use("/api/push", createNativePushRouter({ supabase }));
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
    });
    try {
        const { port } = server.address();
        await callback(`http://127.0.0.1:${port}/api/push/register-device`);
    } finally {
        await new Promise((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
        });
    }
}

async function main() {
    await withApi(async (url) => {
        const missingAuth = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token: validToken, platform: "android" }),
        });
        assert.equal(missingAuth.status, 401);

        const invalidAuth = await fetch(url, {
            method: "POST",
            headers: {
                Authorization: "Bearer invalid-session",
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ token: validToken, platform: "android" }),
        });
        assert.equal(invalidAuth.status, 401);

        const registered = await fetch(url, {
            method: "POST",
            headers: {
                Authorization: "Bearer user-session-a",
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                token: validToken,
                platform: "android",
                userId: "user-b",
            }),
        });
        assert.equal(registered.status, 200);
        assert.equal(tokens.get(validToken).user_id, "user-a");
        assert.equal(registered.headers.get("cache-control"), "no-store");

        const foreignDelete = await fetch(url, {
            method: "DELETE",
            headers: {
                Authorization: "Bearer user-session-b",
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ token: validToken }),
        });
        assert.equal(foreignDelete.status, 200);
        assert.ok(tokens.has(validToken), "another account cannot remove this token");

        const ownerDelete = await fetch(url, {
            method: "DELETE",
            headers: {
                Authorization: "Bearer user-session-a",
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ token: validToken }),
        });
        assert.equal(ownerDelete.status, 200);
        assert.equal(tokens.has(validToken), false);
    });

    console.log("native push API tests passed");
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
