import { ABILITY_TYPE, MODULE_ID } from './config.mjs';
import { getPool, poolValue, adjustPool } from './pool.mjs';
import { IRIS_FIELD, irisEnabled, renderIrisModifier, metamagicModifierRow, nasAdditionsApi, supportsAzraelsIris } from './azraels-iris.mjs';

const NAS_ID = 'nevelas-automation-suite';
const FIELD = 'pps.manaMetamagic';
const FEATURES_FIELD = 'pps.manaMetamagicFeatures';
const LEVELS = { dazingSpell: 3, empowerSpell: 2, enlargeSpell: 1, extendSpell: 1, heightenSpell: 1,
  intensifiedSpell: 1, maximizeSpell: 3, persistentSpell: 2, quickenSpell: 4, reachSpell: 1,
  selectiveSpell: 1, silentSpell: 1, stillSpell: 1, widenSpell: 3 };
const DAMAGE_TRANSFORMS = ['intensifiedSpell', 'maximizeSpell', 'empowerSpell'];
// NAS applies Reach before Enlarge, and damage transforms in this order.
const APPLY_ORDER = ['stillSpell', 'reachSpell', 'quickenSpell', 'selectiveSpell', 'dazingSpell', 'heightenSpell',
  'persistentSpell', 'extendSpell', 'enlargeSpell', 'widenSpell', ...DAMAGE_TRANSFORMS, 'silentSpell'];
let nas;
let installed = false;
const registered = new Set();

export function manaMetamagicPool(actor) {
  const pool = getPool(actor);
  if (pool?.flags?.[MODULE_ID]?.resource !== 'mana') return;
  const powers = actor.itemTypes?.[ABILITY_TYPE] ?? actor.items;
  return powers?.find(item => item.type === ABILITY_TYPE && item.system.tag === 'metamagicMastery' && item.isActive) ? pool : undefined;
}

function ownedMetamagic(actor, definitions) {
  const normalize = value => String(value ?? '').replace(/\(metamagic\)/gi, '').replace(/[^a-z]/gi, '').toLowerCase();
  const keys = new Map(definitions.flatMap(def => [[normalize(def.name), def.key], [normalize(def.key), def.key]]));
  const owned = new Set();
  for (const item of actor.itemTypes?.feat ?? actor.items) {
    if (item.type !== 'feat' || (item.subType ?? item.system.subType) !== 'feat') continue;
    for (const name of [item.flags?.babele?.originalName, item.name, item.system.tag]) {
      if (keys.has(normalize(name))) owned.add(keys.get(normalize(name)));
    }
  }
  return owned;
}

function metamagicIncrease(key, parameter, baseLevel) {
  let increase = LEVELS[key];
  if (increase === undefined) throw new Error('Unsupported mana metamagic.');
  if (key === 'reachSpell') increase = parameter;
  if (key === 'heightenSpell') increase = parameter - baseLevel;
  if (!Number.isSafeInteger(increase) || increase < 1) throw new Error('Choose a valid metamagic increase.');
  return increase;
}

/** Reduce each feat's increase, apply its minimum, then the ownership discount. */
export function manaMetamagicCost(key, parameter, baseLevel, owned = false, adjustment = 0) {
  const increase = Math.max(1, metamagicIncrease(key, parameter, baseLevel) + adjustment);
  return Math.max(1, owned ? Math.ceil(increase / 2) : increase);
}

/** Use NAS's validated effects and feature eligibility, without altering its slot payment. */
function manaMetamagicPrices(entries, baseLevel, context, sources, api) {
  const modifiers = api.pricing;
  const enabled = id => sources.some(source => source.id === id) && context.metamagicOptions?.classFeatures?.[id] === true;
  const timeless = enabled('timelessSoul');
  const adjustment = modifiers ? ['getEldritchResearcherSlotAdjustment', 'getMagicalLineageSlotAdjustment',
    'getWayangSpellhunterSlotAdjustment', 'getMaleficiumSlotAdjustment'].reduce((total, fn) =>
    total + modifiers[fn](context, { hasAppliedMetamagic: true }), enabled('retribution') ? -1 : 0) : 0;
  const flatAdjustment = adjustment - (supportsAzraelsIris(api) && irisEnabled(context) ? 1 : 0);
  const selected = entries.filter(entry => entry.selected);
  const perfection = modifiers?.getSpellPerfectionStatus(context).enabled;
  const nativeNames = context.metamagic?.applied ?? [...(context.metamagicNames ?? []),
    ...['mimicMetamagic', 'peerlessSpeed', 'succorFinalRevelation'].flatMap(key => {
      const option = context.metamagicOptions?.[key];
      return option?.enabled === true && option.chosenMetaName ? [option.chosenMetaName] : [];
    })];
  const nativeTimeless = context.metamagic?.timelessSoulActive ?? (timeless
    && context.metamagicOptions?.peerlessSpeed?.chosenMetaName !== 'Quicken Spell');
  const nativeWaiver = nativeNames.some(name => !(nativeTimeless && name === 'Quicken Spell'));
  // NAS has already applied its single waiver to regular metamagic, when eligible.
  const perfected = perfection && !nativeWaiver
    ? selected.filter(entry => !(timeless && entry.key === 'quickenSpell'))
      .sort((a, b) => metamagicIncrease(b.key, b.parameter, baseLevel) - metamagicIncrease(a.key, a.parameter, baseLevel))[0]?.key
    : undefined;
  const prices = new Map(entries.map(entry => {
    // NAS keeps Heighten's chosen level separate and Timeless Soul fixes Quicken at +3.
    const reduction = entry.key === perfected ? -metamagicIncrease(entry.key, entry.parameter, baseLevel)
      : timeless && entry.key === 'quickenSpell' ? -1 : entry.key === 'heightenSpell' ? 0 : flatAdjustment;
    return [entry.key, manaMetamagicCost(entry.key, entry.parameter, baseLevel, entry.owned, reduction)];
  }));
  // NAS checks the modified level before Spell Perfection's waiver, including Heighten.
  const heighten = Math.max(0, ...selected.filter(entry => entry.key === 'heightenSpell').map(entry => entry.parameter - baseLevel));
  const quicken = timeless && selected.some(entry => entry.key === 'quickenSpell') ? 3 : 0;
  const other = selected.filter(entry => entry.key !== 'heightenSpell' && !(timeless && entry.key === 'quickenSpell'))
    .reduce((total, entry) => total + metamagicIncrease(entry.key, entry.parameter, baseLevel), 0);
  const modifiedLevel = baseLevel + Math.max(heighten, quicken + Math.max(0, other + flatAdjustment));
  return { prices, error: perfection && !nativeWaiver && selected.length && modifiedLevel > 9 ? 'Spell Perfection cannot exceed 9th level.' : undefined };
}

