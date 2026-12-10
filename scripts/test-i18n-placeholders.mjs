import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';

// AEE configures i18next with single-brace interpolation (src/i18n/i18n.ts: prefix '{', suffix '}').
// A {{name}} placeholder is never substituted and would be shown literally, so every locale must use {name},
// and every locale must use exactly the placeholders of the English reference text.
const root = new URL('../src/i18n/locales/', import.meta.url);
const flatten = (value, prefix = '', result = {}) => {
  for (const [key, text] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof text === 'string') result[path] = text;
    else flatten(text, path, result);
  }
  return result;
};
const names = text => [...new Set([...text.matchAll(/{\s*([A-Za-z_][\w.]*)\s*}/g)].map(match => match[1]))].sort().join(',');
const locales = readdirSync(root, {withFileTypes: true}).filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
const read = locale => flatten(JSON.parse(readFileSync(new URL(`${locale}/translation.json`, root), 'utf8')));
const reference = read('EN');
for (const locale of locales) {
  const texts = read(locale);
  for (const [key, text] of Object.entries(texts)) {
    assert.ok(!/{{[^}]*}}/.test(text), `${locale} ${key}: double-brace placeholder is not substituted at runtime; use {name}`);
    if (key in reference) assert.equal(names(text), names(reference[key]), `${locale} ${key}: placeholders differ from EN`);
  }
}
console.log(`i18n placeholders: ${locales.length} locales use single-brace placeholders matching EN`);
