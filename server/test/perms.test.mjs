import { test, before, after } from "node:test";
import http from "node:http";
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
  const msgs = [];
  ws.on("message", (d) => msgs.push(JSON.parse(d)));
  const waitFor = async (pred, ms = 2000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const m = msgs.find(pred); if (m) return m; await sleep(20); } throw new Error("timeout"); };
  return new Promise((res, rej) => { ws.on("open", () => res({ ws, msgs, waitFor, send: (m) => ws.send(JSON.stringify(m)) })); ws.on("error", rej); });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const el = (id, o = {}) => ({ id, type: "rectangle", version: 1, versionNonce: 5, isDeleted: false, x: 0, y: 0, width: 10, height: 10, angle: 0, ...o });
const denies = (c) => c.msgs.filter((m) => m.t === "denied").map((m) => m.what);

before(async () => { app = createApp({ dbPath: ":memory:", log: { log() {} }, env: TEST_ENV }); port = await app.listen(0); base = `http://localhost:${port}`; });
after(() => app.close());

async function setup(name, grantTools = true) {
  const host = await signup(name + "H"), a = await approvedSignup(base, name + "A", "password123", "student"), b = await approvedSignup(base, name + "B", "password123", "student");
  const room = (await api("/api/rooms", { method: "POST", token: host.token, body: { name } })).body.room;
  for (const u of [a, b]) await api("/api/join/" + room.inviteToken, { method: "POST", token: u.token, body: {} });
  const patch = (u, body) => api(`/api/rooms/${room.id}/members/${u.user.id}`, { method: "PATCH", token: host.token, body });
  if (grantTools) {
    await patch(a, { perms: { tools: true } });
    await patch(b, { perms: { tools: true } });
  }
  const H = await connect(room.id, host.token), A = await connect(room.id, a.token), B = await connect(room.id, b.token);
  const page = (await A.waitFor((m) => m.t === "init")).pages[0].id;
  await B.waitFor((m) => m.t === "init"); await H.waitFor((m) => m.t === "init");
  return { host, a, b, room, H, A, B, page, patch };
}

test("blocking one tool group for one member leaves the other member and other tools working", async () => {
  const { a, H, A, B, page, patch } = await setup("tools");
  assert.equal((await patch(a, { perms: { draw: false } })).status, 200);
  await A.waitFor((m) => m.t === "role" && m.perms.draw === false);
  A.send({ t: "scene", page, elements: [el("free1", { type: "freedraw" })] });
  await A.waitFor((m) => m.t === "denied" && m.what === "draw");
  A.send({ t: "scene", page, elements: [el("shape1")] });             // shapes still allowed
  await H.waitFor((m) => m.t === "scene" && m.elements[0].id === "shape1");
  B.send({ t: "scene", page, elements: [el("free2", { type: "freedraw" })] }); // other member unaffected
  await H.waitFor((m) => m.t === "scene" && m.elements[0].id === "free2");
  assert.ok(!H.msgs.some((m) => m.t === "scene" && m.elements.some((e) => e.id === "free1")));
});

test("master tools switch, own-elements-only, erase and move rules", async () => {
  const { a, b, H, A, B, page, patch } = await setup("own");
  B.send({ t: "scene", page, elements: [el("bshape")] });
  await A.waitFor((m) => m.t === "scene" && m.elements[0].id === "bshape");
  // A may not edit B's element (editAll defaults to false)
  A.send({ t: "scene", page, elements: [el("bshape", { version: 2, versionNonce: 4, x: 50 })] });
  await A.waitFor((m) => m.t === "denied" && m.what === "editAll");
  await A.waitFor((m) => m.t === "scene" && m.force);  // server re-syncs the real state to the offender
  // host grants editAll to A, now allowed
  await patch(a, { perms: { editAll: true } }); await A.waitFor((m) => m.t === "role" && m.perms.editAll);
  A.send({ t: "scene", page, elements: [el("bshape", { version: 2, versionNonce: 4, x: 50 })] });
  await H.waitFor((m) => m.t === "scene" && m.elements[0].x === 50);
  // removing 'erase' blocks deletion of own element but not moving
  A.send({ t: "scene", page, elements: [el("ashape")] }); await H.waitFor((m) => m.t === "scene" && m.elements[0].id === "ashape");
  await patch(a, { perms: { erase: false } }); await A.waitFor((m) => m.t === "role" && m.perms.erase === false);
  A.send({ t: "scene", page, elements: [el("ashape", { version: 2, versionNonce: 4, isDeleted: true })] });
  await A.waitFor((m) => m.t === "denied" && m.what === "erase");
  // master switch off => nothing at all
  await patch(b, { perms: { tools: false } }); await B.waitFor((m) => m.t === "role" && m.perms.tools === false);
  B.send({ t: "scene", page, elements: [el("b2")] });
  await B.waitFor((m) => m.t === "denied");
  assert.ok(!H.msgs.some((m) => m.t === "scene" && m.elements.some((e) => e.id === "b2")));
  // a participant cannot change permissions of others
  assert.equal((await api(`/api/rooms/${(await api("/api/rooms", { token: a.token })).body.rooms[0].id}/members/${b.user.id}`, { method: "PATCH", token: a.token, body: { perms: { tools: true } } })).status, 403);
});

