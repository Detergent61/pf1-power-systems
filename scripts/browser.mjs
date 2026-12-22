import { ABILITY_TYPE, AWAKENINGS, CLASSIFICATIONS, POWER_CATEGORIES } from './config.mjs';
import { resourceDefinitions } from './resources.mjs';

let browser;

export function createPowerBrowser() {
  const native = pf1.applications.compendiumBrowser;
  class PowerDetailFilter extends native.filters.CheckboxFilter {
    static type = ABILITY_TYPE;
    static localizeLabel = false;

    hasChoices(number = 0) { return super.hasChoices(number); }

    prepareChoices() {
      super.prepareChoices();
      // Preserve custom/indexed values while supplying the familiar names for known IDs.
      const labels = Object.fromEntries(this.choices.map(choice => [choice.key, choice.label]));
      Object.assign(labels, this.constructor.choiceLabels?.() ?? {});
      if (this.constructor.indexField === 'system.powerPool') delete labels.custom;
      this.choices = this.constructor.getChoicesFromConfig(labels);
      if (this.constructor.indexField === 'system.awakening') {
        const none = this.choices.get('none');
        this.choices.delete('none');
        this.choices = new foundry.utils.Collection([[none.key, none], ...this.choices.entries()]);
      }
    }
  }
  const filters = [
    ['Awakening', 'system.awakening', () => AWAKENINGS],
    ['Category', 'system.powerCategory', () => POWER_CATEGORIES],
    ['Classification', 'system.classifications', () => CLASSIFICATIONS],
    ['Descriptor', 'system.descriptors', () => pf1.config.spellDescriptors],
    ['Power Pool', 'system.powerPool', () => Object.fromEntries(resourceDefinitions({ includeDeleted: true }).map(pool => [pool.id, pool.name]))],
    ['Power Pool Variant', 'system.powerPoolVariant'],
    ['Tags', 'system.tags'],
    ['Technique', 'system.technique'],
    ['Type', 'system.abilityType', () => ({ na: 'Natural (Na)', ex: 'Extraordinary (Ex)', su: 'Supernatural (Su)', sp: 'Spell-like (Sp)' })],
  ].map(([label, indexField, choiceLabels]) => class extends PowerDetailFilter {
    static label = label;
    static indexField = indexField;
    static choiceLabels = choiceLabels;
  });
  filters.push(native.filters.common.PackFilter);
  return class PowerBrowser extends native.CompendiumBrowser {
    static typeName = 'Powers';
    static filterClasses = filters;

    initialize() {
      this.handledTypes.add(ABILITY_TYPE);
      super.initialize();
    }

    async getData(options) {
      const data = await super.getData(options);
      data.filters.sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang));
      return data;
    }

    static _mapEntry(entry, pack) {
      // Module DataModels do not need a legacy game.model template for the native browser.
      const result = {
        ...foundry.utils.deepClone(entry), __pack: pack.collection, __packLabel: pack.metadata.label,
        __uuid: pack.getUuid(entry._id), __name: entry.name.normalize('NFKD'),
      };
      const system = result.system ??= {};
      // Keep the saved field as free text; expose each technique to native All/Any filtering.
      system.technique = (system.technique ?? '').split(',').map(value => value.trim()).filter(Boolean);
      system.powerCategory ||= 'common';
      system.abilityType ||= 'su';
      // Exoteric Powers have no Awakening requirement, even if an old tier remains stored.
      system.awakening = system.powerCategory === 'common' ? 'none' : system.awakening || '1st';
      return result;
    }
  };
}

export function openPowerBrowser() {
  browser ??= pf1.applications.compendiums?.powers ?? new (createPowerBrowser())({ id: 'pf1-power-browser' });
  browser.render(true, { focus: true });
  return browser;
}

export function sortPowerCreationChoice(_app, html) {
  const select = html.querySelector('select[name="type"]');
  const power = select?.querySelector(`option[value="${ABILITY_TYPE}"]`);
  if (!power) return;
  const selected = select.value;
  const spell = select.querySelector('option[value="spell"]');
  if (spell) spell.after(power);
  else select.append(power);
  select.value = selected;
}

export function registerPowerBrowser() {
  const native = pf1.applications.compendiumBrowser.CompendiumBrowser;
  native.BROWSERS.powers = createPowerBrowser();
  Hooks.on('renderItemCreateDialog', sortPowerCreationChoice);
}
