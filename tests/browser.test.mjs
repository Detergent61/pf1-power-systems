import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { installGlobals, Collection, nativeModule } from './helpers.mjs';
import { ABILITY_TYPE } from '../scripts/config.mjs';
import { createPowerBrowser, openPowerBrowser, registerPowerBrowser } from '../scripts/browser.mjs';

let available = true;
try { await access(new URL('../.references/pf1/module/applications/compendium-browser/compendium-browser.mjs', import.meta.url)); }
catch { available = false; }

test('Powers browser uses native indexed filters, alphabetical sidebar and visible packs', { skip: !available }, async () => {
  installGlobals();
  class Index extends Collection { get contents() { return [...this.values()]; } }
  foundry.utils.Collection = Index;
  globalThis.Collection = Index;
  foundry.utils.debounce = fn => fn;
  foundry.utils.getType = value => Array.isArray(value) ? 'Array' : value === null ? 'null' : typeof value === 'object' ? 'Object' : typeof value;
  let nextId = 0;
  foundry.utils.randomID = () => `filter${++nextId}`;
  globalThis.CONFIG = { Item: { compendiumIndexFields: [] } };
  globalThis.Application = class {
    constructor(options) { this.options = options; }
    render(force, options) { this.lastRender = { force, options }; }
    async getData() { return {}; }
  };
  globalThis.document = { addEventListener() {}, body: { addEventListener() {} } };
  globalThis.window = { addEventListener() {} };
  const { BaseFilter } = await nativeModule('module/applications/compendium-browser/filters/base.mjs', {});
  const { CheckboxFilter, BOOLEAN_OPERATOR } = await nativeModule('module/applications/compendium-browser/filters/checkbox.mjs', {
    baseFilter: { BaseFilter }, fuzzysort: {},
  });
  const { PackFilter } = await nativeModule('module/applications/compendium-browser/filters/common.mjs', { CheckboxFilter, BOOLEAN_OPERATOR });
  const { CompendiumBrowser } = await nativeModule('module/applications/compendium-browser/compendium-browser.mjs', {
    BaseFilter, fuzzysort: { prepare: value => value },
  });
  game.system = { id: 'pf1' };
  const savedPresets = (await import('./helpers.mjs')).savedPoolPresets();
  game.settings.get = (_, key) => key === 'hiddenCompendiums' ? ['hidden'] : key === 'resources' ? savedPresets : 'en';
  game.i18n.lang = 'en';
  game.i18n.localize = key => key === 'PF1.Compendium' ? 'Compendium' : key;
  game.model = { Item: {} }; // V13 module DataModels do not require system template.json entries.
  const pack = (collection, entries, visible = true) => ({
    collection, documentName: 'Item', metadata: { system: 'pf1', label: collection }, visible,
    index: new Index(entries.map(entry => [entry._id, entry])),
    getUuid: id => `Compendium.${collection}.Item.${id}`, async getIndex() {
      this.requestedFields = [...CONFIG.Item.compendiumIndexFields]; return this.index;
    },
  });
  const power = { _id: 'power', name: 'Energy Bolt', type: ABILITY_TYPE, system: {
    powerCategory: 'unique', awakening: '3rd', abilityType: 'na', powerPool: 'naturalKi', powerPoolVariant: 'Blood', technique: ' Sun Palm, Plane Expansion, , Sun Palm ',
    classifications: ['offense', 'control'], descriptors: ['fire', 'Custom descriptor'], tags: ['fire', 'martial'],
  } };
  const guard = { _id: 'guard', name: 'Guard', type: ABILITY_TYPE, system: {
    powerCategory: 'esoteric', awakening: '6th', abilityType: 'su', powerPool: 'mana', powerPoolVariant: 'Mist', technique: 'Still Water, Plane Expansion',
    classifications: ['defense', 'support'], descriptors: ['cold'], tags: ['ward', 'martial'],
  } };
  const exoteric = { _id: 'common', name: 'Exoteric Power', type: ABILITY_TYPE, system: { powerCategory: 'common', awakening: '4th' } };
  const mixed = pack('mixed', [power, guard, exoteric, { _id: 'feat', name: 'Feat', type: 'feat' }]);
  game.packs = [mixed, pack('hidden', [power]), pack('private', [power], false), pack('feats', [{ _id: 'feat', type: 'feat' }])];
  game.packs.get = id => game.packs.find(pack => pack.collection === id);
  pf1.utils = { naturalSort: (entries, key = 'name') => entries.sort((a, b) => String(a[key]).localeCompare(String(b[key]), 'en', { numeric: true })) };
  pf1.config.spellDescriptors = { fire: 'Fire', cold: 'Cold' };
  pf1.applications.compendiumBrowser = { CompendiumBrowser, filters: { CheckboxFilter, common: { PackFilter } } };
  const Browser = createPowerBrowser(), browser = new Browser({});
  assert.deepEqual(browser.packs.map(pack => pack.collection), ['mixed']);
  await browser.setup();
  assert.deepEqual(browser.getFilteredEntries().map(entry => entry.__uuid), ['Compendium.mixed.Item.power', 'Compendium.mixed.Item.common', 'Compendium.mixed.Item.guard']);
  assert.equal(browser.getFilteredEntries()[0].__name, 'Energy Bolt');
  const data = await browser.getData();
  assert.deepEqual(data.filters.map(filter => filter.label), ['Awakening', 'Category', 'Classification', 'Descriptor', 'Power Pool', 'Power Pool Variant', 'Tags', 'Technique', 'Type']);
  const filterFor = field => browser.filters.find(filter => filter.constructor.indexField === `system.${field}`);
  for (const field of ['awakening', 'powerCategory', 'classifications', 'descriptors', 'powerPool', 'powerPoolVariant', 'tags', 'technique', 'abilityType']) {
    assert.ok(mixed.requestedFields.includes(`system.${field}`), `${field} is loaded through the compendium index`);
  }
  for (const [field, key, expected] of [
    ['awakening', '3rd', ['power']], ['awakening', 'none', ['common']], ['powerCategory', 'esoteric', ['guard']],
    ['classifications', 'offense', ['power']], ['descriptors', 'Custom descriptor', ['power']],
    ['powerPool', 'mana', ['guard']], ['powerPoolVariant', 'Blood', ['power']], ['tags', 'ward', ['guard']],
    ['technique', 'Sun Palm', ['power']], ['technique', 'Plane Expansion', ['power', 'guard']], ['abilityType', 'na', ['power']],
  ]) {
    browser.filters.forEach(filter => filter.reset());
    filterFor(field).toggleChoice(key, true);
    assert.deepEqual(browser.getFilteredEntries().map(entry => entry._id), expected);
  }
  browser.filters.forEach(filter => filter.reset());
  filterFor('descriptors').toggleChoice('fire', true);
  filterFor('classifications').toggleChoice('control', true);
  filterFor('abilityType').toggleChoice('na', true);
  assert.deepEqual(browser.getFilteredEntries().map(entry => entry._id), ['power']);
  filterFor('classifications').toggleChoice('defense', true);
  assert.deepEqual(browser.getFilteredEntries(), [], 'Native AND semantics combine classifications');
  filterFor('classifications').booleanOperator = 'OR';
  assert.deepEqual(browser.getFilteredEntries().map(entry => entry._id), ['power']);
  assert.equal(filterFor('descriptors').choices.get('fire').label, 'Fire');
  assert.equal(filterFor('powerCategory').choices.get('unique').label, 'Esoteric');
  assert.equal(filterFor('powerCategory').choices.get('esoteric').label, 'Exceptional');
  assert.equal(filterFor('powerPool').choices.get('naturalKi').label, 'Natural Ki');
  assert.equal(filterFor('powerPool').choices.has('custom'), false, 'The reserved Custom option is excluded');
  assert.deepEqual([...filterFor('awakening').choices.keys()], ['none', '1st', '2nd', '3rd', '4th', '5th', '6th']);
  assert.deepEqual([...filterFor('powerPoolVariant').choices.keys()], ['Blood', 'Mist']);
  assert.deepEqual([...filterFor('tags').choices.keys()], ['fire', 'martial', 'ward']);
  assert.deepEqual([...filterFor('technique').choices.keys()], ['Plane Expansion', 'Still Water', 'Sun Palm'], 'Comma-separated techniques become distinct trimmed choices');
  assert.equal(filterFor('technique').getData().boolean, 'AND', 'Techniques expose the native All/Any control');
  assert.equal(power.system.technique, ' Sun Palm, Plane Expansion, , Sun Palm ', 'Browsing preserves the saved free-text field');
  assert.equal(exoteric.system.awakening, '4th', 'Browsing never changes stored compendium data');
  browser.filters.forEach(filter => filter.reset());
  filterFor('technique').toggleChoice('Plane Expansion', true);
  filterFor('technique').toggleChoice('Sun Palm', true);
  assert.deepEqual(browser.getFilteredEntries().map(entry => entry._id), ['power'], 'All matches every selected technique');
  filterFor('technique').toggleChoice('Still Water', true);
  assert.deepEqual(browser.getFilteredEntries(), []);
  filterFor('technique').booleanOperator = 'OR';
  assert.deepEqual(browser.getFilteredEntries().map(entry => entry._id), ['power', 'guard'], 'Any matches at least one selected technique');
  browser.filters.forEach(filter => filter.reset());
  filterFor('tags').toggleChoice('martial', true);
  assert.deepEqual(browser.getFilteredEntries().map(entry => entry._id), ['power', 'guard']);
  filterFor('tags').toggleChoice('fire', true);
  assert.deepEqual(browser.getFilteredEntries().map(entry => entry._id), ['power'], 'Tags use native AND matching');
  filterFor('tags').booleanOperator = 'OR';
  assert.deepEqual(browser.getFilteredEntries().map(entry => entry._id), ['power', 'guard']);
  filterFor('powerPool').toggleChoice('naturalKi', true);
  filterFor('powerPoolVariant').toggleChoice('Blood', true);
  assert.deepEqual(browser.getFilteredEntries().map(entry => entry._id), ['power'], 'Pool, variant and tag filters combine');
  game.settings.get = (_, key) => key === 'hiddenCompendiums' ? ['hidden'] : key === 'resources'
    ? [{ id: 'naturalKi', name: 'Renamed Ki' }, { id: 'astral', name: 'Astral Pool' }] : 'en';
  power.system.powerPoolVariant = 'Gale';
  power.system.tags = ['air', 'martial'];
  power.system.technique = 'Plane Expansion, New Technique';
  game.packs.push(pack('extra', [{ _id: 'custom', name: 'Custom Pool Power', type: ABILITY_TYPE, system: {
    powerPool: 'astral', powerPoolVariant: 'Echo', tags: ['new'], technique: 'Astral Art',
  } }, { _id: 'legacy', name: 'Legacy Custom Power', type: ABILITY_TYPE, system: { powerPool: 'custom' } }]));
  await browser._onReload();
  await browser.setup();
  assert.deepEqual((await browser.getData()).filters.map(filter => filter.label), ['Awakening', 'Category', 'Classification', 'Compendium', 'Descriptor', 'Power Pool', 'Power Pool Variant', 'Tags', 'Technique', 'Type']);
  assert.deepEqual([...filterFor('awakening').choices.keys()], ['none', '1st', '2nd', '3rd', '4th', '5th', '6th']);
  assert.deepEqual([...filterFor('powerPoolVariant').choices.keys()], ['Echo', 'Gale', 'Mist'], 'Refresh discovers new variants and removes unused ones');
  assert.deepEqual([...filterFor('tags').choices.keys()], ['air', 'martial', 'new', 'ward'], 'Refresh discovers current tags');
  assert.deepEqual([...filterFor('technique').choices.keys()], ['Astral Art', 'New Technique', 'Plane Expansion', 'Still Water'], 'Refresh discovers new free-text techniques and retains single-technique powers');
  assert.equal(filterFor('powerPool').choices.get('naturalKi').label, 'Renamed Ki');
  assert.equal(filterFor('powerPool').choices.get('astral').label, 'Astral Pool');
  assert.equal(filterFor('powerPool').choices.has('custom'), false, 'Indexed legacy Custom values do not restore the option');
  assert.ok(browser.getFilteredEntries().some(entry => entry._id === 'legacy'), 'Hiding the choice retains existing powers');
  filterFor('powerPoolVariant').toggleChoice('Echo', true);
  filterFor('tags').toggleChoice('new', true);
  assert.deepEqual(browser.getFilteredEntries().map(entry => entry._id), ['custom']);
  browser.filters.forEach(filter => filter.reset());
  filterFor('powerPool').toggleChoice('astral', true);
  assert.deepEqual(browser.getFilteredEntries().map(entry => entry._id), ['custom']);
  browser.filters.forEach(filter => filter.reset());
  browser.filters.find(filter => filter.constructor.indexField === '__pack').toggleChoice('mixed', true);
  assert.equal(browser.getFilteredEntries().length, 3, 'The native compendium filter still combines with detail filters');
  assert.equal(new Set(CONFIG.Item.compendiumIndexFields).size, CONFIG.Item.compendiumIndexFields.length, 'Reloading adds no duplicate index fields');
  registerPowerBrowser();
  assert.equal(CompendiumBrowser.BROWSERS.powers.typeName, 'Powers');
  assert.equal(browser._onDragStart, CompendiumBrowser.prototype._onDragStart);
  const opened = openPowerBrowser();
  assert.equal(openPowerBrowser(), opened);
  assert.equal(opened.lastRender.force, true);
});
