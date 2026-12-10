// Phone-camera companion page. Opened from the teacher's one-time QR link.
// No account, no login, no board access: camera preview + publish only.
import { useEffect, useRef, useState } from "react";

function waitIce(pc, ms = 900) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (done) return; done = true; clearTimeout(t); resolve(); };
    const onState = () => { if (pc.iceGatheringState === "complete") finish(); };
    const onCand = (e) => { if (!e.candidate) finish(); };
    const t = setTimeout(finish, ms);
    pc.addEventListener("icegatheringstatechange", onState);
    pc.addEventListener("icecandidate", onCand);
  });
}

const post = (url, body, method = "POST") =>
  fetch(url, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => {
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(d.error || "error"); e.code = d.error; throw e; }
    return d;
  });

export default function PhoneCam({ token }) {
  const [phase, setPhase] = useState("preview"); // preview | starting | live | closed | expired | error
  const [err, setErr] = useState("");
  const [facing, setFacing] = useState("environment");
  const vid = useRef(null);
  const stream = useRef(null);
  const pc = useRef(null);
  const txRef = useRef(null);
  const sessionId = useRef(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (cancelled) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s;
        if (vid.current) vid.current.srcObject = s;
      } catch {
        if (!cancelled) { setErr("تعذر فتح الكاميرا. اسمح للمتصفح باستخدام الكاميرا ثم أعد فتح الرابط."); setPhase("error"); }
      }
    })();
    return () => {
      cancelled = true;
      stream.current?.getTracks().forEach((t) => t.stop());
      pc.current?.close();
    };
  }, []);

  // Best-effort hangup when the phone tab closes or goes away.
  useEffect(() => {
    const h = () => { if (pc.current) fetch(`/api/cam/${token}/close`, { method: "PUT", keepalive: true }).catch(() => {}); };
    window.addEventListener("pagehide", h);
    return () => window.removeEventListener("pagehide", h);
  }, [token]);

  const flip = async () => {
    const fm = facing === "environment" ? "user" : "environment";
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: fm }, audio: false });
      const nt = s.getVideoTracks()[0];
      const old = stream.current;
      stream.current = s;
      if (vid.current) vid.current.srcObject = s;
      if (txRef.current?.sender) await txRef.current.sender.replaceTrack(nt).catch(() => {});
      old?.getTracks().forEach((t) => t.stop());
      setFacing(fm);
    } catch {
      setErr("تعذر تبديل الكاميرا.");
    }
  };

  const goLive = async () => {
    if (!stream.current) return;
    setErr("");
    setPhase("starting");
    try {
      const d = await post(`/api/cam/${token}/session`);
      sessionId.current = d.sessionId;
      const peer = new RTCPeerConnection({ iceServers: d.iceServers });
      pc.current = peer;
      const track = stream.current.getVideoTracks()[0];
      if (!track) throw new Error("no_track");
      txRef.current = peer.addTransceiver(track, { direction: "sendonly" });
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await waitIce(peer, 900);
      const rd = await post(`/api/cam/${token}/tracks/new`, {
        sessionId: sessionId.current,
        sessionDescription: { type: peer.localDescription.type, sdp: peer.localDescription.sdp },
        tracks: [{ location: "local", kind: "cam", trackName: "cam-1", mid: String(txRef.current.mid) }],
      });
      if (rd.sessionDescription) await peer.setRemoteDescription(rd.sessionDescription);
      if (rd.requiresImmediateRenegotiation) {
        const ans = await peer.createAnswer();
        await peer.setLocalDescription(ans);
        await waitIce(peer, 800);
        await post(`/api/cam/${token}/renegotiate`, {
          sessionId: sessionId.current,
          sessionDescription: { type: peer.localDescription.type, sdp: peer.localDescription.sdp },
        }, "PUT");
      }
      setPhase("live");
    } catch (e) {
      pc.current?.close(); pc.current = null;
      if (e.code === "cam_link_expired") setPhase("expired");
      else if (e.code === "monthly_limit") { setErr("وصل البث إلى الحد المجاني لهذا الشهر. يتجدد مطلع الشهر القادم."); setPhase("error"); }
      else { setErr("تعذر بدء البث. أعد المحاولة."); setPhase("preview"); }
    }
  };

  const stop = async () => {
    try { await post(`/api/cam/${token}/close`, undefined, "PUT"); } catch {}
    pc.current?.close(); pc.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    setPhase("closed");
  };

  return (
    <div className="phonecam" dir="rtl">
      <div className="phonecam-head">كاميرا الجوال — ناجح</div>
      {phase !== "closed" && phase !== "expired" && phase !== "error" ? (
        <video ref={vid} autoPlay playsInline muted className={facing === "user" ? "mirrored" : ""} />
      ) : (
        <div className="phonecam-msg">
          {phase === "closed" && "تم إيقاف البث. يمكنك إغلاق هذه الصفحة."}
          {phase === "expired" && "انتهت صلاحية هذا الرابط أو استُخدم من قبل. اطلب من المعلم إنشاء رمز جديد."}
          {phase === "error" && err}
        </div>
      )}
      {err && phase !== "error" && <div className="phonecam-err">{err}</div>}
      {(phase === "preview" || phase === "starting" || phase === "live") && (
        <div className="phonecam-bar">
          {phase === "live" ? (
            <button type="button" className="phonecam-stop" onClick={stop}>إيقاف البث</button>
          ) : (
            <button type="button" className="phonecam-go" disabled={phase === "starting"} onClick={goLive}>
              {phase === "starting" ? "جارٍ الاتصال…" : "بدء البث إلى السبورة"}
            </button>
          )}
          <button type="button" className="phonecam-flip" onClick={flip}>قلب الكاميرا</button>
        </div>
      )}
      {phase === "live" && <div className="phonecam-live">الكاميرا تظهر الآن على السبورة</div>}
    </div>
  );
}
