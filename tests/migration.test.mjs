import test from 'node:test';
import assert from 'node:assert/strict';
import { installGlobals, clone, mergeObject, hooks, MODULE_ID } from './helpers.mjs';
import { migratePowerReferences, migrateWorldPowerReferences, registerPowerFormulaMigration } from '../scripts/migration.mjs';
import { createAbilityModel } from '../scripts/ability.mjs';

test('Power source migration converts formula references without changing identifiers or partial-update defaults', () => {
  installGlobals();
  foundry.data = { fields: {} };
  foundry.abstract = { TypeDataModel: class { static migrateData(source) { return source; } } };
  const source = { uses: { autoDeductChargesCost: '@powerSystem.value' }, actions: [{
    damage: { parts: [['@powerSystem.level + @powers.abilityMod', 'force']] },
    conditionals: [{ modifiers: [{ formula: '@powerSystem.max' }] }],
  }], tag: 'powerSystemPool', description: { value: '@UUID[Item.powerSystemPool] @powerSystemic.dc' } };
  createAbilityModel().migrateData(source);
  assert.equal(source.uses.autoDeductChargesCost, '@powers.value');
  assert.equal(source.actions[0].damage.parts[0][0], '@powers.level + @powers.abilityMod');
  assert.equal(source.actions[0].conditionals[0].modifiers[0].formula, '@powers.max');
  assert.equal(source.tag, 'powerSystemPool');
  assert.equal(source.description.value, '@UUID[Item.powerSystemPool] @powerSystemic.dc');
  assert.equal(migratePowerReferences(source), false, 'Conversion is idempotent');
  const partial = { actions: [{ effect: '@powerSystem.value creatures' }] };
  createAbilityModel().migrateData(partial);
  assert.deepEqual(partial, { actions: [{ effect: '@powers.value creatures' }] });
});

function document(source) {
  return {
    source: clone(source), writes: [], reads: 0,
    toObject() { this.reads++; return clone(this.source); },
    updateSource(data) { this.source = clone(data); },
    async update(data) {
      this.writes.push(clone(data));
      const { items, ...own } = data;
      mergeObject(this.source, own);
      for (const item of items ?? []) mergeObject(this.source.items.find(entry => entry._id === item._id), item);
    },
  };
}

function world() {
  installGlobals(); hooks.clear();
  const settings = new Map([['powerFormulaMigration', false], ['resources', [{ description: '<p>My configured pool rules</p>', abilities: ['Compendium.campaign.Item.customPower'], maximum: '@powerSystem.abilityMod', generation: [{ formula: '@powerSystem.max' }] }]]]);
  game.settings.get = (_scope, key) => settings.get(key);
  game.settings.set = async (_scope, key, value) => settings.set(key, clone(value));
  const actor = document({ system: { formula: '@powerSystem.dc' }, items: [
    { _id: 'pool', system: { tag: 'powerSystemPool', uses: { maxFormula: '@powerSystem.level' } }, flags: { [MODULE_ID]: { reset: [{ formula: '@powerSystem.value' }] } } },
    { _id: 'weapon', system: { actions: [{ save: { dc: '@powerSystem.dc' } }] }, flags: { bonuses: { formula: '@powerSystem.value' } } },
    { _id: 'unchanged', system: { formula: '3' } },
  ] });
  const untouched = document({ system: { formula: '1' }, items: [] });
  const synthetic = document({ system: { formula: '@powerSystem.dc' }, items: [] });
  const item = document({ system: { formula: '@powerSystem.max' } });
  game.actors = [actor, untouched]; game.items = [item];
  game.scenes = [{ tokens: [{ isLinked: true, actor }, { isLinked: false, actor: synthetic }] }];
  Object.defineProperty(game, 'packs', { get() { throw new Error('Migration must not scan or unlock compendiums'); } });
  return { actor, untouched, synthetic, item, settings };
}

test('one-time GM migration batches changed actor Items, includes token actors and presets, and skips unchanged data', async () => {
  const { actor, untouched, synthetic, item, settings } = world();
  await migrateWorldPowerReferences();
  assert.equal(actor.writes.length, 1);
  assert.deepEqual(actor.writes[0].items.map(entry => entry._id), ['pool', 'weapon']);
  assert.equal(actor.source.items.length, 3);
  assert.equal(actor.source.items[0].system.tag, 'powerSystemPool');
  assert.equal(actor.source.items[0].system.uses.maxFormula, '@powers.level');
  assert.equal(actor.source.items[1].flags.bonuses.formula, '@powers.value');
  assert.equal(untouched.writes.length, 0);
  assert.equal(synthetic.source.system.formula, '@powers.dc');
  assert.equal(item.source.system.formula, '@powers.max');
  assert.equal(settings.get('resources')[0].generation[0].formula, '@powers.max');
  assert.equal(settings.get('resources')[0].description, '<p>My configured pool rules</p>');
  assert.deepEqual(settings.get('resources')[0].abilities, ['Compendium.campaign.Item.customPower']);
  assert.equal(settings.get('powerFormulaMigration'), true);
  const reads = actor.reads;
  await migrateWorldPowerReferences();
  assert.equal(actor.reads, reads, 'Completed migrations do not rescan documents');
});

test('migration runs only on the active GM and keeps its completion flag clear after a failed write', async () => {
  const { actor, settings } = world();
  game.users.activeGM.isSelf = false;
  await migrateWorldPowerReferences();
  assert.equal(actor.reads, 0);
  game.users.activeGM.isSelf = true;
  actor.update = async () => { throw new Error('Rejected update'); };
  const log = console.error;
  console.error = () => {};
  try { await migrateWorldPowerReferences(); } finally { console.error = log; }
  assert.equal(settings.get('powerFormulaMigration'), false);
});

test('import hooks convert new document sources while normal actor/item saves add no migration hooks', () => {
  world();
  let setting;
  game.settings.register = (_scope, key, options) => { setting = { key, ...options }; };
  registerPowerFormulaMigration();
  assert.equal(setting.scope, 'world');
  assert.equal(setting.config, false);
  for (const hook of ['preCreateItem', 'preCreateActor']) {
    const imported = document({ system: { formula: '@powerSystem.dc' }, items: [{ system: { formula: '@powerSystem.value' } }] });
    Hooks.callAll(hook, imported);
    assert.equal(imported.source.system.formula, '@powers.dc');
    assert.equal(imported.source.items[0].system.formula, '@powers.value');
  }
  assert.equal(hooks.has('preUpdateItem'), false);
  assert.equal(hooks.has('preUpdateActor'), false);
});
