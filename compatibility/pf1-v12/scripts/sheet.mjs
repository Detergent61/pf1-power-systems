import {
  MODULE_ID, ABILITY_TYPE, DEFAULT_POOL_IMAGE, POWER_CATEGORIES, GENERATION_TIMINGS, GENERATION_OPERATIONS,
} from "./config.mjs";
import {
  getPool, poolSettings, poolName, poolDisplayName, poolMaximum, powerRollData, evaluateFormula,
  poolCreationData, adjustPool, applyPoolRules, withPoolLock, rollPowerLevel,
} from "./pool.mjs";
import { resourceDefinitions, changeResource } from "./resources.mjs";
import { openPowerBrowser } from './browser.mjs';
import { powerTooltipContext } from './summary.mjs';

const creating = new WeakMap();
const profileId = sheet => `pps-profile-${sheet.id}`;

export function powerDescription(actor) {
  return actor.getFlag(MODULE_ID, "description") ?? getPool(actor)?.system.description.value ?? "";
}

/** Keep backing pools hidden and opt powers into native combat grouping without changing actor data. */
export function preparePowerSheetItems(wrapped, context, ...args) {
  const items = context.abstractItems;
  context.abstractItems = items.filter(item => item.type !== ABILITY_TYPE
    && !(item.type === 'feat' && item.document?.flags?.[MODULE_ID]?.pool === true));
  try { return wrapped(context, ...args); }
  finally { context.abstractItems = items; }
}

/** Insert the tab before PF1 restores expanded summaries and Foundry binds navigation. */
export function registerActorTab() {
  const base = pf1.applications.actor.abstract.BaseCharacterSheetPF;
  pf1.config.sheetSections.combat[MODULE_ID] = { label: 'Powers', filters: [{ type: ABILITY_TYPE }], sort: 17_000 };
  const wrappers = {
    _getTabsConfig(wrapped, group) {
      const original = wrapped(group);
      if (group !== 'primary' || this.actor.getFlag(MODULE_ID, 'enabled') !== true) return original;
      const config = { ...original, tabs: [...original.tabs] };
      const index = config.tabs.findIndex(tab => tab.id === 'buffs');
      config.tabs.splice(index < 0 ? config.tabs.length : index, 0, { id: 'power-systems', label: 'Powers' });
      return config;
    },
    _configureRenderParts(wrapped, options) {
      const parts = wrapped(options);
      if (!this.limited && this.actor.getFlag(MODULE_ID, 'enabled') === true && (!options.parts || options.parts.includes('power-systems') || options.parts.includes('main'))) {
        parts['power-systems'] = { template: 'modules/' + MODULE_ID + '/templates/power-tab.hbs', scrollable: ['.item-groups-list'] };
      }
      return parts;
    },
    async _preparePartContext(wrapped, partId, context, options) {
      const data = await wrapped(partId, context, options);
      return partId === 'power-systems' ? { ...data, ...await preparePowerTabContext(this, context) } : data;
    },
    _onRender(wrapped, context, options) {
      const result = wrapped(context, options);
      const profile = this.children.get(profileId(this));
      if (profile && (!context.edit || !this.element.querySelector('.pps-tab') || profile.item !== getPool(this.actor))) profile.close();
      activatePowerTabListeners(this, this.element);
      return result;
    },
    _onClose(wrapped, options) {
      this.children.get(profileId(this))?.close();
      return wrapped(options);
    },
    _onDropItem(wrapped, event, item) {
      if ((item.type === ABILITY_TYPE || item.flags?.[MODULE_ID]?.pool) && this.mode !== 'edit') {
        ui.notifications.warn('Switch the character sheet to Edit to add or move Powers.');
        return null;
      }
      return wrapped(event, item);
    },
    _onCommitSpanTextInput(wrapped, event, target, value) {
      // Let PF1 handle the inline editor and routing, but keep point spending serialized.
      if (!target.hasAttribute('data-pps-value')) return wrapped(event, target, value);
      const item = this.actor.items.get(target.dataset.for.split('.')[1]);
      if (!this.isSafeEditable || !item || !Number.isSafeInteger(value)) return null;
      if (item === getPool(this.actor)) return adjustPool(item, value, { set: true });
      if (item.type !== ABILITY_TYPE || !item.system.hasLimitedUses) return null;
      return item.update({ 'system.cooldown.value': Math.clamp(value, 0, item.system.cooldown.max) });
    },
    _getTooltipContext: powerTooltipContext,
    _prepareFeatures: preparePowerSheetItems,
    _prepareCombat(wrapped, context, ...args) {
      const items = context.abstractItems;
      context.abstractItems = items.filter(item => item.type === ABILITY_TYPE ? item.document.system.showInCombat === true
        : !(item.type === 'feat' && item.document?.flags?.[MODULE_ID]?.pool === true));
      try { return wrapped(context, ...args); } finally { context.abstractItems = items; }
    },
  };
  for (const [method, wrapper] of Object.entries(wrappers)) {
    const path = 'pf1.applications.actor.abstract.BaseCharacterSheetPF.prototype.' + method;
    if (globalThis.libWrapper) libWrapper.register(MODULE_ID, path, wrapper, 'MIXED');
    else { const original = base.prototype[method]; base.prototype[method] = function (...args) { return wrapper.call(this, original.bind(this), ...args); }; }
  }
  Hooks.on('renderCharacterSettingsPF', (app, html) => {
    if (html.querySelector('.pps-usage')) return;
    const fieldset = document.createElement('fieldset');
    fieldset.className = 'pps-usage';
    fieldset.innerHTML = '<legend>Powers</legend><label class="checkbox"><input type="checkbox" name="flags.' + MODULE_ID + '.enabled"> Show Powers Tab</label>';
    fieldset.querySelector('input').checked = app.actor.getFlag(MODULE_ID, 'enabled') === true;
    fieldset.querySelector('input').disabled = !app.isEditable;
    html.querySelector('.misc-settings')?.after(fieldset);
  });
}

