import React, { useEffect, useState } from "react";
import { api, getToken, setToken, nav } from "./api.js";
import { useT } from "./i18n.jsx";
import Room from "./Room.jsx";

const errText = (t, e) => t.errors[e.code] || t.err;

function LangBtn() { const { t, toggle } = useT(); return <button onClick={toggle}>{t.lang}</button>; }

function Auth({ onAuth }) {
  const { t } = useT();
  const [mode, setMode] = useState("login");
  const [f, setF] = useState({ email: "", password: "", name: "" });
  const [err, setErr] = useState(""); const [info, setInfo] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault(); setErr(""); setInfo("");
    try {
      if (mode === "forgot") { await api("/auth/reset-request", { method: "POST", body: { email: f.email } }); setInfo(t.resetSent); return; }
      const r = await api(`/auth/${mode}`, { method: "POST", body: mode === "signup" ? { name: f.name, password: f.password } : { login: f.email, password: f.password } });
      setToken(r.token); onAuth(r.user);
    } catch (x) { setErr(errText(t, x)); }
  }
  return (
    <form className="card" onSubmit={submit}>
      <div className="top"><h2 style={{ margin: 0 }}>✏️ {t.app}</h2><LangBtn /></div>
      {mode === "signup" && <input placeholder={t.name} value={f.name} onChange={set("name")} required maxLength={60} autoComplete="username" />}
      {mode === "login" && <input placeholder={t.loginId} value={f.email} onChange={set("email")} required dir="ltr" autoComplete="username" />}
      {mode === "forgot" && <input type="email" placeholder={t.email} value={f.email} onChange={set("email")} required dir="ltr" />}
      {mode !== "forgot" && <input type="password" placeholder={t.password} value={f.password} onChange={set("password")} required dir="ltr" />}
      {err && <div className="err">{err}</div>}{info && <div className="muted">{info}</div>}
      <button className="primary">{mode === "login" ? t.login : mode === "signup" ? t.signup : t.sendReset}</button>
      <div className="row">
        <button type="button" onClick={() => setMode(mode === "login" ? "signup" : "login")}>{mode === "login" ? t.signup : t.login}</button>
        {mode === "login" && <button type="button" onClick={() => setMode("forgot")}>{t.forgot}</button>}
      </div>
    </form>
  );
}

function Reset() {
  const { t } = useT();
  const [pw, setPw] = useState(""); const [msg, setMsg] = useState("");
  const token = new URLSearchParams(location.search).get("token");
  async function go(e) { e.preventDefault(); try { await api("/auth/reset-confirm", { method: "POST", body: { token, password: pw } }); nav("/"); } catch (x) { setMsg(errText(t, x)); } }
  return <form className="card" onSubmit={go}><h3>{t.newPass}</h3><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} dir="ltr" required /><button className="primary">{t.save}</button>{msg && <div className="err">{msg}</div>}</form>;
}

function Dashboard({ user, onLogout }) {
  const { t } = useT();
  const [rooms, setRooms] = useState([]); const [name, setName] = useState(""); const [code, setCode] = useState(""); const [err, setErr] = useState("");
  const load = () => api("/rooms").then((r) => setRooms(r.rooms)).catch(() => {});
  useEffect(() => { load(); }, []);
  async function create(e) { e.preventDefault(); try { const r = await api("/rooms", { method: "POST", body: { name, passcode: code || null } }); nav("/r/" + r.room.id); } catch (x) { setErr(errText(t, x)); } }
  async function remove(id) { if (confirm(t.confirmDel)) { await api("/rooms/" + id, { method: "DELETE" }); load(); } }
  return (
    <div className="wrap">
      <div className="top"><h2>✏️ {t.app} · {user.name}</h2><div className="row"><LangBtn /><button onClick={onLogout}>{t.logout}</button></div></div>
      <form className="row" onSubmit={create}>
        <input className="grow" placeholder={t.roomName} value={name} onChange={(e) => setName(e.target.value)} required />
        <input style={{ width: 160 }} placeholder={t.optionalCode} value={code} onChange={(e) => setCode(e.target.value)} />
        <button className="primary">{t.create}</button>
      </form>
      {err && <div className="err">{err}</div>}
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
  const { t } = useT();
  const [info, setInfo] = useState(null); const [code, setCode] = useState(""); const [err, setErr] = useState("");
  useEffect(() => { api("/join/" + token).then(setInfo).catch((x) => setErr(errText(t, x))); }, [token]);
  async function go() { try { const r = await api("/join/" + token, { method: "POST", body: { passcode: code } }); nav("/r/" + r.roomId); } catch (x) { setErr(errText(t, x)); } }
  return (
    <div className="card"><h3>{info ? info.name : t.joining}</h3>
      {info?.needsPasscode && <input placeholder={t.passcode} value={code} onChange={(e) => setCode(e.target.value)} />}
      {err && <div className="err">{err}</div>}
      {info && <button className="primary" onClick={go}>{t.join}</button>}
      <button onClick={() => nav("/")}>{t.back}</button></div>
  );
}

export default function App() {
  const [path, setPath] = useState(location.pathname + location.search);
  const [user, setUser] = useState(undefined);
  useEffect(() => { const h = () => setPath(location.pathname + location.search); window.addEventListener("navigate", h); window.addEventListener("popstate", h); return () => { window.removeEventListener("navigate", h); window.removeEventListener("popstate", h); }; }, []);
  useEffect(() => { if (!getToken()) return setUser(null); api("/me").then((r) => setUser(r.user)).catch(() => { setToken(null); setUser(null); }); }, []);
  if (path.startsWith("/reset")) return <Reset />;
  if (user === undefined) return null;
  if (!user) return <Auth onAuth={setUser} />;
  const logout = async () => { await api("/auth/logout", { method: "POST" }).catch(() => {}); setToken(null); setUser(null); nav("/"); };
  const room = path.match(/^\/r\/([\w-]+)/); const join = path.match(/^\/join\/([\w-]+)/);
  if (room) return <Room roomId={room[1]} user={user} />;
  if (join) return <Join token={join[1]} />;
  return <Dashboard user={user} onLogout={logout} />;
}
