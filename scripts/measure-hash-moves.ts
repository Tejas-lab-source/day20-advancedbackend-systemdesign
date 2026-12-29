// Measures how many of 1000 users change server when app-2 dies, with consistent hashing.
//   node scripts/measure-hash-moves.ts      (the containers must be running)
const LB = process.env.LB_URL ?? "http://localhost:8000";
const DASHBOARD = process.env.DASHBOARD_URL ?? "http://localhost:8080";

const press = (path: string, body: object = {}) =>
  fetch(`${DASHBOARD}/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

async function waitForHealth(server: string, wanted: string): Promise<void> {
  for (;;) {
    const state = (await (await fetch(`${DASHBOARD}/api/state`)).json()) as any;
    if (state.health[server] === wanted) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

async function serversOfUsers(): Promise<string[]> {
  const servers: string[] = [];
  for (let start = 0; start < 1000; start += 50) {
    const batch = Array.from({ length: 50 }, (_, i) =>
      fetch(`${LB}/api/hello`, { headers: { "x-user-id": `user-${start + i}` } }).then(async (response) => {
        await response.text();
        return response.headers.get("x-served-by") ?? "failed";
      }));
    servers.push(...(await Promise.all(batch)));
  }
  return servers;
}

await press("containers/app-2/start");
await waitForHealth("app-2", "healthy");
await press("algorithm", { algorithm: "ring_hash" });
const before = await serversOfUsers();
await press("containers/app-2/kill");
await waitForHealth("app-2", "unhealthy");
const after = await serversOfUsers();
await press("containers/app-2/start");
await press("algorithm", { algorithm: "round_robin" });

const onDeadServer = before.filter((server) => server === "app-2").length;
const othersMoved = before.filter((server, i) => server !== "app-2" && server !== after[i]).length;
console.log(`users on app-2 before the kill (they had to move): ${onDeadServer} of 1000`);
console.log(`users on healthy servers that moved anyway:        ${othersMoved} of ${1000 - onDeadServer}`);
