import { MODULE_ID } from "./config.mjs";
import { getPool, applyPoolRules, scheduledRules } from "./pool.mjs";

function isLater(a, b) {
  return !b || a.round > b.round || (a.round === b.round && a.turn > b.turn);
}

function combatActors(combat) {
  return [...new Map([...combat.combatants].filter(entry => entry.actor).map(entry => [entry.actor.uuid, entry.actor])).values()];
}

async function runEvent(combat, timing, actor, position) {
  if (!actor || !(game.users.activeGM ?? actor.activeOwner)?.isSelf) return;
  const pool = getPool(actor);
  if (!pool || !scheduledRules(pool, timing).length) return;
  const epoch = combat.getFlag?.(MODULE_ID, "ruleEpoch") ?? "legacy";
  const marker = `flags.${MODULE_ID}.combatRules.${combat.id}.${epoch}.${timing}`;
  const guard = () => {
    const saved = foundry.utils.getProperty(pool, marker)
      ?? (epoch === "legacy" ? foundry.utils.getProperty(pool, `flags.${MODULE_ID}.combatGeneration.${combat.id}.${timing}`) : null);
    return isLater(position, saved);
  };
  try { await applyPoolRules(pool, { timing, update: { [marker]: position }, guard }); }
  catch (error) { ui.notifications.error(`${actor.name}: ${error.message}`); }
}

/** One active owner processes each actor, with saved markers to reject replays and rewinds. */
export async function processCombatGeneration(combat, changed, options) {
  if (!("turn" in changed || "round" in changed)) return;
  const from = options[MODULE_ID]?.from;
  const current = { round: combat.round, turn: combat.turn ?? -1 };
  if (!from) return;
  if (from.round >= 1 && current.round < 1) {
    for (const actor of combatActors(combat)) await runEvent(combat, "combatEnd", actor, from);
    return;
  }
  if (!combat.started || !isLater(current, from) || current.round < 1) return;
  if (from.round < 1) {
    for (const actor of combatActors(combat)) await runEvent(combat, "combatStart", actor, { round: 1, turn: -1 });
  }
  if (from.round >= 1 && from.turn >= 0) await runEvent(combat, "turnEnd", combat.turns[from.turn]?.actor, from);
  if (current.round > from.round) {
    for (const actor of combatActors(combat)) await runEvent(combat, "round", actor, { round: current.round, turn: -1 });
  }
  if (current.turn >= 0) await runEvent(combat, "turnStart", combat.combatant?.actor, current);
}

export async function processCombatEnd(combat) {
  if (!combat.started) return;
  const position = { round: combat.round, turn: combat.turn ?? -1 };
  for (const actor of combatActors(combat)) await runEvent(combat, "combatEnd", actor, position);
}

export function registerCombatGeneration() {
  Hooks.on("preUpdateCombat", (combat, changed, options) => {
    if (!("turn" in changed || "round" in changed)) return;
    options[MODULE_ID] = { ...options[MODULE_ID], from: { round: combat.round, turn: combat.turn ?? -1 } };
    if (combat.round < 1 && changed.round >= 1) changed[`flags.${MODULE_ID}.ruleEpoch`] = foundry.utils.randomID(8);
  });
  Hooks.on("updateCombat", processCombatGeneration);
  // Foundry's End Combat deletes the encounter; reset-to-round-zero is handled above.
  Hooks.on("deleteCombat", processCombatEnd);
}
