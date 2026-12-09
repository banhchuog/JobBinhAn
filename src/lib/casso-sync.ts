import { setTimeout as delay } from "node:timers/promises";
import { fetchCassoPage, CassoApiError } from "./casso-api";
import { isIncomingTransaction, normalizeCassoTransaction, toNumber, type StoredCassoTransaction } from "./casso";
import {
  getSetting, initSchema, upsertSetting, upsertCassoTransactions,
  verifyCassoTransactions, withCassoSyncLock,
} from "./db";

const STATUS_KEY = "casso_sync_status";
const INTERVAL_MS = 5 * 60_000;
const PAGE_INTERVAL_MS = 31_000; // Lowest Casso tier: two calls/minute.
const MAX_PAGES = 1_000;

export type CassoSyncStatus = {
  running: boolean;
  complete: boolean;
  apiVersion: "v2" | "v3" | "unconfigured";
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastFullScanAt: string | null;
  fromDate: string | null;
  toDate: string | null;
  pages: number;
  fetched: number;
  saved: number;
  skipped: number;
  ignored: number;
  invalid: number;
  totalRecords: number | null;
  error: string | null;
  httpStatus?: number;
  updatedAt?: string;
  verified?: number;
  missing?: number;
  mismatches?: number;
  days?: Record<string, { count: number; amount: number; missingTime: number }>;
  lastCompleteRange?: { fromDate: string; toDate: string };
};

const runtime = globalThis as typeof globalThis & {
  jobBinhAnCassoSync?: Promise<void>;
  jobBinhAnCassoTimer?: ReturnType<typeof setTimeout>;
};

export function vietnamDate(now = new Date()) {
  return new Date(now.getTime() + 7 * 60 * 60_000).toISOString().slice(0, 10);
}

function addDays(value: string, days: number) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function apiVersion(): CassoSyncStatus["apiVersion"] {
  if (process.env.CASSO_APP_ID || process.env.CASSO_APP_SECRET) return "v3";
  return process.env.CASSO_API_KEY ? "v2" : "unconfigured";
}

export function defaultSyncStatus(): CassoSyncStatus {
  return {
    running: false, complete: false, apiVersion: apiVersion(),
    lastAttemptAt: null, lastSuccessAt: null, lastFullScanAt: null,
    fromDate: null, toDate: null, pages: 0, fetched: 0, saved: 0,
    skipped: 0, ignored: 0, invalid: 0, totalRecords: null, error: null,
  };
}

export async function readCassoSyncStatus(): Promise<CassoSyncStatus> {
  await initSchema();
  const saved = await getSetting(STATUS_KEY) as Partial<CassoSyncStatus> | null;
  return { ...defaultSyncStatus(), ...saved };
}

export function chooseSyncRange(previous: CassoSyncStatus, now = new Date()) {
  const today = vietnamDate(now);
  const needFullScan = !previous.lastFullScanAt ||
    now.getTime() - Date.parse(previous.lastFullScanAt) >= 24 * 60 * 60_000;
  const coveredThrough = previous.lastCompleteRange?.toDate ??
    (previous.lastSuccessAt ? vietnamDate(new Date(previous.lastSuccessAt)) : null);
  let fromDate = addDays(today, -30);
  if (!needFullScan && coveredThrough) {
    fromDate = addDays(coveredThrough, -2);
  }
  if (coveredThrough) {
    const recoveryStart = addDays(coveredThrough, -2);
    if (recoveryStart < fromDate) fromDate = recoveryStart;
  }
  const earliest = addDays(today, -365);
  if (fromDate < earliest) fromDate = earliest;
  return { fromDate, toDate: today };
}

