import { MODULE_ID, ABILITY_TYPE } from "./config.mjs";

// PF1's weapon-to-attack metadata, plus ordinary equipment properties. Actions and uses stay on the power.
const FIELDS = [
  "baseTypes", "properties", "material", "alignments", "enh", "masterwork", "proficient", "held",
  "weapon", "weaponSubtype", "weaponGroups", "ammo", "armor", "equipmentType", "equipmentSubtype", "slot",
  "broken", "timeworn", "cursed", "artifact",
];

export function isEquipment(item) {
  return item?.type !== ABILITY_TYPE && (item?.isPhysical || item?.isQuasiPhysical);
}

export function linkedEquipment(power) {
  const id = power.system.linkedEquipmentId;
  if (!id || !power.actor) return null;
  const item = power.actor.items.get(id) ?? power.actor.allItems?.find(item => item.id === id);
  return isEquipment(item) ? item : null;
}

/** Inherit prepared equipment through PF1's normal preparation lifecycle. */
export function prepareEquipment(power) {
  const source = linkedEquipment(power);
  if (!source && !power._equipmentParent) return;
  for (const field of FIELDS) delete power.system[field];
  if (power._equipmentParent && power.links.parent === power._equipmentParent) {
    if (power._equipmentOriginalParent) power.links.parent = power._equipmentOriginalParent;
    else delete power.links.parent;
  }
  power._equipmentOriginalParent = power.links.parent;
  power._equipmentParent = source;
  if (!source) return;
  for (const field of FIELDS) {
    if (field !== 'weaponGroups' && source.system[field] !== undefined) power.system[field] = pf1.utils.deepClone(source.system[field]);
  }
  const groups = source.system.weaponGroups;
  if (groups) {
    // PF1's clone serializes Sets to arrays. Rebuild this trait with its native Sets and getters.
    power.system.weaponGroups = [...(groups.total ?? groups)];
    power._prepareTraits();
  }
  if (source.type === "weapon") power.system.weapon = { category: source.system.subType, type: source.system.weaponSubtype };
  power.system.broken = source.isBroken;
  // Roll Bonuses' Specific Item / Weapon targets already follow PF1 parent links.
  power.links.parent = source;
}

/** Extend only Self targeting; Roll Bonuses keeps its native source selection and bonus processing. */
export function linkedEquipmentSelfBonuses(wrapped, item, sources, ...args) {
  const matches = wrapped(item, sources, ...args);
  const equipment = item.type === ABILITY_TYPE ? linkedEquipment(item) : null;
  if (!equipment || !sources.includes(equipment) || !equipment.hasItemBooleanFlag(this.key) || matches.includes(equipment)) return matches;
  return [...matches, equipment];
}

export function registerEquipmentBonuses() {
  if (!globalThis.RollBonuses?.targetTypeMap?.target_self || !globalThis.libWrapper) return;
  libWrapper.register(MODULE_ID, "RollBonuses.targetTypeMap.target_self._getSourcesFor", linkedEquipmentSelfBonuses, "WRAPPER");
}
