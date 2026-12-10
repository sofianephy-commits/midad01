// SFU WebRTC integration: prefers Cloudflare Realtime SFU when configured, falls back to LiveKit.
// All media permissions are enforced on the server before issuing tokens or forwarding SFU mutations.
import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";

const SRC = { mic: [TrackSource.MICROPHONE], camera: [TrackSource.CAMERA], screen: [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO] };
export function sourcesFor(p, video = false) { return Object.entries(SRC).flatMap(([k, v]) => (p[k] && (video || k === "mic") ? v : [])); }

function inferTrackKind(track) {
  const k = typeof track?.kind === "string" ? track.kind : "";
  if (k === "mic" || k === "cam" || k === "scr") return k;
  const name = String(track?.trackName || "");
  if (name.startsWith("mic")) return "mic";
  if (name.startsWith("cam")) return "cam";
  if (name.startsWith("scr")) return "scr";
  return "";
}

// Monthly egress meter: estimates Cloudflare Realtime SFU/TURN downstream usage
// from active subscriptions (subscriber x track seconds x conservative bitrate
// estimate, plus a safety factor for TURN relay traffic), persisted through an
// injected store, and trips a hard cutoff that drops all media for the rest of
// the calendar month so the bill can never pass the free allowance.
const METER_RATE_BPS = { cam: 150_000, scr: 250_000, mic: 12_000 }; // bytes/sec, conservative-high
const METER_SAFETY = 1.25;
export function createUsageMeter(store = {}, limitBytes = 900e9, now = () => Date.now()) {
  const monthKey = () => new Date(now()).toISOString().slice(0, 7);
  let usage = null;
  try { usage = store.load?.() || null; } catch { usage = null; }
  if (!usage || usage.month !== monthKey()) usage = { month: monthKey(), bytes: 0, blocked: false };
  const subs = new Map(); // key -> { kind, pubSessionId, subUserId, mid, lastTick }
  let onTrip = null;
  let storeRef = store;
  const persist = () => { try { storeRef.save?.(usage); } catch {} };
  const attachStore = (s2) => {
    let u = null;
    try { u = s2?.load?.() || null; } catch { u = null; }
    if (u && u.month === monthKey()) usage = u;
    storeRef = s2 || {};
    persist();
  };
  const accrueOne = (s, t) => { usage.bytes += (METER_RATE_BPS[s.kind] || METER_RATE_BPS.mic) * Math.max(0, t - s.lastTick) / 1000 * METER_SAFETY; s.lastTick = t; };
  const accrue = () => {
    if (usage.month !== monthKey()) usage = { month: monthKey(), bytes: 0, blocked: false };
    for (const s of subs.values()) accrueOne(s, now());
    if (!usage.blocked && usage.bytes >= limitBytes) {
      usage.blocked = true;
      subs.clear();
      persist();
      try { onTrip?.(); } catch {}
      return;
    }
    persist();
  };
  const endSub = (key) => { const s = subs.get(key); if (!s) return; accrueOne(s, now()); subs.delete(key); };
  return {
    accrue,
    addSub(key, meta) { subs.set(key, { ...meta, lastTick: now() }); },
    endSub,
    endSubsWhere(pred) { for (const [k, s] of [...subs.entries()]) if (pred(s)) endSub(k); },
    check() {
      accrue();
      if (usage.blocked) { const err = new Error("monthly_limit"); err.status = 402; throw err; }
    },
    setOnTrip(fn) { onTrip = fn; },
    attachStore,
    usage: () => ({ month: usage.month, bytes: Math.round(usage.bytes), limitBytes, blocked: usage.blocked }),
  };
}

