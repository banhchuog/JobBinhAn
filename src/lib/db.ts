import { readFile, writeFile } from "fs/promises";
import path from "path";
import { Pool } from "pg";
import type { Job, Employee, ManualEntry } from "@/types";

const dbRuntime = globalThis as typeof globalThis & {
  jobBinhAnPool?: Pool;
  jobBinhAnSchema?: Promise<void>;
};

type LocalDbShape = {
  employees: Employee[];
  jobs: Job[];
  manualEntries: ManualEntry[];
  settings: Record<string, unknown>;
};

const LOCAL_DB_PATH = path.join(process.cwd(), "data", "db.json");

function hasDatabaseUrl() {
  return Boolean(process.env.DATABASE_URL?.trim());
}

function getEmptyLocalDb(): LocalDbShape {
  return {
    employees: [],
    jobs: [],
    manualEntries: [],
    settings: {},
  };
}

async function readLocalDb(): Promise<LocalDbShape> {
  try {
    const raw = await readFile(LOCAL_DB_PATH, "utf8");
    const parsed = JSON.parse(raw) as Partial<LocalDbShape> & { manual_salary?: ManualEntry[] };
    return {
      ...parsed,
      employees: Array.isArray(parsed.employees) ? parsed.employees : [],
      jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
      manualEntries: Array.isArray(parsed.manualEntries)
        ? parsed.manualEntries
        : Array.isArray(parsed.manual_salary)
          ? parsed.manual_salary
          : [],
      settings: parsed.settings && typeof parsed.settings === "object" ? parsed.settings as Record<string, unknown> : {},
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return getEmptyLocalDb();
    throw error;
  }
}

async function writeLocalDb(data: LocalDbShape): Promise<void> {
  await writeFile(LOCAL_DB_PATH, JSON.stringify(data, null, 2), "utf8");
}

function getPool(): Pool {
  if (!hasDatabaseUrl()) {
    throw new Error("DATABASE_URL is not configured");
  }
  if (!dbRuntime.jobBinhAnPool) {
    dbRuntime.jobBinhAnPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : undefined,
    });
  }
  return dbRuntime.jobBinhAnPool;
}

