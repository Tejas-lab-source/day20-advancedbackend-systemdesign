import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { EdgeCache, type OriginFile } from "../../services/edge/edgeCache.ts";

let clock = 0;
let cache: EdgeCache;
let originUp = true;
let version = 1;

const origin = async (): Promise<OriginFile> => {
  if (!originUp) throw new Error("origin down");
  return { body: `v${version}`, contentType: "text/plain", lifetime: { freshMs: 10_000, staleIfErrorMs: 60_000 } };
};

beforeEach(() => {
  clock = 0;
  originUp = true;
  version = 1;
  cache = new EdgeCache(3, () => clock);
});

test("the first request is a MISS, the next one is a HIT", async () => {
  assert.equal((await cache.get("a", origin)).status, "MISS");
  assert.equal((await cache.get("a", origin)).status, "HIT");
  assert.equal(cache.originFetches, 1);
});

test("after the TTL the edge asks the origin again and gets the new file", async () => {
  await cache.get("a", origin);
  version = 2;
  clock = 9_999;
  assert.equal((await cache.get("a", origin)).file.body, "v1");
  clock = 10_000;
  const result = await cache.get("a", origin);
  assert.deepEqual([result.status, result.file.body], ["MISS", "v2"]);
});

test("origin down: HIT until the TTL ends, then STALE, then an error when the copy is too old", async () => {
  await cache.get("a", origin);
  originUp = false;
  assert.equal((await cache.get("a", origin)).status, "HIT");
  clock = 10_000;
  assert.equal((await cache.get("a", origin)).status, "STALE");
  clock = 70_000;
  await assert.rejects(cache.get("a", origin));
});

test("origin down: a file that was never cached fails", async () => {
  originUp = false;
  await assert.rejects(cache.get("never-seen", origin));
});

test("origin down: the edge does not ask again for every request", async () => {
  await cache.get("a", origin);
  originUp = false;
  clock = 10_000;
  for (let i = 0; i < 5; i++) await cache.get("a", origin);
  assert.equal(cache.originFetches, 2); // the first fill, and one failed try
  originUp = true;
  clock = 12_000;
  assert.equal((await cache.get("a", origin)).status, "MISS");
});

test("50 users missing the same file cause one origin request", async () => {
  await Promise.all(Array.from({ length: 50 }, () => cache.get("a", origin)));
  assert.equal(cache.originFetches, 1);
});

test("purge removes one file or all files", async () => {
  await cache.get("a", origin);
  await cache.get("b", origin);
  assert.equal(cache.purge("a"), 1);
  assert.equal(cache.purge("a"), 0);
  assert.equal((await cache.get("b", origin)).status, "HIT");
  assert.equal(cache.purge(), 1);
  assert.equal((await cache.get("b", origin)).status, "MISS");
});

test("a purge during a fetch stops the old file from being stored", async () => {
  let finish!: (file: OriginFile) => void;
  const slow = cache.get("a", () => new Promise((resolve) => (finish = resolve)));
  cache.purge("a");
  finish({ body: "old", contentType: "text/plain", lifetime: { freshMs: 10_000, staleIfErrorMs: 0 } });
  assert.equal((await slow).file.body, "old"); // the waiting user still gets an answer
  assert.equal(cache.size, 0);
});

test("a full cache drops the file that was not used for the longest time", async () => {
  for (const key of ["a", "b", "c"]) await cache.get(key, origin);
  await cache.get("a", origin);
  await cache.get("d", origin); // no room: "b" is now the least recently used
  assert.equal((await cache.get("a", origin)).status, "HIT");
  assert.equal((await cache.get("b", origin)).status, "MISS");
});
