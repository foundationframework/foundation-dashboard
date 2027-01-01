/**
 * Widget data providers — SoT §22.5.
 *
 * Every widget definition declares `data.providerId`, and until now nothing resolved it.
 * The contract for what a provider returns — `WidgetData`, with partial data and dependency
 * health as first-class fields — existed with no runtime behind it, which meant each
 * product would have written its own fetching layer and, more importantly, its own answer
 * to the questions this chapter already answers:
 *
 *   Types · Cache · Cancellation · Retry · Partial Data · Dependency Health · Telemetry
 *
 * Two of those decide whether a dashboard is trustworthy.
 *
 * **Partial data is not an error.** A revenue widget whose currency service is down should
 * show the numbers it has and say the conversion is stale — not a red box. Rendering an
 * error for a partial result throws away information the user could act on; rendering it as
 * complete is worse, because they act on it believing it whole.
 *
 * **A stale value is shown while it refreshes.** `stale-while-revalidate` exists because a
 * dashboard that blanks twelve widgets on every navigation is a dashboard people stop
 * opening. What is not acceptable is showing stale data *silently*, so staleness travels
 * with the value.
 *
 * Ported from Foundation v1 (packages/foundation/dashboard/src/providers.ts) unchanged. A
 * provider itself (its `fetch`) is injected by the caller, so this file has no dependency on
 * how data actually gets fetched — no capability-port wiring needed to port it.
 */
import type {
  DashboardBreakpoint,
  OttiliWidgetDefinition,
  WidgetData,
} from "@ottili/foundation-contracts/dashboard";

export interface ProviderRequest {
  instanceId: string;
  widgetId: string;
  configuration: unknown;
  companyId: string;
  /** Cooperative cancellation — a widget scrolled out of view or a dashboard switched. */
  signal?: AbortSignal;
  breakpoint?: DashboardBreakpoint;
}

export interface WidgetDataProvider<T = unknown> {
  providerId: string;
  productId?: string;
  fetch(request: ProviderRequest): Promise<WidgetData<T>>;
  /** Overrides the registry default. A slow report may legitimately need longer. */
  timeoutMs?: number;
  /** How many times a failure is retried. Zero for anything that mutates. */
  maxRetries?: number;
}

export type WidgetDataState<T = unknown> =
  | { status: "loading" }
  | { status: "ready"; data: WidgetData<T>; stale: boolean }
  | { status: "error"; message: string; retryable: boolean }
  /** The provider a widget names does not exist — a configuration error, not a fetch error. */
  | { status: "unconfigured"; message: string };

export interface ProviderTelemetry {
  providerId: string;
  instanceId: string;
  durationMs: number;
  outcome: "hit" | "miss" | "error" | "timeout" | "cancelled";
  /** True when the result was served from cache while a refresh ran behind it. */
  servedStale?: boolean;
}

export interface RegistryOptions {
  defaultTimeoutMs?: number;
  defaultMaxRetries?: number;
  /** Reports every fetch. Wired to metrics, never to the customer. */
  onTelemetry?: (entry: ProviderTelemetry) => void;
  now?: () => number;
}

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_RETRIES = 1;

interface CacheEntry {
  data: WidgetData;
  storedAt: number;
  /** In flight, so a second widget asking for the same thing joins rather than refetches. */
  inflight?: Promise<WidgetData>;
}

/**
 * The registry.
 *
 * Cache keys are `providerId + instanceId + JSON(configuration)` — configuration is part of
 * the key because two instances of the same widget with different filters are two different
 * questions, and sharing a cache entry between them shows one widget the other's answer.
 */
export class WidgetDataRegistry {
  private readonly providers = new Map<string, WidgetDataProvider>();
  private readonly cache = new Map<string, CacheEntry>();
  private readonly options: RegistryOptions;

  constructor(options: RegistryOptions = {}) {
    this.options = options;
  }

  register<T>(provider: WidgetDataProvider<T>): void {
    this.providers.set(provider.providerId, provider as WidgetDataProvider);
  }

  registerAll(providers: readonly WidgetDataProvider[]): void {
    for (const provider of providers) this.register(provider);
  }

  unregister(providerId: string): boolean {
    return this.providers.delete(providerId);
  }