// ─── Schema init ───────────────────────────────────────
async function initializeSchema(): Promise<void> {
  const pool = getPool();
  const statements: string[] = [];
  statements.push(`CREATE TABLE IF NOT EXISTS employees (id TEXT PRIMARY KEY, name TEXT NOT NULL, balance DECIMAL DEFAULT 0)`);
  statements.push(`ALTER TABLE employees ADD COLUMN IF NOT EXISTS profile JSONB DEFAULT '{}'`);
  statements.push(`ALTER TABLE employees ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true`);
  statements.push(`CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, data JSONB NOT NULL)`);
  statements.push(`
    CREATE TABLE IF NOT EXISTS manual_salary (
      id TEXT PRIMARY KEY,
      emp_id TEXT NOT NULL,
      month TEXT NOT NULL,
      title TEXT NOT NULL,
      amount DECIMAL NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  statements.push(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      data JSONB NOT NULL DEFAULT '{}',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(statements.join(";\n"));
}

// A process-wide promise shares one migration across parallel API routes. Retry
// after a failure; successful reads never repeat schema initialization.
export async function initSchema(): Promise<void> {
  if (!hasDatabaseUrl()) return;
  if (!dbRuntime.jobBinhAnSchema) {
    dbRuntime.jobBinhAnSchema = initializeSchema().catch((error) => {
      delete dbRuntime.jobBinhAnSchema;
      throw error;
    });
  }
  return dbRuntime.jobBinhAnSchema;
}

// ─── Settings ───────────────────────────────────────────
export async function getSetting(key: string): Promise<unknown | null> {
  if (!hasDatabaseUrl()) {
    const db = await readLocalDb();
    return db.settings[key] ?? null;
  }
  const { rows } = await getPool().query(`SELECT data FROM settings WHERE key = $1`, [key]);
  return rows.length > 0 ? rows[0].data : null;
}

export async function upsertSetting(key: string, data: unknown): Promise<void> {
  if (!hasDatabaseUrl()) {
    const db = await readLocalDb();
    db.settings[key] = data;
    await writeLocalDb(db);
    return;
  }
  await getPool().query(
    `INSERT INTO settings (key, data, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET data = $2, updated_at = NOW()`,
    [key, JSON.stringify(data)]
  );
}

// ─── Jobs ──────────────────────────────────────────────
export async function getAllJobs(): Promise<Job[]> {
  if (!hasDatabaseUrl()) {
    const db = await readLocalDb();
    return db.jobs
      .map((job) => ({ ...job, month: job.month ?? job.createdAt.slice(0, 7) }))
      .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
  }
  const { rows } = await getPool().query(`SELECT data FROM jobs ORDER BY (data->>'createdAt') DESC`);
  return rows
    .map((r) => r.data as Job)
    .map((j) => ({ ...j, month: j.month ?? j.createdAt.slice(0, 7) }));
}

export async function createJob(job: Job): Promise<Job> {
  if (!hasDatabaseUrl()) {
    const db = await readLocalDb();
    db.jobs.unshift(job);
    await writeLocalDb(db);
    return job;
  }
  await getPool().query(`INSERT INTO jobs (id, data) VALUES ($1, $2)`, [job.id, JSON.stringify(job)]);
  return job;
}

export async function createJobs(jobs: Job[]): Promise<Job[]> {
  if (jobs.length === 0) return [];
  if (!hasDatabaseUrl()) {
    const db = await readLocalDb();
    db.jobs.unshift(...jobs);
    await writeLocalDb(db);
    return jobs;
  }

  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const job of jobs) {
      await client.query(`INSERT INTO jobs (id, data) VALUES ($1, $2)`, [job.id, JSON.stringify(job)]);
    }
    await client.query("COMMIT");
    return jobs;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function updateJob(updatedJob: Job): Promise<Job | null> {
  if (!hasDatabaseUrl()) {
    const db = await readLocalDb();
    const index = db.jobs.findIndex((job) => job.id === updatedJob.id);
    if (index < 0) return null;
    db.jobs[index] = updatedJob;
    await writeLocalDb(db);
    return updatedJob;
  }
  const { rowCount } = await getPool().query(`UPDATE jobs SET data = $1 WHERE id = $2`, [JSON.stringify(updatedJob), updatedJob.id]);
  return (rowCount ?? 0) > 0 ? updatedJob : null;
}

export async function getJobById(id: string): Promise<Job | null> {
  if (!hasDatabaseUrl()) {
    const db = await readLocalDb();
    return db.jobs.find((job) => job.id === id) ?? null;
  }
  const { rows } = await getPool().query(`SELECT data FROM jobs WHERE id = $1`, [id]);
  return rows.length > 0 ? (rows[0].data as Job) : null;
}

export async function deleteJob(id: string): Promise<boolean> {
  if (!hasDatabaseUrl()) {
    const db = await readLocalDb();
    const nextJobs = db.jobs.filter((job) => job.id !== id);
    if (nextJobs.length === db.jobs.length) return false;
    db.jobs = nextJobs;
    await writeLocalDb(db);
    return true;
  }
  const { rowCount } = await getPool().query(`DELETE FROM jobs WHERE id = $1`, [id]);
  return (rowCount ?? 0) > 0;
}

// ─── Employees ─────────────────────────────────────────
export async function getAllEmployees(): Promise<Employee[]> {
  if (!hasDatabaseUrl()) {
    const db = await readLocalDb();
    return db.employees.map(e => ({...e, isActive: e.isActive ?? true})).sort((left, right) => left.name.localeCompare(right.name, "vi"));
  }
  const { rows } = await getPool().query(`SELECT id, name, CAST(balance AS FLOAT) as balance, profile, COALESCE(is_active, true) as "isActive" FROM employees ORDER BY name`);
  return rows as Employee[];
}

export async function getEmployeeById(id: string): Promise<Employee | null> {
  if (!hasDatabaseUrl()) {
    const db = await readLocalDb();
    const emp = db.employees.find((employee) => employee.id === id);
    if (!emp) return null;
    return { ...emp, isActive: emp.isActive ?? true };
  }
  const { rows } = await getPool().query(`SELECT id, name, CAST(balance AS FLOAT) as balance, profile, COALESCE(is_active, true) as "isActive" FROM employees WHERE id = $1`, [id]);
  return rows.length > 0 ? (rows[0] as Employee) : null;
}

export async function createEmployee(employee: Employee): Promise<Employee> {
  if (!hasDatabaseUrl()) {
    const db = await readLocalDb();
    db.employees.push({...employee, isActive: true});
    await writeLocalDb(db);
    return employee;
  }
  await getPool().query(`INSERT INTO employees (id, name, balance, is_active) VALUES ($1, $2, $3, true)`, [employee.id, employee.name, employee.balance]);
  return { ...employee, isActive: true };
}

export async function updateEmployee(updated: Employee): Promise<Employee | null> {
  if (!hasDatabaseUrl()) {
    const db = await readLocalDb();
    const index = db.employees.findIndex((employee) => employee.id === updated.id);
    if (index < 0) return null;
    db.employees[index] = updated;
    await writeLocalDb(db);
    return updated;
  }
  const { rowCount } = await getPool().query(
    `UPDATE employees SET name = $1, balance = $2, profile = $3, is_active = $5 WHERE id = $4`,
    [updated.name, updated.balance, JSON.stringify(updated.profile ?? {}), updated.id, updated.isActive ?? true]
  );
  return (rowCount ?? 0) > 0 ? updated : null;
}

export async function deleteEmployee(id: string): Promise<boolean> {
  if (!hasDatabaseUrl()) {
    const db = await readLocalDb();
    const nextEmployees = db.employees.filter((employee) => employee.id !== id);
    if (nextEmployees.length === db.employees.length) return false;
    db.employees = nextEmployees;
    await writeLocalDb(db);
    return true;
  }
  const { rowCount } = await getPool().query(`DELETE FROM employees WHERE id = $1`, [id]);
  return (rowCount ?? 0) > 0;
}

// ─── Manual Salary ─────────────────────────────────────
export async function getAllManualEntries(): Promise<ManualEntry[]> {
  if (!hasDatabaseUrl()) {
    const db = await readLocalDb();
    return [...db.manualEntries].sort((left, right) => right.month.localeCompare(left.month, "vi"));
  }
  const { rows } = await getPool().query(
    `SELECT id, emp_id AS "empId", month, title, CAST(amount AS FLOAT) AS amount, note FROM manual_salary ORDER BY created_at DESC`
  );
  return rows as ManualEntry[];
}

export async function createManualEntry(entry: ManualEntry): Promise<ManualEntry> {
  if (!hasDatabaseUrl()) {
    const db = await readLocalDb();
    db.manualEntries.unshift(entry);
    await writeLocalDb(db);
    return entry;
  }
  await getPool().query(
    `INSERT INTO manual_salary (id, emp_id, month, title, amount, note) VALUES ($1, $2, $3, $4, $5, $6)`,
    [entry.id, entry.empId, entry.month, entry.title, entry.amount, entry.note]
  );
  return entry;
}

export async function deleteManualEntry(id: string): Promise<boolean> {
  if (!hasDatabaseUrl()) {
    const db = await readLocalDb();
    const nextEntries = db.manualEntries.filter((entry) => entry.id !== id);
    if (nextEntries.length === db.manualEntries.length) return false;
    db.manualEntries = nextEntries;
    await writeLocalDb(db);
    return true;
  }
  const { rowCount } = await getPool().query(`DELETE FROM manual_salary WHERE id = $1`, [id]);
  return (rowCount ?? 0) > 0;
}

// The local fallback stores all jobs in one file. Queue assignment changes, including
// changes to different jobs, and publish each new snapshot in one rename.
let localJobQueue = Promise.resolve();

// Guard against stale assignments. A payroll credit and its approval must succeed together.
export async function saveJobChange(
  previous: Job,
  updated: Job,
  credit?: { employeeId: string; salaryEarned: number }
): Promise<boolean> {
  if (credit && !Number.isFinite(credit.salaryEarned)) return false;
  if (hasDatabaseUrl() && credit) {
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      const job = await client.query(
        "UPDATE jobs SET data = $1 WHERE id = $2 AND data = $3::jsonb",
        [JSON.stringify(updated), previous.id, JSON.stringify(previous)]
      );
      const employee = job.rowCount === 1 && await client.query(
        "UPDATE employees SET balance = COALESCE(balance, 0) + $1 WHERE id = $2",
        [credit.salaryEarned, credit.employeeId]
      );
      if (!employee || employee.rowCount !== 1) {
        await client.query("ROLLBACK");
        return false;
      }
      await client.query("COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  if (hasDatabaseUrl()) {
    const result = await getPool().query(
      `UPDATE jobs SET data = $1 WHERE id = $2 AND data = $3::jsonb`,
      [JSON.stringify(updated), previous.id, JSON.stringify(previous)]
    );
    return result.rowCount === 1;
  }

  const save = localJobQueue.then(async () => {
    const { rename } = await import("node:fs/promises");
    const db = await readLocalDb();
    const index = db.jobs.findIndex((job) => job.id === previous.id);
    if (index < 0 || JSON.stringify(db.jobs[index]) !== JSON.stringify(previous)) return false;
    if (credit) {
      const employee = db.employees.find(e => e.id === credit.employeeId);
      if (!employee) return false;
      employee.balance = Number(employee.balance ?? 0) + credit.salaryEarned;
    }
    db.jobs[index] = updated;
    const temporaryPath = LOCAL_DB_PATH + ".claim";
    await writeFile(temporaryPath, JSON.stringify(db, null, 2), { mode: 0o600 });
    await rename(temporaryPath, LOCAL_DB_PATH);
    return true;
  });
  localJobQueue = save.then(() => undefined, () => undefined);
  return save;
}
