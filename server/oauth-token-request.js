const { getConfig } = require("./oauth-configs");

function createOAuthTokenRequest(tool, fields) {
    const config = getConfig(tool);
    if (!config) {
        throw new Error(`Configuration OAuth introuvable pour ${tool}`);
    }
    if (!config.clientId || !config.clientSecret) {
        throw new Error(`Identifiants OAuth incomplets pour ${tool}`);
    }

    const headers = { Accept: "application/json" };
    const requestFields = { ...fields };
    if (config.tokenAuthMethod === "basic") {
        headers.Authorization = `Basic ${Buffer.from(
            `${config.clientId}:${config.clientSecret}`,
        ).toString("base64")}`;
    } else {
        requestFields.client_id = config.clientId;
        if (config.clientSecret) {
            requestFields.client_secret = config.clientSecret;
        }
    }
    if (
        fields.grant_type === "refresh_token" &&
        config.refreshNeedsRedirectUri
    ) {
        const callbackBase = String(
            process.env.OAUTH_CALLBACK_BASE_URL ||
                process.env.APP_BASE_URL ||
                "http://localhost:3000",
        )
            .split(",")[0]
            .trim()
            .replace(/\/$/, "");
        requestFields.redirect_uri = `${callbackBase}/api/auth/${tool}/callback`;
    }

    Object.assign(headers, config.tokenHeaders || {});

    const isJson = config.tokenRequestFormat === "json";
    headers["Content-Type"] = isJson
        ? "application/json"
        : "application/x-www-form-urlencoded";

    return {
        url:
            fields.grant_type === "refresh_token"
                ? config.refreshUrl || config.tokenUrl
                : config.tokenUrl,
        method: "POST",
        headers,
        body: isJson
            ? JSON.stringify(requestFields)
            : new URLSearchParams(requestFields).toString(),
    };
}

module.exports = { createOAuthTokenRequest };
