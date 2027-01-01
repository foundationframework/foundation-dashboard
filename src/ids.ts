/**
 * `stableInstanceId`, ported from Foundation v1's packages/foundation/core/src/ids.ts. v2's
 * @ottili/foundation-core has no equivalent (or any other id-generation helpers), and v1's
 * ids.ts otherwise bundles unrelated concerns (support codes, idempotency keys, correlation
 * ids) this package does not need — so only the one function legacy-import.ts actually uses
 * is ported, not the whole file.
 */

/**
 * Deterministic id for a widget instance derived from its dashboard and widget id. Used by
 * the legacy dashboard importer so re-running an import does not duplicate widgets
 * (SoT §22.7).
 */
export function stableInstanceId(dashboardId: string, widgetId: string, ordinal: number): string {
  return `wi_${fnv1a(`${dashboardId}:${widgetId}:${ordinal}`)}`;
}

/**
 * FNV-1a, 32-bit, hex. Not a security hash — it is used only where a short, stable,
 * collision-tolerant identifier is needed.
 */
function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
