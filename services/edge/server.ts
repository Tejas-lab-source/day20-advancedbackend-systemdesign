// One CDN edge location. Three of these run, each with its own separate cache.
import express from "express";
import { log, startControlPort } from "../shared/service.ts";
import { cacheKey, readLifetime } from "./cachePolicy.ts";
import { EdgeCache, type OriginFile } from "./edgeCache.ts";

const region = process.env.REGION ?? "edge";
const originUrl = process.env.ORIGIN_URL ?? "http://origin:8080";
const cache = new EdgeCache();

async function fetchFromOrigin(key: string): Promise<OriginFile> {
  // Send the origin exactly what is in the cache key. Anything we ignore must not change the answer.
  const path = key.slice("GET ".length);
  // Without a timeout, one dead origin would leave every user waiting.
  const response = await fetch(originUrl + path, { signal: AbortSignal.timeout(1000) });
  if (!response.ok) throw new Error(`origin answered ${response.status}`);
  return {
    body: await response.text(),
    contentType: response.headers.get("content-type") ?? "text/plain",
    lifetime: readLifetime(response.status, response.headers.get("cache-control"), response.headers.has("set-cookie")),
  };
}

const app = express();

app.get("/health", (_req, res) => {
  res.send("ok");
});

app.get("/files/:name", async (req, res) => {
  const key = cacheKey("GET", req.originalUrl);
  res.set("x-edge", region);
  try {
    const { status, file, ageMs } = await cache.get(key, () => fetchFromOrigin(key));
    if (status !== "HIT") log("EDGE", `${region} ${status} ${key}${status === "STALE" ? " (origin is down, sent the old copy)" : ""}`);
    res.set({ "x-cache": status, age: String(Math.floor(ageMs / 1000)), "content-type": file.contentType }).send(file.body);
  } catch (error) {
    log("EDGE", `${region} FAILED ${key}: no copy here and ${(error as Error).message}`);
    res.status(502).set("x-cache", "ERROR").send("No cached copy, and the origin is down\n");
  }
});

startControlPort("EDGE", (control) => {
  control.get("/stats", (_req, res) => {
    res.json({ region, cachedFiles: cache.size, originFetches: cache.originFetches });
  });
  control.post("/purge", (req, res) => {
    const path: string | undefined = req.body.path;
    const removed = cache.purge(path ? cacheKey("GET", path) : undefined);
    log("EDGE", `${region} PURGE ${path ?? "everything"}: removed ${removed}`);
    res.json({ removed });
  });
});

app.listen(8080, () => log("EDGE", `${region} ready`));
