import { MODULE_ID, ABILITY_TYPE } from './config.mjs';
import { isEquipment } from './equipment.mjs';
import { getPool, poolValue, poolMaximum, adjustPool, withPoolLock } from './pool.mjs';
import { manaMetamagicError, spendManaMetamagic } from './mana-metamagic.mjs';

export const CHARGE_TARGETS = { '': '', 'pps-item': 'Item Charges', 'pps-pool': 'Power Pool' };

export function poolChargedAction(action) {
  return action?.powerChargeSource === 'pool' && isEquipment(action.item);
}

export function chargeSourceSchema(wrapped, ...args) {
  return { ...wrapped(...args), powerChargeSource: new foundry.data.fields.StringField({
    // Accept the previous release's value so existing actions can load and be cleaned on save.
    nullable: true, initial: null, choices: ['item', 'pool', 'equipment'],
  }) };
}

export function pruneChargeSource(wrapped, data) {
  const result = wrapped(data);
  if (data.powerChargeSource !== 'pool') delete data.powerChargeSource;
  return result;
}

function poolCostFormula(action) {
  return action.uses.autoDeductChargesCost || action.item.getDefaultChargeFormula();
}

function poolCostData(action, formula, rollData) {
  if (rollData != null) return rollData;
  // Sheet availability checks for literal costs need no actor/item/action snapshot.
  return /^[+-]?\d+(?:\.\d+)?$/.test(String(formula).trim()) ? {} : action.getRollData();
}

/** Pool costs also work on equipment without charges, without single-use quantity clamping. */
export async function poolChargeCost(wrapped, options = {}) {
  if (!poolChargedAction(this)) return wrapped(options);
  const formula = poolCostFormula(this);
  const roll = await pf1.dice.RollPF.safeRoll(formula, poolCostData(this, formula, options.rollData), undefined, undefined, {
    minimize: options.minimize, maximize: options.maximize, allowInteractive: options.interactive,
  });
  if (roll.err || roll.warning) throw new Error('Invalid Power Pool cost formula.');
  return roll;
}

export function poolChargeCostSync(wrapped, options = {}) {
  if (!poolChargedAction(this)) return wrapped(options);
  const formula = poolCostFormula(this);
  return pf1.dice.RollPF.safeRollSync(formula, poolCostData(this, formula, options.rollData), undefined, undefined, {
    minimize: options.minimize, maximize: options.maximize || !options.minimize,
  });
}

export function equipmentConditionalTargets(wrapped, ...args) {
  const targets = wrapped(...args);
  if (!isEquipment(this.item)) return targets;
  // Uncharged equipment can still have conditionals paid for by its owner's pool.
  const entry = targets.charges ??= { id: 'charges', label: game.i18n.localize('PF1.ChargeCost') };
  entry.simple = false;
  entry.choices = { ...entry.choices, ...CHARGE_TARGETS };
  return targets;
}

function itemChargeOwner(item) {
  const seen = new Set();
  while (item?.links?.charges) {
    if (seen.has(item)) return null;
    seen.add(item);
    item = item.links.charges;
  }
  return item;
}

