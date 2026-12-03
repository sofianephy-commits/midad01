import { useUI } from "./ui.jsx";
import React, { useEffect, useRef, useState, useCallback } from "react";
// livekit-client is loaded from /vendor at runtime (keeps the main bundle small and the build light on memory)
let lkPromise;
const loadLk = () => (lkPromise ||= new Promise((res, rej) => { if (window.LivekitClient) return res(window.LivekitClient); const sc = document.createElement("script"); sc.src = "/vendor/livekit-client.umd.js"; sc.onload = () => res(window.LivekitClient); sc.onerror = rej; document.head.appendChild(sc); }));
const Track = { Source: { Camera: "camera", ScreenShare: "screen_share", Microphone: "microphone" } };
import { api } from "./api.js";

function Tile({ p, pinned, onPin, you }) {
  const vref = useRef(null), aref = useRef(null);
  const [, force] = useState(0);
  useEffect(() => {
    const upd = () => force((n) => n + 1);
    const evs = ["trackMuted", "trackUnmuted", "trackSubscribed", "trackUnsubscribed", "localTrackPublished", "localTrackUnpublished", "isSpeakingChanged"];
    evs.forEach((e) => p.on(e, upd)); return () => evs.forEach((e) => p.off(e, upd));
  }, [p]);
  const cam = p.getTrackPublication(Track.Source.Camera), scr = p.getTrackPublication(Track.Source.ScreenShare), mic = p.getTrackPublication(Track.Source.Microphone);
  const vt = (scr?.track && !scr.isMuted ? scr : cam && !cam.isMuted ? cam : null)?.track;
  useEffect(() => { const el = vref.current; if (el && vt) { vt.attach(el); return () => vt.detach(el); } }, [vt]);
  useEffect(() => { const t = mic?.track; const el = aref.current; if (!you && t && el) { t.attach(el); return () => t.detach(el); } }, [mic?.track, you]);
  const muted = !mic || mic.isMuted;
  return (
    <div className={"tile" + (p.isSpeaking ? " speaking" : "") + (pinned ? " pinned" : "")} onClick={onPin}>
      {vt ? <video ref={vref} autoPlay playsInline muted /> : <div className="avatar">{(p.name || "?").slice(0, 1)}</div>}
      <audio ref={aref} autoPlay />
      <div className="tname">{muted ? "🔇 " : "🎙 "}{p.name}{you ? " ★" : ""}{scr ? " 🖥" : ""}</div>
    </div>
  );
}

