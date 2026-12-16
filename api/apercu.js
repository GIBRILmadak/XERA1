/**
 * Photo de profil ou photo d'une publication en JPEG, pour les aperçus de liens.
 * Adresse : /api/apercu?kind=profile&id=…&v=… (`v` change avec l'image, pour que
 * les réseaux ne gardent pas l'ancienne).
 */
const { getClient } = require("./page");
const { DEFAULT_PREVIEW, previewSource } = require("../server/link-preview");
const { renderPreviewImage } = require("../server/preview-image");

function createHandler({ db, fetchImpl } = {}) {
    return async (req, res) => {
        const first = (value) => (Array.isArray(value) ? value[0] : value);
        try {
            const source = await previewSource(db || getClient(), first(req.query?.kind), first(req.query?.id));
            const image = source && (await renderPreviewImage(source.value, { square: source.square, ...(fetchImpl ? { fetchImpl } : {}) }));
            if (image) {
                res.setHeader("Content-Type", "image/jpeg");
                res.setHeader("X-Content-Type-Options", "nosniff");
                res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400");
                return res.status(200).send(image);
            }
        } catch (error) {
            console.error("[image d'aperçu]", error?.message || error);
        }
        res.setHeader("Cache-Control", "public, s-maxage=300");
        res.setHeader("Location", DEFAULT_PREVIEW.image);
        return res.status(302).send("");
    };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
