// Internal service 1. Notice what is NOT here: no TLS, no retry, no timeout, no v1/v2 choice.
// All of that lives in the Envoy sidecar (infra/mesh/orders-envoy.yaml).
import express from "express";
import { log } from "../shared/service.ts";

// This address is the sidecar on the same machine, not the pricing service itself.
const pricingUrl = process.env.PRICING_URL ?? "http://127.0.0.1:9001";

const app = express();

app.get("/health", (_req, res) => {
  res.send("ok");
});

app.get("/orders/:id", async (req, res) => {
  try {
    const response = await fetch(`${pricingUrl}/price/${encodeURIComponent(req.params.id)}`);
    if (!response.ok) throw new Error(`pricing answered ${response.status}`);
    const price = (await response.json()) as { amount: number; version: string };
    res.json({ order: req.params.id, amount: price.amount, pricingVersion: price.version });
  } catch (error) {
    log("ORDERS", `order ${req.params.id} failed: ${(error as Error).message}`);
    res.status(502).json({ error: "pricing is not available" });
  }
});

// 127.0.0.1 means other containers cannot reach this port. They must go through the sidecar.
app.listen(8080, "127.0.0.1", () => log("ORDERS", "ready, reachable only through the sidecar"));
