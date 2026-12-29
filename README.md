# Day 20: Scalable Infrastructure

**Load Balancing + CDN + Service Mesh.** Part of my series "21 Days of Advanced Backend & System Design".

Three layers move traffic in a big system:

1. A **CDN** near the user keeps copies of files.
2. A **load balancer** at the front door shares requests between identical servers.
3. A **service mesh** between internal services adds encryption, retries, timeouts and traffic splits, with no change in the app code.

This project runs a small version of all three on one laptop, sends real HTTP traffic through them, and lets you break things while you watch.

> **This is a learning model.** A real CDN has many locations around the world. A real mesh such as Istio or Linkerd has a control plane that configures many sidecars. Here the regions, users, delays and bugs are **simulated**. The HTTP requests, failures, health checks, certificates and counts are real.

## Demo

<!-- ===== ADD YOUR SCREENSHOTS AND VIDEO HERE ===== -->

- Video: `ADD LINK HERE`
- Screenshot, normal traffic: `ADD IMAGE HERE`
- Screenshot, app-2 killed: `ADD IMAGE HERE`
- Screenshot, origin stopped: `ADD IMAGE HERE`

<!-- ================================================ -->

## Architecture

```mermaid
flowchart LR
  gen["Load generator<br/>(simulated users)"]

  subgraph L1["1. CDN, near the user"]
    e1[edge mumbai]
    e2[edge frankfurt]
    e3[edge virginia]
    origin[("origin<br/>slow on purpose")]
  end

  subgraph L2["2. Load balancer, front door"]
    lb{{"Envoy<br/>health checks + algorithm"}}
    a1[app-1]
    a2[app-2]
    a3[app-3]
  end

  subgraph L3["3. Service mesh, between services"]
    os["Envoy sidecar"] --- o[orders]
    p1s["Envoy sidecar"] --- p1[pricing v1]
    p2s["Envoy sidecar"] --- p2[pricing v2]
  end

  gen -->|/files| e1 & e2 & e3
  e1 & e2 & e3 -->|only on a miss| origin
  gen -->|/api and /orders| lb
  lb --> a1 & a2 & a3
  lb -->|mutual TLS| os
  os -->|"mutual TLS, 90%"| p1s
  os -->|"mutual TLS, 10%"| p2s
```

The dashboard container serves the web page, runs the load generator, and presses the buttons. It steers the proxies through their admin ports, so it plays the role of a very small control plane.

## Run it

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows, macOS) or Docker Engine with Compose v2 (Linux). You do not need Node.js, except for the tests.

The command is the same on Windows (PowerShell), macOS and Linux:

```bash
docker compose up --build
```

Then open **http://localhost:8080** and press **Start load**.

- **Windows:** start Docker Desktop first and use Linux containers, which is the default.
- **macOS:** start Docker Desktop first. Apple Silicon works, because all images have an ARM version.
- **Linux:** if you see "permission denied" for Docker, add yourself to the `docker` group, or use `sudo`.

Stop and clean up:

```bash
docker compose down -v
```

**If a port is in use**, copy `.env.example` to `.env` and change the number.

**Memory:** 15 containers used about **450 MiB** together in our test at the "high" load level. Docker itself needs more on top of that. An 8 GB laptop is enough. Measure it yourself:

```bash
docker stats --no-stream
```

## Try the failure demo

**With the buttons** (best for a video):

1. Press **Start load** and wait about 15 seconds.
2. Press **Kill** on app-2. The orange band disappears from the chart, the status becomes "Removed", and after a small dip the total is level again.
3. Press **Start** on app-2. It comes back after its health checks pass.
4. Press **Stop origin**. After 10 seconds (the TTL), the bar changes from HIT to STALE. Files still arrive.
5. Now press **Purge all edges** while the origin is stopped. File requests fail, because no copy is left. This shows the limit of a cache.
6. Press **Start origin**.

**With one command** (or the **Run failure demo** button), while the project is running:

```bash
docker compose exec dashboard node dashboard/server/runDemo.ts
```

Output of a real run:

```text
RESULT (real counts from this run)
  app-2 killed    app requests:  756 ok, 0 failed; removed after 2.5 s
  origin stopped  file requests: 804 ok, 0 failed
                  HIT 169, STALE 635, MISS 0
```