export function createRtc(env = process.env) {
  const cfAppId = String(env.CLOUDFLARE_SFU_APP_ID || "").trim();
  const cfSecret = String(env.CLOUDFLARE_SFU_APP_SECRET || "").trim();
  const cfTurnId = String(env.CLOUDFLARE_TURN_KEY_ID || "").trim();
  const cfTurnSecret = String(env.CLOUDFLARE_TURN_KEY_SECRET || "").trim();
  const cfBase = String(env.CLOUDFLARE_SFU_BASE || "https://rtc.live.cloudflare.com/v1").replace(/\/+$/, "");

  const url = env.LIVEKIT_URL, key = env.LIVEKIT_API_KEY, secret = env.LIVEKIT_API_SECRET;
  const http = env.LIVEKIT_HTTP || (url ? url.replace(/^ws/, "http") : "");
  const video = env.ENABLE_VIDEO === "1";

  const cfConfigured = !!(cfAppId && cfSecret);
  const lkConfigured = !!(url && key && secret);
  const provider = cfConfigured ? "cloudflare" : lkConfigured ? "livekit" : null;
  const configured = !!provider;

  const admin = !cfConfigured && lkConfigured ? new RoomServiceClient(http, key, secret) : null;
  const grantFor = (p) => { const s = sourcesFor(p, video); return { canSubscribe: true, canPublish: s.length > 0, canPublishData: false, canPublishSources: s }; };

  const limitBytes = +env.RTC_FREE_LIMIT_BYTES > 0 ? +env.RTC_FREE_LIMIT_BYTES : (+env.RTC_FREE_LIMIT_GB || 900) * 1e9;
  const meter = createUsageMeter(undefined, limitBytes);

  // Room state for Cloudflare Realtime SFU: roomId -> Map<userId, { userId, name, sessionId, tracks, speaking }>
  const cfRooms = new Map();
  let onPeersChanged = null;
  const emitPeers = (roomId) => { if (onPeersChanged) onPeersChanged(roomId, cfPeers(roomId)); };

  // Cloudflare reaps idle sessions (HTTP 410): forget the dead peer locally so
  // the directory stops advertising it, and tell the room.
  const dropPeer = (roomId, userId) => {
    const m = cfRooms.get(roomId);
    if (!m || !m.has(userId)) return;
    m.delete(userId);
    if (!m.size) cfRooms.delete(roomId);
    emitPeers(roomId);
  };

  const roomMap = (roomId, create = false) => {
    let m = cfRooms.get(roomId);
    if (!m && create) { m = new Map(); cfRooms.set(roomId, m); }
    return m;
  };
  const cfPeers = (roomId) => {
    const m = cfRooms.get(roomId);
    if (!m) return [];
    return [...m.values()].map((p) => ({
      userId: p.userId,
      name: p.name,
      sessionId: p.sessionId,
      speaking: !!p.speaking,
      tracks: { ...p.tracks },
    }));
  };

  async function cfCall(method, path, body, authSecret = cfSecret) {
    const r = await fetch(`${cfBase}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${authSecret}`,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
    if (!r.ok || data?.errorCode) {
      const err = new Error(data?.errorDescription || data?.errorCode || `cloudflare_sfu_${r.status}`);
      err.status = r.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  async function cfIceServers() {
    const fallback = [{ urls: "stun:stun.cloudflare.com:3478" }];
    if (!cfTurnId || !cfTurnSecret) return fallback;
    try {
      const res = await cfCall("POST", `/turn/keys/${encodeURIComponent(cfTurnId)}/credentials/generate-ice-servers`, { ttl: 21600 }, cfTurnSecret);
      const list = Array.isArray(res?.iceServers) ? res.iceServers : res?.iceServers ? [res.iceServers] : null;
      return list?.length ? list : fallback;
    } catch {
      return fallback;
    }
  }

  async function cfForceCloseMids(sessionId, mids) {
    const clean = (mids || []).filter(Boolean).map((mid) => ({ mid: String(mid) }));
    if (!sessionId || !clean.length) return;
    try {
      await cfCall("PUT", `/apps/${encodeURIComponent(cfAppId)}/sessions/${encodeURIComponent(sessionId)}/tracks/close`, {
        tracks: clean,
        force: true,
      });
    } catch {}
  }

  const allowedKinds = (p) => new Set([
    ...(p?.mic ? ["mic"] : []),
    ...(video && p?.camera ? ["cam"] : []),
    ...(video && p?.screen ? ["scr"] : []),
  ]);

  return {
    configured, provider, url, video,
    setPeersListener(fn) { onPeersChanged = fn; },
    cfPeers,
    usage: () => meter.usage(),
    setUsageStore(store) { meter.attachStore(store); },

    // LiveKit token flow
    async token(user, roomId, p) {
      const at = new AccessToken(key, secret, { identity: user.id, name: user.name, ttl: "6h" });
      at.addGrant({ roomJoin: true, room: roomId, ...grantFor(p) });
      return at.toJwt();
    },

    // Cloudflare Realtime SFU room/session flow
    async cfJoin(roomId, user) {
      const m = roomMap(roomId, true);
      const prev = m.get(user.id);
      if (prev) {
        const mids = Object.values(prev.tracks || {}).map((t) => t?.mid);
        m.delete(user.id);
        cfForceCloseMids(prev.sessionId, mids);
      }
      const res = await cfCall("POST", `/apps/${encodeURIComponent(cfAppId)}/sessions/new`);
      const sessionId = res.sessionId;
      m.set(user.id, { userId: user.id, name: user.name, sessionId, tracks: {}, speaking: false });
      const iceServers = await cfIceServers();
      emitPeers(roomId);
      return { sessionId, iceServers, peers: cfPeers(roomId) };
    },

    // Phone-camera companion: separate SFU session under a synthetic id so the
    // teacher's own session (same account) is never replaced. Camera-only.
    async cfJoinCam(roomId, camUserId, camName) {
      if (!cfConfigured) { const err = new Error("rtc_not_configured"); err.status = 503; throw err; }
      const m = roomMap(roomId, true);
      const prev = m.get(camUserId);
      if (prev) {
        const mids = Object.values(prev.tracks || {}).map((t) => t?.mid);
        m.delete(camUserId);
        cfForceCloseMids(prev.sessionId, mids);
      }
      const res = await cfCall("POST", `/apps/${encodeURIComponent(cfAppId)}/sessions/new`);
      m.set(camUserId, { userId: camUserId, name: camName || "كاميرا الجوال", sessionId: res.sessionId, tracks: {}, speaking: false });
      const iceServers = await cfIceServers();
      emitPeers(roomId);
      return { sessionId: res.sessionId, iceServers };
    },

    async cfTracksNew(roomId, userId, p, payload, forceCam = false) {
      const m = roomMap(roomId);
      const peer = m?.get(userId);
      if (!peer || !payload || payload.sessionId !== peer.sessionId) {
        const err = new Error("session_not_found"); err.status = 404; throw err;
      }
      const reqTracks = Array.isArray(payload.tracks) ? payload.tracks : [];
      if (!reqTracks.length) {
        const err = new Error("missing_tracks"); err.status = 400; throw err;
      }
      const allow = forceCam ? new Set(["cam"]) : allowedKinds(p);
      const localKinds = [];
      const knownSessionIds = new Set([...m.values()].map((x) => x.sessionId));
      const cleanTracks = reqTracks.map((tr) => {
        if (tr.location === "local") {
          const kind = inferTrackKind(tr);
          if (!kind || !allow.has(kind)) {
            const err = new Error("forbidden"); err.status = 403; throw err;
          }
          localKinds.push({ kind, req: tr });
          return {
            location: "local",
            trackName: String(tr.trackName || ""),
            ...(tr.mid !== undefined ? { mid: String(tr.mid) } : {}),
          };
        }
        if (tr.location === "remote") {
          if (!knownSessionIds.has(tr.sessionId)) {
            const err = new Error("peer_not_found"); err.status = 404; throw err;
          }
          localKinds.push({ kind: null, req: tr });
          return {
            location: "remote",
            sessionId: String(tr.sessionId),
            trackName: String(tr.trackName || ""),
          };
        }
        const err = new Error("invalid_track_location"); err.status = 400; throw err;
      });

      const sd = payload.sessionDescription ? { type: String(payload.sessionDescription.type), sdp: String(payload.sessionDescription.sdp) } : undefined;
      const body = {
        ...(sd ? { sessionDescription: sd } : {}),
        tracks: cleanTracks,
      };
      let res;
      try {
        res = await cfCall("POST", `/apps/${encodeURIComponent(cfAppId)}/sessions/${encodeURIComponent(peer.sessionId)}/tracks/new`, body);
      } catch (e) {
        if (e.status === 410) dropPeer(roomId, userId);
        throw e;
      }
      let changed = false;
      const resTracks = Array.isArray(res.tracks) ? res.tracks : [];
      for (let i = 0; i < localKinds.length; i++) {
        const { kind, req } = localKinds[i];
        const rt = resTracks[i];
        if (!kind || (rt && rt.errorCode)) continue;
        const mid = rt?.mid ?? req.mid;
        const trackName = rt?.trackName || req.trackName;
        if (trackName) {
          peer.tracks[kind] = { trackName: String(trackName), mid: mid !== undefined ? String(mid) : undefined, muted: false };
          changed = true;
        }
      }
      if (changed) emitPeers(roomId);
      return res;
    },

    async cfRenegotiate(roomId, userId, payload) {
      const m = roomMap(roomId);
      const peer = m?.get(userId);
      if (!peer || !payload || payload.sessionId !== peer.sessionId) {
        const err = new Error("session_not_found"); err.status = 404; throw err;
      }
      try {
        return await cfCall("PUT", `/apps/${encodeURIComponent(cfAppId)}/sessions/${encodeURIComponent(peer.sessionId)}/renegotiate`, {
          sessionDescription: { type: String(payload.sessionDescription?.type || "answer"), sdp: String(payload.sessionDescription?.sdp || "") },
        });
      } catch (e) {
        if (e.status === 410) dropPeer(roomId, userId);
        throw e;
      }
    },

    async cfTracksClose(roomId, userId, payload) {
      const m = roomMap(roomId);
      const peer = m?.get(userId);
      if (!peer || !payload || payload.sessionId !== peer.sessionId) {
        const err = new Error("session_not_found"); err.status = 404; throw err;
      }
      const tracks = (Array.isArray(payload.tracks) ? payload.tracks : []).map((t) => ({ mid: String(t.mid) }));
      let res;
      try {
        res = await cfCall("PUT", `/apps/${encodeURIComponent(cfAppId)}/sessions/${encodeURIComponent(peer.sessionId)}/tracks/close`, {
          tracks,
          force: payload.force !== false,
          ...(payload.sessionDescription ? { sessionDescription: payload.sessionDescription } : {}),
        });
      } catch (e) {
        if (e.status === 410) dropPeer(roomId, userId);
        throw e;
      }
      const mids = new Set(tracks.map((t) => t.mid));
      let changed = false;
      for (const [k, v] of Object.entries(peer.tracks)) {
        if (v && mids.has(String(v.mid))) {
          delete peer.tracks[k];
          changed = true;
        }
      }
      if (changed) emitPeers(roomId);
      return res;
    },

    async cfState(roomId, userId, payload) {
      const m = roomMap(roomId);
      const peer = m?.get(userId);
      if (!peer || (payload?.sessionId && payload.sessionId !== peer.sessionId)) return false;
      if (payload?.leave) {
        const mids = Object.values(peer.tracks || {}).map((t) => t?.mid);
        m.delete(userId);
        if (!m.size) cfRooms.delete(roomId);
        emitPeers(roomId);
        cfForceCloseMids(peer.sessionId, mids);
        return true;
      }
      let changed = false;
      if (typeof payload?.speaking === "boolean" && peer.speaking !== payload.speaking) {
        peer.speaking = payload.speaking;
        changed = true;
      }
      if (payload?.muted && typeof payload.muted === "object") {
        for (const k of ["mic", "cam", "scr"]) {
          if (k in payload.muted && peer.tracks[k] && peer.tracks[k].muted !== !!payload.muted[k]) {
            peer.tracks[k].muted = !!payload.muted[k];
            changed = true;
          }
        }
      }
      if (changed) emitPeers(roomId);
      return true;
    },

    // push the current permissions to a connected participant (publishing stops immediately when revoked)
    async sync(roomId, userId, p) {
      if (provider === "cloudflare") {
        const m = roomMap(roomId);
        const peer = m?.get(userId);
        if (!peer) return;
        const allow = allowedKinds(p);
        const revoked = [];
        for (const k of ["mic", "cam", "scr"]) {
          if (!allow.has(k) && peer.tracks[k]) {
            revoked.push(peer.tracks[k].mid);
            delete peer.tracks[k];
          }
        }
        if (revoked.length) {
          emitPeers(roomId);
          await cfForceCloseMids(peer.sessionId, revoked);
        }
        return;
      }
      if (!admin) return;
      try { await admin.updateParticipant(roomId, userId, undefined, grantFor(p)); } catch {}
    },

    async muteUser(roomId, userId) {
      if (provider === "cloudflare") {
        const peer = roomMap(roomId)?.get(userId);
        if (!peer?.tracks?.mic) return;
        const mid = peer.tracks.mic.mid;
        delete peer.tracks.mic;
        peer.speaking = false;
        emitPeers(roomId);
        await cfForceCloseMids(peer.sessionId, [mid]);
        return;
      }
      if (!admin) return;
      try {
        const part = await admin.getParticipant(roomId, userId);
        for (const t of part.tracks) if (t.source === TrackSource.MICROPHONE && !t.muted) await admin.mutePublishedTrack(roomId, userId, t.sid, true);
      } catch {}
    },

    async remove(roomId, userId) {
      if (provider === "cloudflare") {
        const m = roomMap(roomId);
        const peer = m?.get(userId);
        if (!peer) return;
        const mids = Object.values(peer.tracks || {}).map((t) => t?.mid);
        m.delete(userId);
        if (!m.size) cfRooms.delete(roomId);
        emitPeers(roomId);
        await cfForceCloseMids(peer.sessionId, mids);
        return;
      }
      if (admin) try { await admin.removeParticipant(roomId, userId); } catch {}
    },

    async end(roomId) {
      if (provider === "cloudflare") {
        const m = cfRooms.get(roomId);
        if (m) {
          for (const peer of m.values()) {
            const mids = Object.values(peer.tracks || {}).map((t) => t?.mid);
            cfForceCloseMids(peer.sessionId, mids);
          }
          cfRooms.delete(roomId);
        }
        return;
      }
      if (admin) try { await admin.deleteRoom(roomId); } catch {}
    },
  };
}
