import fs from 'node:fs';
import { runtimeTranslationTemplate } from '../../src/common/i18n/builtins.js';
export function applyPhraseTranslations({ actions, languages, tables, vocabulary, normalize, nounForm, UI_MESSAGES }) {
  Object.assign(actions, {
    move: [
      '{0}を移動',
      '{0} 이동',
      'Mover {0}',
      'Mover {0}',
      'Déplacer {0}',
      '{0} verschieben',
      'Переместить {0}',
      'Sposta {0}'
    ],
    rotate: [
      '{0}を回転',
      '{0} 회전',
      'Rotar {0}',
      'Girar {0}',
      'Tourner {0}',
      '{0} drehen',
      'Повернуть {0}',
      'Ruota {0}'
    ],
    scale: [
      '{0}を拡大・縮小',
      '{0} 크기 조절',
      'Escalar {0}',
      'Escalar {0}',
      'Redimensionner {0}',
      '{0} skalieren',
      'Масштабировать {0}',
      'Scala {0}'
    ],
    center: [
      '{0}を中央に配置',
      '{0} 중앙 정렬',
      'Centrar {0}',
      'Centralizar {0}',
      'Centrer {0}',
      '{0} zentrieren',
      'Центрировать {0}',
      'Centra {0}'
    ],
    cut: [
      '{0}を切り取る',
      '{0} 잘라내기',
      'Cortar {0}',
      'Recortar {0}',
      'Couper {0}',
      '{0} ausschneiden',
      'Вырезать {0}',
      'Taglia {0}'
    ],
    draw: [
      '{0}を描画',
      '{0} 그리기',
      'Dibujar {0}',
      'Desenhar {0}',
      'Dessiner {0}',
      '{0} zeichnen',
      'Нарисовать {0}',
      'Disegna {0}'
    ],
    choose: [
      '{0}を選ぶ',
      '{0} 선택',
      'Elegir {0}',
      'Escolher {0}',
      'Choisir {0}',
      '{0} wählen',
      'Выбрать {0}',
      'Scegli {0}'
    ],
    restore: [
      '{0}を復元',
      '{0} 복원',
      'Restaurar {0}',
      'Restaurar {0}',
      'Restaurer {0}',
      '{0} wiederherstellen',
      'Восстановить {0}',
      'Ripristina {0}'
    ],
    collapse: [
      '{0}を折りたたむ',
      '{0} 접기',
      'Contraer {0}',
      'Recolher {0}',
      'Réduire {0}',
      '{0} einklappen',
      'Свернуть {0}',
      'Comprimi {0}'
    ],
    expand: [
      '{0}を展開',
      '{0} 펼치기',
      'Expandir {0}',
      'Expandir {0}',
      'Développer {0}',
      '{0} aufklappen',
      'Развернуть {0}',
      'Espandi {0}'
    ],
    focus: [
      '{0}にフォーカス',
      '{0}에 초점 맞추기',
      'Enfocar {0}',
      'Focar {0}',
      'Centrer sur {0}',
      '{0} fokussieren',
      'Сфокусировать {0}',
      'Inquadra {0}'
    ],
    finish: [
      '{0}を完了',
      '{0} 완료',
      'Finalizar {0}',
      'Concluir {0}',
      'Terminer {0}',
      '{0} abschließen',
      'Завершить {0}',
      'Completa {0}'
    ],
    reorder: [
      '{0}を並べ替え',
      '{0} 순서 변경',
      'Reordenar {0}',
      'Reordenar {0}',
      'Réordonner {0}',
      '{0} umsortieren',
      'Изменить порядок: {0}',
      'Riordina {0}'
    ],
    read: ['{0}を読み取る', '{0} 읽기', 'Leer {0}', 'Ler {0}', 'Lire {0}', '{0} lesen', 'Прочитать {0}', 'Leggi {0}'],
    load: [
      '{0}を読み込む',
      '{0} 불러오기',
      'Cargar {0}',
      'Carregar {0}',
      'Charger {0}',
      '{0} laden',
      'Загрузить {0}',
      'Carica {0}'
    ],
    scan: [
      '{0}を検索',
      '{0} 검색',
      'Buscar {0}',
      'Verificar {0}',
      'Rechercher {0}',
      '{0} durchsuchen',
      'Найти {0}',
      'Cerca {0}'
    ],
    generate: [
      '{0}を生成',
      '{0} 생성',
      'Generar {0}',
      'Gerar {0}',
      'Générer {0}',
      '{0} erzeugen',
      'Создать {0}',
      'Genera {0}'
    ],
    enable: [
      '{0}を有効にする',
      '{0} 사용',
      'Activar {0}',
      'Ativar {0}',
      'Activer {0}',
      '{0} aktivieren',
      'Включить {0}',
      'Attiva {0}'
    ],
    disable: [
      '{0}を無効にする',
      '{0} 사용 안 함',
      'Desactivar {0}',
      'Desativar {0}',
      'Désactiver {0}',
      '{0} deaktivieren',
      'Выключить {0}',
      'Disattiva {0}'
    ]
  });
  const escape = (s) => s.replace(/[.*+?^$\{\}()|[\]\\]/g, '\\$&');
  const templates = fs
    .readFileSync(new URL('./patterns.tsv', import.meta.url), 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const cols = line.split(' | ');
      if (cols.length !== 9) throw Error('Bad template: ' + line);
      const indexes = [];
      const expression = cols[0]
        .split(/(\{\d+\})/)
        .map((part) => {
          const m = part.match(/^\{(\d+)\}$/);
          if (m) {
            indexes.push(Number(m[1]));
            return '(.+?)';
          }
          return escape(part);
        })
        .join('');
      return {
        regex: new RegExp('^' + expression + '$', 'i'),
        indexes,
        values: cols.slice(1),
        score: cols[0].replace(/\{\d+\}/g, '').length
      };
    })
    .sort((a, b) => b.score - a.score);
  function phrase(source, languageIndex, depth = 0) {
    if (depth > 5) return null;
    source = source.trim();
    const direct = vocabulary.get(normalize(source)) || vocabulary.get(normalize(source.replace(/-/g, ' ')));
    if (direct) return direct[languageIndex];
    if (
      /^(?:\{\d+\}|[A-Z]|[XYZ]{2}|[0-9 .÷×%+−°\/-]+|UV|UID|RGBA?|HSL|HSV|CMYK|PNG|SVG|JSON|Molang|CubeBricks|Minecraft|Blockbench|GeckoLib|\.[a-z]{2,8}|[\w.-]+\.(?:png|jpg|json|java|cbmodel|bbmodel|cbuv))$/i.test(
        source
      )
    )
      return source;

    const ownership = source.match(
      /^(shape|element|texture|curve|group|layer|node|modifier|palette|model|project|brush|frame) (.+)$/i
    );
    if (ownership) {
      const owner = vocabulary.get(normalize(ownership[1])),
        property = phrase(ownership[2], languageIndex, depth + 1);
      const genitives = {
        shape: 'фигуры',
        element: 'элемента',
        texture: 'текстуры',
        curve: 'кривой',
        group: 'группы',
        layer: 'слоя',
        node: 'узла',
        modifier: 'модификатора',
        palette: 'палитры',
        model: 'модели',
        project: 'проекта',
        brush: 'кисти',
        frame: 'кадра'
      };
      const italian = {
        shape: 'della forma',
        element: 'dell’elemento',
        texture: 'della texture',
        curve: 'della curva',
        group: 'del gruppo',
        layer: 'del livello',
        node: 'del nodo',
        modifier: 'del modificatore',
        palette: 'della tavolozza',
        model: 'del modello',
        project: 'del progetto',
        brush: 'del pennello',
        frame: 'del fotogramma'
      };
      if (owner && property) {
        const name = owner[languageIndex],
          lower = /^[A-Z]{2,}/.test(name) ? name : name[0].toLocaleLowerCase(languages[languageIndex]) + name.slice(1);
        return [
          name + 'の' + property,
          name + ' ' + property,
          property + ' de ' + lower,
          property + ' de ' + lower,
          (property + ' de ' + nounForm(name, 'fr')).replace('de le ', 'du ').replace('de les ', 'des '),
          name + ' – ' + property,
          property + ' ' + genitives[ownership[1].toLowerCase()],
          property + ' ' + italian[ownership[1].toLowerCase()]
        ][languageIndex];
      }
    }

    const punct = source.match(/^(.+?)(…|\.\.\.|:)$/);
    if (punct) {
      const text = phrase(punct[1], languageIndex, depth + 1);
      if (text) return text + punct[2];
    }
    const command = source.match(/^([A-Za-z]+) (.+)$/);
    if (command && actions[command[1].toLowerCase()]) {
      const action = command[1].toLowerCase(),
        subject = command[2].replace(/^(?:a|an|the|this) /i, '');
      const value = phrase(subject, languageIndex, depth + 1);
      if (value)
        return actions[action][languageIndex].replace('{0}', nounForm(value, languages[languageIndex], action));
    }
    for (const template of templates) {
      const m = source.match(template.regex);
      if (!m) continue;
      let result = template.values[languageIndex],
        valid = true;
      for (let i = 0; i < template.indexes.length; i++) {
        const value = phrase(m[i + 1], languageIndex, depth + 1);
        if (value === null) {
          valid = false;
          break;
        }
        result = result.replaceAll('{' + template.indexes[i] + '}', value);
      }
      if (valid) return result;
    }
    return null;
  }
  for (let pass = 0; pass < 3; pass++) {
    for (const [key, message] of Object.entries(UI_MESSAGES))
      if (tables.ja[key])
        for (const source of [message.en, message.zhHant, message.zhHans])
          if (!vocabulary.has(normalize(source)))
            vocabulary.set(
              normalize(source),
              languages.map((language) => tables[language][key])
            );
    const aliases = {
      '工作目录更改': 'Change location',
      '资源包排序': 'Reorder resource packs',
      '资源包操作': 'Resource packs',
      '资源包读取': 'Load resource packs',
      '截屏': 'Capture model',
      '复制截图': 'Copy screenshot',
      '导入色卡': 'Import palette',
      '操作记录': 'History',
      '关闭工作项目': 'Close working project',
      '拖入文件': 'Import file',
      '历史裁剪': 'History trimming',
      '色卡加载': 'Load palette',
      '导出色卡': 'Export palette',
      '创建皮肤项目': 'Create skin project',
      '模型列表读取': 'Load model list',
      '操作记录切换': 'History checkout',
      '工作项目恢复': 'Restore working project',
      '分页恢复': 'Restore project tabs',
      '加入': 'Add',
      '打开工作项目': 'Open working project',
      '工作目录创建': 'Create workspace folder',
      '保存截图': 'Save screenshot',
      '项目列表读取': 'Load project list'
    };
    for (const [from, to] of Object.entries(aliases)) {
      const values = languages.map((_, i) => phrase(to, i));
      if (values.every((x) => x !== null)) vocabulary.set(normalize(from), values);
    }
    for (const [key, message] of Object.entries(UI_MESSAGES))
      if (!tables.ja[key]) {
        for (const source of [message.en, message.zhHans]) {
          const values = languages.map((_, i) => phrase(runtimeTranslationTemplate(source), i));
          if (values.every((value) => value !== null)) {
            for (let i = 0; i < languages.length; i++) tables[languages[i]][key] = values[i];
            break;
          }
        }
      }
  }
}
