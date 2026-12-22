import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { installGlobals, makeActor, makePool, Collection, FormulaRoll, nativeModule, clone, setProperty, MODULE_ID, projectRoot } from './helpers.mjs';
import { ABILITY_TYPE } from '../scripts/config.mjs';
import { manaMetamagicPool, manaMetamagicCost, prepareManaMetamagic, spendManaMetamagic, registerManaMetamagic, metamagicEligibilitySource, renderManaMetamagicTitle, previewManaMetamagicPricing } from '../scripts/mana-metamagic.mjs';
import { checkChargeSources, prepareChargeSources, spendPoolCharges } from '../scripts/charges.mjs';
import { IRIS_FIELD, irisEnabled, supportsAzraelsIris } from '../scripts/azraels-iris.mjs';
import { addIrisSlotModifier } from './fixtures/legacy-nas-iris.mjs';

let available = true;
try { await access(new URL('../.references/nas301/src/features/automation/metamagic/metamagic.js', import.meta.url)); }
catch { available = false; }
let loaded;
const additionsRoot = new URL('../pf1-nas-additions/', projectRoot);
let additionsAvailable = true;
try { await access(new URL('scripts/nas-metamagic-modifiers.js', additionsRoot)); }
catch { additionsAvailable = false; }
let additionsLoaded;
async function nasAdditions(api) {
  if (additionsLoaded) return additionsLoaded;
  const bridge = await import(new URL('scripts/nas-metamagic-modifiers.js', additionsRoot));
  const traits = await import(new URL('scripts/metamagic-traits.js', additionsRoot));
  bridge.connectPowersIris(irisEnabled);
  const dependencies = { ...api.pipelineDeps, irisSlotAdjustment: bridge.irisSlotAdjustment };
  globalThis.__ppsAdditionsDependencies = dependencies;
  const source = await readFile(new URL('scripts/vendor/nas-apply-metamagic.js', additionsRoot), 'utf8');
  const pipeline = await import(`data:text/javascript;base64,${Buffer.from(
    `const { ${Object.keys(dependencies).join(', ')} } = globalThis.__ppsAdditionsDependencies;\n`
    + source.replace(/^import [\s\S]*?;\r?$/gm, '') + '\n//# sourceURL=nas-additions-0.1.3-metamagic-test.js'
  ).toString('base64')}`);
  return additionsLoaded = { traits, pipeline };
}
async function nasApi() {
  if (loaded) return loaded;
  const load = (path, deps = {}) => nativeModule(`src/features/automation/${path}`, deps, 'nas301');
  const formula = await load('utils/formulaUtils.js');
  const modules = {};
  for (const key of ['dazingSpell', 'empowerSpell', 'enlargeSpell', 'extendSpell', 'heightenSpell', 'intensifiedSpell', 'maximizeSpell', 'persistentSpell', 'quickenSpell', 'reachSpell', 'selectiveSpell', 'stillSpell', 'silentSpell', 'widenSpell']) {
    modules[key] = await load(`metamagic/${key}.js`, { ...formula, MODULE: { ID: 'nevelas-automation-suite' },
      elementFromHtmlLike: html => html?.[0] ?? html, resolveEnglishName: async name => name });
  }
  const meta = await load('metamagic/metamagic.js', Object.fromEntries(Object.entries(modules).map(([key, module]) => [key[0].toUpperCase() + key.slice(1), module.METAMAGIC_DEFINITION])));
  const eligibility = await load('metamagic/metamagicEligibility.js', {
    resolveMetamagicNameFromDatabase: meta.resolveMetamagicNameFromDatabase,
    isDurationEligibleForExtendSpell: modules.extendSpell.isDurationEligibleForExtendSpell,
    canApplyEnlargeSpell: modules.enlargeSpell.canApplyEnlargeSpell,
    canApplyWidenSpell: modules.widenSpell.canApplyWidenSpell,
    canIntensifyAnyDamagePart: modules.intensifiedSpell.canIntensifyAnyDamagePart,
  });
  const save = await load('utils/saveDcUtils.js');
  const levels = await load('utils/spellLevels.js');
  const data = await load('utils/spellActionData.js', levels);
  const overrides = await load('utils/actionUseOverrides.js', { contextHasSavingThrow: save.contextHasSavingThrow });
  const modifierDeps = { ...await load('utils/itemDictionarySelection.js'), ...save,
    MODULE: { ID: 'nevelas-automation-suite' }, resolveEnglishName: async name => name,
    isDurationEligibleForExtendSpell: modules.extendSpell.isDurationEligibleForExtendSpell };
  const wayang = await load('metamagic/traits/wayangSpellhunter.js', modifierDeps);
  const traits = await load('metamagic/traits/standaloneTraits.js', { ...modifierDeps, getRacialSpellLikeTraitSources: async () => [] });
  const feats = await load('metamagic/feats/standaloneFeats.js', modifierDeps);
  const damnation = await load('metamagic/feats/damnationFeats.js', modifierDeps);
  const sorcerer = await load('metamagic/classes/sorcerer/sorcerer.js', modifierDeps);
  const pricing = { ...traits, ...feats, ...damnation, ...sorcerer, ...wayang };
  const metaDependencies = { ...formula, ...save, ...levels, ...data, ...Object.assign({}, ...Object.values(modules)),
    ...Object.fromEntries(Object.entries(modules).map(([key, module]) => [key[0].toUpperCase() + key.slice(1), module.METAMAGIC_DEFINITION])),
    MODULE: { ID: 'nevelas-automation-suite' }, resolveMetamagicNameFromDatabase: meta.resolveMetamagicNameFromDatabase,
    shouldDeferPreparedVariantHigherSlotConsumption: () => false,
    prepareExtendedScryingContext: async () => {},
  };
  // Unselected class features and traits are outside these ordinary feat/slot checks.
  for (const name of ['getRacialSpellLikeTraitSources', 'getHealersBlessingFeatureSources', 'getIntenseCelebrationFeatureSources',
    'getNaniteBloodlineArcanaFeatureSources', 'getOneBodyTwoMindsFeatureSources', 'getOracleSeekerFeatureSources',
    'getOracleSuccorFinalRevelationFeatureSources', 'getPeerlessSpeedFeatureSources', 'getTimelessSoulFeatureSources']) metaDependencies[name] = async () => [];
  for (const name of ['getTransmuterOfKoradaSource', 'getSorcererArcaneMetamagicState', 'getWizardMetamagicMasteryState',
    'getSpontaneousMetafocusStatus', 'getSpellPerfectionStatus']) metaDependencies[name] = () => ({});
  for (const name of ['MIMIC_METAMAGIC_FEATURE_ID', 'METAMAGIC_MASTERY_FEATURE_ID', 'METAMIXING_FEATURE_ID',
    'TRANSMUTER_OF_KORADA_ID', 'MASK_FOCUS_FEATURE_ID', 'MASK_FOCUS_ID']) metaDependencies[name] = name;
  const pipelineDeps = { ...metaDependencies, ...traits, ...feats, ...damnation, ...wayang,
    getTimelessSoulFeatureSources: sorcerer.getTimelessSoulFeatureSources,
    getSorcererArcaneMetamagicState: sorcerer.getSorcererArcaneMetamagicState };
  const pipeline = await load('metamagic/applyMetamagic.js', pipelineDeps);
  const extendedPipeline = await nativeModule('src/features/automation/metamagic/applyMetamagic.js', pipelineDeps, 'nas301', addIrisSlotModifier);
  const { ItemSpellPF } = await nativeModule('module/documents/item/item-spell.mjs', { ItemPF: class {}, RollPF: FormulaRoll });
  const { ActionUse } = await nativeModule('module/action-use/action-use.mjs', { ChatAttack: class {}, RollPF: FormulaRoll });
  let nasProcess;
  game.modules.set('lib-wrapper', { active: true });
  globalThis.libWrapper = { register(_id, target, callback) { if (target.endsWith('.process')) nasProcess = callback; } };
  const wrappers = await nativeModule('src/integration/actionUseWrappers.js', {
    MODULE: { ID: 'nevelas-automation-suite' }, METAMAGIC_DEFINITIONS: meta.METAMAGIC_DEFINITIONS,
    awaitActionTrackerUse: async () => {}, releaseSpringAttackUse: async () => {},
    ...save, attachPendingBuffAutomationToChatData: () => {},
  }, 'nas301');
  const previousDisplayHooks = Hooks.events.pf1PreDisplayActionUse?.length ?? 0;
  wrappers.registerActionUseWrapper();
  const nasDisplay = Hooks.events.pf1PreDisplayActionUse[previousDisplayHooks];
  loaded = { definitions: meta.METAMAGIC_DEFINITIONS, modules, wayang, pricing, eligible: eligibility.canApplyMetamagicToSpellContext,
    refreshSpellSaveDc: data.refreshSpellSaveDc, applyActionUseOverrides: overrides.applyActionUseOverrides,
    collect: data.collectSpellActionData, ItemSpellPF, ActionUse, nasProcess, nasDisplay, pipelineDeps, extendedPipeline, ...pipeline };
  return loaded;
}

