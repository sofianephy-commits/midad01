// Server-side role -> capability table. The WebSocket layer enforces this; the UI only mirrors it.
export const ROLES = ["owner", "host", "cohost", "participant", "viewer"];
// Permission keys a host can toggle per member (overrides are stored per member as JSON).
export const PERM_KEYS = ["tools", "draw", "erase", "text", "shapes", "upload", "move", "editAll", "pages", "chat", "export", "mic", "camera", "screen"];
const ALL = Object.fromEntries(PERM_KEYS.map((k) => [k, true]));
const BASE = { tools: true, draw: true, erase: true, text: true, shapes: true, upload: true, move: true, editAll: false, pages: false, chat: true, export: true, mic: true, camera: true, screen: false };
const DEFAULTS = {
  owner: { ...ALL, manage: true, deleteRoom: true },
  host: { ...ALL, manage: true },
  cohost: { ...ALL, manage: true },
  participant: BASE,
  viewer: { ...Object.fromEntries(PERM_KEYS.map((k) => [k, false])), chat: true, export: true, mic: false, camera: false, screen: false },
};
// Effective permissions = role defaults + per-member overrides. Managers cannot be restricted by overrides.
export function perms(role, overrides = {}) {
  const base = { ...(DEFAULTS[role] || {}) };
  if (["owner", "host", "cohost"].includes(role)) return base;
  if (role === "viewer") return base; // a viewer is view-only regardless of overrides
  for (const k of PERM_KEYS) if (typeof overrides[k] === "boolean") base[k] = overrides[k];
  if (base.tools === false) for (const k of ["draw", "erase", "text", "shapes", "upload", "move"]) base[k] = false;
  return base;
}
export const can = (role, cap, overrides) => !!perms(role, overrides)[cap];
export function canAssign(actorRole, targetRole, newRole) {
  if (!can(actorRole, "manage")) return false;
  if (targetRole === "owner" || newRole === "owner") return false;
  if (actorRole === "owner") return ROLES.includes(newRole);
  if (actorRole === "host") return ["cohost", "participant", "viewer"].includes(newRole) && targetRole !== "host";
  return ["participant", "viewer"].includes(newRole) && !["host", "cohost"].includes(targetRole);
}
// Decide whether `p` (effective perms) may apply incoming element `e` over existing `cur` (undefined = new).
// `ownerId` is the server-recorded creator of `cur`.
export function elementAllowed(p, e, cur, userId, ownerId) {
  const own = !cur || ownerId === userId;
  if (!own && !p.editAll) return "editAll";
  if (!cur) {
    const need = e.type === "freedraw" ? "draw" : e.type === "text" ? "text" : e.type === "image" ? "upload" : "shapes";
    return p[need] ? null : need;
  }
  if (e.isDeleted && !cur.isDeleted) return p.erase ? null : "erase";
  const moved = e.x !== cur.x || e.y !== cur.y || e.width !== cur.width || e.height !== cur.height || e.angle !== cur.angle;
  if (moved && !p.move) return "move";
  if (!moved && !p.tools && !p.text) return "tools";
  return null;
}
