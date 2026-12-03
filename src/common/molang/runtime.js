import { Molang } from '../../vendor/molang/molang.js';
import { guardMolangAst, molangName } from './ast.js';
import { installMolangBuiltins } from './builtins.js';
import { createMolangBindingPlan, evaluateMolangBindings } from './binding-plan.js';

// Each consumer owns a runtime. No editor, animation, DOM or project dependency
// belongs here; callers provide only the queries and context they can resolve.
export class MolangRuntime {
  constructor({
    queries = {},
    variables = {},
    context = {},
    random = Math.random,
    onDiagnostic = null,
    cacheSize = 256,
    maxOperations = 32768
  } = {}) {
    this.cacheSize = Math.max(1, cacheSize);
    this.maxOperations = maxOperations;
    this.onDiagnostic = onDiagnostic;
    this.cache = new Map();
    this.issues = new Map();
    this.variableNames = new Set();
    this.temporaryNames = new Set();
    this.temporaryBindings = [];
    this.stats = { compilations: 0, evaluations: 0 };
    this.interpreter = new Molang(
      {},
      { useCache: false, useOptimizer: false, convertUndefined: false, assumeFlatEnvironment: true }
    );
    this.environment = this.interpreter.getParser().executionEnv.get();
    this.charge = (count) => {
      this.operations += count;
      if (this.operations > this.maxOperations) throw Error('Molang execution limit exceeded');
    };
    installMolangBuiltins(this.environment, random, this.charge);
    this.setQueries(queries);
    this.setContext(context);
    this.setVariables(variables);
  }

  setValues(namespace, values) {
    const visit = (entries, prefix) => {
      for (const [key, value] of Object.entries(entries)) {
        const name = molangName(key.startsWith(`${namespace}.`) || /^[qvtc]\./i.test(key) ? key : `${prefix}${key}`);
        if (
          !name.startsWith(`${namespace}.`) ||
          !/^[a-z_][a-z0-9_.]*$/.test(name) ||
          name.split('.').some((part) => ['__proto__', 'prototype', 'constructor'].includes(part))
        )
          throw Error('Invalid Molang environment name');
        if (value && Object.getPrototypeOf(value) === Object.prototype) visit(value, `${name}.`);
        else {
          if (typeof value === 'function' && namespace !== 'query')
            throw Error('Register host functions as Molang queries');
          this.environment[name] = Array.isArray(value) ? structuredClone(value) : value;
          if (name.startsWith('variable.')) this.variableNames.add(name);
          if (name.startsWith('temp.')) this.temporaryNames.add(name);
        }
      }
    };
    visit(values, `${namespace}.`);
    return this;
  }
  setQueries(values) {
    return this.setValues('query', values);
  }
  registerQuery(name, value) {
    return this.setQueries({ [name]: value });
  }
  setContext(values) {
    return this.setValues('context', values);
  }
  setVariables(values) {
    return this.setValues('variable', values);
  }
  setArrays(values) {
    return this.setValues('array', values);
  }
  setTemporaryBindings(bindings) {
    this.temporaryBindings = createMolangBindingPlan(bindings, this);
    return this;
  }
  prepareTemporaries(location = null) {
    this.clearTemporaries();
    this.preparingTemporaries = true;
    try {
      evaluateMolangBindings(this.temporaryBindings, this, location?.clip);
    } finally {
      this.preparingTemporaries = false;
    }
  }
  getVariable(name) {
    return this.environment[molangName(/^v(?:ariable)?\./i.test(name) ? name : `variable.${name}`)] ?? 0;
  }

