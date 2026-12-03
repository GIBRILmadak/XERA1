const assert = require("node:assert/strict");
const test = require("node:test");
const {
    canViewContributionCalendar,
    fetchGitHubContributionCalendar,
    normalizeCalendar,
} = require("../server/github-contributions");

test("enforces profile and contribution-calendar visibility", () => {
    assert.equal(canViewContributionCalendar(), true);
    assert.equal(canViewContributionCalendar({ visibility: "private" }), false);
    assert.equal(canViewContributionCalendar({ visibility: "followers" }), false);
    assert.equal(
        canViewContributionCalendar({ visibility: "followers", isFollower: true }),
        true,
    );
    assert.equal(
        canViewContributionCalendar({ visibility: "public", graphVisible: false }),
        false,
    );
    assert.equal(
        canViewContributionCalendar({ visibility: "public", showActivity: false }),
        false,
    );
    assert.equal(
        canViewContributionCalendar({
            isOwner: true,
            visibility: "private",
            graphVisible: false,
        }),
        true,
    );
});

test("normalizes contribution days without retaining repository or commit data", () => {
    const calendar = normalizeCalendar({
        login: "builder",
        contributionsCollection: {
            contributionCalendar: {
                totalContributions: 3,
                weeks: [
                    {
                        contributionDays: [
                            {
                                date: "2026-12-01",
                                contributionCount: 2,
                                contributionLevel: "SECOND_QUARTILE",
                                repository: { name: "private-repo" },
                            },
                            {
                                date: "2026-12-02",
                                contributionCount: 1,
                                contributionLevel: "FIRST_QUARTILE",
                            },
                        ],
                    },
                ],
            },
        },
    });

    assert.deepEqual(calendar, {
        login: "builder",
        totalContributions: 3,
        weeks: [[
            { date: "2026-12-01", count: 2, level: 2 },
            { date: "2026-12-02", count: 1, level: 1 },
        ],
        ],
    });
});

test("uses GitHub GraphQL and requests a rolling one-year calendar", async () => {
    let request;
    const now = new Date("2026-12-02T00:00:00.000Z");
    const result = await fetchGitHubContributionCalendar("gh-token", {
        now,
        fetchImpl: async (url, options) => {
            request = { url, options };
            return {
                ok: true,
                json: async () => ({
                    data: {
                        viewer: {
                            login: "builder",
                            contributionsCollection: {
                                contributionCalendar: {
                                    totalContributions: 0,
                                    weeks: [],
                                },
                            },
                        },
                    },
                }),
            };
        },
    });
    const body = JSON.parse(request.options.body);

    assert.equal(request.url, "https://api.github.com/graphql");
    assert.equal(request.options.headers.Authorization, "Bearer gh-token");
    assert.equal(body.variables.to, now.toISOString());
    assert.equal(body.variables.from, "2025-12-02T00:00:00.000Z");
    assert.equal(result.login, "builder");
});

test("surfaces GitHub GraphQL errors instead of returning an empty graph", async () => {
    await assert.rejects(
        fetchGitHubContributionCalendar("gh-token", {
            fetchImpl: async () => ({
                ok: true,
                json: async () => ({ errors: [{ message: "rate limited" }] }),
            }),
        }),
        /could not provide the contribution calendar/,
    );
});
