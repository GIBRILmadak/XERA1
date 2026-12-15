/*
 * Serveur local : npm start, npm run dev.
 *
 * Il sert l'application React construite (client/dist) et confie toutes les
 * adresses /api au serveur utilisé en production (monetization-server.js) :
 * chaque route n'existe qu'en un seul exemplaire.
 *
 * Il n'envoie ni rappel ni notification de lui-même. Les rappels quotidiens
 * partent de la production, appelés par Vercel (/api/cron/daily).
 */
const path = require("node:path");
const express = require("express");
const dotenv = require("dotenv");

dotenv.config();

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error(
        "SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont obligatoires (voir .env.example).",
    );
    process.exit(1);
}

const api = require("./monetization-server");
const { reactShellPath } = require("./react-shell");
const { redirects, rewrites } = require("../vercel.json");

const PORT = Number(process.env.PORT) || 5050;
const REACT_BUILD = path.join(__dirname, "..", "client", "dist");

const app = express();
app.disable("x-powered-by");

app.get("/sitemap.xml", require("../api/sitemap"));
app.use((req, res, next) =>
    req.path === "/api" || req.path.startsWith("/api/") ? api(req, res, next) : next(),
);

// Anciennes adresses .html, les mêmes que sur Vercel.
for (const { source, destination } of redirects) {
    app.get(source, (req, res) => {
        const query = req.originalUrl.indexOf("?");
        res.redirect(302, destination + (query < 0 ? "" : req.originalUrl.slice(query)));
    });
}

// Pages dont les balises sont préparées pour les moteurs de recherche.
app.get("/", require("../api/home"));

// Pages partagées (profil, publication, projet…), avec les mêmes règles que Vercel.
const sharedPage = require("../api/page");
for (const { source, destination } of rewrites) {
    if (!destination.startsWith("/api/page?")) continue;
    const query = Object.fromEntries(new URLSearchParams(destination.split("?")[1]));
    app.get(source, (req, res) => {
        for (const [key, value] of Object.entries(query)) {
            req.query[key] = value.startsWith(":") ? req.params[value.slice(1)] : value;
        }
        return sharedPage(req, res);
    });
}

app.use(
    express.static(REACT_BUILD, {
        index: false,
        setHeaders(res, file) {
            // Seuls les fichiers de /assets ont un nom qui change avec leur contenu.
            const hashed = path.relative(REACT_BUILD, file).startsWith(`assets${path.sep}`);
            res.setHeader(
                "Cache-Control",
                hashed ? "public, max-age=31536000, immutable" : "no-cache",
            );
        },
    }),
);

// Toute autre adresse est une page de l'application.
app.use((req, res) => {
    if (!["GET", "HEAD"].includes(req.method)) return res.status(404).end();
    if (path.extname(req.path)) return res.status(404).type("text/plain").send("Fichier introuvable.");
    const shell = reactShellPath();
    if (!shell) {
        return res
            .status(503)
            .type("text/plain")
            .send("L’application React n’est pas construite : lancez npm run build:client.");
    }
    return res.sendFile(shell, { headers: { "Cache-Control": "no-cache" } });
});

if (require.main === module) {
    const server = app.listen(PORT, () => {
        console.log(`XERA1 : http://localhost:${PORT}`);
        require("./oauth-token-manager").startOAuthRefreshScheduler();
        require("./ingestion-queue").startIngestionWorker();
    });
    const stop = () => server.close(() => process.exit(0));
    process.on("SIGTERM", stop);
    process.on("SIGINT", stop);
}

module.exports = app;
