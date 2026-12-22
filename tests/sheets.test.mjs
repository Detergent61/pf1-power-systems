import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, access, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import vm from "node:vm";
import { createAbilitySheet } from "../scripts/ability.mjs";
import { FormulaRoll, savedPoolPresets } from "./helpers.mjs";
import { addIrisPreviewModifier } from './fixtures/legacy-nas-iris.mjs';

const root = new URL("../", import.meta.url);
let handlebars;
let english = {};
try {
  const code = await readFile(new URL(".references/handlebars.js", root), "utf8");
  const context = { module: { exports: {} }, exports: {} };
  vm.runInNewContext(code, context);
  handlebars = context.module.exports;
  english = JSON.parse(await readFile(new URL(".references/pf1/lang/en.json", root), "utf8"));
} catch { /* Optional test reference, excluded from the module archive. */ }

function compiler() {
  const hb = handlebars.create();
  const safe = value => new hb.SafeString(value);
  hb.registerHelper("localize", value => {
    const translated = String(value).split(".").reduce((data, key) => data?.[key], english) ?? value;
    assert.equal(typeof translated, "string", `Localization key ${value} is not a text label`);
    return translated;
  });
  hb.registerHelper("checked", value => value ? "checked" : "");
  hb.registerHelper("numberFormat", value => value >= 0 ? `+${value}` : `${value}`);
  hb.registerHelper("disabled", value => value ? "disabled" : "");
  hb.registerHelper("eq", (a, b) => a === b);
  hb.registerHelper('gt', (a, b) => a > b);
  hb.registerHelper("not", value => !value);
  hb.registerHelper("and", (...args) => args.slice(0, -1).every(Boolean));
  hb.registerHelper("or", (...args) => args.slice(0, -1).some(Boolean));
  hb.registerHelper('concat', (...args) => args.slice(0, -1).join(''));
  hb.registerHelper("editor", (value, options) => safe(`<div class="editor" data-edit="${options.hash.target}" data-button="${options.hash.button}"><div class="editor-content">${value ?? ""}</div></div>`));
  hb.registerHelper("selectOptions", (choices, options) => safe(Object.entries(choices ?? {}).map(([value, label]) =>
    `<option value="${hb.escapeExpression(value)}" ${value === options.hash.selected ? "selected" : ""}>${hb.escapeExpression(label)}</option>`).join("")));
  return hb;
}

async function registerNativePartials(hb, directory = ".references/pf1/public/templates") {
  for (const entry of await readdir(new URL(directory, root), { withFileTypes: true })) {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) await registerNativePartials(hb, path);
    else if (entry.name.endsWith(".hbs")) {
      hb.registerPartial(path.replace(".references/pf1/public/", "systems/pf1/"), await readFile(new URL(path, root), "utf8"));
    }
  }
}

async function abilityData(hb, { resource = 'Blood (Natural Ki)', passive = false, technique = 'Storm Style', cost = '2', actionCost = '', powerPool = 'naturalKi', poolVariant = 'Blood', category = 'unique', atWill = true, abilityType = 'su', awakening = '3rd', prerequisites = 'Natural Ki affinity; ' + 'The character must maintain a bond to the focus and fulfill all additional prerequisites. '.repeat(8), perAttack = false, presets = [], targets = 'One creature', savingThrow = 'Reflex half', rangeUnits = 'ft' } = {}) {
  globalThis.game = { settings: { get: () => [...(resource ? [{ id: 'fixture', name: resource, abilities: [] }] : []), ...presets] } };
  globalThis.pf1 = { dice: { RollPF: FormulaRoll }, applications: { item: { ItemSheetPF: class { async getData() { return this.data; } } } } };
  globalThis.renderTemplate = async (path, data) => hb.compile(await readFile(new URL(path.replace('modules/pf1-power-systems/', ''), root), 'utf8'))(data);
  globalThis.Handlebars = hb;
  globalThis.foundry ??= {};
  foundry.applications = { ux: { TextEditor: { implementation: { enrichHTML: async value => value.replace(/@UUID\[([^\]]+)\]\{([^}]+)\}/g, (_, uuid, label) => `<a class="content-link" data-uuid="${uuid}">${label}</a>`) } } } };
  const Sheet = createAbilitySheet();
  const sheet = new Sheet();
  const system = {
    awakening, technique, powerCategory: category, powerPool, powerPoolVariant: poolVariant, prerequisites,
    uses: { autoDeductChargesCost: cost }, cooldown: { atWill, value: 2, max: 3, per: 'day' },
    abilityType, classifications: ["offense", "control"],
    disabled: false, tag: "stormPalm", linkedEquipmentId: 'weapon', descriptors: { total: { size: 1 }, names: ['Fire'] }, description: { value: "<p>Release a surge of power through an open palm.</p>" },
    components: {
      verbal: { required: true, description: "A spoken invocation" }, somatic: { required: true, description: "An open-palm gesture" },
      material: { required: false, description: "" }, focus: { required: false, description: "" }, proximity: { required: true, description: "Within reach of the bonded focus" },
    },
  };
  sheet.item = { name: "Storm Palm", img: "", isOwner: true, system, personalPool: resource ? { name: resource, flags: { 'pf1-power-systems': { resource: 'fixture' } } } : null };
  sheet.item.defaultAction = { uses: { autoDeductChargesCost: actionCost, perAttack }, range: { units: rangeUnits } };
  sheet.item.actor = resource ? { items: [{ id: 'weapon', name: 'Bonded Blade', type: 'weapon', isPhysical: true }] } : null;
  sheet.item.linkedEquipment = sheet.item.actor?.items[0];
  sheet.data = {
    cssClass: "editable", item: sheet.item, system, rollData: { powers: { value: 3 }, action: { uses: { perAttack } } }, editable: true, owned: !!sheet.item.actor,
    config: {}, links: { list: [] }, defaultChargeFormula: cost, flags: {}, descriptors: { selected: { fire: 'Fire' } },
    labels: { abilityTypeLong: english.PF1.AbilityTypes[abilityType].Label, abilityType: english.PF1.AbilityTypes[abilityType].Short, activation: passive ? 'Passive' : "1 standard action", descriptors: 'Fire', range: rangeUnits === 'personal' ? 'Personal' : "30 ft.", targets, area: "10-foot burst", duration: "concentration, up to 2 rounds (D) (Non-consecutive)", savingThrow, save: 'DC 18' },
    descriptionHTML: { identified: system.description.value }, _editorState: { system: { description: { value: true } } },
  };
  return sheet.getData();
}

test("manifest includes required dependency and all runtime entry points", async () => {
  const manifest = JSON.parse(await readFile(new URL("module.json", root), "utf8"));
  assert.ok(manifest.relationships.requires.some(entry => entry.id === "oloringal-pf1"));
  assert.ok(manifest.documentTypes.Item.ability);
  for (const path of [...manifest.esmodules, ...manifest.styles, ...manifest.languages.map(entry => entry.path)]) {
    await access(new URL(path, root));
  }
  const language = JSON.parse(await readFile(new URL("lang/en.json", root), "utf8"));
  assert.equal(language["TYPES.Item.pf1-power-systems.ability"], "Power");
});

test("sheet templates compile with native PF1 partials and keep resource controls independent", { skip: !handlebars }, async () => {
  const hb = compiler();
  await registerNativePartials(hb);
  const template = hb.compile(await readFile(new URL("templates/ability.hbs", root), "utf8"));
  const html = template({
    cssClass: "editable", item: { name: "Storm Palm", img: "test.webp" }, system: { disabled: false, description: {}, components: {} },
    classifications: [{ key: "offense", label: "Offense", selected: true }],
    components: [{ key: "proximity", label: "Proximity", required: true, description: "Within reach" }],
    descriptionHTML: { identified: "<p>Ability rules</p>" }, showIdentified: true,
    config: {}, links: { list: [] }, labels: {}, defaultChargeFormula: "2", editable: true, owned: true,
    summary: { type: "Supernatural (Su)", function: "Active", components: "P (Within reach)" },
  });
  assert.match(html, /class="action-control add-action"/);
  assert.match(html, /data-edit="system.description.value"/);
  assert.match(html, /name="system.components.proximity.required" checked/);
  assert.match(html, /name="system.components.proximity.description" value="Within reach"/);
  assert.equal((html.match(/name="system.uses.autoDeductChargesCost"/g) ?? []).length, 1);
  assert.doesNotMatch(html, /name="system.uses.(?:per|value|maxFormula)"/);
  assert.match(html, /data-tab="details">Details</);
  assert.doesNotMatch(html, /Details &amp; Actions/);
  assert.doesNotMatch(html, /class="hint"/);
  assert.doesNotMatch(html, /name="system.function"/);
});

test('Mana Metamagic uses the native Power identifier instead of a grant checkbox', { skip: !handlebars }, async () => {
  const hb = compiler();
  await registerNativePartials(hb);
  const render = hb.compile(await readFile(new URL('templates/ability.hbs', root), 'utf8'));
  const data = await abilityData(hb);
  assert.doesNotMatch(render(data), /name="system.manaMetamagic"/);
  data.system.tag = 'metamagicMastery';
  assert.match(render(data), /name="system.tag"[^>]*placeholder="metamagicMastery"/);
});

test("ability description brief combines custom details with native action labels", { skip: !handlebars }, async () => {
  const data = await abilityData(compiler());
  assert.equal(data.summary.classifications, "Offense, Control");
  assert.match(data.topDescription, /Awakening<\/strong>&nbsp;3rd/);
  assert.match(data.topDescription, /Supernatural \(Su\)/);
  assert.match(data.topDescription, /S \(An open-palm gesture\)/);
  assert.match(data.topDescription, /P \(Within reach of the bonded focus\)/);
  assert.match(data.topDescription, /Saving Throw<\/strong>&nbsp;Reflex half/);
  assert.doesNotMatch(data.topDescription, /DC 18/);
  assert.match(data.topDescription, /Cost<\/strong>&nbsp;2 Blood<br>/);
  assert.doesNotMatch(data.topDescription, /resource points/);
  assert.doesNotMatch(data.topDescription, /\[object Object\]/);
  assert.doesNotMatch(data.topDescription, /Active\s+;/);
  assert.match(data.topDescription, /10-foot burst/);
  assert.match(data.topDescription, /concentration, up to 2 rounds \(D\) \(Non-consecutive\)/);
  assert.doesNotMatch(data.topDescription, /<strong>(?:Concentration|Dismissable)<\/strong>/);
  assert.match(data.topDescription, /Activation Time/);
  assert.match(data.topDescription, /Descriptors<\/strong>&nbsp;Fire/);
  assert.match(data.topDescription, /Technique<\/strong>&nbsp;Storm Style/);
  assert.equal(data.summary.powerPool, 'Natural Ki (Blood)');
  assert.match(data.topDescription, /Power Pool<\/strong>&nbsp;Natural Ki \(Blood\)<\/span>; <span class="pps-technique">/);
  assert.match(data.topDescription, /3rd<\/span>; <strong>Prerequisites/);
  assert.ok(data.topDescription.indexOf('Technique') < data.topDescription.indexOf('<strong>Type'));
  assert.doesNotMatch(data.topDescription, /\b(?:Common|Unique)\b/);
  const unowned = await abilityData(compiler(), { resource: '' });
  assert.match(unowned.topDescription, /Cost<\/strong>&nbsp;2 Blood<br>/);
  const passive = await abilityData(compiler(), { passive: true, technique: '' });
  assert.doesNotMatch(passive.topDescription, /Function|pps-technique/);
  assert.match(passive.topDescription, /Activation Time<\/strong>&nbsp;Passive/);
  const common = await abilityData(compiler(), { category: 'common' });
  assert.equal(common.isCommonPower, true);
  assert.equal(common.system.awakening, '3rd');
  assert.doesNotMatch(common.topDescription, /pps-awakening|<strong>Awakening<\/strong>/);
  assert.match(common.topDescription, /<strong>Prerequisites<\/strong>/);
  assert.doesNotMatch(common.topDescription, /<br>\s*; <strong>Prerequisites/);
});

test('power Targets and Saving Throw rows follow native spell header formatting and visibility', { skip: !handlebars }, async () => {
  const hb = compiler();
  const spellHeader = hb.compile(await readFile(new URL('.references/pf1/public/templates/items/headers/spell-header.hbs', root), 'utf8'));
  for (const options of [
    { targets: 'Up to 20 entities of 12 HD or fewer', savingThrow: 'Reflex half', rangeUnits: 'ft' },
    { targets: '', savingThrow: 'None', rangeUnits: 'ft' },
    { targets: 'You', savingThrow: 'None', rangeUnits: 'personal' },
  ]) {
    const data = await abilityData(hb, options);
    const native = spellHeader({ ...data, useDCandSR: options.rangeUnits !== 'personal' });
    const targets = html => html.match(/<strong>Targets<\/strong>&nbsp;[^<]*<br>/)?.[0];
    const save = html => html.match(/<strong>Saving Throw<\/strong>&nbsp;([^;<]*)/)?.[1].trim();
    assert.equal(targets(data.topDescription), targets(native), 'Target text and empty-field hiding match spells');
    assert.equal(save(data.topDescription), save(native), 'None and Personal-range visibility match spells');
    assert.doesNotMatch(data.topDescription, /DC 18/);
  }
});

test('power pool declarations support optional variants, renamed presets and independently stored powers', { skip: !handlebars }, async () => {
  const renamed = await abilityData(compiler(), {
    resource: '', powerPool: 'resource-psi', poolVariant: '  Dream  ', technique: '',
    presets: [{ id: 'resource-psi', name: 'Psionics', deleted: true, abilities: [] }],
  });
  assert.equal(renamed.summary.powerPool, 'Psionics (Dream)');
  assert.equal(renamed.powerPools['resource-psi'], 'Psionics');
  assert.match(renamed.topDescription, /Power Pool<\/strong>&nbsp;Psionics \(Dream\)<\/span><br>/);
  assert.match(renamed.topDescription, /Cost<\/strong>&nbsp;2 Dream<br>/);
  const noVariant = await abilityData(compiler(), { resource: 'Embers (Mana)', poolVariant: '' });
  assert.equal(noVariant.summary.powerPool, 'Natural Ki');
  assert.match(noVariant.topDescription, /Cost<\/strong>&nbsp;2 Natural Ki<br>/);
  assert.doesNotMatch(noVariant.topDescription, /Embers|Mana/);
  const unspecified = await abilityData(compiler(), { powerPool: '' });
  assert.equal(unspecified.summary.powerPool, '');
  assert.doesNotMatch(unspecified.topDescription, /pps-pool-definition/);
  assert.match(unspecified.topDescription, /Cost<\/strong>&nbsp;2<br>/);
  const unavailable = await abilityData(compiler(), { powerPool: 'unavailable-pool', poolVariant: '' });
  assert.equal(unavailable.powerPools['unavailable-pool'], 'unavailable-pool');
});

test('preview omits zero or empty costs while unresolved costs remain visible', { skip: !handlebars }, async () => {
  for (const cost of ['1 to 9', '4 or 6', '0 to 2', '1(+)', '10(-)']) {
    const data = await abilityData(compiler(), { cost, actionCost: '2' });
    assert.ok(data.topDescription.includes(`Cost</strong>&nbsp;${cost} Blood`));
  }
  const perAttack = await abilityData(compiler(), { cost: '1 to 9', perAttack: true });
  assert.ok(perAttack.topDescription.includes('Cost</strong>&nbsp;1 to 9 Blood (per attack)'));
  for (const cost of ['0', '', '0 + 0', '@powers.value - 3']) {
    const data = await abilityData(compiler(), { cost, actionCost: '2' });
    assert.doesNotMatch(data.topDescription, /<strong>Cost<\/strong>/);
    assert.match(data.topDescription, /Components/);
  }
  const invalid = await abilityData(compiler(), { cost: '@missing.cost' });
  assert.match(invalid.topDescription, /<strong>Cost<\/strong>/);
});

test('None awakening hides its preview and resolved costs preserve their editable formula', { skip: !handlebars }, async () => {
  const hb = compiler();
  const data = await abilityData(hb, { awakening: 'none', cost: '@powers.value', actionCost: '2', prerequisites: '5th Level, @UUID[Item.feat]{Reaping Style}' });
  assert.equal(data.summary.awakening, '');
  assert.doesNotMatch(data.topDescription, /pps-awakening|<strong>Awakening/);
  assert.match(data.topDescription, /Cost<\/strong>&nbsp;3 Blood/);
  assert.equal(data.powerCostFormula, '@powers.value');
  assert.equal(data.system.uses.autoDeductChargesCost, '@powers.value');
  assert.match(data.prerequisitesHTML, /content-link.*Reaping Style/);
  assert.doesNotMatch(data.prerequisitesHTML, /@UUID/);
  assert.match(data.topDescription, /content-link.*Reaping Style/);
  assert.doesNotMatch(data.topDescription, /@UUID/);
  await registerNativePartials(hb);
  const html = hb.compile(await readFile(new URL('templates/ability.hbs', root), 'utf8'))(data);
  assert.match(html, /name="system.uses.autoDeductChargesCost" value="@powers.value"/);
  assert.match(html, /name="system.prerequisites"[^>]*hidden>5th Level, @UUID/);
  assert.match(html, /pps-prerequisites-display.*content-link/);
});



let chromium;
let nativeCSS;
try {
  const require = createRequire(import.meta.url);
  ({ chromium } = require(process.env.PPS_PLAYWRIGHT_PATH ?? join(dirname(process.execPath), "..", "node_modules", "playwright")));
} catch { /* The browser check can use a locally supplied Playwright install. */ }
try { nativeCSS = await readFile(new URL('.references/pf1-release.css', root), 'utf8'); }
catch { /* Released stylesheet is an optional visual-test reference. */ }

const baseStyles = `
  :root { --font-size-11:11px; --font-size-12:12px; --font-size-13:13px; --font-size-14:14px; --font-size-16:16px; --font-size-20:20px; --font-size-24:24px; --font-size-28:28px; --font-size-32:32px; --color-border-dark-3:#666; --color-border-light-secondary:#aaa; --color-text-dark-primary:#191813; --color-text-light-highlight:#eee; }
  * { box-sizing:border-box; } body { margin:0; padding:8px; font-family:Arial,sans-serif; font-size:13px; background:#e5e1d4; color:#191813; }
  #outer { width:100%; height:820px; } .window-content { height:100%; }
  .flexrow { display:flex; flex-flow:row wrap; align-items:center; } .flexcol { display:flex; flex-flow:column nowrap; }
  .flexrow > *, .flexcol > * { flex:1; } .tab { display:none; } .hidden { display:none !important; }
  a, button { cursor:pointer; } button { width:100%; } h3,h4,h5 { margin:0; }
  input,select,button { font:inherit; height:26px; padding:1px 3px; } textarea { font:inherit; padding:3px; } input[type=checkbox] { height:14px; width:14px; }
  .form-group { display:flex; flex-flow:row wrap; align-items:center; margin:3px 0; }
  .form-group > label { flex:2; } .form-group > .form-fields { flex:3; } .form-fields { display:flex; align-items:center; }
  .form-fields > * { flex:1; } .form-group.stacked > label { flex:1; } .form-group.stacked { justify-content:flex-start; }
  .tab .editor { min-height:150px; }
  .fa-solid { display:inline-block; min-width:1em; min-height:1em; font-style:normal; }
  .fa-cogs:before { content:'⚙'; } .fa-plus:before { content:'+'; } .fa-minus:before { content:'−'; }
  .fa-edit:before { content:'✎'; } .fa-trash:before { content:'×'; } .fa-dice-d20:before { content:'◆'; }
  .fa-link-slash:before { content:'×'; }
  .fa-arrow-up:before { content:'↑'; } .fa-arrow-down:before { content:'↓'; }
  .fa-toggle-on:before { content:'●'; } .fa-battery-full:before { content:'▣'; }
`;

async function addSheetStyles(page) {
  await page.addStyleTag({ content: baseStyles });
  await page.addStyleTag({ content: nativeCSS });
  await page.addStyleTag({ content: await readFile(new URL("styles/power-systems.css", root), "utf8") });
}

// Render PF1's published markup with its stylesheet, without module overrides.
async function nativeSheetFrame(page, html) {
  const handle = await page.evaluateHandle(({ html, styles }) => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:-2000px;top:0;width:800px;height:840px;border:0';
    document.body.append(frame);
    frame.contentDocument.open();
    frame.contentDocument.write(`<html><head><style>${styles}</style></head><body>${html}</body></html>`);
    frame.contentDocument.close();
    frame.contentDocument.querySelector('.tab.details')?.classList.add('active');
    return frame;
  }, { html, styles: `${baseStyles}\n${nativeCSS}` });
  return handle.asElement().contentFrame();
}

