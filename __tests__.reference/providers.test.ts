/**
 * Widget data providers — SoT §22.5.
 *
 * Every widget definition declares `data.providerId` and nothing resolved it, so the whole
 * chapter — cache, cancellation, retry, partial data, dependency health, telemetry — was a
 * contract with no runtime.
 *
 * Two behaviours carry the weight: partial data is not an error, and a stale value is shown
 * *while saying it is stale*. Getting either wrong makes a dashboard people stop trusting.
 */
import { describe, expect, it, vi } from "vitest";

import type { OttiliWidgetDefinition, WidgetData } from "@ottili/foundation-contracts/dashboard";

import {
  ProviderTimeoutError,
  WidgetDataRegistry,
  describeDataHealth,
  isStale,
  widgetsDueForRefresh,
} from "@ottili/foundation-dashboard/providers";

function definition(overrides: Partial<OttiliWidgetDefinition["data"]> = {}): OttiliWidgetDefinition {
  return {
    widgetId: "revenue",
    version: "1.0.0",
    owner: "hq",
    titleKey: "widgets.revenue",
    descriptionKey: "widgets.revenue.description",
    icon: { name: "chart" },
    supportedSizes: [{ w: 4, h: 2 }],
    defaultSize: { w: 4, h: 2 },
    minimumPermissions: [],
    renderer: "default",
    dataClassification: "internal",
    emptyBehavior: { mode: "empty-state" },
    errorBehavior: { mode: "degraded", retry: true },
    configurationSchema: { type: "object" },
    defaultConfiguration: {},
    data: { providerId: "hq.revenue", refreshPolicy: "manual", ...overrides },
  } as OttiliWidgetDefinition;
}

function request(overrides: Partial<Parameters<WidgetDataRegistry["load"]>[1]> = {}) {
  return { instanceId: "inst_1", widgetId: "revenue", configuration: {}, companyId: "cmp_acme", ...overrides };
}

function payload(overrides: Partial<WidgetData> = {}): WidgetData {
  return {
    data: { total: 1840000 },
    partial: false,
    dependencies: { ledger: "healthy" },
    fetchedAt: "2026-08-03T12:00:00Z",
    ...overrides,
  };
}

describe("resolving a provider", () => {
  it("reports an unregistered provider as a configuration problem, not a fetch failure", async () => {
    /*
     * A dashboard showing five widgets stuck loading forever is far harder to diagnose than
     * one that names the provider nobody registered (§53.4).
     */
    const registry = new WidgetDataRegistry();
    const state = await registry.load(definition(), request());
    expect(state).toMatchObject({ status: "unconfigured" });
    if (state.status !== "unconfigured") return;
    expect(state.message).toContain("hq.revenue");
  });

  it("lists the providers a set of widgets needs but does not have", () => {
    const registry = new WidgetDataRegistry();
    registry.register({ providerId: "hq.revenue", fetch: async () => payload() });
    expect(registry.missingProviders([definition(), definition({ providerId: "hq.pipeline" })])).toEqual([
      "hq.pipeline",
    ]);
  });

  it("drops every provider a product contributed", () => {
    const registry = new WidgetDataRegistry();
    registry.register({ providerId: "a", productId: "ld3", fetch: async () => payload() });
    registry.register({ providerId: "b", productId: "ld3", fetch: async () => payload() });
    registry.register({ providerId: "c", productId: "hq", fetch: async () => payload() });
    expect(registry.unregisterProduct("ld3")).toBe(2);
    expect(registry.size).toBe(1);
  });
});

