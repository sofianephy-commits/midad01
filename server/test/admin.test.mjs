import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { createApp } from "../app.mjs";
import { TEST_ENV } from "./helpers.mjs";

let app, base, port;
const api = async (path, { method = "GET", token, body } = {}) => {
  const r = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
function connect(roomId, token, qs = "") {
  const ws = new WebSocket(`ws://localhost:${port}/ws?room=${roomId}&token=${token}${qs}`);
  const msgs = [], waiters = [];
  ws.on("message", (d) => { const m = JSON.parse(d); msgs.push(m); waiters.forEach((w) => w()); });
  const waitFor = (pred, ms = 2000) => new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error("timeout")), ms);
    const check = () => { const m = msgs.find(pred); if (m) { clearTimeout(t); res(m); return true; } };
    if (!check()) waiters.push(() => check());
  });
  return new Promise((res, rej) => { ws.on("open", () => res({ ws, msgs, waitFor })); ws.on("error", rej); });
}
before(async () => { app = createApp({ dbPath: ":memory:", log: { log() {} }, env: TEST_ENV }); port = await app.listen(0); base = `http://localhost:${port}`; });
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

test("admin assigns teacher/student roles and edits a student's room permissions", async () => {
  const ad = await api("/api/auth/login", { method: "POST", body: { login: "admin", password: "adminpass1" } });
  const mk = async (name, accountRole) => {
    const s = await api("/api/auth/signup", { method: "POST", body: { name, password: "password123" } });
    await api("/api/admin/users/" + s.body.user.id, { method: "PATCH", token: ad.body.token, body: { approved: true, accountRole } });
    const l = await api("/api/auth/login", { method: "POST", body: { login: name, password: "password123" } });
    return { id: s.body.user.id, token: l.body.token, user: l.body.user };
  };
  const teacher = await mk("Teacher9", "teacher"), kid = await mk("Kid9", "student");
  assert.equal(teacher.user.account_role, "teacher");
  assert.equal(kid.user.account_role, "student");
  // Students cannot create rooms; teachers can
  const deniedRoom = await api("/api/rooms", { method: "POST", token: kid.token, body: { name: "Nope" } });
  assert.equal(deniedRoom.status, 403); assert.equal(deniedRoom.body.error, "teacher_only");
  const room = await api("/api/rooms", { method: "POST", token: teacher.token, body: { name: "R9" } });
  assert.equal(room.status, 201);
  const rid = room.body.room?.id || room.body.id;
  const inv = await api(`/api/rooms/${rid}`, { token: teacher.token });
  const join = await api(`/api/join/${inv.body.room.inviteToken}`, { method: "POST", token: kid.token, body: {} });
  const find = async () => (await api("/api/admin/users", { token: ad.body.token })).body.users.find((u) => u.id === kid.id).rooms.find((r) => r.roomId === rid);
  let r0 = await find();
  assert.ok(r0, "membership exists " + join.status);
  assert.equal(r0.ownerId, teacher.id);
  // Default student room permissions: view-only except chat
  assert.equal(r0.perms.chat, true);
  assert.equal(r0.perms.draw, false);
  assert.equal(r0.perms.tools, false);
  assert.equal(r0.perms.mic, false);
  assert.equal((await api(`/api/admin/rooms/${rid}/members/${kid.id}`, { method: "PATCH", token: kid.token, body: { perms: { draw: true } } })).status, 403);
  assert.equal((await api(`/api/admin/rooms/${rid}/members/${kid.id}`, { method: "PATCH", token: ad.body.token, body: { perms: { draw: true, chat: false } } })).status, 200);
  let r = await find(); assert.equal(r.perms.draw, true); assert.equal(r.perms.tools, true); assert.equal(r.perms.chat, false); assert.equal(r.overridden, true);
  assert.equal((await api(`/api/admin/rooms/${rid}/members/${teacher.id}`, { method: "PATCH", token: ad.body.token, body: { perms: { draw: false } } })).status, 400); // owner fixed
});

