import { BedrockParticleSystem } from './system.js';
import { ensureParticleEditorData } from './editor-data.js';
import { particleEditorDocument } from './editor-codec.js';

const STEP = 1 / 60;

// Playback is a transient session for each open particle project. Camera
// redraws, tab changes and pauses never modify the document or its journal.
export class ParticleEditorPreview {
  constructor({ onReady = () => {} } = {}) {
    this.onReady = onReady;
    this.sessions = new Map();
    this.active = null;
  }
  session(project) {
    const key = project.projectUuid;
    if (!this.sessions.has(key))
      this.sessions.set(key, { project, playing: false, revision: 0, lastNow: null, accumulator: 0 });
    return this.sessions.get(key);
  }
  invalidate(project) {
    this.session(project).revision++;
  }
  update(project, enabled, now = performance.now()) {
    if (!enabled) {
      if (this.active) this.active.lastNow = null;
      this.active = null;
      return;
    }
    const session = this.session(project),
      data = ensureParticleEditorData(project);
    if (this.active !== session) {
      if (this.active) this.active.lastNow = null;
      session.lastNow = null;
      this.active = session;
    }
    if (session.data !== data || session.builtRevision !== session.revision) {
      session.data = data;
      session.project = project;
      session.builtRevision = session.revision;
      session.document = particleEditorDocument(data);
      session.identifier = session.document.particle_effect.description.identifier;
      session.system = new BedrockParticleSystem({
        seed: 1,
        resolve: (identifier) =>
          identifier === session.identifier
            ? session.document
            : project.formatData?.particleResources?.effects?.[identifier]
      });
      session.system.spawn(session.identifier, {
        manual: Boolean(session.document.particle_effect.components['minecraft:emitter_rate_manual'])
      });
      session.accumulator = 0;
      session.lastNow = null;
    }
    const delta = session.lastNow === null ? 0 : Math.max(0, Math.min(0.2, (now - session.lastNow) / 1000));
    session.lastNow = now;
    if (!session.playing) return;
    session.accumulator = Math.min(0.2, session.accumulator + delta);
    while (session.accumulator + 1e-9 >= STEP) {
      session.system.step(STEP);
      session.accumulator -= STEP;
    }
    if (!session.system.emitters.length) session.playing = false;
  }
  toggle(project) {
    const session = this.session(project);
    if (!session.playing && session.system && !session.system.emitters.length) session.revision++;
    session.playing = !session.playing;
    session.lastNow = null;
    this.onReady();
  }
  playing(project) {
    return this.session(project).playing;
  }
  forget(projectUuid) {
    if (this.active?.project.projectUuid === projectUuid) this.active = null;
    this.sessions.delete(projectUuid);
  }
  get system() {
    return this.active?.system;
  }
  particles() {
    return this.system?.visibleParticles() || [];
  }
  texture(resource) {
    const session = this.active;
    if (!session) return null;
    if (resource === session.data.values.texturePath) return session.data.textureSource;
    return session.project.formatData?.particleResources?.textures?.[resource] || null;
  }
}