async function fixture({ selected = [], known = [], value = 20, resource = 'mana', disabled = false, spontaneous = false, points = false } = {}) {
  installGlobals();
  globalThis.Roll = FormulaRoll;
  game.settings.get = (_id, key) => key === 'enableMetamagicAutomation' ? true : key === 'metamagicCastTimeRule' ? 'standard' : false;
  const api = await nasApi();
  const actor = makeActor();
  actor.system.attributes = { spells: { spellbooks: { primary: { spontaneous, abilityMod: 4, spells: { spell3: { value: 2 }, spell8: { value: 5 } }, spellPoints: { value: 30 } } } } };
  actor.update = async patch => { for (const [key, value] of Object.entries(patch)) setProperty(actor, key, value); };
  const pool = makePool(actor, { value, max: '30', flags: { resource, variant: 'Blood Mana' } });
  const grant = { type: ABILITY_TYPE, isActive: !disabled, system: { tag: 'metamagicMastery' }, getFlag() {} };
  actor.items.set('grant', grant);
  for (const key of known) actor.items.set(key, { type: 'feat', subType: 'feat', name: api.modules[key].METAMAGIC_DEFINITION.name, system: { tag: key }, getFlag() {} });
  const item = { type: 'spell', name: 'Test Spell', actor,
    system: { level: 3, spellbook: 'primary', preparation: { value: 2 },
      components: { verbal: true, somatic: true, thought: false, emotion: false, material: false, focus: false, divineFocus: 0, value: '' },
      alignments: { lawful: false, chaotic: false, good: false, evil: false }, learnedAt: { class: ['Wizard 3'] } },
    spellbook: actor.system.attributes.spells.spellbooks.primary,
    useSpellPoints: () => points, getSpellUses: () => actor.system.attributes.spells.spellbooks.primary.spellPoints.value,
    async update(patch) { for (const [key, value] of Object.entries(patch)) setProperty(this, key, value); },
  };
  const action = { item, activation: { type: 'standard', cost: 1 }, range: { units: 'close', value: '30', minValue: '0' },
    duration: { units: 'round', value: '2', dismiss: false, concentration: false }, save: { type: 'ref', dc: '', description: 'Reflex half' },
    damage: { parts: [['1d6', ['fire']]], critParts: [], nonCritParts: [] }, notes: { footer: ['Original note'] },
    area: '10-foot burst', measureTemplate: { type: 'circle', size: 10 }, uses: { perAttack: false },
    getDC: data => 10 + data.sl + 4,
  };
  const use = { actor, item, action, formData: { 'pps.manaMetamagic': JSON.stringify(selected) },
    shared: { rollData: { sl: 3, cl: 10, ablMod: 4, abilities: { cha: { mod: 4 } }, attributes: actor.system.attributes }, cost: null } };
  action.getRollData = item.getRollData = () => use.shared.rollData;
  use.shared.nasSpellContext = await api.collect(use);
  use.shared.nasSpellContext.metamagic = { applied: [], slotIncrease: 0 };
  use.shared.nasSpellContext.notes = { footer: ['Original note'] };
  return { api, actor, item, pool, action, use, grant };
}

test('mana metamagic prices apply the minimum and per-feat rounded ownership discount', () => {
  for (const [key, parameter, base, unknown, known] of [
    ['extendSpell', undefined, 3, 1, 1], ['empowerSpell', undefined, 3, 2, 1],
    ['maximizeSpell', undefined, 3, 3, 2], ['quickenSpell', undefined, 3, 4, 2],
    ['reachSpell', 3, 3, 3, 2], ['heightenSpell', 8, 3, 5, 3],
  ]) {
    assert.equal(manaMetamagicCost(key, parameter, base), unknown);
    assert.equal(manaMetamagicCost(key, parameter, base, true), known);
  }
  assert.throws(() => manaMetamagicCost('heightenSpell', 3, 3), /valid/);
  assert.throws(() => manaMetamagicCost('reachSpell', 0, 3), /valid/);
});

async function configureWayang(state, { enabled = true, spell = state.item.name, present = true } = {}) {
  const { actor, item, use, api } = state;
  item.id = 'chosenSpell'; item.uuid = 'Actor.caster.Item.chosenSpell';
  item.getFlag = () => undefined;
  actor.items.set(item.id, item);
  if (present) actor.items.set('wayang', { type: 'feat', subType: 'trait', name: 'Wayang Spellhunter (Minata)', getFlag() {},
    system: { flags: { dictionary: { WSSelectedSpellName: spell } } } });
  use.formData.traitOptions = JSON.stringify(enabled ? [api.wayang.WAYANG_SPELLHUNTER_ID] : []);
  use.shared.nasSpellContext = await api.collect(use);
  await api.wayang.prepareWayangSpellhunterContext(use, use.shared.nasSpellContext);
}

test('Wayang Spellhunter reduces each feat before ownership rounding and keeps the per-feat minimum', { skip: !available }, async () => {
  for (const [selected, known, expected] of [
    [[{ key: 'maximizeSpell' }, { key: 'dazingSpell' }], ['maximizeSpell', 'dazingSpell'], 2],
    [[{ key: 'quickenSpell' }], [], 3],
    [[{ key: 'extendSpell' }], [], 1],
    [[], [], 0],
  ]) {
    const state = await fixture({ selected, known, value: expected });
    await configureWayang(state);
    await state.api.applyMetamagicSelections(state.use, state.use.shared.nasSpellContext);
    await prepareManaMetamagic(state.use, state.api);
    assert.equal(state.use.shared.manaMetamagic?.error, undefined);
    assert.equal(state.use.shared.manaMetamagic?.cost ?? 0, expected);
    assert.equal(state.use.shared.nasSpellContext.metamagic.slotIncrease, 0, 'Mana feats add no slot cost');
    await spendManaMetamagic(state.use);
    await spendManaMetamagic(state.use);
    assert.equal(state.pool.system.uses.value, 0, 'Only the discounted total is paid, once');
    state.use.shared.nasRestoreOverrides?.();
  }
});

test('Wayang mana reduction requires the owned trait, its selected spell and its enabled NAS option', { skip: !available }, async () => {
  for (const options of [{ enabled: false }, { spell: 'Another Spell' }, { spell: '' }, { present: false }]) {
    const state = await fixture({ selected: [{ key: 'quickenSpell' }] });
    await configureWayang(state, options);
    await prepareManaMetamagic(state.use, state.api);
    assert.equal(state.use.shared.manaMetamagic.error, undefined);
    assert.equal(state.use.shared.manaMetamagic.cost, 4);
    state.use.shared.nasRestoreOverrides();
  }
});

test('Wayang reduces both the regular slot surcharge and mana total on the same mixed cast', { skip: !available }, async () => {
  const state = await fixture({ spontaneous: true, selected: [{ key: 'quickenSpell' }], known: ['quickenSpell'] });
  const book = state.actor.system.attributes.spells.spellbooks.primary;
  book.spells.spell4 = { value: 2 };
  state.use.formData.metamagicNames = JSON.stringify(['Empower Spell']);
  state.use.shared.manaMetamagicSource = metamagicEligibilitySource(state.use);
  await configureWayang(state);
  const context = state.use.shared.nasSpellContext;
  await state.api.applyMetamagicSelections(state.use, context);
  state.use.shared.nasRestoreOverrides = state.api.applyActionUseOverrides(state.use, context);
  await prepareManaMetamagic(state.use, state.api);
  assert.equal(state.use.shared.manaMetamagic.error, undefined);
  assert.equal(context.metamagic.slotIncrease, 2, 'The nominal Empower surcharge is preserved');
  assert.equal(context.metamagic.consumedSlotIncrease, 1, 'NAS retains its normal Wayang slot reduction');
  assert.equal(state.use.shared.manaMetamagic.cost, 2, 'Quicken is reduced to +3, then halved and rounded up');
  assert.match(context.notes.footer.at(-1), /2 mana/);
  await spendPoolCharges.call(state.use, () => state.api.consumePendingHigherSpellSlot(state.use), 'use');
  assert.equal(book.spells.spell4.value, 1);
  assert.equal(book.spells.spell3.value, 2);
  assert.equal(state.pool.system.uses.value, 18);
  state.use.shared.nasRestoreOverrides();
});

function addPricingFeature(state, name, subType = 'feat', source) {
  state.actor.items.set(name, { type: 'feat', name, subType, system: {}, getFlag() {},
    _stats: source ? { compendiumSource: source } : {} });
}

