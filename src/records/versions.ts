// @ottili/foundation-dashboard — subpath "./records/versions"
//
// Version/diff logic for the record version viewer. Pure, no DOM, no global state.
//
// Diffing here is a *shallow field-by-field* comparison over the caller's snapshot shapes.
// It is deliberately not a deep-equality engine: a record page shows the caller what changed
// between two named versions, and the caller owns what "equal" means for nested objects.

import type { RecordFieldDiff, RecordVersion } from './types.js';

/** Sort versions newest-first, keeping declaration order for equal numbers. */
export function sortVersions(versions: readonly RecordVersion[]): readonly RecordVersion[] {
  return [...versions].sort((a, b) => b.number - a.number);
}

/** The latest declared version, or null when the list is empty. */
export function latestVersion(versions: readonly RecordVersion[]): RecordVersion | null {
  if (versions.length === 0) return null;
  const sorted = sortVersions(versions);
  return sorted[0] ?? null;
}

/**
 * The canonical JSON of a value: the keys of an object are sorted.
 *
 * The comparison of two snapshots must not depend on the order in which the server happened
 * to write the fields: `{a: 1, b: 2}` and `{b: 2, a: 1}` are the same record, and a version
 * viewer that reported them as changed would show a diff of fields that never moved.
 */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`);
  return `{${entries.join(',')}}`;
}

/**
 * Whether two snapshot values are equal for the shallow diff.
 *
 * The comparison is the canonical JSON, so `1` and `"1"` differ, `{a: 1}` and `{a: 1}` do
 * not, and two objects with the same fields in a different order do not differ either. It
 * lives here because the diff and the viewer rows have to agree on it — a row that the diff
 * called changed may not be called unchanged by the viewer.
 */
export function sameValue(before: unknown, after: unknown): boolean {
  return canonical(before) === canonical(after);
}

/**
 * Shallow field diff between two snapshots. A field is "changed" when the JSON-normalised
 * values differ; unchanged fields are omitted so the viewer renders only what moved.
 */
export function diffSnapshots(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): readonly RecordFieldDiff[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const diffs: RecordFieldDiff[] = [];
  for (const key of keys) {
    const b = before[key];
    const a = after[key];
    if (sameValue(b, a)) continue;
    diffs.push({ field: key, before: b, after: a });
  }
  return diffs;
}

/** Diff two versions by id, returning null when either id is unknown. */
export function diffVersions(
  versions: readonly RecordVersion[],
  fromId: string,
  toId: string,
): readonly RecordFieldDiff[] | null {
  const from = versions.find((v) => v.id === fromId) ?? null;
  const to = versions.find((v) => v.id === toId) ?? null;
  if (from === null || to === null) return null;
  return diffSnapshots(from.snapshot, to.snapshot);
}

/** A stable label for a version in a dropdown: "v3 · 2026-10-16 · usr_1". */
export function versionLabel(version: RecordVersion): string {
  const date = version.createdAt.slice(0, 10);
  return `v${version.number} · ${date} · ${version.createdBy}`;
}
