import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { UI_MESSAGES } from '../../../src/common/i18n/messages.js';
import {
  BUILTIN_LOCALES,
  matchBuiltinUiLanguage,
  runtimeTranslationTemplate
} from '../../../src/common/i18n/builtins.js';
import { ConfigRegistry } from '../../../src/common/core/config-registry.js';
import {
  ConfigKey,
  LANGUAGE_OPTIONS,
  configRegistry,
  replaceLanguagePacks,
  resolveUiLanguage,
  translateUiKey,
  translateUiText
} from '../../../src/common/config/app-config.js';

const slots = (text) => [...new Set([...text.matchAll(/\{(\d+)\}/g)].map((match) => match[1]))].sort();
const keys = Object.keys(UI_MESSAGES).sort();
assert.equal(BUILTIN_LOCALES.length, 8);
assert.equal(LANGUAGE_OPTIONS.length, 12);
assert.equal(new Set(LANGUAGE_OPTIONS.map((option) => option.value)).size, 12);

for (const locale of BUILTIN_LOCALES) {
  assert.deepEqual(Object.keys(locale.messages).sort(), keys, `${locale.code}: complete stable-ID coverage`);
  assert.equal(LANGUAGE_OPTIONS.find((option) => option.value === locale.code)?.label, locale.label);
  for (const [key, translated] of Object.entries(locale.messages)) {
    assert.ok(translated.trim(), `${locale.code}/${key}: nonempty`);
    assert.doesNotMatch(translated, /\$\{|__P\d+__|\uFFFD/, `${locale.code}/${key}: no authoring artifacts`);
    assert.deepEqual(
      slots(translated),
      slots(runtimeTranslationTemplate(UI_MESSAGES[key].zhHant)),
      `${locale.code}/${key}: preserve substitution parameters`
    );
    if (locale.code !== 'ja')
      assert.doesNotMatch(translated, /[\u3400-\u9fff]/, `${locale.code}/${key}: no untranslated Chinese`);
  }
  assert.equal(translateUiText('物件屬性', locale.code), locale.messages['ui.object-properties']);
  assert.equal(translateUiKey('ui.object-properties', locale.code), locale.messages['ui.object-properties']);
  const source = UI_MESSAGES['ui.no-texture-width-height'].zhHant;
  const actual = runtimeTranslationTemplate(source).replace('{0}', '512').replace('{1}', '256');
  assert.equal(
    translateUiText(actual, locale.code),
    locale.messages['ui.no-texture-width-height'].replace('{0}', '512').replace('{1}', '256')
  );
  assert.equal(translateUiText('16 / 32', locale.code), '16 / 32', 'numeric updates are invariant');

  const memory = new Map();
  const storage = { getItem: (key) => memory.get(key), setItem: (key, value) => memory.set(key, value) };
  const first = new ConfigRegistry({ storage });
  first.register(configRegistry.getDefinition(ConfigKey.LANGUAGE));
  first.set(ConfigKey.LANGUAGE, locale.code);
  const reopened = new ConfigRegistry({ storage });
  reopened.register(configRegistry.getDefinition(ConfigKey.LANGUAGE));
  assert.equal(reopened.get(ConfigKey.LANGUAGE), locale.code, 'new languages persist across launches');
}

const systems = [
  ['ja-JP', 'ja'],
  ['ko-KR', 'ko'],
  ['es-MX', 'es'],
  ['pt-BR', 'pt-BR'],
  ['pt-PT', 'pt-BR'],
  ['fr-CA', 'fr'],
  ['de-DE', 'de'],
  ['ru-RU', 'ru'],
  ['it-IT', 'it'],
  ['zh-CN', 'zh-Hans'],
  ['zh-TW', 'zh-Hant'],
  ['en-GB', 'en'],
  ['hi-IN', 'en']
];
const savedWindow = globalThis.window;
for (const [tag, expected] of systems) {
  globalThis.window = { cubeBricksDesktop: { systemLanguages: [tag] } };
  replaceLanguagePacks([]);
  assert.equal(resolveUiLanguage('system'), expected, `system language ${tag}`);
}
globalThis.window = savedWindow;
assert.equal(matchBuiltinUiLanguage(new Intl.Locale('pt-AO')), 'pt-BR');

const french = translateUiKey('ui.object-properties', 'fr');
replaceLanguagePacks([
  {
    code: 'fr',
    label: 'Français personnalisé',
    translations: {
      'ui.object-properties': 'Propriétés personnalisées',
      'ui.no-texture-width-height': 'Sans texture : {0} × {1}'
    }
  }
]);
assert.equal(translateUiKey('ui.object-properties', 'fr'), 'Propriétés personnalisées');
assert.equal(
  translateUiKey('ui.height', 'fr'),
  BUILTIN_LOCALES.find((locale) => locale.code === 'fr').messages['ui.height']
);
assert.equal(translateUiText('無貼圖 · 64 × 32', 'fr'), 'Sans texture : 64 × 32');
assert.equal(LANGUAGE_OPTIONS.filter((option) => option.value === 'fr').length, 1);
replaceLanguagePacks([]);
assert.equal(translateUiKey('ui.object-properties', 'fr'), french, 'removing pack restores bundled translation');

assert.equal(runtimeTranslationTemplate('Count ${list.map(x => ({n: x})).length}: ${"}"}'), 'Count {0}: {1}');
assert.equal(runtimeTranslationTemplate('invalid ${unfinished'), 'invalid ${unfinished');
assert.equal(runtimeTranslationTemplate('already {0}'), 'already {0}');
assert.equal(translateUiText('背景：棋盤格', 'fr'), 'Fond : Damier');
assert.doesNotMatch(translateUiText('二維包絡貝塞爾', 'de'), /[\u3400-\u9fff]/);
assert.doesNotMatch(translateUiText('高度 12 px', 'es'), /[\u3400-\u9fff]/);
const added = runtimeTranslationTemplate(UI_MESSAGES['ui.added-dimension-2-variant-envelope'].zhHant)
  .replace('{0}', '二維')
  .replace('{1}', '包絡');
assert.doesNotMatch(translateUiText(added, 'fr'), /[\u3400-\u9fff]/, 'conditional label fragments are translated');
const plain = runtimeTranslationTemplate(UI_MESSAGES['ui.added-dimension-2-variant-envelope'].zhHant)
  .replace('{0}', '三維')
  .replace('{1}', '');
assert.doesNotMatch(translateUiText(plain, 'ko'), /[\u3400-\u9fff]/, 'empty adjacent conditional slots are supported');
const culled = runtimeTranslationTemplate(
  UI_MESSAGES['ui.data-cube-name-uv-face-labels-selection-facename-selection-facename-culled'].zhHant
)
  .replace('{0}', 'My Cube')
  .replace('{1}', 'north')
  .replace('{2}', ' · 已剔除');
assert.doesNotMatch(translateUiText(culled, 'es'), /[\u3400-\u9fff]/);
const originalName = '模型My Cube';
const restoredSource = UI_MESSAGES['ui.restore-the-unsaved-working-project-pending-0-name'].en;
const restored = runtimeTranslationTemplate(restoredSource).replace('{0}', originalName);
assert.ok(translateUiText(restored, 'it').includes(originalName), 'user names are never translated');

const { localizeDialogOptions } = createRequire(import.meta.url)('../../../electron/settings/dialog-i18n.cjs');
for (const locale of BUILTIN_LOCALES) {
  const dialog = localizeDialogOptions(
    { title: 'ui.open', filters: [{ name: 'ui.png-image', extensions: ['png'] }] },
    locale.code
  );
  assert.equal(dialog.title, locale.messages['ui.open']);
  assert.equal(dialog.filters[0].name, locale.messages['ui.png-image']);
  assert.deepEqual(dialog.filters[0].extensions, ['png']);
}
console.log(
  `Built-in languages: ${BUILTIN_LOCALES.length} × ${keys.length} messages, persistence, system detection, overrides and dialogs passed.`
);
