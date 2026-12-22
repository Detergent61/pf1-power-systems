import test from 'node:test';
import assert from 'node:assert/strict';
import { installGlobals, makeActor, makePool, clone, setProperty, savedPoolPresets } from './helpers.mjs';
import { MODULE_ID, ABILITY_TYPE } from '../scripts/config.mjs';
import { resourceDefinitions, resourceChoices, createResourceSettings, registerResourceSettings, prepareResourceGrant, exportResourceSettings, importResourceSettings, prepareResourceTemplates, initializeResourceTemplates } from '../scripts/resources.mjs';
import { savePoolField, createPool } from '../scripts/sheet.mjs';
import { powerRollData, poolSettings, poolName, poolDisplayName, poolMaximum, applyPoolRules } from '../scripts/pool.mjs';
import { migratePowerReferences } from '../scripts/migration.mjs';

installGlobals();
let definitions = [];
game.settings.get = (_, key) => key === 'resources' ? definitions : false;
const sources = new Map();
globalThis.fromUuid = async uuid => sources.get(uuid);

function source(uuid, name = 'Resource Power', readable = true) {
  const data = { name, type: ABILITY_TYPE, system: { actions: [{ _id: 'action', name: 'Use', flags: { extension: true } }] } };
  const item = { uuid, name, documentName: 'Item', type: ABILITY_TYPE, testUserPermission: () => readable, toObject: () => clone(data) };
  sources.set(uuid, item);
  return item;
}

async function templateWorld(resources, usedBefore, initialized, run) {
  const get = game.settings.get, set = game.settings.set;
  const state = new Map([['resources', clone(resources)], ['powerFormulaMigration', usedBefore], ['resourceTemplatesInitialized', initialized]]);
  const writes = [];
  game.settings.get = (_, key) => state.get(key);
  game.settings.set = async (_, key, value) => { writes.push(key); state.set(key, clone(value)); };
  try { prepareResourceTemplates(); await run(state, writes); }
  finally {
    state.set('resourceTemplatesInitialized', true);
    prepareResourceTemplates();
    game.settings.get = get;
    game.settings.set = set;
    game.users.activeGM.isSelf = true;
  }
}

test('new worlds start empty, stay empty after reload, and can create a configured custom pool', async () => {
  await templateWorld([], false, false, async (state, writes) => {
    assert.deepEqual(resourceDefinitions(), []);
    assert.deepEqual(resourceChoices(), {});
    const actor = actorWithItems();
    await assert.rejects(createPool(actor), /Configure at least one Power Pool/);
    assert.equal(actor.items.size, 0);
    // The separate formula migration runs during ready, after the setup snapshot.
    state.set('powerFormulaMigration', true);
    await initializeResourceTemplates();
    assert.deepEqual(writes, ['resourceTemplatesInitialized']);
    assert.deepEqual(state.get('resources'), []);
    prepareResourceTemplates();
    assert.deepEqual(resourceDefinitions({ includeDeleted: true }), []);
    state.set('resources', [{ id: 'resource-personal', name: 'Personal', abilities: [] }]);
    const pool = await createPool(actor);
    assert.equal(poolSettings(pool).resource, 'resource-personal');
    assert.equal(pool.name, 'Personal');
    prepareResourceTemplates();
    assert.deepEqual(Object.keys(resourceChoices()), ['resource-personal']);
  });
});

