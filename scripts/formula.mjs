/** PF1 formulas only; reject invalid/missing references instead of silently spending zero. */
export function evaluateFormula(formula, data, { deterministic = true } = {}) {
  const roll = new pf1.dice.RollPF(String(formula || "0"), data);
  if (deterministic && !roll.isDeterministic) throw new Error("Use a formula without dice here.");
  try {
    roll.evaluateSync();
    if (roll.warning || !Number.isFinite(roll.total)) throw new Error();
    return roll.total;
  } catch { throw new Error(`Invalid formula: ${formula}`); }
}
