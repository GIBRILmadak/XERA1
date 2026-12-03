function readEnv(...keys) {
    for (const key of keys) {
        const value = process.env[key];
        if (
            value !== undefined &&
            value !== null &&
            String(value).trim() !== ""
        ) {
            return String(value).trim();
        }
    }
    return "";
}

function readEnvOrDefault(defaultValue, ...keys) {
    return readEnv(...keys) || defaultValue;
}

function buildOauthConfigs() {
    const FATA_ISSUER = readEnv(
        "FATA_OIDC_ISSUER",
        "FATA_ISSUER",
    );
    const FATA_API_BASE = readEnv(
        "FATA_API_BASE_URL",
        "FATA_API_BASE",
    ).replace(/\/$/, "");
    const FATA_DISCOVERY_URL = readEnv("FATA_OIDC_DISCOVERY_URL") ||
        (FATA_ISSUER
            ? `${FATA_ISSUER.replace(/\/$/, "")}/.well-known/openid-configuration`
            : "");
    const FATA_REDIRECT_URI = readEnv(
        "FATA_OIDC_REDIRECT_URI",
        "FATA_REDIRECT_URI",
        "REDIRECT_URI",
    );

    return {
        github: {
            clientId: process.env.GITHUB_CLIENT_ID,
            clientSecret: process.env.GITHUB_CLIENT_SECRET,
            authUrl: "https://github.com/login/oauth/authorize",
            tokenUrl: "https://github.com/login/oauth/access_token",
            scope: "read:user,public_repo",
        },
        discord: {
            clientId: process.env.DISCORD_CLIENT_ID,
            clientSecret: process.env.DISCORD_CLIENT_SECRET,
            authUrl: "https://discord.com/oauth2/authorize",
            tokenUrl: "https://discord.com/api/oauth2/token",
            scope: "identify",
        },
        gitlab: {
            clientId: process.env.GITLAB_CLIENT_ID,
            clientSecret: process.env.GITLAB_CLIENT_SECRET,
            authUrl: "https://gitlab.com/oauth/authorize",
            tokenUrl: "https://gitlab.com/oauth/token",
            refreshNeedsRedirectUri: true,
            scope: "read_user",
        },
        linear: {
            clientId: process.env.LINEAR_CLIENT_ID,
            clientSecret: process.env.LINEAR_CLIENT_SECRET,
            authUrl: "https://linear.app/oauth/authorize",
            tokenUrl: "https://api.linear.app/oauth/token",
            scope: "read",
            authorizeParams: { actor: "user" },
        },
        notion: {
            clientId: process.env.NOTION_CLIENT_ID,
            clientSecret: process.env.NOTION_CLIENT_SECRET,
            authUrl: "https://api.notion.com/v1/oauth/authorize",
            tokenUrl: "https://api.notion.com/v1/oauth/token",
            authorizeParams: { owner: "user" },
            tokenAuthMethod: "basic",
            tokenRequestFormat: "json",
            tokenHeaders: { "Notion-Version": "2022-06-28" },
        },
        "google-cloud": {
            clientId: process.env.GOOGLE_CLOUD_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLOUD_CLIENT_SECRET,
            authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
            tokenUrl: "https://oauth2.googleapis.com/token",
            scope: "https://www.googleapis.com/auth/cloud-platform.read-only",
            authorizeParams: {
                access_type: "offline",
                include_granted_scopes: "true",
            },
        },
        fata: {
            clientId: readEnv("FATA_CLIENT_ID"),
            clientSecret: readEnv("FATA_CLIENT_SECRET"),
            issuer: FATA_ISSUER,
            discoveryUrl: FATA_DISCOVERY_URL,
            apiBase: FATA_API_BASE,
            redirectUri: FATA_REDIRECT_URI,
            tokenAuthMethod: readEnvOrDefault(
                "client_secret_basic",
                "FATA_TOKEN_AUTH_METHOD",
            ),
            scope: "openid profile action-completions:connect",
        },
    };
}

const OAUTH_CONFIGS = buildOauthConfigs();

function getConfig(tool) {
    return buildOauthConfigs()[tool];
}

module.exports = {
    OAUTH_CONFIGS,
    getConfig,
    readEnv,
    buildOauthConfigs,
};
