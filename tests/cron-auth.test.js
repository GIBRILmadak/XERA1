const assert = require("node:assert/strict");
const { authorizeCronRequest } = require("../server/monetization-server.js");

const previousSecret = process.env.CRON_SECRET;

try {
    delete process.env.CRON_SECRET;
    assert.deepEqual(
        authorizeCronRequest({ headers: {} }),
        {
            ok: false,
            status: 503,
            message: "CRON_SECRET must be configured.",
        },
    );

    process.env.CRON_SECRET = "audit-test-secret";
    assert.equal(
        authorizeCronRequest({
            headers: { authorization: "Bearer audit-test-secret" },
        }).ok,
        true,
    );
    assert.equal(
        authorizeCronRequest({
            headers: { authorization: "Bearer wrong-secret" },
        }).ok,
        false,
    );
} finally {
    if (previousSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previousSecret;
}

console.log("cron authorization tests passed");
