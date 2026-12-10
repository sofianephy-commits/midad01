import http from "node:http";
import { gzipSync } from "node:zlib";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname, normalize } from "node:path";
import { WebSocketServer } from "ws";
import { config } from "./config.mjs";
import { openDb } from "./db.mjs";
import { rid, hashPassword, verifyPassword } from "./auth.mjs";
import { createRtc } from "./rtc.mjs";
import { can, canAssign, canCreateRooms, ROLES, perms as effPerms, PERM_KEYS, DRAW_KEYS, elementAllowed } from "./roles.mjs";

const MIME = { ".mjs": "text/javascript", ".wasm": "application/wasm", ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const gzCache = new Map();
const ALLOWED_IMG = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml"];

export function createApp({ dbPath, distDir = "./dist", log = console, env = process.env } = {}) {
  const rtc = createRtc(env);
  const db = openDb(dbPath);
  const q = {
    userByEmail: db.prepare("SELECT * FROM users WHERE email = ?"),
    userByName: db.prepare("SELECT id FROM users WHERE lower(name) = ? LIMIT 1"),
    userById: db.prepare("SELECT id,name FROM users WHERE id = ?"),
    insUser: db.prepare("INSERT INTO users (id,email,name,salt,hash,created_at,approved,is_admin) VALUES (?,?,?,?,?,?,?,?)"),
    adminMemberships: db.prepare("SELECT m.user_id,m.room_id,r.name AS room_name,r.owner_id,m.role,m.banned,m.pending,m.perms FROM members m JOIN rooms r ON r.id=m.room_id"),
    adminList: db.prepare("SELECT id,name,approved,is_admin,account_role,trial_expires_at,trial_max_rooms,trial_max_students,trial_duration_min,created_at FROM users ORDER BY approved ASC, created_at DESC"),
    userRow: db.prepare("SELECT * FROM users WHERE id = ?"),
    setName: db.prepare("UPDATE users SET name=?, email=? WHERE id=?"),
    setApproved: db.prepare("UPDATE users SET approved=? WHERE id=?"),
    setAccountRole: db.prepare("UPDATE users SET account_role=? WHERE id=?"),
    setTrialConfig: db.prepare("UPDATE users SET trial_expires_at=?, trial_max_rooms=?, trial_max_students=?, trial_duration_min=? WHERE id=?"),
    expiredTrials: db.prepare("SELECT id FROM users WHERE is_admin=0 AND account_role='trial' AND trial_expires_at IS NOT NULL AND trial_expires_at <= ?"),
    roomsOwnedBy: db.prepare("SELECT id FROM rooms WHERE owner_id=?"),
    countRoomsOwnedBy: db.prepare("SELECT COUNT(*) AS n FROM rooms WHERE owner_id=?"),
    countStudentsInRoom: db.prepare("SELECT COUNT(*) AS n FROM members WHERE room_id=? AND role NOT IN ('owner','supervisor') AND banned=0"),
    adminRoomsList: db.prepare("SELECT r.*, u.name AS owner_name, u.account_role AS owner_role, (SELECT COUNT(*) FROM members m WHERE m.room_id=r.id AND m.banned=0 AND m.pending=0 AND m.role NOT IN ('owner','supervisor')) AS student_count, (SELECT COUNT(*) FROM members m WHERE m.room_id=r.id AND m.pending=1) AS pending_count, (SELECT COUNT(*) FROM pages p WHERE p.room_id=r.id) AS page_count FROM rooms r JOIN users u ON u.id=r.owner_id ORDER BY r.created_at DESC"),
    teacherRoomsList: db.prepare("SELECT r.*, (SELECT COUNT(*) FROM pages p WHERE p.room_id=r.id) AS page_count FROM rooms r WHERE r.owner_id=? ORDER BY r.created_at DESC"),
    teacherRoomSessions: db.prepare("SELECT * FROM room_sessions WHERE teacher_id=? ORDER BY started_at DESC LIMIT 150"),
    insRoomSession: db.prepare("INSERT INTO room_sessions (id,room_id,room_name,teacher_id,teacher_name,started_at,teacher_joined_at,peak_students,unique_students) VALUES (?,?,?,?,?,?,?,?,?)"),
    updRoomSession: db.prepare("UPDATE room_sessions SET teacher_joined_at=?, peak_students=?, unique_students=? WHERE id=?"),
    endRoomSession: db.prepare("UPDATE room_sessions SET ended_at=? WHERE id=? AND ended_at IS NULL"),
    closeDanglingSessions: db.prepare("UPDATE room_sessions SET ended_at=? WHERE ended_at IS NULL"),
    adminRoomSessions: db.prepare("SELECT * FROM room_sessions ORDER BY started_at DESC LIMIT 150"),
    delTeacherSession: db.prepare("DELETE FROM room_sessions WHERE id=? AND teacher_id=? AND ended_at IS NOT NULL"),
    cleanTeacherShortSessions: db.prepare("DELETE FROM room_sessions WHERE teacher_id=? AND ended_at IS NOT NULL AND (ended_at - started_at) < 60000 AND peak_students = 0"),
    clearTeacherSessions: db.prepare("DELETE FROM room_sessions WHERE teacher_id=? AND ended_at IS NOT NULL"),
    setAdmin: db.prepare("UPDATE users SET is_admin=1, approved=1, account_role='admin' WHERE id=?"),
    delUser: db.prepare("DELETE FROM users WHERE id=?"),
    insSession: db.prepare("INSERT INTO sessions (token,user_id,expires_at) VALUES (?,?,?)"),
    sessionUser: db.prepare("SELECT u.id,u.name,u.is_admin,u.approved,u.account_role,u.trial_expires_at,u.trial_max_rooms,u.trial_max_students,u.trial_duration_min FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires_at>?"),
    delSession: db.prepare("DELETE FROM sessions WHERE token=?"),
    insReset: db.prepare("INSERT INTO resets (token,user_id,expires_at) VALUES (?,?,?)"),
    getReset: db.prepare("SELECT * FROM resets WHERE token=? AND expires_at>?"),
    delReset: db.prepare("DELETE FROM resets WHERE token=?"),
    setPw: db.prepare("UPDATE users SET salt=?, hash=? WHERE id=?"),
    userSessions: db.prepare("SELECT token FROM sessions WHERE user_id=? AND expires_at>?"),
    allSessions: db.prepare("SELECT token FROM sessions WHERE expires_at>?"),
    delUserSessions: db.prepare("DELETE FROM sessions WHERE user_id=?"),
    insRoom: db.prepare("INSERT INTO rooms (id,name,owner_id,invite_token,visibility,passcode,created_at) VALUES (?,?,?,?,?,?,?)"),
    roomById: db.prepare("SELECT * FROM rooms WHERE id=?"),
    roomByToken: db.prepare("SELECT * FROM rooms WHERE invite_token=?"),
    roomsForUser: db.prepare("SELECT r.id,r.name,r.owner_id,r.visibility,r.locked,r.created_at,m.role FROM rooms r JOIN members m ON m.room_id=r.id WHERE m.user_id=? AND m.banned=0 AND m.pending=0 ORDER BY r.created_at DESC"),
    updRoom: db.prepare("UPDATE rooms SET name=?, visibility=?, passcode=?, locked=?, waiting=?, chat_off=?, mic_lock=? WHERE id=?"),
    setRoomDuration: db.prepare("UPDATE rooms SET session_duration_min=? WHERE id=?"),
    setRoomWarn: db.prepare("UPDATE rooms SET session_warn_min=? WHERE id=?"),
    setPerms: db.prepare("UPDATE members SET perms=? WHERE room_id=? AND user_id=?"),
    setPending: db.prepare("UPDATE members SET pending=? WHERE room_id=? AND user_id=?"),
    pendingUserIdsInRoom: db.prepare("SELECT user_id FROM members WHERE room_id=? AND pending=1"),
    countUserMemberships: db.prepare("SELECT COUNT(*) AS n FROM members WHERE user_id=?"),
    admitAllPending: db.prepare("UPDATE members SET pending=0 WHERE room_id=? AND pending=1"),
    insMemberP: db.prepare("INSERT OR IGNORE INTO members (room_id,user_id,role,pending) VALUES (?,?,?,?)"),
    insChat: db.prepare("INSERT INTO chat (id,room_id,user_id,name,text,ts) VALUES (?,?,?,?,?,?)"),
    chatRows: db.prepare("SELECT id,user_id,name,text,ts FROM chat WHERE room_id=? ORDER BY ts DESC LIMIT 100"),
    chatById: db.prepare("SELECT * FROM chat WHERE id=? AND room_id=?"),
    delChat: db.prepare("DELETE FROM chat WHERE id=?"),
    delRoom: db.prepare("DELETE FROM rooms WHERE id=?"),
    rotateInvite: db.prepare("UPDATE rooms SET invite_token=? WHERE id=?"),
    insMember: db.prepare("INSERT OR IGNORE INTO members (room_id,user_id,role) VALUES (?,?,?)"),
    member: db.prepare("SELECT * FROM members WHERE room_id=? AND user_id=?"),
    setRole: db.prepare("UPDATE members SET role=? WHERE room_id=? AND user_id=?"),
    ban: db.prepare("UPDATE members SET banned=1 WHERE room_id=? AND user_id=?"),
    unbanMember: db.prepare("UPDATE members SET banned=0, pending=0 WHERE room_id=? AND user_id=?"),
    delMember: db.prepare("DELETE FROM members WHERE room_id=? AND user_id=?"),
    members: db.prepare("SELECT m.user_id,m.role,m.banned,m.pending,m.perms,u.name,u.approved AS user_approved FROM members m JOIN users u ON u.id=m.user_id WHERE m.room_id=?"),
    insPage: db.prepare("INSERT INTO pages (id,room_id,name,position,elements) VALUES (?,?,?,?,?)"),
    pages: db.prepare("SELECT id,name,position,elements FROM pages WHERE room_id=? ORDER BY position"),
    pageById: db.prepare("SELECT * FROM pages WHERE id=? AND room_id=?"),
    savePage: db.prepare("UPDATE pages SET elements=? WHERE id=?"),
    renPage: db.prepare("UPDATE pages SET name=? WHERE id=?"),
    delPage: db.prepare("DELETE FROM pages WHERE id=?"),
    setPos: db.prepare("UPDATE pages SET position=? WHERE id=?"),
    insFile: db.prepare("INSERT OR REPLACE INTO files (id,room_id,mime,data) VALUES (?,?,?,?)"),
    files: db.prepare("SELECT id,mime,data FROM files WHERE room_id=?"),
    allSettings: db.prepare("SELECT key,value FROM app_settings"),
    setSetting: db.prepare("INSERT OR REPLACE INTO app_settings (key,value) VALUES (?,?)"),
    getSetting: db.prepare("SELECT value FROM app_settings WHERE key=?"),
    delOtherUserSessions: db.prepare("DELETE FROM sessions WHERE user_id=? AND token!=?"),
    adminUsersList: db.prepare("SELECT id,name FROM users WHERE is_admin=1"),
    insMsg: db.prepare("INSERT INTO messages (id,sender_id,recipient_id,subject,body,created_at) VALUES (?,?,?,?,?,?)"),
    inboxMsgs: db.prepare("SELECT m.id,m.sender_id,m.recipient_id,m.subject,m.body,m.created_at,m.read_at,u.name AS other_name,u.is_admin AS other_admin,u.account_role AS other_role FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.recipient_id=? ORDER BY m.created_at DESC LIMIT 100"),
    sentMsgs: db.prepare("SELECT m.id,m.sender_id,m.recipient_id,m.subject,m.body,m.created_at,m.read_at,u.name AS other_name,u.is_admin AS other_admin,u.account_role AS other_role FROM messages m JOIN users u ON u.id=m.recipient_id WHERE m.sender_id=? ORDER BY m.created_at DESC LIMIT 100"),
    unreadMsgsCount: db.prepare("SELECT COUNT(*) AS n FROM messages WHERE recipient_id=? AND read_at IS NULL"),
    latestUnreadMsg: db.prepare("SELECT m.id,m.subject,m.created_at,u.name AS sender_name,u.is_admin AS sender_admin,u.account_role AS sender_role FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.recipient_id=? AND m.read_at IS NULL ORDER BY m.created_at DESC LIMIT 1"),
    markMsgRead: db.prepare("UPDATE messages SET read_at=? WHERE id=? AND recipient_id=? AND read_at IS NULL"),
    markAllMsgsRead: db.prepare("UPDATE messages SET read_at=? WHERE recipient_id=? AND read_at IS NULL"),
    delMsg: db.prepare("DELETE FROM messages WHERE id=? AND (sender_id=? OR recipient_id=?)"),
  };

  // ---------- helpers
  const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const readBody = (req) => new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on("data", (c) => { n += c.length; if (n > 1e6) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}); } catch { reject(new Error("bad json")); } });
  });
  const tokenOf = (req) => (req.headers.authorization || "").replace(/^Bearer /, "");
  const DEFAULT_SETTINGS = {
    trialMaxRooms: 1,
    trialMaxStudents: 5,
    trialDurationMin: 30,
    sessionDurationMin: 60,
    sessionWarnMin: 10,
  };
  const clampInt = (v, min, max, fallback) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
  };
  const getSettings = () => {
    const map = Object.fromEntries(q.allSettings.all().map((r) => [r.key, r.value]));
    return {
      trialMaxRooms: clampInt(map.trial_max_rooms, 1, 100, DEFAULT_SETTINGS.trialMaxRooms),
      trialMaxStudents: clampInt(map.trial_max_students, 1, 500, DEFAULT_SETTINGS.trialMaxStudents),
      trialDurationMin: clampInt(map.trial_duration_min, 1, 10080, DEFAULT_SETTINGS.trialDurationMin),
      sessionDurationMin: clampInt(map.session_duration_min, 5, 600, DEFAULT_SETTINGS.sessionDurationMin),
      sessionWarnMin: clampInt(map.session_warn_min, 1, 120, DEFAULT_SETTINGS.sessionWarnMin),
    };
  };
  const formatUser = (u) => {
    const role = u.is_admin ? "admin" : (u.account_role || "student");
    const out = { id: u.id, name: u.name, is_admin: !!u.is_admin, account_role: role };
    if (role === "trial") {
      const s = getSettings();
      out.trial = {
        expiresAt: u.trial_expires_at || null,
        maxRooms: u.trial_max_rooms || s.trialMaxRooms,
        maxStudents: u.trial_max_students || s.trialMaxStudents,
        durationMin: u.trial_duration_min || s.trialDurationMin,
      };
    }
    return out;
  };
  const live = new Map(); // roomId -> { pages: Map<id,{name,els:Map}>, clients:Set, dirty:Set, timer, sessionStartedAt }
  const roomGates = new Map(); // roomId -> { admitted: Set<userId>, waiting: Set<userId> }
  const gateOf = (roomId, create = false) => {
    let g = roomGates.get(roomId);
    if (!g && create) { g = { admitted: new Set(), waiting: new Set() }; roomGates.set(roomId, g); }
    return g;
  };
  const needsSessionWaiting = (r, mem) => {
    if (!r?.waiting || !mem || can(mem.role, "manage") || mem.banned) return false;
    if (mem.pending) return true;
    return !gateOf(r.id)?.admitted.has(mem.user_id);
  };
  const queueForWaiting = (r, u) => {
    const g = gateOf(r.id, true);
    if (!g.waiting.has(u.id)) {
      g.waiting.add(u.id);
      const st = live.get(r.id);
      if (st) for (const c of st.clients) if (can(c.role, "manage")) send(c, { t: "knock", name: u.name });
    }
  };
  q.closeDanglingSessions.run(Date.now());
  const closeSessionLog = (st) => {
    if (st?.sessionLogId) {
      q.endRoomSession.run(Date.now(), st.sessionLogId);
      st.sessionLogId = null;
    }
  };
  const seen = new Map(); const idleMs = () => config.sessionIdleSec * 1000;
  for (const r of q.allSessions.all(Date.now())) seen.set(r.token, Date.now() - idleMs() + config.restartGraceSec * 1000);
  const purgeExpiredTrials = () => {
    const now = Date.now();
    const expired = q.expiredTrials.all(now);
    if (!expired.length) return 0;
    for (const row of expired) {
      for (const rm of q.roomsOwnedBy.all(row.id)) {
        const st = live.get(rm.id);
        if (st) {
          closeSessionLog(st);
          broadcast(st, { t: "ended", reason: "trial_expired" });
          rtc.end(rm.id);
          for (const c of [...st.clients]) c.close(4003, "trial_expired");
          clearTimeout(st.timer);
          live.delete(rm.id);
        }
        q.delRoom.run(rm.id);
      }
      for (const st of live.values()) {
        for (const c of [...st.clients]) {
          if (c.user?.id === row.id) {
            send(c, { t: "ended", reason: "trial_expired" });
            c.close(4003, "trial_expired");
          }
        }
      }
      for (const srow of q.userSessions.all(row.id, 0)) seen.delete(srow.token);
      q.delUserSessions.run(row.id);
      q.delUser.run(row.id);
    }
    return expired.length;
  };
  const userOf = (token) => {
    purgeExpiredTrials();
    let u = token ? q.sessionUser.get(token, Date.now()) : null;
    if (u && !u.approved) u = null;
    if (u) {
      seen.set(token, Date.now());
      return formatUser(u);
    }
    return null;
  };
  const newSession = (uid) => { const t = rid(32); q.insSession.run(t, uid, Date.now() + config.sessionDays * 864e5); seen.set(t, Date.now()); return t; };
  const hasLiveSocket = (uid) => { for (const c of wss.clients) if (c.user?.id === uid && c.readyState === 1) return true; return false; };
  // Admin account: created on start from ADMIN_PASSWORD (env; never stored in the repo). An existing admin keeps the
  // password it has now (so a change made in the panel survives restarts).
  const nameKeyFor = (n) => "u:" + n.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  if (env.ADMIN_PASSWORD) {
    const nm = config.adminName, key = nameKeyFor(nm), ex = q.userByEmail.get(key);
    if (!ex) { const { salt, hash } = hashPassword(env.ADMIN_PASSWORD); const aid = rid(8); q.insUser.run(aid, key, nm, salt, hash, Date.now(), 1, 1); q.setAccountRole.run("admin", aid); log.log("[midad] admin account created"); }
    else if (!ex.is_admin || !ex.approved || ex.account_role !== "admin") q.setAdmin.run(ex.id);
  }
  // true if another device is currently using this account; otherwise clears its stale sessions
  const inUseElsewhere = (uid) => {
    const now = Date.now(), toks = q.userSessions.all(uid, now).map((r) => r.token);
    if (toks.some((t) => now - (seen.get(t) || 0) < idleMs()) || hasLiveSocket(uid)) return true;
    q.delUserSessions.run(uid); for (const t of toks) seen.delete(t); return false;
  };
  const roomTimerInfo = (r, st) => {
    const s = getSettings();
    const owner = q.userRow.get(r.owner_id);
    const isTrial = !!(owner && !owner.is_admin && owner.account_role === "trial" && owner.trial_expires_at);
    const now = Date.now();
    if (isTrial) {
      const durationMin = owner.trial_duration_min || s.trialDurationMin;
      const endsAt = owner.trial_expires_at;
      return { isTrial: true, startedAt: endsAt - durationMin * 60_000, endsAt, durationMin, warnMin: s.sessionWarnMin, serverNow: now };
    }
    const durationMin = r.session_duration_min || s.sessionDurationMin;
    const warnMin = r.session_warn_min || s.sessionWarnMin;
    const startedAt = st?.sessionStartedAt || now;
    const endsAt = startedAt + durationMin * 60_000;
    const paused = !!st?.pausedAt;
    const pausedRemMs = paused ? Math.max(0, endsAt - st.pausedAt) : null;
    return { isTrial: false, startedAt, endsAt, paused, pausedRemMs, durationMin, warnMin, serverNow: now };
  };
  const broadcastTimer = (roomId) => {
    const st = live.get(roomId); const r = st && q.roomById.get(roomId);
    if (st && r) broadcast(st, { t: "timer", timer: roomTimerInfo(r, st) });
  };
  const publicRoom = (r, role) => {
    const s = getSettings();
    const owner = q.userRow.get(r.owner_id);
    const isTrialRoom = !!(owner && !owner.is_admin && owner.account_role === "trial");
    return {
      id: r.id, name: r.name, visibility: r.visibility, locked: !!r.locked, waiting: !!r.waiting,
      chatOff: !!r.chat_off, micLock: !!r.mic_lock, role, hasPasscode: !!r.passcode,
      isTrialRoom,
      sessionDurationMin: isTrialRoom ? (owner.trial_duration_min || s.trialDurationMin) : (r.session_duration_min || s.sessionDurationMin),
      sessionWarnMin: isTrialRoom ? s.sessionWarnMin : (r.session_warn_min || s.sessionWarnMin),
      ...(isTrialRoom ? { maxStudents: owner.trial_max_students || s.trialMaxStudents } : {}),
      ...(can(role, "manage") ? { inviteToken: r.invite_token, passcode: r.passcode } : {}),
    };
  };
  const validEmail = (e) => typeof e === "string" && /^[^@\s]{1,64}@[^@\s]{1,255}$/.test(e);

  // ---------- live room state
  function loadRoom(roomId) {
    let st = live.get(roomId);
    if (st) return st;
    const started = Date.now();
    st = { pages: new Map(), clients: new Set(), dirty: new Set(), timer: null, sessionStartedAt: started, pausedAt: started, camTile: null };
    for (const p of q.pages.all(roomId)) {
      st.pages.set(p.id, { name: p.name, els: new Map(JSON.parse(p.elements).map((e) => [e.id, e])) });
    }
    if (!st.pages.size) { const id = rid(8); q.insPage.run(id, roomId, "1", 0, "[]"); st.pages.set(id, { name: "1", els: new Map() }); }
    live.set(roomId, st);
    return st;
  }
  function flush(roomId) {
    const st = live.get(roomId); if (!st) return;
    for (const pid of st.dirty) { const p = st.pages.get(pid); if (p) q.savePage.run(JSON.stringify([...p.els.values()]), pid); }
    st.dirty.clear(); st.timer = null;
  }
  const scheduleSave = (roomId, pid) => { const st = live.get(roomId); st.dirty.add(pid); if (!st.timer) st.timer = setTimeout(() => flush(roomId), 800); };
  const pageList = (st) => [...st.pages.entries()].map(([id, p]) => ({ id, name: p.name }));
  const send = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };
  const broadcast = (st, msg, except) => { const s = JSON.stringify(msg); for (const c of st.clients) if (c !== except && c.readyState === 1) c.send(s); };
  rtc.setPeersListener((roomId, peers) => { const st = live.get(roomId); if (st) broadcast(st, { t: "av-peers", peers }); });
  const presence = (st) => [...st.clients].filter((c) => !c.hidden).map((c) => ({ id: c.user.id, name: c.user.name, role: c.role, hand: !!c.hand }));
  const roleRank = (role) => (role === "owner" ? 0 : role === "supervisor" ? 1 : 2);
  const dedupPresence = (st) => {
    const m = new Map();
    for (const p of presence(st)) m.set(p.id, p);
    return [...m.values()].sort((a, b) => roleRank(a.role) - roleRank(b.role));
  };

  const newer = (inc, cur) => !cur || inc.version > cur.version || (inc.version === cur.version && inc.versionNonce < cur.versionNonce);

  // ---------- HTTP
  const routes = [];
  const route = (method, re, fn, auth = false) => routes.push({ method, re, fn, auth });

  // Accounts: name + password only (no email anywhere). The unique login key is "u:<name>", case-insensitive.
  const nameKey = (n) => "u:" + n.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  const admitMember = (roomId, userId) => {
    q.setPending.run(0, roomId, userId);
    const g = gateOf(roomId, true);
    g.waiting.delete(userId);
    g.admitted.add(userId);
    const tu = q.userRow.get(userId);
    if (tu && !tu.approved) q.setApproved.run(1, userId);
  };
  const denyPendingMember = (roomId, userId) => {
    const g = gateOf(roomId);
    g?.waiting.delete(userId);
    g?.admitted.delete(userId);
    const tu = q.userRow.get(userId);
    if (tu && !tu.approved && (q.countUserMemberships.get(userId)?.n || 0) <= 1) {
      q.delUser.run(userId);
    } else {
      q.ban.run(roomId, userId);
    }
  };
  route("POST", /^\/api\/auth\/signup$/, async (req, res) => {
    const { password, name, inviteToken, passcode } = await readBody(req);
    if (typeof name !== "string" || !name.trim() || name.length > 60) return json(res, 400, { error: "invalid_name" });
    if (typeof password !== "string" || password.length < 8) return json(res, 400, { error: "weak_password" });
    const key = nameKey(name);
    if (q.userByEmail.get(key)) return json(res, 409, { error: "name_taken" });

    let invRoom = null;
    if (typeof inviteToken === "string" && inviteToken.trim()) {
      purgeExpiredTrials();
      invRoom = q.roomByToken.get(inviteToken.trim());
      if (!invRoom) return json(res, 404, { error: "invalid_invite" });
      if (invRoom.locked) return json(res, 403, { error: "room_locked" });
      if (invRoom.passcode && passcode !== invRoom.passcode) return json(res, 403, { error: "bad_passcode" });
      const owner = q.userRow.get(invRoom.owner_id);
      if (owner && !owner.is_admin && owner.account_role === "trial") {
        const maxStudents = owner.trial_max_students || getSettings().trialMaxStudents;
        const curStudents = q.countStudentsInRoom.get(invRoom.id)?.n || 0;
        if (curStudents >= maxStudents) return json(res, 403, { error: "trial_student_limit", limit: maxStudents });
      }
      if (q.members.all(invRoom.id).length >= config.maxParticipants * 10) return json(res, 403, { error: "room_full" });
    }

    const id = rid(8); const { salt, hash } = hashPassword(password); const shown = name.trim().replace(/\s+/g, " ");
    q.insUser.run(id, key, shown, salt, hash, Date.now(), 0, 0);
    if (invRoom) {
      // Student registered via a room invite link: link directly to that room as pending for the room owner to approve
      q.insMemberP.run(invRoom.id, id, "participant", 1);
      const st = live.get(invRoom.id);
      if (st) for (const c of st.clients) if (can(c.role, "manage")) send(c, { t: "knock", name: shown });
      return json(res, 201, { pending: true, invitePending: true, roomName: invRoom.name, user: { id, name: shown } });
    }
    json(res, 201, { pending: true, user: { id, name: shown } }); // home page registration: awaits admin approval
  });
  route("POST", /^\/api\/auth\/login$/, async (req, res) => {
    purgeExpiredTrials();
    const { login, password } = await readBody(req);
    const u = typeof login === "string" && login.trim() && typeof password === "string" ? q.userByEmail.get(nameKey(login)) : null;
    if (!u || !verifyPassword(password, u.salt, u.hash)) return json(res, 401, { error: "bad_credentials" });
    if (!u.approved) return json(res, 403, { error: "pending_approval" });
    if (!u.is_admin && inUseElsewhere(u.id)) return json(res, 409, { error: "account_in_use" }); // admin is exempt from single-device
    json(res, 200, { token: newSession(u.id), user: formatUser(u) });
  });
  // ---- admin panel API (admin only)
  const mergePerms = (curObj, pOver) => {
    const cur = { ...(curObj || {}) };
    const keys = Object.keys(pOver).filter((k) => PERM_KEYS.includes(k) && typeof pOver[k] === "boolean");
    for (const k of keys) cur[k] = pOver[k];
    // Turning master tools OFF clears all drawing sub-tools so switches stay consistent
    if (pOver.tools === false) {
      for (const dk of DRAW_KEYS) cur[dk] = false;
    } else if (pOver.tools === true && keys.length === 1) {
      // Flipping master tools ON alone enables standard student drawing kit
      for (const dk of ["draw", "erase", "text", "shapes", "move"]) cur[dk] = true;
    } else if (DRAW_KEYS.some((dk) => pOver[dk] === true) && pOver.tools !== false) {
      // Enabling any drawing tool automatically enables master tools
      cur.tools = true;
    }
    return cur;
  };
  const adminOnly = (fn) => async (req, res, u, m) => (u.is_admin ? fn(req, res, u, m) : json(res, 403, { error: "admin_only" }));
  route("GET", /^\/api\/admin\/settings$/, adminOnly(async (req, res) => {
    json(res, 200, { settings: getSettings() });
  }), true);
  route("PATCH", /^\/api\/admin\/settings$/, adminOnly(async (req, res) => {
    const b = await readBody(req);
    const cur = getSettings();
    const next = {
      trialMaxRooms: b.trialMaxRooms !== undefined ? clampInt(b.trialMaxRooms, 1, 100, cur.trialMaxRooms) : cur.trialMaxRooms,
      trialMaxStudents: b.trialMaxStudents !== undefined ? clampInt(b.trialMaxStudents, 1, 500, cur.trialMaxStudents) : cur.trialMaxStudents,
      trialDurationMin: b.trialDurationMin !== undefined ? clampInt(b.trialDurationMin, 1, 10080, cur.trialDurationMin) : cur.trialDurationMin,
      sessionDurationMin: b.sessionDurationMin !== undefined ? clampInt(b.sessionDurationMin, 5, 600, cur.sessionDurationMin) : cur.sessionDurationMin,
      sessionWarnMin: b.sessionWarnMin !== undefined ? clampInt(b.sessionWarnMin, 1, 120, cur.sessionWarnMin) : cur.sessionWarnMin,
    };
    q.setSetting.run("trial_max_rooms", String(next.trialMaxRooms));
    q.setSetting.run("trial_max_students", String(next.trialMaxStudents));
    q.setSetting.run("trial_duration_min", String(next.trialDurationMin));
    q.setSetting.run("session_duration_min", String(next.sessionDurationMin));
    q.setSetting.run("session_warn_min", String(next.sessionWarnMin));
    for (const ridKey of live.keys()) broadcastTimer(ridKey);
    json(res, 200, { settings: next });
  }), true);
  route("GET", /^\/api\/admin\/users$/, adminOnly(async (req, res) => {
    purgeExpiredTrials();
    const settings = getSettings();
    const byUser = new Map();
    for (const m of q.adminMemberships.all()) {
      let ov = {}; try { ov = JSON.parse(m.perms || "{}"); } catch {}
      const list = byUser.get(m.user_id) || []; list.push({ roomId: m.room_id, roomName: m.room_name, ownerId: m.owner_id, role: m.role, banned: !!m.banned, pending: !!m.pending, perms: effPerms(m.role, ov), overridden: Object.keys(ov).length > 0 });
      byUser.set(m.user_id, list);
    }
    const adminIdSet = new Set(q.adminUsersList.all().map((a) => a.id));
    const users = q.adminList.all().map((x) => {
      const accRole = x.is_admin ? "admin" : (x.account_role || "student");
      const userRooms = byUser.get(x.id) || [];
      return {
        id: x.id,
        name: x.name,
        approved: !!x.approved,
        isAdmin: !!x.is_admin,
        accountRole: accRole,
        ...(accRole === "trial" ? {
          trial: {
            expiresAt: x.trial_expires_at || null,
            maxRooms: x.trial_max_rooms || settings.trialMaxRooms,
            maxStudents: x.trial_max_students || settings.trialMaxStudents,
            durationMin: x.trial_duration_min || settings.trialDurationMin,
          },
        } : {}),
        createdAt: x.created_at,
        rooms: userRooms,
        inviteRoom: !x.approved ? (userRooms.find((rm) => rm.pending && adminIdSet.has(rm.ownerId)) || null) : null,
      };
    }).filter((u) => {
      // Unapproved signups created through a teacher's invite link belong exclusively to that teacher's approval queue
      if (!u.approved && !u.isAdmin && u.rooms.length > 0 && !u.rooms.some((rm) => adminIdSet.has(rm.ownerId))) {
        return false;
      }
      return true;
    });
    json(res, 200, { users, roles: ROLES, keys: PERM_KEYS, settings });
  }), true);
  route("PATCH", /^\/api\/admin\/users\/([\w-]+)$/, adminOnly(async (req, res, me, m) => {
    const tgt = q.userRow.get(m[1]); if (!tgt) return json(res, 404, { error: "not_found" });
    const { name, password, approved, accountRole, trialMaxRooms, trialMaxStudents, trialDurationMin } = await readBody(req);
    if (password !== undefined) {
      if (typeof password !== "string" || password.length < 8) return json(res, 400, { error: "weak_password" });
      const { salt, hash } = hashPassword(password); q.setPw.run(salt, hash, tgt.id); q.delUserSessions.run(tgt.id);
    }
    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim() || name.length > 60) return json(res, 400, { error: "invalid_name" });
      const key = nameKey(name), other = q.userByEmail.get(key);
      if (other && other.id !== tgt.id) return json(res, 409, { error: "name_taken" });
      q.setName.run(name.trim().replace(/\s+/g, " "), key, tgt.id);
    }
    const effectiveRole = accountRole !== undefined ? accountRole : tgt.account_role;
    if (accountRole !== undefined) {
      if (tgt.is_admin) return json(res, 400, { error: "cannot_change_admin" });
      if (!["teacher", "trial", "student"].includes(accountRole)) return json(res, 400, { error: "invalid_role" });
      q.setAccountRole.run(accountRole, tgt.id);
      if (accountRole !== "trial") {
        q.setTrialConfig.run(null, null, null, null, tgt.id);
      }
    }
    if (!tgt.is_admin && effectiveRole === "trial" && (accountRole === "trial" || trialMaxRooms !== undefined || trialMaxStudents !== undefined || trialDurationMin !== undefined)) {
      const s = getSettings();
      const dur = trialDurationMin !== undefined
        ? clampInt(trialDurationMin, 1, 10080, s.trialDurationMin)
        : (tgt.trial_duration_min || s.trialDurationMin);
      const needsNewExpiry = (tgt.account_role !== "trial") || !tgt.trial_expires_at || trialDurationMin !== undefined;
      const exp = needsNewExpiry ? Date.now() + dur * 60_000 : tgt.trial_expires_at;
      const maxR = trialMaxRooms !== undefined ? clampInt(trialMaxRooms, 1, 100, s.trialMaxRooms) : (tgt.trial_max_rooms || s.trialMaxRooms);
      const maxS = trialMaxStudents !== undefined ? clampInt(trialMaxStudents, 1, 500, s.trialMaxStudents) : (tgt.trial_max_students || s.trialMaxStudents);
      q.setTrialConfig.run(exp, maxR, maxS, dur, tgt.id);
      for (const rm of q.roomsOwnedBy.all(tgt.id)) broadcastTimer(rm.id);
    }
    if (approved !== undefined) {
      if (tgt.is_admin && !approved) return json(res, 400, { error: "cannot_change_admin" });
      q.setApproved.run(approved ? 1 : 0, tgt.id); if (!approved) q.delUserSessions.run(tgt.id);
    }
    json(res, 200, { ok: true });
  }), true);
  function applyRoomPatch(r, b) {
    const name = typeof b.name === "string" && b.name.trim() ? b.name.trim().slice(0, 80) : r.name;
    const visibility = ["private", "public"].includes(b.visibility) ? b.visibility : r.visibility;
    const passcode = "passcode" in b ? (b.passcode ? String(b.passcode).slice(0, 40) : null) : r.passcode;
    const locked = "locked" in b ? (b.locked ? 1 : 0) : r.locked;
    const waiting = "waiting" in b ? (b.waiting ? 1 : 0) : r.waiting;
    const chatOff = "chatOff" in b ? (b.chatOff ? 1 : 0) : r.chat_off;
    const micLock = "micLock" in b ? (b.micLock ? 1 : 0) : r.mic_lock;
    q.updRoom.run(name, visibility, passcode, locked, waiting, chatOff, micLock, r.id);
    if (b.rotateInvite) q.rotateInvite.run(rid(18), r.id);
    const owner = q.userRow.get(r.owner_id);
    const isTrialRoom = !!(owner && !owner.is_admin && owner.account_role === "trial");
    let timerChanged = false;
    if (!isTrialRoom) {
      if (b.sessionDurationMin !== undefined) {
        q.setRoomDuration.run(clampInt(b.sessionDurationMin, 5, 600, getSettings().sessionDurationMin), r.id);
        timerChanged = true;
      }
      if (b.sessionWarnMin !== undefined) {
        q.setRoomWarn.run(clampInt(b.sessionWarnMin, 1, 120, getSettings().sessionWarnMin), r.id);
        timerChanged = true;
      }
      if (b.resetTimer) {
        const st0 = loadRoom(r.id);
        const now = Date.now();
        st0.sessionStartedAt = now;
        st0.pausedAt = now;
        timerChanged = true;
      }
      if (typeof b.pauseTimer === "boolean") {
        const st0 = loadRoom(r.id);
        const now = Date.now();
        if (b.pauseTimer && !st0.pausedAt) {
          st0.pausedAt = now;
          timerChanged = true;
        } else if (!b.pauseTimer && st0.pausedAt) {
          st0.sessionStartedAt += now - st0.pausedAt;
          st0.pausedAt = null;
          timerChanged = true;
        }
      }
      if (b.extendMin !== undefined) {
        const curDur = q.roomById.get(r.id)?.session_duration_min || getSettings().sessionDurationMin;
        q.setRoomDuration.run(clampInt(curDur + Number(b.extendMin || 15), 5, 600, curDur), r.id);
        timerChanged = true;
      }
    }
    const st = live.get(r.id);
    if (!r.waiting && waiting) {
      const g = gateOf(r.id, true);
      g.admitted.clear();
      g.waiting.clear();
      if (st) {
        const managerPresent = [...st.clients].some((c) => can(c.role, "manage"));
        for (const c of [...st.clients]) {
          if (can(c.role, "manage")) continue;
          if (managerPresent) {
            g.admitted.add(c.user.id);
          } else {
            g.waiting.add(c.user.id);
            c.close(4004, "pending");
          }
        }
      }
    } else if (r.waiting && !waiting) {
      const g = gateOf(r.id);
      if (g) {
        for (const uid of [...g.waiting]) {
          const m = q.member.get(r.id, uid);
          if (m && !m.pending && !m.banned) {
            g.waiting.delete(uid);
            g.admitted.add(uid);
          }
        }
      }
    }
    if (st) {
      if (name !== r.name || locked !== r.locked || chatOff !== r.chat_off || micLock !== r.mic_lock) {
        broadcast(st, { t: "room", name, locked: !!locked, chatOff: !!chatOff, micLock: !!micLock });
      }
      if (timerChanged) broadcastTimer(r.id);
      for (const c of st.clients) {
        const nextPerms = livePerms(c);
        if (JSON.stringify(c.perms) !== JSON.stringify(nextPerms)) {
          c.perms = nextPerms;
          rtc.sync(r.id, c.user.id, c.perms);
          send(c, { t: "role", role: c.role, perms: c.perms });
        }
      }
      if (b.micLock && rtc.provider === "cloudflare") {
        for (const ap of rtc.cfPeers(r.id)) {
          const mm = q.member.get(r.id, ap.userId);
          if (!mm) continue;
          const mp = effPerms(mm.role, JSON.parse(mm.perms || "{}"));
          if (!mp.manage) mp.mic = false;
          rtc.sync(r.id, ap.userId, mp);
        }
      }
      if (b.muteAll) for (const c of st.clients) if (!c.perms.manage && c.role !== "supervisor") { rtc.muteUser(r.id, c.user.id); send(c, { t: "muted-by-host" }); }
    }
    return q.roomById.get(r.id);
  }
  function destroyRoomById(roomId) {
    const st = live.get(roomId);
    if (st) { closeSessionLog(st); broadcast(st, { t: "ended", reason: "deleted" }); for (const c of st.clients) c.close(4003, "deleted"); clearTimeout(st.timer); live.delete(roomId); }
    q.delRoom.run(roomId);
  }
  route("PATCH", /^\/api\/admin\/rooms\/([\w-]+)\/members\/([\w-]+)$/, adminOnly(async (req, res, me, m) => {
    const target = q.member.get(m[1], m[2]); if (!target) return json(res, 404, { error: "not_found" });
    if (target.role === "owner" || target.role === "supervisor") return json(res, 400, { error: "cannot_change_owner" });
    const { role, perms: pOver } = await readBody(req);
    if (role !== undefined) {
      if (!["participant", "viewer"].includes(role)) return json(res, 400, { error: "invalid_role" });
      q.setRole.run("participant", m[1], m[2]); target.role = "participant";
    }
    if (pOver && typeof pOver === "object") {
      const next = mergePerms(JSON.parse(target.perms || "{}"), pOver);
      q.setPerms.run(JSON.stringify(next), m[1], m[2]);
    }
    applyRole(m[1], m[2], target.role);
    json(res, 200, { ok: true });
  }), true);
  route("POST", /^\/api\/admin\/rooms\/([\w-]+)\/members$/, adminOnly(async (req, res, me, m) => {
    const r = q.roomById.get(m[1]); if (!r) return json(res, 404, { error: "not_found" });
    const { userId } = await readBody(req);
    const tgt = typeof userId === "string" ? q.userRow.get(userId) : null;
    if (!tgt) return json(res, 404, { error: "user_not_found" });
    if (q.member.get(r.id, tgt.id)) return json(res, 200, { added: false });
    q.insMember.run(r.id, tgt.id, "participant");
    json(res, 200, { added: true });
  }), true);
  route("GET", /^\/api\/admin\/rooms$/, adminOnly(async (req, res) => {
    purgeExpiredTrials();
    const s = getSettings();
    const rooms = q.adminRoomsList.all().map((r) => {
      const st = live.get(r.id);
      const peers = st ? dedupPresence(st) : [];
      return {
        id: r.id,
        name: r.name,
        ownerId: r.owner_id,
        ownerName: r.owner_name,
        ownerRole: r.owner_role,
        locked: !!r.locked,
        waiting: !!r.waiting,
        chatOff: !!r.chat_off,
        micLock: !!r.mic_lock,
        hasPasscode: !!r.passcode,
        createdAt: r.created_at,
        studentCount: r.student_count,
        pendingCount: r.pending_count,
        pageCount: r.page_count,
        onlineCount: peers.length,
        teacherOnline: peers.some((p) => p.id === r.owner_id),
        isActiveNow: peers.length > 0,
        sessionDurationMin: r.session_duration_min || s.sessionDurationMin,
      };
    });
    json(res, 200, { rooms });
  }), true);
  route("POST", /^\/api\/admin\/rooms\/([\w-]+)\/supervise$/, adminOnly(async (req, res, me, m) => {
    const r = q.roomById.get(m[1]); if (!r) return json(res, 404, { error: "not_found" });
    const existing = q.member.get(r.id, me.id);
    if (!existing) {
      q.insMember.run(r.id, me.id, "supervisor");
    } else if (existing.role !== "owner" && existing.role !== "supervisor") {
      q.setRole.run("supervisor", r.id, me.id);
      q.setPending.run(0, r.id, me.id);
    }
    json(res, 200, { roomId: r.id, role: existing?.role === "owner" ? "owner" : "supervisor" });
  }), true);
  route("GET", /^\/api\/admin\/rooms\/([\w-]+)$/, adminOnly(async (req, res, me, m) => {
    const r = q.roomById.get(m[1]); if (!r) return json(res, 404, { error: "not_found" });
    json(res, 200, { room: publicRoom(r, "owner") });
  }), true);
  route("PATCH", /^\/api\/admin\/rooms\/([\w-]+)$/, adminOnly(async (req, res, me, m) => {
    const r = q.roomById.get(m[1]); if (!r) return json(res, 404, { error: "not_found" });
    const updated = applyRoomPatch(r, await readBody(req));
    json(res, 200, { room: publicRoom(updated, "owner") });
  }), true);
  route("DELETE", /^\/api\/admin\/rooms\/([\w-]+)$/, adminOnly(async (req, res, me, m) => {
    const r = q.roomById.get(m[1]); if (!r) return json(res, 404, { error: "not_found" });
    destroyRoomById(r.id); json(res, 200, { ok: true });
  }), true);
  const mapSessionRow = (row, now = Date.now()) => {
    let students = [];
    try { students = JSON.parse(row.unique_students || "[]"); } catch {}
    const endedAt = row.ended_at || null;
    return {
      id: row.id,
      roomId: row.room_id,
      roomName: row.room_name,
      teacherId: row.teacher_id,
      teacherName: row.teacher_name,
      startedAt: row.started_at,
      endedAt,
      active: endedAt === null,
      durationMs: Math.max(0, (endedAt || now) - row.started_at),
      teacherJoined: !!row.teacher_joined_at,
      teacherJoinedAt: row.teacher_joined_at || null,
      peakStudents: row.peak_students,
      studentCount: students.length,
      students,
    };
  };
  route("GET", /^\/api\/admin\/reports$/, adminOnly(async (req, res) => {
    const now = Date.now();
    const sessions = q.adminRoomSessions.all().map((row) => mapSessionRow(row, now));
    const allUsers = q.adminList.all();
    const roomCounts = new Map();
    const activeTeachers = new Set();
    const teacherOnlineSet = new Set();
    for (const r of q.adminRoomsList.all()) {
      roomCounts.set(r.owner_id, (roomCounts.get(r.owner_id) || 0) + 1);
      const st = live.get(r.id);
      if (st && st.clients.size > 0) {
        activeTeachers.add(r.owner_id);
        for (const c of st.clients) if (c.user?.id === r.owner_id) teacherOnlineSet.add(r.owner_id);
      }
    }
    const summaryMap = new Map();
    for (const u of allUsers) {
      if (!u.is_admin && (u.account_role === "teacher" || u.account_role === "trial")) {
        summaryMap.set(u.id, {
          id: u.id,
          name: u.name,
          accountRole: u.account_role,
          roomCount: roomCounts.get(u.id) || 0,
          sessionCount: 0,
          attendedSessions: 0,
          totalDurationMs: 0,
          lastActivityAt: teacherOnlineSet.has(u.id) ? now : null,
          activeNow: activeTeachers.has(u.id),
          onlineNow: teacherOnlineSet.has(u.id),
        });
      }
    }
    for (const s of sessions) {
      let entry = summaryMap.get(s.teacherId);
      if (!entry) {
        entry = {
          id: s.teacherId, name: s.teacherName, accountRole: "teacher",
          roomCount: roomCounts.get(s.teacherId) || 0, sessionCount: 0, attendedSessions: 0,
          totalDurationMs: 0, lastActivityAt: teacherOnlineSet.has(s.teacherId) ? now : null,
          activeNow: activeTeachers.has(s.teacherId), onlineNow: teacherOnlineSet.has(s.teacherId),
        };
        summaryMap.set(s.teacherId, entry);
      }
      entry.sessionCount += 1;
      if (s.teacherJoined) {
        entry.attendedSessions += 1;
        const activityTs = s.endedAt || s.teacherJoinedAt || s.startedAt;
        if (activityTs && (!entry.lastActivityAt || activityTs > entry.lastActivityAt)) {
          entry.lastActivityAt = activityTs;
        }
      }
      entry.totalDurationMs += s.durationMs;
      if (entry.onlineNow) entry.lastActivityAt = now;
    }
    json(res, 200, { sessions, teacherSummary: [...summaryMap.values()] });
  }), true);
  route("DELETE", /^\/api\/admin\/users\/([\w-]+)$/, adminOnly(async (req, res, me, m) => {
    const tgt = q.userRow.get(m[1]); if (!tgt) return json(res, 404, { error: "not_found" });
    if (tgt.is_admin) return json(res, 400, { error: "cannot_change_admin" });
    q.delUserSessions.run(tgt.id); q.delUser.run(tgt.id); json(res, 200, { ok: true });
  }), true);
  const msgUnreadSummary = (uid) => {
    const unreadCount = q.unreadMsgsCount.get(uid)?.n || 0;
    const latest = unreadCount > 0 ? q.latestUnreadMsg.get(uid) : null;
    return {
      unreadCount,
      latestUnread: latest ? {
        id: latest.id,
        subject: latest.subject,
        createdAt: latest.created_at,
        senderName: latest.sender_name,
        senderRole: latest.sender_admin ? "admin" : (latest.sender_role || "student"),
      } : null,
    };
  };
  const mapMsgRow = (r) => ({
    id: r.id,
    senderId: r.sender_id,
    recipientId: r.recipient_id,
    subject: r.subject,
    body: r.body,
    createdAt: r.created_at,
    readAt: r.read_at || null,
    otherName: r.other_name,
    otherRole: r.other_admin ? "admin" : (r.other_role || "student"),
  });
  route("POST", /^\/api\/auth\/heartbeat$/, async (req, res, u) => json(res, 200, { ok: true, ...msgUnreadSummary(u.id) }), true);
  route("POST", /^\/api\/auth\/logout$/, async (req, res) => { q.delSession.run(tokenOf(req)); seen.delete(tokenOf(req)); json(res, 200, { ok: true }); });
  route("GET", /^\/api\/me$/, async (req, res, u) => json(res, 200, { user: u, ...msgUnreadSummary(u.id) }), true);
  route("PATCH", /^\/api\/me$/, async (req, res, u) => {
    const { name, currentPassword, newPassword } = await readBody(req);
    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim() || name.length > 60) return json(res, 400, { error: "invalid_name" });
      const clean = name.trim().replace(/\s+/g, " ");
      const key = nameKey(clean), other = q.userByEmail.get(key);
      if (other && other.id !== u.id) return json(res, 409, { error: "name_taken" });
      q.setName.run(clean, key, u.id);
    }
    if (newPassword !== undefined && newPassword !== "") {
      const row = q.userRow.get(u.id);
      if (typeof currentPassword !== "string" || !verifyPassword(currentPassword, row.salt, row.hash)) {
        return json(res, 401, { error: "bad_current_password" });
      }
      if (typeof newPassword !== "string" || newPassword.length < 8) return json(res, 400, { error: "weak_password" });
      const { salt, hash } = hashPassword(newPassword);
      q.setPw.run(salt, hash, u.id);
      const curTok = tokenOf(req);
      for (const srow of q.userSessions.all(u.id, 0)) if (srow.token !== curTok) seen.delete(srow.token);
      q.delOtherUserSessions.run(u.id, curTok);
    }
    json(res, 200, { user: formatUser(q.userRow.get(u.id)) });
  }, true);
  route("GET", /^\/api\/messages\/contacts$/, async (req, res, u) => {
    const contacts = [];
    const add = (id, name, role) => { if (id && id !== u.id && !contacts.some((c) => c.id === id)) contacts.push({ id, name, role }); };
    if (!u.is_admin) {
      // Students and teachers contact only the Admin directly
      for (const a of q.adminUsersList.all()) add(a.id, a.name, "admin");
    } else {
      for (const x of q.adminList.all()) if (!x.is_admin && x.approved) add(x.id, x.name, x.account_role || "student");
    }
    json(res, 200, { contacts });
  }, true);
  route("GET", /^\/api\/messages\/unread$/, async (req, res, u) => json(res, 200, msgUnreadSummary(u.id)), true);
  route("GET", /^\/api\/messages$/, async (req, res, u) => {
    json(res, 200, {
      inbox: q.inboxMsgs.all(u.id).map(mapMsgRow),
      sent: q.sentMsgs.all(u.id).map(mapMsgRow),
      unreadCount: q.unreadMsgsCount.get(u.id)?.n || 0,
    });
  }, true);
  route("POST", /^\/api\/messages$/, async (req, res, u) => {
    const { recipientId, subject = "", body } = await readBody(req);
    const cleanBody = typeof body === "string" ? body.trim().slice(0, 2000) : "";
    const cleanSubj = typeof subject === "string" ? subject.trim().slice(0, 120) : "";
    if (!cleanBody) return json(res, 400, { error: "empty_message" });
    const rec = typeof recipientId === "string" ? q.userRow.get(recipientId) : null;
    if (!rec || rec.id === u.id || (!rec.approved && !rec.is_admin)) return json(res, 404, { error: "not_found" });
    if (!u.is_admin && !rec.is_admin) return json(res, 403, { error: "forbidden" });
    const id = rid(10), ts = Date.now();
    q.insMsg.run(id, u.id, rec.id, cleanSubj, cleanBody, ts);
    json(res, 201, {
      message: {
        id, senderId: u.id, recipientId: rec.id, subject: cleanSubj, body: cleanBody,
        createdAt: ts, readAt: null, otherName: rec.name, otherRole: rec.is_admin ? "admin" : (rec.account_role || "student"),
      },
    });
  }, true);
  route("POST", /^\/api\/messages\/read$/, async (req, res, u) => {
    const { id } = await readBody(req);
    const ts = Date.now();
    if (typeof id === "string" && id) q.markMsgRead.run(ts, id, u.id);
    else q.markAllMsgsRead.run(ts, u.id);
    json(res, 200, { ok: true, unreadCount: q.unreadMsgsCount.get(u.id)?.n || 0 });
  }, true);
  route("DELETE", /^\/api\/messages\/([\w-]+)$/, async (req, res, u, m) => {
    q.delMsg.run(m[1], u.id, u.id);
    json(res, 200, { ok: true });
  }, true);
  route("GET", /^\/api\/rooms$/, async (req, res, u) => json(res, 200, { rooms: q.roomsForUser.all(u.id).map((r) => ({ ...r, locked: !!r.locked })) }), true);
  route("POST", /^\/api\/rooms$/, async (req, res, u) => {
    if (!canCreateRooms(u.account_role, u.is_admin)) return json(res, 403, { error: "teacher_only" });
    if (u.account_role === "trial") {
      const limit = u.trial?.maxRooms || getSettings().trialMaxRooms;
      const owned = q.countRoomsOwnedBy.get(u.id)?.n || 0;
      if (owned >= limit) return json(res, 403, { error: "trial_room_limit", limit });
    }
    const { name, visibility = "private", passcode = null, waiting, locked, chatOff, micLock, sessionDurationMin, sessionWarnMin } = await readBody(req);
    if (typeof name !== "string" || !name.trim() || name.length > 80) return json(res, 400, { error: "invalid_name" });
    if (!["private", "public"].includes(visibility)) return json(res, 400, { error: "invalid_visibility" });
    const id = rid(8);
    q.insRoom.run(id, name.trim(), u.id, rid(18), visibility, passcode ? String(passcode).slice(0, 40) : null, Date.now());
    q.insMember.run(id, u.id, "owner");
    if (waiting !== undefined || locked !== undefined || chatOff !== undefined || micLock !== undefined || sessionDurationMin !== undefined || sessionWarnMin !== undefined) {
      applyRoomPatch(q.roomById.get(id), { waiting, locked, chatOff, micLock, sessionDurationMin, sessionWarnMin });
    }
    loadRoom(id);
    json(res, 201, { room: publicRoom(q.roomById.get(id), "owner") });
  }, true);
  route("GET", /^\/api\/teacher\/overview$/, async (req, res, u) => {
    if (!canCreateRooms(u.account_role, u.is_admin)) return json(res, 403, { error: "teacher_only" });
    purgeExpiredTrials();
    const s = getSettings();
    const now = Date.now();
    const rooms = q.teacherRoomsList.all(u.id).map((r) => {
      const st = live.get(r.id);
      const peers = st ? dedupPresence(st) : [];
      const onlineIds = new Set(peers.map((p) => p.id));
      const g = gateOf(r.id);
      const members = q.members.all(r.id)
        .filter((x) => x.user_id !== u.id && x.role !== "supervisor")
        .map((x) => ({
          userId: x.user_id,
          name: x.name,
          role: x.role,
          banned: !!x.banned,
          pending: !!(x.pending || g?.waiting.has(x.user_id)),
          accountPending: !x.user_approved,
          online: onlineIds.has(x.user_id),
          perms: effPerms(x.role, JSON.parse(x.perms || "{}")),
        }));
      return {
        ...publicRoom(r, "owner"),
        createdAt: r.created_at,
        pageCount: r.page_count,
        onlineCount: peers.length,
        teacherOnline: onlineIds.has(u.id),
        isActiveNow: peers.length > 0,
        timer: st ? roomTimerInfo(r, st) : null,
        studentCount: members.filter((m) => !m.banned && !m.pending).length,
        pendingCount: members.filter((m) => !m.banned && m.pending).length,
        bannedCount: members.filter((m) => m.banned).length,
        members,
      };
    });
    const sessions = q.teacherRoomSessions.all(u.id).map((row) => mapSessionRow(row, now));
    json(res, 200, {
      rooms,
      sessions,
      settings: { sessionDurationMin: s.sessionDurationMin, sessionWarnMin: s.sessionWarnMin },
    });
  }, true);
  route("DELETE", /^\/api\/teacher\/sessions\/([\w-]+)$/, async (req, res, u, m) => {
    if (!canCreateRooms(u.account_role, u.is_admin)) return json(res, 403, { error: "teacher_only" });
    const info = q.delTeacherSession.run(m[1], u.id);
    if (!info.changes) return json(res, 404, { error: "not_found" });
    json(res, 200, { ok: true });
  }, true);
  route("POST", "/api/teacher/sessions/cleanup", async (req, res, u) => {
    if (!canCreateRooms(u.account_role, u.is_admin)) return json(res, 403, { error: "teacher_only" });
    const info = q.cleanTeacherShortSessions.run(u.id);
    json(res, 200, { ok: true, deleted: info.changes || 0 });
  }, true);
  route("POST", "/api/teacher/sessions/clear", async (req, res, u) => {
    if (!canCreateRooms(u.account_role, u.is_admin)) return json(res, 403, { error: "teacher_only" });
    const info = q.clearTeacherSessions.run(u.id);
    json(res, 200, { ok: true, deleted: info.changes || 0 });
  }, true);
  route("POST", /^\/api\/teacher\/rooms\/([\w-]+)\/admit-all$/, async (req, res, u, m) => {
    const r = q.roomById.get(m[1]); const mem = r && q.member.get(r.id, u.id);
    if (!r || !mem || mem.banned) return json(res, 404, { error: "not_found" });
    if (!can(mem.role, "manage")) return json(res, 403, { error: "forbidden" });
    const ids = new Set([
      ...q.pendingUserIdsInRoom.all(r.id).map((row) => row.user_id),
      ...(gateOf(r.id)?.waiting || []),
    ]);
    for (const uid of ids) admitMember(r.id, uid);
    json(res, 200, { ok: true, count: ids.size });
  }, true);
  route("POST", /^\/api\/teacher\/rooms\/([\w-]+)\/end$/, async (req, res, u, m) => {
    const r = q.roomById.get(m[1]); const mem = r && q.member.get(r.id, u.id);
    if (!r || !mem || mem.banned) return json(res, 404, { error: "not_found" });
    if (!can(mem.role, "manage")) return json(res, 403, { error: "forbidden" });
    roomGates.delete(r.id);
    const st = live.get(r.id);
    if (st) {
      closeSessionLog(st);
      broadcast(st, { t: "ended", reason: "ended" });
      rtc.end(r.id);
      for (const c of [...st.clients]) c.close(4003, "ended");
    }
    json(res, 200, { ok: true });
  }, true);
  route("GET", /^\/api\/rooms\/([\w-]+)$/, async (req, res, u, m) => {
    const r = q.roomById.get(m[1]); const mem = r && q.member.get(r.id, u.id);
    if (!r || !mem || mem.banned) return json(res, 404, { error: "not_found" });
    if (mem.pending || needsSessionWaiting(r, mem)) {
      queueForWaiting(r, u);
      return json(res, 200, { pending: true });
    }
    const g = gateOf(r.id);
    json(res, 200, {
      room: publicRoom(r, mem.role),
      members: can(mem.role, "manage")
        ? q.members.all(r.id).filter((x) => x.role !== "supervisor").map((x) => ({
            ...x,
            pending: !!(x.pending || g?.waiting.has(x.user_id)),
            perms: effPerms(x.role, JSON.parse(x.perms || "{}")),
          }))
        : undefined,
    });
  }, true);
  route("PATCH", /^\/api\/rooms\/([\w-]+)$/, async (req, res, u, m) => {
    const r = q.roomById.get(m[1]); const mem = r && q.member.get(r.id, u.id);
    if (!r || !mem || mem.banned) return json(res, 404, { error: "not_found" });
    if (!can(mem.role, "manage")) return json(res, 403, { error: "forbidden" });
    const updated = applyRoomPatch(r, await readBody(req));
    json(res, 200, { room: publicRoom(updated, mem.role) });
  }, true);
  route("DELETE", /^\/api\/rooms\/([\w-]+)$/, async (req, res, u, m) => {
    const r = q.roomById.get(m[1]); const mem = r && q.member.get(r.id, u.id);
    if (!r || !mem) return json(res, 404, { error: "not_found" });
    if (!can(mem.role, "deleteRoom")) return json(res, 403, { error: "forbidden" });
    destroyRoomById(r.id); json(res, 200, { ok: true });
  }, true);
  route("POST", /^\/api\/rooms\/([\w-]+)\/rtc-token$/, async (req, res, u, m) => {
    if (!rtc.configured) return json(res, 503, { error: "rtc_not_configured" });
    const r = q.roomById.get(m[1]); const mem = r && q.member.get(r.id, u.id);
    if (!r || !mem || mem.banned || mem.pending) return json(res, 404, { error: "not_found" });
    const p = effPerms(mem.role, JSON.parse(mem.perms)); if (r.mic_lock && !p.manage) p.mic = false;
    json(res, 200, { provider: rtc.provider, url: rtc.url, token: await rtc.token(u, r.id, p) });
  }, true);
  rtc.setUsageStore({
    load: () => { const r = q.getSetting.get("rtc_usage"); return r ? JSON.parse(r.value) : null; },
    save: (u) => q.setSetting.run("rtc_usage", JSON.stringify(u)),
  });
  route("GET", /^\/api\/rtc$/, async (req, res) => json(res, 200, { configured: rtc.configured, provider: rtc.provider, video: rtc.video, usage: rtc.usage() }), true);
  const cfGate = (req, res, u, roomId) => {
    if (!rtc.configured || rtc.provider !== "cloudflare") { json(res, 503, { error: "rtc_not_configured" }); return null; }
    const r = q.roomById.get(roomId); const mem = r && q.member.get(r.id, u.id);
    if (!r || !mem || mem.banned || mem.pending) { json(res, 404, { error: "not_found" }); return null; }
    const p = effPerms(mem.role, JSON.parse(mem.perms)); if (r.mic_lock && !p.manage) p.mic = false;
    return { r, p };
  };
  const cfRun = (fn) => async (req, res, u, m) => {
    const ctx = cfGate(req, res, u, m[1]); if (!ctx) return;
    try { json(res, 200, await fn(ctx, req, u, m[1])); }
    catch (e) { json(res, e.status || 400, { error: e.message || "cf_sfu_error" }); }
  };
  route("POST", /^\/api\/rooms\/([\w-]+)\/cf\/session$/, cfRun((_, __, u, rid0) => rtc.cfJoin(rid0, u)), true);
  route("POST", /^\/api\/rooms\/([\w-]+)\/cf\/tracks\/new$/, cfRun(async ({ p }, req, u, rid0) => rtc.cfTracksNew(rid0, u.id, p, await readBody(req))), true);
  route("PUT", /^\/api\/rooms\/([\w-]+)\/cf\/renegotiate$/, cfRun(async (_, req, u, rid0) => rtc.cfRenegotiate(rid0, u.id, await readBody(req))), true);
  route("PUT", /^\/api\/rooms\/([\w-]+)\/cf\/tracks\/close$/, cfRun(async (_, req, u, rid0) => rtc.cfTracksClose(rid0, u.id, await readBody(req))), true);
  route("POST", /^\/api\/rooms\/([\w-]+)\/cf\/state$/, cfRun(async (_, req, u, rid0) => ({ ok: await rtc.cfState(rid0, u.id, await readBody(req)) })), true);

  // ---------- phone camera companion: teacher mints a one-time short-lived link,
  // the phone redeems it without any login for a camera-only SFU session under a
  // synthetic peer id ("<userId>:cam"), so the one-device-per-account login rule
  // and the teacher's own media session are never touched.
  const camLinks = new Map(); // token -> { roomId, camUserId, exp, used }
  const camLinkForRoom = (roomId) => { for (const e of camLinks.entries()) if (e[1].roomId === roomId) return e; return null; };
  const camDrop = (roomId) => {
    const ent = camLinkForRoom(roomId);
    if (!ent) return;
    camLinks.delete(ent[0]);
    if (rtc.provider === "cloudflare") rtc.remove(roomId, ent[1].camUserId).catch(() => {});
  };
  const camCtx = (res, token, needUsed) => {
    const ent = camLinks.get(token);
    if (!ent || ent.exp < Date.now() || (needUsed && !ent.used)) { json(res, 410, { error: "cam_link_expired" }); return null; }
    if (rtc.provider !== "cloudflare") { json(res, 503, { error: "rtc_not_configured" }); return null; }
    return ent;
  };
  route("POST", /^\/api\/rooms\/([\w-]+)\/cam-link$/, async (req, res, u, m) => {
    const r = q.roomById.get(m[1]); const mem = r && q.member.get(r.id, u.id);
    if (!r || !mem || mem.banned || mem.pending) return json(res, 404, { error: "not_found" });
    if (!can(mem.role, "manage")) return json(res, 403, { error: "forbidden" });
    if (rtc.provider !== "cloudflare") return json(res, 503, { error: "rtc_not_configured" });
    camDrop(r.id); // one active link per room: a new QR revokes the old and any live companion
    const token = rid(24);
    camLinks.set(token, { roomId: r.id, camUserId: u.id + ":cam", exp: Date.now() + 120_000, used: false });
    json(res, 200, { token, expiresIn: 120 });
  }, true);
  route("DELETE", /^\/api\/rooms\/([\w-]+)\/cam-link$/, async (req, res, u, m) => {
    const r = q.roomById.get(m[1]); const mem = r && q.member.get(r.id, u.id);
    if (!r || !mem || mem.banned || mem.pending) return json(res, 404, { error: "not_found" });
    if (!can(mem.role, "manage")) return json(res, 403, { error: "forbidden" });
    camDrop(r.id);
    json(res, 200, { ok: true });
  }, true);
  route("POST", /^\/api\/cam\/([\w-]+)\/session$/, async (req, res, u, m) => {
    const ent = camCtx(res, m[1], false);
    if (!ent) return;
    if (ent.used) return json(res, 410, { error: "cam_link_expired" });
    ent.used = true; ent.exp = Date.now() + 3 * 3600_000;
    try { json(res, 200, await rtc.cfJoinCam(ent.roomId, ent.camUserId)); }
    catch (e) { camLinks.delete(m[1]); json(res, e.status || 400, { error: e.message || "cf_sfu_error" }); }
  });
  route("POST", /^\/api\/cam\/([\w-]+)\/tracks\/new$/, async (req, res, u, m) => {
    const ent = camCtx(res, m[1], true);
    if (!ent) return;
    try { json(res, 200, await rtc.cfTracksNew(ent.roomId, ent.camUserId, null, await readBody(req), true)); }
    catch (e) { json(res, e.status || 400, { error: e.message || "cf_sfu_error" }); }
  });
  route("PUT", /^\/api\/cam\/([\w-]+)\/renegotiate$/, async (req, res, u, m) => {
    const ent = camCtx(res, m[1], true);
    if (!ent) return;
    try { json(res, 200, await rtc.cfRenegotiate(ent.roomId, ent.camUserId, await readBody(req))); }
    catch (e) { json(res, e.status || 400, { error: e.message || "cf_sfu_error" }); }
  });
  route("PUT", /^\/api\/cam\/([\w-]+)\/close$/, async (req, res, u, m) => {
    const ent = camLinks.get(m[1]);
    if (ent) camDrop(ent.roomId);
    json(res, 200, { ok: true });
  });
  route("GET", /^\/api\/join\/([\w-]+)$/, async (req, res, u, m) => {
    purgeExpiredTrials();
    const r = q.roomByToken.get(m[1]);
    if (!r) return json(res, 404, { error: "invalid_invite" });
    json(res, 200, { name: r.name, needsPasscode: !!r.passcode, locked: !!r.locked });
  }, false);
  route("POST", /^\/api\/join\/([\w-]+)$/, async (req, res, u, m) => {
    purgeExpiredTrials();
    const r = q.roomByToken.get(m[1]);
    if (!r) return json(res, 404, { error: "invalid_invite" });
    const mem = q.member.get(r.id, u.id);
    if (mem?.banned) return json(res, 403, { error: "banned" });
    if (!mem) {
      if (r.locked) return json(res, 403, { error: "room_locked" });
      const { passcode } = await readBody(req);
      if (r.passcode && passcode !== r.passcode) return json(res, 403, { error: "bad_passcode" });
      const owner = q.userRow.get(r.owner_id);
      if (owner && !owner.is_admin && owner.account_role === "trial") {
        const maxStudents = owner.trial_max_students || getSettings().trialMaxStudents;
        const curStudents = q.countStudentsInRoom.get(r.id)?.n || 0;
        if (curStudents >= maxStudents) return json(res, 403, { error: "trial_student_limit", limit: maxStudents });
      }
      if (q.members.all(r.id).length >= config.maxParticipants * 10) return json(res, 403, { error: "room_full" });
      q.insMemberP.run(r.id, u.id, "participant", r.waiting ? 1 : 0);
      const st = live.get(r.id); if (r.waiting && st) for (const c of st.clients) if (can(c.role, "manage")) send(c, { t: "knock", name: u.name });
    }
    json(res, 200, { roomId: r.id });
  }, true);
  // Teacher directory of approved student accounts (for the add-student
  // picker in the teacher panel). Names + room membership flags only.
  route("GET", /^\/api\/students$/, async (req, res, u) => {
    if (!u.is_admin && u.account_role !== "teacher") return json(res, 403, { error: "forbidden" });
    purgeExpiredTrials();
    const byUser = new Map();
    for (const m of q.adminMemberships.all()) {
      const list = byUser.get(m.user_id) || [];
      list.push({ roomId: m.room_id, banned: !!m.banned, pending: !!m.pending });
      byUser.set(m.user_id, list);
    }
    const users = q.adminList.all()
      .filter((x) => x.approved && !x.is_admin && (x.account_role || "student") === "student")
      .map((x) => ({ id: x.id, name: x.name, approved: true, isAdmin: false, accountRole: "student", rooms: byUser.get(x.id) || [] }));
    json(res, 200, { users });
  }, true);
  // Teacher enrolls a registered student directly into his own room (same
  // picker as the admin one; scoped to rooms the actor manages).
  route("POST", /^\/api\/rooms\/([\w-]+)\/members$/, async (req, res, u, m) => {
    const r = q.roomById.get(m[1]); const actor = r && q.member.get(r.id, u.id);
    if (!r || !actor || actor.banned) return json(res, 404, { error: "not_found" });
    if (!can(actor.role, "manage")) return json(res, 403, { error: "forbidden" });
    const { userId } = await readBody(req);
    const tgt = typeof userId === "string" ? q.userRow.get(userId) : null;
    if (!tgt) return json(res, 404, { error: "user_not_found" });
    if (tgt.is_admin || (tgt.account_role || "student") !== "student" || !tgt.approved) return json(res, 400, { error: "not_a_student" });
    const existing = q.member.get(r.id, tgt.id);
    if (existing) {
      if (existing.banned) return json(res, 400, { error: "user_banned" });
      if (existing.pending) { admitMember(r.id, tgt.id); return json(res, 200, { added: true }); }
      return json(res, 200, { added: false });
    }
    if (q.members.all(r.id).length >= config.maxParticipants * 10) return json(res, 403, { error: "room_full" });
    q.insMember.run(r.id, tgt.id, "participant");
    json(res, 200, { added: true });
  }, true);
  route("PATCH", /^\/api\/rooms\/([\w-]+)\/members\/([\w-]+)$/, async (req, res, u, m) => {
    const r = q.roomById.get(m[1]); const actor = r && q.member.get(r.id, u.id);
    const target = r && q.member.get(r.id, m[2]);
    if (!r || !actor || !target) return json(res, 404, { error: "not_found" });
    const { role, ban, unban, remove, perms: pOver, admit, deny, inviteMic, muteNow } = await readBody(req);
    if (admit || deny) {
      if (!can(actor.role, "manage") || (!target.pending && !gateOf(r.id)?.waiting.has(target.user_id))) return json(res, 403, { error: "forbidden" });
      if (admit) admitMember(r.id, target.user_id); else denyPendingMember(r.id, target.user_id);
      return json(res, 200, { ok: true });
    }
    if (unban) {
      if (!can(actor.role, "manage") || target.role === "owner" || target.role === "supervisor") return json(res, 403, { error: "forbidden" });
      q.unbanMember.run(r.id, target.user_id);
      return json(res, 200, { ok: true });
    }
    if (remove) {
      if (!can(actor.role, "manage") || target.role === "owner" || target.role === "supervisor" || target.user_id === u.id) return json(res, 403, { error: "forbidden" });
      kick(r.id, target.user_id, "removed");
      q.delMember.run(r.id, target.user_id);
      return json(res, 200, { ok: true });
    }
    if (pOver) {
      if (!can(actor.role, "manage") || target.user_id === u.id || target.role === "owner" || target.role === "supervisor") return json(res, 403, { error: "forbidden" });
      const next = mergePerms(JSON.parse(target.perms || "{}"), pOver);
      q.setPerms.run(JSON.stringify(next), r.id, target.user_id);
      applyRole(r.id, target.user_id, target.role);
      const st = live.get(r.id);
      if (st) {
        if (inviteMic && next.mic && !r.mic_lock) {
          for (const c of st.clients) if (c.user.id === target.user_id) send(c, { t: "mic-invite" });
        } else if (muteNow && !next.mic) {
          rtc.muteUser(r.id, target.user_id);
          for (const c of st.clients) if (c.user.id === target.user_id) send(c, { t: "muted-by-host" });
        }
      }
      return json(res, 200, { ok: true });
    }
    if (ban) {
      if (!can(actor.role, "manage") || target.role === "owner" || target.role === "supervisor" || target.user_id === u.id) return json(res, 403, { error: "forbidden" });
      q.ban.run(r.id, target.user_id); kick(r.id, target.user_id, "banned");
      return json(res, 200, { ok: true });
    }
    if (!ROLES.includes(role) || target.user_id === u.id || !canAssign(actor.role, target.role, role)) return json(res, 403, { error: "forbidden" });
    q.setRole.run(role, r.id, target.user_id);
    applyRole(r.id, target.user_id, role);
    json(res, 200, { ok: true });
  }, true);

  function livePerms(c) {
    const m = q.member.get(c.roomId, c.user.id); const room = q.roomById.get(c.roomId);
    const p = effPerms(c.role, m ? JSON.parse(m.perms) : {});
    if (room?.chat_off && !p.manage) p.chat = false;
    if (room?.mic_lock && !p.manage) p.mic = false;
    return p;
  }
  function applyRole(roomId, userId, role) {
    const st = live.get(roomId);
    const m = q.member.get(roomId, userId);
    const rm = q.roomById.get(roomId);
    const p = effPerms(role, m ? JSON.parse(m.perms) : {});
    if (rm?.chat_off && !p.manage) p.chat = false;
    if (rm?.mic_lock && !p.manage) p.mic = false;
    rtc.sync(roomId, userId, p);
    if (!st) return;
    for (const c of st.clients) if (c.user.id === userId) { c.role = role; c.perms = p; send(c, { t: "role", role, perms: c.perms }); }
    broadcast(st, { t: "presence", peers: dedupPresence(st) });
  }
  function kick(roomId, userId, reason) {
    const st = live.get(roomId); if (!st) return;
    rtc.remove(roomId, userId);
    for (const c of st.clients) if (c.user.id === userId) { send(c, { t: "ended", reason }); c.close(4003, reason); }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://x");
      if (url.pathname === "/healthz") { res.writeHead(200, { "content-type": "text/plain" }); return res.end("ok"); }
      if (url.pathname.startsWith("/api/")) {
        for (const r of routes) {
          const m = r.method === req.method && url.pathname.match(r.re);
          if (!m) continue;
          let user = null;
          if (r.auth) { user = userOf(tokenOf(req)); if (!user) return json(res, 401, { error: "unauthorized" }); }
          return await r.fn(req, res, user, m);
        }
        return json(res, 404, { error: "not_found" });
      }
      // static SPA
      let p = normalize(url.pathname === "/favicon.ico" ? "/favicon.svg" : url.pathname).replace(/^(\.\.[/\\])+/, "");
      let file = join(distDir, p);
      if (!existsSync(file) || statSync(file).isDirectory()) file = join(distDir, "index.html");
      if (!existsSync(file)) { res.writeHead(404); return res.end("run `npm run build` first"); }
      const hdr = { "content-type": MIME[extname(file)] || "application/octet-stream" };
      let body = readFileSync(file);
      if (/gzip/.test(req.headers["accept-encoding"] || "") && /\.(js|mjs|css|html|svg|json)$/.test(file)) {
        let z = gzCache.get(file); if (!z) { z = gzipSync(body); gzCache.set(file, z); }
        body = z; hdr["content-encoding"] = "gzip";
      }
      if (/[\\/]assets[\\/]/.test(file)) hdr["cache-control"] = "public, max-age=31536000, immutable";
      else if (file.endsWith("index.html")) hdr["cache-control"] = "no-cache";
      res.writeHead(200, hdr); res.end(body);
    } catch (e) {
      if (!res.headersSent) json(res, 400, { error: e.message || "bad_request" });
    }
  });

  // ---------- WebSocket collaboration channel (all permission checks happen here)
  const wss = new WebSocketServer({ server, path: "/ws", maxPayload: config.maxWsPayload });
  wss.on("connection", (ws, req) => {
    const url = new URL(req.url, "http://x");
    const user = userOf(url.searchParams.get("token"));
    const roomId = url.searchParams.get("room");
    const room = roomId && q.roomById.get(roomId);
    const mem = room && user && q.member.get(roomId, user.id);
    if (!user || !room || !mem || mem.banned) { send(ws, { t: "error", error: "forbidden" }); return ws.close(4001, "forbidden"); }
    if (mem.pending || needsSessionWaiting(room, mem)) { queueForWaiting(room, user); send(ws, { t: "error", error: "pending" }); return ws.close(4004, "pending"); }
    const st = loadRoom(roomId);
    if (st.clients.size >= config.maxParticipants) { send(ws, { t: "error", error: "room_full" }); return ws.close(4002, "full"); }
    ws.user = user; ws.role = mem.role; ws.roomId = roomId; ws.alive = true; ws.perms = livePerms(ws);
    // Hidden supervision: the platform admin watches invisibly — never in presence, never in session stats, read-only.
    ws.hidden = !!(user.is_admin && mem.role === "supervisor" && url.searchParams.get("hidden") === "1");
    st.clients.add(ws);
    if (!ws.hidden) {
      if (!st.sessionLogId) {
      const ownerRow = q.userRow.get(room.owner_id);
      st.sessionLogId = rid(10);
      st.sessionTeacherJoinedAt = ws.role === "owner" ? Date.now() : null;
      st.sessionStudents = new Map();
      st.peakStudents = 0;
      q.insRoomSession.run(st.sessionLogId, room.id, room.name, room.owner_id, ownerRow?.name || "—", Date.now(), st.sessionTeacherJoinedAt, 0, "[]");
    } else if (ws.role === "owner" && !st.sessionTeacherJoinedAt) {
      st.sessionTeacherJoinedAt = Date.now();
    }
    if (ws.role !== "owner" && ws.role !== "supervisor") {
      st.sessionStudents.set(user.id, user.name);
      const curStu = new Set([...st.clients].filter((c) => c.role !== "owner" && c.role !== "supervisor").map((c) => c.user.id)).size;
      if (curStu > st.peakStudents) st.peakStudents = curStu;
    }
      q.updRoomSession.run(st.sessionTeacherJoinedAt, st.peakStudents, JSON.stringify([...st.sessionStudents.entries()].map(([id, name]) => ({ id, name }))), st.sessionLogId);
    }
    send(ws, {
      t: "init", you: user, role: ws.role, perms: ws.perms, name: room.name, locked: !!room.locked, chatOff: !!room.chat_off,
      timer: roomTimerInfo(room, st),
      chat: q.chatRows.all(roomId).reverse(),
      pages: [...st.pages.entries()].map(([id, p]) => ({ id, name: p.name, elements: [...p.els.values()] })),
      files: q.files.all(roomId), peers: dedupPresence(st), avPeers: rtc.provider === "cloudflare" ? rtc.cfPeers(roomId) : [],
      camTile: st.camTile || null,
    });
    if (!ws.hidden) broadcast(st, { t: "presence", peers: dedupPresence(st) }, ws);

    ws.on("pong", () => { ws.alive = true; });
    ws.on("message", (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      // role is re-read from the live socket each time, so a revoked permission applies to the very next message
      const deny = (what) => send(ws, { t: "denied", what, role: ws.role });
      switch (m.t) {
        case "scene": {
          const pg = st.pages.get(m.page); if (!pg || !Array.isArray(m.elements)) return;
          if (!ws.perms.tools && !ws.perms.draw && !ws.perms.text && !ws.perms.shapes && !ws.perms.move) return deny("draw");
          const accepted = []; let refused = null; const resync = [];
          for (const e of m.elements.slice(0, 5000)) {
            if (!e || typeof e.id !== "string" || typeof e.version !== "number" || typeof e.versionNonce !== "number") continue;
            const cur = pg.els.get(e.id);
            if (!newer(e, cur)) continue;
            const why = elementAllowed(ws.perms, e, cur, user.id, cur?.customData?.__o);
            if (why) { refused = why; if (cur) resync.push(cur); continue; }
            const stamped = { ...e, customData: { ...(e.customData || {}), __o: cur ? cur.customData?.__o : user.id } };
            pg.els.set(e.id, stamped); accepted.push(stamped);
          }
          if (refused) { deny(refused); if (resync.length) send(ws, { t: "scene", page: m.page, elements: resync, from: null, force: true }); }
          if (accepted.length) { scheduleSave(roomId, m.page); broadcast(st, { t: "scene", page: m.page, elements: accepted, from: user.id }, ws); }
          break;
        }
        case "cursor":
          if (!ws.hidden) broadcast(st, { t: "cursor", id: user.id, name: user.name, page: m.page, x: +m.x, y: +m.y, tool: m.tool === "laser" ? "laser" : "pointer", button: m.button === "down" ? "down" : "up" }, ws); break;
        case "file": {
          if (!ws.perms.upload) return deny("upload");
          if (typeof m.id !== "string" || typeof m.data !== "string" || !ALLOWED_IMG.includes(m.mime)) return send(ws, { t: "error", error: "bad_file_type" });
          if (m.data.length > config.maxFileBytes * 1.4) return send(ws, { t: "error", error: "file_too_large" });
          q.insFile.run(m.id, roomId, m.mime, m.data);
          broadcast(st, { t: "file", id: m.id, mime: m.mime, data: m.data }, ws); break;
        }
        case "page-add": {
          if (!ws.perms.pages) return deny("pages");
          const id = rid(8); const name = String(m.name || st.pages.size + 1).slice(0, 40);
          q.insPage.run(id, roomId, name, st.pages.size, "[]"); st.pages.set(id, { name, els: new Map() });
          broadcast(st, { t: "pages", pages: pageList(st) }); send(ws, { t: "page-created", id, tag: m.tag }); break;
        }
        case "page-rename": {
          if (!ws.perms.pages || !st.pages.has(m.page)) return deny("pages");
          const name = String(m.name || "").slice(0, 40); if (!name) return;
          st.pages.get(m.page).name = name; q.renPage.run(name, m.page);
          broadcast(st, { t: "pages", pages: pageList(st) }); break;
        }
        case "page-delete": {
          if (!ws.perms.pages || !st.pages.has(m.page)) return deny("pages");
          if (st.pages.size <= 1) return send(ws, { t: "error", error: "last_page" });
          st.pages.delete(m.page); st.dirty.delete(m.page); q.delPage.run(m.page);
          broadcast(st, { t: "pages", pages: pageList(st) }); break;
        }
        case "page-duplicate": {
          if (!ws.perms.pages || !st.pages.has(m.page)) return deny("pages");
          const src = st.pages.get(m.page); const id = rid(8); const name = (src.name + " (copy)").slice(0, 40);
          q.insPage.run(id, roomId, name, st.pages.size, JSON.stringify([...src.els.values()]));
          st.pages.set(id, { name, els: new Map(src.els) });
          broadcast(st, { t: "pages", pages: pageList(st) });
          broadcast(st, { t: "scene", page: id, elements: [...src.els.values()], from: null }); break;
        }
        case "page-move": {
          if (!ws.perms.pages || !st.pages.has(m.page)) return deny("pages");
          const ids = [...st.pages.keys()]; const i = ids.indexOf(m.page); const j = i + (m.dir < 0 ? -1 : 1);
          if (j < 0 || j >= ids.length) return;
          [ids[i], ids[j]] = [ids[j], ids[i]];
          const old = st.pages; st.pages = new Map(ids.map((id) => [id, old.get(id)]));
          ids.forEach((id, k) => q.setPos.run(k, id));
          broadcast(st, { t: "pages", pages: pageList(st) }); break;
        }
        case "chat": {
          const text = typeof m.text === "string" ? m.text.trim().slice(0, 1000) : "";
          if (ws.hidden || !ws.perms.chat) return deny("chat"); if (!text) return;
          const msg = { id: rid(8), user_id: user.id, name: user.name, text, ts: Date.now() };
          q.insChat.run(msg.id, roomId, msg.user_id, msg.name, msg.text, msg.ts);
          broadcast(st, { t: "chat", msg }); break;
        }
        case "chat-delete": {
          const row = q.chatById.get(String(m.id), roomId);
          if (!row || !(ws.perms.manage || row.user_id === user.id)) return deny("chat");
          q.delChat.run(row.id); broadcast(st, { t: "chat-deleted", id: row.id }); break;
        }
        case "mute": {
          if (!ws.perms.manage) return deny("mute");
          const tgt = q.member.get(roomId, String(m.userId)); if (!tgt || tgt.role === "owner" || tgt.role === "supervisor") return;
          rtc.muteUser(roomId, tgt.user_id);
          for (const c of st.clients) if (c.user.id === tgt.user_id) send(c, { t: "muted-by-host" }); break;
        }
        case "mic-invite": {
          // never turns a mic on remotely: the target gets a request and must accept it themselves
          if (!ws.perms.manage) return deny("mute");
          const tgt = q.member.get(roomId, String(m.userId)); if (!tgt) return;
          const p = JSON.parse(tgt.perms); p.mic = true; q.setPerms.run(JSON.stringify(p), roomId, tgt.user_id); applyRole(roomId, tgt.user_id, tgt.role);
          for (const c of st.clients) if (c.user.id === tgt.user_id) send(c, { t: "mic-invite" }); break;
        }
        case "end": {
          if (!ws.perms.manage) return deny("end");
          roomGates.delete(roomId);
          closeSessionLog(st);
          camDrop(roomId);
          broadcast(st, { t: "ended", reason: "ended" }); rtc.end(roomId);
          for (const c of [...st.clients]) c.close(4003, "ended"); break;
        }
        case "hand": if (!ws.hidden) { ws.hand = !!m.up; broadcast(st, { t: "presence", peers: dedupPresence(st) }); } break;
        case "cam-tile": {
          if (!ws.perms.manage) return deny("manage");
          if (m.tile === null) { st.camTile = null; broadcast(st, { t: "cam-tile", tile: null }); break; }
          const t0 = m.tile || {}; const num = (v, d) => { const n = +v; return Number.isFinite(n) ? n : d; };
          const clamp01 = (v, d) => Math.min(1, Math.max(0, num(v, d)));
          const w = Math.min(0.9, Math.max(0.12, num(t0.w, 0.26)));
          const h = Math.min(0.9, Math.max(0.12, num(t0.h, 0.34)));
          st.camTile = { x: Math.min(1 - w, clamp01(t0.x, 0.04)), y: Math.min(1 - h, clamp01(t0.y, 0.06)), w, h };
          broadcast(st, { t: "cam-tile", tile: st.camTile });
          break;
        }
        case "view":
          // host-initiated view sync; only managers may broadcast it, and clients opt in to follow it
          if (!ws.perms.manage) return deny("view");
          broadcast(st, { t: "view", page: m.page, scrollX: +m.scrollX, scrollY: +m.scrollY, zoom: +m.zoom }, ws); break;
        case "clear": {
          if (!ws.perms.pages || !st.pages.has(m.page)) return deny("pages");
          const pg = st.pages.get(m.page); const out = [];
          for (const e of pg.els.values()) { if (!e.isDeleted) { const d = { ...e, isDeleted: true, version: e.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31) }; pg.els.set(e.id, d); out.push(d); } }
          scheduleSave(roomId, m.page); broadcast(st, { t: "scene", page: m.page, elements: out, from: null }); break;
        }
      }
    });
    ws.on("close", () => {
      st.clients.delete(ws);
      const stillInRoom = [...st.clients].some((c) => c.user.id === ws.user.id);
      if (!stillInRoom && rtc.provider === "cloudflare") rtc.remove(roomId, ws.user.id);
      if (!ws.hidden) broadcast(st, { t: "presence", peers: dedupPresence(st) });
      if (!st.clients.size) { closeSessionLog(st); flush(roomId); live.delete(roomId); roomGates.get(roomId)?.admitted.clear(); }
    });
  });
  const hb = setInterval(() => { for (const c of wss.clients) { if (!c.alive) { c.terminate(); continue; } c.alive = false; c.ping(); } }, 30000);
  hb.unref();
  const trialSweeper = setInterval(() => { try { purgeExpiredTrials(); } catch {} }, 5000);
  trialSweeper.unref();

  return {
    server, db, purgeExpiredTrials,
    flushAll: () => { for (const id of live.keys()) flush(id); },
    listen: (port = config.port) => new Promise((r) => server.listen(port, "0.0.0.0", () => r(server.address().port))),
    close: () => new Promise((r) => { for (const [id, st] of live.entries()) { closeSessionLog(st); flush(id); } clearInterval(hb); clearInterval(trialSweeper); wss.clients.forEach((c) => c.terminate()); server.close(() => { db.close(); r(); }); }),
  };
}
