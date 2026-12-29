// Small building blocks used by all three panels.
import { type ReactNode, useState } from "react";

export function Tile({ label, value, note, bad }: { label: string; value: string; note: string; bad?: boolean }) {
  return (
    <div className="tile">
      <div className="label">{label}</div>
      <div className="big">{bad && <span className="cross">✖ </span>}{value}</div>
      <div className="note">{note}</div>
    </div>
  );
}

export function Panel({ step, title, where, children }: { step: string; title: string; where: string; children: ReactNode }) {
  return (
    <section className="panel">
      <h2><span className="step">{step}</span>{title}<small>{where}</small></h2>
      {children}
    </section>
  );
}

export function Status({ up, yes, no }: { up: boolean; yes: string; no: string }) {
  return <span className={up ? "status good" : "status bad"}><b>{up ? "✔" : "✖"}</b> {up ? yes : no}</span>;
}

type Option = { value: string | number; text: string };
export function Choice(props: { label: string; value: string | number; options: Option[]; onPick: (value: any) => void }) {
  return (
    <div className="choice" role="group" aria-label={props.label}>
      <span className="label">{props.label}</span>
      <div className="segments">
        {props.options.map((option) => (
          <button key={option.value} aria-pressed={option.value === props.value} onClick={() => props.onPick(option.value)}>
            {option.text}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Fact({ label, value }: { label: string; value: string }) {
  return <div className="fact"><span className="label">{label}</span><strong>{value}</strong></div>;
}

export type Series = { name: string; color: string; count: number };

/** One bar split by share. The legend below always shows the real counts. */
export function SplitBar({ series }: { series: Series[] }) {
  const total = series.reduce((sum, item) => sum + item.count, 0);
  const share = (count: number) => (total ? `${((count / total) * 100).toFixed(1)}%` : "–");
  return (
    <div>
      <div className="split">
        {series.filter((item) => item.count > 0).map((item) => (
          <div key={item.name} style={{ flexGrow: item.count, background: item.color }}
            title={`${item.name}: ${item.count} requests, ${share(item.count)}`} />
        ))}
      </div>
      <div className="legend">
        {series.map((item) => (
          <div key={item.name}>
            <i style={{ background: item.color }} />{item.name} <strong>{item.count}</strong> <span className="note">{share(item.count)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const W = 620, H = 232, LEFT = 40, BOTTOM = 26, TOP = 8;

/**
 * Answered requests per second for the last minute. The servers are stacked on top of each other,
 * so the top edge is the total: when one server dies, its band ends but the top edge stays.
 */
export function StackedChart({ rows, series }: { rows: Record<string, number>[]; series: { name: string; color: string }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  // sums[server][second] = this server plus all servers below it
  const sums: number[][] = [];
  series.forEach((item, level) => {
    sums.push(rows.map((row, second) => (sums[level - 1]?.[second] ?? 0) + (row[item.name] ?? 0)));
  });
  const highest = Math.max(10, ...sums[sums.length - 1]);
  const step = highest <= 20 ? 10 : highest <= 80 ? 20 : 50;
  const top = Math.ceil(highest / step) * step;
  const x = (index: number) => LEFT + (index / (rows.length - 1)) * (W - LEFT - 8);
  const y = (value: number) => TOP + (1 - value / top) * (H - TOP - BOTTOM);
  const ticks = Array.from({ length: top / step + 1 }, (_, index) => index * step);

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Requests per second per app server, last 60 seconds"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const position = ((event.clientX - box.left) / box.width) * W;
          const index = Math.round(((position - LEFT) / (W - LEFT - 8)) * (rows.length - 1));
          setHover(Math.min(rows.length - 1, Math.max(0, index)));
        }}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={LEFT} x2={W - 8} y1={y(tick)} y2={y(tick)} className="grid" />
            <text x={LEFT - 8} y={y(tick) + 5} textAnchor="end">{tick}</text>
          </g>
        ))}
        <text x={LEFT} y={H - 4}>60 s ago</text>
        <text x={W - 8} y={H - 4} textAnchor="end">now</text>
        {series.map((item, level) => {
          const upper = sums[level].map((value, second) => `${x(second)},${y(value)}`);
          const lower = sums[level].map((_, second) => `${x(second)},${y(sums[level - 1]?.[second] ?? 0)}`).reverse();
          return <polygon key={item.name} className="band" fill={item.color} points={[...upper, ...lower].join(" ")} />;
        })}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={TOP} y2={H - BOTTOM} className="cursor" />}
      </svg>
      {hover !== null && (
        <div className="tooltip" style={{ left: `${(x(hover) / W) * 100}%`, transform: hover > 40 ? "translateX(-105%)" : "translateX(5%)" }}>
          <div className="note">{rows.length - hover} s ago</div>
          {series.map((item) => <div key={item.name}><i style={{ background: item.color }} />{item.name} <strong>{rows[hover][item.name] ?? 0}</strong></div>)}
        </div>
      )}
    </div>
  );
}
