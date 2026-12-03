import assert from 'node:assert/strict';
import {
  defaultMolangVariableName,
  molangVariableType,
  molangVariableField,
  molangVariableEnvironment,
  normalizeMolangVariables
} from '../../../src/common/molang/variables.js';
import { CubeBricksProject, Group, importBlockbench, exportBlockbench } from '../../../src/model.js';
import { collectAnimationVariables } from '../../../src/animation/molang/variable-discovery.js';
import { importBedrockAnimations, exportBedrockAnimations } from '../../../src/animation/io/bedrock.js';
import { isOfficialMolangField } from '../../../src/common/molang/official-fields.js';
import { createAnimationPoseSampler } from '../../../src/animation/preview/pose-sampler.js';
import { createAnimationDiagnostics } from '../../../src/animation/molang/diagnostics.js';

assert.equal(molangVariableField('Q.IS_ON_GROUND').name, 'query.is_on_ground');
assert.equal(molangVariableField('v.turn').name, 'variable.turn');
assert.equal(molangVariableField('speed').name, 'variable.speed');
for (const field of ['q.anim_time', 'query.any', 'math.sin', 'query.__proto__.x', 'v.x + 1', ''])
  assert.ok(molangVariableField(field).error, `reject invalid or reserved field ${field}`);
const rows = normalizeMolangVariables([
  { uid: 'query', field: 'q.foo', name: '自定义查询', description: '说明', value: 4 },
  { uid: 'var', field: 'v.turn', value: 2 },
  { uid: 'ctx', field: 'context.strength', value: 3 },
  { uid: 'duplicate', field: 'query.foo', value: 99 }
]);
const bindings = molangVariableEnvironment(rows);
assert.equal(bindings.queries.foo, 4);
assert.equal(bindings.errors.get('duplicate'), 'ui.molang-variable-duplicate-field');
assert.ok(bindings.names.includes('q.foo') && bindings.names.includes('query.foo'));
const group = new Group({ uid: 'bone', name: 'bone', children: [] });
const project = new CubeBricksProject({ formatId: 'bedrock_entity', groups: [group], outliner: ['bone'] });
const clip = {
  uid: 'clip',
  fps: 24,
  length: 24,
  tracks: {
    bone: {
      position: [{ frame: 0, value: ['q.foo', 'v.turn', 'c.strength'] }]
    }
  }
};
project.animations = [clip];
const sampler = createAnimationPoseSampler(),
  diagnostics = createAnimationDiagnostics();
assert.deepEqual(sampler.sample(project, clip, 'bone', 0).position, [0, 0, 0]);
assert.ok(sampler.diagnostics().some((issue) => issue.detail === 'query.foo'));
const compiled = sampler.runtime.stats.compilations;
project.molangVariables = rows.slice(0, 3);
assert.deepEqual(sampler.sample(project, clip, 'bone', 0).position, [4, 2, 3]);
assert.equal(sampler.diagnostics().length, 0, 'bindings clear live missing-data errors');
assert.equal(sampler.runtime.stats.compilations, compiled, 'new values reuse compiled expressions');
diagnostics.setEnvironment(project.molangVariables);
assert.deepEqual(diagnostics.get(clip), [], 'unselected animation warnings use the same bindings');
const restored = new CubeBricksProject(JSON.parse(project.serialize()));
assert.deepEqual(restored.molangVariables, project.molangVariables, 'field, name, description and value persist');
project.molangVariables = project.molangVariables.map((row) => (row.uid === 'query' ? { ...row, value: 8 } : row));
assert.deepEqual(sampler.sample(project, clip, 'bone', 0).position, [8, 2, 3]);
const pose = sampler.sample(project, clip, 'bone', 0),
  evaluations = sampler.runtime.stats.evaluations;
