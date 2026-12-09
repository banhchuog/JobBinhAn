import { NextResponse } from "next/server";
import { triggerCassoSync } from "@/lib/casso-sync";

export const dynamic = "force-dynamic";

async function start(req: Request) {
  const url = new URL(req.url);
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) {
    return NextResponse.json({ error: "Yêu cầu không hợp lệ." }, { status: 403 });
  }
  const fromDate = url.searchParams.get("fromDate");
  const toDate = url.searchParams.get("toDate");
  if (Boolean(fromDate) !== Boolean(toDate)) {
    return NextResponse.json({ error: "Cần cung cấp cả fromDate và toDate." }, { status: 400 });
  }
  try {
    const result = await triggerCassoSync(fromDate && toDate ? { fromDate, toDate } : undefined);
    return NextResponse.json(result, {
      status: result.retryAfterSeconds > 0 ? 429 : result.queued ? 202 : 200,
      headers: {
        "Cache-Control": "no-store",
        ...(result.retryAfterSeconds > 0 ? { "Retry-After": String(result.retryAfterSeconds) } : {}),
      },
    });
  } catch {
    return NextResponse.json({ error: "Không thể bắt đầu đồng bộ. Kiểm tra khoảng ngày và kết nối dữ liệu." }, { status: 400 });
  }
}

export const GET = start; // Preserve the existing maintenance URL.
export const POST = start;
