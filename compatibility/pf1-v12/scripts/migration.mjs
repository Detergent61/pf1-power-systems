import { MODULE_ID, ABILITY_TYPE } from './config.mjs';

/** PF1 deliberately excludes module item types from its world migration. */
export async function migratePowerDocument(item, { force = false } = {}) {
  if (item.type !== ABILITY_TYPE || !item.isOwner) return;
  if (!force && !Object.keys(item.system._pending ?? {}).length) return;
  const source = item.system.toObject(true, false);
  delete source._pending;
  return item.update({ system: new foundry.data.operators.ForcedReplacement(source) }, { pf1: { action: 'migration' } });
}

export async function migrateV12Powers() {
  if (!game.users.activeGM?.isSelf) return;
  const actors = new Map(game.actors.map(actor => [actor.uuid, actor]));
  for (const scene of game.scenes) for (const token of scene.tokens) {
    if (!token.isLinked && token.actor) actors.set(token.actor.uuid, token.actor);
  }
  try {
    for (const actor of actors.values()) for (const item of actor.items) await migratePowerDocument(item);
    for (const item of game.items) await migratePowerDocument(item);
  } catch (error) {
    console.error('PF1 Powers | v12 data migration failed', error);
    ui.notifications.error('PF1 Powers could not finish converting Powers to PF1 v12. See the console and reload to retry.');
  }
}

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
  Hooks.once('ready', migrateV12Powers);
  // Newly imported compendium data needs no compendium scan or package edits.
  for (const name of ['preCreateItem', 'preCreateActor']) Hooks.on(name, document => {
    const source = document.toObject();
    if (migratePowerReferences(source)) document.updateSource(source);
  });
  Hooks.on('preCreateItem', item => {
    if (item.type !== ABILITY_TYPE || !Object.keys(item.system._pending ?? {}).length) return;
    const source = item.system.toObject(true, false);
    delete source._pending;
    item.updateSource({ system: new foundry.data.operators.ForcedReplacement(source) });
  });
  Hooks.on('preCreateActor', actor => {
    const source = actor.toObject();
    let changed = false;
    for (const data of source.items ?? []) {
      const item = actor.items.get(data._id);
      if (item?.type !== ABILITY_TYPE || !Object.keys(item.system._pending ?? {}).length) continue;
      data.system = item.system.toObject(true, false);
      delete data.system._pending;
      changed = true;
    }
    if (changed) actor.updateSource({ items: source.items });
  });
}
