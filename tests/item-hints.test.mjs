import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { installGlobals, Collection, nativeModule, hooks } from './helpers.mjs';
import { directPowerBonusHints, registerPowerHints } from '../scripts/item-hints.mjs';
import { ABILITY_TYPE } from '../scripts/config.mjs';

test('Powers extend Item Hints through its API and honor Show Change targets', () => {
  installGlobals();
  registerPowerHints(); // Optional module absent.
  let callback;
  game.modules.set('mkah-pf1-item-hints', { active: true, api: {
    addHandler: fn => { callback = fn; },
    HintClass: { create: (label, classes, data) => ({ label, classes, ...data }) },
  } });
  pf1.config.bonusTypes = { enh: 'Enhancement' };
  let labels = 0;
  pf1.utils = { internal: { getBuffTargets: (_kind, context) => {
    labels++;
    assert.equal(context.item.type, ABILITY_TYPE);
    return { attack: { label: 'Attack' }, str: { label: 'Strength' } };
  } } };
  registerPowerHints();
  const item = { type: ABILITY_TYPE, changes: new Collection([
    ['a', { target: 'attack', formula: '@abilities.wis.mod', type: 'enh' }],
    ['b', { target: 'str', formula: '@missing', type: 'untyped' }],
  ]) };
  const options = { changes: true, isIdentified: true, rollData: { abilities: { wis: { mod: 4 } } } };
  const hints = callback({}, item, options);
  assert.equal(hints.length, 2);
  assert.equal(hints[0].label, 'Attack');
  assert.match(hints[0].hint, /~4 \(Enhancement\)/);
  assert.match(hints[1].hint, /@missing/);
  assert.equal(item.type, ABILITY_TYPE);
  assert.equal(labels, 1);
  assert.deepEqual(callback({}, item, { ...options, changes: false }), []);
  assert.deepEqual(callback({}, item, { ...options, isIdentified: false }), []);
  assert.deepEqual(callback({}, { ...item, type: 'feat' }, options), []);
  assert.equal(labels, 1);
});

let rollBonusesAvailable = true;
try { await access(new URL('../.references/roll-bonuses/item-hints.mjs', import.meta.url)); }
catch { rollBonusesAvailable = false; }

test('a linked Power providing bonuses shows Targets and bonus-type badges without a self-recipient badge', () => {
  const power = { id: 'power', name: 'High Velocity Rifling' };
  let targetCalls = 0, bonusCalls = 0;
  power['ckl-roll-bonuses'] = {
    targets: [{ label: 'Specific Item', getHints(source) {
      assert.equal(source, power); targetCalls++;
      return ['Specific Item', 'Linked weapon'];
    } }],
    bonuses: [{ label: 'Effective Size', getHints(source, target) {
      assert.equal(source, power); assert.equal(target, undefined); bonusCalls++;
      return ['+1'];
    } }],
  };
  const HintClass = { create: (label, classes, data) => ({ label, classes, ...data }) };
  const bonuses = { utils: {
    localize: key => { assert.equal(key, 'targets'); return 'Targets'; },
    handleBonusesFor(_item, callback) { callback(power['ckl-roll-bonuses'].bonuses[0], power); },
  } };
  const expected = [
    { label: 'Targets', classes: [], hint: 'Specific Item\nLinked weapon' },
    { label: 'Effective Size', classes: [], hint: '+1' },
  ];
  assert.deepEqual(directPowerBonusHints(power, HintClass, bonuses), expected);
  assert.equal(targetCalls, 1); assert.equal(bonusCalls, 1);
  bonuses.utils.handleBonusesFor = () => {};
  assert.deepEqual(directPowerBonusHints(power, HintClass, bonuses), expected, 'Provider badges remain when the Power only affects another item');
});

test('the native Roll Bonuses hint adapter shows explicit Power targets without changing other hint providers', { skip: !rollBonusesAvailable }, async t => {
  installGlobals();
  t.after(() => { delete globalThis.RollBonuses; });
  const handlers = [];
  const HintClass = { create: (label, classes, data) => ({ label, classes, ...data }) };
  game.modules.set('mkah-pf1-item-hints', { active: true, api: {
    addHandler: fn => handlers.push(fn), HintClass,
  } });
  const actor = {};
  const power = { id: 'power', name: 'Power', type: ABILITY_TYPE, actor, system: { linkedEquipmentId: 'weapon', enh: 3 } };
  const inherited = { name: 'Weapon bonus' };
  const direct = { name: 'Power bonus', 'ckl-roll-bonuses': { targets: [{ _getIdsFromItem: () => ['power'] }] } };
  const bonus = { label: 'Damage', getHints: () => ['+2 damage'] };
  const api = { utils: { handleBonusesFor(target, callback) {
    assert.equal(target, power);
    callback(bonus, inherited); callback(bonus, direct);
  } } };
  globalThis.RollBonuses = api;
  const { registerItemHint } = await nativeModule('item-hints.mjs', { api, truthiness: Boolean }, 'roll-bonuses');
  let nativeCalls = 0;
  registerItemHint(() => { nativeCalls++; return HintClass.create('Native RB hint', [], {}); });
  registerPowerHints();
  for (const callback of hooks.get('ready') ?? []) callback();
  assert.equal(handlers.length, 2, 'The real RB ready registration follows the Power setup adapter');
  const options = { changes: false, isIdentified: true, showSecrets: true, enhancement: 3 };
  assert.deepEqual(handlers[0](actor, power, options), [], 'The automatic equipment enhancement badge is removed');
  assert.deepEqual(handlers[1](actor, power, options), [{ label: 'Power bonus', classes: [], hint: 'Damage\n+2 damage' }]);
  assert.equal(nativeCalls, 0, 'Inherited and aggregated native RB hints are not built for linked Powers');
  power.system.linkedEquipmentId = '';
  assert.equal(handlers[1](actor, power, options)[0].label, 'Native RB hint');
  assert.equal(handlers[1](actor, { ...power, type: 'weapon' }, options)[0].label, 'Native RB hint');
  assert.equal(nativeCalls, 2);
  const other = function itemHintsHandler() { return [HintClass.create('Power custom hint', [], {})]; };
  game.modules.get('mkah-pf1-item-hints').api.addHandler(other);
  assert.equal(handlers[2], other, 'Damage Suite and other modules with the same callback name retain their own hints');
});
