/**
 * Routes des notifications push du navigateur, montées sous /api/push :
 *
 *   GET    /config      clé publique VAPID (sans connexion)
 *   POST   /subscribe   enregistre cet appareil pour la personne connectée
 *   DELETE /subscribe   l'oublie
 *   POST   /test        envoie un essai sur ses propres appareils
 *   POST   /dispatch    envoie les push en attente
 *
 * L'identité vient toujours de la session, jamais du corps de la requête.
 * L'appareil Android / iOS s'enregistre par server/native-push-api.js.
 */

const express = require("express");
const { isAllowedPushEndpoint, isMissingSchema } = require("./push-service");

const MAX_DEVICES = 20;
const MAX_IDS = 500;
const TEST_INTERVAL_MS = 10000;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

function readSubscription(body) {
    const endpoint = String(body?.subscription?.endpoint || "");
    const p256dh = String(body?.subscription?.keys?.p256dh || "");
    const auth = String(body?.subscription?.keys?.auth || "");
    if (!isAllowedPushEndpoint(endpoint)) return null;
    if (!BASE64URL.test(p256dh) || !BASE64URL.test(auth)) return null;
    // Point P-256 non compressé (65 octets) et secret d'authentification (16 octets).
    const point = Buffer.from(p256dh, "base64url");
    if (point.length !== 65 || point[0] !== 4) return null;
    if (Buffer.from(auth, "base64url").length !== 16) return null;
    return { endpoint, keys: { p256dh, auth } };
}

function readTimeZone(value) {
    try {
        return new Intl.DateTimeFormat("en-CA", { timeZone: String(value || "UTC") }).resolvedOptions().timeZone;
    } catch {
        return "UTC";
    }
}

/** Réglages communs au navigateur et à l'application installée. */
function readDeviceSettings(body) {
    return {
        lang: /^en\b/i.test(String(body?.lang || "")) ? "en" : "fr",
        show_preview: body?.showPreview !== false,
        reminder_enabled: body?.reminders !== false,
        reminder_timezone: readTimeZone(body?.timezone),
    };
}

function readIds(value) {
    return Array.isArray(value)
        ? [...new Set(value.map(String).filter((id) => ID.test(id)))].slice(0, MAX_IDS)
        : [];
}

