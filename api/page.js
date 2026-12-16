/**
 * Pages qui se partagent : profil, publication, projet, page pro et live.
 * Le HTML est celui de l'application, avec les balises d'aperçu de lien.
 * vercel.json indique le type (`kind`) et l'identifiant (`id`).
 */
const { createClient } = require("@supabase/supabase-js");
const { readReactShell } = require("../server/react-shell");
const { renderMeta } = require("../server/html-meta");
const { DEFAULT_PREVIEW, loadPreview } = require("../server/link-preview");

require("dotenv").config();
if (!globalThis.WebSocket) {
    globalThis.WebSocket = class DummyWebSocket {};
}

// Clé publique, la même que dans l'application (client/src/services/supabase.js).
const PUBLIC_URL = "https://ssbuagqwjptyhavinkxg.supabase.co";
const PUBLIC_KEY = "sb_publishable_o7_j9WXXd96YKXa-fmfs1Q_OEwNTh1M";
// Une personne qui ouvre la page ne doit pas attendre une base lente.
const TIMEOUT_MS = 3000;

let client = null;
function getClient() {
    const custom = process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY;
    client ??= createClient(
        custom ? process.env.SUPABASE_URL : PUBLIC_URL,
        custom ? process.env.SUPABASE_ANON_KEY : PUBLIC_KEY,
        { auth: { persistSession: false } },
    );
    return client;
}

const first = (value) => (Array.isArray(value) ? value[0] : value);

/** Adresse demandée, anciens liens compris : /profile?user=…&arc=…, /pagepro?user=…, /stream?id=… */
function target(query) {
    if (first(query.arc)) return ["arc", first(query.arc)];
    return [first(query.kind), first(query.id) || first(query.user)];
}

function createHandler({ db, shell = readReactShell, timeoutMs = TIMEOUT_MS } = {}) {
    return async (req, res) => {
        const html = shell();
        if (!html) {
            res.setHeader("Content-Type", "text/plain; charset=utf-8");
            return res.status(503).send("L’application React n’est pas construite.");
        }
        let preview = null;
        let failed = false;
        let timer;
        try {
            const [kind, id] = target(req.query || {});
            preview = await Promise.race([
                loadPreview(db || getClient(), kind, id),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error("délai dépassé")), timeoutMs);
                }),
            ]);
        } catch (error) {
            failed = true;
            console.error("[aperçu de lien]", error?.message || error);
        } finally {
            clearTimeout(timer);
        }
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", failed ? "no-store" : "s-maxage=300, stale-while-revalidate=86400");
        return res.status(200).send(renderMeta(html, { locale: "fr_FR", ...(preview || DEFAULT_PREVIEW) }));
    };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
module.exports.getClient = getClient;
