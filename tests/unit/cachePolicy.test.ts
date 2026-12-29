import assert from "node:assert/strict";
import { test } from "node:test";
import { cacheKey, readLifetime } from "../../services/edge/cachePolicy.ts";

test("parameter order and tracking parameters do not change the cache key", () => {
  assert.equal(cacheKey("GET", "/files/a?w=1&h=2&utm_source=mail"), cacheKey("GET", "/files/a?h=2&w=1"));
});

test("parameters that change the file do change the cache key", () => {
  assert.notEqual(cacheKey("GET", "/files/a?w=1"), cacheKey("GET", "/files/a?w=2"));
});

test("the origin's cache-control header sets the lifetime", () => {
  assert.deepEqual(readLifetime(200, "public, max-age=10, stale-if-error=600", false), { freshMs: 10_000, staleIfErrorMs: 600_000 });
  assert.equal(readLifetime(200, "max-age=10, s-maxage=60", false)?.freshMs, 60_000);
});

test("errors, private answers and answers with cookies are never stored", () => {
  assert.equal(readLifetime(500, "max-age=10", false), null);
  assert.equal(readLifetime(200, "private, max-age=10", false), null);
  assert.equal(readLifetime(200, "no-store", false), null);
  assert.equal(readLifetime(200, "max-age=10", true), null);
  assert.equal(readLifetime(200, null, false), null);
});
