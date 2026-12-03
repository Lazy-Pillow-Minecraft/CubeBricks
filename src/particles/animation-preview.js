import { BedrockParticleSystem } from './system.js';
import { loadVanillaParticles, particleResources } from './resources.js';
import { particleAttachment, particleModelBounds } from './attachment.js';
import { createAnimationPoseSampler } from '../animation/preview/pose-sampler.js';
import { molangVariableEnvironment } from '../common/molang/variables.js';

const STEP = 1 / 60;

// The bridge owns all transient state. Animation JSON keeps its native events;
// neither scrubbing, camera redraws nor playback writes particles into history.
export class AnimationParticlePreview {
  constructor({ onReady = () => {}, report = () => {}, loadLibrary = loadVanillaParticles } = {}) {
    this.onReady = onReady;
    this.report = report;
    this.vanilla = {};
    this.sampler = createAnimationPoseSampler();
    this.pending = false;
    this.ready = loadLibrary()
      .then((data) => {
        this.vanilla = data;
        this.signature = null;
        onReady();
      })
      .catch((error) => {
        this.libraryError = 'Could not load bundled Bedrock particles';
        report(error.message);
        onReady();
      });
  }
  update({ project, clip, frame, revision = 0, playing = false, delta = 0, budget = 7 }) {
    if (!clip || !Object.keys(clip.native?.animation?.particle_effects || {}).length) {
      this.system = null;
      this.clip = null;
      this.pending = false;
      return;
    }
    const seconds = Math.max(0, frame / clip.fps),
      duration = Math.max(STEP, clip.length / clip.fps);
    const changed =
      this.project !== project || this.clip !== clip || this.revision !== revision || this.signature !== this.vanilla;
    const seek = changed || (seconds !== this.lastFrame && !playing);
    if (changed || seek || (playing && !this.wasPlaying && seconds < (this.lastFrame || 0))) {
      this.project = project;
      this.clip = clip;
      this.revision = revision;
      this.signature = this.vanilla;
      this.resources = particleResources(project, this.vanilla);
      this.external = molangVariableEnvironment(project.molangVariables);
      this.system = new BedrockParticleSystem({
        resolve: this.resources.resolve,
        report: this.report,
        seed: clip.uid,
        queriesAt: (time) => ({
          ...this.external.queries,
          anim_time: clip.loop === 'loop' ? time % duration : Math.min(time, duration)
        })
      });
      this.events = Object.entries(clip.native.animation.particle_effects)
        .flatMap(([stamp, entries]) =>
          (Array.isArray(entries) ? entries : [entries]).map((event) => ({ time: Number(stamp), event }))
        )
        .filter((entry) => Number.isFinite(entry.time) && entry.time >= 0 && entry.time <= duration)
        .sort((a, b) => a.time - b.time);
      this.nextEvent = 0;
      this.eventCycle = 0;
      this.target = seconds;
      this.sampler.reset();
      this.cachedPoseTime = null;
      this.bounds = particleModelBounds(project);
    } else if (playing) {
      let advance = seconds - (this.lastFrame ?? seconds);
      if (clip.loop === 'loop') {
        if (advance < 0) advance += duration;
        if (delta > duration) advance += Math.max(0, Math.round((delta - advance) / duration)) * duration;
      }
      this.target += Math.max(0, advance);
    }
    this.wasPlaying = playing;
    this.lastFrame = seconds;
    const deadline = performance.now() + budget;
    let iterations = 0;
    while (this.system.time <= this.target + 1e-9 && iterations++ < 600) {
      let next = this.events[this.nextEvent],
        eventTime = next ? this.eventCycle * duration + next.time : Infinity;
      if (eventTime <= this.system.time + 1e-9) {
        this.trigger(next.event, eventTime);
        this.nextEvent++;
        if (this.nextEvent === this.events.length && clip.loop === 'loop') {
          this.eventCycle++;
          this.nextEvent = 0;
        }
        if (performance.now() >= deadline) break;
        continue;
      }
      if (!this.system.emitters.length) {
        const jump = Math.min(eventTime, Math.floor((this.target + 1e-9) / STEP) * STEP);
        if (jump > this.system.time + 1e-9) {
          this.system.time = jump;
          continue;
        }
      }
      const tick = (Math.floor((this.system.time + 1e-8) / STEP) + 1) * STEP;
      const to = Math.min(tick, eventTime);
      if (to > this.target + 1e-9) break;
      this.system.step(to - this.system.time);
      if (performance.now() >= deadline) break;
    }
    const next = this.events[this.nextEvent];
    this.pending =
      this.system.time + STEP <= this.target + 1e-9 ||
      Boolean(
        next &&
          this.eventCycle * duration + next.time <= this.target &&
          this.eventCycle * duration + next.time <= this.system.time + 1e-9
      );
  }
  sampleAt(time) {
    if (this.cachedPoseTime === time) return this.cachedPoses;
    const clip = this.clip,
      duration = clip.length / clip.fps;
    const seconds = clip.loop === 'loop' && duration > 0 ? time % duration : Math.min(time, duration);
    if (this.cachedPoseTime !== null && time < this.cachedPoseTime) {
      // Velocity lookbacks must not rewind the forward sampler's mutable
      // animation variables. The derivative has an independent environment.
      this.derivativeSampler ||= createAnimationPoseSampler();
      return this.derivativeSampler.sampleAll(this.project, clip, seconds * clip.fps, this.revision, {
        deltaTime: STEP,
        lifeTime: time,
        playing: false
      });
    }
    this.cachedPoseTime = time;
    this.cachedPoses = this.sampler.sampleAll(this.project, clip, seconds * clip.fps, this.revision, {
      deltaTime: STEP,
      lifeTime: time,
      serial: Math.round(time / STEP) + 1,
      playing: true
    });
    return this.cachedPoses;
  }
  trigger(event, time) {
    if (!event || typeof event.effect !== 'string') return;
    const identifier = this.resources.identifier(event.effect);
    if (!identifier) {
      this.system.issue(`Missing particle alias or definition: ${event.effect}`);
      return;
    }
    const attachment = (t) => {
      const frame = particleAttachment(this.project, event.locator, event.locator ? this.sampleAt(t) : null);
      return frame && { ...frame, bounds: this.bounds };
    };
    const frame = attachment(time);
    if (!frame) {
      this.system.issue(`Missing particle locator: ${event.locator}`);
      return;
    }
    const external = this.external;
    this.sampleAt(time);
    const values = Object.fromEntries(
      Object.entries(this.sampler.runtime?.environment || {}).filter(
        ([key, value]) => key.startsWith('variable.') && typeof value === 'number'
      )
    );
    this.system.spawn(identifier, {
      frame,
      attachment: event.bind_to_actor === false ? null : attachment,
      script: event.pre_effect_script,
      variables: { entity_scale: 1, ...external.variables, ...values },
      queries: { anim_time: time, ...external.queries },
      context: external.context,
      // Manual effects (e.g. basic_flame_particle) need a single explicit emit.
      manual: Boolean(
        this.resources.resolve(identifier)?.particle_effect?.components?.['minecraft:emitter_rate_manual']
      )
    });
    if (
      this.resources
        .resolve(identifier)
        ?.particle_effect?.description?.basic_render_parameters?.texture?.startsWith('atlas.')
    )
      this.system.issue('Dynamic Minecraft item/block atlas uses a neutral texture in editor preview');
  }
  particles() {
    return this.system ? this.system.visibleParticles() : [];
  }
  forgetProject(projectUuid) {
    if (this.project?.projectUuid !== projectUuid) return;
    // The attachment closures and both samplers retain the complete model.
    // Resetting particle counts alone does not release a closed project.
    this.project = this.clip = this.resources = this.external = this.system = null;
    this.events = this.cachedPoses = this.bounds = this.lastIssues = this.issueObjects = null;
    this.pending = false;
    this.cachedPoseTime = null;
    this.sampler = createAnimationPoseSampler();
    this.derivativeSampler = null;
  }
  texture(path) {
    return this.resources?.texture(path);
  }
  diagnostics() {
    const issues = this.system?.issues;
    if (
      this.lastIssues !== issues ||
      this.lastIssueCount !== issues?.size ||
      this.lastLibraryError !== this.libraryError
    ) {
      this.lastIssues = issues;
      this.lastIssueCount = issues?.size;
      this.lastLibraryError = this.libraryError;
      this.issueObjects = [...(issues || []), ...(this.libraryError ? [this.libraryError] : [])].map((detail) => ({
        code: 'particle',
        detail,
        source: ''
      }));
    }
    return this.issueObjects;
  }
}
