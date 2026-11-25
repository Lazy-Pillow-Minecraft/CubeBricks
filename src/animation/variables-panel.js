import { molangVariableEnvironment } from '../common/molang/variables.js';
import { translateUiKey as t } from '../common/config/app-config.js';

export function createMolangVariablesPanel({ state, $, escapeHtml, snapshot, onChanged }) {
  const root = $('#molangVariablesPanel'), list = $('#molangVariablesList'), add = $('#molangVariableAdd');
  let lastProject = null, lastRows = null, lastStructure = null, edit = null;
  const rows = () => state.project.molangVariables;
  function refresh() {
    if (lastProject === state.project && lastRows === rows()) return;
    if (lastProject !== state.project) { lastProject = state.project; lastStructure = null; edit = null; }
    lastRows = rows();
    const structure = rows().map(row => row.uid).join(',');
    if (structure !== lastStructure) {
      lastStructure = structure;
      list.innerHTML = rows().map(row => `<article class="molang-variable-row" data-variable-row="${escapeHtml(row.uid)}">
        <div class="molang-variable-heading"><input data-variable-prop="name" data-variable-uid="${escapeHtml(row.uid)}" maxlength="256" placeholder="ui.molang-variable-name" aria-label="ui.molang-variable-name" />
        <button type="button" data-variable-remove="${escapeHtml(row.uid)}" title="ui.molang-variable-remove">×</button></div>
        <label><span>ui.molang-variable-field</span><input data-variable-prop="field" data-variable-uid="${escapeHtml(row.uid)}" maxlength="256" placeholder="query.is_on_ground" spellcheck="false" /></label>
        <label><span>ui.molang-variable-value</span><input type="number" step=".1" data-variable-prop="value" data-variable-uid="${escapeHtml(row.uid)}" /></label>
        <label class="molang-variable-description"><span>ui.molang-variable-description</span><textarea rows="2" data-variable-prop="description" data-variable-uid="${escapeHtml(row.uid)}" maxlength="4096"></textarea></label>
        <small class="molang-variable-error" role="status" hidden></small></article>`).join('');
    }
    const errors = molangVariableEnvironment(rows()).errors;
    const byUid = new Map(rows().map(row => [row.uid, row]));
    for (const input of list.querySelectorAll('[data-variable-prop]')) {
      const row = byUid.get(input.dataset.variableUid);
      if (input !== document.activeElement) input.value = String(row[input.dataset.variableProp]);
    }
    for (const node of list.querySelectorAll('[data-variable-row]')) {
      const row = byUid.get(node.dataset.variableRow), message = row.field.trim() ? errors.get(row.uid) : null;
      const note = node.querySelector('.molang-variable-error');
      note.hidden = !message; note.textContent = message ? t(message) : '';
      node.querySelector('[data-variable-prop="field"]').setAttribute('aria-invalid', String(Boolean(message)));
    }
    add.disabled = rows().length >= 256;
  }
  add.addEventListener('click', () => {
    if (rows().length >= 256) return;
    snapshot('core.animation.variables');
    const row = { uid: crypto.randomUUID(), field: '', name: '', description: '', value: 0 };
    state.project.molangVariables = [...rows(), row];
    onChanged(); refresh();
    list.querySelector('[data-variable-row]:last-child [data-variable-prop="field"]').focus();
  });
  root.addEventListener('click', event => {
    const remove = event.target.closest('[data-variable-remove]');
    if (!remove) return;
    snapshot('core.animation.variables');
    state.project.molangVariables = rows().filter(row => row.uid !== remove.dataset.variableRemove);
    edit = null; onChanged(); refresh();
  });
  root.addEventListener('input', event => {
    const input = event.target, prop = input.dataset.variableProp, uid = input.dataset.variableUid;
    if (!prop || event.isComposing) return;
    const row = rows().find(row => row.uid === uid);
    if (!row) return;
    const value = prop === 'value' ? input.valueAsNumber : input.value;
    if (prop === 'value' && !Number.isFinite(value) || row[prop] === value) return;
    const focusedText = prop !== 'value' && input === document.activeElement;
    if (!focusedText || !edit || edit.input !== input || edit.project !== state.project) {
      snapshot('core.animation.variables'); edit = { input, project: state.project };
    }
    state.project.molangVariables = rows().map(row => row.uid === uid ? { ...row, [prop]: value } : row);
    onChanged(); refresh();
  });
  root.addEventListener('compositionend', event => {
    event.target.dispatchEvent(new Event('input', { bubbles: true }));
  });
  root.addEventListener('focusout', () => { edit = null; });
  return { refresh };
}
