import React, { useCallback, useEffect, useRef, useState } from "react";
import { Excalidraw, MainMenu, reconcileElements, exportToBlob, CaptureUpdateAction, convertToExcalidrawElements } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import { api, getToken, nav } from "./api.js";
import { useT } from "./i18n.jsx";
import Av from "./Av.jsx";
import { useUI } from "./ui.jsx";
import { renderPdf, latexToSvg, exportPagesPdf } from "./tools.js";

const COLORS = ["#e03131", "#2f9e44", "#1971c2", "#f08c00", "#9c36b5", "#0c8599"];
const colorOf = (id) => COLORS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const PERM_KEYS = ["tools", "draw", "erase", "text", "shapes", "upload", "move", "editAll", "pages", "chat", "export", "mic", "camera", "screen"];
const NO_PERMS = {};

export default function Room({ roomId, user }) {
  const { t } = useT(); const ui = useUI();
  const [api_, setApi] = useState(null);
  const [status, setStatus] = useState("connecting");
  const [role, setRole] = useState("participant");
  const [perms, setPerms] = useState(NO_PERMS);
  const [peers, setPeers] = useState([]);
  const [pages, setPages] = useState([]);
  const [pageId, setPageId] = useState(null);
  const [roomInfo, setRoomInfo] = useState(null);
  const [members, setMembers] = useState([]);
  const [side, setSide] = useState(window.innerWidth > 700);
  const [tab, setTab] = useState("people");
  const [ended, setEnded] = useState(false);
  const [pendingGuest, setPendingGuest] = useState(false);
  const [saved, setSaved] = useState(true);
  const [chat, setChat] = useState([]);
  const [chatText, setChatText] = useState("");
  const [open, setOpen] = useState(null);
  const [hand, setHand] = useState(false);
  const [shareView, setShareView] = useState(false);
  const [follow, setFollow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [avEvent, setAvEvent] = useState(null);

  const ws = useRef(null); const scenes = useRef(new Map()); const sent = useRef(new Map()); const sentFiles = useRef(new Set());
  const cur = useRef(null); const applying = useRef(false); const permsRef = useRef(perms);
  const collab = useRef(new Map()); const saveTimer = useRef(null); const pageWaiters = useRef(new Map());
  const followRef = useRef(false); const shareRef = useRef(false); const lastView = useRef(0); const fileInput = useRef(null);
  permsRef.current = perms; followRef.current = follow; shareRef.current = shareView;
  const manage = !!perms.manage;
  const canDraw = !!(perms.tools && (perms.draw || perms.shapes || perms.text || perms.move || perms.upload || perms.erase));

  const flash = (m, type = "info") => ui.toast(m, type);
  const send = (m) => ws.current?.readyState === 1 && ws.current.send(JSON.stringify(m));
  const refreshMembers = () => api("/rooms/" + roomId).then((r) => { if (r.pending) return; setRoomInfo((x) => ({ ...x, ...r.room })); setMembers(r.members || []); }).catch(() => {});

  const loadPage = useCallback((id) => {
    if (!api_) return;
    cur.current = id; applying.current = true;
    api_.updateScene({ elements: [...(scenes.current.get(id)?.values() || [])], captureUpdate: CaptureUpdateAction.NEVER });
    api_.history.clear();
    setTimeout(() => { applying.current = false; }, 0);
  }, [api_]);

  // waiting room: poll until a host lets us in
  useEffect(() => {
    api("/rooms/" + roomId).then((r) => { if (r.pending) setPendingGuest(true); }).catch(() => setEnded(true));
  }, [roomId]);
  useEffect(() => {
    if (!pendingGuest) return;
    const i = setInterval(() => api("/rooms/" + roomId).then((r) => { if (!r.pending) { setPendingGuest(false); } }).catch(() => setEnded(true)), 3000);
    return () => clearInterval(i);
  }, [pendingGuest]);

  // Connection with auto-reconnect; server state is merged on reconnect by version, so edits are neither lost nor duplicated.
  useEffect(() => {
    if (!api_ || pendingGuest) return;
    let closed = false, retry = 0, timer;
    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const s = new WebSocket(`${proto}://${location.host}/ws?room=${roomId}&token=${getToken()}`);
      ws.current = s;
      s.onopen = () => { retry = 0; setStatus("connected"); };
      s.onclose = (ev) => {
        if (closed) return;
        if (ev.code === 4004) { setPendingGuest(true); return; }
        if ([4001, 4002, 4003].includes(ev.code)) { setEnded(true); return; }
        setStatus("reconnecting"); timer = setTimeout(connect, Math.min(1000 * 2 ** retry++, 8000));
      };
      s.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.t === "init") {
          setRole(m.role); setPerms(m.perms); permsRef.current = m.perms; setPeers(m.peers); setChat(m.chat || []);
          setRoomInfo((r) => ({ ...r, name: m.name, locked: m.locked, chatOff: m.chatOff }));
          const list = [];
          for (const p of m.pages) {
            const local = scenes.current.get(p.id) || new Map();
            const merged = new Map(p.elements.map((e) => [e.id, e]));
            const up = [];
            for (const [id, e] of local) { const r = merged.get(id); if (!r || e.version > r.version) { merged.set(id, e); up.push(e); } }
            scenes.current.set(p.id, merged); list.push({ id: p.id, name: p.name });
            if (up.length && m.perms.tools) s.send(JSON.stringify({ t: "scene", page: p.id, elements: up }));
          }
          setPages(list);
          setPageId((old) => (list.find((p) => p.id === old) ? old : list[0].id));
          for (const f of m.files) { api_.addFiles([{ id: f.id, mimeType: f.mime, dataURL: f.data, created: Date.now() }]); sentFiles.current.add(f.id); }
          setTimeout(() => cur.current && loadPage(cur.current), 0);
          refreshMembers();
        } else if (m.t === "scene") {
          let mp = scenes.current.get(m.page); if (!mp) { mp = new Map(); scenes.current.set(m.page, mp); }
          if (m.page === cur.current) {
            const local = api_.getSceneElementsIncludingDeleted();
            let merged;
            if (m.force) { const by = new Map(m.elements.map((e) => [e.id, e])); merged = local.map((e) => by.get(e.id) || e); }
            else merged = reconcileElements(local, m.elements, api_.getAppState());
            applying.current = true;
            api_.updateScene({ elements: merged, captureUpdate: CaptureUpdateAction.NEVER });
            setTimeout(() => { applying.current = false; }, 0);
          }
          for (const e of m.elements) { mp.set(e.id, e); sent.current.set(e.id, e.version); }
        } else if (m.t === "pages") {
          setPages(m.pages);
          for (const p of m.pages) if (!scenes.current.has(p.id)) scenes.current.set(p.id, new Map());
          setPageId((old) => (m.pages.find((p) => p.id === old) ? old : m.pages[0].id));
        } else if (m.t === "page-created") { pageWaiters.current.get(m.tag)?.(m.id); pageWaiters.current.delete(m.tag);
        } else if (m.t === "file") { api_.addFiles([{ id: m.id, mimeType: m.mime, dataURL: m.data, created: Date.now() }]); sentFiles.current.add(m.id);
        } else if (m.t === "presence") { setPeers(m.peers);
        } else if (m.t === "cursor") {
          if (m.page !== cur.current) return;
          collab.current.set(m.id, { pointer: { x: m.x, y: m.y, tool: m.tool === "laser" ? "laser" : "pointer" }, username: m.name, color: { background: colorOf(m.id), stroke: colorOf(m.id) } });
          api_.updateScene({ collaborators: new Map(collab.current) });
        } else if (m.t === "role") { setRole(m.role); setPerms(m.perms); permsRef.current = m.perms; flash(t.roles[m.role]); refreshMembers();
        } else if (m.t === "room") { setRoomInfo((r) => ({ ...r, name: m.name, locked: m.locked, chatOff: m.chatOff }));
        } else if (m.t === "chat") { setChat((c) => [...c.slice(-199), m.msg]);
        } else if (m.t === "chat-deleted") { setChat((c) => c.filter((x) => x.id !== m.id));
        } else if (m.t === "knock") { flash(t.knock + m.name); refreshMembers();
        } else if (m.t === "muted-by-host" || m.t === "mic-invite") { setAvEvent({ ...m, n: Math.random() });
        } else if (m.t === "view") {
          if (!followRef.current) return;
          setPageId(m.page);
          setTimeout(() => api_.updateScene({ appState: { scrollX: m.scrollX, scrollY: m.scrollY, zoom: { value: m.zoom } } }), 50);
        } else if (m.t === "denied") { flash(t.denied, "error");
        } else if (m.t === "error") { flash(t.errors[m.error] || m.error, "error");
        } else if (m.t === "ended") { setEnded(true); }
      };
    };
    connect();
    return () => { closed = true; clearTimeout(timer); ws.current?.close(); };
  }, [api_, roomId, pendingGuest]);

  useEffect(() => { if (pageId && api_) { loadPage(pageId); collab.current.clear(); api_.updateScene({ collaborators: new Map() }); } }, [pageId, api_]);
  useEffect(() => { if (!manage) return; const i = setInterval(refreshMembers, 8000); return () => clearInterval(i); }, [manage]);

  const onChange = (elements, _app, files) => {
    if (applying.current || !cur.current) return;
    const mp = scenes.current.get(cur.current) || new Map(); scenes.current.set(cur.current, mp);
    const changed = [];
    for (const e of elements) { if (sent.current.get(e.id) !== e.version) { sent.current.set(e.id, e.version); mp.set(e.id, e); changed.push(e); } }
    if (changed.length && permsRef.current.tools !== false) {
      send({ t: "scene", page: cur.current, elements: changed }); setSaved(false);
      clearTimeout(saveTimer.current); saveTimer.current = setTimeout(() => setSaved(true), 1200);
    }
    if (permsRef.current.upload) for (const f of Object.values(files || {})) if (!sentFiles.current.has(f.id)) { sentFiles.current.add(f.id); send({ t: "file", id: f.id, mime: f.mimeType, data: f.dataURL }); }
  };
  const lastCursor = useRef(0);
  const onPointer = (p) => { const n = Date.now(); if (n - lastCursor.current > 50) { lastCursor.current = n; send({ t: "cursor", page: cur.current, x: p.pointer.x, y: p.pointer.y, tool: p.pointer.tool }); } };
  const onScroll = (scrollX, scrollY, zoom) => { if (shareRef.current && manage && Date.now() - lastView.current > 100) { lastView.current = Date.now(); send({ t: "view", page: cur.current, scrollX, scrollY, zoom: zoom.value }); } };

  // ---- actions
  const createPage = (name) => new Promise((res) => { const tag = Math.random().toString(36).slice(2); pageWaiters.current.set(tag, res); send({ t: "page-add", name, tag }); setTimeout(() => res(null), 5000); });
  async function importPdf(file) {
    if (!file) return;
    setBusy(true);
    try {
      await renderPdf(file, async (i, dataURL, w, h) => {
        const pid = await createPage(`${file.name.replace(/\.pdf$/i, "").slice(0, 25)} ${i}`); if (!pid) return;
        const fileId = "pdf" + Math.random().toString(36).slice(2, 12);
        api_.addFiles([{ id: fileId, mimeType: "image/jpeg", dataURL, created: Date.now() }]); sentFiles.current.add(fileId);
        send({ t: "file", id: fileId, mime: "image/jpeg", data: dataURL });
        const [el] = convertToExcalidrawElements([{ type: "image", fileId, x: 0, y: 0, width: w, height: h }]);
        const mp = scenes.current.get(pid) || new Map(); mp.set(el.id, el); scenes.current.set(pid, mp); sent.current.set(el.id, el.version);
        send({ t: "scene", page: pid, elements: [el] });
      });
    } catch (e) { flash(e.message === "pdf_big" ? t.pdfBig : t.err, "error"); }
    setBusy(false);
  }
  async function addLatex() {
    const tex = await ui.prompt(t.latexPrompt, ""); if (!tex) return;
    try {
      const { dataURL, width, height } = await latexToSvg(tex);
      const fileId = "tex" + Math.random().toString(36).slice(2, 12);
      api_.addFiles([{ id: fileId, mimeType: "image/svg+xml", dataURL, created: Date.now() }]);
      const st = api_.getAppState();
      const x = (-st.scrollX + st.width / 2) / st.zoom.value - width / 2, y = (-st.scrollY + st.height / 2) / st.zoom.value - height / 2;
      const [el] = convertToExcalidrawElements([{ type: "image", fileId, x, y, width, height }]);
      api_.updateScene({ elements: [...api_.getSceneElementsIncludingDeleted(), el], captureUpdate: CaptureUpdateAction.IMMEDIATELY });
    } catch { flash(t.latexBad, "error"); }
  }
  async function exportPng() {
    const blob = await exportToBlob({ elements: api_.getSceneElements(), appState: { ...api_.getAppState(), exportBackground: true }, files: api_.getFiles(), mimeType: "image/png" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${roomInfo?.name || "board"}.png`; a.click();
  }
  async function exportPdf() {
    setBusy(true);
    const list = pages.map((p) => ({ elements: [...(scenes.current.get(p.id)?.values() || [])] }));
    await exportPagesPdf(list, exportToBlob, api_.getFiles(), roomInfo?.name); setBusy(false);
  }
  async function copyInvite() { await navigator.clipboard?.writeText(`${location.origin}/join/${roomInfo.inviteToken}`); flash(t.copied, "success"); }
  const patchMember = (uid, body) => api(`/rooms/${roomId}/members/${uid}`, { method: "PATCH", body }).then(refreshMembers).catch((e) => flash(t.errors[e.code] || t.err, "error"));
  const patchRoom = (body) => api("/rooms/" + roomId, { method: "PATCH", body }).then((r) => setRoomInfo((x) => ({ ...x, ...r.room })));
  const bulk = (v) => members.filter((m) => !["owner", "host", "cohost"].includes(m.role) && !m.pending && m.role !== "viewer").forEach((m) => patchMember(m.user_id, { perms: { tools: v } }));
  const submitChat = (e) => { e.preventDefault(); if (chatText.trim()) { send({ t: "chat", text: chatText }); setChatText(""); } };
  const toggleHand = () => { send({ t: "hand", up: !hand }); setHand(!hand); };

  if (ended) return <div className="card"><div>{t.ended}</div><button className="primary" onClick={() => nav("/")}>{t.back}</button></div>;
  if (pendingGuest) return <div className="card"><div>{t.waitingHost}</div><button onClick={() => nav("/")}>{t.back}</button></div>;
  const byId = new Map(members.map((m) => [m.user_id, m]));
  const pending = members.filter((m) => m.pending);
  return (
    <div className="room">
      <div className="bar">
        <button onClick={() => nav("/")}>←</button><b>{roomInfo?.name}</b>
        <span className="muted"><span className="dot" style={{ background: status === "connected" ? "#2f9e44" : "#f08c00" }} />{status === "connected" ? t.connected : t.reconnecting} · {saved ? t.saved : "…"}</span>
        <span className="grow" />
        {busy && <span className="muted">{t.pdfBusy}</span>}
        {manage && roomInfo?.inviteToken && <button onClick={copyInvite}>{t.copyInvite}</button>}
        {manage && <button onClick={() => patchRoom({ locked: !roomInfo.locked })}>{roomInfo?.locked ? t.unlock : t.lock}</button>}
        {manage && <label className="muted"><input type="checkbox" style={{ width: "auto" }} checked={!!roomInfo?.waiting} onChange={(e) => patchRoom({ waiting: e.target.checked })} /> {t.waitingRoom}</label>}
        {perms.tools && perms.upload && <><button onClick={() => fileInput.current.click()}>{t.importPdf}</button><input ref={fileInput} type="file" accept="application/pdf" hidden onChange={(e) => { importPdf(e.target.files[0]); e.target.value = ""; }} /></>}
        {perms.tools && perms.upload && <button onClick={addLatex}>∑ {t.latex}</button>}
        {perms.export && <><button onClick={exportPng}>{t.export}</button><button onClick={exportPdf}>{t.exportPdf}</button></>}
        {manage ? <label className="muted"><input type="checkbox" style={{ width: "auto" }} checked={shareView} onChange={(e) => setShareView(e.target.checked)} /> {t.shareView}</label>
          : <label className="muted"><input type="checkbox" style={{ width: "auto" }} checked={follow} onChange={(e) => setFollow(e.target.checked)} /> {t.followHost}</label>}
        <Av roomId={roomId} perms={perms} t={t} event={avEvent} onNotice={flash} />
        <button onClick={toggleHand}>✋{hand ? " " + t.handDown : ""}</button>
        <button onClick={() => setSide(!side)}>👥 {peers.length}</button>
      </div>
      {!canDraw && <div className="banner">{t.viewOnly}</div>}
      <div className="main">
        <div className="board" dir="ltr" onKeyDownCapture={(e) => { if (e.key === "?" || (e.key === "/" && (e.ctrlKey || e.metaKey))) { e.stopPropagation(); e.preventDefault(); } }}>
          <Excalidraw excalidrawAPI={setApi} onChange={onChange} onPointerUpdate={onPointer} onScrollChange={onScroll} viewModeEnabled={!canDraw} langCode={document.documentElement.lang === "ar" ? "ar-SA" : "en"} isCollaborating UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false } }}>
            <MainMenu><MainMenu.DefaultItems.SaveAsImage /><MainMenu.DefaultItems.SearchMenu /><MainMenu.DefaultItems.ToggleTheme /></MainMenu>
          </Excalidraw>
        </div>
        <div className={"side" + (side ? "" : " closed")}>
          <div className="row"><button className={tab === "people" ? "primary" : ""} onClick={() => setTab("people")}>👥 {t.participants}</button><button className={tab === "chat" ? "primary" : ""} onClick={() => setTab("chat")}>💬 {t.chat}</button></div>
          {tab === "people" && <>
            {manage && !!pending.length && <div><b>{t.pendingList}</b>{pending.map((m) => <div className="peer" key={m.user_id}><span>{m.name}</span><span className="row"><button className="primary" onClick={() => patchMember(m.user_id, { admit: true })}>{t.admit}</button><button className="danger" onClick={() => patchMember(m.user_id, { deny: true })}>{t.deny}</button></span></div>)}</div>}
            {manage && <div className="row" style={{ margin: "6px 0", flexWrap: "wrap" }}><button onClick={() => bulk(false)}>{t.disableAll}</button><button onClick={() => bulk(true)}>{t.enableAll}</button><button onClick={() => patchRoom({ muteAll: true })}>{t.muteAll}</button><button onClick={() => patchRoom({ micLock: !roomInfo?.micLock })}>{roomInfo?.micLock ? t.allowMics : t.blockMics}</button><button className="danger" onClick={() => { if (confirm(t.confirmEnd)) send({ t: "end" }); }}>{t.endSession}</button><button onClick={() => patchRoom({ chatOff: !roomInfo?.chatOff })}>{roomInfo?.chatOff ? t.chatOn : t.chatOff}</button></div>}
            {peers.map((p) => { const m = byId.get(p.id); const editable = manage && m && p.id !== user.id && p.role !== "owner"; return (
              <div key={p.id}>
                <div className="peer">
                  <span><span className="dot" style={{ background: colorOf(p.id) }} />{p.name}{p.id === user.id ? " ★" : ""} {p.hand ? "✋" : ""}</span>
                  {editable ? <span className="row">
                    <select value={m.role} onChange={(e) => patchMember(p.id, { role: e.target.value })}>{["host", "cohost", "participant", "viewer"].map((r) => <option key={r} value={r}>{t.roles[r]}</option>)}</select>
                    <button onClick={() => setOpen(open === p.id ? null : p.id)}>⚙</button>
                    <button onClick={() => send({ t: "mute", userId: p.id })} title={t.muteNow}>🔇</button>
                    <button onClick={() => send({ t: "mic-invite", userId: p.id })} title={t.askSpeak}>🎙</button>
                    <button className="danger" onClick={() => patchMember(p.id, { ban: true })}>{t.ban}</button>
                  </span> : <span className="muted">{t.roles[p.role]}</span>}
                </div>
                {editable && open === p.id && !["host", "cohost", "viewer"].includes(m.role) && <div className="permbox"><b>{t.perms}</b>{PERM_KEYS.map((k) => {
                  const base = { tools: true, draw: true, erase: true, text: true, shapes: true, upload: true, move: true, editAll: false, pages: false, chat: true, export: true, mic: true, camera: true, screen: false }[k];
                  const v = typeof m.perms?.[k] === "boolean" ? m.perms[k] : base;
                  return <label key={k} className="perm"><input type="checkbox" style={{ width: "auto" }} checked={v} onChange={(e) => patchMember(p.id, { perms: { [k]: e.target.checked } })} /> {t.permNames[k]}</label>; })}</div>}
              </div>); })}
          </>}
          {tab === "chat" && <div className="chat">
            <div className="chatlist">{chat.map((c) => <div key={c.id} className="msg"><b>{c.name}</b> <span className="muted">{new Date(c.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>{(manage || c.user_id === user.id) && <button className="x" onClick={() => send({ t: "chat-delete", id: c.id })} title={t.delMsg}>×</button>}<div>{c.text}</div></div>)}</div>
            <form className="row" onSubmit={submitChat}><input value={chatText} onChange={(e) => setChatText(e.target.value)} disabled={!perms.chat} maxLength={1000} /><button className="primary" disabled={!perms.chat}>{t.send}</button></form>
          </div>}
        </div>
      </div>
      <div className="pagesbar">
        {pages.map((p) => <button key={p.id} className={"pagetab" + (p.id === pageId ? " on" : "")} onClick={() => setPageId(p.id)}>{p.name}</button>)}
        {perms.pages && <>
          <button onClick={() => send({ t: "page-add" })}>＋ {t.addPage}</button>
          <button onClick={() => send({ t: "page-duplicate", page: pageId })}>{t.dupPage}</button>
          <button onClick={async () => { const n = await ui.prompt(t.renPage, pages.find((p) => p.id === pageId)?.name); if (n) send({ t: "page-rename", page: pageId, name: n }); }}>{t.renPage}</button>
          <button onClick={() => send({ t: "page-move", page: pageId, dir: -1 })}>◀</button>
          <button onClick={() => send({ t: "page-move", page: pageId, dir: 1 })}>▶</button>
          <button className="danger" onClick={async () => { if (await ui.confirm(t.confirmClear, { danger: true })) send({ t: "clear", page: pageId }); }}>{t.clearPage}</button>
          <button className="danger" onClick={async () => { if (await ui.confirm(t.confirmDel, { danger: true, okText: t.delYes })) send({ t: "page-delete", page: pageId }); }}>{t.delPage}</button>
        </>}
      </div>
    </div>
  );
}
