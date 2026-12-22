import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { pathToFileURL } from 'node:url';
import { installGlobals, makeActor, makePool, notices, setProperty } from './helpers.mjs';
import { compiler, core, renderFixture } from './fixtures/v12-render.mjs';
import { ABILITY_TYPE, MODULE_ID, DEFAULT_POOL_IMAGE } from '../compatibility/pf1-v12/scripts/config.mjs';
import { changeResource, createResourceSettings, exportResourceSettings, importResourceSettings,
  registerResourceSettings, resourceDefinitions } from '../compatibility/pf1-v12/scripts/resources.mjs';
import { registerActorTab, createPool } from '../compatibility/pf1-v12/scripts/sheet.mjs';
import { poolCreationData } from '../compatibility/pf1-v12/scripts/pool.mjs';

// Foundry uses its Array#filterJoin extension when reporting invalid file paths.
await import(pathToFileURL(core + '/common/primitives/array.mjs'));
const { FilePathField } = await import(pathToFileURL(core + '/common/data/fields.mjs'));
const imagePath = 'icons/magic/fire/beam-strike-whip-red.webp';
const file = await readFile(new URL('../.references/qa/pf1-power-pools.json', import.meta.url), 'utf8').catch(() => null);
const missing = 'Compendium.optional.powers.Item.4GOArntch8wBMJAs';
const preset = { id: 'naturalKi', name: 'Natural Ki', description: '<p>Ki</p>', maximum: '10',
  generation: [], reset: [], showUniquePowers: true, showEsotericPowers: true, abilities: [missing, 'Item.worldPower'] };
const snapshot = (entry = preset) => JSON.stringify({ module: MODULE_ID, format: 1, resources: [entry] });
const source = await readFile(core + '/public/scripts/foundry.mjs', 'utf8');
// Exercise the exact 14.371 parser with no packs loaded.
const nativeFunction = name => source.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}'))[0];
const parseUuid = runInNewContext(nativeFunction('parseUuid') + '\n' + nativeFunction('_resolvePrimaryType') + '\nparseUuid', {
  game: { packs: new Map() }, CONFIG: {}, CONST: { COMPENDIUM_DOCUMENT_TYPES: ['Item', 'Actor'] },
});

function world() {
  installGlobals();
  notices.length = 0;
  ui.notifications.info = message => notices.push(message);
  foundry.utils.parseUuid = parseUuid;
  foundry.utils.fromUuid = async () => null;
  foundry.utils.cleanHTML = text => text;
  foundry.documents = { Item: { schema: { fields: { img: new FilePathField({ categories: ['IMAGE'] }) } } } };
  foundry.applications = { instances: new Map(), api: {
    ApplicationV2: class { async _prepareContext() { return {}; } },
    HandlebarsApplicationMixin: Base => Base,
  } };
  const settings = new Map([['resources', []]]);
  const options = {};
  game.settings.register = (_, key, config) => { options[key] = config; };
  game.settings.registerMenu = () => {};
  game.settings.get = (_, key) => settings.get(key);
  game.settings.set = async (_, key, data) => {
    settings.set(key, data);
    options[key]?.onChange(data);
  };
  registerResourceSettings();
  return settings;
}

test('original format-1 export imports, saves and re-exports all 13 references with the source disabled', { skip: !file }, async () => {
  const settings = world();
  const entries = await importResourceSettings(file);
  assert.deepEqual(entries, JSON.parse(file).resources);
  assert.equal(entries.length, 9);
  let renders = 0;
  foundry.applications.instances.set('sheet', { actor: { type: 'npc' }, render() { ++renders; } });
  const Settings = createResourceSettings();
  const form = new Settings();
  form.entries = entries;
  const view = await form._prepareContext({});
  assert.equal(view.resources.length, 7);
  assert.equal(view.unavailable, 13);
  assert.equal(settings.get('resources').length, 0);
  const markup = await (await compiler())('resources', view);
  assert.equal(markup.match(/data-action="selectPool"/g).length, 7);
  assert.equal(view.selected.id, 'chrysos');
  assert.match(markup, /data-field="name" aria-label="Name" value="Chrysos"/);
  assert.match(markup, /<legend>Description<\/legend>/);
  assert.ok(markup.includes('src="' + DEFAULT_POOL_IMAGE + '"'));
  assert.match(markup, /<button type="submit">/);
  assert.doesNotMatch(markup, /<form|<details/);
  assert.equal(Settings.DEFAULT_OPTIONS.tag, 'form');
  form.form = { querySelector: () => null };
  await Settings.DEFAULT_OPTIONS.form.handler.call(form);
  assert.equal(renders, 1);
  assert.deepEqual(JSON.parse(await exportResourceSettings(resourceDefinitions({ includeDeleted: true }))), JSON.parse(file));
  const actor = makeActor();
  actor.createEmbeddedDocuments = async (_, [data]) => [makePool(actor, { flags: data.flags[MODULE_ID], max: data.system.uses.maxFormula })];
  const pool = await createPool(actor);
  assert.equal(pool.flags[MODULE_ID].resource, 'naturalKi');
  assert.equal(pool.flags[MODULE_ID].generation.length, 1);
  assert.match(notices.at(-1), /5 default Powers were unavailable/);
  for (const definition of resourceDefinitions()) {
    await changeResource(pool, definition.id, definition.name);
    assert.equal(pool.system.uses.maxFormula, definition.maximum);
    assert.deepEqual(pool.flags[MODULE_ID].reset, definition.reset);
  }
});

