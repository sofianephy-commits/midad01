// Conflict rule shared with the save_elements database function:
// the higher version wins; on equal versions the lower versionNonce wins.
export type Versioned = {
  id: string;
  version: number;
  versionNonce?: number;
  index?: string | null;
};

export function shouldApplyRemote(
  local: Pick<Versioned, "version" | "versionNonce"> | undefined,
  remote: Pick<Versioned, "version" | "versionNonce">,
): boolean {
  if (!local) return true;
  if (remote.version > local.version) return true;
  if (remote.version < local.version) return false;
  return (remote.versionNonce ?? 0) < (local.versionNonce ?? 0);
}

/**
 * Merges remote elements into the local list. Elements in `busy` (being drawn,
 * typed or dragged locally right now) are never replaced.
 */
export function mergeRemote<T extends Versioned>(
  local: readonly T[],
  remote: readonly T[],
  busy: ReadonlySet<string> = new Set(),
): { elements: T[]; changed: boolean } {
  const byId = new Map<string, T>();
  for (const el of local) byId.set(el.id, el);
  let changed = false;
  for (const el of remote) {
    if (busy.has(el.id)) continue;
    if (shouldApplyRemote(byId.get(el.id), el)) {
      byId.set(el.id, el);
      changed = true;
    }
  }
  if (!changed) return { elements: [...local], changed: false };
  const elements = [...byId.values()];
  elements.sort((a, b) => {
    if (!a.index || !b.index || a.index === b.index) return 0;
    return a.index < b.index ? -1 : 1;
  });
  return { elements, changed: true };
}

export const EDIT_ROLES = ["owner", "host", "cohost", "participant"] as const;

export function roleCanEdit(role: string | null | undefined): boolean {
  return role != null && (EDIT_ROLES as readonly string[]).includes(role);
}

export function safeNextPath(value: unknown, fallback = "/rooms"): string {
  if (typeof value !== "string") return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  return value;
}
