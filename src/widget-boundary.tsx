"use client";

/**
 * Widget render boundary — Blueprint ch. 45 "slow or failed widgets cannot block the shell" —
 * SoT §22.5 "Fehler isoliert pro Widget".
 *
 * Every widget renders inside this boundary, and the boundary owns the two failure modes that
 * would otherwise take the whole dashboard down:
 *
 *   - **A render error** (a widget throwing during its `render`) is caught by the shared
 *     `ErrorBoundary` from @ottili/foundation-ui (TASK-0022), which reads the repo's
 *     `describeError` presentation (customer-safe message, never the raw error) and renders the
 *     manifest-declared error surface in place — `error-state` (shared ErrorState) or
 *     `degraded` (degraded frame), and only when the manifest says it may retry does the
 *     widget offer one.
 *   - **A widget that hangs** past a timeout while its data is still pending is *not* left as a
 *     forever-spinning skeleton. The boundary times it out and renders the shared
 *     `FeatureStateView` (TASK-0010) degraded state, which says it is taking longer than
 *     expected without unmounting the siblings around it. When the data finally resolves the
 *     widget recovers to its real content.
 *
 * Because each widget is wrapped in its own boundary instance, a failing or hanging widget can
 * never unmount its neighbours (SoT §22.5 failure isolation). The boundary is deliberately
 * agnostic to dashboard layout and data source — it isolates one widget's render and report.
 *
 * No v1 source maps one-to-one; this is the isolation layer the v1 dashboard port lacked at the
 * renderer level (the existing `WidgetErrorBoundary` in `WidgetFrame.tsx` stays as the frame's
 * own guard; this boundary is the registry-driven renderer's per-widget guard).
 */
import { useEffect, useState, type ReactNode } from "react";

import type { WidgetErrorBehavior } from "@ottili/foundation-contracts/dashboard";
import { ErrorBoundary, useUi } from "@ottili/foundation-ui";
import type { ErrorBoundaryPresentation } from "@ottili/foundation-ui/platform";
import { FeatureStateView } from "@ottili/foundation-ui/states";

export interface WidgetRenderBoundaryProps {
  /** The widget instance id, used in failure/who-degraded reporting. */
  readonly widgetId: string;
  /** True while the widget's render is still waiting on its data. */
  readonly pending: boolean;
  /** The manifest-declared error behavior deciding how a failure presents. */
  readonly errorBehavior: WidgetErrorBehavior;
  /** Milliseconds before a still-pending widget degrades. Default 5_000. */
  readonly timeoutMs?: number;
  /** Re-runs the widget's provider; shown only when the manifest allows a retry. */
  readonly onRetry?: () => void;
  /** The widget body; rendered inside the boundary so a throw is contained. */
  readonly children?: ReactNode;
}

const DEFAULT_RENDER_TIMEOUT_MS = 5_000;

/**
 * Per-widget isolation: ErrorBoundary (render throws) + a pending timeout (degraded fallback),
 * so neither a failing nor a hanging widget can block its siblings.
 */
export function WidgetRenderBoundary({
  widgetId,
  pending,
  errorBehavior,
  timeoutMs = DEFAULT_RENDER_TIMEOUT_MS,
  onRetry,
  children,
}: WidgetRenderBoundaryProps): ReactNode {
  const { translate } = useUi();
  // A still-pending widget degrades after `timeoutMs` instead of spinning forever. When the
  // data finally resolves (`pending` flips false) the timer clears and the widget recovers.
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (!pending) {
      setTimedOut(false);
      return;
    }
    const handle = setTimeout(() => setTimedOut(true), timeoutMs);
    return () => clearTimeout(handle);
  }, [pending, timeoutMs]);

  const retryAction = errorBehavior.retry && onRetry !== undefined ? onRetry : undefined;

  // A throw during render is caught here and rendered in place (never at the page root), so one
  // broken widget cannot unmount the dashboard. The fallback respects the manifest's
  // `errorBehavior`: `error-state` replaces the widget with an ErrorState, `degraded` keeps it
  // on the grid in a degraded frame. Both reuse the shared `FeatureStateView`.
  const renderErrorFallback = (presentation: ErrorBoundaryPresentation): ReactNode => {
    const state =
      errorBehavior.mode === "error-state"
        ? ({ state: "failed", request_id: widgetId, retryable: errorBehavior.retry } as const)
        : ({ state: "degraded", service_id: widgetId, retryable: errorBehavior.retry } as const);
    return (
      <FeatureStateView
        state={state}
        compact
        {...(retryAction !== undefined ? { onRetry: retryAction } : {})}
        title={presentation.presentation.title}
        description={presentation.presentation.description}
      />
    );
  };

  // A widget that blew past its pending timeout shows the shared degraded state and stops being
  // a spinning skeleton — but the shell beside it keeps rendering.
  const content: ReactNode = timedOut ? (
    <FeatureStateView
      state={{ state: "degraded", service_id: widgetId, retryable: errorBehavior.retry }}
      compact
      {...(retryAction !== undefined ? { onRetry: retryAction } : {})}
      title={translate("foundation.dashboard.widget.timeout_title", { widget: widgetId })}
      description={translate("foundation.dashboard.widget.timeout_description")}
    />
  ) : (
    children
  );

  return (
    <ErrorBoundary key={widgetId} fallback={renderErrorFallback}>
      {content}
    </ErrorBoundary>
  );
}
