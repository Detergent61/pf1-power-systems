import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { compiler, core as foundryRoot, system as pf1Root, moduleRoot } from './fixtures/v12-render.mjs';
import { installGlobals, nativeModule, Collection, FormulaRoll, makeActor, makePool } from './helpers.mjs';
import { ABILITY_TYPE } from '../compatibility/pf1-v12/scripts/config.mjs';
import { createAbilityModel } from '../compatibility/pf1-v12/scripts/ability.mjs';

// Load Foundry's real field defaults, recursive validator and embedded model constructor.
const base = pathToFileURL(process.env.LOCALAPPDATA + '/Programs/Foundry Virtual Tabletop/resources/app/common/');
const core = path => import(new URL(path, base));
const native = (path, dependencies = {}) => nativeModule('module/models/' + path + '.mjs', dependencies, 'pf1-v12');
async function loadPowerModel() {
  installGlobals();
  game.model = {};
  await core('primitives/array.mjs');
  const { default: DataModel } = await core('abstract/data.mjs');
  const { default: TypeDataModel } = await core('abstract/type-data.mjs');
  foundry.abstract = { DataModel, TypeDataModel, Document: class extends DataModel {} };
  foundry.data = { fields: await core('data/fields.mjs'), operators: await core('data/operators.mjs') };
  foundry.utils = { ...await core('utils/helpers.mjs'), Collection };
  globalThis._loc = key => key;
  globalThis.CONST = await core('constants.mjs');
  const { IDField } = await native('fields/id-field');
  const { FormulaField } = await native('fields/formula-field');
  const { activation } = await native('fields/factory/activation-fields');
  const { changes } = await native('fields/factory/change-fields');
  const { resistances } = await native('fields/factory/resistance-fields');
  const { PreparedModel } = await native('abstract/prepared-model');
  const { DocumentLikeModel } = await native('abstract/document-like-model', { PreparedModel, IDField });
  const { CompactingMixin } = await native('mixins/compacting-mixin');
  const { ReplaceableSourceMixin } = await native('mixins/replaceable-source');
  const deps = { CompactingMixin, ReplaceableSourceMixin, PreparedModel, FormulaField, IDField, RollPF: FormulaRoll };
  const { DamagePartModel } = await native('action/damage-part-model', deps);
  const { ExtraAttackModel } = await native('action/extra-attack-model', deps);
  const { ConditionalModifier } = await native('components/conditional-modifier', deps);
  const { Conditional } = await native('components/conditional', deps);
  const { Action } = await native('components/action', { ...deps, DocumentLikeModel, DamagePartModel, ExtraAttackModel });
  const { BaseItemModel } = await native('item/abstract/base-item-model', deps);
  const { ActionItemModel } = await native('item/abstract/action-item-model', { BaseItemModel });
  const { FeatModel } = await native('item/feat-model', { ActionItemModel });
  // These unrelated optional collections are empty on a new Power.
  class Empty extends DataModel { static defineSchema() { return {}; } }
  pf1.models = {
    fields: { IDField, FormulaField, factory: { activation, changes, resistances } },
    components: { Action, Conditional, ConditionalModifier, Change: Empty, ContextNote: Empty, SourceModel: Empty, ScriptCall: Empty, LinkModel: Empty },
    item: { FeatModel, factory: await native('item/factory/common-fields') },
  };
  return createAbilityModel();
}