test('V2 pool editor keeps the draft across pool changes, reordering, rules and save', async () => {
  const settings = world(), Settings = createResourceSettings(), render = await compiler();
  const form = new Settings();
  form.render = () => form._prepareContext({});
  let card = null;
  form.element = form.form = { querySelector: selector => selector.startsWith('.pps-resource-body[') ? card : null };
  const act = async (action, resourceId, kind) => {
    const control = { dataset: { action, kind }, closest: () => ({ dataset: { resourceId } }) };
    await Settings.DEFAULT_OPTIONS.actions[action].call(form, { preventDefault() {} }, control);
    assert.deepEqual(notices, []);
  };
  const empty = await render('resources', await form.render());
  assert.match(empty, /data-action="addPool"/);
  assert.doesNotMatch(empty, /data-action="selectPool"/);
  await form._onImport({ target: { files: [{ text: () => snapshot() }] } });
  assert.equal(form.selectedId, 'naturalKi');
  await act('addPool');
  const id = form.selectedId;
  assert.equal(form.entries.length, 2);
  await act('addRule', id, 'generation');
  const rule = form.entries[0].generation[0];
  assert.equal(rule.operation, 'add');
  card = {
    dataset: { resourceId: id },
    querySelector: key => ({
      '[data-field="name"]': { value: 'Custom Pool' },
      '[data-field="img"]': { value: imagePath },
      '[data-field="showUniquePowers"]': { checked: false },
      '[data-field="showEsotericPowers"]': { checked: true },
      '[data-field="maximum"]': { value: '17' },
      'prose-mirror': { value: '<p>Pool text</p>' },
    })[key],
    querySelectorAll: key => key.includes('generation') ? [{
      dataset: { ruleId: rule.id },
      querySelector: selector => ({ value: selector.includes('formula') ? '2' : selector.includes('timing') ? 'turnEnd' : 'add' }),
    }] : [],
  };
  await act('selectPool', 'naturalKi');
  card = null;
  await act('moveUp', 'naturalKi');
  assert.equal(form.entries[0].id, 'naturalKi');
  await act('selectPool', id);
  const selected = (await form.render()).selected;
  assert.equal(selected.name, 'Custom Pool');
  assert.equal(selected.imagePreview, imagePath);
  const fields = await render('resources', await form.render());
  assert.match(fields, /<file-picker type="image"/);
  assert.ok(fields.includes('value="' + imagePath + '"'));
  assert.equal(selected.maximum, '17');
  assert.equal(selected.showUniquePowers, false);
  assert.deepEqual(selected.generation, [{ id: rule.id, timing: 'turnEnd', operation: 'add', formula: '2' }]);
  assert.match(await render('resources', await form.render()), /<p>Pool text<\/p>/);
  assert.equal(settings.get('resources').length, 0);
  await Settings.DEFAULT_OPTIONS.form.handler.call(form);
  assert.equal(settings.get('resources')[1].description, '<p>Pool text</p>');
  const reopened = new Settings();
  assert.equal(reopened.entries[1].img, imagePath);
  reopened.entries[0].abilities.push('Item.onlyDraft');
  assert.deepEqual(settings.get('resources')[0].abilities, preset.abilities);
  await act('removePool', id);
  assert.equal(form.selectedId, 'naturalKi');
  assert.equal((await form.render()).resources.length, 1);
  await act('removePool', 'naturalKi');
  assert.equal((await form.render()).selected, undefined);
});

