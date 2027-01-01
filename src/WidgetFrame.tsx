"use client";

/**
 * Widget frame — Blueprint ch. 44 (degraded widgets, no direct product-database queries) — SoT §22.4, §22.5.
 *
 * Every widget renders inside this frame, and the frame owns the states. A widget that
 * failed must not take the dashboard down with it (§22.5 "Fehler isoliert pro Widget"), so
 * the error is caught here and shown in place, with the rest of the grid untouched.
 *
 * Gates first (SoT §22.4): the caller resolves the widget's access gate (`permission_denied`,
 * `entitlement_locked`, `degraded`, …) to a `FeatureState` from `@ottili/foundation-contracts/renderer`.
 * The frame renders that state through the shared `FeatureStateView`, so the whole chapter-36
 * catalogue gets its presentation from one place — and a widget the actor may not see never runs
 * its data provider.
 *
 * Data path (ch. 44 "does not query product databases directly"): when a `registry` and
 * `companyId` are supplied, the frame resolves the widget's data exclusively through the
 * `WidgetDataProvider` abstraction in `providers.ts` (`useWidgetData` → `WidgetDataRegistry.load`);
 * the frame never issues a network fetch of its own. Partial/unhealthy data renders as a
 * "degraded" frame that shows the data *and* the caveat (via `describeDataHealth`), and a missing
 * provider is a configuration error rather than a fetch error. Without a registry the frame stays
 * presentational, driven by the caller's `status`/`error` props.
 *
 * Ported from Foundation v1 (packages/foundation/dashboard/src/WidgetFrame.tsx); changed: moved
 * off `src/wip/`, added provider-mode data resolution and the degraded frame, and contract types
 * import from the `@ottili/foundation-contracts/dashboard`/`/renderer` subpaths. The gate and
 * state surface were re-based onto this repo's sixteen-state `FeatureState` and the
 * `foundation-ui` `FeatureStateView`/`ErrorState`/`EmptyState`/`Skeleton`/`Spinner`/`IconButton`
 * primitives (v1's eight-state gate union and raw `<button>`s are gone).
 */
import { Component, createElement, type ErrorInfo, type ReactNode } from "react";

import type {
  OttiliWidgetDefinition,
  WidgetData,
  WidgetInstance,
} from "@ottili/foundation-contracts/dashboard";
import {
  allowsMutation,
  allowsRetry,
  type FeatureState,
} from "@ottili/foundation-contracts/renderer";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  FeatureStateView,
  HeadingLevel,
  Skeleton,
  Spinner,
  useHeadingLevel,
} from "@ottili/foundation-ui";

import type { WidgetDataRegistry } from "./providers.js";
import { useWidgetData, widgetStatusFromData } from "./widget-data.js";

export type WidgetStatus = "ready" | "loading" | "empty" | "error" | "degraded";

export interface WidgetFrameDataHelpers {
  /** Re-queries the widget's provider through the registry (respects its refresh policy). */
  reload: () => void;
}