  captureVariables() {
    return structuredClone(Object.fromEntries([...this.variableNames].map((name) => [name, this.environment[name]])));
  }
  restoreVariables(values = {}) {
    this.frameTransaction = null;
    for (const name of this.variableNames) delete this.environment[name];
    this.variableNames.clear();
    this.clearTemporaries();
    this.setVariables(values);
  }
  clearTemporaries() {
    for (const name of this.temporaryNames) delete this.environment[name];
    this.temporaryNames.clear();
  }
  // Record only writes, including individual array cells. Restoring cells in
  // place also preserves aliases between variables when an expression fails.
  beforeWrite(name) {
    if (name.startsWith('temp.')) {
      this.temporaryNames.add(name);
      return;
    }
    if (!name.startsWith('variable.')) return;
    const previous = {
      existed: this.variableNames.has(name),
      value: this.environment[name]
    };
    if (this.transaction && !this.transaction.has(name)) this.transaction.set(name, previous);
    if (this.frameTransaction && !this.frameTransaction.variables.has(name))
      this.frameTransaction.variables.set(name, previous);
    this.variableNames.add(name);
  }
  beforeArrayWrite(name, array, index) {
    this.beforeWrite(name);
    const record = (log) => {
      if (!log) return;
      let cells = log.get(array);
      if (!cells) log.set(array, (cells = new Map()));
      if (!cells.has(index)) cells.set(index, { existed: Object.hasOwn(array, index), value: array[index] });
    };
    record(this.arrayTransaction);
    record(this.frameTransaction?.arrays);
  }
  beginFrame() {
    return (this.frameTransaction = { variables: new Map(), arrays: new Map() });
  }
  rewindFrame(frame) {
    if (!frame) return;
    this.restoreWrites(frame.variables, frame.arrays);
    frame.variables.clear();
    frame.arrays.clear();
    this.clearTemporaries();
    this.frameTransaction = frame;
  }
  restoreWrites(variables, arrays) {
    if (arrays)
      for (const [array, cells] of arrays)
        for (const [index, previous] of cells) {
          if (previous.existed) array[index] = previous.value;
          else delete array[index];
        }
    if (variables)
      for (const [name, previous] of variables) {
        if (previous.existed) this.environment[name] = previous.value;
        else {
          delete this.environment[name];
          this.variableNames.delete(name);
        }
      }
  }
  queryWriter(name) {
    this.setQueries({ [name]: 0 });
    const key = molangName(/^q(?:uery)?\./i.test(name) ? name : `query.${name}`);
    return (value) => {
      this.environment[key] = value;
    };
  }
  get diagnostics() {
    return (this.issueList ||= Object.freeze([...this.issues.values()]));
  }
  clearDiagnostics() {
    if (this.issues.size) {
      this.issues.clear();
      this.issueList = null;
    }
  }
  clearCache() {
    this.cache.clear();
  }
  report(code, detail) {
    const key = `${code}:${this.source}:${detail}`;
    if (this.issues.has(key)) return;
    if (this.issues.size >= 32) this.issues.delete(this.issues.keys().next().value);
    const issue = { code, detail, source: this.source || '', location: this.location };
    this.issues.set(key, issue);
    this.onDiagnostic?.(issue);
    this.issueList = null;
  }

  compile(source) {
    if (this.cache.has(source)) {
      const compiled = this.cache.get(source);
      this.cache.delete(source);
      this.cache.set(source, compiled);
      return compiled;
    }
    let compiled;
    try {
      if (source.length > 16384) throw Error('Molang source length limit exceeded');
      const ast = this.interpreter.parse(source);
      if (!this.interpreter.getParser().match('EOF', false)) throw Error('Unexpected trailing Molang input');
      compiled = {
        ast: guardMolangAst(
          ast,
          this.charge,
          (name) => {
            if (!/^(variable|temp)\./.test(name)) this.report('unavailable', name);
          },
          (name) => this.beforeWrite(name),
          (name, array, index) => this.beforeArrayWrite(name, array, index)
        )
      };
    } catch (error) {
      compiled = { error: error.message };
    }
    this.stats.compilations++;
    if (this.cache.size >= this.cacheSize) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(source, compiled);
    return compiled;
  }

  evaluate(value, { fallback = 0, thisValue = fallback, location = null, program = null } = {}) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
    if (typeof value !== 'string' || !value.trim()) return fallback;
    if (Number.isFinite(Number(value))) return Number(value);
    if (this.evaluating) throw Error('Reentrant Molang evaluation is not supported');
    if (!this.preparingTemporaries) this.prepareTemporaries(location);
    this.source = value;
    this.location = location;
    this.operations = 0;
    const compiled = program || this.compile(value);
    if (compiled.error) {
      this.report('syntax', compiled.error);
      return fallback;
    }
    this.environment.this = thisValue;
    const transaction = (this.transaction = compiled.ast.molangWrites ? new Map() : null);
    const arrays = (this.arrayTransaction = transaction ? new Map() : null);
    this.evaluating = true;
    this.stats.evaluations++;
    try {
      const result = compiled.ast.eval();
      if ((typeof result === 'number' || typeof result === 'boolean') && Number.isFinite(Number(result)))
        return Number(result);
      this.report('result', 'Non-finite or non-numeric result');
    } catch (error) {
      this.report('evaluation', error.message);
    } finally {
      this.evaluating = false;
      this.transaction = this.arrayTransaction = null;
    }
    this.restoreWrites(transaction, arrays);
    if (!this.preparingTemporaries) this.clearTemporaries();
    return fallback;
  }
}