async function prepareNativePricing(state) {
  const context = state.use.shared.nasSpellContext = await state.api.collect(state.use);
  for (const fn of ['prepareMaleficiumContext', 'prepareEldritchResearcherContext',
    'prepareSpellPerfectionContext', 'prepareMagicalLineageContext', 'prepareWayangSpellhunterContext']) {
    await state.api.pricing[fn](state.use, context);
  }
  const before = { ...state.use.shared.rollData };
  const preview = await previewManaMetamagicPricing(state.use, state.api, state.use.formData);
  assert.deepEqual(preview.featEffects, context.featEffects, 'The preview matches native spell and feat eligibility');
  assert.deepEqual(state.use.shared.rollData, before, 'Native CL adjustments stay inside the isolated preview context');
  await prepareManaMetamagic(state.use, state.api);
  return context;
}

test('Magical Lineage and completed Eldritch Researcher adjust each mana feat with native matching and enablement', { skip: !available }, async () => {
  for (const [id, name, subType] of [['magicalLineage', 'Magical Lineage', 'trait'], ['eldritchResearcher', 'Eldritch Researcher', 'feat']]) {
    for (const [mode, enabled, matches, owned, expected] of [
      ['complete', true, true, false, 2], ['complete', true, true, true, 1],
      ['complete', false, true, false, 3], ['complete', true, false, false, 3],
      ...(id === 'eldritchResearcher' ? [['incomplete', true, true, false, 3]] : []),
    ]) {
      const state = await fixture({ selected: [{ key: 'maximizeSpell' }], known: owned ? ['maximizeSpell'] : [] });
      await configureWayang(state, { present: false });
      addPricingFeature(state, name, subType);
      state.use.formData.featOptions = JSON.stringify({ [id]: { enabled, mode, selectedSpellUuid: matches ? state.item.uuid : 'Item.other' } });
      await prepareNativePricing(state);
      assert.equal(state.use.shared.manaMetamagic.error, undefined);
      assert.equal(state.use.shared.manaMetamagic.cost, expected, `${name}: ${mode}, enabled ${enabled}, matches ${matches}, owned ${owned}`);
      state.use.shared.nasRestoreOverrides();
    }
  }
});

test('Maleficium uses NAS evil-spell and Damnation-count rules, with a per-feat minimum', { skip: !available }, async () => {
  for (const [evil, count, enabled, expected, actionEvil] of [[true, 2, true, 2], [true, 1, true, 3], [false, 2, true, 3], [true, 2, false, 3], [false, 2, true, 2, true]]) {
    const state = await fixture({ selected: [{ key: 'maximizeSpell' }] });
    state.item.system.alignments.evil = evil;
    state.action.alignments = { evil: actionEvil };
    addPricingFeature(state, 'Maleficium', 'feat', 'Compendium.pf-content.pf-feats.Item.3eriqSRryCPoqrgI');
    if (count === 2) addPricingFeature(state, 'Fiendskin', 'feat', 'Compendium.pf-content.pf-feats.Item.6IKWLLSOXeNyJHjq');
    state.use.formData.featOptions = JSON.stringify({ maleficium: { enabled } });
    await prepareNativePricing(state);
    assert.equal(state.use.shared.manaMetamagic.error, undefined);
    assert.equal(state.use.shared.manaMetamagic.cost, expected);
    state.use.shared.nasRestoreOverrides();
  }
});

test('stacked spell reducers clamp every feat separately and leave Heighten at its selected level', { skip: !available }, async () => {
  const state = await fixture({ selected: [{ key: 'maximizeSpell' }, { key: 'empowerSpell' }, { key: 'heightenSpell', parameter: 8 }] });
  await configureWayang(state);
  addPricingFeature(state, 'Magical Lineage', 'trait');
  addPricingFeature(state, 'Eldritch Researcher');
  state.use.formData.featOptions = JSON.stringify({
    magicalLineage: { enabled: true, selectedSpellUuid: state.item.uuid },
    eldritchResearcher: { enabled: true, mode: 'complete', selectedSpellUuid: state.item.uuid },
  });
  await prepareNativePricing(state);
  assert.equal(state.use.shared.manaMetamagic.error, undefined);
  assert.equal(state.use.shared.manaMetamagic.cost, 7, 'Maximize and Empower each cost 1; Heighten +5 remains 5');
  state.use.shared.nasRestoreOverrides();
});

function addSorcererPricing(state, level = 20) {
  state.actor.classes = { sorcerer: { level } };
  state.item.spellbook.class = 'sorcerer';
  for (const name of ['Martyred Bloodline', 'Retribution', 'Astral Bloodline', 'Timeless Soul']) addPricingFeature(state, name, 'classFeat');
}

test('Retribution and Timeless Soul use NAS class eligibility and preserve Quicken stacking restrictions', { skip: !available }, async () => {
  for (const [level, retribution, timelessSoul, expected] of [[20, true, false, 5], [20, true, true, 5], [20, false, true, 6], [1, true, true, 5], [0, true, true, 7]]) {
    const state = await fixture({ selected: [{ key: 'quickenSpell' }, { key: 'maximizeSpell' }] });
    addSorcererPricing(state, level);
    state.use.formData.metamagicOptions = JSON.stringify({ classFeatures: { retribution, timelessSoul } });
    await prepareNativePricing(state);
    assert.equal(state.use.shared.manaMetamagic.error, undefined);
    assert.equal(state.use.shared.manaMetamagic.cost, expected, `Sorcerer ${level}, Retribution ${retribution}, Timeless ${timelessSoul}`);
    state.use.shared.nasRestoreOverrides();
  }
});

test('NAS Timeless Soul reduces the actual Quicken slot payment with and without Mana feats', { skip: !available }, async () => {
  for (const enabled of [false, true]) for (const mana of [false, true]) {
    const state = await fixture({ spontaneous: true, selected: mana ? [{ key: 'maximizeSpell' }] : [] });
    addSorcererPricing(state);
    const book = state.item.spellbook;
    book.spells.spell6 = { value: 2 }; book.spells.spell7 = { value: 2 };
    state.use.formData.metamagicNames = JSON.stringify(['Quicken Spell']);
    state.use.formData.metamagicOptions = JSON.stringify({ classFeatures: { timelessSoul: enabled } });
    const context = state.use.shared.nasSpellContext = await state.api.collect(state.use);
    await state.api.applyMetamagicSelections(state.use, context);
    assert.equal(state.use.shared.reject, undefined);
    assert.equal(context.metamagic.timelessSoulActive, enabled);
    assert.equal(context.metamagic.consumedSlotIncrease, enabled ? 3 : 4);
    state.use.shared.nasRestoreOverrides = state.api.applyActionUseOverrides(state.use, context);
    await prepareManaMetamagic(state.use, state.api);
    await spendPoolCharges.call(state.use, () => state.api.consumePendingHigherSpellSlot(state.use), 'use');
    assert.equal(book.spells.spell6.value, enabled ? 1 : 2);
    assert.equal(book.spells.spell7.value, enabled ? 2 : 1);
    assert.equal(state.pool.system.uses.value, mana ? 17 : 20);
    state.use.shared.nasRestoreOverrides();
  }
});

test('Timeless Soul lowers unowned Mana Quicken to 3; owned Quicken rounds both 4 and 3 to 2', { skip: !available }, async () => {
  for (const known of [false, true]) for (const enabled of [false, true]) {
    const state = await fixture({ selected: [{ key: 'quickenSpell' }], known: known ? ['quickenSpell'] : [] });
    addSorcererPricing(state);
    state.use.formData.metamagicOptions = JSON.stringify({ classFeatures: { timelessSoul: enabled } });
    state.use.shared.nasSpellContext = await state.api.collect(state.use);
    await state.api.applyMetamagicSelections(state.use, state.use.shared.nasSpellContext);
    await prepareManaMetamagic(state.use, state.api);
    assert.equal(state.use.shared.manaMetamagic.error, undefined);
    assert.equal(state.use.shared.manaMetamagic.cost, known ? 2 : enabled ? 3 : 4);
    state.use.shared.nasRestoreOverrides();
  }
});

