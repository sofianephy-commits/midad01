import { api } from "./api.js";

const SOURCE_TO_KIND = { microphone: "mic", camera: "cam", screen_share: "scr" };
const KIND_TO_SOURCE = { mic: "microphone", cam: "camera", scr: "screen_share" };

class CfTrackWrapper {
  constructor(track) {
    this.mediaTrack = track;
  }
  attach(el) {
    if (!el || !this.mediaTrack) return;
    const tr = this.mediaTrack;
    const cur = el.srcObject;
    if (!(cur instanceof MediaStream && cur.getTracks()[0] === tr)) {
      el.srcObject = new MediaStream([tr]);
    }
  }
  detach(el) {
    if (!el) return;
    if (el.srcObject) el.srcObject = null;
  }
}

class CfParticipant {
  constructor(identity, name) {
    this.identity = identity;
    this.name = name || "?";
    this.isSpeaking = false;
    this._listeners = new Map();
    this._pubs = new Map(); // source -> { source, track, rawTrack, stream, trackName, mid, isMuted }
  }
  on(ev, fn) {
    let set = this._listeners.get(ev);
    if (!set) { set = new Set(); this._listeners.set(ev, set); }
    set.add(fn);
  }
  off(ev, fn) {
    this._listeners.get(ev)?.delete(fn);
  }
  emit(ev) {
    this._listeners.get(ev)?.forEach((fn) => { try { fn(); } catch {} });
  }
  getTrackPublication(source) {
    return this._pubs.get(source) || null;
  }
}

class CfLocalParticipant extends CfParticipant {
  constructor(room, identity, name) {
    super(identity, name);
    this._room = room;
  }
  get isMicrophoneEnabled() { return !!this._pubs.get("microphone"); }
  get isCameraEnabled() { return !!this._pubs.get("camera"); }
  get isScreenShareEnabled() { return !!this._pubs.get("screen_share"); }
  setMicrophoneEnabled(on) { return this._room._setLocal("mic", !!on); }
  setCameraEnabled(on) { return this._room._setLocal("cam", !!on); }
  setScreenShareEnabled(on) { return this._room._setLocal("scr", !!on); }
}

function waitIce(pc, ms = 900) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(t);
      pc.removeEventListener("icegatheringstatechange", onState);
      pc.removeEventListener("icecandidate", onCand);
      resolve();
    };
    const onState = () => { if (pc.iceGatheringState === "complete") finish(); };
    const onCand = (e) => { if (!e.candidate) finish(); };
    const t = setTimeout(finish, ms);
    pc.addEventListener("icegatheringstatechange", onState);
    pc.addEventListener("icecandidate", onCand);
  });
}

export class CfRoom {
  constructor({ roomId, userId, userName, audioDeviceId, videoDeviceId }) {
    this.roomId = roomId;
    this.userId = userId;
    this.localParticipant = new CfLocalParticipant(this, userId, userName);
    this.remoteParticipants = new Map();
    this.audioDeviceId = audioDeviceId || "";
    this.videoDeviceId = videoDeviceId || "";
    this.sessionId = null;
    this.pc = null;
    this._seq = 0;
    this._closed = false;
    this._queue = Promise.resolve();
    this._listeners = new Map();
    this._attemptedSubs = new Set();
    this._midMeta = new Map();
    this._remoteSubs = new Map(); // `${sessionId}:${trackName}` -> sub info
    this._vadCleanup = null;
  }

  on(ev, fn) {
    let set = this._listeners.get(ev);
    if (!set) { set = new Set(); this._listeners.set(ev, set); }
    set.add(fn);
  }
  off(ev, fn) {
    this._listeners.get(ev)?.delete(fn);
  }
  _emit(ev, arg) {
    this._listeners.get(ev)?.forEach((fn) => { try { fn(arg); } catch {} });
  }
  _notify(ev = "trackSubscribed") {
    this.localParticipant.emit(ev);
    this._emit(ev);
  }
  _enqueue(fn) {
    const run = async () => {
      if (this._closed || !this.pc || !this.sessionId) return;
      return fn();
    };
    const next = this._queue.then(run, run);
    this._queue = next.catch(() => {});
    return next;
  }

