# Performance review — 0.6.2

Reviewed the complete 0.6.1 runtime, templates, and styles against the PF1 11.11 source used by this module. Changes are confined to this project. The original packaged runtime is preserved under the ignored reference folder for comparison.

## Findings and changes

| Area | Finding | Change |
| --- | --- | --- |
| Actor roll statistics | Every roll-data request copied Generation and Reset rules, although those statistics only need pool identity and actor values. | Read the relevant scalar fields directly. Schedule size no longer adds copying to these requests. |
| Actor-sheet refresh | The Powers extension rebuilt the same pool presets four times per render. | Resolve them once and reuse the definitions for choices, display names, and descriptions. |
| Pool names | Resolving one display name loaded the same presets twice. | Resolve once; reuse a supplied set of definitions when rendering the actor sheet. |
| Equipment preparation | Every power attempted to delete 20 inherited equipment fields during each preparation phase, even when it had never inherited equipment. This also cleared independently prepared metadata. | Skip this work when there is neither a linked item nor previously inherited equipment to clear. Linked-item refresh and unlink cleanup remain active. |
| Scheduled pool rules | The maximum formula was evaluated again after current actor roll data had already calculated it. A clamped, unchanged result still caused a document save. | Reuse the current maximum and skip unchanged saves. Saves containing combat-event markers still run. |
| Pool settings | A power shared by several presets was resolved repeatedly while displaying and validating those presets. | Deduplicate UUID lookups within each render/save. Validate permissions again on each save. |
| Description rendering | The base and variant descriptions were enriched sequentially, including empty strings. | Enrich nonempty descriptions concurrently. |
| Saved points | Editing a maximum to a fractional result could persist fractional current points. | Round the maximum and clamped current points down when saving. |
| Dead metadata | The preset `builtIn` marker remained after all presets became editable and removable. | Remove the unused marker and its assignments. Base resource IDs retain their meaning. |

Repeated pool lookups within individual charge writes and power-sheet preparation also now reuse a local reference.

## Verification

The original package passed all 82 existing tests before changes. Focused checks reproduced the problems before the fix and verify the resulting work counts:

| Check | Before | After |
| --- | ---: | ---: |
| Schedule formula properties read during 10 roll-data requests with 100 configured rules | 1,000 | 0 |
| Pool-preset reads for one actor-sheet render | 4 | 1 |
| Pool-preset reads to display one pool name | 2 | 1 |
| Formula evaluations for one scheduled rule using current actor roll data | 3 | 2 |

Additional checks cover unchanged rule saves, combat-marker persistence, fractional maximums, independently prepared metadata, shared UUID resolution, renamed sources, and permissions changing between settings saves. Existing native PF1, Roll Bonuses, equipment update/unlink, daily rest, combat replay, and browser sheet checks remain part of the full suite.

Final verification: **88 passed, 0 failed, 0 skipped**. Runtime syntax checks passed, and the rebuilt installable package was checked for its version and runtime-only contents.

These are operation counts and integration checks with test collaborators. They do not measure a live world's elapsed roll or sheet-refresh time.

## Behavior retained

The charge serialization, dialog-time cost recheck, disabled-state hooks, and concentration/dismissible serialization fix remain necessary. PF1's native hooks still gate some behavior on native item types, and shared pools must avoid recharging once per ability. Linked equipment continues refreshing during PF1's normal preparation phases, so item and buff changes remain current.

The review does not replace Foundry's document save. Paid powers still wait for their resource expenditure to save before chat is posted. Live Foundry timing remains unprofiled.

Runtime files changed: `scripts/pool.mjs`, `scripts/sheet.mjs`, `scripts/resources.mjs`, `scripts/equipment.mjs`, and `scripts/ability.mjs`. Tests, documentation, and version metadata were updated alongside them. Other runtime scripts were reviewed and retained.

## Metamagic review — 0.13.18

Reviewed the Powers metamagic registration, confirmation renderer, pricing, Iris qualification and observer lifecycle. Read the current PF1 NAS Additions 0.1.5 metamagic bridge/startup code as a reference; that project was left unchanged.

- Powers metamagic wraps ActionUse casting methods and the AttackDialog renderer. It has no actor-update, item-update or actor-preparation hook. Its NAS Additions readiness handler runs when the integration connects and refreshes open spell dialogs only.
- Native PF1 actor/item data refreshes retain the lazy pool data path. With a Mana pool, Metamagic Mastery Power and Iris feat configured, 500 refreshes perform zero metamagic feat reads, zero Iris capability queries and zero unused pool-maximum formula evaluations.
- Iris previously searched owned feats before checking whether the manual toggle was selected. Moving selection validation first reduces 1,000 unselected qualification checks from 1,000 feat scans to zero. Selected casts continue checking current ownership and disabled state, without a persistent actor cache. This saving applies to casting/preview checks; it is not a measured actor-save speedup.
- Existing dialog observers are confined to the spell form/flags and native metadata fields. Their close and render cleanup remains in place. Preview pricing is keyed to its inputs, and unchanged preview text retains its mutation-loop guards.

No new actor-save bottleneck was identified in this source review. Full live-world save latency remains unmeasured.

## Post-cast TextEditor warning — 0.13.19

The supplied stack leads to PF1 11.11's `enrichHTMLUnrolled` (`module/utils/lib.mjs:614`). Actor-sheet data preparation uses that helper for nonempty biography and notes on each redraw. The helper accesses the deprecated global TextEditor. The reported bottom frame, `sheet.mjs:280`, is Powers' Fill Pool handler in the current source. Mana spending also updates the embedded pool Item and can reach the same actor-sheet redraw path.

Powers' five direct TextEditor calls now use `foundry.applications.ux.TextEditor.implementation`, retaining the existing enrichment options and item-drop behavior. The PF1 helper remains unchanged. Correcting the upstream call would avoid deprecated-access warning overhead; it would still perform the same enrichment and sheet rendering, so this warning alone does not establish the source or size of the cast delay.

Reviewed Mana Metamagic payment, the pool write queue, and PF1 NAS Additions 0.1.6's higher-slot spending. Mana payment shares a pending promise and records completion; higher-slot spending removes its queued payment before saving. Unchanged pool writes are skipped. A mixed Slot/Mana cast can update the actor's spell slots and the embedded pool Item separately. No duplicate mana deduction was found in this review. No render suppression, persistent enrichment cache, or cross-resource update changes were added.

Verification: all **214 tests passed**, including Edge sheet renders, enrichment, item drops and metamagic controls, with test collaborators exposing the namespaced editor API. These checks do not measure live-world latency.
