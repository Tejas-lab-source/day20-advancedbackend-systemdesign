// One of three identical app servers behind the load balancer.
import express from "express";
import { envNumber, log, sleep, startControlPort } from "../shared/service.ts";

const name = process.env.SERVER_NAME ?? "app";
const workMs = envNumber("APP_WORK_MS", 40); // SIMULATED work
let extraMs = 0; // SIMULATED slowness, switched on from the dashboard

const app = express();

// The load balancer calls this every second. No answer means "do not send users here".
app.get("/health", (_req, res) => {
  res.send("ok");
});

app.get("/api/hello", async (_req, res) => {
  await sleep(workMs + extraMs);
  // The load generator reads this header to count requests per server.
  res.set("x-served-by", name).json({ message: "hello", servedBy: name });
});

startControlPort("APP", (control) => {
  control.post("/slow", (req, res) => {
    extraMs = Number(req.body.ms) || 0;
    log("APP", `${name} simulated extra delay is now ${extraMs} ms`);
    res.json({ extraMs });
  });
});

app.listen(8080, () => log("APP", `${name} ready`));