function createPushRouter({ supabase, push, authenticateRequest }) {
    if (!supabase?.from || !push || typeof authenticateRequest !== "function") {
        throw new TypeError("Push routes need a Supabase client, a push service and a session reader.");
    }

    const router = express.Router();
    router.use((_req, res, next) => {
        res.set("Cache-Control", "no-store");
        next();
    });

    const requireSession = async (req, res, next) => {
        try {
            const result = await authenticateRequest(req);
            if (result.error) return res.status(result.error.status).json({ error: result.error.message });
            req.userId = result.user.id;
            return next();
        } catch {
            return res.status(503).json({ error: "Session invérifiable pour le moment. Réessayez." });
        }
    };

    router.get("/config", (_req, res) => {
        res.json({ enabled: push.isWebReady(), publicKey: push.publicKey || null });
    });

    router.post("/subscribe", requireSession, async (req, res) => {
        if (!push.isWebReady()) {
            return res.status(503).json({ error: "Les notifications push ne sont pas encore activées sur XERA1." });
        }
        const subscription = readSubscription(req.body);
        if (!subscription) return res.status(400).json({ error: "Abonnement push invalide." });

        try {
            const row = {
                endpoint: subscription.endpoint,
                keys: subscription.keys,
                user_id: req.userId,
                ...readDeviceSettings(req.body),
                updated_at: new Date().toISOString(),
            };
            let { error } = await supabase.from("push_subscriptions").upsert(row, { onConflict: "endpoint" });
            if (error && isMissingSchema(error)) {
                // Migration pas encore appliquée : on garde au moins l'appareil.
                const { endpoint, keys, user_id } = row;
                ({ error } = await supabase
                    .from("push_subscriptions")
                    .upsert({ endpoint, keys, user_id }, { onConflict: "endpoint" }));
            }
            if (error) throw error;

            // Au-delà de vingt navigateurs, les plus anciens sont oubliés.
            const { data: devices } = await supabase
                .from("push_subscriptions")
                .select("endpoint")
                .eq("user_id", req.userId)
                .order("updated_at", { ascending: false })
                .range(MAX_DEVICES, MAX_DEVICES + 50);
            if (devices?.length) {
                await supabase
                    .from("push_subscriptions")
                    .delete()
                    .eq("user_id", req.userId)
                    .in("endpoint", devices.map((device) => device.endpoint));
            }
            return res.json({ ok: true });
        } catch (error) {
            console.error("[push] abonnement :", error?.code || error?.message || error);
            return res.status(isMissingSchema(error) ? 503 : 500).json({
                error: isMissingSchema(error)
                    ? "Les notifications push ne sont pas encore activées sur XERA1."
                    : "Impossible d’activer les notifications sur cet appareil. Réessayez.",
            });
        }
    });

    router.delete("/subscribe", requireSession, async (req, res) => {
        const endpoint = String(req.body?.endpoint || "");
        if (!endpoint) return res.status(400).json({ error: "Appareil manquant." });
        const { error } = await supabase
            .from("push_subscriptions")
            .delete()
            .eq("endpoint", endpoint)
            .eq("user_id", req.userId);
        if (error && !isMissingSchema(error)) {
            console.error("[push] désabonnement :", error.code || error.message);
            return res.status(500).json({ error: "Impossible de désactiver les notifications. Réessayez." });
        }
        return res.json({ ok: true });
    });

    const lastTest = new Map();
    router.post("/test", requireSession, async (req, res) => {
        const previous = lastTest.get(req.userId) || 0;
        if (Date.now() - previous < TEST_INTERVAL_MS) {
            return res.status(429).json({ error: "Patientez quelques secondes avant un nouvel essai." });
        }
        if (lastTest.size > 5000) lastTest.clear();
        lastTest.set(req.userId, Date.now());
        try {
            const { sent } = await push.sendTest(req.userId, String(req.body?.device || "") || null);
            return res.json({ ok: true, sent });
        } catch (error) {
            console.error("[push] essai :", error?.message || error);
            return res.status(500).json({ error: "L’essai n’a pas pu partir. Réessayez." });
        }
    });

    /**
     * Deux appelants : la base de données (identifiants des lignes créées, voir
     * la migration 20261214200100) et l'application, après une action de la
     * personne connectée (sans identifiant : on reprend ses dernières actions).
     *
     * Sans connexion, l'appel ne peut que hâter un push qui devait partir : le
     * serveur relit chaque ligne, n'envoie que les plus récentes, une seule fois,
     * et ne dit rien de ce qu'il a trouvé.
     */
    router.post("/dispatch", async (req, res) => {
        try {
            const notificationIds = readIds(req.body?.notificationIds);
            const messageIds = readIds(req.body?.messageIds);
            const jobs = [];
            if (notificationIds.length) jobs.push(push.deliverNotifications({ ids: notificationIds }));
            if (messageIds.length) jobs.push(push.deliverMessages({ ids: messageIds }));
            if (!jobs.length) {
                const result = await authenticateRequest(req);
                if (result.error) return res.status(result.error.status).json({ error: result.error.message });
                jobs.push(
                    push.deliverNotifications({ actorId: result.user.id }),
                    push.deliverMessages({ senderId: result.user.id }),
                );
            }
            const results = await Promise.allSettled(jobs);
            for (const result of results) {
                if (result.status === "rejected" && !isMissingSchema(result.reason)) {
                    console.warn("[push] envoi :", result.reason?.message || result.reason);
                }
            }
            return res.json({ ok: true });
        } catch (error) {
            console.warn("[push] envoi :", error?.message || error);
            return res.status(500).json({ error: "Envoi impossible." });
        }
    });

    return router;
}

module.exports = { createPushRouter, readDeviceSettings };
