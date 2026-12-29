🚀 Day 20/21 (Advanced Backend & System Design) — Load Balancing + CDN + Service Mesh → Scalable Infrastructure

Problem: one server, far from the user, doing everything.

User ---- far away ----> [ one server ] ---> 💥
slow, overloaded, and one crash stops it all

Three layers fix this:

User -> [CDN edge] -> origin (files)
User -> [Load balancer] -> app-1 / app-2 / app-3
orders -> [sidecar] = mTLS = [sidecar] -> pricing v1 (90%) / v2 (10%)

1. The CDN keeps copies near the user. If the origin is down, an old copy is often better than an error.
2. The load balancer checks each server every second. Two failed checks and it is out.
3. The service mesh puts a proxy next to each service. It adds mutual TLS, retries, timeouts and a canary split. The app code does not change.
4. Retrying a failed connection is safe. Retrying a request that was already running may not be.
5. Retries need limits. Without them, a small problem becomes a retry storm.

Definitions:
• TTL: how long a cached copy counts as fresh
• Sidecar: a proxy that runs next to one service
• Mutual TLS: both sides prove who they are
• Canary release: a new version gets a small share of traffic first

The Project: Envoy, three app servers, three edge caches and two internal services, in Docker on my laptop. Users and regions are simulated. The requests and the failures are real.

I killed one server under load: 756 requests ok, 0 failed in that run. In 8 other kills, 0 to 4 failed each time.
I stopped the origin: 804 file requests ok, 635 of them from old copies.

Real logs:
[CHAOS] app-2 killed
[LB] app-2 failed its health checks, removed from rotation 2.6 s after the kill
[LOAD] last 10s: app-1=300 app-3=300 | HIT=356 MISS=40 | v1=364 v2=32
[CHAOS] origin stopped
[LOAD] last 10s: app-1=200 app-2=200 app-3=200 | HIT=4 STALE=392 | v1=357 v2=39

It is a learning model. A real CDN has many global locations, and a real mesh like Istio adds a control plane.

💼 Open to Backend & Distributed Systems opportunities

Code -> https://github.com/Tejas-lab-source/day20-advancedbackend-systemdesign

#SystemDesign #BackendDevelopment #LoadBalancing #CDN #ServiceMesh #DistributedSystems
