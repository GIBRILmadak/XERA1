const assert = require("node:assert/strict");
const test = require("node:test");
const { fetchData } = require("../server/adapters/github-adapter");

test("does not fetch activity from private GitHub repositories", async (t) => {
    const originalFetch = global.fetch;
    const requests = [];
    global.fetch = async (url) => {
        requests.push(String(url));
        if (String(url) === "https://api.github.com/user") {
            return { ok: true, json: async () => ({ login: "builder" }) };
        }
        return {
            ok: true,
            json: async () => [{ private: true, name: "private-repo" }],
        };
    };
    t.after(() => {
        global.fetch = originalFetch;
    });

    const items = await fetchData("github-token");

    assert.deepEqual(items, []);
    assert.equal(requests.length, 2);
    assert.match(requests[1], /api\.github\.com\/user\/repos/);
});

test("selects a public repository even when a private one is newer", async (t) => {
    const originalFetch = global.fetch;
    const requests = [];
    global.fetch = async (url) => {
        requests.push(String(url));
        if (String(url) === "https://api.github.com/user") {
            return { ok: true, json: async () => ({ login: "builder" }) };
        }
        if (String(url).includes("/user/repos")) {
            return {
                ok: true,
                json: async () => [
                    { private: true, owner: { login: "user" }, name: "private" },
                    {
                        private: false,
                        owner: { login: "user" },
                        name: "public",
                        full_name: "user/public",
                    },
                ],
            };
        }
        if (String(url).includes("/commits?")) {
            return {
                ok: true,
                json: async () => [
                    {
                        url: "https://api.github.com/repos/user/public/commit/sha",
                        html_url: "https://github.com/user/public/commit/sha",
                        sha: "sha",
                        commit: {
                            message: "Public update",
                            author: { date: "2026-12-03T00:00:00Z" },
                        },
                    },
                ],
            };
        }
        return { ok: true, json: async () => ({ files: [] }) };
    };
    t.after(() => {
        global.fetch = originalFetch;
    });

    const items = await fetchData("github-token");

    assert.equal(items.length, 1);
    assert.equal(items[0].repository_name, "user/public");
    assert.ok(
        requests.every((url) => !url.includes("/repos/user/private/")),
    );
    assert.match(requests[1], /visibility=public/);
    assert.match(requests[2], /author=builder/);
});
