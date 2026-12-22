import { MODULE_ID } from './config.mjs';

/** Convert formula tokens in plain source data, leaving IDs and native resource tags intact. */
export function migratePowerReferences(data) {
  let changed = false;
  for (const [key, value] of Object.entries(data ?? {})) {
    if (typeof value === 'string') {
      const formula = value.replace(/@powerSystem\./g, '@powers.');
      if (formula !== value) { data[key] = formula; changed = true; }
    } else if (value && typeof value === 'object') {
      changed = migratePowerReferences(value) || changed;
    }
  }
  return changed;
}

function formulaUpdate(source) {
  const update = {};
  for (const key of ['system', 'flags', 'effects']) {
    if (migratePowerReferences(source[key])) update[key] = source[key];
  }
  return update;
}

/** Run once on the active GM. Native Actor updates also cover unlinked token actors. */
export async function migrateWorldPowerReferences() {
  if (!game.users.activeGM?.isSelf || game.settings.get(MODULE_ID, 'powerFormulaMigration')) return;
  const migrateActor = async actor => {
    const source = actor.toObject();
    const update = formulaUpdate(source);
    const items = (source.items ?? []).flatMap(item => {
      const patch = formulaUpdate(item);
      return Object.keys(patch).length ? [{ _id: item._id, ...patch }] : [];
    });
    if (items.length) update.items = items;
    if (Object.keys(update).length) await actor.update(update);
  };
  try {
    for (const actor of game.actors) await migrateActor(actor);
    for (const scene of game.scenes) {
      for (const token of scene.tokens) {
        if (!token.isLinked && token.actor) await migrateActor(token.actor);
      }
    }
    for (const item of game.items) {
      const update = formulaUpdate(item.toObject());
      if (Object.keys(update).length) await item.update(update);
    }
    const resources = foundry.utils.deepClone(game.settings.get(MODULE_ID, 'resources'));
    if (migratePowerReferences(resources)) await game.settings.set(MODULE_ID, 'resources', resources);
    await game.settings.set(MODULE_ID, 'powerFormulaMigration', true);
  } catch (error) {
    console.error('PF1 Powers | Formula migration failed', error);
    ui.notifications.error('PF1 Powers could not finish converting formulas. Reload to retry; see the console for details.');
  }
}

export function registerPowerFormulaMigration() {
  game.settings.register(MODULE_ID, 'powerFormulaMigration', { scope: 'world', config: false, type: Boolean, default: false });
  Hooks.once('ready', migrateWorldPowerReferences);
  // Newly imported compendium data needs no compendium scan or package edits.
  for (const name of ['preCreateItem', 'preCreateActor']) Hooks.on(name, document => {
    const source = document.toObject();
    if (migratePowerReferences(source)) document.updateSource(source);
  });
}