test('NAS general slot reductions remain intact when combined with a Mana-paid feat', { skip: !available }, async () => {
  for (const id of ['magicalLineage', 'eldritchResearcher', 'maleficium', 'retribution', 'spellPerfection']) {
    const state = await fixture({ spontaneous: true, selected: [{ key: 'maximizeSpell' }] });
    await configureWayang(state, { present: false });
    state.item.spellbook.spells.spell6 = { value: 2 };
    state.use.formData.metamagicNames = JSON.stringify(['Quicken Spell']);
    const options = { [id]: { enabled: true, mode: 'complete', selectedSpellUuid: state.item.uuid } };
    if (id === 'magicalLineage') addPricingFeature(state, 'Magical Lineage', 'trait');
    if (id === 'eldritchResearcher') addPricingFeature(state, 'Eldritch Researcher');
    if (id === 'maleficium') {
      state.item.system.alignments.evil = true;
      addPricingFeature(state, 'Maleficium', 'feat', 'Compendium.pf-content.pf-feats.Item.3eriqSRryCPoqrgI');
      addPricingFeature(state, 'Fiendskin', 'feat', 'Compendium.pf-content.pf-feats.Item.6IKWLLSOXeNyJHjq');
    }
    if (id === 'retribution') {
      addSorcererPricing(state);
      state.use.formData.metamagicOptions = JSON.stringify({ classFeatures: { retribution: true } });
    }
    if (id === 'spellPerfection') {
      addPricingFeature(state, 'Spell Perfection');
      for (let i = 0; i < 3; i++) {
        addPricingFeature(state, `Metamagic ${i}`);
        state.actor.items.get(`Metamagic ${i}`).system.tags = ['metamagic'];
      }
    }
    state.use.formData.featOptions = JSON.stringify(options);
    const context = state.use.shared.nasSpellContext = await state.api.collect(state.use);
    for (const fn of ['prepareMaleficiumContext', 'prepareEldritchResearcherContext', 'prepareSpellPerfectionContext', 'prepareMagicalLineageContext']) {
      await state.api.pricing[fn](state.use, context);
    }
    await state.api.applyMetamagicSelections(state.use, context);
    assert.equal(state.use.shared.reject, undefined, id);
    assert.equal(context.metamagic.consumedSlotIncrease, id === 'spellPerfection' ? 0 : 3, id);
    state.use.shared.nasRestoreOverrides = state.api.applyActionUseOverrides(state.use, context);
    await prepareManaMetamagic(state.use, state.api);
    assert.equal(state.use.shared.manaMetamagic.error, undefined, id);
    assert.equal(context.metamagic.consumedSlotIncrease, id === 'spellPerfection' ? 0 : 3, `${id} after Mana effects`);
    await spendPoolCharges.call(state.use, () => state.api.consumePendingHigherSpellSlot(state.use), 'use');
    assert.equal(state.item.spellbook.spells.spell6.value, id === 'spellPerfection' ? 2 : 1, id);
    assert.equal(state.pool.system.uses.value, id === 'spellPerfection' ? 17 : 18, id);
    state.use.shared.nasRestoreOverrides();
  }
});

test('Mana-only class controls validate their source and preserve native slot options', { skip: !available }, async () => {
  for (const eligible of [true, false]) {
    const state = await fixture({ selected: [{ key: 'quickenSpell' }, { key: 'maximizeSpell' }] });
    if (eligible) addSorcererPricing(state);
    state.use.formData['pps.manaMetamagicFeatures'] = JSON.stringify({ retribution: true, timelessSoul: true, spellPerfection: true });
    await prepareNativePricing(state);
    assert.equal(state.use.shared.manaMetamagic.error, undefined);
    assert.equal(state.use.shared.manaMetamagic.cost, eligible ? 5 : 7);
    assert.deepEqual(state.use.shared.nasSpellContext.metamagicOptions, {}, 'Mana fallback choices do not rewrite NAS slot options');
    state.use.shared.nasRestoreOverrides();
  }
});

test('Spell Perfection waives one mana feat, with the minimum, selected-spell check and Timeless exclusion', { skip: !available }, async () => {
  for (const [enabled, matches, timelessSoul, expected] of [[true, true, false, 3], [false, true, false, 6], [true, false, false, 6], [true, true, true, 4]]) {
    const state = await fixture({ selected: [{ key: 'quickenSpell' }, { key: 'empowerSpell' }] });
    await configureWayang(state, { present: false });
    addPricingFeature(state, 'Spell Perfection');
    for (const name of ['Metamagic A', 'Metamagic B', 'Metamagic C']) {
      addPricingFeature(state, name);
      state.actor.items.get(name).system.tags = ['metamagic'];
    }
    addSorcererPricing(state);
    state.use.formData.featOptions = JSON.stringify({ spellPerfection: { enabled, selectedSpellUuid: matches ? state.item.uuid : 'Item.other' } });
    state.use.formData.metamagicOptions = JSON.stringify({ classFeatures: { timelessSoul } });
    await prepareNativePricing(state);
    assert.equal(state.use.shared.manaMetamagic.error, undefined);
    assert.equal(state.use.shared.manaMetamagic.cost, expected);
    state.use.shared.nasRestoreOverrides();
  }
});

test('Spell Perfection enforces NAS prerequisites and the ninth-level cap before its waiver', { skip: !available }, async () => {
  for (const count of [2, 3]) {
    const state = await fixture({ selected: [{ key: 'quickenSpell' }, { key: 'widenSpell' }] });
    await configureWayang(state, { present: false });
    addPricingFeature(state, 'Spell Perfection');
    for (let i = 0; i < count; i++) {
      addPricingFeature(state, `Metamagic ${i}`);
      state.actor.items.get(`Metamagic ${i}`).system.tags = ['metamagic'];
    }
    state.use.formData.featOptions = JSON.stringify({ spellPerfection: { enabled: true, selectedSpellUuid: state.item.uuid } });
    await prepareNativePricing(state);
    if (count === 3) {
      assert.match(state.use.shared.manaMetamagic.error, /9th level/);
      await spendManaMetamagic(state.use);
      assert.equal(state.pool.system.uses.value, 20);
    } else {
      assert.equal(state.use.shared.manaMetamagic.error, undefined);
      assert.equal(state.use.shared.manaMetamagic.cost, 7, 'Without NAS prerequisites there is no waiver');
      state.use.shared.nasRestoreOverrides();
    }
  }
});

test('Spell Perfection does not waive a Mana feat after NAS already used its waiver on a Slot feat', { skip: !available }, async () => {
  const state = await fixture({ spontaneous: true, selected: [{ key: 'empowerSpell' }] });
  await configureWayang(state, { present: false });
  addPricingFeature(state, 'Spell Perfection');
  for (let i = 0; i < 3; i++) {
    addPricingFeature(state, `Metamagic ${i}`);
    state.actor.items.get(`Metamagic ${i}`).system.tags = ['metamagic'];
  }
  state.use.formData.featOptions = JSON.stringify({ spellPerfection: { enabled: true, selectedSpellUuid: state.item.uuid } });
  state.use.formData.metamagicNames = JSON.stringify(['Quicken Spell']);
  const context = state.use.shared.nasSpellContext = await state.api.collect(state.use);
  await state.api.pricing.prepareSpellPerfectionContext(state.use, context);
  await state.api.applyMetamagicSelections(state.use, context);
  assert.equal(context.metamagic.consumedSlotIncrease, 0);
  await prepareManaMetamagic(state.use, state.api);
  assert.equal(state.use.shared.manaMetamagic.error, undefined);
  assert.equal(state.use.shared.manaMetamagic.cost, 2, 'The single waiver was already used on Slot Quicken');
  state.use.shared.nasRestoreOverrides();
});

test('Spell Perfection on a Slot feat does not impose its ninth-level cap on full-price Mana feats', { skip: !available }, async () => {
  const state = await fixture({ spontaneous: true, selected: [{ key: 'quickenSpell' }] });
  await configureWayang(state, { present: false });
  addPricingFeature(state, 'Spell Perfection');
  for (let i = 0; i < 3; i++) {
    addPricingFeature(state, `Metamagic ${i}`);
    state.actor.items.get(`Metamagic ${i}`).system.tags = ['metamagic'];
  }
  state.item.system.level = state.use.shared.rollData.sl = 7;
  state.use.formData.featOptions = JSON.stringify({ spellPerfection: { enabled: true, selectedSpellUuid: state.item.uuid } });
  state.use.formData.metamagicNames = JSON.stringify(['Extend Spell']);
  const context = state.use.shared.nasSpellContext = await state.api.collect(state.use);
  await state.api.pricing.prepareSpellPerfectionContext(state.use, context);
  await state.api.applyMetamagicSelections(state.use, context);
  assert.equal(state.use.shared.reject, undefined);
  assert.equal(context.metamagic.consumedSlotIncrease, 0);
  await prepareManaMetamagic(state.use, state.api);
  assert.equal(state.use.shared.manaMetamagic.error, undefined);
  assert.equal(state.use.shared.manaMetamagic.cost, 4);
  state.use.shared.nasRestoreOverrides();
});

test('Azraels Iris requires its tagged feat, manual confirmation and the NAS slot extension', { skip: !available }, async () => {
  for (const [owned, enabled, supported, expected] of [[true, true, true, 2], [false, true, true, 3], [true, false, true, 3], [true, true, false, 3]]) {
    const state = await fixture({ selected: [{ key: 'maximizeSpell' }] });
    state.api = { ...state.api, supportsAzraelsIris: supported };
    if (owned) {
      addPricingFeature(state, 'Azraels Iris');
      state.actor.items.get('Azraels Iris').system.tag = 'azraelsIris';
    }
    state.use.formData[IRIS_FIELD] = enabled;
    await prepareNativePricing(state);
    assert.equal(state.use.shared.manaMetamagic.error, undefined);
    assert.equal(state.use.shared.manaMetamagic.cost, expected);
    state.use.shared.nasRestoreOverrides();
  }
});

