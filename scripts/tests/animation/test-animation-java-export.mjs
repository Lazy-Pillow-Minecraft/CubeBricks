import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { CubeBricksProject, Group } from '../../../src/model.js';
import { exportJavaAnimations } from '../../../src/animation/io/java-export.js';
import { createAnimationPoseSampler } from '../../../src/animation/preview/pose-sampler.js';
import { EASING_TYPES } from '../../../src/animation/curves/easing.js';
import { createFunctionCurve } from '../../../src/animation/curves/function-curve.js';
import { setDrawingMode, setDrawingDefinition, setDrawingShared } from '../../../src/animation/curves/drawing-curve.js';
import { insertAnimationKey } from '../../../src/animation/keys/insert-key.js';
import { animationCurveOptions } from '../../../src/common/core/animation-format.js';

const project = new CubeBricksProject({
  formatId: 'modded_entity',
  groups: [new Group({ uid: 'bone', name: 'bone' })],
  outliner: ['bone']
});
const clip = (name, type, curve) => ({
  uid: name,
  name,
  fps: 24,
  length: 24,
  loop: 'hold',
  tracks: {
    bone: {
      position: [
        { frame: 0, value: [2, -1, 5] },
        { frame: 24, value: [12, 3, 5] }
      ],
      rotation: [],
      scale: [],
      transitions: { position: [{ from: 0, to: 24, type, args: [], ...(curve ? { curve } : {}) }] }
    }
  }
});
project.animations = EASING_TYPES.map((type) => clip(type, type));
project.animations.push(
  clip('function', 'custom', {
    ...createFunctionCurve(),
    expressions: ['math.pow(x,3)', 'x', 'x'],
    sharedExpression: 'math.pow(x,3)'
  })
);
for (const mode of ['bezier', 'curve'])
  for (const shared of [true, false]) {
    let curve = setDrawingDefinition(
      setDrawingMode({ version: 2 }, mode),
      0,
      mode === 'bezier'
        ? {
            handles: [
              [0.12, 1.2],
              [0.83, -0.7]
            ]
          }
        : {
            points: [
              [0, 0],
              [0.2, -0.6],
              [0.61, 0.8],
              [1, 0]
            ]
          }
    );
    if (!shared)
      curve = setDrawingShared(curve, false, [
        [2, -1, 5],
        [12, 3, 5]
      ]);
    const original = clip(`${mode}_${shared}`, 'custom', curve);
    project.animations.push(original);
    const sliced = structuredClone(original);
    sliced.uid = sliced.name += '_cut';
    const value = createAnimationPoseSampler().sample(project, sliced, 'bone', 9).position;
    insertAnimationKey(sliced, 'bone', 'position', 9, value, animationCurveOptions(project));
    project.animations.push(sliced);
  }
project.animations.push(clip('program', 'linear'));
project.animations.at(-1).tracks.bone.position = [
  {
    frame: 0,
    value: [
      't.a=math.sin(q.anim_time*90);return t.a>0?t.a:0;',
      't.a=0;loop(3,{t.a=t.a+1;});return t.a+q.key_frame_lerp_time;',
      'math.sqrt(math.sin(180*q.anim_time))'
    ]
  },
  { frame: 24, value: ['q.anim_time+2', 5, 1] }
];
const weighted = clip('weighted', 'linear');
weighted.native = { animation: { blend_weight: 'math.sin(q.anim_time*90)' } };
project.animations.push(weighted);
const directory = mkdtempSync(join(tmpdir(), 'cubebricks-java-export-'));
try {
  const source = exportJavaAnimations(project.animations, project.groups, 'TestAnimations');
  assert.ok(source.includes('Math.sin(') && !source.includes('MolangParser'));
  writeFileSync(join(directory, 'TestAnimations.java'), source);
  const expected = [],
    cases = [];
  for (const clip of project.animations)
    for (const seconds of [0, 0.07, 0.2, 0.375, 0.5, 0.8, 1, 1.5]) {
      const frame = Math.min(24, seconds * 24),
        sampler = createAnimationPoseSampler();
      expected.push(...sampler.sample(project, clip, 'bone', frame).position);
      cases.push(
        `TestAnimations.apply(${JSON.stringify(clip.name)}, ${seconds}, c, (uid,name,p,r,s)->{for(double v:p)System.out.println(v);});`
      );
    }
  writeFileSync(
    join(directory, 'Main.java'),
    `public class Main { public static void main(String[] args) {
    TestAnimations.Context c = new TestAnimations.Context(name -> 0);
    ${cases.join('\n')}
  } }`
  );
  const javaHome = process.env.JAVA_HOME;
  const javac = javaHome ? join(javaHome, 'bin', 'javac.exe') : 'javac';
  const java = javaHome ? join(javaHome, 'bin', 'java.exe') : 'java';
  assert.ok(!javaHome || existsSync(javac), 'JAVA_HOME must contain a JDK');
  const compiled = spawnSync(
    javac,
    ['-encoding', 'UTF-8', join(directory, 'TestAnimations.java'), join(directory, 'Main.java')],
    { encoding: 'utf8', windowsHide: true }
  );
  assert.equal(compiled.status, 0, compiled.stderr || String(compiled.error));
  const ran = spawnSync(java, ['-cp', directory, 'Main'], { encoding: 'utf8', windowsHide: true });
  assert.equal(ran.status, 0, ran.stderr || String(ran.error));
  const actual = ran.stdout.trim().split(/\s+/).map(Number);
  assert.equal(actual.length, expected.length);
  actual.forEach((value, i) =>
    assert.ok(
      Math.abs(value - expected[i]) < 1e-7,
      `${Math.floor(i / 3)} axis ${i % 3}: Java ${value}, editor ${expected[i]}`
    )
  );
  console.log(
    `Java source compiled and executed: ${actual.length} axis values match native drawing, sliced curves, all easings and Molang programs.`
  );
} finally {
  assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
  assert.ok(basename(directory).startsWith('cubebricks-java-export-'));
  rmSync(directory, { recursive: true, force: true });
}
