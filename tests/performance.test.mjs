import test from 'node:test';
import assert from 'node:assert/strict';
import { installGlobals, makeActor, makePool, FormulaRoll, MODULE_ID } from './helpers.mjs';
import { getPool, powerRollData, poolDisplayName, applyPoolRules } from '../scripts/pool.mjs';
import { prepareEquipment } from '../scripts/equipment.mjs';
import { savePoolField } from '../scripts/sheet.mjs';

installGlobals();

test('pool lookup uses PF1 feature lists and follows current documents without a separate cache', () => {
  const actor = makeActor(), pool = makePool(actor);
  let fullScans = 0, flagCalls = 0;
  const find = actor.items.find.bind(actor.items);
  actor.items.find = fn => { fullScans++; return find(fn); };
  pool.getFlag = () => { flagCalls++; return true; };
  actor.itemTypes = { feat: [pool] };
  for (let n = 0; n < 500; n++) assert.equal(getPool(actor), pool);
  assert.equal(fullScans, 0);
  assert.equal(flagCalls, 0);
  pool.flags[MODULE_ID].pool = false;
  assert.equal(getPool(actor), undefined);
  const replacement = { type: 'feat', flags: { [MODULE_ID]: { pool: true } } };
  actor.itemTypes.feat = [replacement];
  assert.equal(getPool(actor), replacement);
  actor.itemTypes.feat = [];
  assert.equal(getPool(actor), undefined);
  delete actor.itemTypes;
  pool.flags[MODULE_ID].pool = true;
  assert.equal(getPool(actor), pool, 'Fallback supports early initialization and external callers');
  assert.equal(getPool(null), undefined);
});

test('roll statistics do not traverse unrelated regeneration/reset schedules', () => {
  const actor = makeActor(), pool = makePool(actor);
  let scheduleReads = 0;
  const rule = { timing: 'day', get formula() { scheduleReads++; return '1'; } };
  pool.flags[MODULE_ID].generation = Array(50).fill(rule);
  pool.flags[MODULE_ID].reset = Array(50).fill(rule);
  for (let n = 0; n < 10; n++) {
    const data = powerRollData(actor, actor.getRollData());
    assert.equal(data.max, 10);
    assert.equal(data.dc, 18);
  }
  assert.equal(scheduleReads, 0);
});

test('displaying a pool resolves presets once and reflects subsequent preset changes', () => {
  const pool = makePool(makeActor(), { flags: { resource: 'mana', variant: 'Blood' } });
  const original = game.settings.get;
  let reads = 0, name = 'Mana';
  game.settings.get = () => { reads++; return [{ id: 'mana', name, abilities: [] }]; };
  try {
    assert.equal(poolDisplayName(pool), 'Blood (Mana)');
    assert.equal(reads, 1);
    name = 'Arcana';
    assert.equal(poolDisplayName(pool), 'Blood (Arcana)');
    assert.equal(reads, 2);
  } finally { game.settings.get = original; }
});

test('unlinked powers leave independently prepared metadata alone', () => {
  const power = { system: { linkedEquipmentId: '', enh: 2 }, links: { parent: { id: 'native' } } };
  prepareEquipment(power);
  assert.equal(power.system.enh, 2);
  assert.equal(power.links.parent.id, 'native');
});

test('scheduled adjustments reuse the current maximum and skip unchanged saves without losing event markers', async () => {
  const actor = makeActor(), pool = makePool(actor, { value: 10, flags: {
    generation: [{ id: 'daily', timing: 'day', operation: 'add', formula: '1' }],
  } });
  const originalRoll = pf1.dice.RollPF;
  const originalData = actor.getRollData.bind(actor);
  let rolls = 0, saves = 0;
  pf1.dice.RollPF = class extends FormulaRoll { constructor(...args) { super(...args); rolls++; } };
  actor.getRollData = () => {
    const data = originalData();
    data.powers = powerRollData(actor, data);
    return data;
  };
  const update = pool.update.bind(pool);
  pool.update = data => { saves++; return update(data); };
  try {
    await applyPoolRules(pool, { timing: 'day' });
    assert.equal(rolls, 2, 'One maximum and one amount formula');
    assert.equal(saves, 0);
    await applyPoolRules(pool, { timing: 'day', update: { [`flags.${MODULE_ID}.event`]: 1 } });
    assert.equal(saves, 1);
    assert.equal(pool.flags[MODULE_ID].event, 1);
  } finally { pf1.dice.RollPF = originalRoll; }
});

test('editing a fractional maximum keeps the saved points whole', async () => {
  const pool = makePool(makeActor(), { value: 5 });
  await savePoolField(pool, 'maximum', '3.8');
  assert.equal(pool.system.uses.value, 3);
});
