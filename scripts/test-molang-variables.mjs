import assert from 'node:assert/strict';
import { molangVariableField, molangVariableEnvironment, normalizeMolangVariables } from '../src/common/molang/variables.js';
import { CubeBricksProject, Group } from '../src/model.js';
import { createAnimationPoseSampler } from '../src/animation/pose-sampler.js';
import { createAnimationDiagnostics } from '../src/animation/diagnostics.js';

assert.equal(molangVariableField('Q.IS_ON_GROUND').name, 'query.is_on_ground');
assert.equal(molangVariableField('v.turn').name, 'variable.turn');
assert.equal(molangVariableField('speed').name, 'variable.speed');
for (const field of ['q.anim_time', 'query.any', 't.value', 'math.sin', 'query.__proto__.x', 'v.x + 1', ''])
  assert.ok(molangVariableField(field).error, `reject invalid or reserved field ${field}`);
const rows = normalizeMolangVariables([
  { uid: 'query', field: 'q.foo', name: '自定义查询', description: '说明', value: 4 },
  { uid: 'var', field: 'v.turn', value: 2 }, { uid: 'ctx', field: 'context.strength', value: 3 },
  { uid: 'duplicate', field: 'query.foo', value: 99 }
]);
const bindings = molangVariableEnvironment(rows);
assert.equal(bindings.queries.foo, 4);
assert.equal(bindings.errors.get('duplicate'), 'ui.molang-variable-duplicate-field');
assert.ok(bindings.names.includes('q.foo') && bindings.names.includes('query.foo'));
const group = new Group({ uid: 'bone', name: 'bone', children: [] });
const project = new CubeBricksProject({ formatId: 'bedrock_entity', groups: [group], outliner: ['bone'] });
const clip = { uid: 'clip', fps: 24, length: 24, tracks: { bone: {
  position: [{ frame: 0, value: ['q.foo', 'v.turn', 'c.strength'] }]
} } };
project.animations = [clip];
const sampler = createAnimationPoseSampler(), diagnostics = createAnimationDiagnostics();
assert.deepEqual(sampler.sample(project, clip, 'bone', 0).position, [0, 0, 0]);
assert.ok(sampler.diagnostics().some(issue => issue.detail === 'query.foo'));
const compiled = sampler.runtime.stats.compilations;
project.molangVariables = rows.slice(0, 3);
assert.deepEqual(sampler.sample(project, clip, 'bone', 0).position, [4, 2, 3]);
assert.equal(sampler.diagnostics().length, 0, 'bindings clear live missing-data errors');
assert.equal(sampler.runtime.stats.compilations, compiled, 'new values reuse compiled expressions');
diagnostics.setEnvironment(project.molangVariables);
assert.deepEqual(diagnostics.get(clip), [], 'unselected animation warnings use the same bindings');
const restored = new CubeBricksProject(JSON.parse(project.serialize()));
assert.deepEqual(restored.molangVariables, project.molangVariables, 'field, name, description and value persist');
project.molangVariables = project.molangVariables.map(row => row.uid === 'query' ? { ...row, value: 8 } : row);
assert.deepEqual(sampler.sample(project, clip, 'bone', 0).position, [8, 2, 3]);
const pose = sampler.sample(project, clip, 'bone', 0), evaluations = sampler.runtime.stats.evaluations;
project.molangVariables = project.molangVariables.map(row => ({ ...row, name: 'renamed' }));
assert.equal(sampler.sample(project, clip, 'bone', 0), pose);
assert.equal(sampler.runtime.stats.evaluations, evaluations, 'display-name edits do not rerun expression side effects');
project.molangVariables = [];
assert.deepEqual(sampler.sample(project, clip, 'bone', 0).position, [0, 0, 0]);
diagnostics.setEnvironment([]);
assert.ok(diagnostics.get(clip).some(issue => issue.detail === 'query.foo'), 'removing a binding restores missing-data warnings');
assert.deepEqual(sampler.sample(restored, restored.animations[0], 'bone', 0).position, [4, 2, 3]);
assert.deepEqual(sampler.sample(project, clip, 'bone', 0).position, [0, 0, 0], 'project environments never leak');
console.log('Molang variables: fields, aliases, validation, persistence, live/inactive diagnostics, cached values and project isolation passed.');
