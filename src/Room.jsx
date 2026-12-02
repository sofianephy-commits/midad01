import React, { useCallback, useEffect, useRef, useState } from "react";
import { Excalidraw, reconcileElements, exportToBlob, CaptureUpdateAction } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import { api, getToken, nav } from "./api.js";
import { useT } from "./i18n.jsx";

const COLORS = ["#e03131", "#2f9e44", "#1971c2", "#f08c00", "#9c36b5", "#0c8599"];
const colorOf = (id) => COLORS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];

export default function Room({ roomId, user }) {
  const { t } = useT();
  const [api_, setApi] = useState(null);
  const [status, setStatus] = useState("connecting");
  const [role, setRole] = useState("participant");
  const [peers, setPeers] = useState([]);
  const [pages, setPages] = useState([]);
  const [pageId, setPageId] = useState(null);
  const [roomInfo, setRoomInfo] = useState(null);
  const [members, setMembers] = useState([]);
  const [side, setSide] = useState(window.innerWidth > 700);
  const [notice, setNotice] = useState("");
  const [ended, setEnded] = useState(false);
  const [saved, setSaved] = useState(true);

  const ws = useRef(null); const scenes = useRef(new Map()); const sent = useRef(new Map()); const sentFiles = useRef(new Set());
  const cur = useRef(null); const applying = useRef(false); const pending = useRef([]); const roleRef = useRef(role);
  const collab = useRef(new Map()); const saveTimer = useRef(null);
  roleRef.current = role;
  const manage = ["owner", "host", "cohost"].includes(role);

  const flash = (m) => { setNotice(m); setTimeout(() => setNotice(""), 3000); };
  const send = (m) => ws.current?.readyState === 1 && ws.current.send(JSON.stringify(m));

  const loadPage = useCallback((id) => {
    if (!api_) return;
    cur.current = id; applying.current = true;
    const els = [...(scenes.current.get(id)?.values() || [])];
    api_.updateScene({ elements: els, captureUpdate: CaptureUpdateAction.NEVER });
    api_.history.clear();
    setTimeout(() => { applying.current = false; }, 0);
  }, [api_]);

  // Connection with auto-reconnect; on reconnect the server state is merged in with version rules, so nothing is lost or duplicated.
  useEffect(() => {
    if (!api_) return;
    let closed = false, retry = 0, timer;
    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const s = new WebSocket(`${proto}://${location.host}/ws?room=${roomId}&token=${getToken()}`);
      ws.current = s;
      s.onopen = () => { retry = 0; setStatus("connected"); };
      s.onclose = (ev) => {
        if (closed) return;
        if (ev.code === 4001 || ev.code === 4003 || ev.code === 4002) { setEnded(true); return; }
        setStatus("reconnecting"); timer = setTimeout(connect, Math.min(1000 * 2 ** retry++, 8000));
      };
      s.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.t === "init") {
          setRole(m.role); setPeers(m.peers); setRoomInfo((r) => ({ ...r, name: m.name, locked: m.locked }));
          // merge: server version vs anything edited locally while offline
          const list = [];
          for (const p of m.pages) {
            const local = scenes.current.get(p.id) || new Map();
            const merged = new Map(p.elements.map((e) => [e.id, e]));
            for (const [id, e] of local) { const r = merged.get(id); if (!r || e.version > r.version) { merged.set(id, e); } }
            scenes.current.set(p.id, merged); list.push({ id: p.id, name: p.name });
            // push offline edits the server doesn't have
            const up = [...merged.values()].filter((e) => { const r = p.elements.find((x) => x.id === e.id); return !r || e.version > r.version; });
            if (up.length && ["owner", "host", "cohost", "participant"].includes(m.role)) s.send(JSON.stringify({ t: "scene", page: p.id, elements: up }));
          }
          setPages(list);
          setPageId((old) => { const id = list.find((p) => p.id === old) ? old : list[0].id; return id; });
          for (const f of m.files) { api_.addFiles([{ id: f.id, mimeType: f.mime, dataURL: f.data, created: Date.now() }]); sentFiles.current.add(f.id); }
          setTimeout(() => cur.current && loadPage(cur.current), 0);
        } else if (m.t === "scene") {
          let mp = scenes.current.get(m.page); if (!mp) { mp = new Map(); scenes.current.set(m.page, mp); }
          if (m.page === cur.current) {
            const local = api_.getSceneElementsIncludingDeleted();
            const merged = reconcileElements(local, m.elements, api_.getAppState());
            applying.current = true;
            api_.updateScene({ elements: merged, captureUpdate: CaptureUpdateAction.NEVER });
            setTimeout(() => { applying.current = false; }, 0);
          }
          for (const e of m.elements) { mp.set(e.id, e); sent.current.set(e.id, e.version); }
        } else if (m.t === "pages") {
          setPages(m.pages);
          for (const p of m.pages) if (!scenes.current.has(p.id)) scenes.current.set(p.id, new Map());
          setPageId((old) => (m.pages.find((p) => p.id === old) ? old : m.pages[0].id));
        } else if (m.t === "file") { api_.addFiles([{ id: m.id, mimeType: m.mime, dataURL: m.data, created: Date.now() }]); sentFiles.current.add(m.id);
        } else if (m.t === "presence") { setPeers(m.peers);
        } else if (m.t === "cursor") {
          if (m.page !== cur.current) return;
          collab.current.set(m.id, { pointer: { x: m.x, y: m.y, tool: "pointer" }, username: m.name, color: { background: colorOf(m.id), stroke: colorOf(m.id) } });
          api_.updateScene({ collaborators: new Map(collab.current) });
        } else if (m.t === "role") { setRole(m.role); flash(t.roles[m.role]);
        } else if (m.t === "room") { setRoomInfo((r) => ({ ...r, name: m.name, locked: m.locked }));
        } else if (m.t === "denied") { flash(t.denied);
        } else if (m.t === "error") { flash(t.errors[m.error] || m.error);
        } else if (m.t === "ended") { setEnded(true); }
      };
    };
    connect();
    return () => { closed = true; clearTimeout(timer); ws.current?.close(); };
  }, [api_, roomId]);

  useEffect(() => { if (pageId && api_) { loadPage(pageId); collab.current.clear(); api_.updateScene({ collaborators: new Map() }); } }, [pageId, api_]);
  useEffect(() => { api("/rooms/" + roomId).then((r) => { setRoomInfo((x) => ({ ...x, ...r.room })); setMembers(r.members || []); }).catch(() => setEnded(true)); }, [roomId, role]);

  const onChange = (elements, _app, files) => {
    if (applying.current || !cur.current) return;
    const mp = scenes.current.get(cur.current) || new Map(); scenes.current.set(cur.current, mp);
    const changed = [];
    for (const e of elements) { if (sent.current.get(e.id) !== e.version) { sent.current.set(e.id, e.version); mp.set(e.id, e); changed.push(e); } }
    if (changed.length && roleRef.current !== "viewer") { send({ t: "scene", page: cur.current, elements: changed }); setSaved(false); clearTimeout(saveTimer.current); saveTimer.current = setTimeout(() => setSaved(true), 1200); }
    for (const f of Object.values(files || {})) if (!sentFiles.current.has(f.id) && roleRef.current !== "viewer") { sentFiles.current.add(f.id); send({ t: "file", id: f.id, mime: f.mimeType, data: f.dataURL }); }
  };
  const lastCursor = useRef(0);
  const onPointer = (p) => { const n = Date.now(); if (n - lastCursor.current > 50) { lastCursor.current = n; send({ t: "cursor", page: cur.current, x: p.pointer.x, y: p.pointer.y }); } };

  async function copyInvite() { await navigator.clipboard?.writeText(`${location.origin}/join/${roomInfo.inviteToken}`); flash(t.copied); }
  async function exportPng() {
    const els = api_.getSceneElements(); const blob = await exportToBlob({ elements: els, appState: { ...api_.getAppState(), exportBackground: true }, files: api_.getFiles(), mimeType: "image/png" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${roomInfo?.name || "board"}.png`; a.click();
  }
  const setRoleFor = (uid, r) => api(`/rooms/${roomId}/members/${uid}`, { method: "PATCH", body: { role: r } }).then(() => api("/rooms/" + roomId).then((x) => setMembers(x.members || []))).catch((e) => flash(t.errors[e.code] || t.err));
  const ban = (uid) => api(`/rooms/${roomId}/members/${uid}`, { method: "PATCH", body: { ban: true } }).then(() => api("/rooms/" + roomId).then((x) => setMembers(x.members || [])));
  const toggleLock = () => api("/rooms/" + roomId, { method: "PATCH", body: { locked: !roomInfo.locked } }).then((r) => setRoomInfo((x) => ({ ...x, ...r.room })));

  if (ended) return <div className="card"><div>{t.ended}</div><button className="primary" onClick={() => nav("/")}>{t.back}</button></div>;
  const memberRoles = new Map(members.map((m) => [m.user_id, m]));
  return (
    <div className="room">
      <div className="bar">
        <button onClick={() => nav("/")}>←</button><b>{roomInfo?.name}</b>
        <span className="muted"><span className="dot" style={{ background: status === "connected" ? "#2f9e44" : "#f08c00" }} />{status === "connected" ? t.connected : t.reconnecting} · {saved ? t.saved : "…"}</span>
        <span className="grow" />
        {manage && roomInfo?.inviteToken && <button onClick={copyInvite}>{t.copyInvite}</button>}
        {manage && <button onClick={toggleLock}>{roomInfo?.locked ? t.unlock : t.lock}</button>}
        <button onClick={exportPng}>{t.export}</button>
        <button onClick={() => setSide(!side)}>👥 {peers.length}</button>
      </div>
      {role === "viewer" && <div className="banner">{t.viewOnly}</div>}
      {notice && <div className="banner">{notice}</div>}
      <div className="main">
        <div className="board" dir="ltr">
          <Excalidraw excalidrawAPI={setApi} onChange={onChange} onPointerUpdate={onPointer} viewModeEnabled={role === "viewer"} langCode={document.documentElement.lang === "ar" ? "ar-SA" : "en"} isCollaborating UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false } }} />
        </div>
        <div className={"side" + (side ? "" : " closed")}>
          <b>{t.participants} ({peers.length})</b>
          {peers.map((p) => { const m = memberRoles.get(p.id); return (
            <div className="peer" key={p.id}>
              <span><span className="dot" style={{ background: colorOf(p.id) }} />{p.name}{p.id === user.id ? " ★" : ""}</span>
              {manage && m && p.id !== user.id && p.role !== "owner" ? (
                <span className="row">
                  <select value={m.role} onChange={(e) => setRoleFor(p.id, e.target.value)}>{["host", "cohost", "participant", "viewer"].map((r) => <option key={r} value={r}>{t.roles[r]}</option>)}</select>
                  <button className="danger" onClick={() => ban(p.id)}>{t.ban}</button>
                </span>) : <span className="muted">{t.roles[p.role]}</span>}
            </div>); })}
        </div>
      </div>
      <div className="pagesbar">
        {pages.map((p) => <button key={p.id} className={"pagetab" + (p.id === pageId ? " on" : "")} onClick={() => setPageId(p.id)}>{p.name}</button>)}
        {manage && <>
          <button onClick={() => send({ t: "page-add" })}>＋ {t.addPage}</button>
          <button onClick={() => send({ t: "page-duplicate", page: pageId })}>{t.dupPage}</button>
          <button onClick={() => { const n = prompt(t.renPage, pages.find((p) => p.id === pageId)?.name); if (n) send({ t: "page-rename", page: pageId, name: n }); }}>{t.renPage}</button>
          <button onClick={() => send({ t: "page-move", page: pageId, dir: -1 })}>◀</button>
          <button onClick={() => send({ t: "page-move", page: pageId, dir: 1 })}>▶</button>
          <button className="danger" onClick={() => { if (confirm(t.confirmClear)) send({ t: "clear", page: pageId }); }}>{t.clearPage}</button>
          <button className="danger" onClick={() => send({ t: "page-delete", page: pageId })}>{t.delPage}</button>
        </>}
      </div>
    </div>
  );
}
