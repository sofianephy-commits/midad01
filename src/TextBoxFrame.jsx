import React, { useEffect, useRef, useState } from "react";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";

// Word-style text box frame. When the teacher clicks a committed text element,
// Excalidraw's native selection (square handles + rotate circle) is immediately
// suppressed and replaced by this overlay: a continuous thin border with eight
// CIRCULAR handles (4 corners + 4 edge midpoints), nothing else. Dragging an
// edge or corner resizes the box; the text wraps at the new width exactly like
// a Word text box. Dragging the border moves the box; clicking inside the
// frame reopens text editing (Word behavior: first click selects the box, the
// next click places the caret); Delete/Backspace removes the element; Escape
// or clicking elsewhere closes the frame.

const CURSORS = {
  nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize",
  n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize",
};
const FONT_NAMES = {
  1: "Virgil", 2: "Helvetica", 3: "Cascadia", 5: "Excalifont",
  6: "Nunito", 7: "Lilita One", 8: "Comic Shanns", 9: "Liberation Sans",
};
const MIN_WIDTH = 40;

const wrapLine = (line, maxW, ctx) => {
  if (!line) return [""];
  const out = [];
  let cur = "";
  const pushCharWise = (word) => {
    for (const ch of word) {
      if (cur && ctx.measureText(cur + ch).width > maxW) { out.push(cur); cur = ch; }
      else cur += ch;
    }
  };
  for (const w of line.split(" ")) {
    if (cur && ctx.measureText(cur + " " + w).width > maxW) {
      out.push(cur);
      cur = "";
      pushCharWise(w);
    } else {
      cur = cur ? cur + " " + w : w;
    }
  }
  out.push(cur);
  return out;
};

