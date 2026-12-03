import assert from 'node:assert/strict';
import { molangCompletions, molangNames, molangTokens } from '../../../src/common/molang/syntax.js';
import { animationPropertyValue } from '../../../src/animation/ui/property-editor.js';
import { translateUiKey } from '../../../src/common/config/app-config.js';
import { formatMolang, inlineMolang } from '../../../src/common/molang/format.js';
import { molangIndentEdit } from '../../../src/screen/molang-editor/indent.js';
import { molangBracketEdit } from '../../../src/screen/molang-editor/brackets.js';
import { MolangRuntime } from '../../../src/common/molang/runtime.js';

const source = 'v.radius = 2.5; return math.sin(q.anim_time * 180) + t.offset + c.value + array.colors[0];';
for (const [key, opening, closing] of [
  ['(', '(', ')'],
  [')', '(', ')'],
  ['[', '[', ']'],
  [']', '[', ']'],
  ['{', '{', '}'],
  ['}', '{', '}']
]) {
  const edit = molangBracketEdit('a + b * c', 4, 9, key);
  assert.equal(edit.text, opening + 'b * c' + closing);
  assert.equal(edit.selectionStart, 5);
  assert.equal(edit.selectionEnd, 10);
}
assert.equal(molangBracketEdit('x', 1, 1, '('), null, 'empty selections retain normal typing');
assert.equal(molangBracketEdit('x', 0, 1, 'a'), null, 'ordinary keys retain replacement behavior');
const tokens = molangTokens(source);
assert.equal(tokens.map((token) => token.text).join(''), source, 'highlighting preserves every source character');
for (const kind of [
  'variable',
  'number',
  'keyword',
  'function',
  'query',
  'operator',
  'temp',
  'context',
  'array',
  'punctuation'
])
  assert.ok(
    tokens.some((token) => token.kind === kind),
    `distinct ${kind} tokens`
  );
assert.equal(molangTokens('MATH.SIN(Q.ANIM_TIME)')[0].kind, 'function', 'case-insensitive syntax');
assert.equal(molangTokens('math.')[0].text, 'math.', 'incomplete namespace remains intact while typing');
assert.deepEqual(molangNames([source, 'v.radius + v.other']), [
  'v.radius',
  't.offset',
  'c.value',
  'array.colors',
  'v.other'
]);
assert.equal(molangCompletions('math.si', 7)[0].insert, 'math.sin()');
assert.equal(molangCompletions('math.si', 7)[0].caret, 9, 'completion caret enters function arguments');
assert.equal(molangCompletions('1 + q.anim', 10)[0].insert, 'q.anim_time', 'preserve query alias');
assert.equal(molangCompletions('math.six(2)', 7)[0].end, 8, 'replace the identifier suffix at mid-token caret');
assert.equal(molangCompletions('math.si(2)', 7)[0].insert, 'math.sin', 'retain existing parentheses');
assert.equal(
  molangCompletions('math.p', 6).find((entry) => entry.label === 'math.pi').insert,
  'math.pi',
  'pi is a constant'
);
assert.equal(molangCompletions('v.rad', 5, ['v.radius'])[0].insert, 'v.radius');
assert.deepEqual(molangCompletions("'math.si", 8), [], 'no completion inside strings');
assert.deepEqual(molangCompletions('// math.si', 10), [], 'no completion inside comments');
assert.deepEqual(molangCompletions('unknown_name', 12), [], 'no guesses leaves normal Tab behavior');
assert.deepEqual(molangCompletions('2.5', 3), [], 'no completion inside numbers');
assert.ok(molangCompletions('', 0, [], true).length <= 12, 'explicit completion is bounded');
assert.equal(animationPropertyValue(' 1.5 '), 1.5);
assert.equal(animationPropertyValue('0'), 0);
assert.equal(animationPropertyValue(''), undefined, 'empty field does not invent a key');
assert.equal(animationPropertyValue(source), source, 'expression text stays verbatim');
assert.equal(translateUiKey('ui.selection-copy-pixels', 'zh-Hans'), '复制像素');
assert.equal(translateUiKey('ui.selection-copy-pixels', 'zh-Hant'), '複製像素');
assert.equal(translateUiKey('ui.selection-copy-pixels', 'en'), 'Copy Pixels');
assert.equal(translateUiKey('ui.home-other', 'zh-Hans'), '其他');
const block = 'v.x=2;loop(3,{v.x=v.x+1;});return math.sin(q.anim_time*180)*v.x;';
const formatted = formatMolang(block);
assert.equal(formatted, 'v.x = 2;\nloop(3, {\n  v.x = v.x + 1;\n});\nreturn math.sin(q.anim_time * 180) * v.x;');
assert.equal(formatMolang(formatted), formatted, 'formatting is stable');
const significant = (source) =>
  molangTokens(source)
    .filter((token) => token.kind !== 'space')
    .map((token) => token.text);
assert.deepEqual(significant(formatted), significant(block), 'formatting preserves all non-whitespace tokens');
const originalRuntime = new MolangRuntime({ queries: { anim_time: 0.5 } });
const formattedRuntime = new MolangRuntime({ queries: { anim_time: 0.5 } });
assert.equal(
  originalRuntime.evaluate(block),
  formattedRuntime.evaluate(formatted),
  'formatted programs keep their result'
);
assert.ok(formatMolang("v.name='a;b { c }';return 1;").includes("'a;b { c }'"));
assert.equal(inlineMolang(formatted).includes('\n'), false);
assert.deepEqual(significant(inlineMolang(formatted)), significant(block));
const longExpression =
  'math.cos(90-query.anim_time*180)*2.5+math.cos(90-query.anim_time*180)*2.5*v.move_turn/52*math.cos(v.move_turn-90)-v.move_turn/20';
assert.ok(
  formatMolang(longExpression).includes('\n  '),
  'long arithmetic expressions receive indented continuation lines'
);
assert.deepEqual(significant(formatMolang(longExpression)), significant(longExpression));
assert.equal(molangIndentEdit('a', 1, 1, 'Tab').text, '  ');
const enter = molangIndentEdit('{}', 1, 1, 'Enter');
assert.equal(enter.text, '\n  \n');
assert.equal(enter.selectionStart, 4, 'Enter positions the caret inside the block');
assert.equal(molangIndentEdit('  a;\n  b;', 0, 9, 'Tab', true).text, 'a;\nb;');
assert.equal(
  molangIndentEdit('\nreturn 0;', 0, 0, 'Enter').start,
  0,
  'indentation before a leading newline keeps the correct caret'
);
console.log(
  'Molang editor: token colors, source preservation, completion context/caret, values and UI translations passed.'
);
