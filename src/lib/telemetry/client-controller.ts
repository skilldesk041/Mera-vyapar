"use client";

export interface MonitoringBudgetStats {
  totalRequests: number;
  cacheHits: number;
  duplicatesPrevented: number;
  failedRequests: number;
  requestsByView: Record<string, number>;
}

interface CacheEntry {
  data: Record<string, unknown>;
  expiresAt: number;
}

const CACHE_TTL_MS: Record<string, number> = {
  traffic: 10_000,
  overview: 45_000,
  forensics: 300_000,
  explorer: 60_000,
  quotas: 60_000,
  costs: 120_000,
  health: 30_000,
};

class MonitoringClientController {
  private cache = new Map<string, CacheEntry>();
  private inFlight = new Map<string, Promise<Record<string, unknown>>>();
  private activeAbort: AbortController | null = null;
  private stats: MonitoringBudgetStats = {
    totalRequests: 0,
    cacheHits: 0,
    duplicatesPrevented: 0,
    failedRequests: 0,
    requestsByView: {},
  };

  getStats(): MonitoringBudgetStats {
    return {
      ...this.stats,
      requestsByView: { ...this.stats.requestsByView },
    };
  }

  invalidateCache(view?: string): void {
    if (!view) {
      this.cache.clear();
      return;
    }
    for (const key of this.cache.keys()) {
      if (key.startsWith(`${view}:`)) {
        this.cache.delete(key);
      }
    }
  }

  async fetchView(
    view: string,
    range: string,
    query?: string,
    options?: { bypassCache?: boolean }
  ): Promise<Record<string, unknown>> {
    const key = `${view}:${range}:${query || ""}`;
    const now = Date.now();

    if (!options?.bypassCache) {
      const cached = this.cache.get(key);
      if (cached && cached.expiresAt > now) {
        this.stats.cacheHits += 1;
        return cached.data;
      }
    }

    const existing = this.inFlight.get(key);
    if (existing) {
      this.stats.duplicatesPrevented += 1;
      return existing;
    }

    if (this.activeAbort) {
      this.activeAbort.abort();
    }
    const controller = new AbortController();
    this.activeAbort = controller;

    const params = new URLSearchParams({ view, range });
    if (view === "forensics" && query) params.set("id", query);
    if (view === "explorer" && query) params.set("q", query);

    const promise = this.fetchWithBoundedRetry(
      `/api/su/monitoring?${params.toString()}`,
      controller.signal,
      view
    )
      .then((json) => {
        const ttl = CACHE_TTL_MS[view] ?? 60_000;
        this.cache.set(key, { data: json, expiresAt: Date.now() + ttl });
        return json;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });

    this.inFlight.set(key, promise);
    return promise;
  }

  private async fetchWithBoundedRetry(
    url: string,
    signal: AbortSignal,
    view: string,
    attempt = 0
  ): Promise<Record<string, unknown>> {
    this.stats.totalRequests += 1;
    this.stats.requestsByView[view] = (this.stats.requestsByView[view] || 0) + 1;

    try {
      const res = await fetch(url, { signal });
      const json = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        throw new Error(String(json.error || `HTTP ${res.status}`));
      }
      return json;
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw err;
      }
      this.stats.failedRequests += 1;
      if (attempt < 2) {
        const backoffMs = Math.min(4000, 500 * 2 ** attempt + Math.random() * 250);
        await new Promise((r) => setTimeout(r, backoffMs));
        if (!signal.aborted) {
          return this.fetchWithBoundedRetry(url, signal, view, attempt + 1);
        }
      }
      throw err;
    }
  }
}

export const monitoringController = new MonitoringClientController();
