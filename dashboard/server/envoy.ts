// Talks to the admin port of the two Envoy proxies we steer.
// This is a very small "control plane": it tells the proxies what to do, but user traffic never passes here.

const LB_ADMIN = "http://lb:9901";
const ORDERS_ADMIN = "http://orders:9901"; // the sidecar shares the network name of its app

export const ALGORITHMS = ["round_robin", "least_request", "ring_hash"] as const;
export type Algorithm = (typeof ALGORITHMS)[number];

async function call(url: string, method = "GET"): Promise<Response> {
  const response = await fetch(url, { method, signal: AbortSignal.timeout(2000) });
  if (!response.ok) throw new Error(`Envoy admin answered ${response.status}`);
  return response;
}

/** infra/lb/envoy.yaml has one route per algorithm. 100 switches a route on, 0 switches it off. */
export async function setAlgorithm(algorithm: Algorithm): Promise<void> {
  const on = (name: Algorithm) => (name === algorithm ? 100 : 0);
  await call(`${LB_ADMIN}/runtime_modify?lb.least_request=${on("least_request")}&lb.ring_hash=${on("ring_hash")}`, "POST");
}

export async function setCanaryPercent(v2: number): Promise<void> {
  await call(`${ORDERS_ADMIN}/runtime_modify?canary.pricing_v1=${100 - v2}&canary.pricing_v2=${v2}`, "POST");
}

export type Health = Record<string, "healthy" | "unhealthy">;

type ClustersReply = {
  cluster_statuses: {
    name: string;
    host_statuses?: { hostname: string; health_status: { failed_active_health_check?: boolean } }[];
  }[];
};

/** Turns Envoy's own report into { "app-1": "healthy", ... }. We never guess the health. */
export function parseHealth(reply: ClustersReply, algorithm: Algorithm): Health {
  const cluster = reply.cluster_statuses.find((item) => item.name === `app_${algorithm}`);
  return Object.fromEntries(
    (cluster?.host_statuses ?? []).map((host) => [
      host.hostname,
      host.health_status.failed_active_health_check ? "unhealthy" : "healthy",
    ]),
  );
}

export async function readHealth(algorithm: Algorithm): Promise<Health> {
  const response = await call(`${LB_ADMIN}/clusters?format=json`);
  return parseHealth((await response.json()) as ClustersReply, algorithm);
}

export type MeshStats = { retries: number; retriesThatHelped: number; timeouts: number; mutualTlsHandshakes: number };

export function parseMeshStats(text: string): MeshStats {
  const sum = (name: string) =>
    [...text.matchAll(new RegExp(`^cluster\\.pricing_v[12]\\.${name}: (\\d+)$`, "gm"))]
      .reduce((total, match) => total + Number(match[1]), 0);
  return {
    retries: sum("upstream_rq_retry"),
    retriesThatHelped: sum("upstream_rq_retry_success"),
    timeouts: sum("upstream_rq_per_try_timeout"),
    mutualTlsHandshakes: sum("ssl\\.handshake"),
  };
}

export async function readMeshStats(): Promise<MeshStats> {
  const response = await call(`${ORDERS_ADMIN}/stats?filter=^cluster.pricing_v`);
  return parseMeshStats(await response.text());
}
