import test from "node:test";
import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { installGlobals, nativeModule, Collection, hooks } from "./helpers.mjs";
import { ABILITY_TYPE, MODULE_ID } from "../scripts/config.mjs";
import { prepareEquipment } from "../scripts/equipment.mjs";
import { directPowerBonusHints } from '../scripts/item-hints.mjs';

let available = true;
try { await access(new URL('../.references/roll-bonuses/target-and-bonus-join.mjs', import.meta.url)); }
catch { available = false; }
let effectiveSizeAvailable = true;
try { await access(new URL('../.references/roll-bonuses/effective-size-bonus.mjs', import.meta.url)); }
catch { effectiveSizeAvailable = false; }

test("Roll Bonuses' full bonus selection applies linked equipment Self damage, enhancement and criticals", { skip: !available }, async t => {
  installGlobals();
  Math.clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const RB = 'ckl-roll-bonuses';
  class Item {
    constructor(id, type, actor, flags = {}) {
      Object.assign(this, { id, type, actor, name: id, flags: { [RB]: flags }, links: {}, system: { flags: { boolean: {} } } });
    }
    get isPhysical() { return this.type === 'weapon'; }
    getFlag(scope, key) { return this.flags[scope]?.[key]; }
    hasItemBooleanFlag(key) { return this.system.flags.boolean[key] === true; }
  }
  pf1.documents.item.ItemPF = Item;
  pf1.utils = { deepClone: structuredClone };
  pf1.components = { ItemConditional: class { constructor(data) { this._source = data; } } };
  globalThis.Roll = { replaceFormulaData: formula => formula };
  const api = { utils: { localize: key => key === 'targets' ? 'Targets' : key }, allTargetTypes: [], allBonusTypes: [], allTargetOverrideTypes: [], targetTypeMap: {} };
  const localHandlers = new Map();
  const localHooks = new Proxy({}, { get: (_, key) => key });
  const LocalHookHandler = { registerHandler(key, fn) {
    if (!localHandlers.has(key)) localHandlers.set(key, []);
    localHandlers.get(key).push(fn);
  } };
  const fireLocal = (key, ...args) => { for (const fn of localHandlers.get(key) ?? []) fn(...args); };
  const { BaseSource } = await nativeModule('base-source.mjs', { localizeBonusLabel: key => key, localizeBonusTooltip: key => key }, 'roll-bonuses');
  const { BaseBonus } = await nativeModule('base-bonus.mjs', { BaseSource }, 'roll-bonuses');
  const { BaseTarget } = await nativeModule('base-target.mjs', { BaseSource }, 'roll-bonuses');
  api.sources = { BaseTarget };
  const { SelfTarget } = await nativeModule('self-target.mjs', { BaseTarget }, 'roll-bonuses');
  const { SpecificItemTarget } = await nativeModule('specific-item-target.mjs', { BaseTarget, MODULE_NAME: RB, truthiness: Boolean }, 'roll-bonuses');
  api.allTargetTypes = [SelfTarget, SpecificItemTarget];
  api.targetTypeMap.target_self = SelfTarget;
  api.targetTypeMap.target_item = SpecificItemTarget;
  const { handleBonusesFor } = await nativeModule('target-and-bonus-join.mjs', {
    MODULE_NAME: RB, BaseBonus, BaseConditionalBonus: class extends BaseBonus {}, BaseTarget,
    BaseConditionalTarget: class extends BaseTarget {}, api, LocalHookHandler, localHooks, customGlobalHooks: localHooks,
    initSources() {}, registerGlobalBonuses() {}, registerItemHint() {},
    intersection: (a, b) => a.filter(value => b.includes(value)), truthiness: Boolean,
    toArray: value => Array.isArray(value) ? value : [value],
  }, 'roll-bonuses');
  const dependencies = {
    BaseBonus, MODULE_NAME: RB, handleBonusesFor, SelfTarget, LocalHookHandler, localHooks, registerItemHint() {},
    FormulaCacheHelper: { registerModuleFlag() {}, getModuleFlagValue: (source, key) => Number(source.getFlag(RB, key)) || 0 },
    damageTypesToString: values => values.join(', '), truthiness: Boolean,
  };
  const { EnhancementBonus } = await nativeModule('enhancement-bonus.mjs', dependencies, 'roll-bonuses');
  const { CritBonus } = await nativeModule('crit-bonus.mjs', dependencies, 'roll-bonuses');
  const { DamageBonus } = await nativeModule('damage-bonus.mjs', dependencies, 'roll-bonuses');
  api.allBonusTypes = [EnhancementBonus, CritBonus, DamageBonus];
  CritBonus.init();

  const actor = { documentName: 'Actor', items: new Collection(), itemFlags: { boolean: {} } };
  const weapon = new Item('Bonded Blade', 'weapon', actor, {
    bonus_enh: '4', 'bonus_enh-stacks': '1',
    'bonus_crit-keen': true, 'bonus_crit-offset': '1', 'bonus_crit-mult': '1',
    bonus_damage: [{ formula: '1d6', types: ['fire'] }],
  });
  weapon.system.flags.boolean = { target_self: true, bonus_enh: true, bonus_crit: true, bonus_damage: true };
  weapon.system.enh = 3;
  Object.defineProperty(weapon, 'isProficient', { get() { return true; } });
  Object.defineProperty(weapon, 'isBroken', { get() { return false; } });
  weapon[RB] = { targets: [SelfTarget], bonuses: api.allBonusTypes };
  DamageBonus.prepareSourceData(weapon, { item: {} });
  actor.items.set(weapon.id, weapon);
  for (const key of ['target_self', 'bonus_enh', 'bonus_crit', 'bonus_damage']) actor.itemFlags.boolean[key] = { sources: [weapon] };
  const power = new Item('Power', ABILITY_TYPE, actor);
  power.system.linkedEquipmentId = weapon.id;
  power.links.parent = weapon;
  actor.items.set(power.id, power);
  prepareEquipment(power);
  const action = { item: power, actor, actionType: 'mwak' };
  const selected = (thing = action) => {
    const calls = [];
    handleBonusesFor(thing, (bonus, source) => calls.push([bonus.key, source]));
    return calls;
  };
  assert.equal(selected().length, 0, 'Reproduces the original failure: the parent link alone cannot match Self');
  assert.equal(selected(weapon).length, 3, 'The weapon itself already receives its bonuses');

  let registrations = 0;
  globalThis.RollBonuses = api;
  globalThis.libWrapper = { register(id, path, fn, mode) {
    assert.equal(id, MODULE_ID);
    assert.equal(path, 'RollBonuses.targetTypeMap.target_self._getSourcesFor');
    assert.equal(mode, 'WRAPPER');
    const original = SelfTarget._getSourcesFor;
    SelfTarget._getSourcesFor = function (...args) { return fn.call(this, original.bind(this), ...args); };
    registrations++;
  } };
  await import('../scripts/main.mjs');
  for (const fn of hooks.get('setup') ?? []) fn();
  assert.equal(registrations, 1, 'Only the Self inheritance bridge wraps Roll Bonuses');

  await t.test('native bonus handlers receive the original equipment source exactly once', () => {
    assert.deepEqual(selected().map(([key]) => key), ['bonus_enh', 'bonus_crit', 'bonus_damage']);
    assert.ok(selected().every(([, source]) => source === weapon));
    const seed = { base: 3, stacks: 0 };
    fireLocal('itemActionEnhancementBonus', seed, action);
    assert.deepEqual(seed, { base: 4, stacks: 1 });
    const rollData = { action: { ability: { critRange: 18, critMult: 2 } } };
    fireLocal('updateItemActionRollData', action, rollData);
    assert.deepEqual(rollData.action.ability, { critRange: 14, critMult: 3 });
    const conditionals = [];
    fireLocal('actionUse_handleConditionals', { item: power, actor }, conditionals);
    assert.equal(conditionals.length, 1);
    assert.equal(conditionals[0]._source.modifiers[0].formula, '1d6[Bonded Blade]');
    assert.deepEqual(conditionals[0]._source.modifiers[0].damageType, ['fire']);
    assert.deepEqual(power.flags[RB], {}, 'No equipment flags are copied onto the power');
  });

  await t.test('linked equipment effective size and critical bonuses apply together once', { skip: !effectiveSizeAvailable }, async () => {
    const { EffectiveSizeBonus } = await nativeModule('effective-size-bonus.mjs', dependencies, 'roll-bonuses');
    weapon.flags[RB][EffectiveSizeBonus.key] = '2';
    weapon.system.flags.boolean[EffectiveSizeBonus.key] = true;
    actor.itemFlags.boolean[EffectiveSizeBonus.key] = { sources: [weapon] };
    weapon[RB].bonuses = [...api.allBonusTypes, EffectiveSizeBonus];
    try {
      assert.equal(selected().filter(([key, source]) => key === EffectiveSizeBonus.key && source === weapon).length, 1);
      const conditionals = [];
      fireLocal('actionUse_handleConditionals', { item: power, actor }, conditionals);
      const modifiers = conditionals.flatMap(conditional => conditional._source.modifiers);
      assert.equal(modifiers.filter(modifier => modifier.target === 'size').length, 1);
      assert.equal(modifiers.find(modifier => modifier.target === 'size').formula, '2');
      const rollData = { action: { ability: { critRange: 18, critMult: 2 } } };
      fireLocal('updateItemActionRollData', action, rollData);
      assert.deepEqual(rollData.action.ability, { critRange: 14, critMult: 3 });
    } finally {
      weapon[RB].bonuses = api.allBonusTypes;
      delete actor.itemFlags.boolean[EffectiveSizeBonus.key];
      delete weapon.system.flags.boolean[EffectiveSizeBonus.key];
      delete weapon.flags[RB][EffectiveSizeBonus.key];
    }
  });

  await t.test('native all/any target rules and deduplication still apply', () => {
    weapon[RB].targets = [SelfTarget, SpecificItemTarget];
    actor.itemFlags.boolean.target_item = { sources: [weapon] };
    weapon.system.flags.boolean.target_item = true;
    weapon.flags[RB].target_item = [weapon.id];
    assert.equal(selected().length, 3, 'Self and Specific Item matches do not double bonuses');
    weapon.flags[RB]['target-toggle'] = 'all';
    weapon.flags[RB].target_item = ['another item'];
    assert.equal(selected().length, 0);
    weapon.flags[RB]['target-toggle'] = 'any';
    assert.equal(selected().length, 3);
    weapon[RB].targets = [SelfTarget];
    delete actor.itemFlags.boolean.target_item;
  });

  await t.test('the power keeps its own Self bonuses alongside the equipment source', () => {
    power.system.flags.boolean = { target_self: true, bonus_enh: true };
    power.flags[RB].bonus_enh = '2';
    power[RB] = { targets: [SelfTarget], bonuses: [EnhancementBonus] };
    actor.itemFlags.boolean.target_self.sources.push(power);
    actor.itemFlags.boolean.bonus_enh.sources.push(power);
    assert.equal(selected().filter(([, source]) => source === weapon).length, 3);
    assert.equal(selected().filter(([, source]) => source === power).length, 1);
    const seed = { base: 3, stacks: 0 };
    fireLocal('itemActionEnhancementBonus', seed, action);
    assert.deepEqual(seed, { base: 4, stacks: 1 }, 'Roll Bonuses keeps its existing enhancement stacking rules');
    actor.itemFlags.boolean.target_self.sources.pop();
    actor.itemFlags.boolean.bonus_enh.sources.pop();
    power.system.flags.boolean = {};
  });

  await t.test('unlinked, missing and inactive sources stop matching, and ordinary items retain their behavior', () => {
    power.system.linkedEquipmentId = '';
    prepareEquipment(power);
    assert.equal(selected().length, 0);
    power.system.linkedEquipmentId = weapon.id;
    prepareEquipment(power);
    actor.items.delete(weapon.id);
    prepareEquipment(power);
    assert.equal(selected().length, 0);
    actor.items.set(weapon.id, weapon);
    prepareEquipment(power);
    actor.itemFlags.boolean.target_self.sources = [];
    assert.equal(selected().length, 0);
    actor.itemFlags.boolean.target_self.sources = [weapon];
    weapon.system.flags.boolean.target_self = false;
    assert.equal(selected().length, 0);
    weapon.system.flags.boolean.target_self = true;
    assert.equal(selected().length, 3);
    assert.equal(selected(weapon).length, 3);
    const unrelated = new Item('Other weapon', 'weapon', actor);
    assert.equal(selected(unrelated).length, 0);
  });

  await t.test('targeting follows in-memory changes without cache invalidation hooks', () => {
    assert.equal(selected().length, 3);
    weapon.system.flags.boolean.target_self = false;
    assert.equal(selected().length, 0);
    weapon.system.flags.boolean.target_self = true;
    actor.itemFlags.boolean.target_self.sources = [];
    assert.equal(selected().length, 0);
    actor.itemFlags.boolean.target_self.sources = [weapon];
    assert.equal(selected().length, 3);
    power.system.linkedEquipmentId = 'missing';
    assert.equal(selected().length, 0);
    power.system.linkedEquipmentId = weapon.id;
    assert.equal(selected().length, 3);
  });

  await t.test('action-dependent targets retain their native behavior', () => {
    class DynamicTarget extends BaseTarget {
      static get sourceKey() { return 'damage-type'; }
      static _getSourcesFor(_item, sources, document) { return document.matches ? sources : []; }
    }
    actor.itemFlags.boolean[DynamicTarget.key] = { sources: [weapon] };
    assert.deepEqual(DynamicTarget.getSourcesFor({ item: power, matches: true }), [weapon]);
    assert.deepEqual(DynamicTarget.getSourcesFor({ item: power, matches: false }), []);
  });

  await t.test('linked Power hints retain explicit native item targets, UUIDs, Self and target conditions while rolls keep inherited bonuses', () => {
    const originalFlags = actor.itemFlags;
    const originalTargets = api.allTargetTypes;
    const originalPowerMetadata = power[RB];
    const originalPowerFlags = power.system.flags.boolean;
    class DisplayBonus extends BaseBonus {
      static get sourceKey() { return 'hint'; }
      static get label() { return 'Damage'; }
      static getHints(source, target) { if (target !== undefined) assert.equal(target, power); return [source.id]; }
    }
    class BroadTarget extends BaseTarget {
      static get sourceKey() { return 'broad'; }
      static _getSourcesFor(_item, sources) { return sources; }
    }
    const source = (id, ids, targets = [SpecificItemTarget]) => {
      const item = new Item(id, 'buff', actor, { target_item: ids });
      item[RB] = { targets, bonuses: [DisplayBonus] };
      return item;
    };
    const inherited = source('Weapon-only', [weapon.id]);
    const direct = source('Power-only', [power.id]);
    const uuid = source('Power UUID', [`Actor.hero.Item.${power.id}`]);
    const both = source('Power and weapon', [weapon.id, power.id]);
    const broad = source('Broad bonus', [], [BroadTarget]);
    const blocked = source('Failed all-target condition', [power.id], [SpecificItemTarget, BroadTarget]);
    blocked.flags[RB]['target-toggle'] = 'all';
    const entries = [inherited, direct, uuid, both, blocked];
    const HintClass = { create: (label, classes, data) => ({ label, classes, ...data }) };
    try {
      api.allTargetTypes = [...originalTargets, BroadTarget];
      power[RB] = { targets: [SelfTarget], bonuses: [DisplayBonus] };
      power.system.flags.boolean = { target_self: true };
      actor.itemFlags = { boolean: { ...originalFlags.boolean,
        target_self: { sources: [weapon, power] }, target_item: { sources: entries },
        [BroadTarget.key]: { sources: [broad] },
      } };
      const before = selected();
      const displayed = directPowerBonusHints(power, HintClass, api);
      assert.deepEqual(displayed.map(hint => hint.label), ['Targets', 'Damage', direct.name, uuid.name, both.name]);
      assert.equal(displayed[1].hint, power.id, 'The Power displays the bonus it provides');
      assert.equal(displayed[2].hint, 'Damage\nPower-only');
      assert.ok(!displayed.some(hint => hint.label === power.name), 'Self bonuses do not produce a duplicate recipient badge');
      assert.deepEqual(selected(), before, 'Hint rendering leaves actual bonus selection untouched');
      assert.ok(before.some(([, source]) => source === weapon));
      assert.ok(before.some(([, source]) => source === inherited));
      assert.ok(before.some(([, source]) => source === broad));
      assert.ok(!before.some(([, source]) => source === blocked));
    } finally {
      actor.itemFlags = originalFlags; api.allTargetTypes = originalTargets;
      power[RB] = originalPowerMetadata; power.system.flags.boolean = originalPowerFlags;
    }
  });
});
