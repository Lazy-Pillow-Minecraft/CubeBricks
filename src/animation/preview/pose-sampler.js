import { MolangRuntime } from '../../common/molang/runtime.js';
import { ANIMATION_CHANNELS, restChannel, sampleGroup } from '../model.js';
import { advanceAnimation } from './playback.js';
import { createSamplingPlan, samePose } from './sampling-plan.js';
import { sampleChannel } from '../keys/keyframes.js';
import { molangVariableEnvironment } from '../../common/molang/variables.js';
import { createMolangBindingPlan, evaluateMolangBindings } from '../../common/molang/binding-plan.js';
import { animationUsesMolang } from '../../common/core/animation-format.js';

const EMPTY_DIAGNOSTICS = Object.freeze([]);

function frameRandom(clip, frame) {
  let seed = 2166136261;
  for (const char of `${clip.uid}:${Number((frame / clip.fps).toPrecision(12))}`)
    seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  return () => {
    seed += 0x6d2b79f5;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

// A preview owns one environment. All groups share it for a frame, and repeated
// redraws/handle reads reuse poses rather than rerunning variable assignments.
export function createAnimationPoseSampler({ queries = {}, variables = {}, onDiagnostic = null } = {}) {
  let runtime = null,
    random = Math.random,
    current = null,
    baseline = null,
    plan = null;
  let environmentProject = null,
    environmentRows = null,
    environmentMolang = null;
  let external = molangVariableEnvironment(),
    initialVariables = variables;
  let variablePlan = null;
  const diagnostics = () => runtime?.diagnostics || EMPTY_DIAGNOSTICS;
  const ensureRuntime = () =>
    (runtime ||= new MolangRuntime({
      queries: { ...queries, ...external.queries },
      variables: initialVariables,
      context: external.context,
      onDiagnostic,
      random: () => random()
    }).setTemporaryBindings(external.temporaries));
  const evaluateVariables = (clip) => {
    if (external.expressions.length)
      evaluateMolangBindings(
        (variablePlan ||= createMolangBindingPlan(external.expressions, ensureRuntime())),
        runtime,
        clip.uid
      );
  };
  function reset() {
    current = null;
    baseline = null;
    runtime?.restoreVariables(initialVariables);
    runtime?.clearDiagnostics();
  }
  // Rewinding retains the active plan; closing its project must release it.
  function release() {
    runtime = current = baseline = plan = variablePlan = null;
    environmentProject = environmentRows = environmentMolang = null;
    external = molangVariableEnvironment();
    initialVariables = variables;
  }
  function setProjectEnvironment(project) {
    const molang = animationUsesMolang(project),
      rows = molang ? project.molangVariables : undefined;
    if (environmentProject === project && environmentRows === rows && environmentMolang === molang) return;
    const sameProject = environmentProject === project,
      samePolicy = environmentMolang === molang;
    environmentProject = project;
    environmentRows = rows;
    environmentMolang = molang;
    if (!molang) {
      runtime = null;
      variablePlan = null;
    }
    const previous = external;
    external = molangVariableEnvironment(environmentRows);
    if (sameProject && samePolicy && external.signature === previous.signature) return;
    plan = null;
    initialVariables = { ...variables, ...external.variables };
    variablePlan = null;
    if (runtime) {
      for (const name of Object.keys(previous.queries)) delete runtime.environment[`query.${name}`];
      for (const name of Object.keys(previous.context)) delete runtime.environment[`context.${name}`];
      runtime.setQueries(queries).setQueries(external.queries).setContext(external.context);
      runtime.setTemporaryBindings(external.temporaries);
    }
    reset();
  }
  function advance(clip, frame, deltaTime, lifeTime) {
    if (!animationUsesMolang(environmentProject)) return advanceAnimation(clip, frame, deltaTime);
    const clock = clip.native?.animation?.anim_time_update;
    if (clock === undefined) return advanceAnimation(clip, frame, deltaTime);
    ensureRuntime().setQueries({
      anim_time: frame / clip.fps,
      delta_time: deltaTime,
      life_time: lifeTime,
      key_frame_lerp_time: 0
    });
    if (!current) evaluateVariables(clip);
    const seconds = runtime.evaluate(clock, {
      fallback: frame / clip.fps + deltaTime,
      program: plan?.clip === clip ? plan.programs.get(clock) : null,
      location: { clip: clip.uid, field: 'anim_time_update' }
    });
    return advanceAnimation(clip, 0, Math.max(0, seconds));
  }
  function sample(project, clip, uid, frame, revision = 0, options = {}) {
    setProjectEnvironment(project);
    if (!clip) return sampleGroup(null, uid, frame);
    const serial = options.serial || 0;
    if (
      current?.project === project &&
      current.clip === clip &&
      current.frame === frame &&
      current.revision === revision &&
      current.serial === serial &&
      current.keySides === options.keySides
    )
      return current.poses.get(uid) || sampleGroup(null, uid, frame);
    if (!plan || plan.project !== project || plan.clip !== clip || plan.revision !== revision) {
      runtime?.clearDiagnostics();
      plan = createSamplingPlan(project, clip, revision, ensureRuntime, plan);
    }
    if (current?.project !== project || current.clip !== clip || (!options.playing && current.frame !== frame)) reset();
    if (external.expressions.length || external.temporaries.length) ensureRuntime();
    const evaluationsBefore = runtime?.stats.evaluations;
    if (runtime) {
      if (current?.frame === frame && current.serial === serial) runtime.rewindFrame(baseline);
      else baseline = runtime.beginFrame();
      random = frameRandom(clip, frame);
      runtime.setQueries({
        anim_time: frame / clip.fps,
        life_time: options.lifeTime ?? frame / clip.fps,
        delta_time: options.deltaTime || 0,
        key_frame_lerp_time: 0
      });
      evaluateVariables(clip);
    }
    const weight = clip.native?.animation?.blend_weight ?? 1;
    const blend =
      typeof weight === 'number'
        ? Number.isFinite(weight)
          ? weight
          : 1
        : (runtime?.evaluate(weight, {
            fallback: 1,
            program: plan.programs.get(weight),
            location: { clip: clip.uid, field: 'blend_weight' }
          }) ?? 1);
    const { poses, rawPoses } = plan;
    for (const entry of plan.entries) {
      const raw = entry.constant
        ? entry.constantPose
        : Object.fromEntries(
            entry.channels.map((item) => {
              const side = options.keySides?.get(entry.uid)?.[item.channel];
              const curveOptions =
                side && (side.frame === frame || side.frames?.has(frame))
                  ? { ...plan.curveOptions, keySide: side.side }
                  : plan.curveOptions;
              return [
                item.channel,
                item.constant
                  ? item.value
                  : sampleChannel(
                      item.keys,
                      frame,
                      item.channel,
                      entry.evaluate,
                      item.cursor,
                      item.transitions,
                      curveOptions
                    )
              ];
            })
          );
      if (!samePose(rawPoses.get(entry.uid), raw)) rawPoses.set(entry.uid, raw);
      const pose =
        blend === 1
          ? raw
          : Object.fromEntries(
              ANIMATION_CHANNELS.map((channel) => {
                const rest = restChannel(channel);
                return [channel, raw[channel].map((value, axis) => rest[axis] + (value - rest[axis]) * blend)];
              })
            );
      if (!samePose(poses.get(entry.uid), pose)) poses.set(entry.uid, pose);
    }
    if (external.temporaries.length && runtime.stats.evaluations === evaluationsBefore)
      runtime.prepareTemporaries({ clip: clip.uid });
    current = { project, clip, frame, revision, serial, poses, rawPoses, blend, keySides: options.keySides };
    return poses.get(uid) || sampleGroup(null, uid, frame);
  }
  function keyValue(uid, channel, displayed) {
    if (!current || current.blend === 1) return [...displayed];
    const rest = restChannel(channel),
      raw = current.rawPoses.get(uid)?.[channel] || rest;
    const visible = current.poses.get(uid)?.[channel] || rest;
    return displayed.map((value, axis) =>
      Math.abs(current.blend) > 1e-9
        ? rest[axis] + (value - rest[axis]) / current.blend
        : raw[axis] + value - visible[axis]
    );
  }
  function sampleAll(project, clip, frame, revision, options) {
    sample(project, clip, null, frame, revision, options);
    return current?.poses;
  }
  return {
    sample,
    sampleAll,
    keyValue,
    reset,
    release,
    setProjectEnvironment,
    advance,
    diagnostics,
    get runtime() {
      return runtime;
    }
  };
}
