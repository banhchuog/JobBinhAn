import { NextResponse } from "next/server";
import { readCassoSyncStatus } from "@/lib/casso-sync";
import { getCassoDataWatermark, getSetting } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const status = await readCassoSyncStatus();
    const [watermark, webhook] = await Promise.all([
      getCassoDataWatermark(),
      getSetting("casso_webhook_status") as Promise<{ receivedAt?: string; saved?: number } | null>,
    ]);
    return NextResponse.json({
      ...status, ...watermark,
      lastWebhookAt: webhook?.receivedAt ?? null,
      lastWebhookSaved: webhook?.saved ?? null,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Không đọc được trạng thái đồng bộ Casso." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
