/**
 * Aperçu d'un lien XERA1 collé dans WhatsApp, LinkedIn, Facebook, X… : le titre,
 * le texte et surtout l'image du profil, de la publication, du projet, de la
 * page pro ou du live.
 *
 * Les données sont lues avec la clé publique : l'aperçu ne peut donc montrer que
 * ce qu'un visiteur sans compte voit déjà.
 */

const { createHash } = require("node:crypto");
const { BASE_URL, generateProfileSchema, generateProfessionalPageSchema, generateProjectSchema } = require("./seo-helpers");

const { canFetch, isEmbeddedSvg } = require("./preview-source");

const LOGO = `${BASE_URL}/icons/logo-512x512.png`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VIDEO = /\.(mp4|webm|mov|m4v)(\?|$)/i;

const DEFAULT_PREVIEW = {
    title: "XERA1 | Tracez votre progression",
    description: "Montrez la progression de vos projets, jour après jour. Des jalons, des preuves, des réussites et des obstacles.",
    url: `${BASE_URL}/`,
    image: LOGO,
    card: "summary",
};

/**
 * Adresse d'une image que les réseaux savent afficher. WhatsApp et LinkedIn
 * ignorent le SVG et lisent mal le WebP : Vercel les convertit en JPEG
 * (réglage « images » de vercel.json).
 */
function shareImage(value, width) {
    let url;
    try {
        url = new URL(String(value || "").trim(), BASE_URL);
    } catch {
        return null;
    }
    if (url.protocol !== "https:" || !value || VIDEO.test(url.pathname)) return null;
    if (url.hostname === "api.dicebear.com") {
        url.pathname = url.pathname.replace(/\/svg$/, "/png");
        // Au plus 256 chez eux ; LinkedIn ignore une image de moins de 200 pixels.
        url.searchParams.set("size", "256");
        return url.href;
    }
    // Photo Google : 96 pixels d'origine, trop petite pour un aperçu.
    if (/^lh\d\.googleusercontent\.com$/.test(url.hostname)) {
        return /=s\d+(-c)?$/.test(url.href) ? url.href.replace(/=s\d+(-c)?$/, "=s512-c") : url.href;
    }
    // Avatars illustrés : une copie JPEG est publiée à côté de chaque SVG.
    if (/^\/avatars\/openpeep-\d+\.svg$/.test(url.pathname) && /(^|\.)xera1\.xyz$/.test(url.hostname)) {
        return `${BASE_URL}${url.pathname.replace(/svg$/, "jpg")}`;
    }
    if (/\.svg$/i.test(url.pathname)) return null;
    if (url.hostname.endsWith(".supabase.co") || url.hostname === "media.broadside2037.com") {
        return `${BASE_URL}/_vercel/image?url=${encodeURIComponent(url.href)}&w=${width}&q=75`;
    }
    return url.href;
}

/** Image à convertir en JPEG par /api/apercu : avatar dessiné, WebP, GIF, AVIF. */
function needsConversion(value) {
    if (isEmbeddedSvg(value)) return true;
    try {
        return /\.(webp|gif|avif|heic)$/i.test(new URL(value, BASE_URL).pathname) && canFetch(new URL(value, BASE_URL).href);
    } catch {
        return false;
    }
}

/**
 * Première image utilisable. Grande pour un contenu, carrée et petite pour un
 * visage ou un logo. `owner` ([type, identifiant]) : page dont /api/apercu relira l'image.
 */
function pickImage(large, small, owner) {
    for (const [values, width, card] of [[large, 1200, "summary_large_image"], [small, 640, "summary"]]) {
        for (const raw of values) {
            const value = String(raw || "").trim();
            if (value && owner && needsConversion(value)) {
                const version = createHash("sha1").update(value).digest("hex").slice(0, 10);
                return {
                    image: `${BASE_URL}/api/apercu?kind=${owner[0]}&id=${encodeURIComponent(owner[1])}&v=${version}`,
                    card,
                    source: { value: isEmbeddedSvg(value) ? value : new URL(value, BASE_URL).href, square: width === 640 },
                };
            }
            const image = shareImage(value, width);
            if (image) return { image, card };
        }
    }
    return { image: LOGO, card: "summary" };
}

