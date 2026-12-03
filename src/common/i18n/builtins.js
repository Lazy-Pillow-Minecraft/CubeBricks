import ja from './locales/ja.js';
import ko from './locales/ko.js';
import es from './locales/es.js';
import ptBR from './locales/pt-BR.js';
import fr from './locales/fr.js';
import de from './locales/de.js';
import ru from './locales/ru.js';
import it from './locales/it.js';

export const BUILTIN_LOCALES = Object.freeze(
  [
    { code: 'ja', label: '日本語', messages: ja },
    { code: 'ko', label: '한국어', messages: ko },
    { code: 'es', label: 'Español', messages: es },
    { code: 'pt-BR', label: 'Português (Brasil)', messages: ptBR },
    { code: 'fr', label: 'Français', messages: fr },
    { code: 'de', label: 'Deutsch', messages: de },
    { code: 'ru', label: 'Русский', messages: ru },
    { code: 'it', label: 'Italiano', messages: it }
  ].map((locale) => Object.freeze(locale))
);

const localesByCode = new Map(BUILTIN_LOCALES.map((locale) => [locale.code, locale]));
export const builtinUiMessages = (language) => localesByCode.get(language)?.messages;
export const isBuiltinUiLanguage = (language) => localesByCode.has(language);
export function matchBuiltinUiLanguage(locale) {
  return (
    BUILTIN_LOCALES.find((item) => item.code.toLowerCase() === locale.baseName.toLowerCase())?.code ||
    BUILTIN_LOCALES.find((item) => item.code.split('-')[0] === locale.language)?.code
  );
}

// Convert source-authored ${...} expressions into numbered translation slots.
// Balanced braces and quoted strings stay opaque; expressions are never run.
export function runtimeTranslationParts(source) {
  const parts = [];
  let cursor = 0;
  while (cursor < source.length) {
    const start = source.indexOf('${', cursor);
    if (start < 0) {
      parts.push({ text: source.slice(cursor) });
      break;
    }
    parts.push({ text: source.slice(cursor, start) });
    cursor = start + 2;
    const expressionStart = cursor;
    let depth = 1,
      quote = null;
    while (cursor < source.length && depth) {
      const char = source[cursor++];
      if (quote) {
        if (char === '\\') cursor++;
        else if (char === quote) quote = null;
      } else if (char === '"' || char === "'" || char === '`') quote = char;
      else if (char === '{') depth++;
      else if (char === '}') depth--;
    }
    if (depth) return [{ text: source }];
    parts.push({ expression: source.slice(expressionStart, cursor - 1) });
  }
  return parts;
}

export function runtimeTranslationTemplate(source) {
  let index = 0;
  return runtimeTranslationParts(source)
    .map((part) => part.text ?? `{${index++}}`)
    .join('');
}

// These source literals are embedded in conditional labels rather than stored
// as standalone UI messages. User-provided names and error details stay opaque.
const literalRows = [
  ['二維', '2D', '2D', '2D', '2D', '2D', '2D', '2D', '2D'],
  ['三維', '3D', '3D', '3D', '3D', '3D', '3D', '3D', '3D'],
  ['包絡', '包絡', '포락', 'envolvente ', 'envelope ', 'enveloppe ', 'Hüllkurven-', 'огибающая ', 'inviluppo '],
  [
    '組及其內容',
    'グループと内容',
    '그룹과 내용',
    'grupo y contenido',
    'grupo e conteúdo',
    'groupe et contenu',
    'Gruppe samt Inhalt',
    'группу с содержимым',
    'gruppo e contenuto'
  ],
  ['物件', 'オブジェクト', '객체', 'objeto', 'objeto', 'objet', 'Objekt', 'объект', 'oggetto']
];
export function translateRuntimeLiteral(value, language) {
  const index = BUILTIN_LOCALES.findIndex((locale) => locale.code === language);
  return index < 0 ? value : (literalRows.find((row) => row[0] === value)?.[index + 1] ?? value);
}
