// Admin control panel: approve registrations as Student, Teacher, or Trial; manage members, room permissions, and trial/timer settings.
import React, { useEffect, useState, useCallback } from "react";
import {
  PenTool,
  Sun,
  Moon,
  Globe,
  LogOut,
  X,
  Pencil,
  KeyRound,
  Pause,
  Play,
  Trash2,
  ChevronDown,
  ChevronUp,
  Search,
  CheckCircle2,
  GraduationCap,
  UserCheck,
  Hourglass,
  SlidersHorizontal,
  Clock,
  Save,
  Eye,
  Lock,
  Unlock,
  FolderOpen,
  BarChart3,
  RefreshCw,
  ShieldCheck,
  Users,
  Mail,
  BookOpen,
  UserPlus,
} from "lucide-react";
import { api, nav } from "./api.js";
import { useT } from "./i18n.jsx";
import { useUI } from "./ui.jsx";
import AccountMenu, { MessagesPanel } from "./AccountMenu.jsx";
import BoardGuide from "./BoardGuide.jsx";
import RoomEditModal from "./RoomEditModal.jsx";
import AddStudentModal from "./AddStudentModal.jsx";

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

const initialOf = (name) => (name?.trim()?.[0] || "?").toUpperCase();

export default function Admin({ user, onLogout, onUserUpdate, unreadCount = 0, onUnreadChange }) {
  const { t, lang, toggle, theme, toggleTheme } = useT();
  const ui = useUI();
  const [data, setData] = useState(null);
  const [adminRooms, setAdminRooms] = useState([]);
  const [reports, setReports] = useState({ sessions: [], teacherSummary: [] });
  const [tab, setTab] = useState("pending");
  const [open, setOpen] = useState({});
  const [teacherRoomsOpen, setTeacherRoomsOpen] = useState({});
  const [roomStudentsOpen, setRoomStudentsOpen] = useState({});
  const [nestedPermOpen, setNestedPermOpen] = useState({});
  const [trialOpen, setTrialOpen] = useState({});
  const [trialDraft, setTrialDraft] = useState({});
  const [settingsForm, setSettingsForm] = useState(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [query, setQuery] = useState("");
  const [qRoom, setQRoom] = useState("");
  const [qReport, setQReport] = useState("");
  const [editingRoom, setEditingRoom] = useState(null);
  const [addStudentRoom, setAddStudentRoom] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [rtcUsage, setRtcUsage] = useState(null);

  const load = useCallback(
    () =>
      Promise.all([api("/admin/users"), api("/admin/rooms"), api("/admin/reports")])
        .then(([d, rRes, repRes]) => {
          setData(d);
          setAdminRooms(rRes.rooms || []);
          setReports({ sessions: repRes.sessions || [], teacherSummary: repRes.teacherSummary || [] });
          if (d.settings) setSettingsForm((prev) => prev || d.settings);
        })
        .catch((x) => ui.toast(errText(t, x), "error")),
    [t]
  );

  useEffect(() => { load(); }, []);

  // Tick every second while viewing members so trial countdowns stay live
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Live broadcast usage meter (admin only): refresh every 5 seconds.
  useEffect(() => {
    let stop = false;
    const tick = () => api("/rtc").then((r) => { if (!stop) setRtcUsage(r.usage || null); }).catch(() => {});
    tick();
    const id = setInterval(tick, 5000);
    return () => { stop = true; clearInterval(id); };
  }, []);

  if (!user.is_admin) {
    nav("/");
    return null;
  }

  const act = async (fn, okMsg) => {
    try {
      await fn();
      if (okMsg) ui.toast(okMsg, "success");
      load();
    } catch (x) {
      ui.toast(errText(t, x), "error");
    }
  };

  const patch = (id, body) => api("/admin/users/" + id, { method: "PATCH", body });
  const approveAs = (u, accountRole) => act(() => patch(u.id, { approved: true, accountRole }), t.approvedToast);
  const changeAccountRole = (u, accountRole) => act(() => patch(u.id, { accountRole }), t.roleUpdatedToast);
  const reject = async (u) => {
    if (await ui.confirm(t.confirmReject, { danger: true, okText: t.reject })) {
      act(() => api("/admin/users/" + u.id, { method: "DELETE" }), t.rejectedToast);
    }
  };
  const rename = async (u) => {
    const n = await ui.prompt(t.newName, u.name);
    if (n && n.trim() && n.trim() !== u.name) act(() => patch(u.id, { name: n }), t.renamedToast);
  };
  const setPass = async (u) => {
    const p = await ui.prompt(t.newPassPrompt, "");
    if (!p) return;
    if (p.length < 8) { ui.toast(t.vPassShort, "error"); return; }
    act(() => patch(u.id, { password: p }), t.passChanged);
  };
  const suspend = async (u) => {
    if (u.approved && !(await ui.confirm(t.confirmSuspend, { danger: true, okText: t.suspend }))) return;
    act(() => patch(u.id, { approved: !u.approved }), u.approved ? t.suspendedToast : t.approvedToast);
  };
  const del = async (u) => {
    if (await ui.confirm(t.confirmDelUser, { danger: true, okText: t.delYes })) {
      act(() => api("/admin/users/" + u.id, { method: "DELETE" }), t.userDeleted);
    }
  };

  const openTrialEditor = (u) => {
    const isOpen = !!trialOpen[u.id];
    setTrialOpen({ ...trialOpen, [u.id]: !isOpen });
    if (!isOpen && u.trial) {
      const remMin = u.trial.expiresAt ? Math.max(1, Math.ceil((u.trial.expiresAt - Date.now()) / 60_000)) : u.trial.durationMin;
      setTrialDraft({
        ...trialDraft,
        [u.id]: {
          maxRooms: u.trial.maxRooms,
          maxStudents: u.trial.maxStudents,
          durationMin: remMin,
          origDur: remMin,
        },
      });
    }
  };

  const saveTrialUser = async (u) => {
    const d = trialDraft[u.id];
    if (!d) return;
    const body = {
      trialMaxRooms: Number(d.maxRooms),
      trialMaxStudents: Number(d.maxStudents),
    };
    if (Number(d.durationMin) !== Number(d.origDur)) {
      body.trialDurationMin = Number(d.durationMin);
    }
    await act(() => patch(u.id, body), t.trialSaved);
    setTrialOpen((o) => ({ ...o, [u.id]: false }));
  };

  const saveGlobalSettings = async (e) => {
    e.preventDefault();
    if (!settingsForm) return;
    setSavingSettings(true);
    try {
      const r = await api("/admin/settings", {
        method: "PATCH",
        body: {
          trialMaxRooms: Number(settingsForm.trialMaxRooms),
          trialMaxStudents: Number(settingsForm.trialMaxStudents),
          trialDurationMin: Number(settingsForm.trialDurationMin),
          sessionDurationMin: Number(settingsForm.sessionDurationMin),
          sessionWarnMin: Number(settingsForm.sessionWarnMin),
        },
      });
      setSettingsForm(r.settings);
      ui.toast(t.settingsSaved, "success");
      load();
    } catch (x) {
      ui.toast(errText(t, x), "error");
    } finally {
      setSavingSettings(false);
    }
  };

  const pending = (data?.users || []).filter((u) => !u.approved && !u.isAdmin);
  const members = (data?.users || []).filter((u) => u.approved || u.isAdmin);
  const qNorm = query.trim().toLowerCase();

  // Organize approved members into: Teachers (+Trial), Unassigned Students, and Admins.
  // Students who have joined any teacher's room move under that teacher's card grouped by room name.
  const adminsList = members.filter((u) => u.isAdmin);
  const teachersList = members.filter((u) => !u.isAdmin && (u.accountRole === "teacher" || u.accountRole === "trial"));
  const studentsList = members.filter((u) => !u.isAdmin && u.accountRole === "student");
  const teacherIds = new Set(teachersList.map((x) => x.id));

  const teacherRoomMap = new Map();
  for (const tUser of teachersList) {
    const rMap = new Map();
    for (const r of adminRooms) {
      if (r.ownerId === tUser.id) rMap.set(r.id, { roomId: r.id, roomName: r.name, students: [] });
    }
    for (const m of tUser.rooms) {
      if (m.role === "owner" && !rMap.has(m.roomId)) {
        rMap.set(m.roomId, { roomId: m.roomId, roomName: m.roomName, students: [] });
      }
    }
    teacherRoomMap.set(tUser.id, rMap);
  }

  const assignedStudentIds = new Set();
  for (const stu of studentsList) {
    for (const m of stu.rooms) {
      if (m.role !== "owner" && m.role !== "supervisor" && teacherIds.has(m.ownerId)) {
        assignedStudentIds.add(stu.id);
        const rMap = teacherRoomMap.get(m.ownerId);
        if (!rMap.has(m.roomId)) rMap.set(m.roomId, { roomId: m.roomId, roomName: m.roomName, students: [] });
        rMap.get(m.roomId).students.push({ student: stu, membership: m });
      }
    }
  }

  const unassignedStudents = studentsList.filter((stu) => !assignedStudentIds.has(stu.id));
  const visibleTeachers = qNorm
    ? teachersList.filter((tUser) => {
        if (tUser.name.toLowerCase().includes(qNorm)) return true;
        const roomsArr = [...(teacherRoomMap.get(tUser.id)?.values() || [])];
        return roomsArr.some(
          (rm) => rm.roomName.toLowerCase().includes(qNorm) || rm.students.some((s) => s.student.name.toLowerCase().includes(qNorm))
        );
      })
    : teachersList;
  const visibleUnassigned = qNorm
    ? unassignedStudents.filter((u) => u.name.toLowerCase().includes(qNorm))
    : unassignedStudents;
  const visibleAdmins = qNorm ? adminsList.filter((u) => u.name.toLowerCase().includes(qNorm)) : adminsList;
  const filteredRooms = qRoom.trim()
    ? adminRooms.filter((r) => {
        const q = qRoom.trim().toLowerCase();
        return r.name.toLowerCase().includes(q) || r.ownerName.toLowerCase().includes(q);
      })
    : adminRooms;
  const filteredTeachers = qReport.trim()
    ? reports.teacherSummary.filter((ts) => ts.name.toLowerCase().includes(qReport.trim().toLowerCase()))
    : reports.teacherSummary;
  const superviseRoom = async (roomId) => {
    try {
      await api(`/admin/rooms/${roomId}/supervise`, { method: "POST" });
      nav("/r/" + roomId + "?hidden=1");
    } catch (x) {
      ui.toast(errText(t, x), "error");
    }
  };
  const toggleAdminRoomLock = (r) => act(() => api(`/admin/rooms/${r.id}`, { method: "PATCH", body: { locked: !r.locked } }), t.roomSaved);
  const deleteAdminRoom = async (r) => {
    if (await ui.confirm(t.confirmDel, { danger: true, okText: t.delYes })) {
      act(() => api(`/admin/rooms/${r.id}`, { method: "DELETE" }), t.roomDeleted);
    }
  };
  const keys = data?.keys || [];

  const renderMemberCard = (u, extraSection = null) => {
    const accRole = u.isAdmin ? "admin" : (u.accountRole || "student");
    const trialRem = u.trial?.expiresAt ? Math.max(0, u.trial.expiresAt - now) : null;
    const draft = trialDraft[u.id];
    const avatarTone = !u.approved ? "warn" : accRole;
    return (
      <div className="admin-mini-card" key={u.id}>
        <div className="mini-card-head">
          <div className="mini-card-user">
            <span className={"mini-avatar " + avatarTone}>{initialOf(u.name)}</span>
            <div className="mini-card-titles">
              <div className="mini-card-name" title={u.name}>{u.name}</div>
              <div className="meta-line" style={{ marginTop: 2 }}>
                <span className={accRole === "trial" ? "meta-warn" : "meta-accent"}>
                  {t.accountRoles[accRole]}
                </span>
                {!u.approved && (
                  <>
                    <span className="sep">·</span>
                    <span className="meta-warn">{t.suspendedTag}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {!u.isAdmin ? (
            <select
              aria-label={t.accountTypeLbl}
              value={accRole}
              onChange={(e) => changeAccountRole(u, e.target.value)}
              className="mini-role-select"
            >
              <option value="student">{t.accountRoles.student}</option>
              <option value="teacher">{t.accountRoles.teacher}</option>
              <option value="trial">{t.accountRoles.trial}</option>
            </select>
          ) : (
            <span className="tag admin">{t.adminTag}</span>
          )}
        </div>

        <div className="mini-card-meta">
          {accRole === "trial" && u.trial ? (
            <>
              <span className="meta-warn tabular" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <Clock size={12} />
                {trialRem !== null ? fmtCountdown(trialRem) : `${u.trial.durationMin} ${t.minutesShort}`}
              </span>
              <span className="sep">·</span>
              <span className="tabular">{t.roomsCount}: {u.rooms.length}/{u.trial.maxRooms}</span>
              <span className="sep">·</span>
              <span className="tabular">{t.studentsCountLbl}: {u.trial.maxStudents}</span>
            </>
          ) : (
            <>
              <span className="tabular">{t.roomsCount}: {u.rooms.length}</span>
              <span className="sep">·</span>
              <span className="tabular">{fmt(u.createdAt, lang)}</span>
            </>
          )}
        </div>

        <div className="mini-card-actions">
          <div className="row" style={{ gap: 4 }}>
            <button type="button" className="ghost icon-sm" onClick={() => rename(u)} title={t.renameUser} aria-label={t.renameUser}>
              <Pencil size={13} />
            </button>
            <button type="button" className="ghost icon-sm" onClick={() => setPass(u)} title={t.changePass} aria-label={t.changePass}>
              <KeyRound size={13} />
            </button>
            {!u.isAdmin && (
              <button
                type="button"
                className="ghost icon-sm"
                onClick={() => suspend(u)}
                title={u.approved ? t.suspend : t.reactivate}
                aria-label={u.approved ? t.suspend : t.reactivate}
              >
                {u.approved ? <Pause size={13} /> : <Play size={13} />}
              </button>
            )}
            {!u.isAdmin && (
              <button type="button" className="danger icon-sm" onClick={() => del(u)} title={t.delUser} aria-label={t.delUser}>
                <Trash2 size={13} />
              </button>
            )}
          </div>

          <div className="row" style={{ gap: 5, flexWrap: "wrap" }}>
            {accRole === "trial" && (
              <button
                type="button"
                className={"sm " + (trialOpen[u.id] ? "active-tool" : "")}
                onClick={() => openTrialEditor(u)}
                title={t.trialCustomize}
              >
                <Hourglass size={12} />
                <span>{t.trialCustomize}</span>
              </button>
            )}
            <button
              type="button"
              className={"sm " + (open[u.id] ? "active-tool" : "")}
              onClick={() => setOpen({ ...open, [u.id]: !open[u.id] })}
            >
              {open[u.id] ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              <span>{t.boardPerms}</span>
            </button>
          </div>
        </div>

        {extraSection}

        {accRole === "trial" && trialOpen[u.id] && draft && (
          <div className="trial-inline-edit">
            <div className="settings-fields">
              <div className="field">
                <label className="field-label">{t.trialMaxRoomsLbl}</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={draft.maxRooms}
                  onChange={(e) => setTrialDraft({ ...trialDraft, [u.id]: { ...draft, maxRooms: e.target.value } })}
                />
              </div>
              <div className="field">
                <label className="field-label">{t.trialMaxStudentsLbl}</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={draft.maxStudents}
                  onChange={(e) => setTrialDraft({ ...trialDraft, [u.id]: { ...draft, maxStudents: e.target.value } })}
                />
              </div>
              <div className="field">
                <label className="field-label">{t.trialDurationLbl}</label>
                <input
                  type="number"
                  min={1}
                  max={10080}
                  value={draft.durationMin}
                  onChange={(e) => setTrialDraft({ ...trialDraft, [u.id]: { ...draft, durationMin: e.target.value } })}
                />
              </div>
            </div>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: 10 }}>
              <button type="button" className="sm" onClick={() => setTrialOpen({ ...trialOpen, [u.id]: false })}>
                {t.cancel}
              </button>
              <button type="button" className="primary sm" onClick={() => saveTrialUser(u)}>
                <Save size={13} />
                <span>{t.save}</span>
              </button>
            </div>
          </div>
        )}

        {open[u.id] && (
          <div className="permsec">
            {u.isAdmin && <div className="muted">{t.adminNote}</div>}
            {!u.rooms.length && <div className="muted">{t.noRoomsYet}</div>}
            {u.rooms.map((r) => (
              <div className="roomperm" key={r.roomId}>
                <div className="meta-line">
                  <b style={{ color: "var(--ink)", fontSize: 13.5 }}>{r.roomName}</b>
                  <span className="sep">·</span>
                  <span className="meta-accent">{t.roles[r.role] || t.roles.participant}</span>
                  {r.banned && <><span className="sep">·</span><span className="meta-warn">{t.banned}</span></>}
                  {r.pending && <><span className="sep">·</span><span className="meta-warn">{t.waiting}</span></>}
                  {r.overridden && <><span className="sep">·</span><span>{t.custom}</span></>}
                </div>

                {r.role === "owner" ? (
                  <div className="muted">{t.fixedManager}</div>
                ) : (
                  <div className="switches">
                    {keys.map((k) => (
                      <label key={k} className="sw">
                        <span>{t.permNames[k]}</span>
                        <input
                          type="checkbox"
                          checked={!!r.perms[k]}
                          onChange={(e) =>
                            act(
                              () => api(`/admin/rooms/${r.roomId}/members/${u.id}`, { method: "PATCH", body: { perms: { [k]: e.target.checked } } }),
                              t.permSaved
                            )
                          }
                        />
                        <i />
                      </label>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <span className="brand" style={{ cursor: "pointer" }} onClick={() => nav("/")}>
          <span className="brand-mark"><PenTool size={16} /></span>
          <span>{t.app}</span>
          <span className="brand-domain hide-sm">najh.top</span>
        </span>

        <nav className="app-nav">
          <button type="button" className="nav-link" onClick={() => nav("/")}>
            {t.rooms}
          </button>
          <button
            type="button"
            className={"nav-link" + (tab !== "guide" ? " active" : "")}
            onClick={() => { if (tab === "guide") setTab("pending"); else nav("/admin"); }}
          >
            <span>{t.adminPanel}</span>
            {pending.length > 0 && <span className="nav-count">{pending.length}</span>}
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
            roleLabel={t.accountRoles.admin}
            onUserUpdate={onUserUpdate}
            unreadCount={unreadCount}
            onUnreadChange={onUnreadChange}
            onOpenAdminInbox={() => setTab("messages")}
          />
          <button type="button" className="ghost sm" onClick={toggle}>
            <Globe size={15} />
            <span>{t.lang}</span>
          </button>
          <button type="button" className="ghost icon-btn" onClick={toggleTheme} aria-label={theme === "dark" ? t.themeLight : t.themeDark}>
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          {onLogout && (
            <button type="button" className="ghost sm" onClick={onLogout} title={t.logout}>
              <LogOut size={15} />
              <span className="hide-sm">{t.logout}</span>
            </button>
          )}
        </div>
      </header>

      <main className="page-container">
        <div className="page-head">
          <div>
            <h1 className="page-title">{t.adminPanel}</h1>
            <p className="page-sub">{t.adminNote}</p>
          </div>
          {rtcUsage && rtcUsage.limitBytes > 0 && (
            <div className="rtc-usage-card" role="status">
              <div className="rtc-usage-label">
                <BarChart3 size={14} />
                <span>{t.rtcUsage}</span>
              </div>
              <div className="rtc-usage-bar">
                <span style={{ width: Math.min(100, (rtcUsage.bytes / rtcUsage.limitBytes) * 100) + "%" }} />
              </div>
              <div className="rtc-usage-nums">
                {(rtcUsage.bytes / 1e9).toFixed(2)} / {Math.round(rtcUsage.limitBytes / 1e9)} GB
              </div>
            </div>
          )}
        </div>

        <div className="section-bar">
          <div className="admin-tabs" role="tablist" style={{ marginBottom: 0 }}>
            <button type="button" className={tab === "pending" ? "on" : ""} onClick={() => setTab("pending")}>
              <span>{t.tabPending}</span>
              {pending.length > 0 && <span className="nav-count">{pending.length}</span>}
            </button>
            <button type="button" className={tab === "members" ? "on" : ""} onClick={() => setTab("members")}>
              <span className="tabular">{t.tabMembers} ({members.length})</span>
            </button>
            <button type="button" className={tab === "rooms" ? "on" : ""} onClick={() => setTab("rooms")}>
              <FolderOpen size={14} />
              <span className="tabular">{t.tabRooms} ({adminRooms.length})</span>
            </button>
            <button type="button" className={tab === "reports" ? "on" : ""} onClick={() => setTab("reports")}>
              <BarChart3 size={14} />
              <span>{t.tabReports}</span>
            </button>
            <button type="button" className={tab === "messages" ? "on" : ""} onClick={() => setTab("messages")}>
              <Mail size={14} />
              <span>{t.tabMessages}</span>
              {unreadCount > 0 && <span className="nav-count">{unreadCount}</span>}
            </button>
            <button type="button" className={tab === "settings" ? "on" : ""} onClick={() => setTab("settings")}>
              <SlidersHorizontal size={14} />
              <span>{t.tabSettings}</span>
            </button>
            <button type="button" className={tab === "guide" ? "on" : ""} onClick={() => setTab("guide")}>
              <BookOpen size={14} />
              <span>{t.boardGuideTab}</span>
            </button>
          </div>

          <div className="row" style={{ gap: 8 }}>
            {tab === "members" && members.length > 0 && (
              <div className="search-box">
                <Search size={15} />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.searchUsers} />
              </div>
            )}
            {tab === "rooms" && adminRooms.length > 0 && (
              <div className="search-box">
                <Search size={15} />
                <input value={qRoom} onChange={(e) => setQRoom(e.target.value)} placeholder={t.searchRoomsAdmin} />
              </div>
            )}
            {tab === "reports" && reports.teacherSummary.length > 0 && (
              <div className="search-box">
                <Search size={15} />
                <input value={qReport} onChange={(e) => setQReport(e.target.value)} placeholder={t.searchTeachers} />
              </div>
            )}
            {(tab === "rooms" || tab === "reports") && (
              <button type="button" className="sm" onClick={load} title="Refresh">
                <RefreshCw size={14} />
              </button>
            )}
          </div>
        </div>

        <div style={{ marginTop: 18 }}>
          {!data && <div className="muted">…</div>}

          {data && tab === "pending" && (
            pending.length ? (
              <div className="admin-card-grid">
                {pending.map((u) => (
                  <div className="admin-mini-card" key={u.id}>
                    <div className="mini-card-head">
                      <div className="mini-card-user">
                        <span className="mini-avatar warn">{initialOf(u.name)}</span>
                        <div className="mini-card-titles">
                          <div className="mini-card-name" title={u.name}>{u.name}</div>
                          <div className="meta-line" style={{ marginTop: 2 }}>
                            <span className="meta-warn">{u.inviteRoom ? `${t.inviteRoomReqLbl}: ${u.inviteRoom.roomName}` : t.waiting}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mini-card-meta tabular">
                      <span>{t.registered}: {fmt(u.createdAt, lang)}</span>
                    </div>

                    {u.inviteRoom ? (
                      <div className="mini-approve-grid">
                        <button
                          type="button"
                          className="primary sm"
                          onClick={() => act(() => api(`/rooms/${u.inviteRoom.roomId}/members/${u.id}`, { method: "PATCH", body: { admit: true } }), t.admittedToast)}
                        >
                          <UserCheck size={13} />
                          <span>{t.admitInRoom}</span>
                        </button>
                        <button
                          type="button"
                          className="danger sm"
                          onClick={() => act(() => api(`/rooms/${u.inviteRoom.roomId}/members/${u.id}`, { method: "PATCH", body: { deny: true } }), t.deniedToast)}
                        >
                          <X size={13} />
                          <span>{t.reject}</span>
                        </button>
                      </div>
                    ) : (
                      <div className="mini-approve-grid">
                        <button type="button" className="primary sm" onClick={() => approveAs(u, "student")}>
                          <UserCheck size={13} />
                          <span>{t.approveAsStudent}</span>
                        </button>
                        <button type="button" className="sm" onClick={() => approveAs(u, "teacher")}>
                          <GraduationCap size={13} />
                          <span>{t.approveAsTeacher}</span>
                        </button>
                        <button type="button" className="sm" onClick={() => approveAs(u, "trial")}>
                          <Hourglass size={13} />
                          <span>{t.approveAsTrial}</span>
                        </button>
                        <button type="button" className="danger sm" onClick={() => reject(u)}>
                          <X size={13} />
                          <span>{t.reject}</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <div className="empty-state-ico"><CheckCircle2 size={22} /></div>
                <div>{t.noPending}</div>
              </div>
            )
          )}

          {data && tab === "members" && (
            members.length ? (
              <div className="members-org-board">
                {/* Column 1: Teachers & their room-grouped student dropdowns */}
                <section className="org-col">
                  <div className="org-col-head">
                    <div className="row" style={{ gap: 7 }}>
                      <span className="org-col-ico teacher"><GraduationCap size={15} /></span>
                      <h3 className="org-col-title">{t.teachersGroup}</h3>
                    </div>
                    <span className="tag admin tabular">{visibleTeachers.length}</span>
                  </div>

                  <div className="org-col-stack">
                    {visibleTeachers.length ? (
                      visibleTeachers.map((tUser) => {
                        const tRoomsAll = [...(teacherRoomMap.get(tUser.id)?.values() || [])];
                        const totalJoined = new Set(tRoomsAll.flatMap((rm) => rm.students.map((s) => s.student.id))).size;
                        const matchingSub = qNorm && !tUser.name.toLowerCase().includes(qNorm);
                        const drawerOpen = matchingSub || !!teacherRoomsOpen[tUser.id];
                        const displayRooms = matchingSub
                          ? tRoomsAll.filter(
                              (rm) => rm.roomName.toLowerCase().includes(qNorm) || rm.students.some((s) => s.student.name.toLowerCase().includes(qNorm))
                            )
                          : tRoomsAll;

                        return renderMemberCard(
                          tUser,
                          <div className="teacher-rooms-wrap">
                            <button
                              type="button"
                              className={"teacher-rooms-toggle" + (drawerOpen ? " open" : "")}
                              onClick={() => setTeacherRoomsOpen({ ...teacherRoomsOpen, [tUser.id]: !teacherRoomsOpen[tUser.id] })}
                            >
                              <span className="row" style={{ gap: 6 }}>
                                <FolderOpen size={14} />
                                <span>{t.roomStudentsBtn}</span>
                                <span className="tag tabular">{tRoomsAll.length}</span>
                                {totalJoined > 0 && <span className="tag ok tabular">{totalJoined}</span>}
                              </span>
                              {drawerOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                            </button>

                            {drawerOpen && (
                              <div className="teacher-rooms-drawer">
                                {displayRooms.length ? (
                                  displayRooms.map((rm) => {
                                    const rmList = matchingSub && !rm.roomName.toLowerCase().includes(qNorm)
                                      ? rm.students.filter((s) => s.student.name.toLowerCase().includes(qNorm))
                                      : rm.students;
                                    const rmOpen = roomStudentsOpen[rm.roomId] !== false;
                                    return (
                                      <div className="teacher-room-group" key={rm.roomId}>
                                        <button
                                          type="button"
                                          className="teacher-room-head"
                                          onClick={() => setRoomStudentsOpen({ ...roomStudentsOpen, [rm.roomId]: !rmOpen })}
                                        >
                                          <span className="row" style={{ gap: 6, minWidth: 0 }}>
                                            <FolderOpen size={13} style={{ flexShrink: 0, color: "var(--accent)" }} />
                                            <b className="teacher-room-name" title={rm.roomName}>{rm.roomName}</b>
                                          </span>
                                          <span className="row" style={{ gap: 6, flexShrink: 0 }}>
                                            <span className="tag ok tabular">{rmList.length}</span>
                                            {rmOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                          </span>
                                        </button>

                                        {rmOpen && (
                                          <div className="nested-students-list">
                                            {rmList.length ? (
                                              rmList.map(({ student: stu, membership: mem }) => {
                                                const pKey = `${rm.roomId}:${stu.id}`;
                                                const pOpen = !!nestedPermOpen[pKey];
                                                return (
                                                  <div className="nested-student-item" key={pKey}>
                                                    <div className="nested-student-row">
                                                      <div className="mini-card-user">
                                                        <span className={"mini-avatar " + (stu.approved ? "student" : "warn")} style={{ width: 28, height: 28, fontSize: 12 }}>
                                                          {initialOf(stu.name)}
                                                        </span>
                                                        <div className="mini-card-titles">
                                                          <div className="nested-student-name" title={stu.name}>{stu.name}</div>
                                                          <div className="meta-line" style={{ fontSize: 11.5 }}>
                                                            <span className="meta-accent">{t.roles[mem.role] || t.roles.participant}</span>
                                                            {!stu.approved && <><span className="sep">·</span><span className="meta-warn">{t.suspendedTag}</span></>}
                                                            {mem.pending && <><span className="sep">·</span><span className="meta-warn">{t.waiting}</span></>}
                                                            {mem.banned && <><span className="sep">·</span><span className="meta-warn">{t.banned}</span></>}
                                                          </div>
                                                        </div>
                                                      </div>

                                                      <div className="row" style={{ gap: 3, flexShrink: 0 }}>
                                                        <button
                                                          type="button"
                                                          className={"icon-sm " + (pOpen ? "active-tool" : "ghost")}
                                                          onClick={() => setNestedPermOpen({ ...nestedPermOpen, [pKey]: !pOpen })}
                                                          title={t.boardPerms}
                                                          aria-label={t.boardPerms}
                                                        >
                                                          <SlidersHorizontal size={12} />
                                                        </button>
                                                        <button type="button" className="ghost icon-sm" onClick={() => rename(stu)} title={t.renameUser} aria-label={t.renameUser}>
                                                          <Pencil size={12} />
                                                        </button>
                                                        <button type="button" className="ghost icon-sm" onClick={() => setPass(stu)} title={t.changePass} aria-label={t.changePass}>
                                                          <KeyRound size={12} />
                                                        </button>
                                                        <button
                                                          type="button"
                                                          className="ghost icon-sm"
                                                          onClick={() => suspend(stu)}
                                                          title={stu.approved ? t.suspend : t.reactivate}
                                                          aria-label={stu.approved ? t.suspend : t.reactivate}
                                                        >
                                                          {stu.approved ? <Pause size={12} /> : <Play size={12} />}
                                                        </button>
                                                        <button type="button" className="danger icon-sm" onClick={() => del(stu)} title={t.delUser} aria-label={t.delUser}>
                                                          <Trash2 size={12} />
                                                        </button>
                                                      </div>
                                                    </div>

                                                    {pOpen && (
                                                      <div className="nested-perm-box">
                                                        <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
                                                          <span className="muted" style={{ fontSize: 12 }}>{t.accountTypeLbl}</span>
                                                          <select
                                                            aria-label={t.accountTypeLbl}
                                                            value={stu.accountRole || "student"}
                                                            onChange={(e) => changeAccountRole(stu, e.target.value)}
                                                            className="mini-role-select"
                                                          >
                                                            <option value="student">{t.accountRoles.student}</option>
                                                            <option value="teacher">{t.accountRoles.teacher}</option>
                                                            <option value="trial">{t.accountRoles.trial}</option>
                                                          </select>
                                                        </div>
                                                        <div className="switches">
                                                          {keys.map((k) => (
                                                            <label key={k} className="sw">
                                                              <span>{t.permNames[k]}</span>
                                                              <input
                                                                type="checkbox"
                                                                checked={!!mem.perms[k]}
                                                                onChange={(e) =>
                                                                  act(
                                                                    () => api(`/admin/rooms/${rm.roomId}/members/${stu.id}`, { method: "PATCH", body: { perms: { [k]: e.target.checked } } }),
                                                                    t.permSaved
                                                                  )
                                                                }
                                                              />
                                                              <i />
                                                            </label>
                                                          ))}
                                                        </div>
                                                      </div>
                                                    )}
                                                  </div>
                                                );
                                              })
                                            ) : (
                                              <div className="muted" style={{ fontSize: 12, padding: "4px 2px" }}>{t.noStudentsInRoom}</div>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })
                                ) : (
                                  <div className="muted" style={{ fontSize: 12.5 }}>{t.noRoomsCreatedTeacher}</div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                    ) : (
                      <div className="org-empty-col">{t.noResults}</div>
                    )}
                  </div>
                </section>

                {/* Column 2: Standalone Students (auto-hide when joining a teacher's room) */}
                <section className="org-col">
                  <div className="org-col-head">
                    <div className="row" style={{ gap: 7 }}>
                      <span className="org-col-ico student"><UserCheck size={15} /></span>
                      <div>
                        <h3 className="org-col-title">{t.unassignedStudentsGroup}</h3>
                        <p className="org-col-sub">{t.unassignedStudentsHint}</p>
                      </div>
                    </div>
                    <span className="tag ok tabular">{visibleUnassigned.length}</span>
                  </div>

                  <div className="org-col-stack">
                    {visibleUnassigned.length ? (
                      visibleUnassigned.map((u) => renderMemberCard(u))
                    ) : (
                      <div className="org-empty-col">
                        {qNorm ? t.noResults : studentsList.length ? t.allStudentsAssigned : t.noUnassignedStudents}
                      </div>
                    )}
                  </div>
                </section>

                {/* Column 3: Administration + live summary */}
                <section className="org-col">
                  <div className="org-col-head">
                    <div className="row" style={{ gap: 7 }}>
                      <span className="org-col-ico admin"><ShieldCheck size={15} /></span>
                      <h3 className="org-col-title">{t.adminsGroup}</h3>
                    </div>
                    <span className="tag admin tabular">{visibleAdmins.length}</span>
                  </div>

                  <div className="org-col-stack">
                    {visibleAdmins.map((u) => renderMemberCard(u))}

                    <div className="org-summary-card">
                      <div className="row" style={{ gap: 6, marginBottom: 8 }}>
                        <Users size={14} style={{ color: "var(--accent)" }} />
                        <b style={{ fontSize: 13 }}>{t.tabMembers}</b>
                      </div>
                      <div className="org-stat-row">
                        <span>{t.totalStudentsStat}</span>
                        <b className="tabular">{studentsList.length}</b>
                      </div>
                      <div className="org-stat-row">
                        <span>{t.assignedStat}</span>
                        <b className="tabular" style={{ color: "var(--ok)" }}>{assignedStudentIds.size}</b>
                      </div>
                      <div className="org-stat-row">
                        <span>{t.unassignedStat}</span>
                        <b className="tabular" style={{ color: "var(--warn)" }}>{unassignedStudents.length}</b>
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            ) : (
              <div className="empty-state">{t.noResults}</div>
            )
          )}

          {data && tab === "rooms" && (
            filteredRooms.length ? (
              filteredRooms.map((r) => (
                <div className="ucard" key={r.id}>
                  <div className="uhead">
                    <div>
                      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                        <b style={{ fontSize: 15.5 }}>{r.name}</b>
                        <span className={"tag " + (r.isActiveNow ? "ok" : "")}>
                          {r.isActiveNow ? t.liveNow : t.offlineNow}
                        </span>
                        <span className={"tag " + (r.teacherOnline ? "admin" : "warn")}>
                          {r.teacherOnline ? t.teacherOnlineLbl : t.teacherAbsentLbl}
                        </span>
                        {r.locked && <span className="tag warn">{t.lockedTag}</span>}
                      </div>
                      <div className="meta-line" style={{ marginTop: 6 }}>
                        <span>{t.ownerTeacherLbl}: <b>{r.ownerName}</b></span>
                        <span className="sep">·</span>
                        <span className="tabular">{t.onlineCountLbl}: {r.onlineCount}</span>
                        <span className="sep">·</span>
                        <span className="tabular">{t.studentsCountLbl}: {r.studentCount}</span>
                        <span className="sep">·</span>
                        <span className="tabular">{t.pagesCountLbl}: {r.pageCount}</span>
                        <span className="sep">·</span>
                        <span>{fmt(r.createdAt, lang)}</span>
                      </div>
                    </div>
                    <div className="row wrapbtn" style={{ gap: 6 }}>
                      <button type="button" className="primary sm" onClick={() => superviseRoom(r.id)}>
                        <Eye size={14} />
                        <span>{t.superviseEnter}</span>
                      </button>
                      <button type="button" className="sm" onClick={() => toggleAdminRoomLock(r)}>
                        {r.locked ? <Unlock size={14} /> : <Lock size={14} />}
                        <span>{r.locked ? t.unlock : t.lock}</span>
                      </button>
                      <button type="button" className="sm" onClick={() => setEditingRoom(r.id)}>
                        <Pencil size={14} />
                        <span>{t.edit}</span>
                      </button>
                      <button type="button" className="sm" onClick={() => setAddStudentRoom(r)}>
                        <UserPlus size={14} />
                        <span>{t.addStudent}</span>
                      </button>
                      <button type="button" className="danger sm" onClick={() => deleteAdminRoom(r)}>
                        <Trash2 size={14} />
                        <span>{t.del}</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div className="empty-state">{adminRooms.length ? t.noResults : t.noRoomsPlatform}</div>
            )
          )}

          {data && tab === "reports" && (
            <div className="settings-stack">
              <div className="ucard">
                <div className="settings-card-head" style={{ marginBottom: 12 }}>
                  <div className="settings-card-ico"><BarChart3 size={18} /></div>
                  <div>
                    <h2 style={{ fontSize: 16, marginBottom: 3 }}>{t.teacherSummaryTitle}</h2>
                    <p className="muted">{t.teacherSummarySub}</p>
                  </div>
                </div>
                {filteredTeachers.length ? (
                  <div className="matrixwrap">
                    <table className="matrix">
                      <thead>
                        <tr>
                          <th>{t.ownerTeacherLbl}</th>
                          <th>{t.roomsCount}</th>
                          <th>{t.attendedCountLbl}</th>
                          <th>{t.totalTimeLbl}</th>
                          <th>{t.lastActivityLbl}</th>
                          <th>{t.liveNow}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredTeachers.map((ts) => (
                          <tr key={ts.id}>
                            <td><b>{ts.name}</b></td>
                            <td className="tabular">{ts.roomCount}</td>
                            <td className="tabular">{ts.attendedSessions}</td>
                            <td className="tabular">{fmtDuration(ts.totalDurationMs, t)}</td>
                            <td className="tabular">
                              {ts.onlineNow ? (
                                <span className="meta-accent">{t.nowLbl}</span>
                              ) : ts.lastActivityAt ? (
                                fmt(ts.lastActivityAt, lang)
                              ) : (
                                <span className="muted">—</span>
                              )}
                            </td>
                            <td>
                              <span className={"tag " + (ts.onlineNow ? "ok" : "")}>
                                {ts.onlineNow ? t.inSessionNow : t.idleStatus}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="muted">{reports.teacherSummary.length ? t.noResults : t.noSessionsYet}</div>
                )}
              </div>
            </div>
          )}

          {data && tab === "messages" && (
            <div className="ucard">
              <MessagesPanel user={user} unreadCount={unreadCount} onUnreadChange={onUnreadChange} defaultTab="inbox" />
            </div>
          )}

          {tab === "guide" && <BoardGuide />}

          {data && tab === "settings" && settingsForm && (
            <form className="settings-stack" onSubmit={saveGlobalSettings}>
              <div className="ucard">
                <div className="settings-card-head">
                  <div className="settings-card-ico"><Hourglass size={18} /></div>
                  <div>
                    <h2 style={{ fontSize: 16, marginBottom: 3 }}>{t.trialSettingsTitle}</h2>
                    <p className="muted">{t.trialSettingsSub}</p>
                  </div>
                </div>
                <div className="settings-fields" style={{ marginTop: 14 }}>
                  <div className="field">
                    <label className="field-label">{t.trialMaxRoomsLbl}</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={settingsForm.trialMaxRooms}
                      onChange={(e) => setSettingsForm({ ...settingsForm, trialMaxRooms: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">{t.trialMaxStudentsLbl}</label>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={settingsForm.trialMaxStudents}
                      onChange={(e) => setSettingsForm({ ...settingsForm, trialMaxStudents: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">{t.trialDurationLbl}</label>
                    <input
                      type="number"
                      min={1}
                      max={10080}
                      value={settingsForm.trialDurationMin}
                      onChange={(e) => setSettingsForm({ ...settingsForm, trialDurationMin: e.target.value })}
                    />
                  </div>
                </div>
                <p className="field-hint" style={{ marginTop: 10 }}>{t.trialAutoDeleteHint}</p>
              </div>

              <div className="ucard">
                <div className="settings-card-head">
                  <div className="settings-card-ico"><Clock size={18} /></div>
                  <div>
                    <h2 style={{ fontSize: 16, marginBottom: 3 }}>{t.sessionSettingsTitle}</h2>
                    <p className="muted">{t.sessionSettingsSub}</p>
                  </div>
                </div>
                <div className="settings-fields two-col" style={{ marginTop: 14 }}>
                  <div className="field">
                    <label className="field-label">{t.sessionDurationLbl}</label>
                    <input
                      type="number"
                      min={5}
                      max={600}
                      value={settingsForm.sessionDurationMin}
                      onChange={(e) => setSettingsForm({ ...settingsForm, sessionDurationMin: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">{t.sessionWarnLbl}</label>
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={settingsForm.sessionWarnMin}
                      onChange={(e) => setSettingsForm({ ...settingsForm, sessionWarnMin: e.target.value })}
                    />
                  </div>
                </div>
              </div>

              <div className="row" style={{ justifyContent: "flex-end" }}>
                <button type="submit" className="primary" disabled={savingSettings}>
                  <Save size={15} />
                  <span>{t.save}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
      {editingRoom && (
        <RoomEditModal
          roomId={editingRoom}
          apiBase="/admin/rooms"
          onSaved={load}
          onClose={() => setEditingRoom(null)}
        />
      )}
      {addStudentRoom && (
        <AddStudentModal
          room={addStudentRoom}
          users={data?.users || []}
          onAdded={load}
          onClose={() => setAddStudentRoom(null)}
        />
      )}
    </div>
  );
}
