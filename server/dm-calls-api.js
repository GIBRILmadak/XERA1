const crypto = require("node:crypto");
const express = require("express");

function bearerToken(req) {
    const match = String(req.headers.authorization || "").match(/^Bearer\s+(.+)$/i);
    return match ? match[1].trim() : "";
}

function createDmCallsRouter({ supabase, env = process.env, now = () => Date.now() }) {
    if (!supabase?.auth?.getUser) {
        throw new TypeError("A Supabase client is required for DM call routes.");
    }
    const router = express.Router();
    router.get("/ice-servers", async (req, res) => {
        const accessToken = bearerToken(req);
        if (!accessToken) return res.status(401).json({ error: "Missing authorization token" });
        try {
            const { data, error } = await supabase.auth.getUser(accessToken);
            if (error || !data?.user?.id) return res.status(401).json({ error: "Invalid session token" });

            const iceServers = [{ urls: "stun:stun.l.google.com:19302" }];
            const urls = String(env.DM_TURN_URLS || "")
                .split(",")
                .map((value) => value.trim())
                .filter((value) => /^(turns?):[^\s,]+$/i.test(value));
            const sharedSecret = String(env.DM_TURN_SHARED_SECRET || "");
            if (urls.length && sharedSecret) {
                const expiresAt = Math.floor(now() / 1000) + 60 * 60;
                const username = `${expiresAt}:${data.user.id}`;
                const credential = crypto.createHmac("sha1", sharedSecret).update(username).digest("base64");
                iceServers.push({ urls, username, credential });
            }

            res.set("Cache-Control", "no-store, private").json({ iceServers, turnConfigured: iceServers.length > 1 });
        } catch {
            res.status(401).json({ error: "Invalid session token" });
        }
    });
    return router;
}

module.exports = { createDmCallsRouter };
