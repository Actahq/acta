// policy.js — scope grammar + enforcement.
//
// A scope is a string that grants an agent permission to take an action,
// optionally with a numeric limit. Supported forms:
//
//   "read:catalog"              exact action
//   "read:*"                    any action beginning "read:"
//   "*"                         any action at all
//   "charge:payments <= $500"   action with an upper limit on params.amount
//   "charge:payments <= 500"    same, currency sign optional
//
// Enforcement is deny-by-default: if no scope matches, the action is blocked.

/** Parse one scope string into a structured rule. */
export function parseScope(scope) {
  const m = String(scope).match(/^\s*([^\s<]+)\s*(?:<=\s*\$?\s*([0-9]+(?:\.[0-9]+)?))?\s*$/);
  if (!m) return { action: scope, max: null, raw: scope };
  return { action: m[1], max: m[2] != null ? Number(m[2]) : null, raw: scope };
}

/** Does a rule's action pattern cover the requested action name? */
function actionMatches(pattern, action) {
  if (pattern === "*") return true;
  if (pattern.endsWith(":*")) return action.startsWith(pattern.slice(0, -1)); // "read:*" -> "read:"
  return pattern === action;
}

/**
 * Decide whether an action is permitted by a set of scopes.
 * @param {string[]} scopes
 * @param {string} action  e.g. "charge:payments"
 * @param {object} params  e.g. { amount: 420 }
 * @returns {{allowed: boolean, reason: string, scope: string|null}}
 */
export function evaluate(scopes, action, params = {}) {
  const rules = scopes.map(parseScope);
  const matching = rules.filter((r) => actionMatches(r.action, action));

  if (matching.length === 0) {
    return { allowed: false, reason: `no scope grants "${action}"`, scope: null };
  }

  // If any matching rule carries a limit, the amount must satisfy at least one.
  const limited = matching.filter((r) => r.max != null);
  if (limited.length > 0 && params.amount != null) {
    const ok = limited.some((r) => Number(params.amount) <= r.max);
    const unlimited = matching.some((r) => r.max == null);
    if (!ok && !unlimited) {
      const lowest = Math.min(...limited.map((r) => r.max));
      return {
        allowed: false,
        reason: `amount ${params.amount} exceeds limit of ${lowest} for "${action}"`,
        scope: limited[0].raw,
      };
    }
  }

  return { allowed: true, reason: "within scope", scope: matching[0].raw };
}
