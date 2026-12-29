// Pure rules: "what name do we store a file under?" and "for how long may we keep it?"

/** Tracking parameters do not change the file, so they must not create extra copies. */
const IGNORED_PARAMS = /^(utm_.*|fbclid|gclid)$/;

/** Two URLs with the same cache key share one stored copy. */
export function cacheKey(method: string, url: string): string {
  const parsed = new URL(url, "http://edge");
  const params = [...parsed.searchParams]
    .filter(([name]) => !IGNORED_PARAMS.test(name))
    .sort(([a], [b]) => a.localeCompare(b)); // ?a=1&b=2 and ?b=2&a=1 are the same file
  const query = new URLSearchParams(params).toString();
  return `${method} ${parsed.pathname}${query ? `?${query}` : ""}`;
}

export type Lifetime = { freshMs: number; staleIfErrorMs: number };

/** Returns null when the answer must not be stored in a shared cache. */
export function readLifetime(status: number, cacheControl: string | null, hasSetCookie: boolean): Lifetime | null {
  const header = cacheControl ?? "";
  // A private answer or a login cookie saved here would be shown to other users.
  if (status !== 200 || hasSetCookie || /\b(private|no-store|no-cache)\b/i.test(header)) return null;

  const seconds = (name: string) => Number(new RegExp(`\\b${name}=(\\d+)`, "i").exec(header)?.[1] ?? 0);
  // s-maxage is the TTL meant only for shared caches, so it wins over max-age.
  const freshMs = (seconds("s-maxage") || seconds("max-age")) * 1000;
  return freshMs > 0 ? { freshMs, staleIfErrorMs: seconds("stale-if-error") * 1000 } : null;
}
