/**
 * Widget data wiring — Blueprint ch. 44 "does not query product databases directly" — SoT §22.5.
 *
 * `useWidgetData` resolves a widget's data exclusively through the `WidgetDataProvider`
 * abstraction (`WidgetDataRegistry.load`) and never calls `fetch`. `widgetStatusFromData` maps a
 * registry answer (including a degraded dependency and a missing provider) onto the
 * presentational status a `WidgetFrame` renders.
 */
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type {
  OttiliWidgetDefinition,
  WidgetData,
  WidgetInstance,
} from "@ottili/foundation-contracts/dashboard";

import { breakpointForWidth } from '@ottili/foundation-dashboard/DashboardGrid';
import { WidgetDataRegistry } from '@ottili/foundation-dashboard/providers';
import { useWidgetData, widgetStatusFromData } from '@ottili/foundation-dashboard/widget-data';

function definition(overrides: Partial<OttiliWidgetDefinition> = {}): OttiliWidgetDefinition {
  return {
    widgetId: "kpi.revenue",
    version: "1.0.0",
    owner: "test",
    titleKey: "Revenue",
    descriptionKey: "Invoiced",
    icon: { name: "widget" },
    supportedSizes: [{ w: 3, h: 1 }],
    defaultSize: { w: 3, h: 1 },
    minimumPermissions: [],
    renderer: "default",
    dataClassification: "internal",
    emptyBehavior: { mode: "empty-state" },
    errorBehavior: { mode: "degraded", retry: true },
    configurationSchema: { type: "object", properties: {} },
    defaultConfiguration: {},
    data: { providerId: "revenue", refreshPolicy: "manual" },
    ...overrides,
  };
}

const INSTANCE: WidgetInstance = {
  instanceId: "a",
  widgetId: "kpi.revenue",
  configuration: {},
  hidden: false,
  locked: false,
  required: false,
};

describe("breakpointForWidth", () => {
  it("picks mobile below the md bound, tablet before xl, desktop from xl up (TASK-0015 parity)", () => {
    expect(breakpointForWidth(767)).toBe("mobile");
    expect(breakpointForWidth(768)).toBe("tablet");
    expect(breakpointForWidth(1279)).toBe("tablet");
    expect(breakpointForWidth(1280)).toBe("desktop");
    expect(breakpointForWidth(1920)).toBe("desktop");
  });
});

describe("widgetStatusFromData", () => {
  const healthy: WidgetData = {
    data: { value: 12 },
    partial: false,
    dependencies: {},
    fetchedAt: "2026-01-01T00:00:00Z",
  };

  it("maps loading to loading", () => {
    expect(widgetStatusFromData({ status: "loading" as const })).toEqual({ status: "loading", degradedReason: null });
  });

  it("maps an error to a widget error", () => {
    const mapped = widgetStatusFromData({ status: "error", message: "timed out", retryable: true });
    expect(mapped.status).toBe("error");
    expect(mapped.error?.message).toBe("timed out");
  });

  it("maps a missing provider to an error, not a fetch error", () => {
    const mapped = widgetStatusFromData({ status: "unconfigured", message: "No provider" });
    expect(mapped.status).toBe("error");
    expect(mapped.error?.message).toBe("No provider");
  });

  it("maps healthy data to ready", () => {
    expect(widgetStatusFromData({ status: "ready", data: healthy, stale: false })).toEqual({
      status: "ready",
      degradedReason: null,
    });
  });

  it("maps a degraded dependency to degraded with a caveat", () => {
    const degraded = widgetStatusFromData({
      status: "ready",
      data: { ...healthy, partial: true, dependencies: { crm: "unavailable" } },
      stale: false,
    });
    expect(degraded.status).toBe("degraded");
    expect(degraded.degradedReason).toContain("crm");
  });
});

describe("useWidgetData", () => {
  it("loads through the registered provider and never calls fetch", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("must not be called"));
    const existingFetch = globalThis.fetch;
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const registry = new WidgetDataRegistry();
    const provide = vi.fn(async (): Promise<WidgetData> => ({
      data: { revenue: 42 },
      partial: false,
      dependencies: {},
      fetchedAt: "2026-01-01T00:00:00Z",
    }));
    registry.register({ providerId: "revenue", fetch: provide });

    const def = definition(); // stable reference — the hook's load callback depends on it
    const { result } = renderHook(() =>
      useWidgetData(registry, def, INSTANCE, "company-1"),
    );

    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    expect(provide).toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect((result.current.state as { data: WidgetData }).data.data).toEqual({ revenue: 42 });

    // reload re-queries the provider through the registry.
    result.current.reload();
    await waitFor(() => expect(provide).toHaveBeenCalledTimes(2));
    expect(fetchSpy).not.toHaveBeenCalled();

    expect(existingFetch).toBeDefined();
    fetchSpy.mockRestore();
  });

  it("stays loading when no provider is registered (missing provider is not a fetch)", async () => {
    const registry = new WidgetDataRegistry();
    const def = definition(); // stable reference — the hook's load callback depends on it
    const { result } = renderHook(() =>
      useWidgetData(registry, def, INSTANCE, "company-1"),
    );

    await waitFor(() => expect(result.current.state.status).toBe("unconfigured"));
  });
});
