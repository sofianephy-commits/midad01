// Free hosts (e.g. Render free) wipe the local disk on restart. The app keeps running on local SQLite and
// mirrors the whole database, gzipped, into a free cloud Postgres (Neon, Supabase, ...) set by DATABASE_URL.
// On start-up an empty disk is restored from that copy. Single instance only.
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function pgStore(url) {
  const { default: pg } = await import("pg");
  const clean = url.replace(/([?&])(sslmode|channel_binding)=[^&]*/g, "$1").replace(/[?&]$/, "").replace("?&", "?");
  const pool = new pg.Pool({ connectionString: clean, max: 2, ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false } });
  await pool.query("CREATE TABLE IF NOT EXISTS midad_snapshot (id INT PRIMARY KEY, data BYTEA NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
  return {
    async load() { const r = await pool.query("SELECT data FROM midad_snapshot WHERE id=1"); return r.rows[0]?.data || null; },
    async save(buf) { await pool.query("INSERT INTO midad_snapshot (id,data,updated_at) VALUES (1,$1,now()) ON CONFLICT (id) DO UPDATE SET data=EXCLUDED.data, updated_at=now()", [buf]); },
    close: () => pool.end(),
  };
}

export async function restoreIfEmpty(dbPath, store, log = console) {
  if (!store || existsSync(dbPath)) return false;
  const buf = await store.load(); if (!buf) return false;
  mkdirSync(dirname(dbPath), { recursive: true }); writeFileSync(dbPath, gunzipSync(buf));
  log.log(`[midad] restored database from cloud copy (${buf.length} bytes gz)`); return true;
}

export function startBackup(db, store, { intervalMs = 5000, log = console } = {}) {
  if (!store) return { stop: async () => {}, flush: async () => {} };
  const changes = () => db.prepare("SELECT total_changes() AS n").get().n;
  let last = changes(), running = false;
  async function flush(force = false) {
    if (running) return; const n = changes(); if (!force && n === last) return;
    running = true;
    try {
      const tmp = join(tmpdir(), `midad-snap-${process.pid}.db`); rmSync(tmp, { force: true });
      db.exec(`VACUUM INTO '${tmp}'`); const buf = gzipSync(readFileSync(tmp)); rmSync(tmp, { force: true });
      await store.save(buf); last = n;
    } catch (e) { log.error("[midad] backup failed:", e.message); } finally { running = false; }
  }
  const t = setInterval(flush, intervalMs); t.unref();
  return { flush, stop: async () => { clearInterval(t); await flush(); } };
}
