import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';

/*
 * Traduit l'application sans rien changer à l'écriture des pages : les textes
 * restent en français dans le code, et ceux qui ont une entrée dans
 * src/locales/en.json sont entourés d'un appel à t() pendant la construction.
 *
 *   'Réglages'                 → t('Réglages')
 *   `Vous suivez ${name}`      → t('Vous suivez {0}', name)
 *   <p>Bonjour {name}</p>      → <p>{t('Bonjour')} {name}</p>
 *   'fr-FR'                    → locale
 *
 * Les textes oubliés : npm run i18n:check
 */

export const DICTIONARY = fileURLToPath(new URL('./src/locales/en.json', import.meta.url));

/** Fichiers laissés en français : démonstration, textes légaux (traduits à part), administration. */
const EXCLUDED = /\/src\/(lib\/(i18n\.js|notificationText\.mjs|legal\/)|services\/demo\.js|pages\/Admin\.jsx|locales\/)/;
export const isTranslated = (file) => /\/src\/.+\.(jsx?|mjs)$/.test(file) && !EXCLUDED.test(file);

/** Texte JSX tel que React l'affiche : retours à la ligne et retraits retirés. */
function jsxText(raw) {
  const lines = raw.split(/\r?\n/);
  return lines
    .map((line, i) => {
      let text = line.replace(/\t/g, ' ');
      if (i > 0) text = text.replace(/^ +/, '');
      if (i < lines.length - 1) text = text.replace(/ +$/, '');
      return text;
    })
    .filter(Boolean)
    .join(' ');
}

const ENTITIES = { '&nbsp;': '\u00a0', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };
const decode = (text) => text.replace(/&[a-z]+;/g, (entity) => ENTITIES[entity] ?? entity);

/** Attributs lus par le code, jamais affichés : une adresse ne se traduit pas. */
export const CODE_ATTRIBUTES = /^(className|id|htmlFor|icon|name|type|role|to|href|src|variant|size|tone|key|rel|target|viewBox|d|fill|stroke|style|width|height|animation|art|accept|autoComplete|inputMode|as|value|aria-labelledby|aria-describedby|aria-controls|aria-live|gridArea|method|path)$/;

const SKIP_PARENTS = new Set(['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration', 'ImportExpression', 'TaggedTemplateExpression', 'ImportAttribute']);

/** Parcourt un fichier et appelle visit({ kind, text, node, parent, ancestors }) pour chaque texte. */
export function walkTexts(code, file, visit) {
  const { program, errors } = parseSync(file, code, { lang: 'jsx', sourceType: 'module' });
  if (errors?.length) throw new Error(`${file} : ${errors[0].message}`);
  const visitNode = (node, parent, key, ancestors) => {
    if (!node || typeof node.type !== 'string') return;
    // Valeurs enregistrées en base : elles restent en français, seul l'affichage se traduit.
    if (node.type === 'CallExpression' && node.callee.name === 'untranslated') return;
    const property = (parent?.type === 'Property' || parent?.type === 'PropertyDefinition') && key === 'key' && !parent.computed;
    if (!SKIP_PARENTS.has(parent?.type) && !property) {
      if (node.type === 'Literal' && typeof node.value === 'string') {
        visit({ kind: parent?.type === 'JSXAttribute' ? 'attribute' : 'string', text: parent?.type === 'JSXAttribute' ? decode(node.value) : node.value, node, parent, ancestors });
      } else if (node.type === 'TemplateLiteral') {
        visit({ kind: 'template', text: node.quasis.map((q, i) => q.value.cooked + (q.tail ? '' : `{${i}}`)).join(''), node, parent, ancestors });
      } else if (node.type === 'JSXText') {
        visit({ kind: 'jsx', text: decode(jsxText(code.slice(node.start, node.end))), node, parent, ancestors });
      }
    }
    for (const name of Object.keys(node)) {
      const child = node[name];
      if (Array.isArray(child)) child.forEach((item) => visitNode(item, node, name, [...ancestors, node]));
      else if (child && typeof child === 'object' && name !== 'value') visitNode(child, node, name, [...ancestors, node]);
      else if (name === 'value' && child && typeof child === 'object') visitNode(child, node, name, [...ancestors, node]);
    }
  };
  visitNode(program, null, null, []);
}

/** Sépare un texte de ses espaces de début et de fin. */
export function splitSpaces(text) {
  const [, before, key, after] = text.match(/^([ \n\t\r]*)([^]*?)([ \n\t\r]*)$/);
  return { before, key, after };
}

export function transformTexts(code, file, has) {
  const edits = [];
  let count = 0;
  walkTexts(code, file, ({ kind, text, node, parent }) => {
    if (kind === 'attribute' && CODE_ATTRIBUTES.test(parent.name.name)) return;
    if (kind === 'string' && text === 'fr-FR') {
      edits.push([node.start, node.end, '__locale']);
      count += 1;
      return;
    }
    const { before, key: source, after } = splitSpaces(text);
    // Un même mot peut avoir deux sens : "Home.jsx|Abonnements" ne vaut que dans Home.jsx.
    const own = `${file.split('/').pop()}|${source}`;
    const key = has(own) ? own : source;
    if (!source || !has(key)) return;
    count += 1;
    const lead = before ? `${JSON.stringify(before)} + ` : '';
    const trail = after ? ` + ${JSON.stringify(after)}` : '';
    const wrap = (call) => (lead || trail ? `(${lead}${call}${trail})` : call);
    if (kind === 'string') edits.push([node.start, node.end, wrap(`__t(${JSON.stringify(key)})`)]);
    else if (kind === 'attribute') edits.push([node.start, node.end, `{${wrap(`__t(${JSON.stringify(key)})`)}}`]);
    else if (kind === 'jsx') {
      const lines = code.slice(node.start, node.end).split('\n').length - 1;
      edits.push([node.start, node.end, `{${wrap(`__t(${JSON.stringify(key)})`)}${'\n'.repeat(lines)}}`]);
    } else {
      const { expressions } = node;
      if (!expressions.length) edits.push([node.start, node.end, wrap(`__t(${JSON.stringify(key)})`)]);
      else {
        const open = lead || trail ? '(' : '';
        edits.push([node.start, expressions[0].start, `${open}${lead}__t(${JSON.stringify(key)}, (`]);
        expressions.forEach((expression, i) => {
          const next = expressions[i + 1];
          edits.push([expression.end, next ? next.start : node.end, next ? '), (' : `))${trail}${open && ')'}`]);
        });
      }
    }
  });
  if (!count) return null;
  let result = code;
  for (const [start, end, replacement] of edits.sort((a, b) => b[0] - a[0])) {
    result = result.slice(0, start) + replacement + result.slice(end);
  }
  return `import { t as __t, locale as __locale } from '/src/lib/i18n.js';${result}`;
}

export default function i18nPlugin() {
  let dictionary = {};
  const load = () => {
    dictionary = JSON.parse(readFileSync(DICTIONARY, 'utf8'));
  };
  return {
    name: 'xera1-i18n',
    enforce: 'pre',
    buildStart: load,
    transform(code, id) {
      const file = id.split('?')[0].replace(/\\/g, '/');
      if (!isTranslated(file)) return null;
      const result = transformTexts(code, file, (key) => Object.hasOwn(dictionary, key));
      return result && { code: result, map: null };
    },
    handleHotUpdate({ file, server }) {
      if (file.replace(/\\/g, '/') !== DICTIONARY.replace(/\\/g, '/')) return;
      load();
      server.moduleGraph.invalidateAll();
      server.ws.send({ type: 'full-reload' });
    },
  };
}
