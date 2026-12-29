# Load Balancing, CDN and Service Mesh, from zero

## 1. The problem

Think of one small pizza shop with one cook. Three things go wrong when it becomes famous:

1. **Customers far away wait long.** Every pizza travels across the city.
2. **One cook is not enough.** And if the cook is ill, the shop is closed.
3. **The kitchen gets complicated.** The cook, the oven person and the packing person must trust each other, and know what to do when someone does not answer.

A web system has the same three problems: **distance**, **too much work for one server**, and **messy calls between internal services**.

## 2. The simple idea

- **CDN** (Content Delivery Network): keep copies of files close to the user.
- **Load balancer**: one front door that sends each request to a healthy server.
- **Service mesh**: a small helper next to every internal service that handles security, retries and routing.

Each layer answers the same question, "where should this request go?", in a different place.

## 3. How it works, step by step

Some words first:

- **Request**: a question from one program to another, such as "give me this photo".
- **Proxy**: a program in the middle. It receives a request and passes it on.
- **Origin**: the server that owns the real files.
- **Edge**: a CDN server near the user that holds copies.
- **Upstream**: the servers behind a proxy.

```mermaid
sequenceDiagram
  participant U as User
  participant E as CDN edge
  participant G as Origin
  participant L as Load balancer
  participant A as App server
  participant S1 as orders + sidecar
  participant S2 as pricing + sidecar

  Note over U,G: Layer 1: files
  U->>E: GET /files/photo-1.txt
  E->>G: no copy here (MISS)
  G-->>E: file, "keep it for 10 s"
  E-->>U: file
  U->>E: same file again
  E-->>U: saved copy (HIT), origin not asked

  Note over U,A: Layer 2: app requests
  L->>A: GET /health (every second)
  A-->>L: ok
  U->>L: GET /api/hello
  L->>A: sent to one healthy server
  A-->>U: answer, through the balancer

  Note over U,S2: Layer 3: calls between services
  U->>L: GET /orders/5
  L->>S1: mutual TLS
  S1->>S2: mutual TLS, 90% to v1 and 10% to v2
  S2-->>S1: price
  S1-->>U: order, through the balancer
```

### North-south and east-west traffic

- **North-south** traffic enters or leaves the system: user to server. The CDN and the load balancer handle it.
- **East-west** traffic stays inside: service to service. The mesh handles it.

The names come from diagrams, where users are drawn at the top and services side by side.

### Layer 4 and layer 7

These numbers come from the OSI model, a list of network layers.

- A **layer 4** balancer sees only addresses, ports and connections. It is fast and works for any protocol. It cannot read the URL.
- A **layer 7** balancer reads the HTTP request: path, headers, cookies. It can route `/orders` to one place and `/api` to another, and retry a single request. It does more work, and it must decrypt HTTPS to read it.

Our balancer is layer 7.

### Balancing algorithms

| Algorithm | How it picks | Good for | Weak point |
|---|---|---|---|
| Round robin | Takes turns: 1, 2, 3, 1, 2, 3 | Equal servers, short requests | A slow server gets the same share and builds a queue |
| Least connections | The server with the fewest open connections | Requests of very different length | A broken server that fails fast looks "free" |
| Least requests | The server with the fewest running requests | Same, when one connection carries many requests | Same |
| Consistent hashing | Computes a server from a key, such as the user id | Caches, or data kept in memory | Load can be uneven |

Envoy offers **least requests**, not least connections, for a good reason: with HTTP keep-alive and HTTP/2, one connection can stay open and carry many requests. The number of connections then says little about the work.

### Health checks

- **Active**: the balancer asks each server "are you ok?" on a timer. Ours asks every second.
- **Passive** (outlier detection): the balancer watches real requests and removes a server that returns many errors.

Real systems often use both. We use active checks.

### Sticky sessions

A **sticky session** sends one user to the same server each time, often with a cookie. People use it when the server keeps login data in its own memory. The cost: when that server dies, its sessions are gone. The better plan is to keep sessions in a shared store such as Redis, so any server can answer. That is called a **stateless** server.

### Consistent hashing

A **hash** turns a text into a number that looks random but is always the same for the same text.

The simple way is `hash(user) % number_of_servers`. The problem: change 3 servers to 2, and about two thirds of all users move, because the division gives a different result.

**Consistent hashing** puts servers on a ring. Each server owns many points on it. A user's hash is a place on the ring, and the next server point owns that user. When a server leaves, its users go to their next point. In theory only that server's users move, about 1 of N.

