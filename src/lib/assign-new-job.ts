import { randomUUID } from "node:crypto";
import type { Employee, Job } from "@/types";

export class AssignmentInputError extends Error {}

// Each request gets its own cache so a batch of episodes checks each person once.
export function createJobAssigner(loadEmployee: (id: string) => Promise<Employee | null>) {
  const employees = new Map<string, Promise<Employee | null>>();

  return async (job: Job, assigneeId: unknown): Promise<Job> => {
    if (assigneeId == null) return job;
    if (typeof assigneeId !== "string") {
      throw new AssignmentInputError("Mã người nhận việc không hợp lệ.");
    }
    const id = assigneeId.trim();
    if (!id) return job;

    if (!Number.isFinite(job.totalSalary) || job.totalSalary <= 0) {
      throw new AssignmentInputError("Tiền công phải lớn hơn 0.");
    }
    const mini = job.jobType === "mini";
    if (mini) {
      const units = job.totalUnits ?? 0;
      const price = job.unitPrice ?? 0;
      if (!Number.isSafeInteger(units) || units <= 0 || units * price !== job.totalSalary) {
        throw new AssignmentInputError("Kiểm tra lại số clip, đơn giá và tổng tiền công.");
      }
    }

    if (!employees.has(id)) employees.set(id, loadEmployee(id));
    const employee = await employees.get(id);
    if (!employee || employee.isActive === false) {
      throw new AssignmentInputError("Người nhận việc không tồn tại hoặc đã ngừng hoạt động.");
    }

    return {
      ...job,
      status: "IN_PROGRESS",
      assignments: [{
        id: randomUUID(),
        employeeId: employee.id,
        employeeName: employee.name,
        percentage: mini ? 0 : 100,
        ...(mini ? { units: job.totalUnits } : {}),
        salaryEarned: job.totalSalary,
        assignedAt: job.createdAt,
        status: "WORKING",
      }],
    };
  };
}
