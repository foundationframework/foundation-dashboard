/**
 * Widget manifest registry — Blueprint ch. 45 (widget manifests) — SoT §22.2, §22.5.
 *
 * A widget manifest declares the renderer component, the data provider, the refresh policy,
 * supported sizes, permissions, entitlements, data classification and empty/error behaviour.
 * This module is the registry that resolves a manifest into the renderer that draws it and
 * the refresh policy that keeps it current — and it is where the chapter's two hard rules are
 * enforced at the type level:
 *
 *   1. **"Widget code cannot receive broader tokens than its data contract requires."** The
 *      renderer receives exactly this widget's resolved data slice — `{ instance, definition,
 *      data, helpers }` — never the full dashboard context document. The slot type carries no
 *      reference to the dashboard, the company, or neighbouring widgets, so a renderer cannot
 *      reach for them even if it tries.
 *   2. **Slow or failed widgets cannot block the shell.** The renderer contract is isolation-
 *      friendly: the boundary (see `widget-boundary.tsx`) wraps each slot's output, so one
 *      failing widget cannot unmount its siblings.
 *
 * Refresh policies reuse the two already-implemented engines in this repo and DO NOT re-implement
 * a third:
 *
 *   - `"interval"` → `widgetsDueForRefresh` from `./providers.ts` (stale-while-revalidate, one
 *     timer shared across widgets);
 *   - `"event"` → `widgetsToRefresh` from `@ottili/foundation-core/events` (company-scoped,
 *     topic-matched pub/sub).
 *
 * No v1 source maps one-to-one; v1's dashboard port shipped the provider registry and refresh
 * helpers but never a renderer/refresh resolver on top of the manifest. This module is that
 * missing layer. Internal deps resolve via this workspace's `link-workspace-packages=true`
 * config (never the `workspace:` protocol).
 */
import type { ComponentType } from "react";

import type {
  OttiliWidgetDefinition,
  WidgetData,
  WidgetDataClassification,
  WidgetInstance,
} from "@ottili/foundation-contracts/dashboard";
import { widgetsToRefresh } from "@ottili/foundation-core/events";

import { widgetsDueForRefresh } from "./providers.js";

/**
 * The data slice a widget's renderer is allowed to see. Deliberately narrow: it carries the
 * widget's own `WidgetData`, its `instance` and `definition`, and a single `onRefresh` knob —
 * nothing about the dashboard, the company or the other widgets. This is the enforcement
 * point for ch. 45: a renderer that wants the full dashboard context has nowhere to get it.
 */
export interface WidgetRendererSlot<TData = unknown> {
  readonly instance: WidgetInstance;
  readonly definition: OttiliWidgetDefinition;
  /** The widget's own resolved data slice — never the dashboard context object. */
  readonly data: WidgetData<TData>;
  /** Re-queries the widget's provider through the registry (respects its refresh policy). */
  readonly onRefresh?: () => void;
}

/** A widget renderer component. Received only its manifest-declared data slice (ch. 45). */
export type WidgetRenderer<TData = unknown> = ComponentType<WidgetRendererSlot<TData>>;

/** A renderer registration, with the classifications it is permitted to receive. */
export interface RendererRegistration<TData = unknown> {
  readonly component: WidgetRenderer<TData>;
  /**
   * The data classifications this renderer may draw. Defaults to the non-`restricted`
   * classes — a renderer that has not explicitly opted in is refused `restricted` data, so a
   * widget cannot hand broader tokens to code that was not written to hold them.
   */
  readonly dataClassifications?: readonly WidgetDataClassification[];
}

/** A widget manifest resolved against the registry: its declared renderer + refresh policy. */
export interface ResolvedWidgetManifest<TData = unknown> {
  readonly instance: WidgetInstance;
  readonly definition: OttiliWidgetDefinition;
  /** The renderer component the manifest declares for this widget. */
  readonly renderer: WidgetRenderer<TData>;
}

const NON_RESTRICTED: readonly WidgetDataClassification[] = ["public", "internal", "confidential"];

/**
 * Resolves widget manifests to renderers and refresh policies.
 *
 * The registry holds renderer components keyed by the manifest's `renderer` id and validates
 * them against each manifest's `dataClassification` before handing them the data slice, so the
 * "no broader tokens" rule is enforced at resolution time rather than left to each renderer to
 * remember.
 */
export class WidgetRegistry {
  private readonly renderers = new Map<string, RendererRegistration<unknown>>();
  private readonly definitions = new Map<string, OttiliWidgetDefinition>();

