import { MODULE_ID, ABILITY_TYPE, DEFAULT_POOL_IMAGE, RESOURCE_TYPES, RESOURCE_DESCRIPTIONS, RESOURCE_POOL_DEFAULTS, GENERATION_TIMINGS, GENERATION_OPERATIONS } from "./config.mjs";
import { evaluateFormula } from "./formula.mjs";

const DESCRIPTION_BASELINE = 1;
const VISIBILITY_BASELINE = 1;
let legacyTemplates = false;

export function resourceDefinitions({ includeDeleted = false } = {}) {
  const saved = game.settings.get(MODULE_ID, "resources");
  const entries = Array.isArray(saved) ? saved : [];
  const byId = legacyTemplates ? new Map(entries.map(entry => [entry.id, entry])) : null;
  const defaults = entry => ({
    abilities: [], ...entry,
    showEsotericPowers: entry.showEsotericPowers ?? !['combatStamina', 'mana'].includes(entry.id),
    // Apply the revised defaults once; later choices saved in the settings menu take precedence.
    showUniquePowers: ['combatStamina', 'mana'].includes(entry.id) && entry.visibilityBaseline !== VISIBILITY_BASELINE
      ? false : entry.showUniquePowers ?? true,
    // Saved world text, including intentional clears and older unmarked presets, takes precedence.
    description: entry.description ?? RESOURCE_DESCRIPTIONS[entry.id] ?? "",
    maximum: entry.maximum ?? RESOURCE_POOL_DEFAULTS[entry.id]?.maximum ?? "@attributes.hd.total",
    generation: (entry.generation ?? RESOURCE_POOL_DEFAULTS[entry.id]?.generation ?? []).map(rule => ({ ...rule })),
    reset: (entry.reset ?? RESOURCE_POOL_DEFAULTS[entry.id]?.reset ?? []).map(rule => ({ ...rule })),
  });
  const available = legacyTemplates ? [
    ...Object.entries(RESOURCE_TYPES).map(([id, name]) => defaults({ name, ...byId.get(id), id })),
    ...entries.filter(entry => !(entry.id in RESOURCE_TYPES)).map(entry => defaults(entry)),
  ] : entries.map(entry => defaults({ name: RESOURCE_TYPES[entry.id] ?? entry.id, ...entry }));
  return available.filter(entry => includeDeleted || !entry.deleted).sort((a, b) =>
    (a.sort ?? Number.MAX_SAFE_INTEGER) - (b.sort ?? Number.MAX_SAFE_INTEGER) || a.name.localeCompare(b.name));
}

/** Capture the previous world state before this session's formula migration marks a new world. */
export function prepareResourceTemplates() {
  legacyTemplates = !game.settings.get(MODULE_ID, 'resourceTemplatesInitialized')
    && (game.settings.get(MODULE_ID, 'powerFormulaMigration')
      || game.settings.get(MODULE_ID, 'resources').length > 0);
}

/** Preserve old implicit templates once; new worlds keep an empty preset collection. */
export async function initializeResourceTemplates() {
  if (!game.users.activeGM?.isSelf || game.settings.get(MODULE_ID, 'resourceTemplatesInitialized')) return;
  try {
    if (legacyTemplates) {
      const saved = game.settings.get(MODULE_ID, 'resources');
      const ids = new Set(saved.map(entry => entry.id));
      const missing = resourceDefinitions({ includeDeleted: true }).filter(entry => !ids.has(entry.id));
      if (missing.length) await game.settings.set(MODULE_ID, 'resources', [...saved, ...missing]);
    }
    await game.settings.set(MODULE_ID, 'resourceTemplatesInitialized', true);
    legacyTemplates = false;
  } catch (error) {
    console.error('PF1 Powers | Could not preserve legacy Power Pool templates', error);
    ui.notifications.error('Existing Power Pool templates could not be saved. Reload to retry; see the console for details.');
  }
}

export function resourceChoices(options) {
  return Object.fromEntries(resourceDefinitions(options).map(entry => [entry.id, entry.name]));
}

async function resolvePower(uuid) {
  const item = await foundry.utils.fromUuid(uuid);
  if (!item) throw new Error(`Power source unavailable: ${uuid}`);
  if (item?.documentName !== "Item" || item.type !== ABILITY_TYPE) throw new Error(`Choose a Power item: ${uuid}`);
  if (!item.testUserPermission(game.user, "OBSERVER")) throw new Error("You cannot read this Power.");
  return item;
}

// Presets store references, not embedded documents. Resolve only for display or a grant.
async function optionalPower(uuid) {
  try { return await resolvePower(uuid); }
  catch { return null; }
}

