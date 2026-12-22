export const MODULE_ID = "pf1-power-systems";
export const DEFAULT_POOL_IMAGE = "icons/magic/symbols/runes-star-pentagon-blue.webp";
export const ABILITY_TYPE = `${MODULE_ID}.ability`;
export const POWER_SAVE_ACTION = `${MODULE_ID}.save`;
export const POWER_MELEE_ACTION = `${MODULE_ID}.msak`;
export const POWER_RANGED_ACTION = `${MODULE_ID}.rsak`;
export const RESOURCE_TYPES = {
  chrysos: "Chrysos", combatStamina: "Combat Stamina", custom: "Custom", energy: "Energy", mana: "Mana",
  naturalKi: "Natural Ki", psi: "Psi", resonance: "Resonance",
};
export const RESOURCE_DESCRIPTIONS = {
  chrysos: `<p>You gain a chrysos pool. This pool can hold a maximum amount of chrysos points equal to your Hit Dice. Your chrysos pool does not naturally replenish. Any points you had from the previous day are lost. You may expend a prepared extract to gain an equal amount of chrysos points to the level of the extract expended. Chrysos points gained in excess of your pool's maximum are lost.</p>
<p>You may spend these chrysos points on abilities granted through your mastery of alchemy.</p>`,
  combatStamina: `<p>You gain a stamina pool. This pool can hold a maximum number of stamina points equal to your base attack bonus + your highest physical ability score modifier. You gain stamina points by resting for short periods of time. You don't have to sleep while resting in this way, but you can't exert yourself. You stop regaining stamina points if you enter combat; take an action that requires a Strength-, Dexterity-, or Constitution-based skill check or an ability check tied to one of those ability scores; or take more than one move action or standard action in a round (you can still take free, immediate, and swift actions). This reduction in your number of actions per round also effectively halves your overland speed. For each uninterrupted minute you rest in this way, you regain 1 stamina point. If you are suffering from any of the following conditions, you can't regain stamina points: confused, cowering, dazed, dead, disabled, exhausted, fascinated, frightened, helpless, nauseated, panicked, paralyzed, petrified, shaken, sickened, staggered, or stunned. Stamina points gained in excess of your pool's maximum are lost.</p>
<p>You can spend stamina points on combat tricks, or abilities granted through your martial prowess.</p>
<p>The specific effects of a combat trick are dictated by combat feats. You can use as many combat tricks on the same action or attack as you like (as long as you have the stamina points to spend), but you can't use the same combat trick twice within its scope. For instance, if you have a combat trick that affects a single attack, you can't use that combat trick more than once on the same attack.</p>`,
  mana: `<p>You gain a mana pool. This pool can hold a maximum amount of mana points equal to your Constitution modifier + your spellcasting modifier. At the start of your turn, you gain 1 mana point. Mana points gained in excess of your pool's maximum are lost. At the beginning and end of combat, you lose all unspent mana points.</p>
<p>You may spend these mana points on abilities granted by your mastery of magic.</p>
<p>You carry a weave needle and an incanting loom, the tools required to alter and create new spells or extracts. If your weave needle or incanting loom are damaged, they are restored to full hit points the next time you prepare your spells or extracts. If your weave needle or incanting loom are lost or destroyed, they can be replaced after 1 day in a special ritual that costs 500gp. This ritual takes 1 hour to complete.</p>
<p>To create or alter a new spell, you must spend 1 hour if you are a prepared caster, or 1 minute if you are a spontaneous caster. Alchemists count as prepared spellcasters for the purposes of this ability system, though they must follow the existing rules of extract creation when creating or altering extracts. New or altered spells made through this ability system are always @UUID[Compendium.oloringal-pf1.ruleset-journal.JournalEntry.Ah8SzO4dYryVE3PJ.JournalEntryPage.vSqqhxaQLrHooUlh]{Rare Spells}. Any spell created must follow @UUID[Compendium.oloringal-pf1.ruleset-journal.JournalEntry.Ah8SzO4dYryVE3PJ.JournalEntryPage.W9DdR19TnWs60lju]{Spell Creation Rules}.</p>`,
  naturalKi: `<p>You gain a natural ki pool. This pool can hold a maximum amount of natural ki points equal to your Constitution modifier + your ki pool modifier. At the start of you turn, you gain 1 natural ki point. You may spend a standard action while in combat to gain 1 additional point of natural ki, or a full-round action to gain 2 additional points of natural ki. Natural ki points gained in excess of your pool's maximum are lost. At the beginning and end of combat, you lose all unspent natural ki points. Natural ki points can be spent in place of normal ki points.</p>
<p>You may spend these natural ki points on abilities granted through your mastery of ki.</p>`,
  psi: `<p>You gain a psi pool. This pool can hold a maximum amount of psi points equal to your Hit Dice. Your psi pool does not naturally replenish. Any points you had from the previous day are lost. You may expend a prepared spell to gain an equal amount of psi points to the level of the spell expended. Psi points gained in excess of your pool's maximum are lost.</p>
<p>You may spend these psi points on abilities granted through your mastery of psionics.</p>`,
  resonance: `<p>You gain a resonance pool. This pool can hold a maximum amount of resonance points equal to your Constitution modifier + your highest ability score modifier. At the start of your turn, you gain 1 resonance point. Resonance points gained in excess of your pool's maximum are lost. At the beginning and end of combat, you lose all unspent resonance points.</p>
<p>You may spend these resonance points on abilities granted by your goetic weapon.</p>
<p>If a goetic weapon attempts to take you as a host, if you attempt to form a bond with an unwilling goetic weapon, or if the weapon disagrees with your course of action, you may make a Will save to refuse. The DC for the Will save to resist the desires of a goetic weapon is equal to the ego of the goetic weapon.</p>
<p>Only a creature bonded with a goetic weapon is proficient with it, even they would be under normal circumstances. A goetic weapon can be upgraded as a normal magic weapon. For each increase to the goetic weapons enhancement bonus, the ego of the weapon increases by 2.</p>`,
};
export const CLASSIFICATIONS = {
  offense: "Offense", defense: "Defense", support: "Support", control: "Control", utility: "Utility",
};
export const COMPONENTS = {
  verbal: "Verbal", somatic: "Somatic", material: "Material",
  focus: "Focus", proximity: "Proximity",
};
export const COMPONENT_ABBREVIATIONS = { verbal: "V", somatic: "S", material: "M", focus: "F", proximity: "P" };
export const AWAKENINGS = { none: "None", "1st": "1st", "2nd": "2nd", "3rd": "3rd", "4th": "4th", "5th": "5th", "6th": "6th" };
export const POWER_CATEGORIES = { common: "Exoteric", unique: "Esoteric", esoteric: "Exceptional" };
export const COOLDOWN_PERIODS = { round: 'Per Round', minute: 'Per Minute', hour: 'Per Hour', day: 'Per Day', week: 'Per Week' };
export const GENERATION_TIMINGS = {
  turnStart: "Start of own turn", turnEnd: "End of own turn",
  round: "Start of each round", day: "Daily",
  combatStart: "Beginning of combat", combatEnd: "End of combat",
};
export const GENERATION_OPERATIONS = { add: "Add", set: "Set", spend: "Expend" };