/** Reuse PF1's evaluated conditionals. Native charge spending stays on the equipment. */
export async function prepareChargeSources(wrapped, ...args) {
  // Heighten's effective level can affect DCs while spell-point costs retain the original level.
  const mana = this.shared.manaMetamagic;
  const dataLevel = this.shared.rollData.sl;
  const preserveLevel = mana?.baseLevel !== undefined && this.item.useSpellPoints?.();
  let result;
  if (preserveLevel) this.shared.rollData.sl = mana.baseLevel;
  try { result = await wrapped(...args); }
  finally { if (preserveLevel) this.shared.rollData.sl = dataLevel; }
  if (this.item.type === ABILITY_TYPE && this.item.hasLimitedUses) {
    const cost = this.shared.rollData.chargeCost;
    this.shared.powerCharges = {
      pool: this.item.personalPool, cost, needsPool: true, limitedPower: true,
      error: !Number.isSafeInteger(cost) || cost < 0 ? 'Power Pool costs must be whole numbers, zero or greater.' : null,
    };
    // Spend the pool and the per-power use together at acceptance, like equipment's extra pool cost.
    this.shared.rollData.chargeCost = 0;
    return result;
  }
  if (!isEquipment(this.item)) return result;
  const poolBase = poolChargedAction(this.action);
  const data = this.shared.rollData;
  let itemCost = poolBase ? 0 : data.chargeCost;
  let poolCost = poolBase ? data.chargeCost : 0;
  let configured = poolBase, needsPool = poolBase, error;
  for (const id of this.shared.conditionals ?? []) {
    const conditional = this.action.conditionals.get(id);
    const results = data.conditionals?.[pf1.utils.createTag(conditional.name)];
    for (const [key, modifier] of conditional.modifiers.entries()) {
      if (modifier.target !== 'charges' || !['pps-pool', 'pps-item'].includes(modifier.subTarget)) continue;
      configured = true;
      if (modifier.subTarget === 'pps-pool') needsPool = true;
      if (modifier.formula == 0) continue; // PF1 skips zero/empty formulas.
      const value = results?.[key];
      if (!Number.isFinite(value)) { error = `Invalid ${CHARGE_TARGETS[modifier.subTarget]} cost.`; continue; }
      if (modifier.subTarget === 'pps-pool') poolCost += value;
      else itemCost += value;
    }
  }
  if (!configured) return result;
  const pool = getPool(this.actor);
  if (!Number.isSafeInteger(poolCost) || poolCost < 0) error = 'Power Pool costs must be whole numbers, zero or greater.';
  // Native charge links may already point at this same pool: budget it only once.
  if (!error && pool && itemChargeOwner(this.item) === pool) { itemCost += poolCost; poolCost = 0; }
  this.shared.powerCharges = { pool, cost: poolCost, needsPool, error };
  data.chargeCost = itemCost;
  return result;
}

function chargeError(use) {
  const charges = use.shared.powerCharges;
  if (charges.error) return charges.error;
  if (charges.needsPool && (!charges.pool?.isOwner || getPool(use.actor) !== charges.pool)) return 'An owned Power Pool is required for this cost.';
  if (charges.limitedPower && (!use.item.hasLimitedUses || !use.item.canUse)) return 'An enabled power with uses remaining is required.';
  if (use.shared.rollData.chargeCost > 0 && !Number.isFinite(use.item.charges)) return 'Configure limited uses on this item before spending its charges.';
}

function insufficient(use) {
  ui.notifications.warn(game.i18n.format('PF1.Error.InsufficientCharges', { name: use.shared.powerCharges.pool?.name ?? 'Power Pool' }));
  return pf1.actionUse.ERR_REQUIREMENT.INSUFFICIENT_CHARGES;
}

/** PF1 has already limited attacks by item charges; also respect the pool budget. */
export function checkChargeSources(wrapped, ...args) {
  const manaError = manaMetamagicError(this);
  if (manaError) { ui.notifications.warn(manaError); return pf1.actionUse.ERR_REQUIREMENT.INSUFFICIENT_CHARGES; }
  const charges = this.shared.powerCharges;
  if (!charges) return wrapped(...args);
  const error = chargeError(this);
  if (error) { ui.notifications.warn(error); return pf1.actionUse.ERR_REQUIREMENT.INSUFFICIENT_CHARGES; }
  if (charges.cost > 0) {
    const available = poolValue(charges.pool);
    if (this.action.uses.perAttack) {
      this.shared.attacks = this.shared.attacks.slice(0, Math.max(0, Math.floor(available / charges.cost)));
      if (!this.shared.attacks.length) return insufficient(this);
    } else if (available < charges.cost) return insufficient(this);
  }
  return wrapped(...args);
}

