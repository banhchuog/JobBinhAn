"use client";

import { useState } from "react";
import { UserPlus } from "lucide-react";
import type { Employee, Job } from "@/types";

type Props = {
  job: Job;
  employees: Employee[];
  onAssigned: () => Promise<void>;
};

export default function AssignRemaining({ job, employees, onAssigned }: Props) {
  const [open, setOpen] = useState(false);
  const [employeeId, setEmployeeId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const mini = job.jobType === "mini";
  const total = mini ? (job.totalUnits ?? 0) : 100;
  const taken = job.assignments.reduce((n, a) => n + (mini ? a.units ?? 1 : a.percentage), 0);
  const remaining = total - taken;
  if (!Number.isFinite(remaining) || remaining <= 0 || remaining > total ||
      (mini && !Number.isSafeInteger(remaining))) return null;

  const amount = mini ? `${remaining} clip` : `${remaining.toLocaleString("vi-VN")}%`;
  const label = taken === 0 ? "Giao việc" : `Giao ${amount} còn lại`;
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="relative mt-1 inline-flex items-center gap-1.5 rounded-lg bg-white/90 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-white">
        <UserPlus className="h-3.5 w-3.5" /> {label}
      </button>
    );
  }

  const available = employees.filter((e) =>
    e.isActive !== false && (mini || !job.assignments.some((a) => a.employeeId === e.id))
  );
  const employee = available.find((e) => e.id === employeeId);
  function close() {
    setOpen(false);
    setEmployeeId("");
    setError("");
  }

  async function assign() {
    if (!employee || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/jobs/${encodeURIComponent(job.id)}/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeId: employee.id,
          employeeName: employee.name,
          ...(mini ? { units: remaining } : { percentage: remaining }),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error || "Không thể giao việc. Vui lòng tải lại danh sách.");
        return;
      }
      close();
      await onAssigned().catch(() => window.alert("Đã giao việc. Vui lòng tải lại trang để xem thay đổi."));
    } catch {
      setError("Không thể kết nối. Hãy tải lại danh sách trước khi thử lại.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative mt-2 rounded-lg bg-white/90 p-2">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Người nhận việc" disabled={busy || !available.length}
          value={employee?.id ?? ""} onChange={(e) => { setEmployeeId(e.target.value); setError(""); }}
          className="min-w-0 flex-1 basis-48 rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm text-gray-800">
          <option value="">{available.length ? "Chọn người nhận việc" : "Không còn người phù hợp"}</option>
          {available.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        <button type="button" onClick={assign} disabled={busy || !employee}
          className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
          {busy ? "Đang giao…" : `Giao ${amount}`}
        </button>
        <button type="button" onClick={close} disabled={busy}
          className="rounded-lg px-2 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100 disabled:opacity-50">Hủy</button>
      </div>
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
    </div>
  );
}