function resourceSettingsData(entries) {
  return entries.map(({ id, name, img, abilities, showUniquePowers, showEsotericPowers, description, maximum, generation, reset, deleted }, sort) => ({
    id, name, ...(img ? { img } : {}), abilities: [...abilities], showUniquePowers, showEsotericPowers, visibilityBaseline: VISIBILITY_BASELINE,
    description, descriptionBaseline: DESCRIPTION_BASELINE, maximum,
    generation: generation.map(rule => ({ ...rule })), reset: reset.map(rule => ({ ...rule })), sort,
    ...(deleted ? { deleted: true } : {}),
  }));
}

function validateResourceSettings(entries) {
  if (!Array.isArray(entries)) throw new Error('Power Pools must be a list.');
  const ids = new Set(), names = new Set();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string'
      || !/^[a-zA-Z0-9_-]+$/.test(entry.id) || ['__proto__', 'constructor', 'prototype'].includes(entry.id) || ids.has(entry.id)) {
      throw new Error('Each Power Pool needs a unique, valid ID.');
    }
    ids.add(entry.id);
    // Image paths are optional in format 1. Apply the same validation as Item.img.
    if (entry.img !== undefined && (typeof entry.img !== "string"
      || (entry.img && foundry.documents.Item.schema.fields.img.validate(entry.img)))) {
      throw new Error(`${entry.name}: choose a valid pool image or clear the image field.`);
    }
    if (typeof entry.name !== 'string' || typeof entry.description !== 'string' || typeof entry.maximum !== 'string'
      || typeof entry.showUniquePowers !== 'boolean' || typeof entry.showEsotericPowers !== 'boolean'
      || (entry.deleted !== undefined && typeof entry.deleted !== 'boolean')
      || !Array.isArray(entry.abilities) || entry.abilities.some(uuid => typeof uuid !== 'string' || !uuid.trim())
      || !Array.isArray(entry.generation) || !Array.isArray(entry.reset)) {
      throw new Error(`Invalid settings for Power Pool ${entry.id}.`);
    }
    for (const rules of [entry.generation, entry.reset]) {
      const ruleIds = new Set();
      for (const rule of rules) {
        if (!rule || typeof rule.id !== 'string' || !rule.id || ruleIds.has(rule.id)
          || !Object.hasOwn(GENERATION_TIMINGS, rule.timing) || !Object.hasOwn(GENERATION_OPERATIONS, rule.operation)
          || typeof rule.formula !== 'string' || !rule.formula.trim()) {
          throw new Error(`${entry.name}: choose a valid timing, rule, and amount.`);
        }
        ruleIds.add(rule.id);
      }
    }
    if (entry.deleted) continue;
    if (!entry.name.trim()) throw new Error('Each Power Pool needs a name.');
    if (!entry.maximum.trim()) throw new Error(`${entry.name}: enter a Maximum Pool formula.`);
    const name = entry.name.trim().toLowerCase();
    if (names.has(name)) throw new Error('Power Pool names must be unique.');
    names.add(name);
    for (const uuid of entry.abilities) {
      const link = foundry.utils.parseUuid(uuid);
      if (link?.type !== "Item" || !link.id || /\s/.test(uuid) || uuid.split(".").some(part => !part)) {
        throw new Error(`${entry.name}: invalid default Power UUID.`);
      }
    }
  }
}

/** A portable settings snapshot; Power documents stay in their original compendiums. */
export async function exportResourceSettings(entries) {
  validateResourceSettings(entries);
  return JSON.stringify({ module: MODULE_ID, format: 1, resources: resourceSettingsData(entries) }, null, 2);
}

export async function importResourceSettings(json) {
  let data;
  try { data = JSON.parse(json); }
  catch { throw new Error('Choose a valid Power Pools JSON file.'); }
  if (data?.module !== MODULE_ID || data?.format !== 1) throw new Error('Choose a supported PF1 Powers settings export.');
  validateResourceSettings(data.resources);
  return resourceSettingsData(data.resources);
}