**What we measured.** With 1000 users and app-2 killed, 368 users were on app-2 and had to move. But 78 of the other 632 moved too. Why? Envoy keeps the *total* number of points about the same (1024 here). With one server less, the two others get more points each, 512 instead of about 342. The new points take over small parts of the ring. So real tools come close to the theory, but do not always match it. Repeat it with:

```bash
node scripts/measure-hash-moves.ts
```

### CDN: cache key, TTL and purge

- **HIT**: the edge has a fresh copy and sends it.
- **MISS**: no fresh copy, so the edge asks the origin.
- **STALE**: the copy is too old, but the origin is down, so the edge sends the old copy.
- **Cache key**: the name a copy is stored under, usually method + path + query. Too much in the key gives many useless copies. Too little can show one user another user's page, which is a security bug.
- **TTL** (time to live): how long a copy counts as fresh. Long TTL: fast, but changes arrive late. Short TTL: fresh, but more work for the origin.
- **Purge**: delete copies now, before the TTL ends. A common trick to avoid purges is a new file name for each version, such as `app.8f3a.js`.

### Sidecar, data plane and control plane

- **Sidecar**: a proxy that runs next to one service and handles all its network traffic.
- **Data plane**: all the proxies that carry real requests.
- **Control plane**: the part that tells the proxies what to do. It gives them routes and certificates. User requests do not pass through it.

If the control plane stops, the proxies usually continue with their last settings.

### Mutual TLS

**TLS** encrypts traffic and proves who the *server* is. This is the "s" in https. With **mutual TLS** (mTLS) the *client* must also show a **certificate**, a signed identity card. So pricing knows that the caller really is orders, and nobody in between can read the call.

mTLS answers "who are you?". It does not decide everything you may do. That second step is **authorization**.

### Canary release

A **canary release** sends a small share of real traffic to a new version first, for example 10%. If errors rise, you set it to 0% and few users were hurt. The name comes from the canary birds that warned miners about gas.

The split is random per request. In a short time you will see 8% or 13%, not exactly 10%.

### Retry storms

A **retry** fixes a short problem. But when a service is overloaded, retries add load and make it worse. This is a **retry storm**.

The numbers grow by multiplication. If three layers each try 3 times, one user click can become 3 × 3 × 3 = 27 calls at the bottom.

Protection:

1. Retry in one layer only.
2. Limit retries to a share of traffic (a **retry budget**).
3. Wait a bit longer, and a random time, between tries (**backoff** with **jitter**).
4. Set a total timeout.
5. Retry only what is safe to repeat. An action is **idempotent** when doing it twice has the same result as once. Reading a price is. Charging a card is not, unless you send a unique id with it.

## 4. How our code does it

**Health checks**, `infra/lb/envoy.yaml`:

```yaml
health_checks: &ask_every_second
  - timeout: 0.5s
    interval: 1s
    unhealthy_threshold: 2   # two failures: out
    healthy_threshold: 2     # two successes: back in
    http_health_check: { path: /health }
```

**Switching the algorithm.** The file has three groups (Envoy calls them clusters) with the same three servers and a different algorithm each. The button changes a runtime value that decides which route matches, `dashboard/server/envoy.ts`:

```ts
await call(`${LB_ADMIN}/runtime_modify?lb.least_request=${on("least_request")}&lb.ring_hash=${on("ring_hash")}`, "POST");
```

**The edge cache**, `services/edge/edgeCache.ts`. This is the whole idea of a CDN edge:

```ts
if (entry && this.now() < entry.freshUntil) return this.result("HIT", entry);   // simplified
try {
  const file = await this.fetchOnce(key, fetchFromOrigin);
  return { status: "MISS", file, ageMs: 0 };
} catch (error) {
  // The origin is down. An old copy is better than an error page.
  if (entry && this.now() < entry.staleUntil) return this.result("STALE", entry);
  throw error;
}
```

`fetchOnce` also makes sure that 50 users who miss the same file together cause one origin request, not 50. This is called **request coalescing**.

**The cache key**, `services/edge/cachePolicy.ts`: it sorts the query parameters and ignores tracking ones such as `utm_source`.

**The origin decides the rules**, `services/origin/server.ts`:

```ts
res.set("cache-control", `public, max-age=${ttlSeconds}, stale-if-error=600`);
```

**The sidecar**, `docker-compose.yml`. The sidecar shares the network of its app, like two containers in one Kubernetes pod:

```yaml
orders-sidecar:
  network_mode: "service:orders"
```