test('Foundry enables Powers throughout PF1 12.x and loads saved world and embedded Power items', async () => {
  const Model = await loadPowerModel();
  await core('primitives/_module.mjs');
  const { default: Document } = await core('abstract/document.mjs');
  foundry.abstract.Document = Document;
  const documents = await core('documents/_module.mjs');
  foundry.documents = { ...documents, Item: documents.BaseItem };
  globalThis.CONFIG = { Token: {} };
  globalThis.getDocumentClass = name => foundry.documents['Base' + name]?.implementation;
  game.release = { generation: 14, version: '14.371' };
  game.settings.get = (_, key) => key === 'prototypeTokenOverrides' ? { base: {} } : false;
  const { default: BaseModule } = await core('packages/base-module.mjs');
  const manifest = JSON.parse(await readFile(new URL('module.json', moduleRoot), 'utf8'));
  const mod = new BaseModule(manifest);
  const supported = version => mod._testSupportedSystems(new Map([['pf1', { version }]]));
  for (const version of ['11.11', '13.0']) assert.equal(await supported(version), false, version);
  for (const version of ['12.0', '12.1', '12.2', '12.10.1']) assert.equal(await supported(version), true, version);

  // Foundry supplies game.model from the active package manifests before loading documents.
  game.system = JSON.parse(await readFile(pf1Root + '/system.json', 'utf8'));
  game.model = { Item: { ...game.system.documentTypes.Item }, Actor: { character: {} } };
  if (await supported(game.system.version)) {
    game.modules.set(mod.id, mod);
    for (const [name, config] of Object.entries(mod.documentTypes.Item)) game.model.Item[mod.id + '.' + name] = config;
  }
  const { ItemPF } = await nativeModule('module/documents/item.mjs', { RollPF: FormulaRoll }, 'pf1-v12');
  CONFIG.Item = { documentClass: ItemPF, dataModels: { [ABILITY_TYPE]: Model } };
  const saved = { _id: 'SavedPowerItem01', name: 'Saved Power', type: ABILITY_TYPE, img: 'icons/svg/aura.svg',
    system: { powerPool: 'naturalKi', uses: { cost: '2' }, actions: { action01: { _id: 'action01', name: 'Wave' } } } };
  const world = ItemPF.fromSource(structuredClone(saved), { strict: true });
  const actor = documents.BaseActor.fromSource({ _id: 'SavedPowerHero01', name: 'Hero', type: 'character',
    img: 'icons/svg/mystery-man.svg', items: [structuredClone(saved)] }, { strict: true });
  const embedded = actor.items.get(saved._id);
  assert.equal(embedded.parent, actor);
  for (const item of [world, embedded]) {
    assert.equal(item.type, ABILITY_TYPE);
    assert.ok(item.system instanceof Model);
    assert.equal(item.system.modelProvider, mod);
    assert.equal(item.system.powerPool, 'naturalKi');
    assert.equal(item.system.uses.cost, '2');
    assert.equal(item.system.actions.action01.name, 'Wave');
  }
});

test('Foundry v14 accepts new directory and actor Powers with fully initialized PF1 actions', async () => {
  const Model = await loadPowerModel();
  const ids = new Set();
  for (const input of [{}, { powerCategory: 'common' }, { powerCategory: 'unique' }, { powerCategory: 'esoteric' }]) {
    const power = new Model(input);
    const [[id, action]] = Object.entries(power.actions);
    assert.equal(id, action.id);
    assert.equal(action.activation.type, 'standard');
    assert.equal(action.activation.cost, 1);
    assert.ok(action.activation.unchained.type);
    assert.equal(power.validate(), true);
    assert.equal(ids.has(id), false);
    ids.add(id);
  }
  const existing = new Model({ actions: { existing: { _id: 'existing', activation: { type: 'swift', unchained: { type: 'action', cost: 3 } } } } });
  assert.equal(existing.actions.existing.activation.type, 'swift');
  assert.equal(existing.actions.existing.activation.unchained.cost, 3);
  assert.deepEqual(Object.keys(new Model({ actions: {} }).actions), []);
});

