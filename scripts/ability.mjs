import { MODULE_ID, ABILITY_TYPE, POWER_SAVE_ACTION, CLASSIFICATIONS, COMPONENTS, COMPONENT_ABBREVIATIONS, AWAKENINGS, POWER_CATEGORIES, COOLDOWN_PERIODS, RESOURCE_TYPES } from "./config.mjs";
import { getPool, poolValue, poolMaximum, adjustPool, evaluateFormula } from "./pool.mjs";
import { linkedEquipment, prepareEquipment, isEquipment } from "./equipment.mjs";
import { resourceDefinitions } from "./resources.mjs";
import { parsePowerCost, powerCostDisplay, validatePowerCost, validatePowerCostField } from './costs.mjs';
import { powerSummaryData } from './summary.mjs';
import { migratePowerReferences } from './migration.mjs';

/** PF1 11.11 still uses template.json for native items; keep its action payloads intact. */
export function createAbilityModel() {
  const f = foundry.data.fields;
  const objects = () => new f.ArrayField(new f.ObjectField());
  const strings = () => new f.ArrayField(new f.StringField());
  return class PowerSystemAbilityModel extends foundry.abstract.TypeDataModel {
    static defineSchema() {
      const preparedDescriptors = new f.ObjectField();
      class DescriptorArrayField extends f.ArrayField {
        toObject(value) {
          // PF1 replaces the stored array with a prepared trait object. Keep its
          // native shape when serializing prepared data, without changing storage.
          if (Array.isArray(value?.base)) return preparedDescriptors.toObject(value);
          return super.toObject(value);
        }
      }
      return {
        description: new f.SchemaField({ value: new f.HTMLField(), instructions: new f.HTMLField() }),
        actions: new f.ArrayField(new f.ObjectField(), { initial: () => [{
          _id: foundry.utils.randomID(8), name: "Use", actionType: "other",
          activation: { type: "standard", cost: 1 },
        }] }),
        changes: objects(), contextNotes: objects(), scriptCalls: objects(), sources: objects(),
        tags: strings(), descriptors: new DescriptorArrayField(new f.StringField()), attackNotes: strings(), effectNotes: strings(),
        links: new f.ObjectField({ initial: { children: [], charges: [] } }),
        flags: new f.ObjectField({ initial: { boolean: {}, dictionary: {} } }),
        changeFlags: new f.ObjectField(), classSkills: new f.ObjectField(),
        tag: new f.StringField(), class: new f.StringField(),
        subType: new f.StringField({ initial: "misc" }),
        abilityType: new f.StringField({ choices: ["ex", "su", "sp", "na"], initial: "su" }),
        disabled: new f.BooleanField(), showInQuickbar: new f.BooleanField(), showInCombat: new f.BooleanField(),
        uses: new f.ObjectField({ initial: { per: "charges", autoDeductChargesCost: "1" } }),
        awakening: new f.StringField({ choices: Object.keys(AWAKENINGS), initial: "1st" }),
        prerequisites: new f.StringField(), technique: new f.StringField(),
        powerPool: new f.StringField(), powerPoolVariant: new f.StringField(),
        linkedEquipmentId: new f.StringField(),
        powerCategory: new f.StringField({ choices: Object.keys(POWER_CATEGORIES), initial: "common" }),
        cooldown: new f.SchemaField({
          atWill: new f.BooleanField({ initial: true }),
          value: new f.NumberField({ integer: true, min: 0, nullable: false, initial: 1 }),
          max: new f.NumberField({ integer: true, min: 0, nullable: false, initial: 1 }),
          per: new f.StringField({ choices: Object.keys(COOLDOWN_PERIODS), initial: 'day' }),
        }),
        classifications: new f.ArrayField(new f.StringField({ choices: Object.keys(CLASSIFICATIONS) })),
        components: new f.SchemaField(Object.fromEntries(Object.keys(COMPONENTS).map(key => [key,
          new f.SchemaField({ required: new f.BooleanField(), description: new f.StringField() }),
        ]))),
      };
    }

    static migrateData(source) {
      if (source.cooldown) {
        // Uses previously applied only to this category. Preserve that limit when
        // broadening the controls to every power, without changing saved counters.
        if (Object.hasOwn(source, 'powerCategory')) source.cooldown.atWill ??= source.powerCategory !== 'esoteric';
        if (source.cooldown.per === 'charges') source.cooldown.per = 'day';
      }
      // Foundry also migrates partial updates. Omitted fields belong to the existing Item.
      if (Object.hasOwn(source, 'awakening')) {
        const oldAwakening = String(source.awakening ?? "").trim();
        if (Object.hasOwn(AWAKENINGS, oldAwakening.toLowerCase())) source.awakening = oldAwakening.toLowerCase();
        else {
          const numeric = /^[1-6]$/.test(oldAwakening) ? Object.keys(AWAKENINGS).find(key => key.startsWith(oldAwakening)) : null;
          if (oldAwakening && !numeric) {
            const note = `Awakening: ${oldAwakening}`;
            if (!String(source.prerequisites ?? "").split(/\r?\n/).includes(note)) {
              source.prerequisites = [source.prerequisites, note].filter(Boolean).join("\n");
            }
          }
          source.awakening = numeric ?? "1st";
        }
      }
      delete source.function;
      // Earlier sheets wrote the complete Power DC into this newly additive field.
      for (const action of source.actions ?? []) {
        if (!action || typeof action !== 'object') continue;
        if (action?.actionType === POWER_SAVE_ACTION && action.save?.dc === '@powerSystem.dc') action.save.dc = '';
        // Resource selection belongs to equipment; Power costs always use the personal pool.
        delete action.powerChargeSource;
        for (const conditional of action.conditionals ?? []) {
          for (const modifier of conditional?.modifiers ?? []) {
            if (modifier?.target === 'charges' && ['pps-pool', 'pps-equipment'].includes(modifier.subTarget)) delete modifier.subTarget;
          }
        }
      }
      migratePowerReferences(source);
      return super.migrateData(source);
    }
  };
}