test("admin rooms tab, transparent supervisor entry, and session reports", async () => {
  const ad = await api("/api/auth/login", { method: "POST", body: { login: "admin", password: "adminpass1" } });
  const mk = async (name, accountRole) => {
    const s = await api("/api/auth/signup", { method: "POST", body: { name, password: "password123" } });
    await api("/api/admin/users/" + s.body.user.id, { method: "PATCH", token: ad.body.token, body: { approved: true, accountRole } });
    const l = await api("/api/auth/login", { method: "POST", body: { login: name, password: "password123" } });
    return { id: s.body.user.id, token: l.body.token };
  };
  const teacher = await mk("SupTeacher", "teacher");
  const student = await mk("SupStudent", "student");
  const room = (await api("/api/rooms", { method: "POST", token: teacher.token, body: { name: "Supervision Room" } })).body.room;
  await api("/api/join/" + room.inviteToken, { method: "POST", token: student.token, body: {} });

  // Non-admin blocked from admin rooms & reports
  assert.equal((await api("/api/admin/rooms", { token: teacher.token })).status, 403);
  assert.equal((await api("/api/admin/reports", { token: teacher.token })).status, 403);
  assert.equal((await api(`/api/admin/rooms/${room.id}/supervise`, { method: "POST", token: teacher.token })).status, 403);

  // Teacher & student join live room -> session report records active session
  const tws = await connect(room.id, teacher.token);
  const sws = await connect(room.id, student.token);
  await tws.waitFor((m) => m.t === "init");
  await sws.waitFor((m) => m.t === "init");

  const roomsRes = await api("/api/admin/rooms", { token: ad.body.token });
  const rm = roomsRes.body.rooms.find((r) => r.id === room.id);
  assert.ok(rm);
  assert.equal(rm.isActiveNow, true);
  assert.equal(rm.teacherOnline, true);
  assert.equal(rm.onlineCount, 2);

  // Admin joins transparently as supervisor -> appears in teacher's presence list
  const sup = await api(`/api/admin/rooms/${room.id}/supervise`, { method: "POST", token: ad.body.token });
  assert.equal(sup.status, 200);
  assert.equal(sup.body.role, "supervisor");
  const adws = await connect(room.id, ad.body.token);
  const adInit = await adws.waitFor((m) => m.t === "init");
  assert.equal(adInit.role, "supervisor");
  assert.equal(adInit.perms.tools, false); // read-only on board
  const pres = await tws.waitFor((m) => m.t === "presence" && m.peers.some((p) => p.role === "supervisor"));
  assert.ok(pres.peers.some((p) => p.role === "supervisor"));

  // Teacher cannot ban or alter supervisor
  const adminId = adInit.you.id;
  assert.equal((await api(`/api/rooms/${room.id}/members/${adminId}`, { method: "PATCH", token: teacher.token, body: { ban: true } })).status, 403);
  assert.equal((await api(`/api/rooms/${room.id}/members/${adminId}`, { method: "PATCH", token: teacher.token, body: { perms: { chat: false } } })).status, 403);
  const roomData = await api(`/api/rooms/${room.id}`, { token: teacher.token });
  assert.ok(!roomData.body.members.some((m) => m.role === "supervisor"));

  // Reports show active session with teacherJoined + student count; closing ends the session log
  const rep1 = await api("/api/admin/reports", { token: ad.body.token });
  const s1 = rep1.body.sessions.find((s) => s.roomId === room.id);
  assert.ok(s1);
  assert.equal(s1.active, true);
  assert.equal(s1.teacherJoined, true);
  assert.equal(s1.studentCount, 1);
  assert.equal(s1.peakStudents, 1);

  tws.ws.close(); sws.ws.close(); adws.ws.close();
  await new Promise((r) => setTimeout(r, 150));
  const rep2 = await api("/api/admin/reports", { token: ad.body.token });
  const s2 = rep2.body.sessions.find((s) => s.roomId === room.id);
  assert.equal(s2.active, false);
  assert.ok(s2.endedAt >= s2.startedAt);
  const sum = rep2.body.teacherSummary.find((x) => x.id === teacher.id);
  assert.ok(sum && sum.sessionCount >= 1 && sum.attendedSessions >= 1);
  assert.ok(typeof sum.lastActivityAt === "number" && sum.lastActivityAt >= s2.startedAt);

  // Admin can lock & delete room from admin panel
  assert.equal((await api(`/api/admin/rooms/${room.id}`, { method: "PATCH", token: ad.body.token, body: { locked: true } })).body.room.locked, true);
  assert.equal((await api(`/api/admin/rooms/${room.id}`, { method: "DELETE", token: ad.body.token })).status, 200);
});

