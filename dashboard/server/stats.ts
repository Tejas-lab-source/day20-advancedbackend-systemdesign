// Counts what the USER side of the system saw. The load generator reports every request here.
// Nothing is estimated: a number on the dashboard is a count of real requests.

export type Kind = "files" | "app" | "orders";
export type Sample = {
  kind: Kind;
  at: number; // time in ms
  ms: number; // how long the user waited
  ok: boolean;
  reason?: string; // why it failed
  group?: string; // app: server name; files: HIT, MISS or STALE; orders: pricing version
  edge?: string; // files only
  user?: string; // app only
};
export type Count = { ok: number; failed: number };
export type Phase = { name: string; startedAt: number; counts: Record<Kind, Count>; cache: Record<string, number> };

const HISTORY_SECONDS = 60;
const WINDOW_MS = 10_000; // "right now" on the dashboard means the last 10 seconds

const emptyCounts = (): Record<Kind, Count> => ({
  files: { ok: 0, failed: 0 },
  app: { ok: 0, failed: 0 },
  orders: { ok: 0, failed: 0 },
});

export function percent(part: number, whole: number): number | null {
  return whole === 0 ? null : Math.round((part / whole) * 1000) / 10;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.floor((sorted.length - 1) / 2)] * 10) / 10;
}

function countBy(samples: Sample[], pick: (sample: Sample) => string | undefined): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const sample of samples) {
    const name = pick(sample);
    if (name) counts[name] = (counts[name] ?? 0) + 1;
  }
  return counts;
}

export class Stats {
  private recent: (Sample & { sameServer?: boolean })[] = [];
  private lastServerOfUser = new Map<string, string>();
  private totals = emptyCounts();
  private phase: Phase | null = null;

  record(sample: Sample): void {
    let sameServer: boolean | undefined;
    if (sample.kind === "app" && sample.ok && sample.user && sample.group) {
      const last = this.lastServerOfUser.get(sample.user);
      if (last) sameServer = last === sample.group;
      this.lastServerOfUser.set(sample.user, sample.group);
    }
    this.recent.push({ ...sample, sameServer });

    const result = sample.ok ? "ok" : "failed";
    this.totals[sample.kind][result]++;
    if (this.phase) {
      this.phase.counts[sample.kind][result]++;
      if (sample.kind === "files" && sample.group) {
        this.phase.cache[sample.group] = (this.phase.cache[sample.group] ?? 0) + 1;
      }
    }
  }

  /** Start a fresh count, for example "since app-2 was killed". */
  startPhase(name: string, now = Date.now()): void {
    this.phase = { name, startedAt: now, counts: emptyCounts(), cache: {} };
  }

  currentPhase(): Phase | null {
    return structuredClone(this.phase);
  }

  reset(): void {
    this.recent = [];
    this.lastServerOfUser.clear();
    this.totals = emptyCounts();
    this.phase = null;
  }

  snapshot(now = Date.now()) {
    const oldest = (Math.floor(now / 1000) - HISTORY_SECONDS) * 1000;
    this.recent = this.recent.filter((sample) => sample.at >= oldest);

    const window = this.recent.filter((sample) => sample.at > now - WINDOW_MS);
    const okOf = (kind: Kind) => window.filter((sample) => sample.kind === kind && sample.ok);
    const files = okOf("files");
    const app = okOf("app");
    const orders = okOf("orders");

    const cache = countBy(files, (sample) => sample.group);
    const servedByEdge = (cache.HIT ?? 0) + (cache.STALE ?? 0);
    const withHistory = app.filter((sample) => sample.sameServer !== undefined);
    const versions = countBy(orders, (sample) => sample.group);

    return {
      requestsPerSecond: window.length / (WINDOW_MS / 1000),
      totals: this.totals,
      phase: this.phase,
      files: {
        cache,
        // Failed requests count too. Without them the rate would look good during an outage.
        hitRate: percent(servedByEdge, window.filter((sample) => sample.kind === "files").length),
        byEdge: countBy(files, (sample) => sample.edge),
        medianHitMs: median(files.filter((sample) => sample.group === "HIT").map((sample) => sample.ms)),
        medianMissMs: median(files.filter((sample) => sample.group === "MISS").map((sample) => sample.ms)),
      },
      app: {
        byServer: countBy(app, (sample) => sample.group),
        history: this.perSecond(now),
        sameServerPercent: percent(withHistory.filter((sample) => sample.sameServer).length, withHistory.length),
        medianMs: median(app.map((sample) => sample.ms)),
      },
      orders: {
        byVersion: versions,
        canaryPercent: percent(versions.v2 ?? 0, orders.length),
      },
    };
  }

  /** One row per finished second, oldest first: how many requests each app server answered. */
  private perSecond(now: number): Record<string, number>[] {
    const currentSecond = Math.floor(now / 1000);
    const rows: Record<string, number>[] = Array.from({ length: HISTORY_SECONDS }, () => ({}));
    for (const sample of this.recent) {
      if (sample.kind !== "app" || !sample.ok || !sample.group) continue;
      const row = rows[HISTORY_SECONDS - (currentSecond - Math.floor(sample.at / 1000))];
      if (row) row[sample.group] = (row[sample.group] ?? 0) + 1;
    }
    return rows;
  }
}
