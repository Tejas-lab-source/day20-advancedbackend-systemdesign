// The failure demo in the terminal. Works on every system, because it runs inside the container:
//   docker compose exec dashboard node dashboard/server/runDemo.ts
import { sleep } from "../../services/shared/service.ts";

const base = process.env.DASHBOARD_URL ?? "http://localhost:8080";
const readState = async () => (await fetch(`${base}/api/state`)).json() as Promise<any>;

await fetch(`${base}/api/demo`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });

let lastSeen = Date.now() - 1000;
let state: any;
do {
  await sleep(500);
  state = await readState();
  const fresh = state.events.filter((event: any) => event.at > lastSeen).reverse();
  for (const event of fresh) console.log(`[${event.tag}] ${event.text}`);
  lastSeen = fresh.at(-1)?.at ?? lastSeen;
} while (state.demo.running);

if (!state.demo.report) {
  console.error(`The demo did not finish: ${state.demo.error}`);
  process.exit(1);
}
const { appKill, secondsToRemove, originStop } = state.demo.report;
const cache = originStop.cache;
console.log(`
RESULT (real counts from this run)
  app-2 killed    app requests:  ${appKill.counts.app.ok} ok, ${appKill.counts.app.failed} failed; removed after ${secondsToRemove.toFixed(1)} s
  origin stopped  file requests: ${originStop.counts.files.ok} ok, ${originStop.counts.files.failed} failed
                  HIT ${cache.HIT ?? 0}, STALE ${cache.STALE ?? 0}, MISS ${cache.MISS ?? 0}`);
