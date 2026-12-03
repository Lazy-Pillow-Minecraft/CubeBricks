import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ConfigRegistry, ConfigScope, ConfigType } from '../../../src/common/core/config-registry.js';
import {
  ConfigKey,
  configRegistry as appConfigRegistry,
  migrateConfigDefaults,
  replaceLanguagePacks,
  resolveUiLanguage,
  translateUiKey,
  translateUiText
} from '../../../src/common/config/app-config.js';
import { UI_MESSAGES } from '../../../src/common/i18n/messages.js';
import { modifierRegistry } from '../../../src/common/config/modifiers.js';

const memory = new Map();
const storage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value)
};

const registry = new ConfigRegistry({ storage, storageKey: 'test.config' });
registry.register({
  id: 'application.language',
  type: ConfigType.ENUM,
  scope: ConfigScope.APPLICATION,
  defaultValue: 'zh-Hant',
  options: [{ value: 'zh-Hant' }, { value: 'zh-Hans' }, { value: 'en' }]
});

let observed;
registry.subscribe('application.language', (change) => {
  observed = change;
});
assert.equal(registry.get('application.language'), 'zh-Hant');
assert.equal(registry.set('application.language', 'en'), 'en');
assert.equal(observed.previousValue, 'zh-Hant');
assert.throws(() => registry.set('application.language', 'fr'), TypeError);

const restored = new ConfigRegistry({ storage, storageKey: 'test.config' });
restored.register(registry.getDefinition('application.language'));
assert.equal(restored.get('application.language'), 'en');
assert.deepEqual(restored.exportValues(), { 'application.language': 'en' });

assert.equal(appConfigRegistry.getDefinition(ConfigKey.SHIFT_SNAP_MODE).defaultValue, 'multiplier');
assert.equal(appConfigRegistry.getDefinition(ConfigKey.CTRL_SNAP_MODE).defaultValue, 'multiplier');
assert.equal(appConfigRegistry.getDefinition(ConfigKey.SHIFT_CTRL_SNAP_MODE).defaultValue, 'multiplier');
assert.equal(appConfigRegistry.getDefinition(ConfigKey.LOCKED_DEFAULT_ALPHA).defaultValue, 100);
assert.equal(appConfigRegistry.getDefinition(ConfigKey.LOCKED_HOVER_FADE).defaultValue, true);
assert.equal(appConfigRegistry.getDefinition(ConfigKey.LOCKED_HOVER_ALPHA).defaultValue, 50);
assert.equal(appConfigRegistry.getDefinition(ConfigKey.LOCKED_HOVER_RADIUS).defaultValue, 120);
assert.equal(appConfigRegistry.getDefinition(ConfigKey.SHOW_PLAYER_REFERENCE).defaultValue, false);
assert.deepEqual(appConfigRegistry.getDefinition(ConfigKey.PLAYER_REFERENCE_TEXTURE).defaultValue, {
  name: '內置玩家紋理',
  source: ''
});
assert.equal(appConfigRegistry.getDefinition(ConfigKey.SEPARATE_UV_MODE).defaultValue, false);
assert.equal(appConfigRegistry.getDefinition(ConfigKey.BLOCKBENCH_CONTROLS).defaultValue, false);
assert.equal(appConfigRegistry.get(ConfigKey.LANGUAGE), 'system');
assert.equal(appConfigRegistry.get(ConfigKey.FONT), 'system');
assert.equal(appConfigRegistry.get(ConfigKey.BACKGROUND_MODE), 'grid');
assert.equal(appConfigRegistry.get(ConfigKey.PAINT_SELECTION_SAMPLING), 'nearest');
for (const id of [ConfigKey.MOVE_SPACE, ConfigKey.ROTATE_SPACE, ConfigKey.PIVOT_SPACE]) {
  assert.equal(appConfigRegistry.get(id), 'self');
}
appConfigRegistry.set(ConfigKey.MOVE_SPACE, 'parent');
assert.equal(appConfigRegistry.get(ConfigKey.ROTATE_SPACE), 'self');
assert.equal(appConfigRegistry.get(ConfigKey.PIVOT_SPACE), 'self');
appConfigRegistry.reset(ConfigKey.MOVE_SPACE);
assert.equal(modifierRegistry.supports('symmetry', 'group'), true);
assert.equal(modifierRegistry.supports('symmetry', 'cube'), true);
assert.equal(modifierRegistry.supports('symmetry', 'node'), false);
assert.equal(modifierRegistry.get('symmetry').allowMultiple, true);

