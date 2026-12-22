import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { installGlobals, nativeModule, Collection, FormulaRoll } from './helpers.mjs';
import { ABILITY_TYPE } from '../scripts/config.mjs';
import { prepareEquipment } from '../scripts/equipment.mjs';

let nativeAvailable = true, bonusesAvailable = true;
try { await access(new URL('../.references/pf1/module/utils/lib.mjs', import.meta.url)); }
catch { nativeAvailable = false; }
for (const file of ['action-type-helpers.mjs', 'weapon-group-override.mjs']) {
  try { await access(new URL(`../.references/roll-bonuses/${file}`, import.meta.url)); }
  catch { bonusesAvailable = false; }
}

test('linked equipment keeps PF1 prepared weapon traits usable by Roll Bonuses', { skip: !nativeAvailable }, async t => {
  installGlobals();
  foundry.abstract = { Document: class {}, DataModel: class {} };
  globalThis.PIXI = { DisplayObject: class {} };
  // Foundry v13 extends Sets with toObject; PF1 deepClone calls it and produces an array.
  const extensions = Object.fromEntries(['toObject', 'map'].map(key => [key, Object.getOwnPropertyDescriptor(Set.prototype, key)]));
  Object.defineProperties(Set.prototype, {
    toObject: { configurable: true, value() { return Array.from(this); } },
    map: { configurable: true, value(fn) { return new Set(Array.from(this, fn)); } },
  });
  try {
    const { deepClone } = await nativeModule('module/utils/lib.mjs', { RollPF: FormulaRoll });
    const { ItemPF } = await nativeModule('module/documents/item/item-pf.mjs', { ItemBasePF: class {} });
    pf1.utils = { deepClone };
    pf1.config.weaponGroups = { heavyBlades: 'Heavy Blades', natural: 'Natural' };
    pf1.config.spellDescriptors = { fire: 'Fire' };
    pf1.documents.item.ItemAttackPF = class {};
    pf1.documents.item.ItemSpellPF = class {};
    const helpers = bonusesAvailable ? await nativeModule('action-type-helpers.mjs', { api: { utils: {} } }, 'roll-bonuses') : null;

    function fixture() {
      const actor = { items: new Collection(), getRollData() { throw new Error('Trait preparation must not refresh actor roll data'); } };
      const weapon = { id: 'weapon', type: 'weapon', actor, isPhysical: true, isBroken: false,
        system: { subType: 'martial', weaponSubtype: '1h', enh: 3, weaponGroups: ['heavyBlades', 'Ghost Arms'] } };
      const power = { type: ABILITY_TYPE, actor, links: {}, system: {
        linkedEquipmentId: weapon.id, descriptors: ['fire'], uses: { autoDeductChargesCost: '2' }, actions: [{ name: 'Power action' }],
      }, _prepareTraits: ItemPF.prototype._prepareTraits };
      actor.items.set(weapon.id, weapon);
      ItemPF.prototype._prepareTraits.call(weapon);
      return { actor, weapon, power };
    }

    await t.test('native serialization reproduces the array conversion, while inherited traits retain Set operations', () => {
      const { weapon, power } = fixture();
      assert.ok(weapon.system.weaponGroups.total instanceof Set);
      const serialized = deepClone(weapon.system.weaponGroups);
      assert.ok(Array.isArray(serialized.total));
      assert.throws(() => serialized.total.has('natural'), /has is not a function/);
      prepareEquipment(power);
      for (const key of ['standard', 'custom', 'total']) assert.ok(power.system.weaponGroups[key] instanceof Set, key);
      assert.equal(power.system.weaponGroups.total.has('heavyBlades'), true);
      assert.equal(power.system.weaponGroups.total.has('Ghost Arms'), true);
      assert.deepEqual(power.system.weaponGroups.names, ['Heavy Blades', 'Ghost Arms']);
      assert.equal(power.system.descriptors.total.has('fire'), true);
    });

    await t.test('native Roll Bonuses classification accepts ordinary and natural linked powers', { skip: !helpers }, () => {
      const { weapon, power } = fixture();
      prepareEquipment(power);
      assert.equal(helpers.isNatural(power), false);
      assert.equal(helpers.isWeapon(power, { actionType: 'other' }), false);
      assert.equal(helpers.isWeapon(power, { actionType: 'msak' }), false);
      assert.equal(helpers.isWeapon(power, { actionType: 'mwak' }), true);
      weapon.system.weaponGroups.standard.add('natural');
      prepareEquipment(power);
      assert.equal(helpers.isNatural(power), true);
      assert.equal(helpers.isWeapon(power, { actionType: 'other' }), true);
      assert.equal(helpers.isNaturalSecondary(power, { naturalAttack: { primary: false } }), true);
    });

    await t.test('Roll Bonuses group overrides update the inherited native total without mutating the equipment', { skip: !helpers }, async () => {
      const { WeaponGroupOverride } = await nativeModule('weapon-group-override.mjs', {
        MODULE_NAME: 'ckl-roll-bonuses', BaseTargetOverride: class { static get key() { return 'group-override'; } },
        difference: (a, b) => a.filter(value => !b.includes(value)),
      }, 'roll-bonuses');
      const { weapon, power } = fixture();
      prepareEquipment(power);
      power.getFlag = () => ['natural', 'Mystic Arms'];
      WeaponGroupOverride.prepareSourceData(power, {});
      assert.equal(helpers.isNatural(power), true);
      assert.equal(power.system.weaponGroups.total.has('Mystic Arms'), true);
      assert.equal(weapon.system.weaponGroups.total.has('natural'), false);
      assert.equal(weapon.system.weaponGroups.total.has('Mystic Arms'), false);
      assert.notEqual(power.system.weaponGroups.standard, weapon.system.weaponGroups.standard);
    });

    await t.test('raw groups, subsequent equipment updates and unlinking retain the native behavior', { skip: !helpers }, () => {
      const { weapon, power } = fixture();
      const actions = power.system.actions, uses = power.system.uses;
      weapon.system.weaponGroups = ['natural'];
      prepareEquipment(power);
      assert.equal(helpers.isNatural(power), true);
      weapon.system.weaponGroups = ['heavyBlades'];
      ItemPF.prototype._prepareTraits.call(weapon);
      prepareEquipment(power);
      assert.equal(helpers.isNatural(power), false);
      assert.equal(power.system.weaponGroups.total.has('heavyBlades'), true);
      assert.equal(power.system.actions, actions);
      assert.equal(power.system.uses, uses);
      power.system.linkedEquipmentId = '';
      prepareEquipment(power);
      assert.equal(power.system.weaponGroups, undefined);
      assert.equal(helpers.isNatural(power), false);
    });
  } finally {
    for (const [key, descriptor] of Object.entries(extensions)) {
      if (descriptor) Object.defineProperty(Set.prototype, key, descriptor);
      else delete Set.prototype[key];
    }
    delete globalThis.PIXI;
  }
});