test('existing worlds retain implicit templates and every saved field without resolving or granting powers', async () => {
  const saved = [
    { id: 'mana', name: 'Arcana', abilities: ['Item.temporarily-unavailable'], description: '', sort: 0,
      maximum: '27', generation: [], reset: [], showUniquePowers: true, visibilityBaseline: 1, customMetadata: { keep: true } },
    { id: 'chrysos', deleted: true, description: '<p>Retained archived rules</p>' },
    { id: 'custom-pool', name: 'Custom campaign pool', description: '<p>Campaign rules</p>', sort: 1, abilities: [] },
  ];
  await templateWorld(saved, true, false, async (state, writes) => {
    const before = clone(resourceDefinitions({ includeDeleted: true }));
    await initializeResourceTemplates();
    assert.deepEqual(state.get('resources').slice(0, saved.length), saved);
    assert.deepEqual(resourceDefinitions({ includeDeleted: true }), before);
    assert.equal(resourceDefinitions().some(entry => entry.id === 'chrysos'), false);
    assert.deepEqual(writes, ['resources', 'resourceTemplatesInitialized']);
    prepareResourceTemplates();
    await initializeResourceTemplates();
    assert.deepEqual(resourceDefinitions({ includeDeleted: true }), before);
    assert.equal(writes.length, 2, 'Preservation runs once per existing world');
  });
  await templateWorld(saved, true, true, async (_state, writes) => {
    assert.deepEqual(resourceDefinitions().map(entry => entry.id), ['mana', 'custom-pool']);
    await initializeResourceTemplates();
    assert.deepEqual(writes, [], 'Initialized worlds do not regain templates absent from their saved settings');
  });
});

test('legacy preservation waits for the active GM and retries a failed save without discarding presets', async () => {
  await templateWorld([], true, false, async (state, writes) => {
    const before = clone(resourceDefinitions());
    game.users.activeGM.isSelf = false;
    await initializeResourceTemplates();
    assert.deepEqual(writes, []);
    assert.deepEqual(resourceDefinitions(), before);
    game.users.activeGM.isSelf = true;
    const set = game.settings.set, log = console.error;
    game.settings.set = async () => { throw new Error('Save failed'); };
    console.error = () => {};
    try { await initializeResourceTemplates(); }
    finally { game.settings.set = set; console.error = log; }
    assert.equal(state.get('resourceTemplatesInitialized'), false);
    assert.deepEqual(state.get('resources'), []);
    assert.deepEqual(resourceDefinitions(), before);
    await initializeResourceTemplates();
    assert.deepEqual(resourceDefinitions(), before);
    assert.equal(state.get('resourceTemplatesInitialized'), true);
  });
});

function actorWithItems() {
  const actor = makeActor();
  let next = 0;
  actor.createEmbeddedDocuments = async (_, data, options = {}) => data.map(data => {
    const item = {
      ...clone(data), id: `power${next++}`, actor,
      getFlag(scope, key) { return this.flags?.[scope]?.[key]; },
      async update(data) { for (const [path, value] of Object.entries(data)) setProperty(this, path, value); return this; },
      updateSource(data) {
        for (const [path, value] of Object.entries(data)) setProperty(this, path, value);
      },
    };
    prepareResourceGrant(item, data, options);
    actor.items.set(item.id, item);
    return item;
  });
  actor.updateEmbeddedDocuments = async (_, updates) => {
    for (const update of updates) for (const [path, value] of Object.entries(update)) {
      if (path !== '_id') setProperty(actor.items.get(update._id), path, value);
    }
  };
  actor.deleteEmbeddedDocuments = async (_, ids) => ids.forEach(id => actor.items.delete(id));
  return actor;
}

test('each pool preset has independent powers, a default description and Unique Powers visibility', () => {
  definitions = savedPoolPresets([
    { id: 'mana', name: 'Arcana', abilities: [], showUniquePowers: false, description: '<p>Mana rules</p>', descriptionBaseline: 1 },
    { id: 'resource-blood', name: 'Blood', abilities: [] },
  ]);
  const presets = resourceDefinitions();
  assert.deepEqual(presets.map(entry => entry.name), ['Arcana', 'Blood', 'Chrysos', 'Combat Stamina', 'Custom', 'Energy', 'Natural Ki', 'Psi', 'Resonance']);
  assert.deepEqual(Object.values(resourceChoices()), presets.map(entry => entry.name));
  assert.equal(presets.find(entry => entry.id === 'power'), undefined);
  const ki = presets.find(entry => entry.id === 'naturalKi');
  const psi = presets.find(entry => entry.id === 'psi');
  assert.equal(ki.showUniquePowers, true);
  assert.match(ki.description, /^<p>You gain a natural ki pool\./);
  ki.abilities.push('Item.ki');
  assert.deepEqual(psi.abilities, []);
  const mana = presets.find(entry => entry.id === 'mana');
  assert.equal(mana.showUniquePowers, false);
  assert.equal(mana.description, '<p>Mana rules</p>');
});

