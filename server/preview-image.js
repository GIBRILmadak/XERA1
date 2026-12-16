/**
 * Image d'un aperçu de lien, toujours en JPEG. WhatsApp et LinkedIn ne lisent pas
 * les avatars dessinés (SVG intégré à la fiche), lisent mal le WebP et refusent
 * un GIF de plusieurs mégaoctets : on les convertit ici.
 */
const sharp = require("sharp");
const { canFetch, isEmbeddedSvg } = require("./preview-source");

const MAX_SVG_LENGTH = 200_000;
const MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024;
const MAX_PIXELS = 60_000_000;
const TIMEOUT_MS = 6000;

function decodeSvg(value) {
    const text = String(value);
    if (text.length > MAX_SVG_LENGTH) return null;
    const comma = text.indexOf(",");
    if (comma < 0) return null;
    const body = text.slice(comma + 1);
    try {
        const svg = /;base64/i.test(text.slice(0, comma)) ? Buffer.from(body, "base64") : Buffer.from(decodeURIComponent(body));
        // Un dessin seulement : ni image ni fichier externe.
        return /<(image|feImage|foreignObject|script)\b|<!ENTITY/i.test(svg.toString("utf8")) ? null : svg;
    } catch {
        return null;
    }
}

async function download(value, fetchImpl) {
    if (!canFetch(value)) return null;
    const response = await fetchImpl(value, { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok || !response.body) return null;
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
        size += chunk.length;
        if (size > MAX_DOWNLOAD_BYTES) return null;
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

/** Image JPEG, ou null si la source est inutilisable. `square` : visage ou logo. */
async function renderPreviewImage(source, { square = false, fetchImpl = fetch } = {}) {
    const drawing = isEmbeddedSvg(source);
    const input = drawing ? decodeSvg(source) : await download(source, fetchImpl);
    if (!input) return null;
    const image = sharp(input, { limitInputPixels: MAX_PIXELS, pages: 1, ...(drawing ? { density: 360 } : {}) }).rotate();
    const size = square ? { width: 640, height: 640, fit: "cover" } : { width: 1200, height: 1200, fit: "inside", withoutEnlargement: true };
    return image.resize(size).flatten({ background: "#ffffff" }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
}

module.exports = { renderPreviewImage };
