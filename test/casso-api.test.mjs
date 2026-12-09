import assert from "node:assert/strict";
import test from "node:test";
import { CassoApiError, fetchCassoPage } from "../src/lib/casso-api.ts";

const request = { fromDate: "2026-12-07", toDate: "2026-12-09", page: 1 };
const environmentKeys = ["CASSO_API_KEY", "CASSO_APP_ID", "CASSO_APP_SECRET", "CASSO_WEBHOOK_SECRET"];

function environment(t, values) {
  const original = Object.fromEntries(environmentKeys.map(key => [key, process.env[key]]));
  for (const key of environmentKeys) {
    if (values[key] === undefined) delete process.env[key];
    else process.env[key] = values[key];
  }
  t.after(() => {
    for (const key of environmentKeys) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  });
}

function pageBody(page = 1, totalRecords = 1) {
  const pageSize = 100;
  const totalPages = Math.ceil(totalRecords / pageSize);
  const count = Math.max(0, Math.min(pageSize, totalRecords - (page - 1) * pageSize));
  return {
    error: 0,
    data: {
      page,
      pageSize,
      totalPages,
      totalRecords,
      nextPage: page < totalPages ? page + 1 : 0,
      records: Array.from({ length: count }, (_, index) => ({ id: (page - 1) * pageSize + index + 1 })),
    },
  };
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}

test("V2 requests an explicit bounded date range and the documented pagination fields", async t => {
  environment(t, { CASSO_API_KEY: "AK_test-v2" });
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin, "https://oauth.casso.vn");
    assert.equal(url.pathname, "/v2/transactions");
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      fromDate: "2026-12-07", toDate: "2026-12-09", page: "1", pageSize: "100", sort: "ASC",
    });
    assert.equal(options.headers.Authorization, "Apikey AK_test-v2");
    assert.equal(options.cache, "no-store");
    assert.ok(options.signal instanceof AbortSignal);
    return json(pageBody(1, 101));
  });
  const result = await fetchCassoPage(request);
  assert.equal(result.records.length, 100);
  assert.equal(result.totalRecords, 101);
  assert.equal(result.nextPage, 2);
});

test("rejects a webhook secret as API credentials and rejects incomplete V3 credentials", async t => {
  environment(t, { CASSO_WEBHOOK_SECRET: "AK_not-an-api-key" });
  const fetch = t.mock.method(globalThis, "fetch", async () => assert.fail("must not call Casso"));
  await assert.rejects(fetchCassoPage(request), error => error instanceof CassoApiError && error.status === 503);
  process.env.CASSO_API_KEY = "AK_valid-legacy";
  process.env.CASSO_APP_ID = "partial-app";
  await assert.rejects(fetchCassoPage(request), error => error.status === 503);
  assert.equal(fetch.mock.calls.length, 0);
});

test("V3 exchanges app credentials, prefers V3, and caches the token across pages", async t => {
  environment(t, { CASSO_APP_ID: "cache-app", CASSO_APP_SECRET: "cache-secret", CASSO_API_KEY: "AK_old" });
  let tokenRequests = 0;
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    assert.equal(options.cache, "no-store");
    if (url.pathname === "/oauth/token") {
      tokenRequests++;
      assert.equal(options.method, "POST");
      assert.deepEqual(JSON.parse(options.body), { app_id: "cache-app", app_secret: "cache-secret" });
      return json({ access_token: "cache-token", token_type: "Bearer", expires_in: 900 });
    }
    assert.equal(url.origin, "https://openapi.casso.vn");
    assert.equal(url.pathname, "/flow/v3/transactions");
    assert.equal(options.headers.Authorization, "Bearer cache-token");
    return json(pageBody(Number(url.searchParams.get("page")), 101));
  });
  await fetchCassoPage(request);
  const last = await fetchCassoPage({ ...request, page: 2 });
  assert.equal(last.nextPage, null);
  assert.equal(last.records.length, 1);
  assert.equal(tokenRequests, 1);
});

test("V3 refreshes before the last 60 seconds of token validity", async t => {
  environment(t, { CASSO_APP_ID: "expiry-app", CASSO_APP_SECRET: "expiry-secret" });
  let now = 1_800_000_000_000;
  t.mock.method(Date, "now", () => now);
  let tokenRequests = 0;
  t.mock.method(globalThis, "fetch", async input => {
    if (new URL(input).pathname === "/oauth/token") {
      tokenRequests++;
      return json({ access_token: `expiry-token-${tokenRequests}`, exp: now / 1000 + 900 });
    }
    return json(pageBody());
  });
  await fetchCassoPage(request);
  now += 841_000;
  await fetchCassoPage(request);
  assert.equal(tokenRequests, 2);
});

test("concurrent V3 reads share one token exchange", async t => {
  environment(t, { CASSO_APP_ID: "concurrent-app", CASSO_APP_SECRET: "concurrent-secret" });
  let tokenRequests = 0;
  t.mock.method(globalThis, "fetch", async input => {
    if (new URL(input).pathname === "/oauth/token") {
      tokenRequests++;
      await new Promise(resolve => setTimeout(resolve, 5));
      return json({ access_token: "concurrent-token", expires_in: 900 });
    }
    return json(pageBody());
  });
  await Promise.all([fetchCassoPage(request), fetchCassoPage(request)]);
  assert.equal(tokenRequests, 1);
});

