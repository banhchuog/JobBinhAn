import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

// Run the actual TypeScript in a separate global context for every test. Only
// provider I/O, persistence, and timers are replaced; no API key or database is used.
const require = createRequire(import.meta.url);
const compiled = Object.fromEntries(["casso", "casso-api", "casso-sync"].map(name => [
  name,
  ts.transpileModule(readFileSync(new URL(`../src/lib/${name}.ts`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
]));

const NOW = "2026-12-09T13:20:00.000Z";
const RANGE = { fromDate: "2026-12-07", toDate: "2026-12-09" };
const PREVIOUS = {
  apiVersion: "v2", running: false, complete: true,
  lastAttemptAt: "2026-12-09T12:00:00.000Z",
  lastSuccessAt: "2026-12-08T10:00:00.000Z",
  lastFullScanAt: "2026-12-08T10:00:00.000Z",
  lastCompleteRange: { fromDate: "2026-11-08", toDate: "2026-12-08" },
};

const copy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));

function transaction(id, overrides = {}) {
  return { id, amount: 65_000, when: "2026-12-08 10:00:00", description: "Fixture payment", ...overrides };
}

function page(records, overrides = {}) {
  return { records, page: 1, pageSize: 100, totalPages: 1, totalRecords: records.length, nextPage: null, ...overrides };
}

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function harness(options = {}) {
  let now = Date.parse(options.now ?? NOW);
  const shared = options.shared ?? { status: copy(options.previous), rows: new Map(), lockHeld: false };
  const calls = { fetch: [], save: [], upsert: [], verify: [], delays: [], logs: [], timers: [], locks: 0 };
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const context = vm.createContext({
    Date: Clock, Error, Buffer, URL, URLSearchParams, AbortSignal,
    process: { env: { DATABASE_URL: "isolated-test-database", CASSO_API_KEY: "AK_isolated_fixture", ...options.env } },
    console: {
      info: (...args) => calls.logs.push(["info", ...copy(args)]),
      error: (...args) => calls.logs.push(["error", ...copy(args)]),
    },
    fetch: async () => assert.fail("tests must never access the network"),
    setTimeout: (callback, milliseconds) => {
      const timer = { callback, milliseconds, unref() {} };
      calls.timers.push(timer);
      return timer;
    },
  });
  const loaded = new Map();
  function load(name) {
    if (loaded.has(name)) return loaded.get(name);
    const module = { exports: {} };
    loaded.set(name, module.exports);
    const localRequire = dependency => {
      if (dependency === "node:timers/promises") return {
        setTimeout: async milliseconds => {
          calls.delays.push(milliseconds);
          now += milliseconds;
        },
      };
      if (dependency === "./db") return db;
      if (dependency === "./casso") return load("casso");
      if (dependency === "./casso-api") return {
        ...load("casso-api"),
        fetchCassoPage: async request => {
          calls.fetch.push(copy(request));
          return options.fetch ? options.fetch(copy(request), calls.fetch.length, load("casso-api")) : page([]);
        },
      };
      return require(dependency);
    };
    const execute = vm.runInContext(`(function (exports, require, module) {\n${compiled[name]}\n})`, context, { filename: `${name}.ts` });
    execute(module.exports, localRequire, module);
    loaded.set(name, module.exports);
    return module.exports;
  }
  const db = {
    initSchema: async () => {},
    getSetting: async key => {
      assert.equal(key, "casso_sync_status");
      return copy(shared.status) ?? null;
    },
    upsertSetting: async (key, status) => {
      assert.equal(key, "casso_sync_status");
      shared.status = copy(status);
      calls.save.push(copy(status));
    },
    upsertCassoTransactions: async transactions => {
      const batch = copy(transactions);
      calls.upsert.push(batch);
      if (options.upsert) return options.upsert(batch, shared);
      for (const tx of batch) shared.rows.set(tx.transactionId, tx);
      return batch.length;
    },
    verifyCassoTransactions: async transactions => {
      const expected = copy(transactions);
      calls.verify.push(expected);
      if (options.verify) return options.verify(expected, shared);
      for (const tx of expected) assert.deepEqual(shared.rows.get(tx.transactionId), tx);
      return { checked: expected.length, missing: 0, mismatches: 0, matched: true };
    },
    withCassoSyncLock: async work => {
      calls.locks++;
      if (shared.lockHeld) return null;
      shared.lockHeld = true;
      try { return await work(); }
      finally { shared.lockHeld = false; }
    },
  };
  const sync = load("casso-sync");
  return {
    sync, calls, shared, context,
    now: () => new Date(now).toISOString(),
    run: async (range = RANGE) => {
      await sync.triggerCassoSync(range);
      await context.jobBinhAnCassoSync;
      return copy(shared.status);
    },
  };
}

function assertPriorCoveragePreserved(status) {
  assert.equal(status.running, false);
  assert.equal(status.complete, false);
  assert.equal(status.lastSuccessAt, PREVIOUS.lastSuccessAt);
  assert.equal(status.lastFullScanAt, PREVIOUS.lastFullScanAt);
  assert.deepEqual(status.lastCompleteRange, PREVIOUS.lastCompleteRange);
  assert.ok(status.error);
}

test("completes every page, counts unique source records, and verifies every stored incoming record", async () => {
  const records = [
    transaction("income-1"),
    transaction("income-2", { amount: 165_000, when: "2026-12-08" }),
    transaction("other-income", { amount: 599_000, when: "2026-12-09 08:00:00" }),
    transaction("debit", { amount: -65_000 }),
  ];
  const h = harness({ fetch: request => page(records.slice((request.page - 1) * 2, request.page * 2), {
    page: request.page, pageSize: 2, totalPages: 2, totalRecords: 4, nextPage: request.page === 1 ? 2 : null,
  }) });
  const status = await h.run();
  assert.deepEqual(h.calls.fetch, [{ ...RANGE, page: 1 }, { ...RANGE, page: 2 }]);
  assert.deepEqual(h.calls.delays, [31_000]);
  assert.equal(status.complete, true);
  assert.equal(status.running, false);
  assert.equal(status.pages, 2);
  assert.equal(status.fetched, 4);
  assert.equal(status.totalRecords, 4);
  assert.equal(status.saved, 3);
  assert.equal(status.verified, 3);
  assert.equal(status.ignored, 1);
  assert.equal(status.invalid, 0);
  assert.equal(status.skipped, 1);
  assert.equal(status.error, null);
  assert.equal(status.lastSuccessAt, h.now());
  assert.deepEqual(status.lastCompleteRange, RANGE);
  assert.deepEqual(status.days, { "2026-12-08": { count: 2, amount: 230_000, missingTime: 1 } });
  assert.deepEqual(h.calls.verify[0].map(tx => tx.transactionId), ["income-1", "income-2", "other-income"]);
  assert.ok(h.calls.save.slice(0, -1).every(saved => saved.complete === false && saved.lastSuccessAt === null));
});

test("an empty verified source range is complete and a full scan advances its own marker", async () => {
  const h = harness();
  const status = await h.run({ fromDate: "2026-11-09", toDate: "2026-12-09" });
  assert.equal(status.complete, true);
  assert.equal(status.fetched, 0);
  assert.equal(status.saved, 0);
  assert.equal(status.verified, 0);
  assert.equal(status.lastFullScanAt, status.lastSuccessAt);
  assert.deepEqual(h.calls.verify, [[]]);
});

test("duplicate provider IDs cannot inflate saved revenue or satisfy a larger source count", async () => {
  const h = harness({ previous: PREVIOUS, fetch: request => page([transaction("replayed")], {
    page: request.page, pageSize: 1, totalPages: 2, totalRecords: 2, nextPage: request.page === 1 ? 2 : null,
  }) });
  const status = await h.run();
  assertPriorCoveragePreserved(status);
  assert.equal(status.pages, 2);
  assert.equal(status.fetched, 1);
  assert.equal(status.saved, 1);
  assert.equal(h.shared.rows.size, 1);
  assert.equal(h.calls.verify.length, 0);
});

test("401 stops without retry and preserves the last successful range", async () => {
  const h = harness({ previous: PREVIOUS, fetch: (_request, _call, api) => { throw new api.CassoApiError("Authentication rejected", 401); } });
  const status = await h.run();
  assertPriorCoveragePreserved(status);
  assert.equal(status.httpStatus, 401);
  assert.equal(status.pages, 0);
  assert.equal(h.calls.fetch.length, 1);
  assert.deepEqual(h.calls.delays, []);
});

test("429 retries are bounded, respect Retry-After, and never advance successful coverage on exhaustion", async () => {
  const h = harness({ previous: PREVIOUS, fetch: (_request, _call, api) => { throw new api.CassoApiError("Rate limited", 429, 45); } });
  const status = await h.run();
  assertPriorCoveragePreserved(status);
  assert.equal(status.httpStatus, 429);
  assert.equal(h.calls.fetch.length, 3);
  assert.deepEqual(h.calls.delays, [45_000, 45_000]);
  assert.equal(h.calls.verify.length, 0);
});

test("a transient rate limit can recover and complete only after its page is persisted and verified", async () => {
  const h = harness({ previous: PREVIOUS, fetch: (_request, call, api) => {
    if (call === 1) throw new api.CassoApiError("Rate limited", 429, 1);
    return page([transaction("recovered")]);
  } });
  const status = await h.run();
  assert.equal(status.complete, true);
  assert.equal(status.saved, 1);
  assert.equal(status.verified, 1);
  assert.deepEqual(h.calls.delays, [31_000]);
});

test("a failed later page keeps partial writes visible but preserves prior successful coverage", async () => {
  const h = harness({ previous: PREVIOUS, fetch: (request, _call, api) => {
    if (request.page === 2) throw new api.CassoApiError("Upstream unavailable", 503);
    return page([transaction("first-page")], { pageSize: 1, totalPages: 2, totalRecords: 2, nextPage: 2 });
  } });
  const status = await h.run();
  assertPriorCoveragePreserved(status);
  assert.equal(status.httpStatus, 503);
  assert.equal(status.pages, 1);
  assert.equal(status.saved, 1);
  assert.equal(status.fetched, 1);
  assert.equal(status.totalRecords, 2);
  assert.deepEqual(h.calls.fetch.map(request => request.page), [1, 2, 2, 2]);
  assert.deepEqual(h.calls.delays, [31_000, 31_000, 31_000]);
  assert.equal(h.calls.verify.length, 0);
});

test("an incoming record without a valid date prevents complete status while preserving valid rows", async () => {
  const h = harness({ previous: PREVIOUS, fetch: () => page([
    transaction("valid"), { id: "invalid", creditAmount: 65_000 },
  ]) });
  const status = await h.run();
  assertPriorCoveragePreserved(status);
  assert.equal(status.fetched, 2);
  assert.equal(status.saved, 1);
  assert.equal(status.invalid, 1);
  assert.equal(status.ignored, 0);
  assert.equal(status.verified, 1);
});

test("unparseable transaction amounts are invalid, not proven debits", async () => {
  const h = harness({ previous: PREVIOUS, fetch: () => page([
    transaction("unknown-direction", { amount: "not-a-number" }),
  ]) });
  const status = await h.run();
  assertPriorCoveragePreserved(status);
  assert.equal(status.invalid, 1);
  assert.equal(status.ignored, 0);
});

test("explicit debits are counted as source records and excluded from income verification", async () => {
  const h = harness({ fetch: () => page([
    transaction("negative", { amount: -65_000 }),
    transaction("debit-amount", { amount: undefined, debitAmount: 65_000 }),
    transaction("out", { type: "out" }),
  ]) });
  const status = await h.run();
  assert.equal(status.complete, true);
  assert.equal(status.fetched, 3);
  assert.equal(status.saved, 0);
  assert.equal(status.invalid, 0);
  assert.equal(status.ignored, 3);
  assert.equal(status.verified, 0);
  assert.deepEqual(status.days, {});
});

test("source total mismatch and a missing provider ID cannot produce complete status", async t => {
  for (const [name, response] of [
    ["count mismatch", page([transaction("only-one")], { totalRecords: 2 })],
    ["missing provider ID", page([transaction(undefined)])],
    ["outside requested dates", page([transaction("out-of-range", { when: "2026-12-06 23:59:59" })])],
  ]) await t.test(name, async () => {
    const h = harness({ previous: PREVIOUS, fetch: () => response });
    assertPriorCoveragePreserved(await h.run());
  });
});

test("missing or mismatched database rows prevent complete status even when the source count matches", async t => {
  for (const [name, verification] of [
    ["missing", { checked: 1, missing: 1, mismatches: 0, matched: false }],
    ["mismatch", { checked: 1, missing: 0, mismatches: 1, matched: false }],
  ]) await t.test(name, async () => {
    const h = harness({ previous: PREVIOUS, fetch: () => page([transaction("verify-me")]), verify: () => verification });
    const status = await h.run();
    assertPriorCoveragePreserved(status);
    assert.equal(status.verified, verification.checked);
    assert.equal(status.missing, verification.missing);
    assert.equal(status.mismatches, verification.mismatches);
    assert.deepEqual(h.calls.verify[0].map(tx => tx.transactionId), ["verify-me"]);
  });
});

test("a persistence failure cannot advance coverage or run verification", async () => {
  const h = harness({
    previous: PREVIOUS, fetch: () => page([transaction("not-persisted")]),
    upsert: async () => { throw new Error("injected persistence failure"); },
  });
  const status = await h.run();
  assertPriorCoveragePreserved(status);
  assert.equal(status.saved, 0);
  assert.equal(h.calls.verify.length, 0);
});

test("overlapping triggers share the in-process run and a second worker cannot bypass the database lock", async () => {
  const entered = deferred();
  const unblock = deferred();
  const shared = { status: undefined, rows: new Map(), lockHeld: false };
  const first = harness({ shared, fetch: async () => { entered.resolve(); await unblock.promise; return page([transaction("one-worker")]); } });
  const second = harness({ shared, fetch: () => assert.fail("another worker must not fetch while locked") });
  await first.sync.triggerCassoSync(RANGE);
  await entered.promise;
  const pending = first.context.jobBinhAnCassoSync;
  try {
    await first.sync.triggerCassoSync(RANGE);
    assert.equal(first.context.jobBinhAnCassoSync, pending);
    await second.run();
    assert.equal(first.calls.fetch.length, 1);
    assert.equal(first.calls.locks, 1);
    assert.equal(second.calls.fetch.length, 0);
    assert.equal(second.calls.save.length, 0);
  } finally {
    unblock.resolve();
    await pending;
  }
  assert.equal(shared.status.complete, true);
  assert.equal(shared.rows.size, 1);
  assert.equal(shared.lockHeld, false);
});

test("date ranges use Vietnam days, daily full scans, recovery overlap, and the one-year bound", () => {
  const h = harness();
  const base = h.sync.defaultSyncStatus();
  assert.equal(h.sync.vietnamDate(new Date("2026-12-08T17:01:00Z")), "2026-12-09");
  assert.deepEqual(copy(h.sync.chooseSyncRange(base)), { fromDate: "2026-11-09", toDate: "2026-12-09" });
  assert.deepEqual(copy(h.sync.chooseSyncRange({ ...base, lastFullScanAt: NOW, lastSuccessAt: "2026-12-08T18:00:00Z" })), RANGE);
  assert.deepEqual(copy(h.sync.chooseSyncRange({ ...base, lastFullScanAt: "2026-12-07T00:00:00Z", lastSuccessAt: NOW })), {
    fromDate: "2026-11-09", toDate: "2026-12-09",
  });
  assert.deepEqual(copy(h.sync.chooseSyncRange({ ...base, lastSuccessAt: "2026-10-01T00:00:00Z" })), {
    fromDate: "2026-09-29", toDate: "2026-12-09",
  });
  assert.deepEqual(copy(h.sync.chooseSyncRange({ ...base, lastSuccessAt: "2024-01-01T00:00:00Z" })), {
    fromDate: "2025-12-09", toDate: "2026-12-09",
  });
});

test("invalid, future, reversed, and overlong explicit date ranges fail before any source request", async () => {
  const h = harness();
  for (const range of [
    { fromDate: "2026-02-30", toDate: "2026-12-09" },
    { fromDate: "2026-12-09", toDate: "2026-12-10" },
    { fromDate: "2026-12-09", toDate: "2026-12-08" },
    { fromDate: "2025-12-08", toDate: "2026-12-09" },
  ]) await assert.rejects(h.sync.triggerCassoSync(range));
  assert.equal(h.calls.fetch.length, 0);
  assert.equal(h.calls.save.length, 0);
});

test("explicit range requests are not falsely queued during an active run or its cooldown", async t => {
  const historicalRange = { fromDate: "2026-10-01", toDate: "2026-10-03" };
  await t.test("active run", async () => {
    const entered = deferred();
    const unblock = deferred();
    const h = harness({ fetch: async () => { entered.resolve(); await unblock.promise; return page([]); } });
    await h.sync.triggerCassoSync(RANGE);
    await entered.promise;
    const pending = h.context.jobBinhAnCassoSync;
    try {
      const response = copy(await h.sync.triggerCassoSync(historicalRange));
      assert.deepEqual(response, { queued: false, running: true, statusUrl: "/api/casso/status", retryAfterSeconds: 0 });
      assert.equal(h.context.jobBinhAnCassoSync, pending);
      assert.deepEqual(h.calls.fetch, [{ ...RANGE, page: 1 }]);
    } finally {
      unblock.resolve();
      await pending;
    }
  });
  await t.test("cooldown", async () => {
    const h = harness({ previous: { ...PREVIOUS, lastAttemptAt: "2026-12-09T13:19:00.000Z" } });
    const response = copy(await h.sync.triggerCassoSync(historicalRange));
    assert.deepEqual(response, { queued: false, running: false, statusUrl: "/api/casso/status", retryAfterSeconds: 240 });
    assert.equal(h.calls.fetch.length, 0);
    assert.equal(h.calls.save.length, 0);
  });
});

test("completing a historical range does not treat the execution day as verified coverage", async () => {
  const historicalRange = { fromDate: "2026-10-01", toDate: "2026-10-03" };
  const h = harness({ previous: { ...PREVIOUS, lastFullScanAt: NOW } });
  const status = await h.run(historicalRange);
  assert.equal(status.complete, true);
  assert.equal(status.lastSuccessAt, NOW);
  assert.deepEqual(status.lastCompleteRange, historicalRange);
  assert.deepEqual(copy(h.sync.chooseSyncRange(status)), {
    fromDate: "2026-10-01", toDate: "2026-12-09",
  });
});

test("the scheduler uses injected unreferenced timers and never starts duplicate timers", () => {
  const h = harness();
  h.sync.startCassoSyncScheduler();
  h.sync.startCassoSyncScheduler();
  assert.equal(h.calls.timers.length, 1);
  assert.equal(h.calls.timers[0].milliseconds, 1_000);
  assert.equal(h.calls.fetch.length, 0);
  const disabled = harness({ env: { CASSO_SYNC_DISABLED: "true" } });
  disabled.sync.startCassoSyncScheduler();
  assert.equal(disabled.calls.timers.length, 0);
});
