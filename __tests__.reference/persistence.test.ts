/**
 * Dashboard scope and saving — SoT §22.1, §22.4, §22.6.
 *
 * `revision` and `baseRevision` were in the contract with the words "writes use If-Match"
 * and "a stale value must produce a 412, never a silent win", and nothing read either. A
 * dashboard is the surface most likely to be edited from two places at once, and
 * last-write-wins there does not lose a setting — it silently reverts an entire layout.
 */
import { describe, expect, it } from "vitest";

import type { DashboardDocument, WidgetInstance } from "@ottili/foundation-contracts/dashboard";

import {
  EditorHistory,
  describeStaleSave,
  duplicateInstance,
  forkDashboard,
  hasChanges,
  prepareDashboardSave,
  resolveDashboardScope,
} from "@ottili/foundation-dashboard/persistence";

function instance(overrides: Partial<WidgetInstance> = {}): WidgetInstance {
  return {
    instanceId: "inst_1",
    widgetId: "revenue",
    configuration: { range: "30d" },
    hidden: false,
    locked: false,
    required: false,
    ...overrides,
  };
}

function document(overrides: Partial<DashboardDocument> = {}): DashboardDocument {
  return {
    dashboardId: "dash_1",
    productId: "hq",
    companyId: "cmp_acme",
    scope: "company",
    revision: "rev_4",
    instances: [instance()],
    layout: {
      desktop: { inst_1: { x: 0, y: 0, w: 4, h: 2 } },
      tablet: { inst_1: { x: 0, y: 0, w: 4, h: 2 } },
      mobile: { inst_1: { x: 0, y: 0, w: 4, h: 2 } },
    },
    schemaVersion: 1,
    updatedAt: "2026-08-03T12:00:00Z",
    ...overrides,
  };
}

const OWNER = { canSaveOwn: true, canPublishCompany: true, canPublishRole: true, canPublishTeam: true };
const MEMBER = { canSaveOwn: true, canPublishCompany: false };

describe("scope resolution (§22.1)", () => {
  it("picks the narrowest scope, closest to the person looking", () => {
    const resolution = resolveDashboardScope([
      document({ dashboardId: "sys", scope: "product-system" }),
      document({ dashboardId: "co", scope: "company" }),
      document({ dashboardId: "me", scope: "user" }),
    ]);
    expect(resolution?.document.dashboardId).toBe("me");
    expect(resolution?.inheritedFrom?.dashboardId).toBe("co");
  });

  it("reports when the inherited dashboard has moved on since the fork", () => {
    /*
     * Reported, not resolved. The user's arrangement is theirs, and silently replacing it
     * with a newer company layout is precisely what they would complain about.
     */
    const resolution = resolveDashboardScope([
      document({ dashboardId: "co", scope: "company", revision: "rev_7" }),
      document({ dashboardId: "me", scope: "user", baseRevision: "rev_4" }),
    ]);
    expect(resolution?.baseOutdated).toBe(true);
  });

  it("does not report a fork as outdated when the base has not moved", () => {
    const resolution = resolveDashboardScope([
      document({ dashboardId: "co", scope: "company", revision: "rev_4" }),
      document({ dashboardId: "me", scope: "user", baseRevision: "rev_4" }),
    ]);
    expect(resolution?.baseOutdated).toBe(false);
  });

  it("returns null when there is nothing to resolve", () => {
    expect(resolveDashboardScope([])).toBeNull();
  });

  it("records the base revision when forking", () => {
    // The only way to answer "has the company layout changed since I customised this".
    const fork = forkDashboard(document({ revision: "rev_4" }), "user", "dash_me");
    expect(fork).toMatchObject({ scope: "user", baseRevision: "rev_4", revision: "" });
  });
});

