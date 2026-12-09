import type { CassoPayloadObject } from "./casso";

export class CassoApiError extends Error {
  status: number;
  retryAfterSeconds?: number;

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.name = "CassoApiError";
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

interface CassoPageRequest {
  fromDate: string;
  toDate: string;
  page: number;
}

export interface CassoPage {
  records: CassoPayloadObject[];
  page: number;
  pageSize: number;
  totalPages: number;
  totalRecords: number;
  nextPage: number | null;
}

type Credentials =
  | { version: "v2"; apiKey: string }
  | { version: "v3"; appId: string; appSecret: string };

interface CachedToken {
  appId: string;
  appSecret: string;
  accessToken: string;
  expiresAt: number;
}

let cachedToken: CachedToken | null = null;
let pendingToken: {
  appId: string;
  appSecret: string;
  promise: Promise<CachedToken>;
} | null = null;

function credentials(): Credentials {
  const appId = process.env.CASSO_APP_ID?.trim() ?? "";
  const appSecret = process.env.CASSO_APP_SECRET?.trim() ?? "";
  if (appId || appSecret) {
    if (!appId || !appSecret) {
      throw new CassoApiError("Cần cấu hình đủ CASSO_APP_ID và CASSO_APP_SECRET để kết nối Casso V3.", 503);
    }
    return { version: "v3", appId, appSecret };
  }

  const apiKey = process.env.CASSO_API_KEY?.trim() ?? "";
  if (!apiKey.startsWith("AK_") || apiKey.length <= 3) {
    throw new CassoApiError("Cần cấu hình CASSO_APP_ID/CASSO_APP_SECRET hoặc CASSO_API_KEY còn hiệu lực.", 503);
  }
  return { version: "v2", apiKey };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isInteger(value: unknown, minimum: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum;
}

function retryAfterSeconds(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - Date.now()) / 1000)) : undefined;
}

function upstreamError(status: number, retryAfter?: number): CassoApiError {
  if (status === 401) {
    return new CassoApiError("Casso từ chối xác thực. Thông tin kết nối không hợp lệ hoặc đã hết hạn.", 401);
  }
  if (status === 403) {
    return new CassoApiError("Tài khoản Casso chưa có quyền truy cập giao dịch cho doanh nghiệp này.", 403);
  }
  if (status === 429) {
    return new CassoApiError("Đã chạm giới hạn gọi API Casso. Cần chờ trước khi thử lại.", 429, retryAfter);
  }
  return new CassoApiError(`Casso trả lỗi HTTP ${status}.`, status);
}

async function requestJson(url: string, options: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new CassoApiError("Casso không phản hồi trong thời gian chờ.", 504);
    }
    throw new CassoApiError("Không kết nối được tới Casso.", 502);
  }
  if (!response.ok) {
    throw upstreamError(response.status, retryAfterSeconds(response.headers.get("Retry-After")));
  }
  try {
    return await response.json();
  } catch {
    throw new CassoApiError("Casso trả về dữ liệu JSON không hợp lệ.", 502);
  }
}

async function createToken(auth: Extract<Credentials, { version: "v3" }>): Promise<CachedToken> {
  const startedAt = Date.now();
  const body = await requestJson("https://openapi.casso.vn/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ app_id: auth.appId, app_secret: auth.appSecret }),
  });
  if (!isObject(body) || typeof body.access_token !== "string" || !body.access_token.trim()) {
    throw new CassoApiError("Casso không cấp access token hợp lệ.", 502);
  }
  if (body.token_type !== undefined && String(body.token_type).toLowerCase() !== "bearer") {
    throw new CassoApiError("Casso trả về loại token không hợp lệ.", 502);
  }
  const expiresAt = isInteger(body.exp, 1)
    ? body.exp * 1000
    : isInteger(body.expires_in, 1) ? startedAt + body.expires_in * 1000 : 0;
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) {
    throw new CassoApiError("Casso trả về thời hạn token không hợp lệ.", 502);
  }
  return { appId: auth.appId, appSecret: auth.appSecret, accessToken: body.access_token.trim(), expiresAt };
}

