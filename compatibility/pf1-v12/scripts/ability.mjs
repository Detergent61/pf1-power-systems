import { MODULE_ID, ABILITY_TYPE, POWER_SAVE_ACTION, CLASSIFICATIONS, COMPONENTS, COMPONENT_ABBREVIATIONS, AWAKENINGS, POWER_CATEGORIES, COOLDOWN_PERIODS, RESOURCE_TYPES } from './config.mjs';
import { getPool, poolValue, poolMaximum, adjustPool } from './pool.mjs';
import { linkedEquipment, prepareEquipment, isEquipment } from './equipment.mjs';
import { resourceDefinitions } from './resources.mjs';
import { parsePowerCost, validatePowerCostField, powerCostDisplay } from './costs.mjs';
import { powerSummaryData } from './summary.mjs';
import { migratePowerReferences, migratePowerDocument } from './migration.mjs';

export function createAbilityModel() {
  const f = foundry.data.fields;
  return class PowerSystemAbilityModel extends pf1.models.item.FeatModel {
    static metadata = Object.freeze({ ...super.metadata, type: ABILITY_TYPE, label: 'Power', classAssociation: true });
    static defineSchema() {
      const schema = super.defineSchema();
      schema.subType = new f.StringField({ initial: 'misc' });
      schema.abilityType = new f.StringField({ choices: ['na', 'ex', 'su', 'sp'], initial: 'su' });
      schema.uses.fields.per = new f.StringField({ initial: 'charges' });
      schema.uses.fields.cost = new f.StringField({ initial: '1' });
      schema.descriptors = new f.SetField(new f.StringField({ required: true, blank: false }));
      const { Action } = pf1.models.components;
      schema.actions = new f.TypedObjectField(new f.EmbeddedDataField(Action), {
        // Foundry accepts the initial record as-is. Run it through PF1's action schema first.
        initial: () => {
          const id = foundry.utils.randomID(8);
          const action = Action.cleanData({ _id: id, name: 'Use', actionType: 'other', activation: { type: 'standard', cost: 1 } });
          return { [id]: action };
        },
      });
      return {
        ...schema,
        awakening: new f.StringField({ choices: Object.keys(AWAKENINGS), initial: '1st' }),
        prerequisites: new f.StringField(), technique: new f.StringField(),
        powerPool: new f.StringField(), powerPoolVariant: new f.StringField(), linkedEquipmentId: new f.StringField(),
        powerCategory: new f.StringField({ choices: Object.keys(POWER_CATEGORIES), initial: 'common' }),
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
    static migrateData(source, ...args) {
      if (source.cooldown) {
        if (Object.hasOwn(source, 'powerCategory')) source.cooldown.atWill ??= source.powerCategory !== 'esoteric';
        if (source.cooldown.per === 'charges') source.cooldown.per = 'day';
      }
      if (Object.hasOwn(source, 'awakening')) {
        const old = String(source.awakening ?? '').trim();
        const tier = Object.hasOwn(AWAKENINGS, old.toLowerCase()) ? old.toLowerCase()
          : /^[1-6]$/.test(old) ? Object.keys(AWAKENINGS).find(key => key.startsWith(old)) : null;
        if (old && !tier) {
          const note = `Awakening: ${old}`;
          if (!String(source.prerequisites ?? '').split(/\r?\n/).includes(note)) source.prerequisites = [source.prerequisites, note].filter(Boolean).join('\n');
        }
        source.awakening = tier ?? '1st';
      }
      delete source.function;
      for (const action of Object.values(source.actions ?? {})) {
        if (!action || typeof action !== 'object') continue;
        if (action.actionType === POWER_SAVE_ACTION && ['@powerSystem.dc', '@powers.dc'].includes(action.save?.dc)) action.save.dc = '';
        delete action.powerChargeSource;
        for (const conditional of Object.values(action.conditionals ?? {})) {
          for (const modifier of Object.values(conditional?.modifiers ?? {})) {
            if (modifier?.target === 'charges' && ['pps-pool', 'pps-equipment'].includes(modifier.subTarget)) delete modifier.subTarget;
          }
        }
      }
      migratePowerReferences(source);
      // Native migrations own actions, changes, notes, script calls, flags, and costs.
      return super.migrateData(source, ...args);
    }
    get personalPool() { return getPool(this.parent.actor); }
    get linkedEquipment() { return linkedEquipment(this.parent); }
    get isQuasiPhysical() { return !!this.linkedEquipment; }
    get isBroken() { return this.linkedEquipment?.system.isBroken ?? false; }
    get baseMaterial() { return this.linkedEquipment?.system.baseMaterial ?? super.baseMaterial; }
    get normalMaterial() { return this.linkedEquipment?.system.normalMaterial ?? super.normalMaterial; }
    get addonMaterial() { return this.linkedEquipment?.system.addonMaterial ?? super.addonMaterial; }
    get isProficient() { return this.linkedEquipment?.system.isProficient ?? super.isProficient; }
    getProficiency(weapon = true) { return this.linkedEquipment?.system.getProficiency(weapon) ?? super.getProficiency(weapon); }
    get isCharged() { return true; }
    get hasFiniteCharges() { return true; }
    get charges() { return poolValue(this.personalPool); }
    get maxCharges() { return poolMaximum(this.personalPool); }
    get hasLimitedUses() { return this.cooldown.atWill === false; }
    get cooldownUses() { return Math.min(this.cooldown.value, this.cooldown.max); }
    get canUse() { return this.isActive && (!this.hasLimitedUses || this.cooldownUses > 0) && !!this.personalPool && (!this.linkedEquipmentId || !!this.linkedEquipment); }
    getDefaultChargeFormula() {
      const formula = this.uses.cost || '0', cost = parsePowerCost(formula);
      return cost ? String(cost.error ? 0 : cost.minimum) : formula;
    }
    getPowerCostLabel(rollData = this.parent.actor?.getRollData() ?? {}) { return powerCostDisplay(this.uses.cost || '0', { ...rollData, item: this, action: this.parent.defaultAction }).label; }
    async addCharges(value) {
      if (!this.personalPool) throw new Error('Configure a personal resource pool first.');
      await adjustPool(this.personalPool, value, { spend: value < 0 });
      return this.parent;
    }
    _updateMaxUses() {}
    prepareBaseData() {
      super.prepareBaseData();
      // PF1 resolves its read-only links.charges from this tag. Set it before
      // actor resource indexing, without persisting one actor's link on the Power.
      this.uses.source = this.personalPool?.system.tag ?? '';
    }
    _prepareDependentData() { prepareEquipment(this.parent); super._prepareDependentData(); }
    async _rechargeUses(update, options) {
      if (!this.hasLimitedUses) return;
      const uses = {};
      await super._rechargeUses.call({ schema: this.schema, uses: this.cooldown, parent: { links: {}, getRollData: () => this.parent.getRollData() } }, uses, options);
      if (uses.uses) update.cooldown = uses.uses;
    }
    _onCreate(data, context, userId) {
      super._onCreate(data, context, userId);
      if (game.user.id === userId && this.isActive && context.pf1?.action !== 'migration') this.parent._executeScriptCalls('toggle', { state: true });
    }
    _onUpdate(changed, context, userId) {
      super._onUpdate(changed, context, userId);
      if (game.user.id === userId && changed.system?.disabled !== undefined && context.pf1?.action !== 'migration') this.parent._executeScriptCalls('toggle', { state: !changed.system.disabled });
    }
    getLabels(labels, options) {
      super.getLabels(labels, options);
      labels.subType = labels.featType = 'Power';
      labels.components = Object.entries(COMPONENTS).filter(([key]) => this.components[key].required).map(([key]) => COMPONENT_ABBREVIATIONS[key]).join(' ');
      labels.classification = this.classifications.map(key => CLASSIFICATIONS[key]).filter(Boolean).join(', ');
      labels.classificationShort = this.classifications.map(key => CLASSIFICATIONS[key]?.[0]).filter(Boolean).join(' ');
      labels.descriptors = this.descriptors?.names?.join(', ') ?? '';
      const action = options?.actionId ? this.parent.actions.get(options.actionId) : this.parent.defaultAction;
      labels.savingThrow = action?.hasSave ? action.save.description || game.i18n.localize(pf1.config.savingThrows[action.save.type]?.label ?? action.save.type) : game.i18n.localize('PF1.None');
      const nonConsecutive = this.parent.flags?.['nevelas-automation-suite']?.itemReactiveEffects?.nonConsecutiveDurations?.actions?.[action?.id]?.consecutive === false;
      if (nonConsecutive && labels.duration && ['turn', 'round', 'minute', 'hour', 'day', 'month', 'year'].includes(action.duration.units)) {
        const key = 'NAS.buffs.nonConsecutiveDurationNonConsecutive';
        labels.duration += ` (${game.i18n.has(key) ? game.i18n.localize(key) : 'Non-consecutive'})`;
      }
      if (action?.effect) labels.effect = action.effect;
    }
    async getDescription({ header = true, body = true, container = true, ...options } = {}) {
      const brief = header ? await foundry.applications.handlebars.renderTemplate(`modules/${MODULE_ID}/templates/ability-summary.hbs`, powerSummaryData(this.parent, options)) : '';
      const content = body ? await super.getDescription({ ...options, header: false, body: true, container: false }) : '';
      if (!container) return brief + content;
      return brief + (body ? `<section class="description-body">${header ? `<h3 class="description-header">${game.i18n.localize('PF1.Description')}</h3>` : ''}${content}</section>` : '');
    }
  };
}

export function createAbilitySheet() {
  return class PowerSystemAbilitySheet extends pf1.applications.item.FeatureSheetPF {
    static DEFAULT_OPTIONS = { classes: ['pps-ability'], actions: { migrate: this._onPowerMigrate } };
    static async _onPowerMigrate() { await migratePowerDocument(this.item, { force: true }); }
    static PARTS = {
      ...super.PARTS,
      // PF1's common header derives a system-only partial path from item.type.
      header: { ...super.PARTS.header, template: `modules/${MODULE_ID}/templates/ability-header.hbs` },
      sidebar: { ...super.PARTS.sidebar, template: `modules/${MODULE_ID}/templates/ability-sidebar.hbs` },
      description: { ...super.PARTS.description, template: 'systems/pf1/templates/items/tabs/spell-description.hbs' },
      details: { ...super.PARTS.details, template: `modules/${MODULE_ID}/templates/ability-details.hbs`, templates: [...super.PARTS.details.templates, 'systems/pf1/templates/items/parts/spell-descriptors.hbs'] },
    };
    async _prepareContext(options) {
      const data = await super._prepareContext(options), system = this.item.system;
      Object.assign(data, { awakenings: AWAKENINGS, powerCategories: POWER_CATEGORIES, cooldownPeriods: COOLDOWN_PERIODS,
        isCommonPower: !['unique', 'esoteric'].includes(system.powerCategory), isAtWill: system.cooldown.atWill, powerCostFormula: system.uses.cost ?? '0',
        classifications: Object.entries(CLASSIFICATIONS).map(([key, label]) => ({ key, label, selected: system.classifications.includes(key) })),
        components: Object.entries(COMPONENTS).map(([key, label]) => ({ key, label, ...system.components[key] })),
      });
      const definitions = resourceDefinitions({ includeDeleted: true });
      data.powerPools = Object.fromEntries(definitions.filter(entry => !entry.deleted || entry.id === system.powerPool).map(entry => [entry.id, entry.name]));
      if (system.powerPool && !Object.hasOwn(data.powerPools, system.powerPool)) data.powerPools[system.powerPool] = RESOURCE_TYPES[system.powerPool] ?? system.powerPool;
      data.categoryLabel = POWER_CATEGORIES[system.powerCategory];
      data.assignedPool = system.powerPoolVariant || data.powerPools[system.powerPool];
      data.activeComponents = data.components.filter(component => component.required);
      data.activeClassifications = data.classifications.filter(entry => entry.selected);
      const equipment = system.linkedEquipment;
      data.linkedEquipment = system.linkedEquipmentId ? { name: equipment?.name ?? 'Missing linked equipment', missing: !equipment } : null;
      data.prerequisitesHTML = await foundry.applications.ux.TextEditor.implementation.enrichHTML(Handlebars.escapeExpression(system.prerequisites), { secrets: this.item.isOwner, relativeTo: this.item, rollData: data.rollData });
      return data;
    }
    async _onRender(context, options) {
      await super._onRender(context, options);
      const root = this.element, eventOptions = { signal: this.abortSignal };
      root.querySelector('.pps-equipment-open')?.addEventListener('click', () => this.item.system.linkedEquipment?.sheet.render({ force: true }), eventOptions);
      if (!this.isEditable) return;
      root.querySelector('[name="system.uses.cost"]')?.addEventListener('input', event => validatePowerCostField(event.target), eventOptions);
      root.querySelector('.pps-equipment-remove')?.addEventListener('click', () => this.item.update({ 'system.linkedEquipmentId': '' }), eventOptions);
      root.querySelector('.pps-prerequisites-edit')?.addEventListener('click', event => {
        const fields = event.currentTarget.closest('.form-fields'), input = fields.querySelector('textarea');
        input.hidden = !input.hidden;
        fields.querySelector('.pps-prerequisites-display').hidden = !input.hidden;
        event.currentTarget.setAttribute('aria-expanded', String(!input.hidden));
        if (!input.hidden) input.focus();
      }, eventOptions);
    }
    async _validateFormula(input) {
      if (input.name === 'system.uses.cost' && validatePowerCostField(input)) return;
      return super._validateFormula(input);
    }
    async _onDrop(event) {
      if (!event.target.closest('.pps-equipment-link')) return super._onDrop(event);
      event.preventDefault(); event.stopPropagation();
      if (!this.isEditable) return;
      try {
        const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
        const equipment = data.type === 'Item' && data.uuid ? await fromUuid(data.uuid) : null;
        if (!this.item.actor || equipment?.actor !== this.item.actor || !isEquipment(equipment)) throw new Error("Drop equipment from this character's inventory.");
        await this.item.update({ 'system.linkedEquipmentId': equipment.id });
      } catch (error) { ui.notifications.warn(error.message); }
    }
    _processFormData(event, form, formData) {
      const data = super._processFormData(event, form, formData);
      if (data.pps?.classifications) {
        data.system.classifications = Object.keys(data.pps.classifications).filter(key => data.pps.classifications[key]);
        delete data.pps;
      }
      return data;
    }
  };
}

export function registerAbility() {
  const model = createAbilityModel();
  CONFIG.Item.dataModels[ABILITY_TYPE] = model;
  CONFIG.Item.typeLabels[ABILITY_TYPE] = 'Power';
  foundry.applications.apps.DocumentSheetConfig.registerSheet(foundry.documents.Item, MODULE_ID, createAbilitySheet(), { types: [ABILITY_TYPE], makeDefault: true });
  return model;
}
