import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { installGlobals, makeActor, makePool, nativeModule, MODULE_ID } from './helpers.mjs';
import { preparePowerSheetItems, registerActorTab } from '../scripts/sheet.mjs';
import { ABILITY_TYPE } from '../scripts/config.mjs';
import { installLibWrapperGuard } from './lib-wrapper-helper.mjs';
import { getPool, poolValue } from '../scripts/pool.mjs';

let available = true;
try { await access(new URL('../.references/pf1/module/applications/actor/actor-sheet.mjs', import.meta.url)); }
catch { available = false; }

test('native PF1 grouping hides backing pools and lists opted-in powers in Combat on character and NPC sheets', { skip: !available }, async () => {
  installGlobals();
  globalThis.ActorSheet = class {};
  const findSplice = Object.getOwnPropertyDescriptor(Array.prototype, 'findSplice');
  Object.defineProperty(Array.prototype, 'findSplice', { configurable: true, value(fn) {
    const index = this.findIndex(fn);
    if (index >= 0) return this.splice(index, 1)[0];
  } });
  const { ActorSheetPF } = await nativeModule('module/applications/actor/actor-sheet.mjs', {});
  const nativePrepare = ActorSheetPF.prototype._prepareItems;
  pf1.applications.actor = { ActorSheetPF };
  pf1.config.abilityTypes = { na: { short: 'Na' } };
  pf1.config.sheetSections = { inventory: {}, features: {
    feat: { id: 'feat', path: 'features.feat', sort: 0, filters: [{ type: 'feat', subTypes: ['feat'] }] },
    misc: { id: 'misc', path: 'features.misc', sort: 1, filters: [{ type: 'feat', subTypes: ['misc'] }] },
  }, buffs: {}, combat: { misc: { label: 'Miscellaneous', sort: 16_000, filters: [{ type: 'attack', subTypes: ['misc'] }] } }, classes: {} };
  const guard = await installLibWrapperGuard();
  registerActorTab();
  // PF1's setup hook supplies these metadata fields to module-defined sections.
  for (const [id, section] of Object.entries(pf1.config.sheetSections.combat)) {
    Object.assign(section, { id, category: 'combat', path: `combat.${id}` });
  }
  assert.ok(!MODULE_ID.includes('.'), 'Native expanded-summary ids require an undotted list id');
  try {
    for (const type of ['character', 'npc']) {
      const actor = makeActor();
      actor.type = type;
      const pool = makePool(actor, { value: 5 });
      const ordinary = { id: 'ordinary', type: 'feat', name: pool.name, flags: {}, system: { subType: 'misc', tag: 'powerSystemPool' }, getFlag: () => undefined };
      const power = { id: 'power', type: ABILITY_TYPE, flags: {}, system: { showInCombat: false, showInQuickbar: true }, getFlag: () => undefined };
      actor.items.set(ordinary.id, ordinary);
      actor.items.set(power.id, power);
      actor.itemTypes = { feat: [pool, ordinary], implant: [] };
      actor.getQuickActions = () => [];
      const items = [pool, ordinary, power].map(document => ({ document, id: document.id, type: document.type, subType: 'misc', abilityType: 'na' }));
      const context = { items, system: { attributes: { spells: { spellbooks: {} } } } };
      const sheet = Object.create(ActorSheetPF.prototype);
      sheet.actor = actor;
      sheet._filters = { sections: {} };
      nativePrepare.call(sheet, context);
      assert.deepEqual(context.features.find(section => section.id === 'misc').items.map(item => item.id), ['pool', 'ordinary']);
      sheet._prepareItems(context);
      assert.deepEqual(context.features.find(section => section.id === 'misc').items.map(item => item.id), ['ordinary']);
      assert.deepEqual(context.attacks.map(section => section.id), ['misc', MODULE_ID], 'The empty Powers section follows Miscellaneous');
      assert.equal(context.attacks[1].items?.length ?? 0, 0, 'Quickbar alone does not add a Combat power');
      power.system.showInCombat = true;
      sheet._prepareItems(context);
      assert.equal(context.attacks.length, 2);
      assert.equal(context.attacks[1].id, MODULE_ID);
      assert.equal(context.attacks[1].label, 'Powers');
      assert.deepEqual(context.attacks[1].items.map(item => item.id), ['power']);
      sheet._filters.sections.attacks = new Set(['weapon']);
      sheet._prepareItems(context);
      assert.equal(context.attacks[1]._hidden, true, 'Native Combat section filters apply');
      sheet._filters.sections.attacks = new Set([MODULE_ID]);
      sheet._prepareItems(context);
      assert.equal(context.attacks[1]._hidden, false);
      power.system.showInCombat = false;
      sheet._prepareItems(context);
      assert.equal(context.attacks[1].items?.length ?? 0, 0, 'Unchecking Combat removes the power while retaining its section');
      assert.equal(context.items, items, 'Other sheet consumers retain the complete prepared data');
      assert.equal(getPool(actor), pool);
      assert.equal(poolValue(pool), 5);
      assert.equal(pool.flags[MODULE_ID].pool, true);
      assert.equal(actor.items.size, 3);
      assert.throws(() => preparePowerSheetItems(() => { throw new Error('native failure'); }, context), /native failure/);
      assert.equal(context.items, items, 'A preparation error also restores the input');
    }
    assert.deepEqual(guard?.errors ?? [], []);
    assert.deepEqual(guard?.removals ?? [], []);
  } finally {
    if (findSplice) Object.defineProperty(Array.prototype, 'findSplice', findSplice);
    else delete Array.prototype.findSplice;
    delete globalThis.ActorSheet;
  }
});