/** Track only module-granted copies, so switching resources preserves independently acquired Items. */
export async function changeResource(pool, resource, name, { grantOnly = false } = {}) {
  const definition = resourceDefinitions().find(entry => entry.id === resource);
  if (!definition) throw new Error("Choose a Power Pool from the list.");
  const actor = pool.actor;
  const update = { name, [`flags.${MODULE_ID}.resource`]: resource };
  if ((pool.getFlag(MODULE_ID, "resource") ?? "naturalKi") !== resource) {
    update.img = definition.img || DEFAULT_POOL_IMAGE;
    const data = actor.getRollData();
    const ability = pool.getFlag(MODULE_ID, "ability") ?? "wis";
    const powers = { ...data.powers, ability, abilityMod: data.abilities?.[ability]?.mod ?? 0, level: data.attributes?.hd?.total ?? 0 };
    const maximum = Math.max(0, Math.floor(evaluateFormula(definition.maximum, {
      ...data, powers,
    })));
    update["system.uses.maxFormula"] = definition.maximum;
    update["system.uses.value"] = Math.min(maximum, Math.max(0, pool.system.uses.value ?? 0));
    update[`flags.${MODULE_ID}.generation`] = definition.generation.map(rule => ({ ...rule }));
    update[`flags.${MODULE_ID}.reset`] = definition.reset.map(rule => ({ ...rule }));
  }
  const required = new Set(definition.abilities);
  const granted = actor.items.filter(item => item.getFlag(MODULE_ID, "resourceGrant"));
  const remove = grantOnly ? [] : granted.filter(item => !required.has(item.getFlag(MODULE_ID, "resourceGrant").uuid));
  const keep = granted.filter(item => !remove.includes(item));
  const create = [], missing = [];
  for (const uuid of required) {
    if (keep.some(item => item.getFlag(MODULE_ID, "resourceGrant").uuid === uuid)) continue;
    if (actor.items.some(item => !granted.includes(item) && (item._stats?.compendiumSource === uuid || item.getFlag("core", "sourceId") === uuid))) continue;
    const source = await optionalPower(uuid);
    if (!source) {
      missing.push(uuid);
      continue;
    }
    const data = source.toObject();
    delete data._id;
    data.flags ??= {};
    data.flags[MODULE_ID] = { ...data.flags[MODULE_ID], resourceGrant: { resource, uuid } };
    create.push(data);
  }
  const created = create.length ? await actor.createEmbeddedDocuments("Item", create, { [MODULE_ID]: { resourceGrant: true } }) : [];
  try { if (!grantOnly) await pool.update(update); }
  catch (error) {
    if (created.length) await actor.deleteEmbeddedDocuments("Item", created.map(item => item.id));
    throw error;
  }
  const retag = grantOnly ? [] : keep.filter(item => item.getFlag(MODULE_ID, "resourceGrant").resource !== resource);
  if (retag.length) await actor.updateEmbeddedDocuments("Item", retag.map(item => ({
    _id: item.id, [`flags.${MODULE_ID}.resourceGrant.resource`]: resource,
  })));
  if (remove.length) await actor.deleteEmbeddedDocuments("Item", remove.map(item => item.id));
  if (missing.length) {
    ui.notifications.warn(`${definition.name}: ${missing.length} default Power${missing.length === 1 ? " was" : "s were"} unavailable. Use Grant Missing Powers in the profile when the sources are available.`);
  } else if (grantOnly) {
    ui.notifications.info(created.length ? `Granted ${created.length} default Power${created.length === 1 ? "" : "s"}.` : "All default Powers are already present.");
  }
  return pool;
}

/** A normal drop, import, or duplicate is an independent acquisition. */
export function prepareResourceGrant(item, _data, options = {}) {
  if (item.getFlag(MODULE_ID, "resourceGrant") && !options[MODULE_ID]?.resourceGrant) {
    const flags = foundry.utils.deepClone(item.flags);
    delete flags[MODULE_ID].resourceGrant;
    item.updateSource({ flags }, { recursive: false });
  }
}

