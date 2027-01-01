/**
 * Dashboard grid engine — SoT §22.3.
 *
 *   12 columns desktop · 8 tablet · 4 mobile, with per-breakpoint layouts,
 *   drag, resize, keyboard move, collision handling, min/max size,
 *   locked and required widgets, and a responsive fallback.
 *
 * Pure functions over placements. Keeping the geometry out of the drag handler is what
 * makes keyboard move (SoT §22.3, §14.17 "accessible Drag-and-drop Alternative") possible
 * at all: the same `moveWidget` serves a pointer drag and an arrow key.
 *
 * Ported from Foundation v1 (packages/foundation/dashboard/src/grid.ts) unchanged.
 */
import type {
  DashboardBreakpoint,
  DashboardLayout,
  WidgetInstance,
  WidgetPlacement,
  WidgetSize,
} from "@ottili/foundation-contracts/dashboard";
import { DASHBOARD_GRID_COLUMNS } from "@ottili/foundation-contracts/dashboard";

export function columnsFor(breakpoint: DashboardBreakpoint): number {
  return DASHBOARD_GRID_COLUMNS[breakpoint];
}

export function overlaps(a: WidgetPlacement, b: WidgetPlacement): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Clamps a placement inside the grid. Width is capped at the column count. */
export function clampToGrid(placement: WidgetPlacement, columns: number): WidgetPlacement {
  const w = Math.max(1, Math.min(placement.w, columns));
  const x = Math.max(0, Math.min(placement.x, columns - w));
  return { ...placement, x, w, y: Math.max(0, placement.y) };
}

export interface MoveResult {
  layout: Record<string, WidgetPlacement>;
  /** False when the move was refused (locked widget, or no legal position). */
  moved: boolean;
  /** Instances that were pushed down to make room. */
  displaced: readonly string[];
}

/**
 * Moves one widget and resolves collisions by pushing others down.
 *
 * Downward push rather than swap: a swap silently rearranges a dashboard the user spent
 * time laying out, whereas pushing preserves relative order and is easy to undo.
 */
export function moveWidget(
  layout: Readonly<Record<string, WidgetPlacement>>,
  instances: readonly WidgetInstance[],
  instanceId: string,
  target: { x: number; y: number },
  breakpoint: DashboardBreakpoint,
): MoveResult {
  const instance = instances.find((candidate) => candidate.instanceId === instanceId);
  const current = layout[instanceId];
  if (!instance || !current) return { layout: { ...layout }, moved: false, displaced: [] };
  if (instance.locked) return { layout: { ...layout }, moved: false, displaced: [] };

  const columns = columnsFor(breakpoint);
  const next = clampToGrid({ ...current, x: target.x, y: target.y }, columns);
  if (next.x === current.x && next.y === current.y) {
    return { layout: { ...layout }, moved: false, displaced: [] };
  }

  const working: Record<string, WidgetPlacement> = { ...layout, [instanceId]: next };
  const displaced = resolveCollisions(working, instances, instanceId);

  return { layout: compact(working, instances), moved: true, displaced };
}

export interface ResizeResult {
  layout: Record<string, WidgetPlacement>;
  resized: boolean;
}

export function resizeWidget(
  layout: Readonly<Record<string, WidgetPlacement>>,
  instances: readonly WidgetInstance[],
  instanceId: string,
  size: WidgetSize,
  breakpoint: DashboardBreakpoint,
  supportedSizes?: readonly WidgetSize[],
): ResizeResult {
  const instance = instances.find((candidate) => candidate.instanceId === instanceId);
  const current = layout[instanceId];
  if (!instance || !current || instance.locked) return { layout: { ...layout }, resized: false };

  // A widget declares which footprints it can render; anything else would break its
  // internal layout, so an unsupported size is refused rather than approximated.
  if (supportedSizes && !supportedSizes.some((candidate) => candidate.w === size.w && candidate.h === size.h)) {
    return { layout: { ...layout }, resized: false };
  }

  const columns = columnsFor(breakpoint);
  const next = clampToGrid({ ...current, w: size.w, h: size.h }, columns);
  const working: Record<string, WidgetPlacement> = { ...layout, [instanceId]: next };
  resolveCollisions(working, instances, instanceId);

  return { layout: compact(working, instances), resized: true };
}

/** Pushes every widget colliding with `movedId` downward, transitively. */
function resolveCollisions(
  layout: Record<string, WidgetPlacement>,
  instances: readonly WidgetInstance[],
  movedId: string,
): string[] {
  const displaced: string[] = [];
  const queue = [movedId];
  // Bounded so a pathological layout cannot spin forever.
  let guard = instances.length * instances.length + 16;

  while (queue.length > 0 && guard-- > 0) {
    const currentId = queue.shift()!;
    const current = layout[currentId];
    if (!current) continue;

    for (const instance of instances) {
      if (instance.instanceId === currentId || instance.hidden) continue;
      const other = layout[instance.instanceId];
      if (!other || !overlaps(current, other)) continue;

      // A locked widget does not move; the mover is pushed below it instead.
      if (instance.locked) {
        layout[currentId] = { ...current, y: other.y + other.h };
        queue.push(currentId);
        break;
      }

      layout[instance.instanceId] = { ...other, y: current.y + current.h };
      if (!displaced.includes(instance.instanceId)) displaced.push(instance.instanceId);
      queue.push(instance.instanceId);
    }
  }

  return displaced;
}

