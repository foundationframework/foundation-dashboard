/**
 * Dashboard editor runtime — Blueprint ch. 44 (§22.4 ETag layering, idempotency) — SoT §22.4, §22.6.
 *
 * Wiring layer between the presentational components (DashboardGrid / WidgetFrame / WidgetPicker)
 * and the persistence logic in `./persistence.ts`. Every layout/configuration write the UI commits
 * is validated by `prepareDashboardSave` (revision/If-Match + idempotency key + required/locked
 * gates) and every concurrent-write rejection surfaces through `describeStaleSave` as a visible
 * merge/conflict state — never a silent overwrite.
 *
 * The actual HTTP transport is deliberately caller-injected (`DashboardPersistenceApi.save`): this
 * module owns the ETag/conflict choreography, the caller owns whatever wires it to a backend. A
 * product can therefore back it with `fetch`, a muted-port in a test, or a simulated 412 server —
 * the concurrent-write contract is identical.
 *
 * No v1 source file maps one-to-one (v1 shipped the components but left persistence as pure
 * functions with no editor wiring); this is the editor state machine that ties them together.
 */
import { useCallback, useRef, useState } from "react";

import type {
  DashboardDocument,
  DashboardLayout,
  WidgetInstance,
} from "@ottili/foundation-contracts/dashboard";

import {
  describeStaleSave,
  hasChanges,
  prepareDashboardSave,
} from "./persistence.js";
import type {
  DashboardSavePermissions,
  DashboardSaveRejection,
  DashboardSaveRequest,
  StaleSaveResolution,
} from "./persistence.js";

/**
 * What a save transport returns. A stale write carries the remote document so the UI can show
 * exactly what changed on the other side (ch. 43 optimistic concurrency).
 */
export type DashboardSaveResult =
  | { ok: true; document: DashboardDocument }
  | { ok: false; kind: "stale"; remote: DashboardDocument; ifMatch: string }
  | { ok: false; kind: "network"; message: string };

/** The transport backing saves. `save` issues the `If-Match` request and reports 412 as `stale`. */
export interface DashboardPersistenceApi {
  save(request: DashboardSaveRequest): Promise<DashboardSaveResult>;
}

export interface DashboardEditorOptions {
  /** The resolved dashboard document to edit (pick via `resolveDashboardScope`). */
  document: DashboardDocument;
  /** Who the operator is allowed to publish to (gates `prepareDashboardSave`). */
  permissions: DashboardSavePermissions;
  /** The transport that performs validated saves. */
  api: DashboardPersistenceApi;
}

/** A stale save presented to the user, with the parts `describeStaleSave` separates. */
export interface DashboardConflict {
  resolution: StaleSaveResolution;
  /** The If-Match that was rejected — "keep mine" re-sends against the newer revision. */
  rejectedIfMatch: string;
  /** The request that lost the race, preserved so "keep mine" can retry it unchanged. */
  request: DashboardSaveRequest;
}

export interface DashboardEditor {
  /** The last server-acknowledged document (the ETag base). */
  document: DashboardDocument;
  /** The user's working arrangement — edited by DashboardGrid before it is saved. */
  workingLayout: DashboardLayout;
  workingInstances: readonly WidgetInstance[];
  /** True when the working state differs from the acknowledged base. */
  dirty: boolean;
  saving: boolean;
  /** A local validation refusal from `prepareDashboardSave` (e.g. a locked widget moved). */
  rejection: DashboardSaveRejection | null;
  /** A transport failure that is not a conflict (offline, 5xx). */
  transportError: string | null;
  /** A visible merge/conflict state from a concurrent write — surfaced, never overwritten. */
  conflict: DashboardConflict | null;
  /** True for the render after a successful save. */
  saved: boolean;
  applyLayout(next: DashboardLayout): void;
  applyInstances(next: readonly WidgetInstance[]): void;
  save(): Promise<void>;
  resolveConflict(mode: "keepMine" | "takeRemote"): Promise<void>;
  clearRejection(): void;
}

/**
 * Owns the edit/save lifecycle for a dashboard.
 *
 * Writes only reach the transport through `prepareDashboardSave`, so every save carries the
 * current `revision` as If-Match plus a stable idempotency key. A 412 is turned into a
 * `conflict` via `describeStaleSave` — the user chooses to reapply their own arrangement on top of
 * the newer revision ("keep mine") or adopt the remote one ("take the dashboard's version"),
 * exactly the two honest options `./persistence.ts` documents. This module never merges layouts
 * itself: that is deliberately `persistence.ts`'s job.
 */
