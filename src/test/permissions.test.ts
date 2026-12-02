import { describe, expect, it } from "vitest";
import { assignableRoles, can, canManageMember, parsePerms, toolPerm } from "@/lib/permissions";

const open = { tools_enabled: true, chat_enabled: true, session_active: true };

describe("room permissions", () => {
  it("lets a participant use every tool by default and a viewer none", () => {
    expect(can("participant", {}, open, "draw")).toBe(true);
    expect(can("viewer", {}, open, "draw")).toBe(false);
    expect(can(null, {}, open, "draw")).toBe(false);
  });

  it("blocking one tool leaves the allowed tools working", () => {
    const perms = parsePerms({ text: false });
    expect(can("participant", perms, open, "text")).toBe(false);
    expect(can("participant", perms, open, "draw")).toBe(true);
    expect(can("participant", perms, open, "shapes")).toBe(true);
  });

  it("disabling all tools for a member or for everyone blocks drawing but not managers", () => {
    expect(can("participant", parsePerms({ tools: false }), open, "draw")).toBe(false);
    expect(can("participant", {}, { ...open, tools_enabled: false }, "draw")).toBe(false);
    expect(can("cohost", {}, { ...open, tools_enabled: false }, "draw")).toBe(true);
  });

  it("chat follows its own switch, also for viewers", () => {
    expect(can("viewer", {}, open, "chat")).toBe(true);
    expect(can("viewer", parsePerms({ chat: false }), open, "chat")).toBe(false);
    expect(can("participant", {}, { ...open, chat_enabled: false }, "chat")).toBe(false);
    expect(can("participant", parsePerms({ tools: false }), open, "chat")).toBe(true);
  });

  it("an ended session stops everyone except managers", () => {
    const ended = { ...open, session_active: false };
    expect(can("participant", {}, ended, "draw")).toBe(false);
    expect(can("participant", {}, ended, "chat")).toBe(false);
    expect(can("host", {}, ended, "draw")).toBe(true);
  });

  it("nobody manages themselves, an equal or a higher role", () => {
    expect(canManageMember("participant", "viewer", false)).toBe(false);
    expect(canManageMember("host", "participant", true)).toBe(false);
    expect(canManageMember("cohost", "cohost", false)).toBe(false);
    expect(canManageMember("cohost", "host", false)).toBe(false);
    expect(canManageMember("host", "owner", false)).toBe(false);
    expect(canManageMember("host", "cohost", false)).toBe(true);
    expect(canManageMember("owner", "host", false)).toBe(true);
  });

  it("a manager hands out only roles below their own, and never owner", () => {
    expect(assignableRoles("participant")).toEqual([]);
    expect(assignableRoles("cohost")).toEqual(["participant", "viewer"]);
    expect(assignableRoles("host")).toEqual(["cohost", "participant", "viewer"]);
    expect(assignableRoles("owner")).toEqual(["host", "cohost", "participant", "viewer"]);
  });

  it("ignores anything but an explicit false when reading saved permissions", () => {
    expect(parsePerms({ draw: "false", text: 0, chat: false, bogus: false })).toEqual({ chat: false });
    expect(parsePerms(null)).toEqual({});
  });

  it("maps tools to the permission they need", () => {
    expect(toolPerm("freedraw")).toBe("draw");
    expect(toolPerm("eraser")).toBe("erase");
    expect(toolPerm("rectangle")).toBe("shapes");
    expect(toolPerm("image")).toBe("files");
    expect(toolPerm("selection")).toBeNull();
    expect(toolPerm("laser")).toBeNull();
  });
});
