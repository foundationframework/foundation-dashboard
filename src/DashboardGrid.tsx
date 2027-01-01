"use client";

/**
 * Dashboard grid — Blueprint ch. 44 (grid breakpoints, keyboard reordering) — SoT §22.3.
 *
 * Renders a `DashboardDocument` through the pure engine in `grid.ts`. The engine decides
 * geometry; this file decides pixels and input. Pointer drag and arrow keys both funnel
 * into `moveWidget` (with `moveWidgetByKey` for a single keypress and `resizeWidget` for a
 * resize), so a keyboard user reaches exactly the same layouts as a mouse user — no geometry is
 * re-implemented here.
 *
 * Layout-concept wiring: the grid's breakpoint bins come from the shared framework vocabulary
 * (`@ottili/foundation-ui/breakpoints` `BREAKPOINTS`, the same bounds the TASK-0015 DataGrid and
 * grid-columns primitives are responsive against), not a second set of magic numbers. `compact`
 * is applied on drag-drop so a caller-supplied (or drag-accumulated) layout can never leave a
 * gap; it is a no-op when the engine already compacted, so it costs nothing per move.
 *
 * Ported from Foundation v1 (packages/foundation/dashboard/src/DashboardGrid.tsx); changed: moved
 * off `src/wip/`, wallclock breakpoint thresholds sourced from foundation-ui/breakpoints, drop
 * now explicitly reconciles through `grid.ts` `compact`, and contract types import from the
 * `@ottili/foundation-contracts/dashboard` subpath.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type {
  DashboardBreakpoint,
  DashboardLayout,
  WidgetInstance,
  WidgetPlacement,
} from "@ottili/foundation-contracts/dashboard";
import { BREAKPOINTS } from "@ottili/foundation-ui/breakpoints";

import { columnsFor, compact, moveWidget, moveWidgetByKey, resizeWidget } from "./grid.js";

export interface DashboardGridProps {
  instances: readonly WidgetInstance[];
  layout: DashboardLayout;
  breakpoint: DashboardBreakpoint;
  editing?: boolean;
  onLayoutChange?: (layout: DashboardLayout) => void;
  /** Renders one widget; the caller owns widget content and data. */
  renderWidget: (instance: WidgetInstance, helpers: WidgetRenderHelpers) => ReactNode;
  /** Row height in pixels. */
  rowHeight?: number;
  emptyState?: ReactNode;
}

export interface WidgetRenderHelpers {
  editing: boolean;
  placement: WidgetPlacement;
  onMoveKey: (key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown") => void;
  onResize: (direction: "grow" | "shrink") => void;
  /** Announces the outcome of a keyboard move so it is not silent. */
  announce: (message: string) => void;
}

export function DashboardGrid({
  instances,
  layout,
  breakpoint,
  editing = false,
  onLayoutChange,
  renderWidget,
  rowHeight = 96,
  emptyState,
}: DashboardGridProps) {
  const [announcement, setAnnouncement] = useState("");
  const gridRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    instanceId: string;
    originX: number;
    originY: number;
    startX: number;
    startY: number;
  } | null>(null);
  // The latest working layout for the active breakpoint, so the mouseup handler can reconcile
  // through `compact` even if React state has not flushed yet.
  const placementsRef = useRef<Record<string, WidgetPlacement>>(layout[breakpoint]);

  const columns = columnsFor(breakpoint);
  const placements = layout[breakpoint];
  const visible = useMemo(() => instances.filter((instance) => !instance.hidden), [instances]);

  useEffect(() => {
    placementsRef.current = placements;
  }, [placements]);

  const applyLayout = useCallback(
    (next: Record<string, WidgetPlacement>) => {
      onLayoutChange?.({ ...layout, [breakpoint]: next });
    },
    [layout, breakpoint, onLayoutChange],
  );