test("V3 refreshes a rejected token once and retries the page once", async t => {
  environment(t, { CASSO_APP_ID: "retry-app", CASSO_APP_SECRET: "retry-secret" });
  let tokens = 0;
  let pages = 0;
  t.mock.method(globalThis, "fetch", async (input, options) => {
    if (new URL(input).pathname === "/oauth/token") {
      tokens++;
      return json({ access_token: `retry-token-${tokens}`, expires_in: 900 });
    }
    pages++;
    if (pages === 1) return json({ message: "secret upstream body" }, 401);
    assert.equal(options.headers.Authorization, "Bearer retry-token-2");
    return json(pageBody());
  });
  assert.equal((await fetchCassoPage(request)).records.length, 1);
  assert.equal(tokens, 2);
  assert.equal(pages, 2);
});

test("V3 stops after the second authentication rejection", async t => {
  environment(t, { CASSO_APP_ID: "reject-app", CASSO_APP_SECRET: "reject-secret" });
  let tokens = 0;
  let pages = 0;
  t.mock.method(globalThis, "fetch", async input => {
    if (new URL(input).pathname === "/oauth/token") {
      tokens++;
      return json({ access_token: `reject-token-${tokens}`, expires_in: 900 });
    }
    pages++;
    return json({ error: 401, message: "private provider text" });
  });
  await assert.rejects(fetchCassoPage(request), error => error.status === 401 && !error.message.includes("private"));
  assert.equal(tokens, 2);
  assert.equal(pages, 2);
});

test("V2 authentication failure does not retry or expose the response body", async t => {
  environment(t, { CASSO_API_KEY: "AK_rejected-secret" });
  const fetch = t.mock.method(globalThis, "fetch", async () => json({ error: "AK_rejected-secret" }, 401));
  await assert.rejects(fetchCassoPage(request), error => error.status === 401 && !error.message.includes("AK_"));
  assert.equal(fetch.mock.calls.length, 1);
});

test("preserves the provider rate-limit retry delay", async t => {
  environment(t, { CASSO_API_KEY: "AK_rate-limit" });
  t.mock.method(globalThis, "fetch", async () => json({}, 429, { "Retry-After": "31" }));
  await assert.rejects(fetchCassoPage(request), error => error.status === 429 && error.retryAfterSeconds === 31);
});

test("rejects HTTP 200 application errors", async t => {
  environment(t, { CASSO_API_KEY: "AK_application-error" });
  t.mock.method(globalThis, "fetch", async () => json({ error: 99, message: "private details", data: null }));
  await assert.rejects(fetchCassoPage(request), error => error.status === 502 && !error.message.includes("private"));
});

test("rejects malformed, truncated, and inconsistent pagination instead of returning empty success", async t => {
  environment(t, { CASSO_API_KEY: "AK_invalid-pages" });
  const invalid = [
    { error: 0, data: {} },
    { error: 0, data: { ...pageBody().data, records: [] } },
    { error: 0, data: { ...pageBody().data, page: 2 } },
    { error: 0, data: { ...pageBody().data, records: [null] } },
    { error: 0, data: { ...pageBody().data, nextPage: 2 } },
  ];
  t.mock.method(globalThis, "fetch", async () => json(invalid.shift()));
  while (invalid.length) {
    await assert.rejects(fetchCassoPage(request), error => error.status === 502);
  }
});

test("accepts a genuinely empty source range with pagination metadata", async t => {
  environment(t, { CASSO_API_KEY: "AK_empty" });
  t.mock.method(globalThis, "fetch", async () => json(pageBody(1, 0)));
  assert.deepEqual(await fetchCassoPage(request), {
    records: [], page: 1, pageSize: 100, totalPages: 0, totalRecords: 0, nextPage: null,
  });
});

test("rejects invalid dates and page numbers before requesting source data", async t => {
  environment(t, { CASSO_API_KEY: "AK_invalid-request" });
  const fetch = t.mock.method(globalThis, "fetch", async () => assert.fail("must not call Casso"));
  await assert.rejects(fetchCassoPage({ ...request, fromDate: "2026-02-30" }), error => error.status === 400);
  await assert.rejects(fetchCassoPage({ ...request, page: 0 }), error => error.status === 400);
  await assert.rejects(fetchCassoPage({ ...request, toDate: "2026-12-01" }), error => error.status === 400);
  assert.equal(fetch.mock.calls.length, 0);
});

test("reports timeouts and network errors without leaking error details", async t => {
  environment(t, { CASSO_API_KEY: "AK_network" });
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    if (calls === 1) throw new DOMException("secret timeout details", "TimeoutError");
    throw new Error("secret network details");
  });
  await assert.rejects(fetchCassoPage(request), error => error.status === 504 && !error.message.includes("secret"));
  await assert.rejects(fetchCassoPage(request), error => error.status === 502 && !error.message.includes("secret"));
});