export function createResourceSettings() {
  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
  return class ResourceSettings extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "pps-resources",
      tag: "form",
      classes: ["pf1", "settings", "pps-resource-settings"],
      window: { title: "Power Pools", icon: "fa-solid fa-book", contentClasses: ["standard-form"], resizable: true },
      position: { width: 780, height: 680 },
      form: { handler: this._savePools, closeOnSubmit: true, submitOnChange: false },
      actions: {
        selectPool: this._onPoolAction, addPool: this._onPoolAction, removePool: this._onPoolAction,
        moveUp: this._onPoolAction, moveDown: this._onPoolAction, alphabetize: this._onPoolAction,
        addRule: this._onPoolAction, removeRule: this._onPoolAction, removePower: this._onPoolAction,
        importPools: this._onPoolAction, exportPools: this._onPoolAction, pickImage: this._pickImage,
      },
    };

    static PARTS = {
      main: { template: `modules/${MODULE_ID}/templates/resources.hbs`, scrollable: [".pps-resource-list", ".pps-resource-body"] },
    };

    // Keep the draft independent of saved settings until the GM submits the form.
    entries = resourceDefinitions({ includeDeleted: true }).map(entry => ({ ...entry, abilities: [...entry.abilities] }));
    selectedId = null;

    async _prepareContext(options) {
      const context = await super._prepareContext(options);
      const powers = new Map();
      const resolve = uuid => {
        if (!powers.has(uuid)) powers.set(uuid, optionalPower(uuid));
        return powers.get(uuid);
      };
      const visible = this.entries.filter(entry => !entry.deleted);
      if (!visible.some(entry => entry.id === this.selectedId)) this.selectedId = visible[0]?.id ?? null;
      const resources = await Promise.all(visible.map(async (entry, index) => {
        const links = await Promise.all(entry.abilities.map(async uuid => {
          const item = await resolve(uuid);
          return { uuid, name: item?.name, unavailable: !item };
        }));
        return {
          ...entry, selected: entry.id === this.selectedId, canMoveUp: index > 0, canMoveDown: index < visible.length - 1,
          powers: links, unavailable: links.filter(link => link.unavailable).length,
        };
      }));
      const selected = resources.find(entry => entry.selected);
      if (selected) {
        selected.imagePreview = selected.img || DEFAULT_POOL_IMAGE;
        selected.ruleGroups = [
          { key: "generation", label: "Generation", rules: selected.generation },
          { key: "reset", label: "Reset", rules: selected.reset },
        ];
        selected.preview = foundry.utils.cleanHTML(selected.description);
      }
      const unavailable = resources.reduce((sum, entry) => sum + entry.unavailable, 0);
      return { ...context, resources, selected, unavailable, timings: GENERATION_TIMINGS, operations: GENERATION_OPERATIONS };
    }

    _onRender(context, options) {
      super._onRender(context, options);
      const root = this.element;
      new foundry.applications.ux.DragDrop.implementation({
        dropSelector: "[data-resource-id]", permissions: { drop: () => game.user.isGM },
        callbacks: { drop: this._onDrop.bind(this) },
      }).bind(root);
    }

    static _pickImage() {
      const picker = this.form.querySelector('file-picker[data-field="img"]');
      if (picker.button) picker.button.click();
      else picker.focus();
    }

    _onChangeForm(config, event) {
      const input = event.target;
      if (input.matches("[data-resource-import]")) return this._onImport(event);
      if (input.matches('file-picker[data-field="img"]')) {
        this.form.querySelector('[data-action="pickImage"] img').src = input.value.trim() || DEFAULT_POOL_IMAGE;
        return;
      }
      if (input.matches("prose-mirror")) {
        this.readEntry();
        return this.render();
      }
      if (input.matches('[data-field="name"]')) {
        const label = this.form.querySelector('.pps-resource-list [aria-pressed="true"] span');
        if (label) label.textContent = input.value.trim() || "Unnamed Pool";
      }
      return super._onChangeForm(config, event);
    }

    readEntry() {
      const card = this.form.querySelector(".pps-resource-body[data-resource-id]");
      if (!card) return;
      const entry = this.entries.find(entry => entry.id === card.dataset.resourceId);
      if (!entry) return;
      entry.name = card.querySelector('[data-field="name"]').value.trim();
      entry.img = card.querySelector('[data-field="img"]').value.trim();
      entry.showUniquePowers = card.querySelector('[data-field="showUniquePowers"]').checked;
      entry.showEsotericPowers = card.querySelector('[data-field="showEsotericPowers"]').checked;
      entry.maximum = card.querySelector('[data-field="maximum"]').value.trim();
      entry.description = card.querySelector("prose-mirror").value;
      for (const kind of ["generation", "reset"]) {
        entry[kind] = [...card.querySelectorAll(`.pps-preset-rule[data-kind="${kind}"]`)].map(row => ({
          id: row.dataset.ruleId,
          ...Object.fromEntries(["timing", "operation", "formula"].map(field => [field,
            row.querySelector(`[data-resource-rule-field="${field}"]`).value.trim(),
          ])),
        }));
      }
    }

    async _onImport(event) {
      const input = event.target;
      const file = input.files[0];
      if (!file || !game.user.isGM) return;
      try {
        this.entries = await importResourceSettings(await file.text());
        this.selectedId = null;
        await this.render();
        this._showSelection();
      } catch (error) { ui.notifications.error(error.message); }
      finally { input.value = ""; }
    }

    _showSelection() {
      this.element.querySelector(".pps-resource-list [aria-pressed=true]")?.scrollIntoView({ block: "nearest" });
      const body = this.element.querySelector(".pps-resource-body");
      if (body) body.scrollTop = 0;
    }

    static async _onPoolAction(event, control) {
      event.preventDefault();
      if (!game.user.isGM) return;
      const action = control.dataset.action;
      this.readEntry();
      const previous = this.selectedId;
      const id = control.closest("[data-resource-id]")?.dataset.resourceId;
      const entry = this.entries.find(entry => entry.id === id && !entry.deleted);
      try {
        switch (action) {
          case "importPools":
            this.form.querySelector("[data-resource-import]").click();
            return;
          case "exportPools": {
            const json = await exportResourceSettings(this.entries);
            foundry.utils.saveDataToFile(json, "application/json", "pf1-power-pools.json");
            return;
          }
          case "selectPool":
            this.selectedId = entry.id;
            break;
          case "addPool":
            this.selectedId = `resource-${foundry.utils.randomID(8)}`;
            this.entries.unshift({ id: this.selectedId, name: "New Power Pool", abilities: [],
              showUniquePowers: true, showEsotericPowers: true, description: "", maximum: "@attributes.hd.total",
              generation: [], reset: [] });
            break;
          case "alphabetize":
            this.entries.sort((a, b) => a.name.localeCompare(b.name));
            break;
          case "moveUp":
          case "moveDown": {
            const visible = this.entries.filter(entry => !entry.deleted);
            const neighbor = visible[visible.indexOf(entry) + (action === "moveUp" ? -1 : 1)];
            if (!neighbor) return;
            const current = this.entries.indexOf(entry), target = this.entries.indexOf(neighbor);
            [this.entries[current], this.entries[target]] = [neighbor, entry];
            break;
          }
          case "removePool": {
            const visible = this.entries.filter(entry => !entry.deleted);
            const index = visible.indexOf(entry);
            entry.deleted = true;
            this.selectedId = (visible[index + 1] ?? visible[index - 1])?.id ?? null;
            break;
          }
          case "removePower":
            entry.abilities = entry.abilities.filter(uuid => uuid !== control.closest("[data-power-uuid]").dataset.powerUuid);
            break;
          case "addRule": {
            const kind = control.dataset.kind;
            entry[kind].push({ id: foundry.utils.randomID(8), timing: "day",
              operation: kind === "reset" ? "set" : "add", formula: kind === "reset" ? "0" : "1" });
            break;
          }
          case "removeRule": {
            const row = control.closest("[data-rule-id]");
            entry[row.dataset.kind] = entry[row.dataset.kind].filter(rule => rule.id !== row.dataset.ruleId);
            break;
          }
        }
        await this.render();
        if (previous !== this.selectedId) this._showSelection();
        if (action === "addPool") this.form.querySelector('[data-field="name"]')?.select();
      } catch (error) { ui.notifications.error(error.message); }
    }

    async _onDrop(event) {
      event.preventDefault();
      const id = event.target.closest("[data-resource-id]")?.dataset.resourceId;
      if (!id || !game.user.isGM) return;
      try {
        const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
        if (data.type !== "Item") throw new Error("Drop a Power item here.");
        const power = await resolvePower(data.uuid);
        this.readEntry();
        const entry = this.entries.find(entry => entry.id === id && !entry.deleted);
        if (!entry || entry.abilities.includes(power.uuid)) return;
        entry.abilities.push(power.uuid);
        await this.render();
      } catch (error) { ui.notifications.error(error.message); }
    }

    static async _savePools() {
      if (!game.user.isGM) throw new Error("Only a GM can configure Power Pools.");
      this.readEntry();
      validateResourceSettings(this.entries);
      await game.settings.set(MODULE_ID, "resources", resourceSettingsData(this.entries));
    }
  };
}

export function registerResourceSettings() {
  game.settings.register(MODULE_ID, 'resourceTemplatesInitialized', {
    scope: 'world', config: false, type: Boolean, default: false,
    onChange: initialized => { if (initialized) legacyTemplates = false; },
  });
  game.settings.register(MODULE_ID, "resources", {
    scope: "world", config: false, type: Array, default: [],
    onChange: () => {
      const applications = new Set([...Object.values(ui.windows ?? {}), ...foundry.applications.instances.values()]);
      for (const app of applications) {
        if (["character", "npc"].includes(app.actor?.type) || app.item?.type === ABILITY_TYPE) app.render(false);
      }
    },
  });
  game.settings.registerMenu(MODULE_ID, "resources", {
    name: "Power Pools", label: "Configure Power Pools", hint: "Set pool order, images, descriptions, default powers, and Exceptional and Esoteric Powers visibility.",
    icon: "fa-solid fa-list", type: createResourceSettings(), restricted: true,
  });
  Hooks.once('setup', prepareResourceTemplates);
  Hooks.once('ready', initializeResourceTemplates);
}
