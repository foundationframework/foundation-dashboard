/**
 * Widget manifest registry — Blueprint ch. 45 (widget manifests: schema, renderer, data
 * provider, refresh policy, permissions, entitlements, classification, empty/error behaviour).
 *
 * The registry resolves a manifest's declared `renderer` component and refresh policy and is
 * where the "widget code cannot receive broader tokens than its data contract requires" rule
 * is enforced: a renderer that has not explicitly opted into `restricted` data is refused it.
 * Refresh helpers delegate to the repo's two existing engines — `widgetsDueForRefresh`
 * (`providers.ts`) and `widgetsToRefresh` (`@ottili/foundation-core/events`) — and are wired,
 * not re-built.
 */
import { describe, expect, it } from "vitest";

import type {
  OttiliWidgetDefinition,
  WidgetData,
  WidgetInstance,
} from "@ottili/foundation-contracts/dashboard";

import {
  eventRefreshMatches,
  intervalRefreshDue,
  WidgetRegistry,
} from "@ottili/foundation-dashboard/widget-registry";

function definition(overrides: Partial<OttiliWidgetDefinition> = {}): OttiliWidgetDefinition {
  return {
    widgetId: "kpi.revenue",
    version: "1.0.0",
    owner: "test",
    titleKey: "Revenue",
    descriptionKey: "Invoiced revenue",
    icon: { name: "chart" },
    supportedSizes: [{ w: 3, h: 1 }],
    defaultSize: { w: 3, h: 1 },
    minimumPermissions: [],
    renderer: "value",
    dataClassification: "internal",
    emptyBehavior: { mode: "empty-state" },
    errorBehavior: { mode: "degraded", retry: true },
    configurationSchema: { type: "object", properties: {} },
    defaultConfiguration: {},
    data: { providerId: "revenue", refreshPolicy: "interval", staleTimeMs: 30_000 },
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

describe("registry resolution", () => {
  it("resolves a registered manifest to its renderer + definition", () => {
    const registry = new WidgetRegistry();
    registry.registerRenderer("value", { component: () => null });
    registry.registerDefinition(definition());

    const resolved = registry.resolve("kpi.revenue", "internal");
    expect(resolved).not.toBeNull();
    expect(resolved?.definition.widgetId).toBe("kpi.revenue");
    expect(registry.hasRenderer("value")).toBe(true);
    expect(registry.hasDefinition("kpi.revenue")).toBe(true);
  });

  it("returns null for a manifest whose renderer id is not registered", () => {
    const registry = new WidgetRegistry();
    registry.registerDefinition(definition());
    expect(registry.resolve("kpi.revenue", "internal")).toBeNull();
  });

  it("returns null for an unknown manifest even when a renderer exists", () => {
    const registry = new WidgetRegistry();
    registry.registerRenderer("value", { component: () => null });
    expect(registry.resolve("kpi.missing", "internal")).toBeNull();
  });

  it("refuses restricted data unless the renderer explicitly allows it", () => {
    const registry = new WidgetRegistry();
    registry.registerRenderer("value", { component: () => null });
    registry.registerDefinition(definition({ dataClassification: "restricted" }));

    // The renderer did not register an allowlist that includes restricted, so it is refused.
    expect(registry.resolve("kpi.revenue", "restricted")).toBeNull();
  });

  it("passes restricted data when the renderer opts in via its allowlist", () => {
    const registry = new WidgetRegistry();
    registry.registerRenderer("value", {
      component: () => null,
      dataClassifications: ["internal", "restricted"],
    });
    registry.registerDefinition(definition({ dataClassification: "restricted" }));

    const resolved = registry.resolve("kpi.revenue", "restricted");
    expect(resolved).not.toBeNull();
    expect(registry.canRender("value", "restricted")).toBe(true);
  });

  it("granted a renderer the default non-restricted set, not everything", () => {
    const registry = new WidgetRegistry();
    registry.registerRenderer("value", { component: () => null });
    expect(registry.canRender("value", "public")).toBe(true);
    expect(registry.canRender("value", "internal")).toBe(true);
    expect(registry.canRender("value", "confidential")).toBe(true);
    expect(registry.canRender("value", "restricted")).toBe(false);
  });

  it("a renderer with no allowlist is treated as non-restricted only", () => {
    const registry = new WidgetRegistry();
    registry.registerRendererFor("value", () => null);
    expect(registry.canRender("value", "confidential")).toBe(true);
    expect(registry.canRender("value", "restricted")).toBe(false);
  });

  it("resolve without a classification skips the canRender gate", () => {
    // The registry's default `canRender` still gates a classified resolution; when the caller
    // passes no classification we trust the manifest's declared class alone.
    const registry = new WidgetRegistry();
    registry.registerRenderer("value", { component: () => null });
    registry.registerDefinition(definition());
    expect(registry.resolve("kpi.revenue")).not.toBeNull();
  });
});

describe("interval refresh delegation", () => {
  it("returns interval-policy instances past their stale time", () => {
    const now = new Date("2026-08-04T12:00:00Z");
    const fresh = definition({ data: { providerId: "fresh", refreshPolicy: "interval", staleTimeMs: 60_000 } });
    const stale = definition({
      widgetId: "kpi.stale",
      data: { providerId: "stale", refreshPolicy: "interval", staleTimeMs: 30_000 },
    });
    const manual = definition({ widgetId: "kpi.manual", data: { providerId: "manual", refreshPolicy: "manual" } });

    const due = intervalRefreshDue(
      [
        { instanceId: "fresh", definition: fresh, fetchedAt: "2026-08-04T11:59:30Z" },
        { instanceId: "stale", definition: stale, fetchedAt: "2026-08-04T11:00:00Z" },
        { instanceId: "manual", definition: manual, fetchedAt: "2026-08-04T11:59:00Z" },
      ],
      now,
    );

    expect(due).toEqual(["stale"]);
  });

  it("treats an interval widget with no fetchedAt as due immediately", () => {
    const fresh = definition();
    const due = intervalRefreshDue([{ instanceId: "a", definition: fresh }], new Date("2026-08-04T12:00:00Z"));
    expect(due).toEqual(["a"]);
  });
});

describe("event refresh delegation", () => {
  it("matches event-policy widgets whose eventTopics overlap the published type", () => {
    const eventWidget = definition({
      data: {
        providerId: "pipeline",
        refreshPolicy: "event",
        eventTopics: ["pipeline.stage.completed"],
      },
    });
    const other = definition({
      widgetId: "kpi.other",
      data: {
        providerId: "other",
        refreshPolicy: "event",
        eventTopics: ["platform.notification.created"],
      },
    });

    const matches = eventRefreshMatches(
      [
        { instanceId: "a", definition: eventWidget },
        { instanceId: "b", definition: other },
      ],
      "pipeline.stage.completed",
    );
    expect(matches).toEqual(["a"]);
  });

  it("never refreshes a non-event widget from a topic", () => {
    const manual = definition({
      data: { providerId: "manual", refreshPolicy: "manual", eventTopics: ["pipeline.stage.completed"] },
    });
    const matches = eventRefreshMatches(
      [{ instanceId: "a", definition: manual }],
      "pipeline.stage.completed",
    );
    expect(matches).toEqual([]);
  });

  it("matches wildcard topics against the published type", () => {
    const eventWidget = definition({
      data: { providerId: "pipeline", refreshPolicy: "event", eventTopics: ["pipeline.*.completed"] },
    });
    const matches = eventRefreshMatches([{ instanceId: "a", definition: eventWidget }], "pipeline.stage.completed");
    expect(matches).toEqual(["a"]);
  });
});

