import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../app.mjs";
import { TEST_ENV } from "./helpers.mjs";

let app, base;
const api = async (path, { method = "GET", token, body } = {}) => {
  const r = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
before(async () => { app = createApp({ dbPath: ":memory:", log: { log() {} }, env: TEST_ENV }); const p = await app.listen(0); base = `http://localhost:${p}`; });
after(() => app.close());

test("admin approval gate and panel", async () => {
  const ad = await api("/api/auth/login", { method: "POST", body: { login: "admin", password: "adminpass1" } });
  assert.equal(ad.status, 200); assert.equal(ad.body.user.is_admin, true);
  assert.equal((await api("/api/auth/signup", { method: "POST", body: { name: "Admin", password: "password123" } })).status, 409); // name reserved
  // signup -> pending: no token, login refused until approved
  const su = await api("/api/auth/signup", { method: "POST", body: { name: "Student", password: "password123" } });
  assert.equal(su.status, 201); assert.equal(su.body.pending, true); assert.equal(su.body.token, undefined);
  let l = await api("/api/auth/login", { method: "POST", body: { login: "Student", password: "password123" } });
  assert.equal(l.status, 403); assert.equal(l.body.error, "pending_approval");
  // non-admin cannot use the panel
  const list0 = await api("/api/admin/users", { token: ad.body.token });
  assert.equal(list0.body.users.find((u) => u.name === "Student").approved, false);
  // approve -> login works; not admin; panel forbidden
  assert.equal((await api("/api/admin/users/" + su.body.user.id, { method: "PATCH", token: ad.body.token, body: { approved: true } })).status, 200);
  l = await api("/api/auth/login", { method: "POST", body: { login: "Student", password: "password123" } });
  assert.equal(l.status, 200); assert.equal(l.body.user.is_admin, false);
  assert.equal((await api("/api/admin/users", { token: l.body.token })).status, 403);
  assert.equal((await api("/api/admin/users/" + su.body.user.id, { method: "PATCH", token: l.body.token, body: { approved: false } })).status, 403);
  // admin changes name and password; old session is killed; login with new name/pass works
  assert.equal((await api("/api/admin/users/" + su.body.user.id, { method: "PATCH", token: ad.body.token, body: { name: "Student Two", password: "newpassword9" } })).status, 200);
  assert.equal((await api("/api/me", { token: l.body.token })).status, 401);
  assert.equal((await api("/api/auth/login", { method: "POST", body: { login: "Student", password: "newpassword9" } })).status, 401);
  const l2 = await api("/api/auth/login", { method: "POST", body: { login: "student two", password: "newpassword9" } });
  assert.equal(l2.status, 200); assert.equal(l2.body.user.name, "Student Two");
  // rename to a taken name is refused; short password refused
  assert.equal((await api("/api/admin/users/" + su.body.user.id, { method: "PATCH", token: ad.body.token, body: { name: "admin" } })).status, 409);
  assert.equal((await api("/api/admin/users/" + su.body.user.id, { method: "PATCH", token: ad.body.token, body: { password: "short" } })).status, 400);
  // suspend kills the session and blocks login; admin cannot be suspended or deleted
  assert.equal((await api("/api/admin/users/" + su.body.user.id, { method: "PATCH", token: ad.body.token, body: { approved: false } })).status, 200);
  assert.equal((await api("/api/me", { token: l2.body.token })).status, 401);
  assert.equal((await api("/api/auth/login", { method: "POST", body: { login: "student two", password: "newpassword9" } })).status, 403);
  const adminId = list0.body.users.find((u) => u.isAdmin).id;
  assert.equal((await api("/api/admin/users/" + adminId, { method: "PATCH", token: ad.body.token, body: { approved: false } })).status, 400);
  assert.equal((await api("/api/admin/users/" + adminId, { method: "DELETE", token: ad.body.token })).status, 400);
  // admin can log in on a second device while already in use (exempt from single-device)
  assert.equal((await api("/api/auth/login", { method: "POST", body: { login: "admin", password: "adminpass1" } })).status, 200);
  // delete
  assert.equal((await api("/api/admin/users/" + su.body.user.id, { method: "DELETE", token: ad.body.token })).status, 200);
  assert.equal((await api("/api/admin/users", { token: ad.body.token })).body.users.length, 1);
});

test("admin edits a member's room permissions and role", async () => {
  const ad = await api("/api/auth/login", { method: "POST", body: { login: "admin", password: "adminpass1" } });
  const mk = async (name) => { const s = await api("/api/auth/signup", { method: "POST", body: { name, password: "password123" } }); await api("/api/admin/users/" + s.body.user.id, { method: "PATCH", token: ad.body.token, body: { approved: true } }); const l = await api("/api/auth/login", { method: "POST", body: { login: name, password: "password123" } }); return { id: s.body.user.id, token: l.body.token }; };
  const teacher = await mk("Teacher9"), kid = await mk("Kid9");
  const room = await api("/api/rooms", { method: "POST", token: teacher.token, body: { name: "R9" } });
  const rid = room.body.room?.id || room.body.id;
  const inv = await api(`/api/rooms/${rid}`, { token: teacher.token });
  const join = await api(`/api/join/${inv.body.room.inviteToken}`, { method: "POST", token: kid.token, body: {} });
  const find = async () => (await api("/api/admin/users", { token: ad.body.token })).body.users.find((u) => u.id === kid.id).rooms.find((r) => r.roomId === rid);
  assert.ok(await find(), "membership exists " + join.status);
  assert.equal((await api(`/api/admin/rooms/${rid}/members/${kid.id}`, { method: "PATCH", token: kid.token, body: { perms: { draw: false } } })).status, 403);
  assert.equal((await api(`/api/admin/rooms/${rid}/members/${kid.id}`, { method: "PATCH", token: ad.body.token, body: { perms: { draw: false, chat: false } } })).status, 200);
  let r = await find(); assert.equal(r.perms.draw, false); assert.equal(r.perms.chat, false); assert.equal(r.overridden, true);
  assert.equal((await api(`/api/admin/rooms/${rid}/members/${kid.id}`, { method: "PATCH", token: ad.body.token, body: { role: "viewer" } })).status, 200);
  assert.equal((await find()).role, "viewer");
  assert.equal((await api(`/api/admin/rooms/${rid}/members/${teacher.id}`, { method: "PATCH", token: ad.body.token, body: { role: "viewer" } })).status, 400); // owner fixed
});