/** Preview native feat matching on an isolated context; native helpers can adjust CL. */
export async function previewManaMetamagicPricing(use, api, formData) {
  const parse = (key, fallback) => JSON.parse(formData[key] || JSON.stringify(fallback));
  const context = { actor: use.actor, formData: { ...formData }, spellLevel: { original: use.item.system.level },
    featOptions: parse('featOptions', {}), traitOptions: parse('traitOptions', []),
    metamagicOptions: parse('metamagicOptions', {}) };
  applyManaFeatureOptions(context, formData);
  if (!api.pricing) return context;
  const descriptors = use.item.system.descriptors;
  const actionEvil = use.action.alignments?.evil;
  context.alignments = { resolved: { evil: typeof actionEvil === 'boolean' ? actionEvil : !!use.item.system.alignments?.evil } };
  const item = { type: use.item.type, id: use.item.id, uuid: use.item.uuid, name: use.item.name, system: {
    level: use.item.system.level, spellbook: use.item.system.spellbook, alignments: use.item.system.alignments,
    descriptors: { base: descriptors?.base, total: descriptors?.total, names: descriptors?.names },
  } };
  const action = { actor: use.actor, item, shared: { rollData: { cl: use.shared.rollData.cl } } };
  for (const fn of ['prepareEldritchResearcherContext', 'prepareMagicalLineageContext',
    'prepareWayangSpellhunterContext', 'prepareMaleficiumContext', 'prepareSpellPerfectionContext']) {
    const prepare = nasAdditionsApi()?.metamagicTraits?.[fn] ?? api.pricing[fn];
    await prepare(action, context);
  }
  return context;
}

function applyManaFeatureOptions(context, formData) {
  const selected = JSON.parse(formData[FEATURES_FIELD] || '{}');
  const features = Object.fromEntries(['retribution', 'timelessSoul'].filter(id => Object.hasOwn(selected, id)).map(id => [id, selected[id] === true]));
  context.metamagicOptions = { ...context.metamagicOptions,
    classFeatures: { ...context.metamagicOptions?.classFeatures, ...features } };
}

/** NAS eagerly probes legacy fields. Give it one current action, without live document getters. */
export function metamagicEligibilitySource(use) {
  const action = use.action.toObject?.(false) ?? Object.fromEntries(
    ['components', 'duration', 'activation', 'range', 'area', 'measureTemplate', 'damage', 'save', 'touch'].map(key => [key, use.action[key]]));
  const system = use.item.system;
  return foundry.utils.deepClone({ action, item: { type: use.item.type, system: {
    components: system.components, level: system.level, learnedAt: system.learnedAt,
  } }, baseLevel: system.level });
}

function choices(use, api, keys) {
  const owned = ownedMetamagic(use.actor, api.definitions);
  const source = { ...(use.shared.manaMetamagicSource ?? metamagicEligibilitySource(use)), rollData: use.shared.rollData };
  const learned = use.item.system.learnedAt?.class;
  const bard = (Array.isArray(learned) ? learned : [learned]).some(name => String(name ?? '').toLowerCase().includes('bard'));
  return api.definitions.filter(def => LEVELS[def.key] !== undefined && (!keys || keys.has(def.key)) && !(bard && def.key === 'silentSpell') && api.eligible(def, source)).map(def => ({
    ...def, owned: owned.has(def.key),
  }));
}

/** NAS 3.0.1 keeps these prompts private; use its markup, labels and choices. */
function promptManaMetamagicParameter(key, baseLevel, rangeUnits) {
  const heighten = key === 'heightenSpell';
  const localize = path => game.i18n.localize(`NAS.metamagic.${path}`);
  const format = (path, data) => game.i18n.format(`NAS.metamagic.${path}`, data);
  const ranges = ['touch', 'close', 'medium', 'long'];
  const start = ranges.indexOf(String(rangeUnits ?? '').toLowerCase());
  const capitalize = value => value.charAt(0).toUpperCase() + value.slice(1);
  const choices = heighten
    ? Array.from({ length: Math.max(0, 9 - baseLevel) }, (_, index) => ({ value: baseLevel + index + 1,
      label: format('heightenSpell.levelLabel', { level: baseLevel + index + 1 }) }))
    : Array.from({ length: start < 0 ? 0 : ranges.length - 1 - start }, (_, index) => ({ value: index + 1,
      label: `${capitalize(ranges[start])} → ${capitalize(ranges[start + index + 1])}` }));
  if (!choices.length) return { result: Promise.resolve(null), close() {} };
  const name = heighten ? 'heightenLevel' : 'reachSteps';
  let prompt;
  const result = new Promise(resolve => {
    prompt = new Dialog({
      title: localize(`${key}.title`),
      content: `<form>${heighten ? `<p style="margin: 0 0 8px 0;">${format('heightenSpell.currentLevel', { level: `<b>${baseLevel}</b>` })}</p>` : ''}
        <div class="form-group"><label>${localize(heighten ? 'heightenSpell.heightenTo' : 'reachSpell.rangeStepsLabel')}</label>
        <select name="${name}">${choices.map(choice => `<option value="${choice.value}">${choice.label}</option>`).join('')}</select></div></form>`,
      buttons: {
        ok: { label: game.i18n.localize('NAS.common.buttons.apply'), callback: html => {
          const value = Number(html.find(`select[name="${name}"]`).val());
          resolve(Number.isFinite(value) ? value : null);
        } },
        cancel: { label: game.i18n.localize('NAS.common.buttons.cancel'), callback: () => resolve(null) },
      },
      default: 'ok', close: () => resolve(null),
    }).render(true);
  });
  return { result, close: () => prompt.close() };
}

