import { MODULE_ID, RESOURCE_TYPES, DEFAULT_POOL_IMAGE } from "./config.mjs";
import { resourceChoices, resourceDefinitions } from "./resources.mjs";
import { evaluateFormula } from "./formula.mjs";
export { evaluateFormula } from "./formula.mjs";

const pending = new WeakMap();

export function getPool(actor) {
  if (!actor?.items) return;
  // PF1/Foundry maintain this type index as embedded Items change.
  const features = actor.itemTypes?.feat ?? actor.items;
  return features?.find(item => item.type === "feat" && item.flags?.[MODULE_ID]?.pool === true);
}

export function poolSettings(pool) {
  const saved = pool?.flags[MODULE_ID] ?? {};
  const generation = Array.isArray(saved.generation) ? saved.generation : saved.generation ? [{ id: "legacy", ...saved.generation }] : [];
  const automatic = rules => rules.filter(rule => rule.timing !== "manual").map(rule => ({ ...rule }));
  return {
    resource: saved.resource ?? "naturalKi", variant: saved.variant ?? "", ability: saved.ability ?? "wis",
    generation: automatic(generation), reset: automatic(Array.isArray(saved.reset) ? saved.reset : []),
    uniquePowers: saved.uniquePowers ?? {},
    esotericPowers: saved.esotericPowers ?? {},
  };
}

export function poolName(settings, base = resourceChoices({ includeDeleted: true })[settings.resource] ?? RESOURCE_TYPES.custom) {
  return settings.variant.trim() ? `${settings.variant.trim()} (${base})` : base;
}

export function poolDisplayName(pool, definitions = resourceDefinitions({ includeDeleted: true })) {
  const saved = pool?.flags[MODULE_ID] ?? {};
  const definition = definitions.find(entry => entry.id === (saved.resource ?? "naturalKi"));
  return definition ? poolName({ variant: saved.variant ?? "" }, definition.name) : pool?.name ?? RESOURCE_TYPES.custom;
}

export function poolMaximum(pool, data) {
  if (!pool) return 0;
  data ??= pool.actor.getRollData();
  if (data.powers?.error) throw new Error(data.powers.error);
  return data.powers?.max ?? powerRollData(pool.actor, data).max;
}

export function poolValue(pool, maximum = poolMaximum(pool)) {
  return Math.min(maximum, Math.max(0, Math.floor(pool?.system.uses.value ?? 0)));
}

export function powerRollData(actor, data, { lazy = false } = {}) {
  const pool = getPool(actor);
  // Roll data needs only identity, not copies of every generation/reset rule.
  const saved = pool?.flags[MODULE_ID] ?? {};
  const resource = pool ? saved.resource ?? "naturalKi" : "";
  const ability = saved.ability ?? "wis";
  const result = {
    resource, variant: saved.variant ?? "", ability,
    abilityMod: data.abilities?.[ability]?.mod ?? 0, level: data.attributes?.hd?.total ?? 0,
    value: 0, max: 0, dc: 0,
    isNaturalKi: Number(resource === "naturalKi"), isResonance: Number(resource === "resonance"),
    isChrysos: Number(resource === "chrysos"), isPsi: Number(resource === "psi"),
    isMana: Number(resource === "mana"), isCombatStamina: Number(resource === "combatStamina"),
    isCustom: Number(resource === "custom" || (resource !== "" && !(resource in RESOURCE_TYPES))),
  };
  if (!pool) return result;
  result.dc = 10 + Math.floor(result.level / 2) + result.abilityMod;
  const formula = pool.system.uses.maxFormula;
  const points = pool.system.uses.value;
  // Use the supplied roll data to avoid recursing through Actor#getRollData.
  const calculate = () => {
    result.max = Math.max(0, Math.floor(evaluateFormula(formula, { ...data, powers: result })));
    result.value = Math.min(result.max, Math.max(0, Math.floor(points ?? 0)));
  };
  if (!lazy) { calculate(); return result; }

  // PF1 refreshes actor statistics for every Change. Ordinary formulas need no pool roll.
  // Resolve once inside this native roll-data snapshot; PF1's reset supplies the next one.
  const resolve = () => {
    for (const key of ['max', 'value', 'error']) delete result[key];
    Object.assign(result, { max: 0, value: 0 });
    try { calculate(); }
    catch (error) { Object.assign(result, { max: 0, value: 0, dc: 0, error: error.message }); }
  };
  for (const key of ['max', 'value', 'error']) Object.defineProperty(result, key, {
    configurable: true, enumerable: key !== 'error',
    get() { resolve(); return result[key]; },
    set(value) { resolve(); result[key] = value; },
  });
  return result;
}

/** Serialize writes on this client, including the final spend in PF1's action pipeline. */
export function withPoolLock(pool, operation) {
  const previous = pending.get(pool) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(operation);
  pending.set(pool, current);
  return current.finally(() => { if (pending.get(pool) === current) pending.delete(pool); });
}

