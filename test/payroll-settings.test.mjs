import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

// Exercise real route and storage code with a fresh process cache and no network or disk writes.
function fixture(database = false, matchedRows = [1, 1]) {
  const sql = [];
  const original = {
    employees: [{ id: "e1", name: "Sample" }],
    jobs: [{ id: "j1", month: "2026-11", assignments: [] }],
    manualEntries: [{ id: "m1", month: "2026-11", empId: "e1", amount: 100 }],
    settings: { profit_shares: { archived: true } },
    archive: [{ id: "retained" }],
  };
  let data = JSON.stringify(original);
  const process = {
    env: database ? { DATABASE_URL: "isolated", NODE_ENV: "production", NEXT_RUNTIME: "nodejs" } : {},
    cwd: () => "/test",
  };
  const modules = {
    "next/server": { NextResponse: Response },
    "path": path,
    "fs/promises": {
      readFile: async () => data,
      writeFile: async (_file, value) => { data = value; },
    },
    "pg": { Pool: class {
      async connect() {
        return {
          query: async (statement) => {
            sql.push(statement);
            if (statement.startsWith("UPDATE")) return { rowCount: matchedRows.shift() };
          },
          release: () => sql.push("release"),
        };
      }
      async query(statement) {
        assert.ok(database, "local mode cannot access PostgreSQL");
        sql.push(statement);
      }
    } },
  };
  function load(file) {
    const target = { exports: {} };
    const source = readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
    const code = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText;
    vm.runInNewContext(code, {
      exports: target.exports, module: target, process,
      require(name) {
        assert.ok(Object.hasOwn(modules, name), "Unexpected dependency: " + name);
        return modules[name];
      },
    });
    return target.exports;
  }
  const db = load("lib/db.ts");
  modules["@/lib/db"] = modules["./lib/db"] = db;
  const { GET, PUT } = load("app/api/settings/[key]/route.ts");
  const { register } = load("instrumentation.ts");
  const ctx = (key) => ({ params: Promise.resolve({ key }) });
  return {
    original, stored: () => JSON.parse(data), db, sql, register,
    get: (key) => GET(null, ctx(key)),
    put: (key, value) => PUT(new Request("https://example.test", { method: "PUT", body: JSON.stringify(value) }), ctx(key)),
  };
}

test("only supported payroll settings are readable and writable", async () => {
  const app = fixture();
  for (const key of ["profit_shares", "casso_sync_status", "social_links", "other"]) {
    assert.equal((await app.get(key)).status, 404);
    assert.equal((await app.put(key, {})).status, 404);
  }
  assert.deepEqual(app.stored(), app.original);
  const settings = {
    employment_status: { "2026-11": { e1: "probation" } },
    payroll_contract_salaries: { "2026-11": { e1: 100 } },
  };
  for (const [key, entry] of Object.entries(settings)) {
    assert.equal((await app.put(key, entry)).status, 200);
    assert.equal((await app.put(key, null)).status, 400);
    assert.deepEqual(await (await app.get(key)).json(), entry);
  }
  assert.deepEqual(app.stored(), {
    ...app.original,
    settings: { ...app.original.settings, ...settings },
  });
});

test("production startup initializes work and payroll once without touching archived data", async () => {
  const app = fixture(true);
  await Promise.all([app.register(), app.db.initSchema(), app.db.initSchema()]);
  assert.equal(app.sql.length, 1);
  const sql = app.sql[0];
  for (const table of ["employees", "jobs", "manual_salary", "settings"]) {
    assert.ok(sql.includes("CREATE TABLE IF NOT EXISTS " + table));
  }
  assert.doesNotMatch(sql, /aep_|casso_|\b(?:UPDATE|DELETE|DROP|TRUNCATE)\b/i);
});

test("approval and salary credit commit together and reject stale or missing records", async () => {
  for (const [counts, expected] of [[[1, 1], true], [[0], false], [[1, 0], false]]) {
    const app = fixture(true, counts);
    const previous = app.original.jobs[0];
    const updated = { ...previous, status: "COMPLETED" };
    const ok = await app.db.saveJobChange(previous, updated, { employeeId: "e1", salaryEarned: 150000 });
    assert.equal(ok, expected);
    assert.equal(app.sql[0], "BEGIN");
    assert.match(app.sql[1], /AND data = \$3::jsonb/);
    assert.equal(app.sql.at(-2), expected ? "COMMIT" : "ROLLBACK");
    assert.equal(app.sql.at(-1), "release");
    if (app.sql.length > 4) assert.match(app.sql[2], /UPDATE employees SET balance = COALESCE/);
  }
});
