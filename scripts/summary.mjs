import { CLASSIFICATIONS, COMPONENTS, COMPONENT_ABBREVIATIONS, MODULE_ID, RESOURCE_TYPES } from './config.mjs';
import { resourceDefinitions } from './resources.mjs';
import { powerCostDisplay } from './costs.mjs';

export function powerSummaryData(item, { rollData, labels } = {}) {
  const actionId = rollData?.action?._id ?? rollData?.action?.id;
  const action = actionId ? item.actions.get(actionId) : item.defaultAction;
  rollData ??= item.defaultAction?.getRollData() ?? item.getRollData();
  labels ??= item.getLabels({ actionId, rollData });
  const system = item.system;
  const definitions = resourceDefinitions({ includeDeleted: true });
  const id = system.powerPool;
  const name = definitions.find(entry => entry.id === id)?.name ?? RESOURCE_TYPES[id] ?? id;
  const variant = system.powerPoolVariant?.trim();
  // Previews describe the item's declared cost; the selected action controls expenditure.
  const formula = system.uses?.autoDeductChargesCost || '0';
  const cost = powerCostDisplay(formula, rollData);
  const { showCost } = cost;
  const summary = {
    // Match the native spell header: Personal range omits the saving-throw line.
    showSavingThrow: action?.range?.units !== 'personal',
    powerPool: id ? `${name}${variant ? ` (${variant})` : ''}` : '',
    costResource: id ? variant || name : '',
    classifications: system.classifications?.map(key => CLASSIFICATIONS[key]).filter(Boolean).join(', ') ?? '',
    type: { ex: 'Extraordinary (Ex)', su: 'Supernatural (Su)', sp: 'Spell-like (Sp)', na: 'Natural (Na)' }[system.abilityType],
    costPerAttack: rollData.action?.uses?.perAttack ?? item.defaultAction?.uses?.perAttack ?? false,
    awakening: ['unique', 'esoteric'].includes(system.powerCategory) && system.awakening !== 'none' ? system.awakening : '',
    components: Object.keys(COMPONENTS).filter(key => system.components?.[key]?.required).map(key => {
      const text = system.components[key].description;
      return COMPONENT_ABBREVIATIONS[key] + (text ? ` (${text})` : '');
    }).join(', '), showCost,
  };
  summary.useDetails = labels.activation || showCost || summary.components;
  return { system, summary, labels, rollData, defaultChargeFormula: cost.label };
}

/** Use PF1's native extended-tooltip renderer and styling. */
export function powerTooltipContext(wrapped, id, context) {
  if (!id.startsWith('power.')) return wrapped(id, context);
  const item = this.actor.items.get(id.slice(6));
  if (!item || item.type !== `${MODULE_ID}.ability`) return;
  const data = powerSummaryData(item);
  const values = [
    ['Power Pool', data.summary.powerPool], ['Technique', item.system.technique],
    ['Type', data.summary.type], ['Classification', data.summary.classifications],
    ['Awakening', data.summary.awakening], ['Cost', data.summary.showCost ? `${data.defaultChargeFormula} ${data.summary.costResource}${data.summary.costPerAttack ? ' (per attack)' : ''}`.trim() : ''],
    ['Components', data.summary.components], ['Range', data.labels.range], ['Target', data.labels.targets],
    ['Duration', data.labels.duration], ['Save', data.summary.showSavingThrow ? data.labels.savingThrow : ''],
  ];
  Object.assign(context, { header: Handlebars.escapeExpression(item.name), sources: [], paths: [], notes: [],
    details: values.filter(([, value]) => value).map(([key, value]) => ({ key, value: Handlebars.escapeExpression(String(value)) })),
  });
}
