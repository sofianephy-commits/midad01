import React, { useState } from "react";
import { X, Copy, RefreshCw, Power, Clock, RotateCcw } from "lucide-react";
import { useT } from "./i18n.jsx";
import { useUI } from "./ui.jsx";

export default function RoomSettingsModal({ roomInfo, onPatch, onCopyInvite, onEndSession, onClose }) {
  const { t } = useT();
  const ui = useUI();
  const [name, setName] = useState(roomInfo?.name || "");
  const [passcode, setPasscode] = useState(roomInfo?.passcode || "");
  const [durationMin, setDurationMin] = useState(roomInfo?.sessionDurationMin || 60);
  const [warnMin, setWarnMin] = useState(roomInfo?.sessionWarnMin || 10);
  const [saving, setSaving] = useState(false);

  const inviteUrl = roomInfo?.inviteToken ? `${location.origin}/join/${roomInfo.inviteToken}` : "";

  async function saveGeneral(e) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await onPatch({ name: name.trim(), passcode: passcode.trim() || null });
      ui.toast(t.roomSaved, "success");
    } catch {
      ui.toast(t.err, "error");
    } finally {
      setSaving(false);
    }
  }

  async function rotateInvite() {
    try {
      await onPatch({ rotateInvite: true });
      ui.toast(t.inviteRotated, "success");
    } catch {
      ui.toast(t.err, "error");
    }
  }

  async function confirmEnd() {
    if (await ui.confirm(t.confirmEnd, { danger: true, okText: t.endSession })) {
      onEndSession();
      onClose();
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}
      >
        <div className="modal-head">
          <div>
            <h3>{t.roomSettings}</h3>
            <p className="modal-sub">{t.roomSettingsSub}</p>
          </div>
          <button type="button" className="ghost icon-sm" onClick={onClose} aria-label={t.cancel}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={saveGeneral} className="field" style={{ gap: 12 }}>
          <div className="field">
            <label className="field-label">{t.roomName}</label>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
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
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="submit" className="primary sm" disabled={saving || !name.trim()}>
              {t.save}
            </button>
          </div>
        </form>

        {inviteUrl && (
          <div className="modal-section">
            <span className="modal-section-title">{t.inviteLinkLabel}</span>
            <div className="row">
              <input value={inviteUrl} readOnly dir="ltr" style={{ fontSize: 12.5, fontFamily: "var(--font-mono)" }} />
              <button type="button" className="sm" onClick={onCopyInvite} title={t.copyInvite}>
                <Copy size={14} />
              </button>
              <button type="button" className="sm" onClick={rotateInvite} title={t.rotateInvite}>
                <RefreshCw size={14} />
              </button>
            </div>
          </div>
        )}

        <div className="modal-section">
          <span className="modal-section-title">{t.sessionControls}</span>
          <div className="switches">
            <label className="sw">
              <span>{t.lock}</span>
              <input
                type="checkbox"
                checked={!!roomInfo?.locked}
                onChange={(e) => onPatch({ locked: e.target.checked })}
              />
              <i />
            </label>
            <label className="sw">
              <span>{t.waitingRoom}</span>
              <input
                type="checkbox"
                checked={!!roomInfo?.waiting}
                onChange={(e) => onPatch({ waiting: e.target.checked })}
              />
              <i />
            </label>
            <label className="sw">
              <span>{t.chatOff}</span>
              <input
                type="checkbox"
                checked={!!roomInfo?.chatOff}
                onChange={(e) => onPatch({ chatOff: e.target.checked })}
              />
              <i />
            </label>
            <label className="sw">
              <span>{t.blockMics}</span>
              <input
                type="checkbox"
                checked={!!roomInfo?.micLock}
                onChange={(e) => onPatch({ micLock: e.target.checked })}
              />
              <i />
            </label>
          </div>
        </div>

        <div className="modal-section">
          <span className="modal-section-title">{t.sessionTimerLbl}</span>
          {roomInfo?.isTrialRoom ? (
            <div className="muted" style={{ fontSize: 12.5 }}>
              {t.trialBannerTitle} · {roomInfo.sessionDurationMin} {t.minutesShort}
              {roomInfo.maxStudents ? ` · ${t.trialStudentsCap}: ${roomInfo.maxStudents}` : ""}
            </div>
          ) : (
            <>
              <div className="row-wrap" style={{ alignItems: "center" }}>
                <input
                  type="number"
                  min={5}
                  max={600}
                  value={durationMin}
                  onChange={(e) => setDurationMin(e.target.value)}
                  style={{ width: 92 }}
                />
                <span className="muted">{t.minutesShort}</span>
                <button
                  type="button"
                  className="sm"
                  onClick={async () => {
                    await onPatch({ sessionDurationMin: Number(durationMin), sessionWarnMin: Number(warnMin) });
                    ui.toast(t.timerUpdated, "success");
                  }}
                >
                  <Clock size={13} />
                  <span>{t.save}</span>
                </button>
                <button
                  type="button"
                  className="sm"
                  onClick={async () => {
                    await onPatch({ extendMin: 15 });
                    setDurationMin((d) => Number(d) + 15);
                    ui.toast(t.timerUpdated, "success");
                  }}
                >
                  <span>{t.extend15}</span>
                </button>
                <button
                  type="button"
                  className="sm"
                  onClick={async () => {
                    await onPatch({ resetTimer: true });
                    ui.toast(t.timerUpdated, "success");
                  }}
                >
                  <RotateCcw size={13} />
                  <span>{t.resetTimer}</span>
                </button>
              </div>
              <div className="field" style={{ marginTop: 10 }}>
                <label className="field-label">{t.sessionWarnLbl}</label>
                <div className="row-wrap" style={{ alignItems: "center" }}>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={warnMin}
                    onChange={(e) => setWarnMin(e.target.value)}
                    style={{ width: 92 }}
                  />
                  <span className="muted">{t.minutesShort}</span>
                  <button
                    type="button"
                    className="sm"
                    onClick={async () => {
                      await onPatch({ sessionWarnMin: Number(warnMin) });
                      ui.toast(t.timerUpdated, "success");
                    }}
                  >
                    <Clock size={13} />
                    <span>{t.save}</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="modal-section">
          <span className="modal-section-title">{t.dangerZone}</span>
          <div className="row-wrap">
            <button type="button" className="danger sm" onClick={confirmEnd}>
              <Power size={14} />
              {t.endSession}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
