import React, { useEffect, useState } from "react";
import { api, getToken, setToken, nav } from "./api.js";
import { useT } from "./i18n.jsx";
import Room from "./Room.jsx";
import Admin from "./Admin.jsx";
import { useUI } from "./ui.jsx";

const errText = (t, e) => (e && e.code ? t.errors[e.code] || t.err : t.netErr);

function LangBtn() { const { t, toggle } = useT(); return <button onClick={toggle}>{t.lang}</button>; }

function Auth({ onAuth }) {
  const { t } = useT(); const ui = useUI();
  const [mode, setMode] = useState("login");
  const [f, setF] = useState({ email: "", password: "", name: "" });
  const [fe, setFe] = useState({}); const [busy, setBusy] = useState(false); const [notice, setNotice] = useState("");
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); if (fe[k]) setFe({ ...fe, [k]: "" }); };
  const go = (m) => { setMode(m); setFe({}); setNotice(""); setF({ email: "", password: "", name: "" }); };
  function validate() {
    const e = {};
    if (!f.name.trim()) e.name = t.vName;
    if (!f.password) e.password = t.vPass; else if (mode === "signup" && f.password.length < 8) e.password = t.vPassShort;
    return e;
  }
  const [showPw, setShowPw] = useState(false);
  async function submit(ev) {
    ev.preventDefault();
    const e = validate(); setFe(e);
    if (Object.keys(e).length) { ui.toast(Object.values(e)[0], "error"); return; }
    setBusy(true);
    try {
      const r = await api(`/auth/${mode}`, { method: "POST", body: mode === "signup" ? { name: f.name, password: f.password } : { login: f.name, password: f.password } });
      if (r.pending) { go("login"); setNotice(t.pendingSignup); ui.toast(t.pendingSignup, "success"); return; }
      setToken(r.token); onAuth(r.user); ui.toast(t.signedIn, "success");
    } catch (x) {
      const m = errText(t, x); ui.toast(m, "error");
      if (x.code === "name_taken" || x.code === "invalid_name") setFe({ name: m }); else if (x.code === "bad_credentials") setFe({ password: m }); else if (x.code === "account_in_use" || x.code === "pending_approval") { setNotice(""); setFe({ form: m }); }
    } finally { setBusy(false); }
  }
  const fld = (k, input) => <div className="field">{input}{fe[k] && <div className="field-err">{fe[k]}</div>}</div>;
  return (
    <form className="card" onSubmit={submit} noValidate>
      <div className="top"><h2 style={{ margin: 0 }}>✏️ {t.app}</h2><LangBtn /></div>
      {fld("name", <input className={fe.name ? "bad" : ""} placeholder={t.name} value={f.name} onChange={set("name")} maxLength={60} autoComplete="username" />)}
      {fld("password", <div className="pw"><input className={fe.password ? "bad" : ""} type={showPw ? "text" : "password"} placeholder={t.password} value={f.password} onChange={set("password")} dir="ltr" autoComplete={mode === "signup" ? "new-password" : "current-password"} /><button type="button" className="eye" aria-label="toggle password" onClick={() => setShowPw((v) => !v)}>{showPw ? "🙈" : "👁️"}</button></div>)}
      {notice && <div className="okbox" role="status">{notice}</div>}
      {fe.form && <div className="field-err" role="alert">{fe.form}</div>}
      <button className="primary" disabled={busy}>{mode === "login" ? t.login : t.signup}</button>
      <div className="row">
        <button type="button" onClick={() => go(mode === "login" ? "signup" : "login")}>{mode === "login" ? t.signup : t.login}</button>
      </div>
    </form>
  );
}

