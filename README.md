# PF1 Powers

## Project versions

| System | Source | Version |
| --- | --- | --- |
| PF1 v11 | repository root | 0.16.0 |
| PF1 v12 | `compatibility/pf1-v12/` | 1.0.0-alpha.6 |

The versioned distributions are in `dist/`. Pre-release versions are marked `alpha`.


A lightweight Foundry VTT module for character resource pools and custom powers. Targets **Foundry 13 and Pathfinder 1e 11.11**. **oloringal-pf1 is required.** There are no additional runtime libraries.

The repository root retains this v11 distribution. The separate **PF1 v12 / Foundry v14** source is in [`compatibility/pf1-v12`](compatibility/pf1-v12/README.md), with no required module dependencies. Run `./build.ps1` to build both distributions into separate `dist/pf1-v11/` and `dist/pf1-v12/` directories, or select a profile with `-Target pf1-v12`.

## Installation

Extract `dist/pf1-power-systems.zip` into `Data/modules/pf1-power-systems`, so that `module.json` is directly inside that folder. Restart Foundry and enable PF1 Powers and oloringal-pf1 in the world.

Open a full PF1 character or NPC sheet and enable **Settings → Base Setup → Powers → Show Powers Tab**. The navigation order is **Spells → Powers → Buffs** on both character and NPC sheets, or **Powers → Buffs** without an enabled spellbook. A render wrapper on the core ActorSheet inserts the tab specifically for PF1 character and NPC sheets, before PF1 restores expanded item summaries and Foundry binds navigation. This keeps summaries and the selected tab available during updates. Alternative sheets must inherit the native PF1 actor sheet and provide its navigation and body layout to receive this integration.

Version 0.8.2 corrects a rendering-order error: editing a power while its character-sheet summary was expanded could cause PF1 to query the Powers tab before it existed, preventing the character sheet from rendering. Disabling Powers now also discards its expanded-summary state. Reload the Foundry page after upgrading to replace the old render wrappers and clear failed render state.

**Show Powers Tab** is disabled by default. Explicit character choices are preserved. Hiding it preserves the pool, powers, and automatic schedules.

Version 0.10.2 fixes a startup failure with libWrapper in 0.10.1. Power costs and equipment pool costs now share one registration for each common PF1 method. Reload connected Foundry clients after updating.

Version 0.10.3 reduces work during actor saves and sheet availability checks. Equipment actions with literal pool costs evaluate those numbers without building full action roll data when no context was supplied. Formulas referencing actor/item statistics and actual uses with supplied roll data keep their native context. Actor roll data calculates pool maximums and points on first access within that snapshot; unrelated PF1 Change/stat refreshes skip the maximum formula. PF1's normal roll-data cache and actor reset control snapshot lifetime. Pool errors still appear when its statistics are requested. Reload Foundry clients after updating.

The performance regression checks execute PF1 11.11's ActorPF/ItemPF roll-data methods and ActorBasePF reset with test documents. Five hundred unrelated actor/item stat refreshes previously evaluated the maximum formula 500 times and now evaluate it zero times. One hundred literal-cost eligibility checks plus one cost query previously built full action roll data 101 times and now build it zero times. The checks also cover formula context, points/maximum freshness after reset, clamping, and invalid maximum formulas. These are work-count checks; live-world save latency remains to be verified.

Version 0.10.4 uses PF1/Foundry's existing feature index for pool lookup, avoiding full-inventory scans and repeated flag-method calls during stat preparation. The equipment action resource selector now relies solely on Foundry's delegated form handler, removing a duplicate submission request. Tests cover current pool flags, replacement/removal, and one submission request per selector change. Reload Foundry clients after updating. These changes reduce Powers' own overhead; a supplied performance trace locates the larger remaining save delay in PF1/Roll Bonuses item preparation and repeated range/formula evaluation. The full freeze remains under investigation.

Version 0.10.5 enables the same Powers Settings and tab controls on full NPC sheets through PF1's shared actor-sheet class. Pool preset changes also refresh NPC sheets. Conditional Charge Cost selectors restore a blank default instead of the Action Resource label, with Item Charges and Power Pool retained as explicit choices. Existing blank modifiers keep following the action's resource. Reload Foundry clients after updating.

Version 0.10.6 fixes linked powers failing Roll Bonuses' natural-weapon checks with `weaponGroups.total.has is not a function`. PF1's cloning helper serializes prepared trait Sets to arrays. Linked weapon groups now rebuild through PF1's own trait preparation, retaining Sets and computed totals/names, including later Roll Bonuses group overrides. This runs during normal item preparation. Reload Foundry clients after updating; existing equipment links rebuild automatically.

Version 0.10.7 adds **None** to Awakening, hiding that entry from previews. Cost formulas display their deterministic result in power lists, descriptions and tooltips while the Cost field retains the saved formula; ranges and alternatives keep their notation, and unresolved formulas remain visible. Actor lists reuse their existing roll-data snapshot. Prerequisites show enriched UUID/content links in Details; use the pencil to edit the original text in its ordinary PF1 textarea. The **Empty Pool** button sits before Spend One Point, opposite Fill Pool. Reload Foundry clients after updating.

Version 0.10.8 hides the pool's backing Feature from native actor-sheet item lists. PF1 still retains that Item internally for resource preparation and formulas. Manage the pool through Powers; **Configure Powers → Delete Power Pool** opens Foundry's confirmation dialog and removes the pool while retaining acquired powers. Existing pools are hidden automatically after updating and reloading.

Version 0.10.9 adds PF1's native **Quickbar** and **Combat Tab** checkboxes to the Power sheet sidebar. Each is independent and starts unchecked. Selected powers appear in PF1's Quickbar or a **Powers** section in Combat on full character and NPC sheets. This reuses PF1's quick-action and combat-list rendering, resource controls, and section filters. Reload Foundry clients after updating.

Version 0.11.0 keeps the Combat **Powers** section visible below Miscellaneous, subject to PF1's normal section filters. Common and Unique Powers are now **Exoteric Powers** and **Exceptional Powers**; saved category assignments and actor overrides are retained. **Esoteric Powers** add per-power limited uses alongside their pool cost. Pool presets now include **Show Esoteric Powers by Default**. Exceptional and Esoteric sections default to hidden for Combat Stamina and Mana, and visible for other pools. This replaces earlier Exceptional visibility defaults for those two presets; subsequent choices saved in the settings menu are retained. Reload Foundry clients after updating.

Version 0.11.1 swaps the **Esoteric** and **Exceptional** category names throughout the sheets and visibility settings. Category identifiers and existing assignments are retained. Every power now has **Uses** controls with an **At-will** checkbox, independent of category. At-will skips the per-power counter while keeping the configured pool cost. Existing limited-use powers retain their counters and limits; other existing powers and new powers start At-will. Manual recovery is removed, and old Manual selections become Per Day without changing their counters. Reload Foundry clients after updating.

Version 0.11.2 aligns Powers with PF1 11.11's native formatting. Actor power lists inherit the spellbook's column widths, text colors and uses controls; configuration headings and the gear control also use the native spellbook layout. Item fields retain PF1's typography for each control type. Linked equipment, prerequisites, passive toggles, schedule spacing and pool preset headings follow PF1's existing colors and styles. Custom rules are retained for the extra columns, long-text wrapping and spacious description editors. Reload Foundry clients after updating.

Version 0.11.3 makes the actor-list Uses column match PF1's prepared-caster counters: plain remaining/prepared values, the native column width and spacing, and PF1's click-to-edit input. Click either number to edit it. Reducing Prepared Uses also clamps Uses Left; read-only sheets retain plain counters. Reload Foundry clients after updating.

Version 0.11.4 centers the Uses counters by removing the empty spell-domain marker slot. Hover labels now read **Uses Left** and **Maximum Uses**. Only Uses Left can be edited from the actor row; change the maximum in the power sheet's **Details → Uses** settings. Reload Foundry clients after updating.

Version 0.11.5 uses the variant name alone on the Cost line, such as **Cost 1 Gale**, while retaining **Power Pool Natural Ki (Gale)**. Powers without a variant continue to show the base pool name in Cost. The shared description and hover previews use the same labels. Reload Foundry clients after updating.

Version 0.11.6 gives power names the same column width as native spells by tightening Cost, Components and Classification. All five component and classification initials remain visible, and crowded hint groups can wrap beneath the name. The pool summary now shows plain current/maximum points, using PF1's click-to-edit control for current points and keeping the maximum read-only. Empty, spend, restore and fill controls remain available. **Natural (Na)** is also available in the power Type selector and uses PF1's native Natural type label. Reload Foundry clients after updating.

Version 0.11.7 halves the Uses column to give power names another 48px. Strict bounds such as **1(+)** (2 or more) and **10(-)** (0 through 9) use an integer field aligned with PF1's other confirmation controls. These bounds apply to the selected base cost; native pool checks and conditional/per-attack costs still apply. Reload Foundry clients after updating.

Version 0.11.8 restores the native Uses column width and removes the Power-specific name layout overrides, allowing titles and Item Hints to wrap together as on PF1 inventory items. Bounds are now inclusive: **5(+)** allows 5 or more and **5(-)** allows 0 through 5. **Natural (Na)** appears before Extraordinary in the Type selector. Reload Foundry clients after updating.

