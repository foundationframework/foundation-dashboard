// @ottili/foundation-dashboard — data-views (PLT-W1-59)
//
// The filter bar / query builder. This module is a thin composition layer over the ONE filter
// model in the codebase, `FilterExpression` from `@ottili/foundation-contracts/saved-view`, and
// its evaluator `@ottili/foundation-core/saved-view`. It never evaluates a filter itself --
// evaluation is foundation-core's job and is tested there. What this file adds is the
// interactive shape: adding/removing conditions, toggling sort, building the wire `ViewQuery`,
// and rendering a human-readable summary of the active filter set.
//
// SSR-safe: no window/document, no side effects, tree-shakeable named exports.

import type { FilterCondition, FilterExpression } from '@ottili/foundation-contracts/saved-view';
import { EMPTY_FILTER } from '@ottili/foundation-contracts/saved-view';
import {
  countConditions,
  evaluateFilter,
  isEmptyFilter,
} from '@ottili/foundation-core/saved-view';
import type { ViewQuery } from './types.js';

export type { FilterCondition, FilterExpression, ViewQuery };

/** A single chip shown in the filter bar. */
export interface FilterChip {
  readonly field: string;
  readonly operator: string;
  readonly value: unknown;
  readonly summary: string;
}

/** The filter bar's editable state. */
export interface FilterBarState {
  readonly expression: FilterExpression;
  readonly chips: readonly FilterChip[];
  readonly conditionCount: number;
  readonly isEmpty: boolean;
}

/** Build a `FilterCondition` leaf as a `FilterExpression` (the discriminated union member). */
export function condition(
  field: string,
  operator: FilterCondition['operator'],
  value?: unknown,
): FilterExpression {
  return { kind: 'condition', field, operator, value };
}

/** Add a leaf condition to the top-level AND group (the common case for a filter bar). */
export function addCondition(
  expression: FilterExpression,
  next: FilterExpression,
): FilterExpression {
  if (expression.kind === 'and') {
    return { ...expression, children: [...expression.children, next] };
  }
  return { kind: 'and', children: [expression, next] };
}

/** Remove every leaf whose field matches. */
export function removeField(expression: FilterExpression, field: string): FilterExpression {
  switch (expression.kind) {
    case 'condition':
      return expression.field === field ? EMPTY_FILTER : expression;
    case 'not':
      return { kind: 'not', child: removeField(expression.child, field) };
    default:
      return {
        kind: expression.kind,
        children: expression.children
          .map((child) => removeField(child, field))
          .filter((child) => !isEmptyFilter(child)),
      };
  }
}

export function clearFilters(): FilterExpression {
  return EMPTY_FILTER;
}

/** Re-export the core's predicate so callers need one import for filtering. */
export { evaluateFilter };

/** Build the chips shown in the filter bar from the live expression. */
export function chipsFor(expression: FilterExpression): FilterChip[] {
  const out: FilterChip[] = [];
  const walk = (node: FilterExpression): void => {
    if (node.kind === 'condition') {
      out.push({
        field: node.field,
        operator: node.operator,
        value: node.value,
        summary: `${node.field} ${node.operator} ${formatValue(node.value)}`.trim(),
      });
      return;
    }
    if (node.kind === 'not') walk(node.child);
    else node.children.forEach(walk);
  };
  walk(expression);
  return out;
}

/** A stable, readable state snapshot for the filter bar component. */
export function filterBarState(expression: FilterExpression): FilterBarState {
  return {
    expression,
    chips: chipsFor(expression),
    conditionCount: countConditions(expression),
    isEmpty: isEmptyFilter(expression),
  };
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map(formatValue).join(', ');
  return String(value);
}

/** Build the wire query from a view + presentation state. */
export function buildQuery(input: {
  viewId: string | null;
  productId: string;
  resourceType: string;
  mode: ViewQuery['mode'];
  filters: FilterExpression;
  sort: ViewQuery['sort'];
  grouping?: ViewQuery['grouping'];
  columns?: ViewQuery['columns'];
  density?: ViewQuery['density'];
  cursor?: string;
  facetFields?: readonly string[];
  search?: string;
}): ViewQuery {
  // `exactOptionalPropertyTypes` is on: an optional property may be absent, but it may not be
  // present with value `undefined`. `ViewQuery` is also readonly, so accumulate the present
  // optional keys in a plain record and spread them into one literal, casting once.
  const optional: Record<string, unknown> = {};
  if (input.grouping !== undefined) optional.grouping = input.grouping;
  if (input.columns !== undefined) optional.columns = input.columns;
  if (input.density !== undefined) optional.density = input.density;
  if (input.cursor !== undefined) optional.cursor = input.cursor;
  if (input.facetFields !== undefined) optional.facetFields = input.facetFields;
  if (input.search !== undefined) optional.search = input.search;
  return {
    viewId: input.viewId,
    productId: input.productId,
    resourceType: input.resourceType,
    mode: input.mode,
    filters: input.filters,
    sort: input.sort,
    ...optional,
  } as ViewQuery;
}
