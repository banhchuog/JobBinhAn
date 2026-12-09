export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" ||
      process.env.NEXT_PHASE === "phase-production-build" ||
      process.env.NODE_ENV !== "production" || !process.env.DATABASE_URL) return;
  const { initSchema } = await import("./lib/db");
  const { startCassoSyncScheduler } = await import("./lib/casso-sync");
  await initSchema();
  startCassoSyncScheduler();
}