function Dashboard({ user, onLogout }) {
  const { t } = useT(); const ui = useUI();
  const [rooms, setRooms] = useState([]); const [name, setName] = useState(""); const [code, setCode] = useState(""); const [err, setErr] = useState("");
  const [pendingN, setPendingN] = useState(0);
  const load = () => api("/rooms").then((r) => setRooms(r.rooms)).catch(() => {});
  useEffect(() => { load(); if (user.is_admin) api("/admin/users").then((d) => setPendingN(d.users.filter((u) => !u.approved && !u.isAdmin).length)).catch(() => {}); }, []);
  async function create(e) {
    e.preventDefault();
    if (!name.trim()) { setErr(t.vRoom); ui.toast(t.vRoom, "error"); return; }
    try { const r = await api("/rooms", { method: "POST", body: { name, passcode: code || null } }); ui.toast(t.roomCreated, "success"); nav("/r/" + r.room.id); } catch (x) { const m = errText(t, x); setErr(m); ui.toast(m, "error"); }
  }
  async function remove(id) {
    if (!(await ui.confirm(t.confirmDel, { danger: true, okText: t.delYes }))) return;
    try { await api("/rooms/" + id, { method: "DELETE" }); ui.toast(t.roomDeleted, "success"); load(); } catch (x) { ui.toast(errText(t, x), "error"); }
  }
  return (
    <div className="wrap">
      <div className="top"><h2>✏️ {t.app} · {user.name}</h2><div className="row">{user.is_admin && <button className="primary" onClick={() => nav("/admin")}>🛡️ {t.adminPanel}{pendingN ? <span className="badge">{pendingN}</span> : null}</button>}<LangBtn /><button onClick={onLogout}>{t.logout}</button></div></div>
      <form className="row" onSubmit={create} noValidate>
        <input className={"grow" + (err && !name.trim() ? " bad" : "")} placeholder={t.roomName} value={name} onChange={(e) => { setName(e.target.value); setErr(""); }} />
        <input style={{ width: 160 }} placeholder={t.optionalCode} value={code} onChange={(e) => setCode(e.target.value)} />
        <button className="primary">{t.create}</button>
      </form>
      {err && <div className="field-err" style={{ marginTop: 6 }}>{err}</div>}
      <h3>{t.rooms}</h3>
      {!rooms.length && <div className="muted">{t.empty}</div>}
      {rooms.map((r) => (
        <div className="roomitem" key={r.id}>
          <div><b>{r.name}</b> <span className="muted">· {t.roles[r.role]}</span></div>
          <div className="row"><button className="primary" onClick={() => nav("/r/" + r.id)}>{t.open}</button>
            {r.role === "owner" && <button className="danger" onClick={() => remove(r.id)}>{t.del}</button>}</div>
        </div>
      ))}
    </div>
  );
}

function Join({ token }) {
  const { t } = useT(); const ui = useUI();
  const [info, setInfo] = useState(null); const [code, setCode] = useState(""); const [err, setErr] = useState("");
  useEffect(() => { api("/join/" + token).then(setInfo).catch((x) => setErr(errText(t, x))); }, [token]);
  async function go() { try { const r = await api("/join/" + token, { method: "POST", body: { passcode: code } }); nav("/r/" + r.roomId); } catch (x) { const m = errText(t, x); setErr(m); ui.toast(m, "error"); } }
  return (
    <div className="card"><h3>{info ? info.name : t.joining}</h3>
      {info?.needsPasscode && <input placeholder={t.passcode} value={code} onChange={(e) => setCode(e.target.value)} />}
      {err && <div className="field-err">{err}</div>}
      {info && <button className="primary" onClick={go}>{t.join}</button>}
      <button onClick={() => nav("/")}>{t.back}</button></div>
  );
}

export default function App() {
  const [path, setPath] = useState(location.pathname + location.search);
  const [user, setUser] = useState(undefined);
  useEffect(() => { const h = () => setPath(location.pathname + location.search); window.addEventListener("navigate", h); window.addEventListener("popstate", h); return () => { window.removeEventListener("navigate", h); window.removeEventListener("popstate", h); }; }, []);
  useEffect(() => { if (!getToken()) return setUser(null); api("/me").then((r) => setUser(r.user)).catch(() => { setToken(null); setUser(null); }); }, []);
  const ui = useUI(); const { t } = useT();
  // heartbeat: keeps this device's session "in use" (single-device login) and notices when it was replaced/expired
  useEffect(() => {
    if (!user) return;
    const beat = () => api("/auth/heartbeat", { method: "POST" }).catch((x) => { if (x.status === 401) { setToken(null); setUser(null); ui.toast(t.sessionEnded, "error"); } });
    const id = setInterval(beat, 40000); const vis = () => { if (document.visibilityState === "visible") beat(); };
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", vis); };
  }, [user && user.id]);
  if (user === undefined) return null;
  if (!user) return <Auth onAuth={setUser} />;
  const logout = async () => { await api("/auth/logout", { method: "POST" }).catch(() => {}); setToken(null); setUser(null); nav("/"); };
  if (path.startsWith("/admin")) return <Admin user={user} />;
  const room = path.match(/^\/r\/([\w-]+)/); const join = path.match(/^\/join\/([\w-]+)/);
  if (room) return <Room roomId={room[1]} user={user} />;
  if (join) return <Join token={join[1]} />;
  return <Dashboard user={user} onLogout={logout} />;
}
