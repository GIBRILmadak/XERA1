import assert from "node:assert/strict";
import { test } from "node:test";
import { detectLang, untranslated } from "../client/src/lib/i18n.js";
import { transformTexts } from "../client/i18n-plugin.mjs";

test("the app follows the first supported browser language", () => {
    assert.equal(detectLang(["fr-CD", "en"]), "fr");
    assert.equal(detectLang(["en-US", "fr"]), "en");
    assert.equal(detectLang(["ln", "fr-FR", "en"]), "fr");
    assert.equal(detectLang(["sw", "pt-BR"]), "en");
    assert.equal(detectLang([]), "fr");
    assert.equal(detectLang(["en-US"], "Mozilla/5.0 (compatible; Googlebot/2.1)"), "fr");
});

test("page addresses are never translated", () => {
    const code = '<Route path="abonnements" element={<p title="abonnements" />} />';
    const result = transformTexts(code, "/src/App.jsx", (key) => key === "abonnements");
    assert.match(typeof result === "string" ? result : result.code, /path="abonnements".*title=\{__t\("abonnements"\)\}/);
});

test("stored values stay in French in the code", () => {
    const has = (key) => key === "Santé";
    const result = transformTexts("const a = 'Santé'; const b = untranslated(['Santé']);", "/src/pages/X.jsx", has);
    const code = typeof result === "string" ? result : result.code;
    assert.match(code, /a = __t\(/);
    assert.match(code, /untranslated\(\['Santé'\]\)/);
    assert.deepEqual(untranslated(["Santé"]), ["Santé"]);
});