function shorten(value, max = 180) {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    return text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

async function read(query) {
    const { data, error } = await query;
    if (error) throw error;
    return data;
}

const loaders = {
    async profile(db, id) {
        if (!UUID.test(id)) return null;
        const user = await read(db.from("users").select("id, name, title, bio, avatar, social_links").eq("id", id).maybeSingle());
        if (!user) return null;
        const name = user.name || "Membre XERA1";
        const { data: arcs } = await db.from("arcs").select("id, title, description").eq("user_id", id).limit(10);
        const links = user.social_links || {};
        const person = { ...user, website: links.website || links.site, github: links.github, twitter: links.twitter || links.x, linkedin: links.linkedin };
        return {
            title: `${name} sur XERA1`,
            description: shorten(user.bio || user.title) || `Découvrez les projets et les preuves de ${name}.`,
            url: `${BASE_URL}/u/${id}`,
            type: "profile",
            imageAlt: `Photo de profil de ${name}`,
            ...pickImage([], [user.avatar], ["profile", id]),
            schemas: [generateProfileSchema(person, arcs || [])].filter(Boolean),
        };
    },

    async post(db, id) {
        if (!UUID.test(id)) return null;
        const post = await read(
            db
                .from("content")
                .select("id, title, description, media_url, media_urls, metadata, author_type, page:professional_pages!content_page_id_fkey(name, avatar_url), users(name, avatar), arcs(title, media_url)")
                .eq("id", id)
                .eq("is_deleted", false)
                .maybeSingle(),
        );
        if (!post) return null;
        const byPage = post.author_type === "PAGE_PRO" && post.page;
        const author = (byPage ? post.page.name : post.users?.name) || "un membre";
        const title = shorten(post.title, 90);
        return {
            title: title ? `${title} — ${author}` : `Une publication de ${author} sur XERA1`,
            description: shorten(post.description) || (post.arcs?.title ? `Projet : ${shorten(post.arcs.title)}` : `À voir sur XERA1, par ${author}.`),
            url: `${BASE_URL}/share/${id}`,
            type: "article",
            imageAlt: title || `Publication de ${author}`,
            // Vidéo : son image, sinon la couverture du projet. Texte seul : la photo de l'auteur.
            ...pickImage(
                [post.metadata?.poster_url, post.media_url, ...(post.media_urls || []), VIDEO.test(post.media_url || "") && post.arcs?.media_url],
                [byPage ? post.page.avatar_url : post.users?.avatar],
                ["post", id],
            ),
        };
    },

    async arc(db, id) {
        if (!UUID.test(id)) return null;
        const arc = await read(
            db.from("arcs").select("id, title, goal, description, media_url, user_id, created_at, users!arcs_user_id_fkey(id, name, avatar)").eq("id", id).maybeSingle(),
        );
        if (!arc) return null;
        const author = arc.users?.name || "un membre";
        return {
            title: `${shorten(arc.title, 90)} — projet de ${author}`,
            description: shorten(arc.goal || arc.description) || `Suivez la progression de ce projet sur XERA1.`,
            url: `${BASE_URL}/arc/${id}`,
            type: "article",
            imageAlt: shorten(arc.title, 90),
            ...pickImage([arc.media_url], [arc.users?.avatar], ["arc", id]),
            schemas: [generateProjectSchema(arc, arc.users || {})].filter(Boolean),
        };
    },

    async page(db, id) {
        if (!/^[\w-]{1,120}$/.test(id)) return null;
        const page = await read(
            db.from("professional_pages").select("id, name, slug, bio, description, avatar_url, banner_url, website_url").eq(UUID.test(id) ? "id" : "slug", id).maybeSingle(),
        );
        if (!page) return null;
        return {
            title: `${page.name} sur XERA1`,
            description: shorten(page.bio || page.description) || `La page professionnelle de ${page.name}.`,
            url: `${BASE_URL}/page/${encodeURIComponent(page.slug || page.id)}`,
            imageAlt: page.name,
            ...(page.avatar_url ? pickImage([], [page.avatar_url], ["page", id]) : pickImage([page.banner_url], [], ["page", id])),
            schemas: [generateProfessionalPageSchema({ ...page, logo: page.avatar_url, website: page.website_url })].filter(Boolean),
        };
    },

    async live(db, id) {
        if (!UUID.test(id)) return null;
        const live = await read(
            db.from("streaming_sessions").select("id, title, description, thumbnail_url, status, is_private, users(name, avatar)").eq("id", id).maybeSingle(),
        );
        if (!live || live.is_private) return null;
        const author = live.users?.name || "un membre";
        return {
            title: `${live.status === "live" ? "🔴 En direct : " : ""}${shorten(live.title, 80) || "Live"} — ${author}`,
            description: shorten(live.description) || `Le live de ${author} sur XERA1.`,
            url: `${BASE_URL}/live/${id}`,
            type: "video.other",
            imageAlt: `Live de ${author}`,
            ...pickImage([live.thumbnail_url], [live.users?.avatar], ["live", id]),
        };
    },
};

/** Aperçu demandé, ou null si la page n'existe pas ou n'est pas publique. */
async function loadPreview(db, kind, id) {
    if (!Object.hasOwn(loaders, kind) || !id) return null;
    return loaders[kind](db, String(id));
}

/** Image d'origine à convertir pour cette page, ou null. */
async function previewSource(db, kind, id) {
    return (await loadPreview(db, kind, id))?.source || null;
}

module.exports = { DEFAULT_PREVIEW, loadPreview, previewSource, shareImage };
