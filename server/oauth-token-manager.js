const crypto = require("crypto");
const { getConfig } = require("./oauth-configs");
const { createOAuthTokenRequest } = require("./oauth-token-request");
const { createSupabaseServiceClient } = require("./supabase-service-client");

const supabase = createSupabaseServiceClient();

const ENCRYPTION_ALGORITHM = "aes-256-gcm";
const ENCRYPTION_IV_BYTES = 12;
// Ancienne clé écrite dans le code, donc connue de tous : elle ne sert plus qu'à
// relire les jetons enregistrés avant son retrait, aussitôt chiffrés à nouveau.
const RETIRED_PUBLIC_KEY = "0123456789abcdef".repeat(4);

function parseKey(raw, name) {
    const value = String(raw || "").trim();
    if (!value) return null;
    const buffer = Buffer.from(value, value.includes("=") ? "base64" : "hex");
    if (buffer.length !== 32) {
        throw new Error(`${name} must be 32 bytes long (hex or base64)`);
    }
    return buffer;
}

/** Sans clé dédiée, on en dérive une du secret du serveur : jamais d'une valeur publique. */
function derivedKey() {
    const secret = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "");
    if (!secret) return null;
    return Buffer.from(crypto.hkdfSync("sha256", secret, "xera1", "oauth-tokens", 32));
}

let missingKeyReported = false;
/** Clés de lecture ; la première est aussi celle d'écriture. */
function encryptionKeys() {
    const current = parseKey(process.env.OAUTH_TOKEN_ENCRYPTION_KEY, "OAUTH_TOKEN_ENCRYPTION_KEY");
    const previous = parseKey(
        process.env.OAUTH_TOKEN_ENCRYPTION_KEY_PREVIOUS,
        "OAUTH_TOKEN_ENCRYPTION_KEY_PREVIOUS",
    );
    const derived = derivedKey();
    if (!current && !derived) throw new Error("OAUTH_TOKEN_ENCRYPTION_KEY is required.");
    if (!current && !missingKeyReported) {
        missingKeyReported = true;
        console.warn(
            "[OAuth] OAUTH_TOKEN_ENCRYPTION_KEY absente : clé dérivée de SUPABASE_SERVICE_ROLE_KEY. Si celle-ci change, les outils connectés devront être reliés à nouveau.",
        );
    }
    return (current ? [current, previous, derived] : [derived, previous]).filter(Boolean);
}