test('Azraels Iris adjusts native slot payment before affordability checks and applies the Mana ownership discount last', { skip: !available }, async () => {
  for (const [regular, mana, known, expectedSlot, expectedMana] of [
    ['Quicken Spell', 'maximizeSpell', false, 6, 2],
    ['Extend Spell', 'extendSpell', false, 3, 1],
    ['Quicken Spell', 'maximizeSpell', true, 6, 1],
  ]) {
    const state = await fixture({ spontaneous: true, selected: [{ key: mana }], known: known ? [mana] : [] });
    // The second case tests the native slot floor; use a different Mana feat to avoid duplicate effects.
    if (regular === 'Extend Spell') state.use.formData['pps.manaMetamagic'] = JSON.stringify([{ key: 'enlargeSpell' }]);
    state.api = { ...state.api, ...state.api.extendedPipeline, supportsAzraelsIris: true };

    addPricingFeature(state, 'Azraels Iris');
    state.actor.items.get('Azraels Iris').system.tag = 'azraelsIris';
    state.use.formData[IRIS_FIELD] = true;
    state.use.formData.metamagicNames = JSON.stringify([regular]);
    state.item.spellbook.spells[expectedSlot === 3 ? 'spell4' : 'spell7'] = { value: 0 };
    state.item.spellbook.spells[`spell${expectedSlot}`] = { value: 2 };
    const context = state.use.shared.nasSpellContext = await state.api.collect(state.use);
    await state.api.applyMetamagicSelections(state.use, context);
    assert.equal(state.use.shared.reject, undefined, 'Only the discounted slot needs to be available');
    assert.equal(context.metamagic.consumedSlotIncrease, expectedSlot - 3);
    await prepareManaMetamagic(state.use, state.api);
    assert.equal(state.use.shared.manaMetamagic.error, undefined);
    assert.equal(state.use.shared.manaMetamagic.cost, expectedMana);
    await spendPoolCharges.call(state.use, () => state.api.consumePendingHigherSpellSlot(state.use), 'use');
    if (expectedSlot !== 3) assert.equal(state.item.spellbook.spells[`spell${expectedSlot}`].value, 1);
    assert.equal(state.pool.system.uses.value, 20 - expectedMana);
    state.use.shared.nasRestoreOverrides();
  }
});

test('Azraels Iris follows Magical Lineage for Heighten, stacked reductions and slot minimums', { skip: !available }, async () => {
  for (const [regular, selected, stack] of [
    [['Extend Spell'], [{ key: 'enlargeSpell' }], false],
    [['Quicken Spell'], [{ key: 'maximizeSpell' }], true],
    [['Extend Spell'], [{ key: 'heightenSpell', parameter: 8 }], false],
  ]) {
    const results = [];
    for (const iris of [false, true]) {
      const state = await fixture({ spontaneous: true, selected });
      state.api = { ...state.api, ...state.api.extendedPipeline, supportsAzraelsIris: true };
      await configureWayang(state, { present: false });
      state.use.formData.metamagicNames = JSON.stringify(regular);
      state.use.formData.metamagicOptions = JSON.stringify({ heightenSpellLevel: 8 });
      if (stack) {
        addPricingFeature(state, 'Eldritch Researcher');
        state.use.formData.featOptions = JSON.stringify({ eldritchResearcher: { enabled: true, mode: 'complete', selectedSpellUuid: state.item.uuid } });
      }
      if (iris) {
        addPricingFeature(state, 'Azraels Iris');
        state.actor.items.get('Azraels Iris').system.tag = 'azraelsIris';
        state.use.formData[IRIS_FIELD] = true;
      } else {
        addPricingFeature(state, 'Magical Lineage', 'trait');
        state.use.formData.featOptions = JSON.stringify({ ...JSON.parse(state.use.formData.featOptions || '{}'), magicalLineage: { enabled: true, selectedSpellUuid: state.item.uuid } });
      }
      for (let level = 0; level <= 9; level++) state.item.spellbook.spells[`spell${level}`] = { value: 2 };
      const context = state.use.shared.nasSpellContext = await state.api.collect(state.use);
      await state.api.pricing.prepareMagicalLineageContext(state.use, context);
      await state.api.pricing.prepareEldritchResearcherContext(state.use, context);
      await state.api.applyMetamagicSelections(state.use, context);
      assert.equal(state.use.shared.reject, undefined, `Native comparison ${regular}, Iris ${iris}: ${JSON.stringify(context.metamagic)}`);
      await prepareManaMetamagic(state.use, state.api);
      assert.equal(state.use.shared.manaMetamagic.error, undefined);
      results.push([context.metamagic.consumedSlotIncrease, state.use.shared.manaMetamagic.cost]);
      state.use.shared.nasRestoreOverrides();
    }
    assert.deepEqual(results[1], results[0], `${regular} has the same slot and Mana reduction`);
  }
});

test('stock NAS Heighten can reject a valid higher slot before Powers processes the cast', { skip: !available }, async () => {
  const state = await fixture({ spontaneous: true });
  state.use.formData.metamagicNames = '["Heighten Spell"]';
  state.use.formData.metamagicOptions = '{"heightenSpellLevel":8}';
  const context = state.use.shared.nasSpellContext = await state.api.collect(state.use);
  await state.api.applyMetamagicSelections(state.use, context);
  assert.equal(context.metamagic.consumedSlotIncrease, 5);
  assert.equal(state.item.spellbook.spells.spell8.value, 5, 'The valid eighth-level slot is present');
  assert.equal(state.use.shared.rollData.sl, 8, 'Native Heighten already raised the runtime spell level');
  assert.equal(state.use.shared.reject, true, 'NAS then adds the five-level surcharge to the raised runtime level');
  assert.equal(state.use.shared.manaMetamagic, undefined, 'Powers preparation and spending have not run');
});

test('Iris discovers NAS Additions capabilities after asynchronous initialization', () => {
  installGlobals();
  const native = { supportsAzraelsIris: false };
  assert.equal(supportsAzraelsIris(native), false);
  const addon = { active: true, api: {} };
  game.modules.set('pf1-nas-additions', addon);
  assert.equal(supportsAzraelsIris(native), false);
  addon.api = { supportsAzraelsIris: true };
  assert.equal(supportsAzraelsIris(native), true);
  addon.active = false;
  assert.equal(supportsAzraelsIris(native), false);
  assert.equal(supportsAzraelsIris({ supportsAzraelsIris: true }), true, 'Retain existing legacy integration');
});

test('unselected Iris checks skip actor feat scans while selected checks follow current ownership', () => {
  installGlobals();
  const actor = makeActor();
  const feat = { type: 'feat', system: { tag: 'azraelsIris' } };
  actor.items.set('iris', feat);
  const find = actor.items.find.bind(actor.items);
  let scans = 0;
  actor.items.find = predicate => { scans++; return find(predicate); };
  for (let i = 0; i < 250; i++) {
    for (const value of [undefined, false, 'false', 0]) {
      assert.equal(irisEnabled({ actor, formData: { [IRIS_FIELD]: value } }), false);
    }
  }
  assert.equal(scans, 0, '1,000 ordinary or unselected checks do not enumerate feats');
  assert.equal(irisEnabled({ actor, formData: { [IRIS_FIELD]: true } }), true);
  assert.equal(scans, 1);
  feat.system.disabled = true;
  assert.equal(irisEnabled({ actor, formData: { [IRIS_FIELD]: true } }), false, 'Selected casts still recheck current feat state');
  assert.equal(scans, 2);
});

test('NAS Additions and Powers share the manual Iris reduction for mixed slot and Mana payment', { skip: !available || !additionsAvailable }, async () => {
  for (const [enabled, owned, known, expectedSlot, expectedMana] of [
    [true, true, false, 4, 2], [true, true, true, 4, 1], [false, true, false, 5, 3], [true, false, false, 5, 3],
  ]) {
    const state = await fixture({ spontaneous: true, selected: [{ key: 'maximizeSpell' }], known: known ? ['maximizeSpell'] : [] });
    const additions = await nasAdditions(state.api);
    game.modules.set('pf1-nas-additions', { active: true, api: { supportsAzraelsIris: true, metamagicTraits: additions.traits } });
    if (owned) {
      addPricingFeature(state, 'Azraels Iris');
      state.actor.items.get('Azraels Iris').system.tag = 'azraelsIris';
    }
    state.use.formData[IRIS_FIELD] = enabled;
    state.use.formData.metamagicNames = '["Empower Spell"]';
    state.item.spellbook.spells.spell4 = { value: 2 };
    state.item.spellbook.spells.spell5 = { value: expectedSlot === 4 ? 0 : 2 };
    const context = state.use.shared.nasSpellContext = await state.api.collect(state.use);
    await additions.pipeline.applyMetamagicSelections(state.use, context);
    assert.equal(state.use.shared.reject, undefined, 'The discounted slot is checked before the unavailable original slot');
    assert.equal(context.metamagic.consumedSlotIncrease, expectedSlot - 3);
    await prepareManaMetamagic(state.use, state.api);
    assert.equal(state.use.shared.manaMetamagic.error, undefined);
    assert.equal(state.use.shared.manaMetamagic.cost, expectedMana);
    for (let i = 0; i < 2; i++) await spendPoolCharges.call(state.use, () => additions.pipeline.consumePendingHigherSpellSlot(state.use), 'use');
    assert.equal(state.item.spellbook.spells[`spell${expectedSlot}`].value, 1, 'One native slot is spent');
    assert.equal(state.pool.system.uses.value, 20 - expectedMana, 'One Mana payment is spent');
    state.use.shared.nasRestoreOverrides();
  }
});