test("hidden supervision: admin watches invisibly, no presence, no session stats", async () => {
  const ad = await api("/api/auth/login", { method: "POST", body: { login: "admin", password: "adminpass1" } });
  const mk = async (name, accountRole) => {
    const s = await api("/api/auth/signup", { method: "POST", body: { name, password: "password123" } });
    await api("/api/admin/users/" + s.body.user.id, { method: "PATCH", token: ad.body.token, body: { approved: true, accountRole } });
    const l = await api("/api/auth/login", { method: "POST", body: { login: name, password: "password123" } });
    return { id: s.body.user.id, token: l.body.token };
  };
  const teacher = await mk("HidTeacher", "teacher");
  const student = await mk("HidStudent", "student");
  const room = (await api("/api/rooms", { method: "POST", token: teacher.token, body: { name: "Hidden Room" } })).body.room;
  await api("/api/join/" + room.inviteToken, { method: "POST", token: student.token, body: {} });
  const tws = await connect(room.id, teacher.token);
  const sws = await connect(room.id, student.token);
  await tws.waitFor((m) => m.t === "init");
  await sws.waitFor((m) => m.t === "init");

  // Admin enters hidden -> teacher gets NO presence broadcast, and never sees the admin
  await api(`/api/admin/rooms/${room.id}/supervise`, { method: "POST", token: ad.body.token });
  const hws = await connect(room.id, ad.body.token, "&hidden=1");
  const hInit = await hws.waitFor((m) => m.t === "init");
  assert.equal(hInit.role, "supervisor");
  assert.ok(hInit.peers.some((p) => p.id === teacher.id)); // admin sees everyone
  assert.ok(!hInit.peers.some((p) => p.id === hInit.you.id)); // admin not in his own presence either
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!tws.msgs.some((m) => m.t === "presence" && m.peers.some((p) => p.id === hInit.you.id)));
  assert.ok(!sws.msgs.some((m) => m.t === "presence" && m.peers.some((p) => p.id === hInit.you.id)));
  assert.ok(!tws.msgs.some((m) => m.t === "presence" && m.peers.length > 2));

  // Hidden cursor + chat are dropped; hidden hand raises nothing
  hws.ws.send(JSON.stringify({ t: "cursor", page: hInit.pages[0].id, x: 1, y: 2 }));
  hws.ws.send(JSON.stringify({ t: "chat", text: "hello from admin" }));
  hws.ws.send(JSON.stringify({ t: "hand", up: true }));
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!tws.msgs.some((m) => m.t === "cursor"));
  assert.ok(!tws.msgs.some((m) => m.t === "chat"));
  assert.ok(!tws.msgs.some((m) => m.t === "presence" && m.peers.some((p) => p.hand)));
  assert.ok(hws.msgs.some((m) => m.t === "denied" && m.what === "chat"));

  // Teacher still sees exactly teacher+student; hidden join created no separate session stats
  const roomsRes = await api("/api/admin/rooms", { token: ad.body.token });
  const rm = roomsRes.body.rooms.find((r) => r.id === room.id);
  assert.equal(rm.onlineCount, 2);

  // Hidden leave is silent too
  const before = tws.msgs.length;
  hws.ws.close();
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!tws.msgs.slice(before).some((m) => m.t === "presence"));
  const rep = await api("/api/admin/reports", { token: ad.body.token });
  const s1 = rep.body.sessions.find((s) => s.roomId === room.id);
  assert.equal(s1.studentCount, 1); // hidden admin never counted
  tws.ws.close(); sws.ws.close();
  await new Promise((r) => setTimeout(r, 150));
});