export function validateSyncRange(fromDate: string, toDate: string, now = new Date()) {
  for (const date of [fromDate, toDate]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        Number.isNaN(Date.parse(`${date}T00:00:00Z`)) ||
        new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
      throw new Error("Ngày đồng bộ phải có dạng YYYY-MM-DD và là ngày hợp lệ.");
    }
  }
  if (fromDate > toDate || toDate > vietnamDate(now) ||
      Date.parse(toDate) - Date.parse(fromDate) > 365 * 24 * 60 * 60_000) {
    throw new Error("Khoảng đồng bộ tối đa 365 ngày, không được vượt ngày hiện tại.");
  }
}

async function saveStatus(status: CassoSyncStatus) {
  status.updatedAt = new Date().toISOString();
  await upsertSetting(STATUS_KEY, status);
}

async function reconcile(range?: { fromDate: string; toDate: string }) {
  await initSchema();
  await withCassoSyncLock(async () => {
    const previous = await readCassoSyncStatus();
    if (previous.lastAttemptAt && Date.now() - Date.parse(previous.lastAttemptAt) < INTERVAL_MS &&
        previous.apiVersion === apiVersion()) return;
    const chosen = range ?? chooseSyncRange(previous);
    validateSyncRange(chosen.fromDate, chosen.toDate);
    const status: CassoSyncStatus = {
      ...defaultSyncStatus(), lastSuccessAt: previous.lastSuccessAt,
      lastFullScanAt: previous.lastFullScanAt, lastCompleteRange: previous.lastCompleteRange,
      lastAttemptAt: new Date().toISOString(), running: true,
      fromDate: chosen.fromDate, toDate: chosen.toDate, days: {},
    };
    await saveStatus(status);
    const expected = new Map<string, StoredCassoTransaction>();
    const sourceIds = new Set<string>();
    let largestReportedTotal = 0;
    try {
      let page = 1;
      while (page <= MAX_PAGES) {
        let response;
        for (let attempt = 0; ; attempt++) {
          try {
            response = await fetchCassoPage({ fromDate: chosen.fromDate, toDate: chosen.toDate, page });
            break;
          } catch (error) {
            const retryable = error instanceof CassoApiError &&
              (error.status === 429 || error.status >= 500 || error.status === 0);
            if (!retryable || attempt >= 2) throw error;
            const retryMs = Math.max(PAGE_INTERVAL_MS, (error.retryAfterSeconds ?? 0) * 1000);
            if (retryMs > 5 * 60_000) throw error;
            await delay(retryMs);
          }
        }
        if (response.page !== page) throw new Error("Casso trả sai trang; chưa xác nhận đủ dữ liệu.");
        largestReportedTotal = Math.max(largestReportedTotal, response.totalRecords);
        const valid: StoredCassoTransaction[] = [];
        for (const raw of response.records) {
          // Only provider IDs can prove completeness of an API import.
          const id = String(raw.id ?? raw.transactionId ?? raw.transactionID ?? "").trim();
          if (!id) throw new Error("Casso trả giao dịch thiếu mã định danh; chưa xác nhận đủ dữ liệu.");
          if (sourceIds.has(id)) continue;
          sourceIds.add(id);
          if ([raw.amount, raw.amountNumber, raw.creditAmount, raw.debitAmount].every((amount) => toNumber(amount) === null)) {
            status.invalid++;
            continue;
          }
          if (!isIncomingTransaction(raw)) { status.ignored++; continue; }
          const tx = normalizeCassoTransaction(raw);
          if (!tx || tx.bookingDate < chosen.fromDate || tx.bookingDate > chosen.toDate) {
            status.invalid++;
            continue;
          }
          valid.push(tx);
          expected.set(tx.transactionId, tx);
          if (tx.isAep) {
            const day = status.days![tx.bookingDate] ??= { count: 0, amount: 0, missingTime: 0 };
            day.count++;
            day.amount += tx.amount;
            if (!tx.transactionAt) day.missingTime++;
          }
        }
        status.saved += await upsertCassoTransactions(valid);
        status.pages++;
        status.fetched = sourceIds.size;
        status.skipped = status.ignored + status.invalid;
        status.totalRecords = largestReportedTotal;
        await saveStatus(status);
        if (response.nextPage === null) break;
        if (response.nextPage !== page + 1) throw new Error("Casso trả phân trang không liên tục; chưa xác nhận đủ dữ liệu.");
        if (response.records.length === 0) throw new Error("Casso trả trang rỗng trước khi kết thúc.");
        page = response.nextPage;
        if (page > MAX_PAGES) throw new Error("Đã đạt giới hạn số trang; dữ liệu vẫn chưa đầy đủ.");
        await delay(PAGE_INTERVAL_MS);
      }
      if (sourceIds.size !== largestReportedTotal) {
        throw new Error(`Đã đọc ${sourceIds.size}/${largestReportedTotal} giao dịch nguồn; cần tiếp tục đối soát.`);
      }
      const verification = await verifyCassoTransactions([...expected.values()]);
      status.verified = verification.checked;
      status.missing = verification.missing;
      status.mismatches = verification.mismatches;
      if (!verification.matched || status.invalid > 0) {
        throw new Error(`Chưa đủ dữ liệu: ${status.invalid} giao dịch không hợp lệ, ${verification.missing} thiếu, ${verification.mismatches} sai khác.`);
      }
      status.complete = true;
      status.lastSuccessAt = new Date().toISOString();
      status.lastCompleteRange = { fromDate: chosen.fromDate, toDate: chosen.toDate };
      if (chosen.fromDate <= addDays(vietnamDate(), -30) && chosen.toDate === vietnamDate()) {
        status.lastFullScanAt = status.lastSuccessAt;
      }
      console.info("Casso sync complete", { fromDate: status.fromDate, toDate: status.toDate, fetched: status.fetched, saved: status.saved });
    } catch (error) {
      status.error = error instanceof Error ? error.message : "Không thể hoàn tất đồng bộ Casso.";
      if (error instanceof CassoApiError) status.httpStatus = error.status;
      console.error("Casso sync incomplete", { status: status.httpStatus, error: status.error, pages: status.pages });
    } finally {
      status.running = false;
      await saveStatus(status);
    }
  });
}

