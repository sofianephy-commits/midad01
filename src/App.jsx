import React, { useEffect, useRef, useState } from "react";
import {
  PenTool,
  Eye,
  EyeOff,
  Sun,
  Moon,
  Globe,
  LogOut,
  Plus,
  Search,
  Trash2,
  Pencil,
  ArrowUpLeft,
  ArrowUpRight,
  FolderOpen,
  Lock,
  Hourglass,
  Clock,
} from "lucide-react";
import { api, getToken, setToken, nav } from "./api.js";
import { useT } from "./i18n.jsx";
import Room from "./Room.jsx";
import PhoneCam from "./PhoneCam.jsx";
import Admin from "./Admin.jsx";
import TeacherPanel from "./TeacherPanel.jsx";
import AccountMenu from "./AccountMenu.jsx";
import RoomEditModal from "./RoomEditModal.jsx";
import { useUI } from "./ui.jsx";

const errText = (t, e) => (e && e.code ? t.errors[e.code] || t.err : t.netErr);

function BrandMark() {
  const { t } = useT();
  return (
    <span className="brand">
      <span className="brand-mark"><PenTool size={16} /></span>
      <span>{t.app}</span>
      <span className="brand-domain hide-sm">najh.top</span>
    </span>
  );
}

function ThemeBtn() {
  const { t, theme, toggleTheme } = useT();
  return (
    <button
      type="button"
      className="ghost icon-btn"
      onClick={toggleTheme}
      title={theme === "dark" ? t.themeLight : t.themeDark}
      aria-label={theme === "dark" ? t.themeLight : t.themeDark}
    >
      {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  );
}

function LangBtn() {
  const { t, toggle } = useT();
  return (
    <button type="button" className="ghost sm" onClick={toggle}>
      <Globe size={15} />
      <span>{t.lang}</span>
    </button>
  );
}

function Auth({ onAuth, inviteToken }) {
  const { t } = useT();
  const ui = useUI();
  const [mode, setMode] = useState(inviteToken ? "signup" : "login");
  const [f, setF] = useState({ password: "", name: "", passcode: "" });
  const [fe, setFe] = useState({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [inviteInfo, setInviteInfo] = useState(null);
  const [inviteErr, setInviteErr] = useState("");

  useEffect(() => {
    if (!inviteToken) { setInviteInfo(null); setInviteErr(""); return; }
    api("/join/" + inviteToken)
      .then((d) => { setInviteInfo(d); setInviteErr(""); })
      .catch((x) => { setInviteInfo(null); setInviteErr(errText(t, x)); });
  }, [inviteToken, t]);

  const set = (k) => (e) => {
    setF({ ...f, [k]: e.target.value });
    if (fe[k]) setFe({ ...fe, [k]: "" });
  };

  const go = (m) => {
    setMode(m);
    setFe({});
    setNotice("");
    setF({ password: "", name: "", passcode: "" });
  };

  function validate() {
    const e = {};
    if (!f.name.trim()) e.name = t.vName;
    if (!f.password) e.password = t.vPass;
    else if (mode === "signup" && f.password.length < 8) e.password = t.vPassShort;
    return e;
  }

  async function submit(ev) {
    ev.preventDefault();
    const e = validate();
    setFe(e);
    if (Object.keys(e).length) {
      ui.toast(Object.values(e)[0], "error");
      return;
    }
    setBusy(true);
    try {
      const r = await api(`/auth/${mode}`, {
        method: "POST",
        body:
          mode === "signup"
            ? {
                name: f.name,
                password: f.password,
                ...(inviteToken ? { inviteToken, ...(f.passcode ? { passcode: f.passcode } : {}) } : {}),
              }
            : { login: f.name, password: f.password },
      });
      if (r.pending) {
        const msg = r.invitePending && r.roomName ? t.inviteSignupPending.replace("{room}", r.roomName) : t.pendingSignup;
        go("login");
        setNotice(msg);
        ui.toast(msg, "success");
        return;
      }
      setToken(r.token);
      onAuth(r.user);
      ui.toast(t.signedIn, "success");
    } catch (x) {
      const m = errText(t, x);
      ui.toast(m, "error");
      if (x.code === "name_taken" || x.code === "invalid_name") setFe({ name: m });
      else if (x.code === "bad_credentials") setFe({ password: m });
      else if (x.code === "bad_passcode") setFe({ passcode: m });
      else if (x.code === "account_in_use" || x.code === "pending_approval" || x.code === "room_locked" || x.code === "trial_student_limit" || x.code === "invalid_invite") {
        setNotice("");
        setFe({ form: x.code === "pending_approval" && inviteToken && t.errors.pending_approval_invite ? t.errors.pending_approval_invite : m });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-showcase">
        <img src="/hero-tutoring.jpg?v=4" alt={t.tagline} className="auth-hero-img" />
      </div>

      <div className="auth-form-pane">
        <div className="auth-topbar">
          <LangBtn />
          <ThemeBtn />
        </div>

        <div className="auth-form-wrap">
          <form className="auth-card" onSubmit={submit} noValidate>
            {inviteInfo && (
              <div className="okbox" role="status">
                <div><strong>{t.joinTitle}: {inviteInfo.name}</strong></div>
                <div style={{ fontSize: 12.5, opacity: 0.9 }}>{t.inviteLoginHint}</div>
              </div>
            )}
            {inviteErr && <div className="field-err" role="alert">{inviteErr}</div>}
            <div>
              <h2>{mode === "login" ? t.login : t.signup}</h2>
              <p className="auth-card-sub">
                {mode === "login" ? t.authSubtitleLogin : inviteToken ? t.authSubtitleSignupInvite : t.authSubtitleSignup}
              </p>
            </div>

            <div className="field">
              <label className="field-label">{t.name}</label>
              <input
                className={fe.name ? "bad" : ""}
                placeholder={t.name}
                value={f.name}
                onChange={set("name")}
                maxLength={60}
                autoComplete="username"
              />
              {fe.name && <div className="field-err">{fe.name}</div>}
            </div>

            <div className="field">
              <label className="field-label">{t.password}</label>
              <div className="pw">
                <input
                  className={fe.password ? "bad" : ""}
                  type={showPw ? "text" : "password"}
                  placeholder={t.password}
                  value={f.password}
                  onChange={set("password")}
                  dir="ltr"
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                />
                <button
                  type="button"
                  className="eye"
                  aria-label="toggle password"
                  onClick={() => setShowPw((v) => !v)}
                >
                  {showPw ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              {fe.password && <div className="field-err">{fe.password}</div>}
            </div>

            {mode === "signup" && inviteInfo?.needsPasscode && (
              <div className="field">
                <label className="field-label">{t.passcode}</label>
                <input
                  className={fe.passcode ? "bad" : ""}
                  placeholder={t.passcode}
                  value={f.passcode}
                  onChange={set("passcode")}
                  maxLength={40}
                />
                {fe.passcode && <div className="field-err">{fe.passcode}</div>}
              </div>
            )}

            {notice && <div className="okbox" role="status">{notice}</div>}
            {fe.form && <div className="field-err" role="alert">{fe.form}</div>}

            <button type="submit" className="primary" style={{ minHeight: 42 }} disabled={busy}>
              {mode === "login" ? t.login : t.signup}
            </button>

            <div className="auth-switch">
              <span>{mode === "login" ? t.noAccount : t.haveAccount}</span>
              <button
                type="button"
                className="link-btn"
                onClick={() => go(mode === "login" ? "signup" : "login")}
              >
                {mode === "login" ? t.signup : t.login}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

function Dashboard({ user, onLogout, onUserUpdate, unreadCount, onUnreadChange }) {
  const { t, lang } = useT();
  const ui = useUI();
  const [rooms, setRooms] = useState([]);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [inviteInput, setInviteInput] = useState("");
  const [query, setQuery] = useState("");
  const [err, setErr] = useState("");
  const [pendingN, setPendingN] = useState(0);
  const [editingRoom, setEditingRoom] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  const load = () => api("/rooms").then((r) => setRooms(r.rooms)).catch(() => {});

  useEffect(() => {
    load();
    if (user.is_admin) {
      api("/admin/users")
        .then((d) => setPendingN(d.users.filter((u) => !u.approved && !u.isAdmin).length))
        .catch(() => {});
    } else if (user.account_role === "teacher" || user.account_role === "trial") {
      api("/teacher/overview")
        .then((d) => setPendingN((d.rooms || []).reduce((acc, r) => acc + (r.pendingCount || 0), 0)))
        .catch(() => {});
    }
  }, [user.is_admin, user.account_role]);

  useEffect(() => {
    if (user.account_role !== "trial" || !user.trial?.expiresAt) return;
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
  }, [user.account_role, user.trial?.expiresAt]);

  async function create(e) {
    e.preventDefault();
    if (!name.trim()) {
      setErr(t.vRoom);
      ui.toast(t.vRoom, "error");
      return;
    }
    try {
      const r = await api("/rooms", { method: "POST", body: { name, passcode: code || null } });
      ui.toast(t.roomCreated, "success");
      nav("/r/" + r.room.id);
    } catch (x) {
      const m = errText(t, x);
      setErr(m);
      ui.toast(m, "error");
    }
  }

  async function remove(id) {
    if (!(await ui.confirm(t.confirmDel, { danger: true, okText: t.delYes }))) return;
    try {
      await api("/rooms/" + id, { method: "DELETE" });
      ui.toast(t.roomDeleted, "success");
      load();
    } catch (x) {
      ui.toast(errText(t, x), "error");
    }
  }

  function openInvite(e) {
    e.preventDefault();
    const raw = inviteInput.trim();
    if (!raw) return;
    const m = raw.match(/\/join\/([\w-]+)/);
    const token = m ? m[1] : raw.replace(/[^a-zA-Z0-9_-]/g, "");
    if (!token) return;
    nav("/join/" + token);
  }

  const filtered = query.trim()
    ? rooms.filter((r) => r.name.toLowerCase().includes(query.trim().toLowerCase()))
    : rooms;
  const isRtl = lang === "ar";
  const isTrial = user.account_role === "trial";
  const canCreateRoom = !!(user.is_admin || user.account_role === "teacher" || isTrial);
  const roleKey = user.is_admin ? "admin" : (user.account_role || "student");
  const roleLabel = t.accountTitles?.[roleKey] || t.accountRoles[roleKey];
  const ownedCount = rooms.filter((r) => r.role === "owner").length;
  const trialMaxRooms = user.trial?.maxRooms || 1;
  const trialRemMs = isTrial && user.trial?.expiresAt ? Math.max(0, user.trial.expiresAt - now) : null;
  const fmtCd = (ms) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const p = (n) => String(n).padStart(2, "0");
    return h > 0 ? `${p(h)}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <BrandMark />

        <nav className="app-nav">
          <button type="button" className="nav-link active" onClick={() => nav("/")}>
            {t.rooms}
          </button>
          {user.is_admin && (
            <button type="button" className="nav-link" onClick={() => nav("/admin")}>
              <span>{t.adminPanel}</span>
              {pendingN > 0 && <span className="nav-count">{pendingN}</span>}
            </button>
          )}
          {!user.is_admin && (user.account_role === "teacher" || user.account_role === "trial") && (
            <button type="button" className="nav-link" onClick={() => nav("/teacher")}>
              <span>{t.teacherPanel}</span>
              {pendingN > 0 && <span className="nav-count">{pendingN}</span>}
            </button>
          )}
        </nav>

        <div className="row" style={{ gap: 6 }}>
          <AccountMenu
            user={user}
            roleLabel={roleLabel}
            onUserUpdate={onUserUpdate}
            unreadCount={unreadCount}
            onUnreadChange={onUnreadChange}
          />
          <LangBtn />
          <ThemeBtn />
          <button type="button" className="ghost sm" onClick={onLogout} title={t.logout}>
            <LogOut size={15} />
            <span className="hide-sm">{t.logout}</span>
          </button>
        </div>
      </header>

      <main className="page-container">
        <div className="page-head">
          <div>
            <h1 className="page-title">{t.rooms}</h1>
            <p className="page-sub">{canCreateRoom ? t.tagline : t.studentDashSub}</p>
          </div>
        </div>

        {isTrial && user.trial && (
          <div className="trial-banner" role="status">
            <div className="trial-banner-info">
              <div className="trial-banner-ico"><Hourglass size={19} /></div>
              <div>
                <b style={{ fontSize: 14.5, display: "block", marginBottom: 3 }}>{t.trialBannerTitle}</b>
                <div className="meta-line">
                  <span className="tabular">{t.trialRoomsUsage}: {ownedCount}/{trialMaxRooms}</span>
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
                <span>{fmtCd(trialRemMs)}</span>
              </div>
            )}
          </div>
        )}

        {canCreateRoom && (
          <form className="create-bar" onSubmit={create} noValidate>
            <span className="create-bar-title">
              {t.newRoom}
              {isTrial && <span className="muted tabular" style={{ marginInlineStart: 8 }}>({ownedCount}/{trialMaxRooms})</span>}
            </span>
            <div className="create-bar-row">
              <input
                className={"grow" + (err && !name.trim() ? " bad" : "")}
                placeholder={t.roomName}
                value={name}
                onChange={(e) => { setName(e.target.value); setErr(""); }}
                maxLength={80}
                disabled={isTrial && ownedCount >= trialMaxRooms}
              />
              <input
                style={{ width: 200 }}
                placeholder={t.optionalCode}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                maxLength={40}
                disabled={isTrial && ownedCount >= trialMaxRooms}
              />
              <button type="submit" className="primary" disabled={isTrial && ownedCount >= trialMaxRooms}>
                <Plus size={16} />
                <span>{t.create}</span>
              </button>
            </div>
            {isTrial && ownedCount >= trialMaxRooms && <div className="field-hint">{t.errors.trial_room_limit}</div>}
            {err && <div className="field-err">{err}</div>}
          </form>
        )}

        {!canCreateRoom && (
          <form className="create-bar" onSubmit={openInvite}>
            <span className="create-bar-title">{t.joinByCode}</span>
            <div className="create-bar-row">
              <input
                className="grow"
                dir="ltr"
                placeholder={t.joinCodePlaceholder}
                value={inviteInput}
                onChange={(e) => setInviteInput(e.target.value)}
              />
              <button type="submit" className="primary" disabled={!inviteInput.trim()}>
                <span>{t.join}</span>
              </button>
            </div>
          </form>
        )}

        <div className="section-bar">
          <h2 className="section-title tabular">
            {t.rooms} ({rooms.length})
          </h2>
          {rooms.length > 0 && (
            <div className="search-box">
              <Search size={15} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.searchRooms}
              />
            </div>
          )}
        </div>

        {!rooms.length ? (
          <div className="empty-state">
            <div className="empty-state-ico"><FolderOpen size={22} /></div>
            <div>{canCreateRoom ? t.empty : t.studentEmpty}</div>
          </div>
        ) : !filtered.length ? (
          <div className="empty-state">
            <div>{t.noResults}</div>
          </div>
        ) : (
          <div className="room-grid">
            {filtered.map((r) => (
              <div className="room-card" key={r.id}>
                <div>
                  <h3 className="room-card-title" title={r.name}>{r.name}</h3>
                  <div className="meta-line">
                    <span className="meta-accent">{t.roles[r.role]}</span>
                    {r.locked && (
                      <>
                        <span className="sep">·</span>
                        <span className="meta-warn" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <Lock size={12} />
                          {t.lockedTag}
                        </span>
                      </>
                    )}
                    {r.created_at && (
                      <>
                        <span className="sep">·</span>
                        <span className="tabular">
                          {new Date(r.created_at).toLocaleDateString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB")}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="room-card-actions">
                  <button type="button" className="primary sm" onClick={() => nav("/r/" + r.id)}>
                    <span>{t.open}</span>
                    {isRtl ? <ArrowUpLeft size={14} /> : <ArrowUpRight size={14} />}
                  </button>
                  {r.role === "owner" && (
                    <div className="room-card-icons">
                      <button
                        type="button"
                        className="icon-sm"
                        onClick={() => setEditingRoom(r.id)}
                        title={t.edit}
                        aria-label={t.edit}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        className="danger icon-sm"
                        onClick={() => remove(r.id)}
                        title={t.del}
                        aria-label={t.del}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
      {editingRoom && (
        <RoomEditModal
          roomId={editingRoom}
          apiBase="/rooms"
          onSaved={load}
          onClose={() => setEditingRoom(null)}
        />
      )}
    </div>
  );
}

function Join({ token }) {
  const { t } = useT();
  const ui = useUI();
  const [info, setInfo] = useState(null);
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    api("/join/" + token).then(setInfo).catch((x) => setErr(errText(t, x)));
  }, [token]);

  async function go(e) {
    e?.preventDefault();
    try {
      const r = await api("/join/" + token, { method: "POST", body: { passcode: code } });
      nav("/r/" + r.roomId);
    } catch (x) {
      const m = errText(t, x);
      setErr(m);
      ui.toast(m, "error");
    }
  }

  return (
    <div className="center-page">
      <form className="center-card" onSubmit={go}>
        <BrandMark />
        <div>
          <div className="muted" style={{ marginBottom: 4 }}>{t.joinTitle}</div>
          <h2>{info ? info.name : t.joining}</h2>
        </div>
        {info?.needsPasscode && (
          <div className="field">
            <label className="field-label">{t.passcode}</label>
            <input
              placeholder={t.passcode}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoFocus
            />
          </div>
        )}
        {info?.locked && <div className="field-err">{t.errors.room_locked}</div>}
        {err && <div className="field-err">{err}</div>}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" onClick={() => nav("/")}>{t.back}</button>
          {info && !info.locked && <button type="submit" className="primary">{t.join}</button>}
        </div>
      </form>
    </div>
  );
}

export default function App() {
  const [path, setPath] = useState(location.pathname + location.search);
  const [user, setUser] = useState(undefined);
  const [unreadMsgs, setUnreadMsgs] = useState(0);
  const lastAlertIdRef = useRef(null);

  useEffect(() => {
    const h = () => setPath(location.pathname + location.search);
    window.addEventListener("navigate", h);
    window.addEventListener("popstate", h);
    return () => {
      window.removeEventListener("navigate", h);
      window.removeEventListener("popstate", h);
    };
  }, []);

  const ui = useUI();
  const { t } = useT();

  const syncUnread = (r) => {
    const cnt = r?.unreadCount || 0;
    setUnreadMsgs(cnt);
    if (cnt > 0 && r.latestUnread?.id && r.latestUnread.id !== lastAlertIdRef.current) {
      lastAlertIdRef.current = r.latestUnread.id;
      ui.toast(`${t.newMsgAlert} ${r.latestUnread.senderName}`, "info");
    }
  };

  useEffect(() => {
    if (!getToken()) return setUser(null);
    api("/me")
      .then((r) => {
        setUser(r.user);
        syncUnread(r);
        if (r.user?.is_admin && location.pathname === "/") nav("/admin");
        else if (!r.user?.is_admin && (r.user?.account_role === "teacher" || r.user?.account_role === "trial") && location.pathname === "/") nav("/teacher");
      })
      .catch(() => { setToken(null); setUser(null); });
  }, []);

  // heartbeat: keeps this device's session "in use" (single-device login) and polls incoming message alerts
  useEffect(() => {
    if (!user) return;
    const beat = () =>
      api("/auth/heartbeat", { method: "POST" })
        .then((r) => syncUnread(r))
        .catch((x) => {
          if (x.status === 401) {
            setToken(null);
            setUser(null);
            ui.toast(t.sessionEnded, "error");
          }
        });
    const id = setInterval(beat, 15000);
    const vis = () => { if (document.visibilityState === "visible") beat(); };
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", vis); };
  }, [user && user.id]);

  const room = path.match(/^\/r\/([\w-]+)/);
  const join = path.match(/^\/join\/([\w-]+)/);
  const cam = path.match(/^\/cam\/([\w-]+)/);

  // Phone-camera companion: standalone page, no account or login involved.
  if (cam) return <PhoneCam token={cam[1]} />;

  if (user === undefined) return null;
  if (!user) return (
    <Auth
      onAuth={(u) => {
        lastAlertIdRef.current = null;
        setUser(u);
        api("/messages/unread").then(syncUnread).catch(() => {});
        if (u?.is_admin && location.pathname === "/") nav("/admin");
        else if (!u?.is_admin && (u?.account_role === "teacher" || u?.account_role === "trial") && location.pathname === "/") nav("/teacher");
      }}
      inviteToken={join?.[1]}
    />
  );

  const logout = async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    setToken(null);
    setUser(null);
    setUnreadMsgs(0);
    lastAlertIdRef.current = null;
    nav("/");
  };

  if (path.startsWith("/admin")) {
    return (
      <Admin
        user={user}
        onLogout={logout}
        onUserUpdate={setUser}
        unreadCount={unreadMsgs}
        onUnreadChange={setUnreadMsgs}
      />
    );
  }
  if (path.startsWith("/teacher")) {
    return (
      <TeacherPanel
        user={user}
        onLogout={logout}
        onUserUpdate={setUser}
        unreadCount={unreadMsgs}
        onUnreadChange={setUnreadMsgs}
      />
    );
  }
  if (room) return <Room roomId={room[1]} user={user} />;
  if (join) return <Join token={join[1]} />;
  return (
    <Dashboard
      user={user}
      onLogout={logout}
      onUserUpdate={setUser}
      unreadCount={unreadMsgs}
      onUnreadChange={setUnreadMsgs}
    />
  );
}
