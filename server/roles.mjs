// Server-side role -> capability table. The WebSocket layer enforces this; the UI only mirrors it.
// Classroom roles: owner (Teacher) and participant (Student, view-only + chat by default).
export const ROLES = ["owner", "participant"];
export const ACCOUNT_ROLES = ["admin", "teacher", "trial", "student"];
export const canCreateRooms = (accountRole, isAdmin) => !!(isAdmin || accountRole === "teacher" || accountRole === "trial");
export const DRAW_KEYS = ["draw", "erase", "text", "shapes", "upload", "move"];
// Permission keys a teacher can toggle per student (overrides are stored per member as JSON).
export const PERM_KEYS = ["tools", "draw", "erase", "text", "shapes", "upload", "move", "editAll", "pages", "chat", "export", "mic", "camera", "screen"];

const ALL = Object.fromEntries(PERM_KEYS.map((k) => [k, true]));
// Students enter every room in view-only mode: everything disabled except chat.
export const STUDENT_BASE = {
  tools: false,
  draw: false,
  erase: false,
  text: false,
  shapes: false,
  upload: false,
  move: false,
  editAll: false,
  pages: false,
  chat: true,
  export: false,
  mic: false,
  camera: false,
  screen: false,
};

const DEFAULTS = {
  owner: { ...ALL, manage: true, deleteRoom: true },
  host: { ...ALL, manage: true },
  cohost: { ...ALL, manage: true },
  supervisor: { ...Object.fromEntries(PERM_KEYS.map((k) => [k, false])), chat: true, export: true, mic: true, supervise: true },
  participant: STUDENT_BASE,
  viewer: STUDENT_BASE,
};

// Effective permissions = role defaults + per-member overrides. Teachers/managers/supervisors cannot be restricted by overrides.
export function perms(role, overrides = {}) {
  const base = { ...(DEFAULTS[role] || STUDENT_BASE) };
  if (["owner", "host", "cohost", "supervisor"].includes(role)) return base;
  for (const k of PERM_KEYS) {
    if (typeof overrides[k] === "boolean") base[k] = overrides[k];
  }
  if (base.tools === false) {
    // If teacher explicitly enabled a specific drawing tool without turning tools off, turn tools on automatically.
    const anyDrawEnabled = DRAW_KEYS.some((k) => overrides[k] === true);
    if (anyDrawEnabled && overrides.tools !== false) {
      base.tools = true;
    } else {
      for (const k of DRAW_KEYS) base[k] = false;
    }
  }
  return base;
}

export const can = (role, cap, overrides) => !!perms(role, overrides)[cap];

export function canAssign(actorRole, targetRole, newRole) {
  if (!can(actorRole, "manage")) return false;
  if (targetRole === "owner" || newRole === "owner" || targetRole === "supervisor" || newRole === "supervisor") return false;
  return ROLES.includes(newRole) || newRole === "participant";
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