test('Mana previews use NAS Additions selected-spell trait helpers without changing submitted data', { skip: !available || !additionsAvailable }, async () => {
  const state = await fixture({ selected: [{ key: 'maximizeSpell' }] });
  const additions = await nasAdditions(state.api);
  game.modules.set('pf1-nas-additions', { active: true, api: { supportsAzraelsIris: true, metamagicTraits: additions.traits } });
  state.item.id = 'chosen'; state.item.uuid = `${state.actor.uuid}.Item.chosen`;
  state.actor.items.set(state.item.id, state.item);
  for (const definition of additions.traits.TRAITS) {
    state.actor.items.set(definition.id, { type: 'feat', actor: state.actor, name: definition.name, system: {},
      flags: { 'pf1-nas-additions': { selectedSpellUuid: state.item.uuid } } });
  }
  const form = { featOptions: '{}', traitOptions: '["wayangSpellhunterMinata"]' };
  const before = clone(form);
  let context = await previewManaMetamagicPricing(state.use, state.api, form);
  assert.equal(context.featEffects.magicalLineage.metamagicSlotAdjustment, -1);
  assert.equal(context.featEffects.wayangSpellhunterMinata.metamagicSlotAdjustment, -1);
  assert.deepEqual(form, before);
  context = await previewManaMetamagicPricing(state.use, state.api, { featOptions: '{"magicalLineage":{"enabled":false}}', traitOptions: '[]' });
  assert.equal(context.featEffects.magicalLineage, undefined, 'Manual deselection is preserved');
  assert.equal(context.featEffects.wayangSpellhunterMinata, undefined);
  const originalUuid = state.item.uuid;
  state.item.uuid = `${state.actor.uuid}.Item.other`;
  context = await previewManaMetamagicPricing(state.use, state.api, form);
  assert.equal(context.featEffects.magicalLineage, undefined, 'Another spell does not inherit the selection');
  assert.equal(context.featEffects.wayangSpellhunterMinata, undefined);
  state.item.uuid = originalUuid;
});

test('pricing preview avoids live legacy getters and repeated actor roll-data preparation', { skip: !available }, async () => {
  const state = await fixture({ selected: [{ key: 'maximizeSpell' }] });
  addPricingFeature(state, 'Maleficium', 'feat', 'Compendium.pf-content.pf-feats.Item.3eriqSRryCPoqrgI');
  addPricingFeature(state, 'Fiendskin', 'feat', 'Compendium.pf-content.pf-feats.Item.6IKWLLSOXeNyJHjq');
  state.item.system.descriptors = { base: ['evil'], total: new Set(['evil']), names: ['Evil'],
    get value() { throw new Error('Deprecated descriptor getter'); } };
  state.actor.getRollData = () => { throw new Error('Actor roll data rebuilt during preview'); };
  Object.defineProperty(state.use.shared.rollData, 'unrelated', { enumerable: true,
    get() { throw new Error('Unrelated lazy roll-data field evaluated'); } });
  const context = await previewManaMetamagicPricing(state.use, state.api, { featOptions: JSON.stringify({ maleficium: { enabled: true } }) });
  assert.equal(context.featEffects.maleficium.metamagicSlotAdjustment, -1);
});

test('NAS remains optional and does not install wrappers when absent', async () => {
  installGlobals();
  let wrappers = 0;
  globalThis.libWrapper = { register() { wrappers++; } };
  await registerManaMetamagic();
  assert.equal(wrappers, 0);
});

test('the metamagicMastery Power tag grants access without the former checkbox', { skip: !available }, async () => {
  const { actor, pool, grant } = await fixture();
  assert.equal(manaMetamagicPool(actor), pool);
  grant.system.tag = 'anotherPower';
  grant.system.manaMetamagic = true;
  grant.system.tags = ['metamagicMastery'];
  assert.equal(manaMetamagicPool(actor), undefined, 'The former checkbox and general Tags do not grant access');
  assert.equal(grant.system.tag, 'anotherPower', 'Existing custom identifiers are preserved');
  grant.system.tag = 'metamagicMastery';
  assert.equal(manaMetamagicPool(actor), pool);
  grant.isActive = false;
  assert.equal(manaMetamagicPool(actor), undefined);
});

test('NAS effect handlers apply unowned feats, spend mana once, and restore the original spell', { skip: !available }, async () => {
  const { api, use, item, action, pool } = await fixture({ selected: [{ key: 'quickenSpell' }, { key: 'extendSpell' }], known: ['quickenSpell'] });
  const original = clone({ system: item.system, activation: action.activation, duration: action.duration, notes: action.notes });
  await prepareManaMetamagic(use, api);
  assert.equal(use.shared.manaMetamagic.error, undefined);
  assert.equal(use.shared.manaMetamagic.cost, 3);
  assert.equal(use.shared.nasSpellContext.activation.type, 'swift');
  assert.equal(action.activation.type, 'standard', 'NAS carries casting-time overrides in its context until chat/tracking');
  assert.equal(action.duration.value, '4');
  assert.equal(item.system.level, 3);
  assert.equal(use.shared.nasSpellContext.metamagic.slotIncrease, 0);
  assert.equal(checkChargeSources.call(use, () => 0), 0);
  await spendPoolCharges.call(use, async () => {}, 'use');
  await spendManaMetamagic(use);
  assert.equal(pool.system.uses.value, 17);
  assert.equal(item.system.preparation.value, 2, 'Mana payment does not spend the native spell use');
  await api.ItemSpellPF.prototype.addCharges.call(item, -1);
  assert.equal(item.system.preparation.value, 1, 'PF1 still spends the ordinary prepared use');
  use.shared.nasRestoreOverrides();
  assert.deepEqual({ system: { ...item.system, preparation: { value: 2 } }, activation: action.activation, duration: action.duration, notes: action.notes }, original);
});

test('prepared, spontaneous and spell-point books retain their original costs while Heighten raises the DC', { skip: !available }, async () => {
  for (const options of [{}, { spontaneous: true }, { spontaneous: true, points: true }]) {
    const { api, use, action, item, actor, pool } = await fixture({ ...options, selected: [{ key: 'heightenSpell', parameter: 8 }], known: ['heightenSpell'] });
    await prepareManaMetamagic(use, api);
    assert.equal(use.shared.manaMetamagic.error, undefined);
    assert.equal(use.shared.manaMetamagic.cost, 3);
    assert.equal(item.system.level, 3);
    assert.equal(use.shared.rollData.sl, 8);
    assert.equal(action.getDC(use.shared.rollData), 22);
    assert.equal(use.shared.saveDC, 22);
    assert.equal(use.shared.nasSpellContext.save.dc, 22);
    let chargedLevel;
    await prepareChargeSources.call(use, async () => { chargedLevel = use.shared.rollData.sl; });
    assert.equal(chargedLevel, options.points ? 3 : 8);
    assert.equal(use.shared.rollData.sl, 8);
    await spendPoolCharges.call(use, async () => {}, 'use');
    await api.ItemSpellPF.prototype.addCharges.call(item, options.points ? -7 : -1);
    const book = actor.system.attributes.spells.spellbooks.primary;
    assert.equal(book.spells.spell8.value, 5);
    if (options.points) assert.equal(book.spellPoints.value, 23);
    else if (options.spontaneous) assert.equal(book.spells.spell3.value, 1);
    else assert.equal(item.system.preparation.value, 1);
    assert.equal(pool.system.uses.value, 17);
    use.shared.nasRestoreOverrides();
  }
});

test('NAS damage flags, range, components, template and save effects remain in its normal context', { skip: !available }, async () => {
  for (const [entry, check] of [
    [{ key: 'empowerSpell' }, state => assert.ok(state.use.shared.rollData.nasMeta.rollTransforms.includes('empowerSpell'))],
    [{ key: 'maximizeSpell' }, state => assert.ok(state.use.shared.rollData.nasMeta.rollTransforms.includes('maximizeSpell'))],
    [{ key: 'reachSpell', parameter: 2 }, state => assert.equal(state.action.range.units, 'long')],
    [{ key: 'stillSpell' }, state => assert.equal(state.item.system.components.somatic, false)],
    [{ key: 'silentSpell' }, state => assert.equal(state.item.system.components.verbal, false)],
    [{ key: 'enlargeSpell' }, state => assert.equal(state.action.range.value, '60')],
    [{ key: 'widenSpell' }, state => assert.equal(state.action.measureTemplate.size, '2 * (10)')],
    [{ key: 'persistentSpell' }, state => assert.equal(state.use.shared.nasSpellContext.metamagic.persistent, true)],
    [{ key: 'dazingSpell' }, state => assert.equal(state.use.shared.nasSpellContext.metamagic.dazingRounds, 3)],
  ]) {
    const state = await fixture({ selected: [entry] });
    await prepareManaMetamagic(state.use, state.api);
    assert.equal(state.use.shared.manaMetamagic.error, undefined, entry.key);
    check(state);
    state.use.shared.nasRestoreOverrides();
  }
});

