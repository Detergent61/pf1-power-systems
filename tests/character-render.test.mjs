import test from 'node:test';
import assert from 'node:assert/strict';
import { installGlobals, MODULE_ID } from './helpers.mjs';
import { installLibWrapperGuard } from './lib-wrapper-helper.mjs';
import { registerActorTab, DESCRIPTION_PATH } from '../scripts/sheet.mjs';

test('character and NPC render wrappers share a registration and discard only their hidden Powers summaries', async () => {
  installGlobals();
  pf1.config.sheetSections = { combat: {} };
  globalThis.HTMLElement = class { querySelector() { return null; } };
  let renders = 0;
  globalThis.ActorSheet = class {
    async _renderInner() { renders++; return [new HTMLElement()]; }
  };
  class PFActorSheet extends ActorSheet {
    constructor(type = 'character') {
      super();
      this.actor = { type, getFlag: () => undefined };
      this._expandedItems = new Set(['power-systems.power-system-abilities-common.power', 'features.misc.feat']);
    }
    activateListeners() { this.bound = true; }
    _prepareItems(context) { context.features = [{ items: [...context.items] }]; }
    activateEditor(_name, _options, content) { return content; }
    _getTooltipContext(_id, context) { context.native = true; }
  }
  class CharacterSheet extends PFActorSheet {}
  class NPCSheet extends PFActorSheet { constructor() { super('npc'); } }
  pf1.applications.actor = { ActorSheetPF: PFActorSheet, ActorSheetPFCharacter: CharacterSheet, ActorSheetPFNPC: NPCSheet };
  const guard = await installLibWrapperGuard();
  try {
    registerActorTab();
    for (const Sheet of [CharacterSheet, NPCSheet]) {
      const sheet = new Sheet();
      const html = await sheet._renderInner({});
      assert.deepEqual([...sheet._expandedItems], ['features.misc.feat']);
      sheet.activateListeners(html);
      assert.equal(sheet.bound, true);
      const contextItems = [
        { type: 'feat', document: { flags: { [MODULE_ID]: { pool: true } } } },
        { type: 'feat', document: { flags: {} } },
      ];
      const prepared = { items: contextItems };
      sheet._prepareItems(prepared);
      assert.deepEqual(prepared.features[0].items, [contextItems[1]]);
      assert.equal(prepared.items, contextItems);
      assert.equal(sheet.activateEditor(DESCRIPTION_PATH, {}, undefined), '');
      const context = {};
      await sheet._getTooltipContext('item.other.damage', context);
      assert.equal(context.native, true);
      assert.ok(Sheet.EDIT_TRACKING.includes(`flags.${MODULE_ID}.description`));
    }
    const vehicle = new PFActorSheet('vehicle');
    await vehicle._renderInner({});
    assert.equal(vehicle._expandedItems.size, 2, 'Other actor types keep their state');
    await new ActorSheet()._renderInner({});
    assert.equal(renders, 4);
    if (guard) {
      assert.deepEqual(guard.errors, []);
      assert.deepEqual(guard.removals, []);
      assert.deepEqual(guard.registrations, [
        { target: 'ActorSheet.prototype._renderInner', type: 'WRAPPER' },
        { target: 'pf1.applications.actor.ActorSheetPF.prototype._prepareItems', type: 'WRAPPER' },
        { target: 'pf1.applications.actor.ActorSheetPF.prototype.activateListeners', type: 'WRAPPER' },
        { target: 'pf1.applications.actor.ActorSheetPF.prototype.activateEditor', type: 'WRAPPER' },
        { target: 'pf1.applications.actor.ActorSheetPF.prototype._getTooltipContext', type: 'MIXED' },
      ]);
    }
  } finally {
    delete globalThis.libWrapper;
    delete globalThis.ActorSheet;
    delete globalThis.HTMLElement;
  }
});