export async function createPool(actor) {
  if (!actor.isOwner) throw new Error("You must own the character to create a resource pool.");
  if (getPool(actor)) return getPool(actor);
  if (creating.has(actor)) return creating.get(actor);
  const definitions = resourceDefinitions();
  const initial = definitions.find(entry => entry.id === "naturalKi") ?? definitions[0];
  if (!initial) throw new Error("Configure at least one Power Pool in module settings first.");
  const data = poolCreationData(initial);
  const operation = actor.createEmbeddedDocuments("Item", [data]).then(async ([pool]) => {
    const settings = poolSettings(pool);
    await changeResource(pool, settings.resource, poolName(settings));
    return pool;
  });
  creating.set(actor, operation);
  try { return await operation; }
  finally { creating.delete(actor); }
}

export async function savePoolField(pool, field, value) {
  const settings = poolSettings(pool);
  const update = {};
  if (field === "maximum") {
    const max = Math.max(0, Math.floor(evaluateFormula(value, pool.actor.getRollData())));
    update["system.uses.maxFormula"] = value;
    update["system.uses.value"] = Math.min(max, Math.max(0, Math.floor(pool.system.uses.value ?? 0)));
  } else if (field === "uniquePowers" || field === "esotericPowers") {
    update[`flags.${MODULE_ID}.${field}.${settings.resource}`] = !!value;
  } else if (field === "ability") {
    if (!Object.hasOwn(pf1.config.abilities, value)) throw new Error("Choose a Power Ability.");
    update[`flags.${MODULE_ID}.ability`] = value;
  } else if (field === "resource" || field === "variant") {
    settings[field] = value;
    if (field === "resource") return withPoolLock(pool, () => changeResource(pool, value, poolName({ ...poolSettings(pool), resource: value })));
    update[`flags.${MODULE_ID}.${field}`] = value;
    update.name = poolName(settings);
  } else return;
  return pool.update(update);
}

