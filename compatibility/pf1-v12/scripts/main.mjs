import { MODULE_ID, ABILITY_TYPE } from "./config.mjs";
import { registerAbility } from "./ability.mjs";
import { getPool, powerRollData, adjustPool, generatePool, applyPoolRules, evaluateFormula, prepareDailyRules, rollPowerLevel } from "./pool.mjs";
import { createPool, registerActorTab } from "./sheet.mjs";
import { registerCombatGeneration } from "./combat.mjs";
import { registerPowerActions } from "./actions.mjs";
import { registerResourceSettings, prepareResourceGrant } from "./resources.mjs";
import { registerEquipmentBonuses } from "./equipment.mjs";
import { registerPowerHints } from "./item-hints.mjs";
import { registerPowerCosts, actionPowerCost, validatePowerCost } from './costs.mjs';
import { registerPowerBrowser } from './browser.mjs';
import { registerChargeSources } from './charges.mjs';
import { registerPowerFormulaMigration } from './migration.mjs';
import { registerManaMetamagic } from './mana-metamagic.mjs';

Hooks.once("setup", registerEquipmentBonuses);
Hooks.once("setup", registerPowerHints);
Hooks.once('ready', registerManaMetamagic);

Hooks.once("init", () => {
  registerResourceSettings();
  registerPowerFormulaMigration();
  const Ability = registerAbility();
  registerPowerActions();
  registerPowerCosts();
  registerChargeSources();
  registerPowerBrowser();
  registerActorTab();
  // PF1 12.0 reused "configure" for the cancellable check after the dialog.
  const preUseHook = foundry.utils.isNewerVersion('12.1', game.system.version) ? 'pf1.action.configure' : 'pf1.action.prepared';
  Hooks.on(preUseHook, validatePowerUse);
  game.modules.get(MODULE_ID).api = Object.freeze({
    Ability, abilityType: ABILITY_TYPE, getPool, createPool, adjustPool, generatePool, applyPoolRules, rollPowerLevel,
  });
});

Hooks.on("pf1.rollData", (document, data) => {
  if (document.documentName !== "Actor") return;
  try { data.powers = powerRollData(document, data, { lazy: true }); }
  catch (error) { data.powers = { value: 0, max: 0, dc: 0, error: error.message }; }
});

Hooks.on("preCreateItem", (item, data, options) => {
  if (item.getFlag(MODULE_ID, "pool") && item.actor && getPool(item.actor)) {
    ui.notifications.warn("This character already has a personal resource pool.");
    return false;
  }
  prepareResourceGrant(item, data, options);
});

Hooks.on("pf1.register.ScriptCalls", registry => {
  for (const key of ["use", "postUse", "toggle"]) {
    const entry = registry.get(key);
    if (entry) entry.itemTypes.add(ABILITY_TYPE);
  }
});

// Recheck after the dialog: state or cost may have changed while it was open.
function validatePowerUse(use) {
  if (use.item.type !== ABILITY_TYPE) return;
  if (use.shared.rollData.chargeCost === undefined) return;
  if (!use.item.canUse) return false;
  const cost = use.shared.powerCharges?.limitedPower ? use.shared.powerCharges.cost : use.shared.rollData.chargeCost;
  try {
    const formula = use.action.uses.cost || use.item.system.getDefaultChargeFormula();
    const spec = actionPowerCost(use.item, use.action);
    if (spec) validatePowerCost(spec, use.shared.config.cost ?? use.shared.rollData.powers?.pointsSpent ?? spec.minimum);
    else evaluateFormula(formula, use.shared.rollData);
  } catch (error) {
    ui.notifications.error(error.message);
    return false;
  }
  if (!Number.isSafeInteger(cost) || cost < 0) {
    ui.notifications.error("Ability costs must be whole numbers, zero or greater.");
    return false;
  }
}

registerCombatGeneration();
Hooks.on("pf1.rest.configure", prepareDailyRules);
