// The full failure story in one go: kill an app server, bring it back, stop the origin, bring it back.
import { sleep } from "../../services/shared/service.ts";
import type { Phase } from "./stats.ts";
import type { System } from "./system.ts";

export type DemoReport = { appKill: Phase; secondsToRemove: number; originStop: Phase };
export type DemoState = { running: boolean; step: string; report: DemoReport | null; error: string | null };

const VICTIM = "app-2";

async function waitFor(what: string, check: () => boolean, timeoutMs = 20_000): Promise<number> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`waited too long for: ${what}`);
    await sleep(50);
  }
  return (Date.now() - started) / 1000;
}

export class FailureDemo {
  state: DemoState = { running: false, step: "", report: null, error: null };
  private system: System;

  constructor(system: System) {
    this.system = system;
  }

  async run(): Promise<void> {
    if (this.state.running) return;
    this.state = { running: true, step: "", report: null, error: null };
    try {
      this.state.report = await this.steps();
      this.step("Demo finished");
    } catch (error) {
      this.state.error = (error as Error).message;
      this.system.note("DEMO", `stopped: ${this.state.error}`);
    } finally {
      // Whatever happened, leave the system healthy.
      await this.system.changeContainer(VICTIM, "start").catch(() => {});
      await this.system.changeContainer("origin", "start").catch(() => {});
      this.state.running = false;
    }
  }

  private step(text: string): void {
    this.state.step = text;
    this.system.note("DEMO", text);
  }

  private async steps(): Promise<DemoReport> {
    const { system } = this;
    this.step("1/4 Normal traffic, all servers healthy");
    system.load.start();
    await system.changeContainer(VICTIM, "start");
    await system.changeContainer("origin", "start");
    await waitFor("all app servers healthy", () => Object.values(system.health).every((state) => state === "healthy"));
    await sleep(10_000);

    this.step(`2/4 Killing ${VICTIM} under load`);
    await system.changeContainer(VICTIM, "kill");
    const secondsToRemove = await waitFor(`${VICTIM} removed`, () => system.health[VICTIM] === "unhealthy");
    await sleep(10_000);
    const appKill = system.stats.currentPhase()!;

    this.step(`3/4 Starting ${VICTIM} again`);
    await system.changeContainer(VICTIM, "start");
    await waitFor(`${VICTIM} back`, () => system.health[VICTIM] === "healthy");
    await sleep(3_000);

    this.step("4/4 Stopping the origin");
    await system.changeContainer("origin", "stop");
    await sleep(20_000); // longer than the TTL, so the edges must use old copies
    const originStop = system.stats.currentPhase()!;
    return { appKill, secondsToRemove, originStop };
  }
}