The app listens on `127.0.0.1` only, so other containers cannot go around the sidecar.

**Canary, retries and timeouts**, `infra/mesh/orders-envoy.yaml`:

```yaml
timeout: 1s                  # total time for all tries together
retry_policy:
  retry_on: 5xx,reset,connect-failure
  num_retries: 2             # so at most 3 tries
  per_try_timeout: 0.3s
weighted_clusters:
  clusters:
    - { name: pricing_v1, weight: 90 }
    - { name: pricing_v2, weight: 10 }
```

**Mutual TLS**, `infra/mesh/pricing-envoy.yaml`:

```yaml
require_client_certificate: true    # this line turns TLS into MUTUAL TLS
match_typed_subject_alt_names:      # only orders may call pricing
  - { san_type: URI, matcher: { exact: "spiffe://day20.local/orders" } }
```

**The app code knows nothing of this.** The call in `services/orders/server.ts` is one plain line:

```ts
const response = await fetch(`${pricingUrl}/price/${encodeURIComponent(req.params.id)}`);
```

One honest detail: `pricingUrl` is the address of the sidecar, set in the environment. Istio goes further and redirects traffic secretly, so the app keeps the normal service address.

**The numbers** come from `dashboard/server/loadGenerator.ts`. It counts what the client saw, including failures. It starts new requests on a fixed clock, so a slow server cannot hide by lowering the load.

## 5. What happens when things fail

### An app server is killed

1. We send `SIGKILL`. The process stops at once, like a power cut.
2. Requests that were **running** on it are lost. The balancer does **not** retry them, because the app may have done part of the work already.
3. For the next 2 to 3 seconds the balancer still sends new requests there. The connection cannot open, so the app surely never saw the request. It is safe to try another server, and Envoy does (`retry_on: connect-failure`). The user waits about 0.25 s longer.
4. After two failed health checks the server is out. No more extra waiting.
5. When it starts again and passes two checks, it is back.

In 8 kills we lost **0 to 4 requests** each time, and removal took 2.5 to 3.0 seconds. We also compared this with Envoy's own counters in 5 more kills: 8 requests failed, and exactly 8 connections had died with a running request (`upstream_cx_destroy_remote_with_active_rq`). So the lost requests really were the running ones.

On the chart you see a small dip just after the kill. That is the 0.25 s wait before a request moves to another server.

**A real lesson from building this.** In the first run, 15 requests failed. The reason was not the kill. By default Envoy allows only 3 retries at the same time per cluster, and it dropped the rest. We set `max_retries: 30`. Limits on retries are good, but they must fit your traffic.

### The origin is stopped

1. Copies younger than the TTL (10 s) are still HIT. Nobody notices.
2. After that the edge asks the origin, gets no answer, and sends the old copy: STALE.
3. It then waits 2 seconds before it asks again for that file, so users do not wait for a dead server each time.
4. A file that was never cached, or was purged, fails with status 502. A cache cannot send what it does not have.
5. After 10 minutes (`stale-if-error=600`) even the old copies are too old.

### Pricing v2 has a bug

- **40% errors:** the sidecar tries up to 3 times. All three fail only 0.4 × 0.4 × 0.4 = 6.4% of the time. Retries hide small problems, so always watch the retry count too.
- **Too slow:** each try stops after 0.3 s, and all together after at most 1 s. The user gets a quick error instead of a long wait.

### The load balancer itself fails

In this project everything behind it stops. This is a **single point of failure**. Real systems run two or more balancers.

## 6. What changes with many servers and many users

- **CDN:** many locations. DNS or **anycast** (one IP address announced from many places) brings the user to a near one. A middle cache layer, the **origin shield**, protects the origin from many edges asking at once.
- **Load balancer:** several balancers, often a layer 4 one in front of many layer 7 ones. Servers come and go, so the list comes from **service discovery**, not from a file.
- **Algorithm:** looking at all servers for each request is slow. Envoy normally picks 2 random servers and takes the less busy one ("power of two choices"). It is almost as good.
- **Panic threshold:** if more than half of the servers look unhealthy, Envoy ignores health checks by default and sends to all. The check itself may be wrong, and a few healthy servers would be crushed. We switched this off, because with 3 servers it would confuse the demo.
- **Spare room:** if 1 of 3 servers dies, the other two get 50% more work each. If they were already at 80%, they fail too.
- **Mesh:** hundreds of sidecars need a control plane, short-lived certificates, and **tracing** to follow one request through many services. Each sidecar costs memory and a little time per call. Newer designs, such as Istio ambient mode, use fewer proxies.