test('native PF1 action creation and duplication refresh the collection and open the new action sheet', async () => {
  const Model = await loadPowerModel();
  const load = (file, deps = {}) => nativeModule('module/' + file + '.mjs', deps, 'pf1-v12');
  globalThis.Item = class extends foundry.abstract.Document {
    static TYPES = [ABILITY_TYPE];
    static metadata = { coreTypes: [] };
    static documentName = 'Item';
    static defineSchema() { return {}; }
  };
  game.system = { documentTypes: { Item: {} } };
  foundry.documents = { Item, collections: { CompendiumCollection: class {} } };
  const { ItemPF } = await load('documents/item', { RollPF: FormulaRoll });
  const { ActionItemSheetPF } = await load('applications/item/abstract/action-item-sheet', { ItemSheetPF: class {} });
  const { CompactingMixin } = await native('mixins/compacting-mixin');
  const { BaseActorModel } = await native('actor/abstract/base-actor-model', { CompactingMixin });
  const { BaseCharacterModel } = await native('actor/abstract/base-character-model', { BaseActorModel, RollPF: FormulaRoll });
  const { Resource } = await load('components/resource');
  const { getAbilityModifier } = await load('utils/lib');
  pf1.utils = { getAbilityModifier, createTag: name => name.replaceAll(' ', ''), internal: await load('utils/internal') };
  const hb = createRequire(import.meta.url)(foundryRoot + '/node_modules/handlebars').create();
  hb.registerHelper('localize', key => key);
  hb.registerHelper('numberFormat', value => {
    assert.ok(Number.isFinite(value), 'Character modifier must be numeric after editing an embedded Power');
    return String(value);
  });
  const attributes = await readFile(pf1Root + '/templates/actors/character/character-attributes.hbs', 'utf8');
  const renderAbilities = hb.compile(attributes.split('</ul>')[0] + '</ul>');
  pf1.registry = {};
  pf1.components = { Resource, Trait: class { constructor(values) { this.total = new Set(values); } } };
  const opened = [];
  foundry.applications = { api: { HandlebarsApplicationMixin: Base => Base, ApplicationV2: class {
    constructor(options) { this.options = options; }
    render() { opened.push(this.action); }
  } } };
  const { ActionSheet } = await load('applications/component/action-sheet');
  pf1.applications.component = { ActionSheet };
  Object.assign(pf1.config, {
    costlessActivation: new Set(), abilityActivationTypes: { standard: 'Standard' },
    timePeriods: { round: 'Rounds' }, limitedUsePeriods: { day: 'Day' },
  });
  const render = await compiler(ActionSheet, ['usage']);
  const checkUsage = async action => {
    const data = { action, source: action.toObject(true, false), actor: action.item.actor,
      config: pf1.config, settings: {}, choices: { distanceUnits: { ft: 'Feet' } } };
    action.sheet._prepareUsageTab(data, {});
    const html = await render('usage', data);
    assert.match(html, /name="activation.type"/);
    assert.match(html, /name="area"/);
    assert.match(html, /name="uses.cost"/);
    assert.match(html, /name="uses.perAttack"/);
  };
  for (const scenario of ['pool', 'unassigned', 'directory']) {
    const actor = scenario === 'directory' ? null : makeActor();
    const pool = scenario === 'pool' ? makePool(actor) : null;
    if (pool) {
      pool.isCharged = true;
      pool.system.schema = { fields: { tag: {}, uses: {} } };
    }
    if (actor) actor.system = { parent: actor, _updateResource: BaseActorModel.prototype._updateResource };
    const item = new ItemPF({});
    Object.assign(item, { actor, type: ABILITY_TYPE, id: 'power', name: 'Test Power', img: 'icons/svg/aura.svg' });
    actor?.items.set(item.id, item);
    assert.equal(Object.getOwnPropertyDescriptor(item.links, 'charges').set, undefined);
    const prepare = data => {
      item.system = new Model(data, { parent: item });
      item.system.prepareBaseData();
      if (actor) BaseActorModel.prototype._prepareDependentData.call(actor.system);
      item._prepareDependentData();
      if (pool) {
        assert.deepEqual(Object.keys(actor.system.resources), [pool.system.tag]);
        assert.equal(item.system.uses.value, pool.system.uses.value);
      }
      // ActorPF refreshes the six ability modifiers between these two item phases.
      if (actor) {
        const abilities = Object.fromEntries(['str', 'dex', 'con', 'int', 'wis', 'cha'].map((key, i) =>
          [key, { value: 10 + 2 * i, total: 10 + 2 * i }]));
        BaseCharacterModel.prototype._refreshDerivedData.call({
          abilities, attributes: { encumbrance: { acp: 0 }, acp: {} },
          _computeEncumbrance() {},
          _applyArmorPenalties() { return { acp: { total: 0, skill: 0 }, maxDex: {} }; },
        });
        const html = renderAbilities({ abilities });
        assert.equal(html.match(/class="modifier"/g).length, 6);
        assert.deepEqual(Object.values(abilities).map(ability => ability.mod), [0, 1, 2, 3, 4, 5]);
      }
      item._finalizeData();
    };
    prepare({ uses: { cost: '2', per: 'charges' } });
    assert.equal(item.links.charges, pool);
    assert.equal(item.system.uses.cost, '2');
    assert.ok(!item.system._source.uses?.source);
    // Stand in for the backend write, then run the native dependent and final phases.
    item.update = async patch => {
      const data = item.system.toObject(true, false);
      Object.assign(data.actions, patch['system.actions']);
      prepare(data);
    };
    const sheet = Object.assign(new ActionItemSheetPF(), { item });
    const first = item.defaultAction;
    await ActionItemSheetPF._onCreateAction.call(sheet, { preventDefault() {} });
    assert.equal(item.actions.size, 2);
    assert.equal(item.actions.get(first.id), first);
    const added = opened.at(-1);
    assert.equal(added, item.actions.get(added.id));
    assert.notEqual(added, first);
    await checkUsage(added);
    await ActionItemSheetPF._onDuplicateAction.call(sheet, {}, { closest: () => ({ dataset: { actionId: added.id } }) });
    assert.equal(item.actions.size, 3);
    assert.equal(opened.at(-1), item.actions.get(opened.at(-1).id));
    assert.notEqual(opened.at(-1), added);
    await checkUsage(opened.at(-1));
  }
  assert.equal(opened.length, 6);
});
