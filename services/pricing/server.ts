// Internal service 2. The same code runs as v1 (stable) and v2 (canary).
import express from "express";
import { log, sleep, startControlPort } from "../shared/service.ts";

const version = process.env.VERSION ?? "v1";
type Fault = "none" | "errors" | "slow";
let fault: Fault = "none"; // SIMULATED bug, switched on from the dashboard

const app = express();

app.get("/health", (_req, res) => {
  res.send("ok");
});

// A price lookup changes nothing, so it is safe for the mesh to retry it.
app.get("/price/:id", async (_req, res) => {
  if (fault === "slow") await sleep(2000); // longer than the sidecar timeout
  if (fault === "errors" && Math.random() < 0.4) {
    res.status(503).json({ error: "simulated bug", version });
    return;
  }
  res.json({ amount: version === "v2" ? 95 : 100, version }); // simulated prices
});

startControlPort("PRICING", (control) => {
  control.post("/fault", (req, res) => {
    fault = req.body.mode as Fault;
    log("PRICING", `${version} simulated fault is now "${fault}"`);
    res.json({ fault });
  });
});

app.listen(8080, "127.0.0.1", () => log("PRICING", `${version} ready, reachable only through the sidecar`));