const legacyMemory = new Map([
  [
    'cubebricks.config',
    JSON.stringify({
      version: 2,
      values: { [ConfigKey.LOCKED_HOVER_ALPHA]: 25 }
    })
  ]
]);
migrateConfigDefaults({
  getItem: (key) => legacyMemory.get(key) ?? null,
  setItem: (key, value) => legacyMemory.set(key, value)
});
const migratedConfig = JSON.parse(legacyMemory.get('cubebricks.config'));
assert.equal(migratedConfig.version, 3);
assert.equal(migratedConfig.values[ConfigKey.LOCKED_HOVER_ALPHA], 50);
assert.equal(translateUiText('物件屬性', 'zh-Hans'), '对象属性');
assert.equal(
  translateUiText('歐拉角模式：按 Z → Y → X 層級直接調整歐拉角', 'zh-Hans'),
  '欧拉角模式：按 Z → Y → X 层级直接调整欧拉角'
);
assert.equal(translateUiText('目前沒有可聚焦的物件', 'zh-Hans'), '当前没有可聚焦的对象');
assert.equal(translateUiText('無法讀取這張圖片', 'zh-Hans'), '无法读取这张图片');
assert.equal(translateUiText('拖動輪盤', 'zh-Hans'), '拖动轮盘');
assert.equal(translateUiText('不會寫入模型工程', 'zh-Hans'), '不会写入模型工程');
assert.equal(translateUiText('玩家參考紋理：skin.png', 'en'), 'Player reference texture: skin.png');
assert.equal(translateUiText('物件屬性', 'en'), 'Object properties');
assert.equal(translateUiKey('ui.object-properties', 'en'), 'Object properties');
assert.equal(translateUiKey('ui.object-properties', 'zh-Hans'), '对象属性');
assert.equal(translateUiText('ui.object-properties', 'en'), 'Object properties');
assert.ok(
  Object.keys(UI_MESSAGES).every((key) => /^ui\.[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key)),
  'translation keys are stable semantic IDs'
);
replaceLanguagePacks([
  {
    code: 'fr',
    label: 'Français',
    translations: {
      'ui.object-properties': 'Propriétés de l’objet',
      'ui.preparing-facecount': 'Préparation de {0} faces…'
    }
  }
]);
assert.equal(translateUiText('物件屬性', 'fr'), 'Propriétés de l’objet');
assert.equal(translateUiText('正在準備 12 個面…', 'fr'), 'Préparation de 12 faces…');
replaceLanguagePacks([{ code: 'fr', label: 'Français', translations: { '物件屬性': 'Anciennes propriétés' } }]);
assert.equal(
  translateUiKey('ui.object-properties', 'fr'),
  'Anciennes propriétés',
  'older Chinese-key packs still load'
);
replaceLanguagePacks([]);
globalThis.window = { cubeBricksDesktop: { systemLanguages: ['zh-TW', 'en-US'] } };
replaceLanguagePacks([]);
assert.equal(resolveUiLanguage(), 'zh-Hant');
window.cubeBricksDesktop.systemLanguages = ['zh-CN'];
replaceLanguagePacks([]);
assert.equal(resolveUiLanguage(), 'zh-Hans');
window.cubeBricksDesktop.systemLanguages = ['fr-CA'];
replaceLanguagePacks([{ code: 'fr', label: 'Français', translations: {} }]);
assert.equal(resolveUiLanguage(), 'fr');
delete globalThis.window;
replaceLanguagePacks([]);
assert.equal(translateUiText('3 行 · 每行獨立設定', 'en'), '3 rows · configured independently');
assert.equal(translateUiText('預覽：豎切', 'en'), 'Preview: vertical cut');
assert.equal(translateUiText('已豎切 head（X 軸）', 'en'), 'Vertically cut head on the X axis');
assert.equal(translateUiText('鎖定物體默認虛化 Alpha', 'en'), 'Default locked-object alpha');
assert.equal(translateUiText('UV 預覽', 'en'), 'UV Preview');
assert.equal(translateUiText('「demo」尚未保存，仍要關閉嗎？', 'en'), '“demo” has not been saved. Close it anyway?');
assert.equal(translateUiText('無貼圖 · 16 × 16', 'en'), 'No texture · 16 × 16');
assert.equal(translateUiText('乘數', 'en'), 'Multiplier');
assert.equal(translateUiText('Blockbench 風格操作', 'zh-Hans'), 'Blockbench 风格操作');
assert.equal(translateUiText('Blockbench 風格操作', 'en'), 'Blockbench-style controls');
assert.equal(translateUiText('背景：棋盤格', 'en'), 'Background: Checkerboard');
assert.equal(translateUiText('複製像素：開', 'en'), 'Copy pixels: on');
assert.equal(translateUiText('二維包絡貝塞爾', 'en'), '2D enveloped Bézier');
assert.equal(translateUiText('僅在此預覽中讓模型慢速轉動', 'zh-Hans'), '仅在预览中缓慢旋转模型');
assert.equal(translateUiText('切換貼圖手翻書屬性', 'zh-Hans'), '切换手翻书动画');
assert.equal(translateUiText('貼上幀元素', 'zh-Hans'), '粘贴帧');
assert.equal(translateUiText('正在載入模型與貼圖', 'zh-Hans'), '正在加载模型和贴图');
assert.equal(translateUiText('已匯入 3 行色卡', 'zh-Hans'), '已导入 3 行色卡');
assert.equal(translateUiKey('ui.bedrock-entity', 'zh-Hans'), '基岩版实体');
assert.equal(translateUiText('Cutout Mipped', 'zh-Hans'), '镂空（Mipmap）');

