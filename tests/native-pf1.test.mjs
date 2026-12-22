import test from "node:test";
import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { installGlobals, makeActor, makePool, nativeModule, FormulaRoll, Collection, hooks, notices, clone, mergeObject } from "./helpers.mjs";
import { registerPowerActions } from "../scripts/actions.mjs";
import { createAbilityClass, createAbilityModel } from "../scripts/ability.mjs";
import { ABILITY_TYPE, MODULE_ID, POWER_SAVE_ACTION, POWER_MELEE_ACTION, POWER_RANGED_ACTION } from "../scripts/config.mjs";
import { powerRollData, poolValue } from "../scripts/pool.mjs";
import { installLibWrapperGuard } from './lib-wrapper-helper.mjs';
import { registerPowerCosts } from '../scripts/costs.mjs';
import { registerChargeSources } from '../scripts/charges.mjs';
import { powerSummaryData } from '../scripts/summary.mjs';
import { migratePowerReferences } from '../scripts/migration.mjs';

let available = true;
try { await access(new URL("../.references/pf1/module/documents/item/item-pf.mjs", import.meta.url)); }
catch { available = false; }
let rollBonusesAvailable = true;
try { await access(new URL('../.references/roll-bonuses/specific-item-target.mjs', import.meta.url)); }
catch { rollBonusesAvailable = false; }

