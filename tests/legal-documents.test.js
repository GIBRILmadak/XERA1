const assert = require("node:assert/strict");
const fs = require("node:fs");
const { test } = require("node:test");

const load = () => import("../client/src/lib/legal/index.js");
const loadDocs = async () => {
    const { LEGAL_DOCS, LEGAL_DOCS_EN } = await load();
    return [...LEGAL_DOCS, ...LEGAL_DOCS_EN];
};
const server = fs.readFileSync("server/monetization-server.js", "utf8");

/** Tous les textes d'un document, cellules de tableau comprises. */
function texts(doc) {
    const blocks = doc.sections.flatMap((section) => section.blocks).flatMap((block) => {
        if (typeof block === "string" || Array.isArray(block)) return block;
        if (block.table) return [block.table.head, ...block.table.rows].flat();
        return block.sub || [];
    });
    return [doc.title, doc.intro, ...doc.summary, ...doc.sections.map((section) => section.title), ...blocks];
}

test("each legal document is complete and has unique section ids", async () => {
    for (const doc of await loadDocs()) {
        const ids = doc.sections.map((section) => section.id);
        assert.equal(new Set(ids).size, ids.length, `${doc.slug}: duplicate id`);
        for (const text of texts(doc)) {
            assert.ok(text.trim(), `${doc.slug}: empty text`);
            assert.doesNotMatch(text, /à compléter|lorem|todo|xxx|\[[^\]]*\](?!\()/i, doc.slug);
        }
    }
});

test("each internal link leads to an existing page and section", async () => {
    const docs = await loadDocs();
    const routes = [...fs.readFileSync("client/src/App.jsx", "utf8").matchAll(/path="\/?([^"]+)"/g)].map((match) => `/${match[1]}`);
    for (const doc of docs) {
        assert.ok(routes.includes(doc.path), `${doc.path} has no route`);
        for (const [, href] of texts(doc).join("\n").matchAll(/\]\(([^)]+)\)/g)) {
            if (/^(mailto:|https:)/.test(href)) continue;
            const [path, hash] = href.split("#");
            if (path) assert.ok(routes.includes(path), `${doc.slug}: ${href}`);
            if (!hash) continue;
            const target = path ? docs.find((item) => item.path === path) : doc;
            assert.ok(target?.sections.some((section) => section.id === hash), `${doc.slug}: ${href}`);
        }
    }
});

/** Ce qui doit rester identique d'une langue à l'autre : sections, forme des blocs, liens et nombres. */
function skeleton(doc) {
    const links = (text) => [...text.matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1]);
    const numbers = (text) => (text.replace(/\]\([^)]+\)/g, "").match(/\d[\d ,.]*/g) || []).map((n) => n.replace(/\D/g, "")).sort();
    const shape = (block) => {
        if (typeof block === "string") return ["p", links(block), numbers(block)];
        if (Array.isArray(block)) return block.map((item) => [links(item), numbers(item)]);
        if (block.table) return [block.table.wide, block.table.head.length, block.table.rows.map((row) => row.map(numbers))];
        return block.sub ? ["sub", numbers(block.sub)] : Object.keys(block);
    };
    return {
        slug: doc.slug,
        path: doc.path,
        summary: doc.summary.map(numbers),
        sections: doc.sections.map((section) => [section.id, section.blocks.map(shape)]),
    };
}

test("the English translation follows the French text section by section", async () => {
    const { LEGAL_DOCS, LEGAL_DOCS_EN } = await load();
    LEGAL_DOCS.forEach((doc, index) => assert.deepEqual(skeleton(LEGAL_DOCS_EN[index]), skeleton(doc)));
});

test("the amounts in the terms match the code", async () => {
    const { FATA_BOOST, PAGE_BOOST, PLAN_BOOST } = await import("../client/src/services/feedAlgo.js");
    const cgu = (await loadDocs()).find((doc) => doc.slug === "cgu");
    const tables = cgu.sections.flatMap((section) => section.blocks).filter((block) => block.table).map((block) => block.table.rows);
    const [split, visibility] = tables;

    assert.deepEqual(
        visibility.map(([, value]) => Number(value.replace(",", "."))),
        [PLAN_BOOST.standard, PLAN_BOOST.medium, PLAN_BOOST.pro, PAGE_BOOST, FATA_BOOST],
    );
    assert.match(server, /const SUPPORT_COMMISSION_RATE = 0\.25;/);
    assert.deepEqual(split.find(([name]) => name === "XERA1"), ["XERA1", "25 %", "25 %"]);
    for (const column of [1, 2]) {
        const total = split.slice(0, 3).reduce((sum, row) => sum + Number.parseFloat(row[column]), 0);
        assert.equal(total, 100);
    }
    assert.match(server, /const WITHDRAWAL_MIN_USD = 5;/);
});
