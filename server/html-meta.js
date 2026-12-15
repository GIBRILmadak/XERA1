/** Place les balises d'une page (titre, aperçu de lien, données structurées) dans le HTML de l'application. */

const escapeHtml = (value) =>
    String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

function setMeta(html, attribute, key, value) {
    const existing = new RegExp(`\\s*<meta[^>]*?${attribute}="${key}"[^>]*>`, "gi");
    const cleaned = html.replace(existing, "");
    if (!value) return cleaned;
    return cleaned.replace(
        "</head>",
        () => `    <meta ${attribute}="${key}" content="${escapeHtml(value)}" />\n</head>`,
    );
}

/**
 * Les textes viennent des membres : tout est échappé, y compris dans le JSON-LD,
 * où « </script> » suffirait à exécuter du code chez les visiteurs.
 */
function renderMeta(html, { title, description, url, image, imageAlt, card, type, locale, keywords, schemas = [] }) {
    let page = html
        .replace(/<title>[^]*?<\/title>/i, () => `<title>${escapeHtml(title)}</title>`)
        .replace(/\s*<link[^>]*?rel="canonical"[^>]*>/gi, "")
        .replace("</head>", () => `    <link rel="canonical" href="${escapeHtml(url)}" />\n</head>`);

    const tags = [
        ["name", "keywords", keywords],
        ["name", "description", description],
        ["property", "og:site_name", "XERA1"],
        ["property", "og:locale", locale],
        ["property", "og:type", type || "website"],
        ["property", "og:title", title],
        ["property", "og:description", description],
        ["property", "og:url", url],
        ["property", "og:image", image],
        ["property", "og:image:alt", imageAlt],
        ["name", "twitter:card", card || "summary_large_image"],
        ["name", "twitter:title", title],
        ["name", "twitter:description", description],
        ["name", "twitter:image", image],
    ];
    for (const [attribute, key, value] of tags) page = setMeta(page, attribute, key, value);

    if (schemas.length) {
        const json = JSON.stringify(schemas, null, 2).replace(/</g, "\\u003c");
        page = page.replace("</head>", () => `<script type="application/ld+json">\n${json}\n</script>\n</head>`);
    }
    return page;
}

module.exports = { escapeHtml, renderMeta };