Version 0.11.9 displays Item Hints' enhancement badge on linked powers, using their prepared equipment enhancement value and the same styling and tooltip as native items. The badge is independent of Show Change targets and respects identification visibility. Reload Foundry clients after updating.

Version 0.11.10 hides equipment-derived hints on linked powers. Roll Bonuses badges are shown only for sources explicitly targeting that power (or the power itself); bonuses aimed only at the linked weapon and broad weapon/group targets are omitted from these hints. The equipment's enhancement badge is also hidden. The power's own Change and custom hints remain available. This changes hint display only; equipment inheritance and roll bonuses continue normally. Reload Foundry clients after updating.

Version 0.11.11 consistently shows the Power item's Cost in description, chat, expanded and hover previews, matching the Powers tab. The selected action's Charge Cost takes precedence for spending and confirmation controls, including when the item displays alternatives, ranges or inclusive bounds. Reload Foundry clients after updating.

Version 0.11.12 prevents action saves and other partial updates from resetting Awakening to 1st. Migration now preserves fields omitted from the update, including the At-will setting when changing remaining uses. Legacy Awakening conversion and limited-use migration remain supported. Reload Foundry clients after updating; reselect any Awakening values that were already reset.

Version 0.11.13 restores Roll Bonuses' provider badges on linked powers: **Targets**, followed by the configured bonus types, such as **Effective Size**. A power's own bonuses no longer appear as a received badge bearing its own name. Bonuses explicitly received from other sources retain their source-name badges, and inherited equipment hints remain hidden. Reload Foundry clients after updating.

Version 0.11.14 fixes the `value.map is not a function` error when opening the skill editor on an actor containing Powers. The descriptors field now serializes PF1's prepared trait object as an object while preserving its saved array and native live traits. Skill and Power data need no repair. Reload Foundry clients after updating.

Version 0.12.0 expands the dedicated Powers compendium browser with alphabetically arranged native filters for **Awakening**, **Category**, **Classification**, **Descriptor**, **Power Pool**, **Technique**, and **Type**, alongside Compendium. It indexes the required fields without loading full Items, supports custom descriptors and pools, and retains PF1 search, filter controls and drag-and-drop. Function (Active/Passive) and the custom passive enable toggle have been removed from Power displays and logic. Reload Foundry clients after updating.

Version 0.12.1 removes the reserved **Custom** choice from the browser's Power Pool filter and adds **Power Pool Variant** and **Tags** filters. Variant and tag choices come from the indexed powers; use the native Refresh button after compendium edits to discover new values. **None** appears before the numbered Awakening tiers. Configured named pools and existing powers remain available. Reload Foundry clients after updating.

Version 0.12.2 places **Power** immediately below **Spell** in the Create Item type dropdown. The ordering helper now uses PF1's native V2 form element directly, so its first field cannot be mistaken for the dialog. The selected type is preserved. Reload Foundry clients after updating.

Version 0.12.3 restores **Prerequisites** to a standard text input; UUID links still render in the preview. Enter multiple techniques directly in **Technique**, separated by commas, such as `Blood Style, Plane Expansion`. The browser discovers each technique separately and uses PF1's native All/Any controls to combine selections. The saved field remains plain text, and existing single-technique powers retain their values. Use the browser's Refresh button after compendium edits. Reload Foundry clients after updating.

Version 0.12.4 restores the previous **Prerequisites** display, with wrapping, rendered UUID links and a pencil button to edit the original text in a multiline field. Comma-separated techniques and All/Any browser filtering remain available. Reload Foundry clients after updating.

Version 0.12.5 shows **Saving Throw None** in Power previews when the action has no save. Personal range hides this line, following PF1's spell header. **Targets** uses the native action's Target text and remains hidden when empty. Saving throws retain their configured descriptions and omit the DC from the preview. These shared previews appear on the item sheet, in chat and when expanding a Power on an actor. Reload Foundry clients after updating.

Version 0.12.6 uses **`@powers`** as the formula namespace, such as `@powers.value`, `@powers.max`, `@powers.dc`, and `@powers.abilityMod`. Default formulas and per-use values use the new prefix. Existing `@powerSystem` formulas remain compatible through an alias to the same snapshot, including maximums, generation/reset amounts and selected costs. No saved-document rewrite is required, and the alias adds no extra pool lookups or formula evaluations. The native PF1 resource identifier `powerSystemPool` is retained. Reload Foundry clients after updating.

Version 0.12.7 adds the native-style **Effect** field above Target in a power action's Usage tab, retaining PF1's normal saving and preview behavior. The `powerSystem` roll-data alias is removed. On the first GM load, a one-time migration converts `@powerSystem.*` formula references in world actors, their items, unlinked token actors, world items and pool presets to `@powers.*`, updating only changed documents. Powers also convert old formula tokens through their source-data migration; newly imported documents convert before creation. Compendiums are not scanned, unlocked or rewritten. The native resource tag `powerSystemPool` is retained. Reload Foundry clients after updating; open the world as a GM to complete the one-time migration.

Version 0.12.8 standardizes the character and NPC navigation order to **Spells → Powers → Buffs**, or **Powers → Buffs** when no spellbook is enabled. Saved world pool descriptions and Default Powers assignments are preserved. Built-in descriptions now fill only missing text; older unmarked descriptions and intentional clears also take precedence. Reload Foundry clients after updating.

Version 0.13.0 adds optional **Mana Metamagic** using Nevela's Automation Suite **3.0.1**. A checkbox on an enabled Power grants access to mana-paid metamagic in spell confirmations. Each selected feat costs its normal spell-level increase (minimum 1 mana), halved and rounded up if the actor owns that feat. The spell retains its normal slot/use cost. NAS remains optional; existing world descriptions and preset-power assignments are preserved. Reload Foundry clients after updating.

Version 0.13.1 combines regular and mana metamagic into NAS's **Select metamagic** area. Each feat has one checkbox and a resource selector, with mana cost inside the metamagic preview. PF1 form rows replace the separate scrolling mana list. Eligibility checks receive a plain snapshot of the selected action, avoiding deprecated `ItemAction.data` reads and unrelated actions; cast-time validation checks only selected mana feats. Mixed Reach/Enlarge effects retain NAS's order. Reload Foundry clients after updating.

Version 0.13.2 uses aligned **Slot / Mana** buttons and displays **(Known)** beside owned metamagic feats. Metamagic controls now handle their own changes before PF1's generic flag/select listeners can rerender the dialog, fixing repeated clicks and preserving resource choices even while a feat is unchecked. Mana cost remains in the preview. A Power with the PF1 Identifier **metamagicMastery** now grants mana metamagic automatically; the grant checkbox has been removed. Existing identifiers and world presets are preserved. Reload Foundry clients after updating.

Version 0.13.3 replaces the payment buttons with native **Slot / Mana** radio controls aligned on the right. Numeric selectors such as Heighten's spell level sit immediately to their left. Owned feats now display **(Feat)**. Radio labels use PF1's surrounding form typography, and the preview expands to the full available width. Mana costs, mixed-resource casting and the `metamagicMastery` Identifier grant remain effective. Reload Foundry clients after updating.

Version 0.13.4 places numeric selectors immediately to the right of the aligned **Slot / Mana** radio choices, matching the radio-control example. The unavailable Slot tooltip reads **No feat**. Reload Foundry clients after updating.

Version 0.13.5 supplies the **Metamagic** checkbox for actors with the Mana grant even when NAS finds no qualifying regular metamagic feat or rod. NAS's normal checkbox replaces this fallback when its controls become available, keeping one checkbox and one set of choices. Enabling/disabling and selected feats survive dialog updates. Reload Foundry clients after updating.

Version 0.13.6 places **Metamagic** last among the Miscellaneous checkboxes, after **Grapple** and the other options. Both NAS's normal checkbox and the Mana fallback follow this ordering, including when controls are added after rendering. The metamagic choices appear below the checkboxes. Reload Foundry clients after updating.

Version 0.13.7 tightens the metamagic list to compact 20px rows, removes the extra form-row margins and the radio labels' 26px minimum height, and sizes the number selectors to fit. Radio choices and number selectors retain their aligned columns. Reload Foundry clients after updating.

Version 0.13.8 lists all selected metamagic in the combined preview and spell chat title. NAS's chat-title setting still controls whether prefixes appear. Selecting **Wayang Spellhunter (Minata)** for its chosen spell also reduces the total mana metamagic cost by 1, to a minimum of 1, after per-feat ownership discounts. Its normal NAS slot reduction still applies on mixed casts. The preview and payment use the same discount. Existing world settings, descriptions and preset powers are preserved. Reload Foundry clients after updating.

Version 0.13.9 applies eligible NAS metamagic reductions to **each mana-paid feat's level increase before the ownership discount**. This replaces 0.13.8's discount from the combined total. Supported reductions include Magical Lineage, completed Eldritch Researcher, Wayang Spellhunter, Maleficium, Retribution, Timeless Soul and Spell Perfection. Every paid feat costs at least 1 mana. Preview labels and payments share the same calculation; class reduction controls also work for Mana selections. Existing world settings, descriptions and preset powers are preserved. Reload Foundry clients after updating.

