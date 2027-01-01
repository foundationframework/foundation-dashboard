/**
 * Dashboard editor runtime — Blueprint ch. 44 (revision/ETag, idempotency, merge/conflict) — SoT §22.4.
 *
 * The editor routes every save through `prepareDashboardSave` (If-Match + idempotency key) and
 * turns a 412 into a visible `DashboardConflict` from `describeStaleSave` — never a silent
 * overwrite. Keep-mine reissues the save against the newer revision; take-remote adopts it.
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DashboardDocument, WidgetInstance } from "@ottili/foundation-contracts/dashboard";

import {
  useDashboardEditor,
  type DashboardPersistenceApi,
  type DashboardSaveResult,
} from '@ottili/foundation-dashboard/editor';
import type { DashboardSavePermissions } from '@ottili/foundation-dashboard/persistence';

const PERMISSIONS: DashboardSavePermissions = { canSaveOwn: true, canPublishCompany: false };

function instance(instanceId: string, overrides: Partial<WidgetInstance> = {}): WidgetInstance {
  return { instanceId, widgetId: instanceId, configuration: {}, hidden: false, locked: false, required: false, ...overrides };
}

function document(base: Partial<DashboardDocument> = {}): DashboardDocument {
  return {
    dashboardId: "dash-1",
    productId: "metrics",
    companyId: "company-1",
    scope: "user",
    revision: "r1",
    instances: [instance("a")],
    layout: {
      desktop: { a: { x: 0, y: 0, w: 3, h: 1 } },
      tablet: {},
      mobile: {},
    },
    schemaVersion: 1,
    updatedAt: "2026-01-01T00:00:00Z",
    ...base,
  };
}


describe("useDashboardEditor", () => {
  it("surfaces a stale-save conflict instead of silently overwriting", async () => {
    const remote = document({
      revision: "r2",
      instances: [instance("a"), instance("b")],
      layout: {
        desktop: { a: { x: 0, y: 0, w: 3, h: 1 }, b: { x: 3, y: 0, w: 3, h: 1 } },
        tablet: {},
        mobile: {},
      },
    });
    const api: DashboardPersistenceApi = {
      save: vi.fn(async (): Promise<DashboardSaveResult> => ({ ok: false, kind: "stale", remote, ifMatch: "r1" })),
    };

    const { result } = renderHook(() => useDashboardEditor({ document: document(), permissions: PERMISSIONS, api }));

    await act(async () => {
      result.current.applyLayout({
        desktop: { a: { x: 1, y: 0, w: 3, h: 1 } },
        tablet: {},
        mobile: {},
      });
    });
    await act(async () => {
      await result.current.save();
    });

    expect(result.current.conflict).not.toBeNull();
    expect(result.current.conflict?.resolution.summary).toContain("Someone else changed this dashboard");
    expect(result.current.conflict?.resolution.addedRemotely).toEqual(["b"]);
    // The acknowledged base never moved — nothing was silently overwritten.
    expect(result.current.document.revision).toBe("r1");
  });

  it("keep mine re-saves the working arrangement against the remote revision", async () => {
    const remote = document({
      revision: "r2",
      instances: [instance("a"), instance("b")],
      layout: {
        desktop: { a: { x: 0, y: 0, w: 3, h: 1 }, b: { x: 3, y: 0, w: 3, h: 1 } },
        tablet: {},
        mobile: {},
      },
    });
    const savedRequests: string[] = [];
    const api: DashboardPersistenceApi = {
      save: vi.fn(async (request): Promise<DashboardSaveResult> => {
        savedRequests.push(request.ifMatch);
        if (request.ifMatch === "r1") return { ok: false, kind: "stale", remote, ifMatch: "r1" };
        // The retried save is acknowledged against the newer revision.
        return { ok: true, document: document({ revision: "r3" }) };
      }),
    };

    const { result } = renderHook(() => useDashboardEditor({ document: document(), permissions: PERMISSIONS, api }));

    await act(async () => {
      result.current.applyLayout({
        desktop: { a: { x: 1, y: 0, w: 3, h: 1 } },
        tablet: {},
        mobile: {},
      });
    });
    await act(async () => {
      await result.current.save();
      await result.current.resolveConflict("keepMine");
    });

    // The first attempt sent If-Match r1 (stale), the retry re-armed against r2.
    expect(savedRequests).toEqual(["r1", "r2"]);
    expect(result.current.conflict).toBeNull();
    expect(result.current.document.revision).toBe("r3");
    expect(result.current.document.instances).toEqual([instance("a")]);
  });

  it("take remote adopts the remote document", async () => {
    const remote = document({
      revision: "r2",
      instances: [instance("a"), instance("b")],
      layout: {
        desktop: { a: { x: 0, y: 0, w: 3, h: 1 }, b: { x: 3, y: 0, w: 3, h: 1 } },
        tablet: {},
        mobile: {},
      },
    });
    const api: DashboardPersistenceApi = {
      save: vi.fn(async (): Promise<DashboardSaveResult> => ({ ok: false, kind: "stale", remote, ifMatch: "r1" })),
    };

    const { result } = renderHook(() => useDashboardEditor({ document: document(), permissions: PERMISSIONS, api }));

    await act(async () => {
      result.current.applyLayout({
        desktop: { a: { x: 1, y: 0, w: 3, h: 1 } },
        tablet: {},
        mobile: {},
      });
    });
    await act(async () => {
      await result.current.save();
      await result.current.resolveConflict("takeRemote");
    });

    await waitFor(() => expect(result.current.conflict).toBeNull());
    expect(result.current.document.revision).toBe("r2");
    expect(result.current.document.instances).toEqual([instance("a"), instance("b")]);
  });

  it("exposes a save rejection when a required widget is removed", async () => {
    const doc = document({ instances: [instance("a", { required: true })] });
    const api: DashboardPersistenceApi = { save: vi.fn() };

    const { result } = renderHook(() => useDashboardEditor({ document: doc, permissions: PERMISSIONS, api }));

    // Simulate the caller removing the required widget first...
    await act(async () => {
      result.current.applyInstances([]);
    });
    // ...then saving in a later step so the save sees the emptied working instances.
    await act(async () => {
      await result.current.save();
    });

    expect(result.current.rejection).toBe("required_widget_removed");
    expect(api.save).not.toHaveBeenCalled();
  });
});
