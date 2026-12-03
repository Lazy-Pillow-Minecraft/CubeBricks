import assert from 'node:assert/strict';
import { MolangRuntime } from '../../../src/common/molang/runtime.js';
import { Molang } from '../../../src/vendor/molang/molang.js';
import { stabilizeMolangTrig } from '../../../src/common/molang/stable-trig.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const runtime = new MolangRuntime({
  queries: { anim_time: 0.5, add: (a, b) => a + b },
  variables: { amount: 3 },
  context: { enabled: 1, nested: { value: 7 } },
  random: () => 0.25
});
near(runtime.evaluate('Math.sin(Q.anim_time * 180)'), 1);
near(runtime.evaluate('math.cos(180)'), -1);
for (const angle of [-720, -360, -180, 0, 180, 360, 720])
  assert.equal(runtime.evaluate(`math.sin(${angle})`), 0, 'exact sine zeros');
for (const angle of [-270, -90, 90, 270]) assert.equal(runtime.evaluate(`math.cos(${angle})`), 0, 'exact cosine zeros');
assert.equal(runtime.evaluate('math.sqrt(math.sin(180))'), 0);
assert.equal(runtime.evaluate('math.sqrt(math.cos(270))'), 0);
assert.ok(runtime.evaluate('math.sin(0.00000000000000000001)') > 0, 'small angles are not snapped to zero');
assert.notEqual(runtime.evaluate('math.sin(179.999999999999)'), 0, 'nearby but distinct angles stay distinct');
const native = new Molang({}, { useOptimizer: false, useCache: false });
for (const source of ['math.sqrt(math.sin(180))', 'math.pow(math.sin(360),.25)', 'math.sqrt(math.cos(270))'])
  assert.equal(
    native.execute(stabilizeMolangTrig(source)),
    0,
    'native export protects exact trig zeros without patched builtins'
  );
for (const source of ['math.sin(math.random(0,360))', 'math.sin(q.next_angle())', 'math.sin(v.angle=v.angle+1)'])
  assert.equal(stabilizeMolangTrig(source), source, 'side-effecting arguments are not duplicated');
assert.equal(runtime.evaluate('q.add(v.amount, c.nested.value)'), 10);
assert.equal(runtime.evaluate('c.enabled ? 5 : 9'), 5);
assert.equal(runtime.evaluate('v.counter = v.counter + 1; return v.counter;'), 1);
assert.equal(runtime.evaluate('v.counter = v.counter + 1; return v.counter;'), 2);
assert.equal(runtime.evaluate('t.value = 8; return t.value;'), 8);
assert.equal(runtime.evaluate('temp.value'), 0, 'temporary values do not escape an expression');
assert.equal(runtime.evaluate('v.optional ?? 11'), 11);
assert.equal(runtime.evaluate('q.optional ?? 12'), 12);
assert.equal(runtime.diagnostics.length, 0, 'an explicitly optional query needs no warning');
runtime.setVariables({ optional: 0 });
assert.equal(runtime.evaluate('v.optional ?? 11'), 0, 'defined zero is not null');
runtime.registerQuery('anim_time', 1);
near(runtime.evaluate('Math.sin(Q.anim_time * 180)'), 0, 'cached AST reads the current environment');
runtime.setArrays({ numbers: [3, 7] });
assert.equal(runtime.evaluate('array.numbers[3.9]'), 7);
assert.equal(runtime.evaluate('array.numbers[-2]'), 3);
assert.equal(runtime.evaluate('array.numbers[1]'), 7);
assert.equal(runtime.evaluate('loop(3, {v.amount = v.amount + 1;}); return v.amount;'), 6);
assert.equal(runtime.evaluate('v.sum = 0; for_each(v.n, array.numbers, {v.sum=v.sum+v.n;});return v.sum;'), 10);
assert.equal(runtime.evaluate('this + 2', { thisValue: 4 }), 6);
assert.equal(runtime.evaluate('math.die_roll(3, 2, 2)'), 6);
assert.equal(runtime.evaluate('math.die_roll_integer(3, 2, 2)'), 6);
assert.equal(runtime.evaluate('math.random_integer(2, 5)'), 3);
assert.equal(runtime.evaluate('math.lerp_rotate(90, 0, .5)'), 45);

const beforeInvalid = runtime.captureVariables();
assert.equal(runtime.evaluate('v.amount = 99; return math.sqrt(-1);', { fallback: 7 }), 7);
assert.deepEqual(runtime.captureVariables(), beforeInvalid, 'failed expressions do not leave half-written variables');
assert.equal(runtime.evaluate('q.anim_time = 9; return q.anim_time;', { fallback: -1 }), -1);
assert.equal(runtime.evaluate('q.anim_time'), 1, 'queries remain read-only');
runtime.setContext({ numbers: [1, 2] });
assert.equal(runtime.evaluate('c.numbers[0] = 9; return 3;', { fallback: -1 }), -1);
assert.equal(runtime.evaluate('c.numbers[0]'), 1);
for (const source of ['1+', 'math.sin(', '1 + )', 'process.exit()', 'query.constructor(1)', 'math.constructor(1)']) {
  assert.equal(runtime.evaluate(source, { fallback: -5 }), -5, source);
}
assert.equal(runtime.evaluate('q.not_provided + 2'), 2);
const issueCount = runtime.diagnostics.length;
for (let i = 0; i < 100; i++) runtime.evaluate('q.not_provided + 2');
assert.equal(runtime.diagnostics.length, issueCount, 'missing queries do not spam diagnostics each frame');
const compiled = runtime.stats.compilations;
for (let i = 0; i < 100; i++) runtime.evaluate('q.anim_time');
assert.equal(runtime.stats.compilations, compiled, 'repeated frames do not parse expressions again');
const isolated = new MolangRuntime();
assert.equal(isolated.getVariable('counter'), 0, 'runtime instances do not share variables');
const bounded = new MolangRuntime({ maxOperations: 1000, cacheSize: 2 });
assert.equal(bounded.evaluate('loop(1024, {loop(1024, {v.x=v.x+1;});});return v.x;', { fallback: -2 }), -2);
assert.equal(bounded.getVariable('x'), 0, 'nested-loop budget failures roll back variables');
assert.equal(bounded.evaluate('math.die_roll(1000000000,1,2)', { fallback: -3 }), -3);
for (const source of ['q.a', 'q.b', 'q.c']) bounded.evaluate(source);
assert.equal(bounded.cache.size, 2);
assert.equal(bounded.evaluate('2 + 3'), 5, 'the runtime still works after an expression fails');
console.log(
  'Molang: math, aliases, queries, variables, scopes, optional values, AST cache, isolation and execution limits passed.'
);
