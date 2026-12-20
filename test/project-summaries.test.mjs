import assert from "node:assert/strict";
import test from "node:test";
import { normalizeProjectSearch, summarizeProjects } from "../src/lib/project-summaries.ts";

const createdAt = "2026-12-01T00:00:00Z";
const assignedAt = "2026-12-03T00:00:00Z";
const approvedAt = "2026-12-04T00:00:00Z";
const job = { projectName: "Ánh Dương", createdAt, assignments: [] };
const approved = { status: "APPROVED", assignedAt, approvedAt, percentage: 50 };
const pending = { status: "PENDING_APPROVAL", assignedAt, percentage: 25 };

test("count jobs once per state, including partially assigned jobs awaiting review", () => {
  const projects = summarizeProjects([
    job,
    { ...job, projectName: " Ánh Dương ", assignments: [approved, approved] },
    { ...job, assignments: [pending, pending] },
    { ...job, status: "COMPLETED", assignments: [approved] },
    { ...job, assignments: [approved, { ...approved, status: "WORKING" }] },
  ]);
  assert.deepEqual(projects, [
    { name: "Ánh Dương", total: 5, done: 1, pending: 1, unassigned: 3, latest: Date.parse(approvedAt) },
  ]);
});

test("mini jobs use clip quantities, including legacy assignments for a single clip", () => {
  const mini = { ...job, jobType: "mini", totalUnits: 3 };
  const projects = summarizeProjects([
    { ...mini, assignments: [{ ...approved, units: 2 }, approved] },
    { ...mini, assignments: [{ ...approved, units: 2 }] },
    { ...mini, assignments: [pending, { ...pending, units: 2 }] },
    { ...mini, totalUnits: 0 },
  ]);
  assert.deepEqual(projects, [
    { name: "Ánh Dương", total: 4, done: 1, pending: 1, unassigned: 1, latest: Date.parse(approvedAt) },
  ]);
});

test("latest activity controls order and all unnamed jobs stay together at the end", () => {
  assert.deepEqual(summarizeProjects([]), []);
  const projects = summarizeProjects([
    { ...job, projectName: "  ", createdAt: "2026-12-05T00:00:00Z" },
    { ...job, projectName: undefined },
    { ...job, projectName: "A" },
    { ...job, projectName: "B", assignments: [pending] },
    { ...job, projectName: "C", assignments: [approved] },
    { ...job, projectName: "C", createdAt: "invalid" },
  ]);
  assert.deepEqual(projects.map(p => [p.name, p.total]), [["C", 2], ["B", 1], ["A", 1], ["", 2]]);
});

test("Vietnamese project search ignores case, accents and repeated spaces", () => {
  assert.equal(normalizeProjectSearch("  ĐƯỜNG  đến  MẶT TRỜI "), "duong den mat troi");
  assert.equal(normalizeProjectSearch("A\u0301nh Dương"), "anh duong");
});
