import { MODULE_ID, ABILITY_TYPE, RESOURCE_TYPES, RESOURCE_DESCRIPTIONS, RESOURCE_POOL_DEFAULTS, GENERATION_TIMINGS, GENERATION_OPERATIONS } from "./config.mjs";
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
  const item = await fromUuid(uuid);
  if (item?.documentName !== "Item" || item.type !== ABILITY_TYPE) throw new Error(`Choose a Power item: ${uuid}`);
  if (!item.testUserPermission(game.user, "OBSERVER")) throw new Error(`You cannot read ${item.name}.`);
  return item;
}

function resourceSettingsData(entries) {
  return entries.map(({ id, name, abilities, showUniquePowers, showEsotericPowers, description, maximum, generation, reset, deleted }, sort) => ({
    id, name, abilities: [...abilities], showUniquePowers, showEsotericPowers, visibilityBaseline: VISIBILITY_BASELINE,
    description, descriptionBaseline: DESCRIPTION_BASELINE, maximum,
    generation: generation.map(rule => ({ ...rule })), reset: reset.map(rule => ({ ...rule })), sort,
    ...(deleted ? { deleted: true } : {}),
  }));
}

async function validateResourceSettings(entries) {
  if (!Array.isArray(entries)) throw new Error('Power Pools must be a list.');
  const ids = new Set(), names = new Set(), powers = new Set();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string'
      || !/^[a-zA-Z0-9_-]+$/.test(entry.id) || ['__proto__', 'constructor', 'prototype'].includes(entry.id) || ids.has(entry.id)) {
      throw new Error('Each Power Pool needs a unique, valid ID.');
    }
    ids.add(entry.id);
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
    for (const uuid of entry.abilities) powers.add(uuid);
  }
  await Promise.all([...powers].map(async uuid => {
    try { await resolvePower(uuid); }
    catch (error) { throw new Error(`Default Power ${uuid}: ${error.message} Its source must be available in this world.`); }
  }));
}

/** A portable settings snapshot; Power documents stay in their original compendiums. */
export async function exportResourceSettings(entries) {
  await validateResourceSettings(entries);
  return JSON.stringify({ module: MODULE_ID, format: 1, resources: resourceSettingsData(entries) }, null, 2);
}

export async function importResourceSettings(json) {
  let data;
  try { data = JSON.parse(json); }
  catch { throw new Error('Choose a valid Power Pools JSON file.'); }
  if (data?.module !== MODULE_ID || data?.format !== 1) throw new Error('Choose a supported PF1 Powers settings export.');
  await validateResourceSettings(data.resources);
  return resourceSettingsData(data.resources);
}

