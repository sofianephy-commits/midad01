import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Excalidraw,
  MainMenu,
  reconcileElements,
  exportToBlob,
  CaptureUpdateAction,
  convertToExcalidrawElements,
  getCommonBounds,
} from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import {
  ArrowRight,
  ArrowLeft,
  Link2,
  Plus,
  FileUp,
  Sigma,
  Download,
  Image as ImageIcon,
  FileText,
  Hand,
  MousePointer2,
  Square,
  Diamond,
  Circle,
  Minus,
  Type,
  Shapes,
  Frame,
  Globe,
  Wand2,
  Grid3x3,
  Users,
  MessageSquare,
  Settings,
  Sun,
  Moon,
  Copy,
  Pencil,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Trash2,
  SlidersHorizontal,
  Send,
  Lock,
  Unlock,
  Check,
  X,
  EyeOff,
  Clock,
  Hourglass,
  AlertTriangle,
  RotateCcw,
  RotateCw,
  Pause,
  Play,
  Volume2,
  VolumeX,
  Mic,
  MicOff,
  Smartphone,
  Video,
} from "lucide-react";
import QRCode from "qrcode";
import { api, getToken, nav } from "./api.js";
import { useT } from "./i18n.jsx";
import Av from "./Av.jsx";
import { useUI } from "./ui.jsx";
import { renderPdf, exportPagesPdf } from "./tools.js";
import { createPointStabilizer, createStrokeTracker } from "./pen.js";
import LatexModal from "./LatexModal.jsx";
import RoomSettingsModal from "./RoomSettingsModal.jsx";
import TextDictation from "./TextDictation.jsx";
import TextBoxFrame from "./TextBoxFrame.jsx";
import StudentPermsModal from "./StudentPermsModal.jsx";

const COLORS = [
  "#2563eb", // royal blue
  "#059669", // emerald
  "#dc2626", // crimson
  "#7c3aed", // violet
  "#d97706", // amber
  "#0891b2", // cyan
  "#db2777", // pink
  "#4f46e5", // indigo
  "#16a34a", // green
  "#ea580c", // orange
  "#9333ea", // purple
  "#0d9488", // teal
  "#e11d48", // rose
  "#0284c7", // sky
  "#65a30d", // lime
  "#c026d3", // fuchsia
];
const hashId = (id) => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};
const colorOf = (id) => COLORS[hashId(String(id || "")) % COLORS.length];
const NO_PERMS = {};

// Live phone-camera tile floating over the board. The teacher drags and
// resizes it; its geometry is broadcast to the room so every student sees it
// in the same spot. Students get a read-only view.
function PhoneCamTile({ track, tile, canMove, onChange, waitingText, title, onClose, closeLabel }) {
  const vref = useRef(null);
  const rootRef = useRef(null);
  const liveTile = useRef(tile);
  liveTile.current = tile;

  useEffect(() => {
    const el = vref.current;
    if (el && track) { track.attach(el); return () => track.detach(el); }
  }, [track]);

  const dragStart = (e, resize) => {
    if (!canMove) return;
    e.preventDefault();
    e.stopPropagation();
    const box = rootRef.current?.parentElement?.getBoundingClientRect();
    if (!box || !box.width || !box.height) return;
    const start = { px: e.clientX, py: e.clientY, ...liveTile.current };
    const clamp01 = (v) => Math.min(1, Math.max(0, v));
    const move = (ev) => {
      const t0 = liveTile.current;
      let next;
      if (resize) {
        const w = Math.min(0.9, Math.max(0.12, start.w + (ev.clientX - start.px) / box.width));
        const h = Math.min(0.9, Math.max(0.12, start.h + (ev.clientY - start.py) / box.height));
        next = { ...t0, w, h };
      } else {
        next = {
          ...t0,
          x: Math.min(1 - t0.w, clamp01(start.x + (ev.clientX - start.px) / box.width)),
          y: Math.min(1 - t0.h, clamp01(start.y + (ev.clientY - start.py) / box.height)),
        };
      }
      onChange(next, false);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      onChange(liveTile.current, true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <div
      ref={rootRef}
      className={"cam-tile" + (canMove ? " can-move" : "")}
      style={{ left: tile.x * 100 + "%", top: tile.y * 100 + "%", width: tile.w * 100 + "%", height: tile.h * 100 + "%" }}
      onPointerDown={(e) => dragStart(e, false)}
      title={title}
    >
      <div className="cam-tile-badge"><Video size={11} /></div>
      {onClose && (
        <button
          type="button"
          className="cam-tile-close"
          aria-label={closeLabel}
          title={closeLabel}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); onClose(); }}
        >
          <X size={12} />
        </button>
      )}
      {track ? <video ref={vref} autoPlay playsInline muted /> : <div className="cam-tile-waiting">{waitingText}</div>}
      {canMove && <div className="cam-tile-resize" onPointerDown={(e) => dragStart(e, true)} />}
    </div>
  );
}

