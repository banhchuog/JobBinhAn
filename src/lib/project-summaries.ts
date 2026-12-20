import type { Job } from "@/types";

export type ProjectSummary = {
  name: string;
  total: number;
  done: number;
  pending: number;
  unassigned: number;
  latest: number;
};

export function normalizeProjectSearch(text: string): string {
  return text.trim().toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/\s+/g, " ");
}

export function summarizeProjects(jobs: Job[]): ProjectSummary[] {
  const projects = new Map<string, ProjectSummary>();
  for (const job of jobs) {
    const name = job.projectName?.trim() ?? "";
    let project = projects.get(name);
    if (!project) {
      project = { name, total: 0, done: 0, pending: 0, unassigned: 0, latest: 0 };
      projects.set(name, project);
    }
    project.total++;
    project.latest = Math.max(project.latest, Date.parse(job.createdAt) || 0);

    const mini = job.jobType === "mini";
    const capacity = mini ? (job.totalUnits ?? 0) : 100;
    let assigned = 0;
    let approved = 0;
    let pending = false;
    for (const part of job.assignments) {
      const amount = mini ? (part.units ?? 1) : part.percentage;
      assigned += amount;
      if (part.status === "APPROVED") approved += amount;
      if (part.status === "PENDING_APPROVAL") pending = true;
      project.latest = Math.max(project.latest, Date.parse(part.assignedAt) || 0,
        part.approvedAt ? Date.parse(part.approvedAt) || 0 : 0);
    }
    // A partially assigned job can also have a submission awaiting approval.
    if (capacity > 0 && approved >= capacity) project.done++;
    if (pending) project.pending++;
    if (assigned < capacity) project.unassigned++;
  }
  return [...projects.values()].sort((a, b) =>
    Number(!a.name) - Number(!b.name) || b.latest - a.latest || a.name.localeCompare(b.name, "vi")
  );
}