export async function editPoolRule(pool, kind, id, field, value) {
  if (!["generation", "reset"].includes(kind)) throw new Error("Choose Generation or Reset.");
  return withPoolLock(pool, async () => {
    const settings = poolSettings(pool);
    const rules = settings[kind];
    if (field === "add") {
      rules.push({ id: foundry.utils.randomID(8), timing: "day", operation: kind === "reset" ? "set" : "add", formula: kind === "reset" ? "0" : "1" });
    } else {
      const index = rules.findIndex(rule => rule.id === id);
      if (index < 0) throw new Error("This rule has been removed. Reopen the configuration.");
      if (field === "remove") rules.splice(index, 1);
      else {
        if (!["timing", "operation", "formula"].includes(field)) return;
        if (field === "timing" && !Object.hasOwn(GENERATION_TIMINGS, value)) throw new Error("Choose a rule timing.");
        if (field === "operation" && !Object.hasOwn(GENERATION_OPERATIONS, value)) throw new Error("Choose Add, Set, or Expend.");
        if (field === "formula") {
          const amount = evaluateFormula(value, pool.actor.getRollData());
          if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("Rule amounts must be whole numbers, zero or greater.");
        }
        rules[index] = { ...rules[index], [field]: value };
      }
    }
    // Preserve old written generation notes in the description when upgrading its configuration.
    const notes = pool.flags[MODULE_ID]?.generation?.rules;
    if (notes?.trim()) {
      const description = powerDescription(pool.actor);
      await pool.actor.setFlag(MODULE_ID, "description", `${description}<p>${Handlebars.escapeExpression(notes).replace(/\r?\n/g, "<br>")}</p>`);
    }
    return pool.update({
      [`flags.${MODULE_ID}.generation`]: settings.generation.map(({ rules, ...rule }) => rule),
      [`flags.${MODULE_ID}.reset`]: settings.reset,
      "system.uses.per": "charges", "system.uses.rechargeFormula": "",
    });
  });
}

function profileData(actor, rollData = actor.getRollData()) {
  const pool = getPool(actor);
  const settings = poolSettings(pool);
  const definitions = resourceDefinitions({ includeDeleted: true });
  const definition = definitions.find(entry => entry.id === settings.resource);
  const resources = Object.fromEntries(definitions.filter(entry => !entry.deleted).map(entry => [entry.id, entry.name]));
  if (pool && !Object.hasOwn(resources, settings.resource)) resources[settings.resource] = definition?.name ?? pool.name;
  const data = {
    actor, pool, settings, resources,
    showUniquePowers: settings.uniquePowers[settings.resource] ?? definition?.showUniquePowers ?? true,
    showEsotericPowers: settings.esotericPowers[settings.resource] ?? definition?.showEsotericPowers ?? true,
    hasDefaults: !!definition?.abilities.length && !definition.deleted,
    abilityName: pf1.config.abilities[settings.ability] ?? settings.ability,
    resourceName: poolDisplayName(pool, definitions),
    // Read the current preset so a new or cleared image also applies to existing profiles.
    poolImage: (definition ? definition.img : pool?.img) || DEFAULT_POOL_IMAGE,
    poolBaseName: definition?.name ?? resources[settings.resource],
    variantName: settings.variant.trim(),
    descriptionSource: settings.variant.trim() ? powerDescription(actor) : '',
    poolDescriptionSource: definition?.description ?? '',
    maximum: 0, value: 0, powerLevel: 0, dc: 0,
  };
  if (pool) {
    try {
      const power = rollData.powers ?? powerRollData(actor, rollData);
      if (power.error) throw new Error(power.error);
      data.maximum = power.max;
      data.value = power.value;
      data.dc = power.dc;
      data.powerLevel = power.level + power.abilityMod;
    } catch (error) { data.error = error.message; }
  }
  return data;
}

function enrich(text, data, rollData) {
  return text ? foundry.applications.ux.TextEditor.implementation.enrichHTML(text, {
    secrets: data.actor.isOwner, relativeTo: data.pool, rollData,
  }) : '';
}

