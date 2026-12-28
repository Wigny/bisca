import { test } from 'node:test';
import assert from 'node:assert/strict';

// The module reads the browser's language when loaded, so each load stands in for
// a page opened in a browser set to that language.
let loads = 0;
const load = async (language) => {
  const document = { documentElement: { lang: '' } };
  Object.defineProperty(globalThis, 'navigator', { value: { language }, configurable: true });
  globalThis.document = document;
  return { ...(await import(`../src/ui/i18n.js?${loads++}`)), lang: document.documentElement.lang };
};

test('uses the browser language, whatever its region, or else English', async () => {
  for (const [language, lang, turnUp] of [
    ['pt-BR', 'pt', 'Virar'],
    ['PT', 'pt', 'Virar'],
    ['es-419', 'es', 'Descubrir'],
    ['en-GB', 'en', 'Turn up'],
    ['fr-FR', 'en', 'Turn up'],
    ['constructor', 'en', 'Turn up'],
    [undefined, 'en', 'Turn up'],
  ]) {
    const i18n = await load(language);
    assert.equal(i18n.lang, lang, language);
    assert.equal(i18n.t('turnUp'), turnUp, language);
  }
});

test('fills in the placeholders, zeros included', async () => {
  const { t } = await load('pt-BR');
  assert.equal(t('draw', { mine: 0, theirs: 3 }), 'Empate, 0 a 3');
});

test('every language has every text, with the same placeholders', async () => {
  const { dictionaries } = await load('en');
  const placeholders = (text) => (text.match(/\{\w+\}/g) ?? []).sort();
  for (const [locale, texts] of Object.entries(dictionaries)) {
    assert.deepEqual(Object.keys(texts), Object.keys(dictionaries.en), locale);
    for (const [key, text] of Object.entries(texts)) {
      assert.deepEqual(placeholders(text), placeholders(dictionaries.en[key]), `${locale} ${key}`);
    }
  }
});