const COMBAT_POOL_RULES = {
  generation: [{ id: "turn-start", timing: "turnStart", operation: "add", formula: "1" }],
  reset: [
    { id: "combat-start", timing: "combatStart", operation: "set", formula: "0" },
    { id: "combat-end", timing: "combatEnd", operation: "set", formula: "0" },
  ],
};
const DAILY_POOL_RESET = [{ id: "daily", timing: "day", operation: "set", formula: "0" }];
export const RESOURCE_POOL_DEFAULTS = {
  chrysos: { maximum: "@attributes.hd.total", reset: DAILY_POOL_RESET },
  combatStamina: { maximum: "@attributes.bab.total + max(@abilities.str.mod, @abilities.dex.mod, @abilities.con.mod)" },
  mana: { maximum: "@abilities.con.mod + @powers.abilityMod", ...COMBAT_POOL_RULES },
  naturalKi: { maximum: "@abilities.con.mod + @powers.abilityMod", ...COMBAT_POOL_RULES },
  psi: { maximum: "@attributes.hd.total", reset: DAILY_POOL_RESET },
  resonance: {
    maximum: "@abilities.con.mod + max(@abilities.str.mod, @abilities.dex.mod, @abilities.con.mod, @abilities.int.mod, @abilities.wis.mod, @abilities.cha.mod)",
    ...COMBAT_POOL_RULES,
  },
};