export interface WidgetFrameProps {
  instance: WidgetInstance;
  definition: OttiliWidgetDefinition;
  title: string;
  description?: string;
  /** Resolved gate for this widget — permission, plan, policy, service health (SoT §13.1, ch. 36). */
  state: FeatureState;
  /** Presentational status, used only when no `registry` is supplied. */
  status?: WidgetStatus;
  error?: { message: string; supportId?: string } | null;
  emptyMessage?: string;
  /** Set while a refresh is in flight but stale content is still on screen. */
  refreshing?: boolean;
  lastUpdatedLabel?: string;
  onRefresh?: () => void;
  onUpgrade?: () => void;
  onRequestAccess?: () => void;
  /** Deep link into the owning product (SoT §22.4 "Drill-down"). */
  href?: string;
  editing?: boolean;
  onRemove?: () => void;
  onConfigure?: () => void;
  onMoveKey?: (key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown") => void;
  onResize?: (direction: "grow" | "shrink") => void;
  /** Presentational mode content (used when no `registry` is supplied). */
  children?: ReactNode;
  /**
   * Provider mode: resolve this widget's data through the `WidgetDataProvider` abstraction
   * (never a direct fetch). When supplied, `status`/`error`/`refreshing` are derived from the
   * registry and `renderData` renders the loaded data.
   */
  registry?: WidgetDataRegistry;
  companyId?: string;
  /** Provider-mode renderer for the loaded `WidgetData`. */
  renderData?: (data: WidgetData, helpers: WidgetFrameDataHelpers) => ReactNode;
}

export function WidgetFrame({
  instance,
  definition,
  title,
  description,
  state,
  status = "ready",
  error = null,
  emptyMessage,
  refreshing = false,
  lastUpdatedLabel,
  onRefresh,
  onUpgrade,
  onRequestAccess,
  href,
  editing = false,
  onRemove,
  onConfigure,
  onMoveKey,
  onResize,
  children,
  registry,
  companyId,
  renderData,
}: WidgetFrameProps) {
  // A widget opens its own section, so its title heading level must come from the context a
  // page put it in rather than a hardcoded level (theme.ts `useHeadingLevel` — baking in `h3`
  // produced the h1->h3 skip the dashboard page found). The body pushes one deeper.
  const headingLevel = useHeadingLevel();
  const TitleTag = `h${headingLevel}` as const;

  // A gate that is not `ready` resolves the frame: the actor may not run the widget at all, but
  // a read-only surface still shows its content behind a notice. Only a `ready` gate lets the
  // data provider run (SoT §22.4 "the gate is checked before the content renders").
  const gated = state.state !== "ready";

  // Provider mode: resolve solely through the WidgetDataProvider abstraction, and never run it
  // behind a blocking gate.
  const derivingData = !gated && registry !== undefined;
  const { state: dataState, reload } = useWidgetData(
    derivingData ? registry : undefined,
    definition,
    instance,
    companyId,
  );

  let effectiveStatus = status;
  let effectiveError = error;
  let degradedReason: string | null = null;
  let effectiveRefreshing = refreshing;
  if (derivingData) {
    const mapped = widgetStatusFromData(dataState);
    effectiveStatus = mapped.status;
    effectiveError = mapped.error ?? null;
    degradedReason = mapped.degradedReason;
    if (dataState.status === "ready") {
      effectiveRefreshing = dataState.stale;
    }
  }

  const contentNode: ReactNode =
    derivingData && dataState.status === "ready"
      ? renderData?.(dataState.data, { reload })
      : children;

  const gateHandlers = {
    ...(allowsRetry(state) && onRefresh ? { onRetry: onRefresh } : {}),
    ...(state.state === "entitlement_locked" && onUpgrade ? { onUpgrade } : {}),
    ...(state.state === "permission_denied" && onRequestAccess ? { onRequestAccess } : {}),
  } as const;

  return (
    <section
      className="ott-widget"
      data-widget={definition.widgetId}
      data-editing={editing || undefined}
      data-locked={instance.locked || undefined}
      data-status={gated ? state.state : effectiveStatus}
      aria-label={title}
      // In edit mode the whole tile is the drag/move target, so it must be focusable and
      // driveable from the keyboard (SoT §22.3 "Keyboard Move").
      tabIndex={editing ? 0 : undefined}
      role={editing ? "group" : undefined}
      onKeyDown={
        editing && onMoveKey
          ? (event) => {
              if (event.key.startsWith("Arrow")) {
                if (event.shiftKey && onResize) {
                  event.preventDefault();
                  onResize(event.key === "ArrowRight" || event.key === "ArrowDown" ? "grow" : "shrink");
                  return;
                }
                event.preventDefault();
                onMoveKey(event.key as "ArrowLeft");
              }
            }
          : undefined
      }
    >
      <header className="ott-widget__header">
        <div className="ott-widget__heading">
          {createElement(
            TitleTag,
            { className: "ott-widget__title" },
            href && !editing && !gated ? (
              <a className="ott-widget__link" href={href}>
                {title}
              </a>
            ) : (
              title
            ),
          )}
          {description ? <p className="ott-widget__description">{description}</p> : null}
        </div>

        <div className="ott-widget__actions">
          {effectiveRefreshing ? <Spinner size="sm" labelKey="Refreshing" /> : null}
          {instance.locked && editing ? (
            <Badge intent="neutral">Locked</Badge>
          ) : null}
          {editing ? (
            <>
              {onConfigure ? (
                <Button size="sm" variant="ghost" onClick={onConfigure}>
                  Configure {title}
                </Button>
              ) : null}
              {onRemove ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={onRemove}
                  // A required widget cannot be removed; saying so beats a dead button (SoT §22.4).
                  {...(instance.required
                    ? {
                        disabled: true,
                        attributes: { "data-reason": "This widget is required." },
                      }
                    : {})}
                >
                  Remove {title}
                </Button>
              ) : null}
            </>
          ) : onRefresh && !gated ? (
            <Button size="sm" variant="ghost" onClick={onRefresh}>
              Refresh {title}
            </Button>
          ) : null}
        </div>
      </header>

      <HeadingLevel>
      <div className="ott-widget__body">
        {/* Gate first: FeatureStateView renders a blocking state as its panel and `read_only`
            as a notice around the content — it never runs the data below a gate. */}
        {gated ? (
          <FeatureStateView state={state} compact {...gateHandlers}>
            {contentNode}
          </FeatureStateView>
        ) : (
          <WidgetBody
            status={effectiveStatus}
            {...(effectiveError ? { error: effectiveError } : {})}
            {...(emptyMessage !== undefined ? { emptyMessage } : {})}
            {...(degradedReason !== null ? { degradedReason } : {})}
            title={title}
            {...(derivingData || onRefresh ? { onRefresh: derivingData ? reload : onRefresh } : {})}
          >
            {contentNode}
          </WidgetBody>
        )}
      </div>
      </HeadingLevel>

      {lastUpdatedLabel && effectiveStatus === "ready" ? (
        <footer className="ott-widget__footer">{lastUpdatedLabel}</footer>
      ) : null}
    </section>
  );
}