test('Esoteric visibility defaults and revised Exceptional defaults apply per pool and retain later settings choices', () => {
  definitions = savedPoolPresets([
    { id: 'mana', name: 'Mana', showUniquePowers: true },
    { id: 'combatStamina', name: 'Combat Stamina', showUniquePowers: true },
    { id: 'custom-pool', name: 'New Pool' },
  ]);
  for (const entry of resourceDefinitions()) {
    const expected = !['mana', 'combatStamina'].includes(entry.id);
    assert.equal(entry.showEsotericPowers, expected, entry.id);
    assert.equal(entry.showUniquePowers, expected, entry.id);
  }
  definitions = resourceDefinitions().map(entry => ({ ...entry, visibilityBaseline: 1 }));
  const mana = definitions.find(entry => entry.id === 'mana');
  mana.showUniquePowers = mana.showEsotericPowers = true;
  const ki = definitions.find(entry => entry.id === 'naturalKi');
  ki.showUniquePowers = ki.showEsotericPowers = false;
  assert.equal(resourceDefinitions().find(entry => entry.id === 'mana').showUniquePowers, true);
  assert.equal(resourceDefinitions().find(entry => entry.id === 'mana').showEsotericPowers, true);
  assert.equal(resourceDefinitions().find(entry => entry.id === 'naturalKi').showUniquePowers, false);
  assert.equal(resourceDefinitions().find(entry => entry.id === 'naturalKi').showEsotericPowers, false);
});

test('saved descriptions and default powers survive upgrades, including unmarked text and intentional clears', () => {
  definitions = savedPoolPresets([
    { id: 'mana', name: 'Arcana', description: '<p>Previous mana description</p>', abilities: ['Item.mana'], sort: 0 },
    { id: 'chrysos', description: '' },
    { id: 'psi', description: '<p>Edited after the baseline</p>', descriptionBaseline: 1 },
    { id: 'resonance', description: '', descriptionBaseline: 1 },
    { id: 'resource-blood', name: 'Blood', description: '<p>Custom pool</p>' },
  ]);
  const saved = clone(definitions);
  const presets = resourceDefinitions();
  const mana = presets.find(entry => entry.id === 'mana');
  assert.equal(mana.name, 'Arcana');
  assert.deepEqual(mana.abilities, ['Item.mana']);
  assert.equal(mana.sort, 0);
  assert.equal(mana.description, '<p>Previous mana description</p>');
  assert.equal(presets.find(entry => entry.id === 'chrysos').description, '');
  assert.match(presets.find(entry => entry.id === 'combatStamina').description, /^<p>You gain a stamina pool\./);
  assert.equal(presets.find(entry => entry.id === 'psi').description, '<p>Edited after the baseline</p>');
  assert.equal(presets.find(entry => entry.id === 'resonance').description, '');
  assert.equal(presets.find(entry => entry.id === 'resource-blood').description, '<p>Custom pool</p>');
  assert.equal(presets.find(entry => entry.id === 'energy').description, '');
  assert.equal(presets.find(entry => entry.id === 'custom').description, '');
  assert.deepEqual(definitions, saved, 'Reading presets does not rewrite world settings');
  definitions = definitions.filter(entry => entry.id !== 'mana');
  assert.equal(resourceDefinitions().find(entry => entry.id === 'mana'), undefined, 'Missing presets are no longer recreated');
  definitions.push({ id: 'mana', name: 'Mana', abilities: [] });
  const defaultMana = resourceDefinitions().find(entry => entry.id === 'mana');
  assert.match(defaultMana.description, /^<p>You gain a mana pool\./);
  assert.ok(defaultMana.description.includes('@UUID[Compendium.oloringal-pf1.ruleset-journal.JournalEntry.Ah8SzO4dYryVE3PJ.JournalEntryPage.vSqqhxaQLrHooUlh]{Rare Spells}'));
  assert.ok(defaultMana.description.includes('@UUID[Compendium.oloringal-pf1.ruleset-journal.JournalEntry.Ah8SzO4dYryVE3PJ.JournalEntryPage.W9DdR19TnWs60lju]{Spell Creation Rules}'));
});