async function accessToken(auth: Extract<Credentials, { version: "v3" }>): Promise<string> {
  if (cachedToken?.appId === auth.appId && cachedToken.appSecret === auth.appSecret
      && cachedToken.expiresAt - 60_000 > Date.now()) {
    return cachedToken.accessToken;
  }
  if (pendingToken?.appId === auth.appId && pendingToken.appSecret === auth.appSecret) {
    return (await pendingToken.promise).accessToken;
  }

  const pending = { appId: auth.appId, appSecret: auth.appSecret, promise: createToken(auth) };
  pendingToken = pending;
  try {
    const token = await pending.promise;
    cachedToken = token;
    return token.accessToken;
  } finally {
    if (pendingToken === pending) pendingToken = null;
  }
}

function parsePage(body: unknown, requestedPage: number): CassoPage {
  if (!isObject(body) || !isInteger(body.error, 0)) {
    throw new CassoApiError("Casso trả về phản hồi giao dịch không hợp lệ.", 502);
  }
  if (body.error !== 0) {
    const status = body.error >= 400 && body.error <= 599 ? body.error : 502;
    throw upstreamError(status);
  }
  const data = body.data;
  if (!isObject(data) || !Array.isArray(data.records) || !data.records.every(isObject)
      || !isInteger(data.page, 1) || !isInteger(data.pageSize, 1) || data.pageSize > 100
      || !isInteger(data.totalPages, 0) || !isInteger(data.totalRecords, 0)) {
    throw new CassoApiError("Casso trả về dữ liệu phân trang không hợp lệ.", 502);
  }
  const { page, pageSize, totalPages, totalRecords } = data;
  const expectedTotalPages = Math.ceil(totalRecords / pageSize);
  const validEmptyPage = totalRecords === 0 && page === 1 && (totalPages === 0 || totalPages === 1);
  if (page !== requestedPage || (!validEmptyPage && (totalPages !== expectedTotalPages || page > totalPages))) {
    throw new CassoApiError("Thông tin trang giao dịch Casso không khớp với yêu cầu.", 502);
  }
  const expectedRecordCount = Math.max(0, Math.min(pageSize, totalRecords - (page - 1) * pageSize));
  if (data.records.length !== expectedRecordCount) {
    throw new CassoApiError("Trang giao dịch Casso chưa đủ bản ghi so với thông tin phân trang.", 502);
  }
  const nextPage = page < totalPages ? page + 1 : null;
  const providedNextPage = data.nextPage === 0 ? null : data.nextPage;
  if (providedNextPage !== undefined && providedNextPage !== nextPage) {
    throw new CassoApiError("Casso trả về số trang tiếp theo không hợp lệ.", 502);
  }
  return { records: data.records, page, pageSize, totalPages, totalRecords, nextPage };
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export async function fetchCassoPage(request: CassoPageRequest): Promise<CassoPage> {
  if (!validDate(request.fromDate) || !validDate(request.toDate)
      || request.fromDate > request.toDate || !isInteger(request.page, 1)) {
    throw new CassoApiError("Khoảng ngày hoặc số trang đồng bộ Casso không hợp lệ.", 400);
  }
  const auth = credentials();
  const url = new URL(auth.version === "v3"
    ? "https://openapi.casso.vn/flow/v3/transactions"
    : "https://oauth.casso.vn/v2/transactions");
  url.search = new URLSearchParams({
    fromDate: request.fromDate,
    toDate: request.toDate,
    page: String(request.page),
    pageSize: "100",
    sort: "ASC",
  }).toString();

  let token = auth.version === "v3" ? await accessToken(auth) : auth.apiKey;
  const readPage = async () => parsePage(await requestJson(url.toString(), {
    method: "GET",
    headers: {
      Authorization: `${auth.version === "v3" ? "Bearer" : "Apikey"} ${token}`,
      "Content-Type": "application/json",
    },
  }), request.page);

  try {
    return await readPage();
  } catch (error) {
    if (auth.version !== "v3" || !(error instanceof CassoApiError) || error.status !== 401) throw error;
    if (cachedToken?.accessToken === token) cachedToken = null;
    token = await accessToken(auth);
    return await readPage();
  }
}