test('pool images round-trip through JSON, obey Foundry image validation and follow the selected pool', async () => {
  world();
  const source = { ...preset, img: imagePath, abilities: [] };
  const [first] = await importResourceSettings(snapshot(source));
  const other = { ...first, id: 'mana', name: 'Mana', img: 'worlds/test/icons/Pool Art.png' };
  const restored = await importResourceSettings(await exportResourceSettings([first, other]));
  assert.deepEqual(restored.map(entry => entry.img), [imagePath, other.img]);
  assert.equal(poolCreationData(restored[0]).img, imagePath);
  assert.equal(poolCreationData(preset).img, DEFAULT_POOL_IMAGE);
  for (const img of [23, {}, 'test.json', 'recording.mp3']) {
    await assert.rejects(importResourceSettings(snapshot({ ...source, img })), /valid pool image/);
  }
  const { pool, renderProfile } = await renderFixture();
  game.settings.get = (_, key) => key === 'resources' ? restored : false;
  assert.ok((await renderProfile()).includes('src="' + imagePath + '"'));
  await changeResource(pool, 'mana', 'Mana');
  assert.equal(pool.img, other.img);
  assert.ok((await renderProfile()).includes('src="' + other.img + '"'));
  restored[1].img = '';
  assert.ok((await renderProfile()).includes('src="' + DEFAULT_POOL_IMAGE + '"'));
  await changeResource(pool, 'naturalKi', 'Natural Ki');
  assert.equal(pool.img, imagePath);
  await changeResource(pool, 'mana', 'Mana');
  assert.equal(pool.img, DEFAULT_POOL_IMAGE);
});

test('pool image thumbnail opens the picker and follows selection and clearing', async () => {
  world();
  const Settings = createResourceSettings(), form = new Settings();
  let clicks = 0;
  const thumbnail = {};
  const picker = { value: imagePath, matches: key => key.startsWith('file-picker'), button: { click() { clicks++; } } };
  form.form = { querySelector: key => picker.matches(key) ? picker : thumbnail };
  Settings.DEFAULT_OPTIONS.actions.pickImage.call(form);
  assert.equal(clicks, 1);
  form._onChangeForm({}, { target: picker });
  assert.equal(thumbnail.src, imagePath);
  picker.value = '';
  form._onChangeForm({}, { target: picker });
  assert.equal(thumbnail.src, DEFAULT_POOL_IMAGE);
});

test('portable settings keep links, validate format and rules, and reject non-Item UUIDs', async () => {
  world();
  foundry.utils.fromUuid = () => assert.fail('Settings validation must not load documents');
  const entries = await importResourceSettings(snapshot());
  assert.deepEqual(JSON.parse(await exportResourceSettings(entries)).resources[0].abilities, preset.abilities);
  for (const change of [{ abilities: ['Actor.bad'] }, { abilities: ['invalid'] }, { abilities: ['Item.'] },
    { abilities: ['Compendium...Item.a'] }, { maximum: '' }, { reset: [{ id: 'invalid' }] }]) {
    await assert.rejects(importResourceSettings(snapshot({ ...preset, ...change })));
  }
  await assert.rejects(importResourceSettings('{"format":2}'));
  await assert.rejects(importResourceSettings('{'));
});

test('partial and restored compendiums grant only readable Powers once and keep character overrides', async () => {
  const settings = world();
  settings.set('resources', await importResourceSettings(snapshot()));
  const actor = makeActor(), pool = makePool(actor, { max: '42', flags: { resource: 'naturalKi' } });
  let state = 'missing';
  foundry.utils.fromUuid = async uuid => {
    if (uuid === missing && state === 'missing') throw new Error('Pack offline');
    return { documentName: 'Item', type: uuid === missing && state === 'wrong' ? 'feat' : ABILITY_TYPE,
      testUserPermission: () => uuid !== missing || state !== 'unreadable',
      toObject: () => ({ _id: uuid, type: ABILITY_TYPE, name: uuid }) };
  };
  actor.createEmbeddedDocuments = async (_, data) => data.map(raw => {
    assert.equal(raw._id, undefined);
    const item = { ...raw, id: String(actor.items.size), getFlag: (scope, key) => raw.flags[scope]?.[key] };
    actor.items.set(item.id, item);
    return item;
  });
  await changeResource(pool, 'naturalKi', 'Natural Ki');
  assert.equal(actor.items.size, 2);
  assert.equal(actor.items.get('1').name, 'Item.worldPower');
  const retry = () => changeResource(pool, 'naturalKi', 'Natural Ki', { grantOnly: true });
  for (state of ['wrong', 'unreadable']) { await retry(); assert.equal(actor.items.size, 2); }
  state = 'restored';
  await retry();
  await retry();
  assert.equal(actor.items.size, 3);
  assert.equal(actor.items.get('2').getFlag(MODULE_ID, 'resourceGrant').uuid, missing);
  assert.equal(pool.system.uses.maxFormula, '42');
});

