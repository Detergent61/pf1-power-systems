import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { installGlobals } from './helpers.mjs';
import { spendPoolCharges } from '../scripts/charges.mjs';

const reference = new URL('../.references/nas301/src/features/automation/buffs/buffs.js', import.meta.url);
let available = true;
try { await access(reference); } catch { available = false; }

test('NAS personal targeting reproduces the missing-token actor error with and without Powers', { skip: !available }, async () => {
  installGlobals();
  game.user = { isGM: true };
  game.settings.get = (_module, key) => key === 'personalTargeting' ? 'deny' : key === 'buffTargetFiltering' ? 'allTargets' : false;
  const source = (await readFile(reference, 'utf8')).replace(/^import [\s\S]*?;\r?$/gm, '');
  const module = await import(`data:text/javascript;base64,${Buffer.from(`
    const MODULE = { ID: 'nevelas-automation-suite' };
    const APPLIED_BUFF_OVERRIDE_OPTION = 'appliedOverride';
    const getKnownBuffApplicationName = buff => buff.name;
    ${source}
    export { gatherTargetsForApplication };
    //# sourceURL=nas301-buff-diagnostic.js
  `).toString('base64')}`);
  const logged = [], notified = [];
  const originalError = console.error;
  console.error = (...args) => logged.push(args);
  ui.notifications.error = message => notified.push(message);
  try {
    for (const wrapped of [false, true]) {
      const use = { token: undefined, item: { type: 'spell' }, shared: { targets: [], rollData: {} } };
      const targets = await module.gatherTargetsForApplication({ action: use, isSelfTargeting: true });
      assert.equal(targets.rejected, false);
      assert.deepEqual(targets.filteredTargets, [undefined], 'NAS inserts an absent caster token into personal targets');
      const apply = () => module.applyBuffToTargets({ name: 'Shield' }, targets.filteredTargets, { units: 'minute', value: 1 }, 1);
      const before = logged.length;
      if (wrapped) await spendPoolCharges.call(use, apply, 'use'); else await apply();
      assert.equal(logged.length, before + 1);
      const error = logged.at(-1)[1];
      assert.match(error.message, /Cannot read properties of undefined \(reading 'actor'\)/);
      assert.match(error.stack, /applyBuffToTargets/);
      assert.equal(use.token, undefined, 'Powers does not remove or replace the caster token');
    }
    assert.equal(notified.length, 2);
    const token = { id: 'caster', actor: {} };
    const valid = await module.gatherTargetsForApplication({ action: { token, item: { type: 'spell' }, shared: { targets: [] } }, isSelfTargeting: true });
    assert.deepEqual(valid.filteredTargets, [token], 'Providing a caster token avoids the undefined personal target');
  } finally { console.error = originalError; }
});
