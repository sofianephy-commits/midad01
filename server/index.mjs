import { createApp } from "./app.mjs";
import { config } from "./config.mjs";
import { pgStore, restoreIfEmpty, startBackup } from "./backup.mjs";

let store = null;
if (process.env.DATABASE_URL) {
  try {
    store = await pgStore(process.env.DATABASE_URL);
  } catch (e) {
    console.warn("[midad] cloud backup unavailable, continuing with local SQLite:", e.message);
  }
}
await restoreIfEmpty(config.dbPath, store);
const app = createApp();
const backup = startBackup(app.db, store);
const port = await app.listen();
console.log(`Najh running on http://localhost:${port}${store ? " (cloud backup on)" : " (local disk only)"}`);
const shutdown = async () => { await app.flushAll(); await backup.stop(); process.exit(0); };
process.on("SIGTERM", shutdown); process.on("SIGINT", shutdown);
