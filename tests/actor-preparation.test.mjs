import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { installGlobals, makeActor, makePool, FormulaRoll, nativeModule } from './helpers.mjs';
import { poolMaximum } from '../scripts/pool.mjs';
import { migratePowerReferences } from '../scripts/migration.mjs';
import { ABILITY_TYPE } from '../scripts/config.mjs';

let available = true;
try { await access(new URL('../.references/pf1/module/documents/actor/actor-pf.mjs', import.meta.url)); }
catch { available = false; }

test('PF1 actor preparation resolves pool formulas only when pool statistics are used', { skip: !available }, async t => {
  installGlobals();
  Math.clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  globalThis.Actor = class { reset() {} };
  const { ActorBasePF } = await nativeModule('module/documents/actor/actor-base.mjs', {});
  const { ActorPF } = await nativeModule('module/documents/actor/actor-pf.mjs', { ActorBasePF });
  const { ItemPF } = await nativeModule('module/documents/item/item-pf.mjs', { ItemBasePF: class {} });
  pf1.config.sizeChart = { fine: '', dim: '', tiny: '', small: '', medium: '' };
  pf1.config.ageCategories = { adult: '' };
  pf1.config.temporaryRollDataFields = { actor: [] };
  pf1.utils = { rollData: { addStatic() {} }, parseAlignment: () => ({}) };
  await import('../scripts/main.mjs');
  let rolls = 0;
  pf1.dice.RollPF = class extends FormulaRoll { constructor(...args) { super(...args); rolls++; } };

  function fixture() {
    const actor = makeActor();
    const initial = actor.getRollData();
    actor.system = {
      ...initial, details: {},
      attributes: { ...initial.attributes, hp: { max: 10, offset: 0 }, wounds: { max: 0, offset: 0 },
        vigor: { max: 0, offset: 0 }, hpAbility: 'con', spells: { spellbooks: {} } },
      traits: { size: { value: 4 }, ageCategory: {}, reach: { total: {} } },
    };
    delete actor.system.powers;
    delete actor.system.powerSystem;
    actor.equipment = null;
    actor.classes = {};
    actor.itemFlags = {};
    actor._rollData = null;
    actor.getRollData = ActorPF.prototype.getRollData;
    actor.reset = ActorBasePF.prototype.reset;
    const pool = makePool(actor, { value: 6, max: '@attributes.hd.total + @abilities.wis.mod' });
    const item = { documentName: 'Item', actor, system: { tag: 'ordinaryItem', flags: { boolean: {} } },
      _addTypeRollData() {}, getRollData: ItemPF.prototype.getRollData };
    rolls = 0;
    return { actor, pool, item };
  }

  await t.test('ordinary actor and item stat refreshes do not evaluate the unused pool maximum', () => {
    const { actor, item } = fixture();
    for (let i = 0; i < 250; i++) {
      assert.equal(actor.getRollData({ refresh: true }).abilities.wis.mod, 4);
      assert.equal(item.getRollData({ refresh: true }).abilities.wis.mod, 4);
    }
    assert.equal(rolls, 0);
    const data = actor.getRollData({ refresh: true });
    assert.equal(data.powers.dc, 18);
    assert.equal(data.powers.resource, 'naturalKi');
    assert.equal(rolls, 0);
    assert.equal(data.powers.max, 12);
    assert.equal(data.powers.value, 6);
    assert.equal(data.powers.error, undefined);
    assert.equal(rolls, 1);
  });

  await t.test('native roll-data caching and actor reset preserve fresh limits and points', () => {
    const { actor, pool } = fixture();
    const before = actor.getRollData();
    assert.equal(before.powers.max, 12);
    assert.equal(actor.getRollData().powers.value, 6);
    assert.equal(rolls, 1);
    actor.system.abilities.wis.mod = 8;
    pool.system.uses.value = 3;
    actor.reset();
    const after = actor.getRollData();
    assert.equal(after.powers.dc, 22);
    assert.equal(after.powers.max, 16);
    assert.equal(after.powers.value, 3);
    assert.equal(rolls, 2);
    assert.equal(before.powers.max, 12);
    assert.equal(before.powers.value, 6);
  });

  await t.test('migrated formulas expose only powers and retain one lazy evaluation in native actor and item data', () => {
    const { actor, pool, item } = fixture();
    for (const prefix of ['powers', 'powerSystem']) {
      pool.system.uses.maxFormula = `@abilities.con.mod + @${prefix}.abilityMod`;
      migratePowerReferences(pool.system);
      actor.reset();
      rolls = 0;
      const data = item.getRollData({ refresh: true });
      assert.equal(Object.hasOwn(data, 'powerSystem'), false);
      assert.equal(rolls, 0, 'Publishing roll data does not evaluate the pool');
      assert.equal(data.powers.max, 6);
      assert.equal(rolls, 1);
      assert.equal(new FormulaRoll('@powers.value * 2', data).evaluateSync().total, 12);
    }
  });

  await t.test('reading points first clamps once and keeps the same formula context as eager pool data', () => {
    const { actor, pool } = fixture();
    pool.system.uses.maxFormula = '@abilities.con.mod + @powers.abilityMod';
    const data = actor.getRollData();
    assert.equal(data.powers.value, 6);
    assert.equal(data.powers.max, 6);
    assert.equal(rolls, 1);
    pool.system.uses.maxFormula = '@powers.value + 3';
    actor.reset();
    const updated = actor.getRollData();
    assert.equal(updated.powers.value, 3);
    assert.equal(updated.powers.max, 3);
    assert.equal(rolls, 2);
    updated.powers.max = 10;
    assert.equal(updated.powers.max, 10);
    assert.equal(data.powers.max, 6);
  });

  await t.test('configured Mana Metamagic and Iris add no feat checks to native actor and item refreshes', () => {
    const { actor, pool, item } = fixture();
    pool.flags['pf1-power-systems'].resource = 'mana';
    let featReads = 0, capabilityReads = 0;
    const iris = { type: 'feat', flags: {}, system: { get tag() { featReads++; return 'azraelsIris'; } } };
    const grant = { type: ABILITY_TYPE, isActive: true, system: { get tag() { featReads++; return 'metamagicMastery'; } } };
    actor.items.set('iris', iris);
    actor.items.set('mastery', grant);
    actor.itemTypes = { feat: [pool, iris], [ABILITY_TYPE]: [grant] };
    game.modules.set('nevelas-automation-suite', { active: true });
    game.modules.set('pf1-nas-additions', { active: true, api: { get supportsAzraelsIris() { capabilityReads++; return true; } } });
    for (let i = 0; i < 250; i++) {
      actor.reset();
      assert.equal(actor.getRollData({ refresh: true }).powers.resource, 'mana');
      assert.equal(item.getRollData({ refresh: true }).powers.resource, 'mana');
    }
    assert.equal(featReads, 0, '500 refreshes do not inspect Iris or its granting Power');
    assert.equal(capabilityReads, 0, 'Actor data preparation does not query the metamagic integration');
    assert.equal(rolls, 0, 'The unused pool maximum stays lazy');
  });

  await t.test('invalid pool formulas remain visible errors and cannot become a zero-point spend', () => {
    const { actor, pool } = fixture();
    pool.system.uses.maxFormula = '@missing.pool';
    const data = actor.getRollData();
    assert.equal(rolls, 0);
    assert.match(data.powers.error, /Invalid formula/);
    assert.equal(data.powers.max, 0);
    assert.equal(rolls, 1);
    assert.throws(() => poolMaximum(pool), /Invalid formula/);
    assert.equal(rolls, 1);
  });
});