  /** Drops every provider a product contributed — the §33.4 kill-switch path. */
  unregisterProduct(productId: string): number {
    let removed = 0;
    for (const [id, provider] of this.providers) {
      if (provider.productId === productId) {
        this.providers.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  has(providerId: string): boolean {
    return this.providers.has(providerId);
  }

  get size(): number {
    return this.providers.size;
  }

  /**
   * Widgets whose provider is not registered.
   *
   * Surfaced deliberately rather than discovered at render: a dashboard that silently shows
   * five widgets stuck loading forever is harder to diagnose than one that names the missing
   * provider (§53.4).
   */
  missingProviders(definitions: readonly OttiliWidgetDefinition[]): string[] {
    return [
      ...new Set(
        definitions
          .filter((definition) => !this.providers.has(definition.data.providerId))
          .map((definition) => definition.data.providerId),
      ),
    ];
  }

  invalidate(predicate?: (key: string) => boolean): number {
    if (!predicate) {
      const size = this.cache.size;
      this.cache.clear();
      return size;
    }
    let removed = 0;
    for (const key of [...this.cache.keys()]) {
      if (predicate(key)) {
        this.cache.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  /** Invalidates everything an event touched — the §22.4 `refreshPolicy: "event"` path. */
  invalidateProvider(providerId: string): number {
    return this.invalidate((key) => key.startsWith(`${providerId}::`));
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  private key(definition: OttiliWidgetDefinition, request: ProviderRequest): string {
    return `${definition.data.providerId}::${request.instanceId}::${stableJson(request.configuration)}`;
  }

  /**
   * Fetches a widget's data, honouring its refresh policy.
   *
   * Returns a state rather than throwing, because every failure mode here has a different
   * correct rendering: a missing provider is a configuration problem an administrator fixes,
   * a timeout is retryable, and a cancelled fetch is not a failure at all.
   */
  async load<T>(
    definition: OttiliWidgetDefinition,
    request: ProviderRequest,
  ): Promise<WidgetDataState<T>> {
    const provider = this.providers.get(definition.data.providerId);
    if (!provider) {
      return {
        status: "unconfigured",
        message: `No data provider is registered for “${definition.data.providerId}”.`,
      };
    }

    const key = this.key(definition, request);
    const cached = this.cache.get(key);
    const startedAt = this.now();

    if (cached && definition.data.refreshPolicy !== "manual") {
      const age = startedAt - cached.storedAt;
      const staleTime = definition.data.staleTimeMs ?? 0;
      const fresh = staleTime > 0 && age < staleTime;

      if (fresh) {
        this.report({ providerId: provider.providerId, instanceId: request.instanceId, durationMs: 0, outcome: "hit" });
        return { status: "ready", data: cached.data as WidgetData<T>, stale: false };
      }

      if (definition.data.refreshPolicy === "stale-while-revalidate") {
        /*
         * Serve the stale value and refresh behind it. The staleness is reported on the
         * result — a dashboard that shows yesterday's number as though it were current is
         * worse than one that blanks, because nobody can tell.
         */
        if (!cached.inflight) {
          cached.inflight = this.fetchWithPolicy(provider, request)
            .then((data) => {
              this.cache.set(key, { data, storedAt: this.now() });
              return data;
            })
            .catch(() => cached.data)
            .finally(() => {
              const entry = this.cache.get(key);
              if (entry) delete entry.inflight;
            });
        }
        this.report({
          providerId: provider.providerId,
          instanceId: request.instanceId,
          durationMs: 0,
          outcome: "hit",
          servedStale: true,
        });
        return { status: "ready", data: cached.data as WidgetData<T>, stale: true };
      }
    }

    // A second widget asking the same question joins the in-flight request rather than
    // starting a duplicate one.
    if (cached?.inflight) {
      const data = await cached.inflight;
      return { status: "ready", data: data as WidgetData<T>, stale: false };
    }

    try {
      const promise = this.fetchWithPolicy(provider, request);
      this.cache.set(key, { data: cached?.data ?? EMPTY_DATA, storedAt: cached?.storedAt ?? 0, inflight: promise });

      const data = await promise;
      this.cache.set(key, { data, storedAt: this.now() });
      this.report({
        providerId: provider.providerId,
        instanceId: request.instanceId,
        durationMs: this.now() - startedAt,
        outcome: "miss",
      });
      return { status: "ready", data: data as WidgetData<T>, stale: false };
    } catch (error) {
      this.cache.delete(key);
      const cancelled = isAbortError(error) || request.signal?.aborted === true;
      const timedOut = error instanceof ProviderTimeoutError;

      this.report({
        providerId: provider.providerId,
        instanceId: request.instanceId,
        durationMs: this.now() - startedAt,
        outcome: cancelled ? "cancelled" : timedOut ? "timeout" : "error",
      });

      if (cancelled) {
        // A cancelled fetch is a navigation, not a failure. Reporting it as an error puts a
        // red box on a widget the user has already scrolled past.
        return { status: "loading" };
      }
      return {
        status: "error",
        // Never the provider's own message: it routinely carries endpoints and ids.
        message: timedOut ? "This is taking longer than expected." : "This could not be loaded.",
        retryable: true,
      };
    }
  }

  private async fetchWithPolicy(
    provider: WidgetDataProvider,
    request: ProviderRequest,
  ): Promise<WidgetData> {
    const timeoutMs = provider.timeoutMs ?? this.options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    const maxRetries = provider.maxRetries ?? this.options.defaultMaxRetries ?? DEFAULT_MAX_RETRIES;

    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      if (request.signal?.aborted) throw new DOMException("Aborted", "AbortError");
      try {
        return await withTimeout(provider.fetch(request), timeoutMs, provider.providerId);
      } catch (error) {
        // A cancellation is never retried — the caller has already moved on.
        if (isAbortError(error) || request.signal?.aborted) throw error;
        lastError = error;
      }
    }
    throw lastError;
  }

  private report(entry: ProviderTelemetry): void {
    this.options.onTelemetry?.(entry);
  }
}

const EMPTY_DATA: WidgetData = { data: null, partial: false, dependencies: {}, fetchedAt: "" };

export class ProviderTimeoutError extends Error {
  constructor(providerId: string, timeoutMs: number) {
    super(`Provider ${providerId} did not respond within ${timeoutMs}ms`);
    this.name = "ProviderTimeoutError";
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, providerId: string): Promise<T> {
  let handle: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        handle = setTimeout(() => reject(new ProviderTimeoutError(providerId, timeoutMs)), timeoutMs);
      }),
    ]);
  } finally {
    if (handle !== undefined) clearTimeout(handle);
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/** Stable across key order, so an equivalent configuration hits the same cache entry. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) => {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return entry;
    return Object.fromEntries(
      Object.entries(entry as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)),
    );
  });
}

// --- Reading a result (SoT §22.5) -----------------------------------------------------------

export interface DataHealth {
  /** Something is wrong that the user should know about. */
  degraded: boolean;
  /** Customer-safe explanation, or null when everything is fine. */
  reason: string | null;
  /** Upstreams that are not healthy, for a detail view. */
  unhealthy: readonly string[];
}

/**
 * Turns dependency health into one statement.
 *
 * The rule it encodes: a widget with a degraded dependency shows its data **and** says what
 * is missing. Hiding the caveat is how a number gets quoted in a meeting; hiding the number
 * is how the widget stops being used.
 */
export function describeDataHealth(data: WidgetData | null): DataHealth {
  if (!data) return { degraded: false, reason: null, unhealthy: [] };

  const unhealthy = Object.entries(data.dependencies)
    .filter(([, health]) => health !== "healthy")
    .map(([name]) => name);

  if (unhealthy.length === 0 && !data.partial) {
    return { degraded: false, reason: null, unhealthy: [] };
  }

  const unavailable = Object.entries(data.dependencies)
    .filter(([, health]) => health === "unavailable")
    .map(([name]) => name);

  return {
    degraded: true,
    reason:
      unavailable.length > 0
        ? `Some figures are missing because ${listOf(unavailable)} could not be reached.`
        : data.partial
          ? "Some figures are incomplete."
          : `${listOf(unhealthy)} responded slowly, so this may be slightly out of date.`,
    unhealthy,
  };
}

function listOf(names: readonly string[]): string {
  if (names.length === 1) return names[0]!;
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** Whether a cached value has passed its own stale time. */
export function isStale(data: WidgetData, now: Date = new Date()): boolean {
  if (!data.staleAt) return false;
  return Date.parse(data.staleAt) <= now.getTime();
}

/**
 * Which widget instances an interval policy should refresh now.
 *
 * Kept out of the components so twelve widgets share one timer rather than starting twelve.
 */
export function widgetsDueForRefresh(
  entries: readonly { instanceId: string; definition: OttiliWidgetDefinition; fetchedAt?: string }[],
  now: Date = new Date(),
): string[] {
  return entries
    .filter((entry) => entry.definition.data.refreshPolicy === "interval")
    .filter((entry) => {
      const staleTime = entry.definition.data.staleTimeMs;
      if (!staleTime || !entry.fetchedAt) return true;
      return now.getTime() - Date.parse(entry.fetchedAt) >= staleTime;
    })
    .map((entry) => entry.instanceId);
}
