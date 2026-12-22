import { ABILITY_TYPE, MODULE_ID } from './config.mjs';
import { poolChargeCost, poolChargeCostSync, prepareChargeSources } from './charges.mjs';
import { evaluateFormula } from './formula.mjs';
import { renderManaMetamagic } from './mana-metamagic.mjs';

const MAX_DROPDOWN_CHOICES = 100;

/** Explicit variable-cost notation leaves ordinary PF1 formulas unchanged. */
export function parsePowerCost(value) {
  const text = String(value ?? '0').trim();
  const bound = text.match(/^(\d+)\s*\(\s*([+-])\s*\)$/);
  if (bound) {
    const value = Number(bound[1]), sign = bound[2];
    const minimum = sign === '+' ? value : 0;
    const maximum = sign === '-' ? value : Number.MAX_SAFE_INTEGER;
    const error = !Number.isSafeInteger(value) || !Number.isSafeInteger(minimum) || maximum < minimum
      ? 'Power cost bounds must allow at least one whole, non-negative point amount.' : null;
    return { minimum, maximum, choices: null, bound: sign, error, label: error ? text : `${value}(${sign})` };
  }
  const range = text.match(/^(\d+)\s*to\s*(\d+)$/i);
  const parts = text.split(/\s+or\s+/i);
  if (!range && parts.length < 2) return null;
  const values = range ? range.slice(1).map(Number) : [...new Set(parts.map(part => /^\d+$/.test(part.trim()) ? Number(part) : NaN))].sort((a, b) => a - b);
  const minimum = values[0], maximum = values.at(-1);
  const error = values.some(value => !Number.isSafeInteger(value) || value < 0) || maximum < minimum
    ? 'Power costs need whole, non-negative points in ascending order.' : null;
  return { minimum, maximum, choices: range ? null : values, error, label: error ? text : range ? `${minimum} to ${maximum}` : values.join(' or ') };
}

export function actionPowerCost(item, action) {
  return parsePowerCost(action?.uses?.cost || item.system.uses?.cost || '0');
}

/** Display costs without replacing the saved formula or rolling dice for a preview. */
export function powerCostDisplay(formula, rollData = {}) {
  const text = String(formula || '0').trim();
  const spec = parsePowerCost(text);
  if (spec) return { label: spec.label, showCost: !!spec.error || spec.maximum !== 0 };
  try {
    const value = /^[+-]?\d+(?:\.\d+)?$/.test(text) ? Number(text) : evaluateFormula(text, rollData);
    return { label: String(value), showCost: value !== 0 };
  } catch { return { label: text, showCost: true }; }
}

export function validatePowerCost(spec, value) {
  if (spec.error) throw new Error(spec.error);
  if (!Number.isSafeInteger(value) || value < spec.minimum || value > spec.maximum || (spec.choices && !spec.choices.includes(value))) {
    throw new Error(`Choose a power cost of ${spec.label}.`);
  }
  return value;
}

/** Keep PF1's formula validation for formulas; explicit cost notation has its own validator. */
export function validatePowerCostField(input) {
  const spec = parsePowerCost(input.value);
  input.classList.remove('invalid');
  delete input.dataset.tooltip;
  input.setCustomValidity(spec?.error ?? '');
  if (spec?.error) {
    input.classList.add('invalid');
    input.dataset.tooltip = spec.error;
  }
  return spec !== null;
}

function selectedCost(action, options) {
  const rollData = options.rollData;
  const spec = action.item.type === ABILITY_TYPE ? actionPowerCost(action.item, action) : null;
  if (!spec || spec.error) return null;
  // An open upper bound has no fixed maximum cost; PF1's availability checks use its minimum.
  return { spec, value: validatePowerCost(spec, rollData?.powers?.pointsSpent ?? (options.maximize && spec.bound !== '+' ? spec.maximum : spec.minimum)) };
}

export function powerChargeCost(wrapped, options = {}) {
  const cost = selectedCost(this, options);
  if (!cost) return poolChargeCost.call(this, wrapped, options);
  return pf1.dice.RollPF.safeRoll(String(cost.value), options.rollData ?? this.getRollData());
}

export function powerChargeCostSync(wrapped, options = {}) {
  const cost = selectedCost(this, options);
  if (!cost) return poolChargeCostSync.call(this, wrapped, options);
  return pf1.dice.RollPF.safeRollSync(String(cost.value), options.rollData ?? this.getRollData());
}

export async function preparePowerCost(wrapped, ...args) {
  if (this.item.type === ABILITY_TYPE) {
    const spec = actionPowerCost(this.item, this.action);
    if (spec) {
      const raw = this.shared.config.cost ?? this.shared.config?.['pps.pointsSpent'] ?? spec.minimum;
      const value = validatePowerCost(spec, typeof raw === 'string' && !raw.trim() ? NaN : Number(raw));
      const power = this.shared.rollData.powers ??= {};
      power.pointsSpent = value;
      power.extraSpent = value - spec.minimum;
    }
  }
  return prepareChargeSources.call(this, wrapped, ...args);
}

/** Insert controls before Foundry measures the dialog; PF1 still owns submission. */
export async function renderPowerCostInner(wrapped, ...args) {
  const parts = await wrapped(...args);
  const html = parts.main;
  renderPowerCostDialog(this, html);
  const mana = renderManaMetamagic(this, html);
  if (mana) await mana;
  return parts;
}

