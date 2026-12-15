const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");

const localServer = fs.readFileSync("server/optimized-server.js", "utf8");
const productionServer = fs.readFileSync("server/monetization-server.js", "utf8");
const vercelHandler = fs.readFileSync("server/vercel-api-handler.js", "utf8");
const vercel = JSON.parse(fs.readFileSync("vercel.json", "utf8"));

test("the local server uses the production API instead of its own routes", () => {
    assert.match(localServer, /require\("\.\/monetization-server"\)/);
    assert.doesNotMatch(localServer, /app\.(get|post|put|delete|all)\("\/api/);
});

test("Vercel catch-all exposes the participant context route used by Fata forms", () => {
    assert.match(vercelHandler, /require\("\.\/monetization-server"\)/);
    assert.match(productionServer, /app\.post\("\/api\/fata\/participate"/);
    assert.match(productionServer, /requirement_id,occurred_at,status,event_id/);
});

test("only the React build is published", () => {
    assert.equal(vercel.outputDirectory, "client/dist");
    const toApp = vercel.rewrites.find((rule) => rule.destination === "/app.html");
    const page = new RegExp(`^${toApp.source}$`);
    for (const path of ["/explorer", "/u/amani", "/messages/12", "/reglages/profil", "/share/1"]) {
        assert.match(path, page);
    }
    for (const path of ["/api/health", "/assets/app.js", "/server/monetization-server.js", "/package.json"]) {
        assert.doesNotMatch(path, page);
    }
});