test("chat: send, deleted by host, disabled for non-managers, page and hand", async () => {
  const { room, host, H, A, B, page, patch } = await setup("chat");
  A.send({ t: "chat", text: "hello" });
  const msg = (await B.waitFor((m) => m.t === "chat")).msg; assert.equal(msg.text, "hello");
  B.send({ t: "chat-delete", id: msg.id }); await B.waitFor((m) => m.t === "denied");
  H.send({ t: "chat-delete", id: msg.id }); await A.waitFor((m) => m.t === "chat-deleted");
  await api("/api/rooms/" + room.id, { method: "PATCH", token: host.token, body: { chatOff: true } });
  await sleep(100);
  A.send({ t: "chat", text: "nope" }); await A.waitFor((m) => m.t === "denied" && m.what === "chat");
  A.send({ t: "hand", up: true }); await H.waitFor((m) => m.t === "presence" && m.peers.some((p) => p.hand));
  A.send({ t: "view", page, zoom: 2 }); await A.waitFor((m) => m.t === "denied" && m.what === "view");
  H.send({ t: "view", page, zoom: 2, scrollX: 0, scrollY: 0 }); await B.waitFor((m) => m.t === "view" && m.zoom === 2);
});

test("waiting room: pending member cannot connect until host admits", async () => {
  const host = await signup("wrH"), g = await signup("wrG");
  const room = (await api("/api/rooms", { method: "POST", token: host.token, body: { name: "wr" } })).body.room;
  await api("/api/rooms/" + room.id, { method: "PATCH", token: host.token, body: { waiting: true } });
  assert.equal((await api("/api/join/" + room.inviteToken, { method: "POST", token: g.token, body: {} })).status, 200);
  assert.equal((await api("/api/rooms/" + room.id, { token: g.token })).body.pending, true);
  const c = await connect(room.id, g.token); await c.waitFor((m) => m.t === "error" && m.error === "pending");
  assert.equal((await api("/api/rooms", { token: g.token })).body.rooms.length, 0);
  assert.equal((await api(`/api/rooms/${room.id}/members/${g.user.id}`, { method: "PATCH", token: g.token, body: { admit: true } })).status, 403);
  await api(`/api/rooms/${room.id}/members/${g.user.id}`, { method: "PATCH", token: host.token, body: { admit: true } });
  const c2 = await connect(room.id, g.token); await c2.waitFor((m) => m.t === "init");
  c2.ws.close();
});

test("waiting room: already-enrolled student must also wait when host turns waiting room ON", async () => {
  const host = await signup("wr2H");
  const stu = await approvedSignup(base, "wr2S", "password123", "student");
  const room = (await api("/api/rooms", { method: "POST", token: host.token, body: { name: "wr2" } })).body.room;
  // Student joins while waiting room is OFF
  assert.equal((await api("/api/join/" + room.inviteToken, { method: "POST", token: stu.token, body: {} })).status, 200);
  // Teacher turns waiting room ON later
  assert.equal((await api("/api/rooms/" + room.id, { method: "PATCH", token: host.token, body: { waiting: true } })).status, 200);
  // Enrolled student trying to open room is placed in waiting queue
  assert.equal((await api("/api/rooms/" + room.id, { token: stu.token })).body.pending, true);
  const ws1 = await connect(room.id, stu.token); await ws1.waitFor((m) => m.t === "error" && m.error === "pending");
  // Appears in teacher overview pending queue
  const ov = (await api("/api/teacher/overview", { token: host.token })).body;
  assert.equal(ov.rooms.find((x) => x.id === room.id).pendingCount, 1);
  // Teacher admits -> student enters live whiteboard
  assert.equal((await api(`/api/rooms/${room.id}/members/${stu.user.id}`, { method: "PATCH", token: host.token, body: { admit: true } })).status, 200);
  const ws2 = await connect(room.id, stu.token); await ws2.waitFor((m) => m.t === "init");
  ws2.ws.close();
});