export function renderManaMetamagic(dialog, html, api = nas) {
  const use = dialog.actionUse;
  if (!api || use?.item?.type !== 'spell' || !game.settings.get(NAS_ID, 'enableMetamagicAutomation')) return;
  return (async () => {
    const root = html.querySelector ? html : html[0];
    const form = root.matches('form') ? root : root.querySelector('form');
    if (!form) return;
    renderIrisModifier(dialog, form, supportsAzraelsIris(api));
    if (form.querySelector('.pps-mana-metamagic')) return;
    dialog._ppsManaCancelParameters?.();
    dialog._ppsManaObserver?.disconnect();
    dialog._ppsRefreshMetamagic = undefined;
    if (!manaMetamagicPool(use.actor)) return;
    use.shared.manaMetamagicSource = metamagicEligibilitySource(use);
    const featureSources = await api.pricing?.getSorcererMetamagicFeatureSources(use.actor, use.item) ?? [];
    const baseLevel = Number(use.shared.rollData.sl ?? use.item.system.level);
    const selected = dialog._ppsManaMetamagic ?? [];
    const remembered = dialog._ppsMetamagic ?? {};
    const edited = new Set(Object.keys(remembered));
    const rows = choices(use, api).map(def => {
      const saved = remembered[def.key] ?? selected.find(entry => entry.key === def.key);
      const parameter = saved?.parameter ?? (def.key === 'heightenSpell' ? baseLevel + 1 : def.key === 'reachSpell' ? 1 : undefined);
      return { key: def.key, name: def.name,
        owned: def.owned, selected: saved?.checked ?? !!saved, resource: saved?.resource ?? 'mana', parameter };
    });
    if (!rows.length) return;
    const features = featureSources.filter(source => ['retribution', 'timelessSoul'].includes(source.id))
      .map(source => ({ id: source.id, label: source.label, selected: dialog._ppsManaFeatures?.[source.id] === true }));
    const content = await renderTemplate(`modules/${MODULE_ID}/templates/mana-metamagic.hbs`, { rows, features });
    let flags = form.querySelector('.form-group.stacked.flags');
    if (!flags) {
      flags = document.createElement('div');
      flags.className = 'form-group stacked flags';
      const anchor = form.querySelector('button')?.closest('.form-group');
      if (anchor) anchor.before(flags); else form.append(flags);
    }
    const fallback = document.createElement('details');
    fallback.className = 'pps-metamagic-fallback';
    fallback.innerHTML = '<summary>Select metamagic</summary>' + content;
    fallback.open = dialog._ppsManaMetamagicOpen ?? selected.length > 0;
    // NAS only supplies its master checkbox when it finds a regular feat/rod source.
    // Keep a separate name so its later asynchronous render can still create normal controls.
    const fallbackLabel = document.createElement('label');
    fallbackLabel.className = 'checkbox pps-metamagic-toggle';
    const fallbackToggle = document.createElement('input');
    fallbackToggle.type = 'checkbox';
    fallbackToggle.name = 'pps.manaMetamagicEnabled';
    fallbackToggle.checked = dialog._ppsMetamagicEnabled ?? selected.length > 0;
    fallbackLabel.append(fallbackToggle, document.createTextNode(' Metamagic'));
    fallback.hidden = !fallbackToggle.checked;
    flags.append(fallbackLabel, fallback);
    const panel = form.querySelector('.pps-mana-metamagic');
    let nativeList, nativeToggle, nativeInfo, syncing = false, pricingKey, nativeInputs = [];
    let pricingContext = {};
    const manaSummary = panel.querySelector('[data-mana-summary]');
    const selectedSummary = panel.querySelector('[data-mana-selected-summary]');
    const optionsSummary = panel.querySelector('[data-mana-options-summary]');
    const parameters = new Map(rows.map(row => [row.key, row.parameter]));
    const pendingParameters = new Map();
    const disabledButtons = new Map();
    const syncSubmit = () => {
      if (pendingParameters.size) {
        for (const button of form.querySelectorAll('button[type="submit"], button:not([type]), input[type="submit"]')) {
          if (!disabledButtons.has(button)) disabledButtons.set(button, button.disabled);
          button.disabled = true;
        }
      } else {
        for (const [button, disabled] of disabledButtons) button.disabled = disabled;
        disabledButtons.clear();
      }
    };
    const cancelParameter = key => {
      const request = pendingParameters.get(key);
      if (!request) return;
      pendingParameters.delete(key);
      request.close();
    };
    dialog._ppsManaCancelParameters = () => {
      for (const key of pendingParameters.keys()) cancelParameter(key);
      syncSubmit();
    };
    form.addEventListener('submit', event => {
      if (pendingParameters.size) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, { capture: true });
    let regularDetails = '';
    let wayangControl, wayangField;
    const controls = new Map([...panel.querySelectorAll('[data-mana-key]')].map(row => [row.dataset.manaKey, row]));
    const defaultSlots = new Map([...controls].map(([key, row]) => [key, row.querySelector('[data-mana-slot-placeholder]').cloneNode(true)]));
    const featureEdits = new Set(Object.keys(dialog._ppsManaFeatures ?? {}));
    const nativeFeatures = new Set();
    const syncFeatures = () => {
      const selected = {};
      for (const input of panel.querySelectorAll('[data-mana-feature]')) {
        const id = input.dataset.manaFeature;
        const native = form.querySelector(`.nas-metamagic-features input[data-feature-id="${id}"]`);
        input.closest('label').hidden = !!native;
        if (native) {
          const first = !nativeFeatures.has(native);
          nativeFeatures.add(native);
          if (first) native.addEventListener('change', () => {
            featureEdits.add(id);
            refreshPreview();
          });
          if (first && featureEdits.has(id) && native.checked !== input.checked) {
            native.checked = input.checked;
            native.dispatchEvent(new Event('change', { bubbles: true }));
          }
          // NAS's normal intent check only sees Slot selections. Mana can use these too.
          native.disabled = false;
          native.closest('label').style.display = '';
          input.checked = native.checked;
        } else selected[id] = input.checked;
      }
      const group = panel.querySelector('[data-mana-feature-group]');
      if (group) group.style.display = [...group.querySelectorAll(':scope > label')].some(label => !label.hidden) ? '' : 'none';
      panel.querySelector(`[name="${FEATURES_FIELD}"]`).value = JSON.stringify(selected);
      dialog._ppsManaFeatures = Object.fromEntries([...panel.querySelectorAll('[data-mana-feature]')]
        .filter(input => featureEdits.has(input.dataset.manaFeature)).map(input => [input.dataset.manaFeature, input.checked]));
    };
    const refreshPreview = () => {
      const traitField = form.querySelector('[name="traitOptions"]');
      const currentWayang = form.querySelector('[data-trait-id="wayangSpellhunterMinata"]')?.closest('label');
      if (currentWayang) { wayangControl = currentWayang; wayangField = traitField; }
      const wayang = currentWayang ?? (traitField && traitField === wayangField ? wayangControl : undefined);
      const nativeModifiers = form.querySelector('.nas-metamagic-features');
      const modifiers = metamagicModifierRow(form);
      // NAS falls back to Miscellaneous when no class-feature row was created.
      if (wayang && modifiers && wayang.parentElement !== modifiers) modifiers.append(wayang);
      if (wayang && nativeModifiers) nativeModifiers.style.display = '';
      syncFeatures();
      const hidePreview = game.settings.get(NAS_ID, 'metamagicPreviewMode') === 'none';
      const ownPreview = panel.querySelector('.pps-metamagic-preview');
      if (ownPreview) ownPreview.hidden = hidePreview;
      if (hidePreview) {
        if (nativeInfo) nativeInfo.style.display = 'none';
        return;
      }
      const data = Object.fromEntries(['featOptions', 'traitOptions', 'metamagicOptions', FEATURES_FIELD].map(key => [key, form.querySelector(`[name="${key}"]`)?.value]));
      data[IRIS_FIELD] = form.querySelector(`[name="${IRIS_FIELD}"]`)?.checked === true;
      const key = JSON.stringify([data, supportsAzraelsIris(api), !!nasAdditionsApi()?.metamagicTraits]);
      if (key !== pricingKey) {
        pricingKey = key;
        void previewManaMetamagicPricing(use, api, data).then(context => {
          if (pricingKey !== key || !panel.isConnected) return;
          pricingContext = context;
          refreshPreview();
        });
      }
      const active = new Set((dialog._ppsManaMetamagic ?? []).map(entry => entry.key));
      const entries = rows.filter(row => active.has(row.key)).map(row => ({ ...row, selected: true, parameter: parameters.get(row.key) }));
      const regular = JSON.parse(form.querySelector('[name="metamagicNames"]')?.value || '[]');
      const { prices, error } = manaMetamagicPrices(entries, baseLevel, { ...pricingContext, metamagicNames: regular }, featureSources, api);
      const total = manaSummary.querySelector('[data-mana-total]');
      const costText = String(error ?? entries.reduce((total, entry) => total + (entry.selected ? prices.get(entry.key) : 0), 0));
      // While waiting for NAS, the observer also sees this preview's descendants.
      // Replacing identical text triggers another callback in current Chromium.
      if (total.textContent !== costText) total.textContent = costText;
      const mana = (dialog._ppsManaMetamagic ?? []).map(entry => rows.find(row => row.key === entry.key)?.name).filter(Boolean);
      const names = (nativeToggle ?? fallbackToggle).checked ? [...new Set([...regular, ...mana])] : [];
      const text = game.i18n.format('NAS.metamagic.preview.selected', { value: names.join(', ') || game.i18n.localize('NAS.common.labels.none') });
      if (selectedSummary.textContent !== text) selectedSummary.textContent = text;
      const previewLine = key => [...(nativeInfo?.children ?? [])].find(child => child !== selectedSummary && child !== optionsSummary
        && child.textContent.startsWith(game.i18n.format(`NAS.metamagic.preview.${key}`, { value: '' })));
      const nativeOptions = previewLine('options');
      if (nativeOptions) regularDetails = nativeOptions.textContent.slice(game.i18n.format('NAS.metamagic.preview.options', { value: '' }).length).trim();
      const details = [];
      if (regularDetails && regularDetails !== game.i18n.localize('NAS.common.labels.none')) details.push(regularDetails);
      for (const entry of dialog._ppsManaMetamagic ?? []) {
        if (entry.key === 'heightenSpell') details.push(game.i18n.format('NAS.metamagic.preview.heightenDetail', { level: entry.parameter }));
        if (entry.key === 'reachSpell') details.push(game.i18n.format('NAS.metamagic.preview.reachDetail', { steps: entry.parameter }));
      }
      const optionsText = game.i18n.format('NAS.metamagic.preview.options', { value: details.join(' | ') || game.i18n.localize('NAS.common.labels.none') });
      if (optionsSummary.textContent !== optionsText) optionsSummary.textContent = optionsText;
      const heighten = (dialog._ppsManaMetamagic ?? []).find(entry => entry.key === 'heightenSpell');
      const effectiveLevel = heighten && previewLine('effectiveSpellLevel');
      if (effectiveLevel) {
        const prefix = game.i18n.format('NAS.metamagic.preview.effectiveSpellLevel', { value: '' });
        const nativeLevel = Number(effectiveLevel.textContent.slice(prefix.length));
        const text = game.i18n.format('NAS.metamagic.preview.effectiveSpellLevel', { value: Math.max(baseLevel, nativeLevel || 0, heighten.parameter) });
        if (effectiveLevel.textContent !== text) effectiveLevel.textContent = text;
      }
      if (nativeInfo && selectedSummary.parentElement !== nativeInfo) {
        const nativeSelected = previewLine('selected');
        if (nativeSelected && nativeSelected !== manaSummary) nativeSelected.replaceWith(selectedSummary);
        else nativeInfo.prepend(selectedSummary);
      }
      if (nativeOptions) nativeOptions.replaceWith(optionsSummary);
      else if (nativeInfo && optionsSummary.parentElement !== nativeInfo) selectedSummary.after(optionsSummary);
      if (nativeInfo) {
        const slotLine = previewLine('requiredSlotLevel') ?? previewLine('requiredSlotLevelUses');
        const anchor = slotLine ?? optionsSummary;
        if (manaSummary.parentElement !== nativeInfo || manaSummary.previousElementSibling !== anchor) anchor.after(manaSummary);
        nativeInfo.style.display = '';
      }
    };
    const sources = new Map();
    const sync = () => {
      if (syncing) return;
      syncing = true;
      const values = [];
      const state = {};
      const enabled = (nativeToggle ?? fallbackToggle).checked;
      if (!enabled) for (const key of pendingParameters.keys()) {
        controls.get(key).querySelector('[data-mana-selected]').checked = false;
        cancelParameter(key);
      }
      for (const [key, row] of controls) {
        const parameter = parameters.get(key);
        const resource = row.querySelector('[data-mana-resource]');
        for (const input of row.querySelectorAll('[data-mana-pay]')) input.checked = input.dataset.manaPay === resource.value;
        const mana = resource.value === 'mana';
        const checked = row.querySelector('[data-mana-selected]').checked;
        if (edited.has(key)) state[key] = { checked: checked && !pendingParameters.has(key), resource: resource.value, parameter,
          nativeSource: resource.value.startsWith('nas:') ? (sources.get(key) ?? [])[Number(resource.value.slice(4))]?.value : undefined };
        for (const [index, input] of (sources.get(key) ?? []).entries()) {
          const normal = enabled && checked && resource.value === `nas:${index}`;
          if (input.checked !== normal) { input.checked = normal; input.dispatchEvent(new Event('change', { bubbles: true })); }
        }
        if (enabled && checked && mana && !pendingParameters.has(key)) values.push({ key, parameter });
      }
      // NAS's master control refreshes its preview from the regular selections.
      nativeToggle?.dispatchEvent(new Event('change', { bubbles: true }));
      dialog._ppsManaMetamagic = values;
      dialog._ppsMetamagic = state;
      panel.querySelector(`[name="${FIELD}"]`).value = JSON.stringify(values);
      syncSubmit();
      refreshPreview();
      syncing = false;
    };
    // PF1 binds every flag checkbox and select after _renderInner. These controls own their state.
    panel.addEventListener('change', event => {
      if (event.target.dataset.traitId === 'wayangSpellhunterMinata' || event.target.name === IRIS_FIELD) {
        // A relocated NAS checkbox keeps its original change handler.
        return;
      }
      event.stopPropagation();
      const row = event.target.closest('[data-mana-key]');
      if (row) edited.add(row.dataset.manaKey);
      if (event.target.dataset.manaFeature) featureEdits.add(event.target.dataset.manaFeature);
      if (event.target.matches('input[type="radio"][data-mana-pay]')) row.querySelector('[data-mana-resource]').value = event.target.dataset.manaPay;
      const key = row?.dataset.manaKey;
      if (key && (!row.querySelector('[data-mana-selected]').checked || row.querySelector('[data-mana-resource]').value !== 'mana')) cancelParameter(key);
      if (['heightenSpell', 'reachSpell'].includes(key) && row.querySelector('[data-mana-selected]').checked
        && row.querySelector('[data-mana-resource]').value === 'mana' && !pendingParameters.has(key)) {
        const request = promptManaMetamagicParameter(key, baseLevel, use.action.range.units);
        pendingParameters.set(key, request);
        void request.result.then(value => {
          if (pendingParameters.get(key) !== request) return;
          pendingParameters.delete(key);
          if (!panel.isConnected || !row.querySelector('[data-mana-selected]').checked || row.querySelector('[data-mana-resource]').value !== 'mana') return;
          if (value === null) row.querySelector('[data-mana-selected]').checked = false;
          else parameters.set(key, value);
          sync();
        });
      }
      sync();
    }, { capture: true });
    fallbackLabel.addEventListener('change', event => {
      event.stopPropagation();
      dialog._ppsMetamagicEnabled = fallbackToggle.checked;
      fallback.hidden = !fallbackToggle.checked;
      sync();
      dialog.setPosition?.({ height: 'auto' });
    }, { capture: true });
    const resize = event => {
      dialog._ppsManaMetamagicOpen = event.currentTarget.open;
      dialog.setPosition?.({ height: 'auto' });
    };
    fallback.addEventListener('toggle', resize);
    // NAS creates its controls asynchronously in renderAttackDialog. Merge once they exist.
    const merge = () => {
      const dropdown = form.querySelector('details.metamagic-dropdown');
      const list = dropdown?.querySelector('.metamagic-options');
      if (!list) return;
      const inputsNow = [...list.querySelectorAll('input[data-meta-name]')];
      if (list === nativeList && inputsNow.length === nativeInputs.length && inputsNow.every((input, index) => input === nativeInputs[index])) return;
      const newList = list !== nativeList;
      nativeList = list;
      nativeInputs = inputsNow;
      nativeToggle = form.querySelector('input[name="metamagic"]');
      for (const def of rows) {
        const inputs = inputsNow.filter(input => input.dataset.metaName === def.name);
        const previous = sources.get(def.key) ?? [];
        if (!newList && inputs.length === previous.length && inputs.every((input, index) => input === previous[index])) continue;
        const row = controls.get(def.key);
        const resource = row.querySelector('[data-mana-resource]');
        const sourceId = resource.value.startsWith('nas:') ? previous[Number(resource.value.slice(4))]?.value ?? remembered[def.key]?.nativeSource : undefined;
        sources.set(def.key, inputs);
        const payments = inputs.map((input, index) => {
          const label = input.closest('label');
          const payment = document.createElement('label');
          payment.className = 'checkbox';
          payment.dataset.tooltip = label.textContent.trim();
          const radio = document.createElement('input');
          radio.type = 'radio';
          radio.name = `pps.metamagicResource.${def.key}`;
          radio.value = radio.dataset.manaPay = `nas:${index}`;
          payment.append(radio, document.createTextNode(input.dataset.type === 'feat' ? ' Slot' : ` ${label.textContent.trim()}`));
          label.hidden = true;
          input.addEventListener('change', () => {
            if (syncing) return;
            edited.add(def.key);
            const current = inputs.findIndex(entry => entry.checked);
            if (current >= 0) resource.value = `nas:${current}`;
            if (current >= 0 || resource.value !== 'mana') row.querySelector('[data-mana-selected]').checked = current >= 0;
            sync();
          });
          return payment;
        });
        row.querySelector('[data-mana-sources]').replaceChildren(...(payments.length ? payments : [defaultSlots.get(def.key)]));
        const current = inputs.findIndex(input => input.checked);
        const sourceIndex = sourceId ? inputs.findIndex(input => input.value === sourceId) : -1;
        if (resource.value.startsWith('nas:') && sourceId) {
          if (sourceIndex >= 0) resource.value = `nas:${sourceIndex}`;
          else {
            row.querySelector('[data-mana-selected]').checked = false;
            resource.value = 'mana';
            edited.add(def.key);
          }
        } else if (!newList && resource.value.startsWith('nas:') && !inputs.length) {
          row.querySelector('[data-mana-selected]').checked = false;
          resource.value = 'mana';
          edited.add(def.key);
        } else if (edited.has(def.key)) {
          // Retain the current choice when NAS refreshes or translates its sources.
        } else if (current >= 0) {
          resource.value = `nas:${current}`;
          row.querySelector('[data-mana-selected]').checked = true;
        } else if (inputs.length && !row.querySelector('[data-mana-selected]').checked) resource.value = 'nas:0';
        if (resource.value.startsWith('nas:') && !inputs[Number(resource.value.slice(4))]) {
          row.querySelector('[data-mana-selected]').checked = false;
          resource.value = 'mana';
          edited.add(def.key);
        }
      }
      list.hidden = ![...list.querySelectorAll('label')].some(label => !label.hidden);
      dropdown.append(panel);
      dropdown.classList.add('pps-metamagic-combined');
      nativeInfo = dropdown.querySelector('.nas-metamagic-info');
      if (nativeInfo) {
        refreshPreview();
        panel.querySelector('.pps-metamagic-preview')?.remove();
      }
      dropdown.open ||= fallback.open;
      fallbackLabel.remove();
      fallback.remove();
      if (newList) dropdown.addEventListener('toggle', resize);
      if (newList) nativeToggle?.addEventListener('change', () => {
        if (!syncing) dialog._ppsMetamagicEnabled = nativeToggle.checked;
        sync();
      });
      if (nativeToggle) {
        const enabled = dialog._ppsMetamagicEnabled ?? (nativeToggle.checked || fallbackToggle.checked
          || [...controls.values()].some(row => row.querySelector('[data-mana-selected]').checked));
        if (nativeToggle.checked !== enabled) {
          nativeToggle.checked = enabled;
          nativeToggle.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
      sync();
      dialog.setPosition?.({ height: 'auto' });
    };
    let observedFields = [];
    const observeFields = () => {
      const fields = [...form.querySelectorAll('input[name="metamagicNames"], input[name="metamagicOptions"], input[name="featOptions"], input[name="traitOptions"]')];
      if (fields.length === observedFields.length && fields.every((field, index) => field === observedFields[index])) return;
      observedFields = fields;
      observer.disconnect();
      observer.observe(flags, { childList: true, subtree: true });
      for (const field of fields) observer.observe(field, { attributes: true, attributeFilter: ['value'] });
    };
    const observer = new MutationObserver(() => { observeFields(); merge(); refreshPreview(); });
    dialog._ppsRefreshMetamagic = () => {
      if (!panel.isConnected) return;
      pricingKey = undefined;
      sync();
    };
    dialog._ppsManaObserver = observer;
    observer.observe(flags, { childList: true, subtree: true });
    observeFields();
    sync();
    merge();
  })();
}

/** NAS Additions can finish its asynchronous connection after a spell dialog opens. */
export function refreshNasMetamagicDialogs(api = nas) {
  for (const dialog of Object.values(ui.windows ?? {})) {
    if (dialog.actionUse?.item?.type !== 'spell') continue;
    const element = dialog.element;
    const root = element?.nodeType === 1 ? element : element?.[0] ?? element;
    const form = root?.matches?.('form') ? root : root?.querySelector?.('form');
    if (!form) continue;
    const wasChecked = form.querySelector(`[name="${IRIS_FIELD}"]`)?.checked;
    renderIrisModifier(dialog, form, supportsAzraelsIris(api));
    if (wasChecked !== form.querySelector(`[name="${IRIS_FIELD}"]`)?.checked) {
      form.querySelector('[name="metamagic"]')?.dispatchEvent(new Event('change', { bubbles: true }));
    }
    dialog._ppsRefreshMetamagic?.();
  }
}

export function manaMetamagicError(use) {
  const state = use.shared.manaMetamagic;
  if (!state) return;
  if (state.error) return state.error;
  if (manaMetamagicPool(use.actor) !== state.pool || !state.pool.isOwner) return 'An enabled Power tagged metamagicMastery and an owned Mana pool are required.';
  if (poolValue(state.pool) < state.cost) return 'Insufficient mana for the selected metamagic.';
}

/** Apply NAS's exported effect handlers after its ordinary spell context has been prepared. */
export async function prepareManaMetamagic(use, api = nas) {
  const raw = use.formData?.[FIELD];
  if (!raw || raw === '[]') return;
  try {
    if (use.item.type !== 'spell' || !api || !game.settings.get(NAS_ID, 'enableMetamagicAutomation')) throw new Error('Enable NAS Metamagic Automation to use Mana Metamagic.');
    const pool = manaMetamagicPool(use.actor);
    if (!pool) throw new Error('An enabled Power tagged metamagicMastery and a Mana pool are required.');
    const selected = JSON.parse(raw);
    if (!Array.isArray(selected) || selected.length > api.definitions.length) throw new Error('Invalid mana metamagic selection.');
    const context = use.shared.nasSpellContext;
    if (!context) throw new Error('NAS did not prepare a spell context for this cast.');
    if (use.shared.reject || use.shared.scriptData?.reject) return;
    const baseLevel = Number(context.spellLevel.original);
    const eligible = new Map(choices(use, api, new Set(selected.map(entry => entry?.key))).map(def => [def.key, def]));
    const seen = new Set();
    for (const entry of selected) {
      if (!entry || typeof entry.key !== 'string') throw new Error('Invalid mana metamagic selection.');
      const def = eligible.get(entry.key);
      if (!def || seen.has(entry.key)) throw new Error('Choose each applicable metamagic once.');
      if (context.metamagic?.applied?.includes(def.name) || context.metamagicNames?.includes(def.name)) throw new Error(`${def.name} is already applied by NAS.`);
      if (entry.key === 'reachSpell') {
        const maximum = { touch: 3, close: 2, medium: 1 }[(use.shared.manaMetamagicSource?.action.range ?? context.range.range).units] ?? 0;
        if (!Number.isSafeInteger(entry.parameter) || entry.parameter > maximum) throw new Error('Choose a valid Reach Spell increase.');
      }
      if (entry.key === 'heightenSpell' && entry.parameter > 9) throw new Error('Heighten Spell cannot exceed 9th level.');
      metamagicIncrease(entry.key, entry.parameter, baseLevel);
      seen.add(entry.key);
    }
    if (!seen.size) return;
    const sources = await api.pricing?.getSorcererMetamagicFeatureSources(use.actor, use.item) ?? [];
    const pricingContext = { ...context, formData: use.formData };
    applyManaFeatureOptions(pricingContext, use.formData);
    const { prices, error: pricingError } = manaMetamagicPrices(selected.map(entry => ({ ...entry, owned: eligible.get(entry.key).owned, selected: true })), baseLevel, pricingContext, sources, api);
    if (pricingError) throw new Error(pricingError);
    const cost = [...prices.values()].reduce((total, value) => total + value, 0);
    use.shared.manaMetamagic = { pool, cost, baseLevel: use.item.system.level };
    const error = manaMetamagicError(use);
    if (error) throw new Error(error);
    const previous = context.metamagic?.slotIncrease ?? 0;
    const priorApplied = context.metamagic?.applied?.length ?? 0;
    const chargedLevel = use.item.system.level;
    // NAS applies Reach before Enlarge. Preserve that order when the two use different resources.
    const enlargeAfterReach = seen.has('reachSpell') && context.metamagic?.applied?.includes('Enlarge Spell');
    if (enlargeAfterReach) context.range.range = foundry.utils.deepClone(use.shared.manaMetamagicSource.action.range);
    context.metamagic ??= { applied: [], slotIncrease: 0 };
    context.rollPatch ??= {}; context.rollPatch.damage ??= {}; context.rollPatch.damage.transforms ??= [];
    for (const key of APPLY_ORDER.filter(key => seen.has(key) || (enlargeAfterReach && key === 'enlargeSpell'))) {
      const def = api.modules[key].METAMAGIC_DEFINITION;
      if (DAMAGE_TRANSFORMS.includes(key)) {
        context.rollPatch.damage.transforms.push(key);
        context.metamagic.applied.push(def.name);
        continue;
      }
      const parameter = selected.find(entry => entry.key === def.key)?.parameter;
      let result;
      if (def.key === 'heightenSpell') {
        result = api.modules[def.key].applyHeightenSpell(context, { originalLevel: baseLevel, targetLevel: parameter });
        use.shared.rollData.sl = context.spellLevel.effective;
        use.shared.saveDC = use.action.getDC(use.shared.rollData);
        api.refreshSpellSaveDc(use, context);
      } else if (def.key === 'reachSpell') result = api.modules[def.key].applyReachSpell(context, parameter);
      else if (def.key === 'dazingSpell') result = await api.modules[def.key].applyDazingSpell(context, use, { rounds: baseLevel });
      else {
        const fn = api.modules[def.key][`apply${def.key[0].toUpperCase()}${def.key.slice(1)}`];
        result = fn(context, use);
      }
      if (result === false) throw new Error(`${def.name} could not be applied.`);
      if (def.key === 'selectiveSpell') context.metamagic.selectiveExclusionsPending = true;
    }
    const transforms = context.rollPatch.damage.transforms;
    context.rollPatch.damage.transforms = [...DAMAGE_TRANSFORMS.filter(key => transforms.includes(key)),
      ...transforms.filter(key => !DAMAGE_TRANSFORMS.includes(key))];
    context.metamagic.slotIncrease = previous;
    const names = api.definitions.filter(def => seen.has(def.key)).map(def => def.name);
    context.metamagicNames = [...new Set([...(context.metamagicNames ?? []), ...names])];
    const book = use.actor.system.attributes.spells.spellbooks[use.item.system.spellbook];
    if (book?.spontaneous && !priorApplied && !seen.has('quickenSpell') && !context.metamagic.bypassCastTimeIncrease) {
      const short = ['swift', 'immediate', 'move'].includes(context.activation.type);
      if (context.activation.type === 'standard' || (short && game.settings.get(NAS_ID, 'metamagicCastTimeRule') !== 'standard')) {
        context.activation = { ...context.activation, type: 'full', cost: 1,
          ...(context.activation.unchained ? { unchained: { type: 'full', cost: 1 } } : {}) };
      } else if (!short) context.activationExtraFullRound = true;
    }
    // Heighten changes effective level/DC; the underlying spell retains its original slot.
    context.notes = { ...context.notes, footer: [...(context.notes?.footer ?? []), `Mana Metamagic: ${names.join(', ')} — ${cost} mana.`] };
    const restore = api.applyActionUseOverrides(use, { ...context, spellLevel: { ...context.spellLevel, effective: chargedLevel } });
    const previousRestore = use.shared.nasRestoreOverrides;
    use.shared.nasRestoreOverrides = () => { restore(); previousRestore?.(); };
    use.shared.rollData.nasMeta = { ...use.shared.rollData.nasMeta, rollTransforms: context.rollPatch.damage.transforms,
      metamagicNames: context.metamagicNames, intensifySourceParts: context.damage.parts.map(part => part.formula ?? part[0] ?? '') };
  } catch (error) {
    use.shared.manaMetamagic = { ...use.shared.manaMetamagic, error: error.message };
  }
}

export async function spendManaMetamagic(use) {
  const state = use.shared.manaMetamagic;
  if (!state || state.paid || use.shared.reject || use.shared.scriptData?.reject) return;
  if (state.payment) return state.payment;
  state.payment = adjustPool(state.pool, -state.cost, { spend: true, guard: () => {
      const error = manaMetamagicError(use);
      if (error) throw new Error(error);
      return true;
    } }).then(() => { state.paid = true; }, error => {
      ui.notifications.warn(error.message); (use.shared.scriptData ??= {}).reject = true;
    });
  return state.payment;
}

/** NAS's highest-only title omits other applied feats; combined casts list every prefix. */
export function renderManaMetamagicTitle(use, api = nas) {
  if (!api || use.item?.type !== 'spell' || !Object.hasOwn(use.formData ?? {}, FIELD)
    || game.settings.get(NAS_ID, 'metamagicChatCardNameMode') !== 'highest') return;
  const context = use.shared.nasSpellContext;
  const names = context?.metamagic?.applied?.length ? context.metamagic.applied : context?.metamagicNames ?? [];
  const definitions = new Map(api.definitions.map(def => [def.name, def]));
  const prefixes = [...new Set(names.map(name => definitions.get(name)?.prefix).filter(Boolean))];
  const current = use.shared.templateData?.name;
  if (!prefixes.length || typeof current !== 'string' || !current.trim()) return;
  const prefix = prefixes.join(' ');
  if (current !== use.item.name && current.startsWith(`${prefix} `)) return;
  const previous = definitions.get(context.metamagic?.chatCardPrefixSourceName)?.prefix;
  const base = current !== use.item.name && previous && current.startsWith(`${previous} `) ? current.slice(previous.length + 1) : current;
  use.shared.templateData.name = base !== use.item.name && base.startsWith(`${prefix} `) ? base : `${prefix} ${base}`;
}

export async function registerManaMetamagic() {
  if (installed || !game.modules.get(NAS_ID)?.active) return;
  try {
    const load = path => import(new URL(`../../${NAS_ID}/src/features/automation/${path}`, import.meta.url).href);
    const [meta, eligibility, data, overrides, traits, feats, classes, slotCalculation, ...modules] = await Promise.all([
      load('metamagic/metamagic.js'), load('metamagic/metamagicEligibility.js'), load('utils/spellActionData.js'), load('utils/actionUseOverrides.js'),
      load('metamagic/traits/index.js'), load('metamagic/feats/index.js'), load('metamagic/classes/sorcerer/sorcerer.js'),
      load('metamagic/applyMetamagic.js'),
      ...Object.keys(LEVELS).map(key => load(`metamagic/${key}.js`)),
    ]);
    nas = { definitions: meta.METAMAGIC_DEFINITIONS, pricing: { ...traits, ...feats, ...classes }, modules: Object.fromEntries(Object.keys(LEVELS).map((key, i) => [key, modules[i]])),
      supportsAzraelsIris: slotCalculation.AZRAELS_IRIS_SUPPORTED === true,
      eligible: eligibility.canApplyMetamagicToSpellContext, refreshSpellSaveDc: data.refreshSpellSaveDc, applyActionUseOverrides: overrides.applyActionUseOverrides };
    const wrappers = {
      alterRollData: function (wrapped, ...args) {
        if (this.formData?.[FIELD] && this.formData[FIELD] !== '[]') this.shared.manaMetamagicSource = metamagicEligibilitySource(this);
        return wrapped(...args);
      },
      handleConditionals: async function (wrapped, ...args) {
        if (this.formData?.[FIELD] && this.formData[FIELD] !== '[]') await prepareManaMetamagic(this);
        return wrapped(...args);
      },
    };
    for (const [method, wrapper] of Object.entries(wrappers)) {
      if (registered.has(method)) continue;
      libWrapper.register(MODULE_ID, `pf1.actionUse.ActionUse.prototype.${method}`, wrapper, 'WRAPPER');
      registered.add(method);
    }
    Hooks.on('closeAttackDialog', dialog => {
      dialog._ppsManaObserver?.disconnect(); dialog._ppsManaCancelParameters?.(); dialog._ppsIrisObserver?.disconnect();
    });
    Hooks.on('pf1PreDisplayActionUse', use => renderManaMetamagicTitle(use));
    Hooks.on('pf1NasAdditionsReady', () => refreshNasMetamagicDialogs());
    installed = true;
  } catch (error) {
    nas = undefined;
    console.error('PF1 Powers | NAS mana metamagic could not initialize', error);
    ui.notifications.warn('PF1 Powers could not connect to NAS metamagic. Other Powers features remain available.');
  }
}
