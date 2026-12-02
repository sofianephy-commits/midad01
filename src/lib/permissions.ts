// Room permissions. `can` mirrors the member_can database function and must stay identical to it;
// the server is the authority, this copy only decides what the interface offers.
export const PERM_KEYS = [
  "tools",
  "draw",
  "erase",
  "text",
  "shapes",
  "files",
  "modify",
  "edit_all",
  "pages",
  "chat",
  "export",
] as const;
export type PermKey = (typeof PERM_KEYS)[number];
export type MemberPerms = Partial<Record<PermKey, boolean>>;
export type RoomFlags = { tools_enabled: boolean; chat_enabled: boolean; session_active: boolean };

const RANK: Record<string, number> = { owner: 4, host: 3, cohost: 2, participant: 1, viewer: 1 };
export const ASSIGNABLE_ROLES = ["host", "cohost", "participant", "viewer"] as const;

export function roleRank(role: string | null | undefined): number {
  return role ? (RANK[role] ?? 0) : 0;
}

export function isManager(role: string | null | undefined): boolean {
  return roleRank(role) >= 2;
}

/** A missing key means allowed; only an explicit false denies. */
export function parsePerms(value: unknown): MemberPerms {
  const out: MemberPerms = {};
  if (!value || typeof value !== "object") return out;
  const record = value as Record<string, unknown>;
  for (const key of PERM_KEYS) if (record[key] === false) out[key] = false;
  return out;
}

export function can(role: string | null | undefined, perms: MemberPerms, room: RoomFlags, key: PermKey): boolean {
  if (!role) return false;
  if (isManager(role)) return true;
  if (!room.session_active || perms[key] === false) return false;
  if (key === "chat") return room.chat_enabled;
  return role === "participant" && room.tools_enabled && perms.tools !== false;
}

/** Managers act only on members ranked below them, never on themselves. */
export function canManageMember(actorRole: string | null | undefined, targetRole: string, isSelf: boolean): boolean {
  return !isSelf && isManager(actorRole) && roleRank(targetRole) < roleRank(actorRole);
}

export function assignableRoles(actorRole: string | null | undefined): string[] {
  if (!isManager(actorRole)) return [];
  return ASSIGNABLE_ROLES.filter((role) => RANK[role]! < roleRank(actorRole));
}

/** Which permission a drawing tool needs; null means the tool never changes the board. */
export function toolPerm(tool: string): PermKey | null {
  switch (tool) {
    case "selection":
    case "lasso":
    case "hand":
    case "laser":
      return null;
    case "freedraw":
      return "draw";
    case "eraser":
      return "erase";
    case "text":
      return "text";
    case "image":
      return "files";
    default:
      return "shapes";
  }
}
