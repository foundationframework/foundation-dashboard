/**
 * Dashboard grid and widget frame — SoT §22.3, §22.5.
 *
 * Two properties matter more than the rest: a widget that throws must not take the
 * dashboard with it, and every pointer gesture must have a keyboard equivalent.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import type {
  DashboardLayout,
  OttiliWidgetDefinition,
  WidgetInstance,
} from "@ottili/foundation-contracts/dashboard";

import { DashboardGrid } from '@ottili/foundation-dashboard/DashboardGrid';
import { WidgetDataRegistry } from '@ottili/foundation-dashboard/providers';
import { WidgetFrame } from '@ottili/foundation-dashboard/WidgetFrame';
import { WidgetPicker, type WidgetCatalogEntry } from '@ottili/foundation-dashboard/WidgetPicker';

function definition(widgetId: string, overrides: Partial<OttiliWidgetDefinition> = {}): OttiliWidgetDefinition {
  return {
    widgetId,
    version: "1.0.0",
    owner: "test",
    titleKey: widgetId,
    descriptionKey: "A widget",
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
    data: { providerId: "test", refreshPolicy: "manual" },
    ...overrides,
  };
}

function instance(instanceId: string, overrides: Partial<WidgetInstance> = {}): WidgetInstance {
  return { instanceId, widgetId: instanceId, configuration: {}, hidden: false, locked: false, required: false, ...overrides };
}

const INSTANCES = [instance("a"), instance("b")];

const LAYOUT: DashboardLayout = {
  desktop: { a: { x: 0, y: 0, w: 3, h: 1 }, b: { x: 3, y: 0, w: 3, h: 1 } },
  tablet: {},
  mobile: {},
};

describe("DashboardGrid", () => {
  function Harness({ editing = true }: { editing?: boolean }) {
    const [layout, setLayout] = useState(LAYOUT);
    return (
      <DashboardGrid
        instances={INSTANCES}
        layout={layout}
        breakpoint="desktop"
        editing={editing}
        onLayoutChange={setLayout}
        renderWidget={(entry, helpers) => (
          <WidgetFrame
            instance={entry}
            definition={definition(entry.widgetId)}
            title={entry.instanceId}
            state={{ state: "ready" }}
            editing={helpers.editing}
            onMoveKey={helpers.onMoveKey}
            onResize={helpers.onResize}
          >
            <p>content</p>
          </WidgetFrame>
        )}
      />
    );
  }

  it("moves a widget with the arrow keys and announces where it went", async () => {
    render(<Harness />);
    const tile = screen.getByRole("group", { name: "a" });
    tile.focus();
    // Sideways rather than down: the engine compacts upward, so a downward move into empty
    // space is legitimately undone and would make this assert the wrong thing.
    await userEvent.keyboard("{ArrowRight}");

    // A silent move is invisible to anyone not watching the pixels.
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/Moved to column 2/));
  });

  it("says so when a widget cannot move further", async () => {
    render(<Harness />);
    screen.getByRole("group", { name: "a" }).focus();
    await userEvent.keyboard("{ArrowLeft}");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/cannot move any further/));
  });

  it("resizes with Shift and an arrow", async () => {
    render(<Harness />);
    screen.getByRole("group", { name: "a" }).focus();
    await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/Resized to 4 of 12 columns/));
  });

  it("is not keyboard-movable outside edit mode", async () => {
    render(<Harness editing={false} />);
    expect(screen.queryByRole("group", { name: "a" })).not.toBeInTheDocument();
  });

  it("renders the empty state when every widget is hidden", () => {
    render(
      <DashboardGrid
        instances={[instance("a", { hidden: true })]}
        layout={LAYOUT}
        breakpoint="desktop"
        renderWidget={() => null}
        emptyState={<p>Nothing here yet</p>}
      />,
    );
    expect(screen.getByText("Nothing here yet")).toBeInTheDocument();
  });
});

describe("WidgetFrame states", () => {
  const base = {
    instance: instance("a"),
    definition: definition("a"),
    title: "Revenue",
  };

  it("renders content when the gate is ready", () => {
    render(
      <WidgetFrame {...base} state={{ state: "ready" }}>
        <p>€248,910</p>
      </WidgetFrame>,
    );
    expect(screen.getByText("€248,910")).toBeInTheDocument();
  });

  it("shows the permission state without rendering the content", () => {
    render(
      <WidgetFrame {...base} state={{ state: "permission_denied", reason_key: "dashboard.denied" }}>
        <p>secret</p>
      </WidgetFrame>,
    );
    // The gate is checked before the content renders, so nothing leaks.
    expect(screen.queryByText("secret")).not.toBeInTheDocument();
    expect(screen.getByText("You do not have access")).toBeInTheDocument();
  });

  it("names the plan that would unlock it", () => {
    render(<WidgetFrame {...base} state={{ state: "entitlement_locked", capability_id: "Professional" }} />);
    expect(screen.getByText(/Professional/)).toBeInTheDocument();
  });

  it("offers a retry only when the backend called the failure retryable", () => {
    const onRefresh = vi.fn();
    const { rerender } = render(
      <WidgetFrame {...base} state={{ state: "degraded", service_id: "Files", retryable: false }} onRefresh={onRefresh} />,
    );
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();

    rerender(
      <WidgetFrame {...base} state={{ state: "degraded", service_id: "Files", retryable: true }} onRefresh={onRefresh} />,
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("shows the error state with a support id", () => {
    render(
      <WidgetFrame
        {...base}
        state={{ state: "ready" }}
        status="error"
        error={{ message: "The provider timed out.", supportId: "SUP-1" }}
      />,
    );
    expect(screen.getByText("The provider timed out.")).toBeInTheDocument();
    // The support id appears in the state detail and the dedicated support line.
    expect(screen.getAllByText("SUP-1").length).toBeGreaterThan(0);
  });

  it("refuses to remove a required widget and says why", () => {
    render(
      <WidgetFrame {...base} instance={instance("a", { required: true })} state={{ state: "ready" }} editing onRemove={vi.fn()} />,
    );
    const remove = screen.getByRole("button", { name: /Remove Revenue/ });
    expect(remove).toBeDisabled();
    expect(remove).toHaveAttribute("data-reason", "This widget is required.");
  });

  it("isolates a widget that throws during render", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    function Exploding(): never {
      throw new Error("boom");
    }

    render(
      <>
        <WidgetFrame {...base} state={{ state: "ready" }}>
          <Exploding />
        </WidgetFrame>
        <p>Sibling survived</p>
      </>,
    );

    expect(screen.getByText("This widget stopped working")).toBeInTheDocument();
    // §22.5 — one broken widget must not take the dashboard with it.
    expect(screen.getByText("Sibling survived")).toBeInTheDocument();
    spy.mockRestore();
  });
});

describe("WidgetPicker", () => {
  const entries: WidgetCatalogEntry[] = [
    { definition: definition("kpi.revenue"), title: "Revenue", description: "Invoiced", state: { state: "ready" }, group: "Metrics" },
    {
      definition: definition("panel.flows"),
      title: "Flow status",
      description: "Automation runs",
      state: { state: "entitlement_locked", capability_id: "automation" },
      group: "Panels",
    },
    { definition: definition("list.team"), title: "Team", description: "Members", state: { state: "ready" }, group: "Panels", alreadyAdded: true },
  ];

  it("lists plan-locked widgets rather than hiding them", () => {
    render(<WidgetPicker open onClose={vi.fn()} entries={entries} onAdd={vi.fn()} />);
    // Hiding it makes the plan undiscoverable; offering it would be a dead button.
    expect(screen.getByText("Flow status")).toBeInTheDocument();
    expect(screen.getByText("Plan")).toBeInTheDocument();
  });

  it("refuses to add a locked widget", async () => {
    const onAdd = vi.fn();
    render(<WidgetPicker open onClose={vi.fn()} entries={entries} onAdd={onAdd} />);

    const row = screen.getByText("Flow status").closest("li")!;
    await userEvent.click(within(row).getByRole("button", { name: /^Add/ }));
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("adds an available widget", async () => {
    const onAdd = vi.fn();
    render(<WidgetPicker open onClose={vi.fn()} entries={entries} onAdd={onAdd} />);

    const row = screen.getByText("Revenue").closest("li")!;
    await userEvent.click(within(row).getByRole("button", { name: /^Add/ }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ title: "Revenue" }));
  });

  it("says a widget is already added rather than adding it twice", () => {
    render(<WidgetPicker open onClose={vi.fn()} entries={entries} onAdd={vi.fn()} />);
    const row = screen.getByText("Team").closest("li")!;
    expect(within(row).getByRole("button", { name: /^Added/ })).toBeDisabled();
  });

  it("filters by name", async () => {
    render(<WidgetPicker open onClose={vi.fn()} entries={entries} onAdd={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("Search widgets"), "flow");
    expect(screen.queryByText("Revenue")).not.toBeInTheDocument();
    expect(screen.getByText("Flow status")).toBeInTheDocument();
  });
});

describe("WidgetFrame provider mode", () => {
  const base = {
    instance: instance("a"),
    definition: definition("a"),
    title: "Revenue",
  };

  it("resolves data through the WidgetDataProvider abstraction, never a fetch", async () => {
    const registry = new WidgetDataRegistry();
    const provide = vi.fn(async () => ({
      data: { value: "€248,910" },
      partial: false,
      dependencies: {},
      fetchedAt: "2026-01-01T00:00:00Z",
    }));
    registry.register({ providerId: "test", fetch: provide });

    render(
      <WidgetFrame
        {...base}
        state={{ state: "ready" }}
        registry={registry}
        companyId="company-1"
        renderData={(data) => <p>{(data.data as { value: string } | null)?.value}</p>}
      />,
    );

    await waitFor(() => expect(provide).toHaveBeenCalled());
    expect(screen.getByText("€248,910")).toBeInTheDocument();
  });

  it("shows degraded data and the caveat together", async () => {
    const registry = new WidgetDataRegistry();
    registry.register({
      providerId: "test",
      fetch: async () => ({
        data: { value: "€248,910" },
        partial: true,
        dependencies: { crm: "unavailable" },
        fetchedAt: "2026-01-01T00:00:00Z",
      }),
    });

    render(
      <WidgetFrame
        {...base}
        state={{ state: "ready" }}
        registry={registry}
        companyId="company-1"
        renderData={(data) => <p>{(data.data as { value: string } | null)?.value}</p>}
      />,
    );

    // The figures *and* the reason both show — never hide the caveat (ch. 44).
    await waitFor(() => expect(screen.getByText("€248,910")).toBeInTheDocument());
    expect(screen.getByRole("status")).toHaveTextContent(/crm/i);
  });
});
