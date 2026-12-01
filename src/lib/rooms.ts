import { queryOptions } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // matches the room-files bucket limit
export const MAX_PDF_PAGES = 30;
export const FILES_BUCKET = "room-files";

export type RoomPage = { id: string; name: string; position: number };

export const roomsQuery = () =>
  queryOptions({
    queryKey: ["rooms"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("rooms")
        .select("id, name, owner_id, invite_token, is_locked, created_at")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

export const roomQuery = (roomId: string) =>
  queryOptions({
    queryKey: ["room", roomId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("rooms")
        .select("id, name, owner_id, invite_token, is_locked")
        .eq("id", roomId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

export const membersQuery = (roomId: string) =>
  queryOptions({
    queryKey: ["room-members", roomId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("room_members")
        .select("user_id, role, status, profiles(display_name)")
        .eq("room_id", roomId)
        .eq("status", "approved")
        .order("joined_at");
      if (error) throw error;
      return data;
    },
  });

export const pagesQuery = (roomId: string) =>
  queryOptions({
    queryKey: ["room-pages", roomId],
    queryFn: async (): Promise<RoomPage[]> => {
      const { data, error } = await supabase
        .from("room_pages")
        .select("id, name, position")
        .eq("room_id", roomId)
        .is("deleted_at", null)
        .order("position")
        .order("created_at");
      if (error) throw error;
      return data;
    },
  });

export async function fetchPageElements(pageId: string): Promise<Json[]> {
  const out: Json[] = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    const { data, error } = await supabase
      .from("page_elements")
      .select("data")
      .eq("page_id", pageId)
      .order("element_id")
      .range(from, from + size - 1);
    if (error) throw error;
    for (const row of data) out.push(row.data);
    if (data.length < size) break;
  }
  return out;
}

export async function saveElements(pageId: string, elements: readonly unknown[]): Promise<void> {
  for (let i = 0; i < elements.length; i += 500) {
    const { error } = await supabase.rpc("save_elements", {
      _page_id: pageId,
      _elements: elements.slice(i, i + 500) as unknown as Json,
    });
    if (error) throw error;
  }
}

export async function createPage(roomId: string, userId: string, name: string, position: number) {
  const { data, error } = await supabase
    .from("room_pages")
    .insert({ room_id: roomId, name, position, created_by: userId })
    .select("id, name, position")
    .single();
  if (error) throw error;
  return data;
}

export async function deleteRoomWithFiles(roomId: string): Promise<void> {
  const { data: files } = await supabase.storage.from(FILES_BUCKET).list(roomId, { limit: 1000 });
  if (files && files.length > 0) {
    await supabase.storage.from(FILES_BUCKET).remove(files.map((f) => `${roomId}/${f.name}`));
  }
  const { error } = await supabase.from("rooms").delete().eq("id", roomId);
  if (error) throw error;
}

export async function copyInviteLink(token: string, okText: string, failText: string) {
  const link = `${window.location.origin}/join/${token}`;
  try {
    await navigator.clipboard.writeText(link);
    toast.success(okText);
  } catch {
    toast.message(failText, { description: link, duration: 15000 });
  }
}
