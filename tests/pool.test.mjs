import test from "node:test";
import assert from "node:assert/strict";
import { installGlobals, makeActor, makePool, MODULE_ID, hooks, notices, FormulaRoll } from "./helpers.mjs";
import { poolSettings, poolName, poolValue, poolMaximum, powerRollData, adjustPool, generatePool, evaluateFormula, applyPoolRules, prepareDailyRules, rollPowerLevel } from "../scripts/pool.mjs";
import { savePoolField, createPool, editPoolRule } from "../scripts/sheet.mjs";
import { processCombatGeneration, processCombatEnd, registerCombatGeneration } from "../scripts/combat.mjs";
import { migratePowerReferences } from '../scripts/migration.mjs';

installGlobals();

test("resource variants keep their base identity and expose usable numeric roll data", () => {
  const actor = makeActor();
  const pool = makePool(actor, { max: "@attributes.hd.total + @abilities.wis.mod", flags: { resource: "naturalKi", variant: "Blood" } });
  const data = powerRollData(actor, actor.getRollData());
  assert.equal(poolName(poolSettings(pool)), "Blood (Natural Ki)");
  assert.equal(data.resource, "naturalKi");
  assert.equal(data.isNaturalKi, 1);
  assert.equal(data.isMana, 0);
  assert.equal(data.max, 12);
  assert.equal(data.dc, 18);
});

test("an unconfigured character has no base resource identity", () => {
  const actor = makeActor();
  const data = powerRollData(actor, actor.getRollData());
  assert.equal(data.resource, "");
  assert.equal(data.isNaturalKi, 0);
  assert.equal(data.isCustom, 0);
});

test('Esoteric visibility overrides are independent of Exceptional overrides and survive pool changes', async () => {
  const actor = makeActor();
  const pool = makePool(actor, { flags: { resource: 'mana' } });
  await savePoolField(pool, 'esotericPowers', true);
  await savePoolField(pool, 'uniquePowers', false);
  pool.flags[MODULE_ID].resource = 'combatStamina';
  await savePoolField(pool, 'esotericPowers', false);
  assert.deepEqual(poolSettings(pool).esotericPowers, { mana: true, combatStamina: false });
  assert.deepEqual(poolSettings(pool).uniquePowers, { mana: false });
});

test('Combat Stamina retains its base identity and Unique Powers visibility is saved independently for every pool', async () => {
  const actor = makeActor();
  const pool = makePool(actor, { flags: { resource: 'combatStamina', variant: 'Vigor' } });
  const data = powerRollData(actor, actor.getRollData());
  assert.equal(poolName(poolSettings(pool)), 'Vigor (Combat Stamina)');
  assert.equal(data.isCombatStamina, 1);
  assert.equal(data.isCustom, 0);
  await savePoolField(pool, 'uniquePowers', false);
  assert.equal(poolSettings(pool).uniquePowers.combatStamina, false);
  await savePoolField(pool, 'resource', 'mana');
  assert.equal(poolSettings(pool).uniquePowers.mana, undefined);
  await savePoolField(pool, 'uniquePowers', false);
  await savePoolField(pool, 'resource', 'naturalKi');
  await savePoolField(pool, 'uniquePowers', true);
  assert.equal(poolSettings(pool).uniquePowers.naturalKi, true);
  assert.equal(poolSettings(pool).uniquePowers.mana, false);
  assert.equal(poolSettings(pool).uniquePowers.combatStamina, false);
});

test('Power Ability always drives the fixed half-HD DC and validates the selection', async () => {
  const actor = makeActor({ hd: 9 });
  const base = actor.getRollData.bind(actor);
  actor.getRollData = () => ({ ...base(), abilities: { wis: { mod: 4 }, cha: { mod: 6 } } });
  pf1.config.abilities = { wis: 'Wisdom', cha: 'Charisma' };
  const pool = makePool(actor, { flags: { dc: '99' } });
  await savePoolField(pool, 'ability', 'cha');
  let data = powerRollData(actor, actor.getRollData());
  assert.equal(data.ability, 'cha');
  assert.equal(data.abilityMod, 6);
  assert.equal(data.level, 9);
  assert.equal(data.dc, 20);
  await savePoolField(pool, 'dc', '12 + @abilities.wis.mod');
  data = powerRollData(actor, actor.getRollData());
  assert.equal(data.dc, 20);
  assert.equal(poolSettings(pool).dc, undefined);
  assert.equal(pool.flags[MODULE_ID].dc, '99');
  await assert.rejects(savePoolField(pool, 'ability', 'missing'), /Choose a Power Ability/);
});

