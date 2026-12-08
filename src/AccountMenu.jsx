// Account header dropdown (Edit Name & Password), Contact Us / Direct Messages view, and incoming alert sync.
import React, { useEffect, useState, useCallback } from "react";
import {
  ChevronDown,
  UserCog,
  Mail,
  Send,
  CheckCheck,
  Reply,
  Trash2,
  X,
  Bell,
} from "lucide-react";
import { api } from "./api.js";
import { useT } from "./i18n.jsx";
import { useUI } from "./ui.jsx";

const errText = (t, e) => (e && e.code ? t.errors[e.code] || t.err : t.netErr);
const fmtMsgTime = (ts, lang) =>
  new Date(ts).toLocaleString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
    dateStyle: "short",
    timeStyle: "short",
  });

export function MessagesPanel({ user, unreadCount: externalUnread = 0, onUnreadChange, defaultTab }) {
  const { t, lang } = useT();
  const ui = useUI();
  const [subTab, setSubTab] = useState(defaultTab || (user?.is_admin ? "inbox" : "compose"));
  const [inbox, setInbox] = useState([]);
  const [sent, setSent] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [recipientId, setRecipientId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [replyFor, setReplyFor] = useState(null);
  const [replyText, setReplyText] = useState("");

  const loadAll = useCallback(async () => {
    try {
      const [mRes, cRes] = await Promise.all([api("/messages"), api("/messages/contacts")]);
      setInbox(mRes.inbox || []);
      setSent(mRes.sent || []);
      onUnreadChange?.(mRes.unreadCount || 0);
      const list = cRes.contacts || [];
      setContacts(list);
      if (list.length) setRecipientId((cur) => (list.some((x) => x.id === cur) ? cur : list[0].id));
    } catch (x) {
      ui.toast(errText(t, x), "error");
    }
  }, [t]);

  useEffect(() => { loadAll(); }, [externalUnread, subTab]);

  const unreadCount = inbox.filter((m) => !m.readAt).length;

  const markRead = async (id) => {
    try {
      const r = await api("/messages/read", { method: "POST", body: id ? { id } : {} });
      const ts = Date.now();
      setInbox((prev) => prev.map((m) => (!id || m.id === id ? { ...m, readAt: m.readAt || ts } : m)));
      onUnreadChange?.(r.unreadCount || 0);
    } catch {}
  };

  const sendMsg = async (e) => {
    e.preventDefault();
    if (!recipientId || !body.trim()) return;
    setSending(true);
    try {
      await api("/messages", { method: "POST", body: { recipientId, subject, body } });
      ui.toast(t.messageSentToast, "success");
      setSubject("");
      setBody("");
      await loadAll();
      setSubTab("sent");
    } catch (x) {
      ui.toast(errText(t, x), "error");
    } finally {
      setSending(false);
    }
  };

  const sendReply = async (msg) => {
    if (!replyText.trim()) return;
    setSending(true);
    try {
      const subj = msg.subject ? (msg.subject.startsWith("Re:") ? msg.subject : `Re: ${msg.subject}`) : "";
      await api("/messages", { method: "POST", body: { recipientId: msg.senderId, subject: subj, body: replyText } });
      if (!msg.readAt) await markRead(msg.id);
      ui.toast(t.messageSentToast, "success");
      setReplyFor(null);
      setReplyText("");
      await loadAll();
    } catch (x) {
      ui.toast(errText(t, x), "error");
    } finally {
      setSending(false);
    }
  };

  const delMsg = async (id) => {
    try {
      await api("/messages/" + id, { method: "DELETE" });
      await loadAll();
    } catch (x) {
      ui.toast(errText(t, x), "error");
    }
  };

  const roleBadge = (r) =>
    r === "admin" ? t.adminRecipientOpt : (t.accountRoles?.[r] || t.roles?.[r] || r);

  return (
    <div className="msg-panel">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <div className="admin-tabs" style={{ marginBottom: 0 }}>
          <button type="button" className={subTab === "inbox" ? "on" : ""} onClick={() => setSubTab("inbox")}>
            <span>{t.tabInbox}</span>
            {unreadCount > 0 && <span className="nav-count">{unreadCount}</span>}
          </button>
          <button type="button" className={subTab === "sent" ? "on" : ""} onClick={() => setSubTab("sent")}>
            <span>{t.tabSent} ({sent.length})</span>
          </button>
          <button type="button" className={subTab === "compose" ? "on" : ""} onClick={() => setSubTab("compose")}>
            <Send size={13} />
            <span>{t.tabCompose}</span>
          </button>
        </div>

        {subTab === "inbox" && unreadCount > 0 && (
          <button type="button" className="sm" onClick={() => markRead(null)}>
            <CheckCheck size={14} />
            <span>{t.markAllRead}</span>
          </button>
        )}
      </div>

      {subTab === "compose" && (
        contacts.length ? (
          <form className="msg-compose" onSubmit={sendMsg}>
            {(user?.is_admin || contacts.length > 1) && (
              <div className="field">
                <label className="field-label">{t.recipientLbl}</label>
                <select value={recipientId} onChange={(e) => setRecipientId(e.target.value)}>
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.role === "admin" ? t.adminRecipientOpt : `${t.accountRoles?.[c.role] || c.role}: ${c.name}`}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="field">
              <label className="field-label">{t.subjectLbl}</label>
              <input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={t.subjectPlaceholder}
                maxLength={120}
              />
            </div>
            <div className="field">
              <label className="field-label">{t.messageBodyLbl}</label>
              <textarea
                rows={4}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={t.messagePlaceholder}
                maxLength={2000}
                required
              />
            </div>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="primary" disabled={sending || !body.trim()}>
                <Send size={15} />
                <span>{t.sendMessage}</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="empty-state">{t.noContactsYet}</div>
        )
      )}

      {subTab === "inbox" && (
        inbox.length ? (
          <div className="msg-list">
            {inbox.map((m) => (
              <div
                key={m.id}
                className={"msg-card" + (!m.readAt ? " unread" : "")}
                onClick={() => { if (!m.readAt) markRead(m.id); }}
              >
                <div className="msg-card-head">
                  <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    <b>{m.otherName}</b>
                    <span className={"tag " + (m.otherRole === "admin" ? "admin" : m.otherRole === "student" ? "ok" : "trial")}>
                      {roleBadge(m.otherRole)}
                    </span>
                    {!m.readAt && <span className="tag warn">{t.unreadTag}</span>}
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    <span className="muted tabular" style={{ fontSize: 11.5 }}>{fmtMsgTime(m.createdAt, lang)}</span>
                    <button
                      type="button"
                      className="ghost icon-sm"
                      onClick={(e) => { e.stopPropagation(); delMsg(m.id); }}
                      title={t.del}
                      aria-label={t.del}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
                {m.subject && <div className="msg-subject">{m.subject}</div>}
                <div className="msg-body">{m.body}</div>
                <div className="row" style={{ justifyContent: "flex-end", marginTop: 6 }}>
                  <button
                    type="button"
                    className={"sm " + (replyFor === m.id ? "active-tool" : "")}
                    onClick={(e) => { e.stopPropagation(); setReplyFor(replyFor === m.id ? null : m.id); setReplyText(""); }}
                  >
                    <Reply size={13} />
                    <span>{t.replyBtn}</span>
                  </button>
                </div>
                {replyFor === m.id && (
                  <div className="msg-reply-box" onClick={(e) => e.stopPropagation()}>
                    <textarea
                      rows={2}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder={t.replyPlaceholder}
                      maxLength={2000}
                      autoFocus
                    />
                    <div className="row" style={{ justifyContent: "flex-end", gap: 6, marginTop: 6 }}>
                      <button type="button" className="sm" onClick={() => setReplyFor(null)}>{t.cancel}</button>
                      <button type="button" className="primary sm" disabled={sending || !replyText.trim()} onClick={() => sendReply(m)}>
                        <Send size={13} />
                        <span>{t.send}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state">{t.noInboxMsgs}</div>
        )
      )}

      {subTab === "sent" && (
        sent.length ? (
          <div className="msg-list">
            {sent.map((m) => (
              <div key={m.id} className="msg-card">
                <div className="msg-card-head">
                  <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    <span className="muted" style={{ fontSize: 12 }}>{t.recipientLbl}:</span>
                    <b>{m.otherRole === "admin" ? t.adminRecipientOpt : m.otherName}</b>
                    {m.readAt && <span className="tag ok">{t.readTag}</span>}
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    <span className="muted tabular" style={{ fontSize: 11.5 }}>{fmtMsgTime(m.createdAt, lang)}</span>
                    <button
                      type="button"
                      className="ghost icon-sm"
                      onClick={() => delMsg(m.id)}
                      title={t.del}
                      aria-label={t.del}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
                {m.subject && <div className="msg-subject">{m.subject}</div>}
                <div className="msg-body">{m.body}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state">{t.noSentMsgs}</div>
        )
      )}
    </div>
  );
}

export default function AccountMenu({ user, roleLabel, onUserUpdate, unreadCount = 0, onUnreadChange, onOpenAdminInbox }) {
  const { t } = useT();
  const ui = useUI();
  const [menuOpen, setMenuOpen] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showMsgs, setShowMsgs] = useState(false);
  const [name, setName] = useState(user.name);
  const [curPw, setCurPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confPw, setConfPw] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const close = () => setMenuOpen(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, []);

  const openProfile = () => {
    setMenuOpen(false);
    setName(user.name);
    setCurPw("");
    setNewPw("");
    setConfPw("");
    setShowProfile(true);
  };

  const openMessages = () => {
    setMenuOpen(false);
    if (onOpenAdminInbox && user.is_admin) {
      onOpenAdminInbox();
      return;
    }
    setShowMsgs(true);
  };

  const saveProfile = async (e) => {
    e.preventDefault();
    if (!name.trim()) { ui.toast(t.vName, "error"); return; }
    if (newPw || curPw || confPw) {
      if (newPw.length < 8) { ui.toast(t.vPassShort, "error"); return; }
      if (newPw !== confPw) { ui.toast(t.passMismatch, "error"); return; }
    }
    setSaving(true);
    try {
      const body = { name: name.trim() };
      if (newPw) {
        body.currentPassword = curPw;
        body.newPassword = newPw;
      }
      const r = await api("/me", { method: "PATCH", body });
      onUserUpdate?.(r.user);
      ui.toast(t.profileSaved, "success");
      setShowProfile(false);
    } catch (x) {
      ui.toast(errText(t, x), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className={"sm " + (unreadCount > 0 ? "contact-alert-btn" : "ghost")}
        onClick={openMessages}
        title={t.contactUs}
      >
        {unreadCount > 0 ? <Bell size={15} /> : <Mail size={15} />}
        <span className="hide-sm">{user.is_admin ? t.tabMessages : t.contactUs}</span>
        {unreadCount > 0 && <span className="nav-count">{unreadCount}</span>}
      </button>

      <div className="menu-wrap" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className={"ghost sm account-pill-btn" + (menuOpen ? " active-tool" : "")}
          onClick={() => setMenuOpen((v) => !v)}
        >
          <span>{roleLabel}: <b>{user.name}</b></span>
          <ChevronDown size={14} />
        </button>

        {menuOpen && (
          <div className="menu-pop account-menu-pop">
            <button type="button" className="menu-item" onClick={openProfile}>
              <UserCog size={15} />
              <span>{t.editAccount}</span>
            </button>
            <button type="button" className="menu-item" onClick={openMessages}>
              <Mail size={15} />
              <span>{user.is_admin ? t.tabMessages : t.contactUs}</span>
              {unreadCount > 0 && <span className="nav-count" style={{ marginInlineStart: "auto" }}>{unreadCount}</span>}
            </button>
          </div>
        )}
      </div>

      {showProfile && (
        <div className="modal-overlay" onClick={() => setShowProfile(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div className="modal-head">
              <div>
                <h3 style={{ margin: 0, fontSize: 17 }}>{t.profileTitle}</h3>
                <p className="muted" style={{ marginTop: 2, fontSize: 12.5 }}>{t.profileSub}</p>
              </div>
              <button type="button" className="ghost icon-sm" onClick={() => setShowProfile(false)} aria-label={t.close}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={saveProfile} style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 12 }}>
              <div className="field">
                <label className="field-label">{t.displayNameLbl}</label>
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
              </div>
              <div className="field">
                <label className="field-label">{t.currentPassLbl}</label>
                <input type="password" value={curPw} onChange={(e) => setCurPw(e.target.value)} autoComplete="current-password" />
              </div>
              <div className="field">
                <label className="field-label">{t.newPassLbl}</label>
                <input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" />
              </div>
              <div className="field">
                <label className="field-label">{t.confirmPassLbl}</label>
                <input type="password" value={confPw} onChange={(e) => setConfPw(e.target.value)} autoComplete="new-password" />
                <span className="field-hint">{t.newPassHint}</span>
              </div>
              <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
                <button type="button" onClick={() => setShowProfile(false)}>{t.cancel}</button>
                <button type="submit" className="primary" disabled={saving}>{t.save}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showMsgs && (
        <div className="modal-overlay" onClick={() => setShowMsgs(false)}>
          <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>{t.messagesTitle}</h3>
              <button type="button" className="ghost icon-sm" onClick={() => setShowMsgs(false)} aria-label={t.close}>
                <X size={16} />
              </button>
            </div>
            <div style={{ marginTop: 14 }}>
              <MessagesPanel
                user={user}
                unreadCount={unreadCount}
                onUnreadChange={onUnreadChange}
                defaultTab={unreadCount > 0 ? "inbox" : "compose"}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
