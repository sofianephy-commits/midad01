import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { createApp } from "../app.mjs";
import { approvedSignup, TEST_ENV } from "./helpers.mjs";

let app, base, port;
const api = async (path, { method = "GET", token, body } = {}) => {
  const r = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json() };
};

function connect(roomId, token) {
  const ws = new WebSocket(`ws://localhost:${port}/ws?room=${roomId}&token=${token}`);
  const msgs = [];
  const waiters = [];
  ws.on("message", (d) => { const m = JSON.parse(d); msgs.push(m); waiters.forEach((w) => w()); });
  const waitFor = (pred, ms = 2000) => new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error("timeout")), ms);
    const check = () => { const m = msgs.find(pred); if (m) { clearTimeout(t); res(m); return true; } };
    if (!check()) waiters.push(() => check());
  });
  return new Promise((res, rej) => {
    ws.on("open", () => res({ ws, msgs, waitFor }));
    ws.on("error", rej);
  });
}

before(async () => {
  app = createApp({ dbPath: ":memory:", log: { log() {} }, env: TEST_ENV });
  port = await app.listen(0);
  base = `http://localhost:${port}`;
});
after(() => app.close());

test("trial role limits, customizable admin settings, live timer sync, and auto-expiry deletion", async () => {
  const ad = (await api("/api/auth/login", { method: "POST", body: { login: "admin", password: TEST_ENV.ADMIN_PASSWORD } })).body;

  // 1. Default global settings
  const s0 = await api("/api/admin/settings", { token: ad.token });
  assert.equal(s0.status, 200);
  assert.deepEqual(s0.body.settings, {
    trialMaxRooms: 1,
    trialMaxStudents: 5,
    trialDurationMin: 30,
    sessionDurationMin: 60,
    sessionWarnMin: 10,
  });

  // 2. Approve user as trial
  const tr = await approvedSignup(base, "TrialProf", "password123", "trial");
  assert.equal(tr.user.account_role, "trial");
  assert.equal(tr.user.trial.maxRooms, 1);
  assert.equal(tr.user.trial.maxStudents, 5);
  assert.equal(tr.user.trial.durationMin, 30);
  assert.ok(tr.user.trial.expiresAt > Date.now());

  // Non-admin cannot change settings
  assert.equal((await api("/api/admin/settings", { method: "PATCH", token: tr.token, body: { sessionWarnMin: 5 } })).status, 403);

  // 3. Trial teacher can create 1 room; 2nd room blocked
  const r1 = await api("/api/rooms", { method: "POST", token: tr.token, body: { name: "Trial Physics" } });
  assert.equal(r1.status, 201);
  assert.equal(r1.body.room.isTrialRoom, true);
  const r2 = await api("/api/rooms", { method: "POST", token: tr.token, body: { name: "Extra Room" } });
  assert.equal(r2.status, 403);
  assert.equal(r2.body.error, "trial_room_limit");

  // 4. Up to 5 students can join; 6th blocked
  const students = [];
  for (let i = 1; i <= 6; i++) {
    students.push(await approvedSignup(base, "TrialStu" + i, "password123", "student"));
  }
  for (let i = 0; i < 5; i++) {
    const j = await api("/api/join/" + r1.body.room.inviteToken, { method: "POST", token: students[i].token, body: {} });
    assert.equal(j.status, 200);
  }
  const j6 = await api("/api/join/" + r1.body.room.inviteToken, { method: "POST", token: students[5].token, body: {} });
  assert.equal(j6.status, 403);
  assert.equal(j6.body.error, "trial_student_limit");

  // 5. Admin customizes this trial user's room & student limits
  const upd = await api("/api/admin/users/" + tr.user.id, {
    method: "PATCH",
    token: ad.token,
    body: { trialMaxRooms: 2, trialMaxStudents: 6 },
  });
  assert.equal(upd.status, 200);
  assert.equal((await api("/api/join/" + r1.body.room.inviteToken, { method: "POST", token: students[5].token, body: {} })).status, 200);
  assert.equal((await api("/api/rooms", { method: "POST", token: tr.token, body: { name: "Second Room" } })).status, 201);

  // 6. Live session timer delivered in WS init & updates live when admin changes warnMin
  const ws = await connect(r1.body.room.id, tr.token);
  const init = await ws.waitFor((m) => m.t === "init");
  assert.equal(init.timer.isTrial, true);
  assert.equal(init.timer.warnMin, 10);
  assert.ok(init.timer.endsAt > Date.now());

  const sp = await api("/api/admin/settings", { method: "PATCH", token: ad.token, body: { sessionWarnMin: 7 } });
  assert.equal(sp.status, 200);
  assert.equal(sp.body.settings.sessionWarnMin, 7);
  const tUpdate = await ws.waitFor((m) => m.t === "timer" && m.timer.warnMin === 7);
  assert.equal(tUpdate.timer.warnMin, 7);

  // 7. Auto-deletion on trial expiration ends live room and deletes both room & trial account
  app.db.prepare("UPDATE users SET trial_expires_at = ? WHERE id = ?").run(Date.now() - 1000, tr.user.id);
  const purged = app.purgeExpiredTrials();
  assert.equal(purged, 1);
  const ended = await ws.waitFor((m) => m.t === "ended" && m.reason === "trial_expired");
  assert.equal(ended.reason, "trial_expired");
  assert.equal((await api("/api/me", { token: tr.token })).status, 401);
  assert.equal((await api("/api/auth/login", { method: "POST", body: { login: "TrialProf", password: "password123" } })).status, 401);
  assert.equal((await api("/api/join/" + r1.body.room.inviteToken)).status, 404);
});

