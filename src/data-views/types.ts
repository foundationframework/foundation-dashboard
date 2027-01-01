// @ottili/foundation-dashboard — data-views (PLT-W1-59)
//
// Higher-level data views: filter bar, query builder, saved views (personal vs shared),
// list/table/board/calendar/timeline/tree, master-detail, bulk actions, keyset infinite
// scroll, facets, zero-result states. Builds on the data grid and forms layers.
//
// Contract: this module is the single type authority for the data-views layer. It re-exports
// the saved-view contract (@ottili/foundation-contracts/saved-view) and adds only the view
// shapes that are NOT already owned by that contract — view mode, facet, pagination and
// bulk-selection state. Nothing here duplicates a domain contract.
//
// SSR-safe: no window/document at import time, no side effects, tree-shakeable named exports.

import type {
  ColumnConfiguration,
  Density,
  FilterExpression,
  GroupExpression,
  SavedView,
  SortExpression,
} from '@ottili/foundation-contracts/saved-view';
export type {
  ColumnConfiguration,
  Density,
  FilterExpression,
  GroupExpression,
  SavedView,
  SortExpression,
};

/** The six view modes this layer renders. */
export type ViewMode = 'list' | 'table' | 'board' | 'calendar' | 'timeline' | 'tree';

/** A facet bucket returned by the aggregation endpoint (zero-result / faceted refinement). */
export interface FacetBucket {
  readonly value: string;
  readonly count: number;
  /** When true the bucket is currently applied as a filter. */
  readonly selected: boolean;
}

export interface Facet {
  readonly field: string;
  readonly nameKey: string;
  readonly buckets: readonly FacetBucket[];
  readonly multiSelect: boolean;
}

/** Keyset (cursor) pagination state — never carries an opaque offset. */
export interface KeysetPage<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
  readonly size: number;
  readonly totalCount?: number;
}

/** Bulk-selection state for list/table/board. */
export interface BulkSelection<T = string> {
  readonly mode: 'none' | 'some' | 'all';
  readonly selected: readonly T[];
  readonly totalCount: number;
}

/** The full query a view issues to the data endpoint. */
export interface ViewQuery {
  readonly viewId: string | null;
  readonly productId: string;
  readonly resourceType: string;
  readonly mode: ViewMode;
  readonly filters: FilterExpression;
  readonly sort: readonly SortExpression[];
  readonly grouping?: readonly GroupExpression[];
  readonly columns?: readonly ColumnConfiguration[];
  readonly density?: Density;
  readonly cursor?: string;
  readonly facetFields?: readonly string[];
  readonly search?: string;
}

/** A saved view as stored, with the sharing scope that distinguishes personal from shared. */
export interface SavedViewRecord extends SavedView {
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly ownerUserId: string;
}
