import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { installGlobals, nativeModule, FormulaRoll } from './helpers.mjs';
import { createAbilitySheet } from '../scripts/ability.mjs';

let available = true;
try { await access(new URL('../.references/pf1/module/applications/item/item-sheet.mjs', import.meta.url)); }
catch { available = false; }

test('Power Cost accepts ranges without PF1 formula warnings and retains native validation for other formulas', { skip: !available }, async () => {
  installGlobals();
  globalThis.ItemSheet = class {};
  const formulas = [];
  globalThis.Roll = { create(formula) { formulas.push(formula); return new FormulaRoll(formula); } };
  const { ItemSheetPF } = await nativeModule('module/applications/item/item-sheet.mjs', {});
  pf1.applications.item.ItemSheetPF = ItemSheetPF;
  const PowerSheet = createAbilitySheet();
  const sheet = Object.create(PowerSheet.prototype);
  const classes = new Set(['formula']);
  const field = {
    name: 'system.uses.autoDeductChargesCost', value: '1 to 9', dataset: {}, validityMessage: '',
    classList: { add: key => classes.add(key), remove: key => classes.delete(key), contains: key => classes.has(key) },
    setCustomValidity(message) { this.validityMessage = message; },
  };
  // Reproduce the reported warning through the actual PF1 11.11 validator first.
  await ItemSheetPF.prototype._validateFormula.call(sheet, field);
  assert.equal(classes.has('invalid'), true);
  assert.ok(field.validityMessage);
  for (const value of ['1 to 9', '4 or 6', '0 to 2', '1(+)', '10(-)']) {
    field.value = value;
    await sheet._validateFormula(field);
    assert.equal(field.validityMessage, '');
    assert.equal(classes.has('invalid'), false);
    assert.equal(field.dataset.tooltip, undefined);
    assert.equal(field.value, value);
  }
  assert.deepEqual(formulas, ['1 to 9']);
  field.value = '9 to 1';
  await sheet._validateFormula(field);
  assert.match(field.validityMessage, /ascending/);
  field.value = '9007199254740992(-)';
  await sheet._validateFormula(field);
  assert.match(field.validityMessage, /bounds/);
  field.value = '2 + 3';
  await sheet._validateFormula(field);
  assert.equal(field.validityMessage, '');
  assert.equal(formulas.at(-1), '2 + 3');
  field.name = 'system.anotherFormula'; field.value = '1 to 9';
  await sheet._validateFormula(field);
  assert.ok(field.validityMessage);
  assert.equal(classes.has('invalid'), true);
});
