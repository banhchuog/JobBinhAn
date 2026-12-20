import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getEmployeeById, getJobById, saveJobChange } from "@/lib/db";
import type { JobAssignment } from "@/types";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => null);
    if (typeof body?.employeeId !== "string" || !body.employeeId.trim()) {
      return NextResponse.json({ error: "Chọn người nhận việc." }, { status: 400 });
    }

    const [job, employee] = await Promise.all([getJobById(id), getEmployeeById(body.employeeId.trim())]);
    if (!job) return NextResponse.json({ error: "Không tìm thấy job" }, { status: 404 });
    if (!employee || employee.isActive === false) {
      return NextResponse.json({ error: "Người nhận việc không tồn tại hoặc đã ngừng hoạt động." }, { status: 400 });
    }
    const { id: employeeId, name: employeeName } = employee;
    let assignments: JobAssignment[];

    // ── Mini job: claim N units — nếu đã có WORKING assignment thì cộng thêm ──
    if (job.jobType === "mini") {
      const claimedSoFar = job.assignments.reduce((s, a) => s + (a.units ?? 1), 0);
      const remaining = (job.totalUnits ?? 0) - claimedSoFar;
      const claimUnits = body.units === undefined ? 1 : body.units;
      if (!Number.isSafeInteger(claimUnits) || claimUnits <= 0) {
        return NextResponse.json({ error: "Số clip phải là số nguyên dương." }, { status: 400 });
      }
      if (!Number.isSafeInteger(remaining) || claimUnits > remaining) {
        return NextResponse.json({ error: "Không còn đủ clip. Hãy tải lại danh sách." }, { status: 409 });
      }

      // Nếu đã có assignment WORKING của người này → cộng thêm units vào đó
      const existingWorking = job.assignments.find(
        (a) => a.employeeId === employeeId && a.status === "WORKING"
      );
      if (existingWorking) {
        const newUnits = (existingWorking.units ?? 1) + claimUnits;
        assignments = job.assignments.map((a) =>
          a.id === existingWorking.id
            ? { ...a, employeeName, units: newUnits, salaryEarned: (job.unitPrice ?? 0) * newUnits }
            : a
        );
      } else {
        const newAssignment: JobAssignment = {
          id: randomUUID(),
          employeeId,
          employeeName,
          percentage: 0,
          units: claimUnits,
          salaryEarned: (job.unitPrice ?? 0) * claimUnits,
          assignedAt: new Date().toISOString(),
          status: "WORKING",
        };
        assignments = [...job.assignments, newAssignment];
      }

    } else {
      const percentage = body.percentage;
      if (!Number.isFinite(percentage) || percentage <= 0 || percentage > 100) {
        return NextResponse.json({ error: "Tỷ lệ phải lớn hơn 0 và không quá 100%." }, { status: 400 });
      }
      const currentTotal = job.assignments.reduce((acc, a) => acc + a.percentage, 0);
      if (!Number.isFinite(currentTotal) || currentTotal + percentage > 100) {
        return NextResponse.json({ error: "Không còn đủ phần việc. Hãy tải lại danh sách." }, { status: 409 });
      }
      assignments = [...job.assignments, {
        id: randomUUID(),
        employeeId,
        employeeName,
        percentage,
        salaryEarned: (job.totalSalary * percentage) / 100,
        assignedAt: new Date().toISOString(),
        status: "WORKING",
      }];
    }

    const updatedJob = { ...job, assignments, status: "IN_PROGRESS" as const };
    if (!await saveJobChange(job, updatedJob)) {
      return NextResponse.json({ error: "Công việc đã thay đổi. Hãy tải lại danh sách." }, { status: 409 });
    }
    return NextResponse.json(updatedJob);
  } catch {
    return NextResponse.json({ error: "Không thể nhận job" }, { status: 500 });
  }
}