test('Power Level uses PF1 d20 checks with Hit Dice and the chosen ability modifier', async () => {
  const actor = makeActor();
  makePool(actor);
  pf1.config.abilities = { wis: 'Wisdom' };
  globalThis.ChatMessage = { implementation: { getSpeaker: ({ actor, token }) => ({ actor: actor.id, token }) } };
  const token = { id: 'token' };
  let options;
  pf1.dice.d20Roll = async value => { options = value; return 'native-result'; };
  assert.equal(await rollPowerLevel(actor, { token, skipDialog: true }), 'native-result');
  assert.deepEqual(options.parts, ['8[PF1.HitDice]', '4[Wisdom]']);
  assert.equal(options.flavor, 'Power Level Check');
  assert.equal(options.speaker.actor, actor.id);
  assert.equal(options.speaker.token, token);
  assert.equal(options.skipDialog, true);
});

test('formula evaluation parses once and rejects PF1 missing-reference warnings', () => {
  const Original = pf1.dice.RollPF;
  let parses = 0;
  pf1.dice.RollPF = class extends FormulaRoll {
    constructor(...args) { super(...args); parses++; }
    evaluateSync() { super.evaluateSync(); this.warning = this.formula === '99'; return this; }
  };
  try {
    assert.equal(evaluateFormula('2 + 3', {}), 5);
    assert.equal(parses, 1);
    assert.throws(() => evaluateFormula('99', {}), /Invalid formula/);
  } finally { pf1.dice.RollPF = Original; }
});

test('unchanged point adjustments skip a save, while event marker updates still persist', async () => {
  const pool = makePool(makeActor(), { value: 0 });
  let writes = 0;
  const update = pool.update.bind(pool);
  pool.update = data => { writes++; return update(data); };
  await adjustPool(pool, -1);
  await adjustPool(pool, 0, { set: true });
  assert.equal(writes, 0);
  await adjustPool(pool, 0, { update: { [`flags.${MODULE_ID}.marker`]: 1 } });
  assert.equal(writes, 1);
  await adjustPool(pool, 1);
  assert.equal(writes, 2);
});

test('pool adjustments reuse the maximum from current actor roll data and the default DC needs no formula roll', async () => {
  const actor = makeActor(), pool = makePool(actor, { value: 3 });
  const Original = pf1.dice.RollPF;
  let parses = 0;
  pf1.dice.RollPF = class extends FormulaRoll {
    constructor(...args) { super(...args); parses++; }
  };
  const getData = actor.getRollData.bind(actor);
  actor.getRollData = () => {
    const data = getData();
    data.powers = powerRollData(actor, data);
    return data;
  };
  try {
    await adjustPool(pool, -1, { spend: true });
    assert.equal(parses, 1);
    assert.equal(pool.system.uses.value, 2);
    assert.equal(actor.getRollData().powers.dc, 18);
  } finally { pf1.dice.RollPF = Original; }
});

test('manual schedules are ignored and new automatic schedules start on daily rest', async () => {
  const actor = makeActor();
  const pool = makePool(actor, { value: 2, flags: {
    generation: [{ id: 'manual', timing: 'manual', operation: 'add', formula: '9' }, { id: 'daily', timing: 'day', operation: 'add', formula: '1' }],
    reset: [{ id: 'manual-reset', timing: 'manual', operation: 'set', formula: '0' }],
  } });
  assert.deepEqual(poolSettings(pool).generation.map(rule => rule.id), ['daily']);
  assert.deepEqual(poolSettings(pool).reset, []);
  await generatePool(pool);
  assert.equal(poolValue(pool), 3);
  await editPoolRule(pool, 'reset', null, 'add');
  const reset = poolSettings(pool).reset[0];
  assert.equal(reset.timing, 'day');
  assert.equal(reset.operation, 'set');
  await assert.rejects(editPoolRule(pool, 'reset', reset.id, 'timing', 'manual'), /rule timing/);
  const fresh = makePool(makeActor());
  assert.deepEqual(poolSettings(fresh).generation, []);
});

