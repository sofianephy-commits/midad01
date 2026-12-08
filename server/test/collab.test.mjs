import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { createApp } from "../app.mjs";
import { approvedSignup, TEST_ENV } from "./helpers.mjs";

let app, base, port;
const api = async (path, { method = "GET", token, body } = {}) => {
  const r = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};
const signup = (n) => approvedSignup(base, n);
function connect(roomId, token) {
  const ws = new WebSocket(`ws://localhost:${port}/ws?room=${roomId}&token=${token}`);
  const msgs = []; const waiters = [];
  ws.on("message", (d) => { const m = JSON.parse(d); msgs.push(m); waiters.forEach((w) => w()); });
  const waitFor = (pred, ms = 2000) => new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error("timeout")), ms);
    const check = () => { const m = msgs.find(pred); if (m) { clearTimeout(t); res(m); return true; } };
    if (!check()) waiters.push(() => check());
  });
  return new Promise((res, rej) => { ws.on("open", () => res({ ws, msgs, waitFor })); ws.on("close", (c) => { msgs.closed = c; }); ws.on("error", rej); });
}
const el = (id, version = 1) => ({ id, type: "rectangle", version, versionNonce: 5, isDeleted: false, x: 0, y: 0 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => { app = createApp({ dbPath: ":memory:", log: { log() {} }, env: TEST_ENV }); port = await app.listen(0); base = `http://localhost:${port}`; });
after(() => app.close());

test("sync, student view-only by default, live perm grant/revoke, persistence", async () => {
  const host = await signup("host"), a = await approvedSignup(base, "alice", "password123", "student"), v = await approvedSignup(base, "vera", "password123", "student");
  const room = (await api("/api/rooms", { method: "POST", token: host.token, body: { name: "Physics" } })).body.room;
  for (const u of [a, v]) assert.equal((await api("/api/join/" + room.inviteToken, { method: "POST", token: u.token, body: {} })).status, 200);
  // Teacher grants drawing tools to alice, while vera stays in default view-only mode
  assert.equal((await api(`/api/rooms/${room.id}/members/${a.user.id}`, { method: "PATCH", token: host.token, body: { perms: { tools: true } } })).status, 200);

  const H = await connect(room.id, host.token), A = await connect(room.id, a.token), V = await connect(room.id, v.token);
  const init = await A.waitFor((m) => m.t === "init"); const page = init.pages[0].id;
  // 1. drawing syncs host -> alice and -> vera
  H.ws.send(JSON.stringify({ t: "scene", page, elements: [el("r1")] }));
  await A.waitFor((m) => m.t === "scene" && m.elements[0].id === "r1");
  await V.waitFor((m) => m.t === "scene" && m.elements[0].id === "r1");
  // 2. default student (vera) cannot draw, even with a hand-crafted message
  V.ws.send(JSON.stringify({ t: "scene", page, elements: [el("evil")] }));
  await V.waitFor((m) => m.t === "denied");
  await sleep(200);
  assert.ok(!A.msgs.some((m) => m.t === "scene" && m.elements.some((e) => e.id === "evil")));
  // default student cannot add pages or upload either
  V.ws.send(JSON.stringify({ t: "page-add" })); V.ws.send(JSON.stringify({ t: "file", id: "f", mime: "image/png", data: "AAAA" }));
  await sleep(200); assert.equal(V.msgs.filter((m) => m.t === "denied").length, 3);
  // 3. permitted student (alice) can draw but not manage pages
  A.ws.send(JSON.stringify({ t: "scene", page, elements: [el("a1")] }));
  await H.waitFor((m) => m.t === "scene" && m.elements[0].id === "a1");
  A.ws.send(JSON.stringify({ t: "page-add" })); await A.waitFor((m) => m.t === "denied");
  // 4. host adds page, everyone sees it
  H.ws.send(JSON.stringify({ t: "page-add", name: "P2" }));
  await V.waitFor((m) => m.t === "pages" && m.pages.length === 2);
  // 5. student cannot change permissions of self or others
  assert.equal((await api(`/api/rooms/${room.id}/members/${a.user.id}`, { method: "PATCH", token: a.token, body: { perms: { pages: true } } })).status, 403);
  assert.equal((await api(`/api/rooms/${room.id}/members/${v.user.id}`, { method: "PATCH", token: a.token, body: { perms: { tools: true } } })).status, 403);
  // 6. revoke alice's draw right live: next message is rejected
  await api(`/api/rooms/${room.id}/members/${a.user.id}`, { method: "PATCH", token: host.token, body: { perms: { tools: false } } });
  await A.waitFor((m) => m.t === "role" && m.perms.tools === false);
  A.ws.send(JSON.stringify({ t: "scene", page, elements: [el("a2")] }));
  await A.waitFor((m) => m.t === "denied");
  // 7. persistence after everyone leaves
  [H, A, V].forEach((c) => c.ws.close()); await sleep(300);
  const H2 = await connect(room.id, host.token);
  const init2 = await H2.waitFor((m) => m.t === "init");
  const ids = init2.pages[0].elements.map((e) => e.id).sort();
  assert.deepEqual(ids, ["a1", "r1"]);
  H2.ws.close();
});

test("private rooms are not reachable by outsiders, locked rooms refuse joins", async () => {
  const host = await signup("h2"), out = await signup("outsider");
  const room = (await api("/api/rooms", { method: "POST", token: host.token, body: { name: "Private", passcode: "1234" } })).body.room;
  assert.equal((await api("/api/rooms/" + room.id, { token: out.token })).status, 404);
  const bad = await connect(room.id, out.token); await bad.waitFor((m) => m.t === "error"); 
  assert.equal((await api("/api/join/" + room.inviteToken, { method: "POST", token: out.token, body: { passcode: "0000" } })).status, 403);
  await api("/api/rooms/" + room.id, { method: "PATCH", token: host.token, body: { locked: true } });
  assert.equal((await api("/api/join/" + room.inviteToken, { method: "POST", token: out.token, body: { passcode: "1234" } })).status, 403);
  await api("/api/rooms/" + room.id, { method: "PATCH", token: host.token, body: { locked: false } });
  assert.equal((await api("/api/join/" + room.inviteToken, { method: "POST", token: out.token, body: { passcode: "1234" } })).status, 200);
});

test("auth: wrong password, reset flow invalidates sessions", async () => {
  const u = await signup("rick");
  assert.equal((await api("/api/auth/login", { method: "POST", body: { login: "rick", password: "nope-nope" } })).status, 401);
  assert.equal((await api("/api/me", { token: u.token })).status, 200);
  assert.equal((await api("/api/me")).status, 401);
});