test('saved pool order applies to selectors, preserves identities, and appends unordered presets alphabetically', () => {
  definitions = savedPoolPresets([
    { id: 'psi', name: 'Psionics', sort: 0 },
    { id: 'resource-blood', name: 'Blood', sort: 1 },
    { id: 'naturalKi', sort: 2 },
    { id: 'mana', deleted: true, sort: 3 },
  ]);
  const original = clone(definitions);
  assert.deepEqual(Object.keys(resourceChoices()), ['psi', 'resource-blood', 'naturalKi', 'chrysos', 'combatStamina', 'custom', 'energy', 'resonance']);
  assert.deepEqual(resourceDefinitions({ includeDeleted: true }).slice(0, 4).map(entry => entry.id), ['psi', 'resource-blood', 'naturalKi', 'mana']);
  assert.equal(resourceChoices().psi, 'Psionics');
  assert.deepEqual(definitions, original);
});

test('custom resources retain stable identities and built-in resources accept default powers', () => {
  definitions = [{ id: 'resource-blood', name: 'Blood', abilities: [] }, { id: 'mana', name: 'Arcana', abilities: ['Item.mana'] }];
  assert.equal(resourceChoices().mana, 'Arcana');
  assert.equal(resourceChoices()['resource-blood'], 'Blood');
  assert.deepEqual(resourceDefinitions().find(entry => entry.id === 'mana').abilities, ['Item.mana']);
  const actor = actorWithItems();
  const pool = makePool(actor, { flags: { resource: 'resource-blood', variant: '' } });
  const data = powerRollData(actor, actor.getRollData());
  assert.equal(data.resource, 'resource-blood');
  assert.equal(data.isNaturalKi, 0);
  assert.equal(data.isCustom, 1);
  assert.equal(poolName(poolSettings(pool)), 'Blood');
  definitions[0].name = 'Ichor';
  assert.equal(poolDisplayName(pool), 'Ichor');
});

test('removed presets stay removed while assigned characters retain names, descriptions, and base identity', () => {
  definitions = [{ id: 'mana', name: 'Arcana', abilities: [], description: '<p>Existing rules</p>', descriptionBaseline: 1, deleted: true }];
  assert.equal(resourceChoices().mana, undefined);
  const definition = resourceDefinitions({ includeDeleted: true }).find(entry => entry.id === 'mana');
  assert.equal(definition.description, '<p>Existing rules</p>');
  const actor = makeActor();
  const pool = makePool(actor, { flags: { resource: 'mana', variant: 'Blood' } });
  assert.equal(poolDisplayName(pool), 'Blood (Arcana)');
  assert.equal(powerRollData(actor, actor.getRollData()).isMana, 1);
});

test('initial pool creation chooses an available preset and rejects an empty menu before creating Items', async () => {
  const actor = actorWithItems();
  definitions = [{ id: 'naturalKi', deleted: true }, { id: 'resonance', name: 'Vibration', abilities: [] }];
  const pool = await createPool(actor);
  assert.equal(poolSettings(pool).resource, 'resonance');
  assert.equal(pool.name, 'Vibration');
  definitions = resourceDefinitions({ includeDeleted: true }).map(entry => ({ ...entry, deleted: true }));
  const empty = actorWithItems();
  await assert.rejects(createPool(empty), /Configure at least one Power Pool/);
  assert.equal(empty.items.size, 0);
});

test('creating the initial pool grants the default powers of its selected resource', async () => {
  source('Item.initial', 'Initial Power');
  definitions = [{ id: 'naturalKi', name: 'Natural Ki', abilities: ['Item.initial'] }];
  const actor = actorWithItems();
  const pool = await createPool(actor);
  assert.equal(pool.type, 'feat');
  assert.equal(poolMaximum(pool), 6);
  assert.equal(poolSettings(pool).generation[0].timing, 'turnStart');
  assert.deepEqual(poolSettings(pool).reset.map(rule => rule.timing), ['combatStart', 'combatEnd']);
  assert.ok(actor.items.find(item => item.name === 'Initial Power'));
  assert.equal(actor.items.size, 2);
});