export function renderPowerCostDialog(dialog, html) {
  const use = dialog.actionUse;
  if (use?.item.type !== ABILITY_TYPE) return;
  const spec = actionPowerCost(use.item, use.action);
  if (!spec || spec.error || spec.minimum === spec.maximum || use.shared.config.cost != null) return;
  const root = html[0] ?? html;
  const form = root;
  if (!form || form.querySelector('.pps-variable-cost')) return;
  const row = document.createElement('div');
  row.className = 'form-group pps-variable-cost';
  const label = document.createElement('label');
  label.textContent = `Points Spent${use.action.uses.perAttack ? ' per Attack' : ''}`;
  const fields = document.createElement('div');
  fields.className = 'form-fields';
  const costIcon = document.createElement('i');
  costIcon.className = 'fa-solid fa-bolt fa-fw';
  costIcon.setAttribute('inert', '');
  const choices = spec.bound ? null : spec.choices ?? (spec.maximum - spec.minimum < MAX_DROPDOWN_CHOICES
    ? Array.from({ length: spec.maximum - spec.minimum + 1 }, (_, index) => spec.minimum + index) : null);
  const input = document.createElement(choices ? 'select' : 'input');
  input.name = 'pps.pointsSpent';
  input.setAttribute('aria-label', 'Points spent');
  if (choices) {
    for (const value of choices) input.add(new Option(String(value), String(value)));
  } else if (spec.bound) {
    input.type = 'number'; input.min = spec.minimum; input.step = '1'; input.required = true;
    if (spec.bound === '-') input.max = spec.maximum;
  } else {
    // Large ranges use a bounded slider instead of allocating an unbounded option list.
    input.type = 'range'; input.min = spec.minimum; input.max = spec.maximum; input.step = '1';
  }
  let selected = Number(dialog.attributes['pps.pointsSpent'] ?? spec.minimum);
  try { validatePowerCost(spec, selected); } catch { selected = spec.minimum; }
  input.value = String(selected);
  input.title = `Allowed cost: ${spec.label}`;
  const valueDisplay = input.type === 'range' ? document.createElement('output') : null;
  if (valueDisplay) valueDisplay.className = 'pps-cost-value';
  let affordability, estimate;
  if (use.action.uses.perAttack) {
    affordability = document.createElement('div');
    affordability.className = 'form-group pps-cost-affordability';
    const affordableLabel = document.createElement('label');
    affordableLabel.textContent = 'Attacks Affordable';
    const affordableFields = document.createElement('div');
    affordableFields.className = 'form-fields';
    const attackIcon = document.createElement('i');
    attackIcon.className = 'fa-solid fa-crosshairs fa-fw';
    attackIcon.setAttribute('inert', '');
    estimate = document.createElement('input');
    estimate.type = 'text'; estimate.readOnly = true;
    estimate.className = 'pps-cost-affordable';
    estimate.setAttribute('aria-label', 'Attacks affordable');
    affordableFields.append(attackIcon, estimate); affordability.append(affordableLabel, affordableFields);
    affordability.title = 'Full attack estimate before PF1 cost modifiers. PF1 omits attacks the pool cannot afford.';
  }
  const available = affordability ? use.item.charges : 0;
  const update = () => {
    dialog.attributes['pps.pointsSpent'] = input.value;
    if (valueDisplay) valueDisplay.textContent = input.value;
    if (!affordability) return;
    const value = Number(input.value);
    if (!Number.isSafeInteger(value) || value < 0) { estimate.value = ''; return; }
    const attacks = Math.max(1, dialog.attacks?.length ?? 1);
    const affordable = value ? Math.min(attacks, Math.floor(available / value)) : attacks;
    estimate.value = `${affordable} of ${attacks}`;
  };
  input.addEventListener('input', update);
  input.addEventListener('change', update);
  fields.append(costIcon, input);
  if (valueDisplay) fields.append(valueDisplay);
  row.append(label, fields);
  form.prepend(...(affordability ? [row, affordability] : [row]));
  update();
}

export function resolvePowerCost(wrapped, ...args) {
  const use = this.actionUse;
  const spec = use?.item.type === ABILITY_TYPE ? actionPowerCost(use.item, use.action) : null;
  if (spec) {
    const field = (this.element[0] ?? this.element).querySelector('[name="pps.pointsSpent"]');
    try {
      validatePowerCost(spec, field ? (field.value.trim() ? Number(field.value) : NaN) : use.shared.config.cost ?? spec.minimum);
    } catch (error) { ui.notifications.error(error.message); field?.reportValidity(); return; }
  }
  return wrapped(...args);
}

export function registerPowerCosts() {
  // Power ranges and equipment pool sources share these PF1 methods: register each once.
  for (const [prototype, path, method, wrapper, mode = 'MIXED'] of [
    [pf1.models.components.Action.prototype, 'pf1.models.components.Action', 'getChargeCost', powerChargeCost],
    [pf1.models.components.Action.prototype, 'pf1.models.components.Action', 'getChargeCostSync', powerChargeCostSync],
    [pf1.components.ActionUse.prototype, 'pf1.components.ActionUse', 'prepareChargeCost', preparePowerCost],
    [pf1.applications.ActionDialog.prototype, 'pf1.applications.ActionDialog', '_renderHTML', renderPowerCostInner, 'WRAPPER'],
  ]) {
    if (globalThis.libWrapper) libWrapper.register(MODULE_ID, `${path}.prototype.${method}`, wrapper, mode);
    else {
      const original = prototype[method];
      prototype[method] = function (...args) { return wrapper.call(this, original.bind(this), ...args); };
    }
  }
  const actions = pf1.applications.ActionDialog.DEFAULT_OPTIONS.actions;
  for (const key of ['singleAttack', 'selectedAttacks', 'fullAttack']) {
    const original = actions[key];
    actions[key] = function (...args) { return resolvePowerCost.call(this, original.bind(this), ...args); };
  }
}