  async connect() {
    const res = await api(`/rooms/${this.roomId}/cf/session`, { method: "POST" });
    if (this._closed) return;
    this.sessionId = res.sessionId;
    const pc = new RTCPeerConnection({
      iceServers: res.iceServers?.length ? res.iceServers : [{ urls: "stun:stun.cloudflare.com:3478" }],
      bundlePolicy: "max-bundle",
    });
    this.pc = pc;
    pc.onconnectionstatechange = () => {
      if (this._closed) return;
      if (pc.connectionState === "connected") this._emit("reconnected");
      else if (pc.connectionState === "connecting" || pc.connectionState === "disconnected") this._emit("reconnecting");
      else if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        this._emit("disconnected");
      }
    };
    pc.ontrack = (ev) => {
      const mid = ev.transceiver?.mid != null ? String(ev.transceiver.mid) : null;
      const meta = mid ? this._midMeta.get(mid) : null;
      if (!meta) return;
      const rp = this.remoteParticipants.get(meta.userId);
      if (!rp) return;
      const source = KIND_TO_SOURCE[meta.kind];
      if (!source) return;
      const wrapper = new CfTrackWrapper(ev.track);
      rp._pubs.set(source, { source, track: wrapper, rawTrack: ev.track, isMuted: !!meta.muted, mid, trackName: meta.trackName });
      const sub = this._remoteSubs.get(meta.subKey);
      if (sub) { sub.rawTrack = ev.track; sub.wrapper = wrapper; }
      rp.emit("trackSubscribed");
      this._emit("trackSubscribed");
    };
    this.syncPeers(res.peers || []);
  }

  _startVad(stream) {
    this._stopVad();
    try {
      const ac = new AudioContext();
      const an = ac.createAnalyser();
      ac.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      let last = false;
      const id = setInterval(() => {
        if (this._closed || !this.localParticipant.isMicrophoneEnabled) return;
        an.getByteTimeDomainData(buf);
        let peak = 0;
        for (let i = 0; i < buf.length; i++) {
          const d = Math.abs(buf[i] - 128);
          if (d > peak) peak = d;
        }
        const speaking = peak / 128 > 0.04;
        if (speaking !== last) {
          last = speaking;
          this.localParticipant.isSpeaking = speaking;
          this.localParticipant.emit("isSpeakingChanged");
          this._emit("activeSpeakersChanged");
          api(`/rooms/${this.roomId}/cf/state`, {
            method: "POST",
            body: { sessionId: this.sessionId, speaking },
          }).catch(() => {});
        }
      }, 220);
      this._vadCleanup = () => {
        clearInterval(id);
        ac.close().catch(() => {});
        if (this.localParticipant.isSpeaking) {
          this.localParticipant.isSpeaking = false;
          this.localParticipant.emit("isSpeakingChanged");
          api(`/rooms/${this.roomId}/cf/state`, {
            method: "POST",
            body: { sessionId: this.sessionId, speaking: false },
          }).catch(() => {});
        }
      };
    } catch {}
  }

  _stopVad() {
    this._vadCleanup?.();
    this._vadCleanup = null;
  }

  async _setLocal(kind, on) {
    const source = KIND_TO_SOURCE[kind];
    if (!source || this._closed || !this.pc) return;
    const cur = this.localParticipant._pubs.get(source);
    if (on) {
      if (cur) return;
      let stream;
      if (kind === "mic") {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            ...(this.audioDeviceId ? { deviceId: { exact: this.audioDeviceId } } : {}),
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
      } else if (kind === "cam") {
        stream = await navigator.mediaDevices.getUserMedia({
          video: this.videoDeviceId ? { deviceId: { exact: this.videoDeviceId } } : true,
          audio: false,
        });
      } else {
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      }
      const rawTrack = kind === "mic" ? stream.getAudioTracks()[0] : stream.getVideoTracks()[0];
      if (!rawTrack) {
        stream.getTracks().forEach((t) => t.stop());
        throw new Error("no_track");
      }
      if (this._closed || !this.pc) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      if (kind === "scr") {
        rawTrack.onended = () => { this._setLocal("scr", false).catch(() => {}); };
      }
      const trackName = `${kind}-${++this._seq}`;
      const wrapper = new CfTrackWrapper(rawTrack);
      const entry = { source, track: wrapper, rawTrack, stream, trackName, mid: null, tx: null, isMuted: false };
      this.localParticipant._pubs.set(source, entry);
      if (kind === "mic") this._startVad(stream);
      this._notify("localTrackPublished");

      try {
        await this._enqueue(async () => {
          if (!this.localParticipant._pubs.has(source)) return;
          try {
            await this._negotiatePublish(kind, entry);
          } catch (e) {
            if (!this._deadSession(e)) throw e;
            console.warn("cf session expired during publish, rejoining", e);
            await this._rejoin();
          }
        });
      } catch (e) {
        this._cleanupLocal(kind);
        throw e;
      }
    } else {
      if (!cur) return;
      this._cleanupLocal(kind);
      const mid = cur.mid;
      await this._enqueue(async () => {
        try { await cur.tx?.sender?.replaceTrack(null); } catch {}
        if (mid) {
          await api(`/rooms/${this.roomId}/cf/tracks/close`, {
            method: "PUT",
            body: { sessionId: this.sessionId, tracks: [{ mid }], force: true },
          }).catch(() => {});
        }
      });
    }
  }

  _deadSession(e) {
    return !!e && (e.status === 410 || e.message === "session_not_found");
  }

  // Negotiate publishing one local track on the CURRENT session/pc. Safe to
  // re-run after a rejoin: entry.tx/mid are reset and the track is re-added.
  async _negotiatePublish(kind, entry) {
    const source = KIND_TO_SOURCE[kind];
    if (this._closed || !this.pc || !this.sessionId) return;
    if (!this.localParticipant._pubs.has(source)) return;
    const tx = this.pc.addTransceiver(entry.rawTrack, { direction: "sendonly" });
    entry.tx = tx;
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    await waitIce(this.pc, 900);
    entry.mid = String(tx.mid);
    const resp = await api(`/rooms/${this.roomId}/cf/tracks/new`, {
      method: "POST",
      body: {
        sessionId: this.sessionId,
        sessionDescription: { type: this.pc.localDescription.type, sdp: this.pc.localDescription.sdp },
        tracks: [{ location: "local", kind, trackName: entry.trackName, mid: entry.mid }],
      },
    });
    if (resp.sessionDescription) await this.pc.setRemoteDescription(resp.sessionDescription);
    if (resp.requiresImmediateRenegotiation) await this._answerRenegotiate();
  }

  // Cloudflare reaps sessions that sit idle without an established
  // PeerConnection (HTTP 410 on later calls). Drop the dead session, join a
  // fresh one, and re-publish the local tracks that are still live so audio
  // keeps working without a page refresh.
  async _rejoin() {
    if (this._closed) return;
    if (this._rejoinP) return this._rejoinP;
    this._rejoinP = (async () => {
      try {
        const entries = [];
        for (const kind of ["mic", "cam", "scr"]) {
          const entry = this.localParticipant._pubs.get(KIND_TO_SOURCE[kind]);
          if (entry && entry.rawTrack && entry.rawTrack.readyState === "live") {
            entry.tx = null;
            entry.mid = null;
            entries.push([kind, entry]);
          }
        }
        try { this.pc?.close(); } catch {}
        this.pc = null;
        this.sessionId = null;
        this._midMeta.clear();
        this._remoteSubs.clear();
        this._attemptedSubs.clear();
        this.remoteParticipants.clear();
        this._emit("reconnecting");
        await this.connect();
        for (const [kind, entry] of entries) await this._negotiatePublish(kind, entry);
        this._emit("reconnected");
      } finally {
        this._rejoinP = null;
      }
    })();
    return this._rejoinP;
  }

  _cleanupLocal(kind) {
    const source = KIND_TO_SOURCE[kind];
    const cur = this.localParticipant._pubs.get(source);
    if (!cur) return;
    if (kind === "mic") this._stopVad();
    cur.stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    this.localParticipant._pubs.delete(source);
    this._notify("localTrackUnpublished");
  }

  async _answerRenegotiate() {
    const ans = await this.pc.createAnswer();
    await this.pc.setLocalDescription(ans);
    await waitIce(this.pc, 800);
    await api(`/rooms/${this.roomId}/cf/renegotiate`, {
      method: "PUT",
      body: {
        sessionId: this.sessionId,
        sessionDescription: { type: this.pc.localDescription.type, sdp: this.pc.localDescription.sdp },
      },
    });
  }

  syncPeers(peers) {
    if (this._closed || !this.sessionId) return;
    const remoteList = (peers || []).filter((p) => p.userId !== this.userId);
    const activeIds = new Set(remoteList.map((p) => p.userId));
    let uiChanged = false;

    for (const [uid, rp] of this.remoteParticipants.entries()) {
      if (!activeIds.has(uid)) {
        this.remoteParticipants.delete(uid);
        rp.emit("trackUnsubscribed");
        uiChanged = true;
      }
    }

    const wantedKeys = new Set();
    const toSubscribe = [];

    for (const p of remoteList) {
      let rp = this.remoteParticipants.get(p.userId);
      if (!rp) {
        rp = new CfParticipant(p.userId, p.name);
        this.remoteParticipants.set(p.userId, rp);
        uiChanged = true;
      } else if (rp.name !== p.name) {
        rp.name = p.name;
        uiChanged = true;
      }
      if (rp.isSpeaking !== !!p.speaking) {
        rp.isSpeaking = !!p.speaking;
        rp.emit("isSpeakingChanged");
        uiChanged = true;
      }

      const tracks = p.tracks || {};
      for (const kind of ["mic", "cam", "scr"]) {
        const info = tracks[kind];
        const source = KIND_TO_SOURCE[kind];
        if (!info?.trackName) {
          if (rp._pubs.has(source)) {
            rp._pubs.delete(source);
            rp.emit("trackUnsubscribed");
            uiChanged = true;
          }
          continue;
        }
        const subKey = `${p.sessionId}:${info.trackName}`;
        wantedKeys.add(subKey);
        const existingPub = rp._pubs.get(source);
        if (existingPub && existingPub.isMuted !== !!info.muted) {
          existingPub.isMuted = !!info.muted;
          rp.emit(info.muted ? "trackMuted" : "trackUnmuted");
          uiChanged = true;
        }
        if (!this._attemptedSubs.has(subKey)) {
          this._attemptedSubs.add(subKey);
          toSubscribe.push({ userId: p.userId, sessionId: p.sessionId, kind, trackName: info.trackName, muted: !!info.muted, subKey });
        }
      }
    }

    const midsToClose = [];
    for (const [subKey, sub] of this._remoteSubs.entries()) {
      if (!wantedKeys.has(subKey)) {
        this._remoteSubs.delete(subKey);
        this._midMeta.delete(sub.mid);
        if (sub.mid) midsToClose.push(sub.mid);
        const rp = this.remoteParticipants.get(sub.userId);
        if (rp) {
          const source = KIND_TO_SOURCE[sub.kind];
          if (rp._pubs.get(source)?.trackName === sub.trackName) {
            rp._pubs.delete(source);
            rp.emit("trackUnsubscribed");
            uiChanged = true;
          }
        }
      }
    }

    if (uiChanged) this._emit("participantConnected");

    if (midsToClose.length) {
      this._enqueue(async () => {
        await api(`/rooms/${this.roomId}/cf/tracks/close`, {
          method: "PUT",
          body: { sessionId: this.sessionId, tracks: midsToClose.map((mid) => ({ mid })), force: true },
        }).catch((e) => { console.warn("cf tracks close failed", e); });
      });
    }

    if (toSubscribe.length) {
      this._enqueue(async () => {
        try {
          const resp = await api(`/rooms/${this.roomId}/cf/tracks/new`, {
            method: "POST",
            body: {
              sessionId: this.sessionId,
              tracks: toSubscribe.map((x) => ({ location: "remote", sessionId: x.sessionId, trackName: x.trackName })),
            },
          });
          const resTracks = Array.isArray(resp.tracks) ? resp.tracks : [];
          for (let i = 0; i < toSubscribe.length; i++) {
            const req = toSubscribe[i];
            const rt = resTracks[i];
            if (!rt || rt.errorCode || rt.mid === undefined || rt.mid === "") {
              // transient failure (e.g. track not flowing yet): let a later av-peers sync retry it
              if (rt && rt.errorCode) this._attemptedSubs.delete(req.subKey);
              continue;
            }
            const mid = String(rt.mid);
            this._midMeta.set(mid, req);
            this._remoteSubs.set(req.subKey, { ...req, mid });
          }
          if (resp.requiresImmediateRenegotiation && resp.sessionDescription) {
            await this.pc.setRemoteDescription(resp.sessionDescription);
            // Catch transceivers whose track arrived synchronously during setRemoteDescription
            for (const tx of this.pc.getTransceivers()) {
              const mid = tx.mid != null ? String(tx.mid) : null;
              const meta = mid ? this._midMeta.get(mid) : null;
              const tr = tx.receiver?.track;
              if (meta && tr) {
                const rp = this.remoteParticipants.get(meta.userId);
                const source = KIND_TO_SOURCE[meta.kind];
                if (rp && source && !rp._pubs.has(source)) {
                  const wrapper = new CfTrackWrapper(tr);
                  rp._pubs.set(source, { source, track: wrapper, rawTrack: tr, isMuted: !!meta.muted, mid, trackName: meta.trackName });
                  rp.emit("trackSubscribed");
                }
              }
            }
            await this._answerRenegotiate();
            this._emit("trackSubscribed");
          }
        } catch (e) {
          console.warn("cf pull failed", e);
          for (const x of toSubscribe) this._attemptedSubs.delete(x.subKey);
          if (this._deadSession(e) && !this._closed) {
            try { await this._rejoin(); } catch (err) { console.warn("cf rejoin failed", err); }
          }
        }
      }).catch(() => {});
    }
  }

  async disconnect() {
    if (this._closed) return;
    this._closed = true;
    const sid = this.sessionId;
    this._stopVad();
    for (const k of ["mic", "cam", "scr"]) {
      const source = KIND_TO_SOURCE[k];
      this.localParticipant._pubs.get(source)?.stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
      this.localParticipant._pubs.delete(source);
    }
    try { this.pc?.close(); } catch {}
    this.pc = null;
    this.remoteParticipants.clear();
    if (sid) {
      await api(`/rooms/${this.roomId}/cf/state`, {
        method: "POST",
        body: { sessionId: sid, leave: true },
        keepalive: true,
      }).catch(() => {});
    }
  }
}

