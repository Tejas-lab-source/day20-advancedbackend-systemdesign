// The origin: the one place that owns the real files. Slow on purpose.
import express from "express";
import { envNumber, log, sleep } from "../shared/service.ts";

const delayMs = envNumber("ORIGIN_DELAY_MS", 150); // SIMULATED distance and disk time
const ttlSeconds = envNumber("CACHE_TTL_SECONDS", 10);

const app = express();

app.get("/health", (_req, res) => {
  res.send("ok");
});

app.get("/files/:name", async (req, res) => {
  await sleep(delayMs);
  log("ORIGIN", `sent ${req.params.name} (an edge did not have a fresh copy)`);
  // The origin decides the caching rules; the edges obey them.
  // stale-if-error: "if you cannot reach me, an old copy is fine for 10 minutes".
  res.set("cache-control", `public, max-age=${ttlSeconds}, stale-if-error=600`);
  res.type("text/plain").send(`Simulated file ${req.params.name}, made at ${new Date().toISOString()}\n`);
});

app.listen(8080, () => log("ORIGIN", `ready, simulated delay ${delayMs} ms, TTL ${ttlSeconds} s`));
