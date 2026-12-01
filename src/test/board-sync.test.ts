import { describe, expect, it } from "vitest";
import { mergeRemote, roleCanEdit, safeNextPath, shouldApplyRemote } from "@/lib/board-sync";

describe("board conflict rule", () => {
  it("accepts a newer remote version and rejects an older one", () => {
    expect(shouldApplyRemote({ version: 2 }, { version: 3 })).toBe(true);
    expect(shouldApplyRemote({ version: 3 }, { version: 2 })).toBe(false);
  });

  it("on equal versions the lower nonce wins on every device", () => {
    expect(shouldApplyRemote({ version: 2, versionNonce: 9 }, { version: 2, versionNonce: 4 })).toBe(true);
    expect(shouldApplyRemote({ version: 2, versionNonce: 4 }, { version: 2, versionNonce: 9 })).toBe(false);
    expect(shouldApplyRemote({ version: 2, versionNonce: 4 }, { version: 2, versionNonce: 4 })).toBe(false);
  });

  it("replaying the same change does not duplicate or change anything", () => {
    const local = [{ id: "a", version: 2, versionNonce: 1, index: "a0" }];
    const result = mergeRemote(local, local);
    expect(result.changed).toBe(false);
    expect(result.elements).toHaveLength(1);
  });

  it("adds new remote elements in order and keeps an element being edited locally", () => {
    const local = [
      { id: "a", version: 1, index: "a0" },
      { id: "c", version: 1, index: "a2" },
    ];
    const remote = [
      { id: "b", version: 1, index: "a1" },
      { id: "a", version: 5, index: "a0" },
    ];
    const result = mergeRemote(local, remote, new Set(["a"]));
    expect(result.elements.map((e) => e.id)).toEqual(["a", "b", "c"]);
    expect(result.elements[0]?.version).toBe(1);
  });
});

describe("room roles", () => {
  it("viewers and non-members cannot edit; other roles can", () => {
    expect(roleCanEdit("viewer")).toBe(false);
    expect(roleCanEdit(null)).toBe(false);
    for (const role of ["owner", "host", "cohost", "participant"]) expect(roleCanEdit(role)).toBe(true);
  });
});

describe("return path after sign-in", () => {
  it("only allows paths inside the app", () => {
    expect(safeNextPath("/join/abc")).toBe("/join/abc");
    expect(safeNextPath("https://evil.example")).toBe("/rooms");
    expect(safeNextPath("//evil.example")).toBe("/rooms");
    expect(safeNextPath(undefined)).toBe("/rooms");
  });
});
