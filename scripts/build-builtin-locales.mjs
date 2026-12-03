// Compile locally authored phrases into static offline locale modules.
import fs from 'node:fs';
import { applyPhraseTranslations } from './i18n/phrases.mjs';
import { BUILTIN_LOCALES } from '../src/common/i18n/builtins.js';
import { UI_MESSAGES } from '../src/common/i18n/messages.js';

const languages = BUILTIN_LOCALES.map((locale) => locale.code);
const tables = Object.fromEntries(languages.map((language) => [language, {}]));
const normalize = (source) => source.trim().toLowerCase();
const keys = new Map();
for (const [key, message] of Object.entries(UI_MESSAGES)) {
  const source = normalize(message.en);
  if (!keys.has(source)) keys.set(source, []);
  keys.get(source).push(key);
}

const vocabulary = new Map();
const sourceFiles = ['core.tsv', 'labels.tsv', 'details.tsv', 'diagnostics.tsv', 'help.tsv', 'commands.tsv'];
const rows = sourceFiles.map((name) => fs.readFileSync(new URL('./i18n/' + name, import.meta.url), 'utf8').trim());
for (const line of rows.join('\n').split(/\r?\n/)) {
  const cols = line.split(' | ');
  if (cols.length !== languages.length + 1) throw Error('Wrong columns: ' + line);
  const explicitId = cols[0].startsWith('@');
  if (!explicitId) vocabulary.set(normalize(cols[0]), cols.slice(1));
  const matches = explicitId ? [`ui.${cols[0].slice(1)}`] : keys.get(normalize(cols[0]));
  // Vocabulary-only rows provide nouns for the explicitly authored phrases.
  if (!matches) continue;
  for (const key of matches) {
    if (!UI_MESSAGES[key]) throw Error('Unknown translation ID ' + key);
    for (let i = 0; i < languages.length; i++) tables[languages[i]][key] = cols[i + 1];
  }
}

