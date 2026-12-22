import {
  MODULE_ID, ABILITY_TYPE, POWER_CATEGORIES, GENERATION_TIMINGS, GENERATION_OPERATIONS,
} from "./config.mjs";
import {
  getPool, poolSettings, poolName, poolDisplayName, poolMaximum, powerRollData, evaluateFormula,
  poolCreationData, adjustPool, applyPoolRules, withPoolLock, rollPowerLevel,
} from "./pool.mjs";
import { resourceDefinitions, changeResource } from "./resources.mjs";
import { openPowerBrowser } from './browser.mjs';
import { powerTooltipContext } from './summary.mjs';

const creating = new WeakMap();
const CONFIG_PANEL = "pps-pool-config";
export const DESCRIPTION_PATH = `flags.${MODULE_ID}.description`;

export function powerDescription(actor) {
  return actor.getFlag(MODULE_ID, "description") ?? getPool(actor)?.system.description.value ?? "";
}

/** Keep backing pools hidden and opt powers into native combat grouping without changing actor data. */
export function preparePowerSheetItems(wrapped, context, ...args) {
  const items = context.items;
  context.items = items.filter(item => item.type === ABILITY_TYPE ? item.document?.system.showInCombat === true
    : !(item.type === 'feat' && item.document?.flags?.[MODULE_ID]?.pool === true));
  try { return wrapped(context, ...args); }
  finally { context.items = items; }
}