test('invalid, duplicate and inapplicable selections reject without spending either resource', { skip: !available }, async () => {
  for (const selected of [[{ key: 'unknown' }], [{ key: 'extendSpell' }, { key: 'extendSpell' }],
    [{ key: 'reachSpell', parameter: 3 }], [{ key: 'heightenSpell', parameter: 10 }], [{ key: 'heightenSpell', parameter: 3 }]]) {
    const { api, use, pool, item } = await fixture({ selected });
    await prepareManaMetamagic(use, api);
    assert.ok(use.shared.manaMetamagic.error);
    pf1.actionUse = { ERR_REQUIREMENT: { INSUFFICIENT_CHARGES: 4 } };
    assert.equal(checkChargeSources.call(use, () => 0), 4);
    assert.equal(pool.system.uses.value, 20);
    assert.equal(item.system.preparation.value, 2);
  }
});

test('all NAS metamagic choices retain eligibility and combined effect ordering', { skip: !available }, async () => {
  const selective = await fixture({ selected: [{ key: 'selectiveSpell' }] });
  selective.action.duration.units = selective.use.shared.nasSpellContext.duration.units = 'inst';
  await prepareManaMetamagic(selective.use, selective.api);
  assert.equal(selective.use.shared.manaMetamagic.error, undefined);
  assert.equal(selective.use.shared.nasSpellContext.metamagic.selectiveExclusionsPending, true);
  selective.use.shared.nasRestoreOverrides();
  const intense = await fixture({ selected: [{ key: 'intensifiedSpell' }] });
  intense.action.damage.parts = intense.use.shared.nasSpellContext.damage.parts = [['(min(5,@cl))d6', ['fire']]];
  await prepareManaMetamagic(intense.use, intense.api);
  assert.equal(intense.use.shared.manaMetamagic.error, undefined);
  assert.deepEqual(intense.use.shared.rollData.nasMeta.rollTransforms, ['intensifiedSpell']);
  intense.use.shared.nasRestoreOverrides();
  const combined = await fixture({ selected: [{ key: 'enlargeSpell' }, { key: 'reachSpell', parameter: 1 }] });
  await prepareManaMetamagic(combined.use, combined.api);
  assert.equal(combined.use.shared.manaMetamagic.error, undefined);
  assert.equal(combined.action.range.units, 'ft');
  combined.use.shared.nasRestoreOverrides();
  const rounded = await fixture({ selected: [{ key: 'maximizeSpell' }, { key: 'dazingSpell' }], known: ['maximizeSpell', 'dazingSpell'] });
  await prepareManaMetamagic(rounded.use, rounded.api);
  assert.equal(rounded.use.shared.manaMetamagic.cost, 4, 'Each owned +3 feat costs 2 mana');
  rounded.use.shared.nasRestoreOverrides();
});

test('disabled grants, other pools, insufficient mana and casts vetoed by scripts do not spend mana', { skip: !available }, async () => {
  for (const options of [{ disabled: true }, { resource: 'naturalKi' }, { value: 0 }]) {
    const { api, use, pool } = await fixture({ ...options, selected: [{ key: 'quickenSpell' }] });
    await prepareManaMetamagic(use, api);
    assert.ok(use.shared.manaMetamagic.error);
    assert.equal(pool.system.uses.value, options.value ?? 20);
  }
  const { api, use, actor, pool, grant } = await fixture({ selected: [{ key: 'extendSpell' }] });
  assert.equal(manaMetamagicPool(actor), pool, 'Mana variants retain the Mana identity');
  await prepareManaMetamagic(use, api);
  await spendPoolCharges.call(use, async () => { use.shared.scriptData = { reject: true }; }, 'use');
  assert.equal(pool.system.uses.value, 20);
  grant.isActive = false;
  assert.equal(manaMetamagicPool(actor), undefined);
  use.shared.nasRestoreOverrides();
});

test('spontaneous casting time follows NAS rules and concurrent casts cannot overspend mana', { skip: !available }, async () => {
  const first = await fixture({ spontaneous: true, value: 1, selected: [{ key: 'extendSpell' }] });
  await prepareManaMetamagic(first.use, first.api);
  assert.equal(first.use.shared.nasSpellContext.activation.type, 'full');
  const second = { ...first.use, shared: { ...first.use.shared, manaMetamagic: { ...first.use.shared.manaMetamagic } } };
  await Promise.all([spendManaMetamagic(first.use), spendManaMetamagic(second)]);
  assert.equal(first.pool.system.uses.value, 0);
  assert.equal([first.use, second].filter(use => use.shared.manaMetamagic.paid).length, 1);
  assert.equal([first.use, second].filter(use => use.shared.scriptData?.reject).length, 1);
  first.use.shared.nasRestoreOverrides();
});

test('concurrent spending callbacks for one cast debit mana only once', { skip: !available }, async () => {
  const state = await fixture({ selected: [{ key: 'extendSpell' }] });
  await prepareManaMetamagic(state.use, state.api);
  await Promise.all([spendManaMetamagic(state.use), spendManaMetamagic(state.use), spendManaMetamagic(state.use)]);
  assert.equal(state.pool.system.uses.value, 19);
  assert.equal(state.use.shared.manaMetamagic.paid, true);
  assert.equal(state.use.shared.scriptData?.reject, undefined);
  state.use.shared.nasRestoreOverrides();
});

test('native PF1 cancellation paths and NAS cleanup restore spells without spending mana', { skip: !available }, async () => {
  for (const cancellation of ['dialog', 'template', 'hook', 'script', 'none']) {
    const { api, use, item, action, pool } = await fixture({ selected: [{ key: 'extendSpell' }] });
    const form = use.formData;
    const before = clone({ system: item.system, duration: action.duration, notes: action.notes });
    action.ammo = { type: '', cost: 0 };
    action.getChargeCost = async () => ({ total: 1 });
    Object.assign(use.shared, { item, action, useMeasureTemplate: cancellation === 'template', attacks: [] });
    Object.assign(use, {
      checkRequirements: async () => 0, autoSelectAmmo: async () => {}, getRollData() {},
      generateAttacks: async () => { use.shared.attacks = [{}, {}, {}]; },
      createAttackDialog: async () => cancellation === 'dialog' ? null : form,
      alterRollData: async () => {},
      handleConditionals: () => prepareManaMetamagic(use, api),
      prepareChargeCost: () => prepareChargeSources.call(use, api.ActionUse.prototype.prepareChargeCost.bind(use)),
      checkAttackRequirements: () => checkChargeSources.call(use, () => 0),
      promptMeasureTemplate: async () => null,
      getTargets: async () => {}, generateChatAttacks: async () => {}, addEffectNotes: async () => {}, addFootnotes: async () => {},
      executeScriptCalls: category => spendPoolCharges.call(use, async () => {
        if (cancellation === 'script') use.shared.scriptData = { reject: true };
      }, category),
      handleDiceSoNice: async () => {}, updateAmmoUsage() {}, getMessageData: async () => {}, postMessage: async () => {},
    });
    item.addCharges = value => api.ItemSpellPF.prototype.addCharges.call(item, value);
    pf1.actionUse = { ERR_REQUIREMENT: { INSUFFICIENT_CHARGES: 4 } };
    globalThis.canvas = { scene: {} };
    Hooks.call = () => cancellation !== 'hook';
    await api.nasProcess.call(use, api.ActionUse.prototype.process.bind(use));
    assert.equal(pool.system.uses.value, cancellation === 'none' ? 19 : 20, cancellation);
    assert.equal(item.system.preparation.value, cancellation === 'none' ? 1 : 2, cancellation);
    assert.deepEqual(action.duration, before.duration, cancellation);
    assert.deepEqual(action.notes, before.notes, cancellation);
    assert.equal(use.shared.nasRestoreOverrides, undefined, 'NAS performs cleanup on every exit path');
  }
});

test('ordinary casts remain unchanged and duplicate NAS choices or withdrawn grants are rejected', { skip: !available }, async () => {
  const ordinary = await fixture();
  await prepareManaMetamagic(ordinary.use, ordinary.api);
  assert.equal(ordinary.use.shared.manaMetamagic, undefined);
  const duplicate = await fixture({ selected: [{ key: 'extendSpell' }] });
  duplicate.use.shared.nasSpellContext.metamagic.applied.push('Extend Spell');
  await prepareManaMetamagic(duplicate.use, duplicate.api);
  assert.match(duplicate.use.shared.manaMetamagic.error, /already applied/);
  const withdrawn = await fixture({ selected: [{ key: 'extendSpell' }] });
  await prepareManaMetamagic(withdrawn.use, withdrawn.api);
  withdrawn.grant.isActive = false;
  await spendManaMetamagic(withdrawn.use);
  assert.equal(withdrawn.pool.system.uses.value, 20);
  assert.equal(withdrawn.use.shared.scriptData.reject, true);
  withdrawn.use.shared.nasRestoreOverrides();
});

