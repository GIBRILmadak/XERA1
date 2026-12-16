const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");
const { createHandler } = require("../api/page");
const apercu = require("../api/apercu");
const { shareImage } = require("../server/link-preview");
const { rewrites } = require("../vercel.json");

const SHELL = `<!doctype html><html><head><title>XERA1</title>
<meta name="description" content="défaut" />
<meta property="og:title" content="défaut" />
<meta name="twitter:card" content="summary_large_image" />
</head><body><div id="root"></div></body></html>`;
const ID = "3f1c9c1e-0d6b-4c58-9a39-1c1f0f3a5b11";
const MEDIA = "https://ssbuagqwjptyhavinkxg.supabase.co/storage/v1/object/public/media";
const jpeg = (tag, kind) => assert.match(tag, new RegExp(`^https://xera1\\.xyz/api/apercu\\?kind=${kind}&id=${ID}&v=[0-9a-f]{10}$`));
const converted = (url, width) => `https://xera1.xyz/_vercel/image?url=${encodeURIComponent(url)}&w=${width}&q=75`;

/** Base minimale : une ligne par table. */
function fakeDb(rows) {
    return {
        from(table) {
            const result = { data: rows[table] ?? null, error: null };
            const query = { select: () => query, eq: () => query, maybeSingle: async () => result, limit: async () => ({ data: [], error: null }) };
            return query;
        },
    };
}

async function open(query, rows, options = {}) {
    let body = "";
    const headers = {};
    const res = { setHeader: (k, v) => { headers[k] = v; }, status: (code) => { assert.equal(code, 200); return res; }, send: (html) => { body = html; } };
    await createHandler({ db: fakeDb(rows), shell: () => SHELL, ...options })({ query }, res);
    const tag = (key) => body.match(new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)"`))?.[1].replace(/&amp;/g, "&");
    return { body, headers, tag };
}

test("a profile link shows the member's photo", async () => {
    const { tag, body } = await open({ kind: "profile", id: ID }, { users: { id: ID, name: "Amina", bio: "Je construis.", avatar: `${MEDIA}/avatars/a.jpg` } });
    assert.equal(tag("og:title"), "Amina sur XERA1");
    assert.equal(tag("og:description"), "Je construis.");
    assert.equal(tag("og:image"), converted(`${MEDIA}/avatars/a.jpg`, 640));
    assert.equal(tag("twitter:image"), tag("og:image"));
    assert.equal(tag("og:url"), `https://xera1.xyz/u/${ID}`);
    assert.equal(body.match(/property="og:title"/g).length, 1);
});

test("a post link shows its picture, a video shows its still, a text shows its author", async () => {
    const author = { name: "Jonas", avatar: `${MEDIA}/avatars/j.webp` };
    const image = await open({ kind: "post", id: ID }, { content: { title: "Boîtier", media_url: `${MEDIA}/content/p.webp`, users: author } });
    jpeg(image.tag("og:image"), "post");
    assert.equal(image.tag("twitter:card"), "summary_large_image");

    const video = { title: "Démo", type: "video", media_url: `${MEDIA}/content/v.mp4`, users: author, arcs: { title: "Caisse", media_url: `${MEDIA}/arcs/c.webp` } };
    const still = await open({ kind: "post", id: ID }, { content: { ...video, metadata: { poster_url: `${MEDIA}/content/v-apercu.jpg` } } });
    assert.equal(still.tag("og:image"), converted(`${MEDIA}/content/v-apercu.jpg`, 1200));
    const older = await open({ kind: "post", id: ID }, { content: video });
    jpeg(older.tag("og:image"), "post");

    const text = await open({ kind: "post", id: ID }, { content: { title: "Pause", users: author } });
    jpeg(text.tag("og:image"), "post");
    assert.equal(text.tag("twitter:card"), "summary");
});

test("projects, pro pages and lives have their own preview; private lives do not", async () => {
    const arc = await open({ kind: "profile", user: "x", arc: ID }, { arcs: { id: ID, title: "Station météo", goal: "Mesurer", media_url: `${MEDIA}/arcs/m.webp` } });
    assert.match(arc.tag("og:title"), /^Station météo/);
    const page = await open({ kind: "page", id: "studio-lumbi" }, { professional_pages: { id: ID, slug: "studio-lumbi", name: "Studio Lumbi", avatar_url: `${MEDIA}/pages/l.webp` } });
    assert.equal(page.tag("og:url"), "https://xera1.xyz/page/studio-lumbi");
    const live = { id: ID, title: "Synchro", status: "live", users: { name: "Grace" } };
    assert.match((await open({ kind: "live", id: ID }, { streaming_sessions: live })).tag("og:title"), /En direct/);
    assert.doesNotMatch((await open({ kind: "live", id: ID }, { streaming_sessions: { ...live, is_private: true } })).body, /Synchro|Grace/);
});

