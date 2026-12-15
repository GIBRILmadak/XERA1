/* Liste les textes français sans traduction anglaise : npm run i18n:check */
import { globSync, readFileSync } from 'node:fs';
import { CODE_ATTRIBUTES, DICTIONARY, isTranslated, splitSpaces, walkTexts } from './i18n-plugin.mjs';

const TEXT_ATTRIBUTES = /^(title|label|placeholder|aria-label|aria-description|alt|text|sub|hint|description|detail|empty|subtitle|caption|message)$/;
const CODE_CALLS = /^(console|querySelector|querySelectorAll|getItem|setItem|removeItem|from|select|eq|in|order|rpc|addEventListener|removeEventListener|addListener|startsWith|endsWith|matches|closest|setProperty|removeProperty|append|channel|on|insert|not|or|is|neq|gt|lt|matchMedia|createElement|setAttribute|getAttribute|import|maybeSingle|split|join|has|apiFetch|test|RegExp)$/;

const words = (text) => /\p{L}{2,}/u.test(text.replace(/\{\d+\}/g, ' '));

export function looksLikeText({ kind, text, parent, ancestors }) {
  const { key } = splitSpaces(text);
  if (!words(key) || /^(https?:|mailto:|tel:|data:|\/[a-z]|#[a-z0-9]|\.[a-z]|@|--|var\(|rgba?\(|calc\(|<(svg|div|button)\b|curl|const |radial-gradient|[{"])/.test(key)) return false;
  if (kind === 'jsx') return true;
  const attribute = [...ancestors, parent].reverse().find((node) => node?.type === 'JSXAttribute' || node?.type === 'JSXExpressionContainer');
  const owner = attribute?.type === 'JSXAttribute' ? attribute : [...ancestors].reverse().find((n) => n.type === 'JSXAttribute' || n.type === 'JSXElement');
  if (owner?.type === 'JSXAttribute') {
    const name = owner.name.name?.name || owner.name.name;
    if (CODE_ATTRIBUTES.test(name)) return false;
    if (TEXT_ATTRIBUTES.test(name)) return true;
  }
  if (parent?.type === 'CallExpression') {
    const callee = parent.callee.property?.name || parent.callee.name;
    const object = parent.callee.object?.name;
    if (CODE_CALLS.test(callee) || object === 'console') return false;
  }
  if (parent?.type === 'MemberExpression') return false;
  if (parent?.type === 'BinaryExpression' && /^[!=]==?$/.test(parent.operator)) return false;
  if (parent?.type === 'SwitchCase') return false;
  if (/^[\p{Ll}\d_:.\-/|,*()]+$/u.test(key) && !/[à-ÿ]/i.test(key)) return false;
  if (/^[a-zA-Z0-9_.\-/:]+$/.test(key) && /[a-z][A-Z]|_|\d|[/:.]/.test(key)) return false;
  if (/^[A-Z0-9_]+$/.test(key)) return false;
  return /\s/.test(key) ? !/^[a-z0-9 _{}\-.:,()*!#%/=]+$/.test(key) || /[à-ÿ’']/.test(key) : /^\p{Lu}/u.test(key) || /[à-ÿ]/.test(key);
}

export function collect() {
  const found = new Map();
  const root = new URL('.', import.meta.url);
  for (const name of globSync('src/**/*.{js,jsx,mjs}', { cwd: root })) {
    const file = `/${name.replace(/\\/g, '/')}`;
    if (!isTranslated(file)) continue;
    walkTexts(readFileSync(new URL(name.replace(/\\/g, '/'), root), 'utf8'), name, (item) => {
      const { key } = splitSpaces(item.text);
      if (!looksLikeText(item)) return;
      if (!found.has(key)) found.set(key, new Set());
      found.get(key).add(file);
    });
  }
  return found;
}

if (process.argv[1]?.endsWith('i18n-check.mjs')) {
  const dictionary = JSON.parse(readFileSync(DICTIONARY, 'utf8'));
  const ignored = new Set(JSON.parse(readFileSync(new URL('./src/locales/ignored.json', import.meta.url), 'utf8')));
  const found = collect();
  const missing = [...found].filter(([key]) => !Object.hasOwn(dictionary, key) && !ignored.has(key));
  const holes = (text) => [...new Set(text.match(/\{\d+\}/g) || [])].sort().join();
  const broken = Object.entries(dictionary).filter(([fr, en]) => holes(fr) !== holes(en) && !holes(en).split(',').every((hole) => holes(fr).includes(hole)));
  for (const [key, files] of missing) console.log(`${[...files].join(', ')} : ${JSON.stringify(key)}`);
  for (const [key] of broken) console.log(`Valeur {n} inconnue dans la traduction de ${JSON.stringify(key)}`);
  console.log(`${Object.keys(dictionary).length} textes traduits, ${missing.length} manquants, ${broken.length} à corriger.`);
  if (missing.length || broken.length) process.exitCode = 1;
}
