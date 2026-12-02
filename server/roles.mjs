// Server-side role -> capability table. The WebSocket layer enforces this; the UI only mirrors it.
export const ROLES = ["owner", "host", "cohost", "participant", "viewer"];
const CAPS = {
  owner:       { draw: 1, pages: 1, chat: 1, manage: 1, deleteRoom: 1 },
  host:        { draw: 1, pages: 1, chat: 1, manage: 1 },
  cohost:      { draw: 1, pages: 1, chat: 1, manage: 1 },
  participant: { draw: 1, chat: 1 },
  viewer:      {},
};
export const can = (role, cap) => !!(CAPS[role] && CAPS[role][cap]);
// Who may assign which role. Nobody can promote themselves or touch the owner.
export function canAssign(actorRole, targetRole, newRole) {
  if (!can(actorRole, "manage")) return false;
  if (targetRole === "owner" || newRole === "owner") return false;
  if (actorRole === "owner") return ROLES.includes(newRole);
  if (actorRole === "host") return ["cohost", "participant", "viewer"].includes(newRole) && targetRole !== "host";
  return ["participant", "viewer"].includes(newRole) && !["host", "cohost"].includes(targetRole);
}
