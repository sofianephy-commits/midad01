import { createApp } from "./app.mjs";
import { config } from "./config.mjs";
import { pgStore, restoreIfEmpty, startBackup } from "./backup.mjs";

const store = process.env.DATABASE_URL ? await pgStore(process.env.DATABASE_URL) : null;
await restoreIfEmpty(config.dbPath, store);
const app = createApp();
const backup = startBackup(app.db, store);
const port = await app.listen();
console.log(`Midad running on http://localhost:${port}${store ? " (cloud backup on)" : " (local disk only)"}`);
const shutdown = async () => { await app.flushAll(); await backup.stop(); process.exit(0); };
process.on("SIGTERM", shutdown); process.on("SIGINT", shutdown);
