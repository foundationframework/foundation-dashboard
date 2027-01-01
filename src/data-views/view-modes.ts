// @ottili/foundation-dashboard — data-views (PLT-W1-59)
//
// Per-view-mode capability metadata for list/table/board/calendar/timeline/tree. The grid
// engine owns the DOM; this file owns what each mode needs from the query and how it renders
// its rows — grouping field, date field, parent field, drop target policy. It is configuration
// data, not logic: a mode that does not support grouping simply has no grouping field.
//
// SSR-safe: no window/document, no side effects, tree-shakeable named exports.

import type { ViewMode } from './types.js';
export type { ViewMode };

/** What a single view mode needs from the query to render. */
export interface ModeCapabilities {
  readonly mode: ViewMode;
  readonly labelKey: string;
  /** The field used to group rows (board columns, timeline tracks, tree levels). */
  readonly groupField?: string;
  /** The field interpreted as a date (calendar/timeline). */
  readonly dateField?: string;
  /** The field naming the parent row (tree). */
  readonly parentField?: string;
  /** Whether the mode accepts rows dropped onto a group. */
  readonly acceptsDrop: boolean;
  /** Whether the mode renders a virtualised long list. */
  readonly virtualised: boolean;
}

const CALENDAR_DATE_FIELD = 'startAt';
const TIMELINE_DATE_FIELD = 'startsAt';

export const MODE_CAPABILITIES: readonly ModeCapabilities[] = [
  {
    mode: 'list', labelKey: 'dataViews.mode.list',
    acceptsDrop: false, virtualised: true,
  },
  {
    mode: 'table', labelKey: 'dataViews.mode.table',
    acceptsDrop: false, virtualised: true,
  },
  {
    mode: 'board', labelKey: 'dataViews.mode.board',
    groupField: 'status', acceptsDrop: true, virtualised: true,
  },
  {
    mode: 'calendar', labelKey: 'dataViews.mode.calendar',
    dateField: CALENDAR_DATE_FIELD, acceptsDrop: true, virtualised: false,
  },
  {
    mode: 'timeline', labelKey: 'dataViews.mode.timeline',
    dateField: TIMELINE_DATE_FIELD, groupField: 'track',
    acceptsDrop: true, virtualised: false,
  },
  {
    mode: 'tree', labelKey: 'dataViews.mode.tree',
    parentField: 'parentId', acceptsDrop: true, virtualised: true,
  },
];

export function capabilitiesFor(mode: ViewMode): ModeCapabilities | undefined {
  return MODE_CAPABILITIES.find((entry) => entry.mode === mode);
}

/** The grouping field a mode renders its rows by, if any. */
export function groupFieldFor(mode: ViewMode): string | undefined {
  return capabilitiesFor(mode)?.groupField;
}

/** The date field a mode interprets, if any. */
export function dateFieldFor(mode: ViewMode): string | undefined {
  return capabilitiesFor(mode)?.dateField;
}

/** The parent field a mode walks, if any (tree). */
export function parentFieldFor(mode: ViewMode): string | undefined {
  return capabilitiesFor(mode)?.parentField;
}

/** Whether the mode accepts dropped rows. */
export function acceptsDropFor(mode: ViewMode): boolean {
  return capabilitiesFor(mode)?.acceptsDrop ?? false;
}
