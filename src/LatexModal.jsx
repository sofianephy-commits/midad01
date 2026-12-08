import React, { useEffect, useRef, useState } from "react";
import { X, Sigma } from "lucide-react";
import { latexToSvg } from "./tools.js";
import { useT } from "./i18n.jsx";

const QUICK_SYMBOLS = [
  { label: "a/b", tex: "\\frac{a}{b}" },
  { label: "√x", tex: "\\sqrt{x}" },
  { label: "x²", tex: "x^{2}" },
  { label: "x₀", tex: "x_{0}" },
  { label: "∫", tex: "\\int_{a}^{b} f(x)\\,dx" },
  { label: "∑", tex: "\\sum_{i=1}^{n} x_i" },
  { label: "lim", tex: "\\lim_{x \\to 0}" },
  { label: "F⃗", tex: "\\vec{F}" },
  { label: "d/dt", tex: "\\frac{d}{dt}" },
  { label: "∂/∂x", tex: "\\frac{\\partial}{\\partial x}" },
  { label: "Δ", tex: "\\Delta " },
  { label: "θ", tex: "\\theta " },
  { label: "π", tex: "\\pi " },
  { label: "Ω", tex: "\\Omega " },
  { label: "λ", tex: "\\lambda " },
  { label: "μ", tex: "\\mu " },
  { label: "±", tex: "\\pm " },
  { label: "×", tex: "\\times " },
  { label: "·", tex: "\\cdot " },
  { label: "≈", tex: "\\approx " },
  { label: "≤", tex: "\\le " },
  { label: "≥", tex: "\\ge " },
  { label: "⇒", tex: "\\Rightarrow " },
  { label: "[M]", tex: "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}" },
];

const SWATCHES_LIGHT = ["#0f172a", "#1d4ed8", "#dc2626", "#059669", "#d97706", "#7c3aed"];
const SWATCHES_DARK = ["#f8fafc", "#60a5fa", "#f87171", "#34d399", "#fbbf24", "#c084fc"];

export default function LatexModal({ onClose, onInsert }) {
  const { t, theme } = useT();
  const swatches = theme === "dark" ? SWATCHES_DARK : SWATCHES_LIGHT;
  const [tex, setTex] = useState("");
  const [color, setColor] = useState(swatches[0]);
  const [scale, setScale] = useState(1.25);
  const [preview, setPreview] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    let alive = true;
    const trimmed = tex.trim();
    if (!trimmed) {
      setPreview(null);
      setErr("");
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await latexToSvg(trimmed, { color, scale });
        if (alive) {
          setPreview(res);
          setErr("");
        }
      } catch {
        if (alive) {
          setPreview(null);
          setErr(t.latexBad);
        }
      }
    }, 180);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [tex, color, scale, t.latexBad]);

  function insertSnippet(snippet) {
    const el = inputRef.current;
    if (!el) {
      setTex((prev) => prev + snippet);
      return;
    }
    const start = el.selectionStart ?? tex.length;
    const end = el.selectionEnd ?? tex.length;
    const next = tex.slice(0, start) + snippet + tex.slice(end);
    setTex(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = tex.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      const res = await latexToSvg(trimmed, { color, scale });
      await onInsert(res);
      onClose();
    } catch {
      setErr(t.latexBad);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form
        className="modal-card wide"
        role="dialog"
        aria-modal="true"
        onSubmit={handleSubmit}
        onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}
      >
        <div className="modal-head">
          <div className="row">
            <Sigma size={18} />
            <h3>{t.latexTitle}</h3>
          </div>
          <button type="button" className="ghost icon-sm" onClick={onClose} aria-label={t.cancel}>
            <X size={16} />
          </button>
        </div>

        <div className="field">
          <span className="field-label">{t.latexQuick}</span>
          <div className="latex-quick-grid">
            {QUICK_SYMBOLS.map((s) => (
              <button
                type="button"
                key={s.label}
                className="latex-chip"
                onClick={() => insertSnippet(s.tex)}
                title={s.tex}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <textarea
            ref={inputRef}
            className="latex-textarea"
            value={tex}
            onChange={(e) => setTex(e.target.value)}
            placeholder={t.latexPlaceholder}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
          />
          {err && <div className="field-err">{err}</div>}
        </div>

        <div className="row-wrap" style={{ justifyContent: "space-between" }}>
          <div className="field">
            <span className="field-label">{t.latexColor}</span>
            <div className="swatch-row">
              {swatches.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={"swatch" + (color === c ? " on" : "")}
                  style={{ background: c }}
                  onClick={() => setColor(c)}
                  aria-label={c}
                />
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field-label">{t.latexSize}</span>
            <div className="row">
              {[
                { v: 0.95, l: t.sizeSm },
                { v: 1.25, l: t.sizeMd },
                { v: 1.7, l: t.sizeLg },
              ].map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  className={"sm" + (scale === opt.v ? " primary" : "")}
                  onClick={() => setScale(opt.v)}
                >
                  {opt.l}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="field">
          <span className="field-label">{t.latexPreview}</span>
          <div className={"latex-preview-box " + (theme === "dark" ? "dark-preview" : "light-preview")}>
            {preview ? (
              <img src={preview.dataURL} alt={tex} />
            ) : (
              <span className="muted">{err || t.latexPlaceholder}</span>
            )}
          </div>
        </div>

        <div className="modal-actions">
          <button type="button" onClick={onClose}>{t.cancel}</button>
          <button type="submit" className="primary" disabled={!preview || busy}>
            {t.latexInsert}
          </button>
        </div>
      </form>
    </div>
  );
}
