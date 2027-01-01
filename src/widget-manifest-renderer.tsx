"use client";

/**
 * Widget manifest renderer — Blueprint ch. 45 (registry-driven widget rendering, refresh
 * policies, data-slice isolation) — SoT §22.2, §22.5.
 *
 * The registry-driven renderer the task builds on TASK-0026's dashboard UI. Given a `WidgetRegistry`
 * (renderer components + widget manifests), a `WidgetDataRegistry` (data providers) and a set of
 * widget entries, it:
 *
 *   1. resolves each widget's declared `renderer` component and `data.refreshPolicy` from the
 *      manifest (`WidgetRegistry.resolve`);
 *   2. loads exactly that widget's data slice through `WidgetDataRegistry` (never a direct
 *      fetch, ch. 44);
 *   3. wires the two refresh policies this repo already implements — and only those two:
 *      `"interval"` → `widgetsDueForRefresh` (`./providers.ts`, one shared timer) and
 *      `"event"` → `widgetsToRefresh` (`@ottili/foundation-core/events`, company-scoped
 *      bus) — and never builds a third mechanism;
 *   4. enforces ch. 45's "widget code cannot receive broader tokens than its data contract
 *      requires": the renderer receives exactly its own `WidgetRendererSlot` (instance,
 *      definition, data slice, a single refresh knob) and nothing about the dashboard;
 *   5. wraps each widget's render in the isolating `WidgetRenderBoundary` (ErrorBoundary +
 *      timeout → degraded state), so a slow or failed widget cannot block its siblings.
 *
 * Each widget is launched as its own `ManifestWidgetSlot` component (which owns the
 * `useWidgetData` hook for that widget's data slice), while the parent owns the single shared
 * interval timer and the event-bus subscription that drive all of them — the "twelve widgets
 * share one timer rather than starting twelve" rule from `providers.ts`.
 *
 * No v1 source maps one-to-one (v1 shipped the providers and the helpers but never a renderer
 * on top of the manifest); the data-slice rule and the per-widget isolation boundary are ported
 * as fragments of v1's `foundation/dashboard` runtime with the v2 behaviour system.
 */
import { useCallback, useEffect, useRef, type ReactNode } from "react";

import type {
  OttiliWidgetDefinition,
  WidgetData,
  WidgetInstance,
} from "@ottili/foundation-contracts/dashboard";
import type { FoundationEventBus } from "@ottili/foundation-core/events";
import { EmptyState, ErrorState, Skeleton, useUi } from "@ottili/foundation-ui";
import { FeatureStateView } from "@ottili/foundation-ui/states";

import { WidgetRenderBoundary } from "./widget-boundary.js";
import { useWidgetData, widgetStatusFromData } from "./widget-data.js";
import {
  eventRefreshMatches,
  intervalRefreshDue
} from "./widget-registry.js";
import type { WidgetRendererSlot ,
  WidgetRegistry} from "./widget-registry.js";
import type { WidgetDataRegistry} from "./providers.js";
import { describeDataHealth } from "./providers.js";

/** One widget to render: its instance + the manifest that declares its renderer and policy. */
export interface WidgetRenderEntry {
  readonly instance: WidgetInstance;
  readonly definition: OttiliWidgetDefinition;
}

export interface WidgetManifestRendererProps {
  /** Renderer components + widget manifests (ch. 45). */
  readonly registry: WidgetRegistry;
  /** Data providers (ch. 44/45 — never a direct fetch). */
  readonly dataRegistry: WidgetDataRegistry;
  /** The widgets to render; refresh is keyed off their manifests, not re-implemented. */
  readonly entries: readonly WidgetRenderEntry[];
  readonly companyId: string;
  /**
   * A company-scoped event bus that drives `"event"` refresh via `foundation-core/events`'
   * `widgetsToRefresh`. Omit it to run an event-policy widget on manual refresh instead.
   */
  readonly eventBus?: FoundationEventBus;
  /** Intervals between `"interval"`-policy refresh checks (ms). Default 30_000. */
  readonly intervalMs?: number;
  /** Per-widget render-boundary timeout (ms) before a hanging widget degrades. Default 5_000. */
  readonly rendererTimeoutMs?: number;
}

/**
 * The registry-driven renderer. Owns the shared refresh wiring (one interval timer + one event
 * subscription) and launches one isolated `ManifestWidgetSlot` per widget.
 */