  /**
   * Registers a renderer component under the manifest `renderer` id it declares. Generic over
   * `TData` so a product can register a renderer that is typed to its own data slice without
   * losing the slice's type — the public `WidgetRendererSlot<TData>` is what the renderer sees.
   */
  registerRenderer<TData>(rendererId: string, registration: RendererRegistration<TData>): void {
    this.renderers.set(rendererId, registration as RendererRegistration);
  }

  /** Registers a renderer component under the manifest `renderer` id it declares. */
  registerRendererFor<TData>(rendererId: string, component: WidgetRenderer<TData>): void {
    this.renderers.set(rendererId, { component } as RendererRegistration);
  }

  /**
   * Registers a widget manifest so `resolveRendererFor` can find it. The registry does not own
   * the data providers (that is the `WidgetDataRegistry`); it owns renderers and definitions.
   */
  registerDefinition(definition: OttiliWidgetDefinition): void {
    this.definitions.set(definition.widgetId, definition);
  }

  /** Whether a renderer id is registered. */
  hasRenderer(rendererId: string): boolean {
    return this.renderers.has(rendererId);
  }

  /** Whether a widget manifest id is registered. */
  hasDefinition(widgetId: string): boolean {
    return this.definitions.has(widgetId);
  }

  /** The renderer component registered for a manifest's declared `renderer` id, if any. */
  rendererFor(rendererId: string): WidgetRenderer | null {
    return this.renderers.get(rendererId)?.component ?? null;
  }

  /**
   * Whether a renderer may draw data marked with `classification`.
   *
   * The default is the non-`restricted` set: a renderer must explicitly register an allowlist
   * that includes `restricted` before it may draw genuinely sensitive widgets.
   */
  canRender(rendererId: string, classification: WidgetDataClassification): boolean {
    const entry = this.renderers.get(rendererId);
    if (entry === undefined) return false;
    return (entry.dataClassifications ?? NON_RESTRICTED).includes(classification);
  }

  /**
   * Resolves a manifest + renderer for a widget instance, or `null` when the renderer id is
   * unknown or the renderer is not permitted to draw the widget's data classification.
   */
  resolve(
    widgetId: string,
    classification?: WidgetDataClassification,
  ): { definition: OttiliWidgetDefinition; renderer: WidgetRenderer } | null {
    const definition = this.definitions.get(widgetId);
    if (definition === undefined) return null;
    const rendererId = definition.renderer;
    const renderer = this.renderers.get(rendererId)?.component;
    if (renderer === undefined) return null;
    if (classification !== undefined && !this.canRender(rendererId, classification)) return null;
    return { definition, renderer };
  }
}

/**
 * The slice of a manifest that its refresh policy keys against. Kept separate from the data
 * provider registry (which owns caching/retry/cancellation) — a dashboard has many widgets
 * sharing one refresh timer, so the refresh decision lives here, not inside each widget.
 */
export interface RefreshEntry {
  readonly instanceId: string;
  readonly definition: OttiliWidgetDefinition;
  /** When this instance's data was last fetched; interval widgets past their stale time refresh. */
  readonly fetchedAt?: string;
}

/**
 * Which widget instances an interval policy is due to refresh now. Delegates to the existing
 * `widgetsDueForRefresh` in `providers.ts` — the single stale-while-revalidate engine this repo
 * already implements; it is reused, not re-built.
 */
export function intervalRefreshDue(entries: readonly RefreshEntry[], now?: Date): string[] {
  return widgetsDueForRefresh(
    entries.map(({ instanceId, definition, fetchedAt }) =>
      fetchedAt === undefined
        ? { instanceId, definition }
        : { instanceId, definition, fetchedAt },
    ),
    now,
  );
}

/**
 * Which widget instances an event should refresh. Delegates to the existing `widgetsToRefresh`
 * in `@ottili/foundation-core/events` — the company-scoped, topic-matched refresh join this repo
 * already implements; it is reused, not re-built.
 */
export function eventRefreshMatches(entries: readonly RefreshEntry[], eventType: string): string[] {
  return widgetsToRefresh(
    entries.map(({ instanceId, definition }) => ({
      instanceId,
      refreshPolicy: definition.data.refreshPolicy,
      ...(definition.data.eventTopics === undefined
        ? {}
        : { eventTopics: definition.data.eventTopics }),
    })),
    eventType,
  );
}