export async function preparePowerTabContext(sheet, context = {}) {
  const actor = sheet.actor;
  const rollData = context.rollData ?? actor.getRollData();
  const data = profileData(actor, rollData);
  const editable = context.editable ?? sheet.isSafeEditable;
  data.editable = editable;
  data.edit = editable && (context.edit ?? sheet.isEdit);
  data.play = editable && (context.play ?? sheet.isPlay);
  data.tabClass = context.tabs?.primary?.['power-systems']?.cssClass ?? '';
  const prepared = new Map((context.items ?? []).map(item => [item.id, item]));
  const groups = Object.entries(POWER_CATEGORIES)
    .filter(([id]) => (id !== 'unique' || data.showUniquePowers) && (id !== 'esoteric' || data.showEsotericPowers))
    .map(([id, label]) => ({ id, label: `${label} Powers`, items: [] }));
  for (const item of actor.items.filter(item => item.type === ABILITY_TYPE).sort((a, b) => a.sort - b.sort)) {
    const category = Object.hasOwn(POWER_CATEGORIES, item.system.powerCategory) ? item.system.powerCategory : 'common';
    const group = groups.find(entry => entry.id === category);
    if (!group) continue;
    const view = prepared.get(item.id);
    group.items.push({
      id: item.id, name: item.name, img: item.img,
      cost: item.system.getPowerCostLabel(rollData),
      atWill: !item.system.hasLimitedUses, cooldown: item.system.cooldown, cooldownUses: item.system.cooldownUses,
      enabled: item.system.isActive, hasAction: view?.hasAction ?? !!item.defaultAction,
      labels: view?.labels ?? item.getLabels(),
    });
  }
  sheet._applyItemSectionFilters('power-systems', groups);
  data.powerGroups = groups;
  if (data.pool) {
    [data.poolDescription, data.description] = await Promise.all([
      enrich(data.poolDescriptionSource, data, rollData), enrich(data.descriptionSource, data, rollData),
    ]);
  }
  return data;
}

