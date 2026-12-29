// Breaks things on purpose, using the Docker API of this laptop.
import http from "node:http";

/** Access to Docker is powerful. This short list is the only thing the buttons can touch. */
const ALLOWED = {
  "app-1": ["kill", "start"],
  "app-2": ["kill", "start"],
  "app-3": ["kill", "start"],
  origin: ["stop", "start"],
} as const;

export type Target = keyof typeof ALLOWED;
export type Action = "kill" | "stop" | "start";
export const TARGETS = Object.keys(ALLOWED) as Target[];

export function isAllowed(target: string, action: string): target is Target {
  return Object.hasOwn(ALLOWED, target) && (ALLOWED[target as Target] as readonly string[]).includes(action);
}

function docker(method: string, path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const request = http.request({ socketPath: "/var/run/docker.sock", method, path, timeout: 10_000 }, (response) => {
      let body = "";
      response.on("data", (chunk) => (body += chunk));
      response.on("end", () => resolve({ status: response.statusCode ?? 0, body }));
    });
    request.on("timeout", () => request.destroy(new Error("Docker did not answer")));
    request.on("error", reject);
    request.end();
  });
}

/** "kill" sends SIGKILL: no goodbye, like a power cut. "stop" is the normal polite stop. */
export async function runAction(target: Target, action: Action): Promise<void> {
  const reply = await docker("POST", `/containers/day20-${target}/${action}${action === "stop" ? "?t=2" : ""}`);
  // 304 means "already in that state"; 409 means "cannot kill, it is not running".
  if (reply.status >= 400 && reply.status !== 409) throw new Error(`Docker answered ${reply.status}: ${reply.body}`);
}

export async function isRunning(target: Target): Promise<boolean> {
  const reply = await docker("GET", `/containers/day20-${target}/json`);
  return reply.status === 200 && JSON.parse(reply.body).State.Running === true;
}