/** Removes vertical gaps by floating every widget up as far as it will go. */
export function compact(
  layout: Readonly<Record<string, WidgetPlacement>>,
  instances: readonly WidgetInstance[],
): Record<string, WidgetPlacement> {
  const visible = instances.filter((instance) => !instance.hidden && layout[instance.instanceId]);
  const ordered = [...visible].sort((a, b) => {
    const pa = layout[a.instanceId]!;
    const pb = layout[b.instanceId]!;
    return pa.y - pb.y || pa.x - pb.x;
  });

  const result: Record<string, WidgetPlacement> = {};
  for (const instance of ordered) {
    const placement = layout[instance.instanceId]!;
    let y = placement.y;
    while (y > 0) {
      const candidate = { ...placement, y: y - 1 };
      const collides = Object.values(result).some((other) => overlaps(candidate, other));
      if (collides) break;
      y -= 1;
    }
    result[instance.instanceId] = { ...placement, y };
  }

  // Hidden widgets keep their stored placement so unhiding restores where they were.
  for (const [id, placement] of Object.entries(layout)) {
    if (!(id in result)) result[id] = placement;
  }
  return result;
}

/**
 * SoT §22.3 "Responsive Fallback" — derives a layout for a narrower breakpoint from the
 * desktop one when none was explicitly saved.
 *
 * Widgets are stacked in reading order rather than proportionally scaled: a 3-of-12 widget
 * squeezed into 4 columns becomes 1 column wide and unreadable, so on mobile everything
 * goes full width in the order it appeared.
 */
export function deriveResponsiveLayout(
  desktop: Readonly<Record<string, WidgetPlacement>>,
  instances: readonly WidgetInstance[],
  breakpoint: DashboardBreakpoint,
): Record<string, WidgetPlacement> {
  const columns = columnsFor(breakpoint);
  const visible = instances.filter((instance) => !instance.hidden && desktop[instance.instanceId]);

  const ordered = [...visible].sort((a, b) => {
    const pa = desktop[a.instanceId]!;
    const pb = desktop[b.instanceId]!;
    return pa.y - pb.y || pa.x - pb.x;
  });

  const result: Record<string, WidgetPlacement> = {};
  let y = 0;

  for (const instance of ordered) {
    const placement = desktop[instance.instanceId]!;
    if (breakpoint === "mobile") {
      result[instance.instanceId] = { x: 0, y, w: columns, h: placement.h };
      y += placement.h;
      continue;
    }
    // Tablet keeps proportion where it still reads, floored at half the grid.
    const w = Math.max(Math.ceil(columns / 2), Math.min(columns, Math.round((placement.w / 12) * columns)));
    result[instance.instanceId] = { x: 0, y, w, h: placement.h };
    y += placement.h;
  }

  return result;
}

/** Keyboard move: one grid cell per arrow press (SoT §22.3 "Keyboard Move"). */
export function moveWidgetByKey(
  layout: Readonly<Record<string, WidgetPlacement>>,
  instances: readonly WidgetInstance[],
  instanceId: string,
  key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown",
  breakpoint: DashboardBreakpoint,
): MoveResult {
  const current = layout[instanceId];
  if (!current) return { layout: { ...layout }, moved: false, displaced: [] };

  const delta = {
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
  }[key];

  return moveWidget(
    layout,
    instances,
    instanceId,
    { x: current.x + delta.x, y: current.y + delta.y },
    breakpoint,
  );
}

/** Finds the first free position for a newly added widget. */
export function findFreePosition(
  layout: Readonly<Record<string, WidgetPlacement>>,
  instances: readonly WidgetInstance[],
  size: WidgetSize,
  breakpoint: DashboardBreakpoint,
): WidgetPlacement {
  const columns = columnsFor(breakpoint);
  const w = Math.min(size.w, columns);
  const occupied = instances
    .filter((instance) => !instance.hidden && layout[instance.instanceId])
    .map((instance) => layout[instance.instanceId]!);

  for (let y = 0; y < 200; y += 1) {
    for (let x = 0; x + w <= columns; x += 1) {
      const candidate = { x, y, w, h: size.h };
      if (!occupied.some((other) => overlaps(candidate, other))) return candidate;
    }
  }
  // Fall back to the bottom rather than failing to add the widget at all.
  const maxY = occupied.reduce((max, placement) => Math.max(max, placement.y + placement.h), 0);
  return { x: 0, y: maxY, w, h: size.h };
}

/** SoT §22.3 — a required widget cannot be removed; a locked one cannot be moved. */
export function canRemove(instance: WidgetInstance): boolean {
  return !instance.required;
}

export function emptyLayout(): DashboardLayout {
  return { desktop: {}, tablet: {}, mobile: {} };
}
