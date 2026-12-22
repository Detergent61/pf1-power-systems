import test from 'node:test';
import assert from 'node:assert/strict';
import { powerSaveDC } from '../scripts/actions.mjs';
import { createAbilityModel } from '../scripts/ability.mjs';
import { installGlobals } from './helpers.mjs';
import { POWER_SAVE_ACTION, POWER_MELEE_ACTION, POWER_RANGED_ACTION } from '../scripts/config.mjs';

test('Power saves and attacks calculate Power DC; ordinary saves and attacks retain their native calculation', () => {
  installGlobals();
  const data = { powers: { dc: 18 }, dcBonus: 2, abilities: { wis: { mod: 4 } } };
  let nativeCalls = 0;
  const wrapped = value => { assert.equal(value, data); nativeCalls++; return 17; };
  for (const actionType of ['save', 'spellsave', 'msak', 'rsak', 'other']) {
    assert.equal(powerSaveDC.call({ actionType }, wrapped, data), 17);
  }
  assert.equal(nativeCalls, 5);
  for (const actionType of [POWER_SAVE_ACTION, POWER_MELEE_ACTION, POWER_RANGED_ACTION]) {
    assert.equal(powerSaveDC.call({ actionType }, wrapped, data), 20);
    for (const [formula, expected] of [['2', 22], ['-1', 19], ['@abilities.wis.mod', 24]]) {
      assert.equal(powerSaveDC.call({ actionType, save: { dc: formula } }, wrapped, data), expected);
    }
  }
  assert.equal(nativeCalls, 5);
});

test('new powers leave their saving throw DC unset for native action configuration', () => {
  installGlobals();
  class Field { constructor(...args) { this.options = args[1] ?? args[0]; } }
  foundry.data = { fields: Object.fromEntries(['StringField', 'HTMLField', 'ObjectField', 'ArrayField', 'SchemaField', 'BooleanField', 'NumberField'].map(key => [key, Field])) };
  foundry.abstract = { TypeDataModel: class {} };
  const schema = createAbilityModel().defineSchema();
  const actions = schema.actions.options.initial();
  assert.equal(actions.length, 1);
  assert.equal(actions[0].name, 'Use');
  assert.equal(actions[0].save?.dc, undefined);
  assert.ok(schema.abilityType.options.choices.includes('na'), 'Natural is accepted by the document schema as well as the selector');
});

test('uses migration retains old limits and counters, removes Manual recovery, and respects explicit At-will choices', () => {
  installGlobals();
  foundry.data = { fields: {} };
  foundry.abstract = { TypeDataModel: class { static migrateData(source) { return source; } } };
  const Model = createAbilityModel();
  for (const category of ['common', 'unique', 'esoteric']) {
    const source = { powerCategory: category, cooldown: { value: 2, max: 4, per: 'charges' } };
    Model.migrateData(source);
    assert.deepEqual(source.cooldown, { value: 2, max: 4, per: 'day', atWill: category !== 'esoteric' });
    source.cooldown.atWill = !source.cooldown.atWill;
    source.cooldown.per = 'week';
    Model.migrateData(source);
    assert.equal(source.cooldown.atWill, category === 'esoteric');
    assert.equal(source.cooldown.per, 'week');
  }
});
