import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type CursorEvent = {
  u: string;
  page: string;
  x: number;
  y: number;
  tool: "pointer" | "laser";
  button: "up" | "down";
};

/** The host's visible area in board coordinates, so each screen size can fit it. */
export type HostView = { u: string; page: string; cx: number; cy: number; w: number; h: number };

type Options = {
  roomId: string;
  userId: string;
  enabled: boolean;
  onCursor: (event: CursorEvent) => void;
  onLeave: (userId: string) => void;
  onView: (view: HostView) => void;
};

/**
 * Live room channels. Both are private: the server lets only approved members join,
 * and only room managers send on the host channel.
 */
export function useRoomLive({ roomId, userId, enabled, onCursor, onLeave, onView }: Options) {
  const [online, setOnline] = useState<ReadonlySet<string>>(new Set([userId]));
  const liveRef = useRef<RealtimeChannel | null>(null);
  const hostRef = useRef<RealtimeChannel | null>(null);
  const ready = useRef({ live: false, host: false });
  const handlers = useRef({ onCursor, onLeave, onView });
  handlers.current = { onCursor, onLeave, onView };

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let live: RealtimeChannel | null = null;
    let host: RealtimeChannel | null = null;

    void supabase.realtime.setAuth().then(() => {
      if (cancelled) return;
      live = supabase.channel(`room:${roomId}:live`, {
        config: { private: true, presence: { key: userId }, broadcast: { self: false } },
      });
      const channel = live;
      channel
        .on("presence", { event: "sync" }, () => {
          const next = new Set(Object.keys(channel.presenceState()));
          next.add(userId);
          setOnline((prev) => {
            for (const id of prev) if (!next.has(id)) handlers.current.onLeave(id);
            return next;
          });
        })
        .on("broadcast", { event: "cursor" }, ({ payload }) => {
          const event = payload as CursorEvent;
          if (event && typeof event.u === "string" && event.u !== userId) handlers.current.onCursor(event);
        })
        .subscribe((status) => {
          ready.current.live = status === "SUBSCRIBED";
          if (status === "SUBSCRIBED") void channel.track({ at: Date.now() });
        });
      liveRef.current = channel;

      host = supabase.channel(`room:${roomId}:host`, { config: { private: true, broadcast: { self: false } } });
      host
        .on("broadcast", { event: "view" }, ({ payload }) => {
          const view = payload as HostView;
          if (view && typeof view.u === "string" && view.u !== userId) handlers.current.onView(view);
        })
        .subscribe((status) => {
          ready.current.host = status === "SUBSCRIBED";
        });
      hostRef.current = host;
    });

    return () => {
      cancelled = true;
      ready.current = { live: false, host: false };
      liveRef.current = null;
      hostRef.current = null;
      if (live) void supabase.removeChannel(live);
      if (host) void supabase.removeChannel(host);
    };
  }, [roomId, userId, enabled]);

  const sendCursor = useCallback((event: CursorEvent) => {
    if (!ready.current.live) return;
    void liveRef.current?.send({ type: "broadcast", event: "cursor", payload: event });
  }, []);

  const sendView = useCallback((view: HostView) => {
    if (!ready.current.host) return;
    void hostRef.current?.send({ type: "broadcast", event: "view", payload: view });
  }, []);

  return { online, sendCursor, sendView };
}
