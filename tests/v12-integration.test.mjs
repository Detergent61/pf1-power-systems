import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compiler, core, renderPowerHeader } from './fixtures/v12-render.mjs';
import { installGlobals, nativeModule, FormulaRoll, Collection, makeActor, makePool, getProperty, setProperty, hooks } from './helpers.mjs';
import { createAbilityModel } from '../compatibility/pf1-v12/scripts/ability.mjs';
import { ABILITY_TYPE, MODULE_ID, POWER_SAVE_ACTION } from '../compatibility/pf1-v12/scripts/config.mjs';
import { prepareDailyRules, powerRollData } from '../compatibility/pf1-v12/scripts/pool.mjs';
import { migratePowerDocument, migrateV12Powers } from '../compatibility/pf1-v12/scripts/migration.mjs';
import { preparePowerCost, powerChargeCost, powerChargeCostSync, resolvePowerCost, registerPowerCosts } from '../compatibility/pf1-v12/scripts/costs.mjs';
import { checkChargeSources, spendPoolCharges, registerChargeSources } from '../compatibility/pf1-v12/scripts/charges.mjs';
import { registerPowerActions } from '../compatibility/pf1-v12/scripts/actions.mjs';
import { registerActorTab, preparePowerTabContext } from '../compatibility/pf1-v12/scripts/sheet.mjs';

const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');
const native = (file, dependencies = {}) => nativeModule('module/' + file, dependencies, 'pf1-v12');
let available = true;
try { await access(new URL('../.references/pf1-v12/module/models/item/feat-model.mjs', import.meta.url)); } catch { available = false; }

test('v11 and v12 distributions have isolated compatibility and dependencies', async () => {
  const old = JSON.parse(await read('module.json'));
  const next = JSON.parse(await read('compatibility/pf1-v12/module.json'));
  assert.equal(old.version, '0.16.0');
  assert.equal(old.compatibility.maximum, '13');
  assert.equal(old.relationships.requires[0].id, 'oloringal-pf1');
  assert.equal(next.id, old.id);
  assert.equal(next.compatibility.minimum, '14.371');
  assert.equal(next.relationships.systems[0].compatibility.minimum, '12.0');
  assert.equal(next.relationships.requires, undefined);
});

async function setup() {
  installGlobals();
  Math.clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  globalThis._loc = key => key;
  globalThis.CONST = { SORT_INTEGER_DENSITY: 100000 };
  const identityMixin = Base => Base;
  class Model {
    static defineSchema() { return {}; }
    static cleanData(data) { return this.migrateData(structuredClone(data)); }
    static migrateData(data) { return data; }
    static pruneData() {}
    constructor(source = {}, { parent } = {}) { Object.assign(this, structuredClone(source)); this.parent = parent; this._source = structuredClone(source); }
    toObject() { return structuredClone(this._source); }
  }
  class Field { constructor(...args) { this.args = args; this.options = args.at(-1); } }
  class SchemaField extends Field { constructor(fields, options = {}) { super(options); this.fields = fields; } }
  foundry.abstract = { TypeDataModel: Model, Document: class {} };
  foundry.data = { fields: new Proxy({ SchemaField }, { get: (object, key) => object[key] ?? Field }), operators: {
    DataFieldOperator: { get: value => value }, ForcedReplacement: class { constructor(data) { Object.assign(this, data); } },
  } };
  foundry.utils.Collection = Collection;
  foundry.documents = { Item: class {}, Actor: class {} };
  pf1.models = { fields: { FormulaField: Field, factory: { changes: () => ({ changes: new Field(), contextNotes: new Field(), changeFlags: new Field(), classSkills: new Field() }) } },
    item: { factory: { material: () => ({}), ammo: () => ({}), resource: () => ({ uses: new SchemaField({ per: new Field(), cost: new Field() }) }) } }, components: {} };
  pf1.utils = { createTag: value => value, internal: {
    addWithUniqueId(record, data) { const id = data._id ?? `entry${Object.keys(record).length}`; record[id] = data; return id; },
    cullEmpty() {}, callOldHook() {}, callHook() {},
  }, deepClone: value => value.toObject?.() ?? structuredClone(value), formula: { safeFlair: value => value } };
  pf1.migrations = { model: { _migrateAnyTrait: value => Array.isArray(value) ? value : value.base ?? value.value } };
  pf1.config = { limitedUsePeriodOrder: ['round', 'minute', 'hour', 'day', 'week'], itemActionTypes: { msak: 'Melee Spell', rsak: 'Ranged Spell', spellsave: 'Save', other: 'Other' }, sheetSections: { combat: {} }, abilities: { wis: 'Wisdom' } };
  pf1.const = { ACTION_ERRORS: { INSUFFICIENT_CHARGES: 5 }, actionTypeToContext: { spellsave: 'sdamage' } };
  const { CompactingMixin } = await native('models/mixins/compacting-mixin.mjs');
  const { BaseItemModel } = await native('models/item/abstract/base-item-model.mjs', { CompactingMixin, RollPF: FormulaRoll });
  const { ActionItemModel } = await native('models/item/abstract/action-item-model.mjs', { BaseItemModel });
  const { FeatModel } = await native('models/item/feat-model.mjs', { ActionItemModel });
  const { Action } = await native('models/components/action.mjs', { DocumentLikeModel: Model, CompactingMixin, ReplaceableSourceMixin: identityMixin, RollPF: FormulaRoll });
  const { Conditional } = await native('models/components/conditional.mjs', { PreparedModel: Model, CompactingMixin, ReplaceableSourceMixin: identityMixin, IDField: Field });
  const { ActionUse } = await native('components/action-use.mjs', { RollPF: FormulaRoll, ChatAttack: class {} });
  pf1.models.item.FeatModel = FeatModel;
  pf1.models.components.Action = Action;
  pf1.components = { ActionUse };
  return { Action, ActionUse, Conditional, Model: createAbilityModel(), BaseItemModel };
}