test("resource writes clamp, reject insufficient costs, and serialize simultaneous spends", async () => {
  const pool = makePool(makeActor(), { value: 5 });
  const results = await Promise.allSettled([
    adjustPool(pool, -4, { spend: true }), adjustPool(pool, -4, { spend: true }),
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(poolValue(pool), 1);
  await adjustPool(pool, 30);
  assert.equal(poolValue(pool), 10);
  await adjustPool(pool, -40);
  assert.equal(poolValue(pool), 0);
  await assert.rejects(adjustPool(pool, 1.5), /whole/);
  pool.isOwner = false;
  await assert.rejects(adjustPool(pool, 1), /own/);
});

test("a points adjustment resolves the maximum once before its native Item update", async () => {
  const actor = makeActor();
  const pool = makePool(actor, { value: 5, max: '@attributes.hd.total' });
  const getRollData = actor.getRollData.bind(actor);
  let calculations = 0;
  actor.getRollData = () => { calculations++; return getRollData(); };
  await adjustPool(pool, 2);
  assert.equal(pool.system.uses.value, 7);
  assert.equal(calculations, 1);
});

test("maximum changes clamp the saved pool and resource changes copy the selected defaults", async () => {
  const pool = makePool(makeActor(), { value: 8 });
  await savePoolField(pool, "maximum", "3");
  assert.equal(poolValue(pool), 3);
  assert.equal(pool.system.uses.value, 3);
  await savePoolField(pool, "variant", "Blood");
  assert.equal(pool.name, "Blood (Natural Ki)");
  await savePoolField(pool, "resource", "mana");
  assert.equal(pool.name, "Blood (Mana)");
  assert.equal(poolMaximum(pool), 6);
});

test("invalid, missing-stat, and dice formulas are rejected", () => {
  assert.throws(() => evaluateFormula("@missing.total + 1", {}), /Invalid/);
  assert.throws(() => evaluateFormula("1d6", {}), /without dice/);
  assert.throws(() => evaluateFormula("1 / 0", {}), /Invalid/);
});

test("generation supports adding, setting, and spending without negative pools", async () => {
  const pool = makePool(makeActor(), { value: 2, flags: { generation: { timing: 'day', operation: 'add', formula: '1' } } });
  await editPoolRule(pool, "generation", "legacy", "formula", "4");
  await generatePool(pool);
  assert.equal(poolValue(pool), 6);
  await editPoolRule(pool, "generation", "legacy", "operation", "set");
  await generatePool(pool);
  assert.equal(poolValue(pool), 4);
  await editPoolRule(pool, "generation", "legacy", "operation", "spend");
  await generatePool(pool);
  assert.equal(poolValue(pool), 0);
  await generatePool(pool);
  assert.equal(poolValue(pool), 0);
});

test("daily schedules join PF1's rest transaction once, and changing timing excludes them", async () => {
  const pool = makePool(makeActor(), { value: 2, flags: { generation: { timing: 'day', operation: 'add', formula: '1' } } });
  await editPoolRule(pool, "generation", "legacy", "formula", "3");
  await editPoolRule(pool, "generation", "legacy", "timing", "day");
  const updates = [];
  prepareDailyRules(pool.actor, { restoreDailyUses: true }, {}, updates);
  assert.equal(updates[0].system.uses.value, 5);
  await editPoolRule(pool, "generation", "legacy", "operation", "spend");
  prepareDailyRules(pool.actor, { restoreDailyUses: true }, {}, updates);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].system.uses.value, 0);
  await editPoolRule(pool, "generation", "legacy", "timing", "turnStart");
  const skipped = [];
  prepareDailyRules(pool.actor, { restoreDailyUses: true }, {}, skipped);
  assert.deepEqual(skipped, []);
  assert.equal(pool.system.uses.per, "charges");
  assert.equal(pool.system.uses.rechargeFormula, "");
});