const actions = {
  add: [
    '{0}を追加',
    '{0} 추가',
    'Añadir {0}',
    'Adicionar {0}',
    'Ajouter {0}',
    '{0} hinzufügen',
    'Добавить {0}',
    'Aggiungi {0}'
  ],
  new: ['{0}を作成', '{0} 만들기', 'Crear {0}', 'Criar {0}', 'Créer {0}', '{0} erstellen', 'Создать {0}', 'Crea {0}'],
  create: [
    '{0}を作成',
    '{0} 만들기',
    'Crear {0}',
    'Criar {0}',
    'Créer {0}',
    '{0} erstellen',
    'Создать {0}',
    'Crea {0}'
  ],
  delete: [
    '{0}を削除',
    '{0} 삭제',
    'Eliminar {0}',
    'Excluir {0}',
    'Supprimer {0}',
    '{0} löschen',
    'Удалить {0}',
    'Elimina {0}'
  ],
  remove: [
    '{0}を削除',
    '{0} 제거',
    'Quitar {0}',
    'Remover {0}',
    'Retirer {0}',
    '{0} entfernen',
    'Удалить {0}',
    'Rimuovi {0}'
  ],
  copy: [
    '{0}をコピー',
    '{0} 복사',
    'Copiar {0}',
    'Copiar {0}',
    'Copier {0}',
    '{0} kopieren',
    'Копировать {0}',
    'Copia {0}'
  ],
  paste: [
    '{0}を貼り付け',
    '{0} 붙여넣기',
    'Pegar {0}',
    'Colar {0}',
    'Coller {0}',
    '{0} einfügen',
    'Вставить {0}',
    'Incolla {0}'
  ],
  duplicate: [
    '{0}を複製',
    '{0} 복제',
    'Duplicar {0}',
    'Duplicar {0}',
    'Dupliquer {0}',
    '{0} duplizieren',
    'Дублировать {0}',
    'Duplica {0}'
  ],
  import: [
    '{0}をインポート',
    '{0} 가져오기',
    'Importar {0}',
    'Importar {0}',
    'Importer {0}',
    '{0} importieren',
    'Импортировать {0}',
    'Importa {0}'
  ],
  export: [
    '{0}をエクスポート',
    '{0} 내보내기',
    'Exportar {0}',
    'Exportar {0}',
    'Exporter {0}',
    '{0} exportieren',
    'Экспортировать {0}',
    'Esporta {0}'
  ],
  edit: [
    '{0}を編集',
    '{0} 편집',
    'Editar {0}',
    'Editar {0}',
    'Modifier {0}',
    '{0} bearbeiten',
    'Редактировать {0}',
    'Modifica {0}'
  ],
  select: [
    '{0}を選択',
    '{0} 선택',
    'Seleccionar {0}',
    'Selecionar {0}',
    'Sélectionner {0}',
    '{0} auswählen',
    'Выбрать {0}',
    'Seleziona {0}'
  ],
  show: [
    '{0}を表示',
    '{0} 표시',
    'Mostrar {0}',
    'Mostrar {0}',
    'Afficher {0}',
    '{0} anzeigen',
    'Показать {0}',
    'Mostra {0}'
  ],
  hide: [
    '{0}を非表示',
    '{0} 숨기기',
    'Ocultar {0}',
    'Ocultar {0}',
    'Masquer {0}',
    '{0} ausblenden',
    'Скрыть {0}',
    'Nascondi {0}'
  ],
  reset: [
    '{0}をリセット',
    '{0} 초기화',
    'Restablecer {0}',
    'Redefinir {0}',
    'Réinitialiser {0}',
    '{0} zurücksetzen',
    'Сбросить {0}',
    'Ripristina {0}'
  ],
  rename: [
    '{0}の名前を変更',
    '{0} 이름 바꾸기',
    'Renombrar {0}',
    'Renomear {0}',
    'Renommer {0}',
    '{0} umbenennen',
    'Переименовать {0}',
    'Rinomina {0}'
  ],
  clear: [
    '{0}をクリア',
    '{0} 지우기',
    'Borrar {0}',
    'Limpar {0}',
    'Effacer {0}',
    '{0} leeren',
    'Очистить {0}',
    'Svuota {0}'
  ],
  open: ['{0}を開く', '{0} 열기', 'Abrir {0}', 'Abrir {0}', 'Ouvrir {0}', '{0} öffnen', 'Открыть {0}', 'Apri {0}'],
  close: [
    '{0}を閉じる',
    '{0} 닫기',
    'Cerrar {0}',
    'Fechar {0}',
    'Fermer {0}',
    '{0} schließen',
    'Закрыть {0}',
    'Chiudi {0}'
  ],
  save: [
    '{0}を保存',
    '{0} 저장',
    'Guardar {0}',
    'Salvar {0}',
    'Enregistrer {0}',
    '{0} speichern',
    'Сохранить {0}',
    'Salva {0}'
  ],
  bake: [
    '{0}をベイク',
    '{0} 베이크',
    'Hornear {0}',
    'Consolidar {0}',
    'Précalculer {0}',
    '{0} einbacken',
    'Запечь {0}',
    'Consolida {0}'
  ],
  apply: [
    '{0}を適用',
    '{0} 적용',
    'Aplicar {0}',
    'Aplicar {0}',
    'Appliquer {0}',
    '{0} anwenden',
    'Применить {0}',
    'Applica {0}'
  ],
  toggle: [
    '{0}を切り替え',
    '{0} 전환',
    'Alternar {0}',
    'Alternar {0}',
    'Activer/désactiver {0}',
    '{0} umschalten',
    'Переключить {0}',
    'Attiva/disattiva {0}'
  ]
};
const russianObjects = {
  'группа': 'группу',
  'текстура': 'текстуру',
  'палитра': 'палитру',
  'анимация': 'анимацию',
  'переменная': 'переменную',
  'фигура': 'фигуру',
  'кривая': 'кривую',
  'маска': 'маску',
  'опорная точка': 'опорную точку',
  'сцена': 'сцену',
  'ссылка': 'ссылку'
};
function nounForm(value, language, action) {
  if (
    !/^(?:UV|UID|RGB|PNG|JSON|SVG|Cube|Shape|Molang|Gecko|Minecraft|Java|Bedrock|Blockbench)/.test(value) &&
    language !== 'de'
  )
    value = value[0].toLocaleLowerCase(language) + value.slice(1);
  if (language === 'ru') value = russianObjects[value] || value;
  if (language === 'fr') {
    const plural = /^(?:propriétés|images clés|textures|calques|variables|couleurs|animations|groupes|UV)\b/i.test(
      value
    );
    const feminine =
      /^(?:texture|image|animation|variable|forme|couleur|courbe|palette|sélection|référence|scène|position|rotation)\b/i.test(
        value
      );
    const indefinite = ['add', 'new', 'create', 'import'].includes(action);
    const article = plural
      ? indefinite
        ? 'des '
        : 'les '
      : indefinite
        ? feminine
          ? 'une '
          : 'un '
        : /^[aeiouéèêàh]/i.test(value)
          ? 'l’'
          : feminine
            ? 'la '
            : 'le ';
    value = article + value;
  }
  return value;
}
for (const [k, m] of Object.entries(UI_MESSAGES)) {
  if (tables.ja[k]) continue;
  const match = m.en.match(
    /^(Add|New|Create|Delete|Remove|Copy|Paste|Duplicate|Import|Export|Edit|Select|Show|Hide|Reset|Rename|Clear|Open|Close|Save|Bake|Apply|Toggle) (.+)$/i
  );
  if (match) {
    const action = match[1].toLowerCase(),
      noun = vocabulary.get(normalize(match[2]));
    if (noun)
      for (let i = 0; i < languages.length; i++)
        tables[languages[i]][k] = actions[action][i].replace('{0}', nounForm(noun[i], languages[i], action));
  }
  const easing = k.match(
    /^ui.animation-easing-ease(inout|in|out)(sine|quad|cubic|quart|quint|expo|circ|back|elastic|bounce)$/
  );
  if (easing)
    for (const language of languages) {
      const mode =
        language === 'ja'
          ? { 'in': 'イーズイン', 'out': 'イーズアウト', 'inout': 'イーズイン・アウト' }[easing[1]]
          : tables[language]['ui.animation-easing-mode-' + easing[1]];
      tables[language][k] = tables[language]['ui.animation-easing-family-' + easing[2]] + ' · ' + mode;
    }
}

applyPhraseTranslations({ actions, languages, tables, vocabulary, normalize, nounForm, UI_MESSAGES });
const missing = Object.keys(UI_MESSAGES).filter((key) => languages.some((language) => !tables[language][key]));
if (missing.length) throw Error('Missing local translations:\n' + missing.join('\n'));
for (const language of languages) {
  const header =
    '// Generated from locally authored scripts/i18n tables. Preserve stable IDs and numbered placeholders.\n';
  const source = header + 'export default Object.freeze(' + JSON.stringify(tables[language], null, 2) + ');\n';
  fs.writeFileSync(new URL(`../src/common/i18n/locales/${language}.js`, import.meta.url), source);
}
console.log(`Built ${languages.length} offline locales with ${Object.keys(tables.ja).length} messages each.`);
