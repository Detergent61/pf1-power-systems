import { access } from 'node:fs/promises';
import { nativeModule } from './helpers.mjs';

/** Match libWrapper's registration rule and run its real chain-validation guard. */
export async function installLibWrapperGuard() {
  if (process.env.PPS_TEST_NO_LIBWRAPPER === '1') return null;
  try { await access(new URL('../.references/lib-wrapper/src/lib/wrapper.js', import.meta.url)); }
  catch { return null; }
  const errors = [], removals = [], registrations = [];
  const installed = new Set();
  const { Wrapper } = await nativeModule('src/lib/wrapper.js', {
    WRAPPER_TYPES: { WRAPPER: 'WRAPPER' },
    LibWrapperStats: { collect_stats: false },
    LibWrapperConflicts: { register_conflict: () => false },
    LibWrapperNotifications: { conflict() {} },
    ERRORS: { package: Error }, Log: {},
    onUnhandledError: error => errors.push(error),
    decorate_class_function_names() {},
  }, 'lib-wrapper');
  globalThis.libWrapper = {
    register(packageId, target, fn, type) {
      // libWrapper 1.13.5.1 API rejects a second registration for this package and target.
      const registrationKey = `${packageId}:${target}`;
      if (installed.has(registrationKey)) throw new Error(`A wrapper for '${target}' has already been registered by module ${packageId}.`);
      installed.add(registrationKey);
      registrations.push({ target, type });
      const keys = target.split('.'), key = keys.pop();
      const owner = keys.reduce((object, field) => object[field], globalThis);
      const original = owner[key];
      owner[key] = function (...args) {
        const state = { called: false, index: 1 };
        const data = { type, target, package_info: { id: packageId, type_plus_id: `module:${packageId}` } };
        const wrapped = (...values) => { state.called = true; return original.apply(this, values); };
        const result = fn.call(this, wrapped, ...args);
        return Wrapper.prototype._cleanup_call_wrapper.call({
          _invalidate_state: () => {}, get_id: () => target,
        }, result, state, data, [data], wrapped, this, args);
      };
    },
    unregister(packageId, target) {
      removals.push({ packageId, target });
      throw new Error(`libWrapper rejected a WRAPPER that did not continue the chain: ${target}`);
    },
  };
  return { errors, removals, registrations };
}
