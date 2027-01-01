/**
 * Widget manifest renderer — Blueprint ch. 45 (registry-driven widget rendering + data-slice
 * isolation). The parent wires the two already-implemented refresh policies and launches one
 * isolated slot per widget; this unit test proves the composition: a manifest whose provider
 * resolves renders through its declared renderer with only its own data slice, and a manifest
 * whose provider rejects surfaces its manifest-declared error state — both inside the shared
 * shell, so neither can block the other.
 */
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type {
  OttiliWidgetDefinition,
  WidgetData,
  WidgetInstance,
} from "@ottili/foundation-contracts/dashboard";

import { WidgetDataRegistry } from '@ottili/foundation-dashboard/providers';
import { WidgetRegistry } from '@ottili/foundation-dashboard/widget-registry';
import { WidgetManifestRenderer } from '@ottili/foundation-dashboard/widget-manifest-renderer';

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
    errorBehavior: { mode: "error-state", retry: true },
    configurationSchema: { type: "object", properties: {} },
    defaultConfiguration: {},
    data: { providerId: "revenue", refreshPolicy: "manual" },
    ...overrides,
  };
}

function instance(instanceId: string, widgetId: string): WidgetInstance {
  return { instanceId, widgetId, configuration: {}, hidden: false, locked: false, required: false };
}

function payload(value: number): WidgetData<{ value: number }> {
  return { data: { value }, partial: false, dependencies: {}, fetchedAt: "2026-01-01T00:00:00Z" };
}

function registry(): WidgetRegistry {
  const registry = new WidgetRegistry();
  registry.registerRenderer("value", {
    component: ({ data }) =>
      <span data-testid="value">{String((data.data as { value: number } | null)?.value ?? "")}</span>,
  });
  registry.registerDefinition(definition());
  registry.registerDefinition(
    definition({
      widgetId: "kpi.failing",
      titleKey: "Failing",
      data: { providerId: "failing", refreshPolicy: "manual" },
    }),
  );
  return registry;
}

function dataRegistry(): WidgetDataRegistry {
  const d = new WidgetDataRegistry({ defaultMaxRetries: 0 });
  d.register({ providerId: "revenue", fetch: async () => payload(42) });
  d.register({
    providerId: "failing",
    fetch: async () => {
      throw new Error("upstream down");
    },
  });
  return d;
}

describe("WidgetManifestRenderer composition", () => {
  it("renders a resolved widget through its declared renderer with only its data slice", async () => {
    render(
      <WidgetManifestRenderer
        registry={registry()}
        dataRegistry={dataRegistry()}
        entries={[
          { instance: instance("a", "kpi.revenue"), definition: definition() },
          { instance: instance("b", "kpi.failing"), definition: definition({ widgetId: "kpi.failing", titleKey: "Failing", data: { providerId: "failing", refreshPolicy: "manual" } }) },
        ]}
        companyId="cmp_1"
        intervalMs={60_000}
      />,
    );

    // The healthy widget's data resolves and its renderer sees the value.
    await waitFor(() => expect(screen.getByTestId("value")).toHaveTextContent("42"));

    // The failing widget surfaces its manifest-declared error-state surface — and crucially the
    // healthy sibling is unaffected (no full-shell crash).
    await waitFor(() => expect(screen.getByText(/failing could not load/i)).toBeInTheDocument());
    expect(screen.getByTestId("value")).toHaveTextContent("42");
  });

  it("surfaces a manifest whose renderer is missing as a contained degraded state", async () => {
    const registry = new WidgetRegistry();
    registry.registerDefinition(definition({ renderer: "nope" }));

    render(
      <WidgetManifestRenderer
        registry={registry}
        dataRegistry={dataRegistry()}
        entries={[{ instance: instance("a", "kpi.revenue"), definition: definition({ renderer: "nope" }) }]}
        companyId="cmp_1"
      />,
    );

    // No renderer is registered: the shell keeps going and this widget is degraded in place.
    await waitFor(() => expect(screen.getByText(/kpi.revenue has no renderer/i)).toBeInTheDocument());
  });
});
