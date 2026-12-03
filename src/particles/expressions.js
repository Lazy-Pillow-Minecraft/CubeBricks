import { MolangRuntime } from '../common/molang/runtime.js';
import { particleCurve } from './curves.js';

// One compiled-program cache per emitter, separate variable scopes per particle.
// Switching scopes cannot leak a previous particle's user variables or randoms.
export class ParticleExpressions {
  constructor(random, report) {
    this.runtime = new MolangRuntime({ random, onDiagnostic: report, maxOperations: 4096 });
    this.keys = new Set();
    this.scopes = new WeakMap();
    this.programs = new Map();
    this.results = new Map();
  }
  use(values, queries = {}) {
    const env = this.runtime.environment;
    let scope = this.scopes.get(values);
    if (!scope) {
      // Validate/canonicalize host fields once on creation. Simulation updates
      // reuse the same scope instead of revalidating every field every frame.
      this.runtime.variableNames = new Set();
      this.runtime.setVariables(values);
      const keys = this.runtime.variableNames;
      const canonical = Object.fromEntries([...keys].map((key) => [key, env[key]]));
      scope = { keys, values: canonical };
      this.scopes.set(values, scope);
      this.scopes.set(canonical, scope);
    }
    for (const key of this.keys) if (!scope.keys.has(key)) delete env[key];
    Object.assign(env, scope.values);
    this.runtime.variableNames = scope.keys;
    this.keys = scope.keys;
    this.scope = scope;
    this.runtime.clearTemporaries();
    if (
      this.queries !== queries ||
      this.queryTime !== queries.life_time ||
      this.queryDelta !== queries.delta_time ||
      this.animTime !== queries.anim_time
    ) {
      this.runtime.setQueries(queries);
      this.queries = queries;
      this.queryTime = queries.life_time;
      this.queryDelta = queries.delta_time;
      this.animTime = queries.anim_time;
    }
    this.results.clear();
    return this;
  }
  number = (value, fallback = 0) => {
    if (typeof value === 'boolean') return Number(value);
    if (typeof value !== 'string') return this.runtime.evaluate(value ?? fallback, { fallback });
    let compiled = this.programs.get(value);
    if (!compiled) {
      const program = this.runtime.compile(value);
      compiled = {
        program,
        pure: !program.error && !program.ast.molangWrites && !/math\.(random|die_roll)/i.test(value)
      };
      this.programs.set(value, compiled);
    }
    const cached = this.results.get(value);
    if (compiled.pure && cached?.fallback === fallback) return cached.result;
    const result = this.runtime.evaluate(value, { fallback, program: compiled.program });
    if (compiled.pure) this.results.set(value, { fallback, result });
    else this.results.clear();
    return result;
  };
  vector(value, fallback = [0, 0, 0]) {
    return fallback.map((v, i) => this.number(Array.isArray(value) ? value[i] : value, v));
  }
  curves(curves = {}) {
    for (const [name, curve] of Object.entries(curves)) {
      if (!/^(variable|v)\.[a-z_][a-z0-9_]*$/i.test(name)) continue;
      this.runtime.setVariables({ [name]: particleCurve(curve, this.number) });
      this.results.clear();
    }
  }
  save() {
    for (const key of this.runtime.variableNames) this.scope.values[key] = this.runtime.environment[key];
    return this.scope.values;
  }
}
