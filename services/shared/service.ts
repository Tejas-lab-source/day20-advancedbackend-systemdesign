// Small helpers shared by every Node service.
import express, { type Express } from "express";

/** Every log line starts with a tag, so `docker compose logs` reads like a story. */
export function log(tag: string, message: string): void {
  console.log(`[${tag}] ${new Date().toISOString().slice(11, 19)} ${message}`);
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function envNumber(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number`);
  return value;
}

/**
 * The control port is for the demo only (purge, "be slow", "return errors").
 * It is a separate port so it is never mixed with user traffic,
 * and docker-compose.yml never publishes it to the laptop.
 */
export function startControlPort(tag: string, addRoutes: (control: Express) => void): void {
  const control = express();
  control.use(express.json());
  addRoutes(control);
  control.listen(9000, "0.0.0.0", () => log(tag, "control port ready on 9000 (internal only)"));
}
