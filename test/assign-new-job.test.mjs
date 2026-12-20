import assert from "node:assert/strict";
import test from "node:test";
import { AssignmentInputError, createJobAssigner } from "../src/lib/assign-new-job.ts";

const job = {
  id: "job1", title: "Dựng tập 1", description: "", projectName: "Dự án thử",
  month: "2026-11", createdAt: "2026-11-02T01:00:00Z", totalSalary: 300000,
  jobType: "standard", status: "OPEN", assignments: [],
};
const employee = { id: "e1", name: "An", balance: 0, isActive: true };

test("unassigned jobs remain open with no employee lookup", async () => {
  const assign = createJobAssigner(() => assert.fail("unnecessary lookup"));
  for (const id of [undefined, "", "  ", null]) {
    assert.equal(await assign(job, id), job);
  }
});

test("a batch uses one lookup per employee and keeps each assignment separate until approval", async () => {
  const calls = [];
  const assign = createJobAssigner(async (id) => {
    calls.push(id);
    return id === "e1" ? employee : { ...employee, id, name: "Bình" };
  });
  const jobs = await Promise.all(["e1", "e1", "e2"].map((id, i) => assign({ ...job, id: String(i) }, id)));
  assert.deepEqual(calls, ["e1", "e2"]);
  assert.deepEqual(jobs.map((j) => j.assignments[0].employeeName), ["An", "An", "Bình"]);
  assert.equal(new Set(jobs.map((j) => j.assignments[0].id)).size, 3);
  for (const j of jobs) {
    assert.equal(j.status, "IN_PROGRESS");
    assert.equal(j.projectName, job.projectName);
    assert.equal(j.assignments.length, 1);
    const [assignment] = j.assignments;
    assert.equal(assignment.assignedAt, job.createdAt);
    assert.equal(assignment.status, "WORKING");
    assert.equal(assignment.percentage, 100);
    assert.equal(assignment.salaryEarned, job.totalSalary);
    assert.equal(assignment.approvedAt, undefined);
  }
  assert.equal(employee.balance, 0);
});

test("a mini job assigns all clips, with matching price and quantity", async () => {
  const assign = createJobAssigner(async () => employee);
  const mini = { ...job, jobType: "mini", totalUnits: 3, unitPrice: 100000 };
  const { assignments: [part] } = await assign(mini, "e1");
  assert.equal(part.units, 3);
  assert.equal(part.percentage, 0);
  assert.equal(part.salaryEarned, 300000);
  assert.equal(part.status, "WORKING");
  for (const totalUnits of [undefined, 0, -1, 1.5, 4]) {
    await assert.rejects(assign({ ...mini, totalUnits }, "e1"), AssignmentInputError);
  }
});

test("assignment rejects inactive or missing employees and invalid pay", async () => {
  const assign = createJobAssigner(async (id) => id === "old" ? { ...employee, isActive: false } : null);
  for (const id of ["old", "unknown", 123]) {
    await assert.rejects(assign(job, id), AssignmentInputError);
  }
  const valid = createJobAssigner(async () => employee);
  for (const totalSalary of [0, -1, NaN, Infinity]) {
    await assert.rejects(valid({ ...job, totalSalary }, "e1"), AssignmentInputError);
  }
});