/** Spend after native hooks, template placement and use scripts have accepted the use. */
export async function spendPoolCharges(wrapped, category = 'use') {
  const result = await wrapped(category);
  if (category === 'use' && this.shared.manaMetamagic) await spendManaMetamagic(this);
  const charges = this.shared.powerCharges;
  if (category !== 'use' || !charges || (!charges.cost && !charges.limitedPower) || this.shared.scriptData?.reject) return result;
  const count = this.action.uses.perAttack ? this.shared.attacks.length : 1;
  const cost = charges.cost * count;
  try {
    if (charges.limitedPower) {
      await withPoolLock(charges.pool, async () => {
        const error = chargeError(this);
        if (error) throw new Error(error);
        if (!Number.isSafeInteger(cost) || cost < 0) throw new Error('Invalid total Power Pool cost.');
        const points = poolValue(charges.pool, poolMaximum(charges.pool));
        if (cost > points) throw new Error('Insufficient resource points.');
        const updates = [{ _id: this.item.id, 'system.cooldown.value': this.item.cooldownUses - 1 }];
        if (cost) updates.push({ _id: charges.pool.id, 'system.uses.value': points - cost });
        await this.actor.updateEmbeddedDocuments('Item', updates);
      });
      this.shared.powerPoolChargeCost = this.shared.totalChargeCost = cost;
      return result;
    }
    // Reuse the pool's existing serialized writes and recheck after scripts and template placement.
    await adjustPool(charges.pool, -cost, { spend: true, guard: () => {
      const error = chargeError(this);
      if (error) throw new Error(error);
      if (this.shared.rollData.chargeCost * count > this.item.charges) throw new Error('Insufficient item charges.');
      return true;
    } });
    this.shared.powerPoolChargeCost = cost;
  } catch (error) {
    ui.notifications.warn(error.message);
    (this.shared.scriptData ??= {}).reject = true;
  }
  return result;
}

/** Add one native equipment action row; Foundry/PF1 handle form saving. */
export function renderChargeSource(sheet, html) {
  if (!isEquipment(sheet.item)) return;
  const root = html[0] ?? html;
  const cost = root.querySelector('[name="uses.autoDeductChargesCost"]')?.closest('.form-group');
  if (!cost || root.querySelector('.pps-charge-source')) return;
  const row = document.createElement('div');
  row.className = 'form-group pps-charge-source';
  const label = document.createElement('label');
  label.textContent = 'Spend From';
  const fields = document.createElement('div');
  fields.className = 'form-fields';
  const select = document.createElement('select');
  select.name = 'powerChargeSource';
  select.setAttribute('aria-label', 'Spend from');
  select.add(new Option('Item Charges', 'item'));
  select.add(new Option('Power Pool', 'pool'));
  select.value = poolChargedAction(sheet.action) ? 'pool' : 'item';
  select.disabled = !sheet.isEditable;
  fields.append(select); row.append(label, fields); cost.before(row);
}

export function registerChargeSources() {
  for (const [path, object, method, wrapper, mode = 'WRAPPER'] of [
    ['pf1.components.ItemAction', pf1.components.ItemAction, 'defineSchema', chargeSourceSchema],
    ['pf1.components.ItemAction', pf1.components.ItemAction, 'pruneData', pruneChargeSource],
    ['pf1.components.ItemAction.prototype', pf1.components.ItemAction.prototype, 'getConditionalTargets', equipmentConditionalTargets],
    ['pf1.actionUse.ActionUse.prototype', pf1.actionUse.ActionUse.prototype, 'checkAttackRequirements', checkChargeSources, 'MIXED'],
    ['pf1.actionUse.ActionUse.prototype', pf1.actionUse.ActionUse.prototype, 'executeScriptCalls', spendPoolCharges],
  ]) {
    if (globalThis.libWrapper) libWrapper.register(MODULE_ID, `${path}.${method}`, wrapper, mode);
    else {
      const original = object[method];
      object[method] = function (...args) { return wrapper.call(this, original.bind(this), ...args); };
    }
  }
  // PF1's other eligibility checks still apply when the action uses a different resource.
  const prototype = pf1.components.ItemAction.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'canUse');
  Object.defineProperty(prototype, 'canUse', {
    ...descriptor, get() {
      if (!poolChargedAction(this)) return descriptor.get.call(this);
      if (!this.item.canUse || (this.isSelfCharged && !(this.uses.self.value > 0))) return false;
      if (this.item.isPhysical && this.item.system.quantity <= 0) return false;
      const pool = getPool(this.actor);
      if (!pool || (this.getChargeCostSync({ maximize: true })?.total ?? 0) > poolValue(pool)) return false;
      if (this.ammo.type && this.actor?.itemTypes.loot.filter(item => item.subType === 'ammo' && item.system.extraType === this.ammo.type && item.system.quantity > 0).length === 0) return false;
      return true;
    },
  });
  Hooks.on('renderItemActionSheet', renderChargeSource);
}
