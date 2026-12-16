/** Images que /api/apercu sait lire (sans charger la bibliothèque de conversion). */

// L'adresse d'un avatar est choisie par le membre : on ne va chercher une image
// que chez ces hébergeurs, jamais sur une adresse interne.
const ALLOWED_HOST = /^(ssbuagqwjptyhavinkxg\.supabase\.co|media\.broadside2037\.com|xera1\.xyz|(media\d*|i)\.giphy\.com|lh\d\.googleusercontent\.com)$/;

const isEmbeddedSvg = (value) => /^data:image\/svg\+xml[;,]/i.test(String(value || ""));

function canFetch(value) {
    try {
        const url = new URL(value);
        return url.protocol === "https:" && !url.port && ALLOWED_HOST.test(url.hostname);
    } catch {
        return false;
    }
}

module.exports = { canFetch, isEmbeddedSvg };