test('PF1 v12 native model, action and resource integration', { skip: !available }, async t => {
  const { Action, ActionUse, Conditional, Model } = await setup();
  await t.test('Powers inherit native typed fields and add a valid initial action', () => {
    const schema = Model.defineSchema();
    assert.equal(Model.metadata.classAssociation, true);
    for (const key of ['actions', 'changes', 'scriptCalls', 'contextNotes', 'tags', 'uses']) assert.ok(schema[key]);
    assert.equal(schema.uses.fields.cost.options.initial, '1');
    const action = Object.values(schema.actions.options.initial())[0];
    assert.equal(action._id.length, 8);
    assert.equal(action.activation.type, 'standard');
  });
  await t.test('native migration retains IDs, conditionals, formulas, flags and legacy uses', () => {
    const data = {
      awakening: '3', powerCategory: 'esoteric', cooldown: { value: 1, max: 3, per: 'charges' },
      uses: { per: 'charges', autoDeductChargesCost: '2 or 4' },
      actions: [{ _id: 'action01', actionType: POWER_SAVE_ACTION, uses: { autoDeductChargesCost: '@powerSystem.value' },
        save: { dc: '@powerSystem.dc' }, measureTemplate: { type: 'ray', size: '30' },
        conditionals: [{ _id: 'cond0001', modifiers: [{ _id: 'mod00001', target: 'charges', formula: '1', subTarget: 'pps-pool' }] }] }],
      changes: [{ _id: 'change01', formula: '@powerSystem.level', target: 'ac', type: 'untyped' }],
      scriptCalls: [{ _id: 'script01', value: 'return true' }], contextNotes: [{ _id: 'note0001', text: 'Retained' }],
      flags: { boolean: { flagA: true, flagB: false }, dictionary: { sample: '1' } },
      classSkills: { acr: true, art: false }, changeFlags: { flagA: true },
    };
    Model.migrateData(data);
    for (const action of Object.values(data.actions)) { Action.migrateData(action); for (const con of Object.values(action.conditionals)) Conditional.migrateData(con); }
    assert.equal(data.awakening, '3rd');
    assert.equal(data.cooldown.atWill, false);
    assert.equal(data.cooldown.value, 1);
    assert.equal(data.cooldown.per, 'day');
    assert.equal(data.uses.cost, '2 or 4');
    assert.equal(data.actions.action01.uses.cost, '@powers.value');
    assert.equal(data.actions.action01.areaTemplate.type, 'line');
    assert.equal(data.actions.action01.save.dc, '');
    assert.equal(data.actions.action01.conditionals.cond0001.modifiers.mod00001.subTarget, undefined);
    assert.equal(data.changes.change01.formula, '@powers.level');
    assert.equal(data.scriptCalls.script01.value, 'return true');
    assert.equal(data.contextNotes.note0001.text, 'Retained');
    assert.deepEqual(data.classSkills, ['acr']);
    assert.deepEqual(data.changeFlags, ['flagA']);
    const partial = { cooldown: { value: 0 } };
    Model.migrateData(partial);
    assert.deepEqual(partial, { cooldown: { value: 0 } });
  });
  await t.test('native recharge restores independent Power uses without filling the pool', async () => {
    const model = Object.create(Model.prototype);
    Object.assign(model, { schema: { fields: { uses: {} } }, cooldown: { value: 1, max: 4, per: 'day', atWill: false }, parent: { getRollData: () => ({}) } });
    const update = {};
    await model._rechargeUses(update, { period: 'day' });
    assert.deepEqual(update, { cooldown: { value: 4 } });
    assert.deepEqual(model.cooldown.value, 1);
    const wrongPeriod = {};
    await model._rechargeUses(wrongPeriod, { period: 'round' });
    assert.deepEqual(wrongPeriod, {});
  });
  await t.test('daily rules join PF1 rest operations and preserve other item updates', () => {
    const actor = makeActor(), pool = makePool(actor, { value: 1, max: '10', flags: { generation: [{ id: 'day', timing: 'day', operation: 'add', formula: '3' }] } });
    const operations = [{ action: 'update', documentName: 'Item', parent: actor, updates: [{ _id: 'other', system: { uses: { value: 2 } } }] }];
    prepareDailyRules(actor, { restoreDailyUses: true }, operations);
    assert.equal(operations.length, 1);
    assert.equal(operations[0].updates[0]._id, 'other');
    assert.equal(operations[0].updates[1]._id, pool.id);
    assert.equal(getProperty(operations[0].updates[1], 'system.uses.value'), 4);
    const noRestore = [];
    prepareDailyRules(actor, { restoreDailyUses: false }, noRestore);
    assert.deepEqual(noRestore, []);
  });
  await t.test('native charge cost and accepted scripts spend limited uses and pool together', async () => {
    const actor = makeActor(), pool = makePool(actor, { value: 8 });
    const system = Object.create(Model.prototype);
    Object.assign(system, { uses: { per: 'charges', cost: '2 or 4' }, cooldown: { value: 2, max: 2, atWill: false }, linkedEquipmentId: '', disabled: false });
    const item = { id: 'power', type: ABILITY_TYPE, system, actor, links: {}, get canUse() { return system.canUse; }, get charges() { return system.charges; }, _executeScriptCalls: async () => {} };
    system.parent = item;
    const action = { item, actor, uses: { cost: '', perAttack: true }, getRollData: () => ({ powers: { pointsSpent: 2 } }) };
    action.getChargeCost = options => powerChargeCost.call(action, options => Action.prototype.getChargeCost.call(action, options), options);
    const use = { item, action, actor, shared: { config: { 'pps.pointsSpent': '2' }, conditionals: [], rollData: { powers: {} }, attacks: [{}, {}] }, get rollData() { return this.shared.rollData; } };
    actor.updateEmbeddedDocuments = async (_, updates) => { for (const update of updates) { const target = update._id === pool.id ? pool : item; for (const [key, value] of Object.entries(update)) if (key !== '_id') setProperty(target, key, value); } };
    await preparePowerCost.call(use, () => ActionUse.prototype.prepareChargeCost.call(use));
    assert.equal(use.shared.powerCharges.cost, 2);
    assert.equal(use.shared.rollData.chargeCost, 0);
    assert.equal(checkChargeSources.call(use, () => 0), 0);
    await spendPoolCharges.call(use, category => ActionUse.prototype.executeScriptCalls.call(use, category), 'use');
    assert.equal(pool.system.uses.value, 4);
    assert.equal(system.cooldown.value, 1);
    // A script refusal leaves both resources untouched.
    item._executeScriptCalls = async () => { use.shared.reject = true; };
    await spendPoolCharges.call(use, category => ActionUse.prototype.executeScriptCalls.call(use, category), 'use');
    assert.equal(pool.system.uses.value, 4);
    assert.equal(system.cooldown.value, 1);
    use.shared.reject = false;
    pool.system.uses.value = 0;
    assert.equal(checkChargeSources.call(use, () => 0), 5);
  });
  await t.test('world and compendium Power migrations replace complete converted records once', async () => {
    const updates = [];
    const item = { type: ABILITY_TYPE, isOwner: true, system: { _pending: { actions: true }, toObject: () => ({ actions: { action01: { _id: 'action01' } }, cooldown: { value: 2 }, _pending: { actions: true } }) },
      async update(data, options) { updates.push({ data, options }); this.system._pending = {}; } };
    await migratePowerDocument(item);
    assert.ok(updates[0].data.system instanceof foundry.data.operators.ForcedReplacement);
    assert.equal(updates[0].data.system.actions.action01._id, 'action01');
    assert.equal(updates[0].data.system.cooldown.value, 2);
    assert.equal(updates[0].data.system._pending, undefined);
    await migratePowerDocument(item);
    assert.equal(updates.length, 1);
    game.actors = new Collection([['actor', { uuid: 'Actor.test', items: [item] }]]);
    game.scenes = [{ tokens: [{ isLinked: false, actor: { uuid: 'Scene.test.Token.actor', items: [item] } }] }];
    game.items = [item];
    await migrateV12Powers();
    assert.equal(updates.length, 1);
  });
  await t.test('wrappers resolve against v12 names and preserve native action types', () => {
    pf1.applications.ActionDialog = class { static DEFAULT_OPTIONS = { actions: { singleAttack() {}, selectedAttacks() {}, fullAttack() {} } }; async _renderHTML() {} };
    registerPowerActions(); registerPowerCosts(); registerChargeSources();
    const action = { actionType: POWER_SAVE_ACTION, save: { dc: '2' }, getRollData: () => ({ powers: { dc: 17 }, dcBonus: 1 }) };
    assert.equal(Action.prototype.getDC.call(action), 20);
    assert.ok(pf1.config.itemActionTypes[POWER_SAVE_ACTION]);
    assert.equal(typeof Action.prototype.getChargeCost, 'function');
    assert.equal(typeof ActionUse.prototype.executeScriptCalls, 'function');
  });
});