async function moduleUrl(path) {
  let source = await readFile(new URL(path, root), "utf8");
  for (const match of [...source.matchAll(/from (["'])(\.\/.+?)\1/g)]) {
    const dependency = new URL(match[2], new URL(path, root));
    source = source.replace(match[2], await moduleUrl(dependency.href));
  }
  source += `\n//# sourceURL=pps-test-${new URL(path, root).pathname.split('/').at(-1)}\n`;
  return `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
}

const metamagicBrowsers = process.env.PPS_METAMAGIC_BROWSER
  ? [{ name: 'custom browser', options: { executablePath: process.env.PPS_METAMAGIC_BROWSER } }]
  : [{ name: 'Edge', options: { channel: 'msedge' } }];
if (!process.env.PPS_METAMAGIC_BROWSER && process.env.LOCALAPPDATA) {
  try {
    const directory = join(process.env.LOCALAPPDATA, 'Programs', 'Opera GX');
    const versions = (await readdir(directory, { withFileTypes: true })).filter(entry => entry.isDirectory() && /^\d+(?:\.\d+){3}$/.test(entry.name))
      .map(entry => entry.name).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    if (versions.length) {
      const executablePath = join(directory, versions[0], 'opera.exe');
      await access(executablePath);
      metamagicBrowsers.push({ name: 'Opera GX', options: { executablePath } });
    }
  } catch { /* Opera coverage is optional on machines without an installed copy. */ }
}

for (const browserCase of metamagicBrowsers) test(`mana metamagic dialog keeps costs, parameters and selections aligned in native PF1 controls (${browserCase.name})`, { skip: !handlebars || !chromium || !nativeCSS, timeout: 180000 }, async () => {
  const hb = compiler();
  const render = hb.compile(await readFile(new URL('templates/mana-metamagic.hbs', root), 'utf8'));
  const url = await moduleUrl('scripts/mana-metamagic.mjs');
  const dialogSource = (await readFile(new URL('.references/pf1/module/applications/attack-dialog.mjs', root), 'utf8')).replace(/^import [\s\S]*?;\r?$/gm, '');
  const nativeDialogUrl = `data:text/javascript;base64,${Buffer.from(dialogSource + '\n//# sourceURL=pf1-native-metamagic-dialog-test.mjs').toString('base64')}`;
  const flagsUrl = await moduleUrl('.references/nas301/src/features/automation/utils/attackDialogFlags.js');
  const wayangSource = (await readFile(new URL('.references/nas301/src/features/automation/metamagic/traits/wayangSpellhunter.js', root), 'utf8')).replace(/^import [\s\S]*?;\r?$/gm, '');
  const dictionarySource = await readFile(new URL('.references/nas301/src/features/automation/utils/itemDictionarySelection.js', root), 'utf8');
  const wayangUrl = `data:text/javascript;base64,${Buffer.from('const resolveEnglishName = async name => name;\n' + dictionarySource + wayangSource).toString('base64')}`;
  const modifierUrls = await Promise.all(['traits/standaloneTraits.js', 'feats/standaloneFeats.js', 'feats/damnationFeats.js', 'classes/sorcerer/sorcerer.js'].map(async path => {
    const source = (await readFile(new URL(`.references/nas301/src/features/automation/metamagic/${path}`, root), 'utf8')).replace(/^import [\s\S]*?;\r?$/gm, '');
    return `data:text/javascript;base64,${Buffer.from('const MODULE = { ID: "nevelas-automation-suite" }, resolveEnglishName = async name => name, getRacialSpellLikeTraitSources = async () => [], isDurationEligibleForExtendSpell = () => true, contextHasSavingThrow = () => false, resolveFeatSaveDcBase = () => 0;\n' + dictionarySource + source).toString('base64')}`;
  }));
  const nasSource = addIrisPreviewModifier(await readFile(new URL('.references/nas301/src/features/automation/utils/attackDialogControls.js', root), 'utf8')).replace(/^import [\s\S]*?;\r?$/gm, '');
  const nasUiUrl = `data:text/javascript;base64,${Buffer.from('const { MODULE, getFlagsContainer, resolveMetamagicNameFromDatabase, getPreparedVariantDialogState, ExtendSpellDef, WAYANG_SPELLHUNTER_ID, getWayangSpellhunterSlotAdjustment, TRANSMUTER_OF_KORADA_ID, elementFromHtmlLike } = globalThis.nasUiDependencies;\n' + nasSource + '\nexport { renderMetamagicControls, updateMetamagicCheckboxOptions, getAvailableMetamagicSources, renderTraitModifierControls, DialogStateTracker, getReachSpellStepChoices, promptReachSpellSteps, getHeightenSpellLevelChoices, promptHeightenSpellLevel };\n//# sourceURL=nas301-metamagic-controls-test.js').toString('base64')}`;
  const browser = await chromium.launch({ ...browserCase.options, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 650, height: 650 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent('<section class="pf1 dialog attack-dialog" style="width:440px"><form><div class="form-group"><button type="submit">Cast</button></div></form></section>');
    await addSheetStyles(page);
    await page.exposeFunction('compileMana', data => render(data));
    await page.evaluate(async ({ url, nativeDialogUrl, wayangUrl, modifierUrls }) => {
      // Bound runaway deliveries so this regression fails instead of hanging Chromium.
      const NativeObserver = MutationObserver;
      globalThis.manaObservation = { peak: 0, overflows: [] };
      globalThis.MutationObserver = class extends NativeObserver {
        constructor(callback) {
          let burst = 0, scheduled = false;
          super((records, observer) => {
            if (!scheduled) {
              scheduled = true;
              setTimeout(() => { burst = 0; scheduled = false; }, 0);
            }
            manaObservation.peak = Math.max(manaObservation.peak, ++burst);
            if (burst > 100) {
              manaObservation.overflows.push(records.slice(0, 4).map(record => record.target.outerHTML?.slice(0, 180)));
              observer.disconnect();
              return;
            }
            callback(records, observer);
          });
        }
      };
      globalThis.game = { modules: new Map(), settings: { get: () => true }, i18n: { localize: key => key, format: (key, data) => `${key}: ${data.value ?? data.level ?? data.steps ?? ''}` } };
      globalThis.parameterDialogs = [];
      globalThis.Dialog = class {
        constructor(data) { this.data = data; }
        close() { this.element?.remove(); this.data.close?.(); }
        render() {
          const root = document.createElement('section');
          this.element = root;
          root.className = 'pf1 dialog parameter-dialog';
          root.innerHTML = `<h3>${this.data.title}</h3>${this.data.content}<footer></footer>`;
          const form = root.querySelector('form');
          parameterDialogs.push({ title: this.data.title, heading: form.querySelector('p')?.textContent,
            label: form.querySelector('label')?.textContent, choices: [...form.querySelectorAll('option')].map(option => [option.value, option.textContent]),
            buttons: Object.values(this.data.buttons).map(button => button.label), default: this.data.default });
          for (const [key, config] of Object.entries(this.data.buttons)) {
            const button = document.createElement('button'); button.type = 'button'; button.dataset.button = key; button.textContent = config.label;
            button.addEventListener('click', () => {
              config.callback({ find: selector => ({ val: () => root.querySelector(selector).value }) });
              root.remove(); this.data.close?.();
            });
            root.querySelector('footer').append(button);
          }
          document.body.append(root);
          return this;
        }
      };
      globalThis.foundry = { utils: { deepClone: value => structuredClone(value) } };
      globalThis.renderTemplate = (_path, data) => compileMana(data);
      const pool = { type: 'feat', system: { subType: 'misc' }, flags: { 'pf1-power-systems': { pool: true, resource: 'mana' } } };
      const grant = { type: 'pf1-power-systems.ability', isActive: true, system: { tag: 'metamagicMastery' } };
      const known = { type: 'feat', subType: 'feat', name: 'Quicken Spell', system: {} };
      const items = [pool, grant, known, { type: 'feat', system: { tag: 'azraelsIris' } }];
      Object.defineProperty(items, 'size', { get() { return this.length; } });
      const spell = { type: 'spell', id: 'fireball', uuid: 'Actor.test.Item.fireball', name: 'Fireball', system: { level: 3 } };
      items.push(spell, { type: 'feat', subType: 'trait', name: 'Wayang Spellhunter (Minata)',
        system: { flags: { dictionary: { WSSelectedSpellName: 'Fireball' } } } });
      for (const name of ['Martyred Bloodline', 'Retribution', 'Astral Bloodline', 'Timeless Soul']) items.push({ type: 'feat', subType: 'classFeat', name, system: {} });
      spell.spellbook = { class: 'sorcerer' };
      globalThis.dialog = { actionUse: { item: spell, action: { item: spell, range: { units: 'close' } },
        actor: { items, classes: { sorcerer: { level: 20 } } }, shared: { rollData: { sl: 3 } } }, resized: 0, setPosition() { this.resized++; } };
      spell.actor = dialog.actionUse.actor;
      const definitions = ['quickenSpell', 'extendSpell', 'heightenSpell', 'reachSpell'].map(key => ({ key, name: key[0].toUpperCase() + key.slice(1).replace('Spell', ' Spell') }));
      const wayang = await import(wayangUrl);
      globalThis.api = { definitions, supportsAzraelsIris: true, eligible: () => true, wayang, pricing: Object.assign({}, wayang, ...await Promise.all(modifierUrls.map(url => import(url)))) };
      const powers = await import(url);
      globalThis.renderMana = powers.renderManaMetamagic;
      globalThis.refreshNasDialogs = () => powers.refreshNasMetamagicDialogs(api);
      await renderMana(dialog, document.querySelector('form'), api);
      globalThis.Application = class { activateListeners() {} };
      const { AttackDialog } = await import(nativeDialogUrl);
      globalThis.pf1 = { applications: { AttackDialog } };
      Object.setPrototypeOf(dialog, AttackDialog.prototype);
      dialog.object = dialog.actionUse.action;
      dialog.flags = {}; dialog.attributes = {}; dialog.renders = 0;
      dialog.render = () => { dialog.renders++; };
      const jq = element => ({ 0: element,
        find(selector) { const nodes = element.querySelectorAll(selector); return { on(type, callback) { nodes.forEach(node => node.addEventListener(type, callback)); } }; },
        on(type, callback) { element.addEventListener(type, callback); },
      });
      globalThis.bindPF1MetamagicDialog = () => {
        const form = document.querySelector('form');
        if (!form.querySelector('[name="rollMode"]')) form.insertAdjacentHTML('afterbegin', '<div class="form-group"><select name="rollMode" aria-label="Native roll mode"><option value="publicroll">Public</option><option value="gmroll">Private</option></select></div>');
        form.querySelector('.flags').insertAdjacentHTML('beforeend', '<label class="checkbox"><input type="checkbox" name="flanking">Flanking</label>');
        dialog.element = jq(form);
        AttackDialog.prototype.activateListeners.call(dialog, dialog.element);
      };
      bindPF1MetamagicDialog();
    }, { url, nativeDialogUrl, wayangUrl, modifierUrls });
    const initialObservation = await page.evaluate(() => new Promise(resolve => setTimeout(() => resolve(manaObservation), 0)));
    assert.deepEqual(initialObservation.overflows, [], `Opening a spell must settle: ${JSON.stringify(initialObservation)}`);
    const panel = page.locator('.pps-mana-metamagic');
    const dropdown = page.locator('.pps-metamagic-fallback');
    const fallbackToggle = page.locator('[name="pps.manaMetamagicEnabled"]');
    assert.equal(await fallbackToggle.count(), 1, 'Mana-only actors get a Metamagic checkbox before NAS supplies any sources');
    assert.equal(await fallbackToggle.isChecked(), false);
    assert.equal(await dropdown.isVisible(), false);
    await fallbackToggle.click();
    assert.equal(await fallbackToggle.isChecked(), true);
    assert.equal(await dropdown.isVisible(), true);
    assert.equal(await page.evaluate(() => dialog.renders), 0, 'The fallback checkbox bypasses PF1 flag rerenders');
    assert.equal(await dropdown.getAttribute('open'), null);
    await dropdown.locator('summary').click();
    assert.ok(await page.evaluate(() => dialog.resized > 0));
    assert.equal(await panel.locator('.pps-metamagic-rows').evaluate(element => getComputedStyle(element).maxHeight), '160px', 'Use NASs native list height');
    assert.equal(await panel.locator('[data-mana-feature-group] > strong').innerText(), 'NAS.metamagic.preview.modifiersTitle');
    assert.equal(await panel.locator('[data-mana-feature-group]').evaluate(group => {
      const labels = [...group.querySelectorAll('label')];
      return labels.length >= 2 && labels[0].getBoundingClientRect().top === labels[1].getBoundingClientRect().top;
    }), true, 'Mana-only modifiers use the same compact wrapping row');
    const quicken = panel.locator('[data-mana-key="quickenSpell"]');
    assert.equal(await quicken.locator('[data-mana-resource]').inputValue(), 'mana');
    assert.equal(await quicken.locator('[data-mana-label]').innerText(), 'Mana');
    assert.equal(await quicken.locator('.pps-metamagic-known').innerText(), '(Feat)');
    assert.equal(await panel.locator('[data-mana-key="extendSpell"] .pps-metamagic-known').count(), 0);
    await quicken.locator('[data-mana-selected]').click();
    assert.equal(await quicken.locator('[data-mana-selected]').isChecked(), true);
    await quicken.locator('[data-mana-selected]').click();
    assert.equal(await quicken.locator('[data-mana-selected]').isChecked(), false);
    await quicken.locator('[data-mana-selected]').click();
    assert.equal(await quicken.locator('[data-mana-selected]').isChecked(), true);
    const heighten = panel.locator('[data-mana-key="heightenSpell"]');
    await heighten.locator('[data-mana-selected]').click();
    const prompt = page.locator('.parameter-dialog');
    assert.equal(JSON.parse(await panel.locator('[name="pps.manaMetamagic"]').inputValue()).some(entry => entry.key === 'heightenSpell'), false, 'Unconfirmed parameters are not committed');
    assert.equal(await page.locator('form').first().locator('button[type="submit"]').isDisabled(), true, 'Finish the parameter dialog before casting');
    assert.equal(await page.evaluate(() => document.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))), false);
    assert.deepEqual(await prompt.locator('[name="heightenLevel"] option').evaluateAll(options => options.map(option => option.value)), ['4', '5', '6', '7', '8', '9']);
    await prompt.locator('[data-button="cancel"]').click();
    assert.equal(await heighten.locator('[data-mana-selected]').isChecked(), false, 'Cancel clears the feat like NAS');
    assert.equal(await page.locator('form').first().locator('button[type="submit"]').isDisabled(), false, 'Cancel restores casting');
    await heighten.locator('[data-mana-selected]').click();
    await prompt.locator('[name="heightenLevel"]').selectOption('8');
    await prompt.locator('[data-button="ok"]').click();
    const heightenPrompt = await page.evaluate(() => parameterDialogs.at(-1));
    const reach = panel.locator('[data-mana-key="reachSpell"]');
    await reach.locator('[data-mana-selected]').click();
    assert.deepEqual(await prompt.locator('[name="reachSteps"] option').allTextContents(), ['Close → Medium', 'Close → Long']);
    await prompt.locator('[name="reachSteps"]').selectOption('2');
    await prompt.locator('[data-button="ok"]').click();
    const reachPrompt = await page.evaluate(() => parameterDialogs.at(-1));
    assert.match(await panel.locator('[data-mana-options-summary]').innerText(), /heightenDetail: 8.*reachDetail: 2/);
    assert.equal(await panel.locator('select').count(), 0, 'Parameter dropdowns use NAS-style dialogs');
    assert.equal(await page.locator('[data-mana-total]').innerText(), '9');
    assert.match(await panel.locator('[data-mana-selected-summary]').innerText(), /Quicken Spell, Heighten Spell, Reach Spell/);
    await panel.locator('[data-mana-feature="retribution"]').check();
    await page.waitForFunction(() => document.querySelector('[data-mana-total]').textContent === '8');
    assert.equal(JSON.parse(await panel.locator('[name="pps.manaMetamagicFeatures"]').inputValue()).retribution, true);
    assert.equal(await reach.locator('[data-mana-label]').innerText(), 'Mana');
    await panel.locator('[data-mana-feature="retribution"]').uncheck();
    await page.waitForFunction(() => document.querySelector('[data-mana-total]').textContent === '9');
    assert.equal(await page.evaluate(() => dialog.renders), 0, 'Metamagic controls must bypass native flag/select rerenders');
    await page.locator('[aria-label="Native roll mode"]').selectOption('gmroll');
    await page.locator('[name="flanking"]').click();
    assert.equal(await page.evaluate(() => dialog.renders), 2, 'Unrelated PF1 controls retain their normal handlers');
    assert.equal(await page.evaluate(() => dialog.attributes.rollMode), 'gmroll');
    assert.equal(await page.evaluate(() => dialog.flags.flanking), true);
    await page.evaluate(() => { dialog.renders = 0; });
    assert.deepEqual(JSON.parse(await panel.locator('[name="pps.manaMetamagic"]').inputValue()), [
      { key: 'quickenSpell' }, { key: 'heightenSpell', parameter: 8 }, { key: 'reachSpell', parameter: 2 },
    ]);
    await fallbackToggle.click();
    assert.equal(await fallbackToggle.isChecked(), false);
    assert.equal(await dropdown.isVisible(), false);
    assert.equal(await panel.locator('[name="pps.manaMetamagic"]').inputValue(), '[]');
    await fallbackToggle.click();
    assert.equal(await page.locator('[data-mana-total]').innerText(), '9');
    const bounds = await panel.evaluate(element => {
      const fields = [...element.querySelectorAll('select')].map(field => field.getBoundingClientRect());
      return fields.every(field => field.right <= element.getBoundingClientRect().right && field.width > 0);
    });
    assert.equal(bounds, true);
    await fallbackToggle.click();
    await page.evaluate(async () => {
      await renderMana(dialog, document.querySelector('form'), api);
      document.querySelector('.pps-metamagic-toggle').remove();
      document.querySelector('.pps-metamagic-fallback').remove();
      await renderMana(dialog, document.querySelector('form'), api);
    });
    assert.equal(await fallbackToggle.isChecked(), false, 'Disabling mana-only metamagic survives a dialog refresh');
    assert.equal(await dropdown.isVisible(), false);
    await fallbackToggle.click();
    assert.equal(await panel.count(), 1);
    assert.equal(await quicken.locator('[data-mana-selected]').isChecked(), true);
    assert.equal(await page.evaluate(() => dialog._ppsManaMetamagic.find(entry => entry.key === 'heightenSpell').parameter), 8);
    assert.notEqual(await dropdown.getAttribute('open'), null);
    // Exercise NAS's actual renderer after its asynchronous source lookup finishes.
    await page.evaluate(async ({ flagsUrl, nasUiUrl }) => {
      dialog.appId = 1;
      globalThis.ui = { windows: { 1: dialog } };
      game.i18n.format = (key, data) => `${key}: ${data.value ?? data.level ?? data.steps ?? ''}`;
      globalThis.nasUiDependencies = { MODULE: { ID: 'nevelas-automation-suite' },
        ...(await import(flagsUrl)), resolveMetamagicNameFromDatabase: name => name,
        getPreparedVariantDialogState: () => ({ active: false }), ExtendSpellDef: { name: 'Extend Spell' },
        ...api.wayang, TRANSMUTER_OF_KORADA_ID: 'transmuterOfKorada',
        selectedSpellMatchesActionItem: () => false, elementFromHtmlLike: html => html instanceof Element ? html : html?.[0] };
      const { renderMetamagicControls, getAvailableMetamagicSources, addGrappleCheckbox, renderTraitModifierControls, DialogStateTracker } = await import(nasUiUrl);
      globalThis.nativeParameterDialogs = await import(nasUiUrl);
      globalThis.renderWayangControls = async () => {
        const source = await api.wayang.getWayangSpellhunterSource(dialog.actionUse.actor, dialog.actionUse.item);
        DialogStateTracker.set(dialog.appId, 'wayangSpellhunterPreviewSource', source);
        renderTraitModifierControls(dialog, document.querySelector('form'), [source]);
      };
      globalThis.nasRecognizedSources = (await getAvailableMetamagicSources(dialog.actionUse.actor)).length;
      dialog.action.hasAttack = true;
      globalThis.renderGrapple = () => addGrappleCheckbox(dialog, document.querySelector('form'));
      globalThis.metamagicIsLast = () => {
        const form = document.querySelector('form');
        const meta = form.querySelector('[name="metamagic"], [name="pps.manaMetamagicEnabled"]').closest('label').getBoundingClientRect();
        return [...form.querySelectorAll('.flags > label.checkbox')].filter(label => !label.querySelector('[name="metamagic"], [name="pps.manaMetamagicEnabled"]')).every(label => {
          const rect = label.getBoundingClientRect();
          return meta.top > rect.top + 1 || (Math.abs(meta.top - rect.top) < 1 && meta.left >= rect.right - 1);
        });
      };
      renderGrapple();
      globalThis.fallbackMetamagicLast = metamagicIsLast();
      globalThis.nativeMetamagicSources = [
        { type: 'feat', metaName: 'Quicken Spell', label: 'Quicken Spell', item: { uuid: 'Item.quicken' } },
        { type: 'feat', metaName: 'Extend Spell', label: 'Extend Spell', item: { uuid: 'Item.extend' } },
      ];
      globalThis.nativeFeatureSources = await api.pricing.getSorcererMetamagicFeatureSources(dialog.actionUse.actor, dialog.actionUse.item);
      globalThis.renderNativeMetamagic = () => renderMetamagicControls(dialog, document.querySelector('form'), nativeMetamagicSources,
        { actor: dialog.actionUse.actor, classFeatureSources: nativeFeatureSources, baseSpellLevel: 3, baseSaveDc: 17, preparedVariantState: { active: false } });
      globalThis.refreshNativeSources = () => nativeParameterDialogs.updateMetamagicCheckboxOptions(dialog,
        document.querySelector('.metamagic-options'), document.querySelector('[name="metamagicNames"]'), document.querySelector('[name="metamagicOptions"]'), nativeMetamagicSources,
        { actor: dialog.actionUse.actor, featureSources: nativeFeatureSources, baseSpellLevel: 3, baseSaveDc: 17,
          form: document.querySelector('form'), infoContainer: document.querySelector('.nas-metamagic-info'),
          featureContainer: document.querySelector('.nas-metamagic-features'), metamagicToggleInput: document.querySelector('[name="metamagic"]'), preparedVariantState: { active: false } });
      renderNativeMetamagic();
    }, { flagsUrl, nasUiUrl });
    await page.evaluate(() => { globalThis.nativeHeightenResult = nativeParameterDialogs.promptHeightenSpellLevel(nativeParameterDialogs.getHeightenSpellLevelChoices(3), 3); });
    assert.deepEqual(await page.evaluate(() => parameterDialogs.at(-1)), heightenPrompt, 'Mana Heighten matches the actual NAS selector');
    await prompt.locator('[data-button="cancel"]').click();
    assert.equal(await page.evaluate(() => nativeHeightenResult), null);
    await page.evaluate(() => { globalThis.nativeReachResult = nativeParameterDialogs.promptReachSpellSteps(nativeParameterDialogs.getReachSpellStepChoices('close')); });
    assert.deepEqual(await page.evaluate(() => parameterDialogs.at(-1)), reachPrompt, 'Mana Reach matches the actual NAS selector');
    await prompt.locator('[data-button="cancel"]').click();
    assert.equal(await page.evaluate(() => nativeReachResult), null);
    assert.equal(await page.evaluate(() => nasRecognizedSources), 0, 'NAS can recognize no regular sources while the Mana grant still supplies its checkbox');
    assert.equal(await page.evaluate(() => fallbackMetamagicLast), true, 'The fallback Metamagic checkbox follows late-added Grapple');
    await page.waitForFunction(() => document.querySelector('.pps-metamagic-combined .pps-mana-metamagic'));
    assert.equal(await page.locator('.pps-metamagic-fallback').count(), 0);
    assert.equal(await page.locator('.pps-metamagic-toggle').count(), 0, 'Native NAS controls replace the fallback checkbox');
    assert.equal(await page.locator('details').count(), 1);
    assert.equal(await page.locator('[name="metamagic"]').isChecked(), true);
    assert.equal(await page.locator('.nas-metamagic-features input[data-feature-id="timelessSoul"]').isVisible(), true, 'Timeless Soul is available for Mana Quicken');
    assert.equal(await page.locator('.nas-metamagic-features input[data-feature-id="timelessSoul"]').isEnabled(), true);
    assert.equal(await panel.locator('[data-mana-feature="retribution"]').isVisible(), false, 'The native reduction checkbox replaces the fallback');
    assert.equal(await panel.locator('[data-mana-feature-group]').isVisible(), false, 'Replaced fallback controls leave no empty form row');
    await page.evaluate(() => {
      document.querySelector('[name="grapple"]').closest('label').remove();
      renderGrapple();
    });
    assert.equal(await page.evaluate(() => metamagicIsLast()), true, 'Native Metamagic remains last when Grapple is added after it');
    assert.equal(await page.locator('[data-mana-total]').innerText(), '9');
    const extend = panel.locator('[data-mana-key="extendSpell"]');
    assert.equal(await extend.locator('[data-mana-resource]').inputValue(), 'nas:0');
    await extend.locator('[data-mana-selected]').click();
    assert.deepEqual(JSON.parse(await page.locator('[name="metamagicNames"]').inputValue()), ['Extend Spell']);
    assert.equal(await page.locator('[data-mana-total]').innerText(), '9');
    assert.match(await page.locator('.nas-metamagic-info').innerText(), /Extend Spell, Quicken Spell, Heighten Spell, Reach Spell/);
    await page.evaluate(() => renderWayangControls());
    const wayang = page.locator('[data-trait-id="wayangSpellhunterMinata"]');
    assert.equal(await wayang.evaluate(input => !!input.closest('.nas-metamagic-features')), true, 'Wayang belongs with the metamagic modifiers');
    await wayang.check();
    await page.waitForFunction(() => document.querySelector('[data-mana-total]').textContent === '8');
    assert.match(await page.locator('.nas-metamagic-info').innerText(), /requiredSlotLevel: 3/);
    assert.match(await page.locator('.nas-metamagic-info').innerText(), /Extend Spell, Quicken Spell, Heighten Spell, Reach Spell/);
    await wayang.uncheck();
    await page.waitForFunction(() => document.querySelector('[data-mana-total]').textContent === '9');
    const nativeRetribution = page.locator('.nas-metamagic-features input[data-feature-id="retribution"]');
    await nativeRetribution.check();
    await page.waitForFunction(() => document.querySelector('[data-mana-total]').textContent === '8');
    assert.match(await page.locator('.nas-metamagic-info').innerText(), /requiredSlotLevel: 3/);
    assert.equal(await panel.locator('[name="pps.manaMetamagicFeatures"]').inputValue(), '{}');
    await nativeRetribution.uncheck();
    await page.waitForFunction(() => document.querySelector('[data-mana-total]').textContent === '9');
    assert.equal(await page.evaluate(() => dialog._ppsManaFeatures.retribution), false, 'Native reduction choices survive asynchronous control replacement');
    await quicken.locator('[data-mana-pay="nas:0"]').click();
    assert.deepEqual(JSON.parse(await page.locator('[name="metamagicNames"]').inputValue()), ['Extend Spell', 'Quicken Spell']);
    assert.match(await page.locator('.nas-metamagic-info').innerText(), /requiredSlotLevel: 7/);
    const nativeTimeless = page.locator('.nas-metamagic-features input[data-feature-id="timelessSoul"]');
    await nativeTimeless.uncheck();
    assert.match(await page.locator('.nas-metamagic-info').innerText(), /requiredSlotLevel: 8/);
    await nativeTimeless.check();
    assert.match(await page.locator('.nas-metamagic-info').innerText(), /requiredSlotLevel: 7/);
    assert.equal(await page.locator('[data-mana-total]').innerText(), '7');
    await quicken.locator('[data-mana-pay="mana"]').click();
    assert.deepEqual(JSON.parse(await page.locator('[name="metamagicNames"]').inputValue()), ['Extend Spell']);
    assert.equal(await page.locator('[data-mana-total]').innerText(), '9');
    assert.equal(await quicken.locator('[data-mana-pay="mana"]').isChecked(), true);
    assert.equal(await quicken.locator('[data-mana-pay="nas:0"]').isChecked(), false);
    await quicken.locator('[data-mana-selected]').click();
    assert.equal(await quicken.locator('[data-mana-selected]').isChecked(), false);
    assert.equal(await page.locator('[data-mana-total]').innerText(), '7');
    await quicken.locator('[data-mana-pay="nas:0"]').click();
    await quicken.locator('[data-mana-selected]').click();
    assert.deepEqual(JSON.parse(await page.locator('[name="metamagicNames"]').inputValue()), ['Extend Spell', 'Quicken Spell']);
    await quicken.locator('[data-mana-pay="mana"]').click();
    assert.equal(await page.evaluate(() => dialog.renders), 0);
    await page.locator('[name="metamagic"]').uncheck();
    assert.equal(await page.locator('[name="metamagicNames"]').inputValue(), '');
    assert.equal(await panel.locator('[name="pps.manaMetamagic"]').inputValue(), '[]');
    await page.locator('[name="metamagic"]').check();
    assert.equal(await page.locator('[data-mana-total]').innerText(), '9');
    assert.deepEqual(JSON.parse(await page.locator('[name="metamagicNames"]').inputValue()), ['Extend Spell']);
    assert.equal(await page.locator('.nas-metamagic-info [data-mana-summary]').count(), 1);
    assert.match(await page.locator('[data-mana-summary]').evaluate(element => element.previousElementSibling.textContent), /requiredSlotLevel: 4/);
    assert.deepEqual(errors, []);
    assert.match(await page.locator('.nas-metamagic-info').innerText(), /requiredSlotLevel: 4/);
    await page.locator('[name="metamagic"]').uncheck();
    await page.evaluate(async () => {
      document.querySelector('form').innerHTML = '<div class="form-group"><button type="submit">Cast</button></div>';
      await renderMana(dialog, document.querySelector('form'), api);
      bindPF1MetamagicDialog();
      renderGrapple();
      renderNativeMetamagic();
    });
    await page.waitForFunction(() => document.querySelector('.pps-metamagic-combined .pps-mana-metamagic'));
    assert.equal(await page.locator('[name="metamagic"]').isChecked(), false, 'Disabling merged metamagic survives a dialog refresh');
    assert.equal(await panel.locator('[name="pps.manaMetamagic"]').inputValue(), '[]');
    await page.locator('[name="metamagic"]').check();
    assert.equal(await page.locator('details').count(), 1);
    assert.equal(await page.locator('[data-mana-total]').innerText(), '9');
    assert.equal(await extend.locator('[data-mana-selected]').isChecked(), true);
    assert.equal(await extend.locator('[data-mana-resource]').inputValue(), 'nas:0');
    assert.deepEqual(JSON.parse(await page.locator('[name="metamagicNames"]').inputValue()), ['Extend Spell']);
    assert.deepEqual(errors, []);
    assert.equal(await page.evaluate(() => metamagicIsLast()), true, 'Metamagic stays last after the dialog refreshes');
    const widths = await panel.locator('.pps-metamagic-payment').evaluateAll(groups => groups.map(group => ({ left: group.getBoundingClientRect().left, width: group.getBoundingClientRect().width })));
    assert.ok(widths.every(width => Math.abs(width.left - widths[0].left) < 1 && Math.abs(width.width - widths[0].width) < 1));
    const radioWidths = await panel.locator('.pps-metamagic-payment label.checkbox').evaluateAll(labels => labels.map(label => label.getBoundingClientRect().width));
    assert.ok(Math.max(...radioWidths) - Math.min(...radioWidths) < 1, `All Slot / Mana choices have matching widths: ${radioWidths}`);
    assert.equal(await panel.evaluate(element => [...element.querySelectorAll('[data-mana-key]')].every(row => {
      const payment = row.querySelector('.pps-metamagic-payment').getBoundingClientRect();
      const fields = row.querySelector('.form-fields').getBoundingClientRect();
      return Math.abs((payment.left + payment.right) / 2 - (fields.left + fields.right) / 2) < 1
        && [...row.querySelectorAll('.pps-metamagic-payment label.checkbox')].every(label => {
          const box = label.getBoundingClientRect();
          const first = label.firstElementChild.getBoundingClientRect();
          const last = document.createRange(); last.selectNodeContents(label.lastChild);
          return Math.abs((first.left + last.getBoundingClientRect().right) / 2 - (box.left + box.right) / 2) < 2;
        });
    })), true, 'Resource choices are centered in the space freed by the inline selectors');
    assert.equal(await heighten.locator('[data-mana-slot-placeholder]').getAttribute('data-tooltip'), 'No feat');
    assert.equal(await panel.evaluate(element => {
      const rows = [...element.querySelectorAll('[data-mana-key]')].map(row => row.getBoundingClientRect());
      const nativeField = document.querySelector('[aria-label="Native roll mode"]').getBoundingClientRect();
      return rows.every((row, index) => row.height < nativeField.height
        && (!index || row.top - rows[index - 1].bottom <= 2));
    }), true, 'Compact rows retain the native vertical spacing');
    assert.equal(await panel.evaluate(element => {
      const radio = getComputedStyle(element.querySelector('.pps-metamagic-payment label.checkbox'));
      const label = getComputedStyle(element.querySelector('label.checkbox'));
      return radio.fontFamily === label.fontFamily && radio.fontSize === label.fontSize
        && [...element.querySelectorAll('[data-mana-pay]')].every(input => input.type === 'radio');
    }), true, 'Payment choices use native radio inputs and the surrounding PF1 label typography');
    assert.equal(await page.locator('.pps-metamagic-combined').evaluate(element => Math.abs(element.getBoundingClientRect().right - element.closest('form').getBoundingClientRect().right) < 1), true);
    await page.evaluate(async () => {
      nativeMetamagicSources.push(
        { type: 'feat', metaName: 'Heighten Spell', label: 'Heighten Spell', item: { uuid: 'Item.heighten' } },
        { type: 'feat', metaName: 'Reach Spell', label: 'Reach Spell', item: { uuid: 'Item.reach' } });
      document.querySelector('form').innerHTML = '<div class="form-group"><button type="submit">Cast</button></div>';
      await renderMana(dialog, document.querySelector('form'), api);
      bindPF1MetamagicDialog(); renderNativeMetamagic();
      game.settings.get = (_id, key) => key === 'metamagicPreviewMode' ? 'detailed' : true;
    });
    await page.waitForFunction(() => document.querySelector('.pps-metamagic-combined .pps-mana-metamagic'));
    await page.evaluate(() => document.querySelector('[name="metamagic"]').dispatchEvent(new Event('change', { bubbles: true })));
    assert.match(await page.locator('.nas-metamagic-info').innerText(), /effectiveSpellLevel: 8/);
    assert.match(await page.locator('[data-mana-options-summary]').innerText(), /heightenDetail: 8.*reachDetail: 2/);
    await heighten.locator('[data-mana-pay="nas:0"]').click();
    await prompt.locator('[name="heightenLevel"]').selectOption('9');
    await prompt.locator('[data-button="ok"]').click();
    assert.match(await page.locator('[data-mana-options-summary]').innerText(), /heightenDetail: 9/);
    assert.equal(await page.locator('[data-mana-total]').innerText(), '4');
    assert.match(await page.locator('.nas-metamagic-info').innerText(), /requiredSlotLevelUses: 9/);
    await heighten.locator('[data-mana-pay="mana"]').click();
    await prompt.locator('[data-button="cancel"]').click();
    assert.equal(await heighten.locator('[data-mana-selected]').isChecked(), false);
    assert.doesNotMatch(await page.locator('[data-mana-options-summary]').innerText(), /heightenDetail/);
    await heighten.locator('[data-mana-selected]').click();
    await prompt.locator('[name="heightenLevel"]').selectOption('8');
    await prompt.locator('[data-button="ok"]').click();
    assert.equal(await page.locator('[data-mana-total]').innerText(), '9');
    assert.equal(JSON.parse(await page.locator('[name="metamagicOptions"]').inputValue()).heightenSpellLevel, undefined, 'Mana Heighten does not increase NAS slot costs');
    assert.match(await page.locator('.nas-metamagic-info').innerText(), /requiredSlotLevelUses: 4/);
    assert.match(await page.locator('[data-mana-summary]').evaluate(element => element.previousElementSibling.textContent), /requiredSlotLevelUses: 4/);
    await reach.locator('[data-mana-pay="nas:0"]').click();
    await prompt.locator('[name="reachSteps"]').selectOption('1');
    await prompt.locator('[data-button="ok"]').click();
    assert.match(await page.locator('[data-mana-options-summary]').innerText(), /reachDetail: 1.*heightenDetail: 8/);
    assert.equal(await page.locator('[data-mana-total]').innerText(), '7');
    await reach.locator('[data-mana-pay="mana"]').click();
    await prompt.locator('[name="reachSteps"]').selectOption('2');
    await prompt.locator('[data-button="ok"]').click();
    assert.match(await page.locator('[data-mana-options-summary]').innerText(), /heightenDetail: 8.*reachDetail: 2/);
    assert.equal(await page.locator('[data-mana-options-summary]').count(), 1);
    assert.equal(await page.locator('[data-mana-total]').innerText(), '9');
    assert.deepEqual(errors, []);
    await page.evaluate(() => {
      game.settings.get = (_id, key) => key === 'metamagicPreviewMode' ? 'none' : true;
      document.querySelector('[name="metamagic"]').dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.equal(await page.locator('.nas-metamagic-info').isVisible(), false, 'Respect NAS preview None');
    await page.evaluate(() => {
      game.settings.get = (_id, key) => key === 'metamagicPreviewMode' ? 'detailed' : true;
      document.querySelector('[name="metamagic"]').dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.equal(await page.locator('.nas-metamagic-info').isVisible(), true);
    await page.evaluate(async () => {
      dialog.actionUse.actor.classes = {};
      dialog.actionUse.item.spellbook.class = 'wizard';
      nativeFeatureSources = [];
      document.querySelector('form').innerHTML = '<div class="form-group"><button type="submit">Cast</button></div>';
      await renderMana(dialog, document.querySelector('form'), api);
      bindPF1MetamagicDialog(); renderNativeMetamagic();
    });
    await page.waitForFunction(() => document.querySelector('.pps-metamagic-combined .pps-mana-metamagic'));
    assert.equal(await page.locator('.nas-metamagic-feature-row').count(), 1, 'Create a modifier row when NAS has no class features');
    assert.equal(await page.locator('.nas-metamagic-features > div > strong').innerText(), 'NAS.metamagic.preview.modifiersTitle', 'Restore the native Modifiers heading');
    await page.evaluate(() => renderWayangControls());
    await page.waitForFunction(() => !!document.querySelector('[data-trait-id="wayangSpellhunterMinata"]')?.closest('.nas-metamagic-features'));
    assert.equal(await wayang.isVisible(), true);
    assert.equal(await wayang.evaluate(input => input.closest('label').parentElement.classList.contains('flags')), false, 'Wayang leaves the Miscellaneous checkbox row');
    await wayang.check();
    await page.waitForFunction(() => document.querySelector('[data-mana-total]').textContent === '8');
    assert.deepEqual(JSON.parse(await page.locator('[name="traitOptions"]').inputValue()), ['wayangSpellhunterMinata'], 'Moving the original control preserves NAS submission');
    await page.evaluate(() => renderWayangControls());
    await page.waitForFunction(() => !!document.querySelector('[data-trait-id="wayangSpellhunterMinata"]')?.closest('.nas-metamagic-features'));
    assert.equal(await wayang.isChecked(), true, 'Late NAS trait rendering preserves the selected modifier');
    await page.evaluate(async () => {
      document.querySelector('form').innerHTML = '<div class="form-group"><button type="submit">Cast</button></div>';
      await renderMana(dialog, document.querySelector('form'), api);
      await renderWayangControls();
    });
    await page.waitForFunction(() => !!document.querySelector('[data-trait-id="wayangSpellhunterMinata"]')?.closest('.pps-metamagic-fallback'));
    assert.equal(await wayang.isChecked(), true, 'Mana-only controls retain the native trait selection');
    assert.equal(await wayang.isVisible(), true);
    await wayang.uncheck();
    await page.waitForFunction(() => document.querySelector('[data-mana-total]').textContent === '9');
    const iris = page.locator('[name="pps.azraelsIris"]');
    await iris.check();
    await page.waitForFunction(() => document.querySelector('[data-mana-total]').textContent === '8');
    await iris.uncheck();
    await page.waitForFunction(() => document.querySelector('[data-mana-total]').textContent === '9');
    // Hidden native metadata may update after an asynchronous feat/trait lookup.
    await page.evaluate(() => { document.querySelector('[name="traitOptions"]').value = '["wayangSpellhunterMinata"]'; });
    await page.waitForFunction(() => document.querySelector('[data-mana-total]').textContent === '8');
    await page.evaluate(() => { document.querySelector('[name="traitOptions"]').value = '[]'; renderNativeMetamagic(); });
    await page.waitForFunction(() => document.querySelector('.pps-metamagic-combined .pps-mana-metamagic'));
    // A native refresh replaces inputs inside the same list. Keep the same source UUID selected.
    await page.evaluate(() => {
      nativeMetamagicSources = nativeMetamagicSources.filter(source => source.metaName !== 'Extend Spell');
      nativeMetamagicSources.push(
        { type: 'rod', metaName: 'Extend Spell', label: 'Extend Rod', item: { uuid: 'Item.extendRod' } },
        { type: 'feat', metaName: 'Extend Spell', label: 'Extend Spell', item: { uuid: 'Item.extend' } });
      refreshNativeSources();
    });
    await page.waitForFunction(() => document.querySelector('[data-mana-key="extendSpell"] [data-mana-pay="nas:1"]'));
    assert.equal(await extend.locator('[data-mana-resource]').inputValue(), 'nas:1', 'Source identity survives reordering');
    assert.equal(await quicken.locator('[data-mana-resource]').inputValue(), 'mana', 'Native refresh preserves Mana choices');
    await extend.locator('[data-mana-pay="nas:0"]').check();
    assert.equal(await page.locator('.metamagic-options input[value="Item.extendRod"]').isChecked(), true, 'Rebuilt radios use new native inputs');
    await page.evaluate(() => { nativeMetamagicSources = nativeMetamagicSources.filter(source => source.metaName !== 'Extend Spell'); refreshNativeSources(); });
    await page.waitForFunction(() => !!document.querySelector('[data-mana-key="extendSpell"] [data-mana-slot-placeholder]'));
    assert.equal(await extend.locator('[data-mana-selected]').isChecked(), false, 'Removing the selected source clears it instead of changing its payment');
    assert.equal(await extend.locator('[data-mana-slot-placeholder]').getAttribute('data-tooltip'), 'No feat');
    // Cancel a pending parameter by changing resources; the stale answer cannot restore it.
    await heighten.locator('[data-mana-selected]').uncheck();
    await heighten.locator('[data-mana-selected]').check();
    assert.equal(await prompt.count(), 1);
    await heighten.locator('[data-mana-pay="nas:0"]').check();
    assert.equal(await prompt.count(), 1, 'Only NASs replacement prompt remains open');
    await prompt.locator('[data-button="cancel"]').click();
    assert.equal(await page.locator('form').first().locator('button[type="submit"]').isDisabled(), false);
    assert.equal(await heighten.locator('[data-mana-selected]').isChecked(), false);
    // Normal NAS actors also get Iris, without requiring a Mana pool or its granting Power.
    await page.evaluate(async () => {
      dialog.actionUse.actor.items.find(item => item.type === 'pf1-power-systems.ability').isActive = false;
      nativeParameterDialogs.DialogStateTracker.set(dialog.appId, 'metamagicOptions', {});
      nativeParameterDialogs.DialogStateTracker.set(dialog.appId, 'metamagicSelection', []);
      document.querySelector('form').innerHTML = '<div class="form-group"><button type="submit">Cast</button></div>';
      await renderMana(dialog, document.querySelector('form'), api);
      renderNativeMetamagic();
    });
    assert.equal(await panel.count(), 0);
    await page.locator('[name="metamagic"]').check();
    await page.locator('.metamagic-options input[value="Item.quicken"]').check();
    assert.match(await page.locator('.nas-metamagic-info').innerText(), /requiredSlotLevelUses: 7/);
    await iris.check();
    assert.match(await page.locator('.nas-metamagic-info').innerText(), /requiredSlotLevelUses: 6/);
    await iris.uncheck();
    assert.match(await page.locator('.nas-metamagic-info').innerText(), /requiredSlotLevelUses: 7/);
    await page.evaluate(() => {
      const row = document.querySelector('.nas-metamagic-feature-row');
      for (const name of ['Wayang Spellhunter (Minata)', 'Magical Lineage']) {
        const label = document.createElement('label'); label.className = 'checkbox';
        const input = document.createElement('input'); input.type = 'checkbox'; label.append(input, document.createTextNode(name)); row.append(label);
      }
    });
    assert.equal(await page.locator('.nas-metamagic-features').evaluate(box => {
      const style = getComputedStyle(box);
      const row = getComputedStyle(box.querySelector('.nas-metamagic-feature-row'));
      return style.padding === '6px 8px' && style.marginBottom === '8px'
        && row.display === 'grid' && row.gap === '4px 8px'
        && [...box.querySelectorAll('strong')].some(title => title.textContent === 'NAS.metamagic.preview.modifiersTitle');
    }), true, 'Restore the earlier modifier dimensions while retaining the heading');
    await mkdir(new URL('.references/qa/', root), { recursive: true });
    await page.screenshot({ path: new URL('.references/qa/metamagic-compact-modifiers.png', root).pathname.replace(/^\//, '') });
    // Wrap long modifier labels inside the native section at narrower dialog widths.
    await page.evaluate(() => {
      const row = document.querySelector('.nas-metamagic-feature-row'); row.replaceChildren();
      row.style.cssText = 'display:grid;grid-template-columns:repeat(3, 1fr);gap:4px 8px';
      for (const name of ['Magical Lineage (Fireball)', 'Wayang Spellhunter (Minata)', 'Eldritch Researcher (Completed Research for Fireball)']) {
        const label = document.createElement('label'); label.className = 'checkbox'; label.style.whiteSpace = 'nowrap';
        const input = document.createElement('input'); input.type = 'checkbox'; label.append(input, document.createTextNode(name)); row.append(label);
      }
    });
    for (const width of [440, 320]) {
      await page.locator('.attack-dialog').evaluate((element, width) => { element.style.width = `${width}px`; }, width);
      const wrapping = await page.locator('.nas-metamagic-feature-row').evaluate(element => {
        const box = element.getBoundingClientRect();
        return [...element.querySelectorAll('label')].every(label => {
          const input = label.querySelector('input').getBoundingClientRect();
          const range = document.createRange(); range.selectNodeContents(label);
          const text = range.getBoundingClientRect();
          return text.right <= box.right + 1 && text.left >= box.left - 1 && input.width > 0;
        }) && element.scrollWidth <= element.clientWidth + 1;
      });
      assert.equal(wrapping, true, `Modifier text stays inside its box at ${width}px`);
    }
    await mkdir(new URL('.references/qa/', root), { recursive: true });
    await page.screenshot({ path: new URL('.references/qa/metamagic-modifiers-wrapping.png', root).pathname.replace(/^\//, '') });
    await page.evaluate(async () => {
      api.supportsAzraelsIris = false;
      dialog._ppsIrisEnabled = true;
      document.querySelector('form').innerHTML = '<div class="form-group"><button type="submit">Cast</button></div>';
      await renderMana(dialog, document.querySelector('form'), api);
      renderNativeMetamagic();
    });
    assert.equal(await iris.isDisabled(), true, 'Iris slot automation remains unavailable with stock NAS');
    await page.evaluate(() => {
      game.modules.set('pf1-nas-additions', { active: true, api: {} });
      refreshNasDialogs();
    });
    assert.equal(await iris.isDisabled(), true, 'An unfinished Additions connection keeps the control disabled');
    await page.evaluate(() => {
      game.modules.get('pf1-nas-additions').api = { supportsAzraelsIris: true };
      dialog.element = document.querySelector('form');
      refreshNasDialogs();
    });
    assert.equal(await iris.isEnabled(), true, 'A late Additions connection enables the existing checkbox');
    assert.equal(await iris.evaluate(input => input.closest('label').hasAttribute('data-tooltip')), false, 'Enabled Iris has no hover instruction');
    assert.equal(await iris.isChecked(), true, 'The remembered manual choice survives the connection');
    assert.equal(await iris.count(), 1, 'Connecting does not duplicate the modifier');
    assert.match(await page.locator('.nas-metamagic-info').innerText(), /requiredSlotLevelUses: 6/);
    await iris.uncheck();
    assert.match(await page.locator('.nas-metamagic-info').innerText(), /requiredSlotLevelUses: 7/);
    const finalObservation = await page.evaluate(() => new Promise(resolve => setTimeout(() => resolve(manaObservation), 0)));
    assert.deepEqual(finalObservation.overflows, [], `Metamagic interactions must settle: ${JSON.stringify(finalObservation)}`);
    await mkdir(new URL('.references/qa/', root), { recursive: true });
    await page.screenshot({ path: new URL('.references/qa/mana-metamagic-dialog.png', root).pathname.replace(/^\//, '') });
  } finally { await browser.close(); }
});

for (const sheetType of ['character', 'npc']) test(`native ${sheetType} render binds the power tab before navigation and keeps it selected after resource updates`, { skip: !handlebars || !chromium || !nativeCSS }, async () => {
  const hb = compiler();
  await registerNativePartials(hb);
  const render = hb.compile(await readFile(new URL("templates/power-tab.hbs", root), "utf8"));
  const usage = hb.compile(await readFile(new URL("templates/power-usage.hbs", root), "utf8"));
  const url = await moduleUrl("scripts/sheet.mjs");
  const coeditUrl = `data:text/javascript;base64,${Buffer.from(await readFile(new URL('.references/pf1/module/applications/utils/co-edit.mjs', root), 'utf8')).toString('base64')}`;
  const nativeSheetSource = (await readFile(new URL('.references/pf1/module/applications/actor/actor-sheet.mjs', root), 'utf8')).replace(/^import [\s\S]*?;\r?$/gm, '');
  const nativeSheetUrl = `data:text/javascript;base64,${Buffer.from(nativeSheetSource + '\n//# sourceURL=pf1-11.11-actor-sheet-reference.mjs\n').toString('base64')}`;
  const npcSource = await readFile(new URL('.references/pf1/public/templates/actors/npc-sheet.hbs', root), 'utf8');
  const renderNPCNav = hb.compile(npcSource.match(/<nav[\s\S]*?<\/nav>/)[0]);
  const npcNav = [false, true].map(usesAnySpellbook => renderNPCNav({ usesAnySpellbook }));
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 850 } });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.exposeFunction("compileTab", data => render(data));
    await page.exposeFunction("compileUsage", data => usage(data));
    await page.setContent(`<div id="outer" class="pf1 sheet actor ${sheetType}"><div class="window-content"></div></div>`);
    await addSheetStyles(page);
    await page.evaluate(async ({ url, coeditUrl, nativeSheetUrl, sheetType, npcNav, presets }) => {
      const mod = await import(url);
      const coedit = await import(coeditUrl);
      const get = (object, path) => path.split(".").reduce((value, key) => value?.[key], object);
      const set = (object, path, value) => {
        const keys = path.split('.');
        const last = keys.pop();
        let target = object;
        for (const key of keys) target = target[key] ??= {};
        target[last] = value;
      };
      let nextId = 0;
      globalThis.foundry = { utils: { getProperty: get, setProperty: set, randomID: () => String(++nextId).padStart(8, '0') } };
      globalThis.resourcePresets = presets;
      globalThis.resourceReads = 0;
      globalThis.game = { settings: { get: () => { resourceReads++; return resourcePresets; } }, i18n: { localize: key => key } };
      globalThis.ChatMessage = { implementation: { getSpeaker: () => ({ actor: 'test' }) } };
      globalThis.ProseMirror = { dom: { serializeString: content => content } };
      globalThis.pf1 = { applications: { actor: {} }, config: { sheetSections: { combat: {} }, abilities: { wis: 'Wisdom', cha: 'Charisma' }, abilityTypes: { su: { short: "Su" } } }, dice: { RollPF: class {
        constructor(formula, data) { this.formula = formula; this.data = data; this.isDeterministic = true; }
        evaluateSync() { this.total = this.constructor.safeRollSync(this.formula, this.data).total; return this; }
        static safeRollSync(formula, data) {
          const expression = formula.replace(/@([a-zA-Z0-9_.]+)/g, (_, path) => get(data, path));
          return { total: Function("floor", "max", `return (${expression})`)(Math.floor, Math.max) };
        }
      } } };
      pf1.dice.d20Roll = async options => { globalThis.powerLevelRoll = options; };
      foundry.applications = { ux: { TextEditor: { implementation: { enrichHTML: async html => html } } } };
      globalThis.Handlebars = { escapeExpression: value => { const span = document.createElement('span'); span.textContent = value; return span.innerHTML; } };
      globalThis.Hooks = { callAll() {} };
      globalThis.renderCachedTemplate = (_path, context) => { globalThis.powerTooltip = context; return `<h3>${context.header}</h3>`; };
      game.tooltip = { activate: (_element, options) => { globalThis.powerTooltipStyle = options.cssClass; } };
      globalThis.powerBrowserOpens = 0;
      pf1.applications.compendiumBrowser = { CompendiumBrowser: class {
        constructor() { this.handledTypes = new Set(); this.initialize(); }
        initialize() {}
        render() { powerBrowserOpens++; }
      }, filters: { CheckboxFilter: class {}, common: { PackFilter: class {} } } };
      globalThis.ui = { notifications: { error: message => { throw new Error(message); } } };
      globalThis.renderTemplate = (path, data) => path.endsWith('power-usage.hbs') ? compileUsage(data) : compileTab({ ...data, pool: data.pool ? { name: data.pool.name, system: data.pool.system } : null });
      const actor = { type: sheetType, isOwner: true, items: [], flags: {}, getFlag(scope, key) { return this.flags[scope]?.[key]; }, getRollData: () => ({ attributes: { hd: { total: 8 }, bab: { total: 6 } }, abilities: { str: { mod: 2 }, dex: { mod: 1 }, con: { mod: 2 }, int: { mod: 1 }, wis: { mod: 4 }, cha: { mod: 3 } } }) };
      actor.items.get = id => actor.items.find(item => item.id === id);
      actor.items.has = id => actor.items.some(item => item.id === id);
      const pool = {
        id: "pool", type: "feat", name: "Blood (Natural Ki)", actor, isOwner: true,
        flags: { "pf1-power-systems": { pool: true, variant: 'Blood' } },
        system: { uses: { value: 4, maxFormula: "10" }, description: { value: "<p>Bonded equipment rules</p>" } },
        getFlag(scope, key) { return this.flags[scope]?.[key]; },
        async update(data) {
          for (const [path, value] of Object.entries(data)) {
            const keys = path.split(".");
            const last = keys.pop();
            let target = this;
            for (const key of keys) target = target[key] ??= {};
            target[last] = value;
          }
          return this;
        },
        async deleteDialog(options) {
          globalThis.poolDeleteDialog = options;
          if (!globalThis.confirmPoolDelete) return null;
          actor.items.splice(actor.items.indexOf(this), 1);
          await testSheet.render();
          return this;
        },
      };
      actor.items.push(pool, {
        id: "ability", type: "pf1-power-systems.ability", name: "Storm Palm", img: "", sort: 0, isActive: true, hasAction: true,
        system: { powerCategory: 'common', abilityType: "su", technique: 'Palm Style', powerPool: 'naturalKi', powerPoolVariant: 'Blood', uses: { autoDeductChargesCost: '2' } }, getDefaultChargeFormula: () => "2", getRollData: () => actor.getRollData(),
        defaultAction: { activation: { type: 'standard' }, getRollData: () => actor.getRollData() },
        get isPassive() { return this.defaultAction.activation.type === 'passive'; },
        getFlag: () => undefined,
        getLabels: () => ({ activation: "Standard", components: "V S P", classification: "Offense, Control", classificationShort: 'O C' }),
      }, {
        id: "passive", type: "pf1-power-systems.ability", name: "Inner Calm", img: "", sort: 1, isActive: true, hasAction: true,
        system: { powerCategory: 'unique', abilityType: "su" }, getDefaultChargeFormula: () => "0",
        defaultAction: { activation: { type: 'passive' } },
        get isPassive() { return this.defaultAction.activation.type === 'passive'; },
        getFlag: () => undefined,
        getLabels() { return { activation: this.isPassive ? 'Passive' : 'Standard', components: "", classification: "Defense", classificationShort: 'D' }; },
        async setActive(value) { this.isActive = value; await testSheet.render(); },
      });
      globalThis.ActorSheet = class {
        async _renderInner() {
          const form = document.createElement("form");
          form.innerHTML = `<nav class="sheet-navigation tabs" data-group="primary"><a class="item" data-tab="summary">Summary</a>${this.hasSpells ? '<a class="item" data-tab="spellbook">Spells</a>' : ''}<a class="item" data-tab="buffs">Buffs</a><a class="item" data-tab="settings">Settings</a></nav><section class="primary-body"><div class="tab" data-group="primary" data-tab="summary">Character summary</div><div class="tab" data-group="primary" data-tab="buffs">Buffs</div><div class="tab settings" data-group="primary" data-tab="settings"><div class="base-setup"><h2>Base Setup</h2><div class="spellbook-usage"><h3>Spellbook Usage</h3></div></div></div></section>`;
          if (this.actor?.type === 'npc') {
            form.querySelector('nav').outerHTML = npcNav[Number(this.hasSpells)];
          }
          return [form];
        }
      };
      const { ActorSheetPF } = await import(nativeSheetUrl);
      class NativeActorSheet extends ActorSheet {
        static EDIT_TRACKING = ['system.details.biography.value', 'system.details.notes.value'];
        constructor() {
          super();
          this.actor = actor;
          this.isEditable = true;
          this.element = [document.querySelector("#outer")];
          this._hiddenElems = {};
          this._tabs = [{ group: "primary", active: "summary" }];
          this.hasSpells = true;
          this._activeEdits = {};
          this.editors = {};
          this.rendered = true;
          this._expandedItems = new Set();
        }
        async _renderInner(...args) {
          // Execute PF1 11.11's actual expanded-summary restoration, before tab binding.
          return ActorSheetPF.prototype._renderInner.call(this, ...args);
        }
        _prepareItems() {}
        _onSpanTextInput(...args) { return ActorSheetPF.prototype._onSpanTextInput.call(this, ...args); }
        openItemSummary(element) {
          element.classList.add('expanded');
        }
        _getTooltipContext(...args) { return ActorSheetPF.prototype._getTooltipContext.call(this, ...args); }
        _activateExtendedTooltip(...args) { return ActorSheetPF.prototype._activateExtendedTooltip.call(this, ...args); }
        activateTab(id) {
          this._tabs[0].active = id;
          this.element[0].querySelectorAll('nav.tabs[data-group="primary"] > a, .primary-body > .tab').forEach(element => element.classList.toggle("active", element.dataset.tab === id));
        }
        activateListeners([html]) {
          // Foundry's standard named checkbox submission saves the actor flag.
          html.querySelector('[name="flags.pf1-power-systems.enabled"]')?.addEventListener('change', async event => {
            set(actor, 'flags.pf1-power-systems.enabled', event.target.checked);
            await this.render();
          });
          // PF1's native hide/show listener and its per-sheet state.
          html.querySelectorAll("a.hide-show").forEach(anchor => anchor.addEventListener("click", () => {
            const key = anchor.dataset.for;
            this._hiddenElems[key] = !this._hiddenElems[key];
            html.querySelector(`.${key}`).classList.toggle("hidden", this._hiddenElems[key]);
          }));
        }
        activateEditor(name, options, initialContent) { this.editorInitialContent = initialContent; return initialContent; }
        async render() {
          // Exercise PF1's real editor preservation with the native render order.
          coedit.saveEditState(this);
          const context = {};
          context._editorState = coedit.restoreEditState(this, context);
          const html = await this._renderInner(context);
          this.element[0].querySelector(".window-content").replaceChildren(html[0]);
          this.form = html[0];
          const links = html[0].querySelectorAll('nav.tabs[data-group="primary"] > a');
          // Foundry falls back to its first tab if the active tab is absent at bind time.
          if (![...links].some(link => link.dataset.tab === this._tabs[0].active)) this._tabs[0].active = links[0].dataset.tab;
          links.forEach(link => link.addEventListener("click", () => this.activateTab(link.dataset.tab)));
          this.activateTab(this._tabs[0].active);
          this.activateListeners(html);
        }
      }
      class NativeCharacterSheet extends NativeActorSheet {}
      class NativeNPCSheet extends NativeActorSheet {}
      Object.assign(pf1.applications.actor, { ActorSheetPF: NativeActorSheet, ActorSheetPFCharacter: NativeCharacterSheet, ActorSheetPFNPC: NativeNPCSheet });
      mod.registerActorTab();
      const otherSheet = await new ActorSheet()._renderInner({});
      if (otherSheet[0].querySelector('.pps-tab, .pps-usage')) throw new Error('Powers changed an unrelated sheet');
      const sheet = sheetType === 'npc' ? new NativeNPCSheet() : new NativeCharacterSheet();
      const update = pool.update.bind(pool);
      pool.update = async data => { await update(data); await sheet.render(); return pool; };
      globalThis.testPool = pool;
      globalThis.testSheet = sheet;
      globalThis.createdPowers = [];
      actor.createEmbeddedDocuments = async (_, data) => {
        createdPowers.push(...data);
        return [{ sheet: { render() {} } }];
      };
      await sheet.render();
      await sheet.render();
    }, { url, coeditUrl, nativeSheetUrl, sheetType, npcNav,
      presets: savedPoolPresets([{ id: 'naturalKi', description: '<p>Default Ki rules</p>', descriptionBaseline: 1, abilities: [], showUniquePowers: true }]) });
    assert.equal(await page.locator('nav [data-tab="power-systems"]').count(), 0);
    assert.equal(await page.locator('.pps-tab').count(), 0);
    await page.locator('nav [data-tab="settings"]').click();
    assert.equal(await page.locator('.pps-usage input').isChecked(), false);
    await page.locator('.pps-usage input').check();
    await page.waitForFunction(() => testSheet.actor.flags['pf1-power-systems'].enabled === true);
    assert.equal(await page.evaluate(async () => {
      resourceReads = 0;
      await testSheet.render();
      return resourceReads;
    }), 1, 'A sheet render reads the pool presets once');
    assert.equal(await page.locator('nav [data-tab="power-systems"]').count(), 1);
    assert.equal(await page.locator(".pps-tab").count(), 1);
    assert.equal(await page.locator('nav [data-tab="spellbook"] + [data-tab="power-systems"]').count(), 1);
    assert.equal(await page.locator('nav [data-tab="spellbook"] + [data-tab="power-systems"] + [data-tab="buffs"]').count(), 1, 'Characters and NPCs both use Spells → Powers → Buffs');
    await page.locator('nav [data-tab="power-systems"]').click();
    assert.ok(await page.locator(".pps-pool-config").evaluate(element => element.classList.contains("hidden")));
    assert.equal(await page.locator('.pps-description .editor').count(), 0);
    assert.ok(await page.locator('.pps-variant-preview').isVisible());
    assert.equal(await page.locator('.pps-save-dc .value').innerText(), '18');
    assert.ok(await page.locator('.pps-save-dc').isVisible());
    assert.equal(await page.locator('.pps-dc-formula').count(), 0);
    assert.equal(await page.locator('.pps-variant-editor .editor').isVisible(), false);
    await page.locator('[aria-label="Configure powers"]').click();
    assert.ok(await page.locator(".pps-pool-config").isVisible());
    assert.equal(await page.locator('.pps-pool-config .pps-variant-editor .editor').count(), 1);
    assert.equal(await page.locator('.pps-pool-config > .spellbook-info + .pps-variant-editor').count(), 1);
    const poolField = await page.locator('[data-pps-field="resource"]').boundingBox();
    const maximumField = await page.locator('[data-pps-field="maximum"]').boundingBox();
    const variantField = await page.locator('[data-pps-field="variant"]').boundingBox();
    const setup = await page.locator('.pps-pool-config > .spellbook-info').boundingBox();
    const variantEditor = await page.locator('.pps-variant-editor').boundingBox();
    assert.equal(variantField.y, poolField.y);
    assert.equal(variantField.x, maximumField.x);
    assert.ok(variantField.y > maximumField.y);
    assert.equal(variantEditor.x, setup.x);
    assert.equal(variantEditor.width, setup.width);
    assert.ok(variantEditor.y >= setup.y + setup.height);
    assert.equal(await page.locator('[data-pps-field="dc"]').count(), 0);
    const descriptionOffsets = await page.locator('.pps-description-content > p').evaluateAll(elements => elements.map(element => element.getBoundingClientRect().left));
    assert.equal(descriptionOffsets.length, 2);
    assert.equal(descriptionOffsets[0], descriptionOffsets[1]);
    await page.locator('[aria-label="Configure powers"]').click();
    assert.equal(await page.locator('.pps-variant-editor .editor').isVisible(), false);
    assert.ok(await page.locator('.pps-variant-preview').isVisible());
    await page.locator('[aria-label="Configure powers"]').click();
    assert.equal(await page.locator('[data-pps-field="ability"]').inputValue(), 'wis');
    await page.locator('[data-pps-field="ability"]').selectOption('cha');
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].ability === 'cha');
    assert.equal(await page.locator('.pps-save-dc .value').innerText(), '17');
    await page.locator('[aria-label="Roll Power Level"]').click();
    assert.deepEqual(await page.evaluate(() => powerLevelRoll.parts), ['8[PF1.HitDice]', '3[Charisma]']);
    assert.deepEqual(await page.locator('.pps-points a').evaluateAll(elements => elements.map(element => element.dataset.ppsAction)), ['empty', 'subtract', 'add', 'fill']);
    await page.getByRole('button', { name: 'Empty pool', exact: true }).click();
    await page.waitForFunction(() => testPool.system.uses.value === 0);
    await page.getByRole('button', { name: 'Fill pool', exact: true }).click();
    await page.waitForFunction(() => testPool.system.uses.value === 10);
    assert.equal(await page.locator('input[data-pps-value]').count(), 0);
    await page.locator('span[data-pps-value]').click();
    const poolInputFits = await page.locator('input[data-pps-value]').evaluate(input => input.getBoundingClientRect().width <= input.parentElement.getBoundingClientRect().width + 1);
    assert.ok(poolInputFits, 'The temporary pool editor fits its current-points slot');
    await page.locator('input[data-pps-value]').fill('4');
    await page.locator('input[data-pps-value]').press('Tab');
    await page.waitForFunction(() => testPool.system.uses.value === 4);
    assert.equal(await page.locator('span[data-pps-value]').innerText(), '4');
    assert.equal(await page.locator('input[data-pps-value]').count(), 0);
    await page.locator('.pps-pool-uses .readonly').click();
    assert.equal(await page.locator('.pps-pool-uses input').count(), 0, 'Pool maximum stays read-only');
    const poolAlignment = await page.locator('.pps-pool-uses').evaluate(element => {
      const box = element.getBoundingClientRect();
      const separator = element.querySelector('.sep').getBoundingClientRect();
      return { center: box.x + box.width / 2, separator: separator.x + separator.width / 2 };
    });
    assert.ok(Math.abs(poolAlignment.center - poolAlignment.separator) < 1, 'Pool counts use the same centered layout as power uses');
    await mkdir(new URL('.references/qa', root), { recursive: true });
    await page.locator('.pps-resource').screenshot({ path: new URL(`.references/qa/pool-counter-${sheetType}.png`, root).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
    assert.equal(await page.locator('.pps-pool-description').innerText(), 'Default Ki rules');
    assert.equal(await page.locator('.pps-pool-description .editor').count(), 0);
    assert.match(await page.locator(".pps-variant-description").innerText(), /Bonded equipment/);
    assert.equal(await page.locator('.pps-variant-editor .editor[data-edit="flags.pf1-power-systems.description"]').count(), 1);
    assert.equal(await page.evaluate(() => testSheet.activateEditor("flags.pf1-power-systems.description", {}, "")), "<p>Bonded equipment rules</p>");
    const row = page.locator('[data-pps-item="ability"]');
    assert.deepEqual(await row.locator(':scope > div').evaluateAll(elements => elements.map(element => element.className)), [
      'item-name rollable', 'item-detail spell-uses pps-cooldown-uses flexrow', 'item-detail spell-uses flexrow', 'item-detail item-actions', 'item-detail spell-activation', 'item-detail spell-components', 'item-detail spell-school', 'item-controls',
    ]);
    assert.equal(await row.locator('.item-action .action.roll').count(), 1);
    assert.deepEqual(await row.locator('.item-controls > a').evaluateAll(elements => elements.map(element => element.className)), [
      'item-control item-edit', 'item-control item-duplicate', 'item-control item-delete',
    ]);
    assert.equal(await row.locator('.spell-components').innerText(), 'V S P');
    await page.evaluate(async () => {
      testSheet._expandedItems.add('power-systems.power-system-abilities-common.ability');
      testSheet.actor.items.get('ability').getDefaultChargeFormula = () => '1 - 9';
      await testSheet.render();
    });
    assert.equal(await row.evaluate(element => element.classList.contains('expanded')), true);
    assert.equal(await row.locator('.spell-uses:not(.pps-cooldown-uses)').innerText(), '1 - 9');
    await page.evaluate(async () => {
      testSheet.actor.items.get('ability').getDefaultChargeFormula = () => '2';
      await testSheet.render();
    });
    assert.deepEqual(await page.locator('.pps-description > h3').allTextContents(), ['Natural Ki', 'Blood']);
    assert.ok((await page.locator('.pps-variant-editor .editor').boundingBox()).height < 90);
    assert.deepEqual(await page.locator('.pps-ability-list .item-list-header h3').allTextContents(), ['Exoteric Powers', 'Esoteric Powers', 'Exceptional Powers']);
    assert.equal(await page.locator('[data-power-category="common"] [data-pps-item="ability"]').count(), 1);
    assert.equal(await page.locator('[data-power-category="unique"] [data-pps-item="passive"]').count(), 1);
    assert.equal(await page.locator('.pps-ability-list .item-list-header .pps-cooldown-uses').count(), 3);
    assert.equal(await row.locator('.pps-cooldown-uses .fa-infinity').count(), 1);
    assert.deepEqual(await page.locator('[data-power-category="common"] .item-list-header .item-controls > a').evaluateAll(elements => elements.map(element => element.dataset.ppsAction)), ['create-ability', 'browse-abilities']);
    await page.locator('[aria-label="Browse Exoteric Powers"]').click();
    assert.equal(await page.evaluate(() => powerBrowserOpens), 1);
    await page.evaluate(async () => {
      const name = document.querySelector('[data-pps-item="ability"] [data-tooltip-extended]');
      await testSheet._activateExtendedTooltip({ currentTarget: name });
    });
    assert.equal(await page.evaluate(() => powerTooltipStyle), 'pf1 extended');
    assert.deepEqual(await page.evaluate(() => powerTooltip.details.filter(row => ['Power Pool', 'Technique', 'Cost'].includes(row.key)).map(row => [row.key, row.value])), [
      ['Power Pool', 'Natural Ki (Blood)'], ['Technique', 'Palm Style'], ['Cost', '2 Blood'],
    ]);
    await page.locator('[aria-label="Create Esoteric Powers"]').click();
    await page.waitForFunction(() => createdPowers.length === 1);
    assert.equal(await page.evaluate(() => createdPowers[0].system.powerCategory), 'unique');
    await page.locator('[aria-label="Create Exoteric Powers"]').click();
    await page.waitForFunction(() => createdPowers.length === 2);
    assert.equal(await page.evaluate(() => createdPowers[1].system.powerCategory), 'common');
    await page.locator('[aria-label="Create Exceptional Powers"]').click();
    await page.waitForFunction(() => createdPowers.length === 3);
    assert.equal(await page.evaluate(() => createdPowers[2].system.powerCategory), 'esoteric');
    await page.evaluate(async () => {
      const base = testSheet.actor.items.get('ability');
      testSheet.actor.items.push({ ...base, id: 'esoteric', name: 'Hidden Art', hasLimitedUses: true,
        system: { ...base.system, powerCategory: 'esoteric', cooldown: { atWill: false, value: 2, max: 3, per: 'day' } },
        get cooldownUses() { return this.system.cooldown.value; },
        async update(data) {
          for (const field of ['value', 'max']) if (Object.hasOwn(data, `system.cooldown.${field}`)) this.system.cooldown[field] = data[`system.cooldown.${field}`];
          await testSheet.render();
        },
      });
      await testSheet.render();
    });
    const uses = page.locator('[data-pps-item="esoteric"] span[data-pps-cooldown="value"]');
    const preparedUses = page.locator('[data-pps-item="esoteric"] [data-tooltip="Maximum Uses"] span');
    const editUses = async (field, value) => {
      await page.locator(`[data-pps-item="esoteric"] span[data-pps-cooldown="${field}"]`).click();
      const input = page.locator(`[data-pps-item="esoteric"] input[data-pps-cooldown="${field}"]`);
      await input.fill(String(value));
      await input.press('Tab');
      await page.waitForFunction(({ field, value }) => testSheet.actor.items.get('esoteric').system.cooldown[field] === value, { field, value });
    };
    assert.equal(await uses.innerText(), '2');
    assert.equal(await page.locator('[data-pps-item="esoteric"] input[data-pps-cooldown]').count(), 0, 'Prepared values are plain text until clicked');
    await editUses('value', 1);
    await page.waitForFunction(() => testSheet.actor.items.get('esoteric').system.cooldown.value === 1);
    assert.equal(await uses.innerText(), '1');
    assert.equal(await preparedUses.innerText(), '3');
    await preparedUses.click();
    assert.equal(await page.locator('[data-pps-item="esoteric"] input[data-pps-cooldown]').count(), 0, 'The maximum cannot be edited from the row');
    assert.equal(await page.evaluate(() => testSheet.actor.items.get('esoteric').system.cooldown.max), 3);
    await editUses('value', 3);
    await editUses('value', 1);
    await page.evaluate(async () => { testSheet.isEditable = false; await testSheet.render(); });
    await uses.click();
    assert.equal(await page.locator('[data-pps-item="esoteric"] input[data-pps-cooldown]').count(), 0);
    await page.evaluate(async () => { testSheet.isEditable = true; await testSheet.render(); });
    for (const category of ['common', 'unique', 'esoteric']) {
      await page.evaluate(async category => { testSheet.actor.items.get('esoteric').system.powerCategory = category; await testSheet.render(); }, category);
      assert.equal(await page.locator(`[data-power-category="${category}"] [data-pps-item="esoteric"] [data-pps-cooldown="value"]`).innerText(), '1');
    }
    const usesStyle = element => {
      const cell = element.getBoundingClientRect();
      return { width: cell.width, height: cell.height, counters: [...element.querySelectorAll('.text-box')].map(counter => {
        const box = counter.getBoundingClientRect();
        const style = getComputedStyle(counter);
        return { height: box.height, font: style.font, color: style.color, text: counter.textContent.trim() };
      }) };
    };
    const powerUsesStyle = await page.locator('[data-pps-item="esoteric"] .pps-cooldown-uses').evaluate(usesStyle);
    const alignment = await page.locator('[data-pps-item="esoteric"] .pps-cooldown-uses').evaluate(element => {
      const cell = element.getBoundingClientRect();
      const middle = element.querySelector('.sep').getBoundingClientRect();
      const values = [...element.querySelectorAll('.text-box')].map(counter => {
        const box = counter.getBoundingClientRect();
        return box.x + box.width / 2;
      });
      return { center: cell.x + cell.width / 2, separator: middle.x + middle.width / 2, values: (values[0] + values[1]) / 2 };
    });
    assert.ok(Math.abs(alignment.center - alignment.separator) < 1, 'The slash is centered beneath Uses');
    assert.ok(Math.abs(alignment.center - alignment.values) < 1, 'Both counts are balanced across the column center');
    await uses.evaluate(element => {
      element.textContent = '12';
      element.closest('.pps-cooldown-uses').querySelector('.readonly').textContent = '99';
    });
    assert.equal(await page.locator('[data-pps-item="esoteric"] .pps-cooldown-uses').evaluate(element => [...element.querySelectorAll('.text-box')].every(counter => counter.scrollWidth <= counter.clientWidth + 1)), true, 'Two-digit counts fit the Uses column');
    await uses.evaluate(element => {
      element.textContent = '1';
      element.closest('.pps-cooldown-uses').querySelector('.readonly').textContent = '3';
    });
    assert.equal(await page.locator('[data-pps-item="esoteric"] .domain-slots').count(), 0);
    assert.equal(await uses.locator('..').getAttribute('data-tooltip'), 'Uses Left');
    assert.equal(await page.locator('[data-pps-item="esoteric"] [data-tooltip="PF1.Prepared"], [data-pps-item="esoteric"] [data-tooltip="PF1.InitiallyPrepared"]').count(), 0);
    assert.equal(await page.locator('[data-pps-item="esoteric"] .text-box[data-type]').count(), 0, 'Power counters avoid PF1 spell-specific handlers');
    await mkdir(new URL('.references/qa', root), { recursive: true });
    await page.locator('[data-power-category="esoteric"]').screenshot({ path: new URL(`.references/qa/esoteric-list-${sheetType}.png`, root).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
    await page.evaluate(async () => {
      testSheet.actor.items.splice(testSheet.actor.items.indexOf(testSheet.actor.items.get('esoteric')), 1);
      await testSheet.render();
    });
    assert.equal(await row.locator('.spell-school').innerText(), 'O C');
    assert.equal(await page.locator('.pps-passive-toggle, [data-pps-action="toggle"]').count(), 0);
    assert.equal(await page.locator('[data-pps-item="passive"] .spell-uses:not(.pps-cooldown-uses)').innerText(), '0');
    await page.evaluate(async () => { testSheet.actor.items.get('passive').isActive = false; await testSheet.render(); });
    assert.equal(await page.locator('[data-pps-item="passive"] .item-actions .action.roll').count(), 0);
    assert.equal(await page.locator('[data-pps-item="passive"] .spell-uses .enabled').count(), 0);
    await page.evaluate(async () => { testSheet.actor.items.get('passive').isActive = true; await testSheet.render(); });
    assert.equal(await page.locator('[data-pps-item="passive"] .item-actions .action.roll').count(), 1);
    const nativeBook = hb.compile(await readFile(new URL('.references/pf1/public/templates/actors/parts/actor-spellbook.hbs', root), 'utf8'))({
      bookId: 'primary', owner: true, hiddenElems: {}, config: {},
      spellbook: { cl: { total: 8 }, concentration: { total: 12 }, spellPoints: {}, spontaneous: false,
        sections: [{ valid: true, level: 1, label: '1st Level', items: [{
          id: 'native-spell', name: 'Native Spell', atWill: false, preparation: { value: 1, max: 3 }, labels: { activation: 'Standard', components: 'V S', school: 'Evocation' },
        }] }],
      },
    });
    const nativeActor = await nativeSheetFrame(page, `<div id="outer" class="pf1 sheet actor ${sheetType}"><div class="window-content"><form><div class="tab spellbook active"><div class="spellbook-group">${nativeBook}</div></div></form></div></div>`);
    const nativeUsesStyle = await nativeActor.locator('.item[data-item-id="native-spell"] .spell-uses').evaluate(usesStyle);
    assert.equal(powerUsesStyle.width, 96);
    assert.deepEqual(powerUsesStyle, nativeUsesStyle, `${sheetType}: counters retain PF1's prepared caster sizing and styling`);
    const rowStyle = element => {
      const style = getComputedStyle(element);
      return { width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height, font: style.font, color: style.color };
    };
    for (const column of ['.spell-activation', '.spell-components', '.spell-school', '.item-actions', '.item-controls']) {
      const actual = await row.locator(column).evaluate(rowStyle);
      const native = await nativeActor.locator('.item[data-item-id="native-spell"]').locator(column).evaluate(rowStyle);
      if (['.spell-components', '.spell-school'].includes(column)) {
        assert.equal(actual.width, 64);
        native.width = 64;
      }
      assert.deepEqual(actual, native, `${sheetType}: ${column} retains PF1's spell row styling`);
    }
    const nativeName = await nativeActor.locator('.item[data-item-id="native-spell"] .item-name').boundingBox();
    const powerName = await row.locator('.item-name').boundingBox();
    assert.ok(Math.abs(powerName.width - nativeName.width) < 1, `${sheetType}: power names retain the same column width as spells`);
    let hintsCSS;
    try { hintsCSS = await readFile(new URL('.references/item-hints/css/hints.css', root), 'utf8'); } catch { /* Optional companion-module source. */ }
    if (hintsCSS) {
      await page.addStyleTag({ content: hintsCSS });
      await row.evaluate(element => {
        const name = element.querySelector('.item-name h4');
        name.textContent = 'In Reverence of the Raven TEST TEST';
        const hints = document.createElement('span');
        hints.className = 'item-hints koboldworks';
        for (const text of ['19-20/x3', 'Bracers of Archery, Greater', 'Weapon Training']) {
          const hint = document.createElement('span');
          hint.className = 'item-hint text-hint';
          hint.textContent = text;
          hints.append(hint);
        }
        // Item Hints adds its container immediately after h4 in the item-name cell.
        name.after(hints);
        element.querySelector('.spell-activation span').textContent = 'Attack of Opportunity';
        element.querySelector('.spell-components span').textContent = 'V S M F P';
        element.querySelector('.spell-school span').textContent = 'O D S C U';
        element.querySelector('.spell-uses:not(.pps-cooldown-uses) span').textContent = '1 to 9';
      });
      const populated = await row.evaluate(element => {
        const name = element.querySelector('.item-name h4');
        return { nameWidth: name.clientWidth, nameContent: name.scrollWidth, nameHeight: name.clientHeight, nameContentHeight: name.scrollHeight,
          fields: ['.spell-activation', '.spell-components', '.spell-school', '.spell-uses:not(.pps-cooldown-uses)'].map(selector => {
            const field = element.querySelector(selector);
            const range = document.createRange();
            range.selectNodeContents(field.querySelector('span'));
            return { selector, content: range.getBoundingClientRect().width, available: field.clientWidth };
          }),
        };
      });
      for (const field of populated.fields) assert.ok(field.content <= field.available + 1, `${field.selector} fits its longest selections`);
      const inventory = await readFile(new URL('.references/pf1/public/templates/actors/parts/actor-inventory.hbs', root), 'utf8');
      const inventoryName = inventory.match(/<div class="item-name">\s*<div class="item-image rollable"[\s\S]*?<\/h4>\s*<\/div>/)[0];
      const referenceName = hb.compile(inventoryName)({ name: 'In Reverence of the Raven TEST TEST', quantity: 1 });
      const reference = await nativeSheetFrame(page, `<div id="outer" class="pf1 sheet actor ${sheetType}"><div class="window-content"><form><div class="tab inventory active"><ol class="item-list"><li class="item flexrow" style="width:${powerName.width + 36}px">${referenceName}<div class="item-detail item-actions"></div></li></ol></div></form></div></div>`);
      await reference.addStyleTag({ content: hintsCSS });
      // Quantity is inventory-only; compare the shared icon, title and hint layout.
      await reference.locator('.quantity').evaluate(element => element.remove());
      const hintMarkup = await row.locator('.item-hints').evaluate(element => element.outerHTML);
      await reference.locator('.item-name h4').evaluate((element, hints) => element.insertAdjacentHTML('afterend', hints), hintMarkup);
      const nameLayout = element => {
        const parent = element.getBoundingClientRect();
        const title = element.querySelector('h4');
        const text = document.createRange();
        text.selectNodeContents(title);
        const relativeBox = child => {
          const box = child.getBoundingClientRect();
          return { x: box.x - parent.x, y: box.y - parent.y, width: box.width, height: box.height };
        };
        return { flexWrap: getComputedStyle(element).flexWrap, titleFlex: getComputedStyle(title).flex,
          title: relativeBox(title), lines: text.getClientRects().length,
          hints: relativeBox(element.querySelector('.item-hints')),
          badges: [...element.querySelectorAll('.item-hint')].map(relativeBox) };
      };
      const powerLayout = await row.locator('.item-name').evaluate(nameLayout);
      assert.deepEqual(powerLayout, await reference.locator('.item-name').evaluate(nameLayout), `${sheetType}: title and Item Hints wrap exactly like native inventory items`);
      assert.ok(powerLayout.lines > 1, 'The title itself wraps beside the hints');
      for (const nameCell of [row.locator('.item-name'), reference.locator('.item-name')]) {
        await nameCell.evaluate(element => {
          const hints = element.querySelector('.item-hints');
          hints.replaceChildren();
          for (const text of ['19-20/x3', 'Reaping Reaver']) {
            const hint = document.createElement('span');
            hint.className = 'item-hint text-hint'; hint.textContent = text;
            hints.append(hint);
          }
        });
      }
      assert.deepEqual(await row.locator('.item-name').evaluate(nameLayout), await reference.locator('.item-name').evaluate(nameLayout), 'The reported hint combination also matches native item wrapping');
      assert.equal(await row.locator('.item-name h4').evaluate(element => element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1), true, 'The reported long name is visible beside its hints');
      await row.screenshot({ path: new URL(`.references/qa/power-hints-${sheetType}.png`, root).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
      await page.evaluate(() => testSheet.render());
    }
    const headingStyle = element => {
      const style = getComputedStyle(element);
      return { font: style.font, color: style.color };
    };
    assert.deepEqual(await page.locator('.pps-pool-config .form-group > h3').first().evaluate(headingStyle), await nativeActor.locator('.spellcasting-bonus-formulas > h3').first().evaluate(headingStyle));
    assert.equal(await page.locator('[data-pps-item="passive"] .action.roll').count(), 1);
    await page.evaluate(async () => {
      testSheet.actor.items.get('passive').defaultAction.activation.type = 'standard';
      await testSheet.render();
    });
    assert.equal(await page.locator('[data-pps-item="passive"] .pps-passive-toggle').count(), 0);
    assert.equal(await page.locator('[data-pps-item="passive"] .action.roll').count(), 1);
    await page.evaluate(async () => {
      testSheet.actor.items.get('passive').defaultAction.activation.type = 'passive';
      await testSheet.render();
    });
    await page.evaluate(() => {
      testSheet.editors['flags.pf1-power-systems.description'] = {
        active: true, instance: { view: { state: { doc: { content: '<p>Draft rules in progress</p>' } } } },
      };
    });
    await page.locator('[data-pps-action="add"]').click();
    await page.waitForFunction(() => testPool.system.uses.value === 5);
    assert.match(await page.locator('.pps-variant-editor .editor').innerText(), /Draft rules in progress/);
    assert.match(await page.locator('.pps-variant-preview').innerText(), /Draft rules in progress/);
    assert.equal(await page.locator('.pps-variant-editor .editor').getAttribute('data-button'), 'false');
    await page.evaluate(async () => {
      testSheet.editors['flags.pf1-power-systems.description'].active = false;
      testSheet.actor.flags['pf1-power-systems'].description = '<p>Saved rules</p>';
      await testSheet.render();
    });
    assert.equal(await page.locator('.pps-variant-editor .editor').innerText(), 'Saved rules');
    assert.equal(await page.evaluate(() => testSheet.activateEditor('flags.pf1-power-systems.description', {}, '')), '');
    await page.evaluate(async () => {
      testSheet.actor.flags['pf1-power-systems'].description = '';
      await testSheet.render();
    });
    assert.equal(await page.locator('.pps-variant-editor .editor').innerText(), '');
    assert.equal((await page.locator('.pps-variant-preview').boundingBox()).height, 0);
    const emptyEditor = await page.locator('.pps-variant-editor .editor').boundingBox();
    assert.ok(emptyEditor.height >= 64 && emptyEditor.height < 90);
    await page.locator('.pps-variant-editor .editor').evaluate(element => {
      element.classList.add('prosemirror');
      element.querySelector('.editor-content').contentEditable = 'true';
    });
    assert.ok((await page.locator('.pps-variant-editor .editor').boundingBox()).height >= 280);
    assert.ok((await page.locator('.pps-variant-editor .editor-content').boundingBox()).height >= 220);
    await mkdir(new URL('.references/qa', root), { recursive: true });
    await page.screenshot({ path: new URL('.references/qa/power-description-edit.png', root).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
    await page.locator('.pps-variant-editor .editor').evaluate(element => {
      element.classList.remove('prosemirror');
      element.querySelector('.editor-content').contentEditable = 'false';
    });
    assert.equal(await page.evaluate(() => testPool.system.description.value), '<p>Bonded equipment rules</p>');
    assert.equal(await page.locator('[data-pps-field="generation.rules"]').count(), 0);
    await page.locator('[aria-label="Add Generation rule"]').click();
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].generation?.length === 1);
    assert.equal(await page.locator('[data-pps-rule-field="timing"]').inputValue(), 'day');
    assert.equal(await page.locator('[data-pps-rule-field="timing"] option[value="manual"]').count(), 0);
    assert.equal(await page.locator('[data-pps-rule-field="timing"] option[value="day"]').first().innerText(), 'Daily');
    assert.deepEqual(await page.locator('[data-pps-rule-field="operation"]').first().locator('option').allTextContents(), ['Add', 'Set', 'Expend']);
    await page.locator('[aria-label="Add Generation rule"]').click();
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].generation?.length === 2);
    await page.locator('[aria-label="Add Reset rule"]').click();
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].reset?.length === 1);
    const reset = page.locator('.pps-rule-row[data-kind="reset"]');
    await reset.locator('[data-pps-rule-field="timing"]').selectOption('combatEnd');
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].reset[0].timing === 'combatEnd');
    await page.locator('.pps-rule-row[data-kind="generation"]').last().locator('[data-pps-rule-field="timing"]').selectOption('round');
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].generation[1].timing === 'round');
    await page.locator('.pps-rule-row[data-kind="generation"]').last().locator('[data-pps-action="remove-rule"]').click();
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].generation.length === 1);
    assert.equal(await page.locator('.pps-resource h5').innerText(), 'Blood (Natural Ki)');
    await page.locator('[data-pps-field="variant"]').fill("Blood");
    await page.locator('[data-pps-field="variant"]').press("Tab");
    await page.waitForFunction(() => testPool.name === "Blood (Natural Ki)");
    await page.locator('[data-pps-field="resource"]').selectOption("mana");
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].resource === 'mana');
    assert.equal(await page.locator('[data-pps-field="uniquePowers"]').isChecked(), false);
    assert.equal(await page.locator('[data-pps-field="esotericPowers"]').isChecked(), false);
    assert.equal(await page.locator('[data-power-category="esoteric"]').count(), 0);
    await page.locator('[data-pps-field="esotericPowers"]').check();
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].esotericPowers?.mana === true);
    assert.equal(await page.locator('[data-power-category="esoteric"]').count(), 1);
    await page.locator('[data-pps-field="uniquePowers"]').check();
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].uniquePowers?.mana === true);
    await page.locator('[data-pps-field="uniquePowers"]').uncheck();
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].uniquePowers?.mana === false);
    assert.equal(await page.locator('[data-power-category="unique"]').count(), 0);
    assert.ok(await page.evaluate(() => testSheet.actor.items.get('passive') !== undefined));
    await page.locator('[data-pps-field="resource"]').selectOption('combatStamina');
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].resource === 'combatStamina');
    assert.equal(await page.locator('[data-pps-field="uniquePowers"]').isChecked(), false);
    assert.equal(await page.locator('[data-pps-field="esotericPowers"]').isChecked(), false);
    assert.equal(await page.locator('[data-power-category="unique"]').count(), 0);
    await page.locator('[data-pps-field="uniquePowers"]').check();
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].uniquePowers?.combatStamina === true);
    await page.locator('[data-pps-field="uniquePowers"]').uncheck();
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].uniquePowers?.combatStamina === false);
    await page.locator('[data-pps-field="resource"]').selectOption('naturalKi');
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].resource === 'naturalKi');
    assert.ok(await page.locator('[data-pps-field="uniquePowers"]').isChecked());
    assert.equal(await page.locator('[data-power-category="unique"]').count(), 1);
    await page.locator('[data-pps-field="resource"]').selectOption('mana');
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].resource === 'mana');
    assert.equal(await page.locator('[data-pps-field="esotericPowers"]').isChecked(), true, 'Actor Esoteric visibility overrides survive switching pools');
    assert.equal(await page.locator('[data-power-category="unique"]').count(), 0);
    await page.locator('[data-pps-field="uniquePowers"]').check();
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].uniquePowers.mana === true);
    assert.equal(await page.locator('[data-power-category="unique"]').count(), 1);
    await page.waitForFunction(() => testPool.name === "Blood (Mana)");
    assert.equal(await page.locator('.pps-resource h5').innerText(), 'Blood (Mana)');
    assert.equal(await page.locator('[data-pps-item="ability"] .spell-uses > span').getAttribute('data-tooltip'), 'Cost: 2 Blood (Mana)');
    assert.equal(await page.evaluate(() => testSheet._tabs[0].active), "power-systems");
    assert.ok(await page.locator('.pps-tab.active .pps-pool-config:not(.hidden)').isVisible());
    assert.equal(await page.locator('.pps-tab > section').count(), 0);
    const layout = await page.locator('.pps-pool-config').evaluate(element => ({
      width: element.clientWidth, contentWidth: element.scrollWidth,
      controls: [...element.querySelectorAll('input:not([type="checkbox"]),select,textarea')].map(input => input.getBoundingClientRect().width),
    }));
    assert.ok(layout.contentWidth <= layout.width + 1);
    assert.ok(layout.controls.every(width => width >= 100));
    // PF1 already prepared these labels and pool statistics before _renderInner.
    // The Powers extension must reuse them rather than calculate them a second time.
    const reused = await page.evaluate(async () => {
      const actor = testSheet.actor;
      const context = {
        rollData: { ...actor.getRollData(), powers: { value: 5, max: 10, dc: 18 } },
        items: actor.items.filter(item => item.type === 'pf1-power-systems.ability').map(item => ({
          id: item.id, hasAction: item.hasAction, labels: item.getLabels(),
        })),
      };
      const getRollData = actor.getRollData;
      const methods = actor.items.filter(item => item.type === 'pf1-power-systems.ability').map(item => [item, item.getLabels]);
      const power = actor.items.get('ability');
      power.getPowerCostLabel = data => {
        if (data !== context.rollData) throw new Error('Cost display must reuse the prepared actor snapshot');
        return String(data.powers.value);
      };
      actor.getRollData = () => { throw new Error('Repeated actor roll data calculation'); };
      for (const [item] of methods) item.getLabels = () => { throw new Error('Repeated action labels'); };
      try {
        const html = await testSheet._renderInner(context);
        return {
          value: html[0].querySelector('[data-pps-value]').textContent,
          components: html[0].querySelector('[data-pps-item="ability"] .spell-components').textContent,
          cost: html[0].querySelector('[data-pps-item="ability"] .spell-uses > span').textContent,
        };
      } finally {
        actor.getRollData = getRollData;
        delete power.getPowerCostLabel;
        for (const [item, method] of methods) item.getLabels = method;
      }
    });
    assert.deepEqual(reused, { value: '5', components: 'V S P', cost: '5' });
    await mkdir(new URL('.references/qa', root), { recursive: true });
    await page.screenshot({ path: new URL('.references/qa/power-system.png', root).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
    await page.evaluate(async () => { testSheet.hasSpells = false; await testSheet.render(); });
    assert.equal(await page.locator('nav [data-tab="spellbook"]').count(), 0);
    assert.equal(await page.locator('nav [data-tab="power-systems"] + [data-tab="buffs"]').count(), 1);
    await page.evaluate(async () => { testSheet.hasSpells = true; await testSheet.render(); });
    assert.equal(await page.locator('nav [data-tab="spellbook"] + [data-tab="power-systems"] + [data-tab="buffs"]').count(), 1, 'Restoring spellbook usage retains the same order');
    await page.evaluate(async () => { testSheet.hasSpells = false; await testSheet.render(); });
    await page.evaluate(async () => {
      Object.assign(resourcePresets.find(entry => entry.id === 'mana'), { description: '<p>Mana rules</p>', descriptionBaseline: 1, showUniquePowers: false });
      delete testPool.flags['pf1-power-systems'].uniquePowers.mana;
      testSheet.actor.flags['pf1-power-systems'].description = '<p>Saved variant rules</p>';
      await testSheet.render();
    });
    assert.equal(await page.locator('[data-power-category="unique"]').count(), 0);
    await page.locator('[data-pps-field="uniquePowers"]').check();
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].uniquePowers.mana === true);
    assert.equal(await page.locator('[data-power-category="unique"]').count(), 1);
    await page.locator('[data-pps-field="variant"]').fill('');
    await page.locator('[data-pps-field="variant"]').press('Tab');
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].variant === '');
    assert.equal(await page.locator('.pps-variant-description').count(), 0);
    assert.equal(await page.locator('.pps-variant-editor').count(), 0);
    assert.equal(await page.locator('.pps-pool-description').innerText(), 'Mana rules');
    assert.equal(await page.locator('.pps-description > h3').innerText(), 'Mana');
    assert.equal(await page.evaluate(() => testSheet.actor.flags['pf1-power-systems'].description), '<p>Saved variant rules</p>');
    await page.locator('[data-pps-field="variant"]').fill('Blood');
    await page.locator('[data-pps-field="variant"]').press('Tab');
    await page.waitForFunction(() => testPool.flags['pf1-power-systems'].variant === 'Blood');
    assert.equal(await page.locator('.pps-variant-preview').innerText(), 'Saved variant rules');
    assert.deepEqual(await page.locator('.pps-description > h3').allTextContents(), ['Mana', 'Blood']);
    await page.screenshot({ path: new URL('.references/qa/power-pool-presets.png', root).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
    await page.locator('nav [data-tab="settings"]').click();
    const usageBox = page.locator('.pps-usage input');
    assert.equal(await page.locator('.spellbook-usage .pps-usage').count(), 1);
    assert.ok(await usageBox.isChecked());
    await page.screenshot({ path: new URL('.references/qa/power-actor-settings.png', root).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
    await usageBox.uncheck();
    await page.waitForFunction(() => testSheet.actor.flags['pf1-power-systems'].enabled === false);
    assert.equal(await page.locator('nav [data-tab="power-systems"]').count(), 0);
    assert.equal(await page.locator('.pps-tab').count(), 0);
    assert.equal(await page.locator('.pps-usage').count(), 1);
    assert.deepEqual(await page.evaluate(() => [...testSheet._expandedItems]), []);
    assert.equal(await page.evaluate(() => testSheet.actor.items.length), 3);
    await usageBox.check();
    await page.waitForFunction(() => testSheet.actor.flags['pf1-power-systems'].enabled === true);
    assert.equal(await page.locator('.pps-tab').count(), 1);
    await page.locator('nav [data-tab="power-systems"]').click();
    if (!await page.locator('.pps-pool-config').isVisible()) await page.getByRole('button', { name: 'Configure powers' }).click();
    const deletePool = page.getByRole('button', { name: 'Delete Power Pool', exact: true });
    await deletePool.click();
    assert.equal(await page.evaluate(() => testSheet.actor.items.length), 3);
    assert.match(await page.evaluate(() => poolDeleteDialog.content), /Acquired powers will be kept/);
    assert.equal(await page.evaluate(() => poolDeleteDialog.modal), true);
    await page.evaluate(() => { confirmPoolDelete = true; });
    await deletePool.click();
    await page.waitForFunction(() => !testSheet.actor.items.has('pool'));
    assert.equal(await page.getByRole('button', { name: 'Create Power Pool', exact: true }).isVisible(), true);
    assert.equal(await page.locator('[data-pps-item]').count(), 2);
    assert.equal(await page.evaluate(() => testSheet.actor.items.length), 2);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test("resource settings preserve editor drafts, native Item drops and reviewed file transfers between worlds", { skip: !handlebars || !chromium || !nativeCSS }, async () => {
  const hb = compiler();
  // Model FormApplication's standard editor markup and submission contract.
  // Foundry owns the ProseMirror engine; no custom web component is supplied here.
  hb.registerHelper('editor', (value, options) => new hb.SafeString(`<div class="editor"><a class="editor-edit" role="button" aria-label="Edit description"><i class="fa-solid fa-edit"></i></a><div class="editor-content" data-edit="${hb.escapeExpression(options.hash.target)}">${value ?? ''}</div></div>`));
  const render = hb.compile(await readFile(new URL('templates/resources.hbs', root), 'utf8'));
  const url = await moduleUrl('scripts/resources.mjs');
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 700, height: 850 } });
    page.setDefaultTimeout(5000);
    await page.exposeFunction('renderResources', data => render(data));
    await page.setContent('<div id="outer" class="app pf1 pps-resource-settings" style="width:600px;height:650px"><div class="window-content"></div></div>');
    await addSheetStyles(page);
    // Foundry's legacy notes fill a row; directly inside a column form this fills its height.
    await page.addStyleTag({ content: '.app form .notes, .app form .hint { flex: 0 0 100%; }' });
    await page.evaluate(async ({ url, presets }) => {
      let id = 0;
      globalThis.savedResources = presets;
      globalThis.resourceSettingsWrites = 0;
      globalThis.game = { user: { isGM: true }, settings: {
        get: () => globalThis.savedResources ?? [],
        set: async (_, key, value) => { resourceSettingsWrites++; globalThis.savedResources = value; },
      } };
      globalThis.foundry = { utils: { randomID: () => `resource${++id}` } };
      globalThis.ui = { notifications: { error: message => { throw new Error(message); } } };
      const power = { documentName: 'Item', type: 'pf1-power-systems.ability', uuid: 'Item.default', name: 'Awakening', testUserPermission: () => true };
      globalThis.fromUuid = async uuid => uuid === power.uuid ? power : null;
      foundry.applications = { ux: { TextEditor: { implementation: { getDragEventData: event => JSON.parse(event.dataTransfer.getData('text/plain')) } } } };
      globalThis.FormApplication = class {
        activateListeners([form]) {
          form.querySelectorAll('.editor-edit').forEach(control => control.addEventListener('click', event => {
            event.preventDefault();
            const editor = control.closest('.editor');
            const content = editor.querySelector('.editor-content');
            editor.classList.add('prosemirror');
            content.contentEditable = 'true';
            this.editors[content.dataset.edit] = content;
            content.focus();
          }));
        }
        _getSubmitData() {
          return Object.fromEntries(Object.entries(this.editors).map(([path, content]) => [path, content.innerHTML]));
        }
        async render() {
          const html = await renderResources(await this.getData());
          document.querySelector('.window-content').innerHTML = html;
          this.form = document.querySelector('form');
          this.editors = {};
          this.activateListeners([this.form]);
        }
      };
      const mod = await import(url);
      const Settings = mod.createResourceSettings();
      globalThis.settings = new Settings();
      await settings.render();
    }, { url, presets: savedPoolPresets() });
    assert.equal(await page.locator('.pps-resource-entry').count(), 8);
    const layout = await page.evaluate(() => {
      const form = document.querySelector('form').getBoundingClientRect();
      const list = document.querySelector('.pps-resource-entries').getBoundingClientRect();
      const save = document.querySelector('button[type="submit"]').getBoundingClientRect();
      return { listHeight: list.height, saveBottom: save.bottom, formBottom: form.bottom };
    });
    assert.ok(layout.listHeight > 200, 'Existing presets have a visible scroll area with native Foundry note styling');
    assert.ok(layout.saveBottom <= layout.formBottom + 1, 'The Save button stays inside the window');
    assert.equal(await page.evaluate(() => resourceSettingsWrites), 0, 'Opening the settings window does not save or remove presets');
    assert.deepEqual(await page.locator('.pps-resource-entry [data-field="name"]').evaluateAll(inputs => inputs.map(input => input.value)), ['Chrysos', 'Combat Stamina', 'Custom', 'Energy', 'Mana', 'Natural Ki', 'Psi', 'Resonance']);
    assert.equal(await page.locator('.pps-resource-entry[open]').count(), 0);
    assert.match(await page.locator('[data-resource-id="naturalKi"] [data-field="showUniquePowers"]').locator('..').textContent(), /Show Esoteric Powers by Default/);
    assert.match(await page.locator('[data-resource-id="naturalKi"] [data-field="showEsotericPowers"]').locator('..').textContent(), /Show Exceptional Powers by Default/);
    for (const id of ['mana', 'combatStamina']) {
      assert.equal(await page.locator(`[data-resource-id="${id}"] [data-field="showUniquePowers"]`).isChecked(), false);
      assert.equal(await page.locator(`[data-resource-id="${id}"] [data-field="showEsotericPowers"]`).isChecked(), false);
    }
    assert.equal(await page.locator('[data-resource-id="naturalKi"] [data-field="showEsotericPowers"]').isChecked(), true);
    const mana = page.locator('[data-resource-id="mana"]');
    await mana.locator('summary').click();
    await mana.locator('[data-field="showUniquePowers"]').check();
    await mana.locator('[data-field="showEsotericPowers"]').check();
    await mana.locator('summary').click();
    assert.equal(await page.locator('[data-resource-id="chrysos"] [data-resource-action="move-up"]').isDisabled(), true);
    assert.equal(await page.locator('[data-resource-id="resonance"] [data-resource-action="move-down"]').isDisabled(), true);
    await mkdir(new URL('.references/qa', root), { recursive: true });
    await page.screenshot({ path: new URL('.references/qa/resources-collapsed.png', root).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
    assert.equal(await page.locator('.pps-resource-entry [readonly]').count(), 0);
    const ki = page.locator('[data-resource-id="naturalKi"]');
    await ki.locator('summary').click();
    assert.match(await ki.locator('.editor-content').innerText(), /^You gain a natural ki pool\./);
    await ki.locator('[data-field="name"]').fill('Ki Pool');
    await ki.locator('.editor-edit').click();
    await ki.locator('.editor-content').fill('Default Ki rules typed into the editor');
    assert.equal(await ki.locator('[data-field="maximum"]').inputValue(), '@abilities.con.mod + @powers.abilityMod');
    await ki.locator('[data-field="maximum"]').fill('@attributes.hd.total + 2');
    await ki.locator('.pps-preset-rule[data-kind="generation"] [data-resource-rule-field="formula"]').fill('3');
    await ki.locator('[data-resource-action="add-rule"][data-kind="generation"]').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-resource-id="naturalKi"] .pps-preset-rule[data-kind="generation"]').length === 2);
    await ki.locator('.pps-preset-rule[data-kind="generation"]').last().locator('[data-resource-rule-field="timing"]').selectOption('round');
    await ki.locator('.pps-preset-rule[data-kind="reset"]').last().locator('[data-resource-action="remove-rule"]').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-resource-id="naturalKi"] .pps-preset-rule[data-kind="reset"]').length === 1);
    await ki.locator('[data-resource-action="move-up"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.pps-resource-entry')[4].dataset.resourceId === 'naturalKi');
    assert.equal(await ki.evaluate(element => element.open), true);
    assert.equal(await ki.locator('.editor-content').innerText(), 'Default Ki rules typed into the editor');
    await ki.locator('summary').click();
    await ki.locator('[data-resource-action="move-down"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.pps-resource-entry')[5].dataset.resourceId === 'naturalKi');
    assert.equal(await ki.evaluate(element => element.open), false);
    await ki.locator('[data-resource-action="move-up"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.pps-resource-entry')[4].dataset.resourceId === 'naturalKi');
    await page.evaluate(async () => { await settings._updateObject(); settings = new settings.constructor(); await settings.render(); });
    const customOrder = ['chrysos', 'combatStamina', 'custom', 'energy', 'naturalKi', 'mana', 'psi', 'resonance'];
    assert.deepEqual(await page.locator('.pps-resource-entry').evaluateAll(cards => cards.map(card => card.dataset.resourceId)), customOrder);
    assert.deepEqual(await page.evaluate(async url => Object.keys((await import(url)).resourceChoices()), url), customOrder);
    assert.equal(await page.locator('.pps-resource-entry[open]').count(), 0);
    assert.equal(await page.evaluate(() => savedResources.find(entry => entry.id === 'naturalKi').name), 'Ki Pool');
    assert.equal(await mana.locator('[data-field="showUniquePowers"]').isChecked(), true);
    assert.equal(await mana.locator('[data-field="showEsotericPowers"]').isChecked(), true);
    assert.equal(await page.evaluate(() => savedResources.find(entry => entry.id === 'naturalKi').description), '<p>Default Ki rules typed into the editor</p>');
    assert.deepEqual(await page.evaluate(() => {
      const preset = savedResources.find(entry => entry.id === 'naturalKi');
      return { maximum: preset.maximum, generation: preset.generation.map(rule => [rule.timing, rule.formula]), reset: preset.reset.map(rule => rule.timing) };
    }), { maximum: '@attributes.hd.total + 2', generation: [['turnStart', '3'], ['round', '1']], reset: ['combatStart'] });
    assert.equal(await ki.locator('[data-field="maximum"]').inputValue(), '@attributes.hd.total + 2');
    assert.equal(await page.evaluate(() => savedResources.some(entry => 'expanded' in entry)), false);
    await ki.locator('summary').click();
    await page.locator('[data-resource-action="add"]').click();
    await page.locator('[data-resource-id="resource-resource2"] [data-field="name"]').fill('Blood');
    await page.locator('[data-resource-id="resource-resource2"] [data-field="showUniquePowers"]').uncheck();
    await page.locator('[data-resource-id="resource-resource2"] [data-field="showEsotericPowers"]').uncheck();
    await page.locator('[data-resource-id="resource-resource2"] .editor-edit').click();
    await page.locator('[data-resource-id="resource-resource2"] .editor-content').fill('Blood pool rules');
    await page.evaluate(async () => {
      const card = document.querySelector('[data-resource-id="resource-resource2"]');
      await settings._onDrop({ target: card, preventDefault() {}, dataTransfer: { getData: () => JSON.stringify({ type: 'Item', uuid: 'Item.default' }) } });
    });
    const card = page.locator('[data-resource-id="resource-resource2"]');
    assert.equal((await card.locator('[data-power-uuid]').innerText()).trim(), 'Awakening');
    await page.evaluate(() => settings._updateObject());
    const saved = await page.evaluate(() => savedResources.find(entry => entry.name === 'Blood'));
    assert.equal(saved.id, 'resource-resource2');
    assert.deepEqual(saved.abilities, ['Item.default']);
    assert.equal(saved.showUniquePowers, false);
    assert.equal(saved.showEsotericPowers, false);
    assert.equal(saved.description, 'Blood pool rules');
    await card.locator('[data-field="name"]').fill('Ichor');
    await card.locator('[data-resource-action="remove-power"]').click();
    assert.equal(await card.locator('[data-power-uuid]').count(), 0);
    await page.evaluate(() => settings._updateObject());
    assert.deepEqual(await page.evaluate(() => savedResources.find(entry => entry.name === 'Ichor').abilities), []);
    assert.equal(await page.evaluate(() => savedResources.find(entry => entry.name === 'Ichor').description), 'Blood pool rules');
    await ki.locator('[data-resource-action="remove"]').click();
    await card.locator('[data-resource-action="remove"]').click();
    await page.evaluate(async () => {
      await settings._updateObject();
      settings = new settings.constructor();
      await settings.render();
    });
    assert.equal(await page.locator('[data-resource-id="naturalKi"]').count(), 0);
    assert.equal(await page.locator('[data-resource-id="resource-resource2"]').count(), 0);
    assert.equal(await page.locator('.pps-resource-entry').count(), 7);
    const psi = page.locator('[data-resource-id="psi"]');
    await psi.locator('summary').click();
    await psi.locator('[data-field="name"]').fill('Psionics');
    await psi.locator('.editor-edit').click();
    await psi.locator('.editor-content').fill('Psionic pool rules');
    await page.evaluate(async () => { await settings._updateObject(); settings = new settings.constructor(); await settings.render(); });
    assert.equal(await psi.locator('[data-field="name"]').inputValue(), 'Psionics');
    assert.equal(await psi.locator('.editor-content').textContent(), 'Psionic pool rules');
    await psi.locator('[data-resource-action="move-up"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.pps-resource-entry')[4].dataset.resourceId === 'psi');
    await page.locator('[data-resource-action="alphabetize"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.pps-resource-entry')[4].dataset.resourceId === 'mana');
    await page.evaluate(async () => { await settings._updateObject(); settings = new settings.constructor(); await settings.render(); });
    assert.deepEqual(await page.locator('.pps-resource-entry [data-field="name"]').evaluateAll(inputs => inputs.map(input => input.value)), ['Chrysos', 'Combat Stamina', 'Custom', 'Energy', 'Mana', 'Psionics', 'Resonance']);
    await psi.locator('summary').click();
    await mkdir(new URL('.references/qa', root), { recursive: true });
    await page.screenshot({ path: new URL('.references/qa/resources.png', root).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
    const sharedPower = 'Compendium.oloringal-pf1.powers.Item.shared';
    await psi.locator('[data-field="name"]').fill('Portable Psionics');
    await psi.locator('.editor-edit').click();
    await psi.locator('.editor-content').fill('Portable description draft');
    const descriptionDraft = await psi.locator('.editor-content').innerHTML();
    await page.evaluate(async uuid => {
      const original = fromUuid;
      globalThis.fromUuid = async value => value === uuid
        ? { ...await original('Item.default'), uuid } : original(value);
      await settings._onDrop({ target: document.querySelector('[data-resource-id="psi"]'), preventDefault() {},
        dataTransfer: { getData: () => JSON.stringify({ type: 'Item', uuid }) } });
    }, sharedPower);
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-resource-action="export"]').click()]);
    assert.equal(download.suggestedFilename(), 'pf1-power-pools.json');
    const json = await readFile(await download.path(), 'utf8');
    const exported = JSON.parse(json);
    const exportedPsi = exported.resources.find(entry => entry.id === 'psi');
    assert.equal(exportedPsi.name, 'Portable Psionics');
    assert.equal(exportedPsi.description, descriptionDraft);
    assert.deepEqual(exportedPsi.abilities, [sharedPower]);
    assert.equal(await page.evaluate(() => savedResources.find(entry => entry.id === 'psi').name), 'Psionics', 'Export preserves unsaved editor changes without applying them');
    await page.evaluate(async () => { savedResources = []; settings = new settings.constructor(); await settings.render(); });
    const file = { name: 'pools.json', mimeType: 'application/json', buffer: Buffer.from(json) };
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-resource-action="import"]').click()]);
    await chooser.setFiles(file);
    await page.waitForFunction(() => document.querySelector('[data-resource-id="psi"] [data-field="name"]')?.value === 'Portable Psionics');
    assert.deepEqual(await page.evaluate(() => savedResources), [], 'Import stages a draft for review');
    assert.equal(await page.locator('[data-resource-id="naturalKi"]').count(), 0, 'Removed built-in pools stay removed');
    assert.equal(await psi.locator('[data-power-uuid]').getAttribute('data-power-uuid'), sharedPower);
    await page.evaluate(async () => { settings = new settings.constructor(); await settings.render(); });
    assert.equal(await page.locator('.pps-resource-entry').count(), 0, 'Closing without Save leaves a new world empty');
    assert.match(await page.locator('.pps-resource-entries').textContent(), /Add a Power Pool or import/);
    await page.locator('[data-resource-import]').setInputFiles(file);
    await page.waitForFunction(() => document.querySelector('[data-resource-id="psi"] [data-field="name"]')?.value === 'Portable Psionics');
    await page.evaluate(() => settings._updateObject());
    assert.deepEqual(await page.evaluate(() => savedResources), exported.resources);
    await page.evaluate(() => { globalThis.transferErrors = []; ui.notifications.error = message => transferErrors.push(message); });
    await page.locator('[data-resource-import]').setInputFiles({ ...file, buffer: Buffer.from('{') });
    await page.waitForFunction(() => transferErrors.length === 1);
    assert.match(await page.evaluate(() => transferErrors[0]), /valid Power Pools JSON/);
    assert.deepEqual(await page.evaluate(() => savedResources), exported.resources);
  } finally { await browser.close(); }
});