test('native PF1 search, filtering and Play/Edit controls render independently of ownership', async () => {
  const { tab, sheet, actor, pool } = await renderFixture();
  const play = await tab('play');
  assert.match(play, /data-action="useItem"/);
  assert.match(play, /data-pps-action="power-level"/);
  assert.match(play, /data-pps-action="subtract"/);
  assert.match(play, /type="search"/);
  assert.match(play, /data-action="toggleFilter" data-category="power-systems"/);
  assert.doesNotMatch(play, /create-ability|browse-abilities|item-controls|configure"|editItem|deleteItem|dupeItem|data-pps-field/);
  const edit = await tab('edit');
  for (const control of ['create-ability', 'browse-abilities', 'configure', 'editItem', 'deleteItem', 'dupeItem']) assert.ok(edit.includes(control));
  assert.doesNotMatch(edit, /data-action="useItem"|data-pps-action="power-level"|data-pps-field/);
  assert.doesNotMatch(await tab('view'), /data-pps-action|data-pps-value|data-action="useItem"|item-controls/);
  sheet._filters.sections['power-systems'] = new Set(['empty']);
  assert.equal((await tab('play')).match(/data-power-category=/g).length, 1);
  sheet._filters.sections['power-systems'] = new Set(['unique']);
  assert.doesNotMatch(await tab('play'), /data-power-category="common"/);
  sheet._filters.sections['power-systems'].clear();
  actor.items.delete(pool.id);
  assert.doesNotMatch(await tab('play'), /data-pps-action="create-pool"/);
  assert.match(await tab('edit'), /data-pps-action="create-pool"/);
});

test('base and variant descriptions stay open with distinct headings in both modes', async () => {
  const { tab, actor, pool } = await renderFixture();
  pool.flags[MODULE_ID].resource = 'chrysos';
  for (const mode of ['edit', 'play']) {
    pool.flags[MODULE_ID].variant = '';
    const base = await tab(mode);
    assert.match(base, /<h4>Chrysos<\/h4><p>You gain a chrysos pool/);
    assert.doesNotMatch(base, /<details|<summary|Pool description|Variant text/);
    pool.flags[MODULE_ID].variant = 'Test';
    await actor.setFlag(MODULE_ID, 'description', '<p>Variant text</p>');
    const variant = await tab(mode);
    assert.match(variant, /<h4>Chrysos<\/h4>[\s\S]*<h4>Test<\/h4><p>Variant text<\/p>/);
    assert.doesNotMatch(variant, /<details|<summary|Pool description/);
  }
});

test('profile edits update the correct fields and stop when the parent returns to Play', async () => {
  const { profile, renderProfile, actor, pool } = await renderFixture();
  const markup = await renderProfile();
  assert.match(markup, /data-pps-field="resource"/);
  assert.match(markup, /data-action="addRule"/);
  assert.match(markup, /data-action="deletePool"/);
  const change = (ppsField, value) => profile._onChangeForm({}, { target: { dataset: { ppsField }, value } });
  await change('variant', 'Focused Ki');
  assert.match(await renderProfile(), /<prose-mirror/);
  await change('description', '<p>Variant text</p>');
  assert.equal(actor.getFlag(MODULE_ID, 'description'), '<p>Variant text</p>');
  await change('maximum', '13');
  assert.equal(pool.system.uses.maxFormula, '13');
  await change('ability', 'cha');
  profile.parent.mode = 'play';
  await change('ability', 'dex');
  assert.equal(pool.getFlag(MODULE_ID, 'ability'), 'cha');
  assert.equal(profile.isEditable, false);
});

test('external Power drops and stale edit actions respect mode while ordinary items and point edits work', async () => {
  const { sheet, actor, pool } = await renderFixture();
  class Base {
    _onDropItem(_, item) { return item; }
    _onCommitSpanTextInput() { return 'native'; }
    _onRender() {}
    _onClose() {}
  }
  pf1.applications.actor = { abstract: { BaseCharacterSheetPF: Base } };
  pf1.config.sheetSections = { combat: {} };
  registerActorTab();
  const wrapped = Object.assign(new Base(), {
    mode: 'play', isSafeEditable: true, actor, id: 'sheet', children: new Map(), element: { querySelector() {} },
  });
  const item = actor.items.get('example');
  assert.equal(wrapped._onDropItem({}, item), null);
  assert.equal(wrapped._onDropItem({}, { type: 'spell' }).type, 'spell');
  wrapped.mode = 'edit';
  assert.equal(wrapped._onDropItem({}, item), item);
  const input = id => ({ hasAttribute: attr => attr === 'data-pps-value', dataset: { for: 'item.' + id } });
  Math.clamp = (n, min, max) => Math.max(min, Math.min(n, max));
  await wrapped._onCommitSpanTextInput({}, input(pool.id), 3);
  assert.equal(pool.system.uses.value, 3);
  item.update = async update => { for (const [key, value] of Object.entries(update)) setProperty(item, key, value); };
  await wrapped._onCommitSpanTextInput({}, input(item.id), 5);
  assert.equal(item.system.cooldown.value, 3);
  let closed = false;
  wrapped.children.set('pps-profile-sheet', { item: pool, close: () => { closed = true; } });
  wrapped.mode = 'play';
  wrapped._onRender({ edit: false });
  assert.equal(closed, true);
});