/** Insert the tab before PF1 restores expanded summaries and Foundry binds navigation. */
export function registerActorTab() {
  const PFActorSheet = pf1.applications.actor.ActorSheetPF;
  // PF1 fills in section ids/paths and localization at setup, after modules' init hooks.
  pf1.config.sheetSections.combat[MODULE_ID] = {
    label: 'Powers', filters: [{ type: ABILITY_TYPE }], sort: 17_000,
  };
  PFActorSheet.EDIT_TRACKING = [...(PFActorSheet.EDIT_TRACKING ?? []), DESCRIPTION_PATH];
  const renderInner = async function (wrapped, ...args) {
    const html = await wrapped(...args);
    if (this instanceof PFActorSheet && ['character', 'npc'].includes(this.actor.type)) {
      await renderPowerTab(this, html, args[0]);
      // A disabled tab has no summaries for PF1 to restore on the new form.
      if (!(html[0] ?? html).querySelector('.pps-tab')) {
        for (const id of this._expandedItems ?? []) {
          if (id.startsWith('power-systems.')) this._expandedItems.delete(id);
        }
      }
    }
    return html;
  };
  const activateListeners = function (wrapped, html) {
    wrapped(html);
    activatePowerTabListeners(this, html);
  };
  const activateEditor = function (wrapped, name, options, initialContent) {
    if (name === DESCRIPTION_PATH && (initialContent == null || (initialContent === "" && this.actor.getFlag(MODULE_ID, "description") === undefined))) {
      initialContent = powerDescription(this.actor);
    }
    return wrapped(name, options, initialContent);
  };
  for (const [prototype, path, method, wrapper] of [
    [ActorSheet.prototype, "ActorSheet", "_renderInner", renderInner],
    [PFActorSheet.prototype, "pf1.applications.actor.ActorSheetPF", "_prepareItems", preparePowerSheetItems],
    [PFActorSheet.prototype, "pf1.applications.actor.ActorSheetPF", "activateListeners", activateListeners],
    [PFActorSheet.prototype, "pf1.applications.actor.ActorSheetPF", "activateEditor", activateEditor],
    [PFActorSheet.prototype, "pf1.applications.actor.ActorSheetPF", "_getTooltipContext", powerTooltipContext],
  ]) {
    if (globalThis.libWrapper) {
      libWrapper.register(MODULE_ID, `${path}.prototype.${method}`, wrapper, method === '_getTooltipContext' ? 'MIXED' : 'WRAPPER');
    } else {
      const original = prototype[method];
      prototype[method] = function (...args) { return wrapper.call(this, original.bind(this), ...args); };
    }
  }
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

export async function renderPowerTab(sheet, html, context = {}) {
  if (!['character', 'npc'].includes(sheet.actor.type)) return;
  const root = html instanceof HTMLElement ? html : html[0];
  const nav = root.querySelector("nav.tabs[data-group='primary']");
  const body = root.querySelector("section.primary-body");
  if (!nav || !body || body.querySelector(".pps-tab")) return;

  const actor = sheet.actor;
  const enabled = actor.getFlag(MODULE_ID, "enabled") === true;
  const baseSetup = body.querySelector(".base-setup");
  if (baseSetup && !baseSetup.querySelector(".pps-usage")) {
    const content = await renderTemplate(`modules/${MODULE_ID}/templates/power-usage.hbs`, { enabled, editable: sheet.isEditable });
    const spellbooks = baseSetup.querySelector(".spellbook-usage");
    if (spellbooks) spellbooks.insertAdjacentHTML("beforeend", content);
    else baseSetup.insertAdjacentHTML("beforeend", content);
  }
  if (!enabled) return;
  const pool = getPool(actor);
  const settings = poolSettings(pool);
  const definitions = resourceDefinitions({ includeDeleted: true });
  const definition = definitions.find(entry => entry.id === settings.resource);
  const showUniquePowers = settings.uniquePowers[settings.resource] ?? definition?.showUniquePowers ?? true;
  const showEsotericPowers = settings.esotericPowers[settings.resource] ?? definition?.showEsotericPowers ?? true;
  const resources = Object.fromEntries(definitions.filter(entry => !entry.deleted).map(entry => [entry.id, entry.name]));
  if (pool && !Object.hasOwn(resources, settings.resource)) resources[settings.resource] = definition?.name ?? pool.name;
  const preparedItems = new Map((context.items ?? []).map(item => [item.id, item]));
  const rollData = context.rollData ?? actor.getRollData();
  const abilities = actor.items.filter(item => item.type === ABILITY_TYPE)
    .sort((a, b) => a.sort - b.sort).map(item => ({
      id: item.id, name: item.name, img: item.img, cost: item.getPowerCostLabel?.(rollData) ?? item.getDefaultChargeFormula(),
      category: Object.hasOwn(POWER_CATEGORIES, item.system.powerCategory) ? item.system.powerCategory : 'common',
      atWill: item.system.cooldown?.atWill !== false,
      cooldown: item.system.cooldown, cooldownUses: item.cooldownUses,
      enabled: item.isActive,
      hasAction: preparedItems.get(item.id)?.hasAction ?? item.hasAction,
      labels: preparedItems.get(item.id)?.labels ?? item.getLabels(),
    }));
  sheet._hiddenElems[CONFIG_PANEL] ??= true;
  const data = {
    pool, settings, editable: sheet.isEditable, resources, showUniquePowers, showEsotericPowers,
    powerAbilities: pf1.config.abilities,
    abilityName: pf1.config.abilities[settings.ability] ?? settings.ability,
    hasVariant: !!settings.variant.trim(),
    timings: GENERATION_TIMINGS, operations: GENERATION_OPERATIONS,
    resourceName: poolDisplayName(pool, definitions),
    poolBaseName: definition?.name ?? resources[settings.resource],
    variantName: settings.variant.trim(),
    ruleGroups: [{ key: "generation", label: "Generation", rules: settings.generation }, { key: "reset", label: "Reset", rules: settings.reset }],
    configurationHidden: sheet._hiddenElems[CONFIG_PANEL],
    descriptionEditorButton: foundry.utils.getProperty(context._editorState, DESCRIPTION_PATH) ?? true,
    maximum: 0, value: 0, powerLevel: 0, dc: 0,
    powerGroups: Object.entries(POWER_CATEGORIES).filter(([key]) => (key !== 'unique' || showUniquePowers) && (key !== 'esoteric' || showEsotericPowers))
      .map(([key, label]) => ({ key, label: `${label} Powers`, abilities: abilities.filter(ability => ability.category === key) })),
  };
  if (pool) {
    try {
      const resource = rollData.powers ?? powerRollData(actor, rollData);
      if (resource.error) throw new Error(resource.error);
      data.maximum = resource.max;
      data.value = resource.value;
      data.dc = resource.dc;
      data.powerLevel = resource.level + resource.abilityMod;
    } catch (error) { data.error = error.message; }
    let description = "";
    if (data.hasVariant) {
      description = data.descriptionEditorButton === false
        ? foundry.utils.getProperty(context, DESCRIPTION_PATH) : powerDescription(actor);
    }
    const enrich = text => text ? foundry.applications.ux.TextEditor.implementation.enrichHTML(text, {
      async: true, secrets: actor.isOwner, relativeTo: pool, rollData,
    }) : "";
    [data.poolDescription, data.description] = await Promise.all([enrich(definition?.description), enrich(description)]);
  }
  const content = await renderTemplate(`modules/${MODULE_ID}/templates/power-tab.hbs`, data);
  if (body.querySelector(".pps-tab")) return;
  const link = document.createElement("a");
  link.className = "item";
  link.dataset.tab = "power-systems";
  link.dataset.group = "primary";
  link.textContent = "Powers";
  const spellbook = nav.querySelector('[data-tab="spellbook"]');
  const buffs = nav.querySelector('[data-tab="buffs"]');
  if (buffs) {
    // Native NPC sheets put Buffs before Spells; keep the same group order as characters.
    if (spellbook) buffs.before(spellbook);
    buffs.before(link);
  } else if (spellbook) spellbook.after(link);
  else nav.append(link);
  body.insertAdjacentHTML("beforeend", content);
}

export function activatePowerTabListeners(sheet, html) {
  const root = html instanceof HTMLElement ? html : html[0];
  const panel = root.querySelector(".pps-tab");
  if (!panel) return;
  const actor = sheet.actor;

  panel.addEventListener("click", async event => {
    if (event.target.matches('span[data-pps-cooldown="value"], span[data-pps-value]')) {
      event.preventDefault();
      event.stopPropagation();
      if (sheet.isEditable) sheet._onSpanTextInput(event, onChange);
      return;
    }
    const button = event.target.closest("[data-pps-action]");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    const action = button.dataset.ppsAction;
    if (action === "power-level") {
      try { await rollPowerLevel(actor, { token: sheet.token }); }
      catch (error) { ui.notifications.error(error.message); }
      return;
    }
    if (!sheet.isEditable) return;
    button.disabled = true;
    try {
      const currentPool = getPool(actor);
      switch (action) {
        case "browse-abilities": openPowerBrowser(); break;
        case "create-pool": await createPool(actor); break;
        case "delete-pool": await currentPool.deleteDialog({
          window: { title: `Delete Power Pool: ${currentPool.name}` },
          content: '<p>Delete this Power Pool and its current points? Acquired powers will be kept.</p>',
          rejectClose: false, modal: true,
        }); break;
        case "subtract": await adjustPool(currentPool, -1); break;
        case "empty": await adjustPool(currentPool, 0, { set: true }); break;
        case "add": await adjustPool(currentPool, 1); break;
        case "fill": await adjustPool(currentPool, poolMaximum(currentPool), { set: true }); break;
        case "add-rule": await editPoolRule(currentPool, button.dataset.kind, null, "add"); break;
        case "remove-rule": {
          const row = button.closest("[data-rule-id]");
          await editPoolRule(currentPool, row.dataset.kind, row.dataset.ruleId, "remove");
          break;
        }
        case "run-rule": {
          const row = button.closest("[data-rule-id]");
          await applyPoolRules(currentPool, { kind: row.dataset.kind, ruleId: row.dataset.ruleId });
          break;
        }
        case "create-ability": {
          const category = Object.hasOwn(POWER_CATEGORIES, button.dataset.category) ? button.dataset.category : 'common';
          const [ability] = await actor.createEmbeddedDocuments("Item", [{ name: "New Power", type: ABILITY_TYPE, system: { powerCategory: category } }]);
          ability?.sheet.render(true);
          break;
        }
      }
    } catch (error) { ui.notifications.error(error.message); }
    finally { button.disabled = false; }
  });

  panel.addEventListener('change', onChange);
  async function onChange(event) {
    const input = event.target;
    if (!input.matches("[data-pps-field], [data-pps-value], [data-pps-rule-field], [data-pps-cooldown]")) return;
    event.stopPropagation();
    if (!sheet.isEditable) return;
    try {
      const currentPool = getPool(actor);
      if (input.hasAttribute('data-pps-cooldown')) {
        const item = actor.items.get(input.closest('[data-pps-item]').dataset.ppsItem);
        const value = Number(input.value);
        if (!item?.hasLimitedUses || input.dataset.ppsCooldown !== 'value' || !Number.isSafeInteger(value) || value < 0 || value > item.system.cooldown.max) throw new Error('Choose whole, non-negative uses; Uses Left cannot exceed Maximum Uses.');
        if (value !== item.system.cooldown.value) await item.update({ 'system.cooldown.value': value });
      } else if (input.hasAttribute("data-pps-value")) await adjustPool(currentPool, Number(input.value), { set: true });
      else if (input.hasAttribute("data-pps-rule-field")) {
        const row = input.closest("[data-rule-id]");
        await editPoolRule(currentPool, row.dataset.kind, row.dataset.ruleId, input.dataset.ppsRuleField, input.value);
      } else await savePoolField(currentPool, input.dataset.ppsField, input.type === "checkbox" ? input.checked : input.value);
    } catch (error) {
      ui.notifications.error(error.message);
      sheet.render(false);
    }
  }

}