/** A dedicated sheet for the backing feat, without changing the default sheet for other feats. */
export function createPowerProfileSheet() {
  const { HandlebarsApplicationMixin } = foundry.applications.api;
  return class PowerProfileSheet extends HandlebarsApplicationMixin(foundry.applications.sheets.ItemSheetV2) {
    static DEFAULT_OPTIONS = {
      classes: ['pf1', 'item', 'spellcasting', 'pps-profile'],
      window: { icon: 'fa-solid fa-book', contentClasses: ['standard-form'], resizable: true },
      position: { width: 560, height: 610 },
      sheetConfig: false, ownershipConfig: false, canImport: false,
      // Each field writes to its own document. Never submit the full form to the feat.
      form: { submitOnChange: false, handler: () => {} },
      actions: {
        addRule: this._onProfileAction, removeRule: this._onProfileAction, runRule: this._onProfileAction,
        deletePool: this._onProfileAction, grantMissing: this._onProfileAction,
      },
    };
    static PARTS = {
      main: { root: true, template: `modules/${MODULE_ID}/templates/power-profile.hbs`, scrollable: ['.content'] },
    };

    get title() { return `Power Profile: ${this.item.name} - ${this.actor.name}`; }
    get isEditable() {
      return super.isEditable && this.parent?.mode === 'edit' && getPool(this.actor) === this.item;
    }

    async _prepareContext(options) {
      const context = await super._prepareContext(options);
      const rollData = this.actor.getRollData();
      const data = profileData(this.actor, rollData);
      return {
        ...context, ...data, powerAbilities: pf1.config.abilities,
        timings: GENERATION_TIMINGS, operations: GENERATION_OPERATIONS,
        ruleGroups: [
          { key: 'generation', label: 'Generation', rules: data.settings.generation },
          { key: 'reset', label: 'Reset', rules: data.settings.reset },
        ],
        description: await enrich(data.descriptionSource, data, rollData),
      };
    }

    async _onChangeForm(_config, event) {
      if (!this.isEditable) return;
      const input = event.target;
      try {
        if (input.dataset.ppsRuleField) {
          const row = input.closest('[data-rule-id]');
          await editPoolRule(this.item, row.dataset.kind, row.dataset.ruleId, input.dataset.ppsRuleField, input.value.trim());
        } else if (input.dataset.ppsField === 'description') {
          await this.actor.setFlag(MODULE_ID, 'description', input.value);
        } else if (input.dataset.ppsField) {
          await savePoolField(this.item, input.dataset.ppsField, input.type === 'checkbox' ? input.checked : input.value.trim());
        }
      } catch (error) {
        ui.notifications.error(error.message);
        this.render();
      }
    }

    static async _onProfileAction(event, button) {
      event.preventDefault();
      if (!this.isEditable) return;
      const pool = this.item;
      const row = button.closest('[data-rule-id]');
      try {
        switch (button.dataset.action) {
          case 'deletePool':
            await pool.deleteDialog({
              window: { title: `Delete Power Pool: ${pool.name}` },
              content: '<p>Delete this Power Pool and its current points? Acquired powers will be kept.</p>',
              rejectClose: false, modal: true,
            });
            break;
          case 'grantMissing':
            await withPoolLock(pool, () => changeResource(pool, poolSettings(pool).resource, pool.name, { grantOnly: true }));
            break;
          case 'addRule': await editPoolRule(pool, button.dataset.kind, null, 'add'); break;
          case 'removeRule': await editPoolRule(pool, row.dataset.kind, row.dataset.ruleId, 'remove'); break;
          case 'runRule': await applyPoolRules(pool, { kind: row.dataset.kind, ruleId: row.dataset.ruleId }); break;
        }
      } catch (error) { ui.notifications.error(error.message); }
    }
  };
}

let ProfileSheet;
function openProfile(sheet, pool) {
  if (!pool || sheet.mode !== 'edit') return;
  const id = profileId(sheet);
  ProfileSheet ??= createPowerProfileSheet();
  const profile = sheet.children.get(id) ?? new ProfileSheet({ id, document: pool });
  return sheet.renderChild(profile, { focus: true });
}

export function activatePowerTabListeners(sheet, html) {
  const panel = html.querySelector('.pps-tab');
  sheet._ppsTabController?.abort();
  if (!panel) return;
  sheet._ppsTabController = new AbortController();
  panel.addEventListener('click', async event => {
    const button = event.target.closest('[data-pps-action]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    const actor = sheet.actor;
    const pool = getPool(actor);
    const action = button.dataset.ppsAction;
    if (!sheet.isSafeEditable) return;
    try {
      if (action === 'power-level') {
        if (sheet.isPlay) await rollPowerLevel(actor, { token: sheet.token });
        return;
      }
      if (action === 'subtract') return await adjustPool(pool, -1);
      if (action === 'add') return await adjustPool(pool, 1);
      if (action === 'empty') return await adjustPool(pool, 0, { set: true });
      if (action === 'fill') return await adjustPool(pool, poolMaximum(pool), { set: true });
      if (!sheet.isEdit) return;
      switch (action) {
        case 'configure': await openProfile(sheet, pool); break;
        case 'browse-abilities': openPowerBrowser(); break;
        case 'create-pool': await openProfile(sheet, await createPool(actor)); break;
        case 'create-ability': {
          const category = Object.hasOwn(POWER_CATEGORIES, button.dataset.category) ? button.dataset.category : 'common';
          const [ability] = await actor.createEmbeddedDocuments('Item', [{ name: 'New Power', type: ABILITY_TYPE, system: { powerCategory: category } }]);
          ability?.sheet.render({ force: true });
          break;
        }
      }
    } catch (error) { ui.notifications.error(error.message); }
  }, { signal: sheet._ppsTabController.signal });
}