export function WidgetManifestRenderer({
  registry,
  dataRegistry,
  entries,
  companyId,
  eventBus,
  intervalMs = 30_000,
  rendererTimeoutMs,
}: WidgetManifestRendererProps): ReactNode {
  // Slots register their reload handle; the parent's refresh wiring calls them. This is the join
  // between the shared refresh decision (parent) and the per-widget provider reload (slot).
  const reloaders = useRef(new Map<string, () => void>());
  // The latest fetchedAt per instance, fed by the slots so `widgetsDueForRefresh` can judge
  // staleness across all interval widgets from one place.
  const fetchedAt = useRef(new Map<string, string>());

  const registerReloader = useCallback((instanceId: string, reload: () => void, fetched?: string) => {
    reloaders.current.set(instanceId, reload);
    if (fetched !== undefined) fetchedAt.current.set(instanceId, fetched);
    else fetchedAt.current.delete(instanceId);
    return () => {
      reloaders.current.delete(instanceId);
      fetchedAt.current.delete(instanceId);
    };
  }, []);

  // "interval" refresh: ONE timer shared across all interval widgets (providers.ts's rule). It
  // asks `widgetsDueForRefresh` which instances are past their stale time and reloads those only.
  useEffect(() => {
    const handle = setInterval(() => {
      const due = intervalRefreshDue(
        entries.map(({ instance, definition }) => ({
          instanceId: instance.instanceId,
          definition,
          ...(fetchedAt.current.has(instance.instanceId)
            ? { fetchedAt: fetchedAt.current.get(instance.instanceId) as string }
            : {}),
        })),
      );
      for (const instanceId of due) reloaders.current.get(instanceId)?.();
    }, intervalMs);
    return () => clearInterval(handle);
  }, [entries, intervalMs]);

  // "event" refresh: subscribe to the company-scoped bus (defaults to the bus's own company)
  // and ask `widgetsToRefresh` which instances a topic matches, then reload exactly those.
  useEffect(() => {
    if (eventBus === undefined) return;
    return eventBus.on("*", (event) => {
      const targets = eventRefreshMatches(
        entries.map(({ instance, definition }) => ({
          instanceId: instance.instanceId,
          definition,
        })),
        event.event_type,
      );
      for (const instanceId of targets) reloaders.current.get(instanceId)?.();
    });
  }, [eventBus, entries]);

  return (
    <>
      {entries.map(({ instance, definition }) => (
        <ManifestWidgetSlot
          key={instance.instanceId}
          registry={registry}
          dataRegistry={dataRegistry}
          instance={instance}
          definition={definition}
          companyId={companyId}
          {...(rendererTimeoutMs !== undefined ? { boundaryTimeoutMs: rendererTimeoutMs } : {})}
          registerReloader={registerReloader}
        />
      ))}
    </>
  );
}

interface ManifestWidgetSlotProps {
  readonly registry: WidgetRegistry;
  readonly dataRegistry: WidgetDataRegistry;
  readonly instance: WidgetInstance;
  readonly definition: OttiliWidgetDefinition;
  readonly companyId: string;
  readonly boundaryTimeoutMs?: number;
  readonly registerReloader: (
    instanceId: string,
    reload: () => void,
    fetched?: string,
  ) => () => void;
}

/**
 * One widget's isolated render. Resolves its manifest's renderer, loads exactly its data slice,
 * applies the manifest's empty/error behaviour, and renders through the boundary.
 */
