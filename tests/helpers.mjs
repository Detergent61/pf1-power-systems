import { readFile } from "node:fs/promises";
import { RESOURCE_TYPES } from '../scripts/config.mjs';

/** Explicit saved presets for tests of worlds which used the old built-in templates. */
export function savedPoolPresets(overrides = []) {
  const byId = new Map(overrides.map(entry => [entry.id, entry]));
  return [
    ...Object.entries(RESOURCE_TYPES).map(([id, name]) => ({ id, name, abilities: [], ...byId.get(id) })),
    ...overrides.filter(entry => !(entry.id in RESOURCE_TYPES)),
  ];
}

export const projectRoot = new URL('../', import.meta.url);
export const MODULE_ID = "pf1-power-systems";
export const clone = value => structuredClone(value);
export const getProperty = (object, path) => path.split(".").reduce((value, key) => value?.[key], object);
export function setProperty(object, path, value) {
  const keys = path.split(".");
  const last = keys.pop();
  let target = object;
  for (const key of keys) target = target[key] ??= {};
  target[last] = value;
}
export function expandObject(data) {
  const result = {};
  for (const [key, value] of Object.entries(data)) setProperty(result, key, value);
  return result;
}
export function mergeObject(target, source) {
  for (const [key, value] of Object.entries(source)) {
    if (value && typeof value === "object" && !Array.isArray(value)) mergeObject(target[key] ??= {}, value);
    else target[key] = clone(value);
  }
  return target;
}

export class Collection extends Map {
  [Symbol.iterator]() { return this.values(); }
  find(fn) { return [...this.values()].find(fn); }
  filter(fn) { return [...this.values()].filter(fn); }
  map(fn) { return [...this.values()].map(fn); }
  some(fn) { return [...this.values()].some(fn); }
}

// Test stand-in for Foundry's dice evaluator; production always uses PF1 RollPF.
export class FormulaRoll {
  constructor(formula, data = {}) {
    this.formula = formula;
    this.data = data;
    this.isDeterministic = !/\d+d\d+/i.test(formula);
  }
  evaluateSync() {
    if (!this.isDeterministic) throw new Error("Dice require Foundry");
    const expression = this.formula.replace(/\[[^\]]*\]/g, '').replace(/@([a-zA-Z0-9_.]+)/g, (_, path) => {
      const value = getProperty(this.data, path);
      if (!Number.isFinite(value)) throw new Error(`Missing ${path}`);
      return String(value);
    });
    // Only trusted, fixed arithmetic expressions from these tests are evaluated.
    this.total = Function("floor", "min", "max", `return (${expression})`)(Math.floor, Math.min, Math.max);
    return this;
  }
  async evaluate() { return this.evaluateSync(); }
  static safeRollSync(formula, data) {
    try { return new this(formula, data).evaluateSync(); }
    catch (err) { return { total: 0, err }; }
  }
  static async safeRoll(formula, data) { return this.safeRollSync(formula, data); }
  static create(formula, data) { return new this(formula, data); }
}

export const hooks = new Map();
export const notices = [];
export function installGlobals() {
  globalThis.foundry = { utils: {
    getProperty, setProperty, expandObject, mergeObject, deepClone: clone, randomID: () => "action01",
    isEmpty: value => !value || Object.keys(value).length === 0,
    hasProperty: (object, path) => getProperty(object, path) !== undefined,
    diffObject: (_, value) => clone(value),
  } };
  globalThis.pf1 = { dice: { RollPF: FormulaRoll, D20RollPF: { standardRoll: "1d20" } }, documents: { item: {} }, applications: { item: {} }, config: {} };
  globalThis.Collection = Collection;
  globalThis.game = {
    user: { id: "gm", isGM: true, targets: new Set() },
    users: { activeGM: { isSelf: true } },
    settings: { get: (_, key) => key === 'resources' ? savedPoolPresets() : key === "rollMode" ? "publicroll" : false },
    i18n: { localize: key => key, format: key => key, has: () => false },
    modules: new Map([[MODULE_ID, {}]]),
    release: { generation: 13 },
  };
  globalThis.ui = { notifications: Object.fromEntries(["error", "warn"].map(key => [key, message => notices.push(message)])) };
  globalThis.Hooks = {
    events: {},
    on(key, callback) {
      if (!hooks.has(key)) hooks.set(key, []);
      hooks.get(key).push(callback);
      this.events[key] = hooks.get(key);
    },
    once(key, callback) { this.on(key, callback); },
    call(key, ...args) {
      for (const callback of hooks.get(key) ?? []) if (callback(...args) === false) return false;
      return true;
    },
    callAll(key, ...args) { for (const callback of hooks.get(key) ?? []) callback(...args); },
  };
  globalThis.canvas = { scene: {} };
}

export function makeActor({ hd = 8, wis = 4, id = "hero" } = {}) {
  return {
    id, uuid: `Actor.${id}`, documentName: "Actor", name: id, type: "character", isOwner: true,
    items: new Collection(), activeOwner: { isSelf: true }, system: { config: {} }, flags: {},
    getFlag(scope, key) { return this.flags[scope]?.[key]; },
    async setFlag(scope, key, value) { (this.flags[scope] ??= {})[key] = value; return this; },
    getActiveTokens: () => [],
    getRollData() {
      const data = { attributes: { hd: { total: hd }, bab: { total: 6 } }, abilities: {
        str: { mod: 2 }, dex: { mod: 1 }, con: { mod: 2 }, int: { mod: 1 }, wis: { mod: wis }, cha: { mod: 0 },
      }, resources: {} };
      for (const item of this.items) {
        if (item.getFlag(MODULE_ID, "pool")) data.resources.powerSystemPool = { value: item.system.uses.value };
      }
      Hooks.callAll("pf1GetRollData", this, data);
      return data;
    },
  };
}

export function makePool(actor, { value = 5, max = "10", flags = {} } = {}) {
  const pool = {
    id: "pool", type: "feat", name: "Natural Ki", actor, isOwner: true,
    system: { tag: "powerSystemPool", uses: { value, maxFormula: max, per: "charges" }, description: { value: "" } },
    flags: { [MODULE_ID]: { pool: true, ...flags } },
    getFlag(scope, key) { return this.flags[scope]?.[key]; },
    async update(data) {
      // Yield so concurrent write tests cover stale reads.
      await Promise.resolve();
      for (const [path, value] of Object.entries(data)) setProperty(this, path, clone(value));
      return this;
    },
  };
  actor.items.set(pool.id, pool);
  return pool;
}

/** Load the published PF1 classes, replacing imports with explicit test collaborators. */
export async function nativeModule(path, dependencies, reference = "pf1", transform = source => source) {
  const source = transform(await readFile(new URL(`../.references/${reference}/${path}`, import.meta.url), "utf8"));
  const key = `native${Object.keys(globalThis.__nativeModules ?? {}).length}`;
  (globalThis.__nativeModules ??= {})[key] = dependencies;
  const names = Object.keys(dependencies).join(", ");
  const code = `const { ${names} } = globalThis.__nativeModules.${key};\n` + source.replace(/^import [\s\S]*?;\r?$/gm, "") + `\n//# sourceURL=${reference}-reference/${path}`;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
}
