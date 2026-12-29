import { useEffect, useState } from "react";
import { type Phase, type State, useSystem } from "./api.ts";
import { BalancerPanel, CdnPanel, MeshPanel } from "./panels.tsx";
import { Choice, Tile } from "./parts.tsx";

const KINDS = [
  { key: "files", name: "Files (CDN)" },
  { key: "app", name: "App (balancer)" },
  { key: "orders", name: "Orders (mesh)" },
] as const;

const number = (value: number) => value.toLocaleString("en-US");
const time = (at: number) => new Date(at).toLocaleTimeString("en-GB");

/** The honest score: requests that worked and requests that failed, zero or not. */
function Score({ title, note, counts }: { title: string; note?: string; counts: Phase["counts"] }) {
  return (
    <section className="panel score">
      <h2>{title}<small>{note}</small></h2>
      <table>
        <thead><tr><th>Requests</th><th>OK</th><th>Failed</th></tr></thead>
        <tbody>
          {KINDS.map(({ key, name }) => (
            <tr key={key}>
              <td>{name}</td><td>{number(counts[key].ok)}</td>
              <td className={counts[key].failed ? "failed" : ""}>{counts[key].failed ? "✖ " : ""}{number(counts[key].failed)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function DemoResult({ demo }: { demo: State["demo"] }) {
  if (demo.running) return <div className="banner">Failure demo: {demo.step}</div>;
  if (demo.error) return <div className="banner">✖ Demo stopped: {demo.error}</div>;
  if (!demo.report) return null;
  const { appKill, secondsToRemove, originStop } = demo.report;
  return (
    <div className="banner">
      <b>Last demo.</b> app-2 killed: {number(appKill.counts.app.ok)} ok, {appKill.counts.app.failed} failed, removed after {secondsToRemove.toFixed(1)} s.
      {" "}Origin stopped: {number(originStop.counts.files.ok)} files ok, {originStop.counts.files.failed} failed, {originStop.cache.STALE ?? 0} from old copies.
    </div>
  );
}

function useTheme() {
  const [theme, setTheme] = useState(() =>
    localStorage.getItem("theme") ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);
  return { theme, toggle: () => setTheme(theme === "dark" ? "light" : "dark") };
}

export function App() {
  const { state, error, press } = useSystem();
  const { theme, toggle } = useTheme();
  if (!state) return <main><p className="big">{error ? "The dashboard server is not answering." : "Loading…"}</p></main>;

  const { settings, stats, demo } = state;
  const { totals, phase } = stats;
  const failed = totals.files.failed + totals.app.failed + totals.orders.failed;
  const sent = failed + totals.files.ok + totals.app.ok + totals.orders.ok;

  return (
    <main>
      <header>
        <h1>Scalable Infrastructure<small>Day 20: Load Balancing + CDN + Service Mesh</small></h1>
        <Choice label="Simulated users" value={settings.level} onPick={(level) => press("load", { level })}
          options={["low", "medium", "high"].map((value) => ({ value, text: value }))} />
        <button className={settings.running ? "" : "primary"} onClick={() => press("load", { running: !settings.running })}>
          {settings.running ? "Stop load" : "Start load"}
        </button>
        <button disabled={demo.running} onClick={() => press("demo")}>{demo.running ? "Demo running…" : "Run failure demo"}</button>
        <button onClick={() => press("reset")}>Reset counts</button>
        <button onClick={toggle}>{theme === "dark" ? "Light" : "Dark"}</button>
      </header>

      {error && <div className="banner">✖ {error === "offline" ? "The dashboard server is not answering." : error}</div>}
      <DemoResult demo={demo} />

      <div className="tiles">
        <Tile label="Requests per second" value={stats.requestsPerSecond.toFixed(0)} note="real HTTP, simulated users" />
        <Tile label="Failed requests" value={number(failed)} bad={failed > 0} note={`of ${number(sent)} since the last reset`} />
        <Tile label="Cache hit rate" value={stats.files.hitRate === null ? "–" : `${stats.files.hitRate}%`} note="HIT + STALE, last 10 s" />
        <Tile label="Canary share (v2)" value={stats.orders.canaryPercent === null ? "–" : `${stats.orders.canaryPercent}%`} note={`target ${settings.canary}%, last 10 s`} />
      </div>

      <div className="panels">
        <div className="column">
          <CdnPanel state={state} press={press} />
          {phase
            ? <Score title={`Since ${phase.name}`} note={time(phase.startedAt)} counts={phase.counts} />
            : <Score title="Since the last reset" counts={totals} />}
        </div>
        <BalancerPanel state={state} press={press} />
        <div className="column">
          <MeshPanel state={state} press={press} />
          <section className="panel events">
            <h2>What happened</h2>
            <ol>
              {state.events.map((event) => (
                <li key={`${event.at}${event.text}`}><span className="note">{time(event.at)}</span> <b>[{event.tag}]</b> {event.text}</li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </main>
  );
}
