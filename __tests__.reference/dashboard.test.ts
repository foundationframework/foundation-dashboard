import { describe, expect, it } from "vitest";

import type { WidgetInstance, WidgetPlacement } from "@ottili/foundation-contracts/dashboard";

import {
  canRemove,
  clampToGrid,
  columnsFor,
  compact,
  deriveResponsiveLayout,
  findFreePosition,
  moveWidget,
  moveWidgetByKey,
  overlaps,
  resizeWidget,
} from "@ottili/foundation-dashboard/grid";
import { importLegacyDashboard, previewImport } from "@ottili/foundation-dashboard/legacy-import";

function instance(id: string, overrides: Partial<WidgetInstance> = {}): WidgetInstance {
  return {
    instanceId: id,
    widgetId: `hq.${id}`,
    configuration: {},
    hidden: false,
    locked: false,
    required: false,
    ...overrides,
  };
}

const place = (x: number, y: number, w: number, h: number): WidgetPlacement => ({ x, y, w, h });

describe("grid geometry (SoT §22.3)", () => {
  it("uses 12/8/4 columns", () => {
    expect(columnsFor("desktop")).toBe(12);
    expect(columnsFor("tablet")).toBe(8);
    expect(columnsFor("mobile")).toBe(4);
  });

  it("detects overlap correctly, including edge adjacency", () => {
    expect(overlaps(place(0, 0, 6, 2), place(3, 1, 6, 2))).toBe(true);
    // Touching edges are not overlapping.
    expect(overlaps(place(0, 0, 6, 2), place(6, 0, 6, 2))).toBe(false);
    expect(overlaps(place(0, 0, 6, 2), place(0, 2, 6, 2))).toBe(false);
  });

  it("clamps a placement inside the grid", () => {
    expect(clampToGrid(place(10, 0, 6, 2), 12)).toMatchObject({ x: 6, w: 6 });
    expect(clampToGrid(place(0, 0, 20, 2), 12)).toMatchObject({ x: 0, w: 12 });
    expect(clampToGrid(place(-3, -1, 4, 2), 12)).toMatchObject({ x: 0, y: 0 });
  });
});

describe("moveWidget", () => {
  const instances = [instance("a"), instance("b")];
  const layout = { a: place(0, 0, 6, 2), b: place(6, 0, 6, 2) };

  it("moves a widget to a free position", () => {
    const result = moveWidget(layout, instances, "a", { x: 0, y: 2 }, "desktop");
    expect(result.moved).toBe(true);
    // Compaction floats it back up since nothing is above it.
    expect(result.layout.a).toMatchObject({ x: 0, y: 0 });
  });

  it("pushes a colliding widget down rather than swapping", () => {
    // Swapping silently rearranges a layout the user built; pushing preserves order.
    const result = moveWidget(layout, instances, "a", { x: 6, y: 0 }, "desktop");
    expect(result.moved).toBe(true);
    expect(result.displaced).toContain("b");
    expect(result.layout.b!.y).toBeGreaterThanOrEqual(result.layout.a!.y);
  });

  it("refuses to move a locked widget", () => {
    const locked = [instance("a", { locked: true }), instance("b")];
    const result = moveWidget(layout, locked, "a", { x: 6, y: 0 }, "desktop");
    expect(result.moved).toBe(false);
    expect(result.layout).toEqual(layout);
  });

  it("pushes the mover below a locked obstacle instead of displacing it", () => {
    const withLocked = [instance("a"), instance("b", { locked: true })];
    const result = moveWidget(withLocked ? layout : layout, withLocked, "a", { x: 6, y: 0 }, "desktop");
    expect(result.displaced).not.toContain("b");
    expect(result.layout.b).toEqual(layout.b);
  });

  it("is a no-op when the target equals the current position", () => {
    expect(moveWidget(layout, instances, "a", { x: 0, y: 0 }, "desktop").moved).toBe(false);
  });

  it("ignores an unknown instance", () => {
    expect(moveWidget(layout, instances, "ghost", { x: 0, y: 3 }, "desktop").moved).toBe(false);
  });

  it("clamps a move past the right edge", () => {
    const result = moveWidget(layout, instances, "a", { x: 99, y: 0 }, "desktop");
    expect(result.layout.a!.x).toBe(6);
  });
});