test("ability details stay compact and the description follows native spell placement", { skip: !handlebars || !chromium || !nativeCSS }, async () => {
  const hb = compiler();
  await registerNativePartials(hb);
  const data = await abilityData(hb);
  const template = await readFile(new URL('templates/ability.hbs', root), 'utf8');
  const html = hb.compile(template)(data);
  const nativeSpell = hb.compile(await readFile(new URL('.references/pf1/public/templates/items/spell.hbs', root), 'utf8'))({
    ...data, isPreparedSpell: true,
  });
  const abilityUrl = await moduleUrl('scripts/ability.mjs');
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1360, height: 1000 } });
    await page.setContent(`<div id="outer" class="pf1 sheet item pps-ability"><div class="window-content">${html}</div></div>`);
    await page.evaluate(async abilityUrl => {
      globalThis.pf1 = { applications: { item: { ItemSheetPF: class { activateListeners() {} } } } };
      const { createAbilitySheet } = await import(abilityUrl);
      globalThis.bindPowerDetails = () => {
        const sheet = new (createAbilitySheet())();
        sheet.isEditable = true;
        sheet.activateListeners([document.querySelector('form')]);
      };
      bindPowerDetails();
    }, abilityUrl);
    await addSheetStyles(page);
    const nativeItem = await nativeSheetFrame(page, `<div id="outer" class="pf1 sheet item"><div class="window-content">${nativeSpell}</div></div>`);
    await page.locator('[data-tab="details"]').last().evaluate(element => element.classList.add('active'));
    const bounds = await page.locator('.tab.details').evaluate(element => {
      const heading = [...element.querySelectorAll('h3')].find(header => header.textContent === 'Components');
      const checks = element.querySelector('.spell-components');
      const last = element.lastElementChild;
      return {
        extent: last.getBoundingClientRect().bottom - element.getBoundingClientRect().top,
        componentGap: checks.getBoundingClientRect().top - heading.getBoundingClientRect().bottom,
        maxRow: Math.max(...[...element.querySelectorAll('.form-group:not(.pps-prerequisites-group)')].map(row => row.getBoundingClientRect().height)),
      };
    });
    assert.ok(bounds.extent < 900, `Details stretched to ${bounds.extent}px`);
    assert.ok(bounds.componentGap <= 8, `Gap before component controls: ${bounds.componentGap}px`);
    assert.ok(bounds.maxRow <= 32, `A details row grew to ${bounds.maxRow}px`);
    assert.equal(await page.locator('.spell-components label.checkbox').count(), 5);
    const quickbar = page.locator('.sidebar input[name="system.showInQuickbar"]');
    const combat = page.locator('.sidebar input[name="system.showInCombat"]');
    assert.equal(await quickbar.isChecked(), false);
    assert.equal(await combat.isChecked(), false);
    await quickbar.check();
    assert.equal(await combat.isChecked(), false);
    await combat.check();
    assert.equal(await quickbar.isChecked(), true);
    assert.equal(await combat.isChecked(), true);
    assert.deepEqual((await page.locator('.spell-components label.checkbox').allTextContents()).map(label => label.trim()), ['Verbal', 'Somatic', 'Material', 'Focus', 'Proximity']);
    assert.deepEqual(await page.locator('select[name="system.awakening"] option').allTextContents(), ['None', '1st', '2nd', '3rd', '4th', '5th', '6th']);
    assert.equal(await page.locator('select[name="system.awakening"]').inputValue(), '3rd');
    assert.deepEqual(await page.locator('select[name="system.powerCategory"] option').allTextContents(), ['Exoteric', 'Esoteric', 'Exceptional']);
    assert.equal(await page.locator('select[name="system.powerCategory"]').inputValue(), 'unique');
    assert.equal(await page.locator('input[name="system.cooldown.atWill"]').isChecked(), true);
    assert.equal(await page.locator('input[name="system.cooldown.value"]').isDisabled(), true);
    assert.equal(await page.locator('select[name="system.cooldown.per"]').isDisabled(), true);
    assert.deepEqual(await page.locator('select[name="system.cooldown.per"] option').allTextContents(), ['Per Round', 'Per Minute', 'Per Hour', 'Per Day', 'Per Week']);
    assert.equal(await page.locator('select[name="system.powerPool"]').inputValue(), 'naturalKi');
    assert.equal(await page.locator('input[name="system.powerPoolVariant"]').inputValue(), 'Blood');
    assert.equal(await page.locator('select[name="system.linkedEquipmentId"]').count(), 0);
    assert.equal(await page.locator('.pps-equipment-open').innerText(), 'Bonded Blade');
    assert.equal(await page.locator('.pps-equipment-remove').getAttribute('aria-label'), 'Remove linked equipment');
    assert.equal(await page.locator('.pps-prerequisites-group > label').innerText(), 'Prerequisites');
    const fieldStyles = await page.locator('.tab.details .form-fields > :is(input[type="text"], select, textarea), .pps-equipment-link, .pps-prerequisites-display').evaluateAll(elements => elements.map(element => {
      const style = getComputedStyle(element);
      return { tag: element.tagName, family: style.fontFamily, size: style.fontSize, weight: style.fontWeight };
    }));
    const nativeFieldStyle = element => {
      const style = getComputedStyle(element);
      return { family: style.fontFamily, size: style.fontSize, weight: style.fontWeight };
    };
    const selectStyle = await nativeItem.locator('[name="system.school"]').evaluate(nativeFieldStyle);
    const inputStyle = await nativeItem.locator('[name="system.preparation.value"]').evaluate(nativeFieldStyle);
    for (const { tag, ...style } of fieldStyles) assert.deepEqual(style, tag === 'SELECT' ? selectStyle : inputStyle, `Native PF1 typography: ${tag}`);
    assert.equal(await page.locator('textarea[name="system.prerequisites"]').isVisible(), false);
    await page.getByRole('button', { name: 'Edit prerequisites' }).click();
    const prerequisites = await page.locator('textarea[name="system.prerequisites"]').evaluate(element => ({ width: element.clientWidth, contentWidth: element.scrollWidth, height: element.scrollHeight }));
    assert.ok(prerequisites.contentWidth <= prerequisites.width + 1);
    assert.ok(prerequisites.height > 48);
    await page.getByRole('button', { name: 'Edit prerequisites' }).click();
    const componentNames = await page.locator('.sidebar [data-tooltip]').allTextContents();
    assert.ok(componentNames.includes('Verbal'));
    assert.ok(componentNames.includes('Somatic'));
    assert.ok(componentNames.includes('Proximity'));
    assert.equal(await page.locator('.descriptors a.trait-selector[data-for="system.descriptors"]').count(), 1);
    assert.equal(await page.locator('.descriptors .tag.fire').innerText(), 'Fire');
    assert.equal(await page.locator('.sidebar .descriptors .property').innerText(), 'Fire');
    assert.equal(await page.locator('input[name="system.components.focus.description"]').count(), 0);
    await mkdir(new URL('.references/qa', root), { recursive: true });
    await page.screenshot({ path: new URL('.references/qa/ability-details.png', root).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
    await page.setViewportSize({ width: 800, height: 1000 });
    const controlBounds = await page.locator('.tab.details > .form-group > .form-fields > :is(input[type="text"], select, textarea, .pps-equipment-link)').evaluateAll(elements => elements
      .filter(element => !element.hidden && element.name !== 'system.powerPoolVariant')
      .map(element => ({ name: element.name, x: element.getBoundingClientRect().x, height: element.getBoundingClientRect().height })));
    for (const bounds of controlBounds) {
      assert.equal(bounds.x, controlBounds[0].x, `Misaligned field: ${bounds.name}`);
      if (bounds.name !== 'system.prerequisites') assert.equal(bounds.height, 26);
    }
    const poolInputs = await page.locator('.pps-pool-definition-group .form-fields').evaluate(element => ({
      width: element.clientWidth, contentWidth: element.scrollWidth,
      tops: [...element.children].map(input => input.getBoundingClientRect().top),
    }));
    assert.ok(poolInputs.contentWidth <= poolInputs.width + 1);
    assert.equal(poolInputs.tops[0], poolInputs.tops[1]);
    await page.locator('.pps-equipment-open').evaluate(element => { element.textContent = 'A linked weapon with an extremely long name and several detailed enchantments'.repeat(3); });
    const linkBounds = await page.locator('.pps-equipment-link').evaluate(element => ({
      height: element.getBoundingClientRect().height, width: element.clientWidth, content: element.scrollWidth,
      controlWidth: element.querySelector('.pps-equipment-remove').getBoundingClientRect().width,
    }));
    assert.ok(linkBounds.height <= 28);
    assert.ok(linkBounds.content <= linkBounds.width + 1);
    assert.ok(linkBounds.controlWidth >= 18);
    await page.locator('.pps-equipment-open').evaluate(element => { element.textContent = 'Bonded Blade'; });
    await page.screenshot({ path: new URL('.references/qa/ability-equipment.png', root).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
    await page.setViewportSize({ width: 1360, height: 1000 });
    await page.evaluate(() => {
      document.querySelector('.tab.details').classList.remove('active');
      document.querySelector('.tab.description').classList.add('active');
    });
    const order = await page.locator('.tab.description').evaluate(element => [...element.children].map(child => child.className || child.tagName));
    assert.deepEqual(order.slice(0, 3), ['spell-description pps-ability-summary', 'H2', 'editor']);
    assert.match(await page.locator('.pps-ability-summary').innerText(), /Offense, Control/);
    const brief = await page.locator('.pps-power-details').innerText();
    assert.ok(brief.startsWith('Power Pool Natural Ki (Blood); Technique Storm Style'));
    const firstLine = await page.locator('.pps-power-details').evaluate(element => [
      element.querySelector('.pps-pool-definition').getBoundingClientRect().top,
      element.querySelector('.pps-technique').getBoundingClientRect().top,
    ]);
    assert.equal(firstLine[0], firstLine[1]);
    const requirementsLine = await page.locator('.pps-power-details').evaluate(element => [
      element.querySelector('.pps-awakening').getBoundingClientRect().top,
      element.querySelector('.pps-prerequisites-text').getClientRects()[0].top,
    ]);
    assert.equal(requirementsLine[0], requirementsLine[1]);
    for (const label of ['Type', 'Classification', 'Awakening', 'Prerequisites']) assert.ok(brief.includes(label));
    assert.doesNotMatch(brief, /Function/);
    assert.ok(await page.locator('.pps-prerequisites-text').evaluate(element => element.getClientRects().length > 1));
    await page.screenshot({ path: new URL('.references/qa/ability-description.png', root).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
    const esoteric = await abilityData(hb, { category: 'esoteric', atWill: false });
    await page.locator('.window-content').evaluate((element, html) => { element.innerHTML = html; }, hb.compile(template)(esoteric));
    await page.locator('[data-tab="details"]').last().evaluate(element => element.classList.add('active'));
    assert.equal(await page.locator('select[name="system.awakening"]').isDisabled(), false);
    assert.equal(await page.locator('input[name="system.cooldown.atWill"]').isChecked(), false);
    assert.equal(await page.locator('input[name="system.cooldown.value"]').isDisabled(), false);
    assert.equal(await page.locator('input[name="system.cooldown.value"]').inputValue(), '2');
    assert.equal(await page.locator('input[name="system.cooldown.max"]').inputValue(), '3');
    assert.equal(await page.locator('select[name="system.cooldown.per"]').inputValue(), 'day');
    await page.locator('input[name="system.cooldown.max"]').fill('4');
    await page.locator('select[name="system.cooldown.per"]').selectOption('week');
    const cooldownForm = await page.locator('form').evaluate(form => Object.fromEntries(new FormData(form)));
    assert.equal(cooldownForm['system.cooldown.value'], '2');
    assert.equal(cooldownForm['system.cooldown.max'], '4');
    assert.equal(cooldownForm['system.cooldown.per'], 'week');
    await page.screenshot({ path: new URL('.references/qa/esoteric-details.png', root).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
    const common = await abilityData(hb, { category: 'common', resource: 'Embers (Mana)' });
    await page.locator('.window-content').evaluate((element, html) => { element.innerHTML = html; }, hb.compile(template)(common));
    await page.locator('[data-tab="details"]').last().evaluate(element => element.classList.add('active'));
    assert.equal(await page.locator('select[name="system.awakening"]').isDisabled(), true);
    assert.equal(await page.locator('input[name="system.cooldown.atWill"]').isChecked(), true);
    assert.equal(await page.locator('input[name="system.cooldown.max"]').isDisabled(), true);
    assert.equal(await page.locator('select[name="system.awakening"]').inputValue(), '3rd');
    assert.equal(await page.locator('.pps-awakening').count(), 0);
    assert.match(await page.locator('.pps-ability-summary').textContent(), /Cost\s*2 Blood/);
    const none = await abilityData(hb, { awakening: 'none', cost: '@powers.value', prerequisites: '5th Level, @UUID[Item.feat]{Reaping Style}' });
    await page.locator('.window-content').evaluate((element, html) => { element.innerHTML = html; bindPowerDetails(); }, hb.compile(template)(none));
    await page.locator('[data-tab="details"]').last().evaluate(element => element.classList.add('active'));
    assert.equal(await page.locator('select[name="system.awakening"]').inputValue(), 'none');
    assert.equal(await page.locator('.pps-awakening').count(), 0);
    assert.equal(await page.locator('input[name="system.uses.autoDeductChargesCost"]').inputValue(), '@powers.value');
    assert.equal(await page.locator('.pps-prerequisites-text .content-link').textContent(), 'Reaping Style');
    assert.doesNotMatch(await page.locator('.pps-prerequisites-text').textContent(), /@UUID/);
    assert.equal(await page.locator('.pps-prerequisites-display .content-link').innerText(), 'Reaping Style');
    assert.doesNotMatch(await page.locator('.pps-prerequisites-display').innerText(), /@UUID/);
    await page.getByRole('button', { name: 'Edit prerequisites' }).click();
    const raw = page.locator('textarea[name="system.prerequisites"]');
    assert.equal(await raw.inputValue(), '5th Level, @UUID[Item.feat]{Reaping Style}');
    await raw.fill('6th Level, @UUID[Item.feat]{Reaping Style}');
    await page.locator('input[name="system.technique"]').fill('Blood Style, Plane Expansion');
    const submitted = await page.locator('form').evaluate(form => Object.fromEntries(new FormData(form)));
    assert.equal(submitted['system.prerequisites'], '6th Level, @UUID[Item.feat]{Reaping Style}');
    assert.equal(submitted['system.technique'], 'Blood Style, Plane Expansion');
    assert.equal(submitted['system.uses.autoDeductChargesCost'], '@powers.value');
    await page.getByRole('button', { name: 'Edit prerequisites' }).click();
    assert.equal(await raw.isVisible(), false);
    await page.screenshot({ path: new URL('.references/qa/power-linked-prerequisites.png', root).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
    const natural = await abilityData(hb, { abilityType: 'na' });
    await page.locator('.window-content').evaluate((element, html) => { element.innerHTML = html; }, hb.compile(template)(natural));
    assert.equal(await page.locator('select[name="system.abilityType"]').inputValue(), 'na');
    assert.deepEqual(await page.locator('select[name="system.abilityType"] option').evaluateAll(options => options.map(option => option.value)), ['na', 'ex', 'su', 'sp']);
    assert.equal(await page.locator('.sidebar header h4').first().innerText(), 'Natural (Na)');
    assert.match(await page.locator('.pps-ability-summary').textContent(), /Type\s*Natural \(Na\)/);
    await page.locator('.window-content').evaluate((element, html) => { element.innerHTML = html; }, hb.compile(template)(data));
    assert.equal(await page.locator('select[name="system.awakening"]').isDisabled(), false);
    assert.equal(await page.locator('select[name="system.awakening"]').inputValue(), '3rd');
  } finally { await browser.close(); }
});

test('variable cost confirmation uses PF1 submission with bounded choices, per-attack estimates and native creation ordering', { skip: !chromium || !nativeCSS }, async () => {
  const costUrl = await moduleUrl('scripts/costs.mjs');
  const browserUrl = await moduleUrl('scripts/browser.mjs');
  const source = (await readFile(new URL('.references/pf1/module/applications/attack-dialog.mjs', root), 'utf8')).replace(/^import [\s\S]*?;\r?$/gm, '');
  const dialogUrl = `data:text/javascript;base64,${Buffer.from(source + '\n//# sourceURL=pf1-attack-dialog-test.mjs\n').toString('base64')}`;
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 650, height: 480 } });
    await page.setContent('<section class="pf1 dialog"><form><div class="form-group"><button type="button">Use</button></div></form></section>');
    await addSheetStyles(page);
    await page.evaluate(async ({ costUrl, browserUrl, dialogUrl }) => {
      globalThis.Application = class {
        async _renderInner() {
          const form = document.createElement('form');
          form.innerHTML = '<div class="form-group"><label>Check Override</label><div class="form-fields"><i class="fa-solid fa-dice-d20 fa-fw" inert></i><input type="text" class="attribute" name="d20" placeholder="e.g. 2d20kl"></div></div><div class="form-group"><button type="button">Use</button></div>';
          return [form];
        }
      };
      const { AttackDialog } = await import(dialogUrl);
      const costs = await import(costUrl);
      globalThis.FormDataExtended = class { constructor(form) { this.object = Object.fromEntries(new FormData(form)); } };
      globalThis.errors = [];
      globalThis.results = [];
      globalThis.ui = { notifications: { error: text => errors.push(text) } };
      globalThis.makeCostDialog = async (text, perAttack = true, charges = 10, lateInsertion = false, actionCost = '') => {
        const root = document.querySelector('section');
        root.classList.add('attack-dialog');
        root.style.height = 'auto'; root.style.overflow = 'hidden'; root.style.width = '440px';
        const item = { type: 'pf1-power-systems.ability', charges, system: { uses: { autoDeductChargesCost: text } } };
        const action = { item, uses: { autoDeductChargesCost: actionCost, perAttack } };
        const dialog = Object.create(AttackDialog.prototype);
        dialog.actionUse = { item, action, shared: { cost: null } };
        dialog.attacks = [{}, {}];
        dialog.attributes = {};
        dialog.element = [root];
        dialog.element.find = selector => [root.querySelector(selector)];
        dialog.resolve = form => results.push(form);
        dialog.close = () => {};
        const original = AttackDialog.prototype._renderInner.bind(dialog);
        const html = lateInsertion ? await original({}) : await costs.renderPowerCostInner.call(dialog, original, {});
        root.replaceChildren(html[0]);
        root.style.height = `${Math.ceil(root.getBoundingClientRect().height)}px`;
        if (lateInsertion) costs.renderPowerCostDialog(dialog, html);
        dialog.initialFits = root.querySelector('button').getBoundingClientRect().bottom <= root.getBoundingClientRect().bottom + 1;
        root.querySelector('button').addEventListener('click', event => costs.resolvePowerCost.call(dialog, AttackDialog.prototype.resolveAttack.bind(dialog), event, true));
        globalThis.dialog = dialog;
      };
      await makeCostDialog('1 to 9', false, 10, true);
      globalThis.lateInsertionClips = !dialog.initialFits;
      await makeCostDialog('1 to 9');
      // PF1's V2 dialog is a form: form[0] is the Name field, not a jQuery root.
      const create = document.createElement('form');
      create.innerHTML = '<input name="name"><select name="type"><option value="pf1-power-systems.ability">Power</option><option value="attack">Attack</option><option value="spell" selected>Spell</option><option value="weapon">Weapon</option></select>';
      const { sortPowerCreationChoice } = await import(browserUrl);
      sortPowerCreationChoice({}, create);
      globalThis.creationOrder = [...create.querySelector('select').options].map(option => option.value);
      globalThis.creationSelection = create.querySelector('select').value;
      create.querySelector('select').value = 'pf1-power-systems.ability';
      sortPowerCreationChoice({}, create);
      globalThis.creationPowerSelection = create.querySelector('select').value;
      create.querySelector('option[value="spell"]').remove();
      sortPowerCreationChoice({}, create);
      globalThis.restrictedCreationOrder = [...create.querySelector('select').options].map(option => option.value);
      globalThis.restrictedCreationSelection = create.querySelector('select').value;
    }, { costUrl, browserUrl, dialogUrl });
    const points = page.locator('[name="pps.pointsSpent"]');
    assert.equal(await page.evaluate(() => lateInsertionClips), true);
    assert.equal(await page.evaluate(() => dialog.initialFits), true);
    assert.deepEqual(await points.locator('option').allTextContents(), ['1', '2', '3', '4', '5', '6', '7', '8', '9']);
    assert.match(await page.locator('.pps-variable-cost label').innerText(), /per Attack/);
    await points.selectOption('3');
    assert.equal(await page.locator('.pps-cost-affordable').inputValue(), '2 of 2');
    await page.locator('button').click();
    assert.equal(await page.evaluate(() => results.at(-1)['pps.pointsSpent']), '3');
    await points.evaluate(select => { select.add(new Option('10', '10')); select.value = '10'; });
    await page.locator('button').click();
    assert.equal(await page.evaluate(() => results.length), 1);
    assert.match(await page.evaluate(() => errors.at(-1)), /Choose a power cost/);
    await page.evaluate(() => makeCostDialog('1 to 9', true, 5));
    await points.selectOption('3');
    assert.equal(await page.locator('.pps-cost-affordable').inputValue(), '1 of 2');
    await page.evaluate(() => makeCostDialog('4 or 6', false));
    assert.deepEqual(await points.locator('option').allTextContents(), ['4', '6']);
    assert.equal(await page.locator('.pps-cost-affordability, .pps-cost-total').count(), 0);
    assert.doesNotMatch(await page.locator('section').innerText(), /Base cost/);
    await points.selectOption('6');
    await page.locator('button').click();
    assert.equal(await page.evaluate(() => results.at(-1)['pps.pointsSpent']), '6');
    await page.evaluate(() => makeCostDialog('0 to 2', true, 0));
    assert.equal(await points.inputValue(), '0');
    assert.equal(await page.locator('.pps-cost-affordable').inputValue(), '2 of 2');
    await page.evaluate(() => makeCostDialog('0 to 1000000000'));
    assert.equal(await points.getAttribute('type'), 'range');
    assert.equal(await points.locator('option').count(), 0);
    assert.equal(await page.locator('.pps-cost-value').innerText(), '0');
    await page.evaluate(() => makeCostDialog('5(+)'));
    assert.equal(await points.getAttribute('type'), 'number');
    assert.equal(await points.getAttribute('min'), '5');
    assert.equal(await points.getAttribute('max'), null);
    assert.equal(await points.getAttribute('step'), '1');
    assert.equal(await points.inputValue(), '5');
    assert.equal(await page.locator('.pps-cost-value').count(), 0);
    const beforeBounds = await page.evaluate(() => results.length);
    for (const value of ['4', '5.5', '']) {
      await points.fill(value);
      await page.locator('button').click();
      assert.equal(await page.evaluate(() => results.length), beforeBounds);
      assert.equal(await points.evaluate(input => input.checkValidity()), false);
    }
    await points.fill('5');
    assert.equal(await page.locator('.pps-cost-affordable').inputValue(), '2 of 2');
    await page.locator('button').click();
    assert.equal(await page.evaluate(() => results.at(-1)['pps.pointsSpent']), '5');
    const integerFields = await page.locator('[name="pps.pointsSpent"], [name="d20"]').evaluateAll(elements => elements.map(element => {
      const box = element.getBoundingClientRect(), style = getComputedStyle(element);
      return { x: box.x, width: box.width, height: box.height, font: style.font, color: style.color };
    }));
    assert.deepEqual(integerFields[0], integerFields[1], 'Integer cost entry uses the same native field layout and font');
    await page.evaluate(() => makeCostDialog('10(-)', false));
    assert.equal(await points.getAttribute('type'), 'number');
    assert.equal(await points.getAttribute('min'), '0');
    assert.equal(await points.getAttribute('max'), '10');
    await points.fill('11');
    await page.locator('button').click();
    assert.equal(await page.evaluate(() => results.length), beforeBounds + 1);
    await points.fill('10');
    await page.locator('button').click();
    assert.equal(await page.evaluate(() => results.at(-1)['pps.pointsSpent']), '10');
    await page.evaluate(() => makeCostDialog('0(-)', false));
    assert.equal(await points.count(), 0, 'An inclusive upper bound of zero has only the zero-cost choice');
    for (const cost of ['4 or 6', '4 to 6', '5(+)', '1(-)']) {
      await page.evaluate(cost => makeCostDialog(cost, false, 10, false, '2'), cost);
      assert.equal(await points.count(), 0, 'A fixed action cost replaces the item variable-cost selector');
    }
    await page.evaluate(() => makeCostDialog('5(+)', false, 10, false, '2 to 3'));
    assert.deepEqual(await points.locator('option').allTextContents(), ['2', '3'], 'A variable action cost supplies its own limits');
    await page.evaluate(() => makeCostDialog('1 to 9', true, 5));
    await points.selectOption('3');
    assert.equal(await page.evaluate(() => dialog.initialFits), true);
    const boxes = await page.locator('[name="pps.pointsSpent"], .pps-cost-affordable, [name="d20"]').evaluateAll(elements => elements.map(element => {
      const box = element.getBoundingClientRect(), style = getComputedStyle(element);
      return { x: box.x, width: box.width, height: box.height, weight: style.fontWeight, opacity: style.opacity, color: style.color };
    }));
    assert.equal(boxes.length, 3);
    for (const box of boxes) assert.deepEqual(box, boxes[0]);
    assert.equal(await page.locator('.pps-cost-affordable').evaluate(input => input.readOnly), true);
    assert.equal(await page.locator('.pps-variable-cost .fa-bolt.fa-fw').count(), 1);
    assert.equal(await page.locator('.pps-cost-affordability .fa-crosshairs.fa-fw').count(), 1);
    assert.deepEqual(await page.evaluate(() => creationOrder), ['attack', 'spell', 'pf1-power-systems.ability', 'weapon']);
    assert.equal(await page.evaluate(() => creationSelection), 'spell');
    assert.equal(await page.evaluate(() => creationPowerSelection), 'pf1-power-systems.ability');
    assert.deepEqual(await page.evaluate(() => restrictedCreationOrder), ['attack', 'weapon', 'pf1-power-systems.ability']);
    assert.equal(await page.evaluate(() => restrictedCreationSelection), 'pf1-power-systems.ability');
    await mkdir(new URL('.references/qa', root), { recursive: true });
    await page.screenshot({ path: new URL('.references/qa/variable-cost-dialog.png', root).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
  } finally { await browser.close(); }
});

test('Power attacks retain the native action selector and editable DC offset when submitted', { skip: !chromium || !nativeCSS || !handlebars }, async () => {
  const hb = compiler();
  const template = await readFile(new URL('.references/pf1/public/templates/apps/item-action/action.hbs', root), 'utf8');
  const render = hb.compile(template.slice(template.indexOf('{{!-- Action Type --}}'), template.indexOf('{{!-- Held Override --}}'))
    + template.slice(template.indexOf('{{!-- Saving Throw --}}')));
  const actionsUrl = await moduleUrl('scripts/actions.mjs');
  const source = (await readFile(new URL('.references/pf1/module/applications/component/action-sheet.mjs', root), 'utf8')).replace(/^import [\s\S]*?;\r?$/gm, '');
  const sheetUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
  const types = { rsak: 'Ranged Spell Attack', 'pf1-power-systems.msak': 'Melee Power Attack', 'pf1-power-systems.rsak': 'Ranged Power Attack' };
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    for (const [type, nativeType] of [['pf1-power-systems.msak', 'msak'], ['pf1-power-systems.rsak', 'rsak']]) {
      const data = { actionType: type, save: { type: 'will', dc: '2' } };
      await page.setContent(`<section class="pf1 sheet item-action"><form>${render({ data, config: { itemActionTypes: types, savingThrows: { will: 'Will' } } })}</form></section>`);
      await addSheetStyles(page);
      await page.evaluate(async ({ actionsUrl, sheetUrl, data, nativeType }) => {
        globalThis.FormApplication = class {};
        globalThis.foundry = { utils: { expandObject: data => data } };
        globalThis.game = { i18n: { localize: key => key === 'PF1.DCOffsetFormula' ? 'DC Offset Formula' : key } };
        const { ItemActionSheet } = await import(sheetUrl);
        const { labelPowerSaveOffset } = await import(actionsUrl);
        globalThis.sheet = Object.create(ItemActionSheet.prototype);
        sheet.object = { actionType: nativeType, _source: data, toObject: () => data,
          update: async value => { globalThis.savedAction = value; } };
        labelPowerSaveOffset(sheet, [document.querySelector('form')]);
      }, { actionsUrl, sheetUrl, data, nativeType });
      assert.equal(await page.locator('[name="actionType"]').inputValue(), type);
      const dc = page.locator('[name="save.dc"]');
      assert.equal(await dc.locator('..').locator('..').locator('label').textContent(), 'DC Offset Formula');
      assert.equal(await dc.getAttribute('class'), 'formula');
      await dc.fill('-1 + @abilities.wis.mod');
      await page.evaluate(() => sheet._updateObject({}, {
        actionType: document.querySelector('[name="actionType"]').value,
        save: { type: 'will', dc: document.querySelector('[name="save.dc"]').value },
      }));
      assert.deepEqual(await page.evaluate(() => savedAction), { actionType: type, save: { type: 'will', dc: '-1 + @abilities.wis.mod' } });
    }
  } finally { await browser.close(); }
});

test('Power action Effect matches native spell markup and saves through PF1 forms', { skip: !chromium || !nativeCSS || !handlebars }, async () => {
  const hb = compiler();
  const activation = await readFile(new URL('.references/pf1/public/templates/apps/item-action/activation.hbs', root), 'utf8');
  const markup = hb.compile(activation.slice(0, activation.indexOf('{{!-- Ability Range --}}')));
  const context = { action: { activation: { type: 'standard' }, target: { value: '' } }, data: { effect: 'A sphere of wind' }, choices: { abilityActivationTypes: { standard: 'Standard' } } };
  const native = markup({ ...context, isSpell: true });
  const power = markup({ ...context, isSpell: false });
  const actionsUrl = await moduleUrl('scripts/actions.mjs');
  const source = (await readFile(new URL('.references/pf1/module/applications/component/action-sheet.mjs', root), 'utf8')).replace(/^import [\s\S]*?;\r?$/gm, '');
  const sheetUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(`<section class="pf1 sheet item-action"><form>${power}</form></section>`);
    await addSheetStyles(page);
    const reference = await nativeSheetFrame(page, `<section class="pf1 sheet item-action"><form>${native}</form></section>`);
    await page.evaluate(async ({ actionsUrl, sheetUrl, effect }) => {
      globalThis.FormApplication = class {};
      globalThis.foundry = { utils: { expandObject: data => data } };
      globalThis.game = { i18n: { localize: key => ({ 'PF1.Effect': 'Effect', 'PF1.SpellEffectExample': 'e.g. one glob of acid' })[key] } };
      const { ItemActionSheet } = await import(sheetUrl);
      const { renderPowerEffect } = await import(actionsUrl);
      globalThis.sheet = Object.create(ItemActionSheet.prototype);
      sheet.options = { editable: true };
      sheet.object = { item: { type: 'pf1-power-systems.ability', isOwner: true }, effect,
        toObject() { return { effect: this.effect }; },
        async update(data) { Object.assign(this, data); },
      };
      globalThis.renderEffect = () => renderPowerEffect(sheet, [document.querySelector('form')]);
      renderEffect(); renderEffect();
    }, { actionsUrl, sheetUrl, effect: context.data.effect });
    const effect = page.locator('[name="effect"]');
    assert.equal(await effect.count(), 1);
    assert.equal(await effect.inputValue(), 'A sphere of wind');
    assert.equal(await effect.getAttribute('placeholder'), await reference.locator('[name="effect"]').getAttribute('placeholder'));
    const rowShape = element => ({ label: element.querySelector('label').textContent.trim(), classes: element.className, input: element.querySelector('input').type, fields: element.querySelector('.form-fields').className });
    assert.deepEqual(await effect.locator('..').locator('..').evaluate(rowShape), await reference.locator('[name="effect"]').locator('..').locator('..').evaluate(rowShape));
    assert.deepEqual(await page.locator('form input[type="text"]').evaluateAll(inputs => inputs.map(input => input.name)), ['effect', 'target.value']);
    await effect.fill('Two <wind> spheres');
    await page.evaluate(async () => sheet._updateObject({}, { effect: document.querySelector('[name="effect"]').value }));
    assert.equal(await page.evaluate(() => sheet.object.effect), 'Two <wind> spheres');
    await page.evaluate(() => { document.querySelector('[name="effect"]').closest('.form-group').remove(); sheet.options.editable = false; renderEffect(); });
    assert.equal(await effect.isDisabled(), true);
    await page.evaluate(() => { document.querySelector('[name="effect"]').closest('.form-group').remove(); sheet.object.item.type = 'weapon'; renderEffect(); });
    assert.equal(await effect.count(), 0);
  } finally { await browser.close(); }
});

test('equipment action and conditional resource selectors save through native forms and stay absent from Powers', { skip: !chromium || !nativeCSS || !handlebars }, async () => {
  const hb = compiler();
  const activation = await readFile(new URL('.references/pf1/public/templates/apps/item-action/activation.hbs', root), 'utf8');
  const conditionals = await readFile(new URL('.references/pf1/public/templates/apps/item-action/conditionals.hbs', root), 'utf8');
  const choices = { '': '', 'pps-item': 'Item Charges', 'pps-pool': 'Power Pool' };
  const state = { powerChargeSource: null, uses: { autoDeductChargesCost: '2', perAttack: false, self: { per: '' } },
    conditionals: [{ _id: 'conditional', name: 'Daily bonus', modifiers: [{ _id: 'modifier', formula: '1', target: 'charges', subTarget: 'pps-item' }] }] };
  const usesHTML = hb.compile(activation.slice(activation.indexOf('{{!-- Uses and charges --}}')))({ data: state, choices: { limitedUsePeriods: {} } });
  const conditionalsHTML = hb.compile(conditionals)({ conditionals: state.conditionals.map(conditional => ({ ...conditional,
    modifiers: conditional.modifiers.map(modifier => ({ ...modifier, targetEntry: { simple: false }, targets: { charges: 'Charge Cost' }, subTargets: choices })),
  })), hasConditionalTargets: true });
  const chargesUrl = await moduleUrl('scripts/charges.mjs');
  const source = (await readFile(new URL('.references/pf1/module/applications/component/action-sheet.mjs', root), 'utf8')).replace(/^import [\s\S]*?;\r?$/gm, '');
  const actionSheetUrl = `data:text/javascript;base64,${Buffer.from(source + '\n//# sourceURL=pf1-action-sheet-test.mjs\n').toString('base64')}`;
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 630, height: 690 } });
    await page.setContent(`<section class="pf1 sheet item-action"><form>${usesHTML}<h3>Conditionals</h3>${conditionalsHTML}</form></section>`);
    await addSheetStyles(page);
    await page.evaluate(async ({ chargesUrl, actionSheetUrl, state }) => {
      globalThis.FormApplication = class {};
      globalThis.foundry = { utils: {
        expandObject(data) {
          const result = {};
          for (const [path, value] of Object.entries(data)) {
            const keys = path.split('.'), last = keys.pop();
            let target = result;
            for (const key of keys) target = target[key] ??= {};
            target[last] = value;
          }
          return result;
        },
        mergeObject(target, update) { return Object.assign(target, update); },
      } };
      const { ItemActionSheet } = await import(actionSheetUrl);
      const { renderChargeSource } = await import(chargesUrl);
      globalThis.actionState = state;
      globalThis.actionSheet = Object.create(ItemActionSheet.prototype);
      actionSheet.object = { item: { type: 'weapon', isPhysical: true, isOwner: true }, ...state,
        toObject: () => structuredClone(actionState),
        async update(data) { Object.assign(actionState, data); Object.assign(this, data); globalThis.saved = true; },
      };
      actionSheet.options = { editable: true };
      const form = document.querySelector('form');
      globalThis.submitRequests = 0;
      actionSheet._onSubmit = async event => {
        submitRequests++;
        return actionSheet._updateObject(event, Object.fromEntries(new FormData(form)));
      };
      // Foundry FormApplication delegates input changes to its form, including injected controls.
      form.addEventListener('change', event => {
        if (event.target.matches('input, select, textarea')) actionSheet._onSubmit(event);
      });
      renderChargeSource(actionSheet, [form]);
      renderChargeSource(actionSheet, [form]);
      globalThis.renderChargeSource = renderChargeSource;
    }, { chargesUrl, actionSheetUrl, state });
    assert.equal(await page.locator('.pps-charge-source').count(), 1);
    const selector = page.getByLabel('Spend from');
    assert.equal(await selector.inputValue(), 'item');
    await selector.selectOption('pool');
    await page.waitForFunction(() => saved === true);
    assert.equal(await page.evaluate(() => actionState.powerChargeSource), 'pool');
    assert.equal(await page.evaluate(() => submitRequests), 1, 'The native form receives one submission request');
    assert.equal(await page.evaluate(() => actionState.conditionals[0].modifiers[0].subTarget), 'pps-item');
    const conditionalSource = page.locator('.conditional-sub-target');
    assert.deepEqual(await conditionalSource.locator('option').allTextContents(), Object.values(choices));
    await conditionalSource.selectOption('pps-pool');
    await page.evaluate(async () => actionSheet._onSubmit({}));
    assert.equal(await page.evaluate(() => actionState.conditionals[0].modifiers[0].subTarget), 'pps-pool');
    assert.equal(await page.evaluate(() => actionState.powerChargeSource), 'pool');
    await conditionalSource.selectOption('');
    assert.equal(await conditionalSource.inputValue(), '');
    assert.equal(await page.evaluate(() => actionState.conditionals[0].modifiers[0].subTarget), '');
    await conditionalSource.selectOption('pps-pool');
    const boxes = await page.locator('.pps-charge-source .form-fields, [name="uses.autoDeductChargesCost"]').evaluateAll(elements => elements.map(element => ({ x: element.getBoundingClientRect().x, font: getComputedStyle(element).fontFamily })));
    assert.ok(Math.abs(boxes[0].x - boxes[1].x) < 1);
    assert.equal(boxes[0].font, boxes[1].font);
    await page.evaluate(() => {
      document.querySelector('.pps-charge-source').remove();
      actionSheet.options.editable = false;
      renderChargeSource(actionSheet, [document.querySelector('form')]);
    });
    assert.equal(await selector.inputValue(), 'pool');
    assert.equal(await selector.isDisabled(), true);
    await page.evaluate(() => {
      document.querySelector('.pps-charge-source').remove();
      actionSheet.object.item.type = 'pf1-power-systems.ability';
      renderChargeSource(actionSheet, [document.querySelector('form')]);
    });
    assert.equal(await selector.count(), 0);
    await page.evaluate(() => {
      actionSheet.object.item.type = 'weapon';
      actionSheet.options.editable = true;
      renderChargeSource(actionSheet, [document.querySelector('form')]);
    });
    await mkdir(new URL('.references/qa', root), { recursive: true });
    await page.screenshot({ path: new URL('.references/qa/charge-source.png', root).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
  } finally { await browser.close(); }
});