test("users can edit own name/password and message teachers or admin with unread alerts", async () => {
  const ad = await api("/api/auth/login", { method: "POST", body: { login: "admin", password: "adminpass1" } });
  const mk = async (name, accountRole) => {
    const s = await api("/api/auth/signup", { method: "POST", body: { name, password: "password123" } });
    await api("/api/admin/users/" + s.body.user.id, { method: "PATCH", token: ad.body.token, body: { approved: true, accountRole } });
    const l = await api("/api/auth/login", { method: "POST", body: { login: name, password: "password123" } });
    return { id: s.body.user.id, token: l.body.token };
  };
  const teacher = await mk("ProfMsg", "teacher");
  const kid = await mk("KidMsg", "student");
  const room = (await api("/api/rooms", { method: "POST", token: teacher.token, body: { name: "MathMsg" } })).body.room;
  await api(`/api/join/${room.inviteToken}`, { method: "POST", token: kid.token, body: {} });

  // Self-service profile edit (name + password)
  assert.equal((await api("/api/me", { method: "PATCH", token: kid.token, body: { currentPassword: "wrong", newPassword: "newpassword8" } })).status, 401);
  const upd = await api("/api/me", { method: "PATCH", token: kid.token, body: { name: "KidMsg Renamed", currentPassword: "password123", newPassword: "newpassword8" } });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.user.name, "KidMsg Renamed");
  assert.equal((await api("/api/me", { token: kid.token })).body.user.name, "KidMsg Renamed");

  // Contacts list for student & teacher includes only Admin; direct student<->teacher messaging is blocked
  const cKid = await api("/api/messages/contacts", { token: kid.token });
  const cTeacher = await api("/api/messages/contacts", { token: teacher.token });
  const adminContact = cKid.body.contacts.find((c) => c.role === "admin");
  assert.ok(adminContact);
  assert.equal(cKid.body.contacts.every((c) => c.role === "admin"), true);
  assert.equal(cTeacher.body.contacts.every((c) => c.role === "admin"), true);

  assert.equal((await api("/api/messages", { method: "POST", token: kid.token, body: { recipientId: teacher.id, body: "Nope" } })).status, 403);
  assert.equal((await api("/api/messages", { method: "POST", token: teacher.token, body: { recipientId: kid.id, body: "Nope" } })).status, 403);

  // Student and teacher send messages to Admin -> Admin gets unread alert via heartbeat/unread
  assert.equal((await api("/api/messages", { method: "POST", token: kid.token, body: { recipientId: adminContact.id, subject: "Question", body: "Admin help" } })).status, 201);
  assert.equal((await api("/api/messages", { method: "POST", token: teacher.token, body: { recipientId: adminContact.id, body: "Teacher ping" } })).status, 201);
  const hbAd = await api("/api/auth/heartbeat", { method: "POST", token: ad.body.token });
  assert.ok(hbAd.body.unreadCount >= 2);
  assert.equal(hbAd.body.latestUnread.senderName, "ProfMsg");

  // Admin reads & replies -> unread clears for Admin, appears for student and teacher
  const inboxAd = await api("/api/messages", { token: ad.body.token });
  assert.ok(inboxAd.body.inbox.some((m) => m.body === "Admin help"));
  await api("/api/messages/read", { method: "POST", token: ad.body.token, body: {} });
  assert.equal((await api("/api/messages/unread", { token: ad.body.token })).body.unreadCount, 0);
  assert.equal((await api("/api/messages", { method: "POST", token: ad.body.token, body: { recipientId: kid.id, body: "Admin reply to kid" } })).status, 201);
  assert.equal((await api("/api/messages", { method: "POST", token: ad.body.token, body: { recipientId: teacher.id, body: "Admin reply to prof" } })).status, 201);
  assert.equal((await api("/api/messages/unread", { token: kid.token })).body.unreadCount, 1);
  assert.equal((await api("/api/messages/unread", { token: teacher.token })).body.unreadCount, 1);
});

