"use client";

/**
 * Widget picker — Blueprint ch. 44 (widget catalogue gating) — SoT §22.6.
 *
 * Ported from Foundation v1 (packages/foundation/dashboard/src/WidgetPicker.tsx); changed:
 * moved off `src/wip/`, contract types import from the subpaths of this workspace, and the
 * gate surface and primitives were re-based onto this repo's sixteen-state `FeatureState` and
 * the `foundation-ui` `Sheet`/`Button`/`Badge`/`TextInput` family (v1's `SearchField` and the
 * eight-state gate union are gone).
 *
 * Lists every widget the actor could add, including the ones they cannot. A picker that
 * silently omits plan-locked widgets leaves the customer unable to discover what a plan
 * would give them; a picker that offers them as if they were available is a dead button
 * (§5 rule 8). So they are listed, visibly gated, and not addable.
 */
import { useMemo, useState } from "react";

import type { OttiliWidgetDefinition } from "@ottili/foundation-contracts/dashboard";
import type { FeatureState } from "@ottili/foundation-contracts/renderer";

import { Badge, Button, EmptyState, Sheet } from "@ottili/foundation-ui";

export interface WidgetCatalogEntry {
  definition: OttiliWidgetDefinition;
  title: string;
  description: string;
  /** Resolved gate for this actor and company (SoT §13.1). */
  state: FeatureState;
  /** Category heading — usually the owning product. */
  group: string;
  /** True when the dashboard already contains it and the widget is single-instance. */
  alreadyAdded?: boolean;
}

export interface WidgetPickerProps {
  open: boolean;
  onClose: () => void;
  entries: readonly WidgetCatalogEntry[];
  onAdd: (entry: WidgetCatalogEntry) => void;
}

/** A gate that is `ready` or `read_only` may be added; every other state blocks the add. */
function canAdd(state: FeatureState): boolean {
  return state.state === "ready" || state.state === "read_only";
}

export function WidgetPicker({ open, onClose, entries, onAdd }: WidgetPickerProps) {
  const [query, setQuery] = useState("");

  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matching = needle
      ? entries.filter(
          (entry) =>
            entry.title.toLowerCase().includes(needle) ||
            entry.description.toLowerCase().includes(needle) ||
            entry.group.toLowerCase().includes(needle),
        )
      : entries;

    const byGroup = new Map<string, WidgetCatalogEntry[]>();
    for (const entry of matching) {
      const bucket = byGroup.get(entry.group) ?? [];
      bucket.push(entry);
      byGroup.set(entry.group, bucket);
    }
    return [...byGroup.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [entries, query]);

  return (
    <Sheet
      id="widget-picker"
      title="Add a widget"
      descriptionKey="Widgets you cannot add are shown with the reason."
      side="end"
      open={open}
    >
      <label className="ott-widget-picker__search">
        <span className="ott-widget-picker__search-label">Search widgets</span>
        <input
          type="search"
          className="ottili-input"
          placeholder="Search widgets…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>

      {groups.length === 0 ? (
        <EmptyState title="No widgets match" description={`Nothing matched “${query.trim()}”.`} compact />
      ) : (
        groups.map(([group, groupEntries]) => (
          <section key={group} className="ott-widget-picker__group" aria-label={group}>
            <h3 className="ott-widget-picker__group-title">{group}</h3>
            <ul className="ott-widget-picker__list">
              {groupEntries.map((entry) => {
                const blocked = !canAdd(entry.state) || entry.alreadyAdded === true;
                const planLocked = entry.state.state === "entitlement_locked";
                const noAccess = entry.state.state === "permission_denied";
                return (
                  <li key={entry.definition.widgetId} className="ott-widget-picker__item" data-blocked={blocked || undefined}>
                    <div className="ott-widget-picker__text">
                      <p className="ott-widget-picker__title">
                        {entry.title}
                        {planLocked ? (
                          <Badge intent="warning">Plan</Badge>
                        ) : null}
                        {noAccess ? (
                          <Badge intent="neutral">No access</Badge>
                        ) : null}
                      </p>
                      <p className="ott-widget-picker__description">{entry.description}</p>
                      <p className="ott-widget-picker__meta">
                        {entry.definition.defaultSize.w}×{entry.definition.defaultSize.h} · {entry.definition.data.refreshPolicy}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={blocked}
                      {...(rowDisabledReasonOption(entry, blocked))}
                      onClick={() => onAdd(entry)}
                    >
                      {entry.alreadyAdded ? "Added" : "Add"}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      <Button variant="primary" onClick={onClose}>
        Done
      </Button>
    </Sheet>
  );
}

/** Why an add is disabled, when it is — a visible reason beats a dead button (SoT §22.6). */
function rowDisabledReason(entry: WidgetCatalogEntry, blocked: boolean): string | undefined {
  if (!blocked) return undefined;
  if (entry.alreadyAdded) return "Already on this dashboard.";
  if (entry.state.state === "entitlement_locked") return "Available on a different plan.";
  return "You do not have access.";
}

/** The reason as an `attributes` bag, or `{}` so `Button` never receives an `undefined` prop. */
function rowDisabledReasonOption(
  entry: WidgetCatalogEntry,
  blocked: boolean,
): Readonly<Record<string, string>> {
  const reason = rowDisabledReason(entry, blocked);
  return reason === undefined ? {} : { "data-reason": reason };
}
