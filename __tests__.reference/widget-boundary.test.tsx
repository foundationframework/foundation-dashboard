/**
 * Widget render boundary — Blueprint ch. 45 "slow or failed widgets cannot block the shell"
 * (SoT §22.5 failure isolation per widget).
 *
 * The boundary is the per-widget isolation point of the registry-driven renderer: a render
 * throw is caught by the shared ErrorBoundary (TASK-0022) and a widget whose data stays
 * pending past its timeout degrades via the shared FeatureStateView (TASK-0010) instead of
 * spinning forever. Both failures stay inside their own widget and cannot unmount siblings.
 */
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { WidgetErrorBehavior } from "@ottili/foundation-contracts/dashboard";

import { WidgetRenderBoundary } from '@ottili/foundation-dashboard/widget-boundary';

const DEGRADED: WidgetErrorBehavior = { mode: "degraded", retry: true };
const ERROR_STATE: WidgetErrorBehavior = { mode: "error-state", retry: true };

describe("WidgetRenderBoundary", () => {
  it("renders a non-pending widget's children directly", () => {
    render(
      <WidgetRenderBoundary widgetId="a" pending={false} errorBehavior={DEGRADED}>
        <div>content</div>
      </WidgetRenderBoundary>,
    );
    expect(screen.getByText("content")).toBeInTheDocument();
    expect(screen.queryByText(/taking longer than expected/i)).not.toBeInTheDocument();
  });

  it("degrades a widget that stays pending past its timeout", () => {
    vi.useFakeTimers();
    try {
      render(
        <WidgetRenderBoundary widgetId="slow" pending={true} errorBehavior={DEGRADED} timeoutMs={100}>
          <div>content</div>
        </WidgetRenderBoundary>,
      );
      // Before the timeout: still the widget body.
      expect(screen.getByText("content")).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(screen.getByText(/slow is taking longer than expected/i)).toBeInTheDocument();
      expect(screen.getByText(/rest of your dashboard is unaffected/i)).toBeInTheDocument();
      expect(screen.queryByText("content")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("recovers to real content when a hung widget's data finally resolves", () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(
        <WidgetRenderBoundary widgetId="slow" pending={true} errorBehavior={DEGRADED} timeoutMs={100}>
          <div>loading...</div>
        </WidgetRenderBoundary>,
      );
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(screen.getByText(/slow is taking longer than expected/i)).toBeInTheDocument();

      // Data arrives: pending flips false and the boundary falls back to real content.
      rerender(
        <WidgetRenderBoundary widgetId="slow" pending={false} errorBehavior={DEGRADED} timeoutMs={100}>
          <div>loaded</div>
        </WidgetRenderBoundary>,
      );
      expect(screen.getByText("loaded")).toBeInTheDocument();
      expect(screen.queryByText(/taking longer than expected/i)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("offers no retry while the widget is still pending inside its timeout", () => {
    render(
      <WidgetRenderBoundary widgetId="a" pending={true} errorBehavior={DEGRADED} timeoutMs={50} onRetry={vi.fn()}>
        <div>content</div>
      </WidgetRenderBoundary>,
    );
    // The widget is still pending inside its timeout — nothing to click yet.
    expect(screen.queryByRole("button", { name: /retry/i })).not.toBeInTheDocument();
  });

  it("renders the error-state surface for a render throw in error-state mode", () => {
    function Bomb(): null {
      throw new Error("boom");
    }
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      render(
        <WidgetRenderBoundary
          widgetId="b"
          pending={false}
          errorBehavior={ERROR_STATE}
          onRetry={vi.fn()}
        >
          <div>not shown</div>
          <Bomb />
        </WidgetRenderBoundary>,
      );
      // ErrorBoundary fallback surface is the customer-safe ErrorState (error-state mode).
      expect(screen.queryByText("not shown")).not.toBeInTheDocument();
      expect(screen.getAllByText(/something went wrong/i).length).toBeGreaterThan(0);
    } finally {
      consoleError.mockRestore();
    }
  });

  it("keeps siblings mounted — the boundary never unmounts what is outside it", () => {
    vi.useFakeTimers();
    try {
      render(
        <div>
          <WidgetRenderBoundary widgetId="slow" pending={true} errorBehavior={DEGRADED} timeoutMs={50}>
            <div>slow body</div>
          </WidgetRenderBoundary>
          <div data-testid="sibling">sibling still here</div>
        </div>,
      );
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(screen.getByText(/slow is taking longer than expected/i)).toBeInTheDocument();
      expect(screen.getByTestId("sibling")).toHaveTextContent("sibling still here");
    } finally {
      vi.useRealTimers();
    }
  });
});