test('saved legacy preset formulas retain the selected Power Ability during resource changes', async () => {
  definitions = [{ id: 'resource-legacy', name: 'Legacy', maximum: '@abilities.con.mod + @powerSystem.abilityMod', abilities: [] }];
  migratePowerReferences(definitions);
  const actor = actorWithItems(), pool = makePool(actor, { value: 10 });
  await savePoolField(pool, 'resource', 'resource-legacy');
  assert.equal(pool.system.uses.maxFormula, '@abilities.con.mod + @powers.abilityMod');
  assert.equal(poolMaximum(pool), 6);
  assert.equal(pool.system.uses.value, 6);
});

test('preset maximums use actor statistics and default schedules follow the written recovery rules', async () => {
  definitions = savedPoolPresets();
  for (const [resource, maximum] of [['chrysos', 8], ['combatStamina', 8], ['mana', 6], ['naturalKi', 6], ['psi', 8], ['resonance', 6]]) {
    const actor = actorWithItems(), pool = makePool(actor, { value: 10, flags: { resource: 'custom' } });
    await savePoolField(pool, 'resource', resource);
    assert.equal(poolMaximum(pool), maximum, resource);
    assert.equal(pool.system.uses.value, maximum);
    const settings = poolSettings(pool);
    if (resource === 'mana' || resource === 'naturalKi') {
      pool.flags[MODULE_ID].ability = 'int';
      assert.equal(poolMaximum(pool), 3, 'casting/ki maximum follows the selected Power Ability');
      pool.flags[MODULE_ID].ability = 'wis';
    }
    if (['chrysos', 'psi'].includes(resource)) {
      assert.deepEqual(settings.generation, []);
      assert.deepEqual(settings.reset.map(rule => rule.timing), ['day']);
      await applyPoolRules(pool, { timing: 'turnStart' });
      assert.equal(pool.system.uses.value, maximum, 'manual pools gain nothing at turn start');
      await applyPoolRules(pool, { timing: 'day' });
      assert.equal(pool.system.uses.value, 0);
    } else if (resource === 'combatStamina') {
      assert.deepEqual(settings.generation, []);
      assert.deepEqual(settings.reset, []);
    } else {
      await applyPoolRules(pool, { timing: 'combatStart' });
      assert.equal(pool.system.uses.value, 0);
      await applyPoolRules(pool, { timing: 'turnStart' });
      assert.equal(pool.system.uses.value, 1);
      await applyPoolRules(pool, { timing: 'combatEnd' });
      assert.equal(pool.system.uses.value, 0);
    }
  }
});

test('configured defaults copy independently, allow character overrides, and reject invalid maximums before changing resources', async () => {
  definitions = savedPoolPresets([{ id: 'naturalKi', maximum: '9', generation: [
    { id: 'round', timing: 'round', operation: 'add', formula: '3' },
    { id: 'daily', timing: 'day', operation: 'set', formula: '5' },
  ], reset: [] }]);
  const actor = actorWithItems(), pool = await createPool(actor);
  assert.equal(poolMaximum(pool), 9);
  assert.equal(poolSettings(pool).generation.length, 2);
  assert.deepEqual(poolSettings(pool).reset, []);
  pool.flags[MODULE_ID].generation[0].formula = '7';
  assert.equal(resourceDefinitions().find(entry => entry.id === 'naturalKi').generation[0].formula, '3');
  await savePoolField(pool, 'maximum', '11');
  definitions.find(entry => entry.id === 'naturalKi').maximum = '12';
  await savePoolField(pool, 'resource', 'naturalKi');
  assert.equal(poolMaximum(pool), 11, 'selecting the same pool preserves character edits');
  await savePoolField(pool, 'resource', 'custom');
  await savePoolField(pool, 'resource', 'naturalKi');
  assert.equal(poolMaximum(pool), 12);
  assert.equal(poolSettings(pool).generation[0].formula, '3');
  for (const maximum of ['@missing.total', '1d6']) {
    Object.assign(definitions.find(entry => entry.id === 'mana'), { maximum, abilities: ['Item.missing'] });
    await assert.rejects(savePoolField(pool, 'resource', 'mana'), /Invalid formula|without dice/);
    assert.equal(poolSettings(pool).resource, 'naturalKi');
    assert.equal(poolMaximum(pool), 12);
    assert.equal(actor.items.size, 1);
  }
});