Version 0.13.10 fixes a spell-opening freeze reproduced in Opera GX 140. While awaiting NAS's controls, the preview observer saw its own updates; replacing unchanged mana labels and totals repeatedly triggered that observer. The preview now writes those text nodes only when their displayed values change. Regression checks cover opening and interacting with the dialog in Edge and the installed Opera GX, with a bounded observer that detects runaway callbacks without hanging the test browser. Existing pricing rules and world configuration are retained. Reload Foundry clients after updating.

Version 0.13.11 replaces Mana Heighten and Reach's inline dropdowns with dialogs matching NAS's choices, labels and Apply/Cancel behavior. The resource radios are centered in the freed space. The preview's Options line combines Heighten levels and Reach steps from Slot and Mana selections; the detailed effective-level line includes Mana Heighten while the slot requirement keeps its actual resource cost. Cancel clears the feat, and switching a selected feat's payment method opens the corresponding dialog. Existing pricing, world settings and the observer-loop fix are preserved. Reload Foundry clients after updating.

Version 0.13.12 simplifies resource choices to **Slot / Mana**. The total **Mana cost** now appears immediately below the required slot level in concise and detailed NAS previews. Additional source checks verify Timeless Soul's actual higher-slot payment, Mana rounding and other slot reductions during mixed casts. A separate diagnostic reproduces NAS 3.0.1's personal-buff error with and without Powers when the caster token is missing. These checks leave NAS source untouched; they do not establish the cause of an unreproduced live Timeless Soul discrepancy. Reload Foundry clients after updating.

Version 0.13.13 keeps **Wayang Spellhunter (Minata)** with the metamagic modifiers, beside reductions such as Magical Lineage. NAS otherwise falls back to placing it among Miscellaneous checkboxes when no class-feature modifier row exists. Powers moves the original checkbox into the existing modifier box, or into its Mana-only metamagic expander, preserving NAS's selection and submission handlers. Existing pricing and world settings are retained. Reload Foundry clients after updating.

Version 0.13.14 audits mixed Slot/Mana casting. One cast can debit mana only once even if spending callbacks overlap. Spell Perfection grants one waiver across both payment methods, with regular NAS selections taking priority. Mixed Maximize/Empower/Intensified effects retain NAS's damage-transform order. Unconfirmed Heighten/Reach prompts block casting and are canceled when their resource changes or their parent dialog closes. Late NAS source refreshes retain selections by item UUID; removed sources clear the selection. Native metadata changes refresh Mana pricing, and the NAS preview setting **None** is respected. Modifier labels wrap within their section at narrow widths. Existing world settings, custom descriptions, preset powers and formulas are preserved. Reload Foundry clients after updating.

This version also supplies a manual **Azrael's Iris** modifier for a feat tagged **azraelsIris**, using Magical Lineage's reduction rules. Slot support requires the separately supplied NAS **3.0.1** compatibility update described below. The Powers archive does not modify NAS.

Version 0.13.15 simplifies **Azrael's Iris** to a direct **−1** alongside NAS's existing flat slot modifiers. It removes the custom adjustment hook introduced in 0.13.14. The checkbox manually confirms Eldritch Eye qualification; Mana costs use the same flat reduction and retain their per-feat minimum of 1. The NAS compatibility files have been updated to this direct calculation. **Modifiers** headings are restored when NAS creates an empty modifier box. Compact modifier rows fit short labels side by side and wrap longer labels naturally, with smaller section padding and gaps. The metamagic list uses NAS's native 160px maximum height. Existing world settings, custom descriptions and preset powers are preserved.

Version 0.13.16 removes the separate NAS patch from the build and distribution. It gives **Modifiers** more padding, a clear gap below the heading, and roomier checkbox rows. Iris automation remains unresolved with unmodified NAS 3.0.1; the release does not claim to implement its slot reduction through Powers alone. Existing world settings, descriptions and preset powers are preserved.

Version 0.13.17 connects **Azrael's Iris** to **PF1 NAS Additions 0.1.3**. Powers reads its live capability and refreshes open spell dialogs when its asynchronous connection completes. NAS Additions handles the slot calculation and preview; Powers handles the owned feat, manual checkbox and Mana discount. Mana previews also use the addon's Magical Lineage and Wayang selected-spell helpers, preserving per-cast choices without changing submitted data. The **Modifiers** section returns to its earlier sizing and row spacing, with its heading retained. No separate NAS patch is distributed. Existing world settings, descriptions and preset powers are preserved. Reload Foundry clients after updating.

Version 0.13.18 removes the enabled Iris checkbox's hover instruction. Iris qualification checks now test the manual selection first, so ordinary casts and unselected previews skip feat ownership scans. Selected casts still validate the current owned feat. The metamagic performance review found no actor-save or actor-preparation hooks; a native PF1 check with Mana Metamagic and Iris configured performs 500 actor/item data refreshes with no metamagic feat reads, capability queries or unused pool-formula evaluations. These are source and operation-count checks, not a live actor-save timing measurement. Existing settings, powers and modifier formatting are preserved.

Version 0.13.19 moves Powers' description enrichment and item-drop handling to Foundry 13's namespaced TextEditor API. The reported `enrichHTMLUnrolled` warning originates in PF1 11.11's actor-sheet helper, which still accesses the old global while enriching biography and notes after a document update. This release corrects Powers' own calls; it does not replace that PF1 helper or suppress sheet updates. No duplicate mana deduction was found in the reviewed cast path. Live cast latency remains unmeasured. Existing world settings, descriptions and preset powers are preserved.

Version 0.14.0 adds **Melee Power Attack** and **Ranged Power Attack** immediately below **Ranged Spell Attack** in action sheets. They use PF1's native melee/ranged spell attack behavior and calculate saving throws from **Power DC + DC Offset Formula + conditional DC bonuses**. The Power choice survives saving, reloading and exporting. Existing actions, world settings, descriptions and preset powers are preserved. Reload Foundry clients after updating.

Version 0.15.0 adds **Export** and **Import** to Configure Power Pools. Export saves the current editor contents to a JSON file, including pool order, descriptions, formulas, generation/reset rules, visibility, removed presets and Default Powers assignments. Import validates the file and its Power sources, then stages the presets for review. **Save Power Pools** applies them to the destination world. Existing worlds keep their settings until a GM saves a change. **oloringal-pf1** remains a required module. Reload Foundry clients after updating.

Version 0.15.1 restores the preset list and footer in Configure Power Pools. The import/export note now sits in a native form group, so Foundry's row-based note sizing uses its width rather than consuming the column form's height. Existing templates were pushed out of view by that layout conflict; opening the window does not remove them. Pool settings, descriptions and Default Powers assignments retain their existing storage and save behavior. Reload Foundry clients after updating.

Version 0.16.0 starts new worlds with no Power Pool templates. Add a pool or import a settings file before creating character pools. On an existing world, the active GM preserves any old implicit templates as saved world presets once; existing saved records, custom descriptions, Default Powers assignments and removed presets are retained. Character Items and pool values are not rewritten. Open existing worlds as a GM after updating to complete preservation. Reload Foundry clients after updating.

## Power Pool

Select **Create Power Pool** once per character. The pool is stored internally as a native PF1 Feature, with its own uses, maximum formula, and stable identifier `powerSystemPool`. It is excluded from the actor sheet's item lists and managed through the Powers tab. To remove it, open the configuration gear and select **Delete Power Pool**, then confirm. Acquired powers are retained. Creating or deleting abilities leaves this independent pool in place.

The Powers tab provides a spellbook-style summary of current points, Power Ability, calculated **Save DC**, and a rollable **Power Level** check. Power Level uses **1d20 + Hit Dice + Power Ability modifier** through PF1's normal d20 dialog and chat workflow. The points heading uses the configured pool name, including its variant. The gear button expands or collapses its settings, preserving that choice while the sheet is open. These settings include:

- Power Pool: Chrysos, Combat Stamina, Custom, Energy, Mana, Natural Ki, Psi, Resonance, and pools configured by the GM. Pools start alphabetically by their display names; the GM can save a custom order in module settings.
- Optional variant, such as Blood. The display becomes `Blood (Natural Ki)`, retaining Natural Ki as the resource identity.
- Plain current/maximum point counters; click current points to edit them. The maximum is read-only here. Plus/minus, **Empty pool**, and **Fill pool** controls are beside the counters.
- Maximum formula and Power Ability, initially Wisdom. Pool save DC always uses **10 + half Hit Dice (rounded down) + Power Ability modifier**. There is no manual pool DC field; old pool-level formula overrides are no longer used.
- Separate Generation and Reset lists, each supporting multiple timing, operation, and amount rows.
- Read-only descriptions below the configuration, with matching text alignment and headings using the pool and variant names (for example **Natural Ki** and **Blood**). The Variant name field is beside Power Pool, beneath Maximum Pool. When a Variant name is entered, its editor spans the full width below those fields inside **Configure Powers**, opened with the gear button. The editor expands while editing and uses PF1's editor preservation during sheet updates. The previews use only the height needed by their text.
- **Show Exceptional Powers** and **Show Esoteric Powers** independently control their sections. Each pool has defaults in module settings; explicit actor choices override the defaults for that pool. Both sections default to hidden for Combat Stamina and Mana and visible for other pools. Hiding a section preserves its powers and their enabled state.