test("multiple resets and generation rules evaluate in order with separate daily and round schedules", async () => {
  const pool = makePool(makeActor(), { value: 7, flags: {
    reset: [{ id: 'reset', timing: 'day', operation: 'set', formula: '1' }],
    generation: [
      { id: 'daily', timing: 'day', operation: 'add', formula: '3' },
      { id: 'daily2', timing: 'day', operation: 'add', formula: '@powers.value' },
      { id: 'round', timing: 'round', operation: 'add', formula: '1' },
    ],
  } });
  const ignored = [];
  prepareDailyRules(pool.actor, { restoreDailyUses: false }, {}, ignored);
  assert.deepEqual(ignored, []);
  await applyPoolRules(pool, { timing: 'day' });
  assert.equal(poolValue(pool), 8);
  await applyPoolRules(pool, { timing: 'round' });
  assert.equal(poolValue(pool), 9);
  await applyPoolRules(pool, { kind: 'reset', ruleId: 'reset' });
  assert.equal(poolValue(pool), 1);
});

test('migrated generation formulas see the running balance across reset and generation rules', async () => {
  const pool = makePool(makeActor(), { value: 7, flags: {
    reset: [{ id: 'reset', timing: 'day', operation: 'set', formula: '1' }],
    generation: [
      { id: 'canonical', timing: 'day', operation: 'add', formula: '@powers.value' },
      { id: 'legacy', timing: 'day', operation: 'add', formula: '@powerSystem.value' },
    ],
  } });
  migratePowerReferences(pool.flags[MODULE_ID]);
  await applyPoolRules(pool, { timing: 'day' });
  assert.equal(poolValue(pool), 4);
});

test("invalid automatic rules save neither a partial adjustment nor an event marker", async () => {
  const pool = makePool(makeActor(), { value: 3, flags: { generation: [
    { id: 'valid', timing: 'round', operation: 'add', formula: '2' },
    { id: 'invalid', timing: 'round', operation: 'add', formula: '@missing.stat' },
  ] } });
  await assert.rejects(applyPoolRules(pool, { timing: 'round', update: { [`flags.${MODULE_ID}.testMarker`]: true } }));
  assert.equal(poolValue(pool), 3);
  assert.equal(pool.getFlag(MODULE_ID, 'testMarker'), undefined);
});