test('resource selection grants defaults, carries shared powers, removes only granted copies, and avoids duplicates', async () => {
  source('Item.shared', 'Shared Power'); source('Compendium.powers.Item.ki', 'Ki Power'); source('Item.mana', 'Mana Power');
  definitions = [
    { id: 'naturalKi', name: 'Natural Ki', abilities: ['Item.shared', 'Compendium.powers.Item.ki'] },
    { id: 'mana', name: 'Mana', abilities: ['Item.shared', 'Item.mana'] },
    { id: 'psi', name: 'Psi', abilities: [] },
  ];
  const actor = actorWithItems(), pool = makePool(actor);
  await actor.createEmbeddedDocuments('Item', [{ name: 'Independent Power', type: ABILITY_TYPE, flags: {} }]);
  await savePoolField(pool, 'resource', 'naturalKi');
  assert.equal(actor.items.filter(item => item.type === ABILITY_TYPE).length, 3);
  const shared = actor.items.find(item => item.name === 'Shared Power');
  shared.name = 'Customized Shared Power';
  assert.equal(shared.system.actions[0].flags.extension, true);
  await savePoolField(pool, 'resource', 'naturalKi');
  assert.equal(actor.items.filter(item => item.type === ABILITY_TYPE).length, 3);
  await savePoolField(pool, 'resource', 'mana');
  assert.equal(pool.name, 'Mana');
  assert.equal(actor.items.get(shared.id).name, 'Customized Shared Power');
  assert.equal(shared.getFlag(MODULE_ID, 'resourceGrant').resource, 'mana');
  assert.ok(actor.items.find(item => item.name === 'Independent Power'));
  assert.equal(actor.items.find(item => item.name === 'Ki Power'), undefined);
  assert.ok(actor.items.find(item => item.name === 'Mana Power'));
  await savePoolField(pool, 'resource', 'psi');
  assert.deepEqual(actor.items.filter(item => item.type === ABILITY_TYPE).map(item => item.name), ['Independent Power']);
});

test('missing and unreadable default sources leave the selected resource and existing powers intact', async () => {
  const actor = actorWithItems(), pool = makePool(actor);
  definitions = [{ id: 'mana', name: 'Mana', abilities: ['Item.missing'] }];
  await assert.rejects(savePoolField(pool, 'resource', 'mana'), /Choose a Power/);
  assert.equal(poolSettings(pool).resource, 'naturalKi');
  assert.equal(actor.items.size, 1);
  source('Item.hidden', 'Hidden Power', false);
  definitions[0].abilities = ['Item.hidden'];
  await assert.rejects(savePoolField(pool, 'resource', 'mana'), /cannot read/);
  assert.equal(actor.items.size, 1);
});

test('failed pool changes clean up newly granted copies', async () => {
  source('Item.grant');
  definitions = [{ id: 'mana', name: 'Mana', abilities: ['Item.grant'] }];
  const actor = actorWithItems(), pool = makePool(actor);
  pool.update = async () => { throw new Error('Save failed'); };
  await assert.rejects(savePoolField(pool, 'resource', 'mana'), /Save failed/);
  assert.equal(actor.items.size, 1);
});

test('resource switches serialize and manually acquired compendium powers stay independent', async () => {
  source('Compendium.powers.Item.manual'); source('Item.other');
  definitions = [
    { id: 'mana', name: 'Mana', abilities: ['Compendium.powers.Item.manual'] },
    { id: 'psi', name: 'Psi', abilities: ['Item.other'] },
  ];
  const actor = actorWithItems(), pool = makePool(actor);
  const [manual] = await actor.createEmbeddedDocuments('Item', [{ name: 'Manual Power', type: ABILITY_TYPE, _stats: { compendiumSource: 'Compendium.powers.Item.manual' } }]);
  await savePoolField(pool, 'resource', 'mana');
  assert.equal(actor.items.size, 2);
  await Promise.all([savePoolField(pool, 'resource', 'psi'), savePoolField(pool, 'resource', 'mana')]);
  assert.equal(poolSettings(pool).resource, 'mana');
  assert.equal(actor.items.size, 2);
  assert.ok(actor.items.has(manual.id));
});