The Variant Pool description is saved on the actor at `flags.pf1-power-systems.description`. Previous actor/pool Item text is preserved and used as the variant description until edited. Clearing the Variant name hides this editor and retains its text. The module ID, Item type, and formula references retain their original names for saved items and macros.

Existing automatic generation settings remain effective after upgrading. Manual timing entries are ignored and disappear from the configuration. The next schedule edit saves the remaining automatic rules and copies any old written generation notes into the description. Additional written rules belong in that description.

## Power Pool Settings

As a GM, open **Configure Settings → PF1 Powers → Configure Power Pools**. New worlds start with an empty list: select **Add Power Pool** to configure one, or **Import** to load saved templates. Every preset can be renamed or removed and has **Show Exceptional Powers by Default**, **Show Esoteric Powers by Default**, a rich-text **Power Pool Description**, and **Default Powers**. Use the description's pencil button to open PF1's standard editor. Add and name pools, and drag existing **Power** Items from the Items directory or a compendium into Default Powers. Select **Save Power Pools** to apply the presets. Sources must be readable by the user selecting the pool.

Existing worlds retain their saved presets. On the first GM load after this update, any old templates supplied implicitly by the module are saved into that world's presets, preserving their availability. Saved descriptions, intentional blanks, Default Powers assignments, ordering and removed-preset markers are retained. The preservation step does not resolve or grant Power documents, and does not change character Items. New worlds never receive those legacy templates automatically.

To carry presets between worlds, select **Export** to download `pf1-power-pools.json`. The export includes unsaved edits in the open editor. In the destination world, select **Import**, choose that file, review the loaded presets, then select **Save Power Pools**. Saving replaces that world's preset collection with the imported collection; closing without Save discards the draft. Invalid files and missing or unreadable Default Powers are reported before an import is staged, and Save checks the sources again.

Default Powers are stored as UUID links, so their source Items must be available in both worlds. Use shared module compendiums such as **oloringal-pf1**, which is already a required dependency. A world-directory Item UUID belongs to its original world; place that Power in a shared compendium and assign the compendium source before exporting. The JSON file contains pool settings and assignments; Power documents stay in their source compendiums.

Click a pool's heading to expand or collapse it. Pools start collapsed when opening the menu; newly added pools open for editing. Expansion choices and unsaved text survive reordering and other changes within the menu. Use the up/down arrows to set a custom order or **Sort A–Z** to alphabetize the list. **Save Power Pools** applies the order to the settings menu and pool selectors.

Each preset also has **Pool Defaults**: a **Maximum Pool** formula and editable **Generation** and **Reset** lists. Each rule has a timing, Add/Set/Expend operation, and amount formula. Use the plus and trash controls to add or remove rules; an empty list means no automatic rules. Saving retains empty lists. These defaults are copied when creating a character's pool or switching to a different resource. The character can then edit the formula and schedules in **Configure Powers**. Changes to a preset apply on the next creation or resource switch. Switching clamps current points to the selected maximum.

The legacy templates retained in existing worlds use these defaults when the corresponding field has never been saved:

| Legacy preset | Maximum | Generation | Reset to zero |
| --- | --- | --- | --- |
| Chrysos | Hit Dice | Manual, by expending extracts | Daily PF1 rest |
| Combat Stamina | BAB + highest physical ability modifier | Manual, 1 per qualifying minute of rest | None |
| Mana | Constitution modifier + Power Ability modifier | Add 1 at start of own turn | Beginning and end of combat |
| Natural Ki | Constitution modifier + Power Ability modifier | Add 1 at start of own turn | Beginning and end of combat |
| Psi | Hit Dice | Manual, by expending spells | Daily PF1 rest |
| Resonance | Constitution modifier + highest ability modifier | Add 1 at start of own turn | Beginning and end of combat |

For Mana and Natural Ki, select the character's casting/ki modifier as **Power Ability**. The maximum formula uses `@powers.abilityMod`. Stamina's conditional rest recovery and Natural Ki's extra points from spending actions use the point controls and the written description. Chrysos and Psi have empty Generation lists. Energy, Custom, and newly added presets default to Hit Dice with empty Generation and Reset lists.

Removing a preset keeps it out of the menu and new character choices after reopening. It preserves pools, powers, descriptions, and base identities already assigned to characters. Renaming a preset preserves its identity and default-power assignments. New characters start with Natural Ki if available, otherwise the first remaining preset; if every preset is removed, configure a pool before creating one on a character.

Selecting a resource grants its default powers as ordinary embedded Items. Switching resources removes copies granted by this module. Independently acquired Items remain on the character. A shared default power keeps its existing copy and edits when switching between resources that both grant it. Missing or unreadable sources prevent the selection from changing.

Resource identities remain stable when their display names change. A variant of Natural Ki still counts as Natural Ki; a newly created resource has its own identity and counts as custom in `@powers.isCustom`.

Examples:

| Field | Formula |
| --- | --- |
| Maximum equal to Hit Dice plus Wisdom modifier | `@attributes.hd.total + @abilities.wis.mod` |
| Default saving throw DC | `10 + floor(@attributes.hd.total / 2) + @powers.abilityMod` |
| Set to maximum | Use **Set**, amount `@powers.max` |
| Add two points | Use **Add**, amount `2` |
| Expend one point each turn | Use **Expend**, amount `1`, timing **Start of own turn** |

Formulas for maximum, cost, and generation use deterministic PF1 expressions. Points and costs use whole numbers; maximum results are rounded down. Invalid formulas are reported. Pool adjustments stay between zero and maximum. New pools start at zero; use **Fill pool** when ready.

### Generation and Reset

Use the plus button on either section to add a row. Each row has an automatic timing, **Add**, **Set**, or **Expend** rule, and an amount formula. The play button applies that row immediately; the trash button removes it. New rows default to Daily: Generation uses Add 1, and Reset uses Set 0. New pools start with no schedules.

All matching Reset rows run first, followed by matching Generation rows, in their displayed order. Each amount sees the current running `@powers.value`. Values stay between zero and maximum. An invalid rule prevents that event from saving a partial result.

**Start of own turn**, **End of own turn**, and **Start of each round** run automatically on forward combat progression. One active GM processes the update, falling back to PF1's active owner if no GM is connected. Round rules apply once per actor even if the actor has multiple combatants. Saved combat markers prevent a repeated update or rewinding/revisiting the same turn from granting points twice.

Skipping forward several turns or rounds applies the rule once for the resulting transition; skipped intervals are not replayed. Start/end rules use the relevant combatant's actor, including synthetic token actors.

**Daily** runs during PF1 rest when daily uses recovery is enabled. All matching rows are included in PF1's existing rest transaction as one pool update. Abilities do not individually recharge the pool. For example, add a Daily Generation row using Add 3 and a second row using Add 1 at Start of each round.

**Beginning of combat** runs for participating actors when the encounter starts. **End of combat** runs when a started encounter is ended/deleted or reset to round zero. Actors with multiple combatants are processed once. Restarting a reset encounter starts a fresh set of combat markers. Combat start, round start, and turn start are separate events; all configured matching events apply.

Use the points controls for manual adjustments. An automatic row's play button can apply its configured operation immediately.

## Powers

The tab separates **Exoteric Powers**, **Esoteric Powers**, and **Exceptional Powers**. Each section has its own create button; the power sheet's **Category** dropdown moves a power between them. Existing Common and Unique powers retain their assignments under the Exoteric and Esoteric names. Powers labeled Esoteric in 0.11.0 are now Exceptional. Category appears on the sheet and in these lists; it is omitted from the description preview.

Every power has a **Uses** section in Details: **At-will**, **Uses Left**, **Prepared Uses** (the maximum), and **Recovery**. For three uses per day, turn off At-will, set Prepared Uses to 3 and Recovery to Per Day, then set Uses Left or rest. Each accepted limited-use activation spends one use plus its ordinary pool cost. Multiple actions share the same per-power counter; per-attack pool costs still spend just one use for that activation. Cancellation and rejected uses preserve both budgets. Every actor power list shows centered Uses Left / Maximum Uses text counters. Click Uses Left to edit it; the maximum is read-only in the actor row and is configured in the power sheet. At-will displays an infinity icon and preserves the saved counter and pool cost. New powers start At-will. Keep a Use action on a power with limited uses to activate it.

Recovery uses PF1's native item recharge calculation and rest workflow. Daily uses recover when **Restore Daily Uses** is enabled during rest. Round, minute, hour, and week periods follow PF1's existing recharge operations, such as `actor.rechargeItems({period: "week"})`; they do not start an elapsed-world-time timer. At-will powers skip counter recovery. Changing category or hiding the section preserves its counter.

Use either section's create button or choose **Power** in Foundry's Items creation dialog. These are real Item documents, type `pf1-power-systems.ability`. They can be exported, stored in ordinary Item compendiums, and dragged onto characters. Drag an acquired power to the hotbar for PF1's native item macro.