function ManifestWidgetSlot({
  registry,
  dataRegistry,
  instance,
  definition,
  companyId,
  boundaryTimeoutMs,
  registerReloader,
}: ManifestWidgetSlotProps): ReactNode {
  const { translate } = useUi();
  const { state, reload } = useWidgetData(dataRegistry, definition, instance, companyId);

  const fetched = state.status === "ready" ? state.data.fetchedAt : undefined;
  useEffect(
    () => registerReloader(instance.instanceId, reload, fetched),
    [registerReloader, instance.instanceId, reload, fetched],
  );

  const resolved = registry.resolve(definition.widgetId, definition.dataClassification);

  // A manifest whose renderer id is not registered is a configuration error: the widget cannot
  // render, but the shell must survive it. Render a degraded state in place, never throw.
  if (resolved === null) {
    return (
      <WidgetRenderBoundary
        widgetId={instance.instanceId}
        pending={false}
        errorBehavior={definition.errorBehavior}
        onRetry={reload}
      >
        <FeatureStateView
          state={{ state: "degraded", service_id: definition.widgetId, retryable: true }}
          compact
          title={translate("foundation.dashboard.widget.no_renderer_title", {
            widget: definition.widgetId,
          })}
          description={translate("foundation.dashboard.widget.no_renderer_description")}
        />
      </WidgetRenderBoundary>
    );
  }

  const Renderer = resolved.renderer;
  const status = widgetStatusFromData(state);

  // Loading: the widget is pending — the boundary times out a still-loading widget into a
  // degraded state so it cannot block the shell with a forever skeleton.
  let body: ReactNode;
  if (status.status === "loading") {
    body = (
      <div className="ott-widget__loading" aria-busy="true">
        <Skeleton lines={3} variant="text" />
      </div>
    );
  } else if (status.status === "error") {
    body = renderFailure(translate, definition, reload, status.error);
  } else {
    const data = (state as { status: "ready"; data: WidgetData }).data;
    if (data.data === null) {
      body = renderEmpty(translate, definition, reload);
    } else {
      // ch. 45 data-slice rule: the renderer receives exactly this widget's data slice and a
      // single refresh knob — never the dashboard context.
      const slot: WidgetRendererSlot = {
        instance,
        definition,
        data,
        onRefresh: reload,
      };
      body = <Renderer {...slot} />;
      // ch. 44 "never hide the caveat": a partially-available slice still shows its figures
      // with the reason the dependency is missing.
      if (data.partial || Object.values(data.dependencies).some((health) => health !== "healthy")) {
        body = (
          <div className="ott-widget__degraded">
            {body}
            <p className="ott-widget__degraded-note" role="status">
              {describeDataHealth(data).reason ??
                translate("foundation.dashboard.widget.degraded_reason")}
            </p>
          </div>
        );
      }
    }
  }

  return (
    <WidgetRenderBoundary
      widgetId={instance.instanceId}
      pending={state.status === "loading"}
      errorBehavior={definition.errorBehavior}
      {...(boundaryTimeoutMs !== undefined ? { timeoutMs: boundaryTimeoutMs } : {})}
      onRetry={reload}
    >
      {body}
    </WidgetRenderBoundary>
  );
}

/**
 * Failure surface per the manifest's `errorBehavior` (degraded or error-state). All user-facing
 * copy routes through the message catalogue (ch. 57); the widget's own title is resolved by its
 * `titleKey` before being interpolated into the failure sentence.
 */
function renderFailure(
  translate: (key: string, values?: Readonly<Record<string, string | number>>) => string,
  definition: OttiliWidgetDefinition,
  reload: () => void,
  error?: { message: string; supportId?: string },
): ReactNode {
  if (definition.errorBehavior.mode === "error-state") {
    return (
      <ErrorState
        compact
        title={translate("foundation.dashboard.widget.failed_title", {
          widget: translate(definition.titleKey),
        })}
        description={
          error?.message ?? translate("foundation.dashboard.widget.failed_description")
        }
        {...(definition.errorBehavior.retry ? { onRetry: reload } : {})}
      />
    );
  }
  return (
    <FeatureStateView
      state={{ state: "degraded", service_id: definition.widgetId, retryable: definition.errorBehavior.retry }}
      compact
      {...(definition.errorBehavior.retry ? { onRetry: reload } : {})}
      title={translate("foundation.dashboard.widget.degraded_title", {
        widget: translate(definition.titleKey),
      })}
      description={
        error?.message ?? translate("foundation.dashboard.widget.degraded_description")
      }
    />
  );
}

/** Empty surface per the manifest's `emptyBehavior`. Copy routes through the catalogue (ch. 57). */
function renderEmpty(
  translate: (key: string, values?: Readonly<Record<string, string | number>>) => string,
  definition: OttiliWidgetDefinition,
  reload: () => void,
): ReactNode {
  switch (definition.emptyBehavior.mode) {
    case "hide":
      return null;
    case "placeholder":
      return (
        <EmptyState
          compact
          title={
            definition.emptyBehavior.messageKey !== undefined
              ? translate(definition.emptyBehavior.messageKey)
              : translate("foundation.dashboard.widget.empty_placeholder_title", {
                  widget: translate(definition.titleKey),
                })
          }
        />
      );
    case "empty-state":
    default:
      return (
        <EmptyState
          compact
          title={
            definition.emptyBehavior.messageKey !== undefined
              ? translate(definition.emptyBehavior.messageKey)
              : translate("foundation.dashboard.widget.empty_title", {
                  widget: translate(definition.titleKey),
                })
          }
        />
      );
  }
}
