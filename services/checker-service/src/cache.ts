export interface CacheStore {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlMs: number): Promise<void>;
  delete(key: string): Promise<void>;
  clearByPrefix(prefix: string): Promise<number>;
}

type MemoryEntry = {
  value: unknown;
  expiresAt: number;
};

export class MemoryCacheStore implements CacheStore {
  private readonly store = new Map<string, MemoryEntry>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  async get<T>(key: string): Promise<T | null> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.store.delete(key);
      return null;
    }
    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttlMs: number): Promise<void> {
    this.store.set(key, { value, expiresAt: this.now() + ttlMs });
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async clearByPrefix(prefix: string): Promise<number> {
    let count = 0;
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        count += 1;
      }
    }
    return count;
  }
}

export type CloudflareKvConfig = {
  accountId: string;
  namespaceId: string;
  apiToken: string;
};

// Uses Cloudflare Workers KV REST API (free, no credit card) backed by a local
// in-memory L1 cache so warm serverless instances avoid redundant network hops.
export class CloudflareKvCacheStore implements CacheStore {
  private readonly l1: MemoryCacheStore;

  constructor(
    private readonly config: CloudflareKvConfig,
    private readonly fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> = fetch,
    now: () => number = () => Date.now(),
  ) {
    this.l1 = new MemoryCacheStore(now);
  }

  private valueUrl(key: string): string {
    return `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(this.config.accountId)}/storage/kv/namespaces/${encodeURIComponent(this.config.namespaceId)}/values/${encodeURIComponent(key)}`;
  }

  private headers(): Record<string, string> {
    return { Authorization: `Bearer ${this.config.apiToken}` };
  }

  async get<T>(key: string): Promise<T | null> {
    const local = await this.l1.get<T>(key);
    if (local !== null) return local;
    try {
      const res = await this.fetchImpl(this.valueUrl(key), {
        headers: this.headers(),
        signal: AbortSignal.timeout(4_000),
      });
      if (!res.ok) return null;
      const parsed = (await res.json()) as { value: T; expiresAt: number };
      if (!parsed || typeof parsed.expiresAt !== "number" || parsed.expiresAt <= Date.now()) {
        return null;
      }
      await this.l1.set(key, parsed.value, parsed.expiresAt - Date.now());
      return parsed.value;
    } catch {
      return null;
    }
  }

  async set<T>(key: string, value: T, ttlMs: number): Promise<void> {
    await this.l1.set(key, value, ttlMs);
    const ttlSeconds = Math.max(60, Math.ceil(ttlMs / 1000));
    try {
      await this.fetchImpl(`${this.valueUrl(key)}?expiration_ttl=${ttlSeconds}`, {
        method: "PUT",
        headers: { ...this.headers(), "Content-Type": "application/json" },
        body: JSON.stringify({ value, expiresAt: Date.now() + ttlMs }),
        signal: AbortSignal.timeout(4_000),
      });
    } catch {
      // Best-effort KV write; L1 memory cache remains active.
    }
  }

  async delete(key: string): Promise<void> {
    await this.l1.delete(key);
    try {
      await this.fetchImpl(this.valueUrl(key), {
        method: "DELETE",
        headers: this.headers(),
        signal: AbortSignal.timeout(4_000),
      });
    } catch {
      // Best-effort delete.
    }
  }

  async clearByPrefix(prefix: string): Promise<number> {
    return this.l1.clearByPrefix(prefix);
  }
}

export function createDefaultCacheStore(): CacheStore {
  const accountId = process.env.CF_ACCOUNT_ID?.trim();
  const namespaceId = process.env.CF_KV_NAMESPACE_ID?.trim();
  const apiToken = process.env.CF_KV_API_TOKEN?.trim();
  if (accountId && namespaceId && apiToken) {
    return new CloudflareKvCacheStore({ accountId, namespaceId, apiToken });
  }
  return new MemoryCacheStore();
}
