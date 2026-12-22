import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { makeActor, makePool, installGlobals, nativeModule, FormulaRoll } from '../helpers.mjs';
import { ABILITY_TYPE } from '../../compatibility/pf1-v12/scripts/config.mjs';
import { preparePowerTabContext, createPowerProfileSheet } from '../../compatibility/pf1-v12/scripts/sheet.mjs';

export const core = process.env.LOCALAPPDATA + '/Programs/Foundry Virtual Tabletop/resources/app';
export const system = process.env.LOCALAPPDATA + '/FoundryVTT/Data/systems/pf1';
export const moduleRoot = new URL('../../compatibility/pf1-v12/', import.meta.url);

// Use only the partials loaded by PF1 and the registered sheet. The common
// item header computes a partial name at runtime, which static checks miss.
export async function renderPowerHeader(Sheet, item) {
  const hb = createRequire(import.meta.url)(core + '/node_modules/handlebars').create();
  hb.registerHelper('concat', (...args) => args.slice(0, -1).join(''));
  hb.registerHelper('localize', key => key);
  hb.registerHelper('checked', value => value ? 'checked' : '');
  const load = file => readFile(file.startsWith('systems/pf1/')
    ? system + '/' + file.slice('systems/pf1/'.length)
    : new URL(file.slice('modules/pf1-power-systems/'.length), moduleRoot), 'utf8');
  const { template, templates } = Sheet.PARTS.header;
  for (const path of new Set([...templates, ...Sheet.PARTS.main.templates])) {
    hb.registerPartial(path, await load(path));
  }
  const sheet = new Sheet({ document: item });
  const context = await sheet._preparePartContext('header', {
    item, system: item.system, parts: {}, notifications: [{ css: 'info', text: 'Power notification' }],
  }, {});
  return hb.compile(await load(template))(context);
}

export async function compiler(Sheet, parts = ['details', 'sidebar', 'description']) {
  const hb = createRequire(import.meta.url)(core + '/node_modules/handlebars').create();
  hb.registerHelper('localize', key => key === 'PF1.Filter.Placeholder' ? 'Search filter...' : key);
  hb.registerHelper('checked', value => value ? 'checked' : '');
  hb.registerHelper('disabled', value => value ? 'disabled' : '');
  hb.registerHelper('ne', (a, b) => a !== b);
  hb.registerHelper('not', value => !value);
  hb.registerHelper('numberFormat', value => value >= 0 ? '+' + value : String(value));
  hb.registerHelper('eq', (a, b) => a === b);
  hb.registerHelper('and', (...args) => args.slice(0, -1).every(Boolean));
  hb.registerHelper('or', (...args) => args.slice(0, -1).some(Boolean));
  hb.registerHelper('selectOptions', (choices, options) => new hb.SafeString(Object.entries(choices).map(([key, name]) =>
    `<option value="${hb.escapeExpression(key)}" ${key === options.hash.selected ? 'selected' : ''}>${hb.escapeExpression(name)}</option>`).join('')));
  for (const file of ['actors/parts/actor-item-nav-filters.hbs', 'internal/item-search.hbs']) {
    hb.registerPartial('systems/pf1/templates/' + file, await readFile(system + '/templates/' + file, 'utf8'));
  }
  const load = path => readFile(path.startsWith('systems/pf1/')
    ? system + '/' + path.slice('systems/pf1/'.length)
    : new URL(path.replace('modules/pf1-power-systems/', ''), moduleRoot), 'utf8');
  if (Sheet) {
    for (const part of parts) {
      for (const path of Sheet.PARTS[part].templates) hb.registerPartial(path, await load(path));
    }
  }
  return async (name, data) => hb.compile(await load(Sheet?.PARTS[name]?.template ?? 'templates/' + name + '.hbs'))(data);
}

export async function renderFixture() {
  installGlobals();
  class Sheet {
    constructor({ document }) { this.document = document; this.options = {}; }
    get actor() { return this.document.actor ?? this.document; }
    get item() { return this.document; }
    get isEditable() { return true; }
    async _prepareContext() { return {}; }
  }
  foundry.applications = {
    api: { HandlebarsApplicationMixin: Base => Base },
    sheets: { ActorSheet: Sheet, ItemSheetV2: Sheet },
    ux: { TextEditor: { implementation: { enrichHTML: text => text } } },
  };
  globalThis.innerHeight = 1080;
  globalThis.innerWidth = 1920;
  const { ActorSheetPF } = await nativeModule('module/applications/actor/abstract/actor-sheet.mjs', { RollPF: FormulaRoll }, 'pf1-v12');
  pf1.config.abilities = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
  const actor = makeActor(), pool = makePool(actor, { value: 4, max: '6', flags: {
    resource: 'naturalKi', generation: [{ id: 'gain', timing: 'turnStart', operation: 'add', formula: '1' }],
    reset: [{ id: 'reset', timing: 'combatEnd', operation: 'set', formula: '0' }],
  } });
  pool.img = 'icons/magic/symbols/runes-star-pentagon-blue.webp';
  actor.items.set('example', {
    id: 'example', type: ABILITY_TYPE, name: 'Test Power', img: pool.img, sort: 1, defaultAction: {},
    getFlag() {}, getLabels: () => ({ components: 'V S', activation: 'Standard', classification: 'Offense', classificationShort: 'O' }),
    system: { powerCategory: 'common', getPowerCostLabel: () => '2', hasLimitedUses: true, cooldown: { max: 3 }, cooldownUses: 2, isActive: true },
  });
  const sheet = new ActorSheetPF({ document: actor });
  const Profile = createPowerProfileSheet();
  const profile = new Profile({ document: pool });
  profile.parent = { mode: 'edit' };
  const render = await compiler();
  const tab = async mode => {
    const data = await preparePowerTabContext(sheet, {
      editable: mode !== 'view', play: mode === 'play', edit: mode === 'edit',
      tabs: { primary: { 'power-systems': { cssClass: 'active' } } },
    });
    return render('power-tab', { ...data, filters: sheet._filters });
  };
  return { actor, pool, sheet, profile, tab, renderProfile: async () => render('power-profile', await profile._prepareContext({})) };
}