Use the Power sheet sidebar's **Quickbar** and **Combat Tab** checkboxes to include a power in either native actor-sheet area. Quickbar follows PF1's normal enabled-state rules. Combat lists selected powers under **Powers**, below Miscellaneous, and retains the empty section. PF1's normal section filters still apply. Both options are saved on the Power Item and can be configured before adding it to an actor.

The character list follows PF1's spell rows: cost, native roll control, activation, components, classification initials (O, D, S, C, U), and native edit/duplicate/delete controls. The classification tooltip retains the full names. Every Power displays its cost in the same column. PF1's standard Disabled checkbox on the item sheet remains available.

Each section has a **Create** button followed by a **Browse Powers** folder button. Browse opens the dedicated native PF1 Powers compendium browser. Its sidebar sorts **Awakening**, **Category**, **Classification**, **Compendium**, **Descriptor**, **Power Pool**, **Power Pool Variant**, **Tags**, **Technique**, and **Type** alphabetically. It supports native checkbox filters, All/Any controls for multiple descriptors, classifications, tags and techniques, search, opening sheets, and drag-and-drop. Custom descriptors, variants, tags and techniques appear from the index; use the native Refresh button after compendium edits to update the choices. Pool labels use the configured preset names, excluding the reserved Custom option. Awakening lists None before the numbered tiers. Exoteric Powers are treated as having no Awakening requirement in the browser; their stored tier is preserved. Packs follow PF1's visibility and hidden-compendium settings. Store powers in Item compendiums to browse them here. **Power** appears immediately below **Spell** in PF1's Create Item type dropdown.

The Details tab follows PF1's native spell layout: actions at the top, the native descriptor selector, compact detail rows, and classification/component checkbox rows. Descriptors use PF1's standard and custom descriptor data and appear in the sidebar and preview. Component description fields appear for selected components. Components show their full names in the sidebar and selector; the actor row and spell-style brief retain V/S/M/F/P abbreviations.

**Awakening** is a dropdown with None and 1st through 6th. Exoteric powers disable this selector and omit Awakening from the preview. Exceptional and Esoteric powers enable the selector and display the saved tier unless None is selected. **Prerequisites** uses a wrapping, multiline field with the sheet's normal input font and also wraps in the preview. Existing numbered Awakening values are normalized; other old Awakening text is preserved in Prerequisites, with the tier defaulting to 1st.

The Details tab has a **Power Pool** selector and adjacent optional **Variant** field. They describe the power's affiliation and are stored on the Item, including independent and compendium powers. Existing powers start unassigned. Choices follow the configured pool presets; an already selected deleted or unavailable pool remains visible so its reference is preserved. Renaming a preset updates its display name. These affiliation fields do not change expenditure: the actor's configured pool supplies the power's points.

The description preview starts with **Power Pool Natural Ki (Blood); Technique Blood Style**, omitting unassigned or empty fields. Type, Classification, and descriptors follow on the next line. **Prerequisites** follows **Awakening** on the same line for Exceptional and Esoteric powers; Exoteric powers show Prerequisites alone. Long values wrap naturally. These details share one compact area. The rest of the spell-style brief includes cost, components, native Activation Time, and configured native action range, targets, area, effect, duration, and saving throw description. Cost uses the power item's selected pool and variant, including on independent and compendium powers. If the item has no pool selected, Cost shows the formula alone. Zero-cost powers omit Cost from the preview. The cost field is labeled **Cost**. Targets uses the action's Target field and stays hidden when empty. Saving Throw displays None when the action has no save; Personal range hides that line, as on native spells. The preview omits the save DC, while rolls continue to use it.

The same brief appears above the description in rolled chat cards and expanded character-sheet summaries through PF1's native description API. It uses the selected action's labels when rolling an alternate action. Hovering a power's name also opens PF1's native extended tooltip with its pool, technique, classification, cost, and action details.

Duration uses PF1's native concentration wording and dismissible `(D)` marker. When Nevela's Automation Suite configures a finite action as non-consecutive, its existing action flag adds `(Non-consecutive)` to the same duration line. NAS supplies the configuration control and tracking.

Powers have no separate Function classification or passive toggle. Configure their actions through PF1's native Activation Type, including Passive when appropriate. All configured actions retain their ordinary rolls and resource costs. Old Function values are ignored and removed during migration.

Prerequisites displays wrapped text and rendered UUID links. Use the pencil button to edit the original text in a multiline field; the description preview also renders UUID links. Technique is free text: separate names with commas, such as `Blood Style, Plane Expansion`, to filter each independently in the browser. No separate technique registry is required. The sheet includes Power Pool and optional variant, awakening and prerequisites, optional technique, Exoteric/Exceptional/Esoteric category, multiple classifications, Na/Ex/Su/Sp type, cost, and components with individual descriptions. **Natural (Na)** uses PF1's existing Natural ability type. Prerequisites and components are declared rules; the module does not infer whether arbitrary narrative requirements have been fulfilled. Required components apply to every ability type and appear in native item chat properties.

The description editor, action list and action sheets, Changes, Links, script calls, conditional modifiers, rolls, chat messages, and measured template workflow come from PF1. Each new ability starts with one editable action named **Use** and uses Foundry's standard Item artwork. Its saving throw DC field starts empty; select the appropriate saving throw and action type in the native action sheet. For spell attacks, PF1's native melee/ranged spell attack types remain available. Caster-level roll data follows PF1 Feature behavior: associated class level or Hit Dice.

**Saving Throw (Power)** is an additional native action type. Choose it and select Fortitude, Reflex, or Will to use the actor's calculated Power DC automatically. Its editable **DC Offset Formula** adds to that base DC, as on spells. Leave it empty for no offset, or enter a number or PF1 formula; conditional DC bonuses still apply. For example, a Power DC of 18 with an offset of 2 gives DC 20. It follows native spell saves for spell damage context and the default damage ability, retaining PF1's saves, damage rolls, chat buttons, effects, and templates. Ordinary Saving Throw and Saving Throw (Spell) actions retain their existing behavior and formula fields, with no formula filled in automatically.

**Melee Power Attack** and **Ranged Power Attack** use the same Power DC and offset for saving throws while retaining native melee/ranged spell attack rolls, ability defaults, bonuses, criticals and context notes. They appear directly after **Ranged Spell Attack**. Select a saving throw to expose its **DC Offset Formula**; leave the save set to None for an attack without a saving throw. For example, Power DC 18 and offset 2 gives DC 20 alongside the normal attack roll. Shared pool costs and per-power uses follow the existing power resource rules.

Version 0.7.3 clears the old automatically filled `@powerSystem.dc` value on Power saves when loading them, so the base DC is added once. Other formulas and ordinary saving throw fields are preserved. Reload the Foundry client after upgrading.

Saving Throw (Power) appears immediately after Saving Throw (Spell). Version 0.7.2 corrects the Power DC registration to libWrapper's `MIXED` mode, which permits replacing the native calculation for Power saves while continuing it for other types. The earlier `WRAPPER` registration violated libWrapper's chain requirement and could stop character and power sheets from rendering. Reload the Foundry client after upgrading so saved Power actions use the corrected registration.

Cost is the ability's native default charge-cost formula. Actions inherit it and can supply their own cost or conditional charge modifiers through PF1's existing configuration. All Power previews display the item's Cost. A non-empty action **Charge Cost**, including `0`, takes precedence when activating that action; its limits replace the item's alternatives, range or bounds. For example, an item Cost of `4 or 6` and an action Charge Cost of `2` displays `4 or 6` in previews and spends 2 points, without a variable-cost selector. Leaving the action Charge Cost blank restores inheritance from the item. PF1 checks available points and deducts the final cost through the shared pool after accepting the action. Cancelling action selection, a roll dialog, or template placement spends no points. Zero-cost abilities can be used with an empty configured pool. Passive abilities retain PF1 Changes and enabled/disabled state; disabling a power prevents its actions from being used.

Cost is a formula: `1 - 9` evaluates to `-8` and is rejected when using the power. Enter the actual amount to spend or a PF1 formula. Editing that expression remains safe for sheet rendering.

Cost also accepts explicit variable amounts:

| Cost entry | Allowed base cost |
| --- | --- |
| `1 to 9` | Any whole number from 1 through 9 |
| `4 or 6` | Exactly 4 or 6 |
| `0 to 2` | 0, 1, or 2 |
| `5(+)` | Any whole number greater than or equal to 5 |
| `5(-)` | Any non-negative whole number less than or equal to 5 (0 through 5) |

When the effective action cost is variable, PF1's confirmation dialog gains **Points Spent**. Ranges and alternatives use a dropdown of allowed values. Ranges larger than 100 choices use a bounded slider with a value display to keep the interface responsive. Inclusive bounds use an integer input with the appropriate minimum or maximum. The minimum is selected initially. Quick rolls that skip confirmation use the minimum unless a valid explicit `cost` override is supplied. Invalid selections are blocked, and limits are rechecked after confirmation. Action Uses can override the item's cost with a fixed formula or the same variable-cost notation. Cancellation spends no points, including cancellation of template placement. The Cost field recognizes valid variable-cost notation directly; ordinary formulas retain PF1 validation.

The cost controls are inserted before Foundry sizes the confirmation window, so its initial size includes them. All selectors and integer inputs share the same native field layout and bolt icon.

