// The dashboard server: serves the web page and a small JSON API for the buttons.
import path from "node:path";
import express, { type Request, type Response } from "express";
import { log, sleep } from "../../services/shared/service.ts";
import { type Action, isAllowed } from "./chaos.ts";
import { ALGORITHMS } from "./envoy.ts";
import { FailureDemo } from "./failureDemo.ts";
import { LEVELS, type Level } from "./loadGenerator.ts";
import { tryWithoutCertificate } from "./meshCheck.ts";
import { type Fault, System } from "./system.ts";

const system = new System();
const demo = new FailureDemo(system);
const app = express();

app.get("/health", (_req, res) => {
  res.send("ok");
});

app.get("/api/state", (_req, res) => {
  const { algorithm, canary, fault, slowServer, health, originUp, mesh, events, load, stats } = system;
  res.json({
    settings: { algorithm, canary, fault, slowServer, running: load.running, level: load.level },
    health, originUp, mesh, events,
    demo: demo.state,
    stats: stats.snapshot(),
  });
});

// Only accept JSON. Another website open in your browser cannot send that here without
// permission, so it cannot press these buttons behind your back.
app.use("/api", (req, res, next) => {
  if (req.method === "POST" && !req.is("application/json")) {
    res.status(415).json({ error: "send JSON" });
    return;
  }
  next();
}, express.json());

/** Checks the input, runs the action, and turns every error into a clear answer. */
function button(route: string, action: (req: Request) => Promise<unknown> | unknown): void {
  app.post(route, async (req: Request, res: Response) => {
    try {
      res.json((await action(req)) ?? { ok: true });
    } catch (error) {
      const badInput = error instanceof BadInput;
      if (!badInput) log("DASHBOARD", `${route} failed: ${(error as Error).message}`);
      res.status(badInput ? 400 : 502).json({ error: (error as Error).message });
    }
  });
}

class BadInput extends Error {}

function oneOf<T extends string | number>(value: unknown, allowed: readonly T[]): T {
  if (!allowed.includes(value as T)) throw new BadInput(`expected one of: ${allowed.join(", ")}`);
  return value as T;
}

button("/api/load", (req) => {
  const level = oneOf(req.body.level ?? system.load.level, Object.keys(LEVELS) as Level[]);
  system.load.level = level;
  if (req.body.running === true) system.load.start(level);
  if (req.body.running === false) system.load.stop();
});
button("/api/algorithm", (req) => system.changeAlgorithm(oneOf(req.body.algorithm, ALGORITHMS)));
button("/api/slow", (req) => system.setSlowServer(req.body.on === true));
button("/api/canary", (req) => system.changeCanary(oneOf(req.body.percent, [0, 10, 50, 100])));
button("/api/fault", (req) => system.changeFault(oneOf<Fault>(req.body.fault, ["none", "errors", "slow"])));
button("/api/purge", (req) => {
  const { path: file } = req.body;
  if (file !== undefined && (typeof file !== "string" || !file.startsWith("/files/"))) {
    throw new BadInput("path must start with /files/");
  }
  return system.purge(file);
});
button("/api/containers/:target/:action", (req) => {
  const { target, action } = req.params as Record<string, string>;
  if (!isAllowed(target, action)) throw new BadInput(`not allowed: ${action} ${target}`);
  return system.changeContainer(target, action as Action);
});
button("/api/mesh-check", async () => {
  const result = await tryWithoutCertificate();
  system.note("MESH", `call around the sidecar: ${result.aroundSidecar}`);
  system.note("MESH", `call without a certificate: ${result.withoutCertificate}`);
  return result;
});
button("/api/reset", () => system.stats.reset());
button("/api/demo", () => {
  void demo.run(); // takes about a minute; progress is in /api/state
});

app.use(express.static(path.resolve(import.meta.dirname, "../web/dist")));

app.listen(8080, async () => {
  log("DASHBOARD", `ready on http://localhost:${process.env.DASHBOARD_PORT ?? 8080}`);
  while (!(await system.applyDefaults().then(() => true, () => false))) await sleep(1000);
  void system.watchForever();
});