describe("saving (§22.4)", () => {
  const moved = {
    instances: [instance()],
    layout: {
      desktop: { inst_1: { x: 4, y: 0, w: 4, h: 2 } },
      tablet: { inst_1: { x: 0, y: 0, w: 4, h: 2 } },
      mobile: { inst_1: { x: 0, y: 0, w: 4, h: 2 } },
    },
  };

  it("sends the current revision as If-Match", () => {
    const plan = prepareDashboardSave(document(), moved, {
      permissions: OWNER,
      idempotencyKey: "idem_1",
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.request.ifMatch).toBe("rev_4");
    expect(plan.request.idempotencyKey).toBe("idem_1");
  });

  it("generates an idempotency key when none is supplied", () => {
    // A retry after a network blip must not apply the same write twice (§5 rule 15).
    const plan = prepareDashboardSave(document(), moved, { permissions: OWNER });
    expect(plan.ok && plan.request.idempotencyKey).toMatch(/^dash_/);
  });

  it("refuses a company publish from someone who may only save their own", () => {
    const plan = prepareDashboardSave(document(), moved, { permissions: MEMBER });
    expect(plan).toMatchObject({ ok: false, reason: "missing_permission" });
    if (plan.ok) return;
    expect(plan.detail).toContain("everyone");
  });

  it("allows a personal save for the same actor", () => {
    expect(prepareDashboardSave(document({ scope: "user" }), moved, { permissions: MEMBER }).ok).toBe(true);
  });

  it("refuses to remove a widget the company pins", () => {
    /*
     * Caught here, so the user is told while they can still undo it — rather than after a
     * 422 they cannot map back to an action taken ten edits ago.
     */
    const current = document({ instances: [instance({ required: true })] });
    const plan = prepareDashboardSave(current, { instances: [], layout: current.layout }, {
      permissions: OWNER,
    });
    expect(plan).toMatchObject({ ok: false, reason: "required_widget_removed" });
    if (plan.ok) return;
    expect(plan.instanceIds).toEqual(["inst_1"]);
  });

  it("refuses to move a locked widget", () => {
    const current = document({ instances: [instance({ locked: true })] });
    const plan = prepareDashboardSave(current, moved, { permissions: OWNER });
    expect(plan).toMatchObject({ ok: false, reason: "locked_widget_moved" });
  });

  it("allows a locked widget to stay where it is", () => {
    const current = document({ instances: [instance({ locked: true })] });
    const plan = prepareDashboardSave(
      current,
      { instances: [instance({ locked: true }), instance({ instanceId: "inst_2" })], layout: current.layout },
      { permissions: OWNER },
    );
    expect(plan.ok).toBe(true);
  });

  it("refuses a save with nothing to save", () => {
    const current = document();
    expect(
      prepareDashboardSave(current, { instances: current.instances, layout: current.layout }, {
        permissions: OWNER,
      }),
    ).toMatchObject({ ok: false, reason: "no_changes" });
  });

  it("detects a change in either instances or layout", () => {
    const current = document();
    expect(hasChanges(current, { instances: current.instances, layout: current.layout })).toBe(false);
    expect(hasChanges(current, moved)).toBe(true);
  });
});

describe("a stale save (§22.4)", () => {
  it("explains the rejection without merging", () => {
    /*
     * Deliberately not merged. Two layouts are not mergeable in any way a user recognises —
     * a widget nudged left in one and resized in the other produces an arrangement neither
     * person asked for.
     */
    const resolution = describeStaleSave(
      { instances: [instance(), instance({ instanceId: "mine" })] },
      document({ revision: "rev_5", instances: [instance(), instance({ instanceId: "theirs" })] }),
    );
    expect(resolution.addedLocally).toEqual(["mine"]);
    expect(resolution.addedRemotely).toEqual(["theirs"]);
    expect(resolution.summary).toContain("added 1 widget");
  });

  it("says plainly when nothing was added, only rearranged", () => {
    const resolution = describeStaleSave({ instances: [instance()] }, document({ revision: "rev_5" }));
    expect(resolution.summary).toContain("Your changes were not saved");
  });
});

describe("editor operations (§22.6)", () => {
  it("deep-copies a duplicated widget's configuration", () => {
    /*
     * Sharing the object would make editing one copy silently change the other — the bug
     * this feature would otherwise ship with.
     */
    const source = instance({ configuration: { filters: { region: "eu" } } });
    const copy = duplicateInstance(source, "inst_2");

    (copy.configuration as { filters: { region: string } }).filters.region = "us";
    expect((source.configuration as { filters: { region: string } }).filters.region).toBe("eu");
  });

  it("does not carry a policy pin onto the duplicate", () => {
    // A duplicate is the user's own; locks and pins belong to the original.
    const copy = duplicateInstance(instance({ locked: true, required: true }), "inst_2");
    expect(copy).toMatchObject({ locked: false, required: false });
  });

  it("undoes and redoes a layout change", () => {
    const history = new EditorHistory();
    const first = { instances: [instance()], layout: document().layout };
    const second = { instances: [instance(), instance({ instanceId: "inst_2" })], layout: document().layout };

    expect(history.canUndo).toBe(false);
    history.push(first);
    expect(history.undo(second)).toEqual(first);
    expect(history.canRedo).toBe(true);
    expect(history.redo(first)).toEqual(second);
  });

  it("drops the redo branch once a new edit happens", () => {
    // Keeping it would let redo jump to a state that never followed from what is on screen.
    const history = new EditorHistory();
    const a = { instances: [instance()], layout: document().layout };
    const b = { instances: [], layout: document().layout };

    history.push(a);
    history.undo(b);
    expect(history.canRedo).toBe(true);
    history.push(b);
    expect(history.canRedo).toBe(false);
  });

  it("bounds the history rather than growing forever", () => {
    // Layout editing produces a lot of small moves.
    const history = new EditorHistory(3);
    const snapshot = { instances: [instance()], layout: document().layout };
    for (let index = 0; index < 10; index += 1) history.push(snapshot);

    let undos = 0;
    while (history.undo(snapshot)) undos += 1;
    expect(undos).toBe(3);
  });

  it("returns null rather than throwing when there is nothing to undo", () => {
    expect(new EditorHistory().undo({ instances: [], layout: document().layout })).toBeNull();
  });
});
