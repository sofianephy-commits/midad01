// Teacher Control Panel: admit invited students, configure rooms & session timers, manage permissions, and review reports.
import React, { useCallback, useEffect, useState } from "react";
import {
  PenTool,
  Sun,
  Moon,
  Globe,
  LogOut,
  Plus,
  Search,
  Copy,
  RefreshCw,
  Trash2,
  Pencil,
  ArrowUpLeft,
  ArrowUpRight,
  Clock,
  RotateCcw,
  Pause,
  Play,
  SlidersHorizontal,
  Users,
  UserCheck,
  UserPlus,
  UserX,
  FolderOpen,
  BarChart3,
  Hourglass,
  Lock,
  Mic,
  Power,
  CheckCircle2,
  XCircle,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  Save,
  Calendar,
  BookOpen,
} from "lucide-react";
import { api, nav } from "./api.js";
import { useT } from "./i18n.jsx";
import { useUI } from "./ui.jsx";
import AccountMenu from "./AccountMenu.jsx";
import StudentPermsModal from "./StudentPermsModal.jsx";
import RoomEditModal from "./RoomEditModal.jsx";
import AddStudentModal from "./AddStudentModal.jsx";
import BoardGuide from "./BoardGuide.jsx";

const errText = (t, e) => (e && e.code ? t.errors[e.code] || t.err : t.netErr);
const fmt = (ts, lang) =>
  new Date(ts).toLocaleString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });

function fmtCountdown(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const p = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${p(h)}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
}