function WidgetBody({
  status,
  error,
  emptyMessage,
  degradedReason,
  title,
  onRefresh,
  children,
}: {
  status: WidgetStatus;
  error?: { message: string; supportId?: string } | null;
  emptyMessage?: string;
  degradedReason?: string | null;
  title: string;
  onRefresh?: () => void;
  children?: ReactNode;
}) {
  if (status === "loading") {
    return (
      <div className="ott-widget__loading" aria-busy="true" aria-label={`Loading ${title}`}>
        <Skeleton lines={3} variant="text" />
      </div>
    );
  }

  if (status === "error") {
    return (
      <ErrorState
        compact
        title="This widget could not load"
        description={error?.message ?? "Something went wrong."}
        {...(error?.supportId ? { supportId: error.supportId } : {})}
        {...(onRefresh ? { onRetry: onRefresh } : {})}
      />
    );
  }

  if (status === "empty") {
    return <EmptyState compact title={emptyMessage ?? "Nothing to show yet"} />;
  }

  // Degraded data (ch. 44): show the figures *and* say what is missing — never hide the caveat.
  if (status === "degraded") {
    return (
      <div className="ott-widget__degraded">
        {children}
        <p className="ott-widget__degraded-note" role="status">
          {degradedReason ?? "Some figures are incomplete."}
        </p>
      </div>
    );
  }

  return <WidgetErrorBoundary title={title}>{children}</WidgetErrorBoundary>;
}

interface BoundaryState {
  failed: boolean;
  message: string;
}

/**
 * SoT §22.5 — failure isolation. Without this, one widget throwing during render unmounts
 * the entire dashboard tree, which is exactly the "one broken card kills the page"
 * behaviour the legacy dashboard had.
 */
export class WidgetErrorBoundary extends Component<{ title: string; children?: ReactNode }, BoundaryState> {
  override state: BoundaryState = { failed: false, message: "" };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { failed: true, message: error instanceof Error ? error.message : "Unknown error" };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Logged, not swallowed: the customer sees a safe message, the console keeps the cause.
    console.error(`[foundation] widget "${this.props.title}" failed to render`, error, info.componentStack);
  }

  override render(): ReactNode {
    if (this.state.failed) {
      return (
        <ErrorState
          compact
          title="This widget stopped working"
          description="The rest of your dashboard is unaffected."
          onRetry={() => this.setState({ failed: false, message: "" })}
        />
      );
    }
    return this.props.children;
  }
}
