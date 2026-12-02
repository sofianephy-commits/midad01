import { queryOptions } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { MemberPerms } from "@/lib/permissions";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // matches the room-files bucket limit
export const MAX_PDF_PAGES = 30;
export const FILES_BUCKET = "room-files";
export const MAX_CHAT_HISTORY = 200; // messages loaded when the chat opens
export const MAX_MESSAGE_LENGTH = 2000; // matches the room_messages check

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
        .select(
          "id, name, owner_id, invite_token, is_locked, is_private, has_code, tools_enabled, chat_enabled, session_active, force_follow, presenter_id",
        )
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
        .select("user_id, role, status, perms, hand_raised_at, profiles(display_name)")
        .eq("room_id", roomId)
        .order("joined_at");
      if (error) throw error;
      return data;
    },
  });

export const messagesQuery = (roomId: string) =>
  queryOptions({
    queryKey: ["room-messages", roomId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("room_messages")
        .select("id, user_id, body, created_at, deleted_at, profiles(display_name)")
        .eq("room_id", roomId)
        .order("created_at", { ascending: false })
        .limit(MAX_CHAT_HISTORY);
      if (error) throw error;
      return data.reverse();
    },
  });

export const accessCodeQuery = (roomId: string) =>
  queryOptions({
    queryKey: ["room-access", roomId],
    queryFn: async () => {
      const { data, error } = await supabase.from("room_access").select("access_code").eq("room_id", roomId).maybeSingle();
      if (error) throw error;
      return data?.access_code ?? "";
    },
  });

export type RoomSettings = Partial<{
  is_locked: boolean;
  is_private: boolean;
  tools_enabled: boolean;
  chat_enabled: boolean;
  session_active: boolean;
  force_follow: boolean;
  reset_perms: boolean;
}>;

export async function setRoomSettings(roomId: string, settings: RoomSettings) {
  const { error } = await supabase.rpc("set_room_settings", { _room: roomId, _settings: settings });
  if (error) throw error;
}

export async function setRoomAccessCode(roomId: string, code: string) {
  const { error } = await supabase.rpc("set_room_access_code", { _room: roomId, _code: code });
  if (error) throw error;
}

export async function setMemberRole(roomId: string, userId: string, role: string) {
  const { error } = await supabase.rpc("set_member_role", { _room: roomId, _user: userId, _role: role });
  if (error) throw error;
}

export async function setMemberPerms(roomId: string, userId: string, perms: MemberPerms) {
  const { error } = await supabase.rpc("set_member_perms", { _room: roomId, _user: userId, _perms: perms });
  if (error) throw error;
}

export async function setMemberStatus(roomId: string, userId: string, status: "approved" | "removed" | "banned") {
  const { error } = await supabase.rpc("set_member_status", { _room: roomId, _user: userId, _status: status });
  if (error) throw error;
}

export async function setHand(roomId: string, userId: string, raised: boolean) {
  const { error } = await supabase.rpc("set_hand", { _room: roomId, _user: userId, _raised: raised });
  if (error) throw error;
}

export async function sendMessage(roomId: string, body: string) {
  const { error } = await supabase.rpc("send_message", { _room: roomId, _body: body });
  if (error) throw error;
}

export async function deleteMessage(id: string) {
  const { error } = await supabase.rpc("delete_message", { _id: id });
  if (error) throw error;
}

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
