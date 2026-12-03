// Admin control panel: approve/reject registrations, manage members, see board permissions per member and per role.
import React, { useEffect, useState, useCallback } from "react";
import { api, nav } from "./api.js";
import { useT } from "./i18n.jsx";
import { useUI } from "./ui.jsx";

const errText = (t, e) => (e && e.code ? t.errors[e.code] || t.err : t.netErr);
const fmt = (ts, lang) => new Date(ts).toLocaleString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { dateStyle: "medium", timeStyle: "short" });

export default function Admin({ user }) {
  const { t, lang, toggle } = useT(); const ui = useUI();
  const [data, setData] = useState(null); const [tab, setTab] = useState("pending"); const [open, setOpen] = useState({});
  const load = useCallback(() => api("/admin/users").then(setData).catch((x) => ui.toast(errText(t, x), "error")), [t]);
  useEffect(() => { load(); }, []);
  if (!user.is_admin) { nav("/"); return null; }
  const act = async (fn, okMsg) => { try { await fn(); if (okMsg) ui.toast(okMsg, "success"); load(); } catch (x) { ui.toast(errText(t, x), "error"); } };
  const patch = (id, body) => api("/admin/users/" + id, { method: "PATCH", body });
  const approve = (u) => act(() => patch(u.id, { approved: true }), t.approvedToast);
  const reject = async (u) => { if (await ui.confirm(t.confirmReject, { danger: true, okText: t.reject })) act(() => api("/admin/users/" + u.id, { method: "DELETE" }), t.rejectedToast); };
  const rename = async (u) => { const n = await ui.prompt(t.newName, u.name); if (n && n.trim() && n.trim() !== u.name) act(() => patch(u.id, { name: n }), t.renamedToast); };
  const setPass = async (u) => {
    const p = await ui.prompt(t.newPassPrompt, ""); if (!p) return;
    if (p.length < 8) { ui.toast(t.vPassShort, "error"); return; }
    act(() => patch(u.id, { password: p }), t.passChanged);
  };
  const suspend = async (u) => { if (u.approved && !(await ui.confirm(t.confirmSuspend, { danger: true, okText: t.suspend }))) return; act(() => patch(u.id, { approved: !u.approved }), u.approved ? t.suspendedToast : t.approvedToast); };
  const del = async (u) => { if (await ui.confirm(t.confirmDelUser, { danger: true, okText: t.delYes })) act(() => api("/admin/users/" + u.id, { method: "DELETE" }), t.userDeleted); };
  const pending = (data?.users || []).filter((u) => !u.approved && !u.isAdmin);
  const members = (data?.users || []).filter((u) => u.approved || u.isAdmin);
  const keys = data?.keys || [];
  return (
    <div className="wrap admin">
      <div className="top"><h2 style={{ margin: 0 }}>🛡️ {t.adminPanel}</h2><div className="row"><button onClick={toggle}>{t.lang}</button><button onClick={() => nav("/")}>{t.back}</button></div></div>
      <div className="tabs" role="tablist">
        <button className={tab === "pending" ? "on" : ""} onClick={() => setTab("pending")}>{t.tabPending}{pending.length ? <span className="badge">{pending.length}</span> : null}</button>
        <button className={tab === "members" ? "on" : ""} onClick={() => setTab("members")}>{t.tabMembers} ({members.length})</button>
      </div>
      {!data && <div className="muted">…</div>}
      {data && tab === "pending" && (pending.length ? pending.map((u) => (
        <div className="ucard pend" key={u.id}>
          <div className="uhead"><div><b>{u.name}</b><div className="muted">{t.registered}: {fmt(u.createdAt, lang)}</div></div></div>
          <div className="row wrapbtn"><button className="primary" onClick={() => approve(u)}>✓ {t.approve}</button><button className="danger" onClick={() => reject(u)}>✕ {t.reject}</button></div>
        </div>
      )) : <div className="empty">{t.noPending}</div>)}
      {data && tab === "members" && members.map((u) => (
        <div className="ucard" key={u.id}>
          <div className="uhead"><div><b>{u.name}</b> {u.isAdmin && <span className="tag admin">{t.adminTag}</span>} {!u.approved && <span className="tag warn">{t.suspendedTag}</span>}
            <div className="muted">{t.registered}: {fmt(u.createdAt, lang)} · {t.roomsCount}: {u.rooms.length}</div></div></div>
          <div className="row wrapbtn">
            <button onClick={() => rename(u)}>✎ {t.renameUser}</button><button onClick={() => setPass(u)}>🔑 {t.changePass}</button>
            {!u.isAdmin && <button onClick={() => suspend(u)}>{u.approved ? "⏸ " + t.suspend : "▶ " + t.reactivate}</button>}
            {!u.isAdmin && <button className="danger" onClick={() => del(u)}>🗑 {t.delUser}</button>}
            <button onClick={() => setOpen({ ...open, [u.id]: !open[u.id] })}>{open[u.id] ? "▾" : "▸"} {t.boardPerms}</button>
          </div>
          {open[u.id] && (
            <div className="permsec">
              {u.isAdmin && <div className="muted">{t.adminNote}</div>}
              {!u.rooms.length && <div className="muted">{t.noRoomsYet}</div>}
              {u.rooms.map((r) => (
                <div className="roomperm" key={r.roomId}>
                  <div className="rph"><b>{r.roomName}</b><span className={"tag role-" + r.role}>{t.roles[r.role]}</span>{r.banned && <span className="tag warn">{t.banned}</span>}{r.pending && <span className="tag warn">{t.waiting}</span>}{r.overridden && <span className="tag">{t.custom}</span>}</div>
                  <div className="rrole"><label>{t.roleLbl}</label><select value={r.role} disabled={r.role === "owner"} onChange={(e) => act(() => api(`/admin/rooms/${r.roomId}/members/${u.id}`, { method: "PATCH", body: { role: e.target.value } }), t.permSaved)}>{(r.role === "owner" ? ["owner"] : ["host", "cohost", "participant", "viewer"]).map((x) => <option key={x} value={x}>{t.roles[x]}</option>)}</select></div>
                  {r.role !== "participant" && <div className="muted" style={{ margin: "6px 0" }}>{r.role === "viewer" ? t.fixedViewer : t.fixedManager}</div>}
                  <div className="switches">{keys.filter((k) => k !== "manage" && k !== "deleteRoom").map((k) => <label key={k} className={"sw" + (r.role !== "participant" ? " lock" : "")}><span>{t.permNames[k]}</span><input type="checkbox" checked={!!r.perms[k]} disabled={r.role !== "participant"} onChange={(e) => act(() => api(`/admin/rooms/${r.roomId}/members/${u.id}`, { method: "PATCH", body: { perms: { [k]: e.target.checked } } }), t.permSaved)} /><i /></label>)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
