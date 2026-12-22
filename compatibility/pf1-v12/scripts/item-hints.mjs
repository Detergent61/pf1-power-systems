import { ABILITY_TYPE } from "./config.mjs";

const ROLL_BONUSES = 'ckl-roll-bonuses';

/** Preserve native provider badges and show received bonuses only for explicit Power targets. */
export function directPowerBonusHints(item, HintClass, bonuses = globalThis.RollBonuses) {
  const hints = [];
  const sourceData = item[ROLL_BONUSES];
  const targetHints = [];
  for (const target of sourceData?.targets ?? []) {
    const details = target.getHints(item);
    if (details?.length) targetHints.push([...new Set([target.label, ...details])].join('\n'));
  }
  if (targetHints.length) hints.push(HintClass.create(bonuses.utils.localize('targets'), [], { hint: targetHints.join('\n\n') }));
  for (const bonus of sourceData?.bonuses ?? []) {
    let details = bonus.getHints(item);
    if (!details?.length) continue;
    if (details.length === 1 && details[0] === bonus.label) details = [];
    hints.push(HintClass.create(bonus.label, [], { hint: details.join('\n') }));
  }
  const groups = new Map();
  bonuses.utils.handleBonusesFor(item.defaultAction ?? item, (bonus, source) => {
    if (source === item) return; // Already described by the native provider badges above.
    const direct = source[ROLL_BONUSES]?.targets.some(target =>
      target._getIdsFromItem?.(source).includes(item.id));
    if (!direct) return;
    const details = bonus.getHints(source, item);
    if (!details?.length) return;
    const text = [bonus.label, ...(details.length === 1 && details[0] === bonus.label ? [] : details)].join('\n');
    if (!groups.has(source)) groups.set(source, []);
    groups.get(source).push(text);
  });
  return hints.concat([...groups].map(([source, descriptions]) => HintClass.create(source.name, [], { hint: descriptions.join('\n\n') })));
}

/** Item Hints' built-in type switch omits module-defined Items. Use its extension API. */
export function registerPowerHints() {
  const hints = game.modules.get("mkah-pf1-item-hints");
  if (!hints?.active || !hints.api?.addHandler) return;
  const { HintClass } = hints.api;
  if (globalThis.RollBonuses?.utils?.handleBonusesFor) {
    const addHandler = hints.api.addHandler;
    // Roll Bonuses 2.23.2 registers its adapter at ready. Damage Suite uses the same
    // callback name, so also recognize RB's dispatch body at registration time.
    hints.api.addHandler = function (handler) {
      if (handler.name !== 'itemHintsHandler' || !Function.prototype.toString.call(handler).includes('func(hintcls, actor, item, data)')) {
        return addHandler.call(this, handler);
      }
      return addHandler.call(this, (actor, item, options) => {
        if (item.type === ABILITY_TYPE && item.system.linkedEquipmentId && actor === item.actor) {
          return directPowerBonusHints(item, HintClass);
        }
        return handler(actor, item, options);
      });
    };
  }
  hints.api.addHandler((actor, item, options) => {
    if (item.type !== ABILITY_TYPE || !options.changes || !options.isIdentified) return [];
    if (!item.changes?.size) return [];
    const targets = pf1.utils.internal.getBuffTargets("buffs", { actor, item });
    return item.changes.map(change => {
      const label = targets[change.target]?.label ?? change.target ?? game.i18n.localize("PF1.Missing");
      // Match Item Hints' estimate convention, including dice minimized to one per die.
      let estimate = change.formula;
      try {
        const roll = new pf1.dice.RollPF(change.formula, options.rollData).evaluateSync({ minimize: true });
        if (!roll.warning && Number.isFinite(roll.total)) estimate = `~${roll.total}`;
      } catch { /* Leave unresolved formulas visible. */ }
      const type = pf1.config.bonusTypes[change.type] ?? change.type;
      return HintClass.create(label, ["change"], {
        hint: `${game.i18n.localize("PF1.Change")}: ${label} = ${estimate}${type ? ` (${type})` : ""}`,
      });
    });
  });
}