export function useDashboardEditor(options: DashboardEditorOptions): DashboardEditor {
  const { document, permissions, api } = options;

  const [savedBase, setSavedBase] = useState<DashboardDocument>(document);
  const [workingLayout, setWorkingLayout] = useState<DashboardLayout>(document.layout);
  const [workingInstances, setWorkingInstances] = useState<readonly WidgetInstance[]>(
    document.instances,
  );
  const [saving, setSaving] = useState(false);
  const [rejection, setRejection] = useState<DashboardSaveRejection | null>(null);
  const [transportError, setTransportError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<DashboardConflict | null>(null);
  // Mirror of `conflict` so `resolveConflict` can read the latest value even when the caller
  // invokes save() and resolveConflict() before React has re-rendered (ch. 44 conflict choreography).
  const conflictRef = useRef<DashboardConflict | null>(null);
  const [saved, setSaved] = useState(false);

  const dirty = hasChanges(savedBase, { instances: workingInstances, layout: workingLayout });

  const applyLayout = useCallback((next: DashboardLayout) => {
    setWorkingLayout(next);
    setConflict(null);
    conflictRef.current = null;
    setRejection(null);
    setTransportError(null);
    setSaved(false);
  }, []);

  const applyInstances = useCallback((next: readonly WidgetInstance[]) => {
    setWorkingInstances(next);
    setConflict(null);
    conflictRef.current = null;
    setRejection(null);
    setTransportError(null);
    setSaved(false);
  }, []);

  const baseSave = useCallback(
    async (
      base: DashboardDocument,
      layout: DashboardLayout,
      instances: readonly WidgetInstance[],
    ): Promise<{ request: DashboardSaveRequest } | null> => {
      const plan = prepareDashboardSave(
        base,
        { instances, layout },
        { permissions },
      );
      if (!plan.ok) {
        setRejection(plan.reason);
        return null;
      }
      return { request: plan.request };
    },
    [permissions],
  );

  const apply = useCallback((result: DashboardDocument) => {
    setSavedBase(result);
    setWorkingLayout(result.layout);
    setWorkingInstances(result.instances);
    setConflict(null);
    conflictRef.current = null;
    setRejection(null);
    setTransportError(null);
    setSaved(true);
  }, []);

  const save = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      const prepared = await baseSave(savedBase, workingLayout, workingInstances);
      if (prepared === null) return;

      const result = await api.save(prepared.request);
      if (result.ok) {
        apply(result.document);
        return;
      }
      if (result.kind === "stale") {
        const nextConflict: DashboardConflict = {
          resolution: describeStaleSave(
            { instances: prepared.request.instances },
            result.remote,
          ),
          rejectedIfMatch: result.ifMatch,
          request: prepared.request,
        };
        setConflict(nextConflict);
        conflictRef.current = nextConflict;
        return;
      }
      setTransportError(result.message);
    } finally {
      setSaving(false);
    }
  }, [api, baseSave, savedBase, workingInstances, workingLayout, saving, apply]);

  const resolveConflict = useCallback(
    async (mode: "keepMine" | "takeRemote") => {
      const c = conflictRef.current;
      if (c === null) return;

      if (mode === "takeRemote") {
        apply(c.resolution.remote);
        return;
      }

      // "Keep mine" — reapply our own arrangement on top of the newer remote revision.
      // `prepareDashboardSave` re-checks the required/locked gates against the remote base and
      // issues a fresh If-Match against its revision, which is exactly persistence.ts's
      // "reapply your own on top of it" path.
      setSaving(true);
      try {
        const prepared = await baseSave(
          c.resolution.remote,
          c.request.layout,
          c.request.instances,
        );
        if (prepared === null) {
          setConflict(null);
          conflictRef.current = null;
          return;
        }
        const result = await api.save(prepared.request);
        if (result.ok) {
          apply(result.document);
          return;
        }
        if (result.kind === "stale") {
          const nextConflict: DashboardConflict = {
            resolution: describeStaleSave(
              { instances: prepared.request.instances },
              result.remote,
            ),
            rejectedIfMatch: result.ifMatch,
            request: prepared.request,
          };
          setConflict(nextConflict);
          conflictRef.current = nextConflict;
          return;
        }
        setTransportError(result.message);
      } finally {
        setSaving(false);
      }
    },
    [baseSave, api, apply],
  );

  const clearRejection = useCallback(() => {
    setRejection(null);
    setTransportError(null);
  }, []);

  return {
    document: savedBase,
    workingLayout,
    workingInstances,
    dirty,
    saving,
    rejection,
    transportError,
    conflict,
    saved,
    applyLayout,
    applyInstances,
    save,
    resolveConflict,
    clearRejection,
  };
}