export async function adjustPool(pool, amount, { set = false, spend = false, update = {}, guard } = {}) {
  if (!pool?.isOwner) throw new Error("You must own the personal resource pool to change it.");
  if (!Number.isSafeInteger(amount)) throw new Error("Resource points must be whole numbers.");
  return withPoolLock(pool, async () => {
    if (guard && !guard()) return;
    const maximum = poolMaximum(pool);
    const value = poolValue(pool, maximum);
    if (spend && value + amount < 0) throw new Error("Insufficient resource points.");
    const next = Math.min(maximum, Math.max(0, set ? amount : value + amount));
    if (next === pool.system.uses.value && Object.keys(update).length === 0) return pool;
    return pool.update({ ...update, "system.uses.value": next });
  });
}

/** Use the same d20 dialog and chat workflow as ActorPF.rollCL. */
export function rollPowerLevel(actor, options = {}) {
  const rollData = options.rollData ?? actor.getRollData();
  const power = rollData.powers ?? powerRollData(actor, rollData);
  if (power.error) throw new Error(power.error);
  const abilityName = pf1.config.abilities[power.ability] ?? power.ability;
  return pf1.dice.d20Roll({
    ...options, rollData,
    parts: [`${power.level}[${game.i18n.localize("PF1.HitDice")}]`, `${power.abilityMod}[${abilityName}]`],
    flavor: "Power Level Check", subject: { core: "powerLevel" },
    speaker: ChatMessage.implementation.getSpeaker({ actor, token: options.token ?? actor.token }),
  });
}

export function poolCreationData(definition) {
  return {
    name: definition?.name ?? "Natural Ki", type: "feat", img: definition?.img || DEFAULT_POOL_IMAGE,
    system: {
      subType: "misc", tag: "powerSystemPool", abilityType: "na",
      uses: { per: "charges", value: 0, maxFormula: definition?.maximum ?? "@attributes.hd.total", cost: "0" },
    },
    flags: { [MODULE_ID]: { pool: true, ...poolSettings(), ...(definition ? {
      resource: definition.id,
      generation: definition.generation.map(rule => ({ ...rule })), reset: definition.reset.map(rule => ({ ...rule })),
    } : {}) } },
  };
}

export function scheduledRules(pool, timing) {
  const settings = poolSettings(pool);
  return [...settings.reset, ...settings.generation].filter(rule => rule.timing === timing);
}

/** Evaluate a complete event before saving, applying resets before generation. */
export function calculateRules(pool, rules) {
  const data = pool.actor.getRollData();
  const maximum = poolMaximum(pool, data);
  let value = poolValue(pool, maximum);
  for (const rule of rules) {
    const powers = { ...data.powers, max: maximum, value };
    const amount = evaluateFormula(rule.formula, { ...data, powers });
    if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("Rule amounts must be whole numbers, zero or greater.");
    if (!["add", "set", "spend"].includes(rule.operation)) throw new Error("Choose Add, Set, or Expend.");
    value = Math.min(maximum, Math.max(0, rule.operation === "set" ? amount : value + (rule.operation === "spend" ? -amount : amount)));
  }
  return value;
}

export async function applyPoolRules(pool, { timing, kind, ruleId, update = {}, guard } = {}) {
  if (!pool?.isOwner) throw new Error("You must own the personal resource pool to change it.");
  return withPoolLock(pool, async () => {
    if (guard && !guard()) return;
    const rules = timing ? scheduledRules(pool, timing) : poolSettings(pool)[kind ?? "generation"].filter(rule => !ruleId || rule.id === ruleId);
    if (!rules.length) return;
    const value = calculateRules(pool, rules);
    if (value === pool.system.uses.value && Object.keys(update).length === 0) return pool;
    return pool.update({ ...update, "system.uses.value": value });
  });
}

export function generatePool(pool, update = {}, guard) {
  return applyPoolRules(pool, { kind: "generation", update, guard });
}

/** Add the pool update to PF1's own rest transaction, including legacy daily pools. */
export function prepareDailyRules(actor, options, operations) {
  if (!options.restoreDailyUses) return;
  const pool = getPool(actor);
  if (!pool) return;
  const rules = scheduledRules(pool, "day");
  if (!rules.length) return;
  try {
    const value = calculateRules(pool, rules);
    let operation = operations.find(op => op.action === 'update' && op.documentName === 'Item' && op.parent === actor);
    if (!operation) operations.push(operation = { action: 'update', documentName: 'Item', parent: actor, updates: [] });
    const itemUpdates = operation.updates;
    let update = itemUpdates.find(update => update._id === pool.id);
    if (!update) itemUpdates.push(update = { _id: pool.id });
    foundry.utils.setProperty(update, "system.uses.value", value);
  } catch (error) {
    ui.notifications.error(`${actor.name}: ${error.message}`);
    return false;
  }
}
