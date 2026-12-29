// Runs against the real containers. Start them first:  docker compose up --build --wait
// It really kills app-2 and really stops the origin, then starts them again.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

const DASHBOARD = process.env.DASHBOARD_URL ?? "http://localhost:8080";
const LB = process.env.LB_URL ?? "http://localhost:8000";
const EDGE = process.env.EDGE_URL ?? "http://localhost:8001";

const readState = async () => (await fetch(`${DASHBOARD}/api/state`)).json() as Promise<any>;

async function press(path: string, body: object = {}): Promise<any> {
  const response = await fetch(`${DASHBOARD}/api/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, 200, `button ${path}: ${await response.clone().text()}`);
  return response.json();
}

async function waitUntil(what: string, check: (state: any) => boolean): Promise<any> {
  for (let i = 0; i < 60; i++) {
    const state = await readState();
    if (check(state)) return state;
    await sleep(250);
  }
  assert.fail(`waited too long for: ${what}`);
}

const allHealthy = (state: any) =>
  ["app-1", "app-2", "app-3"].every((name) => state.health[name] === "healthy") && state.originUp;

async function repairEverything(): Promise<void> {
  await press("load", { running: false });
  for (const name of ["app-1", "app-2", "app-3", "origin"]) await press(`containers/${name}/start`);
  await press("algorithm", { algorithm: "round_robin" });
  await press("canary", { percent: 10 });
  await press("fault", { fault: "none" });
  await waitUntil("everything healthy", allHealthy);
}

/** Which app server answers this user? */
async function serverOf(user: string): Promise<string> {
  const response = await fetch(`${LB}/api/hello`, { headers: { "x-user-id": user } });
  assert.equal(response.status, 200);
  return response.headers.get("x-served-by")!;
}

const users = Array.from({ length: 200 }, (_, index) => `test-user-${index}`);
const serversOf = async () => new Map(await Promise.all(users.map(async (user) => [user, await serverOf(user)] as const)));

before(repairEverything);
after(repairEverything);

test("round robin gives every server the same share", async () => {
  const counts: Record<string, number> = {};
  for (let i = 0; i < 30; i++) {
    const server = await serverOf("anyone");
    counts[server] = (counts[server] ?? 0) + 1;
  }
  assert.deepEqual(counts, { "app-1": 10, "app-2": 10, "app-3": 10 });
});

test("least requests sends less traffic to a slow server", async () => {
  await press("algorithm", { algorithm: "least_request" });
  await press("slow", { on: true });
  await press("reset");
  await press("load", { running: true });
  await sleep(6000);
  await press("load", { running: false });
  const { byServer } = (await readState()).stats.app;
  await press("slow", { on: false });
  assert.ok(byServer["app-3"] < byServer["app-1"] / 2, JSON.stringify(byServer));
});

test("consistent hashing: same user, same server; when a server dies, most other users stay", async () => {
  await press("algorithm", { algorithm: "ring_hash" });
  const before = await serversOf();
  assert.deepEqual(await serversOf(), before, "the same user must get the same server");

  await press("containers/app-2/kill");
  await waitUntil("app-2 removed", (state) => state.health["app-2"] === "unhealthy");
  const after = await serversOf();
  const others = users.filter((user) => before.get(user) !== "app-2");
  const moved = others.filter((user) => after.get(user) !== before.get(user)).length;
  assert.ok(![...after.values()].includes("app-2"));
  // In theory 0 should move. Envoy keeps the total ring size, so the two servers that are left
  // get extra points on the ring, and that moves a few more users. See docs/CONCEPT.md.
  assert.ok(moved < others.length * 0.3, `${moved} of ${others.length} other users moved`);
  await repairEverything();
});

test("the edge caches, ignores tracking parameters, and forgets after a purge", async () => {
  const file = `/files/test-${Date.now()}.txt`;
  const cacheStatus = async (path: string) => (await fetch(EDGE + path)).headers.get("x-cache");
  assert.equal(await cacheStatus(file), "MISS");
  assert.equal(await cacheStatus(`${file}?utm_source=linkedin`), "HIT");
  await press("purge", { path: file });
  assert.equal(await cacheStatus(file), "MISS");
});

test("the canary weights are respected", async () => {
  const versionsOf = async (count: number) =>
    Promise.all(Array.from({ length: count }, async () => ((await (await fetch(`${LB}/orders/1`)).json()) as any).pricingVersion));

  // 400 random picks at 10% give 40 on average. Outside 16..64 would be a 4 sigma accident.
  const canary = (await versionsOf(400)).filter((version) => version === "v2").length;
  assert.ok(canary >= 16 && canary <= 64, `v2 got ${canary} of 400`);

  await press("canary", { percent: 100 });
  assert.deepEqual(new Set(await versionsOf(20)), new Set(["v2"]));
  await press("canary", { percent: 0 });
  assert.deepEqual(new Set(await versionsOf(20)), new Set(["v1"]));
});

test("the mesh refuses callers without a certificate", async () => {
  const result = await press("mesh-check");
  assert.match(result.aroundSidecar, /REFUSED \(ECONNREFUSED\)/);
  assert.match(result.withoutCertificate, /REFUSED \(.*CERTIFICATE_REQUIRED\)/);
});

test("sidecar retries hide most errors, and its timeout stops slow calls", async () => {
  await press("canary", { percent: 100 });
  const failuresOf50 = async () => {
    let failed = 0;
    for (let i = 0; i < 50; i++) if (!(await fetch(`${LB}/orders/${i}`)).ok) failed++;
    return failed;
  };
  const before = (await readState()).mesh;
  await press("fault", { fault: "errors" });
  // One try fails 40% of the time (20 of 50). Three tries all fail 6.4% of the time (about 3 of 50).
  const failed = await failuresOf50();
  assert.ok(failed < 14, `${failed} of 50 failed`);
  const after = await waitUntil("retries counted", (state) => state.mesh?.retries > before.retries);
  assert.ok(after.mesh.retriesThatHelped > before.retriesThatHelped);

  await press("fault", { fault: "slow" }); // pricing now needs 2 s
  const started = performance.now();
  assert.equal((await fetch(`${LB}/orders/1`)).status, 502);
  assert.ok(performance.now() - started < 1500, "the sidecar must give up after about 1 s");
  await repairEverything();
});

test("FAILURE DEMO: killed app server and stopped origin, users keep getting answers", async (t) => {
  await press("demo");
  const started = Date.now();
  let state = await readState();
  while (state.demo.running) {
    assert.ok(Date.now() - started < 120_000, "the demo takes too long");
    await sleep(500);
    state = await readState();
  }
  assert.equal(state.demo.error, null);
  const { appKill, originStop, secondsToRemove } = state.demo.report;
  const app = appKill.counts.app;
  const files = originStop.counts.files;
  t.diagnostic(`app-2 killed: ${app.ok} ok, ${app.failed} failed, removed after ${secondsToRemove.toFixed(1)} s`);
  t.diagnostic(`origin stopped: ${files.ok} ok, ${files.failed} failed, cache ${JSON.stringify(originStop.cache)}`);

  assert.ok(app.ok > 300, "traffic must continue");
  // Requests that were running inside app-2 when it died are lost. That is allowed, but must stay rare.
  assert.ok(app.failed / (app.ok + app.failed) < 0.03, `${app.failed} app requests failed`);
  assert.ok(originStop.cache.STALE > 0, "after the TTL the edges must serve old copies");
  assert.ok(files.failed / (files.ok + files.failed) < 0.03, `${files.failed} file requests failed`);
});