  const layoutsEqual = (a: Record<string, WidgetPlacement>, b: Record<string, WidgetPlacement>): boolean => {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
      const pa = a[key];
      const pb = b[key];
      if (!pa || !pb) return false;
      if (pa.x !== pb.x || pa.y !== pb.y || pa.w !== pb.w || pa.h !== pb.h) return false;
    }
    return true;
  };

  const move = useCallback(
    (instanceId: string, key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown") => {
      const result = moveWidgetByKey(placements, instances, instanceId, key, breakpoint);
      if (!result.moved) {
        setAnnouncement("That widget cannot move any further.");
        return;
      }
      applyLayout(result.layout);
      const next = result.layout[instanceId]!;
      setAnnouncement(
        `Moved to column ${next.x + 1}, row ${next.y + 1}` +
          (result.displaced.length > 0 ? `. ${result.displaced.length} widget(s) moved down.` : ""),
      );
    },
    [placements, instances, breakpoint, applyLayout],
  );

  const resize = useCallback(
    (instanceId: string, direction: "grow" | "shrink") => {
      const current = placements[instanceId];
      if (!current) return;
      const delta = direction === "grow" ? 1 : -1;
      const size = { w: Math.max(1, Math.min(columns, current.w + delta)), h: current.h };
      const result = resizeWidget(placements, instances, instanceId, size, breakpoint);
      if (!result.resized) {
        setAnnouncement("That widget cannot be resized.");
        return;
      }
      applyLayout(result.layout);
      setAnnouncement(`Resized to ${size.w} of ${columns} columns.`);
    },
    [placements, instances, breakpoint, columns, applyLayout],
  );

  // Pointer drag. Tracked on the document so a fast drag that leaves the tile still works. Every
  // move funnels through `moveWidget`, and the drop reconciles once more through `grid.ts`'s
  // `compact` so the final arrangement can never have a gap.
  useEffect(() => {
    if (!editing) return;

    const onMove = (event: MouseEvent) => {
      const drag = dragRef.current;
      const grid = gridRef.current;
      if (!drag || !grid) return;
      const cellWidth = grid.clientWidth / columns;
      const deltaX = Math.round((event.clientX - drag.startX) / cellWidth);
      const deltaY = Math.round((event.clientY - drag.startY) / rowHeight);
      if (deltaX === 0 && deltaY === 0) return;

      const pool = placementsRef.current;
      const result = moveWidget(
        pool,
        instances,
        drag.instanceId,
        { x: drag.originX + deltaX, y: drag.originY + deltaY },
        breakpoint,
      );
      if (!result.moved) return;
      placementsRef.current = result.layout;
      applyLayout(result.layout);
    };

    const onUp = () => {
      if (!dragRef.current) return;
      dragRef.current = null;
      document.body.style.userSelect = "";
      // Reconcile the drop through the engine's `compact` (idempotent — a no-op when the moves
      // already left no gaps), so a caller-supplied layout cannot reopen a gap on drop.
      const compacted = compact(placementsRef.current, instances);
      if (!layoutsEqual(compacted, placementsRef.current)) applyLayout(compacted);
      setAnnouncement("Widget dropped.");
    };

    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
    return () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
    };
  }, [editing, instances, breakpoint, columns, rowHeight, applyLayout]);

  const startDrag = useCallback(
    (instanceId: string, event: React.MouseEvent) => {
      const placement = placements[instanceId];
      const instance = instances.find((candidate) => candidate.instanceId === instanceId);
      if (!placement || instance?.locked) return;
      dragRef.current = {
        instanceId,
        originX: placement.x,
        originY: placement.y,
        startX: event.clientX,
        startY: event.clientY,
      };
      document.body.style.userSelect = "none";
    },
    [placements, instances],
  );

  if (visible.length === 0 && emptyState) {
    return <div className="ott-dashboard-grid__empty">{emptyState}</div>;
  }

  return (
    <>
      <div
        ref={gridRef}
        className="ott-dashboard-grid"
        data-editing={editing || undefined}
        data-breakpoint={breakpoint}
        style={{
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
          gridAutoRows: `${rowHeight}px`,
        }}
      >
        {visible.map((instance) => {
          const placement = placements[instance.instanceId];
          if (!placement) return null;
          return (
            <div
              key={instance.instanceId}
              className="ott-dashboard-grid__cell"
              data-instance-id={instance.instanceId}
              style={{
                gridColumn: `${placement.x + 1} / span ${placement.w}`,
                gridRow: `${placement.y + 1} / span ${placement.h}`,
              }}
              onMouseDown={editing ? (event) => startDrag(instance.instanceId, event) : undefined}
            >
              {renderWidget(instance, {
                editing,
                placement,
                onMoveKey: (key) => move(instance.instanceId, key),
                onResize: (direction) => resize(instance.instanceId, direction),
                announce: setAnnouncement,
              })}
            </div>
          );
        })}
      </div>

      {/* Layout changes are invisible without this — a keyboard move would be silent. */}
      <p className="ott-visually-hidden" role="status" aria-live="polite">
        {announcement}
      </p>
    </>
  );
}

/**
 * Maps a viewport width to the grid breakpoint the engine keys its 12/8/4-column layouts on.
 *
 * Thresholds come from the shared framework breakpoint vocabulary (`BREAKPOINTS`), the same
 * bounds the TASK-0015 DataGrid / grid-columns primitives are responsive against: mobile below
 * `md` (768), tablet below `xl` (1280, where the 8-column dashboard grid is still the right
 * reading width), desktop from `xl` up. The two values happen to match v1's historical 768/1280,
 * but they now trace to one source of truth instead of a second set of literals.
 */
export function breakpointForWidth(width: number): DashboardBreakpoint {
  if (width < BREAKPOINTS.md) return "mobile";
  if (width < BREAKPOINTS.xl) return "tablet";
  return "desktop";
}

/** Tracks the current breakpoint. Returns `desktop` during SSR, where there is no window. */
export function useDashboardBreakpoint(): DashboardBreakpoint {
  const [breakpoint, setBreakpoint] = useState<DashboardBreakpoint>("desktop");

  useEffect(() => {
    const update = () => setBreakpoint(breakpointForWidth(window.innerWidth));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  return breakpoint;
}
