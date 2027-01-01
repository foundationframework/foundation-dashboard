/**
 * Widget data wiring — Blueprint ch. 44 "does not query product databases directly" — SoT §22.5.
 *
 * The data a widget frame renders is resolved exclusively through the `WidgetDataProvider`
 * abstraction in `./providers.ts`. No component in the dashboard Runtime UI calls `fetch`; the
 * registry owns caching, retries, partial-data health and cancellation, and this module turns a
 * registry load into React state a `WidgetFrame` can render.
 *
 * No v1 source maps one-to-one (v1 left the components taking callbacks and never wired the
 * registry it shipped); this hook is the React binding over `WidgetDataRegistry.load`.
 */
import { useCallback, useEffect, useState } from "react";

import type {
  OttiliWidgetDefinition,
  WidgetInstance,
} from "@ottili/foundation-contracts/dashboard";

import { describeDataHealth, WidgetDataRegistry } from "./providers.js";
import type { WidgetDataState } from "./providers.js";

export interface WidgetDataLoadResult<T = unknown> {
  /** The registry's answer — loading/ready/error/unconfigured (never a raw fetch). */
  state: WidgetDataState<T>;
  /** Re-queries the registered provider through the registry (respects its refresh policy). */
  reload: () => void;
}

/**
 * Resolves one widget's data through `WidgetDataRegistry` (the WidgetDataProvider abstraction).
 *
 * Pass an `undefined` registry or company to keep the widget in `loading` — the decision to omit
 * a provider is a caller concern, and the frame still renders a harmless loading skeleton rather
 * than reaching for a network call itself.
 */
export function useWidgetData<T = unknown>(
  registry: WidgetDataRegistry | undefined,
  definition: OttiliWidgetDefinition,
  instance: WidgetInstance,
  companyId: string | undefined,
): WidgetDataLoadResult<T> {
  const [state, setState] = useState<WidgetDataState<T>>({ status: "loading" });

  const load = useCallback(
    (signal?: AbortSignal) => {
      if (registry === undefined || companyId === undefined) return;
      void registry
        .load<T>(definition, {
          instanceId: instance.instanceId,
          widgetId: definition.widgetId,
          configuration: instance.configuration,
          companyId,
          ...(signal === undefined ? {} : { signal }),
        })
        .then(setState);
    },
    [registry, definition, instance, companyId],
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const reload = useCallback(() => {
    load();
  }, [load]);

  return { state, reload };
}

/** What a WidgetFrame should show for a registry answer. */
export interface WidgetFrameDataStatus {
  status: "ready" | "loading" | "error" | "degraded";
  error?: { message: string; supportId?: string };
  /** The customer-safe reason shown on a degraded widget (ch. 44: never hide the caveat). */
  degradedReason: string | null;
}

/**
 * Maps a `WidgetDataState` to the presentational status a `WidgetFrame` renders, reusing
 * `describeDataHealth` so the degradation wording is the same everywhere in the platform.
 * Partial/unhealthy data becomes "degraded" (show the data *and* the caveat), a missing provider
 * is a configuration error rather than a fetch error.
 */
export function widgetStatusFromData(state: WidgetDataState<unknown>): WidgetFrameDataStatus {
  if (state.status === "loading") return { status: "loading", degradedReason: null };
  if (state.status === "error" || state.status === "unconfigured") {
    return { status: "error", error: { message: state.message }, degradedReason: null };
  }
  const health = describeDataHealth(state.data);
  return {
    status: health.degraded ? "degraded" : "ready",
    degradedReason: health.reason,
  };
}
