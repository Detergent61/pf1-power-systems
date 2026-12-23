# PF1 Powers — PF1 v12 distribution

Version **1.0.6**, for **Pathfinder 1e 12.x** and **Foundry VTT 14.371**.

This distribution has no required module dependencies. `oloringal-pf1` supplies optional campaign content. Existing world presets and assignments are retained. New worlds begin with an empty preset collection.

## Installation

Extract the archive into `Data/modules/pf1-power-systems`, with `module.json` directly inside that folder. Install one distribution at a time. The module ID, flags, Power item type, resource identifier, and `@powers.*` formula namespace are retained so existing world data can migrate.

If Foundry reports an invalid `pf1-power-systems.ability` type after updating PF1 to 12.1, quit Foundry, replace the module files and restart Foundry. In **Manage Modules**, make sure **PF1 Powers** is enabled and reload the world if prompted. Existing Powers use the same identifier. Leave them in place.

Enable PF1 Powers. On a character or NPC sheet, open **Settings** and select **Show Powers Tab** under **Powers**.

## Configuring pools and importing v11 presets

Open **Configure Power Pools** and pick a pool on the left to edit its defaults on the right. The arrows change the order. Drag a Power from a compendium or the Items directory onto a pool to link it. Choose **Save Power Pools** to apply your changes.

Under **Pool Defaults**, click the thumbnail or enter a path in **Pool Image**. Saving changes the picture on existing Power Profiles and sets the image for new pools. Clear the field to restore the original blue rune. The settings JSON includes custom image paths. When moving settings to another world, make the image files available at the same paths. Older JSON files still work.

In **Configure Power Pools**, use **Import** to load the original JSON, then select **Save Power Pools**. This replaces the world presets. The file stores links to default Powers. You can import, save and export these links even while their source compendium is unavailable.

Creating or switching a pool grants the available default Powers. If some are missing, enable the source compendium when ready and choose **Grant Missing Powers** in the character's Power Profile. This leaves existing grants, points, formulas and rules intact.

## Using the Powers tab

- In **Play**, search or filter the list, roll Power Level, use Powers and adjust remaining points or uses. The pool name and description appear below the statistics. A variant with its own text appears underneath.
- In **Edit**, choose **Create Power Pool** or use the pencil beside the statistics to open the Power Profile. You can change the pool, ability, formula, variant, category visibility and recovery rules there.
- Use the category controls in **Edit** to create or browse Powers, or drag a Power onto the actor sheet. Switching to **Play** closes the profile.

## Migration and compatibility changes

- Powers inherit PF1 v12's native Feature data model, including its typed action, change, context-note and script-call records. Costs use `uses.cost`.
- New Powers initialize their default Use action through PF1's action schema, including the unchained activation fields.
- Powers now supply the pool tag through PF1's prepared `uses.source` field. PF1 can finish preparing the actor and refresh the action list before opening a new or duplicated action.
- The Power item uses the Spell description tab and native action controls. Its sidebar, statistics, components and preparation follow the Spell layout. The Power cost stays visible at will. Turn off **At Will** to edit prepared uses and recovery.
- The Power header keeps the Feature sheet's **Disabled** control. Character and NPC Powers tabs use native navigation, render parts, item controls and item summaries.
- Power costs and availability are checked after the action dialog through `pf1.action.prepared` on PF1 12.1 and later, or `pf1.action.configure` on 12.0. Daily pool rules join the native rest batch. Independent Power uses follow PF1's recovery periods.
- The active GM commits pending Power conversions in world Items, actor inventories, and unlinked token actors. Imports convert on creation. Compendiums are not rewritten automatically. For an unlocked older Power compendium entry, use the item's **Migration** header control to commit its conversion.
- Linked equipment retains native Sets and trait objects.
- Optional NAS mana metamagic requires a NAS release compatible with PF1 v12. Its adapter has not been verified in Foundry v14.

Automated checks cover package compatibility, loading saved world and actor Powers, Power validation, action creation and duplication, the action Usage tab, actor modifiers, PF1 migration, pool imports and grants, mode restrictions, templates and separate manifests. These checks use Foundry 14.371 and PF1 12.0 and 12.1 code outside a live world.

## Separate builds

The repository root remains the PF1 11.11 / Foundry 13 source. This directory is the PF1 v12 source. Build both with `./build.ps1`, or select `./build.ps1 -Target pf1-v12`.

Archives and manifests are written separately under `dist/pf1-v11/` and `dist/pf1-v12/`.

The integration tests use the installed PF1 source map and Foundry's package and document classes. See also the [PF1 release notes](https://gitlab.com/foundryvtt_pathfinder1e/foundryvtt-pathfinder1/-/releases) and [Foundry v14 application documentation](https://foundryvtt.com/api/v14/modules/foundry.applications.html).
