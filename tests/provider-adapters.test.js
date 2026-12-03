const assert = require("node:assert/strict");
const test = require("node:test");

const adapters = [
    {
        name: "GitLab",
        adapter: require("../server/adapters/gitlab-adapter"),
        status: 401,
    },
    {
        name: "Notion",
        adapter: require("../server/adapters/notion-adapter"),
        status: 403,
    },
    {
        name: "Google Cloud",
        adapter: require("../server/adapters/google-cloud-adapter"),
        status: 401,
    },
];

for (const { name, adapter, status } of adapters) {
    test(`${name} adapter surfaces provider HTTP errors`, async (t) => {
        const originalFetch = global.fetch;
        global.fetch = async () => ({ ok: false, status });
        t.after(() => {
            global.fetch = originalFetch;
        });

        await assert.rejects(
            adapter.fetchData("test-token"),
            new RegExp(`${name}.*${status}`),
        );
    });
}

test("GitLab fetches only commits from public repositories", async (t) => {
    const adapter = require("../server/adapters/gitlab-adapter");
    const originalFetch = global.fetch;
    const requests = [];
    global.fetch = async (url) => {
        const requestUrl = String(url);
        requests.push(requestUrl);
        if (requestUrl.endsWith("/user")) {
            return { ok: true, json: async () => ({ id: 7, name: "Builder" }) };
        }
        if (requestUrl.includes("/projects?")) {
            return {
                ok: true,
                json: async () => [
                    { id: 8, visibility: "private", name: "private" },
                    {
                        id: 9,
                        visibility: "public",
                        name: "public",
                        path_with_namespace: "builder/public",
                        web_url: "https://gitlab.com/builder/public",
                    },
                ],
            };
        }
        return {
            ok: true,
            json: async () => [
                {
                    id: "abc123",
                    title: "Public commit",
                    committed_date: "2026-12-03T00:00:00Z",
                    web_url: "https://gitlab.com/builder/public/-/commit/abc123",
                },
            ],
        };
    };
    t.after(() => {
        global.fetch = originalFetch;
    });

    const [commit] = await adapter.fetchData("gitlab-token");
    const item = adapter.normalize(commit, "xera-user");

    assert.equal(item.source, "gitlab");
    assert.equal(item.metadata.isPublic, true);
    assert.equal(item.content.repository, "builder/public");
    assert.ok(
        requests.every((url) => !url.includes("/projects/8/")),
    );
    assert.match(requests[1], /visibility=public/);
    assert.match(requests[2], /author=Builder/);
});

test("Linear returns assigned issues as private metadata without descriptions", async (t) => {
    const adapter = require("../server/adapters/linear-adapter");
    const originalFetch = global.fetch;
    let requestBody;
    global.fetch = async (_url, options) => {
        requestBody = JSON.parse(options.body);
        return {
            ok: true,
            json: async () => ({
                data: {
                    viewer: {
                        assignedIssues: {
                            nodes: [
                                {
                                    id: "issue-id",
                                    identifier: "XER-42",
                                    title: "Build integration",
                                    description: "Private details",
                                    url: "https://linear.app/acme/issue/XER-42",
                                    updatedAt: "2026-12-03T00:00:00Z",
                                    state: { name: "In Progress" },
                                    project: { name: "Integrations" },
                                },
                            ],
                        },
                    },
                },
            }),
        };
    };
    t.after(() => {
        global.fetch = originalFetch;
    });

    const [issue] = await adapter.fetchData("linear-token");
    const item = adapter.normalize(issue, "xera-user");

    assert.match(requestBody.query, /assignedIssues/);
    assert.equal(item.metadata.isPublic, false);
    assert.equal(item.content.identifier, "XER-42");
    assert.equal(item.description, "État : In Progress · Projet : Integrations");
    assert.equal("description" in item.content, false);
});