Your numbers will be different. In 8 more kills, **0 to 4 requests were lost each time**, and removal took 2.5 to 3.0 seconds. The lost requests were already running inside app-2 when it died. [docs/CONCEPT.md](docs/CONCEPT.md) explains why.

### More things to try

| Try this | What you should see |
|---|---|
| Make app-3 slow, then switch round robin to least requests | app-3 gets far fewer requests |
| Consistent hash | "Same server as last time" goes to 100% |
| Send 50% to v2 | The canary bar moves within seconds, with no restart |
| v2 bug: 40% errors | Retries rise, but few orders fail |
| v2 bug: too slow | Timeouts rise, and orders that went to v2 fail in about 1 second instead of 2 |
| Call pricing without a certificate | Both ways in are refused |

You can also use curl. Run it twice and look at `x-cache`:

```bash
curl -i http://localhost:8001/files/photo-1.txt
```

On Windows PowerShell, write `curl.exe`.

## Tests

You need Node.js 22.18 or newer.

```bash
npm ci
```

```bash
npm test
```

The end-to-end tests need the running containers. They really kill app-2 and stop the origin, so do not run them while recording:

```bash
npm run test:e2e
```

GitHub Actions runs both on every pull request (`.github/workflows/test.yml`).

## Folder structure

```text
docker-compose.yml        all containers, one command
Dockerfile                one image for every Node service
infra/
  lb/envoy.yaml           load balancer: health checks, three algorithms
  mesh/orders-envoy.yaml  sidecar: mutual TLS, retries, timeouts, 90/10 split
  mesh/pricing-envoy.yaml sidecar: only accepts callers with the "orders" certificate
  certs/make-certs.sh     makes the certificates at first start (never in git)
services/
  app/                    the three identical servers
  origin/                 owns the files, slow on purpose
  edge/                   the CDN edge: edgeCache.ts (logic), cachePolicy.ts (rules), server.ts (HTTP)
  orders/, pricing/       the two internal services
  shared/service.ts       logging and the demo control port
dashboard/
  server/                 load generator, counts, Envoy and Docker control, failure demo
  web/                    React page
scripts/measure-hash-moves.ts   measures how many users move with consistent hashing
tests/unit, tests/e2e
docs/                     CONCEPT, SPEECH, DEMO, LINKEDIN_POST
```

## Why these tools

- **Envoy** is both the load balancer and the sidecar, so there is only one proxy to learn. It has free active health checks (open source Nginx does not), and settings can change while it runs. Istio uses Envoy too.
- **The edge cache is our own TypeScript**, about 100 lines, so every rule can be read and explained. A real one would be Nginx, Varnish or a CDN company.
- **A shell script with OpenSSL** makes the certificates, because OpenSSL is the standard tool for this.
- **Express, React and Vite** for the rest. Node runs the TypeScript backend directly, so it has no build step.

## Known limits

- Everything runs on one machine. If the laptop stops, everything stops.
- There is one load balancer, so it is a single point of failure. Real systems run at least two.
- The load generator picks an edge at random. A real CDN sends you to a near one with DNS or anycast.
- Edge caches live in memory. A restarted edge starts empty.
- The edge does not check files again with ETag (HTTP 304), and does not handle the `Vary` header or cookies.
- The app calls its sidecar at `127.0.0.1:9001`. Istio redirects traffic without the app knowing any address.
- Certificates last 30 days and are not replaced while running. If they expire, run `docker compose down -v` and start again.
- The control ports (9000, and Envoy admin on 9901) have no password. They are open only inside the Docker network.
- The dashboard can use the Docker socket, which is powerful. The code only accepts app-1, app-2, app-3 and origin, and all ports listen on 127.0.0.1 only. Do not copy this to a real server.
- The network uses `172.30.20.0/24`. If Docker says "Pool overlaps", change it in `docker-compose.yml` and `infra/lb/envoy.yaml`.

## Docs

[CONCEPT](docs/CONCEPT.md) · [SPEECH](docs/SPEECH.md) · [DEMO](docs/DEMO.md) · [LINKEDIN_POST](docs/LINKEDIN_POST.md)