project.molangVariables = project.molangVariables.map((row) => ({ ...row, name: 'renamed' }));
assert.equal(sampler.sample(project, clip, 'bone', 0), pose);
assert.equal(sampler.runtime.stats.evaluations, evaluations, 'display-name edits do not rerun expression side effects');
project.molangVariables = [];
assert.deepEqual(sampler.sample(project, clip, 'bone', 0).position, [0, 0, 0]);
diagnostics.setEnvironment([]);
assert.ok(
  diagnostics.get(clip).some((issue) => issue.detail === 'query.foo'),
  'removing a binding restores missing-data warnings'
);
assert.deepEqual(sampler.sample(restored, restored.animations[0], 'bone', 0).position, [4, 2, 3]);
assert.deepEqual(sampler.sample(project, clip, 'bone', 0).position, [0, 0, 0], 'project environments never leak');
assert.equal(defaultMolangVariableName(), 'variable_1');
assert.equal(defaultMolangVariableName([{ name: 'variable_1' }, { name: 'variable_3' }]), 'variable_2');
assert.equal(
  normalizeMolangVariables([{ field: 'v.turn' }])[0].name,
  'turn',
  'old unnamed rows acquire a real default name'
);
assert.equal(normalizeMolangVariables([{}])[0].name, 'variable_1');
assert.equal(molangVariableType('V.turn'), 'variable');
assert.equal(molangVariableType('q.custom'), 'query');
assert.equal(molangVariableType('c.strength'), 'context');
assert.equal(molangVariableType('t.scratch'), 'temp');
assert.equal(molangVariableField('T.SCRATCH').name, 'temp.scratch');
for (const field of [
  'q.is_on_ground',
  'QUERY.GROUND_SPEED',
  'q.anim_time',
  'q.kinetic_weapon_delay',
  'v.attack_time',
  'variable.is_first_person',
  'c.owning_entity'
])
  assert.ok(isOfficialMolangField(field), `exclude official field ${field}`);
for (const field of ['v.move_turn', 'query.custom_value', 'variable.custom_attack_time'])
  assert.equal(isOfficialMolangField(field), false, `retain custom field ${field}`);

const discoveryClip = {
  tracks: {
    bone: {
      position: [
        {
          frame: 0,
          value: [
            'v.move_turn + V.MOVE_TURN + q.is_on_ground + variable.attack_time + q.custom_value',
            "q.property('variable.string_only') + t.scratch /* v.comment_only */",
            'variable.scale.x + c.owning_entity + query.custom_host_function(1)'
          ]
        }
      ]
    }
  },
  native: {
    animation: {
      blend_weight: 'v.weight',
      bones: { missing: { rotation: 'v.unbound' } },
      particle_effects: { '0': { effect: 'v.effect_name_is_not_code', pre_effect_script: 'v.effect_input' } }
    }
  }
};
const discovered = collectAnimationVariables([discoveryClip]);
assert.deepEqual(
  discovered.map((row) => row.field),
  [
    'variable.move_turn',
    'query.custom_value',
    'variable.scale.x',
    'variable.weight',
    'variable.unbound',
    'variable.effect_input'
  ]
);
const seeded = normalizeMolangVariables([
  { field: 'v.move_turn', name: 'Keep me', description: 'Keep this too', value: 12 }
]);
const merged = collectAnimationVariables([discoveryClip], seeded);
assert.equal(merged[0], seeded[0], 'existing bindings keep their identity, display name and test value');
assert.equal(merged.filter((row) => row.field.endsWith('move_turn')).length, 1, 'aliases are deduplicated');
assert.equal(collectAnimationVariables([discoveryClip], merged), merged, 'repeat imports do not duplicate bindings');
assert.equal(
  collectAnimationVariables(
    [discoveryClip],
    Array.from({ length: 256 }, (_, i) => ({ field: `v.limit_${i}` }))
  ).length,
  256
);

const native = {
  animations: {
    'animation.custom': { bones: { bone: { position: ['v.move_turn + q.is_on_ground', 'q.custom_value', 0] } } }
  }
};
const names = new Map([['bone', 'bone']]);
const importedClips = importBedrockAnimations(native, project, names);
const customProject = new CubeBricksProject({
  formatId: 'bedrock_entity',
  groups: [group],
  outliner: ['bone'],
  animations: importedClips,
  molangVariables: collectAnimationVariables(importedClips)
});
customProject.molangVariables.find((row) => row.field === 'query.custom_value').value = 27;
assert.equal(
  JSON.stringify(exportBedrockAnimations(importedClips, names)).includes('27'),
  false,
  'numeric query test values do not enter native animation exports'
);
const bb = exportBlockbench(customProject),
  bbImported = importBlockbench(bb);