describe("resizeWidget", () => {
  const instances = [instance("a"), instance("b")];
  const layout = { a: place(0, 0, 6, 2), b: place(6, 0, 6, 2) };

  it("resizes and reflows neighbours", () => {
    const result = resizeWidget(layout, instances, "a", { w: 12, h: 2 }, "desktop");
    expect(result.resized).toBe(true);
    expect(result.layout.a!.w).toBe(12);
    expect(result.layout.b!.y).toBeGreaterThan(0);
  });

  it("refuses a size the widget does not support", () => {
    // An unsupported footprint would break the widget's internal layout.
    const result = resizeWidget(layout, instances, "a", { w: 5, h: 1 }, "desktop", [
      { w: 6, h: 2 },
      { w: 12, h: 2 },
    ]);
    expect(result.resized).toBe(false);
  });

  it("accepts a declared supported size", () => {
    const result = resizeWidget(layout, instances, "a", { w: 12, h: 2 }, "desktop", [{ w: 12, h: 2 }]);
    expect(result.resized).toBe(true);
  });

  it("refuses to resize a locked widget", () => {
    const locked = [instance("a", { locked: true }), instance("b")];
    expect(resizeWidget(layout, locked, "a", { w: 12, h: 2 }, "desktop").resized).toBe(false);
  });
});

describe("compaction", () => {
  it("floats widgets up to close gaps", () => {
    const instances = [instance("a")];
    const compacted = compact({ a: place(0, 5, 6, 2) }, instances);
    expect(compacted.a).toMatchObject({ y: 0 });
  });

  it("does not float a widget through another", () => {
    const instances = [instance("a"), instance("b")];
    const compacted = compact({ a: place(0, 0, 6, 2), b: place(0, 4, 6, 2) }, instances);
    expect(compacted.a!.y).toBe(0);
    expect(compacted.b!.y).toBe(2);
  });

  it("preserves a hidden widget's stored placement so unhiding restores it", () => {
    const instances = [instance("a"), instance("b", { hidden: true })];
    const compacted = compact({ a: place(0, 0, 6, 2), b: place(6, 4, 6, 2) }, instances);
    expect(compacted.b).toEqual(place(6, 4, 6, 2));
  });
});

describe("responsive fallback (SoT §22.3)", () => {
  const instances = [instance("a"), instance("b"), instance("c")];
  const desktop = { a: place(0, 0, 3, 2), b: place(3, 0, 6, 2), c: place(0, 2, 12, 3) };

  it("stacks everything full width on mobile", () => {
    // A 3-of-12 widget squeezed into 4 columns would be 1 column wide and unreadable.
    const mobile = deriveResponsiveLayout(desktop, instances, "mobile");
    expect(Object.values(mobile).every((placement) => placement.w === 4 && placement.x === 0)).toBe(true);
  });

  it("stacks without overlap on mobile", () => {
    const mobile = deriveResponsiveLayout(desktop, instances, "mobile");
    const sorted = Object.values(mobile).sort((x, y) => x.y - y.y);
    for (let i = 1; i < sorted.length; i += 1) {
      expect(sorted[i]!.y).toBeGreaterThanOrEqual(sorted[i - 1]!.y + sorted[i - 1]!.h);
    }
  });

  it("keeps proportion on tablet but never narrower than half the grid", () => {
    const tablet = deriveResponsiveLayout(desktop, instances, "tablet");
    for (const placement of Object.values(tablet)) {
      expect(placement.w).toBeGreaterThanOrEqual(4);
      expect(placement.w).toBeLessThanOrEqual(8);
    }
  });

  it("preserves reading order from the desktop layout", () => {
    const mobile = deriveResponsiveLayout(desktop, instances, "mobile");
    expect(mobile.a!.y).toBeLessThan(mobile.b!.y);
    expect(mobile.b!.y).toBeLessThan(mobile.c!.y);
  });

  it("skips hidden widgets", () => {
    const withHidden = [instance("a"), instance("b", { hidden: true })];
    const mobile = deriveResponsiveLayout(desktop, withHidden, "mobile");
    expect(mobile.b).toBeUndefined();
  });
});

describe("keyboard move (SoT §22.3, §14.17)", () => {
  const instances = [instance("a")];
  const layout = { a: place(4, 4, 4, 2) };

  it("moves one cell per arrow key", () => {
    expect(moveWidgetByKey(layout, instances, "a", "ArrowRight", "desktop").layout.a!.x).toBe(5);
    expect(moveWidgetByKey(layout, instances, "a", "ArrowLeft", "desktop").layout.a!.x).toBe(3);
  });

  it("shares the same collision handling as a pointer drag", () => {
    const two = [instance("a"), instance("b")];
    const twoLayout = { a: place(0, 0, 6, 2), b: place(6, 0, 6, 2) };
    const result = moveWidgetByKey(twoLayout, two, "a", "ArrowRight", "desktop");
    expect(result.moved).toBe(true);
  });

  it("cannot move a locked widget by keyboard either", () => {
    const locked = [instance("a", { locked: true })];
    expect(moveWidgetByKey(layout, locked, "a", "ArrowRight", "desktop").moved).toBe(false);
  });
});

