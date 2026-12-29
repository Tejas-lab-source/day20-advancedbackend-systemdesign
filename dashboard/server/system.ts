// Keeps the current settings, watches health, and offers one function per dashboard button.
import { log, sleep } from "../../services/shared/service.ts";
import { type Action, isRunning, runAction, type Target } from "./chaos.ts";
import { type Algorithm, type Health, type MeshStats, readHealth, readMeshStats, setAlgorithm, setCanaryPercent } from "./envoy.ts";
import { EDGES, LoadGenerator } from "./loadGenerator.ts";
import { Stats } from "./stats.ts";

export type Fault = "none" | "errors" | "slow";
type Event = { at: number; tag: string; text: string };

const SLOW_MS = 400; // SIMULATED extra delay for the "slow server" switch

async function post(url: string, body: object): Promise<any> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(2000),
  });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}

export class System {
  stats = new Stats();
  load = new LoadGenerator(this.stats);
  algorithm: Algorithm = "round_robin";
  canary = 10;
  fault: Fault = "none";
  slowServer = false;
  health: Health = {};
  originUp = true;
  mesh: MeshStats | null = null;
  events: Event[] = [];
  private killedAt = new Map<string, number>();

  note(tag: string, text: string): void {
    log(tag, text);
    this.events = [{ at: Date.now(), tag, text }, ...this.events].slice(0, 40);
  }

  /** The proxies may remember older settings, so send ours once at the start. */
  async applyDefaults(): Promise<void> {
    await setAlgorithm(this.algorithm);
    await setCanaryPercent(this.canary);
    await post("http://pricing-v2:9000/fault", { mode: this.fault });
    await this.setSlowServer(false).catch(() => {}); // app-3 may be dead right now
  }

  async watchForever(): Promise<void> {
    for (;; await sleep(250)) {
      await this.watchHealth().catch(() => {});
      this.mesh = await readMeshStats().catch(() => null);
      this.originUp = await isRunning("origin").catch(() => this.originUp);
    }
  }

  private async watchHealth(): Promise<void> {
    const next = await readHealth(this.algorithm);
    for (const [server, state] of Object.entries(next)) {
      const before = this.health[server];
      if (!before || before === state) continue;
      const killedAt = this.killedAt.get(server);
      if (state === "unhealthy") {
        const delay = killedAt ? ` ${((Date.now() - killedAt) / 1000).toFixed(1)} s after the kill` : "";
        this.note("LB", `${server} failed its health checks, removed from rotation${delay}`);
      } else {
        this.killedAt.delete(server);
        this.note("LB", `${server} passed its health checks, back in rotation`);
      }
    }
    this.health = next;
  }

  async changeAlgorithm(algorithm: Algorithm): Promise<void> {
    await setAlgorithm(algorithm);
    this.algorithm = algorithm;
    this.note("LB", `algorithm is now ${algorithm}`);
  }

  async setSlowServer(on: boolean): Promise<void> {
    await post("http://app-3:9000/slow", { ms: on ? SLOW_MS : 0 });
    if (this.slowServer !== on) this.note("CHAOS", `app-3 is ${on ? `slow now (simulated, +${SLOW_MS} ms)` : "normal again"}`);
    this.slowServer = on;
  }

  async changeCanary(percent: number): Promise<void> {
    await setCanaryPercent(percent);
    this.canary = percent;
    this.note("MESH", `pricing traffic: ${100 - percent}% to v1, ${percent}% to v2`);
  }

  async changeFault(fault: Fault): Promise<void> {
    await post("http://pricing-v2:9000/fault", { mode: fault });
    this.fault = fault;
    this.note("CHAOS", `pricing v2 simulated fault: ${fault}`);
  }

  async purge(path?: string): Promise<void> {
    const replies = await Promise.all(EDGES.map((edge) => post(`http://edge-${edge}:9000/purge`, { path })));
    const removed = replies.reduce((total, reply) => total + reply.removed, 0);
    this.note("EDGE", `purge ${path ?? "everything"}: removed ${removed} copies from ${EDGES.length} edges`);
  }

  async changeContainer(target: Target, action: Action): Promise<void> {
    if (action === "start") {
      if (await isRunning(target)) return;
      await runAction(target, action);
      // A new process starts without the simulated delay.
      if (target === "app-3") this.slowServer = false;
      this.note("CHAOS", `${target} started`);
      return;
    }
    const verb = action === "kill" ? "killed" : "stopped";
    // Start counting before the kill, so no failed request can be missed.
    this.stats.startPhase(`${target} was ${verb}`);
    this.killedAt.set(target, Date.now());
    await runAction(target, action);
    this.note("CHAOS", `${target} ${verb}`);
  }
}
