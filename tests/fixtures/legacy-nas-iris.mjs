// Reproduce the previously supplied NAS change for legacy regression tests only.

function replaceOnce(text, before, after) {
  if (text.split(before).length !== 2) throw new Error(`NAS source differs at: ${before.slice(0, 90)}`);
  return text.replace(before, after);
}

export function addIrisSlotModifier(text) {
  text = text.replace(/\r\n/g, '\n');
  text = replaceOnce(text, 'const SHORT_CAST_TYPES =',
    'export const AZRAELS_IRIS_SUPPORTED = true;\n\nconst SHORT_CAST_TYPES =');
  return replaceOnce(text, '  const slotAdjustmentRaw =\n',
    '  const slotAdjustmentRaw =\n    (context?.formData?.["pps.azraelsIris"] === true ? -1 : 0) +\n');
}

export function addIrisPreviewModifier(text) {
  text = text.replace(/\r\n/g, '\n');
  text = replaceOnce(text, '  timelessSoulActive = false,\n  actionItem = null,',
    '  timelessSoulActive = false,\n  dialog = null,\n  actionItem = null,');
  text = replaceOnce(text, '  return adjustment;\n}\n\nfunction getMaskFocusDisplayNameFromDialog',
    '  const form = elementFromHtmlLike(dialog?.element);\n'
    + '  if (form?.querySelector(\'[name="pps.azraelsIris"]\')?.checked === true) adjustment -= 1;\n'
    + '  return adjustment;\n}\n\nfunction getMaskFocusDisplayNameFromDialog');
  return replaceOnce(text, '    timelessSoulActive: timelessSoulApplies,\n    actionItem,',
    '    timelessSoulActive: timelessSoulApplies,\n    dialog,\n    actionItem,');
}