With **Cost Per Attack** enabled on the action, the selected amount is the base cost **for each attack**, rather than each target. Selecting 3 for two attacks spends 6 before PF1 cost modifiers. The brief marks the cost **(per attack)**. The confirmation field is labeled **Points Spent per Attack**, with a bolt icon matching PF1's field alignment. **Attacks Affordable** uses a matching read-only box and attack icon, displaying just the count, such as **2 of 4**. PF1 omits attacks the pool cannot afford and performs the normal resource checks. Conditional cost adjustments still apply through PF1 after the selection, so the range bounds apply to the selected base amount. A zero selection works for per-attack powers as well.

During a variable-cost use, action formulas and scripts can read `@powers.pointsSpent` (selected base cost) and `@powers.extraSpent` (points above the minimum). These are per-use values and do not modify the Item or actor's saved data.

PF1 waits for a paid power's resource update before posting its chat result. Zero-cost powers skip that write, which can make them appear faster. The resource update stays in PF1's normal action pipeline. Pool formulas are parsed once per evaluation, the default DC uses direct arithmetic, and adjustments reuse the maximum from current actor roll data. Point adjustments that change nothing skip the save; event marker updates still persist. Actual point changes require Foundry's document save and actor preparation. These reductions remove redundant module work; live server latency has not been profiled.

With Mana's **Item Hints** module enabled, **Show Change targets** also applies to Powers in the character lists. The supported Item Hints extension API supplies its normal hint styling, while PF1 supplies target names and formula estimates. This option belongs to Item Hints, separately from Little Helper. Its existing setting controls visibility.

Each ability resolves its owner's pool automatically. Renaming the pool, changing its base resource or variant, or changing its maximum or generation rules takes effect without editing abilities. Pool item IDs are never stored on powers.

## Mana Metamagic (optional NAS integration)