export function createAbilityClass() {
  return class PowerSystemAbility extends pf1.documents.item.ItemFeatPF {
    static system = Object.freeze({ ...super.system, subtypeName: false });

    get personalPool() { return getPool(this.actor); }
    get linkedEquipment() { return linkedEquipment(this); }
    get isQuasiPhysical() { return !!this.linkedEquipment; }
    get isBroken() { return this.linkedEquipment?.isBroken ?? false; }
    get baseMaterial() { return this.linkedEquipment?.baseMaterial ?? super.baseMaterial; }
    get normalMaterial() { return this.linkedEquipment?.normalMaterial ?? super.normalMaterial; }
    get addonMaterial() { return this.linkedEquipment?.addonMaterial ?? super.addonMaterial; }
    get isProficient() { return this.linkedEquipment?.isProficient ?? super.isProficient; }
    getProficiency(weapon = true) { return this.linkedEquipment?.getProficiency(weapon) ?? super.getProficiency(weapon); }
    get isCharged() { return true; }
    get hasFiniteCharges() { return true; }
    get charges() { return poolValue(this.personalPool); }
    get maxCharges() { return poolMaximum(this.personalPool); }
    get hasLimitedUses() { return this.system.cooldown?.atWill === false; }
    get cooldownUses() { return Math.min(this.system.cooldown?.value ?? 1, this.system.cooldown?.max ?? 1); }
    get canUse() {
      return this.isActive && (!this.hasLimitedUses || this.cooldownUses > 0) && !!this.personalPool && (!this.system.linkedEquipmentId || !!this.linkedEquipment);
    }

    // Actions inherit their cost through PF1's normal getChargeCost machinery.
    getDefaultChargeFormula() {
      const formula = this.system.uses.autoDeductChargesCost || '0';
      const cost = parsePowerCost(formula);
      return cost ? String(cost.error ? 0 : cost.minimum) : formula;
    }

    getPowerCostLabel(rollData = this.actor?.getRollData() ?? {}) {
      const formula = this.system.uses.autoDeductChargesCost || '0';
      return powerCostDisplay(formula, { ...rollData, item: this.system, action: this.defaultAction }).label;
    }

    async getDescription({ header = true, body = true, ...options } = {}) {
      const brief = header ? await renderTemplate(`modules/${MODULE_ID}/templates/ability-summary.hbs`, powerSummaryData(this, options)) : '';
      const description = body ? await super.getDescription({ ...options, header: false, body: true }) : '';
      const separator = header && body ? `<h3 class="description-header">${game.i18n.localize('PF1.Description')}</h3>` : '';
      const content = description || `<p class="placeholder">${game.i18n.localize('PF1.NoDescription')}</p>`;
      return brief + separator + (body ? `<div class="description-body">${content}</div>` : '');
    }

    async addCharges(value) {
      const pool = this.personalPool;
      if (!pool) throw new Error("Configure a personal resource pool first.");
      await adjustPool(pool, value, { spend: value < 0 });
      return this;
    }

    // PF1 owns recovery periods. Present only the independent cooldown to its native helper;
    // the Power's charge link continues to represent its shared pool.
    async _rechargeUses(options) {
      if (!this.hasLimitedUses) return;
      const update = await super._rechargeUses.call({
        system: { uses: this.system.cooldown }, links: {}, getRollData: () => this.getRollData(),
      }, options);
      if (update) return { system: { cooldown: update.system.uses } };
    }
    _updateMaxUses() {}

    _prepareDependentData(final = false) {
      prepareEquipment(this);
      // Use PF1's transient charge link so it exposes just the pool as an actor resource.
      // Resolve by owner each preparation; compendium entries never store actor item IDs.
      const pool = this.personalPool;
      if (pool) this.links.charges = pool;
      else delete this.links.charges;
      super._prepareDependentData(final);
    }

    async use(options = {}) {
      if (this.hasLimitedUses && (!this.actions.size || this.cooldownUses < 1)) {
        ui.notifications.warn(this.actions.size ? 'No power uses remaining.' : 'Add a Use action before activating a power with limited uses.');
        return;
      }
      if (this.system.linkedEquipmentId && !this.linkedEquipment) {
        ui.notifications.warn("Linked equipment is missing. Choose another item or clear the link.");
        return;
      }
      if (!this.actor?.isOwner || !this.canUse) {
        ui.notifications.warn("An enabled power and an owned Power Pool are required.");
        return;
      }
      const cost = evaluateFormula(this.getDefaultChargeFormula(), this.getRollData());
      // Actions validate their own selected policy after PF1's action picker and confirmation.
      if (!this.actions.size) {
        const spec = parsePowerCost(this.system.uses.autoDeductChargesCost);
        if (spec) validatePowerCost(spec, options.cost ?? spec.minimum);
      }
      if (!Number.isSafeInteger(cost) || cost < 0 || (options.cost !== undefined && options.cost !== null && options.cost < 0)) {
        throw new Error("Ability costs must be whole numbers, zero or greater.");
      }
      return super.use(options);
    }

    _onCreate(data, options, userId) {
      super._onCreate(data, options, userId);
      if (userId === game.user.id && this.isActive) this.executeScriptCalls("toggle", { state: true });
    }

    _onUpdate(changed, options, userId) {
      super._onUpdate(changed, options, userId);
      if (userId === game.user.id && changed.system?.disabled !== undefined) {
        this.executeScriptCalls("toggle", { state: !changed.system.disabled });
      }
    }

    getLabels(options) {
      const labels = super.getLabels(options);
      labels.subType = labels.featType = "Power";
      labels.components = Object.entries(COMPONENTS)
        .filter(([key]) => this.system.components?.[key]?.required)
        .map(([key]) => COMPONENT_ABBREVIATIONS[key]).join(" ");
      labels.classification = this.system.classifications?.map(key => CLASSIFICATIONS[key]).filter(Boolean).join(", ") ?? "";
      labels.classificationShort = this.system.classifications?.map(key => CLASSIFICATIONS[key]?.[0]).filter(Boolean).join(" ") ?? "";
      labels.descriptors = this.system.descriptors?.names?.join(", ") ?? "";
      const action = options?.actionId ? this.actions.get(options.actionId) : this.defaultAction;
      labels.savingThrow = action?.hasSave
        ? action.save.description || pf1.config.savingThrows[action.save.type]
        : game.i18n.localize('PF1.None');
      // NAS stores this action setting on the Item, outside PF1's duration data.
      const nonConsecutive = this.getFlag("nevelas-automation-suite", "itemReactiveEffects")
        ?.nonConsecutiveDurations?.actions?.[action?.id]?.consecutive === false;
      if (nonConsecutive && labels.duration && ["turn", "round", "minute", "hour", "day", "month", "year"].includes(action.duration.units)) {
        const key = "NAS.buffs.nonConsecutiveDurationNonConsecutive";
        const label = game.i18n.has(key) ? game.i18n.localize(key) : "Non-consecutive";
        labels.duration += ` (${label})`;
      }
      if (action?.effect) labels.effect = action.effect;
      return labels;
    }

    getTypeChatData(data, labels, props, rollData) {
      super.getTypeChatData(data, labels, props, rollData);
      const required = Object.entries(COMPONENTS)
        .filter(([key]) => this.system.components[key].required)
        .map(([key, label]) => {
          const description = this.system.components[key].description;
          return description ? `${label}: ${Handlebars.escapeExpression(description)}` : label;
        });
      props.push(...required);
    }
  };
}

