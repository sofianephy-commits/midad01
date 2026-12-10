import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  Headphones,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Video,
  VideoOff,
  MonitorUp,
  PhoneOff,
  Minimize2,
  Maximize2,
  X,
} from "lucide-react";
import { useUI } from "./ui.jsx";
import { api } from "./api.js";
import { CfRoom } from "./cfRtc.js";

// livekit-client is loaded from /vendor at runtime (keeps the main bundle small and the build light on memory)
let lkPromise;
const loadLk = () =>
  (lkPromise ||= new Promise((res, rej) => {
    if (window.LivekitClient) return res(window.LivekitClient);
    const sc = document.createElement("script");
    sc.src = "/vendor/livekit-client.umd.js";
    sc.onload = () => res(window.LivekitClient);
    sc.onerror = rej;
    document.head.appendChild(sc);
  }));
const Track = { Source: { Camera: "camera", ScreenShare: "screen_share", Microphone: "microphone" } };

function Tile({ p, pinned, onPin, you, speakerMuted, onAudioBlocked }) {
  const vref = useRef(null), aref = useRef(null);
  const [, force] = useState(0);
  useEffect(() => {
    const upd = () => force((n) => n + 1);
    const evs = [
      "trackMuted",
      "trackUnmuted",
      "trackSubscribed",
      "trackUnsubscribed",
      "localTrackPublished",
      "localTrackUnpublished",
      "isSpeakingChanged",
    ];
    evs.forEach((e) => p.on(e, upd));
    return () => evs.forEach((e) => p.off(e, upd));
  }, [p]);

  const cam = p.getTrackPublication(Track.Source.Camera);
  const scr = p.getTrackPublication(Track.Source.ScreenShare);
  const mic = p.getTrackPublication(Track.Source.Microphone);
  const vt = (scr?.track && !scr.isMuted ? scr : cam && !cam.isMuted ? cam : null)?.track;

  useEffect(() => {
    const el = vref.current;
    if (el && vt) {
      vt.attach(el);
      return () => vt.detach(el);
    }
  }, [vt]);

  useEffect(() => {
    const el = aref.current;
    if (el) el.muted = !!speakerMuted;
  }, [speakerMuted]);

  useEffect(() => {
    const tr = mic?.track;
    const el = aref.current;
    if (!you && tr && el) {
      tr.attach(el);
      el.muted = !!speakerMuted;
      const playRes = el.play?.();
      if (playRes && typeof playRes.catch === "function") {
        playRes.catch((err) => {
          if (err?.name === "NotAllowedError") onAudioBlocked?.();
        });
      }
      return () => tr.detach(el);
    }
  }, [mic?.track, you]);

  const muted = !mic || mic.isMuted;
  return (
    <div className={"tile" + (p.isSpeaking ? " speaking" : "") + (pinned ? " pinned" : "")} onClick={onPin}>
      {vt ? <video ref={vref} autoPlay playsInline muted /> : <div className="avatar">{(p.name || "?").slice(0, 1).toUpperCase()}</div>}
      <audio ref={aref} autoPlay />
      <div className="tname">
        {muted ? <MicOff size={12} /> : <Mic size={12} />}
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {p.name}{you ? " · ★" : ""}
        </span>
      </div>
    </div>
  );
}

