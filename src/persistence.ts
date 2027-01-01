/**
 * Dashboard scope resolution and saving — SoT §22.1, §22.4, §22.6.
 *
 * `DashboardDocument` has carried `revision` and `baseRevision` from the start, with the
 * contract saying in as many words that "writes use If-Match" and "a stale value must
 * produce a 412, never a silent win". Nothing read either field, so the guarantee was a
 * comment.
 *
 * That matters more here than almost anywhere else in the platform, because a dashboard is
 * the surface most likely to be edited from two places at once: someone tidying it on a
 * laptop while a phone still has yesterday's version open. Last-write-wins there does not
 * lose a setting, it silently reverts an entire layout.
 *
 * The scope chain is the other half. §22.1 lists five scopes and nothing resolved which one
 * applies, nor what happens when the company dashboard changes underneath a user who has
 * personalised it — which is exactly what `baseRevision` is for.
 *
 * Ported from Foundation v1 (packages/foundation/dashboard/src/persistence.ts) unchanged.
 */
import type {
  DashboardBreakpoint,
  DashboardDocument,
  DashboardScope,
  WidgetInstance,
} from "@ottili/foundation-contracts/dashboard";

/** SoT §22.1, narrowest last — the closest scope to the person looking wins. */
export const DASHBOARD_SCOPE_PRECEDENCE: readonly DashboardScope[] = [
  "product-system",
  "company",
  "role",
  "team",
  "user",
];

export interface ScopeResolution {
  document: DashboardDocument;
  /** The document this one inherits from, when it is a personal or team override. */
  inheritedFrom: DashboardDocument | null;
  /**
   * True when the inherited dashboard has moved on since this override was forked.
   *
   * Not an error and not resolved automatically: the user's own arrangement is theirs, and
   * silently replacing it with a newer company layout is the thing they would complain
   * about. The UI offers the update; it does not apply it.
   */
  baseOutdated: boolean;
}

/**
 * Picks the dashboard that applies, and reports what it inherits from.
 *
 * A user override wins over a team's, which wins over a role's, and so on. The reason the
 * inherited document comes back alongside is `baseOutdated`: a personal dashboard forked
 * from company revision 4 while the company is now on 7 is still perfectly usable, and the
 * user should be told rather than have it swapped underneath them.
 */
export function resolveDashboardScope(
  documents: readonly DashboardDocument[],
): ScopeResolution | null {
  if (documents.length === 0) return null;

  const ranked = [...documents].sort(
    (a, b) =>
      DASHBOARD_SCOPE_PRECEDENCE.indexOf(a.scope) - DASHBOARD_SCOPE_PRECEDENCE.indexOf(b.scope),
  );

  const document = ranked.at(-1)!;
  const inheritedFrom = ranked.at(-2) ?? null;

  return {
    document,
    inheritedFrom,
    baseOutdated:
      document.baseRevision !== undefined &&
      inheritedFrom !== null &&
      document.baseRevision !== inheritedFrom.revision,
  };
}

/**
 * Forks an inherited dashboard into a personal one.
 *
 * Records `baseRevision` at the moment of the fork, which is the only way to answer "has the
 * company layout changed since I customised this" later. A fork that did not record it would
 * leave the user permanently unable to tell.
 */
export function forkDashboard(
  source: DashboardDocument,
  scope: DashboardScope,
  dashboardId: string,
): DashboardDocument {
  return {
    ...source,
    dashboardId,
    scope,
    baseRevision: source.revision,
    // A fresh document has no revision of its own until the server assigns one; sending the
    // source's would claim to be updating a document that does not exist.
    revision: "",
  };
}

// --- Saving (SoT §22.4) ---------------------------------------------------------------------

export type DashboardSaveRejection =
  | "missing_permission"
  | "no_changes"
  | "required_widget_removed"
  | "locked_widget_moved";

export interface DashboardSaveRequest {
  dashboardId: string;
  scope: DashboardScope;
  instances: readonly WidgetInstance[];
  layout: DashboardDocument["layout"];
  /** Sent as `If-Match`. A stale value must produce a 412, never a silent win. */
  ifMatch: string;
  /** Makes a retry after a network blip safe (SoT §5 rule 15). */
  idempotencyKey: string;
  baseRevision?: string;
}

