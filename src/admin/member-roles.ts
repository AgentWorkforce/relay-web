import type { Role } from "./contracts";

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
  guest: "Guest",
};

export const roleSelectClass =
  "rounded-full border border-[var(--border-default)] bg-[var(--surface-soft)] px-3 py-1.5 text-xs text-foreground disabled:opacity-50";

/** Roles the viewer may hand out: only owners grant owner. */
export function assignableRoles(viewer: Role): Role[] {
  return viewer === "owner"
    ? ["guest", "member", "admin", "owner"]
    : ["guest", "member", "admin"];
}

/** An admin may not change, remove or re-invite an owner. */
export function mayManage(viewer: Role, target: Role): boolean {
  return viewer === "owner" || target !== "owner";
}

/** Owners reset anyone's password; admins only a member's or guest's. */
export function mayResetPassword(viewer: Role, target: Role): boolean {
  return viewer === "owner" || target === "member" || target === "guest";
}
