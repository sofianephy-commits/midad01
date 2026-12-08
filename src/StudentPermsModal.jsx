import React from "react";
import { X, Eye, PenTool, Ban } from "lucide-react";
import { useT } from "./i18n.jsx";
import { useUI } from "./ui.jsx";

const BOARD_KEYS = ["tools", "draw", "text", "shapes", "erase", "move", "upload", "editAll", "pages", "export"];
const MEDIA_KEYS = ["chat", "mic", "camera", "screen"];

const VIEW_ONLY_PRESET = {
  tools: false,
  draw: false,
  erase: false,
  text: false,
  shapes: false,
  upload: false,
  move: false,
  editAll: false,
  pages: false,
  export: false,
  mic: false,
  camera: false,
  screen: false,
  chat: true,
};

const DRAW_PRESET = {
  tools: true,
  draw: true,
  erase: true,
  text: true,
  shapes: true,
  move: true,
};

export default function StudentPermsModal({
  student,
  color,
  onPatchPerms,
  onBan,
  onClose,
}) {
  const { t } = useT();
  const ui = useUI();
  const p = student.perms || {};
  const canDraw = !!(p.tools && (p.draw || p.shapes || p.text || p.move || p.upload || p.erase));

  async function confirmBan() {
    if (await ui.confirm(t.confirmBanStudent, { danger: true, okText: t.ban })) {
      await onBan();
      onClose();
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className="modal-card wide"
        role="dialog"
        aria-modal="true"
        onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}
      >
        <div className="modal-head">
          <div className="row" style={{ gap: 12 }}>
            <div className="avatar-circle" style={{ background: color, width: 40, height: 40, fontSize: 16 }}>
              {(student.name || "?").slice(0, 1).toUpperCase()}
            </div>
            <div>
              <h3>{student.name}</h3>
              <p className="modal-sub">
                {t.accountRoles.student} · {t.studentPermsSub}
              </p>
            </div>
          </div>
          <button type="button" className="ghost icon-sm" onClick={onClose} aria-label={t.cancel}>
            <X size={16} />
          </button>
        </div>

        <div className="preset-row">
          <button
            type="button"
            className={"sm" + (!canDraw ? " primary" : "")}
            aria-pressed={!canDraw}
            onClick={() => onPatchPerms(VIEW_ONLY_PRESET)}
          >
            <Eye size={14} />
            <span>{t.presetViewOnly}</span>
          </button>
          <button
            type="button"
            className={"sm" + (canDraw ? " primary" : "")}
            aria-pressed={canDraw}
            onClick={() => onPatchPerms(DRAW_PRESET)}
          >
            <PenTool size={14} />
            <span>{t.presetCanDraw}</span>
          </button>
        </div>

        <div className="modal-section">
          <span className="modal-section-title">{t.permGroupBoard}</span>
          <div className="switches two-col">
            {BOARD_KEYS.map((k) => (
              <label key={k} className="sw">
                <span>{t.permNames[k]}</span>
                <input
                  type="checkbox"
                  checked={!!p[k]}
                  onChange={(e) => onPatchPerms({ [k]: e.target.checked })}
                />
                <i />
              </label>
            ))}
          </div>
        </div>

        <div className="modal-section">
          <span className="modal-section-title">{t.permGroupMedia}</span>
          <div className="switches two-col">
            {MEDIA_KEYS.map((k) => (
              <label key={k} className="sw">
                <span>{t.permNames[k]}</span>
                <input
                  type="checkbox"
                  checked={!!p[k]}
                  onChange={(e) => onPatchPerms({ [k]: e.target.checked })}
                />
                <i />
              </label>
            ))}
          </div>
        </div>

        <div className="modal-section">
          <div className="row-wrap" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="danger sm" onClick={confirmBan}>
              <Ban size={14} />
              <span>{t.ban}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