export default function Room({ roomId, user }) {
  const { t, lang, theme, toggleTheme } = useT();
  const ui = useUI();
  // Hidden supervision: the platform admin watches the room invisibly (read-only, no presence, no audio).
  const hiddenSupervise = !!(user?.is_admin && new URLSearchParams(window.location.search).get("hidden") === "1");
  const [api_, setApi] = useState(null);
  const [status, setStatus] = useState("connecting");
  const [role, setRole] = useState("participant");
  const [perms, setPerms] = useState(NO_PERMS);
  const [peers, setPeers] = useState([]);
  const [pages, setPages] = useState([]);
  const [pageId, setPageId] = useState(null);
  const [roomInfo, setRoomInfo] = useState(null);
  const [members, setMembers] = useState([]);
  const [side, setSide] = useState(window.innerWidth > 900);
  const [tab, setTab] = useState("people");
  const [ended, setEnded] = useState(false);
  const [endReason, setEndReason] = useState("");
  const [pendingGuest, setPendingGuest] = useState(false);
  const [saved, setSaved] = useState(true);
  const [chat, setChat] = useState([]);
  const [chatText, setChatText] = useState("");
  const [unread, setUnread] = useState(0);
  const [selectedStudentId, setSelectedStudentId] = useState(null);
  const [hand, setHand] = useState(false);
  const [busy, setBusy] = useState(false);
  const [avEvent, setAvEvent] = useState(null);
  const [avPeers, setAvPeers] = useState([]);
  const [camTrack, setCamTrack] = useState(null);
  const [camTile, setCamTile] = useState(null);
  const [camQr, setCamQr] = useState(null);
  const camTileRef = useRef(null);
  const camTileTimer = useRef(null);
  const [menu, setMenu] = useState(null); // null | "insert" | "export"
  const [showLatex, setShowLatex] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [sessionTimer, setSessionTimer] = useState(null);
  const [clockSkew, setClockSkew] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [warnDismissed, setWarnDismissed] = useState(false);
  const [rotHandle, setRotHandle] = useState(null);
  const [activeTool, setActiveTool] = useState({ type: "selection", locked: false });
  const [propsCollapsed, setPropsCollapsed] = useState(false);
  const [propsHidden, setPropsHidden] = useState(false);
  const [propsVisible, setPropsVisible] = useState(false);
  const [gridOn, setGridOn] = useState(false);
  const [bulkMode, setBulkMode] = useState("locked");
  const [bannerFlash, setBannerFlash] = useState(false);
  const bannerTimerRef = useRef(null);
  const [roomReady, setRoomReady] = useState(false);
  const [audioUnlockFn, setAudioUnlockFn] = useState(null);
  const handleNeedAudioUnlock = useCallback((fn) => setAudioUnlockFn((prev) => (prev === fn ? prev : fn)), []);
  const gridRef = useRef(null);
  const boardRef = useRef(null);
  const lastToolRef = useRef(null);
  const lastSelCountRef = useRef(0);
  const warnedRef = useRef(false);
  const expiredNotifiedRef = useRef(false);

  const ws = useRef(null);
  const scenes = useRef(new Map());
  const sent = useRef(new Map());
  const sentFiles = useRef(new Set());
  const strokeTrack = useRef(createStrokeTracker()); // local-session strokes only
  const cur = useRef(null);
  const applying = useRef(false);
  const roleRef = useRef(role);
  const permsRef = useRef(perms);
  const collab = useRef(new Map());
  const saveTimer = useRef(null);
  const pageWaiters = useRef(new Map());
  const fileInput = useRef(null);
  const chatEndRef = useRef(null);
  const sideRef = useRef(side);
  const tabRef = useRef(tab);
  const apiRef = useRef(api_);

  roleRef.current = role;
  permsRef.current = perms;
  sideRef.current = side;
  tabRef.current = tab;
  apiRef.current = api_;

  const manage = !!perms.manage;
  const canDraw = !!(perms.tools && (perms.draw || perms.shapes || perms.text || perms.move || perms.upload || perms.erase));
  const isRtl = lang === "ar";

  const flash = (m, type = "info") => ui.toast(m, type);
  const send = (m) => ws.current?.readyState === 1 && ws.current.send(JSON.stringify(m));
  const refreshMembers = () =>
    api("/rooms/" + roomId)
      .then((r) => {
        if (r.pending) return;
        setRoomInfo((x) => ({ ...x, ...r.room }));
        setMembers(r.members || []);
      })
      .catch(() => {});

  const loadPage = useCallback((id) => {
    if (!api_) return;
    cur.current = id;
    applying.current = true;
    api_.updateScene({
      elements: [...(scenes.current.get(id)?.values() || [])],
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    api_.history.clear();
    setTimeout(() => { applying.current = false; }, 0);
  }, [api_]);

  // Close dropdown menus when clicking outside
  useEffect(() => {
    if (!menu) return;
    const h = () => setMenu(null);
    window.addEventListener("click", h);
    return () => window.removeEventListener("click", h);
  }, [menu]);

  // Auto-scroll chat & clear unread when viewing chat
  useEffect(() => {
    if (side && tab === "chat") {
      setUnread(0);
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [chat.length, side, tab]);

  // waiting room: poll until a host lets us in
  useEffect(() => {
    api("/rooms/" + roomId)
      .then((r) => { if (r.pending) setPendingGuest(true); })
      .catch(() => setEnded(true));
  }, [roomId]);

  useEffect(() => {
    if (!pendingGuest) return;
    const i = setInterval(
      () =>
        api("/rooms/" + roomId)
          .then((r) => { if (!r.pending) setPendingGuest(false); })
          .catch(() => setEnded(true)),
      3000
    );
    return () => clearInterval(i);
  }, [pendingGuest, roomId]);

  // WebSocket connection with auto-reconnect and version-based merge
  useEffect(() => {
    if (!api_ || pendingGuest) return;
    let closed = false, retry = 0, timer;
    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const s = new WebSocket(`${proto}://${location.host}/ws?room=${roomId}&token=${getToken()}${hiddenSupervise ? "&hidden=1" : ""}`);
      ws.current = s;
      s.onopen = () => { retry = 0; setStatus("connected"); };
      s.onclose = (ev) => {
        if (closed) return;
        if (ev.code === 4004) { setPendingGuest(true); return; }
        if ([4001, 4002, 4003].includes(ev.code)) {
          if (ev.reason === "trial_expired") setEndReason("trial_expired");
          setEnded(true);
          return;
        }
        setStatus("reconnecting");
        timer = setTimeout(connect, Math.min(1000 * 2 ** retry++, 8000));
      };
      s.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.t === "init") {
          setRoomReady(true);
          setRole(m.role);
          setPerms(m.perms);
          permsRef.current = m.perms;
          setPeers(m.peers);
          setAvPeers(m.avPeers || []);
          setCamTile(m.camTile || null);
          setChat(m.chat || []);
          setRoomInfo((r) => ({ ...r, name: m.name, locked: m.locked, chatOff: m.chatOff }));
          if (m.timer) {
            setSessionTimer(m.timer);
            setClockSkew((m.timer.serverNow || Date.now()) - Date.now());
            setNowMs(Date.now());
          }
          const list = [];
          for (const p of m.pages) {
            const local = scenes.current.get(p.id) || new Map();
            const merged = new Map(p.elements.map((e) => [e.id, e]));
            const up = [];
            for (const [id, e] of local) {
              const r = merged.get(id);
              if (!r || e.version > r.version) { merged.set(id, e); up.push(e); }
            }
            scenes.current.set(p.id, merged);
            list.push({ id: p.id, name: p.name });
            if (up.length && m.perms.tools) s.send(JSON.stringify({ t: "scene", page: p.id, elements: up }));
          }
          setPages(list);
          setPageId((old) => (list.find((p) => p.id === old) ? old : list[0].id));
          for (const f of m.files) {
            api_.addFiles([{ id: f.id, mimeType: f.mime, dataURL: f.data, created: Date.now() }]);
            sentFiles.current.add(f.id);
          }
          setTimeout(() => cur.current && loadPage(cur.current), 0);
          refreshMembers();
        } else if (m.t === "scene") {
          let mp = scenes.current.get(m.page);
          if (!mp) { mp = new Map(); scenes.current.set(m.page, mp); }
          if (m.page === cur.current) {
            const local = api_.getSceneElementsIncludingDeleted();
            let merged;
            if (m.force) {
              const by = new Map(m.elements.map((e) => [e.id, e]));
              merged = local.map((e) => by.get(e.id) || e);
            } else {
              merged = reconcileElements(local, m.elements, api_.getAppState());
            }
            applying.current = true;
            api_.updateScene({ elements: merged, captureUpdate: CaptureUpdateAction.NEVER });
            setTimeout(() => { applying.current = false; }, 0);
          }
          for (const e of m.elements) { mp.set(e.id, e); sent.current.set(e.id, e.version); }
        } else if (m.t === "pages") {
          setPages(m.pages);
          for (const p of m.pages) if (!scenes.current.has(p.id)) scenes.current.set(p.id, new Map());
          setPageId((old) => (m.pages.find((p) => p.id === old) ? old : m.pages[0].id));
        } else if (m.t === "page-created") {
          pageWaiters.current.get(m.tag)?.(m.id);
          pageWaiters.current.delete(m.tag);
        } else if (m.t === "file") {
          api_.addFiles([{ id: m.id, mimeType: m.mime, dataURL: m.data, created: Date.now() }]);
          sentFiles.current.add(m.id);
        } else if (m.t === "presence") {
          setPeers(m.peers);
          // Prune cursors for participants who left the room
          const aliveIds = new Set(m.peers.map((p) => p.id));
          let pruned = false;
          for (const cid of collab.current.keys()) {
            if (!aliveIds.has(cid)) { collab.current.delete(cid); pruned = true; }
          }
          if (pruned) apiRef.current?.updateScene({ collaborators: new Map(collab.current) });
        } else if (m.t === "cursor") {
          if (m.page !== cur.current) return;
          const tool = m.tool === "laser" ? "laser" : "pointer";
          collab.current.set(m.id, {
            pointer: {
              x: m.x,
              y: m.y,
              tool,
              ...(tool === "laser" ? { laserColor: "red" } : {}),
            },
            button: m.button === "down" ? "down" : "up",
            username: m.name,
            color: { background: colorOf(m.id), stroke: colorOf(m.id) },
          });
          api_.updateScene({ collaborators: new Map(collab.current) });
        } else if (m.t === "role") {
          const roleChanged = roleRef.current && m.role !== roleRef.current;
          roleRef.current = m.role;
          setRole(m.role);
          setPerms(m.perms);
          permsRef.current = m.perms;
          if (roleChanged) flash(t.roles[m.role]);
          refreshMembers();
        } else if (m.t === "room") {
          setRoomInfo((r) => ({ ...r, name: m.name, locked: m.locked, chatOff: m.chatOff, ...(m.micLock !== undefined ? { micLock: m.micLock } : {}) }));
        } else if (m.t === "timer" && m.timer) {
          setSessionTimer(m.timer);
          setClockSkew((m.timer.serverNow || Date.now()) - Date.now());
          setNowMs(Date.now());
          setWarnDismissed(false);
          warnedRef.current = false;
          expiredNotifiedRef.current = false;
        } else if (m.t === "chat") {
          setChat((c) => [...c.slice(-199), m.msg]);
          if (!(sideRef.current && tabRef.current === "chat") && m.msg.user_id !== user.id) {
            setUnread((u) => u + 1);
          }
        } else if (m.t === "chat-deleted") {
          setChat((c) => c.filter((x) => x.id !== m.id));
        } else if (m.t === "knock") {
          flash(t.knock + m.name);
          refreshMembers();
        } else if (m.t === "av-peers") {
          setAvPeers(m.peers || []);
        } else if (m.t === "cam-tile") {
          setCamTile(m.tile || null);
        } else if (m.t === "muted-by-host" || m.t === "mic-invite") {
          setAvEvent({ ...m, n: Math.random() });
        } else if (m.t === "denied") {
          flash(t.denied, "error");
        } else if (m.t === "error") {
          flash(t.errors[m.error] || m.error, "error");
        } else if (m.t === "ended") {
          if (m.reason) setEndReason(m.reason);
          setEnded(true);
        }
      };
    };
    connect();
    return () => { closed = true; clearTimeout(timer); ws.current?.close(); };
  }, [api_, roomId, pendingGuest]);

  useEffect(() => {
    if (pageId && api_) {
      loadPage(pageId);
      collab.current.clear();
      api_.updateScene({ collaborators: new Map() });
    }
  }, [pageId, api_]);

  useEffect(() => {
    if (!manage) return;
    const i = setInterval(refreshMembers, 8000);
    return () => clearInterval(i);
  }, [manage]);

  // Live 1-second session countdown ticker & low-time alert toast
  useEffect(() => {
    if (!sessionTimer || sessionTimer.paused) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [sessionTimer]);

  const timerRemMs = sessionTimer
    ? (sessionTimer.paused ? Math.max(0, sessionTimer.pausedRemMs ?? 0) : Math.max(0, sessionTimer.endsAt - (nowMs + clockSkew)))
    : null;
  const timerWarnMs = (sessionTimer?.warnMin || 10) * 60_000;
  const timerInWarn = timerRemMs !== null && timerRemMs > 0 && timerRemMs <= timerWarnMs;
  const timerOver = timerRemMs !== null && timerRemMs === 0;
  const timerUrgent = timerRemMs !== null && timerRemMs <= 2 * 60_000;

  useEffect(() => {
    if (!sessionTimer || timerRemMs === null) return;
    if (timerInWarn && !warnedRef.current) {
      warnedRef.current = true;
      setWarnDismissed(false);
      const remMinShown = Math.max(1, Math.ceil(timerRemMs / 60_000));
      const msg = (sessionTimer.isTrial ? t.sessionWarnTrialBanner : t.sessionWarnBanner).replace("{m}", String(remMinShown));
      flash(msg, "error");
    }
    if (timerOver && !expiredNotifiedRef.current) {
      expiredNotifiedRef.current = true;
      setWarnDismissed(false);
      if (!sessionTimer.isTrial) flash(t.sessionOverBanner, "error");
    }
  }, [timerInWarn, timerOver, sessionTimer]);

  const fmtTimer = (ms) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const p = (n) => String(n).padStart(2, "0");
    return h > 0 ? `${p(h)}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
  };

  const calcRotHandle = (elements, appState) => {
    if (
      !appState ||
      appState.viewModeEnabled ||
      appState.editingTextElement ||
      appState.croppingElementId ||
      appState.newElement ||
      appState.selectionElement
    ) {
      return null;
    }
    const ids = appState.selectedElementIds || {};
    const sel = (elements || []).filter((e) => !e.isDeleted && ids[e.id]);
    if (!sel.length) return null;
    const zoom = appState.zoom?.value || 1;
    let rx;
    let ry;
    if (sel.length === 1) {
      const el = sel[0];
      if (el.locked || el.elbowed || el.type === "frame" || el.type === "magicframe") return null;
      if ((el.type === "line" || el.type === "arrow") && (el.points?.length || 0) <= 2) return null;
      const isImg = el.type === "image";
      const isLin = el.type === "line" || el.type === "arrow";
      const [x1, y1, x2, y2] =
        el.type === "freedraw" || isLin
          ? getCommonBounds([{ ...el, angle: 0 }])
          : [
              Math.min(el.x, el.x + el.width),
              Math.min(el.y, el.y + el.height),
              Math.max(el.x, el.x + el.width),
              Math.max(el.y, el.y + el.height),
            ];
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const topOffset = isLin ? 28 : isImg ? 16 : 20;
      const uy = y1 - topOffset / zoom;
      const angle = el.angle || 0;
      const dy = uy - cy;
      rx = cx - dy * Math.sin(angle);
      ry = cy + dy * Math.cos(angle);
    } else {
      if (appState.isRotating || sel.every((e) => e.locked) || sel.some((e) => e.type === "frame" || e.type === "magicframe")) {
        return null;
      }
      const [x1, y1, x2] = getCommonBounds(sel);
      rx = (x1 + x2) / 2;
      ry = y1 - 20 / zoom;
    }
    return {
      x: (rx + appState.scrollX) * zoom,
      y: (ry + appState.scrollY) * zoom,
    };
  };

  const syncRotHandle = (elements, appState) => {
    const next = calcRotHandle(elements, appState);
    setRotHandle((prev) => {
      if (!prev && !next) return prev;
      if (prev && next && Math.abs(prev.x - next.x) < 0.25 && Math.abs(prev.y - next.y) < 0.25) return prev;
      return next;
    });
  };

  const pickTool = (type) => {
    setMenu(null);
    setPropsCollapsed(false);
    setPropsHidden(false);
    if (!api_) return;
    if (type === "image") api_.setActiveTool({ type: "image", insertOnCanvasDirectly: false });
    else api_.setActiveTool({ type });
  };

  const toggleToolLock = () => {
    if (!api_) return;
    const st = api_.getAppState();
    const curTool = st.activeTool || { type: "selection", locked: false };
    api_.updateScene({
      appState: {
        activeTool: curTool.locked
          ? { type: "selection", customType: null, lastActiveTool: null, locked: false }
          : { ...curTool, locked: true },
      },
    });
  };

  const CM_PX = 96 / 2.54; // 1 cm in CSS px at 100% zoom
  const syncGridOverlay = useCallback((appState) => {
    const el = gridRef.current;
    if (!el || !appState) return;
    const z = appState.zoom?.value || 1;
    let step = CM_PX * z;
    while (step < 8) step *= 2;
    const mod = (n, m) => ((n % m) + m) % m;
    el.style.setProperty("--grid-step", `${step.toFixed(2)}px`);
    el.style.setProperty("--grid-ox", `${mod((appState.scrollX || 0) * z, step).toFixed(2)}px`);
    el.style.setProperty("--grid-oy", `${mod((appState.scrollY || 0) * z, step).toFixed(2)}px`);
  }, []);

  useEffect(() => {
    if (gridOn && api_) syncGridOverlay(api_.getAppState());
  }, [gridOn, api_, syncGridOverlay]);

  // Live pen stabilization (one-euro filter): intercept pointermove in the
  // capture phase while a freedraw stroke is in progress, replace its
  // coordinates with stabilized ones, and re-dispatch so Excalidraw records
  // smooth points from the start. The stroke never changes after pen lift.
  // pointerId, pressure and tilt are preserved, so real pen/stylus pressure
  // still reaches Excalidraw untouched. Only freedraw moves are replaced;
  // every other tool and event passes through.
  useEffect(() => {
    const stab = createPointStabilizer();
    let drawing = false;
    const onDown = (e) => {
      if (e.__stab || !e.isPrimary || e.button !== 0) return;
      if (lastToolRef.current !== "freedraw") return;
      if (!e.target || !e.target.closest || !e.target.closest(".excalidraw")) return;
      drawing = true;
      stab.start(e.clientX, e.clientY, e.timeStamp || performance.now());
    };
    const onMove = (e) => {
      if (e.__stab) return;
      if (!drawing) return;
      if (lastToolRef.current !== "freedraw" || !e.buttons) {
        drawing = false;
        stab.stop();
        return;
      }
      e.stopPropagation();
      e.preventDefault();
      const [nx, ny] = stab.filter(e.clientX, e.clientY, e.timeStamp || performance.now());
      const ne = new PointerEvent("pointermove", {
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        isPrimary: e.isPrimary,
        button: e.button,
        buttons: e.buttons,
        clientX: nx,
        clientY: ny,
        screenX: e.screenX,
        screenY: e.screenY,
        pressure: e.pressure,
        tangentialPressure: e.tangentialPressure,
        tiltX: e.tiltX,
        tiltY: e.tiltY,
        twist: e.twist,
        width: e.width,
        height: e.height,
        bubbles: true,
        cancelable: true,
        composed: true,
        view: e.view,
      });
      ne.__stab = true;
      e.target.dispatchEvent(ne);
    };
    const onUp = (e) => {
      if (e.__stab) return;
      if (!drawing) return;
      drawing = false;
      stab.stop();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
    };
  }, []);

  const onChange = (elements, appState, files) => {
    syncRotHandle(elements, appState);
    syncGridOverlay(appState);
    if (appState?.activeTool) {
      const nextT = appState.activeTool.type || "selection";
      const nextL = !!appState.activeTool.locked;
      setActiveTool((prev) => (prev.type === nextT && prev.locked === nextL ? prev : { type: nextT, locked: nextL }));
    }
    if (appState?.activeTool?.type && appState.activeTool.type !== lastToolRef.current) {
      lastToolRef.current = appState.activeTool.type;
      setPropsCollapsed(false);
      setPropsHidden(false);
    }
    const selCount = appState?.selectedElementIds ? Object.keys(appState.selectedElementIds).length : 0;
    const tType = appState?.activeTool?.type || "selection";
    const visible = Boolean(
      !appState?.viewModeEnabled &&
        appState?.openDialog?.name !== "elementLinkSelector" &&
        (appState?.editingTextElement ||
          selCount > 0 ||
          !["custom", "selection", "eraser", "hand", "laser"].includes(tType))
    );
    setPropsVisible((prev) => (prev === visible ? prev : visible));
    if (lastSelCountRef.current === 0 && selCount > 0) {
      setPropsHidden(false);
    }
    if (lastSelCountRef.current > 0 && selCount === 0 && tType === "selection") {
      setPropsCollapsed(false);
      setPropsHidden(false);
    }
    lastSelCountRef.current = selCount;
    if (applying.current || !cur.current) return;
    // Uniform-width finishing: strokes drawn locally in this session (tracked
    // while they are the active newElement) get simulatePressure disabled on
    // completion, so the brush width stays constant end to end like
    // webwhiteboard/Miro. Real-pen strokes keep their recorded pressures.
    // Stored or remote strokes are never rewritten, so loading a page with
    // many old strokes triggers no updateScene cascade. The updateScene is
    // deferred so it never nests inside this onChange dispatch.
    if (api_) {
      const done = strokeTrack.current.collect(elements, appState);
      if (done.length) {
        const repl = new Map();
        for (const e of done) {
          if (e.simulatePressure) {
            repl.set(e.id, {
              ...e,
              simulatePressure: false,
              version: e.version + 1,
              versionNonce: Math.floor(Math.random() * 2 ** 31),
              updated: Date.now(),
            });
          }
        }
        if (repl.size) {
          const upd = elements.map((el) => repl.get(el.id) || el);
          setTimeout(() => api_.updateScene({ elements: upd, captureUpdate: CaptureUpdateAction.NEVER }), 0);
          return;
        }
      }
    }
    const mp = scenes.current.get(cur.current) || new Map();
    scenes.current.set(cur.current, mp);
    const changed = [];
    for (const e of elements) {
      if (sent.current.get(e.id) !== e.version) {
        sent.current.set(e.id, e.version);
        mp.set(e.id, e);
        changed.push(e);
      }
    }
    if (changed.length && permsRef.current.tools !== false) {
      send({ t: "scene", page: cur.current, elements: changed });
      setSaved(false);
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => setSaved(true), 1000);
    }
    if (permsRef.current.upload) {
      for (const f of Object.values(files || {})) {
        if (!sentFiles.current.has(f.id)) {
          sentFiles.current.add(f.id);
          send({ t: "file", id: f.id, mime: f.mimeType, data: f.dataURL });
        }
      }
    }
  };

  const lastCursor = useRef({ t: 0, btn: "up", tool: "pointer" });
  const onPointer = (p) => {
    if (hiddenSupervise) return;
    const n = Date.now();
    const tool = p.pointer?.tool === "laser" ? "laser" : "pointer";
    const button = p.button === "down" ? "down" : "up";
    const prev = lastCursor.current;
    const minInterval = button === "down" && tool === "laser" ? 20 : 50;
    if (button !== prev.btn || tool !== prev.tool || n - prev.t > minInterval) {
      lastCursor.current = { t: n, btn: button, tool };
      send({ t: "cursor", page: cur.current, x: p.pointer.x, y: p.pointer.y, tool, button });
    }
  };
  const onScroll = (scrollX, scrollY, zoom) => {
    const zObj = typeof zoom === "number" ? { value: zoom } : zoom;
    syncGridOverlay({ scrollX, scrollY, zoom: zObj });
    if (api_) syncRotHandle(api_.getSceneElements(), { ...api_.getAppState(), scrollX, scrollY, zoom });
  };

  // ---- Actions
  const createPage = (name) =>
    new Promise((res) => {
      const tag = Math.random().toString(36).slice(2);
      pageWaiters.current.set(tag, res);
      send({ t: "page-add", name, tag });
      setTimeout(() => res(null), 5000);
    });

  async function importPdf(file) {
    if (!file) return;
    setBusy(true);
    try {
      await renderPdf(file, async (i, dataURL, w, h) => {
        const pid = await createPage(`${file.name.replace(/\.pdf$/i, "").slice(0, 25)} ${i}`);
        if (!pid) return;
        const fileId = "pdf" + Math.random().toString(36).slice(2, 12);
        api_.addFiles([{ id: fileId, mimeType: "image/jpeg", dataURL, created: Date.now() }]);
        sentFiles.current.add(fileId);
        send({ t: "file", id: fileId, mime: "image/jpeg", data: dataURL });
        const [el] = convertToExcalidrawElements([{ type: "image", fileId, x: 0, y: 0, width: w, height: h }]);
        const mp = scenes.current.get(pid) || new Map();
        mp.set(el.id, el);
        scenes.current.set(pid, mp);
        sent.current.set(el.id, el.version);
        send({ t: "scene", page: pid, elements: [el] });
      });
    } catch (e) {
      flash(e.message === "pdf_big" ? t.pdfBig : t.err, "error");
    }
    setBusy(false);
  }

  async function insertLatexSvg({ dataURL, width, height }) {
    if (!api_) return;
    const fileId = "tex" + Math.random().toString(36).slice(2, 12);
    api_.addFiles([{ id: fileId, mimeType: "image/svg+xml", dataURL, created: Date.now() }]);
    sentFiles.current.add(fileId);
    send({ t: "file", id: fileId, mime: "image/svg+xml", data: dataURL });
    const st = api_.getAppState();
    const x = -st.scrollX + st.width / (2 * st.zoom.value) - width / 2;
    const y = -st.scrollY + st.height / (2 * st.zoom.value) - height / 2;
    const [el] = convertToExcalidrawElements([{ type: "image", fileId, x, y, width, height }]);
    api_.updateScene({
      elements: [...api_.getSceneElementsIncludingDeleted(), el],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  }

  async function exportPng() {
    const els = api_.getSceneElements();
    if (!els.length) { flash(t.exportEmpty, "info"); return; }
    const blob = await exportToBlob({
      elements: els,
      appState: { ...api_.getAppState(), exportBackground: true },
      files: api_.getFiles(),
      mimeType: "image/png",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${roomInfo?.name || "board"}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function exportPdf() {
    setBusy(true);
    try {
      const list = pages.map((p) => ({ elements: [...(scenes.current.get(p.id)?.values() || [])] }));
      const ok = await exportPagesPdf(list, exportToBlob, api_.getFiles(), roomInfo?.name);
      if (!ok) flash(t.exportEmpty, "info");
    } finally {
      setBusy(false);
    }
  }

  async function copyInvite() {
    if (!roomInfo?.inviteToken) return;
    await navigator.clipboard?.writeText(`${location.origin}/join/${roomInfo.inviteToken}`);
    flash(t.copied, "success");
  }

  const patchMember = (uid, body) =>
    api(`/rooms/${roomId}/members/${uid}`, { method: "PATCH", body })
      .then(refreshMembers)
      .catch((e) => flash(t.errors[e.code] || t.err, "error"));

  const patchRoom = (body) =>
    api("/rooms/" + roomId, { method: "PATCH", body }).then((r) => setRoomInfo((x) => ({ ...x, ...r.room })));

  const triggerBannerFlash = useCallback(() => {
    clearTimeout(bannerTimerRef.current);
    setBannerFlash(true);
    bannerTimerRef.current = setTimeout(() => setBannerFlash(false), 650);
  }, []);

  useEffect(() => () => clearTimeout(bannerTimerRef.current), []);

  const studentTargets = members.filter(
    (m) => m.role !== "owner" && m.role !== "supervisor" && m.user_id !== user.id && !m.pending && !m.banned
  );
  const effectiveBulkMode = studentTargets.length > 0
    ? (studentTargets.some((m) => !!m.perms?.tools) ? "unlocked" : "locked")
    : bulkMode;

  const bulk = async (v) => {
    setBulkMode(v ? "unlocked" : "locked");
    if (!studentTargets.length) return;
    try {
      await Promise.all(
        studentTargets.map((m) => api(`/rooms/${roomId}/members/${m.user_id}`, { method: "PATCH", body: { perms: { tools: v } } }))
      );
      refreshMembers();
    } catch (e) {
      flash(t.errors[e.code] || t.err, "error");
      refreshMembers();
    }
  };

  const submitChat = (e) => {
    e.preventDefault();
    if (chatText.trim()) {
      send({ t: "chat", text: chatText });
      setChatText("");
    }
  };

  const toggleHand = () => {
    send({ t: "hand", up: !hand });
    setHand(!hand);
  };

  // Phone camera: teacher mints a one-time QR link; the companion publishes a
  // camera-only track which shows up as a movable tile on the board.
  const camPeerLive = avPeers.some((p) => String(p.userId || "").endsWith(":cam") && p.tracks?.cam?.trackName);
  const openCamQr = async (fresh) => {
    if (camQr && !fresh) { setCamQr(null); return; }
    try {
      const d = await api(`/rooms/${roomId}/cam-link`, { method: "POST" });
      const url = `${location.origin}/cam/${d.token}`;
      const qrData = await QRCode.toDataURL(url, { width: 512, margin: 1 });
      let usage = null;
      try { usage = (await api("/rtc")).usage || null; } catch {}
      setCamQr({ url, qrData, exp: Date.now() + d.expiresIn * 1000, usage });
    } catch (e) {
      flash((e && e.code && t.errors[e.code]) || t.err, "error");
    }
  };
  const stopCam = async () => {
    await api(`/rooms/${roomId}/cam-link`, { method: "DELETE" }).catch(() => {});
    send({ t: "cam-tile", tile: null });
    setCamQr(null);
  };
  const camTileChange = (tile, final) => {
    setCamTile(tile);
    camTileRef.current = tile;
    const sendIt = () => send({ t: "cam-tile", tile: camTileRef.current });
    if (final) { clearTimeout(camTileTimer.current); camTileTimer.current = null; sendIt(); }
    else if (!camTileTimer.current) camTileTimer.current = setTimeout(() => { camTileTimer.current = null; sendIt(); }, 150);
  };

  const orderedPeers = [...peers].sort(
    (a, b) => (a.role === "owner" ? 0 : a.role === "supervisor" ? 1 : 2) - (b.role === "owner" ? 0 : b.role === "supervisor" ? 1 : 2)
  );
  const peerColorMap = new Map();
  const usedColors = new Set();
  for (const p of orderedPeers) {
    let idx = hashId(String(p.id || "")) % COLORS.length;
    if (usedColors.size < COLORS.length) {
      while (usedColors.has(COLORS[idx])) idx = (idx + 1) % COLORS.length;
    }
    const c = COLORS[idx];
    usedColors.add(c);
    peerColorMap.set(p.id, c);
  }
  const getPeerColor = (id) => peerColorMap.get(id) || colorOf(id);

  if (ended) {
    return (
      <div className="center-page">
        <div className="center-card">
          <h3>{endReason === "trial_expired" ? t.trialExpiredEnded : t.ended}</h3>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="primary" onClick={() => nav("/")}>{t.back}</button>
          </div>
        </div>
      </div>
    );
  }

  if (pendingGuest) {
    return (
      <div className="center-page">
        <div className="center-card">
          <h3>{t.waitingHost}</h3>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" onClick={() => nav("/")}>{t.back}</button>
          </div>
        </div>
      </div>
    );
  }

  const byId = new Map(members.map((m) => [m.user_id, m]));
  const pending = members.filter((m) => m.pending);
  const canInsert = !!(perms.tools && perms.upload);

  return (
    <div className={"room" + (canDraw ? " room-has-top-tools" : "")}>
      <header className="room-bar">
        <div className="room-bar-start">
          <button type="button" className="ghost icon-btn" onClick={() => nav("/")} title={t.back} aria-label={t.back}>
            {isRtl ? <ArrowRight size={18} /> : <ArrowLeft size={18} />}
          </button>
          <div className="room-title-wrap">
            <div className="room-title">{roomInfo?.name || t.app}</div>
            <div className="room-status">
              <span className={"status-dot " + (status === "connected" ? "ok" : "warn")} />
              <span>{status === "connected" ? t.connected : t.reconnecting}</span>
              {busy && (
                <>
                  <span className="sep">·</span>
                  <span>{t.pdfBusy}</span>
                </>
              )}
              {roomInfo?.locked && (
                <>
                  <span className="sep">·</span>
                  <span>{t.lockedTag}</span>
                </>
              )}
            </div>
          </div>

          {sessionTimer && timerRemMs !== null && (
            <div
              className={
                "session-timer" +
                (sessionTimer.paused ? " paused" : timerUrgent ? " urgent" : timerInWarn ? " warn" : "")
              }
              title={sessionTimer.paused ? t.timerPaused : t.sessionTimerLbl}
              dir="ltr"
            >
              <span className="session-timer-dot" />
              {sessionTimer.isTrial ? <Hourglass size={14} /> : <Clock size={14} />}
              <span>{fmtTimer(timerRemMs)}</span>
              {manage && !sessionTimer.isTrial && (
                <button
                  type="button"
                  className="session-timer-btn"
                  onClick={() => patchRoom({ pauseTimer: !sessionTimer.paused })}
                  title={sessionTimer.paused ? t.resumeTimer : t.pauseTimer}
                  aria-label={sessionTimer.paused ? t.resumeTimer : t.pauseTimer}
                >
                  {sessionTimer.paused ? <Play size={12} /> : <Pause size={12} />}
                </button>
              )}
            </div>
          )}
        </div>

        <div
          className={"top-draw-tools" + (!canDraw ? " is-frozen" : "")}
          dir="ltr"
          onClickCapture={(e) => {
            if (!canDraw) {
              e.preventDefault();
              e.stopPropagation();
              triggerBannerFlash();
            }
          }}
        >
            <button
              type="button"
              className={"top-tool-btn" + (canDraw && activeTool.locked ? " active" : "")}
              aria-disabled={!canDraw}
              onClick={toggleToolLock}
              title={t.toolsBar.lock}
              aria-label={t.toolsBar.lock}
            >
              {!canDraw || activeTool.locked ? <Lock size={14} /> : <Unlock size={14} />}
            </button>
            <span className="top-tools-sep" />
            {[
              ["hand", Hand],
              ["selection", MousePointer2],
              ["rectangle", Square],
              ["diamond", Diamond],
              ["ellipse", Circle],
              ["arrow", ArrowRight],
              ["line", Minus],
              ["freedraw", Pencil],
              ["text", Type],
              ["image", ImageIcon],
              ["eraser", Eraser],
            ].map(([type, Icon]) => (
              <button
                key={type}
                type="button"
                className={"top-tool-btn" + (canDraw && activeTool.type === type ? " active" : "")}
                aria-disabled={!canDraw}
                onClick={() => pickTool(type)}
                title={t.toolsBar[type]}
                aria-label={t.toolsBar[type]}
              >
                <Icon size={14} />
              </button>
            ))}
            <span className="top-tools-sep" />
            <div className="menu-wrap" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className={
                  "top-tool-btn" +
                  (canDraw && (menu === "tools" || activeTool.type === "frame" || activeTool.type === "embeddable") ? " active" : "")
                }
                aria-disabled={!canDraw}
                onClick={() => setMenu(menu === "tools" ? null : "tools")}
                title={t.toolsBar.more}
                aria-label={t.toolsBar.more}
              >
                <Shapes size={14} />
              </button>
              {canDraw && menu === "tools" && (
                <div className="menu-pop" style={{ insetInlineEnd: 0, insetInlineStart: "auto" }} dir={isRtl ? "rtl" : "ltr"}>
                  <button type="button" className="menu-item" onClick={() => pickTool("frame")}>
                    <Frame size={15} />
                    {t.toolsBar.frame}
                  </button>
                  <button type="button" className="menu-item" onClick={() => pickTool("embeddable")}>
                    <Globe size={15} />
                    {t.toolsBar.embeddable}
                  </button>
                  <button type="button" className="menu-item" onClick={() => pickTool("laser")}>
                    <Wand2 size={15} />
                    {t.toolsBar.laser}
                  </button>
                </div>
              )}
            </div>
            <button
              type="button"
              className={"top-tool-btn" + (canDraw && activeTool.type === "laser" ? " active" : "")}
              aria-disabled={!canDraw}
              onClick={() => pickTool("laser")}
              title={t.toolsBar.laser}
              aria-label={t.toolsBar.laser}
            >
              <Wand2 size={14} />
            </button>
        </div>

        <div className="room-bar-actions">
          <button
            type="button"
            className={"sm " + (gridOn ? "active-tool" : "ghost")}
            onClick={() => setGridOn((g) => !g)}
            title={t.toolsBar.grid}
            aria-label={t.toolsBar.grid}
            aria-pressed={gridOn}
          >
            <Grid3x3 size={16} />
          </button>
          {canInsert && (
            <div className="menu-wrap" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className={"ghost sm" + (menu === "insert" ? " active-tool" : "")}
                onClick={() => setMenu(menu === "insert" ? null : "insert")}
              >
                <Plus size={16} />
                <span className="hide-sm">{t.insertMenu}</span>
              </button>
              {menu === "insert" && (
                <div className="menu-pop">
                  <button
                    type="button"
                    className="menu-item"
                    onClick={() => { setMenu(null); fileInput.current?.click(); }}
                  >
                    <FileUp size={15} />
                    {t.importPdf}
                  </button>
                  <button
                    type="button"
                    className="menu-item"
                    onClick={() => { setMenu(null); setShowLatex(true); }}
                  >
                    <Sigma size={15} />
                    {t.latex}
                  </button>
                </div>
              )}
              <input
                ref={fileInput}
                type="file"
                accept="application/pdf"
                hidden
                onChange={(e) => { importPdf(e.target.files[0]); e.target.value = ""; }}
              />
            </div>
          )}

          {manage && (
            <button
              type="button"
              className={"ghost sm" + (camQr ? " active-tool" : "")}
              onClick={() => openCamQr()}
              title={t.camPhone}
            >
              <Smartphone size={16} />
              <span className="hide-md">{t.camPhone}</span>
            </button>
          )}

          {perms.export && (
            <div className="menu-wrap" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className={"ghost sm" + (menu === "export" ? " active-tool" : "")}
                onClick={() => setMenu(menu === "export" ? null : "export")}
              >
                <Download size={16} />
                <span className="hide-md">{t.exportMenu}</span>
              </button>
              {menu === "export" && (
                <div className="menu-pop">
                  <button type="button" className="menu-item" onClick={() => { setMenu(null); exportPng(); }}>
                    <ImageIcon size={15} />
                    {t.export}
                  </button>
                  <button type="button" className="menu-item" onClick={() => { setMenu(null); exportPdf(); }}>
                    <FileText size={15} />
                    {t.exportPdf}
                  </button>
                </div>
              )}
            </div>
          )}

          {hiddenSupervise && (
            <span className="hidden-sv-chip" style={{ background: "#1e293b", color: "#fff", borderRadius: 999, padding: "3px 10px", fontSize: 12, whiteSpace: "nowrap" }}>
              {t.hiddenBanner}
            </span>
          )}

          <span className="divider-v hide-sm" />

          {!hiddenSupervise && (
          <Av
            roomId={roomId}
            user={user}
            perms={perms}
            t={t}
            event={avEvent}
            avPeers={avPeers}
            autoJoin={roomReady}
            onNotice={flash}
            onNeedAudioUnlock={handleNeedAudioUnlock}
            onCamTrack={setCamTrack}
          />
          )}

          {!hiddenSupervise && (
          <button
            type="button"
            className={"sm " + (hand ? "active-tool" : "ghost")}
            onClick={toggleHand}
            title={hand ? t.handDown : t.handUp}
          >
            <Hand size={16} />
            {hand && <span className="hide-md">{t.handDown}</span>}
          </button>
          )}

          {manage && roomInfo?.inviteToken && (
            <button type="button" className="primary sm" onClick={copyInvite} title={t.copyInvite}>
              <Link2 size={15} />
              <span className="hide-sm">{t.copyInvite}</span>
            </button>
          )}

          {manage && (
            <button
              type="button"
              className="ghost icon-sm"
              onClick={() => setShowSettings(true)}
              title={t.roomSettings}
              aria-label={t.roomSettings}
            >
              <Settings size={16} />
            </button>
          )}

          <button
            type="button"
            className="ghost icon-sm"
            onClick={toggleTheme}
            title={theme === "dark" ? t.themeLight : t.themeDark}
            aria-label={theme === "dark" ? t.themeLight : t.themeDark}
          >
            {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
          </button>

          {!manage && (
            <button
              type="button"
              className={"sm " + (side ? "active-tool" : "ghost")}
              onClick={() => setSide((s) => !s)}
              title={t.participants}
            >
              <Users size={16} />
              <span className="tabular">{peers.length}</span>
              {!side && unread > 0 && <span className="nav-count">{unread}</span>}
            </button>
          )}
        </div>
      </header>

      {(timerInWarn || timerOver) && !warnDismissed && sessionTimer && (
        <div className={"timer-alert-banner" + (timerUrgent ? " urgent" : "")} role="alert">
          <div className="timer-alert-main">
            <AlertTriangle size={16} style={{ flexShrink: 0 }} />
            <span>
              {timerOver
                ? t.sessionOverBanner
                : (sessionTimer.isTrial ? t.sessionWarnTrialBanner : t.sessionWarnBanner).replace(
                    "{m}",
                    String(Math.max(1, Math.ceil(timerRemMs / 60_000)))
                  )}
            </span>
          </div>
          <div className="timer-alert-actions">
            {manage && !sessionTimer.isTrial && (
              <>
                <button
                  type="button"
                  className="sm"
                  onClick={() => patchRoom({ extendMin: 15 }).then(() => flash(t.timerUpdated, "success"))}
                >
                  <span>{t.extend15}</span>
                </button>
                <button
                  type="button"
                  className="sm"
                  onClick={() => patchRoom({ resetTimer: true }).then(() => flash(t.timerUpdated, "success"))}
                >
                  <RotateCcw size={13} />
                  <span className="hide-sm">{t.resetTimer}</span>
                </button>
              </>
            )}
            <button
              type="button"
              className="ghost icon-sm"
              onClick={() => setWarnDismissed(true)}
              title={t.dismiss}
              aria-label={t.dismiss}
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {audioUnlockFn && (
        <div className="audio-unlock-banner" role="alert">
          <div className="row" style={{ gap: 8 }}>
            <VolumeX size={16} />
            <span>{t.audioBlockedBanner}</span>
          </div>
          <button type="button" className="primary sm" onClick={audioUnlockFn}>
            <Volume2 size={14} />
            <span>{t.enableSpeakerBtn}</span>
          </button>
        </div>
      )}

      {!canDraw && (
        <div className={"banner" + (bannerFlash ? " flash-red" : "")}>
          <EyeOff size={15} />
          <span>{t.viewOnly}</span>
        </div>
      )}

      <div className="main">
        <div
          className={
            "board" +
            (propsHidden ? " props-hidden" : propsCollapsed ? " props-collapsed" : "")
          }
          ref={boardRef}
          dir="ltr"
          onPointerDownCapture={(e) => {
            if (e.target.closest?.(".props-close-btn")) return;
            if (propsCollapsed && !propsHidden && e.target.closest?.(".App-menu__left")) {
              e.stopPropagation();
              e.preventDefault();
              setPropsCollapsed(false);
              return;
            }
            if (!propsCollapsed && !propsHidden && e.target.tagName === "CANVAS" && e.currentTarget.querySelector(".App-menu__left")) {
              setPropsCollapsed(true);
            }
          }}
          onKeyDownCapture={(e) => {
            if (e.key === "?" || (e.key === "/" && (e.ctrlKey || e.metaKey))) {
              e.stopPropagation();
              e.preventDefault();
            }
          }}
        >
          <Excalidraw
            excalidrawAPI={setApi}
            onChange={onChange}
            onPointerUpdate={onPointer}
            onScrollChange={onScroll}
            viewModeEnabled={!canDraw}
            theme={theme}
            langCode={lang === "ar" ? "ar-SA" : "en"}
            isCollaborating
            UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false } }}
          >
            <MainMenu>
              <MainMenu.DefaultItems.SaveAsImage />
              <MainMenu.DefaultItems.SearchMenu />
              <MainMenu.DefaultItems.ToggleTheme />
            </MainMenu>
          </Excalidraw>
          {api_ && canDraw && perms.text && ["owner", "host", "cohost"].includes(role) && (
            <TextDictation
              boardRef={boardRef}
              isRtl={isRtl}
              pageId={pageId}
              onEditorOpen={() => { setPropsHidden(false); setPropsCollapsed(false); }}
            />
          )}
          {api_ && canDraw && perms.text && ["owner", "host", "cohost"].includes(role) && (
            <TextBoxFrame boardRef={boardRef} api={api_} pageId={pageId} />
          )}
          {(camTrack || camPeerLive) && (
            <PhoneCamTile
              track={camTrack}
              tile={camTile || { x: 0.04, y: 0.06, w: 0.26, h: 0.34 }}
              canMove={manage}
              waitingText={t.camWaiting}
              title={manage ? t.camTileTitle : ""}
              onChange={camTileChange}
              onClose={manage ? stopCam : undefined}
              closeLabel={t.camCloseTile}
            />
          )}
          {camQr && (
            <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) setCamQr(null); }}>
              <div className="modal-card cam-qr-card" role="dialog" aria-modal="true" aria-label={t.camPhone}>
                <div className="modal-head">
                  <h3>{t.camPhone}</h3>
                  <button type="button" className="icon-sm ghost" onClick={() => setCamQr(null)} aria-label={t.back}>
                    <X size={16} />
                  </button>
                </div>
                <div className="cam-qr-body">
                  {!camPeerLive && camQr.exp > nowMs && (
                    <>
                      <img className="cam-qr-img" src={camQr.qrData} alt={t.camPhone} />
                      <p className="muted cam-qr-hint">{t.camPhoneHint}</p>
                      <p className="muted">{t.camQrExpires} {Math.max(0, Math.ceil((camQr.exp - nowMs) / 1000))}s</p>
                    </>
                  )}
                  {!camPeerLive && camQr.exp <= nowMs && (
                    <p className="muted cam-qr-hint">{t.errors.cam_link_expired}</p>
                  )}
                  {camPeerLive && <p className="cam-live-note">{t.camPhoneLive}</p>}
                  {camQr.usage && (
                    <p className="muted cam-qr-usage">{t.camUsage}: {(camQr.usage.bytes / 1e9).toFixed(1)} / {(camQr.usage.limitBytes / 1e9).toFixed(0)} GB</p>
                  )}
                  <div className="modal-actions">
                    {!camPeerLive && camQr.exp <= nowMs && (
                      <button type="button" className="primary" onClick={() => openCamQr(true)}>{t.camNewQr}</button>
                    )}
                    {camPeerLive && (
                      <button type="button" className="danger" onClick={stopCam}>{t.camStop}</button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
          {gridOn && <div className="board-grid" ref={gridRef} aria-hidden="true" />}
          {rotHandle && canDraw && (
            <div className="rot-handle-badge" style={{ left: rotHandle.x, top: rotHandle.y }} aria-hidden="true">
              <RotateCw size={12} strokeWidth={2.5} />
            </div>
          )}
          {canDraw && propsVisible && propsCollapsed && !propsHidden && (
            <button
              type="button"
              className="props-close-btn"
              onPointerDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
                setPropsHidden(true);
              }}
              onClick={(e) => {
                e.stopPropagation();
                setPropsHidden(true);
              }}
              title={t.dismiss}
              aria-label={t.dismiss}
            >
              <X size={12} strokeWidth={2.4} />
            </button>
          )}
        </div>

        <aside className={"side" + (side ? "" : " closed")}>
          <div className="side-tabs">
            <button
              type="button"
              className={"seg-btn" + (tab === "people" ? " on" : "")}
              onClick={() => setTab("people")}
            >
              <Users size={14} />
              <span>{t.participants}</span>
              <span className="muted tabular">({peers.length})</span>
            </button>
            <button
              type="button"
              className={"seg-btn" + (tab === "chat" ? " on" : "")}
              onClick={() => { setTab("chat"); setUnread(0); }}
            >
              <MessageSquare size={14} />
              <span>{t.chat}</span>
              {unread > 0 && <span className="nav-count">{unread}</span>}
            </button>
          </div>

          {tab === "people" && (
            <div className="side-body">
              {manage && !!pending.length && (
                <div className="pending-box">
                  <div className="pending-title">{t.pendingList} ({pending.length})</div>
                  {pending.map((m) => (
                    <div className="peer-top" key={m.user_id}>
                      <span className="peer-name">{m.name}</span>
                      <span className="row" style={{ gap: 4 }}>
                        <button type="button" className="primary icon-sm" onClick={() => patchMember(m.user_id, { admit: true })} title={t.admit}>
                          <Check size={14} />
                        </button>
                        <button type="button" className="danger icon-sm" onClick={() => patchMember(m.user_id, { deny: true })} title={t.deny}>
                          <X size={14} />
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {manage && (
                <div className="host-strip">
                  <button
                    type="button"
                    className={effectiveBulkMode === "locked" ? "lock-active" : ""}
                    onClick={() => bulk(false)}
                    title={t.disableAll}
                  >
                    <Lock size={13} />
                    <span>{t.disableAll}</span>
                  </button>
                  <button
                    type="button"
                    className={effectiveBulkMode === "unlocked" ? "unlock-active" : ""}
                    onClick={() => bulk(true)}
                    title={t.enableAll}
                  >
                    <Unlock size={13} />
                    <span>{t.enableAll}</span>
                  </button>
                </div>
              )}

              {orderedPeers.map((p) => {
                const m = byId.get(p.id);
                const editable = manage && m && p.id !== user.id && p.role !== "owner" && p.role !== "supervisor";
                const studentCanDraw = !!(m?.perms?.tools);
                const studentCanMic = !!(m?.perms?.mic) && !roomInfo?.micLock;
                if (editable) {
                  return (
                    <div key={p.id} className="peer-card">
                      <div className="peer-row">
                        <button
                          type="button"
                          className="peer-btn"
                          onClick={() => setSelectedStudentId(p.id)}
                          title={t.clickToManage}
                        >
                          <div className="peer-id">
                            <div className="avatar-circle" style={{ background: getPeerColor(p.id) }}>
                              {(p.name || "?").slice(0, 1).toUpperCase()}
                            </div>
                            <div className="peer-info">
                              <div className="peer-name">{p.name}</div>
                              <div className="peer-role">
                                {t.roles.participant} · {studentCanDraw ? t.presetCanDraw : t.presetViewOnly}
                              </div>
                            </div>
                          </div>
                        </button>
                        <div className="peer-actions">
                          {p.hand && <Hand size={14} style={{ color: "var(--warn)", flexShrink: 0 }} />}
                          <div className="peer-action-stack">
                            <button
                              type="button"
                              className={"peer-mic-btn" + (studentCanMic ? " on" : "")}
                              onClick={() => {
                                if (roomInfo?.micLock && !studentCanMic) {
                                  flash(t.blockMics, "error");
                                  return;
                                }
                                if (studentCanMic) {
                                  patchMember(p.id, { perms: { mic: false } });
                                  send({ t: "mute", userId: p.id });
                                  flash(t.muteNow, "success");
                                } else {
                                  send({ t: "mic-invite", userId: p.id });
                                  flash(t.askSpeak, "success");
                                }
                              }}
                              title={studentCanMic ? t.muteNow : t.askSpeak}
                              aria-label={studentCanMic ? t.muteNow : t.askSpeak}
                              aria-pressed={studentCanMic}
                            >
                              {studentCanMic ? <Mic size={13} /> : <MicOff size={13} />}
                            </button>
                            <button
                              type="button"
                              className="peer-cfg-btn"
                              onClick={() => setSelectedStudentId(p.id)}
                              title={t.clickToManage}
                              aria-label={t.clickToManage}
                            >
                              <SlidersHorizontal size={13} />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                }
                return (
                  <div key={p.id} className="peer-card">
                    <div className="peer-static">
                      <div className="peer-id">
                        <div className="avatar-circle" style={{ background: getPeerColor(p.id) }}>
                          {(p.name || "?").slice(0, 1).toUpperCase()}
                        </div>
                        <div className="peer-info">
                          <div className="peer-name">
                            {p.name}{p.id === user.id ? " · ★" : ""}
                          </div>
                          <div className="peer-role">{t.roles[p.role] || t.roles.participant}</div>
                        </div>
                      </div>
                      {p.hand && <Hand size={14} style={{ color: "var(--warn)", flexShrink: 0 }} />}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === "chat" && (
            <div className="chat-wrap">
              <div className="chatlist">
                {!chat.length && (
                  <div className="muted" style={{ textAlign: "center", marginTop: 24 }}>{t.noMessages}</div>
                )}
                {chat.map((c) => {
                  const mine = c.user_id === user.id;
                  return (
                    <div key={c.id} className={"msg" + (mine ? " mine" : "")}>
                      <div className="msg-head">
                        <span className="row" style={{ gap: 6 }}>
                          <b>{c.name}</b>
                          <span className="muted tabular" style={{ fontSize: 11 }}>
                            {new Date(c.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                          </span>
                        </span>
                        {(manage || mine) && (
                          <button
                            type="button"
                            className="msg-del"
                            onClick={() => send({ t: "chat-delete", id: c.id })}
                            title={t.delMsg}
                            aria-label={t.delMsg}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                      <div>{c.text}</div>
                    </div>
                  );
                })}
                <div ref={chatEndRef} />
              </div>
              {!hiddenSupervise && (
              <form className="chat-form" onSubmit={submitChat}>
                <input
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  disabled={!perms.chat}
                  placeholder={perms.chat ? t.chatPlaceholder : t.chatDisabledHint}
                  maxLength={1000}
                />
                <button type="submit" className="primary icon-btn" disabled={!perms.chat || !chatText.trim()} title={t.send}>
                  <Send size={15} />
                </button>
              </form>
              )}
            </div>
          )}
        </aside>
      </div>

      <footer className="pagesbar">
        <div className="pages-scroll">
          {pages.map((p, idx) => (
            <button
              type="button"
              key={p.id}
              className={"pagetab tabular" + (p.id === pageId ? " on" : "")}
              onClick={() => setPageId(p.id)}
            >
              {p.name || idx + 1}
            </button>
          ))}
        </div>

        {perms.pages && (
          <div className="pages-actions">
            <button type="button" className="primary sm" onClick={() => send({ t: "page-add" })} title={t.addPage}>
              <Plus size={14} />
              <span className="hide-sm">{t.addPage}</span>
            </button>
            <button type="button" className="ghost icon-sm" onClick={() => send({ t: "page-duplicate", page: pageId })} title={t.dupPage}>
              <Copy size={14} />
            </button>
            <button
              type="button"
              className="ghost icon-sm"
              onClick={async () => {
                const n = await ui.prompt(t.renPage, pages.find((p) => p.id === pageId)?.name);
                if (n) send({ t: "page-rename", page: pageId, name: n });
              }}
              title={t.renPage}
            >
              <Pencil size={14} />
            </button>
            <button
              type="button"
              className="ghost icon-sm"
              onClick={() => send({ t: "page-move", page: pageId, dir: -1 })}
              title={t.movePrev}
            >
              {isRtl ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
            </button>
            <button
              type="button"
              className="ghost icon-sm"
              onClick={() => send({ t: "page-move", page: pageId, dir: 1 })}
              title={t.moveNext}
            >
              {isRtl ? <ChevronLeft size={15} /> : <ChevronRight size={15} />}
            </button>
            <span className="divider-v" />
            <button
              type="button"
              className="ghost icon-sm"
              onClick={async () => {
                if (await ui.confirm(t.confirmClear, { danger: true })) send({ t: "clear", page: pageId });
              }}
              title={t.clearPage}
            >
              <Eraser size={14} />
            </button>
            <button
              type="button"
              className="danger icon-sm"
              disabled={pages.length <= 1}
              onClick={async () => {
                if (await ui.confirm(t.confirmDelPage, { danger: true, okText: t.delYes })) {
                  send({ t: "page-delete", page: pageId });
                }
              }}
              title={t.delPage}
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}
      </footer>

      {showLatex && (
        <LatexModal onClose={() => setShowLatex(false)} onInsert={insertLatexSvg} />
      )}

      {showSettings && manage && (
        <RoomSettingsModal
          roomInfo={roomInfo}
          onPatch={patchRoom}
          onCopyInvite={copyInvite}
          onEndSession={() => send({ t: "end" })}
          onClose={() => setShowSettings(false)}
        />
      )}

      {selectedStudentId && manage && byId.get(selectedStudentId) && (
        <StudentPermsModal
          student={byId.get(selectedStudentId)}
          color={getPeerColor(selectedStudentId)}
          onPatchPerms={(permsObj) => patchMember(selectedStudentId, { perms: permsObj })}
          onBan={() => patchMember(selectedStudentId, { ban: true })}
          onClose={() => setSelectedStudentId(null)}
        />
      )}
    </div>
  );
}