export default function TextBoxFrame({ boardRef, api, pageId }) {
  const [selId, setSelId] = useState(null);
  const [rect, setRect] = useState(null);
  const selRef = useRef(null);
  const dragRef = useRef(null);
  const measurer = useRef(null);
  const suppressHijack = useRef(null);

  const getElement = (id) =>
    api?.getSceneElements().find((e) => e.id === id && !e.isDeleted) || null;

  const applyUpdate = (id, patch) => {
    const elements = api.getSceneElements();
    const upd = elements.map((e) =>
      e.id === id
        ? { ...e, ...patch, version: e.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now() }
        : e);
    api.updateScene({ elements: upd, captureUpdate: CaptureUpdateAction.NEVER });
  };

  // Rewrap the text source at a new box width, Word-style, and refit height
  // to the wrapped content (height handles can still make the box taller).
  const rewrapPatch = (el, newWidth, draggedHeight) => {
    if (!measurer.current) measurer.current = document.createElement("canvas").getContext("2d");
    const ctx = measurer.current;
    ctx.font = `${el.fontSize}px ${FONT_NAMES[el.fontFamily] || "Excalifont"}, Segoe UI Emoji`;
    const maxW = Math.max(20, newWidth);
    const lines = (el.originalText || el.text).split("\n").flatMap((l) => wrapLine(l, maxW, ctx));
    const contentH = lines.length * el.fontSize * (el.lineHeight || 1.25);
    return {
      width: newWidth,
      text: lines.join("\n"),
      height: draggedHeight != null ? Math.max(draggedHeight, contentH) : contentH,
      // A manually sized box must opt out of Excalidraw's auto-fit, otherwise
      // its font-metrics refresh re-measures originalText and silently
      // restores the original single-line width.
      autoResize: false,
    };
  };

  const clear = () => { selRef.current = null; setSelId(null); setRect(null); };

  // Hijack native single-text selection and keep the overlay glued to the
  // element through pan/zoom and remote updates.
  useEffect(() => {
    if (!api || !boardRef.current) return;
    let raf;
    const poll = () => {
      raf = requestAnimationFrame(poll);
      const st = api.getAppState();
      if (st.editingElement) {
        suppressHijack.current = null;
        if (selRef.current) clear();
        return;
      }
      const ids = Object.entries(st.selectedElementIds || {}).filter(([, v]) => v).map(([k]) => k);
      if (ids.length === 1) {
        const el = getElement(ids[0]);
        if (el && el.type === "text" && suppressHijack.current !== el.id) {
          if (selRef.current !== el.id) { selRef.current = el.id; setSelId(el.id); }
          api.updateScene({ appState: { selectedElementIds: {} }, captureUpdate: CaptureUpdateAction.NEVER });
        }
      }
      const id = selRef.current;
      if (!id) return;
      const el = getElement(id);
      const canvas = boardRef.current?.querySelector("canvas.interactive");
      if (!el || !canvas) { clear(); return; }
      const zoom = st.zoom?.value || 1;
      const cb = canvas.getBoundingClientRect();
      const bb = boardRef.current.getBoundingClientRect();
      const next = {
        left: cb.left - bb.left + (el.x + st.scrollX) * zoom,
        top: cb.top - bb.top + (el.y + st.scrollY) * zoom,
        width: el.width * zoom,
        height: el.height * zoom,
        zoom,
      };
      setRect((old) =>
        old && Math.abs(old.left - next.left) < 0.5 && Math.abs(old.top - next.top) < 0.5 &&
          Math.abs(old.width - next.width) < 0.5 && Math.abs(old.height - next.height) < 0.5
          ? old : next);
    };
    raf = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(raf);
  }, [api, boardRef]);

  // Clicking anywhere outside the selected text closes the frame; Escape too.
  useEffect(() => {
    if (!selId) return;
    const board = boardRef.current;
    const onDown = (event) => {
      if (event.target.closest?.(".textbox-frame")) return;
      const el = getElement(selId);
      const canvas = board?.querySelector("canvas.interactive");
      if (!el || !canvas) { clear(); return; }
      const st = api.getAppState();
      const zoom = st.zoom?.value || 1;
      const cb = canvas.getBoundingClientRect();
      const sx = (event.clientX - cb.left) / zoom - st.scrollX;
      const sy = (event.clientY - cb.top) / zoom - st.scrollY;
      const pad = 6 / zoom;
      if (sx < el.x - pad || sx > el.x + el.width + pad || sy < el.y - pad || sy > el.y + el.height + pad) clear();
    };
    const onKey = (event) => {
      if (event.key === "Escape") { clear(); return; }
      const tgt = event.target;
      const typingElsewhere = tgt && (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.isContentEditable);
      if ((event.key === "Delete" || event.key === "Backspace") && !typingElsewhere && !api.getAppState().editingElement) {
        event.preventDefault();
        const id = selRef.current;
        clear();
        // Tombstone (not removal) so the version diff syncs the deletion.
        api.updateScene({
          elements: api.getSceneElements().map((e) =>
            e.id === id
              ? { ...e, isDeleted: true, version: e.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now() }
              : e),
          captureUpdate: CaptureUpdateAction.NEVER,
        });
      }
    };
    board?.addEventListener("pointerdown", onDown, true);
    // Capture phase: Excalidraw stops propagation on keys it handles (e.g.
    // Delete with an empty native selection), so bubble listeners miss them.
    window.addEventListener("keydown", onKey, true);
    return () => {
      board?.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [selId, api, boardRef]);

  useEffect(() => { clear(); }, [pageId]);

  // Re-entering edit mode: Excalidraw's double-click handler only edits a
  // SELECTED text element, and this overlay suppresses the native selection,
  // so a click inside the frame re-selects the element and replays a
  // double-click at the same spot once React has committed the state.
  const openEditor = (clientX, clientY) => {
    const el = getElement(selRef.current);
    if (!el) return;
    selRef.current = null;
    setSelId(null);
    setRect(null);
    // Let the replayed double-click land before the poll hijacks this
    // selection again; the flag self-clears if the editor does not open.
    suppressHijack.current = el.id;
    api.updateScene({ appState: { selectedElementIds: { [el.id]: true } }, captureUpdate: CaptureUpdateAction.NEVER });
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const canvas = boardRef.current?.querySelector("canvas.interactive");
        canvas?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX, clientY, view: window }));
        setTimeout(() => { if (suppressHijack.current === el.id) suppressHijack.current = null; }, 600);
      }));
  };

  if (!selId || !rect) return null;

  const toSceneDelta = (dx, dy) => ({ dx: dx / rect.zoom, dy: dy / rect.zoom });

  const startResize = (handle) => (event) => {
    event.preventDefault();
    event.stopPropagation();
    const el = getElement(selId);
    if (!el) return;
    const start = { px: event.clientX, py: event.clientY, x: el.x, y: el.y, width: el.width, height: el.height };
    dragRef.current = { handle, start };
    let queued = false;
    const move = (ev) => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        const d = dragRef.current;
        const cur = getElement(selId);
        if (!d || !cur) return;
        const { dx, dy } = toSceneDelta(ev.clientX - d.start.px, ev.clientY - d.start.py);
        let { x, y, width, height } = d.start;
        const h = d.handle;
        if (h.includes("e")) width = Math.max(MIN_WIDTH, d.start.width + dx);
        if (h.includes("w")) { width = Math.max(MIN_WIDTH, d.start.width - dx); x = d.start.x + d.start.width - width; }
        if (h.includes("s")) height = d.start.height + dy;
        if (h.includes("n")) { height = d.start.height - dy; }
        const heightDragged = h.includes("n") || h.includes("s");
        const patch = rewrapPatch(cur, width, heightDragged ? height : null);
        patch.x = x;
        // Anchor: dragging s keeps top edge; dragging n moves the box so its
        // bottom edge follows the pointer while the text stays inside.
        patch.y = h.includes("n") ? d.start.y + (d.start.height - patch.height) : y;
        applyUpdate(selId, patch);
      });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      dragRef.current = null;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const startMove = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const el = getElement(selId);
    if (!el) return;
    const start = { px: event.clientX, py: event.clientY, x: el.x, y: el.y };
    let queued = false;
    const move = (ev) => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        const { dx, dy } = toSceneDelta(ev.clientX - start.px, ev.clientY - start.py);
        applyUpdate(selId, { x: start.x + dx, y: start.y + dy });
      });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const handles = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  const pos = {
    nw: { left: 0, top: 0 }, n: { left: "50%", top: 0 }, ne: { left: "100%", top: 0 },
    e: { left: "100%", top: "50%" }, se: { left: "100%", top: "100%" }, s: { left: "50%", top: "100%" },
    sw: { left: 0, top: "100%" }, w: { left: 0, top: "50%" },
  };

  return (
    <div
      className="textbox-frame"
      style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
    >
      <div className="textbox-frame-border" />
      {/* Click inside the box places the caret for editing, like Word. */}
      <div className="textbox-frame-mid" onClick={(e) => { e.stopPropagation(); openEditor(e.clientX, e.clientY); }} />
      <div className="textbox-frame-strip" style={{ left: 0, right: 0, top: -4, height: 9 }} onPointerDown={startMove} />
      <div className="textbox-frame-strip" style={{ left: 0, right: 0, bottom: -4, height: 9 }} onPointerDown={startMove} />
      <div className="textbox-frame-strip" style={{ top: 0, bottom: 0, left: -4, width: 9 }} onPointerDown={startMove} />
      <div className="textbox-frame-strip" style={{ top: 0, bottom: 0, right: -4, width: 9 }} onPointerDown={startMove} />
      {handles.map((h) => (
        <div
          key={h}
          data-handle={h}
          className="textbox-frame-handle"
          style={{ ...pos[h], cursor: CURSORS[h] }}
          onPointerDown={startResize(h)}
        />
      ))}
    </div>
  );
}
