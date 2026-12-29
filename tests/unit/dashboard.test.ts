import assert from "node:assert/strict";
import { test } from "node:test";
import { isAllowed } from "../../dashboard/server/chaos.ts";
import { parseHealth, parseMeshStats } from "../../dashboard/server/envoy.ts";
import { median, percent, Stats } from "../../dashboard/server/stats.ts";

const NOW = 1_000_000;

test("failed requests are counted, not hidden", () => {
  const stats = new Stats();
  stats.record({ kind: "app", at: NOW, ms: 5, ok: true, group: "app-1", user: "u1" });
  stats.startPhase("app-2 was killed", NOW);
  stats.record({ kind: "app", at: NOW, ms: 5, ok: false, reason: "HTTP 503" });
  const { totals, phase, app } = stats.snapshot(NOW);
  assert.deepEqual(totals.app, { ok: 1, failed: 1 });
  assert.deepEqual(phase?.counts.app, { ok: 0, failed: 1 });
  assert.deepEqual(app.byServer, { "app-1": 1 });
});

test("cache hit rate counts HIT and STALE, because both came from the edge", () => {
  const stats = new Stats();
  for (const group of ["HIT", "HIT", "STALE", "MISS"]) stats.record({ kind: "files", at: NOW, ms: 1, ok: true, group });
  assert.equal(stats.snapshot(NOW).files.hitRate, 75);
  stats.record({ kind: "files", at: NOW, ms: 1, ok: false, reason: "HTTP 502" });
  assert.equal(stats.snapshot(NOW).files.hitRate, 60, "a failed request is not a hit");
});

test("same-server percent compares each user with their own last request", () => {
  const stats = new Stats();
  for (const [user, group] of [["u1", "app-1"], ["u2", "app-2"], ["u1", "app-1"], ["u2", "app-3"]]) {
    stats.record({ kind: "app", at: NOW, ms: 1, ok: true, user, group });
  }
  assert.equal(stats.snapshot(NOW).app.sameServerPercent, 50);
});

test("no data gives null, never a made-up zero", () => {
  assert.equal(percent(0, 0), null);
  assert.equal(median([]), null);
  assert.equal(new Stats().snapshot(NOW).orders.canaryPercent, null);
});

test("server health comes from the cluster of the active algorithm", () => {
  const host = (hostname: string, failed?: boolean) => ({ hostname, health_status: { failed_active_health_check: failed } });
  const reply = {
    cluster_statuses: [
      { name: "app_ring_hash", host_statuses: [host("app-1")] },
      { name: "app_round_robin", host_statuses: [host("app-1"), host("app-2", true)] },
    ],
  };
  assert.deepEqual(parseHealth(reply, "round_robin"), { "app-1": "healthy", "app-2": "unhealthy" });
});

test("mesh numbers add v1 and v2 together", () => {
  const text = [
    "cluster.pricing_v1.upstream_rq_retry: 2",
    "cluster.pricing_v2.upstream_rq_retry: 5",
    "cluster.pricing_v2.upstream_rq_retry_success: 4",
    "cluster.pricing_v2.upstream_rq_per_try_timeout: 1",
    "cluster.pricing_v1.ssl.handshake: 3",
  ].join("\n");
  assert.deepEqual(parseMeshStats(text), { retries: 7, retriesThatHelped: 4, timeouts: 1, mutualTlsHandshakes: 3 });
});

test("the failure buttons can only touch the demo containers", () => {
  assert.equal(isAllowed("app-2", "kill"), true);
  assert.equal(isAllowed("origin", "stop"), true);
  assert.equal(isAllowed("lb", "kill"), false);
  assert.equal(isAllowed("origin", "remove"), false);
  assert.equal(isAllowed("constructor", "kill"), false);
});