## 7. When to use it, and when not

**CDN.** Use it for images, scripts, video and public pages. Not for private answers, or data that must always be exact.

**Load balancer.** Use it as soon as you have two servers. With one server, it still helps with HTTPS and restarts.

**Service mesh.** Use it with many services, several languages, and a real need for mTLS and traffic control everywhere. Do not use it for 3 services. It is a lot to operate.

| You need | Option | Good | Not good |
|---|---|---|---|
| Fast files | CDN | Near users, protects the origin | Old copies, purge needed |
| | Browser cache only | Free | Does not help the first visit, you cannot purge it |
| | Bigger origin | Simple | Distance stays |
| Share the load | Load balancer | Health checks, quick reaction | One more part to run |
| | DNS round robin | Very simple | DNS answers are cached, so dead servers stay in use |
| | One bigger server | No new parts | Has a limit, single point of failure |
| Safe internal calls | Service mesh | Same rules for every language | Complex, uses memory |
| | Library in each app | Fast, no proxy | Update every app, one library per language |
| | API gateway | One place for outside traffic | Does not cover service-to-service calls well |

## 8. Common mistakes and wrong beliefs

- **"A load balancer means zero failed requests."** No. Requests running on a dead server can be lost.
- **"Health checks react at once."** No. They need time: interval × threshold.
- **"More retries mean more reliability."** Only for short problems. In an overload they make it worse.
- **"A CDN is only for images."** It can also cache API answers, block attacks and end TLS near the user.
- **"When the origin is down, the CDN saves everything."** Only files it has already, and only if the rules allow old copies.
- **"mTLS makes the system secure."** It proves identity and encrypts. You still need rules for who may do what.
- **"A mesh replaces the load balancer."** They work in different places, and a mesh also balances load inside.
- **"The health check should test the database too."** Careful. If the database is slow for a moment, all servers fail the check together, and the whole site goes down.
- **"Consistent hashing spreads load perfectly."** No. It keeps users in place. The spread can be uneven.
- **Using cookies or user data without putting them in the cache rules.** Then one user can see another user's page.

## 9. Interview questions

**1. What is the difference between layer 4 and layer 7 load balancing?**
Layer 4 sees addresses and connections. It is fast and works for any protocol. Layer 7 reads the HTTP request, so it can route by path, retry single requests and add headers, but it does more work.

**2. When is least connections better than round robin?**
When requests take very different times, or one server is slow. Round robin gives a slow server the same share. With HTTP/2, count running requests instead of connections.

**3. What happens to users in the seconds after a server dies?**
Requests running on it are lost. New ones fail to connect, and the balancer can safely retry them on another server. After the health check threshold, the server gets no traffic.

**4. Why consistent hashing and not `hash % N`?**
When N changes, `hash % N` moves most keys. Consistent hashing moves about 1/N of them. This matters for caches, because moved keys are cache misses. Real tools can move a few more.

**5. A file changed, but users see the old one. What do you do?**
Purge it now. For the future, use versioned file names, so a new file has a new URL, and choose a TTL that fits the content.

**6. What is the difference between data plane and control plane?**
The data plane is the proxies that carry requests. The control plane configures them. If the control plane stops, traffic normally continues with the last settings.

**7. What does mutual TLS add to normal TLS?**
The client also proves its identity with a certificate. So each service knows who is calling. In a mesh the sidecars do this, so the app code does not change.

**8. How do you prevent a retry storm?**
Retry in one layer only, with a retry budget, backoff with jitter, a total timeout, and only for idempotent requests. A circuit breaker can stop calls to a service that is clearly down.

## 10. Read this just before recording

1. Three layers: CDN near the user, load balancer at the door, mesh between services.
2. North-south is user to system. East-west is service to service.
3. The CDN keeps copies. HIT is fresh, MISS asks the origin, STALE is old but useful.
4. TTL says how long a copy is fresh. Purge deletes it now.
5. The balancer checks health every second. Two failures and the server is out, in about 3 seconds.
6. New requests are retried on another server. Requests already running on the dead one can be lost.
7. Round robin takes turns, least requests avoids slow servers, consistent hashing keeps a user on one server.
8. A sidecar adds mutual TLS, retries, timeouts and a 90/10 split. The app code does not change.
9. Retries help with short problems. Without limits they cause a retry storm.
10. This is a small model. A real CDN is global, and a real mesh has a control plane.
