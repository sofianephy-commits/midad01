// Midad notification system: styled toasts + confirm/prompt dialogs (replaces browser alert/confirm/prompt).
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Check, AlertCircle, Info } from "lucide-react";
import { useT } from "./i18n.jsx";

const Ctx = createContext(null);
export const useUI = () => useContext(Ctx);
let seq = 0;

function ToastIcon({ type }) {
  if (type === "success") return <Check size={14} strokeWidth={2.5} />;
  if (type === "error") return <AlertCircle size={14} strokeWidth={2.5} />;
  return <Info size={14} strokeWidth={2.5} />;
}

function Dialog({ d, onClose }) {
  const { t } = useT();
  const [val, setVal] = useState(d.def || "");
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const ok = () => onClose(d.kind === "prompt" ? val : true);
  const no = () => onClose(d.kind === "prompt" ? null : false);
  return (
    <div className="ui-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) no(); }}>
      <div
        className="ui-dialog"
        role="dialog"
        aria-modal="true"
        onKeyDown={(e) => {
          if (e.key === "Escape") no();
          if (e.key === "Enter" && e.target.tagName !== "BUTTON") {
            e.preventDefault();
            ok();
          }
        }}
      >
        <div className="ui-dialog-msg">{d.msg}</div>
        {d.kind === "prompt" && (
          <input ref={ref} value={val} onChange={(e) => setVal(e.target.value)} dir="auto" />
        )}
        <div className="ui-dialog-actions">
          <button type="button" onClick={no}>{t.cancel}</button>
          <button
            type="button"
            ref={d.kind === "confirm" ? ref : null}
            className={d.danger ? "primary danger-fill" : "primary"}
            onClick={ok}
          >
            {d.okText || t.ok}
          </button>
        </div>
      </div>
    </div>
  );
}

export function UIProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [dialog, setDialog] = useState(null);
  const dismiss = useCallback((id) => setToasts((l) => l.filter((x) => x.id !== id)), []);
  const toast = useCallback((msg, type = "info") => {
    if (!msg) return;
    const id = ++seq;
    setToasts((l) => [...l.filter((x) => x.msg !== msg).slice(-3), { id, msg, type }]);
    setTimeout(() => dismiss(id), type === "error" ? 5500 : 3800);
  }, [dismiss]);
  const ask = useCallback((kind, msg, opts = {}) => new Promise((resolve) => setDialog({ kind, msg, ...opts, resolve })), []);
  const api = useRef(null);
  api.current = {
    toast,
    confirm: (msg, o) => ask("confirm", msg, o),
    prompt: (msg, def, o) => ask("prompt", msg, { def, ...o }),
  };
  const value = useRef({
    toast: (...a) => api.current.toast(...a),
    confirm: (...a) => api.current.confirm(...a),
    prompt: (...a) => api.current.prompt(...a),
  }).current;

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="ui-toasts" aria-live="polite">
        {toasts.map((x) => (
          <div
            key={x.id}
            className={"ui-toast " + x.type}
            role={x.type === "error" ? "alert" : "status"}
            onClick={() => dismiss(x.id)}
          >
            <span className="ui-ico"><ToastIcon type={x.type} /></span>
            <span className="ui-msg">{x.msg}</span>
          </div>
        ))}
      </div>
      {dialog && <Dialog d={dialog} onClose={(v) => { const r = dialog.resolve; setDialog(null); r(v); }} />}
    </Ctx.Provider>
  );
}