function fmtDuration(ms, t) {
  const totalMin = Math.floor(Math.max(0, ms) / 60_000);
  if (totalMin < 1) return `< 1 ${t.minutesShort}`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m} ${t.minutesShort}`;
}

function dayKeyOf(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function fmtTimeOnly(ts, lang) {
  return new Date(ts).toLocaleTimeString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
    timeStyle: "short",
  });
}

function fmtDayHeading(dayKey, todayKey, yesterdayKey, lang, t) {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dateObj = new Date(y, m - 1, d);
  const formatted = dateObj.toLocaleDateString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
    weekday: "long",
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  if (dayKey === todayKey) return `${t.todayLbl} — ${formatted}`;
  if (dayKey === yesterdayKey) return `${t.yesterdayLbl} — ${formatted}`;
  return formatted;
}

const COLORS = ["#2563eb", "#0891b2", "#059669", "#d97706", "#db2777", "#7c3aed"];
const colorOf = (id) => COLORS[Math.abs([...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0)) % COLORS.length];

export default function TeacherPanel({ user, onLogout, onUserUpdate, unreadCount = 0, onUnreadChange }) {
  const { t, lang, toggle, theme, toggleTheme } = useT();
  const ui = useUI();

  const canTeach = !user.is_admin && (user.account_role === "teacher" || user.account_role === "trial");
  const isTrial = user.account_role === "trial";
  const isRtl = lang === "ar";

  const [data, setData] = useState(null);
  const [tab, setTab] = useState("rooms");
  const [pickedInitTab, setPickedInitTab] = useState(false);

  // Create room form
  const [cName, setCName] = useState("");
  const [cCode, setCCode] = useState("");
  const [cDur, setCDur] = useState(60);
  const [cBusy, setCBusy] = useState(false);

  // Filters
  const [qRoom, setQRoom] = useState("");
  const [qStudent, setQStudent] = useState("");
  const [roomFilter, setRoomFilter] = useState("all");
  const [qReport, setQReport] = useState("");
  const [reportRoom, setReportRoom] = useState("all");
  const [reportRange, setReportRange] = useState("all");
  const [reportDate, setReportDate] = useState(() => dayKeyOf(Date.now()));
  const [hideShortEmpty, setHideShortEmpty] = useState(true);
  const [onlyWithStudents, setOnlyWithStudents] = useState(false);

  // Expanded room settings editors & drafts: roomId -> { name, passcode, durationMin, warnMin }
  const [openRoomCfg, setOpenRoomCfg] = useState({});
  const [roomDrafts, setRoomDrafts] = useState({});
  const [permTarget, setPermTarget] = useState(null); // { roomId, roomName, student }
  const [editingRoom, setEditingRoom] = useState(null);
  const [addStudentRoom, setAddStudentRoom] = useState(null);
  const [studentDir, setStudentDir] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(
    () =>
      api("/teacher/overview")
        .then((d) => {
          setData(d);
          if (d?.settings?.sessionDurationMin) {
            setCDur((prev) => (prev === 60 ? d.settings.sessionDurationMin : prev));
          }
          if (!pickedInitTab) {
            setPickedInitTab(true);
            const pendingSum = (d.rooms || []).reduce((acc, r) => acc + (r.pendingCount || 0), 0);
            if (pendingSum > 0) setTab("waiting");
          }
        })
        .catch((x) => ui.toast(errText(t, x), "error")),
    [pickedInitTab, t]
  );

  const openAddStudent = async (room) => {
    setAddStudentRoom(room);
    if (!studentDir) {
      try {
        const d = await api("/students");
        setStudentDir(d.users || []);
      } catch (x) {
        setAddStudentRoom(null);
        ui.toast(errText(t, x), "error");
      }
    }
  };

  useEffect(() => {
    if (!canTeach) return;
    load();
    const id = setInterval(load, 4000);
    return () => clearInterval(id);
  }, [canTeach]);

  useEffect(() => {
    if (!isTrial || !user.trial?.expiresAt) return;
    const id = setInterval(() => {
      const cur = Date.now();
      setNow(cur);
      if (cur >= user.trial.expiresAt) {
        api("/me").catch(() => {
          ui.toast(t.trialExpiredEnded, "error");
          onLogout();
        });
      }
    }, 1000);
    return () => clearInterval(id);
  }, [isTrial, user.trial?.expiresAt]);

  if (!canTeach) {
    nav(user.is_admin ? "/admin" : "/");
    return null;
  }

  const rooms = data?.rooms || [];
  const sessions = data?.sessions || [];

  // Derived student collections across owned rooms
  const waitingEntries = [];
  const studentEntries = [];
  const bannedEntries = [];
  for (const r of rooms) {
    for (const m of r.members || []) {
      const entry = { ...m, roomId: r.id, roomName: r.name };
      if (m.banned) bannedEntries.push(entry);
      else if (m.pending) waitingEntries.push(entry);
      else studentEntries.push(entry);
    }
  }

  const totalPending = waitingEntries.length;
  const activeRoomsCount = rooms.filter((r) => r.isActiveNow).length;
  const totalSessionsMs = sessions.reduce((acc, s) => acc + (s.durationMs || 0), 0);
  const trialMaxRooms = user.trial?.maxRooms || 1;
  const trialRemMs = isTrial && user.trial?.expiresAt ? Math.max(0, user.trial.expiresAt - now) : null;

  const act = async (fn, okMsg) => {
    try {
      await fn();
      if (okMsg) ui.toast(okMsg, "success");
      load();
    } catch (x) {
      ui.toast(errText(t, x), "error");
    }
  };

  async function createRoom(e) {
    e.preventDefault();
    if (!cName.trim()) { ui.toast(t.vRoom, "error"); return; }
    setCBusy(true);
    try {
      await api("/rooms", {
        method: "POST",
        body: {
          name: cName.trim(),
          passcode: cCode.trim() || null,
          ...(isTrial ? {} : { sessionDurationMin: Number(cDur) || 60 }),
        },
      });
      setCName("");
      setCCode("");
      ui.toast(t.roomCreated, "success");
      load();
    } catch (x) {
      ui.toast(errText(t, x), "error");
    } finally {
      setCBusy(false);
    }
  }

  const patchRoom = (roomId, body, okMsg = t.roomSaved) =>
    act(() => api(`/rooms/${roomId}`, { method: "PATCH", body }), okMsg);

  const patchMember = (roomId, userId, body, okMsg) =>
    act(() => api(`/rooms/${roomId}/members/${userId}`, { method: "PATCH", body }), okMsg);

  const copyInvite = async (inviteToken) => {
    const url = `${location.origin}/join/${inviteToken}`;
    await navigator.clipboard?.writeText(url).catch(() => {});
    ui.toast(t.copied, "success");
  };

  const toggleRoomEditor = (r) => {
    const next = !openRoomCfg[r.id];
    setOpenRoomCfg((prev) => ({ ...prev, [r.id]: next }));
    if (next && !roomDrafts[r.id]) {
      setRoomDrafts((prev) => ({
        ...prev,
        [r.id]: {
          name: r.name,
          passcode: r.passcode || "",
          durationMin: r.sessionDurationMin || 60,
          warnMin: r.sessionWarnMin || data?.settings?.sessionWarnMin || 10,
        },
      }));
    }
  };

  const deleteRoom = async (r) => {
    if (await ui.confirm(t.confirmDel, { danger: true, okText: t.delYes })) {
      act(() => api(`/rooms/${r.id}`, { method: "DELETE" }), t.roomDeleted);
    }
  };

  const endRoomSession = async (r) => {
    if (await ui.confirm(t.confirmEnd, { danger: true, okText: t.endSession })) {
      act(() => api(`/teacher/rooms/${r.id}/end`, { method: "POST" }), t.sessionEndedNotice);
    }
  };

  const admitAllForRoom = (roomId) =>
    act(() => api(`/teacher/rooms/${roomId}/admit-all`, { method: "POST" }), t.admittedAllToast);

  const filteredRooms = qRoom.trim()
    ? rooms.filter((r) => r.name.toLowerCase().includes(qRoom.trim().toLowerCase()))
    : rooms;

  const matchesStudentFilter = (entry) => {
    if (roomFilter !== "all" && entry.roomId !== roomFilter) return false;
    const s = qStudent.trim().toLowerCase();
    if (!s) return true;
    return entry.name.toLowerCase().includes(s) || entry.roomName.toLowerCase().includes(s);
  };

  const visibleStudents = studentEntries.filter(matchesStudentFilter);
  const visibleBanned = bannedEntries.filter(matchesStudentFilter);

  const todayKey = dayKeyOf(now);
  const yesterdayKey = dayKeyOf(now - 86_400_000);
  const startOfToday = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), new Date(now).getDate()).getTime();
  const weekStartMs = startOfToday - 6 * 86_400_000;
  const monthStartMs = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 1).getTime();

  const reportRoomOptions = [];
  const seenReportRoomIds = new Set();
  for (const r of rooms) {
    seenReportRoomIds.add(r.id);
    reportRoomOptions.push({ id: r.id, name: r.name });
  }
  for (const s of sessions) {
    if (s.roomId && !seenReportRoomIds.has(s.roomId)) {
      seenReportRoomIds.add(s.roomId);
      reportRoomOptions.push({ id: s.roomId, name: s.roomName });
    }
  }

  const isShortEmptySession = (s) => !s.active && s.durationMs < 60_000 && s.studentCount === 0;
  const shortEmptyCount = sessions.filter(isShortEmptySession).length;

  const filteredReports = sessions.filter((s) => {
    if (reportRoom !== "all" && s.roomId !== reportRoom) return false;
    if (hideShortEmpty && isShortEmptySession(s)) return false;
    if (onlyWithStudents && s.studentCount === 0) return false;
    const sDay = dayKeyOf(s.startedAt);
    if (reportRange === "today" && sDay !== todayKey) return false;
    if (reportRange === "yesterday" && sDay !== yesterdayKey) return false;
    if (reportRange === "week" && s.startedAt < weekStartMs) return false;
    if (reportRange === "month" && s.startedAt < monthStartMs) return false;
    if (reportRange === "custom" && reportDate && sDay !== reportDate) return false;
    if (qReport.trim()) {
      const needle = qReport.trim().toLowerCase();
      const matchRoom = s.roomName.toLowerCase().includes(needle);
      const matchStudent = (s.students || []).some((st) => st.name.toLowerCase().includes(needle));
      if (!matchRoom && !matchStudent) return false;
    }
    return true;
  });

  const groupedReports = [];
  const dayGroupMap = new Map();
  for (const s of filteredReports) {
    const dk = dayKeyOf(s.startedAt);
    let grp = dayGroupMap.get(dk);
    if (!grp) {
      grp = { dayKey: dk, items: [], totalMs: 0 };
      dayGroupMap.set(dk, grp);
      groupedReports.push(grp);
    }
    grp.items.push(s);
    grp.totalMs += s.durationMs;
  }

  const filteredTotalMs = filteredReports.reduce((acc, s) => acc + s.durationMs, 0);
  const filteredMaxPeak = filteredReports.reduce((acc, s) => Math.max(acc, s.peakStudents || 0), 0);

  const endedSessionsCount = sessions.filter((s) => !s.active).length;

  const deleteSessionRow = (id) =>
    act(() => api(`/teacher/sessions/${id}`, { method: "DELETE" }), t.deletedSessionToast);

  const cleanupShortLogs = async () => {
    if (await ui.confirm(t.confirmCleanupShort, { danger: true, okText: t.cleanupShortBtn })) {
      act(() => api("/teacher/sessions/cleanup", { method: "POST" }), t.cleanedToast);
    }
  };

  const clearArchiveLogs = async () => {
    if (await ui.confirm(t.confirmClearArchive, { danger: true, okText: t.clearArchiveBtn })) {
      act(() => api("/teacher/sessions/clear", { method: "POST" }), t.clearedArchiveToast);
    }
  };

  const activePermTarget = permTarget
    ? rooms
        .find((r) => r.id === permTarget.roomId)
        ?.members?.find((m) => m.userId === permTarget.userId)
    : null;

  return (
    <div className="app-shell">
      <header className="app-header">
        <span className="brand">
          <span className="brand-mark"><PenTool size={16} /></span>
          <span>{t.app}</span>
          <span className="brand-domain hide-sm">najh.top</span>
        </span>

        <nav className="app-nav">
          <button
            type="button"
            className={"nav-link" + (tab !== "guide" ? " active" : "")}
            onClick={() => { if (tab === "guide") setTab("rooms"); else nav("/teacher"); }}
          >
            <span>{t.teacherPanel}</span>
            {totalPending > 0 && <span className="nav-count">{totalPending}</span>}
          </button>
          <button type="button" className="nav-link" onClick={() => nav("/")}>
            {t.rooms}
          </button>
          <button
            type="button"
            className={"nav-link" + (tab === "guide" ? " active" : "")}
            onClick={() => setTab("guide")}
          >
            <BookOpen size={14} />
            <span>{t.boardGuideTab}</span>
          </button>
        </nav>

        <div className="row" style={{ gap: 6 }}>
          <AccountMenu
            user={user}
            roleLabel={t.accountTitles?.[user.account_role] || t.accountRoles[user.account_role]}
            onUserUpdate={onUserUpdate}
            unreadCount={unreadCount}
            onUnreadChange={onUnreadChange}
          />
          <button type="button" className="ghost sm" onClick={toggle}>
            <Globe size={15} />
            <span>{t.lang}</span>
          </button>
          <button
            type="button"
            className="ghost icon-btn"
            onClick={toggleTheme}
            title={theme === "dark" ? t.themeLight : t.themeDark}
            aria-label={theme === "dark" ? t.themeLight : t.themeDark}
          >
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button type="button" className="ghost sm" onClick={onLogout} title={t.logout}>
            <LogOut size={15} />
            <span className="hide-sm">{t.logout}</span>
          </button>
        </div>
      </header>

      <main className="page-container">
        <div className="page-head">
          <div>
            <h1 className="page-title">{t.teacherPanelTitle}</h1>
            <p className="page-sub">{t.teacherPanelSub}</p>
          </div>
          <button type="button" className="ghost sm" onClick={load} title={t.rotateInvite}>
            <RefreshCw size={15} />
          </button>
        </div>

        {isTrial && user.trial && (
          <div className="trial-banner" role="status">
            <div className="trial-banner-info">
              <div className="trial-banner-ico"><Hourglass size={19} /></div>
              <div>
                <b style={{ fontSize: 14.5, display: "block", marginBottom: 3 }}>{t.trialBannerTitle}</b>
                <div className="meta-line">
                  <span className="tabular">{t.trialRoomsUsage}: {rooms.length}/{trialMaxRooms}</span>
                  <span className="sep">·</span>
                  <span className="tabular">{t.trialStudentsCap}: {user.trial.maxStudents}</span>
                  <span className="sep">·</span>
                  <span>{t.trialAutoDeleteShort}</span>
                </div>
              </div>
            </div>
            {trialRemMs !== null && (
              <div className={"trial-banner-clock" + (trialRemMs <= 5 * 60_000 ? " urgent" : "")}>
                <Clock size={16} />
                <span>{fmtCountdown(trialRemMs)}</span>
              </div>
            )}
          </div>
        )}

        {/* Quick Overview KPIs */}
        <div className="teacher-kpi-grid">
          <button
            type="button"
            className={"teacher-kpi" + (tab === "waiting" ? " on" : "") + (totalPending > 0 ? " highlight" : "")}
            aria-pressed={tab === "waiting"}
            onClick={() => setTab("waiting")}
          >
            <span className="teacher-kpi-ico warn"><UserCheck size={17} /></span>
            <div>
              <div className="teacher-kpi-val tabular">{totalPending}</div>
              <div className="teacher-kpi-lbl">{t.statWaitingLbl}</div>
            </div>
          </button>
          <button
            type="button"
            className={"teacher-kpi" + (tab === "rooms" ? " on" : "")}
            aria-pressed={tab === "rooms"}
            onClick={() => setTab("rooms")}
          >
            <span className="teacher-kpi-ico"><FolderOpen size={17} /></span>
            <div>
              <div className="teacher-kpi-val tabular">
                {rooms.length}
                {activeRoomsCount > 0 && <span className="teacher-kpi-sub"> · {activeRoomsCount} {t.liveNow}</span>}
              </div>
              <div className="teacher-kpi-lbl">{t.statRoomsLbl}</div>
            </div>
          </button>
          <button
            type="button"
            className={"teacher-kpi" + (tab === "students" ? " on" : "")}
            aria-pressed={tab === "students"}
            onClick={() => setTab("students")}
          >
            <span className="teacher-kpi-ico ok"><Users size={17} /></span>
            <div>
              <div className="teacher-kpi-val tabular">{studentEntries.length}</div>
              <div className="teacher-kpi-lbl">{t.statStudentsLbl}</div>
            </div>
          </button>
          <button
            type="button"
            className={"teacher-kpi" + (tab === "reports" ? " on" : "")}
            aria-pressed={tab === "reports"}
            onClick={() => setTab("reports")}
          >
            <span className="teacher-kpi-ico"><BarChart3 size={17} /></span>
            <div>
              <div className="teacher-kpi-val tabular">
                {sessions.length}
                {totalSessionsMs > 0 && <span className="teacher-kpi-sub"> · {fmtDuration(totalSessionsMs, t)}</span>}
              </div>
              <div className="teacher-kpi-lbl">{t.statSessionsLbl}</div>
            </div>
          </button>
        </div>

        {/* Filters */}
        {((tab === "rooms" && rooms.length > 0) || tab === "students") && (
          <div className="section-bar" style={{ gap: 12 }}>
            {tab === "rooms" && rooms.length > 0 && (
              <div className="search-box">
                <Search size={15} />
                <input value={qRoom} onChange={(e) => setQRoom(e.target.value)} placeholder={t.searchRooms} />
              </div>
            )}

            {tab === "students" && (
              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                <select
                  className="role-select"
                  value={roomFilter}
                  onChange={(e) => setRoomFilter(e.target.value)}
                  style={{ minHeight: 38 }}
                >
                  <option value="all">{t.allRoomsFilter}</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
                <div className="search-box">
                  <Search size={15} />
                  <input value={qStudent} onChange={(e) => setQStudent(e.target.value)} placeholder={t.searchStudents} />
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 1: WAITING / JOIN REQUESTS */}
        {data && tab === "waiting" && (
          <div className="settings-stack">
            {!waitingEntries.length ? (
              <div className="empty-state">
                <div style={{ marginBottom: 6, fontWeight: 600 }}>{t.noWaitingStudents}</div>
                <div className="muted" style={{ fontSize: 13 }}>{t.waitingHint}</div>
              </div>
            ) : (
              rooms
                .filter((r) => r.pendingCount > 0)
                .map((r) => {
                  const list = (r.members || []).filter((m) => !m.banned && m.pending);
                  return (
                    <div className="ucard" key={r.id}>
                      <div className="uhead" style={{ marginBottom: 12 }}>
                        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                          <b style={{ fontSize: 15.5 }}>{r.name}</b>
                          <span className="tag warn tabular">{list.length} {t.pendingList}</span>
                        </div>
                        <button type="button" className="primary sm" onClick={() => admitAllForRoom(r.id)}>
                          <CheckCircle2 size={14} />
                          <span>{t.admitAll}</span>
                        </button>
                      </div>
                      <div className="teacher-waiting-grid">
                        {list.map((m) => (
                          <div className="teacher-waiting-row" key={m.userId}>
                            <div className="row" style={{ gap: 10 }}>
                              <div className="avatar-circle" style={{ background: colorOf(m.userId) }}>
                                {(m.name || "?").slice(0, 1).toUpperCase()}
                              </div>
                              <div>
                                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                                  <span style={{ fontWeight: 600, fontSize: 14 }}>{m.name}</span>
                                  <span className={"tag " + (m.accountPending ? "admin" : "")}>
                                    {m.accountPending ? t.inviteSignupBadge : t.waitingRoomBadge}
                                  </span>
                                </div>
                                <div className="muted" style={{ fontSize: 12 }}>{t.accountRoles.student}</div>
                              </div>
                            </div>
                            <div className="row" style={{ gap: 6 }}>
                              <button
                                type="button"
                                className="primary sm"
                                onClick={() => patchMember(r.id, m.userId, { admit: true }, t.admittedToast)}
                              >
                                <CheckCircle2 size={14} />
                                <span>{t.admit}</span>
                              </button>
                              <button
                                type="button"
                                className="danger sm"
                                onClick={() => patchMember(r.id, m.userId, { deny: true }, t.deniedToast)}
                              >
                                <XCircle size={14} />
                                <span>{t.deny}</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })
            )}
          </div>
        )}

        {/* TAB 2: ROOMS & SESSION SETTINGS */}
        {data && tab === "rooms" && (
          <div className="settings-stack">
            <form className="create-bar" onSubmit={createRoom} noValidate style={{ marginBottom: 4 }}>
              <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                <span className="create-bar-title">
                  {t.newRoom}
                  {isTrial && <span className="muted tabular" style={{ marginInlineStart: 8 }}>({rooms.length}/{trialMaxRooms})</span>}
                </span>
                <span className="muted" style={{ fontSize: 12.5 }}>{t.roomCreateHint}</span>
              </div>
              <div className="create-bar-row">
                <input
                  className="grow"
                  placeholder={t.roomName}
                  value={cName}
                  onChange={(e) => setCName(e.target.value)}
                  maxLength={80}
                  disabled={cBusy || (isTrial && rooms.length >= trialMaxRooms)}
                />
                <input
                  style={{ width: 170 }}
                  placeholder={t.optionalCode}
                  value={cCode}
                  onChange={(e) => setCCode(e.target.value)}
                  maxLength={40}
                  disabled={cBusy || (isTrial && rooms.length >= trialMaxRooms)}
                />
                {!isTrial && (
                  <div className="row" style={{ gap: 5 }}>
                    <input
                      type="number"
                      min={5}
                      max={600}
                      value={cDur}
                      onChange={(e) => setCDur(e.target.value)}
                      style={{ width: 78 }}
                      title={t.sessionDurationLbl}
                    />
                    <span className="muted" style={{ fontSize: 12.5 }}>{t.minutesShort}</span>
                  </div>
                )}
                <button
                  type="submit"
                  className="primary"
                  disabled={cBusy || (isTrial && rooms.length >= trialMaxRooms)}
                >
                  <Plus size={16} />
                  <span>{t.create}</span>
                </button>
              </div>
              {isTrial && rooms.length >= trialMaxRooms && <div className="field-hint">{t.errors.trial_room_limit}</div>}
            </form>

            {!filteredRooms.length ? (
              <div className="empty-state">{rooms.length ? t.noResults : t.empty}</div>
            ) : (
              filteredRooms.map((r) => {
                const expanded = !!openRoomCfg[r.id];
                const draft = roomDrafts[r.id] || {
                  name: r.name,
                  passcode: r.passcode || "",
                  durationMin: r.sessionDurationMin || 60,
                  warnMin: r.sessionWarnMin || data?.settings?.sessionWarnMin || 10,
                };
                const inviteUrl = r.inviteToken ? `${location.origin}/join/${r.inviteToken}` : "";
                return (
                  <div className="ucard" key={r.id}>
                    <div className="uhead">
                      <div>
                        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                          <b style={{ fontSize: 16 }}>{r.name}</b>
                          <span className={"tag " + (r.isActiveNow ? "ok" : "")}>
                            {r.isActiveNow ? `${t.liveNow} (${r.onlineCount})` : t.offlineNow}
                          </span>
                          {r.waiting && <span className="tag admin">{t.waitingRoom}</span>}
                          {r.pendingCount > 0 && (
                            <button
                              type="button"
                              className="tag warn tabular"
                              style={{ cursor: "pointer", border: 0 }}
                              onClick={() => setTab("waiting")}
                            >
                              {r.pendingCount} {t.pendingList}
                            </button>
                          )}
                          {r.locked && (
                            <span className="tag warn">
                              <Lock size={11} style={{ marginInlineEnd: 3 }} />
                              {t.lockedTag}
                            </span>
                          )}
                          {r.hasPasscode && <span className="tag">{t.passcode}: {r.passcode}</span>}
                        </div>
                        <div className="meta-line" style={{ marginTop: 6 }}>
                          <span className="tabular">{t.studentsCountLbl}: {r.studentCount}</span>
                          <span className="sep">·</span>
                          <span className="tabular">{t.pagesCountLbl}: {r.pageCount}</span>
                          <span className="sep">·</span>
                          <span className="tabular">{t.sessionTimerLbl}: {r.sessionDurationMin} {t.minutesShort}</span>
                          {r.createdAt && (
                            <>
                              <span className="sep">·</span>
                              <span>{fmt(r.createdAt, lang)}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="row wrapbtn" style={{ gap: 6 }}>
                        <button type="button" className="primary sm" onClick={() => nav("/r/" + r.id)}>
                          <span>{t.open}</span>
                          {isRtl ? <ArrowUpLeft size={14} /> : <ArrowUpRight size={14} />}
                        </button>
                        <button
                          type="button"
                          className={"sm " + (expanded ? "active-tool" : "")}
                          onClick={() => toggleRoomEditor(r)}
                        >
                          <SlidersHorizontal size={13} />
                          <span>{t.sessionControlsExpanded}</span>
                          {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </button>
                        {r.isActiveNow && (
                          <button type="button" className="sm" onClick={() => endRoomSession(r)} title={t.endSession}>
                            <Power size={13} />
                            <span className="hide-md">{t.endSession}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="icon-sm"
                          onClick={() => openAddStudent(r)}
                          title={t.addStudent}
                          aria-label={t.addStudent}
                        >
                          <UserPlus size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-sm"
                          onClick={() => setEditingRoom(r.id)}
                          title={t.edit}
                          aria-label={t.edit}
                        >
                          <Pencil size={14} />
                        </button>
                        <button type="button" className="danger icon-sm" onClick={() => deleteRoom(r)} title={t.del}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    {/* Invite link & quick 1-click session controls */}
                    <div className="teacher-room-bar">
                      {inviteUrl && (
                        <div className="teacher-invite-row">
                          <span className="muted" style={{ fontSize: 12, flexShrink: 0 }}>{t.inviteLinkLabel}:</span>
                          <input value={inviteUrl} readOnly dir="ltr" className="teacher-invite-input" />
                          <button type="button" className="sm" onClick={() => copyInvite(r.inviteToken)} title={t.copyInvite}>
                            <Copy size={13} />
                            <span className="hide-sm">{t.copyInvite}</span>
                          </button>
                          <button
                            type="button"
                            className="sm"
                            onClick={() => patchRoom(r.id, { rotateInvite: true }, t.inviteRotated)}
                            title={t.rotateInvite}
                          >
                            <RefreshCw size={13} />
                          </button>
                        </div>
                      )}

                      <div className="teacher-quick-switches">
                        <label className="sw">
                          <span>{t.waitingRoom}</span>
                          <input
                            type="checkbox"
                            checked={!!r.waiting}
                            onChange={(e) => patchRoom(r.id, { waiting: e.target.checked })}
                          />
                          <i />
                        </label>
                        <label className="sw">
                          <span>{t.lock}</span>
                          <input
                            type="checkbox"
                            checked={!!r.locked}
                            onChange={(e) => patchRoom(r.id, { locked: e.target.checked })}
                          />
                          <i />
                        </label>
                        <label className="sw">
                          <span>{t.chatOff}</span>
                          <input
                            type="checkbox"
                            checked={!!r.chatOff}
                            onChange={(e) => patchRoom(r.id, { chatOff: e.target.checked })}
                          />
                          <i />
                        </label>
                        <label className="sw">
                          <span>{t.blockMics}</span>
                          <input
                            type="checkbox"
                            checked={!!r.micLock}
                            onChange={(e) => patchRoom(r.id, { micLock: e.target.checked })}
                          />
                          <i />
                        </label>
                      </div>
                    </div>

                    {/* Expanded Rename / Passcode / Timer Controls */}
                    {expanded && (
                      <div className="teacher-room-editor">
                        <div className="settings-fields">
                          <div className="field">
                            <label className="field-label">{t.roomName}</label>
                            <input
                              value={draft.name}
                              onChange={(e) =>
                                setRoomDrafts((p) => ({ ...p, [r.id]: { ...draft, name: e.target.value } }))
                              }
                              maxLength={80}
                            />
                          </div>
                          <div className="field">
                            <label className="field-label">{t.passcode}</label>
                            <input
                              value={draft.passcode}
                              placeholder={t.optionalCode}
                              onChange={(e) =>
                                setRoomDrafts((p) => ({ ...p, [r.id]: { ...draft, passcode: e.target.value } }))
                              }
                              maxLength={40}
                            />
                          </div>
                          {!r.isTrialRoom && (
                            <div style={{ display: "grid", gap: 10 }}>
                              <div className="field">
                                <label className="field-label">{t.sessionDurationLbl}</label>
                                <input
                                  type="number"
                                  min={5}
                                  max={600}
                                  value={draft.durationMin}
                                  onChange={(e) =>
                                    setRoomDrafts((p) => ({ ...p, [r.id]: { ...draft, durationMin: e.target.value } }))
                                  }
                                />
                              </div>
                              <div className="field">
                                <label className="field-label">{t.sessionWarnLbl}</label>
                                <input
                                  type="number"
                                  min={1}
                                  max={120}
                                  value={draft.warnMin}
                                  onChange={(e) =>
                                    setRoomDrafts((p) => ({ ...p, [r.id]: { ...draft, warnMin: e.target.value } }))
                                  }
                                />
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="row-wrap" style={{ justifyContent: "space-between", alignItems: "center", marginTop: 10 }}>
                          {!r.isTrialRoom ? (
                            <div className="row-wrap" style={{ gap: 6 }}>
                              <button
                                type="button"
                                className="sm"
                                onClick={() => patchRoom(r.id, { extendMin: 15 }, t.timerUpdated)}
                              >
                                <Clock size={13} />
                                <span>{t.extend15}</span>
                              </button>
                              <button
                                type="button"
                                className="sm"
                                onClick={() => patchRoom(r.id, { resetTimer: true }, t.timerUpdated)}
                              >
                                <RotateCcw size={13} />
                                <span>{t.resetTimer}</span>
                              </button>
                              {r.timer && (
                                <button
                                  type="button"
                                  className="sm"
                                  onClick={() => patchRoom(r.id, { pauseTimer: !r.timer.paused }, t.timerUpdated)}
                                >
                                  {r.timer.paused ? <Play size={13} /> : <Pause size={13} />}
                                  <span>{r.timer.paused ? t.resumeTimer : t.pauseTimer}</span>
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="muted" style={{ fontSize: 12.5 }}>
                              {t.trialBannerTitle} · {r.sessionDurationMin} {t.minutesShort}
                            </span>
                          )}

                          <button
                            type="button"
                            className="primary sm"
                            disabled={!draft.name.trim()}
                            onClick={() =>
                              patchRoom(r.id, {
                                name: draft.name.trim(),
                                passcode: draft.passcode.trim() || null,
                                ...(!r.isTrialRoom
                                  ? {
                                      sessionDurationMin: Number(draft.durationMin) || 60,
                                      sessionWarnMin: Number(draft.warnMin) || 10,
                                    }
                                  : {}),
                              })
                            }
                          >
                            <Save size={13} />
                            <span>{t.save}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* TAB 3: STUDENTS & PERMISSIONS */}
        {data && tab === "students" && (
          <div className="settings-stack">
            {!visibleStudents.length && !visibleBanned.length ? (
              <div className="empty-state">
                {studentEntries.length || bannedEntries.length ? t.noResults : t.noTeacherStudents}
              </div>
            ) : (
              <>
                {visibleStudents.length > 0 && (
                  <div className="admin-card-grid">
                    {visibleStudents.map((m) => {
                      const canDrawNow = !!(m.perms?.tools && m.perms?.draw);
                      const canMicNow = !!m.perms?.mic;
                      return (
                        <div className="ucard" key={`${m.roomId}:${m.userId}`} style={{ marginBottom: 0 }}>
                          <div className="uhead" style={{ alignItems: "flex-start" }}>
                            <div className="row" style={{ gap: 10 }}>
                              <div className="avatar-circle" style={{ background: colorOf(m.userId) }}>
                                {(m.name || "?").slice(0, 1).toUpperCase()}
                              </div>
                              <div>
                                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                                  <b style={{ fontSize: 14.5 }}>{m.name}</b>
                                  {m.online && <span className="tag ok">{t.liveNow}</span>}
                                </div>
                                <div className="meta-line" style={{ marginTop: 4 }}>
                                  <span>{m.roomName}</span>
                                  {!canDrawNow && !canMicNow && (
                                    <>
                                      <span className="sep">·</span>
                                      <span>{t.viewOnlyBadge}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className="row-wrap" style={{ gap: 6, marginTop: 4 }}>
                            <button
                              type="button"
                              className={"sm " + (canMicNow ? "primary" : "")}
                              onClick={() =>
                                patchMember(
                                  m.roomId,
                                  m.userId,
                                  {
                                    perms: { mic: !canMicNow },
                                    ...(canMicNow ? { muteNow: true } : { inviteMic: true }),
                                  },
                                  t.permSaved
                                )
                              }
                            >
                              <Mic size={13} />
                              <span>{t.quickMic}</span>
                            </button>
                            <button
                              type="button"
                              className="sm"
                              onClick={() => setPermTarget({ roomId: m.roomId, roomName: m.roomName, userId: m.userId })}
                            >
                              <SlidersHorizontal size={13} />
                              <span>{t.perms}</span>
                            </button>
                          </div>

                          <div className="uhead-actions" style={{ marginTop: 6, paddingTop: 10, borderTop: "1px solid var(--line)" }}>
                            <button
                              type="button"
                              className="sm"
                              onClick={async () => {
                                if (await ui.confirm(t.confirmRemoveStudent, { okText: t.removeStudent })) {
                                  patchMember(m.roomId, m.userId, { remove: true }, t.removedToast);
                                }
                              }}
                            >
                              <UserX size={13} />
                              <span>{t.removeStudent}</span>
                            </button>
                            <button
                              type="button"
                              className="danger sm"
                              onClick={async () => {
                                if (await ui.confirm(t.confirmBanStudent, { danger: true, okText: t.ban })) {
                                  patchMember(m.roomId, m.userId, { ban: true }, t.permSaved);
                                }
                              }}
                            >
                              <ShieldAlert size={13} />
                              <span>{t.ban}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {visibleBanned.length > 0 && (
                  <div className="ucard">
                    <div className="row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
                      <b style={{ fontSize: 14.5 }}>{t.bannedListTitle}</b>
                      <span className="tag warn tabular">{visibleBanned.length}</span>
                    </div>
                    <div className="teacher-waiting-grid">
                      {visibleBanned.map((m) => (
                        <div className="teacher-waiting-row" key={`ban:${m.roomId}:${m.userId}`}>
                          <div className="row" style={{ gap: 8 }}>
                            <b>{m.name}</b>
                            <span className="muted" style={{ fontSize: 12 }}>· {m.roomName}</span>
                          </div>
                          <button
                            type="button"
                            className="sm"
                            onClick={() => patchMember(m.roomId, m.userId, { unban: true }, t.unbannedToast)}
                          >
                            <span>{t.unban}</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* TAB 4: SESSION REPORTS */}
        {data && tab === "reports" && (
          <div className="settings-stack">
            <div className="ucard">
              <div className="uhead" style={{ marginBottom: 12 }}>
                <div className="settings-card-head">
                  <div className="settings-card-ico"><BarChart3 size={18} /></div>
                  <div>
                    <h2 style={{ fontSize: 16, marginBottom: 3 }}>{t.teacherTabReports}</h2>
                    <p className="muted">{t.sessionsLogSub}</p>
                  </div>
                </div>
                {(shortEmptyCount > 0 || endedSessionsCount > 0) && (
                  <div className="row-wrap" style={{ gap: 6 }}>
                    {shortEmptyCount > 0 && (
                      <button type="button" className="sm" onClick={cleanupShortLogs}>
                        <Trash2 size={13} />
                        <span>{t.cleanupShortBtn} ({shortEmptyCount})</span>
                      </button>
                    )}
                    {endedSessionsCount > 0 && (
                      <button type="button" className="danger sm" onClick={clearArchiveLogs}>
                        <Trash2 size={13} />
                        <span>{t.clearArchiveBtn}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {sessions.length > 0 && (
                <>
                  <div className="report-toolbar">
                    <div className="report-pills" role="group" aria-label={t.dateRangeAll}>
                      {[
                        ["all", t.dateRangeAll],
                        ["today", t.dateRangeToday],
                        ["yesterday", t.dateRangeYesterday],
                        ["week", t.dateRangeWeek],
                        ["month", t.dateRangeMonth],
                        ["custom", t.dateRangeCustom],
                      ].map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          className={"report-pill" + (reportRange === key ? " on" : "")}
                          onClick={() => setReportRange(key)}
                        >
                          {label}
                        </button>
                      ))}
                      {reportRange === "custom" && (
                        <input
                          type="date"
                          className="report-date-input"
                          value={reportDate}
                          onChange={(e) => setReportDate(e.target.value)}
                        />
                      )}
                    </div>

                    <div className="report-controls-row">
                      <select
                        className="role-select"
                        value={reportRoom}
                        onChange={(e) => setReportRoom(e.target.value)}
                        style={{ minHeight: 36 }}
                      >
                        <option value="all">{t.allRoomsFilter}</option>
                        {reportRoomOptions.map((r) => (
                          <option key={r.id} value={r.id}>{r.name}</option>
                        ))}
                      </select>

                      <div className="search-box">
                        <Search size={15} />
                        <input value={qReport} onChange={(e) => setQReport(e.target.value)} placeholder={t.searchReportsTeacher} />
                      </div>

                      <button
                        type="button"
                        className={"report-pill" + (hideShortEmpty ? " on" : "")}
                        onClick={() => setHideShortEmpty((v) => !v)}
                        aria-pressed={hideShortEmpty}
                      >
                        {t.hideShortEmpty}
                        {shortEmptyCount > 0 && <span className="tabular"> ({shortEmptyCount})</span>}
                      </button>

                      <button
                        type="button"
                        className={"report-pill" + (onlyWithStudents ? " on" : "")}
                        onClick={() => setOnlyWithStudents((v) => !v)}
                        aria-pressed={onlyWithStudents}
                      >
                        {t.filterWithStudents}
                      </button>
                    </div>
                  </div>

                  <div className="report-summary-strip">
                    <div className="report-summary-item">
                      <span className="muted">{t.sessionsSummaryCount}</span>
                      <b className="tabular">{filteredReports.length}</b>
                    </div>
                    <div className="report-summary-item">
                      <span className="muted">{t.sessionsSummaryTime}</span>
                      <b className="tabular">{fmtDuration(filteredTotalMs, t)}</b>
                    </div>
                    <div className="report-summary-item">
                      <span className="muted">{t.sessionsSummaryMaxPeak}</span>
                      <b className="tabular">{filteredMaxPeak}</b>
                    </div>
                  </div>
                </>
              )}

              {groupedReports.length ? (
                <div className="report-days-stack">
                  {groupedReports.map((grp) => (
                    <section className="report-day-group" key={grp.dayKey}>
                      <div className="report-day-head">
                        <div className="row" style={{ gap: 7 }}>
                          <Calendar size={14} style={{ color: "var(--accent)" }} />
                          <b>{fmtDayHeading(grp.dayKey, todayKey, yesterdayKey, lang, t)}</b>
                        </div>
                        <div className="row muted tabular" style={{ gap: 8, fontSize: 12 }}>
                          <span className="tag">{grp.items.length}</span>
                          <span>{fmtDuration(grp.totalMs, t)}</span>
                        </div>
                      </div>

                      <div className="admin-reports-list">
                        {grp.items.map((s) => (
                          <div className="admin-report-card" key={s.id}>
                            <div className="uhead" style={{ marginBottom: 6 }}>
                              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                                <b style={{ fontSize: 14.5 }}>{s.roomName}</b>
                                <span className={"tag " + (s.active ? "ok" : "")}>
                                  {s.active ? t.liveNow : t.endedLbl}
                                </span>
                              </div>
                              <div className="row" style={{ gap: 8 }}>
                                <span className="muted tabular" style={{ fontSize: 12.5 }}>
                                  {fmtTimeOnly(s.startedAt, lang)}
                                  {s.endedAt ? ` → ${fmtTimeOnly(s.endedAt, lang)}` : ""}
                                </span>
                                {!s.active && (
                                  <button
                                    type="button"
                                    className="ghost icon-sm"
                                    onClick={() => deleteSessionRow(s.id)}
                                    title={t.del}
                                    aria-label={t.del}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="meta-line">
                              <span className="tabular">{t.sessionDurCol}: <b>{fmtDuration(s.durationMs, t)}</b></span>
                              <span className="sep">·</span>
                              <span className="tabular">{t.peakStudentsCol}: <b>{s.peakStudents}</b></span>
                              <span className="sep">·</span>
                              <span className="tabular">{t.studentsCountLbl}: <b>{s.studentCount}</b></span>
                            </div>
                            {(s.students || []).length > 0 ? (
                              <div className="report-students-chips">
                                {s.students.map((st) => (
                                  <span className="tag" key={st.id}>{st.name}</span>
                                ))}
                              </div>
                            ) : (
                              <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>{t.noStudentsAttended}</div>
                            )}
                          </div>
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              ) : (
                <div className="empty-state">{sessions.length ? t.noResults : t.noSessionsYet}</div>
              )}
            </div>
          </div>
        )}

        {tab === "guide" && <BoardGuide />}
      </main>

      {activePermTarget && permTarget && (
        <StudentPermsModal
          student={activePermTarget}
          color={colorOf(activePermTarget.userId)}
          onPatchPerms={(perms) =>
            patchMember(permTarget.roomId, activePermTarget.userId, { perms }, t.permSaved)
          }
          onBan={() => patchMember(permTarget.roomId, activePermTarget.userId, { ban: true }, t.permSaved)}
          onClose={() => setPermTarget(null)}
        />
      )}
      {editingRoom && (
        <RoomEditModal
          roomId={editingRoom}
          apiBase="/rooms"
          onSaved={load}
          onClose={() => setEditingRoom(null)}
        />
      )}
      {addStudentRoom && studentDir && (
        <AddStudentModal
          room={addStudentRoom}
          users={studentDir}
          endpoint={`/rooms/${addStudentRoom.id}/members`}
          onAdded={load}
          onClose={() => setAddStudentRoom(null)}
        />
      )}
    </div>
  );
}