describe("adding widgets", () => {
  it("finds the first free slot", () => {
    const instances = [instance("a")];
    const layout = { a: place(0, 0, 6, 2) };
    expect(findFreePosition(layout, instances, { w: 6, h: 2 }, "desktop")).toEqual(place(6, 0, 6, 2));
  });

  it("wraps to the next row when the current one is full", () => {
    const instances = [instance("a"), instance("b")];
    const layout = { a: place(0, 0, 6, 2), b: place(6, 0, 6, 2) };
    expect(findFreePosition(layout, instances, { w: 6, h: 2 }, "desktop").y).toBe(2);
  });

  it("caps width at the breakpoint's column count", () => {
    expect(findFreePosition({}, [], { w: 12, h: 2 }, "mobile").w).toBe(4);
  });
});

describe("locked and required widgets", () => {
  it("allows removing an ordinary widget but not a required one", () => {
    expect(canRemove(instance("a"))).toBe(true);
    expect(canRemove(instance("a", { required: true }))).toBe(false);
  });
});

describe("legacy import (SoT §22.7)", () => {
  const widgetMap = { "legacy-revenue": "hq.revenue", "legacy-pipeline": "hq.pipeline" };
  const defaultSizes = { "hq.revenue": { w: 6, h: 2 }, "hq.pipeline": { w: 6, h: 2 } };

  const options = {
    preferences: { order: ["legacy-revenue", "legacy-pipeline"], hidden: [] },
    widgetMap,
    defaultSizes,
    dashboardId: "home",
    productId: "hq",
    companyId: "cmp_1",
    schemaVersion: 1,
  };

  it("imports mapped widgets, preserving order", () => {
    const result = importLegacyDashboard(options);
    expect(result.imported).toEqual(["legacy-revenue", "legacy-pipeline"]);
    expect(result.document.instances.map((i) => i.widgetId)).toEqual(["hq.revenue", "hq.pipeline"]);
  });

  it("reports unsupported widgets rather than dropping them silently", () => {
    // A user whose dashboard quietly loses cards cannot know what happened.
    const result = importLegacyDashboard({
      ...options,
      preferences: { order: ["legacy-revenue", "legacy-crystal-ball"] },
    });
    expect(result.unsupported).toEqual(["legacy-crystal-ball"]);
    expect(result.imported).toEqual(["legacy-revenue"]);
  });

  it("preserves hidden state", () => {
    const result = importLegacyDashboard({
      ...options,
      preferences: { order: ["legacy-revenue", "legacy-pipeline"], hidden: ["legacy-pipeline"] },
    });
    expect(result.document.instances.find((i) => i.widgetId === "hq.pipeline")!.hidden).toBe(true);
  });

  it("is deterministic — re-importing does not duplicate widgets", () => {
    const first = importLegacyDashboard(options);
    const second = importLegacyDashboard(options);
    expect(first.document.instances.map((i) => i.instanceId)).toEqual(
      second.document.instances.map((i) => i.instanceId),
    );
  });

  it("produces layouts for all three breakpoints", () => {
    const result = importLegacyDashboard(options);
    expect(Object.keys(result.document.layout.desktop)).toHaveLength(2);
    expect(Object.keys(result.document.layout.mobile)).toHaveLength(2);
    expect(Object.keys(result.document.layout.tablet)).toHaveLength(2);
  });

  it("leaves the revision empty so the first save assigns one", () => {
    expect(importLegacyDashboard(options).document.revision).toBe("");
  });

  it("previews what will be lost before the import is applied", () => {
    const result = importLegacyDashboard({
      ...options,
      preferences: { order: ["legacy-revenue", "gone-a", "gone-b"] },
    });
    const preview = previewImport(result);
    expect(preview).toMatchObject({ importedCount: 1, unsupportedCount: 2, empty: false });
    expect(preview.unsupported).toEqual(["gone-a", "gone-b"]);
  });

  it("flags an import that would migrate nothing", () => {
    const result = importLegacyDashboard({ ...options, preferences: { order: ["gone"] } });
    expect(previewImport(result).empty).toBe(true);
  });
});
