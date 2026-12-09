import assert from "node:assert/strict";
import test from "node:test";
import {
  AEP_AMOUNTS,
  getTransactions,
  getTransactionDate,
  getTransactionTimestamp,
  normalizeCassoTransaction,
  toDateKey,
  toIsoTimestamp,
} from "../src/lib/casso.ts";

test("normalizes the transactionDateTime field in a Casso V2 webhook", () => {
  const payload = {
    error: 0,
    data: {
      id: 812345,
      reference: "BANK-REF-812345",
      amount: 65_000,
      description: "Payment",
      transactionDateTime: "2026-12-09 13:48:43",
      accountNumber: "test-account",
    },
  };
  const transactions = getTransactions(payload);
  assert.equal(transactions.length, 1);

  const normalized = normalizeCassoTransaction(transactions[0]);
  assert.ok(normalized);
  assert.equal(normalized.transactionId, "812345");
  assert.equal(normalized.bookingDate, "2026-12-09");
  assert.equal(normalized.transactionAt, "2026-12-09T06:48:43.000Z");
  assert.equal(normalized.isIncoming, true);
  assert.equal(normalized.isAep, true);
  assert.equal(normalized.receivedAt, undefined);
});

test("preserves the legacy webhook shape and stable provider transaction ID", () => {
  const legacy = {
    id: 812345,
    tid: "BANK-REF-812345",
    amount: 65_000,
    when: "2026-12-09 13:48:43",
  };
  const transactions = getTransactions({ error: 0, data: [legacy] });
  assert.equal(transactions.length, 1);

  const normalized = normalizeCassoTransaction(transactions[0]);
  assert.ok(normalized);
  assert.equal(normalized.transactionId, "812345");
  assert.equal(normalized.bookingDate, "2026-12-09");
  assert.equal(normalized.transactionAt, "2026-12-09T06:48:43.000Z");
});

test("extracts records from paginated API responses", () => {
  const records = [
    { id: 1, amount: 65_000, when: "2026-12-08 23:59:00" },
    { id: 2, amount: 165_000, when: "2026-12-09 00:01:00" },
  ];
  assert.deepEqual(
    getTransactions({ error: 0, data: { page: 1, totalPages: 2, records } }),
    records,
  );
});

test("assigns UTC and offset timestamps to the correct Vietnam calendar day", () => {
  assert.equal(toDateKey("2026-12-08T18:30:00Z"), "2026-12-09");
  assert.equal(toDateKey("2026-12-08T11:30:00-07:00"), "2026-12-09");
  assert.equal(toDateKey("2026-12-09T01:30:00+07:00"), "2026-12-09");

  const normalized = normalizeCassoTransaction({
    id: 3,
    amount: 165_000,
    transactionDateTime: "2026-12-08T18:30:00Z",
  });
  assert.ok(normalized);
  assert.equal(normalized.bookingDate, "2026-12-09");
  assert.equal(normalized.transactionAt, "2026-12-08T18:30:00.000Z");
});

test("keeps bank-local timestamps and explicit legacy booking dates", () => {
  assert.equal(toDateKey("2026-12-09 00:01:02.123"), "2026-12-09");
  assert.equal(
    getTransactionTimestamp({ transactionDateTime: "2026-12-09 00:01:02.123" }),
    "2026-12-08T17:01:02.123Z",
  );
  assert.equal(
    getTransactionDate({
      bookingDate: "2026-12-08",
      transactionDateTime: "2026-12-09 00:01:02",
    }),
    "2026-12-08",
  );
});

test("prefers transactionDateTime over ingestion-related legacy timestamp fields", () => {
  assert.equal(
    getTransactionTimestamp({
      transactionDateTime: "2026-12-08 23:59:00",
      createdAt: "2026-12-09T06:00:00Z",
      receivedAt: "2026-12-09T07:00:00Z",
    }),
    "2026-12-08T16:59:00.000Z",
  );
});

test("does not invent a transaction timestamp for a date-only record", () => {
  const normalized = normalizeCassoTransaction({
    id: 4,
    amount: 270_000,
    bookingDate: "2026-12-09",
    receivedAt: "2026-12-09T12:00:00Z",
  });
  assert.ok(normalized);
  assert.equal(normalized.bookingDate, "2026-12-09");
  assert.equal(normalized.transactionAt, undefined);
});

test("keeps the existing revenue amounts and outgoing transaction behavior", () => {
  assert.deepEqual([...AEP_AMOUNTS], [65_000, 165_000, 270_000, 420_000]);
  const base = { id: 5, transactionDateTime: "2026-12-09 12:00:00" };
  assert.equal(normalizeCassoTransaction({ ...base, amount: -65_000 }), null);
  assert.equal(normalizeCassoTransaction({ ...base, amount: 0 }), null);
  assert.equal(normalizeCassoTransaction({ ...base, amount: 65_000, type: "out" })?.isAep, false);
  assert.equal(normalizeCassoTransaction({ ...base, amount: 599_000 })?.isAep, false);
});

test("rejects incoming records whose transaction date is absent", () => {
  assert.equal(normalizeCassoTransaction({ id: 6, amount: 65_000 }), null);
});

test("rejects impossible dates and times instead of rolling them into another day", () => {
  const invalid = [
    "2026-99-99",
    "2026-00-09",
    "2026-12-00",
    "2026-02-30",
    "2025-02-29",
    "2026-04-31",
    "2026/02/30",
    "02/30/2026",
    "2026-02-30 12:00:00",
    "2026-02-30T12:00:00Z",
    "2026-02-30T12:00:00+07:00",
    "2026-12-09 25:00:00",
    "2026-12-09T25:00:00Z",
    "2026-12-09 10:60:00",
    "2026-12-09 23:59:60",
    "2026-12-09T10:00:00+99:00",
  ];
  for (const value of invalid) {
    assert.equal(toDateKey(value), null, value);
    assert.equal(toIsoTimestamp(value), null, value);
    assert.equal(normalizeCassoTransaction({ id: 7, amount: 65_000, transactionDateTime: value }), null, value);
  }
});

test("preserves leap days, valid legacy date formats, and Vietnam timestamp conversion", () => {
  assert.equal(toDateKey("2024-02-29"), "2024-02-29");
  assert.equal(toIsoTimestamp("2024-02-29 00:00:00"), "2024-02-28T17:00:00.000Z");
  assert.equal(toDateKey("2026/12/09"), "2026-12-09");
  assert.equal(toDateKey("12/09/2026"), "2026-12-09");
  assert.equal(toIsoTimestamp("2026-2-9 8:09:10"), "2026-02-09T01:09:10.000Z");
  assert.equal(toIsoTimestamp("Wed, 09 Dec 2026 06:48:43 GMT"), "2026-12-09T06:48:43.000Z");
  assert.equal(toDateKey("Tue, 08 Dec 2026 18:30:00 GMT"), "2026-12-09");
});