export async function triggerCassoSync(range?: { fromDate: string; toDate: string }) {
  if (range) validateSyncRange(range.fromDate, range.toDate);
  await initSchema();
  if (runtime.jobBinhAnCassoSync) {
    return { queued: false, running: true, statusUrl: "/api/casso/status", retryAfterSeconds: 0 };
  }
  const previous = await readCassoSyncStatus();
  const age = previous.lastAttemptAt ? Date.now() - Date.parse(previous.lastAttemptAt) : INTERVAL_MS;
  if (age < INTERVAL_MS && previous.apiVersion === apiVersion()) {
    return {
      queued: false, running: previous.running, statusUrl: "/api/casso/status",
      retryAfterSeconds: Math.ceil((INTERVAL_MS - age) / 1000),
    };
  }
  if (!runtime.jobBinhAnCassoSync) {
    runtime.jobBinhAnCassoSync = reconcile(range)
      .catch(() => console.error("Casso sync could not persist its status; retry scheduled."))
      .finally(() => { delete runtime.jobBinhAnCassoSync; });
  }
  return { queued: true, running: true, statusUrl: "/api/casso/status", retryAfterSeconds: 0 };
}

export function startCassoSyncScheduler() {
  if (runtime.jobBinhAnCassoTimer || !process.env.DATABASE_URL || process.env.CASSO_SYNC_DISABLED === "true") return;
  const tick = async () => {
    try {
      await triggerCassoSync();
      await runtime.jobBinhAnCassoSync;
    } catch {
      console.error("Casso scheduler will retry after a database connection failure.");
    } finally {
      runtime.jobBinhAnCassoTimer = setTimeout(tick, INTERVAL_MS);
      runtime.jobBinhAnCassoTimer.unref();
    }
  };
  runtime.jobBinhAnCassoTimer = setTimeout(tick, 1_000);
  runtime.jobBinhAnCassoTimer.unref();
}
