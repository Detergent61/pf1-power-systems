export const IRIS_FIELD = 'pps.azraelsIris';

export function nasAdditionsApi() {
  const module = game.modules.get('pf1-nas-additions');
  return module?.active ? module.api : undefined;
}

export function supportsAzraelsIris(nas) {
  return nas?.supportsAzraelsIris === true || nasAdditionsApi()?.supportsAzraelsIris === true;
}

export function ownsAzraelsIris(actor) {
  return !!(actor?.itemTypes?.feat ?? actor?.items)?.find(item => item.type === 'feat' && !item.system.disabled
    && (item.system.tag === 'azraelsIris' || item.system.tags?.includes('azraelsIris')));
}

export function irisEnabled(context) {
  const element = context.dialog?.element;
  const root = element?.nodeType === 1 ? element : element?.[0] ?? element;
  const input = context.dialog?.form?.querySelector?.(`[name="${IRIS_FIELD}"]`) ?? root?.querySelector?.(`[name="${IRIS_FIELD}"]`);
  const value = input ? input.checked && !input.disabled : context.formData?.[IRIS_FIELD];
  return (value === true || value === 'true' || value === 'on' || value === 1)
    && ownsAzraelsIris(context.actor ?? context.dialog?.actionUse?.actor);
}

/** NAS omits its heading and row when it has no native class modifiers. */
export function metamagicModifierRow(form) {
  const native = form.querySelector('.nas-metamagic-features');
  if (!native) return form.querySelector('[data-mana-feature-group]');
  let row = native.querySelector('.nas-metamagic-feature-row');
  if (!row) {
    row = document.createElement('div');
    row.className = 'nas-metamagic-feature-row';
    row.append(...native.querySelectorAll(':scope > label.checkbox'));
    native.append(row);
  }
  if (!native.querySelector(':scope > div > strong, :scope > strong')) {
    const title = document.createElement('div');
    const text = document.createElement('strong');
    text.textContent = game.i18n.localize('NAS.metamagic.preview.modifiersTitle');
    title.append(text);
    native.prepend(title);
  }
  return row;
}

/** A manual confirmation of Eldritch Eye qualification; no caster-level detection. */
export function renderIrisModifier(dialog, form, supported) {
  if (!ownsAzraelsIris(dialog.actionUse.actor)) return;
  const tooltip = supported ? ''
    : 'Enable PF1 NAS Additions 0.1.3 or later with its NAS 3.0.1 metamagic support.';
  const existing = form.querySelector(`[name="${IRIS_FIELD}"]`);
  if (existing) {
    const wasDisabled = existing.disabled;
    existing.disabled = !supported;
    if (!supported) existing.checked = false;
    else if (wasDisabled) existing.checked = dialog._ppsIrisEnabled === true;
    const label = existing.closest('label');
    if (tooltip) label.dataset.tooltip = tooltip;
    else delete label.dataset.tooltip;
    return;
  }
  dialog._ppsIrisObserver?.disconnect();
  const label = document.createElement('label');
  label.className = 'checkbox pps-iris-modifier';
  const input = document.createElement('input');
  input.type = 'checkbox'; input.name = IRIS_FIELD;
  input.checked = supported && dialog._ppsIrisEnabled === true;
  input.disabled = !supported;
  if (tooltip) label.dataset.tooltip = tooltip;
  label.append(input, document.createTextNode(" Azrael's Iris"));
  input.addEventListener('change', event => {
    event.stopImmediatePropagation();
    dialog._ppsIrisEnabled = input.checked;
    const nativeToggle = form.querySelector('[name="metamagic"]');
    if (nativeToggle) nativeToggle.dispatchEvent(new Event('change', { bubbles: true }));
    else dialog._ppsRefreshMetamagic?.();
  }, { capture: true });
  const place = () => {
    const native = form.querySelector('.nas-metamagic-features');
    const target = metamagicModifierRow(form);
    label.hidden = !target;
    if (target && label.parentElement !== target) target.append(label);
    if (target && native) native.style.display = '';
  };
  form.append(label);
  place();
  const observer = new MutationObserver(place);
  observer.observe(form, { childList: true, subtree: true });
  dialog._ppsIrisObserver = observer;
}