export type DashboardSavePlan =
  | { ok: true; request: DashboardSaveRequest }
  | { ok: false; reason: DashboardSaveRejection; detail: string; instanceIds?: readonly string[] };

export interface DashboardSavePermissions {
  canSaveOwn: boolean;
  canPublishCompany: boolean;
  canPublishRole?: boolean;
  canPublishTeam?: boolean;
}

export interface SavePlanOptions {
  permissions: DashboardSavePermissions;
  /** Supplied so a save is reproducible in a test; defaults to a generated key. */
  idempotencyKey?: string;
}

/**
 * Validates a dashboard save before it leaves the client.
 *
 * The two structural checks are the interesting ones. A **required** widget is pinned by
 * company policy, and a **locked** one may not be moved — both exist so an administrator can
 * guarantee something stays on every dashboard. Catching a violation here means the user is
 * told while they can still undo it, rather than after a 422 they cannot map back to an
 * action they took ten edits ago.
 */
export function prepareDashboardSave(
  current: DashboardDocument,
  next: { instances: readonly WidgetInstance[]; layout: DashboardDocument["layout"] },
  options: SavePlanOptions,
): DashboardSavePlan {
  const { permissions } = options;

  const allowed =
    current.scope === "user"
      ? permissions.canSaveOwn
      : current.scope === "company"
        ? permissions.canPublishCompany
        : current.scope === "role"
          ? (permissions.canPublishRole ?? false)
          : current.scope === "team"
            ? (permissions.canPublishTeam ?? false)
            : false;

  if (!allowed) {
    return {
      ok: false,
      reason: "missing_permission",
      detail:
        current.scope === "user"
          ? "You cannot save dashboard changes."
          : `Publishing to the ${current.scope} dashboard changes it for everyone, and you do not have permission for that.`,
    };
  }

  const nextIds = new Set(next.instances.map((instance) => instance.instanceId));
  const removedRequired = current.instances
    .filter((instance) => instance.required && !nextIds.has(instance.instanceId))
    .map((instance) => instance.instanceId);

  if (removedRequired.length > 0) {
    return {
      ok: false,
      reason: "required_widget_removed",
      detail: "A widget your company pins to every dashboard was removed.",
      instanceIds: removedRequired,
    };
  }

  const movedLocked = current.instances
    .filter((instance) => instance.locked)
    .filter((instance) => placementChanged(current.layout, next.layout, instance.instanceId))
    .map((instance) => instance.instanceId);

  if (movedLocked.length > 0) {
    return {
      ok: false,
      reason: "locked_widget_moved",
      detail: "A locked widget was moved. Locked widgets stay where your company put them.",
      instanceIds: movedLocked,
    };
  }

  if (!hasChanges(current, next)) {
    return { ok: false, reason: "no_changes", detail: "Nothing has changed." };
  }

  return {
    ok: true,
    request: {
      dashboardId: current.dashboardId,
      scope: current.scope,
      instances: next.instances,
      layout: next.layout,
      ifMatch: current.revision,
      idempotencyKey: options.idempotencyKey ?? generateIdempotencyKey(),
      ...(current.baseRevision ? { baseRevision: current.baseRevision } : {}),
    },
  };
}

function placementChanged(
  before: DashboardDocument["layout"],
  after: DashboardDocument["layout"],
  instanceId: string,
): boolean {
  for (const breakpoint of ["desktop", "tablet", "mobile"] as DashboardBreakpoint[]) {
    const a = before[breakpoint][instanceId];
    const b = after[breakpoint][instanceId];
    if (!a && !b) continue;
    if (!a || !b) return true;
    if (a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h) return true;
  }
  return false;
}

export function hasChanges(
  current: DashboardDocument,
  next: { instances: readonly WidgetInstance[]; layout: DashboardDocument["layout"] },
): boolean {
  return (
    JSON.stringify(current.instances) !== JSON.stringify(next.instances) ||
    JSON.stringify(current.layout) !== JSON.stringify(next.layout)
  );
}

