const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { test } = require("node:test");
const { createFakeSupabase, installFakeSupabase } = require("./helpers/fake-supabase");

process.env.SUPABASE_SERVICE_ROLE_KEY = "secret-du-serveur";
delete process.env.OAUTH_TOKEN_ENCRYPTION_KEY;
delete process.env.OAUTH_TOKEN_ENCRYPTION_KEY_PREVIOUS;
const tables = {};
installFakeSupabase(createFakeSupabase({ tables }));
const { encryptToken, decryptToken, getValidAccessToken } = require("../server/oauth-token-manager");

const KEY_A = crypto.randomBytes(32).toString("hex");
const KEY_B = crypto.randomBytes(32).toString("base64");
const RETIRED = "0123456789abcdef".repeat(4);

function encryptWith(hexKey, value) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", Buffer.from(hexKey, "hex"), iv);
    const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    return [iv, cipher.getAuthTag(), body].map((part) => part.toString("base64")).join(".");
}

test("sans clé dédiée, la clé vient du secret du serveur, jamais du code public", () => {
    const sealed = encryptToken("jeton");
    assert.equal(decryptToken(sealed), "jeton");
    const parts = sealed.split(".").map((part) => Buffer.from(part, "base64"));
    const decipher = crypto.createDecipheriv("aes-256-gcm", Buffer.from(RETIRED, "hex"), parts[0]);
    decipher.setAuthTag(parts[1]);
    assert.throws(() => Buffer.concat([decipher.update(parts[2]), decipher.final()]));
});

test("changer de clé garde les connexions existantes lisibles", () => {
    process.env.OAUTH_TOKEN_ENCRYPTION_KEY = KEY_A;
    const sealed = encryptToken("jeton");
    process.env.OAUTH_TOKEN_ENCRYPTION_KEY = KEY_B;
    assert.throws(() => decryptToken(sealed));
    process.env.OAUTH_TOKEN_ENCRYPTION_KEY_PREVIOUS = KEY_A;
    assert.equal(decryptToken(sealed), "jeton");
    delete process.env.OAUTH_TOKEN_ENCRYPTION_KEY_PREVIOUS;
});

test("un jeton écrit avec l'ancienne clé publique est relu puis chiffré à nouveau", async () => {
    process.env.OAUTH_TOKEN_ENCRYPTION_KEY = KEY_B;
    const before = encryptWith(RETIRED, "jeton-github");
    tables.user_oauth_tokens = [{ user_id: "u1", tool: "github", access_token_encrypted: before, refresh_token_encrypted: null, expires_at: null }];
    assert.equal(await getValidAccessToken("u1", "github"), "jeton-github");
    const after = tables.user_oauth_tokens[0].access_token_encrypted;
    assert.notEqual(after, before);
    assert.throws(() => {
        const [iv, tag, body] = after.split(".").map((part) => Buffer.from(part, "base64"));
        const decipher = crypto.createDecipheriv("aes-256-gcm", Buffer.from(RETIRED, "hex"), iv);
        decipher.setAuthTag(tag);
        decipher.update(body);
        decipher.final();
    });
    assert.equal(await getValidAccessToken("u1", "github"), "jeton-github");
});
