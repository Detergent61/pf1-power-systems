import { MODULE_ID, ABILITY_TYPE, POWER_SAVE_ACTION, POWER_MELEE_ACTION, POWER_RANGED_ACTION } from "./config.mjs";

const powerAttacks = new Map([[POWER_MELEE_ACTION, 'msak'], [POWER_RANGED_ACTION, 'rsak']]);

function powerActionType(action) {
  const saved = action._source?.actionType;
  return powerAttacks.get(saved) === action.actionType ? saved : action.actionType;
}

function usesPowerDC(action) {
  const type = powerActionType(action);
  return type === POWER_SAVE_ACTION || powerAttacks.has(type);
}

/** Keep the saved Power choice while using PF1's complete spell-attack implementation. */
export function preparePowerAttack(wrapped, ...args) {
  const type = powerAttacks.get(this.actionType);
  if (type) this.actionType = type;
  return wrapped(...args);
}

export function powerAttackLabels(wrapped, ...args) {
  const labels = wrapped(...args);
  const type = powerActionType(this);
  if (powerAttacks.has(type)) labels.actionType = pf1.config.itemActionTypes[type];
  return labels;
}

/** Keep meaningful duration flags when PF1 compacts an action without a duration unit. */
export function serializePowerAction(wrapped, source = true, clean = true) {
  if (this.item?.type !== ABILITY_TYPE || clean === false) return wrapped(source, clean);
  const duration = source ? this._source.duration : this.duration;
  const flags = duration?.concentration || duration?.dismiss ? { ...duration } : null;
  const data = wrapped(source, clean);
  if (!data.duration && flags) data.duration = flags;
  return data;
}

/** Power saves add their native action offset and conditional bonus to Power DC. */
export function powerSaveDC(wrapped, rollData = null) {
  if (!usesPowerDC(this)) return wrapped(rollData);
  const data = rollData ?? this.getRollData();
  const base = data.powers?.dc ?? 0;
  const offset = this.save?.dc?.toString();
  const dc = offset ? pf1.dice.RollPF.safeRollSync(`${base} + (${offset})`, data).total : base;
  return dc + (data.dcBonus ?? 0);
}

/** Reuse the spell offset label without changing the action's saved formula. */
export function labelPowerSaveOffset(sheet, html) {
  if (!usesPowerDC(sheet.action)) return;
  const input = (html[0] ?? html).querySelector('input[name="save.dc"]');
  const label = input?.closest('.form-group')?.querySelector(':scope > label');
  if (label) label.textContent = game.i18n.localize('PF1.DCOffsetFormula');
}

/** Expose the native Effect field without treating every Power action as a spell. */
export function renderPowerEffect(sheet, html) {
  if (sheet.item.type !== ABILITY_TYPE) return;
  const root = html.querySelector ? html : html[0];
  if (root.querySelector('[name="effect"]')) return;
  const target = root.querySelector('[name="target.value"]')?.closest('.form-group');
  if (!target) return;
  const row = document.createElement('div');
  row.className = 'form-group';
  row.innerHTML = '<label></label><div class="form-fields"><input type="text" name="effect"></div>';
  row.querySelector('label').textContent = game.i18n.localize('PF1.Effect');
  const input = row.querySelector('input');
  input.value = sheet.action.effect ?? '';
  input.placeholder = game.i18n.localize('PF1.SpellEffectExample');
  input.disabled = !sheet.isEditable;
  target.before(row);
}

export function registerPowerActions() {
  const types = pf1.config.itemActionTypes;
  const ordered = Object.entries(types).filter(([key]) => key !== POWER_SAVE_ACTION && !powerAttacks.has(key));
  const rangedSpell = ordered.findIndex(([key]) => key === 'rsak');
  ordered.splice(rangedSpell < 0 ? ordered.length : rangedSpell + 1, 0,
    [POWER_MELEE_ACTION, 'Melee Power Attack'], [POWER_RANGED_ACTION, 'Ranged Power Attack']);
  const spellSave = ordered.findIndex(([key]) => key === "spellsave");
  ordered.splice(spellSave < 0 ? ordered.length : spellSave + 1, 0, [POWER_SAVE_ACTION, "Saving Throw (Power)"]);
  // Preserve the shared PF1 config object while inserting the new choice.
  for (const key of Object.keys(types)) delete types[key];
  Object.assign(types, Object.fromEntries(ordered));
  pf1.const.actionTypeToContext[POWER_SAVE_ACTION] = pf1.const.actionTypeToContext.spellsave ?? "sdamage";
  const prototype = pf1.components.ItemAction.prototype;
  for (const [method, wrapper, mode] of [
    ["toObject", serializePowerAction, "WRAPPER"], ["getDC", powerSaveDC, "MIXED"],
    ['prepareData', preparePowerAttack, 'WRAPPER'], ['getLabels', powerAttackLabels, 'WRAPPER'],
  ]) {
    if (globalThis.libWrapper) {
      // Power saves replace the native DC; other actions continue the chain.
      libWrapper.register(MODULE_ID, `pf1.components.ItemAction.prototype.${method}`, wrapper, mode);
    } else {
      const original = prototype[method];
      prototype[method] = function (...args) { return wrapper.call(this, original.bind(this), ...args); };
    }
  }
  // Match native spell saves without inheriting a weapon's Strength damage default.
  for (const [property, value] of [["isSpell", true], ["_defaultDamageAbility", null]]) {
    const descriptor = Object.getOwnPropertyDescriptor(prototype, property);
    Object.defineProperty(prototype, property, {
      ...descriptor, get() { return this.actionType === POWER_SAVE_ACTION ? value : descriptor.get.call(this); },
    });
  }
  Hooks.on('renderItemActionSheet', labelPowerSaveOffset);
  Hooks.on('renderItemActionSheet', renderPowerEffect);
}
