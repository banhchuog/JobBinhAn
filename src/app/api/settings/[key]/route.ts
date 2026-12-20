import { NextRequest, NextResponse } from "next/server";
import { getSetting, upsertSetting, initSchema } from "@/lib/db";

// Legacy settings remain stored, but only the two payroll controls are public here.
const payrollKeys = new Set(["employment_status", "payroll_contract_salaries"]);

export async function GET(_req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!payrollKeys.has(key)) return NextResponse.json({ error: "Không tìm thấy thiết lập" }, { status: 404 });
  try {
    await initSchema();
    const data = await getSetting(key);
    return NextResponse.json(data ?? null);
  } catch {
    return NextResponse.json({ error: "Không thể đọc thiết lập lương" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!payrollKeys.has(key)) return NextResponse.json({ error: "Không tìm thấy thiết lập" }, { status: 404 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Thiết lập lương không hợp lệ" }, { status: 400 });
  }
  try {
    await initSchema();
    await upsertSetting(key, body);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Không thể lưu thiết lập lương" }, { status: 500 });
  }
}