assert.deepEqual(bbImported.molangVariables.map((row) => row.field).sort(), [
  'query.custom_value',
  'variable.move_turn'
]);
assert.ok(
  bbImported.molangVariables.every((row) => row.value === 0),
  'bbmodel collects names, never the CB-only test bindings'
);
assert.equal(
  new CubeBricksProject(JSON.parse(customProject.serialize())).molangVariables.find(
    (row) => row.field === 'query.custom_value'
  ).value,
  27
);
assert.deepEqual(
  new CubeBricksProject({ animations: importedClips, molangVariables: [] }).molangVariables,
  [],
  'restoring a project does not resurrect deliberately removed bindings'
);

const expressionProject = new CubeBricksProject({
  formatId: 'bedrock_entity',
  groups: [group],
  outliner: ['bone'],
  molangVariables: [
    { field: 'v.turn', value: 'v.base + query.anim_time * 4 + t.bias' },
    { field: 'v.base', value: 'math.sin(90) * 2' },
    { field: 't.bias', value: '1' },
    { field: 't.scratch', value: '2 + 3' }
  ]
});
const expressionClip = {
  uid: 'expressions',
  fps: 24,
  tracks: {
    bone: {
      position: [{ frame: 0, value: ['v.turn', 't.scratch = t.scratch + 1; return t.scratch;', 't.scratch + 1'] }]
    }
  }
};
const expressionSampler = createAnimationPoseSampler();
assert.deepEqual(
  expressionSampler.sample(expressionProject, expressionClip, 'bone', 0).position,
  [3, 6, 6],
  'bindings evaluate dependencies and reset temp for each expression'
);
assert.deepEqual(
  expressionSampler.sample(expressionProject, expressionClip, 'bone', 24).position,
  [7, 6, 6],
  'expression values follow animation time'
);
const expressionEvaluations = expressionSampler.runtime.stats.evaluations;
expressionSampler.sampleAll(expressionProject, expressionClip, 24);
assert.equal(
  expressionSampler.runtime.stats.evaluations,
  expressionEvaluations,
  'repeated same-frame reads do not evaluate bindings again'
);
assert.equal(
  new CubeBricksProject(JSON.parse(expressionProject.serialize())).molangVariables[0].value,
  'v.base + query.anim_time * 4 + t.bias',
  'expression source survives project save'
);
const numericTestRows = normalizeMolangVariables([
  { field: 'q.foo', value: 'math.sin(90)' },
  { field: 'c.foo', value: 'v.turn' }
]);
assert.ok(
  numericTestRows.every((row) => row.value === 0),
  'query and context remain numeric-only'
);
expressionProject.molangVariables = normalizeMolangVariables([
  { field: 'v.a', value: 'v.b + 1' },
  { field: 'v.b', value: 'v.a + 1' }
]);
expressionClip.tracks.bone.position[0].value = ['v.a', 'v.b', 0];
assert.deepEqual(
  expressionSampler.sample(expressionProject, expressionClip, 'bone', 0, 1).position,
  [0, 0, 0],
  'cyclic bindings terminate with a numeric fallback'
);
assert.ok(expressionSampler.diagnostics().some((issue) => issue.detail.includes('Circular')));
expressionProject.molangVariables = normalizeMolangVariables([{ field: 'v.turn', value: 'math.sin(' }]);
diagnostics.setEnvironment(expressionProject.molangVariables);
assert.ok(
  diagnostics.get(expressionClip).some((issue) => issue.location.field === 'variable.turn'),
  'binding syntax problems join animation diagnostics'
);
console.log(
  'Molang variables: fields, aliases, validation, persistence, live/inactive diagnostics, cached values and project isolation passed.'
);