test('NAS eligibility receives only the selected action and never reads deprecated live data', { skip: !available }, async () => {
  const state = await fixture({ selected: [{ key: 'quickenSpell' }, { key: 'empowerSpell' }] });
  let deprecated = 0, checks = 0;
  Object.defineProperty(state.action, 'data', { get() { deprecated++; return this; } });
  // Reproduce the eager legacy access with the exact NAS helper, then verify our input contract.
  state.api.eligible(state.api.modules.quickenSpell.METAMAGIC_DEFINITION, { action: state.action, item: state.item });
  assert.ok(deprecated > 0);
  deprecated = 0;
  state.item.actions = [state.action, { get data() { throw new Error('An unrelated action was inspected'); } }];
  const api = { ...state.api, eligible: (...args) => { checks++; return state.api.eligible(...args); } };
  await prepareManaMetamagic(state.use, api);
  assert.equal(state.use.shared.manaMetamagic.error, undefined);
  assert.equal(deprecated, 0);
  assert.equal(checks, 2, 'Only selected mana feats are revalidated');
  state.use.shared.nasRestoreOverrides();
});

test('normal and mana metamagic combine range effects in NAS order while preserving normal slot costs', { skip: !available }, async () => {
  for (const normal of ['reachSpell', 'enlargeSpell']) {
    const mana = normal === 'reachSpell' ? 'enlargeSpell' : 'reachSpell';
    const state = await fixture({ selected: [{ key: mana, parameter: mana === 'reachSpell' ? 1 : undefined }] });
    state.use.shared.manaMetamagicSource = metamagicEligibilitySource(state.use);
    const context = state.use.shared.nasSpellContext;
    state.api.modules[normal][normal === 'reachSpell' ? 'applyReachSpell' : 'applyEnlargeSpell'](context, normal === 'reachSpell' ? 1 : state.use);
    const restoreNormal = state.api.applyActionUseOverrides(state.use, context);
    state.use.shared.nasRestoreOverrides = restoreNormal;
    const normalCost = context.metamagic.slotIncrease;
    await prepareManaMetamagic(state.use, state.api);
    assert.equal(state.use.shared.manaMetamagic.error, undefined);
    assert.equal(state.action.range.units, 'ft');
    assert.equal(context.metamagic.slotIncrease, normalCost);
    assert.equal(state.use.shared.manaMetamagic.cost, 1);
    assert.deepEqual(new Set(context.metamagic.applied), new Set(['Enlarge Spell', 'Reach Spell']));
    state.use.shared.nasRestoreOverrides();
    assert.equal(state.action.range.units, 'close');
  }
});

test('mixed Slot and Mana damage transforms keep NAS Intensify-Maximize-Empower ordering', { skip: !available }, async () => {
  const state = await fixture({ selected: [{ key: 'maximizeSpell' }] });
  const context = state.use.shared.nasSpellContext;
  context.metamagic.applied = ['Empower Spell'];
  context.metamagicNames = ['Empower Spell'];
  context.metamagic.slotIncrease = 2;
  context.rollPatch = { damage: { transforms: ['empowerSpell'] } };
  await prepareManaMetamagic(state.use, state.api);
  assert.equal(state.use.shared.manaMetamagic.error, undefined);
  assert.deepEqual(context.rollPatch.damage.transforms, ['maximizeSpell', 'empowerSpell']);
  state.use.shared.nasRestoreOverrides();
});

test('NAS full metamagic pipeline spends the regular higher slot while mana pays only its selected feats', { skip: !available }, async () => {
  for (const availableSlots of [2, 0]) {
    const state = await fixture({ spontaneous: true, selected: [{ key: 'quickenSpell' }], known: ['quickenSpell'] });
    const book = state.actor.system.attributes.spells.spellbooks.primary;
    book.spells.spell5 = { value: availableSlots };
    state.use.formData.metamagicNames = JSON.stringify(['Empower Spell']);
    state.use.shared.manaMetamagicSource = metamagicEligibilitySource(state.use);
    const context = state.use.shared.nasSpellContext = await state.api.collect(state.use);
    await state.api.applyMetamagicSelections(state.use, context);
    if (!availableSlots) {
      assert.equal(state.use.shared.reject, true);
      await prepareManaMetamagic(state.use, state.api);
      await spendManaMetamagic(state.use);
      assert.equal(state.pool.system.uses.value, 20);
      continue;
    }
    state.use.shared.nasRestoreOverrides = state.api.applyActionUseOverrides(state.use, context);
    await prepareManaMetamagic(state.use, state.api);
    assert.equal(state.use.shared.manaMetamagic.error, undefined);
    assert.equal(context.metamagic.slotIncrease, 2);
    assert.equal(state.use.shared.manaMetamagic.cost, 2);
    assert.equal(context.activation.type, 'swift');
    assert.deepEqual(new Set(context.metamagic.applied), new Set(['Empower Spell', 'Quicken Spell']));
    await spendPoolCharges.call(state.use, () => state.api.consumePendingHigherSpellSlot(state.use), 'use');
    assert.equal(book.spells.spell5.value, 1);
    assert.equal(book.spells.spell3.value, 2);
    assert.equal(state.pool.system.uses.value, 18);
    state.use.shared.nasRestoreOverrides();
  }
});

test('combined chat titles list all applied feats after NAS highest-only prefixes, while footnotes and costs remain intact', { skip: !available }, async () => {
  Array.prototype.filterJoin ??= function (separator) { return this.filter(Boolean).join(separator); };
  for (const mixed of [false, true]) {
    const state = await fixture({ spontaneous: true, selected: mixed ? [{ key: 'quickenSpell' }] : [{ key: 'quickenSpell' }, { key: 'extendSpell' }] });
    const getSetting = game.settings.get;
    let mode = 'highest';
    game.settings.get = (scope, key) => key === 'metamagicChatCardNameMode' ? mode : getSetting(scope, key);
    const localize = game.i18n.localize;
    const prefixes = { quickenSpell: 'Quickened', extendSpell: 'Extended', empowerSpell: 'Empowered' };
    game.i18n.localize = key => prefixes[key.split('.').at(-1)] ?? localize(key);
    state.item.name = 'Fireball';
    if (mixed) {
      state.actor.system.attributes.spells.spellbooks.primary.spells.spell5 = { value: 2 };
      state.use.formData.metamagicNames = JSON.stringify(['Empower Spell']);
      const context = state.use.shared.nasSpellContext = await state.api.collect(state.use);
      await state.api.applyMetamagicSelections(state.use, context);
      state.use.shared.nasRestoreOverrides = state.api.applyActionUseOverrides(state.use, context);
    }
    await prepareManaMetamagic(state.use, state.api);
    assert.equal(state.use.shared.manaMetamagic.error, undefined);
    state.use.shared.templateData = { name: 'Fireball', description: '', properties: [] };
    state.use.shared.chatData = {};
    state.api.nasDisplay(state.use);
    assert.equal(state.use.shared.templateData.name, 'Quickened Fireball', 'Reproduces NAS highest-only title');
    const applied = state.use.shared.nasSpellContext.metamagic.applied;
    const footnotes = state.use.shared.templateData.properties.flatMap(group => group.value.map(entry => entry.text));
    assert.ok(applied.every(name => footnotes.includes(name)), 'NAS footnotes already contain every applied feat');
    renderManaMetamagicTitle(state.use, state.api);
    const expected = mixed ? 'Empowered Quickened Fireball' : 'Quickened Extended Fireball';
    assert.equal(state.use.shared.templateData.name, expected);
    state.api.nasDisplay(state.use);
    renderManaMetamagicTitle(state.use, state.api);
    assert.equal(state.use.shared.templateData.name, expected, 'Repeated display hooks do not duplicate prefixes');
    assert.equal(state.pool.system.uses.value, 20, 'Display changes do not spend resources');
    assert.equal(state.use.shared.nasSpellContext.metamagic.slotIncrease, mixed ? 2 : 0);
    mode = 'off';
    state.use.shared.templateData.name = 'Fireball';
    renderManaMetamagicTitle(state.use, state.api);
    assert.equal(state.use.shared.templateData.name, 'Fireball', 'The NAS title-off setting is respected');
    mode = 'highest';
    delete state.use.formData['pps.manaMetamagic'];
    state.use.shared.templateData.name = 'Quickened Fireball';
    renderManaMetamagicTitle(state.use, state.api);
    assert.equal(state.use.shared.templateData.name, 'Quickened Fireball', 'Ordinary NAS casts retain their title behavior');
    state.use.shared.nasRestoreOverrides();
  }
});