describe("caching", () => {
  it("serves a fresh value from cache without calling the provider again", async () => {
    let now = 1_000;
    const fetch = vi.fn(async () => payload());
    const registry = new WidgetDataRegistry({ now: () => now });
    registry.register({ providerId: "hq.revenue", fetch });

    const def = definition({ refreshPolicy: "interval", staleTimeMs: 60_000 });
    await registry.load(def, request());
    now += 10_000;
    const second = await registry.load(def, request());

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(second).toMatchObject({ status: "ready", stale: false });
  });

  it("refetches once the value has passed its stale time", async () => {
    let now = 1_000;
    const fetch = vi.fn(async () => payload());
    const registry = new WidgetDataRegistry({ now: () => now });
    registry.register({ providerId: "hq.revenue", fetch });

    const def = definition({ refreshPolicy: "interval", staleTimeMs: 5_000 });
    await registry.load(def, request());
    now += 10_000;
    await registry.load(def, request());

    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("keys the cache on configuration, so two filtered copies do not share an answer", async () => {
    /*
     * Two instances of the same widget with different filters are two different questions.
     * Sharing a cache entry shows one widget the other's numbers.
     */
    const fetch = vi.fn(async () => payload());
    const registry = new WidgetDataRegistry();
    registry.register({ providerId: "hq.revenue", fetch });

    const def = definition({ refreshPolicy: "interval", staleTimeMs: 60_000 });
    await registry.load(def, request({ configuration: { region: "eu" } }));
    await registry.load(def, request({ configuration: { region: "us" } }));

    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("treats key order in the configuration as the same question", async () => {
    const fetch = vi.fn(async () => payload());
    const registry = new WidgetDataRegistry();
    registry.register({ providerId: "hq.revenue", fetch });

    const def = definition({ refreshPolicy: "interval", staleTimeMs: 60_000 });
    await registry.load(def, request({ configuration: { a: 1, b: 2 } }));
    await registry.load(def, request({ configuration: { b: 2, a: 1 } }));

    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("never serves a cached value under the manual policy", async () => {
    const fetch = vi.fn(async () => payload());
    const registry = new WidgetDataRegistry();
    registry.register({ providerId: "hq.revenue", fetch });

    await registry.load(definition(), request());
    await registry.load(definition(), request());
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("invalidates everything one provider cached", async () => {
    const fetch = vi.fn(async () => payload());
    const registry = new WidgetDataRegistry();
    registry.register({ providerId: "hq.revenue", fetch });

    const def = definition({ refreshPolicy: "interval", staleTimeMs: 60_000 });
    await registry.load(def, request());
    expect(registry.invalidateProvider("hq.revenue")).toBe(1);
    await registry.load(def, request());
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe("stale-while-revalidate", () => {
  it("serves the stale value immediately and says it is stale", async () => {
    /*
     * A dashboard that blanks twelve widgets on every navigation is one people stop opening.
     * What is not acceptable is showing yesterday's number as though it were current, so the
     * staleness travels with the value.
     */
    let now = 1_000;
    let call = 0;
    const registry = new WidgetDataRegistry({ now: () => now });
    registry.register({
      providerId: "hq.revenue",
      fetch: async () => payload({ data: { total: ++call } }),
    });

    const def = definition({ refreshPolicy: "stale-while-revalidate", staleTimeMs: 1_000 });
    await registry.load(def, request());
    now += 5_000;

    const second = await registry.load(def, request());
    expect(second).toMatchObject({ status: "ready", stale: true });
    if (second.status !== "ready") return;
    expect(second.data.data).toEqual({ total: 1 });
  });

  it("has the refreshed value ready for the next read", async () => {
    let now = 1_000;
    let call = 0;
    const registry = new WidgetDataRegistry({ now: () => now });
    registry.register({
      providerId: "hq.revenue",
      fetch: async () => payload({ data: { total: ++call } }),
    });

    const def = definition({ refreshPolicy: "stale-while-revalidate", staleTimeMs: 1_000 });
    await registry.load(def, request());
    now += 5_000;
    await registry.load(def, request());
    await new Promise((resolve) => setTimeout(resolve, 0));

    const third = await registry.load(def, request());
    expect(third.status).toBe("ready");
    if (third.status !== "ready") return;
    expect(third.data.data).toEqual({ total: 2 });
  });
});

describe("failures", () => {
  it("retries a failing fetch before giving up", async () => {
    let attempts = 0;
    const registry = new WidgetDataRegistry();
    registry.register({
      providerId: "hq.revenue",
      maxRetries: 2,
      fetch: async () => {
        attempts += 1;
        if (attempts < 3) throw new Error("upstream 503");
        return payload();
      },
    });

    expect((await registry.load(definition(), request())).status).toBe("ready");
    expect(attempts).toBe(3);
  });

  it("never repeats the provider's own error text", async () => {
    // Provider errors routinely carry endpoints and account identifiers.
    const registry = new WidgetDataRegistry();
    registry.register({
      providerId: "hq.revenue",
      maxRetries: 0,
      fetch: async () => {
        throw new Error("GET https://internal.ledger.svc/v1/accounts/9931 failed");
      },
    });

    const state = await registry.load(definition(), request());
    expect(state).toMatchObject({ status: "error", retryable: true });
    if (state.status !== "error") return;
    expect(state.message).not.toContain("internal.ledger");
  });

  it("times out rather than leaving a widget loading forever", async () => {
    const registry = new WidgetDataRegistry();
    registry.register({
      providerId: "hq.revenue",
      timeoutMs: 10,
      maxRetries: 0,
      fetch: () => new Promise<never>(() => {}),
    });

    const state = await registry.load(definition(), request());
    expect(state).toMatchObject({ status: "error" });
    if (state.status !== "error") return;
    expect(state.message).toContain("longer than expected");
  });

  it("treats a cancelled fetch as still loading, not as a failure", async () => {
    /*
     * A cancelled fetch is a navigation. Reporting it as an error puts a red box on a widget
     * the user has already scrolled past.
     */
    const controller = new AbortController();
    const registry = new WidgetDataRegistry();
    registry.register({
      providerId: "hq.revenue",
      maxRetries: 3,
      fetch: async () => {
        controller.abort();
        throw new DOMException("Aborted", "AbortError");
      },
    });

    const state = await registry.load(definition(), request({ signal: controller.signal }));
    expect(state).toEqual({ status: "loading" });
  });

  it("does not retry after cancellation", async () => {
    const controller = new AbortController();
    const fetch = vi.fn(async () => {
      controller.abort();
      throw new DOMException("Aborted", "AbortError");
    });
    const registry = new WidgetDataRegistry();
    registry.register({ providerId: "hq.revenue", maxRetries: 5, fetch });

    await registry.load(definition(), request({ signal: controller.signal }));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("reports telemetry for every outcome", async () => {
    const onTelemetry = vi.fn();
    const registry = new WidgetDataRegistry({ onTelemetry });
    registry.register({ providerId: "hq.revenue", maxRetries: 0, fetch: async () => payload() });

    await registry.load(definition(), request());
    expect(onTelemetry).toHaveBeenCalledWith(
      expect.objectContaining({ providerId: "hq.revenue", outcome: "miss" }),
    );
  });

  it("names the timeout error for a caller that wants to distinguish it", () => {
    expect(new ProviderTimeoutError("x", 100).name).toBe("ProviderTimeoutError");
  });
});

describe("dependency health (§22.5)", () => {
  it("says nothing when everything is healthy", () => {
    expect(describeDataHealth(payload())).toMatchObject({ degraded: false, reason: null });
  });

  it("names the upstream that could not be reached", () => {
    // A widget with a degraded dependency shows its data *and* says what is missing. Hiding
    // the caveat is how a number gets quoted in a meeting.
    const health = describeDataHealth(
      payload({ partial: true, dependencies: { ledger: "healthy", fx: "unavailable" } }),
    );
    expect(health.degraded).toBe(true);
    expect(health.reason).toContain("fx");
    expect(health.unhealthy).toEqual(["fx"]);
  });

  it("distinguishes slow from missing", () => {
    const health = describeDataHealth(payload({ dependencies: { fx: "degraded" } }));
    expect(health.reason).toContain("slightly out of date");
  });

  it("reads a list of several upstreams naturally", () => {
    const health = describeDataHealth(
      payload({ dependencies: { fx: "unavailable", tax: "unavailable", ledger: "unavailable" } }),
    );
    expect(health.reason).toContain("fx, tax and ledger");
  });

  it("treats absent data as not degraded rather than as broken", () => {
    expect(describeDataHealth(null).degraded).toBe(false);
  });
});

describe("refresh scheduling", () => {
  it("marks a value stale once its own staleAt passes", () => {
    const data = payload({ staleAt: "2026-08-03T12:00:00Z" });
    expect(isStale(data, new Date("2026-08-03T11:59:00Z"))).toBe(false);
    expect(isStale(data, new Date("2026-08-03T12:01:00Z"))).toBe(true);
  });

  it("selects only the interval widgets that are due", () => {
    // Twelve widgets share one timer rather than starting twelve of their own.
    const due = widgetsDueForRefresh(
      [
        {
          instanceId: "a",
          definition: definition({ refreshPolicy: "interval", staleTimeMs: 60_000 }),
          fetchedAt: "2026-08-03T11:00:00Z",
        },
        {
          instanceId: "b",
          definition: definition({ refreshPolicy: "interval", staleTimeMs: 60_000 }),
          fetchedAt: "2026-08-03T11:59:30Z",
        },
        { instanceId: "c", definition: definition({ refreshPolicy: "manual" }) },
      ],
      new Date("2026-08-03T12:00:00Z"),
    );
    expect(due).toEqual(["a"]);
  });
});