test('independent drops and duplicates of granted powers keep their own copy when the resource changes', async () => {
  source('Item.copy-source', 'Granted Power');
  definitions = [{ id: 'mana', name: 'Mana', abilities: ['Item.copy-source'] }, { id: 'psi', name: 'Psi', abilities: [] }];
  const actor = actorWithItems(), pool = makePool(actor);
  await savePoolField(pool, 'resource', 'mana');
  const granted = actor.items.find(item => item.type === ABILITY_TYPE);
  const [independent] = await actor.createEmbeddedDocuments('Item', [{
    name: 'Independent Copy', type: ABILITY_TYPE, flags: { ...clone(granted.flags), other: { preserved: true } },
  }]);
  assert.equal(independent.getFlag(MODULE_ID, 'resourceGrant'), undefined);
  assert.equal(independent.getFlag('other', 'preserved'), true);
  await savePoolField(pool, 'resource', 'psi');
  assert.ok(actor.items.has(independent.id));
  assert.equal(actor.items.has(granted.id), false);
});

test('shared default-power sources resolve once per settings render and save, with fresh validation each time', async () => {
  const OriginalForm = globalThis.FormApplication;
  const originalResolve = globalThis.fromUuid;
  const originalSet = game.settings.set;
  globalThis.FormApplication = class {};
  source('Item.shared-settings', 'Shared');
  definitions = [
    { id: 'naturalKi', abilities: ['Item.shared-settings'] },
    { id: 'mana', abilities: ['Item.shared-settings'] },
  ];
  let resolves = 0, writes = 0;
  globalThis.fromUuid = async uuid => { resolves++; return originalResolve(uuid); };
  game.settings.set = async () => { writes++; };
  try {
    const settings = new (createResourceSettings())();
    settings.readEntries = () => {};
    await settings.getData();
    assert.equal(resolves, 1);
    source('Item.shared-settings', 'Renamed Shared');
    const refreshed = await settings.getData();
    assert.equal(resolves, 2);
    assert.equal(refreshed.resources.find(entry => entry.id === 'mana').powers[0].name, 'Renamed Shared');
    resolves = 0;
    await settings._updateObject();
    assert.equal(resolves, 1);
    assert.equal(writes, 1);
    source('Item.shared-settings', 'Now private', false);
    await assert.rejects(settings._updateObject(), /cannot read/);
    assert.equal(writes, 1, 'A failed revalidation saves nothing');
  } finally {
    globalThis.FormApplication = OriginalForm;
    globalThis.fromUuid = originalResolve;
    game.settings.set = originalSet;
  }
});