function encryptToken(value) {
    if (!value) return null;
    const iv = crypto.randomBytes(ENCRYPTION_IV_BYTES);
    const cipher = crypto.createCipheriv(ENCRYPTION_ALGORITHM, encryptionKeys()[0], iv);
    const ciphertext = Buffer.concat([
        cipher.update(value, "utf8"),
        cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    return [
        iv.toString("base64"),
        tag.toString("base64"),
        ciphertext.toString("base64"),
    ].join(".");
}

function openToken(parts, key) {
    const [iv, tag, ciphertext] = parts.map((part) => Buffer.from(part, "base64"));
    const decipher = crypto.createDecipheriv(ENCRYPTION_ALGORITHM, key, iv, { authTagLength: 16 });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

/** Renvoie le jeton en clair, et s'il faut le chiffrer avec la clé actuelle. */
function readToken(payload) {
    if (!payload) return { value: null, stale: false };
    const parts = String(payload).split(".");
    if (parts.length !== 3) return { value: null, stale: false };

    const keys = [...encryptionKeys(), Buffer.from(RETIRED_PUBLIC_KEY, "hex")];
    let failure = null;
    for (const [index, key] of keys.entries()) {
        try {
            return { value: openToken(parts, key), stale: index > 0 };
        } catch (error) {
            failure ??= error;
        }
    }
    throw failure;
}

const decryptToken = (payload) => readToken(payload).value;

/** Chiffre à nouveau, avec la clé actuelle, les jetons écrits avec une ancienne. */
async function renewEncryption(record) {
    const updates = {};
    for (const column of ["access_token_encrypted", "refresh_token_encrypted"]) {
        const { value, stale } = readToken(record[column]);
        if (value && stale) updates[column] = encryptToken(value);
    }
    if (!Object.keys(updates).length) return;
    const { error } = await supabase
        .from("user_oauth_tokens")
        .update(updates)
        .eq("user_id", record.user_id)
        .eq("tool", record.tool);
    if (error) console.warn("[OAuth] jeton non rechiffré :", error.message);
}

async function refreshOAuthToken(userId, tool) {
    const config = getConfig(tool);
    if (!config) {
        throw new Error(`Refresh non supporté pour ${tool}`);
    }

    const { data: tokenRecord, error: tokenError } = await supabase
        .from("user_oauth_tokens")
        .select("*")
        .eq("user_id", userId)
        .eq("tool", tool)
        .single();

    if (tokenError || !tokenRecord) {
        throw new Error("Jeton OAuth introuvable pour actualisation");
    }

    const refreshToken = decryptToken(tokenRecord.refresh_token_encrypted);
    if (!refreshToken) {
        throw new Error("Refresh token manquant");
    }

    const request = createOAuthTokenRequest(tool, {
        grant_type: "refresh_token",
        refresh_token: refreshToken,
    });

    const response = await fetch(request.url, {
        method: request.method,
        headers: request.headers,
        body: request.body,
        signal: AbortSignal.timeout(10000),
    });

    const data = await response.json();
    if (!response.ok || !data?.access_token) {
        await supabase
            .from("user_oauth_tokens")
            .update({ status: "expired", updated_at: new Date().toISOString() })
            .eq("user_id", userId)
            .eq("tool", tool);
        throw new Error(`Échec de rafraîchissement du token OAuth pour ${tool} (${response.status})`);
    }

    const updates = {
        access_token_encrypted: encryptToken(data.access_token),
        expires_at: new Date(
            Date.now() + (Number(data.expires_in) || 3600) * 1000,
        ).toISOString(),
        last_refresh_at: new Date().toISOString(),
        status: "active",
        updated_at: new Date().toISOString(),
    };

    updates.refresh_token_encrypted = data.refresh_token
        ? encryptToken(data.refresh_token)
        : tokenRecord.refresh_token_encrypted;

    await supabase
        .from("user_oauth_tokens")
        .update(updates)
        .eq("user_id", userId)
        .eq("tool", tool);

    return updates.access_token_encrypted;
}

async function getValidAccessToken(userId, tool) {
    const { data: tokenRecord, error } = await supabase
        .from("user_oauth_tokens")
        .select("*")
        .eq("user_id", userId)
        .eq("tool", tool)
        .single();

    if (error || !tokenRecord) {
        throw new Error("Jeton OAuth introuvable");
    }

    await renewEncryption(tokenRecord).catch((renewError) => {
        console.warn("[OAuth] jeton illisible :", renewError?.message || renewError);
    });

    const expiresAt = tokenRecord.expires_at
        ? new Date(tokenRecord.expires_at).getTime()
        : 0;
    if (!expiresAt) {
        const accessToken = decryptToken(tokenRecord.access_token_encrypted);
        if (!accessToken) throw new Error("Jeton OAuth invalide ou illisible");
        return accessToken;
    }
    if (Date.now() + 10 * 60 * 1000 >= expiresAt) {
        await refreshOAuthToken(userId, tool);
        const { data: refreshedRecord } = await supabase
            .from("user_oauth_tokens")
            .select("access_token_encrypted")
            .eq("user_id", userId)
            .eq("tool", tool)
            .single();

        const accessToken = decryptToken(refreshedRecord.access_token_encrypted);
        if (!accessToken) throw new Error("Jeton OAuth actualisé illisible");
        return accessToken;
    }

    const accessToken = decryptToken(tokenRecord.access_token_encrypted);
    if (!accessToken) throw new Error("Jeton OAuth illisible");
    return accessToken;
}

async function refreshTokensExpiringSoon(
    windowMs = 12 * 60 * 60 * 1000,
    limit = 25,
) {
    const threshold = new Date(Date.now() + windowMs).toISOString();
    const { data: tokens, error } = await supabase
        .from("user_oauth_tokens")
        .select("user_id,tool,expires_at")
        .lt("expires_at", threshold)
        .eq("status", "active")
        .limit(limit);

    if (error) {
        console.error("Erreur de lecture des tokens à actualiser", error);
        return { ok: false, error };
    }

    const results = [];
    for (const token of tokens || []) {
        if (!getConfig(token.tool)) continue;
        try {
            await refreshOAuthToken(token.user_id, token.tool);
            results.push({
                user_id: token.user_id,
                tool: token.tool,
                ok: true,
            });
        } catch (refreshError) {
            console.warn(
                `Échec rafraîchissement token ${token.tool} pour ${token.user_id}:`,
                refreshError?.message || refreshError,
            );
            results.push({
                user_id: token.user_id,
                tool: token.tool,
                ok: false,
                error: String(refreshError),
            });
        }
    }

    return { ok: true, refreshed: results };
}

function startOAuthRefreshScheduler() {
    const interval =
        Number(process.env.OAUTH_REFRESH_INTERVAL_MS) || 60 * 60 * 1000;
    console.info(
        "[OAuth Token Manager] Scheduler démarré, interval:",
        interval,
    );
    setInterval(async () => {
        try {
            await refreshTokensExpiringSoon();
        } catch (error) {
            console.error(
                "[OAuth Token Manager] Erreur de rafraîchissement périodique",
                error,
            );
        }
    }, interval);
}

module.exports = {
    encryptToken,
    decryptToken,
    getValidAccessToken,
    refreshOAuthToken,
    refreshTokensExpiringSoon,
    startOAuthRefreshScheduler,
};