test("teacher control panel overview, waiting admission, unban/remove, and session reports", async () => {
  const ad = await api("/api/auth/login", { method: "POST", body: { login: "admin", password: "adminpass1" } });
  const mk = async (name, accountRole) => {
    const s = await api("/api/auth/signup", { method: "POST", body: { name, password: "password123" } });
    await api("/api/admin/users/" + s.body.user.id, { method: "PATCH", token: ad.body.token, body: { approved: true, accountRole } });
    const l = await api("/api/auth/login", { method: "POST", body: { login: name, password: "password123" } });
    return { id: s.body.user.id, token: l.body.token };
  };
  const teacher = await mk("ProfPanel", "teacher");
  const k1 = await mk("KidPanel1", "student");
  const k2 = await mk("KidPanel2", "student");

  // Students cannot access teacher overview
  assert.equal((await api("/api/teacher/overview", { token: k1.token })).status, 403);

  // Create room directly with waiting room, micLock, and custom duration
  const cr = await api("/api/rooms", {
    method: "POST",
    token: teacher.token,
    body: { name: "Math Panel", waiting: true, micLock: true, sessionDurationMin: 45 },
  });
  assert.equal(cr.status, 201);
  assert.equal(cr.body.room.waiting, true);
  assert.equal(cr.body.room.micLock, true);
  assert.equal(cr.body.room.sessionDurationMin, 45);
  const room = cr.body.room;

  // Both students join via invite link -> queued in pending
  assert.equal((await api(`/api/join/${room.inviteToken}`, { method: "POST", token: k1.token, body: {} })).status, 200);
  assert.equal((await api(`/api/join/${room.inviteToken}`, { method: "POST", token: k2.token, body: {} })).status, 200);

  let ov = (await api("/api/teacher/overview", { token: teacher.token })).body;
  const rOv = ov.rooms.find((x) => x.id === room.id);
  assert.equal(rOv.pendingCount, 2);
  assert.equal(rOv.studentCount, 0);

  // Bulk admit all pending students
  const adm = await api(`/api/teacher/rooms/${room.id}/admit-all`, { method: "POST", token: teacher.token });
  assert.equal(adm.status, 200);
  assert.equal(adm.body.count, 2);

  ov = (await api("/api/teacher/overview", { token: teacher.token })).body;
  assert.equal(ov.rooms.find((x) => x.id === room.id).pendingCount, 0);
  assert.equal(ov.rooms.find((x) => x.id === room.id).studentCount, 2);

  // Connect WS as teacher & k1 so a session report is generated, then end session via teacher endpoint
  const wT = await connect(room.id, teacher.token);
  const wK = await connect(room.id, k1.token);
  await wT.waitFor((m) => m.t === "init");
  await wK.waitFor((m) => m.t === "init");

  // Ban & unban k2; remove k1 cleanly
  assert.equal((await api(`/api/rooms/${room.id}/members/${k2.id}`, { method: "PATCH", token: teacher.token, body: { ban: true } })).status, 200);
  ov = (await api("/api/teacher/overview", { token: teacher.token })).body;
  assert.equal(ov.rooms.find((x) => x.id === room.id).bannedCount, 1);

  assert.equal((await api(`/api/rooms/${room.id}/members/${k2.id}`, { method: "PATCH", token: teacher.token, body: { unban: true } })).status, 200);
  ov = (await api("/api/teacher/overview", { token: teacher.token })).body;
  assert.equal(ov.rooms.find((x) => x.id === room.id).bannedCount, 0);

  assert.equal((await api(`/api/rooms/${room.id}/members/${k1.id}`, { method: "PATCH", token: teacher.token, body: { remove: true } })).status, 200);
  ov = (await api("/api/teacher/overview", { token: teacher.token })).body;
  assert.equal(ov.rooms.find((x) => x.id === room.id).studentCount, 1);

  // Teacher ends live session & checks teacher session reports
  assert.equal((await api(`/api/teacher/rooms/${room.id}/end`, { method: "POST", token: teacher.token })).status, 200);
  ov = (await api("/api/teacher/overview", { token: teacher.token })).body;
  const sRec = ov.sessions.find((s) => s.roomId === room.id);
  assert.ok(sRec);

  // Teacher can delete a session report row & clean up short empty sessions
  const emptyShortId = "empty_short_1";
  const nowTs = Date.now();
  app.db.prepare("INSERT INTO room_sessions (id,room_id,room_name,teacher_id,teacher_name,started_at,ended_at,peak_students,unique_students) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(emptyShortId, room.id, "Empty Quick", teacher.id, "ProfPanel", nowTs - 10_000, nowTs, 0, "[]");
  const cl = await api("/api/teacher/sessions/cleanup", { method: "POST", token: teacher.token });
  assert.equal(cl.status, 200);
  assert.equal(cl.body.deleted, 1);
  const del = await api(`/api/teacher/sessions/${sRec.id}`, { method: "DELETE", token: teacher.token });
  assert.equal(del.status, 200);
  ov = (await api("/api/teacher/overview", { token: teacher.token })).body;
  assert.equal(ov.sessions.length, 0);

  // Teacher can clear all archived sessions at once
  app.db.prepare("INSERT INTO room_sessions (id,room_id,room_name,teacher_id,teacher_name,started_at,ended_at,peak_students,unique_students) VALUES (?,?,?,?,?,?,?,?,?)")
    .run("arch_1", room.id, "Arch 1", teacher.id, "ProfPanel", nowTs - 120_000, nowTs - 60_000, 2, "[]");
  app.db.prepare("INSERT INTO room_sessions (id,room_id,room_name,teacher_id,teacher_name,started_at,ended_at,peak_students,unique_students) VALUES (?,?,?,?,?,?,?,?,?)")
    .run("arch_2", room.id, "Arch 2", teacher.id, "ProfPanel", nowTs - 240_000, nowTs - 180_000, 1, "[]");
  const clr = await api("/api/teacher/sessions/clear", { method: "POST", token: teacher.token });
  assert.equal(clr.status, 200);
  assert.equal(clr.body.deleted, 2);
  ov = (await api("/api/teacher/overview", { token: teacher.token })).body;
  assert.equal(ov.sessions.length, 0);

  wT.ws.close();
  wK.ws.close();
});

test("invite-link signup routes to room owner (teacher vs admin) while home signup goes only to admin", async () => {
  const ad = await api("/api/auth/login", { method: "POST", body: { login: "admin", password: "adminpass1" } });
  const tSign = await api("/api/auth/signup", { method: "POST", body: { name: "ProfInv", password: "password123" } });
  await api("/api/admin/users/" + tSign.body.user.id, { method: "PATCH", token: ad.body.token, body: { approved: true, accountRole: "teacher" } });
  const teacher = (await api("/api/auth/login", { method: "POST", body: { login: "ProfInv", password: "password123" } })).body;

  const tRoom = (await api("/api/rooms", { method: "POST", token: teacher.token, body: { name: "Phys Inv", passcode: "4242" } })).body.room;
  const aRoom = (await api("/api/rooms", { method: "POST", token: ad.body.token, body: { name: "Admin Inv Room" } })).body.room;

  // 1) Home signup -> only Admin sees it
  const homeSu = await api("/api/auth/signup", { method: "POST", body: { name: "HomeKid", password: "password123" } });
  assert.equal(homeSu.status, 201);
  assert.equal(homeSu.body.invitePending, undefined);

  // 2) Student signs up via Teacher invite link (wrong passcode refused, right passcode creates pending request in teacher's room)
  assert.equal((await api("/api/auth/signup", { method: "POST", body: { name: "InvKid1", password: "password123", inviteToken: tRoom.inviteToken, passcode: "0000" } })).status, 403);
  const invSu = await api("/api/auth/signup", { method: "POST", body: { name: "InvKid1", password: "password123", inviteToken: tRoom.inviteToken, passcode: "4242" } });
  assert.equal(invSu.status, 201);
  assert.equal(invSu.body.invitePending, true);
  assert.equal(invSu.body.roomName, "Phys Inv");
  assert.equal((await api("/api/auth/login", { method: "POST", body: { login: "InvKid1", password: "password123" } })).status, 403);

  // Another student signs up via Teacher invite link, then gets rejected
  const invDenied = await api("/api/auth/signup", { method: "POST", body: { name: "InvKidReject", password: "password123", inviteToken: tRoom.inviteToken, passcode: "4242" } });
  assert.equal(invDenied.status, 201);

  // 3) Student signs up via Admin's room invite link
  const admInvSu = await api("/api/auth/signup", { method: "POST", body: { name: "AdminRoomKid", password: "password123", inviteToken: aRoom.inviteToken } });
  assert.equal(admInvSu.status, 201);
  assert.equal(admInvSu.body.invitePending, true);

  // Admin list includes HomeKid & AdminRoomKid (with inviteRoom), NOT Teacher's pending InvKid1 / InvKidReject
  const adUsers = (await api("/api/admin/users", { token: ad.body.token })).body.users;
  assert.ok(adUsers.some((u) => u.id === homeSu.body.user.id && !u.inviteRoom));
  const admKidEntry = adUsers.find((u) => u.id === admInvSu.body.user.id);
  assert.ok(admKidEntry?.inviteRoom && admKidEntry.inviteRoom.roomId === aRoom.id);
  assert.equal(adUsers.some((u) => u.id === invSu.body.user.id), false);
  assert.equal(adUsers.some((u) => u.id === invDenied.body.user.id), false);

  // Teacher overview shows both InvKid1 and InvKidReject as pending with accountPending=true
  let ov = (await api("/api/teacher/overview", { token: teacher.token })).body;
  const rOv = ov.rooms.find((x) => x.id === tRoom.id);
  assert.equal(rOv.pendingCount, 2);
  assert.equal(rOv.members.find((m) => m.userId === invSu.body.user.id).accountPending, true);

  // Teacher rejects InvKidReject -> account cleaned up cleanly
  assert.equal((await api(`/api/rooms/${tRoom.id}/members/${invDenied.body.user.id}`, { method: "PATCH", token: teacher.token, body: { deny: true } })).status, 200);
  assert.equal((await api("/api/auth/login", { method: "POST", body: { login: "InvKidReject", password: "password123" } })).status, 401);

  // Teacher admits InvKid1 -> user becomes approved & enters teacher's room immediately
  assert.equal((await api(`/api/rooms/${tRoom.id}/members/${invSu.body.user.id}`, { method: "PATCH", token: teacher.token, body: { admit: true } })).status, 200);
  const kidLogin = await api("/api/auth/login", { method: "POST", body: { login: "InvKid1", password: "password123" } });
  assert.equal(kidLogin.status, 200);
  const kidRooms = (await api("/api/rooms", { token: kidLogin.body.token })).body.rooms;
  assert.equal(kidRooms.length, 1);
  assert.equal(kidRooms[0].id, tRoom.id);
  const wKid = await connect(tRoom.id, kidLogin.body.token);
  await wKid.waitFor((m) => m.t === "init");
  wKid.ws.close();

  // Admin admits AdminRoomKid -> approved & enters Admin's room
  assert.equal((await api(`/api/rooms/${aRoom.id}/members/${admInvSu.body.user.id}`, { method: "PATCH", token: ad.body.token, body: { admit: true } })).status, 200);
  const akLogin = await api("/api/auth/login", { method: "POST", body: { login: "AdminRoomKid", password: "password123" } });
  assert.equal(akLogin.status, 200);
  assert.equal((await api("/api/rooms", { token: akLogin.body.token })).body.rooms[0].id, aRoom.id);
});
