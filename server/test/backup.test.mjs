import { config } from "../config.mjs"; config.restartGraceSec = 0;
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, rmSync } from "node:fs";
import { createApp } from "../app.mjs";
import { restoreIfEmpty, startBackup } from "../backup.mjs";

test("cloud backup: data survives a wiped disk", async () => {
  const path = "/tmp/midad-bk-test.db"; for (const f of [path, path + "-wal", path + "-shm"]) rmSync(f, { force: true });
  let saved = null; const store = { load: async () => saved, save: async (b) => { saved = b; } };
  const a = createApp({ dbPath: path, log: { log() {}, error() {} } }); const port = await a.listen(0);
  const bk = startBackup(a.db, store, { log: { error() {} } });
  const su = await fetch(`http://localhost:${port}/api/auth/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: "password123", name: "bk" }) }).then((r) => r.json());
  await fetch(`http://localhost:${port}/api/rooms`, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + su.token }, body: JSON.stringify({ name: "Saved room" }) });
  await bk.stop(); await a.close();
  assert.ok(saved && saved.length > 0);
  for (const f of [path, path + "-wal", path + "-shm"]) rmSync(f, { force: true });   // simulate Render wiping the disk
  assert.equal(await restoreIfEmpty(path, store, { log() {} }), true);
  const b = createApp({ dbPath: path, log: { log() {} } }); const p2 = await b.listen(0);
  const login = await fetch(`http://localhost:${p2}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ login: "bk", password: "password123" }) }).then((r) => r.json());
  const rooms = await fetch(`http://localhost:${p2}/api/rooms`, { headers: { authorization: "Bearer " + login.token } }).then((r) => r.json());
  assert.deepEqual(rooms.rooms.map((r) => r.name), ["Saved room"]);
  await b.close();
});