export function createAbilitySheet() {
  return class PowerSystemAbilitySheet extends pf1.applications.item.ItemSheetPF {
    get template() { return `modules/${MODULE_ID}/templates/ability.hbs`; }

    static get defaultOptions() {
      return foundry.utils.mergeObject(super.defaultOptions, { classes: ["pf1", "sheet", "item", "pps-ability"] });
    }

    async getData() {
      const data = await super.getData();
      data.abilityTypes = { na: "Natural (Na)", ex: "Extraordinary (Ex)", su: "Supernatural (Su)", sp: "Spell-like (Sp)" };
      data.awakenings = AWAKENINGS;
      data.powerCategories = POWER_CATEGORIES;
      data.isCommonPower = !['unique', 'esoteric'].includes(this.item.system.powerCategory);
      data.isAtWill = this.item.system.cooldown?.atWill !== false;
      data.cooldownPeriods = COOLDOWN_PERIODS;
      const definitions = resourceDefinitions({ includeDeleted: true });
      const powerPool = this.item.system.powerPool;
      data.powerPools = Object.fromEntries(definitions.filter(entry => !entry.deleted || entry.id === powerPool)
        .map(entry => [entry.id, entry.name]));
      if (powerPool && !Object.hasOwn(data.powerPools, powerPool)) data.powerPools[powerPool] = RESOURCE_TYPES[powerPool] ?? powerPool;
      const equipmentId = this.item.system.linkedEquipmentId;
      const equipment = this.item.linkedEquipment;
      data.linkedEquipment = equipmentId ? {
        name: equipment?.name ?? "Missing linked equipment", missing: !equipment,
      } : null;
      data.classifications = Object.entries(CLASSIFICATIONS).map(([key, label]) => ({
        key, label, selected: this.item.system.classifications.includes(key),
      }));
      data.components = Object.entries(COMPONENTS).map(([key, label]) => ({
        key, label, abbreviation: COMPONENT_ABBREVIATIONS[key], ...this.item.system.components[key],
      }));
      const brief = powerSummaryData(this.item, data);
      data.summary = brief.summary;
      data.defaultChargeFormula = brief.defaultChargeFormula;
      data.powerCostFormula = this.item.system.uses?.autoDeductChargesCost ?? '0';
      const enrichOptions = { async: true, secrets: this.item.isOwner, relativeTo: this.item, rollData: data.rollData };
      data.prerequisitesHTML = this.item.system.prerequisites
        ? await foundry.applications.ux.TextEditor.implementation.enrichHTML(Handlebars.escapeExpression(this.item.system.prerequisites), enrichOptions) : '';
      const summary = await renderTemplate(`modules/${MODULE_ID}/templates/ability-summary.hbs`, data);
      data.topDescription = await foundry.applications.ux.TextEditor.implementation.enrichHTML(summary, enrichOptions);
      return data;
    }

    activateListeners(html) {
      super.activateListeners(html);
      const cost = html[0].querySelector('[name="system.uses.autoDeductChargesCost"]');
      cost?.addEventListener('input', () => validatePowerCostField(cost));
      html[0].querySelector(".pps-equipment-open")?.addEventListener("click", event => {
        event.preventDefault();
        this.item.linkedEquipment?.sheet.render(true);
      });
      if (!this.isEditable) return;
      html[0].querySelector('.pps-prerequisites-edit')?.addEventListener('click', event => {
        event.preventDefault();
        const fields = event.currentTarget.closest('.form-fields');
        const input = fields.querySelector('textarea');
        input.hidden = !input.hidden;
        fields.querySelector('.pps-prerequisites-display').hidden = !input.hidden;
        event.currentTarget.setAttribute('aria-expanded', String(!input.hidden));
        if (!input.hidden) input.focus();
      });
      html[0].querySelector(".pps-equipment-remove")?.addEventListener("click", async event => {
        event.preventDefault();
        await this.item.update({ "system.linkedEquipmentId": "" });
      });
    }

    async _validateFormula(input) {
      if (input.name === 'system.uses.autoDeductChargesCost' && validatePowerCostField(input)) return;
      return super._validateFormula(input);
    }

    async _onDrop(event) {
      if (!event.target.closest(".pps-equipment-link")) return super._onDrop(event);
      event.preventDefault();
      event.stopPropagation();
      if (!this.isEditable) return;
      try {
        const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
        const equipment = data.type === "Item" && data.uuid ? await fromUuid(data.uuid) : null;
        if (!this.item.actor || equipment?.actor !== this.item.actor || !isEquipment(equipment)) {
          throw new Error("Drop equipment from this character's inventory.");
        }
        await this.item.update({ "system.linkedEquipmentId": equipment.id });
      } catch (error) { ui.notifications.warn(error.message); }
    }

    async _updateObject(event, formData) {
      const prefix = "pps.classifications.";
      const selected = [];
      for (const key of Object.keys(formData)) {
        if (!key.startsWith(prefix)) continue;
        if (formData[key]) selected.push(key.slice(prefix.length));
        delete formData[key];
      }
      formData["system.classifications"] = selected;
      return super._updateObject(event, formData);
    }
  };
}

export function registerAbility() {
  const model = createAbilityModel();
  const documentClass = createAbilityClass();
  CONFIG.Item.dataModels[ABILITY_TYPE] = model;
  CONFIG.Item.documentClasses[ABILITY_TYPE] = documentClass;
  CONFIG.Item.typeLabels[ABILITY_TYPE] = "Power";
  if (!pf1.config.classAssociations.includes(ABILITY_TYPE)) pf1.config.classAssociations.push(ABILITY_TYPE);
  DocumentSheetConfig.registerSheet(Item, MODULE_ID, createAbilitySheet(), { types: [ABILITY_TYPE], makeDefault: true });
  return documentClass;
}
