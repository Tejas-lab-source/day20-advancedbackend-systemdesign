// SIMULATED users. The requests are real HTTP; only the people are invented.
import { log } from "../../services/shared/service.ts";
import type { Kind, Sample, Stats } from "./stats.ts";

export const EDGES = ["mumbai", "frankfurt", "virginia"];
const LB_URL = "http://lb:8000";
const FILE_COUNT = 12;
const USER_COUNT = 200;
const TICK_MS = 100;

/** Requests per second for each kind of traffic. */
export const LEVELS = {
  low: { files: 20, app: 30, orders: 20 },
  medium: { files: 40, app: 60, orders: 40 },
  high: { files: 80, app: 120, orders: 80 },
} satisfies Record<string, Record<Kind, number>>;
export type Level = keyof typeof LEVELS;

const randomInt = (max: number) => Math.floor(Math.random() * max);

/** Some files are popular, most are not. Squaring pushes the random pick toward file 0. */
const pickFile = () => `photo-${Math.floor(Math.random() ** 2 * FILE_COUNT)}.txt`;

export class LoadGenerator {
  level: Level = "medium";
  private stats: Stats;
  private timer: NodeJS.Timeout | null = null;
  private owed: Record<Kind, number> = { files: 0, app: 0, orders: 0 };
  private sinceLog = { sent: 0, failed: 0 };
  private lastLogAt = 0;

  constructor(stats: Stats) {
    this.stats = stats;
  }

  get running(): boolean {
    return this.timer !== null;
  }

  start(level: Level = this.level): void {
    this.level = level;
    if (this.timer) return;
    this.lastLogAt = Date.now();
    this.timer = setInterval(() => this.tick(), TICK_MS);
    log("LOAD", `started, level ${level} (simulated users)`);
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
    log("LOAD", "stopped");
  }

  // New requests start on a fixed clock, even when old ones are still waiting.
  // If we waited for answers first, a slow server would hide itself by lowering the load.
  private tick(): void {
    for (const kind of ["files", "app", "orders"] as const) {
      this.owed[kind] += (LEVELS[this.level][kind] * TICK_MS) / 1000;
      for (; this.owed[kind] >= 1; this.owed[kind]--) void this.send(kind);
    }
    if (Date.now() - this.lastLogAt >= 5000) this.logSummary();
  }

  private async send(kind: Kind): Promise<void> {
    const user = `user-${randomInt(USER_COUNT)}`;
    const edge = EDGES[randomInt(EDGES.length)]; // real CDNs pick the nearest edge with DNS or anycast
    const url = {
      files: `http://edge-${edge}:8080/files/${pickFile()}`,
      app: `${LB_URL}/api/hello`,
      orders: `${LB_URL}/orders/${randomInt(1000)}`,
    }[kind];

    const started = performance.now();
    let result: Pick<Sample, "ok" | "group" | "reason">;
    try {
      const response = await fetch(url, { headers: { "x-user-id": user }, signal: AbortSignal.timeout(4000) });
      const body = await response.text(); // a request is only a success when the whole answer arrived
      result = response.ok
        ? { ok: true, group: this.readGroup(kind, response, body) }
        : { ok: false, reason: `HTTP ${response.status}` };
    } catch (error) {
      result = { ok: false, reason: (error as Error).name };
    }
    this.stats.record({ kind, at: Date.now(), ms: performance.now() - started, user, edge, ...result });

    this.sinceLog.sent++;
    if (!result.ok) {
      this.sinceLog.failed++;
      if (this.sinceLog.failed <= 5) log("LOAD", `${kind} request FAILED: ${result.reason}`);
    }
  }

  private readGroup(kind: Kind, response: Response, body: string): string {
    if (kind === "app") return response.headers.get("x-served-by") ?? "unknown";
    if (kind === "files") return response.headers.get("x-cache") ?? "unknown";
    return JSON.parse(body).pricingVersion;
  }

  private logSummary(): void {
    const { app, files, orders } = this.stats.snapshot();
    const list = (counts: Record<string, number>) =>
      Object.entries(counts).sort().map(([name, count]) => `${name}=${count}`).join(" ") || "none";
    log("LOAD", `last 5s: ${this.sinceLog.sent} requests, ${this.sinceLog.failed} failed`);
    log("LOAD", `last 10s: ${list(app.byServer)} | ${list(files.cache)} | ${list(orders.byVersion)}`);
    this.sinceLog = { sent: 0, failed: 0 };
    this.lastLogAt = Date.now();
  }
}
