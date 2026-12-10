import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Mic, Square } from "lucide-react";

// Use Excalidraw's native text editor. Dispatching its normal input event keeps
// the canvas, undo history and room sync on the same text element as keyboard input.
//
// Dictated text is accumulated in doc.lines (logical lines) and rendered back
// into the editor on every result. Chrome silently resets its results list
// mid-session after pauses, so we never rebuild text from the result list
// itself: finals are appended to our own buffer, and the interim phrase is a
// display-only tail. Already-written text can never be deleted by the service.
export default function TextDictation({ boardRef, isRtl, pageId, onEditorOpen }) {
  const [editor, setEditor] = useState(null);
  const [panelSlot, setPanelSlot] = useState(null);
  const [position, setPosition] = useState(null);
  const [frameWidth, setFrameWidth] = useState(null);
  const [language, setLanguage] = useState(() => isRtl ? "ar-SA" : "en-US");
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState("");
  const toolbar = useRef(null);
  const active = useRef(null);
  const inserting = useRef(false);
  const doc = useRef({ lines: [], interim: "" });
  const frameW = useRef(null);
  const measurer = useRef(null);
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const supported = !!Recognition && window.isSecureContext;
  const labels = isRtl ? {
    start: "بدء الإملاء الصوتي", stop: "إيقاف الإملاء الصوتي", language: "لغة الإملاء",
    frame: "اسحب لتحديد عرض الإطار — يلتف النص داخله تلقائيا",
    info: "قد يستخدم المتصفح خدمة عبر الإنترنت للتعرف على الكلام. يرى الطلاب النص أثناء الإملاء.",
    unsupported: "الإملاء غير متاح في هذا المتصفح. جرّب كروم أو اكتب بلوحة المفاتيح.",
    blocked: "اسمح للمتصفح باستخدام الميكروفون ثم أعد المحاولة.",
    noSpeech: "لم يُلتقط كلام. اضغط الميكروفون للمحاولة مرة أخرى.",
    failed: "توقف الإملاء. تحقق من الميكروفون والاتصال أو تابع الكتابة يدوياً.",
  } : {
    start: "Start dictation", stop: "Stop dictation", language: "Dictation language",
    frame: "Drag to set the frame width - text wraps inside it",
    info: "Your browser may process speech online. Students see the text as you dictate.",
    unsupported: "Dictation is unavailable in this browser. Try Chrome or type instead.",
    blocked: "Allow microphone access in your browser and try again.",
    noSpeech: "No speech detected. Press the microphone to try again.",
    failed: "Dictation stopped. Check your microphone and connection, or keep typing.",
  };

  const joinWords = (a, b) => (!a ? b : !b ? a : a + " " + b);

  const wrapLine = (line, maxW, ctx) => {
    if (!line) return [""];
    const out = [];
    let cur = "";
    for (const w of line.split(" ")) {
      const cand = cur ? cur + " " + w : w;
      if (!cur || ctx.measureText(cand).width <= maxW) cur = cand;
      else { out.push(cur); cur = w; }
    }
    out.push(cur);
    return out;
  };

  // Render the logical document into the native editor, wrapping to the frame
  // width only once the teacher has chosen one by dragging.
  const rewrap = () => {
    if (!editor?.isConnected) return;
    const d = doc.current;
    const lines = d.lines.length ? [...d.lines] : [""];
    if (d.interim) lines[lines.length - 1] = joinWords(lines[lines.length - 1], d.interim);
    let text;
    const w = frameW.current;
    if (w) {
      if (!measurer.current) measurer.current = document.createElement("canvas").getContext("2d");
      const ctx = measurer.current;
      ctx.font = getComputedStyle(editor).font;
      const maxW = Math.max(50, w - 14);
      text = lines.flatMap((l) => wrapLine(l, maxW, ctx)).join("\n");
    } else {
      text = lines.join("\n");
    }
    if (editor.value === text) return;
    editor.value = text;
    editor.setSelectionRange(text.length, text.length);
    inserting.current = true;
    try { editor.dispatchEvent(new Event("input", { bubbles: true })); }
    finally { inserting.current = false; }
  };

  const stop = (update = true) => {
    const session = active.current;
    active.current = null;
    if (session) {
      session.recognition.onresult = session.recognition.onerror = session.recognition.onend = null;
      // Keep the last displayed draft, and discard late results after stop.
      try { session.recognition.abort(); } catch { /* already ended */ }
    }
    doc.current.interim = "";
    if (update) setListening(false);
  };

  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const container = board.querySelector(".excalidraw-textEditorContainer");
    if (!container) return;
    const read = () => setEditor(container.querySelector("textarea.excalidraw-wysiwyg"));
    const observer = new MutationObserver(read);
    observer.observe(container, { childList: true });
    read();
    return () => observer.disconnect();
  }, [boardRef]);

  // The dictation controls live in the text tool's side panel (colors, size,
  // etc.), never floating over the board. The slot is (re)created inside
  // Excalidraw's left panel whenever the text editor is open, because
  // Excalidraw rebuilds that panel DOM as selection changes.
  useEffect(() => {
    const board = boardRef.current;
    if (!board || !editor) { setPanelSlot(null); return; }
    let slot = null;
    const ensure = () => {
      const panel = board.querySelector(".App-menu__left");
      if (!panel) { setPanelSlot(null); return; }
      if (!slot || !slot.isConnected || slot.parentElement !== panel) {
        slot = document.createElement("div");
        slot.className = "dictation-panel";
        panel.appendChild(slot);
      }
      setPanelSlot(slot);
    };
    ensure();
    const observer = new MutationObserver(ensure);
    observer.observe(board, { childList: true, subtree: true });
    return () => { observer.disconnect(); slot?.remove(); setPanelSlot(null); };
  }, [boardRef, editor]);

  useEffect(() => {
    stop();
    setNotice("");
    doc.current = { lines: [], interim: "" };
    frameW.current = null;
    setFrameWidth(null);
    if (!editor) return;
    editor.classList.add("dictation-editor");
    onEditorOpen?.();
    const onManualInput = () => {
      // A teacher correction becomes the source of truth, never an interim result.
      if (!inserting.current && active.current) stop();
      if (!inserting.current && !active.current) doc.current = { lines: editor.value ? editor.value.split("\n") : [], interim: "" };
    };
    editor.addEventListener("input", onManualInput);
    const onBlur = (event) => {
      if (!toolbar.current?.contains(event.relatedTarget)) stop();
    };
    editor.addEventListener("blur", onBlur);
    const onVisibility = () => { if (document.hidden) stop(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onVisibility);
    let raf;
    const place = () => {
      if (!editor.isConnected || !boardRef.current) return;
      const box = editor.getBoundingClientRect();
      const board = boardRef.current.getBoundingClientRect();
      const fl = box.left - board.left - 3;
      const ft = box.top - board.top - 3;
      const fh = box.height + 6;
      const nw = box.width + 6;
      setPosition((old) =>
        old && old.fl === fl && old.ft === ft && old.fh === fh && old.nw === nw
          ? old
          : { fl, ft, fh, nw });
      raf = requestAnimationFrame(place);
    };
    place();
    return () => {
      stop(false);
      cancelAnimationFrame(raf);
      editor.classList.remove("dictation-editor");
      editor.removeEventListener("input", onManualInput);
      editor.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onVisibility);
    };
  }, [editor, pageId, boardRef]);

  const dragFrame = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startW = frameW.current ?? position?.nw ?? 280;
    let queued = false;
    const move = (ev) => {
      frameW.current = Math.max(90, startW + (ev.clientX - startX));
      setFrameWidth(frameW.current);
      if (!queued) {
        queued = true;
        requestAnimationFrame(() => { queued = false; rewrap(); });
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      rewrap();
      editor?.focus({ preventScroll: true });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const toggle = () => {
    if (active.current) { stop(); return; }
    if (!supported || !editor?.isConnected) return;
    setNotice("");
    editor.focus({ preventScroll: true });
    // Resume appends after whatever is already written; nothing is ever cleared.
    doc.current = { lines: editor.value ? editor.value.split("\n") : [], interim: "" };
    let recognition;
    try { recognition = new Recognition(); } catch { setNotice(labels.failed); return; }
    const current = { recognition };
    active.current = current;
    recognition.lang = language;
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.onresult = (event) => {
      if (active.current !== current || !editor.isConnected) return;
      const results = event.results || [];
      let interim = "";
      for (let i = event.resultIndex || 0; i < results.length; i++) {
        const res = results[i];
        const t = (res && res[0] && res[0].transcript ? res[0].transcript : "").trim();
        if (!t) continue;
        if (res.isFinal) {
          const d = doc.current;
          if (!d.lines.length) d.lines.push("");
          d.lines[d.lines.length - 1] = joinWords(d.lines[d.lines.length - 1], t);
        } else {
          interim = t;
        }
      }
      doc.current.interim = interim;
      rewrap();
    };
    recognition.onerror = ({ error }) => {
      if (active.current !== current) return;
      stop();
      setNotice(error === "not-allowed" || error === "service-not-allowed" ? labels.blocked : error === "no-speech" ? labels.noSpeech : labels.failed);
    };
    recognition.onend = () => {
      if (active.current !== current) return;
      active.current = null;
      setListening(false);
    };
    try { recognition.start(); setListening(true); }
    catch { stop(); setNotice(labels.failed); }
  };

  if (!editor) return null;
  return (
    <>
      {position && (
        <div
          className="dictation-frame"
          style={{ left: position.fl, top: position.ft, width: frameWidth ?? position.nw, height: position.fh }}
          aria-hidden="true"
        >
          <div
            className="dictation-frame-handle"
            title={labels.frame}
            onPointerDown={dragFrame}
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}
      {panelSlot && createPortal(
        <div className="dictation-toolbar" ref={toolbar}
          dir={isRtl ? "rtl" : "ltr"} onPointerDown={(event) => { event.preventDefault(); event.stopPropagation(); }}>
          <button type="button" aria-label={listening ? labels.stop : labels.start} aria-pressed={listening}
            title={supported ? labels.info : labels.unsupported} disabled={!supported} onClick={toggle}>
            {listening ? <Square size={14} fill="currentColor" /> : <Mic size={16} />}
          </button>
          <button type="button" aria-label={labels.language + ": " + (language === "ar-SA" ? "العربية" : "English")}
            title={labels.language} disabled={!supported || listening}
            onClick={() => { setLanguage((value) => value === "ar-SA" ? "en-US" : "ar-SA"); editor.focus({ preventScroll: true }); }}>
            {language === "ar-SA" ? "عربي" : "EN"}
          </button>
          {(notice || !supported) && <span className="dictation-notice" role="status">{notice || labels.unsupported}</span>}
        </div>,
        panelSlot
      )}
    </>
  );
}