With **Nevela's Automation Suite 3.0.1** active, set a Power's **Details → Advanced → Identifier** to **metamagicMastery** (PF1's `system.tag` field). Keep that Power enabled and select a **Mana** pool on its actor; Mana variants also qualify. Enable NAS's **Metamagic Automation** setting. NAS is optional and is not added as a module requirement. The former grant checkbox has been removed; if you used it, set this identifier on the granting Power. The general Tags list does not grant the ability, and upgrading does not rewrite existing identifiers.

The granting Power is sufficient to display **Metamagic** under Miscellaneous. You can enable it and open **Select metamagic** without owning a regular metamagic feat or rod. NAS only creates its normal checkbox for recognized sources or a prepared-spell preview; Powers supplies a mana-only fallback and merges with NAS if it creates normal controls. NAS recognizes ordinary metamagic feats by their native feat subtype and a general Tag containing `metamagic`; Mana ownership discounts continue to use the canonical feat name or Identifier.

**Metamagic** appears last among the Miscellaneous checkboxes, after Grapple and other options. Its expandable choices appear beneath the checkbox row.

When casting a spell, expand **Select metamagic** in the confirmation dialog. Each applicable feat has a checkbox and centered radio controls on the right: **Slot** uses NAS's regular metamagic, while **Mana** spends mana. Regular sources appear when NAS makes them available. Existing rod sources retain their names. **(Feat)** identifies owned feats receiving the mana discount. Feats the actor does not own can still be selected with mana. Regular and mana-paid feats can be combined on the same cast, with one payment method per feat. Selecting **Heighten Spell** or **Reach Spell** opens an Apply/Cancel dialog matching NAS's selector: choose the effective spell level, up to 9th, or the range transition. Cancel clears the feat. Uncheck and reselect it to choose another value; switching a selected feat's payment method also opens its selector. The preview shows total **Mana cost** immediately below the normal slot requirement, with both methods' chosen levels and range steps on **Options**. NAS's prompt helpers are private, so Mana reproduces their markup, labels, choices and cancellation behavior within Powers.

Each feat costs mana equal to its **adjusted spell-level increase**, with a minimum of 1. Apply eligible reductions first, then halve and round up if the actor owns the feat. This runs **for each feat separately**. Without reductions, Maximize costs 3 mana without the feat or 2 with it; Quicken costs 4 or 2. Ownership uses the actor's Metamagic feat name or PF1 tag, including Babele's original English name.

**Magical Lineage**, completed **Eldritch Researcher**, **Wayang Spellhunter (Minata)** and **Maleficium** reuse NAS's chosen-spell, ownership, enablement and descriptor checks. **Retribution** and **Timeless Soul** also check NAS's class and feature eligibility. Select the reductions in the confirmation dialog. Native class controls are reused when available; Mana supplies matching checkboxes when NAS has no normal metamagic controls. For Wayang, a +3 feat becomes +2: it costs 2 mana unowned or 1 if owned. Two owned +3 feats therefore cost 2 mana together. A cast with no mana-paid feats costs 0 mana.

NAS keeps **Heighten** at its chosen level; general reductions do not lower that level. **Timeless Soul** reduces Quicken to +3 without stacking other reductions onto Quicken. **Spell Perfection** grants one waiver across Slot and Mana selections, excluding Timeless Soul's Quicken. Regular NAS selections use it first; otherwise it reduces one highest-increase Mana feat to the minimum, retaining NAS's prerequisites, chosen-spell match and ninth-level limit. A Mana feat paid at full price does not incur a second Spell Perfection cap after the Slot side used the waiver. Rods and features that supply metamagic through their own uses retain their native NAS effects and resource costs. The granting Power's **metamagicMastery** identifier is separate from the wizard feature of the same name.

**Azrael's Iris:** with **PF1 NAS Additions 0.1.3** and its NAS 3.0.1 metamagic support enabled, an owned feat tagged **azraelsIris** supplies a manual checkbox in **Modifiers**. Check it when Eldritch Eye grants this spell a caster-level bonus. NAS Additions applies **−1** in the existing flat slot calculation before affordability and payment; Powers applies the same flat discount to each Mana-paid feat before the ownership discount. Slot surcharges can reach 0; Mana fees remain at least 1 per feat. General reductions retain NAS's Heighten and Timeless Soul rules. The checkbox also works for ordinary slot-paid casts without a Mana pool or Metamagic Mastery power.

Powers reads `game.modules.get('pf1-nas-additions').api.supportsAzraelsIris` when rendering/pricing and responds to `pf1NasAdditionsReady`. Its initial loading order therefore does not leave Iris disabled after the connection becomes available. Mana previews use that API's selected-spell trait helpers too, matching the owned trait and retaining manually unchecked reductions. PF1 NAS Additions stays optional for other Powers features. Without its Iris capability, the checkbox remains disabled with an explanatory tooltip. Legacy Iris integration is still recognized. The build produces only the Powers archive and leaves NAS and NAS Additions files untouched.

The preview lists every selected feat and the discounted mana total; chat-card prefixes list all applied feats when NAS's chat-title prefixes are enabled.

NAS 3.0.1 makes **Timeless Soul** available for a Sorcerer spellbook on a level-20 Sorcerer with Astral Bloodline and Timeless Soul. When selected, Quicken's increase becomes +3. For an owned Quicken feat, both +4 and +3 cost 2 mana after halving and rounding up. The native slot reduction remains a full level: a base-level-3 spell with only Slot Quicken uses a sixth-level slot with Timeless Soul, or a seventh-level slot without it. Source checks verify the preview and actual slot debit, including casts with a separate Mana-paid feat.

NAS 3.0.1's personal-buff target collection can insert an absent caster token into its target list, then fail at `target.actor` in `buffs.js:4143`. This error reproduces without Powers; the Powers charge wrapper simply awaits NAS at the point shown in that stack. Use a valid caster token for personal buff automation. The diagnostic is separate from the metamagic and resource changes in this module.

A separate source-backed regression reproduces a NAS 3.0.1 **Slot Heighten** issue before Powers processes the cast: NAS first raises the runtime spell level, then uses that raised level as the starting point for its slot surcharge. For example, base 3 heightened to 8 can look for a level-13 slot despite an available level-8 slot. Mana Heighten does not follow that native slot-payment path. This audit records the upstream behavior; the Iris compatibility extension does not change it. Live-world confirmation remains outstanding.

Mana selections add their effects without increasing the slot or prepared use consumed. Normal PF1 prepared, spontaneous and spell-point costs still apply; Heighten increases the effective level and save DC while retaining the original resource cost. NAS's spontaneous casting-time rule also applies. Mana is spent once per accepted cast, after template placement, hooks and use scripts. Cancellation and insufficient mana leave the pool unchanged.

The integration reuses NAS's eligibility checks and effect handlers for Dazing, Empower, Enlarge, Extend, Heighten, Intensified, Maximize, Persistent, Quicken, Reach, Selective, Silent, Still and Widen Spell. Normal NAS selections retain their ordinary costs and feature/trait discounts. Mana pricing uses the listed feat increases, reductions and ownership discount described above.

PF1 Powers supplies current action snapshots to NAS's eligibility helper, removing deprecated reads from the Powers UI/validation path. NAS 3.0.1's own normal selector also contains the legacy accessor; warnings whose stack originates entirely inside NAS require a NAS fix. This release leaves the NAS package files unchanged.

NAS 3.0.1 also reads the deprecated `item.system.descriptors.value` in its Maleficium descriptor check. With normal warning logging the lookup continues; strict compatibility logging can throw instead ([Foundry v13 API](https://foundryvtt.com/api/v13/functions/foundry.utils.logCompatibilityWarning.html)). The Mana checkbox fallback is created before NAS's asynchronous selector, so its availability is independent of that selector finishing.

## Linked Equipment

On an owned power's Details tab, drag equipment from that character's inventory onto **Linked Equipment**. The field shows the linked item's name; click it to open the item, drop another item to replace it, or use the unlink control to clear it. Existing equipment links are preserved when upgrading from the dropdown. Items from another actor or a compendium must first be added to the character's inventory.

The power keeps its own actions, cost, description, and effects. It reads the equipment's prepared base types, properties, materials, alignments, enhancement, masterwork state, proficiency, wielding mode, weapon groups, and other PF1 equipment metadata. The power's native actions use this data where PF1 supports it; for a weapon attack, configure the power's own attack and damage action normally.

Open the equipment's own action sheet. In **Usage → Limited Uses → Item**, **Spend From** chooses **Item Charges** or **Power Pool** for that action's Charge Cost. Item Charges is the default and keeps PF1's ordinary charge handling. Power Pool draws from the equipment owner's configured pool, including when the equipment has no limited uses. Configure daily item uses and recovery on the equipment itself; PF1 handles its normal rest recovery. The source choice is stored on each equipment action and supports independent and compendium Items.

In the equipment action's **Conditionals**, the native **Charge Cost** target has a resource selector: leave it blank to follow that action's Spend From setting, or choose **Item Charges** or **Power Pool** explicitly for that modifier. Only selected conditionals contribute their cost. For example, a weapon action can spend 1 item charge while a selected damage conditional spends 2 pool points. An equipment action can also spend pool points while a conditional spends item charges.

Resource selection reuses PF1's already evaluated conditional results. Both resources are checked before use, and points are spent after template placement, module vetoes, and use scripts have accepted the roll. The native **Per Attack** switch applies to the action and its conditional charge costs; attacks are limited by both available balances. Existing action-specific limited uses remain an additional PF1 limit. Pool spending reuses the module's existing serialized pool updates. Item charge spending and charge links stay with PF1. As with PF1's separate ammo and charge updates, writes to different resources are separate document updates.

These controls appear on equipment actions. Powers always spend their personal pool. Version 0.10.1 removes the misplaced Power-side controls from 0.10.0; saved Power conditional charge costs are normalized to ordinary pool costs while retaining their formulas.

PF1's ordinary preparation refreshes inherited equipment metadata. Material, broken-state, and proficiency queries use the linked item's native getters and methods. Roll Bonuses evaluates its current sources and targeting through its normal pipeline. This keeps changes made during preparation available without a separate snapshot or custom refresh hooks.

The equipment link stores an item ID local to its owning actor. After moving a linked power to another actor or importing it from a compendium, select the intended equipment again. If the linked item is missing, using the power is blocked until the link is replaced or cleared. Inherited equipment values are prepared data and are never saved over the power's own action settings.

Roll Bonuses' **Specific Item** and **Specific Weapon** targets already recognize PF1 parent links. This module exposes the selected equipment through that native link, so a matching buff can also affect the power. Its inherited base types and weapon groups support Roll Bonuses' existing type/group targets. Normal target conditions still apply, including action-specific restrictions and any configured all-target requirements. Buffs are evaluated by Roll Bonuses rather than copied onto the power.

Roll Bonuses' [Self target](https://github.com/dmrickey/fvtt-ckl-roll-bonuses/blob/master/src/targeted/targets/self-target.mjs) normally matches only the item performing the action. When Roll Bonuses is enabled, this module extends that target for linked powers to include their active equipment source. Roll Bonuses then applies the source's damage, enhancement, critical, and other configured bonuses through its existing handlers and stacking rules. The power's own Self bonuses continue to apply. No bonus flags are copied, and the equipment's additional target restrictions still apply. This uses Roll Bonuses' existing libWrapper dependency.

Self, Specific Item/Weapon, Weapon Type, Weapon Group, action-dependent, damage-type, and token/target checks use current prepared actor and item data. Roll Bonuses retains its bonus handlers and stacking rules. A server round trip, native actor preparation, or dice animation may still delay the chat card.

Damage Suite's bonuses routed through Roll Bonuses can use the same targeting. Direct item-local Damage Suite modifiers remain on their original item; configure those modifiers on the power itself. Actor-wide effects continue through the ordinary PF1 action workflow. The Roll Bonuses integration was checked against its full bonus-selection function and native damage, enhancement, and critical handlers, with simulated Foundry documents. It still needs verification in a running Foundry world.

## Formula and macro integration

Actor and item roll data include:

| Reference | Meaning |
| --- | --- |
| `@powers.value` | Available points, capped to maximum |
| `@powers.max` | Calculated maximum |
| `@powers.dc` | Calculated saving throw DC |
| `@powers.abilityMod` | Selected Power Ability modifier |
| `@powers.level` | Hit Dice used by Power Level |
| `@powers.isNaturalKi` | 1 for Natural Ki and its variants, otherwise 0 |
| `@powers.isResonance`, `isChrysos`, `isPsi`, `isMana`, `isCombatStamina`, `isCustom` | Equivalent base-resource indicators |
| `@resources.powerSystemPool.value` / `.max` | The native PF1 resource, with its default identifier |

`actor.getRollData().powers.resource` contains the stable built-in or configured resource key, and `.variant` contains the custom name. Use `@powers.*` in formulas. Old `@powerSystem.*` tokens are converted by migration; that roll-data alias is no longer exposed. Open the world as a GM after updating so pool presets and existing world documents can be converted once. New compendium imports are converted before creation, and Power source-data migration handles old Power formulas when those documents load.

The module API is available at `game.modules.get("pf1-power-systems").api`:

```js
const api = game.modules.get("pf1-power-systems").api;
const pool = api.getPool(actor);
await api.adjustPool(pool, -2, { spend: true }); // Reject if insufficient points
await api.adjustPool(pool, 3);                 // Add and cap to maximum
await api.generatePool(pool);                  // Apply configured generation
await api.applyPoolRules(pool, { timing: "day" }); // Apply matching reset and generation rows
await api.rollPowerLevel(actor);                 // PF1 check dialog: d20 + HD + Power Ability
```

Pool writes on the same client are serialized and costs are rechecked before saving. Simultaneous writes from different clients follow Foundry/PF1's ordinary document update behavior; this module does not add a separate server transaction service.

Point adjustments evaluate the maximum once per adjustment. The Powers tab reuses the actor statistics and Item action labels already prepared by PF1 for that render. Saving points still follows Foundry's normal document update and actor sheet refresh.

The 0.6.2 performance review also removes schedule copying from roll statistics, reads pool presets once per actor-sheet render, reuses the current maximum during scheduled generation, and skips unchanged rule saves while preserving combat markers. Powers without equipment links skip equipment preparation. Pool descriptions enrich concurrently, and shared default-power sources resolve once per settings render or save, with fresh validation each time. Fractional maximum formulas keep saved points rounded down to whole numbers.

## Architecture and compatibility

The custom document extends `pf1.documents.item.ItemFeatPF`, which supplies PF1 ability types, enabled state, Changes, and native actions without requiring spell slots or a spellbook. The sheet extends `pf1.applications.item.ItemSheetPF` and includes PF1's existing editor/action/Changes/Links/Advanced partials. The item schema preserves native action objects, including module-supplied action flags. A transient PF1 charge link identifies the independent resource during actor preparation. A scoped action serialization wrapper preserves concentration and dismissible flags on powers when no duration unit is selected; other Item types retain PF1's normal serialization.

Advanced Templates' published implementation extends the native ItemAction sheet/schema and `ActionUse.promptMeasureTemplate`. This module uses those same classes and that same pipeline, preserving those extension points. This is source-level compatibility; live canvas behavior with Advanced Templates has not been verified.

Sources checked during implementation:

- [PF1 11.11 source](https://gitlab.com/foundryvtt_pathfinder1e/foundryvtt-pathfinder1/-/tree/v11.11), commit `418761d2e16a6037c0156bb4a241f7cea5a2986d`.
- [Foundry's module document subtype guidance](https://foundryvtt.com/article/module-sub-types/).
- [Advanced Templates' native action integration](https://github.com/dmrickey/ckl-advanced-templates-pf1/blob/master/src/module/main.js).
- [PF1 Psionics' custom item registration](https://github.com/SoxMax/pf1-psionics/blob/main/scripts/hooks/init.mjs), reviewed as an existing custom-document implementation.
- [NAS non-consecutive action flags](https://github.com/Nevela-0/Nevelas-Automation-Suite/blob/main/src/features/automation/buffs/buffs.js), read for duration preview compatibility.
- [Roll Bonuses](https://github.com/dmrickey/fvtt-ckl-roll-bonuses), local 2.23.2 reference checked for native parent, item, weapon type/group and Self targeting, full bonus selection, and damage/enhancement/critical handling. Current upstream Self and Specific Item target implementations were also checked. The local PF1 Damage Suite source was inspected for its Roll Bonuses integration and item-local modifier handling.
- [Foundry 13 Combat API](https://foundryvtt.com/api/v13/classes/foundry.documents.Combat.html), checked for encounter lifecycle integration.
- [Item Hints](https://gitlab.com/koboldworks/pf1/item-hints), 2.13.4 source checked for its type switch, public handler API, Show Change targets setting, and minimized formula estimates. Little Helper 0.13.9 was also inspected to identify the requested display.
- [Foundry 13 FormApplication editor support](https://foundryvtt.com/api/v13/classes/foundry.appv1.api.FormApplication.html) and [editor helper](https://foundryvtt.com/api/v13/functions/foundry.applications.handlebars.editor.html), used by the pool preset descriptions in the same way as PF1's existing sheets.
- [libWrapper 1.13.5.1 registration rules](https://github.com/ruipin/fvtt-lib-wrapper/blob/v1.13.5.1/README.md#131-summary) and [chain-validation source](https://github.com/ruipin/fvtt-lib-wrapper/blob/v1.13.5.1/src/lib/wrapper.js), checked against the reported Power save rendering failure.

Disabling the module makes its custom Item type unavailable until the module is enabled again, as with other Foundry module document types. Keep the module enabled while using those items.

## Validation and development

Run `node --test tests/*.test.mjs` with Node 22 or newer. The core tests use a small Foundry/PF1 stand-in. For the additional integration tests, obtain the exact PF1 release in the ignored reference folder:

```sh
git clone --depth 1 --branch v11.11 https://gitlab.com/foundryvtt_pathfinder1e/foundryvtt-pathfinder1.git .references/pf1
node --test tests/*.test.mjs
```

The integration tests execute the published PF1 ItemPF, ItemFeatPF, ItemAction, ActionUse, trait preparation, and ActorPF rest methods with test collaborators for Foundry documents, arithmetic, dialogs, rolls, and canvas. They cover native cost resolution, conditional and per-attack costs, save DCs and action labels, multiple actions, cancellation, resource exhaustion, native activation types, actions with Passive activation, disabled state, Awakening migration, daily reset/generation transactions, descriptors, and duration flag persistence through PF1's action compaction. Equipment checks cover enhancement and material inheritance, proficiency, broken state, preservation of the power's actions and cost, and removal of inherited data when unlinked. Other checks cover multiple schedules, replay protection, encounter start/end/restarts, custom resource identities, default-power grants/removals, unavailable sources, and independent Items. Non-consecutive preview checks use NAS's published action flag format. Native integration tests are skipped if the reference source is absent.

Mana Metamagic checks load NAS 3.0.1 source from `.references/nas301`, including all 14 eligibility/effect helpers, the full metamagic application and higher-slot consumption pipeline, the spell-context collector, override/restoration helpers and process wrapper. They verify pricing, ownership rounding, combined effect order, damage-transform flags, Heighten DC and original spell costs, cancellation through PF1's native process, NAS cleanup, withdrawn grants and concurrent pool spending. A deprecated-getter check reproduces NAS's eager legacy read and verifies zero live deprecated reads in the Powers path, with validation restricted to selected feats. The sheet checks compile the actual dialog template and execute NAS's normal control renderer in headless Edge, covering asynchronous merging, per-feat payment switching, native slot-preview updates, mana cost inside the preview, enabling/disabling metamagic, and selection preservation through rerendering. These source/harness checks do not replace a live Foundry cast with NAS enabled.

The dialog checks also attach PF1's actual `AttackDialog.activateListeners`, exercise checkbox and radio changes with single clicks, verify aligned resource choices with numeric selectors on their right, check native form typography and Feat markers, and confirm that ordinary roll-mode and Flanking controls retain their native handlers. Grant checks cover the exact `metamagicMastery` Identifier, disabled Powers, other pools, and rejection of the former checkbox/general Tags as grants.

The missing-checkbox regression executes NAS's source lookup for an actor with no recognized regular metamagic source, verifies that the fallback master checkbox enables and disables mana choices, checks preservation of the disabled state after updates, and verifies replacement by one native NAS checkbox when regular controls are supplied.

For libWrapper contract checks, place its v1.13.5.1 source checkout under `.references/lib-wrapper`. The native tests then execute its actual chain-validation method with test collaborators, covering Power save reloads through PF1's `getRollData` and ordinary saving throws. The collaborator also enforces the API's one-registration-per-package-and-target rule. Registering Power and equipment cost hooks together reproduces the 0.10.1 startup failure before the shared registrations are consolidated. Setting `PPS_TEST_NO_LIBWRAPPER=1` exercises the direct fallback instead. These checks also reproduce the invalid `WRAPPER` registration and validate the corrected `MIXED` behavior; they are separate from live Foundry verification.

Optional Roll Bonuses checks load its published BaseTarget, SpecificItemTarget, WeaponTypeTarget, and WeaponGroupTarget implementations. Place those four `.mjs` files under `.references/roll-bonuses/`, retaining their filenames. The full bonus-selection checks also use `self-target.mjs`, `target-and-bonus-join.mjs`, `enhancement-bonus.mjs`, `crit-bonus.mjs`, and `damage-bonus.mjs`, plus `_base-source.mjs` and `_base-bonus.mjs` renamed to `base-source.mjs` and `base-bonus.mjs`. They reproduce the original Self-target failure before installing the wrapper, then verify damage conditionals, enhancement stacking, critical range/multiplier, all/any target restrictions, deduplication, the power's own bonuses, and unlinking or deactivating the source. These checks are skipped when the reference files are absent.

The hint adapter check also uses Roll Bonuses 2.23.2's `src/util/item-hints.mjs`, stored as `.references/roll-bonuses/item-hints.mjs`. Its registration callback is recognized by its name and dispatch body; Damage Suite's adapter shares the callback name and is preserved. Direct-target hint checks retain native UUID parsing and all/any targeting conditions, and verify that rendering hints leaves roll bonus selection unchanged.

The linked-trait regression executes PF1's actual `deepClone` and `_prepareTraits` methods with Foundry's Set serialization contract. It reproduces the original conversion to arrays, then checks inherited Sets, computed names/totals, source isolation, source updates and unlinking. With `action-type-helpers.mjs` and `weapon-group-override.mjs` from Roll Bonuses 2.23.2 in the same reference folder, it also executes the native natural/weapon classification and group override paths. `effective-size-bonus.mjs` extends the full bonus-selection checks to combined effective-size and critical bonuses. Earlier clone stand-ins preserved Sets and missed the reported runtime mismatch. These source/harness checks are separate from live Foundry verification.

Targeting checks include in-memory flag/source changes without refresh hooks, plus native action-dependent matching. A controlled pending resource update verifies that a paid action waits before posting chat and a zero-cost action skips the write. Pool checks cover the fixed half-HD DC, selected ability, Power Level dialog inputs, single formula parsing, reuse of the current maximum, and skipped unchanged saves. Native action checks cover Power save DCs, conditional bonuses, charge expenditure, persistence, spell damage context, and unaffected ordinary save types. Item Hints API checks verify target labels, estimates, and visibility settings. These tests validate behavior rather than measuring live-world latency.

The optional sheet checks use Handlebars 4.7.8 at `.references/handlebars.js` to compile the module templates with PF1's published partials. Isolated browser checks use the released PF1 11.11 stylesheet at `.references/pf1-release.css`, with test documents and a small Foundry layout/navigation stand-in. They execute PF1's actual `_renderInner` summary restoration, covering an expanded power followed by a cost edit to `1 - 9`, repeated updates, and disabling Powers. They also verify compact spacing, spell-style row columns and description placement, Exoteric/Exceptional/Esoteric lists and creation controls, Awakening choices, prerequisite wrapping and font, grouped preview fields, zero-cost hiding, equipment selection, component names, Function removal and native action access, descriptor controls, schedule row editing, pool configuration and Item drops, collapsible settings, tab ordering, and preserving the selected tab during resource changes. The inline editor checks exercise PF1's published edit-state helpers during resource updates, along with saved and legacy description rendering and text-sized viewing height. They use a local Playwright installation (`PPS_PLAYWRIGHT_PATH` can specify its package path) and headless Microsoft Edge. These checks are skipped when their test tools are absent; no browser or compiler library is needed at runtime.

The preset/actor sheet checks also cover default Exceptional and Esoteric Powers visibility, character overrides, read-only base descriptions, pool/variant headings, variant text preservation, and the actor Settings checkbox. Preset checks type into editable areas and exercise the FormApplication editor submission contract, preserving text through Item drops, renaming and removal, saving, and reopening. The browser harness represents the native editor with a content-editable area; Foundry's actual ProseMirror toolbar and editor lifecycle still need a live Foundry check.

Build the installable archive with `./build.ps1`. The archive includes only runtime files and this README, excluding references and tests.

Live Foundry verification remains necessary for rich-text editing, visual sheet layout, drag/drop and hotbar behavior, compendium persistence, synthetic actors, active effects/Changes on the canvas, and Advanced Templates placement. Suggested smoke test: configure a pool, create an ability with two actions and a template, import it through an Item compendium onto another character, activate and cancel it, advance combat, and perform a daily rest.