test('pool settings transfer preserves rules, blank descriptions, visibility, deletions, order and shared compendium powers', async () => {
  const uuid = 'Compendium.oloringal-pf1.powers.Item.shared';
  source(uuid, 'Shared compendium power');
  definitions = [
    { id: 'mana', name: 'Arcana', description: '', abilities: [uuid], showUniquePowers: true, showEsotericPowers: true, visibilityBaseline: 1, sort: 0 },
    { id: 'custom-blood', name: 'Blood', description: '<p>Custom <strong>rules</strong></p>', maximum: '3 + @powers.abilityMod', abilities: [uuid],
      generation: [{ id: 'daily', timing: 'day', operation: 'add', formula: '2' }], reset: [], sort: 1 },
    { id: 'chrysos', deleted: true },
  ];
  const before = clone(definitions);
  const originalResolve = globalThis.fromUuid;
  let resolves = 0;
  globalThis.fromUuid = async uuid => { resolves++; return originalResolve(uuid); };
  try {
    const json = await exportResourceSettings(resourceDefinitions({ includeDeleted: true }));
    assert.equal(resolves, 1, 'Shared Power sources resolve once during export');
    assert.deepEqual(definitions, before, 'Export does not save settings');
    definitions = [];
    const imported = await importResourceSettings(json);
    assert.equal(resolves, 2, 'Import validates sources in the destination world');
    assert.deepEqual(definitions, [], 'Import only returns a draft');
    assert.deepEqual(imported, JSON.parse(json).resources);
    definitions = imported;
    const visible = resourceDefinitions();
    assert.deepEqual(visible.slice(0, 2).map(entry => entry.id), ['mana', 'custom-blood']);
    assert.equal(visible.some(entry => entry.id === 'chrysos'), false);
    const mana = visible[0], blood = visible[1];
    assert.equal(mana.description, '');
    assert.equal(mana.showUniquePowers, true);
    assert.equal(mana.showEsotericPowers, true);
    assert.equal(blood.description, '<p>Custom <strong>rules</strong></p>');
    assert.equal(blood.maximum, '3 + @powers.abilityMod');
    assert.deepEqual(blood.generation, [{ id: 'daily', timing: 'day', operation: 'add', formula: '2' }]);
    assert.deepEqual(blood.reset, []);
    assert.deepEqual(mana.abilities, [uuid]);
    assert.deepEqual(blood.abilities, [uuid]);
  } finally { globalThis.fromUuid = originalResolve; }
});

test('invalid settings files and unavailable Power sources fail before changing the current configuration', async () => {
  definitions = savedPoolPresets();
  const json = await exportResourceSettings(resourceDefinitions({ includeDeleted: true }));
  const before = clone(definitions);
  await assert.rejects(importResourceSettings('{'), /valid Power Pools JSON/);
  for (const mutate of [
    data => { data.module = 'another-module'; },
    data => { data.format = 2; },
    data => { data.resources = {}; },
    data => { data.resources.push(clone(data.resources[0])); },
    data => { data.resources[0].description = {}; },
    data => { data.resources[0].maximum = ''; },
    data => { data.resources[0].generation = [{ id: 'rule', timing: 'invalid', operation: 'add', formula: '1' }]; },
    data => { data.resources[1].name = data.resources[0].name.toUpperCase(); },
  ]) {
    const data = JSON.parse(json);
    mutate(data);
    await assert.rejects(importResourceSettings(JSON.stringify(data)));
    assert.deepEqual(definitions, before);
  }
  const data = JSON.parse(json);
  data.resources[0].abilities = ['Item.only-in-the-old-world'];
  await assert.rejects(importResourceSettings(JSON.stringify(data)), /Default Power Item.only-in-the-old-world.*source must be available/);
  source('Item.only-in-the-old-world', 'Private Power', false);
  await assert.rejects(importResourceSettings(JSON.stringify(data)), /cannot read Private Power/);
  assert.deepEqual(definitions, before);
});

test('resource settings use world scope and a GM-only menu', () => {
  globalThis.FormApplication = class {};
  const entries = new Map();
  game.settings.register = (_, key, value) => entries.set(key, value);
  game.settings.registerMenu = (_, key, value) => entries.set(`menu:${key}`, value);
  registerResourceSettings();
  assert.equal(entries.get('resources').scope, 'world');
  assert.equal(entries.get('menu:resources').restricted, true);
  const refreshed = [];
  ui.windows = {
    actor: { actor: { type: 'character' }, render: () => refreshed.push('actor') },
    npc: { actor: { type: 'npc' }, render: () => refreshed.push('npc') },
    power: { item: { type: ABILITY_TYPE }, render: () => refreshed.push('power') },
    vehicle: { actor: { type: 'vehicle' }, render: () => refreshed.push('vehicle') },
    spell: { item: { type: 'spell' }, render: () => refreshed.push('spell') },
  };
  entries.get('resources').onChange();
  assert.deepEqual(refreshed, ['actor', 'npc', 'power']);
  delete ui.windows;
  const Settings = createResourceSettings();
  const settings = new Settings();
  game.user.isGM = false;
  return assert.rejects(settings._updateObject(), /Only a GM/).finally(() => { game.user.isGM = true; });
});
