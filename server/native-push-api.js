const express = require("express");
const { readDeviceSettings } = require("./push-api");
const { isMissingSchema } = require("./push-service");

const TOKEN_MAX_LENGTH = 4096;

function bearerToken(req) {
    const value = String(req.headers.authorization || "");
    const match = value.match(/^Bearer\s+(.+)$/i);
    return match ? match[1].trim() : "";
}

function createNativePushRouter({ supabase }) {
    if (!supabase?.auth?.getUser || !supabase?.from) {
        throw new TypeError("A Supabase client is required for native push routes.");
    }

    const router = express.Router();
    router.use(async (req, res, next) => {
        const accessToken = bearerToken(req);
        if (!accessToken) {
            return res.status(401).json({ error: "Missing authorization token" });
        }

        try {
            const { data, error } = await supabase.auth.getUser(accessToken);
            if (error || !data?.user?.id) {
                return res.status(401).json({ error: "Invalid session token" });
            }
            req.authenticatedUser = data.user;
            return next();
        } catch {
            return res.status(401).json({ error: "Invalid session token" });
        }
    });

    router.post("/register-device", async (req, res) => {
        const token = String(req.body?.token || "").trim();
        const platform = String(req.body?.platform || "").toLowerCase();
        if (token.length < 16 || token.length > TOKEN_MAX_LENGTH) {
            return res.status(400).json({ error: "Invalid device token" });
        }
        if (!["android", "ios"].includes(platform)) {
            return res.status(400).json({ error: "Unsupported device platform" });
        }

        try {
            const row = { token, user_id: req.authenticatedUser.id, platform };
            const save = (values) =>
                supabase.from("device_push_tokens").upsert(values, { onConflict: "token" });
            let { error } = await save({ ...row, ...readDeviceSettings(req.body) });
            // Langue et aperçu arrivent avec la migration 20261214200100.
            if (error && isMissingSchema(error)) ({ error } = await save(row));
            if (error) throw error;
            res.set("Cache-Control", "no-store").json({ ok: true });
        } catch (error) {
            console.error("register device token error:", error?.code || "database_error");
            res.status(400).json({ error: "Device registration failed" });
        }
    });

    router.delete("/register-device", async (req, res) => {
        const token = String(req.body?.token || "").trim();
        if (token.length < 16 || token.length > TOKEN_MAX_LENGTH) {
            return res.status(400).json({ error: "Invalid device token" });
        }

        try {
            const { error } = await supabase
                .from("device_push_tokens")
                .delete()
                .eq("token", token)
                .eq("user_id", req.authenticatedUser.id);
            if (error) throw error;
            res.set("Cache-Control", "no-store").json({ ok: true });
        } catch (error) {
            console.error("unregister device token error:", error?.code || "database_error");
            res.status(400).json({ error: "Device unregistration failed" });
        }
    });

    return router;
}

module.exports = { createNativePushRouter };
