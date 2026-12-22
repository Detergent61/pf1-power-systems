import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePowerCost, validatePowerCost, actionPowerCost, powerCostDisplay } from '../scripts/costs.mjs';
import { installGlobals, FormulaRoll } from './helpers.mjs';

test('cost displays resolve formulas once, retain ranges and unresolved formulas, and avoid preview dice rolls', () => {
  installGlobals();
  let rolls = 0, evaluations = 0;
  pf1.dice.RollPF = class extends FormulaRoll {
    constructor(...args) { super(...args); rolls++; }
    evaluateSync() { evaluations++; return super.evaluateSync(); }
  };
  assert.deepEqual(powerCostDisplay('2'), { label: '2', showCost: true });
  assert.deepEqual(powerCostDisplay('0 to 2'), { label: '0 to 2', showCost: true });
  assert.equal(rolls, 0);
  const data = { powers: { value: 3 } };
  assert.deepEqual(powerCostDisplay('@powers.value', data), { label: '3', showCost: true });
  assert.equal(rolls, 1);
  assert.deepEqual(powerCostDisplay('@powers.value - 3', data), { label: '0', showCost: false });
  assert.deepEqual(powerCostDisplay('@missing'), { label: '@missing', showCost: true });
  const evaluated = evaluations;
  assert.deepEqual(powerCostDisplay('1d6'), { label: '1d6', showCost: true });
  assert.equal(evaluations, evaluated);
});

test('explicit ranges and alternatives bound whole-point selections while ordinary formulas stay native', () => {
  for (const formula of ['1', '0', '1 - 9', '@abilities.wis.mod + 1', 'max(1, 4)']) assert.equal(parsePowerCost(formula), null);
  const range = parsePowerCost('1 to 9');
  assert.equal(validatePowerCost(range, 1), 1);
  assert.equal(validatePowerCost(range, 9), 9);
  for (const value of [0, 10, 1.5, NaN, Infinity]) assert.throws(() => validatePowerCost(range, value), /Choose/);
  const choices = parsePowerCost('4 or 6');
  assert.equal(validatePowerCost(choices, 4), 4);
  assert.equal(validatePowerCost(choices, 6), 6);
  assert.throws(() => validatePowerCost(choices, 5), /Choose/);
  assert.equal(validatePowerCost(parsePowerCost('0 to 2'), 0), 0);
  for (const text of ['9 to 1', '4 or bad', '9007199254740992 to 9007199254740993']) {
    const invalid = parsePowerCost(text);
    assert.ok(invalid.error);
    assert.equal(invalid.label, text);
    assert.throws(() => validatePowerCost(invalid, 0));
  }
});

test('action cost overrides determine whether and how a power has variable cost', () => {
  const item = { system: { uses: { autoDeductChargesCost: '1 to 9' } } };
  assert.equal(actionPowerCost(item, { uses: { autoDeductChargesCost: '' } }).maximum, 9);
  assert.equal(actionPowerCost(item, { uses: { autoDeductChargesCost: '0' } }), null);
  assert.deepEqual(actionPowerCost(item, { uses: { autoDeductChargesCost: '4 or 6' } }).choices, [4, 6]);
});

test('inclusive cost bounds allow the stated amount and integers above or below it', () => {
  const above = parsePowerCost('1(+)');
  const below = parsePowerCost('10(-)');
  assert.equal(validatePowerCost(above, 1), 1);
  assert.equal(validatePowerCost(above, Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
  assert.equal(validatePowerCost(below, 0), 0);
  assert.equal(validatePowerCost(below, 10), 10);
  for (const value of [-1, 0, 2.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => validatePowerCost(above, value), /Choose/);
  }
  for (const value of [-1, 9.5, 11]) assert.throws(() => validatePowerCost(below, value), /Choose/);
  assert.equal(parsePowerCost(' 1 ( + ) ').label, '1(+)');
  assert.equal(validatePowerCost(parsePowerCost('1(-)'), 0), 0);
  assert.equal(validatePowerCost(parsePowerCost('9007199254740991(+)'), Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
  for (const text of ['9007199254740992(+)', '9007199254740992(-)']) {
    const spec = parsePowerCost(text);
    assert.ok(spec.error);
    assert.throws(() => validatePowerCost(spec, 0), /bounds/);
  }
  for (const text of ['1(+)', '10(-)']) assert.deepEqual(powerCostDisplay(text), { label: text, showCost: true });
  assert.deepEqual(powerCostDisplay('0(-)'), { label: '0(-)', showCost: false });
  assert.equal(validatePowerCost(parsePowerCost('0(-)'), 0), 0);
  assert.equal(validatePowerCost(parsePowerCost('0(+)'), 0), 0);
});
