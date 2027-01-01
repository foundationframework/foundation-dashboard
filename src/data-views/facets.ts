// @ottili/foundation-dashboard — data-views (PLT-W1-59)
//
// Facets, keyset (cursor) pagination and bulk selection. These are presentation helpers over
// data the server already scoped and returned -- they never widen a result set and never
// touch the network. Pagination is keyset, never offset: a cursor is opaque to the client and
// carries no position, so concurrent inserts between pages cannot shift rows.
//
// SSR-safe: no window/document, no side effects, tree-shakeable named exports.

import type { BulkSelection, Facet, FacetBucket, KeysetPage } from './types.js';
export type { BulkSelection, Facet, FacetBucket, KeysetPage };

/** Build facet buckets from a raw value-count map. The currently-applied values are marked. */
export function buildFacet(
  field: string,
  nameKey: string,
  counts: Readonly<Record<string, number>>,
  selected: readonly string[] = [],
  multiSelect = true,
): Facet {
  const selectedSet = new Set(selected);
  const buckets = Object.entries(counts)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([value, count]) => ({ value, count, selected: selectedSet.has(value) }));
  return { field, nameKey, buckets, multiSelect };
}

/** Toggle a value in a multi-select facet; for single-select, replace. */
export function toggleFacetValue(facet: Facet, value: string, on: boolean): string[] {
  const current = facet.buckets.filter((b) => b.selected).map((b) => b.value);
  if (facet.multiSelect) {
    return on ? [...current, value] : current.filter((v) => v !== value);
  }
  return on ? [value] : [];
}

/** The number of currently applied facet values across all facets. */
export function appliedFacetCount(facets: readonly Facet[]): number {
  return facets.reduce((total, facet) => total + facet.buckets.filter((b) => b.selected).length, 0);
}

/** Whether the result set is empty. */
export function isEmptyPage<T>(page: KeysetPage<T>): boolean {
  return page.items.length === 0;
}

/** Whether more pages are available. */
export function hasMorePages<T>(page: KeysetPage<T>): boolean {
  return page.nextCursor !== null;
}

/** Build a keyset page from a server response. */
export function keysetPage<T>(items: readonly T[], nextCursor: string | null, size: number): KeysetPage<T> {
  return { items: [...items], nextCursor, size };
}

/** Toggle a single id in a bulk selection. */
export function toggleSelection<T>(selection: BulkSelection<T>, id: T): BulkSelection<T> {
  const present = selection.selected.includes(id);
  const next = present
    ? selection.selected.filter((item) => item !== id)
    : [...selection.selected, id];
  const mode: BulkSelection<T>['mode'] =
    next.length === 0 ? 'none' : next.length === selection.totalCount ? 'all' : 'some';
  return { mode, selected: next, totalCount: selection.totalCount };
}

/** Select every id on the current page. */
export function selectAllOnPage<T>(selection: BulkSelection<T>, pageIds: readonly T[]): BulkSelection<T> {
  const merged = new Set(selection.selected);
  for (const id of pageIds) merged.add(id);
  const selected = [...merged];
  const mode: BulkSelection<T>['mode'] =
    selected.length === 0 ? 'none' : selected.length === selection.totalCount ? 'all' : 'some';
  return { mode, selected, totalCount: selection.totalCount };
}

/** Clear the selection entirely. */
export function clearSelection<T>(totalCount: number): BulkSelection<T> {
  return { mode: 'none', selected: [], totalCount };
}

/** The count of selected ids, for the bulk bar label. */
export function selectionCount<T>(selection: BulkSelection<T>): number {
  return selection.selected.length;
}