test('v12 templates reference shipped PF1 partials', async () => {
  const base = `${process.env.LOCALAPPDATA}/FoundryVTT/Data/systems/pf1`;
  const { readdir } = await import('node:fs/promises');
  for (const file of await readdir(new URL('../compatibility/pf1-v12/templates/', import.meta.url))) {
    const template = await read(`compatibility/pf1-v12/templates/${file}`);
    for (const [, partial] of template.matchAll(/{{>\s*"(systems\/pf1\/[^"\n]+)"/g)) await access(path.join(base, partial.replace('systems/pf1/', '')));
  }
});

test('v12 initializes with native sheet classes and current hooks, without oloringal-pf1', { skip: !available }, async t => {
  await setup();
  globalThis.innerHeight = 1080;
  globalThis.innerWidth = 1920;
  class CoreApplication {
    static PARTS = {};
    static TABS = {};
    static instances = new Map();
    _getTabsConfig(group) { return this.constructor.TABS[group]; }
    _configureRenderParts() { return { ...this.constructor.PARTS }; }
    _configureRenderOptions() {}
    async _preparePartContext(_id, context) { return context; }
    async _renderHTML() { return {}; }
    _onRender() {}
    constructor(options = {}) { this.options = options; this.document = options.document; }
    get actor() { return this.document; }
    get item() { return this.document; }
  }
  let PowerSheet;
  const identityMixin = Base => Base;
  foundry.applications = { api: { ApplicationV2: CoreApplication, HandlebarsApplicationMixin: identityMixin }, sheets: { ActorSheet: CoreApplication, ItemSheetV2: CoreApplication }, apps: {
    DocumentSheetConfig: { registerSheet(document, moduleId, sheet, options) {
      assert.equal(moduleId, MODULE_ID);
      assert.ok(options.types.includes(ABILITY_TYPE));
      assert.ok(sheet.PARTS.details.template.endsWith('ability-details.hbs'));
      PowerSheet = sheet;
    } },
  } };
  foundry.appv1 = { api: { FormApplication: class {} } };
  const { ActorSheetPF } = await native('applications/actor/abstract/actor-sheet.mjs', { RollPF: FormulaRoll });
  const { BaseCharacterSheetPF } = await native('applications/actor/abstract/base-character-sheet.mjs', { ActorSheetPF });
  const { CharacterSheetPF } = await native('applications/actor/character-sheet.mjs', { BaseCharacterSheetPF });
  const { NPCSheetPF } = await native('applications/actor/npc-sheet.mjs', { BaseCharacterSheetPF });
  const { ItemSheetPF } = await native('applications/item/abstract/item-sheet.mjs');
  const { ActionItemSheetPF } = await native('applications/item/abstract/action-item-sheet.mjs', { ItemSheetPF });
  const { FeatureSheetPF } = await native('applications/item/feature-sheet.mjs', { ActionItemSheetPF });
  const { CompendiumBrowser } = await native('applications/compendium-browser/compendium-browser.mjs', { NoAutocomplete: identityMixin, BaseFilter: class {} });
  const { ActionDialog } = await native('applications/action-dialog.mjs', { NoAutocomplete: identityMixin, RollPF: FormulaRoll });
  pf1.applications = { actor: { abstract: { BaseCharacterSheetPF } }, item: { FeatureSheetPF }, ActionDialog,
    compendiumBrowser: { CompendiumBrowser, filters: { CheckboxFilter: class {}, common: { PackFilter: class {} } } } };
  globalThis.CONFIG = { Item: { dataModels: {}, typeLabels: {} } };
  game.settings.register = () => {};
  game.settings.registerMenu = () => {};
  game.system = JSON.parse(await read('.references/pf1-v12/version.json'));
  await import(pathToFileURL(core + '/common/primitives/_module.mjs'));
  const { isNewerVersion, equals } = await import(pathToFileURL(core + '/common/utils/helpers.mjs'));
  Object.assign(foundry.utils, { isNewerVersion, equals });
  game.modules.delete('oloringal-pf1');
  await import('../compatibility/pf1-v12/scripts/main.mjs');
  for (const init of hooks.get('init')) init();
  assert.ok(CONFIG.Item.dataModels[ABILITY_TYPE]);
  await t.test('Power validation runs on the cancellable PF1 pre-use hook', async () => {
    const source = await read('.references/pf1-v12/module/components/action-use.mjs');
    const hook = source.match(/Hooks\.call\("(pf1\.action\.(?:configure|prepared))", this\) === false/)?.[1];
    assert.ok(hook);
    const use = { item: { type: ABILITY_TYPE, canUse: true }, action: { uses: { cost: '1 to 3' } },
      shared: { rollData: { chargeCost: 2 }, config: { cost: 2 } } };
    assert.equal(Hooks.call(hook, use), true);
    use.shared.config.cost = 4;
    assert.equal(Hooks.call(hook, use), false);
    use.shared.config.cost = 2;
    use.item.canUse = false;
    assert.equal(Hooks.call(hook, use), false);
    use.item.type = 'spell';
    assert.equal(Hooks.call(hook, use), true);
  });
  await t.test('registered Power sheets render the PF1 header for directory and actor items', async () => {
    for (const actor of [null, makeActor()]) {
      const item = { actor, type: ABILITY_TYPE, name: 'Test Power', img: 'icons/svg/aura.svg',
        system: { disabled: true, description: { summary: 'Test summary' } } };
      const header = await renderPowerHeader(PowerSheet, item);
      assert.equal(item.type, ABILITY_TYPE);
      assert.match(header, /data-action="editImage"/);
      assert.match(header, /value="Test Power"/);
      assert.match(header, /value="Test summary"/);
      assert.match(header, /data-action="editSources"/);
      assert.match(header, /name="system.disabled" checked/);
      assert.match(header, /Power notification/);
    }
  });
  await t.test('Power sheets render native Spell controls, Power costs and a single description body', async t => {
    const render = await compiler(PowerSheet);
    const system = {
      powerPool: 'naturalKi', powerPoolVariant: 'Flow', abilityType: 'su', powerCategory: 'unique', awakening: '2nd',
      cooldown: { atWill: false, value: 1, max: 3, per: 'day' }, uses: { cost: '2' },
      components: { verbal: { required: true, description: 'Command word' } },
      classifications: ['offense'], prerequisites: 'Awakening', technique: 'Wave',
    };
    const item = { type: ABILITY_TYPE, system };
    const labels = { activation: 'Standard', effect: 'One wave', savingThrow: 'Reflex half', abilityType: 'Su' };
    t.mock.method(ItemSheetPF.prototype, '_prepareContext', async () => ({
      item, system, labels, itemType: 'Power', editable: true, embedded: true, showIdentified: true,
      choices: {}, disabled: {}, hasAction: true, actions: [{ id: 'entryOne', name: 'Strike' }],
    }));
    pf1.config.abilityTypes = { su: { short: 'Su', long: 'Supernatural' } };
    foundry.applications.ux = { TextEditor: { implementation: { enrichHTML: value => value } } };
    const prev = globalThis.Handlebars;
    globalThis.Handlebars = { escapeExpression: value => value };
    t.after(() => { globalThis.Handlebars = prev; });
    const sheet = new PowerSheet({ document: item });
    const data = await sheet._prepareContext({});
    const details = await render('details', data);
    for (const action of ['createAction', 'duplicateAction', 'editAction', 'deleteAction']) {
      assert.equal(details.split('data-action="' + action + '"').length, 2);
    }
    assert.match(details, /data-action-id="entryOne"/);
    assert.doesNotMatch(details, /name="system.uses.per"/);
    assert.match(details, /name="system.cooldown.max" value="3"/);
    assert.match(details, /Drop equipment here/);
    system.cooldown.atWill = true;
    const atWill = await render('details', await sheet._prepareContext({}));
    assert.doesNotMatch(atWill, /name="system.cooldown.(max|value|per)"/);
    for (const html of [details, atWill]) assert.equal(html.split('name="system.uses.cost" value="2"').length, 2);
    const sidebar = await render('sidebar', data);
    for (const text of ['Flow', 'Esoteric', 'Offense', 'Command word']) assert.ok(sidebar.includes(text), text);
    foundry.applications.handlebars = { renderTemplate: (path, context) => {
      assert.equal(path, 'modules/pf1-power-systems/templates/ability-summary.hbs');
      return render('ability-summary', context);
    } };
    const power = new CONFIG.Item.dataModels[ABILITY_TYPE]({ ...system, description: { value: '<p>Wave text</p>' } }, { parent: item });
    const header = await power.getDescription({ body: false, rollData: {}, labels });
    const identified = await power.getDescription({ header: false, container: false });
    const description = await render('description', { ...data, descriptionHTML: { header, identified } });
    assert.match(description, /class="statistics spell/);
    assert.match(description, /One wave/);
    assert.match(description, /Reflex half/);
    assert.match(description, /data-action="editText" data-path="system.description.value"/);
    assert.equal(description.split('class="description-body"').length, 2);
    assert.equal(description.split('Wave text').length, 2);
  });
  assert.ok(game.modules.get(MODULE_ID).api.createPool);
  assert.ok(hooks.has('pf1.rest.configure'));
  assert.ok(hooks.has('pf1.register.ScriptCalls'));
  assert.ok(!hooks.has('pf1PreActorRest'));
  assert.ok(!hooks.has('pf1RegisterScriptCalls'));
  const categories = new Map(['use', 'postUse', 'toggle'].map(id => [id, { itemTypes: new Set(['feat']) }]));
  for (const callback of hooks.get('pf1.register.ScriptCalls')) callback(categories);
  assert.ok(categories.get('use').itemTypes.has(ABILITY_TYPE));
  // Exercise native PC and NPC tab configuration, including repeat renders.
  Array.prototype.findSplice ??= function (fn) { const index = this.findIndex(fn); if (index >= 0) return this.splice(index, 1)[0]; };
  for (const Sheet of [CharacterSheetPF, NPCSheetPF]) {
    const actor = makeActor();
    actor.flags[MODULE_ID] = { enabled: true };
    actor.itemTypes = { spellcasting: [{}] };
    const sheet = new Sheet({ document: actor });
    const tabs = sheet._getTabsConfig('primary').tabs.map(tab => tab.id);
    assert.deepEqual(tabs.slice(tabs.indexOf('spells'), tabs.indexOf('buffs') + 1), ['spells', 'power-systems', 'buffs']);
    assert.equal(sheet._getTabsConfig('primary').tabs.filter(tab => tab.id === 'power-systems').length, 1);
    assert.ok(!Sheet.TABS.primary.tabs.some(tab => tab.id === 'power-systems'));
    actor.itemTypes.spellcasting = [];
    assert.ok(sheet._getTabsConfig('primary').tabs.some(tab => tab.id === 'power-systems'));
  }
});
