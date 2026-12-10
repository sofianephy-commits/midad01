import React, { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";

// Use Excalidraw's native text editor. Dispatching its normal input event keeps
// the canvas, undo history and room sync on the same text element as keyboard input.
export default function TextDictation({ boardRef, isRtl, pageId }) {
  const [editor, setEditor] = useState(null);
  const [position, setPosition] = useState(null);
  const [language, setLanguage] = useState(() => isRtl ? "ar-SA" : "en-US");
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState("");
  const toolbar = useRef(null);
  const active = useRef(null);
  const inserting = useRef(false);
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const supported = !!Recognition && window.isSecureContext;
  const labels = isRtl ? {
    start: "بدء الإملاء الصوتي", stop: "إيقاف الإملاء الصوتي", language: "لغة الإملاء",
    info: "قد يستخدم المتصفح خدمة عبر الإنترنت للتعرف على الكلام. يرى الطلاب النص أثناء الإملاء.",
    unsupported: "الإملاء غير متاح في هذا المتصفح. جرّب كروم أو اكتب بلوحة المفاتيح.",
    blocked: "اسمح للمتصفح باستخدام الميكروفون ثم أعد المحاولة.",
    noSpeech: "لم يُلتقط كلام. اضغط الميكروفون للمحاولة مرة أخرى.",
    failed: "توقف الإملاء. تحقق من الميكروفون والاتصال أو تابع الكتابة يدوياً.",
  } : {
    start: "Start dictation", stop: "Stop dictation", language: "Dictation language",
    info: "Your browser may process speech online. Students see the text as you dictate.",
    unsupported: "Dictation is unavailable in this browser. Try Chrome or type instead.",
    blocked: "Allow microphone access in your browser and try again.",
    noSpeech: "No speech detected. Press the microphone to try again.",
    failed: "Dictation stopped. Check your microphone and connection, or keep typing.",
  };

  const stop = (update = true) => {
    const session = active.current;
    active.current = null;
    if (session) {
      session.recognition.onresult = session.recognition.onerror = session.recognition.onend = null;
      // Keep the last displayed draft, and discard late results after stop.
      try { session.recognition.abort(); } catch { /* already ended */ }
    }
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

  useEffect(() => {
    stop();
    setNotice("");
    if (!editor) return;
    editor.classList.add("dictation-editor");
    const onManualInput = () => {
      // A teacher correction becomes the source of truth, never an interim result.
      if (!inserting.current && active.current) stop();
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
      const w = toolbar.current?.offsetWidth || 90;
      const h = toolbar.current?.offsetHeight || 34;
      const left = Math.max(6, Math.min(board.width - w - 6, box.left - board.left));
      const bottom = box.bottom - board.top + 7;
      const top = Math.max(6, Math.min(board.height - h - 6, bottom + h <= board.height ? bottom : box.top - board.top - h - 7));
      setPosition((old) => old?.left === left && old?.top === top ? old : { left, top });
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

  const toggle = () => {
    if (active.current) { stop(); return; }
    if (!supported || !editor?.isConnected) return;
    setNotice("");
    editor.focus({ preventScroll: true });
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    const prefix = editor.value.slice(0, start);
    const suffix = editor.value.slice(end);
    let recognition;
    try { recognition = new Recognition(); } catch { setNotice(labels.failed); return; }
    const current = { recognition };
    active.current = current;
    recognition.lang = language;
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.onresult = ({ results }) => {
      if (active.current !== current || !editor.isConnected) return;
      const speech = Array.from(results, (result) => result[0]?.transcript?.trim()).filter(Boolean).join(" ");
      if (!speech) return;
      const before = prefix && /[^\s]$/u.test(prefix) ? " " : "";
      const after = suffix && /^[^\s.,!?،؛؟:]/u.test(suffix) ? " " : "";
      const text = prefix + before + speech + after + suffix;
      if (editor.value === text) return;
      editor.value = text;
      const caret = prefix.length + before.length + speech.length;
      editor.setSelectionRange(caret, caret);
      inserting.current = true;
      try { editor.dispatchEvent(new Event("input", { bubbles: true })); }
      finally { inserting.current = false; }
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

  if (!editor || !position) return null;
  return (
    <div className="dictation-toolbar" ref={toolbar} style={position}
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
    </div>
  );
}
