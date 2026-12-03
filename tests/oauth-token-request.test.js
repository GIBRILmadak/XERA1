const assert = require("node:assert/strict");
const test = require("node:test");
const { createOAuthTokenRequest } = require("../server/oauth-token-request");
const { getConfig } = require("../server/oauth-configs");

const ENV_KEYS = [
    "NOTION_CLIENT_ID",
    "NOTION_CLIENT_SECRET",
    "GOOGLE_CLOUD_CLIENT_ID",
    "GOOGLE_CLOUD_CLIENT_SECRET",
    "DISCORD_CLIENT_ID",
    "DISCORD_CLIENT_SECRET",
    "GITLAB_CLIENT_ID",
    "GITLAB_CLIENT_SECRET",
    "LINEAR_CLIENT_ID",
    "LINEAR_CLIENT_SECRET",
    "GITHUB_CLIENT_ID",
    "GITHUB_CLIENT_SECRET",
    "OAUTH_CALLBACK_BASE_URL",
];

function setCredentials(t) {
    const previous = Object.fromEntries(
        ENV_KEYS.map((key) => [key, process.env[key]]),
    );
    t.after(() => {
        for (const key of ENV_KEYS) {
            if (previous[key] === undefined) delete process.env[key];
            else process.env[key] = previous[key];
        }
    });

    for (const provider of [
        "NOTION",
        "GOOGLE_CLOUD",
        "DISCORD",
        "GITLAB",
        "LINEAR",
        "GITHUB",
    ]) {
        process.env[`${provider}_CLIENT_ID`] = `${provider.toLowerCase()}-id`;
        process.env[`${provider}_CLIENT_SECRET`] =
            `${provider.toLowerCase()}-secret`;
    }
}

test("builds Notion's Basic-auth JSON exchange and refresh requests", (t) => {
    setCredentials(t);
    const request = createOAuthTokenRequest("notion", {
        grant_type: "authorization_code",
        code: "auth-code",
        redirect_uri: "http://localhost/callback",
    });

    assert.equal(request.url, "https://api.notion.com/v1/oauth/token");
    assert.equal(
        request.headers.Authorization,
        `Basic ${Buffer.from("notion-id:notion-secret").toString("base64")}`,
    );
    assert.equal(request.headers["Content-Type"], "application/json");
    assert.deepEqual(JSON.parse(request.body), {
        grant_type: "authorization_code",
        code: "auth-code",
        redirect_uri: "http://localhost/callback",
    });

    const refresh = createOAuthTokenRequest("notion", {
        grant_type: "refresh_token",
        refresh_token: "refresh",
    });
    assert.equal(refresh.url, "https://api.notion.com/v1/oauth/token");
    assert.equal(JSON.parse(refresh.body).refresh_token, "refresh");
});

test("requests offline Google access and uses a form-encoded token request", (t) => {
    setCredentials(t);
    const config = getConfig("google-cloud");
    const request = createOAuthTokenRequest("google-cloud", {
        grant_type: "refresh_token",
        refresh_token: "refresh",
    });

    assert.deepEqual(config.authorizeParams, {
        access_type: "offline",
        include_granted_scopes: "true",
    });
    assert.equal(
        request.headers["Content-Type"],
        "application/x-www-form-urlencoded",
    );
    assert.equal(
        new URLSearchParams(request.body).get("client_secret"),
        "google_cloud-secret",
    );
});

test("Figma OAuth is disabled because its file-list API is unavailable", () => {
    assert.equal(getConfig("figma"), undefined);
});

test("Discord requests identity only; GitLab refresh retains the callback URI", (t) => {
    setCredentials(t);
    process.env.OAUTH_CALLBACK_BASE_URL = "http://localhost:3000/";

    const discord = getConfig("discord");
    const gitlab = createOAuthTokenRequest("gitlab", {
        grant_type: "refresh_token",
        refresh_token: "refresh",
    });

    assert.equal(discord.scope, "identify");
    assert.equal(
        new URLSearchParams(gitlab.body).get("redirect_uri"),
        "http://localhost:3000/api/auth/gitlab/callback",
    );
    assert.equal(
        new URLSearchParams(gitlab.body).get("client_secret"),
        "gitlab-secret",
    );
});

test("Linear uses read-only OAuth scope and a form-encoded refresh", (t) => {
    setCredentials(t);
    const config = getConfig("linear");
    const request = createOAuthTokenRequest("linear", {
        grant_type: "refresh_token",
        refresh_token: "refresh",
    });

    assert.equal(config.scope, "read");
    assert.equal(config.authorizeParams.actor, "user");
    assert.equal(request.url, "https://api.linear.app/oauth/token");
    assert.equal(
        new URLSearchParams(request.body).get("grant_type"),
        "refresh_token",
    );
});
