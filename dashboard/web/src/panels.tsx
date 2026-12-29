// The three layers, in the order that traffic meets them.
import { useState } from "react";
import type { Press, State } from "./api.ts";
import { Choice, Fact, StackedChart, Panel, SplitBar, Status } from "./parts.tsx";

type Props = { state: State; press: Press };
const milliseconds = (value: number | null) => (value === null ? "–" : `${value} ms`);

export function CdnPanel({ state, press }: Props) {
  const { files } = state.stats;
  return (
    <Panel step="1" title="CDN" where="near the user">
      <div className="card row">
        <div><strong>origin</strong> <Status up={state.originUp} yes="Running" no="Stopped" /></div>
        {state.originUp
          ? <button className="danger" onClick={() => press("containers/origin/stop")}>Stop origin</button>
          : <button className="primary" onClick={() => press("containers/origin/start")}>Start origin</button>}
      </div>
      <div className="label">Where files came from, last 10 s</div>
      <SplitBar series={[
        { name: "HIT", color: "var(--series-1)", count: files.cache.HIT ?? 0 },
        { name: "MISS", color: "var(--series-2)", count: files.cache.MISS ?? 0 },
        { name: "STALE", color: "var(--series-3)", count: files.cache.STALE ?? 0 },
      ]} />
      <p className="note">HIT: fresh copy at the edge. MISS: fetched from the origin. STALE: old copy, because the origin is down.</p>
      <div className="facts">
        <Fact label="Typical HIT" value={milliseconds(files.medianHitMs)} />
        <Fact label="Typical MISS" value={milliseconds(files.medianMissMs)} />
      </div>
      <div className="facts three">
        {["mumbai", "frankfurt", "virginia"].map((edge) => <Fact key={edge} label={edge} value={String(files.byEdge[edge] ?? 0)} />)}
      </div>
      <button onClick={() => press("purge")}>Purge all edges</button>
      <p className="note">Regions and the origin delay are simulated.</p>
    </Panel>
  );
}

const SERVERS = [
  { name: "app-1", color: "var(--series-1)" },
  { name: "app-2", color: "var(--series-2)" },
  { name: "app-3", color: "var(--series-3)" },
];

export function BalancerPanel({ state, press }: Props) {
  const { settings, health, stats } = state;
  return (
    <Panel step="2" title="Load balancer" where="at the front door">
      <div className="servers">
        {SERVERS.map(({ name, color }) => {
          const up = health[name] === "healthy";
          return (
            <div key={name} className={`card ${up ? "" : "down"}`}>
              <div><i style={{ background: color }} /><strong>{name}</strong></div>
              <Status up={up} yes="Healthy" no={health[name] ? "Removed" : "Unknown"} />
              <div className="big">{stats.app.byServer[name] ?? 0}</div>
              <div className="note">requests, last 10 s</div>
              {up
                ? <button className="danger" onClick={() => press(`containers/${name}/kill`)}>Kill</button>
                : <button className="primary" onClick={() => press(`containers/${name}/start`)}>Start</button>}
            </div>
          );
        })}
      </div>
      <div className="label">Answered requests per second, stacked by server</div>
      <StackedChart rows={stats.app.history} series={SERVERS} />
      <Choice label="Algorithm" value={settings.algorithm} onPick={(algorithm) => press("algorithm", { algorithm })} options={[
        { value: "round_robin", text: "Round robin" },
        { value: "least_request", text: "Least requests" },
        { value: "ring_hash", text: "Consistent hash" },
      ]} />
      <div className="row">
        <Fact label="User got the same server as last time" value={stats.app.sameServerPercent === null ? "–" : `${stats.app.sameServerPercent}%`} />
        <button aria-pressed={settings.slowServer} onClick={() => press("slow", { on: !settings.slowServer })}>
          {settings.slowServer ? "app-3 is slow (simulated)" : "Make app-3 slow"}
        </button>
      </div>
    </Panel>
  );
}

export function MeshPanel({ state, press }: Props) {
  const { settings, mesh, stats } = state;
  const [check, setCheck] = useState<{ aroundSidecar: string; withoutCertificate: string } | null>(null);
  return (
    <Panel step="3" title="Service mesh" where="between services">
      <div className="card flow">
        orders <span className="note">→ sidecar</span> <strong>🔒 mutual TLS</strong> <span className="note">sidecar →</span> pricing
      </div>
      <div className="label">Pricing version that answered, last 10 s</div>
      <SplitBar series={[
        { name: "v1", color: "var(--series-1)", count: stats.orders.byVersion.v1 ?? 0 },
        { name: "v2 canary", color: "var(--series-2)", count: stats.orders.byVersion.v2 ?? 0 },
      ]} />
      <Choice label="Send to v2" value={settings.canary} onPick={(percent) => press("canary", { percent })}
        options={[0, 10, 50, 100].map((value) => ({ value, text: `${value}%` }))} />
      <Choice label="v2 bug (simulated)" value={settings.fault} onPick={(fault) => press("fault", { fault })} options={[
        { value: "none", text: "None" },
        { value: "errors", text: "40% errors" },
        { value: "slow", text: "Too slow" },
      ]} />
      <div className="facts three">
        <Fact label="Retries" value={String(mesh?.retries ?? "–")} />
        <Fact label="Retry helped" value={String(mesh?.retriesThatHelped ?? "–")} />
        <Fact label="Try timeouts" value={String(mesh?.timeouts ?? "–")} />
      </div>
      <p className="note">Since the sidecar started. TLS handshakes with pricing: {mesh?.mutualTlsHandshakes ?? "–"}.</p>
      <button onClick={async () => setCheck(await press("mesh-check"))}>Call pricing without a certificate</button>
      {check && (
        <div className="note result">
          <div>Around the sidecar: <strong>{check.aroundSidecar}</strong></div>
          <div>To the sidecar, no certificate: <strong>{check.withoutCertificate}</strong></div>
        </div>
      )}
    </Panel>
  );
}