test("published PF1 11.11 item/action integration", { skip: !available }, async t => {
  installGlobals();
  Math.clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  Set.prototype.map = function (fn) { return new Set(Array.from(this, fn)); };
  pf1.config.limitedUsePeriodOrder = ["round", "minute", "hour", "day", "week"];
  globalThis.Item = class TestDocument {
    constructor(data, { parent } = {}) {
      Object.assign(this, { ...clone(data), actor: parent, parent, isOwner: true });
      this._source = clone(data);
      this.flags ??= {};
      this._configure();
    }
    _configure() {}
    getFlag(scope, key) { return this.flags[scope]?.[key]; }
    toObject() { return clone(this._source); }
    async update(data) {
      const expanded = foundry.utils.expandObject(data);
      mergeObject(this, expanded);
      mergeObject(this._source, expanded);
      return this;
    }
  };
  class TestDataModel {
    static defineSchema() { return {}; }
    constructor(data, { parent } = {}) { Object.assign(this, clone(data)); this.parent = parent; this._source = clone(data); }
    toObject() { return clone(this._source); }
    replaceSource(data) { return this.updateSource(data); }
    updateSource(data) {
      mergeObject(this._source, data);
      for (const [key, value] of Object.entries(this._source)) this[key] = clone(value);
    }
  }
  const { ItemBasePF } = await nativeModule("module/documents/item/item-base.mjs", {});
  const { ActionUse, ERR_REQUIREMENT } = await nativeModule("module/action-use/action-use.mjs", { ChatAttack: class {}, RollPF: FormulaRoll });
  class TestPipeline extends ActionUse {
    async autoSelectAmmo() {}
    async generateAttacks() { this.shared.attacks = Array.from({ length: this.item.testAttacks ?? 1 }, () => ({ chargeCost: null })); }
    async createAttackDialog() { await this.item.beforeConfirmation?.(); return this.item.cancelDialog ? null : this.item.dialogForm ?? {}; }
    async alterRollData(form = {}) {
      this.shared.charge = true; this.shared.fullAttack = form.fullAttack ?? true;
      if (form['measure-template'] !== undefined) this.shared.useMeasureTemplate = form['measure-template'];
    }
    async handleConditionals() {
      this.shared.conditionals = this.item.selectedConditionals ?? [];
      await super.handleConditionals();
      this.shared.rollData.chargeCostBonus += this.item.bonusCost ?? 0;
    }
    async promptMeasureTemplate() { return this.item.cancelTemplate ? null : { delete: async () => { this.item.templateDeleted = true; } }; }
    async getTargets() {}
    async generateChatAttacks() {}
    async addEffectNotes() {}
    async addFootnotes() {}
    async handleDiceSoNice() {}
    updateAmmoUsage() {}
    async getMessageData() {}
    async postMessage() { this.item.posted = (this.item.posted ?? 0) + 1; }
  }
  const { ItemPF } = await nativeModule("module/documents/item/item-pf.mjs", {
    ItemBasePF, getHighestChanges: () => [], RollPF: FormulaRoll, ActionUse: TestPipeline, getSkipActionPrompt: () => true,
  });
  const { ItemFeatPF } = await nativeModule("module/documents/item/item-feat.mjs", { ItemPF });
  pf1.documents.item.ItemFeatPF = ItemFeatPF;
  pf1.documents.item.ItemPF = ItemPF;
  pf1.utils = { createTag: value => value, deepClone: value => typeof value?.toObject === 'function' ? value.toObject() : clone(value), rollData: { addStatic() {} } };
  pf1.config.abilityTypes = { su: { short: "Su", long: "Supernatural" }, na: { short: 'Na', long: 'Natural' } };
  pf1.config.featTypes = {};
  pf1.config.weaponGroups = { heavyBlades: 'Heavy Blades', natural: 'Natural' };
  pf1.config.savingThrows = { ref: "Reflex", will: "Will" };
  pf1.config.abilityActivationTypes = { standard: "Standard", passive: "Passive" };
  pf1.config.abilityActivationTypesPlurals = {};
  pf1.config.timePeriods = { round: "rounds" };
  pf1.config.distanceUnits = { touch: "Touch" };
  pf1.config.itemActionTypes = { msak: 'Melee Spell Attack', rsak: 'Ranged Spell Attack', spellsave: 'Saving Throw (Spell)', save: 'Saving Throw', heal: 'Healing', other: 'Other', extension: 'Another module' };
  pf1.const = { actionTypeToContext: { msak: 'sdamage', rsak: 'sdamage', spellsave: 'sdamage' } };
  pf1.config.sizeMods = [8, 4, 2, 1, 0, -1, -2, -4, -8];
  Array.prototype.filterJoin = function (separator) { return this.filter(Boolean).join(separator); };
  game.i18n.format = (key, data) => ({
    "PF1.DCThreshold": `DC ${data.threshold}`,
    "PF1.Time.Format": `${data.value} ${data.unit}`,
    "PF1.ConcentationDuration": `concentration, up to ${data.duration}`,
  })[key] ?? key;
  game.i18n.localize = key => ({
    'PF1.None': 'None',
    'PF1.DismissableMark': '(D)',
    'NAS.buffs.nonConsecutiveDurationNonConsecutive': 'Non-consecutive',
  })[key] ?? key;
  game.i18n.has = key => key === 'NAS.buffs.nonConsecutiveDurationNonConsecutive';
  pf1.actionUse = { ActionUse, ERR_REQUIREMENT };
  pf1.applications.AttackDialog = class { resolveAttack() {} async _renderInner() { return []; } };
  pf1.applications.ActionSelector = { open: async () => undefined };
  const { CompactingMixin } = await nativeModule("module/models/mixins/compacting-mixin.mjs", {});
  foundry.abstract = { DataModel: TestDataModel };
  const { ItemConditionalModifier } = await nativeModule('module/components/conditionals.mjs', {
    CompactingMixin, PreparedModel: TestDataModel, ReplaceableSourceMixin: Base => Base, IDField: class {}, FormulaField: class {},
  });
  const { ItemAction } = await nativeModule("module/components/action.mjs", {
    getHighestChanges: values => values, RollPF: FormulaRoll, DamageRoll: class {}, DocumentLikeModel: TestDataModel,
    CompactingMixin, ReplaceableSourceMixin: Base => Base,
    DamagePartModel: class {}, ExtraAttackModel: class {}, FormulaField: class {},
  });
  ItemAction.schema = { getInitialValue: () => ({}) };
  pf1.components = { ItemAction };
  const libWrapperGuard = await installLibWrapperGuard();
  const actionTypes = pf1.config.itemActionTypes;
  registerPowerActions();
  registerPowerCosts();
  registerChargeSources();
  await t.test('startup registers the shared PF1 cost methods exactly once', () => {
    if (!libWrapperGuard) return;
    for (const target of [
      'pf1.components.ItemAction.prototype.getChargeCost',
      'pf1.components.ItemAction.prototype.getChargeCostSync',
      'pf1.actionUse.ActionUse.prototype.prepareChargeCost',
    ]) {
      assert.equal(libWrapperGuard.registrations.filter(entry => entry.target === target).length, 1, target);
    }
  });
  // Load the real module hooks too. init is deliberately not fired: sheet registration needs Foundry.
  await import("../scripts/main.mjs");
  const Ability = createAbilityClass();

  function fixture({ cost = "2", value = 6, actionCost = "", count = 1, passive = false, disabled = false, limited = false, category = 'common', uses = 3, prepared = 3, recovery = 'day' } = {}) {
    const actor = makeActor();
    const pool = makePool(actor, { value });
    const actions = Array.from({ length: count }, (_, index) => ({
      _id: `action0${index}`, name: `Action ${index}`, actionType: "other", activation: { type: passive ? "passive" : "standard" },
      uses: { autoDeductChargesCost: actionCost, perAttack: false, self: {} },
      ammo: { cost: 0, type: "" }, save: { type: "will", dc: "" },
      measureTemplate: { type: "", size: "" }, damage: { parts: [] },
    }));
    const ability = new Ability({
      _id: "ability", id: "ability", name: "Test Ability", type: ABILITY_TYPE,
      system: { actions, uses: { per: "charges", autoDeductChargesCost: cost },
        powerCategory: category, cooldown: { atWill: !limited, value: uses, max: prepared, per: recovery },
        abilityType: "su", tag: "testAbility", function: passive ? "passive" : "active", disabled },
    }, { parent: actor });
    for (const data of actions) ability.actions.set(data._id, new ItemAction(data, { parent: ability }));
    ability.executeScriptCalls = async category => category === 'use' ? ability.scriptResult ?? {} : {};
    actor.items.set("ability", ability);
    actor.itemCommits = [];
    actor.updateEmbeddedDocuments = async (_type, updates) => {
      actor.itemCommits.push(clone(updates));
      for (const { _id, ...update } of updates) {
        if (_id === pool.id) mergeObject(pool, foundry.utils.expandObject(update));
        else await actor.items.get(_id).update(update);
      }
    };
    return { actor, pool, ability };
  }

  await t.test('limited-use powers spend one shared per-power use and their pool cost in one accepted update', async () => {
    const { actor, ability, pool } = fixture({ limited: true, uses: 2, count: 2 });
    const result = await ability.actions.get('action01').use({ skipDialog: true });
    assert.equal(ability.system.cooldown.value, 1);
    assert.equal(poolValue(pool), 4);
    assert.equal(actor.itemCommits.length, 1);
    assert.equal(actor.itemCommits[0].length, 2);
    assert.equal(result.shared.totalChargeCost, 2);
    await ability.actions.get('action00').use({ skipDialog: true });
    assert.equal(ability.system.cooldown.value, 0);
    assert.equal(poolValue(pool), 2);
    assert.equal(ability.canUse, false);
    assert.equal(ability.toObject().system.cooldown.value, 0);
    await ability.actions.get('action01').use({ skipDialog: true });
    assert.equal(ability.posted, 2);
    assert.equal(actor.itemCommits.length, 2);
    assert.equal(poolValue(pool), 2);
  });

  await t.test('every power category supports limited uses and At-will retains pool costs without consuming or recovering its counter', async () => {
    for (const category of ['common', 'unique', 'esoteric']) {
      const { ability, pool, actor } = fixture({ category, limited: true, uses: 1 });
      await ability.use({ skipDialog: true });
      assert.equal(ability.system.cooldown.value, 0, category);
      assert.equal(poolValue(pool), 4);
      assert.equal(ability.canUse, false);
      await ability.update({ 'system.cooldown.atWill': true });
      assert.equal(ability.canUse, true);
      await ability.use({ skipDialog: true });
      assert.equal(ability.system.cooldown.value, 0);
      assert.equal(poolValue(pool), 2);
      assert.equal(actor.itemCommits.length, 1, 'At-will uses the existing pool-only path');
      assert.equal(await ability.recharge({ period: 'day', commit: false }), undefined);
      assert.equal(ability.toObject().system.cooldown.atWill, true);
      await ability.update({ 'system.cooldown.atWill': false });
      assert.equal(ability.canUse, false, 'Turning off At-will restores the retained use limit');
    }
  });

  await t.test('limited-use zero, variable, conditional and per-attack costs retain one cooldown use per activation', async () => {
    const free = fixture({ limited: true, cost: '0', value: 0 });
    await free.ability.use({ skipDialog: true });
    assert.equal(free.ability.system.cooldown.value, 2);
    assert.equal(free.actor.itemCommits[0].length, 1);
    assert.equal(poolValue(free.pool), 0);
    const variable = fixture({ limited: true, cost: '1 to 4', value: 8 });
    variable.ability.dialogForm = { 'pps.pointsSpent': '3' };
    await variable.ability.use({ skipDialog: false });
    assert.equal(poolValue(variable.pool), 5);
    assert.equal(variable.ability.system.cooldown.value, 2);
    const attacks = fixture({ limited: true, value: 5 });
    attacks.ability.testAttacks = 4;
    attacks.ability.defaultAction.uses.perAttack = true;
    const result = await attacks.ability.use({ skipDialog: true });
    assert.equal(result.shared.attacks.length, 2);
    assert.equal(result.shared.totalChargeCost, 4);
    assert.equal(poolValue(attacks.pool), 1);
    assert.equal(attacks.ability.system.cooldown.value, 2);
    const conditional = fixture({ limited: true });
    conditional.ability.bonusCost = 1;
    await conditional.ability.use({ skipDialog: true });
    assert.equal(poolValue(conditional.pool), 3);
    assert.equal(conditional.ability.system.cooldown.value, 2);
  });

  await t.test('limited-use cancellation, exhaustion, vetoes and rejected scripts retain both budgets', async () => {
    for (const setup of [
      ability => { ability.cancelDialog = true; },
      ability => { ability.defaultAction.measureTemplate.type = 'circle'; ability.dialogForm = { 'measure-template': true }; ability.cancelTemplate = true; },
      ability => { ability.scriptResult = { reject: true }; },
      ability => { ability.beforeConfirmation = () => { ability.system.cooldown.value = 0; }; },
    ]) {
      const { ability, pool, actor } = fixture({ limited: true });
      setup(ability);
      await ability.use({ skipDialog: false });
      assert.equal(poolValue(pool), 6);
      assert.equal(actor.itemCommits.length, 0);
      assert.equal(ability.posted, undefined);
    }
    const veto = () => false;
    hooks.get('pf1PreActionUse').push(veto);
    try {
      const { ability, actor } = fixture({ limited: true });
      await ability.use({ skipDialog: true });
      assert.equal(actor.itemCommits.length, 0);
    } finally { hooks.get('pf1PreActionUse').splice(hooks.get('pf1PreActionUse').indexOf(veto), 1); }
    const insufficient = fixture({ limited: true, value: 1 });
    await insufficient.ability.use({ skipDialog: true });
    assert.equal(insufficient.ability.system.cooldown.value, 3);
    assert.equal(insufficient.actor.itemCommits.length, 0);
  });

  await t.test('concurrent limited-use uses serialize on the existing pool lock and recheck remaining uses', async () => {
    const { ability, pool, actor } = fixture({ limited: true, uses: 1, value: 10 });
    await Promise.all([ability.use({ skipDialog: true }), ability.use({ skipDialog: true })]);
    assert.equal(ability.system.cooldown.value, 0);
    assert.equal(ability.posted, 1);
    assert.equal(poolValue(pool), 8);
    assert.equal(actor.itemCommits.length, 1);
  });

  await t.test('native PF1 recovery restores limited-use uses at the configured period while retaining the pool charge link', async () => {
    const { ActorPF } = await nativeModule('module/documents/actor/actor-pf.mjs', { ActorBasePF: class {} });
    for (const [recovery, period, exact, restores] of [
      ['day', 'day', true, true], ['week', 'day', false, false],
      ['hour', 'day', false, true], ['hour', 'day', true, false],
      ['day', 'any', true, true],
    ]) {
      const { actor, ability, pool } = fixture({ limited: true, uses: 0, prepared: 4, recovery });
      ability.links.charges = pool;
      pool.recharge = async () => undefined;
      await ActorPF.prototype.rechargeItems.call(actor, { period, exact });
      assert.equal(ability.system.cooldown.value, restores ? 4 : 0, `${recovery} on ${period}, exact=${exact}`);
      assert.equal(poolValue(pool), 6);
      assert.equal(ability.links.charges, pool);
      assert.equal(actor.itemCommits.length, restores ? 1 : 0);
    }
  });

  await t.test('PF1 daily rest restores limited-use preparations and pool schedules in one transaction, respecting disabled daily recovery', async () => {
    const { ActorPF } = await nativeModule('module/documents/actor/actor-pf.mjs', { ActorBasePF: class {} });
    const { actor, ability, pool } = fixture({ limited: true, uses: 0, prepared: 4, value: 2 });
    ability.links.charges = pool;
    pool.flags[MODULE_ID].generation = [{ id: 'daily', timing: 'day', operation: 'add', formula: '3' }];
    pool.recharge = async () => undefined;
    actor.resetSpellbookUsage = async () => ({});
    actor.rechargeItems = options => ActorPF.prototype.rechargeItems.call(actor, options);
    await ActorPF.prototype.performRest.call(actor, { restoreHealth: false, restoreDailyUses: false });
    assert.equal(actor.itemCommits.length, 0);
    assert.equal(ability.system.cooldown.value, 0);
    await ActorPF.prototype.performRest.call(actor, { restoreHealth: false, restoreDailyUses: true });
    assert.equal(actor.itemCommits.length, 1);
    assert.equal(actor.itemCommits[0].length, 2);
    assert.equal(ability.system.cooldown.value, 4);
    assert.equal(poolValue(pool), 5);
  });

  await t.test('Power saves follow spell saves in the native choices and preserve other modules choices', () => {
    assert.equal(pf1.config.itemActionTypes, actionTypes);
    const keys = Object.keys(actionTypes);
    assert.equal(keys.indexOf(POWER_SAVE_ACTION), keys.indexOf('spellsave') + 1);
    assert.equal(keys.indexOf(POWER_MELEE_ACTION), keys.indexOf('rsak') + 1);
    assert.equal(keys.indexOf(POWER_RANGED_ACTION), keys.indexOf(POWER_MELEE_ACTION) + 1);
    assert.equal(actionTypes.extension, 'Another module');
    assert.deepEqual(keys.filter(key => ![POWER_SAVE_ACTION, POWER_MELEE_ACTION, POWER_RANGED_ACTION].includes(key)), ['msak', 'rsak', 'spellsave', 'save', 'heal', 'other', 'extension']);
  });

  for (const [type, nativeType, abilityKey, ranged] of [
    [POWER_MELEE_ACTION, 'msak', 'str', false], [POWER_RANGED_ACTION, 'rsak', 'dex', true],
  ]) await t.test(`${type} retains native spell attacks, bonus contexts and footnotes with a Power DC offset`, async () => {
    const { ability, actor, pool } = fixture();
    const action = ability.defaultAction;
    action.updateSource({ actionType: type, save: { type: 'will', dc: '2' }, conditionals: [],
      ability: { attack: '_default', damage: '_default', critRange: 20, critMult: 2 }, notes: { footer: [] } });
    action._conditionals = new Collection(); // Supplied by Foundry's _configure lifecycle in the live model.
    action.prepareData();
    assert.equal(action.actionType, nativeType);
    assert.equal(action.hasAttack, true);
    assert.equal(action.isRanged, ranged);
    assert.equal(action.isSpell, true);
    assert.equal(action.ability.attack, abilityKey);
    assert.equal(action.ability.damage, null);
    assert.equal(action.getDC(), 20);
    assert.equal(action.getDC({ ...action.getRollData(), dcBonus: 3 }), 23);
    assert.equal(action.getLabels().actionType, pf1.config.itemActionTypes[type]);
    const contexts = [];
    ability.getContextChanges = keys => { contexts.push(keys); return []; };
    assert.deepEqual(action.attackSources, []);
    assert.deepEqual(action.damageSources, []);
    assert.deepEqual(contexts, [['~attackCore', ranged ? 'rattack' : 'mattack', 'sattack'], ['sdamage', ranged ? 'rdamage' : 'mdamage']]);
    const use = new ActionUse({ item: ability, action, rollData: action.getRollData(), attacks: [] });
    actor.getContextNotesParsed = async context => [{ text: context }];
    await use.addFootnotes();
    assert.deepEqual(use.shared.templateData.footnotes.map(note => note.text), ['attack', ranged ? 'ranged' : 'melee', ranged ? 'rangedSpell' : 'meleeSpell']);
    const saved = action.toObject();
    assert.equal(saved.actionType, type);
    // Reapply the schema defaults omitted by PF1's compact export.
    const restored = new ItemAction({ ...saved, conditionals: [], uses: { self: {}, ...saved.uses },
      ammo: { type: '', cost: 0, ...saved.ammo } }, { parent: ability });
    restored._conditionals = new Collection();
    restored.prepareData();
    assert.equal(restored.actionType, nativeType);
    assert.equal(restored.toObject(true, false).actionType, type);
    assert.equal(restored.getDC(), 20);
    const label = { textContent: 'DC Formula' };
    const input = { closest: () => ({ querySelector: () => label }) };
    Hooks.callAll('renderItemActionSheet', { item: ability, action: restored }, [{ querySelector: () => input }]);
    assert.equal(label.textContent, 'PF1.DCOffsetFormula');
    await ability.use({ skipDialog: true });
    assert.equal(poolValue(pool), 4);
    assert.equal(ability.posted, 1);
    action.updateSource({ actionType: nativeType });
    action.prepareData();
    assert.equal(action.getDC(), 2, 'Switching back to a spell attack restores its native DC calculation');
  });

  await t.test("native use passes through the action pipeline and spends the shared pool once", async () => {
    const { ability, pool } = fixture();
    const result = await ability.use({ skipDialog: true });
    assert.ok(result instanceof ActionUse);
    assert.equal(poolValue(pool), 4);
    assert.equal(ability.posted, 1);
    assert.equal(result.shared.totalChargeCost, 2);
  });

  await t.test("PF1 sees one pool resource rather than a duplicate resource per ability", () => {
    const { ability, pool } = fixture();
    ability._prepareDependentData(false);
    assert.equal(ability.links.charges, pool);
    assert.equal(ability.system.uses.value, undefined);
    assert.equal(ability.toObject().system.links, undefined);
  });

  await t.test("declared pool and variant survive export while expenditure follows the actor's pool", async () => {
    const { ability, pool } = fixture();
    await ability.update({ 'system.powerPool': 'mana', 'system.powerPoolVariant': 'Blood' });
    const exported = ability.toObject();
    assert.equal(exported.system.powerPool, 'mana');
    assert.equal(exported.system.powerPoolVariant, 'Blood');
    assert.equal(ability.getRollData().powers.isNaturalKi, 1);
    await ability.use({ skipDialog: true });
    assert.equal(poolValue(pool), 4);
    assert.equal(ability.posted, 1);
  });

  await t.test("a native action independently activated uses the same cost and pool", async () => {
    const { ability, pool } = fixture({ cost: "3" });
    await ability.defaultAction.use({ skipDialog: true });
    assert.equal(poolValue(pool), 3);
    assert.equal(ability.posted, 1);
  });

  await t.test("the native save DC follows Power Ability and ignores old pool formula overrides", () => {
    const { ability, pool } = fixture();
    ability.defaultAction.actionType = POWER_SAVE_ACTION;
    assert.equal(ability.defaultAction.getDC(), 18);
    pool.flags[MODULE_ID].dc = "20 + @attributes.hd.total";
    assert.equal(ability.defaultAction.getDC(), 18);
    pool.flags[MODULE_ID].ability = 'cha';
    assert.equal(ability.defaultAction.getDC(), 14);
    pool.flags[MODULE_ID].variant = "Blood";
    assert.equal(ability.getRollData().powers.isNaturalKi, 1);
  });

  await t.test('Saving Throw (Power) adds its editable offset and conditional bonuses, retaining spell context and shared costs', async () => {
    const { ability, pool } = fixture();
    const action = ability.defaultAction;
    action.updateSource({ actionType: POWER_SAVE_ACTION, save: { ...action.save, dc: '2' } });
    assert.equal(pf1.config.itemActionTypes[POWER_SAVE_ACTION], 'Saving Throw (Power)');
    assert.equal(pf1.const.actionTypeToContext[POWER_SAVE_ACTION], 'sdamage');
    assert.equal(action.isSpell, true);
    assert.equal(action.hasSave, true);
    assert.equal(action.hasAttack, false);
    assert.equal(action._defaultDamageAbility, null);
    const label = { textContent: 'DC Formula' };
    const input = { value: '17', readOnly: false, closest: () => ({ querySelector: () => label }) };
    for (const actionType of [POWER_SAVE_ACTION, 'save', 'spellsave']) {
      label.textContent = 'DC Formula';
      Hooks.callAll('renderItemActionSheet', { item: ability, action: { actionType } }, [{ querySelector: () => input }]);
      assert.equal(input.value, '17');
      assert.equal(input.readOnly, false);
      assert.equal(label.textContent, actionType === POWER_SAVE_ACTION ? 'PF1.DCOffsetFormula' : 'DC Formula');
    }
    assert.equal(action.getDC(), 20);
    assert.equal(action.getDC({ ...action.getRollData(), dcBonus: 2 }), 22);
    const saved = action.toObject();
    assert.equal(saved.actionType, POWER_SAVE_ACTION);
    const restored = new ItemAction(saved, { parent: ability });
    assert.equal(restored.getDC(), 20);
    // Sheet rendering calls native getRollData after an action is saved/reloaded.
    for (let n = 0; n < 3; n++) assert.equal(restored.getRollData().dc, 20);
    if (libWrapperGuard) {
      assert.deepEqual(libWrapperGuard.errors, []);
      assert.deepEqual(libWrapperGuard.removals, []);
    }
    await ability.use({ skipDialog: true });
    assert.equal(poolValue(pool), 4);
    assert.equal(ability.posted, 1);
    action.actionType = 'save';
    assert.equal(action.isSpell, false);
    assert.equal(action.getDC(), 2);
    action.actionType = 'spellsave';
    assert.equal(action.isSpell, true);
    assert.equal(action._defaultDamageAbility, null);
    assert.equal(action.getDC(), 2);
  });

  await t.test("native insufficient charge checks block the action and message", async () => {
    const { ability, pool } = fixture({ cost: "7" });
    const result = await ability.use({ skipDialog: true });
    assert.equal(result.code, ERR_REQUIREMENT.INSUFFICIENT_CHARGES);
    assert.equal(poolValue(pool), 6);
    assert.equal(ability.posted, undefined);
  });

  await t.test("cancelling the native action dialog spends no points", async () => {
    const { ability, pool } = fixture();
    ability.cancelDialog = true;
    await ability.use({ skipDialog: false });
    assert.equal(poolValue(pool), 6);
    assert.equal(ability.posted, undefined);
  });

  await t.test("cancelling template placement spends no points", async () => {
    const { ability, pool } = fixture();
    ability.defaultAction.measureTemplate = { type: "circle", size: "10" };
    game.settings.get = (_, key) => key === "placeMeasureTemplateOnQuickRolls" || (key === "rollMode" ? "publicroll" : false);
    ability.cancelTemplate = true;
    await ability.use({ skipDialog: true });
    assert.equal(poolValue(pool), 6);
    assert.equal(ability.posted, undefined);
    game.settings.get = (_, key) => key === "rollMode" ? "publicroll" : false;
  });

  await t.test("other modules can veto native action use without losing points", async () => {
    const { ability, pool } = fixture();
    const veto = () => false;
    Hooks.on("pf1PreActionUse", veto);
    await ability.use({ skipDialog: true });
    assert.equal(poolValue(pool), 6);
    assert.equal(ability.posted, undefined);
    hooks.get("pf1PreActionUse").splice(hooks.get("pf1PreActionUse").indexOf(veto), 1);
  });

  await t.test("native action cost overrides, conditionals, and per-attack costs remain functional", async () => {
    const { ability, pool } = fixture({ cost: "1", actionCost: "2", value: 10 });
    ability.bonusCost = 1;
    ability.testAttacks = 2;
    ability.defaultAction.uses.perAttack = true;
    await ability.use({ skipDialog: true });
    assert.equal(poolValue(pool), 4);
  });

  await t.test("a zero-cost ability works at an empty pool", async () => {
    const { ability, pool } = fixture({ cost: "0", value: 0 });
    await ability.use({ skipDialog: true });
    assert.equal(poolValue(pool), 0);
    assert.equal(ability.posted, 1);
  });

  await t.test('action costs override every item cost policy while summaries retain the item cost', async () => {
    for (const cost of ['1', '4 or 6', '4 to 6', '5(+)', '1(-)', '0']) {
      for (const actionCost of ['2', '0', '@abilities.wis.mod - 2']) {
        const { ability, pool } = fixture({ cost, actionCost, value: 10 });
        const source = ability.toObject();
        // Old dialog values and the item's bounds must not constrain a fixed action cost.
        ability.dialogForm = { 'pps.pointsSpent': 99 };
        const result = await ability.use({ skipDialog: false });
        assert.equal(poolValue(pool), actionCost === '0' ? 10 : 8);
        assert.equal(ability.posted, 1);
        assert.equal(ability.getPowerCostLabel(), cost);
        const preview = powerSummaryData(ability, { rollData: result.shared.rollData, defaultChargeFormula: actionCost });
        assert.equal(preview.defaultChargeFormula, cost);
        assert.equal(preview.summary.showCost, cost !== '0');
        assert.deepEqual(ability.toObject(), source);
      }
    }
    const { ability, pool } = fixture({ cost: '5(+)', actionCost: '2', value: 1 });
    const result = await ability.use({ skipDialog: false });
    assert.equal(result.code, ERR_REQUIREMENT.INSUFFICIENT_CHARGES);
    assert.equal(poolValue(pool), 1);
    assert.equal(ability.posted, undefined);
  });

  await t.test('variable costs spend the confirmed amount, keep source items intact, and validate their bounds', async () => {
    for (const [cost, chosen, balance] of [['1 to 9', 5, 5], ['4 or 6', 6, 4], ['0 to 2', 0, 10]]) {
      const { ability, pool } = fixture({ cost, value: 10 });
      ability.dialogForm = { 'pps.pointsSpent': String(chosen) };
      const source = ability.toObject();
      const result = await ability.use({ skipDialog: false });
      assert.equal(poolValue(pool), balance);
      assert.equal(result.shared.rollData.powers.pointsSpent, chosen);
      assert.equal(Object.hasOwn(result.shared.rollData, 'powerSystem'), false);
      assert.equal(ability.posted, 1);
      assert.deepEqual(ability.toObject(), source);
    }
    const quick = fixture({ cost: '1 to 9', value: 10 });
    await quick.ability.use({ skipDialog: true });
    assert.equal(poolValue(quick.pool), 9);
    await quick.ability.use({ skipDialog: true, cost: 6 });
    assert.equal(poolValue(quick.pool), 3);
    const overridden = fixture({ cost: '1 to 9', actionCost: '0', value: 0 });
    await overridden.ability.use({ skipDialog: true, cost: 0 });
    assert.equal(poolValue(overridden.pool), 0);
    assert.equal(overridden.ability.posted, 1);
    for (const [cost, chosen] of [['1 to 9', 10], ['1 to 9', 0], ['4 or 6', 5], ['0 to 2', 0.5]]) {
      const { ability, pool } = fixture({ cost, value: 10 });
      ability.dialogForm = { 'pps.pointsSpent': chosen };
      await assert.rejects(ability.use({ skipDialog: false }), /Choose a power cost/);
      assert.equal(poolValue(pool), 10);
      assert.equal(ability.posted, undefined);
    }
    const empty = fixture({ cost: '0 to 2', value: 0 });
    empty.ability.dialogForm = { 'pps.pointsSpent': 0 };
    await empty.ability.use({ skipDialog: false });
    assert.equal(poolValue(empty.pool), 0);
    assert.equal(empty.ability.posted, 1);
    const insufficient = fixture({ cost: '1 to 9', value: 6 });
    insufficient.ability.dialogForm = { 'pps.pointsSpent': 9 };
    const result = await insufficient.ability.use({ skipDialog: false });
    assert.equal(result.code, ERR_REQUIREMENT.INSUFFICIENT_CHARGES);
    assert.equal(poolValue(insufficient.pool), 6);
    assert.equal(insufficient.ability.posted, undefined);
  });

  await t.test('inclusive bounds use integer selections, native affordability checks and action overrides', async () => {
    for (const [cost, chosen, expected] of [['5(+)', 5, 5], ['1(+)', 7, 3], ['10(-)', 10, 0], ['10(-)', 0, 10], ['0(+)', 3, 7], ['0(-)', 0, 10]]) {
      const { ability, pool } = fixture({ cost, value: 10 });
      ability.dialogForm = { 'pps.pointsSpent': chosen };
      await ability.use({ skipDialog: false });
      assert.equal(poolValue(pool), expected);
      assert.equal(ability.posted, 1);
      assert.equal(ability.getPowerCostLabel(), cost);
    }
    const quick = fixture({ cost: '2(+)', value: 6 });
    assert.equal(quick.ability.defaultAction.getChargeCostSync({ maximize: true }).total, 2);
    assert.equal(quick.ability.defaultAction.canUse, true);
    assert.equal(quick.ability.defaultAction.autoDeductCharges, true);
    await quick.ability.use({ skipDialog: true });
    assert.equal(poolValue(quick.pool), 4);
    await quick.ability.use({ skipDialog: true, cost: 3 });
    assert.equal(poolValue(quick.pool), 1);
    assert.equal(quick.ability.defaultAction.canUse, false);
    const overridden = fixture({ cost: '1', actionCost: '1(+)', value: 10 });
    overridden.ability.dialogForm = { 'pps.pointsSpent': 4 };
    await overridden.ability.use({ skipDialog: false });
    assert.equal(poolValue(overridden.pool), 6);
    const insufficient = fixture({ cost: '1(+)', value: 6 });
    insufficient.ability.dialogForm = { 'pps.pointsSpent': 7 };
    const result = await insufficient.ability.use({ skipDialog: false });
    assert.equal(result.code, ERR_REQUIREMENT.INSUFFICIENT_CHARGES);
    assert.equal(poolValue(insufficient.pool), 6);
    assert.equal(insufficient.ability.posted, undefined);
    for (const [cost, chosen] of [['5(+)', 4], ['10(-)', 11], ['10(-)', -1], ['1(+)', 2.5], ['9007199254740992(-)', 0]]) {
      const { ability, pool } = fixture({ cost, value: 10 });
      await assert.rejects(ability.use({ skipDialog: true, cost: chosen }), /Choose a power cost|bounds|whole numbers|Invalid value for cost override/);
      assert.equal(poolValue(pool), 10);
      assert.equal(ability.posted, undefined);
    }
  });

  await t.test('inclusive bounds retain conditional and per-attack spending and cancellation', async () => {
    const { ability, pool } = fixture({ cost: '1(+)', value: 10 });
    ability.testAttacks = 3;
    ability.bonusCost = 1;
    ability.defaultAction.uses.perAttack = true;
    ability.dialogForm = { 'pps.pointsSpent': 3, fullAttack: true };
    await ability.use({ skipDialog: false });
    assert.equal(poolValue(pool), 2);
    assert.equal(ability.posted, 1);
    const cancelled = fixture({ cost: '10(-)', value: 10 });
    cancelled.ability.cancelDialog = true;
    cancelled.ability.dialogForm = { 'pps.pointsSpent': 9 };
    await cancelled.ability.use({ skipDialog: false });
    assert.equal(poolValue(cancelled.pool), 10);
    assert.equal(cancelled.ability.posted, undefined);
  });

  await t.test('variable per-attack costs retain native conditionals, affordability filtering, single attacks and zero-cost attacks', async () => {
    for (const [chosen, bonus, available, fullAttack, expected] of [
      [3, 0, 10, true, 1], [3, 1, 10, true, 2], [3, 0, 7, true, 1], [3, 0, 10, false, 7], [0, 0, 0, true, 0],
    ]) {
      const { ability, pool } = fixture({ cost: '0 to 9', value: available });
      ability.testAttacks = 3;
      ability.bonusCost = bonus;
      ability.defaultAction.uses.perAttack = true;
      ability.dialogForm = { 'pps.pointsSpent': chosen, fullAttack };
      await ability.use({ skipDialog: false });
      assert.equal(poolValue(pool), expected);
      assert.equal(ability.posted, 1);
    }
  });

  await t.test('variable costs preserve cancellation and recheck limits after confirmation', async () => {
    for (const cancel of ['cancelDialog', 'cancelTemplate']) {
      const { ability, pool } = fixture({ cost: '1 to 9', value: 10 });
      ability[cancel] = true;
      ability.dialogForm = { 'pps.pointsSpent': 7 };
      if (cancel === 'cancelTemplate') {
        ability.defaultAction.measureTemplate = { type: 'circle', size: '10' };
        ability.dialogForm['measure-template'] = true;
      }
      await ability.use({ skipDialog: false });
      assert.equal(poolValue(pool), 10);
      assert.equal(ability.posted, undefined);
    }
    const { ability, pool } = fixture({ cost: '1 to 9', value: 10 });
    ability.dialogForm = { 'pps.pointsSpent': 7 };
    ability.beforeConfirmation = () => { ability.system.uses.autoDeductChargesCost = '1 to 4'; };
    await assert.rejects(ability.use({ skipDialog: false }), /Choose a power cost of 1 to 4/);
    assert.equal(poolValue(pool), 10);
    assert.equal(ability.posted, undefined);
  });

  await t.test('canonical and migrated formulas work through the native action pipeline without a legacy alias', async () => {
    for (const prefix of ['powers', 'powerSystem']) {
      const saved = { cost: `@${prefix}.value` };
      migratePowerReferences(saved);
      const { ability, pool } = fixture(saved);
      assert.equal(ability.getPowerCostLabel(), '6');
      const result = await ability.use({ skipDialog: true });
      assert.equal(result.shared.totalChargeCost, 6);
      assert.equal(poolValue(pool), 0);
      assert.equal(Object.hasOwn(result.shared.rollData, 'powerSystem'), false);
    }
  });

  await t.test('displayed costs use the supplied actor snapshot and preserve the saved formula', () => {
    const { ability, actor } = fixture({ cost: '@powers.value' });
    const snapshot = { powers: { value: 6 } };
    actor.getRollData = () => { throw new Error('Displaying a supplied snapshot must not request fresh actor data'); };
    assert.equal(ability.getPowerCostLabel(snapshot), '6');
    assert.equal(ability.system.uses.autoDeductChargesCost, '@powers.value');
    ability.system.uses.autoDeductChargesCost = '@item.enh + 1';
    ability.system.enh = 3;
    assert.equal(ability.getPowerCostLabel(snapshot), '4');
    ability.system.uses.autoDeductChargesCost = '4 or 6';
    assert.equal(ability.getPowerCostLabel(snapshot), '4 or 6');
  });

  await t.test('native chat data includes the shared Power preview for rolled cards and expanded summaries', async () => {
    const { ability } = fixture({ cost: '1 to 9', count: 2 });
    await ability.update({ 'system.description.value': '<p>Power body</p>' });
    Object.assign(ability.system, {
      technique: 'Storm Style', powerPool: 'naturalKi', powerPoolVariant: 'Blood', powerCategory: 'unique', awakening: '3rd',
      components: Object.fromEntries(['verbal', 'somatic', 'material', 'focus', 'proximity'].map(key => [key, { required: false }])),
    });
    ability.actions.get('action01').save.description = 'Alternate save';
    ability.actions.get('action01').uses.autoDeductChargesCost = '2';
    const original = globalThis.renderTemplate;
    globalThis.renderTemplate = async (_path, data) => `<div class="pps-ability-summary">${data.system.technique}; Cost ${data.defaultChargeFormula} ${data.summary.costResource}; ${data.summary.powerPool}; ${data.labels.savingThrow}</div>`;
    try {
      for (const chatcard of [false, true]) {
        const chat = await ability.getChatData({ chatcard, actionId: 'action01' });
        assert.match(chat.identifiedDescription, /pps-ability-summary/);
        assert.match(chat.identifiedDescription, /Storm Style; Cost 1 to 9 Blood; Natural Ki \(Blood\); Alternate save/);
        assert.match(chat.identifiedDescription, /Power body/);
        assert.equal(chat.description, chat.identifiedDescription);
      }
      assert.match(await ability.getDescription(), /Cost 1 to 9 Blood/);
      assert.doesNotMatch(await ability.getDescription({ header: false }), /pps-ability-summary/);
    } finally { globalThis.renderTemplate = original; }
  });

  await t.test("paid powers wait for their pool update before chat, while zero-cost powers skip that write", async () => {
    for (const cost of ['0', '1']) {
      const { ability, pool } = equipmentFixture();
      ability.system.uses.autoDeductChargesCost = cost;
      let release, started, writes = 0;
      const gate = new Promise(resolve => { release = resolve; });
      const updating = new Promise(resolve => { started = resolve; });
      const update = pool.update.bind(pool);
      pool.update = async data => { writes++; started(); await gate; return update(data); };
      const use = ability.use({ skipDialog: true });
      if (cost === '0') {
        await use;
        assert.equal(writes, 0);
        assert.equal(ability.posted, 1);
      } else {
        await updating;
        assert.equal(ability.posted, undefined);
        release();
        await use;
        assert.equal(writes, 1);
        assert.equal(poolValue(pool), 5);
        assert.equal(ability.posted, 1);
      }
    }
  });

  await t.test("selecting one of multiple native actions spends only that action's cost", async () => {
    const { ability, pool } = fixture({ count: 2 });
    ability.actions.get("action01").uses.autoDeductChargesCost = "3";
    await ability.use({ actionId: "action01", skipDialog: true });
    assert.equal(poolValue(pool), 3);
    assert.equal(ability.posted, 1);
  });

  await t.test("cancelling native multi-action selection spends no points", async () => {
    const { ability, pool } = fixture({ count: 2 });
    await ability.use({ skipDialog: false });
    assert.equal(poolValue(pool), 6);
    assert.equal(ability.posted, undefined);
  });

  await t.test("native Passive activation retains its actions while PF1's Disabled setting prevents activation", async () => {
    const { ability, pool } = fixture({ passive: true });
    assert.equal(ability.defaultAction.activation.type, 'passive');
    assert.equal(ability.isPassive, undefined);
    await ability.defaultAction.use({ skipDialog: true });
    assert.equal(poolValue(pool), 4);
    assert.equal(ability.posted, 1);
    ability.system.disabled = true;
    await ability.defaultAction.use({ skipDialog: true });
    assert.equal(poolValue(pool), 4);
    assert.equal(ability.posted, 1);
  });

  await t.test("native activation types work without a Power Function classification", async () => {
    const { ability, pool } = fixture({ count: 2 });
    ability.system.function = 'passive'; // A stale legacy field cannot override the native action.
    assert.equal(ability.isPassive, undefined);
    await ability.defaultAction.update({ 'activation.type': 'passive' });
    assert.equal(ability.defaultAction.activation.type, 'passive');
    assert.equal(powerSummaryData(ability).summary.function, undefined);
    await ability.defaultAction.use({ skipDialog: true });
    assert.equal(poolValue(pool), 4);
    assert.equal(ability.posted, 1);
    // An active alternate action retains its own native activation and resource cost.
    await ability.actions.get('action01').use({ skipDialog: true });
    assert.equal(poolValue(pool), 2);
    await ability.defaultAction.update({ 'activation.type': 'swift' });
    assert.equal(ability.defaultAction.activation.type, 'swift');
    await ability.defaultAction.use({ skipDialog: true });
    assert.equal(poolValue(pool), 0);
  });

  function equipmentFixture() {
    const fixtureData = fixture();
    class Weapon extends ItemPF {
      get isPhysical() { return true; }
      get isProficient() { return this.system.proficient; }
      getProficiency() { return this.isProficient; }
      get isBroken() { return this.system.broken; }
    }
    const weapon = new Weapon({ id: 'weapon', name: 'Silver Blade', type: 'weapon', system: {
      subType: 'martial', weaponSubtype: '1h', held: '2h', enh: 3, masterwork: true, proficient: false,
      baseTypes: ['longsword'], properties: { fin: true }, weaponGroups: { total: new Set(['heavyBlades']) },
      material: { base: { value: 'steel' }, normal: { value: 'silver' }, addon: ['alchemical'] },
      alignments: ['good'], broken: false, quantity: 1, equipped: true,
      actions: [{ ...fixtureData.ability.defaultAction.toObject(true, false), _id: 'weaponAction', name: 'Weapon Attack' }],
      uses: { per: 'charges', value: 9, autoDeductChargesCost: '2' }, flags: { boolean: {} },
    } }, { parent: fixtureData.actor });
    for (const data of weapon.system.actions) weapon.actions.set(data._id, new ItemAction(data, { parent: weapon }));
    weapon.executeScriptCalls = async category => category === 'use' ? weapon.scriptResult ?? {} : {};
    fixtureData.actor.items.set(weapon.id, weapon);
    fixtureData.ability.system.linkedEquipmentId = weapon.id;
    fixtureData.ability._prepareDependentData(true);
    return { ...fixtureData, weapon };
  }

  function conditional(ability, id, modifiers) {
    ability.defaultAction.conditionals ??= new Collection();
    ability.defaultAction.conditionals.set(id, { name: id, modifiers: new Collection(modifiers.map((modifier, index) => [String(index),
      new ItemConditionalModifier({ _id: String(index), target: 'charges', formula: '1', ...modifier }),
    ])) });
  }

  await t.test('linked equipment actions choose their own charges or the actor pool without changing charge links', async () => {
    const { ability, weapon, pool } = equipmentFixture();
    const action = weapon.defaultAction;
    action.powerChargeSource = 'pool';
    weapon.system.uses.per = 'day';
    weapon.system.uses.value = 0;
    pool.system.uses.value = 3;
    assert.equal(action.canUse, true);
    const result = await weapon.use({ skipDialog: true });
    assert.equal(weapon.charges, 0);
    assert.equal(poolValue(pool), 1);
    assert.equal(result.shared.powerPoolChargeCost, 2);
    assert.equal(ability.links.charges, pool);
    assert.equal(weapon.links.charges, undefined);
    assert.equal(weapon.posted, 1);
    assert.equal(action.canUse, false);
    const refused = await weapon.use({ skipDialog: true });
    assert.equal(refused.code, ERR_REQUIREMENT.INSUFFICIENT_CHARGES);
    assert.equal(poolValue(pool), 1);
    action.powerChargeSource = 'item';
    pool.system.uses.value = 0;
    weapon.system.uses.value = 3;
    await weapon.use({ skipDialog: true });
    assert.equal(poolValue(pool), 0);
    assert.equal(weapon.charges, 1);
  });

  await t.test('literal equipment pool costs avoid full action roll data while formulas retain their context', async () => {
    const { weapon } = equipmentFixture();
    const action = weapon.defaultAction;
    action.powerChargeSource = 'pool';
    const original = action.getRollData.bind(action);
    let reads = 0;
    action.getRollData = (...args) => { reads++; return original(...args); };
    for (let i = 0; i < 100; i++) assert.equal(action.canUse, true);
    assert.equal((await action.getChargeCost()).total, 2);
    assert.equal(reads, 0);
    action.uses.autoDeductChargesCost = '@abilities.wis.mod';
    assert.equal(action.getChargeCostSync().total, 4);
    assert.equal((await action.getChargeCost()).total, 4);
    assert.equal(reads, 2);
    assert.equal(action.getChargeCostSync({ rollData: { abilities: { wis: { mod: 3 } } } }).total, 3);
    assert.equal(reads, 2);
    action.powerChargeSource = 'item';
    action.uses.autoDeductChargesCost = '2';
    assert.equal(action.getChargeCostSync().total, 2);
    assert.equal(reads, 3);
  });

  await t.test('selected equipment conditionals spend the chosen resource while native charge modifiers follow the action source', async () => {
    for (const source of ['item', 'pool']) {
      const { weapon, pool } = equipmentFixture();
      weapon.defaultAction.powerChargeSource = source;
      conditional(weapon, 'bonus', [
        { formula: '1', subTarget: '' },
        { formula: '2', subTarget: 'pps-item' },
        { formula: '1', subTarget: 'pps-pool' },
        { formula: '2', target: 'dc' },
      ]);
      conditional(weapon, 'unused', [{ formula: '999', subTarget: 'pps-pool' }]);
      weapon.selectedConditionals = ['bonus'];
      const result = await weapon.use({ skipDialog: true });
      assert.equal(poolValue(pool), source === 'item' ? 5 : 2);
      assert.equal(weapon.charges, source === 'item' ? 4 : 7);
      assert.equal(result.shared.rollData.dcBonus, 2);
      assert.equal(result.shared.rollData.conditionals.bonus[2], 1);
      assert.equal(weapon.posted, 1);
    }
    const { weapon, pool } = equipmentFixture();
    conditional(weapon, 'unselected', [{ formula: '1', subTarget: 'pps-pool' }]);
    await weapon.use({ skipDialog: true });
    assert.equal(poolValue(pool), 6);
    assert.equal(weapon.charges, 7);
  });

  await t.test('equipment without limited uses can spend pool points, including conditional-only and single-use items', async () => {
    for (const mode of ['action', 'conditional', 'single']) {
      const { weapon, pool } = equipmentFixture();
      weapon.system.uses.per = mode === 'single' ? 'single' : '';
      if (mode === 'conditional') {
        conditional(weapon, 'use', [{ subTarget: 'pps-pool' }]);
        weapon.selectedConditionals = ['use'];
      } else {
        weapon.defaultAction.powerChargeSource = 'pool';
        weapon.defaultAction.uses.autoDeductChargesCost = '4';
      }
      await weapon.use({ skipDialog: true });
      assert.equal(poolValue(pool), mode === 'conditional' ? 5 : 2);
      assert.equal(weapon.system.uses.value, 9);
      assert.equal(weapon.system.quantity, 1);
      assert.equal(weapon.posted, 1);
    }
  });

  await t.test('combined item and pool budgets limit equipment per-attack costs', async () => {
    for (const [source, points, uses, expectedAttacks, expectedPool, expectedUses] of [
      ['item', 2, 6, 2, 0, 2], ['item', 9, 2, 1, 8, 0], ['pool', 5, 0, 2, 1, 0],
    ]) {
      const { weapon, pool } = equipmentFixture();
      weapon.testAttacks = 4;
      weapon.defaultAction.uses.perAttack = true;
      weapon.defaultAction.powerChargeSource = source;
      pool.system.uses.value = points;
      weapon.system.uses.value = uses;
      if (source === 'item') {
        conditional(weapon, 'use', [{ subTarget: 'pps-pool' }]);
        weapon.selectedConditionals = ['use'];
      }
      const result = await weapon.use({ skipDialog: true });
      assert.equal(result.shared.attacks.length, expectedAttacks);
      assert.equal(poolValue(pool), expectedPool);
      assert.equal(weapon.charges, expectedUses);
    }
  });

  await t.test('equipment rolls preserve both resources on dialog/template cancellation, vetoes and rejected scripts', async () => {
    for (const cancellation of ['cancelDialog', 'cancelTemplate', 'hook', 'script']) {
      const { weapon, pool } = equipmentFixture();
      conditional(weapon, 'use', [{ subTarget: 'pps-pool' }]);
      weapon.selectedConditionals = ['use'];
      weapon[cancellation] = true;
      const veto = use => use.item === weapon ? false : undefined;
      if (cancellation === 'hook') Hooks.on('pf1PreActionUse', veto);
      if (cancellation === 'script') weapon.scriptResult = { reject: true };
      if (cancellation === 'cancelTemplate') {
        weapon.defaultAction.measureTemplate = { type: 'circle', size: '10' };
        weapon.dialogForm = { 'measure-template': true };
      }
      try { await weapon.use({ skipDialog: false }); }
      finally { if (cancellation === 'hook') hooks.get('pf1PreActionUse').splice(hooks.get('pf1PreActionUse').indexOf(veto), 1); }
      assert.equal(poolValue(pool), 6, cancellation);
      assert.equal(weapon.charges, 9, cancellation);
      assert.equal(weapon.posted, undefined, cancellation);
    }
  });

  await t.test('equipment pool costs reject missing/exhausted pools, invalid costs and post-dialog depletion', async () => {
    for (const problem of ['empty', 'missing', 'unlimited', 'negative', 'fractional', 'invalid', 'changed']) {
      const { actor, weapon, pool } = equipmentFixture();
      conditional(weapon, 'use', [{ formula: problem === 'negative' ? '-1' : problem === 'fractional' ? '0.5' : problem === 'invalid' ? '@missing.cost' : '1', subTarget: 'pps-pool' },
        ...(problem === 'unlimited' ? [{ formula: '1', subTarget: 'pps-item' }] : []),
      ]);
      weapon.selectedConditionals = ['use'];
      if (problem === 'empty') pool.system.uses.value = 0;
      if (problem === 'missing') actor.items.delete(pool.id);
      if (problem === 'unlimited') weapon.system.uses.per = '';
      if (problem === 'changed') weapon.executeScriptCalls = async () => { pool.system.uses.value = 0; return {}; };
      await weapon.use({ skipDialog: true });
      assert.equal(weapon.system.uses.value, 9, problem);
      assert.equal(weapon.posted, undefined, problem);
      assert.equal(pool.system.uses.value, ['empty', 'changed'].includes(problem) ? 0 : 6, problem);
    }
  });

  await t.test('equipment already linked to the pool uses a combined native charge budget', async () => {
    const { weapon, pool } = equipmentFixture();
    pool.links = {};
    Object.defineProperty(pool, 'charges', Object.getOwnPropertyDescriptor(ItemPF.prototype, 'charges'));
    pool.addCharges = ItemPF.prototype.addCharges.bind(pool);
    weapon.links.charges = pool;
    conditional(weapon, 'use', [{ formula: '2', subTarget: 'pps-pool' }]);
    weapon.selectedConditionals = ['use'];
    const result = await weapon.use({ skipDialog: true });
    assert.equal(poolValue(pool), 2);
    assert.equal(result.shared.totalChargeCost, 4);
    const refused = await weapon.use({ skipDialog: true });
    assert.equal(refused.code, ERR_REQUIREMENT.INSUFFICIENT_CHARGES);
    assert.equal(poolValue(pool), 2);
  });

  await t.test('equipment daily recovery and per-action resource choices retain native persistence', async () => {
    const { weapon } = equipmentFixture();
    weapon.system.uses = { per: 'day', value: 0, max: 3, rechargeFormula: '3' };
    const update = await weapon._rechargeUses({ period: 'day', exact: true });
    assert.equal(update.system.uses.value, 3);
    const source = weapon.defaultAction.toObject(true, false);
    source.powerChargeSource = 'pool';
    const recreated = new ItemAction(source, { parent: weapon });
    assert.equal(recreated.toObject().powerChargeSource, 'pool');
    recreated._source.powerChargeSource = 'item';
    assert.equal(recreated.toObject().powerChargeSource, undefined);
    recreated._source.powerChargeSource = 'equipment';
    assert.equal(recreated.toObject().powerChargeSource, undefined);
  });

  await t.test('selecting different equipment actions spends only the selected action resource', async () => {
    const { weapon, pool } = equipmentFixture();
    const source = weapon.defaultAction.toObject(true, false);
    source._id = 'poolAction';
    source.powerChargeSource = 'pool';
    source.uses.autoDeductChargesCost = '3';
    weapon.system.actions.push(source);
    weapon.actions.set(source._id, new ItemAction(source, { parent: weapon }));
    await weapon.actions.get('poolAction').use({ skipDialog: true });
    assert.equal(poolValue(pool), 3);
    assert.equal(weapon.charges, 9);
    await weapon.actions.get('weaponAction').use({ skipDialog: true });
    assert.equal(poolValue(pool), 3);
    assert.equal(weapon.charges, 7);
  });

  await t.test('conditional resource choices are on equipment and Power actions keep their ordinary pool cost', async () => {
    const { weapon, ability, pool } = equipmentFixture();
    pf1.config.conditionalTargets = Object.fromEntries(['attack', 'damage', 'effect', 'misc', 'critMult', 'size'].map(key => [key, { _label: key }]));
    const targets = weapon.defaultAction.getConditionalTargets();
    assert.deepEqual(targets.charges.choices, { '': '', 'pps-item': 'Item Charges', 'pps-pool': 'Power Pool' });
    assert.equal(targets.charges.simple, false);
    assert.equal(ability.defaultAction.getConditionalTargets().charges.simple, true);
    weapon.system.uses.per = '';
    assert.equal(weapon.defaultAction.getConditionalTargets().charges.choices['pps-pool'], 'Power Pool');
    for (const subTarget of ['pps-pool', 'pps-item']) {
      const mod = new ItemConditionalModifier({ _id: 'mod', target: 'charges', subTarget, formula: '1' });
      assert.equal(mod.toObject().subTarget, subTarget);
      assert.equal(mod.partID, 'charges.' + subTarget);
    }
    const prior = foundry.data;
    try {
      foundry.data = { fields: new Proxy({}, { get: () => class { constructor(...args) { this.args = args; } } }) };
      assert.deepEqual(ItemAction.defineSchema().powerChargeSource.args[0].choices, ['item', 'pool', 'equipment']);
    } finally { foundry.data = prior; }
    ability.defaultAction.powerChargeSource = 'equipment';
    ability.system.powerPool = 'naturalKi';
    assert.equal(powerSummaryData(ability).summary.powerPool, 'Natural Ki');
    await ability.use({ skipDialog: true });
    assert.equal(poolValue(pool), 4);
    assert.equal(weapon.system.uses.value, 9);
  });

  await t.test('concurrent equipment uses share the pool budget and only the accepted use spends item charges', async () => {
    const { weapon, pool } = equipmentFixture();
    pool.system.uses.value = 1;
    conditional(weapon, 'use', [{ subTarget: 'pps-pool' }]);
    weapon.selectedConditionals = ['use'];
    await Promise.all([weapon.use({ skipDialog: true }), weapon.use({ skipDialog: true })]);
    assert.equal(poolValue(pool), 0);
    assert.equal(weapon.charges, 7);
    assert.equal(weapon.posted, 1);
  });

  await t.test("linked equipment supplies native enhancement, materials, proficiency and metadata without replacing actions or costs", () => {
    const { ability, weapon, pool } = equipmentFixture();
    assert.equal(ability.linkedEquipment, weapon);
    assert.equal(ability.defaultAction.name, 'Action 0');
    assert.equal(ability.defaultAction.enhancementBonus, 3);
    assert.equal(ability.normalMaterial, 'silver');
    assert.equal(ability.baseMaterial, 'steel');
    assert.deepEqual([...ability.addonMaterial], ['alchemical']);
    assert.equal(ability.getProficiency(), false);
    assert.equal(ability.system.weapon.category, 'martial');
    assert.equal(ability.system.properties.fin, true);
    assert.deepEqual(ability.system.baseTypes, ['longsword']);
    assert.equal(ability.getRollData().item.enh, 3);
    assert.equal(ability._source.system.enh, undefined);
    assert.equal(ability.system.uses.autoDeductChargesCost, '2');
    assert.equal(ability.links.charges, pool);
    pf1.config.bonusTypes = {};
    pf1.const = { actionTypeToContext: {} };
    ability.getContextChanges = () => [];
    ability.defaultAction.conditionals = [];
    assert.equal(ability.defaultAction.allDamageSources.find(source => source.type === 'enh').value, 3);
    weapon.system.enh = 5;
    weapon.system.broken = true;
    ability._prepareDependentData(false);
    assert.equal(ability.defaultAction.enhancementBonus, 5);
    assert.equal(ability.isBroken, true);
    assert.equal(ability.defaultAction.allDamageSources.find(source => source.value === -2).flavor, 'PF1.Broken');
  });

  await t.test("unlinking or losing equipment clears inherited fields, preserves native parents, and never uses another actor's item", async () => {
    const { ability, actor, weapon, pool } = equipmentFixture();
    ability.system.linkedEquipmentId = '';
    ability._prepareDependentData(false);
    assert.equal(ability.system.enh, undefined);
    assert.equal(ability.links.parent, undefined);
    const nativeParent = { id: 'parent' };
    ability.links.parent = nativeParent;
    ability.system.linkedEquipmentId = weapon.id;
    ability._prepareDependentData(false);
    assert.equal(ability.links.parent, weapon);
    actor.items.delete(weapon.id);
    ability._prepareDependentData(false);
    assert.equal(ability.system.properties, undefined);
    assert.equal(ability.links.parent, nativeParent);
    assert.equal(ability.linkedEquipment, null);
    assert.equal(ability.canUse, false);
    await ability.use({ skipDialog: true });
    await ability.defaultAction.use({ skipDialog: true });
    assert.equal(poolValue(pool), 6);
    assert.equal(ability.posted, undefined);
  });

  await t.test("Roll Bonuses' native item, weapon type and weapon group targets recognize linked equipment", { skip: !rollBonusesAvailable }, async () => {
    const { ability, actor, weapon } = equipmentFixture();
    const { BaseTarget } = await nativeModule('base-target.mjs', { BaseSource: class { static get key() { return `${this.sourceBaseType}_${this.sourceKey}`; } } }, 'roll-bonuses');
    const dependencies = { BaseTarget, MODULE_NAME: 'ckl-roll-bonuses', truthiness: Boolean, api: {}, intersects: (a, b) => [...a].some(value => b.includes(value)) };
    const { SpecificItemTarget } = await nativeModule('specific-item-target.mjs', dependencies, 'roll-bonuses');
    const { WeaponTypeTarget } = await nativeModule('weapon-type-target.mjs', dependencies, 'roll-bonuses');
    const { WeaponGroupTarget } = await nativeModule('weapon-group-target.mjs', dependencies, 'roll-bonuses');
    const buff = { id: 'buff', getFlag: (_, key) => ({ target_item: [weapon.id], 'target_weapon-type': ['longsword'], 'target_weapon-group': ['heavyBlades'] })[key] };
    actor.itemFlags = { boolean: {
      target_item: { sources: [buff] }, 'target_weapon-type': { sources: [buff] }, 'target_weapon-group': { sources: [buff] },
    } };
    assert.deepEqual(SpecificItemTarget.getSourcesFor(ability), [buff]);
    assert.deepEqual(WeaponTypeTarget.getSourcesFor(ability), [buff]);
    assert.deepEqual(WeaponGroupTarget.getSourcesFor(ability), [buff]);
    actor.itemFlags.boolean.target_item.sources = [];
    assert.deepEqual(SpecificItemTarget.getSourcesFor(ability), []);
  });

  await t.test("power model migration preserves legacy values and clears only auto-filled Power DC formulas", () => {
    foundry.data = { fields: {} };
    foundry.abstract = { TypeDataModel: class { static migrateData(source) { return source; } } };
    const Model = createAbilityModel();
    const legacy = {
      awakening: 'Blood Awakening', prerequisites: 'Monk level 10', function: 'passive',
      actions: [{ activation: { type: 'standard', cost: 1 } }, { activation: { type: 'swift', cost: 1 } }],
    };
    Model.migrateData(legacy);
    assert.equal(legacy.awakening, '1st');
    assert.equal(legacy.prerequisites, 'Monk level 10\nAwakening: Blood Awakening');
    assert.equal(legacy.actions[0].activation.type, 'standard');
    assert.equal(legacy.actions[1].activation.type, 'swift');
    assert.equal(legacy.function, undefined);
    legacy.actions[0].activation.type = 'standard';
    Model.migrateData(legacy);
    assert.equal(legacy.actions[0].activation.type, 'standard');
    assert.equal(legacy.prerequisites.split('Awakening:').length, 2);
    legacy.awakening = 'Blood Awakening';
    Model.migrateData(legacy);
    assert.equal(legacy.prerequisites.split('Awakening:').length, 2);
    assert.equal(Model.migrateData({ awakening: ' 4TH ' }).awakening, '4th');
    assert.deepEqual(Model.migrateData({ awakening: 'None' }), { awakening: 'none' });
    assert.equal(Model.migrateData({ awakening: 'none' }).awakening, 'none');
    assert.deepEqual(Model.migrateData({ powerCategory: 'esoteric', cooldown: { value: 2, per: 'charges' } }), {
      powerCategory: 'esoteric', cooldown: { value: 2, per: 'day', atWill: false },
    });
    assert.equal(Model.migrateData({ powerCategory: 'common', cooldown: { value: 2 } }).cooldown.atWill, true);
    for (let tier = 1; tier <= 6; tier++) {
      const data = Model.migrateData({ awakening: String(tier) });
      assert.equal(data.awakening, ['1st', '2nd', '3rd', '4th', '5th', '6th'][tier - 1]);
      assert.equal(data.prerequisites, undefined);
    }
    const saves = { actions: [
      { actionType: POWER_SAVE_ACTION, save: { dc: '@powerSystem.dc' } },
      { actionType: POWER_SAVE_ACTION, save: { dc: '2' } },
      { actionType: 'save', save: { dc: '17' } },
      { actionType: 'spellsave', save: { dc: '@powerSystem.dc' } },
    ] };
    Model.migrateData(saves);
    assert.deepEqual(saves.actions.map(action => action.save.dc), ['', '2', '17', '@powers.dc']);
    const misplaced = { actions: [{ powerChargeSource: 'equipment', conditionals: [{ modifiers: [
      { target: 'charges', subTarget: 'pps-pool', formula: '2' },
      { target: 'charges', subTarget: 'pps-equipment', formula: '1' },
      { target: 'attack', subTarget: 'allAttack', formula: '3' },
    ] }] }] };
    Model.migrateData(misplaced);
    assert.equal(misplaced.actions[0].powerChargeSource, undefined);
    assert.deepEqual(misplaced.actions[0].conditionals[0].modifiers.map(modifier => modifier.subTarget), [undefined, undefined, 'allAttack']);
    assert.deepEqual(misplaced.actions[0].conditionals[0].modifiers.map(modifier => modifier.formula), ['2', '1', '3']);
  });

  await t.test('partial item updates and native action saves preserve Awakening and limited-use settings', async () => {
    foundry.data = { fields: {} };
    foundry.abstract = { TypeDataModel: class { static migrateData(source) { return source; } } };
    const Model = createAbilityModel();
    for (const patch of [{}, { prerequisites: 'Monk level 10' }, { cooldown: { value: 2 } }, { cooldown: { max: 4 } }]) {
      const before = clone(patch);
      assert.deepEqual(Model.migrateData(patch), before, 'Migration must not add unrelated defaults to a partial update');
    }
    for (const awakening of ['none', '1st', '2nd', '3rd', '4th', '5th', '6th']) {
      const { ability } = fixture({ limited: true, uses: 3, prepared: 3, category: 'esoteric' });
      await ability.update({ 'system.awakening': awakening, 'system.prerequisites': 'Monk level 10' });
      const update = ability.update.bind(ability);
      const patches = [];
      // Apply system migration to the actual partial payload PF1's ItemAction.update sends.
      ability.update = async (changes, options) => {
        const expanded = foundry.utils.expandObject(changes);
        if (expanded.system) Model.migrateData(expanded.system);
        patches.push(clone(expanded));
        return update(expanded, options);
      };
      await ability.defaultAction.update({ 'activation.type': 'swift' });
      await ability.defaultAction.update({ 'uses.autoDeductChargesCost': '3' });
      assert.ok(patches.every(patch => !Object.hasOwn(patch.system, 'awakening')));
      await ability.update({ 'system.cooldown.value': 2 });
      assert.equal(ability.system.awakening, awakening);
      assert.equal(ability.toObject().system.awakening, awakening);
      assert.equal(ability.system.prerequisites, 'Monk level 10');
      assert.equal(ability.system.cooldown.atWill, false);
      assert.equal(ability.toObject().system.cooldown.atWill, false);
      assert.equal(ability.system.cooldown.value, 2);
      assert.equal(ability.toObject().system.actions[0].activation.type, 'swift');
      assert.equal(ability.toObject().system.actions[0].uses.autoDeductChargesCost, '3');
    }
  });

  await t.test("unowned and unconfigured abilities cannot activate", async () => {
    const { ability, actor, pool } = fixture();
    actor.isOwner = false;
    await ability.use({ skipDialog: true });
    assert.equal(poolValue(pool), 6);
    actor.isOwner = true;
    actor.items.delete("pool");
    await ability.use({ skipDialog: true });
    assert.equal(ability.posted, undefined);
  });

  await t.test("invalid default and action costs cannot become free uses", async () => {
    for (const cost of ["-1", "1 - 9", "0.5", "@missing.cost"]) {
      const { ability, pool } = fixture({ cost });
      await assert.rejects(ability.use({ skipDialog: true }));
      assert.equal(poolValue(pool), 6);
    }
    const { ability, pool } = fixture({ actionCost: "@missing.cost" });
    await ability.use({ skipDialog: true });
    assert.equal(poolValue(pool), 6);
    assert.equal(ability.posted, undefined);
  });

  await t.test("PF1 rest does not recharge the same pool once per ability", async () => {
    const { ability, pool } = fixture();
    assert.equal(await ability._rechargeUses({ period: "day" }), undefined);
    pool.system.uses = { value: 2, max: 10, per: "day", rechargeFormula: "@item.uses.value + 3" };
    const update = await ItemPF.prototype._rechargeUses.call({
      system: pool.system, links: {}, getRollData: () => ({ ...pool.actor.getRollData(), item: pool.system }),
    }, { period: "day", exact: true });
    assert.equal(update.system.uses.value, 5);
  });

  await t.test("native action saves keep concentration and dismissible flags with no duration unit", async () => {
    for (const flag of ["concentration", "dismiss"]) {
      const { ability } = fixture();
      const action = ability.defaultAction;
      await action.update({ [`duration.${flag}`]: true });
      const saved = ability._source.system.actions[0];
      assert.equal(saved.duration[flag], true);
      const reloaded = new ItemAction(saved, { parent: ability });
      assert.equal(reloaded.toObject().duration[flag], true);
      await action.update({ [`duration.${flag}`]: false });
      assert.equal(ability._source.system.actions[0].duration?.[flag] ?? false, false);
    }
  });

  await t.test("duration serialization leaves native features and spells on the native path", () => {
    for (const type of ["feat", "spell"]) {
      const action = new ItemAction({ _id: "foreign", duration: { dismiss: true, concentration: true } }, { parent: { type } });
      assert.equal(action.toObject().duration, undefined);
      assert.equal(action.toObject(true, false).duration.dismiss, true);
    }
  });

  await t.test("power labels use native duration modifiers and a save description while retaining the roll DC", async () => {
    const { ability } = fixture();
    ability.system.components = { verbal: { required: true }, proximity: { required: true } };
    ability.system.classifications = ["offense", "control"];
    ability.defaultAction.updateSource({
      range: { units: "touch" }, target: { value: "One creature" }, area: "10-foot burst",
      duration: { units: "round", value: "2", concentration: true, dismiss: true },
      save: { type: "ref", dc: "@powers.dc", description: "Reflex half" },
    });
    await ability.defaultAction.update({ effect: 'A sphere of wind' });
    const labels = ability.getLabels();
    assert.equal(labels.effect, 'A sphere of wind');
    assert.equal(ability._source.system.actions[0].effect, 'A sphere of wind');
    assert.equal(labels.components, "V P");
    assert.equal(labels.classification, "Offense, Control");
    assert.equal(labels.classificationShort, "O C");
    assert.equal(labels.activation, "Standard");
    assert.equal(labels.range, "Touch");
    assert.equal(labels.targets, "One creature");
    assert.equal(labels.area, "10-foot burst");
    assert.match(labels.duration, /concentration, up to 2 rounds/);
    assert.match(labels.duration, /\(D\)/);
    assert.equal(labels.savingThrow, "Reflex half");
    assert.equal(labels.save, "DC 18");
    ability.defaultAction.save.type = "";
    assert.equal(ability.getLabels().savingThrow, 'None');
    ability.defaultAction.save.type = 'ref';
    ability.defaultAction.save.description = '';
    assert.equal(ability.getLabels().savingThrow, 'Reflex', 'A configured save retains its type when no description is entered');
    ability.defaultAction.target.value = '';
    assert.equal(ability.getLabels().targets, undefined, 'Empty native targets remain hidden');
    assert.equal(powerSummaryData(ability).summary.showSavingThrow, true);
    ability.defaultAction.range.units = 'personal';
    assert.equal(powerSummaryData(ability).summary.showSavingThrow, false, 'Personal range follows the native spell header');
    const noAction = fixture({ count: 0 }).ability;
    assert.equal(noAction.getLabels().savingThrow, 'None', 'A power with no actions still has a readable save label');
    assert.equal(noAction.getLabels().targets, undefined);
    const multiple = fixture({ count: 2 }).ability;
    multiple.defaultAction.updateSource({ range: { units: 'personal' } });
    const secondAction = multiple.actions.get('action01');
    secondAction.updateSource({ range: { units: 'touch' }, target: { value: 'One ally' } });
    const second = powerSummaryData(multiple, { rollData: secondAction.getRollData() });
    assert.equal(second.summary.showSavingThrow, true, 'Selected-action previews use that action\'s range');
    assert.equal(second.labels.targets, 'One ally');
    await ability.update({ 'system.abilityType': 'na' });
    assert.equal(ability.getLabels().abilityTypeLong, 'Natural');
    assert.equal(ability.getLabels().abilityType, 'Na');
    assert.equal(powerSummaryData(ability).summary.type, 'Natural (Na)');
    assert.equal(ability.toObject().system.abilityType, 'na');
  });

  await t.test("power descriptors use PF1's standard and custom trait preparation", () => {
    const { ability } = fixture();
    pf1.config.spellDescriptors = { fire: 'Fire', mindAffecting: 'Mind-Affecting' };
    Set.prototype.map ??= function (fn) { return [...this].map(fn); };
    ability.system.descriptors = ['fire', 'mindAffecting', 'Custom descriptor'];
    ability._prepareTraits();
    assert.ok(ability.system.descriptors.total.has('fire'));
    assert.ok(ability.system.descriptors.standard.has('mindAffecting'));
    assert.ok(ability.system.descriptors.custom.has('Custom descriptor'));
    assert.equal(ability.getLabels().descriptors, 'Fire, Mind-Affecting, Custom descriptor');
  });

  await t.test('native PF1 quickbar accepts powers independently of Combat and retains normal uses and enabled-state behavior', async () => {
    const { ActorPF } = await nativeModule('module/documents/actor/actor-pf.mjs', { ActorBasePF: class {} });
    const { actor, ability } = fixture({ cost: '2', value: 6 });
    const quickActions = () => ActorPF.prototype.getQuickActions.call(actor);
    assert.deepEqual(quickActions(), []);
    await ability.update({ 'system.showInCombat': true });
    assert.deepEqual(quickActions(), [], 'Combat alone does not enable Quickbar');
    await ability.update({ 'system.showInQuickbar': true, 'system.showInCombat': false });
    const [entry] = quickActions();
    assert.equal(quickActions().length, 1);
    assert.equal(entry.item, ability);
    assert.equal(entry.type, ABILITY_TYPE);
    assert.equal(entry.uses, 3);
    assert.equal(entry.max, 5);
    assert.equal(ability.toObject().system.showInQuickbar, true);
    assert.equal(ability.toObject().system.showInCombat, false);
    await ability.update({ 'system.disabled': true });
    assert.deepEqual(quickActions(), [], 'Disabled powers follow PF1 quickbar visibility');
    await ability.update({ 'system.disabled': false, 'system.showInQuickbar': false });
    assert.deepEqual(quickActions(), []);
  });

  await t.test("native PF1 rest commits daily resets and generation in one Item update and respects disabled recovery", async () => {
    const { ActorPF } = await nativeModule('module/documents/actor/actor-pf.mjs', { ActorBasePF: class {} });
    const { actor, pool } = fixture({ value: 8 });
    pool.flags[MODULE_ID].reset = [{ id: 'reset', timing: 'day', operation: 'set', formula: '1' }];
    pool.flags[MODULE_ID].generation = [{ id: 'daily', timing: 'day', operation: 'add', formula: '3' }];
    actor.resetSpellbookUsage = async () => ({});
    actor.rechargeItems = async () => [{ _id: pool.id, system: { uses: { value: 10 } } }];
    let commits = 0;
    actor.updateEmbeddedDocuments = async (_, updates) => {
      commits++;
      assert.equal(updates.filter(update => update._id === pool.id).length, 1);
      for (const update of updates) mergeObject(actor.items.get(update._id), update);
    };
    await ActorPF.prototype.performRest.call(actor, { restoreHealth: false, restoreDailyUses: true });
    assert.equal(poolValue(pool), 4);
    assert.equal(commits, 1);
    await ActorPF.prototype.performRest.call(actor, { restoreHealth: false, restoreDailyUses: false });
    assert.equal(poolValue(pool), 4);
    assert.equal(commits, 1);
    pool.flags[MODULE_ID].generation[0].formula = '@missing.stat';
    assert.equal(await ActorPF.prototype.performRest.call(actor, { restoreHealth: false, restoreDailyUses: true }), undefined);
    assert.equal(commits, 1);
    assert.equal(poolValue(pool), 4);
  });

  await t.test("NAS non-consecutive duration settings appear with native modifiers for the selected action", () => {
    const { ability } = fixture({ count: 2 });
    const [first, second] = [...ability.actions];
    for (const action of [first, second]) {
      action.updateSource({ duration: { units: 'round', value: '2', concentration: true, dismiss: true } });
    }
    ability.flags['nevelas-automation-suite'] = {
      itemReactiveEffects: { nonConsecutiveDurations: { actions: { [first.id]: { consecutive: false } } } },
    };
    assert.equal(ability.getLabels().duration, 'concentration, up to 2 rounds (D) (Non-consecutive)');
    assert.equal(ability.getLabels({ actionId: second.id }).duration, 'concentration, up to 2 rounds (D)');
    first.updateSource({ duration: { units: 'spec', value: 'Until the task is complete' } });
    assert.equal(ability.getLabels().duration, 'Until the task is complete');
    first.updateSource({ duration: { units: 'round', value: '2' } });
    ability.flags['nevelas-automation-suite'].itemReactiveEffects.nonConsecutiveDurations.actions[first.id].consecutive = true;
    assert.doesNotMatch(ability.getLabels().duration, /Non-consecutive/);
  });
});
