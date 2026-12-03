import {
  defaultMolangVariableName,
  molangVariableEnvironment,
  molangVariableField,
  molangVariableType,
  molangVariableValue
} from '../../common/molang/variables.js';
import { translateUiKey as t } from '../../common/config/app-config.js';
import { createMolangEditor } from '../../screen/molang-editor/controller.js';
import { extractAnimationConstants } from '../molang/numeric-constants.js';

const fieldMember = (field) => field.replace(/^(query|variable|context|temp|q|v|c|t)\./i, '');
const displayNumber = (value) => (Number.isFinite(value) ? String(Number(value.toPrecision(10))) : '-');
const DISCLOSURE_KEY = 'cubebricks.variable-disclosures.v1.';

export function createMolangVariablesPanel({
  state,
  $,
  escapeHtml,
  snapshot,
  onChanged,
  toast = () => {},
  currentValue = () => undefined
}) {
  const root = $('#molangVariablesPanel'),
    list = $('#molangVariablesList'),
    add = $('#molangVariableAdd');
  const extract = $('#molangConstantExtract'),
    digits = $('#molangConstantDigits');
  const digitPreference = 'cubebricks.molang-constant-digits.v1';
  try {
    const saved = window.localStorage.getItem(digitPreference);
    if (saved !== null && Number.isInteger(Number(saved)) && Number(saved) >= 0 && Number(saved) <= 1000)
      digits.value = saved;
  } catch {
    /* Keep the default threshold when preferences are unavailable. */
  }
  digits.addEventListener('change', () => {
    digits.value = String(Math.max(0, Math.min(1000, Math.trunc(Number(digits.value) || 0))));
    try {
      window.localStorage.setItem(digitPreference, digits.value);
    } catch {
      /* Session-only preference. */
    }
  });
  extract.addEventListener('click', () => {
    const result = extractAnimationConstants(state.project.animations, rows(), Number(digits.value));
    if (!result) {
      toast('ui.molang-constants-none');
      return;
    }
    snapshot('core.animation.variables');
    const existingUids = new Set(rows().map((row) => row.uid));
    state.project.animations = result.animations;
    state.project.molangVariables = result.variables;
    const folded = disclosureSet();
    for (const row of result.variables) if (!existingUids.has(row.uid)) folded.add(row.uid);
    persistDisclosures();
    edit = null;
    onChanged();
    refresh();
    toast('ui.molang-constants-extracted');
  });
  // Disclosure is saved per project as view state, outside model history and
  // the animation environment. Retain removed UIDs so undo restores the view.
  const disclosures = new Map();
  let lastProject = null,
    lastRows = null,
    lastStructure = null,
    edit = null,
    summaries = [];
  const rows = () => state.project.molangVariables;
  const editor = createMolangEditor({
    root,
    escapeHtml,
    names: () => molangVariableEnvironment(rows()).names,
    popupId: 'molang-variable-completions'
  });
  function disclosureSet() {
    const projectUuid = state.project.projectUuid;
    if (!disclosures.has(projectUuid)) {
      let saved = [];
      try {
        const value = JSON.parse(window.localStorage.getItem(DISCLOSURE_KEY + projectUuid) || '[]');
        if (Array.isArray(value)) saved = value.filter((uid) => typeof uid === 'string' && uid);
      } catch {
        /* Unavailable or damaged preferences start expanded. */
      }
      disclosures.set(projectUuid, new Set(saved));
    }
    return disclosures.get(projectUuid);
  }
  const collapsed = (uid) => disclosureSet().has(uid);
  function persistDisclosures() {
    const folded = disclosureSet();
    try {
      const key = DISCLOSURE_KEY + state.project.projectUuid;
      if (folded.size) window.localStorage.setItem(key, JSON.stringify([...folded]));
      else window.localStorage.removeItem(key);
    } catch {
      /* Keep the disclosure state for this session. */
    }
  }

  function refreshValues() {
    for (const item of summaries) {
      if (!collapsed(item.row.uid)) continue;
      const value = item.field ? (currentValue(item.field) ?? item.row.value) : undefined;
      const text = displayNumber(value);
      if (item.output.textContent !== text) item.output.textContent = text;
    }
  }
  function refresh() {
    if (lastProject === state.project && lastRows === rows()) {
      refreshValues();
      return;
    }
    if (lastProject !== state.project) {
      lastProject = state.project;
      lastStructure = null;
      edit = null;
    }
    lastRows = rows();
    const structure = rows()
      .map((row) => row.uid)
      .join(',');
    if (structure !== lastStructure) {
      lastStructure = structure;
      list.innerHTML = rows()
        .map(
          (row) => `<article class="molang-variable-row" data-variable-row="${escapeHtml(row.uid)}">
        <div class="molang-variable-heading">
          <button type="button" class="molang-variable-toggle" data-variable-toggle="${escapeHtml(row.uid)}" aria-label="ui.molang-variable-disclosure" aria-expanded="true"><span></span></button>
          <input data-variable-prop="name" data-variable-uid="${escapeHtml(row.uid)}" maxlength="256" aria-label="ui.molang-variable-name" />
          <span class="molang-variable-name" translate="no" hidden></span>
          <button type="button" data-variable-remove="${escapeHtml(row.uid)}" title="ui.molang-variable-remove">×</button>
        </div>
        <div class="molang-variable-summary" hidden><code translate="no"></code><output translate="no" aria-label="ui.animation-evaluated-value"></output></div>
        <div class="molang-variable-body">
          <label><span>ui.type</span><select data-variable-type="${escapeHtml(row.uid)}" aria-label="ui.type">
            <option value="variable">ui.molang-variable-type-variable</option><option value="temp">ui.molang-variable-type-temp</option><option value="query">ui.molang-variable-type-query</option><option value="context">ui.molang-variable-type-context</option>
          </select></label>
          <label><span>ui.molang-variable-field</span><input data-variable-prop="field" data-variable-uid="${escapeHtml(row.uid)}" maxlength="256" spellcheck="false" /></label>
          <label class="molang-variable-value-row"><span data-variable-value-label>ui.molang-variable-value</span><div class="molang-variable-value-control"></div></label>
          <p class="molang-variable-preview-note" hidden>ui.molang-variable-test-note</p>
          <label class="molang-variable-description"><span>ui.molang-variable-description</span><textarea rows="2" data-variable-prop="description" data-variable-uid="${escapeHtml(row.uid)}" maxlength="4096"></textarea></label>
        </div></article>`
        )
        .join('');
    }
    const errors = molangVariableEnvironment(rows()).errors;
    const byUid = new Map(rows().map((row) => [row.uid, row]));
    summaries = [];
    for (const node of list.querySelectorAll('[data-variable-row]')) {
      const row = byUid.get(node.dataset.variableRow),
        type = molangVariableType(row.field),
        folded = collapsed(row.uid);
      const writable = (type === 'variable' || type === 'temp') && !row.exportConstant;
      const valueControl = node.querySelector('.molang-variable-value-control');
      if (!valueControl.firstElementChild || Boolean(valueControl.querySelector('textarea')) !== writable) {
        const data = `data-variable-prop="value" data-variable-uid="${escapeHtml(row.uid)}"`;
        valueControl.innerHTML = writable
          ? `<div class="molang-editor"><pre data-molang-mirror aria-hidden="true" translate="no"></pre><textarea rows="4" wrap="soft" maxlength="16384" data-molang-field data-molang-multiline spellcheck="false" ${data}></textarea></div>`
          : `<input type="number" step=".1" ${data} />`;
      }
      const message = row.field.trim() ? errors.get(row.uid) : null;
      const field = node.querySelector('[data-variable-prop="field"]');
      field.setAttribute('aria-invalid', String(Boolean(message)));
      field.title = message ? t(message) : '';
      field.placeholder = type === 'variable' ? 'move_turn' : 'custom_value';
      node.querySelector('[data-variable-type]').value = type;
      const valueLabel = node.querySelector('[data-variable-value-label]');
      const label = t(writable || row.exportConstant ? 'ui.molang-variable-value' : 'ui.molang-variable-test-value');
      if (valueLabel.textContent !== label) valueLabel.textContent = label;
      node.querySelector('.molang-variable-preview-note').hidden = writable || Boolean(row.exportConstant);
      node.classList.toggle('is-collapsed', folded);
      if (folded && row.description) node.title = row.description;
      else node.removeAttribute('title');
      node.querySelector('[data-variable-toggle]').setAttribute('aria-expanded', String(!folded));
      node.querySelector('[data-variable-prop="name"]').hidden = folded;
      const name = node.querySelector('.molang-variable-name');
      name.hidden = !folded;
      if (name.textContent !== row.name) name.textContent = row.name;
      node.querySelector('[data-variable-remove]').hidden = folded;
      node.querySelector('.molang-variable-body').hidden = folded;
      node.querySelector('.molang-variable-summary').hidden = !folded;
      const code = node.querySelector('code');
      code.textContent = row.field || '-';
      summaries.push({ row, field: molangVariableField(row.field).name, output: node.querySelector('output') });
    }
    for (const input of list.querySelectorAll('[data-variable-prop]')) {
      const row = byUid.get(input.dataset.variableUid),
        prop = input.dataset.variableProp;
      if (input !== document.activeElement) input.value = String(prop === 'field' ? fieldMember(row.field) : row[prop]);
      if (input.matches('[data-molang-field]')) editor.refresh(input);
    }
    add.disabled = rows().length >= 256;
    extract.disabled = !state.project.animations.length;
    refreshValues();
  }
  function update(uid, prop, value, input) {
    const row = rows().find((row) => row.uid === uid);
    if (!row || (prop === 'value' && typeof value !== 'string' && !Number.isFinite(value)) || row[prop] === value)
      return;
    const focusedText = (prop !== 'value' || input.tagName === 'TEXTAREA') && input === document.activeElement;
    if (!focusedText || !edit || edit.input !== input || edit.project !== state.project) {
      snapshot('core.animation.variables');
      edit = { input, project: state.project };
    }
    state.project.molangVariables = rows().map((row) =>
      row.uid === uid
        ? { ...row, [prop]: value, ...(prop === 'field' ? { value: molangVariableValue(value, row.value) } : {}) }
        : row
    );
    onChanged();
    refresh();
  }
  add.addEventListener('click', () => {
    if (rows().length >= 256) return;
    snapshot('core.animation.variables');
    const row = {
      uid: crypto.randomUUID(),
      field: '',
      name: defaultMolangVariableName(rows()),
      description: '',
      value: 0
    };
    state.project.molangVariables = [...rows(), row];
    onChanged();
    refresh();
    list.querySelector('[data-variable-row]:last-child [data-variable-prop="field"]').focus();
  });
  root.addEventListener('click', (event) => {
    const toggle = event.target.closest('[data-variable-toggle]');
    if (toggle) {
      const folded = disclosureSet();
      const uid = toggle.dataset.variableToggle;
      if (folded.has(uid)) folded.delete(uid);
      else folded.add(uid);
      persistDisclosures();
      lastRows = null;
      refresh();
      return;
    }
    const remove = event.target.closest('[data-variable-remove]');
    if (!remove) return;
    snapshot('core.animation.variables');
    state.project.molangVariables = rows().filter((row) => row.uid !== remove.dataset.variableRemove);
    edit = null;
    onChanged();
    refresh();
  });
  root.addEventListener('change', (event) => {
    const select = event.target.closest('[data-variable-type]');
    if (!select) return;
    const row = rows().find((row) => row.uid === select.dataset.variableType);
    if (row) update(row.uid, 'field', `${select.value}.${fieldMember(row.field)}`, select);
  });
  root.addEventListener('input', (event) => {
    const input = event.target,
      prop = input.dataset.variableProp,
      uid = input.dataset.variableUid;
    if (!prop || event.isComposing) return;
    const row = rows().find((row) => row.uid === uid);
    if (!row) return;
    let value =
      prop === 'value'
        ? input.type === 'number'
          ? input.valueAsNumber
          : molangVariableValue(row.field, input.value)
        : input.value;
    if (prop === 'field' && !/^(query|variable|context|temp|q|v|c|t)\./i.test(value.trim()))
      value = `${molangVariableType(row.field)}.${value}`;
    update(uid, prop, value, input);
  });
  root.addEventListener('compositionend', (event) => {
    event.target.dispatchEvent(new Event('input', { bubbles: true }));
  });
  root.addEventListener('focusout', (event) => {
    const input = event.target;
    if (input.dataset.variableProp === 'name' && !input.value.trim())
      update(input.dataset.variableUid, 'name', defaultMolangVariableName(rows()), input);
    edit = null;
  });
  function forgetProject(projectUuid) {
    disclosures.delete(projectUuid);
    if (lastProject?.projectUuid !== projectUuid) return;
    lastProject = lastRows = lastStructure = edit = null;
    summaries = [];
    editor.hide();
    list.replaceChildren();
  }
  return { refresh, forgetProject };
}
