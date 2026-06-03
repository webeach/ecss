import { isValidColor } from '../colors';
import { ecssWarn } from './logger';
import { TYPE_SPECS, type BlockDescriptor, type ParamDef } from './types';

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Checks `args` against the given param definitions and returns a list of
 * violation messages (one string per violation).
 *
 * This is the pure validation core — it does **not** call `console.log`.
 * Callers decide how to surface the violations (the runtime fallback uses
 * {@link ecssWarn}; the virtual validate module does the same but in
 * generated code so DevTools attributes the log to the `.ecss` source).
 *
 * Exported so the generated virtual validate module can import it directly,
 * keeping validation logic in one place.
 *
 * Checks performed per param:
 * - Required param with no default is absent → missing param message.
 * - Passed value's JS type doesn't match the ECSS type → type mismatch message.
 * - For enum params with `enumDefs`: value not in allowed list → enum message.
 *
 * @param params   Compact param definitions (same tuples as in the descriptor).
 * @param enumDefs Allowed enum values keyed by param index (may be undefined).
 * @param args     Caller-supplied argument object.
 */
export function checkParams(
  params: ParamDef[],
  enumDefs: Record<number, string[]> | undefined,
  args: Record<string, unknown> | undefined,
): string[] {
  const violations: string[] = [];
  const argValues = args ?? {};

  for (let i = 0; i < params.length; i++) {
    const [, camel, , defaultValue, optional, type] = params[i];
    const value = argValues[camel];

    // Check presence of required params that have no default.
    if (
      !optional &&
      (defaultValue === undefined || defaultValue === null) &&
      (value === undefined || value === null)
    ) {
      violations.push(`required param '${camel}' is missing`);
      continue;
    }

    // Skip type / enum check when value is absent or null.
    if (value === undefined || value === null) {
      continue;
    }

    // Type check.
    const spec = TYPE_SPECS[type];

    if (!spec.validate(value)) {
      violations.push(
        `param '${camel}' expects ${spec.expected}, got ${typeof value}`,
      );
      continue;
    }

    // Enum value check.
    if (type === 'enum' && enumDefs) {
      const allowed = enumDefs[i];

      if (allowed && !allowed.includes(value as string)) {
        violations.push(
          `param '${camel}' value '${String(value)}' is not one of [${allowed.map((allowedValue) => `'${allowedValue}'`).join(', ')}]`,
        );
      }
    }

    // Color shape check: caller must supply either a hex literal (3-8 digits)
    // or a call to one of the recognised color functions. The value is later
    // normalised to its canonical form by `createBlock` (lower-case + hex collapse).
    if (type === 'color' && !isValidColor(value as string)) {
      violations.push(
        `param '${camel}' value '${String(value)}' is not a valid color (expected #RGB[A] / #RRGGBB[AA] or a recognised color function call)`,
      );
    }
  }
  return violations;
}

/**
 * Validates `args` against the param definitions in `descriptor` and emits
 * styled `console.log(...)` for each violation via {@link ecssWarn}.
 * Render continues regardless.
 *
 * Fallback used when no virtual validate module was generated (i.e. when
 * `validateModuleId` was not set — typically `enableDebug: false`). In this
 * path warnings are emitted from the runtime, so DevTools shows the runtime
 * file rather than the `.ecss` source.
 *
 * @param descriptor The block descriptor containing param definitions and block name.
 * @param args       Caller-supplied argument object (may be `undefined`).
 */
export function validateParams(
  descriptor: BlockDescriptor,
  args: Record<string, unknown> | undefined,
): void {
  const blockName = descriptor.name ?? '(unknown)';

  for (const message of checkParams(
    descriptor.params,
    descriptor.enumDefs,
    args,
  )) {
    console.log(...ecssWarn(blockName, null, message));
  }
}
