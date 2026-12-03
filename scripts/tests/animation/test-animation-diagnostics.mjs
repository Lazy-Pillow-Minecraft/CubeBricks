import assert from 'node:assert/strict';
import { createMolangInspector } from '../../../src/common/molang/inspect.js';
import { animationExpressionChanged, createAnimationDiagnostics } from '../../../src/animation/molang/diagnostics.js';
import { formatMolangDiagnostic, molangDiagnosticText } from '../../../src/common/molang/diagnostic-text.js';
import { translateUiKey } from '../../../src/common/config/app-config.js';
import { MolangRuntime } from '../../../src/common/molang/runtime.js';

const inspect = createMolangInspector({
  queries: {
    anim_time: () => {
      throw Error('Inspection executed a query');
    }
  }
});
assert.equal(inspect('q.anim_time')[0], undefined);
assert.equal(inspect('q.missing')[0].detail, 'query.missing');
assert.deepEqual(inspect('q.optional ?? 7'), []);
assert.deepEqual(inspect(' '), [], 'empty source uses the normal default without warning');
assert.deepEqual(inspect('v.count = v.count + 1; return math.sin(q.anim_time);'), []);
assert.equal(inspect('math.sin(')[0].code, 'syntax');
assert.equal(inspect('math.sin('), inspect('math.sin('), 'passive expression results are cached');
const store = createAnimationDiagnostics();
const clip = {
  uid: 'unselected',
  tracks: {
    group: {
      position: [
        { frame: 0, value: [0, 0, 0] },
        { frame: 24, value: ['q.missing', 0, 0] }
      ],
      rotation: [{ frame: 0, value: [0, 0, 0], pre: [0, 'math.sin(', 0] }]
    }
  }
};
const source = JSON.stringify(clip);
const issues = store.get(clip);
assert.equal(issues.length, 2, 'unselected clips include later keys and pre values');
assert.equal(issues[0].location.frame, 24);
assert.equal(JSON.stringify(clip), source, 'inspection never changes animation data');
assert.equal(store.get(clip), issues, 'camera/playback reads reuse cached diagnostics');
const healthy = { uid: 'healthy', tracks: {} };
assert.deepEqual(store.get(healthy), [], 'clip warnings are isolated');
assert.deepEqual(store.get(healthy, issues), [], 'live warnings from other clips never leak');
clip.tracks.group.position[1].value[0] = 'q.anim_time';
clip.tracks.group.rotation[0].pre[1] = 0;
store.invalidate(clip);
assert.deepEqual(store.get(clip), [], 'corrected/deleted sources remove passive warnings');
assert.ok(!animationExpressionChanged([0, 0, 0], [1, 2, 3]), 'numeric drags do not rescan clips');
assert.ok(animationExpressionChanged(['q.missing', 0, 0], [1, 0, 0]));
assert.ok(animationExpressionChanged([0, 0, 0], ['q.anim_time', 0, 0]));
assert.ok(!animationExpressionChanged(['q.anim_time', 0, 0], ['q.anim_time', 1, 0]));
const chinese = (key, values) => translateUiKey(key, 'zh-Hans', values);
const english = (key, values) => translateUiKey(key, 'en', values);
const missingIssue = { code: 'unavailable', detail: 'query.external_speed', source: 'q.external_speed * 2' };
const originalIssue = JSON.stringify(missingIssue);
assert.equal(formatMolangDiagnostic(missingIssue, chinese), '缺少查询数据：query.external_speed\nq.external_speed * 2');
assert.equal(
  formatMolangDiagnostic(missingIssue, english),
  'Missing query data: query.external_speed\nq.external_speed * 2'
);
assert.equal(JSON.stringify(missingIssue), originalIssue, 'translation never rewrites runtime diagnostics or source');
assert.equal(
  molangDiagnosticText({ code: 'syntax', detail: 'Expected token "RIGHT_PARENT" and found "EOF"' }, chinese),
  '应为“)”，实际为“输入结束”。'
);
assert.equal(
  molangDiagnosticText({ code: 'evaluation', detail: 'query.foo is not callable!' }, chinese),
  '“query.foo”不是可调用的函数。'
);
assert.equal(
  molangDiagnosticText({ code: 'evaluation', detail: 'Cannot loop more than 1024x times, received "2048"' }, chinese),
  'loop() 最多允许 1024 次循环，实际为 2048 次。'
);
assert.equal(
  molangDiagnosticText({ code: 'evaluation', detail: 'Some future engine error' }, chinese),
  '计算失败：Some future engine error'
);
for (const [source, phrase] of [
  ['math.sin(', '输入结束'],
  ['1 +', '缺少操作数'],
  ['q.foo = 1', '只读'],
  ['loop()', '缺少参数'],
  ['loop(2)', '需要 2 个参数'],
  ['1 / 0', '有限数值']
]) {
  const runtime = new MolangRuntime();
  runtime.evaluate(source);
  assert.ok(
    runtime.diagnostics.some((issue) => molangDiagnosticText(issue, chinese).includes(phrase)),
    source
  );
}
console.log(
  'Animation diagnostics: passive syntax/query checks, unselected clips, later keys, cache isolation and correction passed.'
);
