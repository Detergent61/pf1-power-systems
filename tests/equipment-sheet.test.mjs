import test from "node:test";
import assert from "node:assert/strict";
import { installGlobals, makeActor, notices } from "./helpers.mjs";
import { createAbilitySheet } from "../scripts/ability.mjs";
import { ABILITY_TYPE } from "../scripts/config.mjs";

test("equipment drops link only inventory items on the power's owning actor", async () => {
  installGlobals();
  pf1.applications.item.ItemSheetPF = class {
    async _onDrop() { this.nativeDrops = (this.nativeDrops ?? 0) + 1; }
    activateListeners() {}
  };
  const Sheet = createAbilitySheet();
  const actor = makeActor();
  const sheet = new Sheet();
  sheet.isEditable = true;
  const updates = [];
  sheet.item = { actor, system: { linkedEquipmentId: '' }, async update(data) {
    updates.push(data);
    this.system.linkedEquipmentId = data['system.linkedEquipmentId'];
  } };
  const weapon = { id: 'weapon', actor, type: 'weapon', isPhysical: true };
  const otherActor = makeActor({ id: 'other' });
  const documents = new Map([
    ['Actor.hero.Item.weapon', weapon],
    ['Actor.other.Item.weapon', { ...weapon, actor: otherActor }],
    ['Item.weapon', { ...weapon, actor: null }],
    ['Actor.hero.Item.spell', { id: 'spell', actor, type: 'spell' }],
    ['Actor.hero.Item.power', { id: 'power', actor, type: ABILITY_TYPE, isQuasiPhysical: true }],
  ]);
  globalThis.fromUuid = async uuid => documents.get(uuid);
  foundry.applications = { ux: { TextEditor: { implementation: { getDragEventData: event => event.data } } } };
  function drop(uuid, type = 'Item', inField = true) {
    return { data: { type, uuid }, target: { closest: () => inField }, preventDefault() {}, stopPropagation() {} };
  }
  await sheet._onDrop(drop('Actor.hero.Item.weapon'));
  assert.deepEqual(updates, [{ 'system.linkedEquipmentId': 'weapon' }]);
  for (const uuid of ['Actor.other.Item.weapon', 'Item.weapon', 'Actor.hero.Item.spell', 'Actor.hero.Item.power', 'Item.missing']) {
    await sheet._onDrop(drop(uuid));
  }
  await sheet._onDrop(drop('Actor.hero.Item.weapon', 'pf1Action'));
  assert.equal(updates.length, 1);
  assert.match(notices.at(-1), /this character's inventory/);
  sheet.isEditable = false;
  await sheet._onDrop(drop('Actor.hero.Item.weapon'));
  assert.equal(updates.length, 1);
  sheet.isEditable = true;
  sheet.item.actor = null;
  await sheet._onDrop(drop('Actor.hero.Item.weapon'));
  assert.equal(updates.length, 1);
  await sheet._onDrop(drop('Actor.hero.Item.weapon', 'pf1Action', false));
  assert.equal(sheet.nativeDrops, 1, 'Other drops keep the native PF1 handler');

  const callbacks = {};
  const html = [{ querySelector: selector => ({ addEventListener: (_, fn) => { callbacks[selector] = fn; } }) }];
  sheet.item.linkedEquipment = { sheet: { render: value => { sheet.opened = value; } } };
  sheet.activateListeners(html);
  callbacks['.pps-equipment-open']({ preventDefault() {} });
  assert.equal(sheet.opened, true);
  await callbacks['.pps-equipment-remove']({ preventDefault() {} });
  assert.equal(sheet.item.system.linkedEquipmentId, '');
  assert.equal(updates.length, 2);
});
