# PF1 Powers

Create named resource pools, define point generation and recovery, and assign pool profiles to character and NPC sheets. Pool defaults and linked powers can be imported and exported through the world settings.

---

## Requirements

- Pathfinder 1e 12.x on Foundry VTT 14 for the current release.
- The PF1 v11 release requires `oloringal-pf1`; the PF1 v12 release has no required module dependencies.

---

## Power Pools

Create named resource pools, define point generation and recovery, and assign pool profiles to character and NPC sheets. Pool defaults and linked powers can be imported and exported through the world settings.

---

## Powers

Adds Power items and a Powers tab with categories, point costs, variants, uses, and native PF1 actions. Play and Edit modes separate using powers from configuring profiles and items.

---

## Integrations

Power formulas can reference the pool’s prepared data. Linked equipment and optional NAS mana metamagic are supported where compatible.

---

> The following usage reference describes the PF1 v12 release. For PF1 v11, see the [earlier documentation](docs/previous-readme.md).

## Setting Up and Using Powers

1. Open **Configure Power Pools** in the module settings. Add a pool, set its defaults and recovery rules, and optionally drag in default Power items. Save the pools.
2. On a character or NPC sheet, enable **Show Powers Tab** in Settings. In Edit mode, create a Power Pool or open its Power Profile to choose a pool, ability, formulas, categories and recovery rules.
3. Create or drag Powers onto the actor. In Play mode, use the Powers tab to search, roll Power Level, activate powers and adjust points or uses.

Pool presets can be exported and imported as JSON. Imported settings replace the editor's pool presets when saved. If a default Power's compendium is temporarily unavailable, the link is retained; enable its source and use **Grant Missing Powers** in the Power Profile when it is available.

Pools support custom names, variants, maximum formulas and descriptions. Their Reset and Generation rules each have a timing, an **Add**, **Set** or **Expend** operation and an amount formula. Timings include the start or end of a turn, start of a round, beginning or end of combat, and daily rest. Matching Reset rules run before Generation rules; points remain between zero and the pool maximum. New worlds start with no preset collection, so add or import one first.

Powers are item documents with Exoteric, Esoteric and Exceptional categories. They can use pool points and, when configured, their own limited-use counter and recovery period; at-will Powers retain their point cost. The sheet supports PF1 actions, targeting, saves, components, classifications and descriptions. Powers can be stored in item compendiums, browsed, dragged onto actors and placed in the Quickbar or Combat tab. The Powers browser filters by awakening, category, classification, descriptor, pool, variant, tags, technique, type and compendium.

An owned Power can link to equipment on the same actor and use its prepared properties, including weapon types, materials and enhancement. The Power retains its own actions and costs. Equipment actions can be configured to spend item charges or pool points; compatible Roll Bonuses targeting can recognize the linked equipment.

Power costs support ordinary formulas and explicit variable-cost choices. For example, `1 to 5` permits a whole-number cost in that range, `2 or 4` offers those two costs, `2(+)` sets a minimum of 2, and `5(-)` permits 0 through 5. The selected cost is exposed during that use through `@powers.pointsSpent` and `@powers.extraSpent`.

Optional mana metamagic integrates with a compatible Nevela's Automation Suite: an enabled Power with the `metamagicMastery` identifier and a Mana pool enables mana-paid metamagic choices. The v12 adapter's compatibility depends on the NAS version; see the [PF1 v12 guide](compatibility/pf1-v12/README.md).

### Power roll data

Use the `@powers` namespace in supported PF1 formulas:

| Reference | Value |
| --- | --- |
| `@powers.value` | Current available points |
| `@powers.max` | Calculated maximum points |
| `@powers.dc` | Calculated power saving throw DC |
| `@powers.abilityMod` | Selected Power Ability modifier |
| `@powers.level` | Hit Dice used for Power Level |
| `@powers.pointsSpent` | Selected base cost for a variable-cost use |
| `@powers.extraSpent` | Points spent above that use's minimum |
| `@powers.isNaturalKi`, `@powers.isResonance`, `@powers.isChrysos`, `@powers.isPsi`, `@powers.isMana`, `@powers.isCombatStamina`, `@powers.isCustom` | Resource identity indicators: 1 when matching, otherwise 0 |

For example, a maximum formula can use `@abilities.con.mod + @powers.abilityMod`. Per-use spending values apply to the current use; they do not change the saved Power item. See the [full documentation](docs/previous-readme.md) for pool generation, resets and variable costs.

---

## Installation

- **PF1 v12:** version 1.0.6, source in [`compatibility/pf1-v12/`](compatibility/pf1-v12/).
- **PF1 v11:** version 0.16.0, source in the repository root.

To install through Foundry, open **Add-on Modules → Install Module** and paste the appropriate manifest URL:

- **PF1 v12 / Foundry 14:** `https://raw.githubusercontent.com/Detergent61/pf1-power-systems/main/compatibility/pf1-v12/module.json`
- **PF1 v11:** `https://raw.githubusercontent.com/Detergent61/pf1-power-systems/main/module.json`

Enable the module and its required dependencies in the world. Foundry uses this manifest to check the corresponding release line for updates. Install only the distribution matching your PF1 and Foundry versions; the two lines use the same module ID. When moving to the other PF1 release line, install using its manifest URL.

Existing copies installed from an older ZIP may not have update metadata. To enable updates, install the appropriate manifest or replace the module once with the matching `-foundry.zip` from [Releases](../../releases). For manual installation, shut down Foundry and ensure the extracted files are in `Data/modules/pf1-power-systems/` with `module.json` directly inside that folder.

For maintainers, see [Publishing Foundry releases](RELEASING.md) for the steps required when publishing a new version.

---

## Usage

Enable the Powers tab in a character or NPC sheet’s Settings, then configure pools in the module settings and create or assign a Power Profile. See the [PF1 v12 guide](compatibility/pf1-v12/README.md) and [original documentation](docs/previous-readme.md) for the full controls and formula reference.

---

## License

No project-wide license is specified in this repository.

---

## Credits

Built for the Pathfinder 1e system for Foundry VTT. Optional integrations are credited in the detailed documentation.