test("teacher can pause and resume the session timer with live WS sync", async () => {
  const teacher = await approvedSignup(base, "TimerTeacher", "password123", "teacher");
  const student = await approvedSignup(base, "TimerStudent", "password123", "student");
  const room = (await api("/api/rooms", { method: "POST", token: teacher.token, body: { name: "Timed Class" } })).body.room;
  await api("/api/join/" + room.inviteToken, { method: "POST", token: student.token, body: {} });

  const sws = await connect(room.id, student.token);
  const init = await sws.waitFor((m) => m.t === "init");
  // Room timer starts paused by default until the teacher presses Play
  assert.equal(init.timer.paused, true);
  assert.ok(init.timer.pausedRemMs > 0);
  const endsBefore = init.timer.endsAt;

  // Teacher presses Play to start the timer
  assert.equal((await api("/api/rooms/" + room.id, { method: "PATCH", token: teacher.token, body: { pauseTimer: false } })).status, 200);
  const startedMsg = await sws.waitFor((m) => m.t === "timer" && m.timer.paused === false);
  const endsAfterStart = startedMsg.timer.endsAt;
  assert.ok(endsAfterStart >= endsBefore);

  // Pause timer
  assert.equal((await api("/api/rooms/" + room.id, { method: "PATCH", token: teacher.token, body: { pauseTimer: true } })).status, 200);
  const pausedMsg = await sws.waitFor((m) => m.t === "timer" && m.timer.paused === true);
  assert.ok(pausedMsg.timer.pausedRemMs > 0);

  await new Promise((r) => setTimeout(r, 150));

  // Resume timer -> endsAt shifts forward
  assert.equal((await api("/api/rooms/" + room.id, { method: "PATCH", token: teacher.token, body: { pauseTimer: false } })).status, 200);
  const resumedMsg = await sws.waitFor((m) => m.t === "timer" && m.timer.paused === false && m.timer.endsAt > endsAfterStart);
  assert.equal(resumedMsg.timer.paused, false);
  assert.ok(resumedMsg.timer.endsAt >= endsAfterStart + 100);
  // Timer pause/resume must not trigger spurious role notifications
  assert.ok(!sws.msgs.some((m) => m.t === "role"));

  // Teacher updates per-room warning threshold -> persisted & broadcast live via WS timer
  const warnPatch = await api("/api/rooms/" + room.id, { method: "PATCH", token: teacher.token, body: { sessionWarnMin: 5 } });
  assert.equal(warnPatch.status, 200);
  assert.equal(warnPatch.body.room.sessionWarnMin, 5);
  const warnMsg = await sws.waitFor((m) => m.t === "timer" && m.timer.warnMin === 5);
  assert.equal(warnMsg.timer.warnMin, 5);
});