/** Track only module-granted copies, so switching resources preserves independently acquired Items. */
export async function changeResource(pool, resource, name) {
  const definition = resourceDefinitions().find(entry => entry.id === resource);
  if (!definition) throw new Error("Choose a Power Pool from the list.");
  const actor = pool.actor;
  const update = { name, [`flags.${MODULE_ID}.resource`]: resource };
  if ((pool.getFlag(MODULE_ID, "resource") ?? "naturalKi") !== resource) {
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
  const remove = granted.filter(item => !required.has(item.getFlag(MODULE_ID, "resourceGrant").uuid));
  const keep = granted.filter(item => !remove.includes(item));
  const create = [];
  // Resolve every source before changing the character.
  for (const uuid of required) {
    if (keep.some(item => item.getFlag(MODULE_ID, "resourceGrant").uuid === uuid)) continue;
    if (actor.items.some(item => !granted.includes(item) && (item._stats?.compendiumSource === uuid || item.getFlag("core", "sourceId") === uuid))) continue;
    const source = await resolvePower(uuid);
    const data = source.toObject();
    delete data._id;
    data.flags ??= {};
    data.flags[MODULE_ID] = { ...data.flags[MODULE_ID], resourceGrant: { resource, uuid } };
    create.push(data);
  }
  const created = create.length ? await actor.createEmbeddedDocuments("Item", create, { [MODULE_ID]: { resourceGrant: true } }) : [];
  try { await pool.update(update); }
  catch (error) {
    if (created.length) await actor.deleteEmbeddedDocuments("Item", created.map(item => item.id));
    throw error;
  }
  const retag = keep.filter(item => item.getFlag(MODULE_ID, "resourceGrant").resource !== resource);
  if (retag.length) await actor.updateEmbeddedDocuments("Item", retag.map(item => ({
    _id: item.id, [`flags.${MODULE_ID}.resourceGrant.resource`]: resource,
  })));
  if (remove.length) await actor.deleteEmbeddedDocuments("Item", remove.map(item => item.id));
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
  return class ResourceSettings extends FormApplication {
    static get defaultOptions() {
      return foundry.utils.mergeObject(super.defaultOptions, {
        id: "pps-resources", title: "Powers: Power Pools", classes: ["pf1", "pps-resource-settings"],
        template: `modules/${MODULE_ID}/templates/resources.hbs`, width: 600, height: 650,
        closeOnSubmit: true, submitOnChange: false, dragDrop: [{ dropSelector: ".pps-resource-entry" }],
      });
    }

    constructor(...args) {
      super(...args);
      this.entries = resourceDefinitions({ includeDeleted: true });
      this.object = { descriptions: {} };
    }

    async getData() {
      // Share lookups only for this render; the next render resolves current documents again.
      const powers = new Map();
      const resolve = uuid => {
        if (!powers.has(uuid)) powers.set(uuid, fromUuid(uuid).catch(() => null));
        return powers.get(uuid);
      };
      const visible = this.entries.filter(entry => !entry.deleted);
      const resources = await Promise.all(visible.map(async (entry, index) => {
        this.object.descriptions[entry.id] = entry.description;
        return {
          ...entry, canMoveUp: index > 0, canMoveDown: index < visible.length - 1,
          ruleGroups: ["generation", "reset"].map(key => ({ key, label: key === "generation" ? "Generation" : "Reset", rules: entry[key] })),
          descriptionPath: `descriptions.${entry.id}`, powers: await Promise.all(entry.abilities.map(async uuid => {
            const item = await resolve(uuid);
            return { uuid, name: item?.name ?? "Unavailable power" };
          })),
        };
      }));
      return { resources, timings: GENERATION_TIMINGS, operations: GENERATION_OPERATIONS };
    }

    readEntries(formData = this._getSubmitData()) {
      for (const card of this.form.querySelectorAll("[data-resource-id]")) {
        const entry = this.entries.find(entry => entry.id === card.dataset.resourceId);
        entry.name = card.querySelector('[data-field="name"]').value.trim();
        entry.showUniquePowers = card.querySelector('[data-field="showUniquePowers"]').checked;
        entry.showEsotericPowers = card.querySelector('[data-field="showEsotericPowers"]').checked;
        entry.maximum = card.querySelector('[data-field="maximum"]').value.trim();
        for (const kind of ["generation", "reset"]) {
          entry[kind] = [...card.querySelectorAll(`.pps-preset-rule[data-kind="${kind}"]`)].map(row => ({
            id: row.dataset.ruleId,
            ...Object.fromEntries(["timing", "operation", "formula"].map(field => [field,
              row.querySelector(`[data-resource-rule-field="${field}"]`).value.trim(),
            ])),
          }));
        }
        entry.description = formData[`descriptions.${entry.id}`] ?? entry.description;
        entry.abilities = [...card.querySelectorAll("[data-power-uuid]")].map(element => element.dataset.powerUuid);
        entry.expanded = card.open;
      }
    }

    activateListeners(html) {
      super.activateListeners(html);
      html[0].querySelector('[data-resource-import]').addEventListener('change', async event => {
        const file = event.target.files[0];
        if (!file) return;
        try {
          if (!game.user.isGM) throw new Error('Only a GM can configure Power Pools.');
          const entries = await importResourceSettings(await file.text());
          this.entries = entries;
          this.object.descriptions = {};
          await this.render(false);
        } catch (error) { ui.notifications.error(error.message); }
        finally { event.target.value = ''; }
      });
      html[0].addEventListener("click", async event => {
        const control = event.target.closest("[data-resource-action]");
        if (!control) return;
        event.preventDefault();
        this.readEntries();
        const action = control.dataset.resourceAction;
        if (action === 'import') {
          html[0].querySelector('[data-resource-import]').click();
          return;
        }
        if (action === 'export') {
          try {
            if (!game.user.isGM) throw new Error('Only a GM can configure Power Pools.');
            const json = await exportResourceSettings(this.entries);
            const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
            const link = document.createElement('a');
            link.href = url;
            link.download = 'pf1-power-pools.json';
            link.click();
            URL.revokeObjectURL(url);
          } catch (error) { ui.notifications.error(error.message); }
          return;
        }
        if (action === "add") {
          this.entries.unshift({ id: `resource-${foundry.utils.randomID(8)}`, name: "New Power Pool", abilities: [], showUniquePowers: true, showEsotericPowers: true, description: "", maximum: "@attributes.hd.total", generation: [], reset: [], expanded: true });
        } else if (action === "alphabetize") {
          this.entries.sort((a, b) => a.name.localeCompare(b.name));
        } else {
          const entry = this.entries.find(entry => entry.id === control.closest("[data-resource-id]").dataset.resourceId);
          if (action === "remove-power") {
            entry.abilities = entry.abilities.filter(uuid => uuid !== control.closest("[data-power-uuid]").dataset.powerUuid);
          } else if (action === "add-rule") {
            const kind = control.dataset.kind;
            entry[kind].push({ id: foundry.utils.randomID(8), timing: "day", operation: kind === "reset" ? "set" : "add", formula: kind === "reset" ? "0" : "1" });
          } else if (action === "remove-rule") {
            const row = control.closest(".pps-preset-rule");
            entry[row.dataset.kind] = entry[row.dataset.kind].filter(rule => rule.id !== row.dataset.ruleId);
          } else if (action === "move-up" || action === "move-down") {
            const visible = this.entries.filter(entry => !entry.deleted);
            const neighbor = visible[visible.indexOf(entry) + (action === "move-up" ? -1 : 1)];
            if (!neighbor) return;
            const current = this.entries.indexOf(entry), target = this.entries.indexOf(neighbor);
            [this.entries[current], this.entries[target]] = [this.entries[target], this.entries[current]];
          } else if (action === "remove") entry.deleted = true;
        }
        this.render(false);
      });
    }

    _canDragDrop() { return game.user.isGM; }

    async _onDrop(event) {
      event.preventDefault();
      const card = event.target.closest("[data-resource-id]");
      if (!card) return;
      try {
        const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
        const power = await resolvePower(data.uuid);
        this.readEntries();
        const entry = this.entries.find(entry => entry.id === card.dataset.resourceId);
        if (!entry.abilities.includes(power.uuid)) entry.abilities.push(power.uuid);
        this.render(false);
      } catch (error) { ui.notifications.error(error.message); }
    }

    async _updateObject(_event, formData) {
      if (!game.user.isGM) throw new Error("Only a GM can configure Power Pools.");
      this.readEntries(formData);
      await validateResourceSettings(this.entries);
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
      for (const app of Object.values(ui.windows ?? {})) {
        if (["character", "npc"].includes(app.actor?.type) || app.item?.type === ABILITY_TYPE) app.render(false);
      }
    },
  });
  game.settings.registerMenu(MODULE_ID, "resources", {
    name: "Power Pools", label: "Configure Power Pools", hint: "Set pool order, descriptions, default powers, and Exceptional and Esoteric Powers visibility.",
    icon: "fa-solid fa-list", type: createResourceSettings(), restricted: true,
  });
  Hooks.once('setup', prepareResourceTemplates);
  Hooks.once('ready', initializeResourceTemplates);
}