export default function Av({ roomId, perms, t, event, onNotice, onState }) {
  const ui = useUI();
  const [video, setVideo] = useState(false);
  const [phase, setPhase] = useState("off"); // off | prejoin | connecting | on | error
  const [err, setErr] = useState("");
  const [parts, setParts] = useState([]);
  const [pin, setPin] = useState(null);
  const [collapsed, setCollapsed] = useState(false);
  const [state, setState] = useState("connected");
  const [devs, setDevs] = useState({ mic: [], cam: [] });
  const [sel, setSel] = useState({ mic: "", cam: "" });
  const [level, setLevel] = useState(0);
  const [, tick] = useState(0);
  const room = useRef(null); const lkRef = useRef(null); const preview = useRef(null); const pvid = useRef(null); const permsRef = useRef(perms);
  permsRef.current = perms;
  const refresh = useCallback(() => { const r = room.current; if (r) setParts([r.localParticipant, ...r.remoteParticipants.values()]); }, []);

  async function openPrejoin() {
    setPhase("prejoin"); setErr("");
    try {
      const cfg = await api("/rtc"); if (!cfg.configured) { setPhase("error"); setErr(t.rtcOff); return; }
      setVideo(!!cfg.video);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: !!(cfg.video && perms.camera) });
      preview.current = stream; if (pvid.current) pvid.current.srcObject = stream;
      const all = await navigator.mediaDevices.enumerateDevices();
      setDevs({ mic: all.filter((d) => d.kind === "audioinput"), cam: all.filter((d) => d.kind === "videoinput") });
      const ac = new AudioContext(); const an = ac.createAnalyser(); ac.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize); const loop = () => { if (!preview.current) { ac.close(); return; } an.getByteTimeDomainData(buf); setLevel(Math.max(...buf.map((v) => Math.abs(v - 128))) / 128); requestAnimationFrame(loop); }; loop();
    } catch (e) {
      // permission denied / no device: still allow joining as a listener
      setErr(e.name === "NotAllowedError" ? t.permDenied : e.name === "NotFoundError" ? t.noDevice : t.err);
    }
  }
  const stopPreview = () => { preview.current?.getTracks().forEach((x) => x.stop()); preview.current = null; };
  async function join() {
    stopPreview(); setPhase("connecting");
    try {
      const { url, token } = await api(`/rooms/${roomId}/rtc-token`, { method: "POST" });
      const { Room: LkRoom, RoomEvent } = await loadLk();
      const r = new LkRoom({ adaptiveStream: true, dynacast: true, audioCaptureDefaults: { deviceId: sel.mic || undefined }, videoCaptureDefaults: { deviceId: sel.cam || undefined } });
      room.current = r;
      [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.ParticipantPermissionsChanged, RoomEvent.ActiveSpeakersChanged].forEach((e) => r.on(e, () => { refresh(); tick((n) => n + 1); }));
      r.on(RoomEvent.Reconnecting, () => setState("reconnecting")); r.on(RoomEvent.Reconnected, () => setState("connected"));
      r.on(RoomEvent.Disconnected, () => { setState("disconnected"); setPhase("off"); onState?.(false); });
      r.on(RoomEvent.MediaDevicesError, () => onNotice(t.permDenied));
      await r.connect(url, token); refresh(); setPhase("on"); onState?.(true);
    } catch (e) { setPhase("error"); setErr(t.err); }
  }
  async function leave() { await room.current?.disconnect(); room.current = null; setPhase("off"); onState?.(false); }
  useEffect(() => () => { stopPreview(); room.current?.disconnect(); }, []);

  async function toggle(kind) {
    const lp = room.current?.localParticipant; if (!lp) return;
    const need = { mic: perms.mic, cam: perms.camera, scr: perms.screen }[kind];
    if (!need) return onNotice(t.denied);
    try {
      if (kind === "mic") await lp.setMicrophoneEnabled(!lp.isMicrophoneEnabled);
      if (kind === "cam") await lp.setCameraEnabled(!lp.isCameraEnabled);
      if (kind === "scr") await lp.setScreenShareEnabled(!lp.isScreenShareEnabled, { audio: true });
    } catch (e) { onNotice(e.name === "NotAllowedError" ? t.permDenied : e.name === "NotFoundError" ? t.noDevice : t.denied); }
    tick((n) => n + 1);
  }
  // Server-pushed events. A host can mute you or invite you to speak, but your mic only ever turns on by your own action.
  useEffect(() => {
    if (!event || !room.current) return;
    const lp = room.current.localParticipant;
    if (event.t === "muted-by-host") { lp.setMicrophoneEnabled(false).catch(() => {}); onNotice(t.mutedByHost); }
    if (event.t === "mic-invite") ui.confirm(t.micInvite).then((yes) => { if (yes) toggle("mic"); });
  }, [event]);
  // when a permission is revoked, stop the matching local track right away (the SFU also enforces it)
  useEffect(() => {
    const lp = room.current?.localParticipant; if (!lp) return;
    if (!perms.mic && lp.isMicrophoneEnabled) lp.setMicrophoneEnabled(false).catch(() => {});
    if (!perms.camera && lp.isCameraEnabled) lp.setCameraEnabled(false).catch(() => {});
    if (!perms.screen && lp.isScreenShareEnabled) lp.setScreenShareEnabled(false).catch(() => {});
  }, [perms.mic, perms.camera, perms.screen]);

  if (phase === "off") return <button onClick={openPrejoin}>🎥 {t.joinAv}</button>;
  if (phase === "prejoin" || phase === "error") return (
    <div className="modal"><div className="card" style={{ margin: 0 }}>
      <h3>{t.avCheck}</h3>
      {!err && video && <video ref={pvid} autoPlay muted playsInline style={{ width: "100%", borderRadius: 8, background: "#000" }} />}
      {!err && <div className="meter"><div style={{ width: Math.round(level * 100) + "%" }} /></div>}
      {devs.mic.length > 0 && <select value={sel.mic} onChange={(e) => setSel({ ...sel, mic: e.target.value })}><option value="">{t.defaultMic}</option>{devs.mic.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || d.deviceId.slice(0, 8)}</option>)}</select>}
      {video && devs.cam.length > 0 && <select value={sel.cam} onChange={(e) => setSel({ ...sel, cam: e.target.value })}><option value="">{t.defaultCam}</option>{devs.cam.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || d.deviceId.slice(0, 8)}</option>)}</select>}
      {err && <div className="err">{err}</div>}
      <div className="row">{phase === "prejoin" && <button className="primary" onClick={join}>{t.join}</button>}<button onClick={() => { stopPreview(); setPhase("off"); }}>{t.back}</button></div>
    </div></div>
  );
  if (phase === "connecting") return <span className="muted">{t.joining}</span>;
  const lp = room.current?.localParticipant;
  const pinned = parts.find((p) => p.identity === pin);
  const shown = pinned ? [pinned, ...parts.filter((p) => p !== pinned)] : parts;
  return (<>
    <span className="row">
      <button className={lp?.isMicrophoneEnabled ? "primary" : ""} disabled={!perms.mic} onClick={() => toggle("mic")} title={t.mic}>{lp?.isMicrophoneEnabled ? "🎙" : "🔇"}</button>
      {video && <button className={lp?.isCameraEnabled ? "primary" : ""} disabled={!perms.camera} onClick={() => toggle("cam")} title={t.cam}>📷</button>}
      {video && <button className={lp?.isScreenShareEnabled ? "primary" : ""} disabled={!perms.screen} onClick={() => toggle("scr")} title={t.screen}>🖥</button>}
      <button onClick={() => setCollapsed(!collapsed)}>{collapsed ? "▢" : "–"}</button>
      <button className="danger" onClick={leave}>{t.leaveAv}</button>
      {state !== "connected" && <span className="muted">{t.reconnecting}</span>}
    </span>
    {!collapsed && <div className="avpanel">{shown.map((p) => <Tile key={p.identity} p={p} you={p === lp} pinned={p.identity === pin} onPin={() => setPin(pin === p.identity ? null : p.identity)} />)}</div>}
  </>);
}
