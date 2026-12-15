const { readReactShell } = require("../server/react-shell");
const { renderMeta } = require("../server/html-meta");
const {
    generateOrganizationSchema,
    generateWebsiteSchema,
    generateWebApplicationSchema
} = require("../server/seo-helpers");

module.exports = async (req, res) => {
    let title = "XERA1 — Proof of Building Platform for Developers & Builders";
    let description =
        "XERA1 is a Proof of Building platform that helps developers, students, founders, designers and technology creators document what they build, track progress, and build a reputation based on actual work.";
    let keywords =
        "XERA1, Proof of Building, developer portfolio, builder reputation, technical progress, project documentation, project evidence, verifiable achievements";
    let image = "https://xera1.xyz/icons/logo-512x512.png";
    let url = "https://xera1.xyz/";

    try {
        let html = readReactShell();
        if (!html) {
            res.setHeader("Content-Type", "text/plain; charset=utf-8");
            return res.status(503).send("L’application React n’est pas construite.");
        }

        html = renderMeta(html, {
            title,
            description,
            keywords,
            image,
            url,
            card: "summary",
            schemas: [
                generateOrganizationSchema(),
                generateWebsiteSchema(),
                generateWebApplicationSchema(),
            ],
        });

        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate");
        return res.status(200).send(html);
    } catch (error) {
        console.error("Erreur rendu de l’accueil React:", error);
        return res.status(503).send("L’application React est temporairement indisponible.");
    }
};