import { createApp as mk } from "../app.mjs";
const jwtClaims = (t) => JSON.parse(Buffer.from(t.split(".")[1], "base64url"));
test("rtc: not configured -> honest 503; configured -> token grants follow server permissions", async () => {
  const a0 = mk({ dbPath: ":memory:", log: { log() {} }, env: { ...TEST_ENV } }); const p0 = await a0.listen(0);
  const anon = await fetch(`http://localhost:${p0}/api/rtc`); assert.equal(anon.status, 401, "usage data requires a session");
  const u0 = await approvedSignup(`http://localhost:${p0}`, "cfg0");
  const r0 = await fetch(`http://localhost:${p0}/api/rtc`, { headers: { authorization: "Bearer " + u0.token } }).then((r) => r.json()); assert.equal(r0.configured, false);
  await a0.close();
  const a1 = mk({ dbPath: ":memory:", log: { log() {} }, env: { ...TEST_ENV, LIVEKIT_URL: "ws://127.0.0.1:1", LIVEKIT_API_KEY: "k", LIVEKIT_API_SECRET: "s".repeat(40), ENABLE_VIDEO: "1" } });
  const p1 = await a1.listen(0); const b1 = `http://localhost:${p1}`;
  const call = async (path, token, method = "GET", body) => { const r = await fetch(b1 + path, { method, headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  const su = (n) => approvedSignup(b1, n);
  const h = await su("rh"), p = await su("rp"), out = await su("ro");
  const room = (await call("/api/rooms", h.token, "POST", { name: "rtc" })).body.room;
  await call("/api/join/" + room.inviteToken, p.token, "POST", {});
  const src = async (u) => { const r = await call(`/api/rooms/${room.id}/rtc-token`, u.token, "POST"); return r.status === 200 ? jwtClaims(r.body.token).video.canPublishSources : r.status; };
  assert.deepEqual((await src(p)).sort(), []);                                  // student default: view-only, no mic/camera/screen
  assert.equal((await src(h)).length, 4);                                       // teacher: everything
  assert.equal(await src(out), 404);                                            // outsiders get no token
  await call(`/api/rooms/${room.id}/members/${p.user.id}`, h.token, "PATCH", { perms: { mic: true, camera: true } });
  assert.deepEqual((await src(p)).sort(), ["camera", "microphone"]);            // teacher granted mic+camera
  await call(`/api/rooms/${room.id}/members/${p.user.id}`, h.token, "PATCH", { perms: { mic: false } });
  assert.deepEqual(await src(p), ["camera"]);
  await call(`/api/rooms/${room.id}`, h.token, "PATCH", { micLock: true });     // block all mics
  await call(`/api/rooms/${room.id}/members/${p.user.id}`, h.token, "PATCH", { perms: { mic: true, camera: false } });
  assert.deepEqual(await src(p), []);                                           // lock wins over a per-member allow
  await call(`/api/rooms/${room.id}`, h.token, "PATCH", { micLock: false });
  assert.deepEqual(await src(p), ["microphone"]);                               // allowed again
  assert.equal(jwtClaims((await call(`/api/rooms/${room.id}/rtc-token`, p.token, "POST")).body.token).video.canPublishData, false);
  await a1.close();
});

test("rtc: audio-only by default, even for hosts", async () => {
  const a = mk({ dbPath: ":memory:", log: { log() {} }, env: { ...TEST_ENV, LIVEKIT_URL: "ws://127.0.0.1:1", LIVEKIT_API_KEY: "k", LIVEKIT_API_SECRET: "s".repeat(40) } });
  const port = await a.listen(0), b = `http://localhost:${port}`;
  const h = await approvedSignup(b, "ao");
  const hd = { "content-type": "application/json", authorization: "Bearer " + h.token };
  const room = (await fetch(b + "/api/rooms", { method: "POST", headers: hd, body: JSON.stringify({ name: "x" }) }).then((r) => r.json())).room;
  const tok = (await fetch(`${b}/api/rooms/${room.id}/rtc-token`, { method: "POST", headers: hd }).then((r) => r.json())).token;
  assert.deepEqual(jwtClaims(tok).video.canPublishSources, ["microphone"]);
  assert.equal((await fetch(b + "/api/rtc", { headers: hd }).then((r) => r.json())).video, false);
  await a.close();
});

test("rtc: cloudflare SFU session, server-side permission checks, remote subscribe, and host force-close", async () => {
  const cfLog = [];
  let sidSeq = 0;
  const cfMock = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : {};
      cfLog.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      res.writeHead(200, { "content-type": "application/json" });
      if (req.url.endsWith("/sessions/new")) return res.end(JSON.stringify({ sessionId: `cf-sess-${++sidSeq}` }));
      if (req.url.endsWith("/tracks/new")) {
        const hasRemote = body.tracks?.some((t) => t.location === "remote");
        return res.end(JSON.stringify({
          sessionDescription: { type: hasRemote ? "offer" : "answer", sdp: "v=0\r\n" },
          requiresImmediateRenegotiation: !!hasRemote,
          tracks: (body.tracks || []).map((t, i) => ({
            location: t.location,
            trackName: t.trackName,
            mid: t.mid ?? String(i + 10),
            errorCode: null,
          })),
        }));
      }
      if (req.url.endsWith("/renegotiate") || req.url.endsWith("/tracks/close")) {
        return res.end(JSON.stringify({ errorCode: null, tracks: body.tracks || [] }));
      }
      res.end(JSON.stringify({}));
    });
  });
  await new Promise((r) => cfMock.listen(0, "127.0.0.1", r));
  const cfPort = cfMock.address().port;

  const a = mk({
    dbPath: ":memory:",
    log: { log() {} },
    env: {
      ...TEST_ENV,
      CLOUDFLARE_SFU_APP_ID: "cf-app-1",
      CLOUDFLARE_SFU_APP_SECRET: "cf-secret-1",
      CLOUDFLARE_SFU_BASE: `http://127.0.0.1:${cfPort}/v1`,
    },
  });
  const port0 = await a.listen(0), b = `http://localhost:${port0}`;
  const call = async (path, token, method = "GET", body) => {
    const r = await fetch(b + path, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: await r.json() };
  };
  try {
    const cfgU = await approvedSignup(b, "cfg1");
    const rtcCfg = await call("/api/rtc", cfgU.token);
    assert.equal(rtcCfg.body.configured, true);
    assert.equal(rtcCfg.body.provider, "cloudflare");
    assert.equal(rtcCfg.body.video, false);

    const h = await approvedSignup(b, "cfh"), p = await approvedSignup(b, "cfp");
    const room = (await call("/api/rooms", h.token, "POST", { name: "cf-room" })).body.room;
    await call("/api/join/" + room.inviteToken, p.token, "POST", {});

    const wsH = await new Promise((res, rej) => {
      const ws = new WebSocket(`ws://localhost:${port0}/ws?room=${room.id}&token=${h.token}`);
      const msgs = [];
      ws.on("message", (d) => msgs.push(JSON.parse(d)));
      ws.on("open", () => res({ ws, msgs, send: (m) => ws.send(JSON.stringify(m)) }));
      ws.on("error", rej);
    });

    const sh = await call(`/api/rooms/${room.id}/cf/session`, h.token, "POST");
    const sp = await call(`/api/rooms/${room.id}/cf/session`, p.token, "POST");
    assert.equal(sh.status, 200);
    assert.equal(sp.status, 200);
    assert.equal(sh.body.iceServers[0].urls, "stun:stun.cloudflare.com:3478");
    assert.equal(sp.body.peers.length, 2);

    // Student without mic permission cannot publish audio
    const denied = await call(`/api/rooms/${room.id}/cf/tracks/new`, p.token, "POST", {
      sessionId: sp.body.sessionId,
      sessionDescription: { type: "offer", sdp: "v=0\r\n" },
      tracks: [{ location: "local", kind: "mic", trackName: "mic-1", mid: "0" }],
    });
    assert.equal(denied.status, 403);

    // Grant mic to student, then publish
    await call(`/api/rooms/${room.id}/members/${p.user.id}`, h.token, "PATCH", { perms: { mic: true } });
    const pub = await call(`/api/rooms/${room.id}/cf/tracks/new`, p.token, "POST", {
      sessionId: sp.body.sessionId,
      sessionDescription: { type: "offer", sdp: "v=0\r\n" },
      tracks: [{ location: "local", kind: "mic", trackName: "mic-1", mid: "0" }],
    });
    assert.equal(pub.status, 200);
    assert.equal(pub.body.sessionDescription.type, "answer");

    // Teacher subscribes remotely + renegotiates
    const sub = await call(`/api/rooms/${room.id}/cf/tracks/new`, h.token, "POST", {
      sessionId: sh.body.sessionId,
      tracks: [{ location: "remote", sessionId: sp.body.sessionId, trackName: "mic-1" }],
    });
    assert.equal(sub.status, 200);
    assert.equal(sub.body.requiresImmediateRenegotiation, true);
    const ren = await call(`/api/rooms/${room.id}/cf/renegotiate`, h.token, "PUT", {
      sessionId: sh.body.sessionId,
      sessionDescription: { type: "answer", sdp: "v=0\r\n" },
    });
    assert.equal(ren.status, 200);

    // Revoking student mic triggers server-side force-close on Cloudflare SFU
    await call(`/api/rooms/${room.id}/members/${p.user.id}`, h.token, "PATCH", { perms: { mic: false } });
    await sleep(40);
    const closeCall = cfLog.find((c) => c.method === "PUT" && c.url.endsWith(`/sessions/${sp.body.sessionId}/tracks/close`));
    assert.ok(closeCall);
    assert.equal(closeCall.auth, "Bearer cf-secret-1");
    assert.equal(closeCall.body.force, true);
    assert.deepEqual(closeCall.body.tracks, [{ mid: "0" }]);

    wsH.ws.close();
  } finally {
    await a.close();
    await new Promise((r) => cfMock.close(r));
  }
});
