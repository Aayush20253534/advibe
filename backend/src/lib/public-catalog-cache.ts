import {randomUUID} from "node:crypto";

// Only these non-personal, published catalog shapes can enter this cache.
// Keep user-supplied location search, GPS filters, and identifiers out of cache keys.
export type PublicCatalogKey = "pilot-city" | "cities" | "zones" | "locations:6" | "locations:20";

const redisSeconds = 15;
const fallbackMs = 10_000;
const maxPayloadBytes = 128 * 1024;
const ioMs = 125;

export interface PublicCatalogStore {
  read(key: PublicCatalogKey): Promise<{generation: string; serialized: string | null} | null>;
  fill(key: PublicCatalogKey, generation: string, serialized: string): Promise<void>;
  advance(): Promise<void>;
}

function readValue<T extends object>(serialized: string | null): T | undefined {
  if (!serialized || Buffer.byteLength(serialized) > maxPayloadBytes) return undefined;
  try {
    const candidate: unknown = JSON.parse(serialized);
    return candidate && typeof candidate === "object" && !Array.isArray(candidate) ? candidate as T : undefined;
  } catch { return undefined; }
}

async function bounded<T>(run: () => Promise<T>): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run(),
      new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), ioMs); }),
    ]);
  } catch {
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function createPublicCatalogCache(store?: PublicCatalogStore, now = Date.now) {
  const local = new Map<PublicCatalogKey, {body: object; until: number}>();
  const loading = new Map<PublicCatalogKey, Promise<object>>();
  let revision = 0;
  let bypassRemoteUntil = 0;
  let invalidations = 0;
  async function load<T extends object>(key: PublicCatalogKey, fetchFresh: () => Promise<T>): Promise<T> {
    const version = revision;
    // Reads never wait on connection/reconnection. When the shared store is
    // healthy, use it instead of L1 so invalidation works across all instances.
    const shared = store && invalidations === 0 && now() >= bypassRemoteUntil ?
      await bounded(() => store.read(key)) : null;
    if (version === revision && invalidations === 0) {
      if (shared) {
        const hit = readValue<T>(shared.serialized);
        if (hit) return hit;
      } else {
        const hit = local.get(key);
        if (hit && hit.until > now()) return hit.body as T;
      }
    }
    const body = await fetchFresh();
    if (version === revision && invalidations === 0) {
      const serialized = JSON.stringify(body);
      if (Buffer.byteLength(serialized) <= maxPayloadBytes) {
        local.set(key, {body, until: now() + fallbackMs});
        // Catalog responses don't block on SET; it writes to the generation
        // read before the query, never over an admin mutation's new generation.
        if (shared && store) void bounded(() => store.fill(key, shared.generation, serialized));
      }
    }
    return body;
  }
  return {
    get<T extends object>(key: PublicCatalogKey, fetchFresh: () => Promise<T>): Promise<T> {
      const pending = loading.get(key);
      if (pending) return pending as Promise<T>;
      const current = load(key, fetchFresh);
      loading.set(key, current);
      const forget = () => { if (loading.get(key) === current) loading.delete(key); };
      void current.then(forget, forget);
      return current;
    },
    async invalidate(): Promise<void> {
      ++revision;
      ++invalidations;
      local.clear();
      loading.clear();
      try {
        if (store && !await bounded(async () => { await store.advance(); return true; })) {
          // Don't accept a previously cached shared value after an unavailable
          // invalidation. Remote entries remain bounded by their own TTL.
          bypassRemoteUntil = now() + redisSeconds * 1000;
        }
      } finally {
        --invalidations;
      }
    },
  };
}

export function upstashPublicCatalogStore(
  rawUrl: string | undefined, token: string | undefined, scope: "pilot" | "nonproduction",
  onReady?: () => void, fetcher: typeof fetch = fetch,
): PublicCatalogStore | undefined {
  if (!rawUrl || !token?.trim()) return undefined;
  let url: URL;
  try { url = new URL(rawUrl); } catch { return undefined; }
  // Do not forward an Upstash credential to a different host or via redirects.
  if (url.protocol !== "https:" || !url.hostname.endsWith(".upstash.io") ||
      url.port || url.username || url.password || url.hash || url.search || url.pathname !== "/") return undefined;
  const prefix = "blinkmyad:public-catalog:v1:" + scope + ":";
  const generationKey = prefix + "generation";
  let connected = false;
  async function command(args: (string | number)[], signal: AbortSignal): Promise<string | null> {
    const response = await fetcher(url.origin, {
      method: "POST", headers: {"Authorization": "Bearer " + token, "Content-Type": "application/json"},
      body: JSON.stringify(args), redirect: "error", signal,
    });
    if (!response.ok) throw new Error("Catalog cache unavailable");
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== "object" || "error" in payload || !("result" in payload) ||
        (payload.result !== null && typeof payload.result !== "string")) throw new Error("Invalid catalog cache response");
    if (!connected) { connected = true; onReady?.(); }
    return payload.result;
  }
  return {
    async read(key) {
      const signal = AbortSignal.timeout(ioMs);
      let generation = await command(["GET", generationKey], signal);
      if (!generation) {
        const candidate = randomUUID();
        const wrote = await command(["SET", generationKey, candidate, "NX"], signal);
        generation = wrote === "OK" ? candidate : await command(["GET", generationKey], signal);
      }
      if (!generation || !/^[a-f0-9-]{36}$/.test(generation)) return null;
      return {generation, serialized: await command(["GET", prefix + generation + ":" + key], signal)};
    },
    async fill(key, generation, serialized) {
      await command(["SET", prefix + generation + ":" + key, serialized, "EX", redisSeconds], AbortSignal.timeout(ioMs));
    },
    async advance() {
      await command(["SET", generationKey, randomUUID()], AbortSignal.timeout(ioMs));
    },
  };
}