test("editing a legacy schedule preserves its notes in the description once", async () => {
  globalThis.Handlebars = { escapeExpression: value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') };
  const actor = makeActor();
  await actor.setFlag(MODULE_ID, 'description', '<p>Original description</p>');
  const pool = makePool(actor, { flags: { generation: { timing: 'day', operation: 'add', formula: '2', rules: 'Wear <bond>\nAt dawn' } } });
  const original = pool.flags[MODULE_ID].generation;
  await editPoolRule(pool, 'generation', 'legacy', 'formula', '3');
  assert.equal(original.formula, '2');
  assert.equal(poolSettings(pool).generation[0].formula, '3');
  assert.equal(actor.getFlag(MODULE_ID, 'description'), '<p>Original description</p><p>Wear &lt;bond&gt;<br>At dawn</p>');
  await editPoolRule(pool, 'generation', 'legacy', 'formula', '4');
  assert.equal((actor.getFlag(MODULE_ID, 'description').match(/At dawn/g) ?? []).length, 1);
});

test("simultaneous pool creation makes one independent native PF1 resource item", async () => {
  const actor = makeActor();
  let calls = 0;
  actor.createEmbeddedDocuments = async (type, [data]) => {
    calls++;
    assert.equal(type, "Item");
    assert.equal(data.type, "feat");
    await Promise.resolve();
    return [makePool(actor)];
  };
  const [first, second] = await Promise.all([createPool(actor), createPool(actor)]);
  assert.equal(first, second);
  assert.equal(calls, 1);
});

function combatFixture(timing = "turnStart") {
  const actor = makeActor();
  const pool = makePool(actor, { value: 0, flags: { generation: { timing, operation: "add", formula: "2" } } });
  const combatant = { actor };
  return { actor, pool, combat: { id: "battle", started: true, round: 1, turn: 0, turns: [combatant], combatant, combatants: [combatant, combatant] } };
}
const from = (round, turn) => ({ [MODULE_ID]: { from: { round, turn } } });

test("combat generation is idempotent for repeated updates, reloads, and rewinds", async () => {
  const { pool, combat } = combatFixture();
  await processCombatGeneration(combat, { round: 1, turn: 0 }, from(0, -1));
  assert.equal(poolValue(pool), 2);
  await processCombatGeneration(combat, { round: 1, turn: 0 }, from(0, -1));
  assert.equal(poolValue(pool), 2);
  combat.round = 2;
  await Promise.all([
    processCombatGeneration(combat, { round: 2 }, from(1, 0)),
    processCombatGeneration(combat, { round: 2 }, from(1, 0)),
  ]);
  assert.equal(poolValue(pool), 4);
  combat.round = 1;
  await processCombatGeneration(combat, { round: 1 }, from(2, 0));
  await processCombatGeneration(combat, { round: 1 }, from(0, -1));
  assert.equal(poolValue(pool), 4);
});

test("round rules deduplicate multiple combatants for the same actor", async () => {
  const { pool, combat } = combatFixture("round");
  await processCombatGeneration(combat, { round: 1, turn: 0 }, from(0, -1));
  assert.equal(poolValue(pool), 2);
});

test("turn-end rules use the actor whose turn ended and wait until combat has started", async () => {
  const { pool, combat } = combatFixture("turnEnd");
  await processCombatGeneration(combat, { round: 1 }, from(0, -1));
  assert.equal(poolValue(pool), 0);
  combat.round = 2;
  await processCombatGeneration(combat, { round: 2 }, from(1, 0));
  assert.equal(poolValue(pool), 2);
});

test("only the elected active owner processes generation", async () => {
  const { pool, combat } = combatFixture();
  game.users.activeGM.isSelf = false;
  await processCombatGeneration(combat, { round: 1 }, from(0, -1));
  assert.equal(poolValue(pool), 0);
  game.users.activeGM = null;
  await processCombatGeneration(combat, { round: 1 }, from(0, -1));
  assert.equal(poolValue(pool), 2);
  game.users.activeGM = { isSelf: true };
});

test("combat start and end apply to each actor once, including reset-to-zero and a restarted encounter", async () => {
  const { actor, pool, combat } = combatFixture();
  pool.flags[MODULE_ID].generation = [{ id: 'start', timing: 'combatStart', operation: 'add', formula: '3' }];
  pool.flags[MODULE_ID].reset = [{ id: 'end', timing: 'combatEnd', operation: 'set', formula: '1' }];
  const other = makeActor({ id: 'other' });
  const otherPool = makePool(other, { value: 8, flags: { generation: [], reset: [{ id: 'end', timing: 'combatEnd', operation: 'spend', formula: '2' }] } });
  combat.combatants.push({ actor: other });
  await processCombatGeneration(combat, { round: 1 }, from(0, -1));
  await processCombatGeneration(combat, { round: 1 }, from(0, -1));
  assert.equal(poolValue(pool), 3);
  await processCombatEnd(combat);
  await processCombatEnd(combat);
  assert.equal(poolValue(pool), 1);
  assert.equal(poolValue(otherPool), 6);
  combat.round = 0; combat.started = false;
  await processCombatGeneration(combat, { round: 0 }, from(1, 0));
  assert.equal(poolValue(otherPool), 6);
  registerCombatGeneration();
  const changed = { round: 1 }, options = {};
  Hooks.call('preUpdateCombat', combat, changed, options);
  assert.ok(changed[`flags.${MODULE_ID}.ruleEpoch`]);
  combat.getFlag = () => changed[`flags.${MODULE_ID}.ruleEpoch`];
  combat.round = 1; combat.started = true;
  await processCombatGeneration(combat, changed, options);
  assert.equal(poolValue(pool), 4);
  await processCombatEnd(combat);
  assert.equal(poolValue(otherPool), 4);
});
