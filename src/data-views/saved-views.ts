// @ottili/foundation-dashboard — data-views (PLT-W1-59)
//
// Saved views: personal vs shared. This module is a composition layer over the ONE saved-view
// contract (`@ottili/foundation-contracts/saved-view`) and its runtime
// (`@ottili/foundation-core/saved-view`), which already owns the filter model, column
// resolution, sort/group, the sharing-scope permission check, default resolution and the
// save/conflict logic. What this file adds is the interactive shape specific to the data-views
// layer: listing views grouped by scope, picking the effective view, and the metadata that
// distinguishes "my view" from "the team's view" in the UI.
//
// It never re-evaluates a filter, never re-resolves a column, and never re-derives a save plan.
// SSR-safe: no window/document, no side effects, tree-shakeable named exports.

import type { SavedView } from '@ottili/foundation-contracts/saved-view';
import {
  canSaveAtScope,
  resolveDefaultView,
  type ViewPermissions,
  type ViewScope,
} from '@ottili/foundation-core/saved-view';
import type { SavedViewRecord, ViewMode } from './types.js';
export type { SavedView, ViewScope, ViewPermissions, SavedViewRecord };

/** A scope shown in the "Save view as" menu, with whether the actor may use it. */
export interface ScopeOption {
  readonly scope: ViewScope;
  readonly labelKey: string;
  readonly enabled: boolean;
  readonly isPersonal: boolean;
}

/** Grouped listing of the views available to the actor. */
export interface SavedViewGroup {
  readonly scope: ViewScope;
  readonly labelKey: string;
  readonly views: readonly SavedViewRecord[];
}

const SCOPE_LABEL_KEYS: Record<ViewScope, string> = {
  user: 'dataViews.scope.user',
  team: 'dataViews.scope.team',
  role: 'dataViews.scope.role',
  company: 'dataViews.scope.company',
};

/** Lookup helper so the typed `Record` yields `string`, not `string | undefined`. */
function scopeLabelKey(scope: ViewScope): string {
  return SCOPE_LABEL_KEYS[scope];
}

/** The scopes offered in the save menu, in narrowest-first order. */
export function scopeOptions(permissions: ViewPermissions): ScopeOption[] {
  return (['user', 'team', 'role', 'company'] as const).map((scope) => ({
    scope,
    labelKey: scopeLabelKey(scope),
    enabled: canSaveAtScope(scope, permissions),
    isPersonal: scope === 'user',
  }));
}

/** Group a flat list of saved views by scope, narrowest first. */
export function groupByScope(views: readonly SavedViewRecord[]): SavedViewGroup[] {
  const byScope = new Map<ViewScope, SavedViewRecord[]>();
  for (const view of views) {
    const bucket = byScope.get(view.scope);
    if (bucket) bucket.push(view);
    else byScope.set(view.scope, [view]);
  }
  return (['user', 'team', 'role', 'company'] as const)
    .filter((scope) => byScope.has(scope))
    .map((scope) => ({
      scope,
      labelKey: scopeLabelKey(scope),
      views: byScope.get(scope)!,
    }));
}

/** Pick the view to apply when none is explicitly selected (narrowest default wins). */
export function resolveEffectiveView(views: readonly SavedView[]): SavedView | null {
  return resolveDefaultView(views);
}

/** Whether the actor may save a view at the given scope (re-export of the core check). */
export function maySaveAt(scope: ViewScope, permissions: ViewPermissions): boolean {
  return canSaveAtScope(scope, permissions);
}

/** The view modes this layer renders, each with the i18n key for its tab. */
export const VIEW_MODES: readonly ViewMode[] = ['list', 'table', 'board', 'calendar', 'timeline', 'tree'];

export const VIEW_MODE_LABEL_KEYS: Record<ViewMode, string> = {
  list: 'dataViews.mode.list',
  table: 'dataViews.mode.table',
  board: 'dataViews.mode.board',
  calendar: 'dataViews.mode.calendar',
  timeline: 'dataViews.mode.timeline',
  tree: 'dataViews.mode.tree',
};

/** True when the mode is one this layer knows how to render. */
export function isSupportedMode(mode: string): mode is ViewMode {
  return (VIEW_MODES as readonly string[]).includes(mode);
}