export default function Av({ roomId, user, perms, t, event, avPeers, autoJoin = false, onNotice, onState, onNeedAudioUnlock, onCamTrack }) {
  const ui = useUI();
  const [provider, setProvider] = useState(null);
  const [video, setVideo] = useState(false);
  const [phase, setPhase] = useState("off"); // off | prejoin | connecting | on | error
  const [err, setErr] = useState("");
  const [parts, setParts] = useState([]);
  const [pin, setPin] = useState(null);
  const [collapsed, setCollapsed] = useState(false);
  const [state, setState] = useState("connected");
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [devs, setDevs] = useState({ mic: [], cam: [] });
  const [sel, setSel] = useState({ mic: "", cam: "" });
  const [level, setLevel] = useState(0);
  const [, tick] = useState(0);

  const room = useRef(null);
  const panelRef = useRef(null);
  const autoTriedRef = useRef(false);
  const preview = useRef(null);
  const pvid = useRef(null);
  const permsRef = useRef(perms);
  const avPeersRef = useRef(avPeers);
  const onUnlockRef = useRef(onNeedAudioUnlock);
  permsRef.current = perms;
  avPeersRef.current = avPeers;
  onUnlockRef.current = onNeedAudioUnlock;

  // Surface the phone-camera companion's video track to the board tile.
  const onCamTrackRef = useRef(onCamTrack);
  onCamTrackRef.current = onCamTrack;
  useEffect(() => {
    if (!onCamTrack) return;
    let last = null;
    const check = () => {
      const r = room.current;
      let tr = null;
      if (r) {
        for (const p of r.remoteParticipants.values()) {
          if (!String(p.identity).endsWith(":cam")) continue;
          const pub = p.getTrackPublication(Track.Source.Camera);
          if (pub?.track && !pub.isMuted) tr = pub.track;
        }
      }
      if (tr !== last) { last = tr; onCamTrackRef.current?.(tr); }
    };
    check();
    const iv = setInterval(check, 1200);
    return () => { clearInterval(iv); if (last) onCamTrackRef.current?.(null); };
  }, [onCamTrack]);

  const refresh = useCallback(() => {
    const r = room.current;
    if (r) setParts([r.localParticipant, ...r.remoteParticipants.values()]);
  }, []);

  const probePlayback = useCallback(() => {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ac = new AC();
      if (ac.state === "suspended") {
        ac.resume().catch(() => {});
        setTimeout(() => {
          if (ac.state === "suspended") setAudioBlocked(true);
          ac.close().catch(() => {});
        }, 120);
      } else {
        setAudioBlocked(false);
        ac.close().catch(() => {});
      }
    } catch {}
  }, []);

  const unlockAudio = useCallback(async () => {
    setSpeakerMuted(false);
    setAudioBlocked(false);
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        const ac = new AC();
        await ac.resume().catch(() => {});
        ac.close().catch(() => {});
      }
    } catch {}
    if (room.current?.startAudio) {
      await room.current.startAudio().catch(() => {});
    }
    let blocked = false;
    const audios = panelRef.current ? [...panelRef.current.querySelectorAll("audio")] : [];
    for (const el of audios) {
      el.muted = false;
      if (el.srcObject) {
        try {
          await el.play();
        } catch (e) {
          if (e?.name === "NotAllowedError") blocked = true;
        }
      }
    }
    if (blocked) setAudioBlocked(true);
  }, []);

  useEffect(() => {
    onUnlockRef.current?.(phase === "on" && audioBlocked ? unlockAudio : null);
  }, [phase, audioBlocked, unlockAudio]);

  useEffect(() => {
    if (phase !== "on" || !audioBlocked) return;
    const onFirstGesture = () => { unlockAudio(); };
    window.addEventListener("pointerdown", onFirstGesture, { capture: true, once: true });
    window.addEventListener("keydown", onFirstGesture, { capture: true, once: true });
    return () => {
      window.removeEventListener("pointerdown", onFirstGesture, { capture: true });
      window.removeEventListener("keydown", onFirstGesture, { capture: true });
    };
  }, [phase, audioBlocked, unlockAudio]);

  async function openPrejoin() {
    setPhase("prejoin");
    setErr("");
    try {
      const cfg = await api("/rtc");
      if (!cfg.configured) {
        setPhase("error");
        setErr(t.rtcOff);
        return;
      }
      setProvider(cfg.provider || "livekit");
      setVideo(!!cfg.video);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: !!(cfg.video && perms.camera) });
      preview.current = stream;
      if (pvid.current) pvid.current.srcObject = stream;
      const all = await navigator.mediaDevices.enumerateDevices();
      setDevs({
        mic: all.filter((d) => d.kind === "audioinput"),
        cam: all.filter((d) => d.kind === "videoinput"),
      });
      const ac = new AudioContext();
      const an = ac.createAnalyser();
      ac.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      const loop = () => {
        if (!preview.current) {
          ac.close();
          return;
        }
        an.getByteTimeDomainData(buf);
        setLevel(Math.max(...buf.map((v) => Math.abs(v - 128))) / 128);
        requestAnimationFrame(loop);
      };
      loop();
    } catch (e) {
      // permission denied / no device: still allow joining as a listener
      setErr(e.name === "NotAllowedError" ? t.permDenied : e.name === "NotFoundError" ? t.noDevice : t.err);
    }
  }

  const stopPreview = () => {
    preview.current?.getTracks().forEach((x) => x.stop());
    preview.current = null;
  };

  async function join(opts = {}) {
    const silent = !!opts?.silent;
    stopPreview();
    if (room.current) return;
    setPhase("connecting");
    try {
      const cfg = opts?.cfg || (await api("/rtc"));
      if (!cfg.configured) {
        if (silent) { setPhase("off"); return; }
        setPhase("error");
        setErr(t.rtcOff);
        return;
      }
      const activeProvider = cfg.provider || provider || "livekit";
      setProvider(activeProvider);
      setVideo(!!cfg.video);
      if (silent && !cfg.video) setCollapsed(true);

      if (activeProvider === "cloudflare") {
        const r = new CfRoom({
          roomId,
          userId: user.id,
          userName: user.name,
          audioDeviceId: sel.mic || "",
          videoDeviceId: sel.cam || "",
        });
        room.current = r;
        [
          "participantConnected",
          "participantDisconnected",
          "trackSubscribed",
          "trackUnsubscribed",
          "trackMuted",
          "trackUnmuted",
          "localTrackPublished",
          "localTrackUnpublished",
          "activeSpeakersChanged",
        ].forEach((e) =>
          r.on(e, () => {
            refresh();
            tick((n) => n + 1);
          })
        );
        r.on("reconnecting", () => setState("reconnecting"));
        r.on("reconnected", () => setState("connected"));
        r.on("disconnected", () => {
          setState("disconnected");
          setPhase("off");
          setAudioBlocked(false);
          onState?.(false);
        });
        await r.connect();
        if (avPeersRef.current?.length) r.syncPeers(avPeersRef.current);
        refresh();
        setPhase("on");
        onState?.(true);
        probePlayback();
        return;
      }
      const { url, token } = await api(`/rooms/${roomId}/rtc-token`, { method: "POST" });
      const { Room: LkRoom, RoomEvent } = await loadLk();
      const r = new LkRoom({
        adaptiveStream: true,
        dynacast: true,
        audioCaptureDefaults: { deviceId: sel.mic || undefined },
        videoCaptureDefaults: { deviceId: sel.cam || undefined },
      });
      room.current = r;
      [
        RoomEvent.ParticipantConnected,
        RoomEvent.ParticipantDisconnected,
        RoomEvent.TrackSubscribed,
        RoomEvent.TrackUnsubscribed,
        RoomEvent.TrackMuted,
        RoomEvent.TrackUnmuted,
        RoomEvent.LocalTrackPublished,
        RoomEvent.LocalTrackUnpublished,
        RoomEvent.ParticipantPermissionsChanged,
        RoomEvent.ActiveSpeakersChanged,
      ].forEach((e) =>
        r.on(e, () => {
          refresh();
          tick((n) => n + 1);
        })
      );
      r.on(RoomEvent.AudioPlaybackStatusChanged, () => {
        setAudioBlocked(!r.canPlaybackAudio);
      });
      r.on(RoomEvent.Reconnecting, () => setState("reconnecting"));
      r.on(RoomEvent.Reconnected, () => setState("connected"));
      r.on(RoomEvent.Disconnected, () => {
        setState("disconnected");
        setPhase("off");
        setAudioBlocked(false);
        onState?.(false);
      });
      r.on(RoomEvent.MediaDevicesError, () => onNotice(t.permDenied, "error"));
      await r.connect(url, token);
      if (r.canPlaybackAudio === false) setAudioBlocked(true);
      refresh();
      setPhase("on");
      onState?.(true);
      probePlayback();
    } catch {
      room.current = null;
      if (silent) {
        setPhase("off");
        return;
      }
      setPhase("error");
      setErr(t.err);
    }
  }

  useEffect(() => {
    if (!autoJoin || autoTriedRef.current) return;
    autoTriedRef.current = true;
    join({ silent: true });
  }, [autoJoin]);

  async function leave() {
    await room.current?.disconnect();
    room.current = null;
    setPhase("off");
    setAudioBlocked(false);
    onState?.(false);
  }

  useEffect(() => {
    if (room.current instanceof CfRoom) {
      room.current.syncPeers(avPeers || []);
      refresh();
      tick((n) => n + 1);
    }
  }, [avPeers, refresh]);

  useEffect(() => () => {
    stopPreview();
    room.current?.disconnect();
  }, []);

  async function toggle(kind) {
    const lp = room.current?.localParticipant;
    if (!lp) return;
    const need = { mic: perms.mic, cam: perms.camera, scr: perms.screen }[kind];
    if (!need) return onNotice(t.denied, "error");
    try {
      if (kind === "mic") await lp.setMicrophoneEnabled(!lp.isMicrophoneEnabled);
      if (kind === "cam") await lp.setCameraEnabled(!lp.isCameraEnabled);
      if (kind === "scr") await lp.setScreenShareEnabled(!lp.isScreenShareEnabled, { audio: true });
    } catch (e) {
      onNotice(e.name === "NotAllowedError" ? t.permDenied : e.name === "NotFoundError" ? t.noDevice : t.denied, "error");
    }
    tick((n) => n + 1);
  }

  useEffect(() => {
    if (!event || !room.current) return;
    const lp = room.current.localParticipant;
    if (event.t === "muted-by-host") {
      lp.setMicrophoneEnabled(false).catch(() => {});
      onNotice(t.mutedByHost);
    }
    if (event.t === "mic-invite") {
      ui.confirm(t.micInvite).then((yes) => {
        if (yes) toggle("mic");
      });
    }
  }, [event]);

  useEffect(() => {
    const lp = room.current?.localParticipant;
    if (!lp) return;
    if (!perms.mic && lp.isMicrophoneEnabled) lp.setMicrophoneEnabled(false).catch(() => {});
    if (!perms.camera && lp.isCameraEnabled) lp.setCameraEnabled(false).catch(() => {});
    if (!perms.screen && lp.isScreenShareEnabled) lp.setScreenShareEnabled(false).catch(() => {});
  }, [perms.mic, perms.camera, perms.screen]);

  if (phase === "off") {
    return (
      <button type="button" className="ghost sm" onClick={openPrejoin} title={t.joinAv}>
        <Headphones size={16} />
        <span className="hide-md">{t.joinAv}</span>
      </button>
    );
  }

  if (phase === "prejoin" || phase === "error") {
    return (
      <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) { stopPreview(); setPhase("off"); } }}>
        <div className="modal-card" role="dialog" aria-modal="true">
          <div className="modal-head">
            <h3>{t.avCheck}</h3>
            <button type="button" className="ghost icon-sm" onClick={() => { stopPreview(); setPhase("off"); }}>
              <X size={16} />
            </button>
          </div>
          {!err && video && (
            <video ref={pvid} autoPlay muted playsInline style={{ width: "100%", borderRadius: 10, background: "#000" }} />
          )}
          {!err && (
            <div className="field">
              <span className="field-label">{t.mic}</span>
              <div className="meter"><div style={{ width: Math.round(level * 100) + "%" }} /></div>
            </div>
          )}
          {devs.mic.length > 0 && (
            <div className="field">
              <select value={sel.mic} onChange={(e) => setSel({ ...sel, mic: e.target.value })}>
                <option value="">{t.defaultMic}</option>
                {devs.mic.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || d.deviceId.slice(0, 8)}</option>)}
              </select>
            </div>
          )}
          {video && devs.cam.length > 0 && (
            <div className="field">
              <select value={sel.cam} onChange={(e) => setSel({ ...sel, cam: e.target.value })}>
                <option value="">{t.defaultCam}</option>
                {devs.cam.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || d.deviceId.slice(0, 8)}</option>)}
              </select>
            </div>
          )}
          {err && <div className="field-err">{err}</div>}
          <div className="modal-actions">
            <button type="button" onClick={() => { stopPreview(); setPhase("off"); }}>{t.cancel}</button>
            {phase === "prejoin" && <button type="button" className="primary" onClick={() => join()}>{t.join}</button>}
          </div>
        </div>
      </div>
    );
  }

  if (phase === "connecting") return <span className="muted" style={{ padding: "0 6px" }}>{t.joining}</span>;

  const lp = room.current?.localParticipant;
  const pinned = parts.find((p) => p.identity === pin);
  const shown = pinned ? [pinned, ...parts.filter((p) => p !== pinned)] : parts;
  const speakingRemote = parts.find((p) => p !== lp && p.isSpeaking);
  const speakerOff = speakerMuted || audioBlocked;

  return (
    <>
      <span className="row" style={{ gap: 4 }}>
        <button
          type="button"
          className={!speakerOff ? "primary icon-sm" : audioBlocked ? "danger icon-sm" : "icon-sm"}
          onClick={() => (audioBlocked ? unlockAudio() : setSpeakerMuted((m) => !m))}
          title={speakerOff ? t.speakerOff : t.speakerOn}
          aria-label={speakerOff ? t.speakerOff : t.speakerOn}
        >
          {speakerOff ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>
        {speakingRemote && collapsed && (
          <span className="av-speaking-pill" title={speakingRemote.name}>
            {speakingRemote.name}
          </span>
        )}
        <button
          type="button"
          className={lp?.isMicrophoneEnabled ? "primary icon-sm" : "icon-sm"}
          disabled={!perms.mic}
          onClick={() => toggle("mic")}
          title={t.mic}
        >
          {lp?.isMicrophoneEnabled ? <Mic size={15} /> : <MicOff size={15} />}
        </button>
        {video && (
          <button
            type="button"
            className={lp?.isCameraEnabled ? "primary icon-sm" : "icon-sm"}
            disabled={!perms.camera}
            onClick={() => toggle("cam")}
            title={t.cam}
          >
            {lp?.isCameraEnabled ? <Video size={15} /> : <VideoOff size={15} />}
          </button>
        )}
        {video && (
          <button
            type="button"
            className={lp?.isScreenShareEnabled ? "primary icon-sm" : "icon-sm"}
            disabled={!perms.screen}
            onClick={() => toggle("scr")}
            title={t.screen}
          >
            <MonitorUp size={15} />
          </button>
        )}
        <button
          type="button"
          className="ghost icon-sm"
          onClick={() => setCollapsed(!collapsed)}
          title={collapsed ? t.showAvTiles : t.hideAvTiles}
        >
          {collapsed ? <Maximize2 size={14} /> : <Minimize2 size={14} />}
        </button>
        <button type="button" className="danger icon-sm" onClick={leave} title={t.leaveAv}>
          <PhoneOff size={14} />
        </button>
        {state !== "connected" && <span className="muted">{t.reconnecting}</span>}
      </span>
      <div ref={panelRef} className={"avpanel" + (collapsed ? " is-collapsed" : "")}>
        {shown.map((p) => (
          <Tile
            key={p.identity}
            p={p}
            you={p === lp}
            pinned={p.identity === pin}
            speakerMuted={speakerMuted}
            onAudioBlocked={() => setAudioBlocked(true)}
            onPin={() => setPin(pin === p.identity ? null : p.identity)}
          />
        ))}
      </div>
    </>
  );
}
