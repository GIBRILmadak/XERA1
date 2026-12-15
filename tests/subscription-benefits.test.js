const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");
const { canUserReceiveSupport } = require("../server/monetization-server.js");

const activePlan = {
    plan_status: "active",
    plan_ends_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
};

const cases = [
    {
        name: "active Pro can receive support below 1,000 followers",
        user: { ...activePlan, plan: "pro", followers_count: 0 },
        expected: true,
    },
    {
        name: "active Medium can receive support with zero followers",
        user: { ...activePlan, plan: "medium", followers_count: 0 },
        expected: true,
    },
    {
        name: "active Elite needs 1,000 followers",
        user: { ...activePlan, plan: "elite", followers_count: 999 },
        expected: false,
    },
    {
        name: "active Elite reaches support eligibility at 1,000 followers",
        user: { ...activePlan, plan: "elite", followers_count: 1000 },
        expected: true,
    },
    {
        name: "active Elite can be allowed by the team below 1,000 followers",
        user: { ...activePlan, plan: "elite", followers_count: 0, is_monetized: true },
        expected: true,
    },
    {
        name: "expired Pro cannot receive support",
        user: {
            plan: "pro",
            plan_status: "active",
            plan_ends_at: new Date(Date.now() - 1000).toISOString(),
            followers_count: 0,
        },
        expected: false,
    },
    {
        name: "active admin-granted Pro can receive support without an end date",
        user: { plan: "pro", plan_status: "active", followers_count: 0 },
        expected: true,
    },
    {
        name: "Standard cannot receive support",
        user: { ...activePlan, plan: "standard", followers_count: 5000 },
        expected: false,
    },
];

for (const { name, user, expected } of cases) {
    test(name, async () => {
        const { canReceiveSupport } = await import("../client/src/lib/planEntitlements.js");
        assert.equal(canReceiveSupport(user), expected, "client");
        assert.equal(canUserReceiveSupport(user), expected, "server");
    });
}

test("the plans page announces the visibility boosts and commission really applied", async () => {
    const { PLAN_BOOST } = await import("../client/src/services/feedAlgo.js");
    const plansPage = fs.readFileSync("client/src/pages/Plans.jsx", "utf8");
    assert.equal(PLAN_BOOST.medium, 1.5);
    assert.equal(PLAN_BOOST.pro, 3);
    assert.match(plansPage, /feed multiplié par 1,5/);
    assert.match(plansPage, /feed multiplié par 3/);
    assert.match(plansPage, /commission de 25 %/);
    assert.match(plansPage, /sans seuil d’abonnés/);
});
