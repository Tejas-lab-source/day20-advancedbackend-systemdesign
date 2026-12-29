// The heart of the mini CDN: HIT, MISS, STALE, TTL and purge. No HTTP here, so it is easy to test.
import type { Lifetime } from "./cachePolicy.ts";

export type OriginFile = { body: string; contentType: string; lifetime: Lifetime | null };
export type CacheResult = { status: "HIT" | "MISS" | "STALE"; file: OriginFile; ageMs: number };
type Entry = { file: OriginFile; storedAt: number; freshUntil: number; staleUntil: number };

/** After the origin fails, serve the old copy at once for this long before asking again. */
const ORIGIN_RETRY_PAUSE_MS = 2000;

export class EdgeCache {
  private entries = new Map<string, Entry>();
  private inFlight = new Map<string, Promise<OriginFile>>();
  private maxEntries: number;
  private now: () => number;
  originFetches = 0;

  constructor(maxEntries = 100, now: () => number = Date.now) {
    this.maxEntries = maxEntries;
    this.now = now; // tests pass a fake clock, so they never need to wait
  }

  get size(): number {
    return this.entries.size;
  }

  async get(key: string, fetchFromOrigin: () => Promise<OriginFile>): Promise<CacheResult> {
    const entry = this.entries.get(key);
    if (entry && this.now() < entry.freshUntil) {
      this.markAsRecentlyUsed(key, entry);
      return this.result("HIT", entry);
    }

    try {
      const file = await this.fetchOnce(key, fetchFromOrigin);
      return { status: "MISS", file, ageMs: 0 };
    } catch (error) {
      // The origin is down. An old copy is better than an error page.
      if (entry && this.now() < entry.staleUntil) return this.result("STALE", entry);
      throw error;
    }
  }

  /** Remove one file, or everything when no key is given. Returns how many copies were removed. */
  purge(key?: string): number {
    const removed = key === undefined ? this.entries.size : Number(this.entries.has(key));
    if (key === undefined) {
      this.entries.clear();
      this.inFlight.clear();
      this.pausedUntil.clear();
    } else {
      this.entries.delete(key);
      this.inFlight.delete(key);
      this.pausedUntil.delete(key);
    }
    return removed;
  }

  private pausedUntil = new Map<string, number>();

  /** If 50 users miss the same file together, the origin gets 1 request, not 50. */
  private fetchOnce(key: string, fetchFromOrigin: () => Promise<OriginFile>): Promise<OriginFile> {
    if (this.now() < (this.pausedUntil.get(key) ?? 0)) return Promise.reject(new Error("origin was down a moment ago"));
    const running = this.inFlight.get(key);
    if (running) return running;

    this.originFetches++;
    const request: Promise<OriginFile> = fetchFromOrigin().then(
      (file) => {
        // A purge during the fetch forgets this request, so an old file cannot sneak back in.
        if (this.inFlight.get(key) === request) this.store(key, file);
        return file;
      },
      (error) => {
        // Only pause when there is an old copy to serve; otherwise keep trying for the user.
        if (this.entries.has(key)) this.pausedUntil.set(key, this.now() + ORIGIN_RETRY_PAUSE_MS);
        throw error;
      },
    ).finally(() => {
      if (this.inFlight.get(key) === request) this.inFlight.delete(key);
    });
    this.inFlight.set(key, request);
    return request;
  }

  private store(key: string, file: OriginFile): void {
    this.entries.delete(key);
    this.pausedUntil.delete(key);
    if (!file.lifetime) return;
    const storedAt = this.now();
    const freshUntil = storedAt + file.lifetime.freshMs;
    this.entries.set(key, { file, storedAt, freshUntil, staleUntil: freshUntil + file.lifetime.staleIfErrorMs });
    // A Map remembers insertion order, so the first key is the least recently used one.
    if (this.entries.size > this.maxEntries) this.purge(this.entries.keys().next().value);
  }

  private markAsRecentlyUsed(key: string, entry: Entry): void {
    this.entries.delete(key);
    this.entries.set(key, entry);
  }

  private result(status: "HIT" | "STALE", entry: Entry): CacheResult {
    return { status, file: entry.file, ageMs: this.now() - entry.storedAt };
  }
}
