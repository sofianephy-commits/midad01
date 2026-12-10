// Edit a room's name, passcode, and access options from a rooms list
// (teacher dashboard or admin panel). Loads the full room detail itself so
// list rows stay light, then PATCHes through the caller's apiBase
// ("/rooms" for the owner, "/admin/rooms" for the admin).
import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useT } from "./i18n.jsx";
import { useUI } from "./ui.jsx";
import { api } from "./api.js";

export default function RoomEditModal({ roomId, apiBase, onSaved, onClose }) {
  const { t } = useT();
  const ui = useUI();
  const [ready, setReady] = useState(false);
  const [name, setName] = useState("");
  const [passcode, setPasscode] = useState("");
  const [flags, setFlags] = useState({ locked: false, waiting: false, chatOff: false, micLock: false });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    api(`${apiBase}/${roomId}`)
      .then((d) => {
        if (!live) return;
        const r = d.room || {};
        setName(r.name || "");
        setPasscode(r.passcode || "");
        setFlags({ locked: !!r.locked, waiting: !!r.waiting, chatOff: !!r.chatOff, micLock: !!r.micLock });
        setReady(true);
      })
      .catch(() => {
        ui.toast(t.err, "error");
        onClose();
      });
    return () => { live = false; };
  }, [roomId, apiBase]);

  async function save(e) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await api(`${apiBase}/${roomId}`, {
        method: "PATCH",
        body: { name: name.trim(), passcode: passcode.trim() || null, ...flags },
      });
      ui.toast(t.roomSaved, "success");
      onSaved?.();
      onClose();
    } catch {
      ui.toast(t.err, "error");
    } finally {
      setSaving(false);
    }
  }

  const flagDefs = [
    ["locked", t.lock],
    ["waiting", t.waitingRoom],
    ["chatOff", t.chatOff],
    ["micLock", t.blockMics],
  ];

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className="modal-card room-edit-modal"
        role="dialog"
        aria-modal="true"
        onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}
      >
        <div className="modal-head">
          <div>
            <h3>{t.editRoom}</h3>
            <p className="modal-sub">{t.editRoomSub}</p>
          </div>
          <button type="button" className="ghost icon-sm" onClick={onClose} aria-label={t.cancel}>
            <X size={16} />
          </button>
        </div>
        {ready && (
          <form onSubmit={save} className="field" style={{ gap: 12 }}>
            <div className="field">
              <label className="field-label">{t.roomName}</label>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
            </div>
            <div className="field">
              <label className="field-label">{t.passcode}</label>
              <input
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder={t.optionalCode}
                maxLength={40}
              />
              <span className="field-hint">{t.passcodeHint}</span>
            </div>
            <div className="switches">
              {flagDefs.map(([key, label]) => (
                <label key={key} className="sw">
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={!!flags[key]}
                    onChange={(e) => setFlags((f) => ({ ...f, [key]: e.target.checked }))}
                  />
                  <i />
                </label>
              ))}
            </div>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="primary sm" disabled={saving || !name.trim()}>
                {t.save}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