test("member text cannot inject code in the page", async () => {
    const { body, tag } = await open({ kind: "profile", id: ID }, { users: { id: ID, name: "</title><script>alert(1)</script>", bio: '"><img src=x onerror=alert(1)> $& </script><script>alert(2)</script>' } });
    assert.doesNotMatch(body, /<script>alert|<img/);
    assert.equal(body.match(/<\/head>/g).length, 1);
    assert.match(tag("og:description"), /\$/);
});

test("an unknown page or a database failure still opens the app", async () => {
    const missing = await open({ kind: "profile", id: "nouveau" }, {});
    assert.match(missing.body, /id="root"/);
    assert.equal(missing.tag("og:image"), "https://xera1.xyz/icons/logo-512x512.png");
    const slow = { from: () => { const q = { select: () => q, eq: () => q, maybeSingle: () => new Promise(() => {}) }; return q; } };
    const late = await open({ kind: "profile", id: ID }, {}, { db: slow, timeoutMs: 20 });
    assert.match(late.body, /id="root"/);
    assert.equal(late.headers["Cache-Control"], "no-store");
});

test("image formats that WhatsApp ignores are replaced", () => {
    assert.equal(shareImage("https://xera1.xyz/avatars/openpeep-07.svg", 640), "https://xera1.xyz/avatars/openpeep-07.jpg");
    assert.ok(fs.existsSync("client/public/avatars/openpeep-49.jpg"));
    assert.equal(shareImage("https://api.dicebear.com/11.x/adventurer/svg?seed=Kofi", 640), "https://api.dicebear.com/11.x/adventurer/png?seed=Kofi&size=256");
    assert.equal(shareImage("https://lh3.googleusercontent.com/a/abc=s96-c", 640), "https://lh3.googleusercontent.com/a/abc=s512-c");
    for (const value of [null, "", "javascript:alert(1)", "data:image/svg+xml,<svg/>", "http://exemple.com/a.jpg", `${MEDIA}/v.mp4`]) assert.equal(shareImage(value, 640), null);
});

test("every address people share goes through the preview", () => {
    const sources = rewrites.filter((rule) => rule.destination.startsWith("/api/page?")).map((rule) => rule.source);
    for (const source of ["/profile/:id", "/u/:id", "/share/:id", "/arc/:id", "/page/:slug", "/live/:id"]) assert.ok(sources.includes(source), source);
});

/** Ce que reçoit un réseau qui demande l'image. */
async function image(rows, { kind = "profile", fetchImpl } = {}) {
    const headers = {};
    let status = 0;
    let body;
    const res = { setHeader: (k, v) => { headers[k] = v; }, status: (code) => { status = code; return res; }, send: (value) => { body = value; } };
    await apercu.createHandler({ db: fakeDb(rows), fetchImpl })({ query: { kind, id: ID } }, res);
    return { headers, status, body };
}
const svg = (inner = "") => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="#c9d9eb"/>${inner}</svg>`).toString("base64")}`;

test("an avatar drawn in the profile becomes a real picture", async () => {
    const rows = { users: { id: ID, name: "Léa", avatar: svg() } };
    jpeg((await open({ kind: "profile", id: ID }, rows)).tag("og:image"), "profile");
    const { status, headers, body } = await image(rows);
    assert.equal(status, 200);
    assert.equal(headers["Content-Type"], "image/jpeg");
    const meta = await require("sharp")(body).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ["jpeg", 640, 640]);
});

test("the picture service never opens an address chosen by a member", async () => {
    let calls = 0;
    const fetchImpl = async () => { calls += 1; throw new Error("interdit"); };
    for (const avatar of ["https://169.254.169.254/a.webp", "http://localhost/a.gif", "https://exemple.com/a.webp", svg('<image href="file:///etc/passwd"/>')]) {
        const { status, headers } = await image({ users: { id: ID, name: "X", avatar } }, { fetchImpl });
        assert.equal(status, 302);
        assert.equal(headers.Location, "https://xera1.xyz/icons/logo-512x512.png");
    }
    assert.equal(calls, 0);
});