const translationCatalog = JSON.parse(
  fs.readFileSync(new URL('../../../src/common/config/ui-text-catalog.json', import.meta.url), 'utf8')
);
assert.ok(translationCatalog.entries.length > 900, 'UI text extraction includes dynamic modules and settings');
assert.equal(new Set(translationCatalog.entries.map((entry) => entry.key)).size, translationCatalog.entries.length);
assert.deepEqual(
  translationCatalog.entries.map((entry) => entry.key).sort(),
  Object.keys(UI_MESSAGES).sort(),
  'generated messages and the translation catalog use the same stable IDs'
);
assert.equal(
  translationCatalog.entries.filter((entry) => !entry.dynamic && entry.englishMissing).length,
  0,
  'Every extracted static UI literal has an English translation'
);

const uiSource = [
  'src/index.html',
  'src/app.js',
  'src/screen/layout/dock-manager.js',
  'src/screen/color-picker/controller.js',
  'src/screen/palette/controller.js'
]
  .map((file) => fs.readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8'))
  .join('\n');
const traditionalUiGlyphs = new Set([
  ...'體開關閉陰顯圖層編輯繪畫動導檔儲復設覽縮態級軸長圍線僅鎖稱變換擇組場間輸項參數塊刪見幾樞脹狀徑邊質預選語網負許顏圓強調還應過這臺電腦獨當與後會啟連續離內實視點擊進階構則個處從標題樣細節類別載務優勢據墊疊寬釋權傳統築擁護隱響極遠習萬屬為時種並註冊觀對滾輪鍵頂單銷欄轉筆蓋暫輔側區紋帶巢匯總來歐貼範覺緒沒漸無讀張敗認義著請須於繞齊適豎橫詳資訊虛礎鏡羅東順針盤寫'
]);
const simplifiedUiSource = translateUiText(uiSource, 'zh-Hans');
const leftovers = [...new Set([...simplifiedUiSource].filter((character) => traditionalUiGlyphs.has(character)))];
assert.deepEqual(leftovers, [], `Simplified UI still contains Traditional Chinese glyphs: ${leftovers.join(' ')}`);
const extraTraditionalGlyphs = new Set([...'併壞尋幀採損書條樹異碼積絕舊訂證識譯遷頭額']);
const untranslated = Object.entries(UI_MESSAGES).filter(([, message]) =>
  [...message.zhHans].some((character) => traditionalUiGlyphs.has(character) || extraTraditionalGlyphs.has(character))
);
assert.deepEqual(
  untranslated.map(([key]) => key),
  [],
  'Every Simplified Chinese message uses simplified glyphs'
);

console.log('Config registry tests passed.');
