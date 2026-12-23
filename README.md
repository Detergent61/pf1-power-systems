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

## Installation

- **PF1 v12:** version 1.0.6, source in [`compatibility/pf1-v12/`](compatibility/pf1-v12/).
- **PF1 v11:** version 0.16.0, source in the repository root.

Download the appropriate ZIP from the repository’s [Releases](../../releases) page. Shut down Foundry and extract it. Place the extracted module folder in `Data/modules`; if the archive contains files at its root, place those files inside a `Data/modules/pf1-power-systems` folder. Confirm that `Data/modules/pf1-power-systems/module.json` exists. Enable the module and its required dependencies in the world. Install only the distribution matching your PF1 and Foundry versions; both release lines use the same module ID.

These repositories are private, so Foundry cannot use an unauthenticated GitHub release URL as an automatic installation or update manifest. Download the ZIP from GitHub when updating.

---

## Usage

Enable the Powers tab in a character or NPC sheet’s Settings, then configure pools in the module settings and create or assign a Power Profile. See the [PF1 v12 guide](compatibility/pf1-v12/README.md) and [original documentation](docs/previous-readme.md) for the full controls and formula reference.

---

## License

No project-wide license is specified in this repository.

---

## Credits

Built for the Pathfinder 1e system for Foundry VTT. Optional integrations are credited in the detailed documentation.