function generateIdempotencyKey(): string {
  const random =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  return `dash_${random}`;
}

/**
 * What to do when the server rejects a save with 412.
 *
 * Deliberately does not merge. Two dashboard layouts are not mergeable in any way a user
 * would recognise — a widget nudged left in one and resized in the other produces an
 * arrangement neither person asked for. The honest options are to take the newer layout or
 * to reapply your own on top of it, and the user picks.
 */
export interface StaleSaveResolution {
  remote: DashboardDocument;
  /** Instances present locally but not remotely — what "reapply mine" would restore. */
  addedLocally: readonly string[];
  /** Instances added remotely since the local copy was loaded. */
  addedRemotely: readonly string[];
  summary: string;
}

export function describeStaleSave(
  local: { instances: readonly WidgetInstance[] },
  remote: DashboardDocument,
): StaleSaveResolution {
  const localIds = new Set(local.instances.map((instance) => instance.instanceId));
  const remoteIds = new Set(remote.instances.map((instance) => instance.instanceId));

  const addedLocally = [...localIds].filter((id) => !remoteIds.has(id));
  const addedRemotely = [...remoteIds].filter((id) => !localIds.has(id));

  return {
    remote,
    addedLocally,
    addedRemotely,
    summary:
      addedRemotely.length > 0
        ? `Someone else changed this dashboard and added ${addedRemotely.length} widget${addedRemotely.length === 1 ? "" : "s"}. Your changes were not saved.`
        : "Someone else changed this dashboard while you were editing. Your changes were not saved.",
  };
}

// --- Editor operations (SoT §22.6) -----------------------------------------------------------

/**
 * Duplicates a widget instance.
 *
 * Named in §22.6 and absent. It matters for the widget people actually configure — a
 * filtered list or a chart with a date range — where "add a second one and set it up again"
 * means redoing work the user has already done once.
 *
 * The configuration is deep-copied: sharing it would make editing one copy silently change
 * the other, which is the bug this feature would otherwise ship with.
 */
export function duplicateInstance(
  instance: WidgetInstance,
  instanceId: string,
): WidgetInstance {
  return {
    ...instance,
    instanceId,
    configuration: structuredCloneCompat(instance.configuration),
    // A duplicate is the user's own: policy pins and locks belong to the original.
    locked: false,
    required: false,
  };
}

function structuredCloneCompat<T>(value: T): T {
  if (typeof globalThis.structuredClone === "function") return globalThis.structuredClone(value);
  return JSON.parse(JSON.stringify(value ?? null)) as T;
}

export interface EditorSnapshot {
  instances: readonly WidgetInstance[];
  layout: DashboardDocument["layout"];
}

/**
 * Undo/redo for the dashboard editor — §22.6.
 *
 * A bounded stack of snapshots rather than an operation log. Layout editing produces a lot
 * of small moves, and reversing an operation log correctly through a collision-resolving
 * grid is far harder to get right than storing the arrangement itself; a wrong undo in an
 * editor is worse than no undo, because the user stops trusting it.
 */
export class EditorHistory {
  private readonly past: EditorSnapshot[] = [];
  private readonly future: EditorSnapshot[] = [];

  constructor(private readonly limit = 30) {}

  /** Records the state *before* a change. Call it as the change is applied. */
  push(snapshot: EditorSnapshot): void {
    this.past.push(snapshot);
    while (this.past.length > this.limit) this.past.shift();
    // A new edit invalidates the redo branch — keeping it would let redo jump to a state
    // that never followed from what is on screen.
    this.future.length = 0;
  }

  undo(current: EditorSnapshot): EditorSnapshot | null {
    const previous = this.past.pop();
    if (!previous) return null;
    this.future.push(current);
    return previous;
  }

  redo(current: EditorSnapshot): EditorSnapshot | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(current);
    return next;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  clear(): void {
    this.past.length = 0;
    this.future.length = 0;
  }
}
