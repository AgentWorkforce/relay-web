import type { Member, Role } from "./contracts";
import {
  assignableRoles,
  mayManage,
  mayResetPassword,
  ROLE_LABEL,
  roleSelectClass,
} from "./member-roles";
import { formatDate } from "./use-load";
import { Badge, Button } from "../shell/ui";

function initials(member: Member) {
  const source = (member.name || member.email).trim();
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

export function MemberList(props: {
  members: Member[];
  currentUserId: string;
  viewerRole: Role;
  canManage: boolean;
  /** This installation can create password reset links. */
  resetLinks: boolean;
  busy: boolean;
  onRole: (member: Member, role: Role) => void;
  onReset: (member: Member) => void;
  onRemove: (member: Member) => void;
}) {
  const { viewerRole, busy } = props;
  return (
    <ul
      className="flex flex-col divide-y divide-[var(--border-default)]"
      aria-label="Members"
    >
      {props.members.map((member) => {
        const isMe = member.userId === props.currentUserId;
        return (
          <li
            key={member.userId}
            className="flex flex-wrap items-center justify-between gap-3 py-3"
            data-testid={`member-${member.email}`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface-strong)] text-xs font-semibold"
              >
                {initials(member)}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {member.name || member.email || "Unknown user"}
                  {isMe && " (you)"}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {member.email}
                  {member.joinedAt ? ` • joined ${formatDate(member.joinedAt)}` : ""}
                </p>
              </div>
            </div>
            {props.canManage && mayManage(viewerRole, member.role) ? (
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <select
                  aria-label={`Role for ${member.email}`}
                  className={roleSelectClass}
                  value={member.role}
                  disabled={busy}
                  onChange={(event) => props.onRole(member, event.target.value as Role)}
                >
                  {assignableRoles(viewerRole).map((role) => (
                    <option key={role} value={role}>
                      {ROLE_LABEL[role]}
                    </option>
                  ))}
                </select>
                {/* Your own password is changed in Settings > Account. */}
                {!isMe && props.resetLinks && mayResetPassword(viewerRole, member.role) && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    title="Creates a link they open to choose a new password. Using it signs them out everywhere."
                    onClick={() => props.onReset(member)}
                  >
                    Reset password
                  </Button>
                )}
                {!isMe && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                    disabled={busy}
                    onClick={() => props.onRemove(member)}
                  >
                    Remove
                  </Button>
                )}
              </div>
            ) : (
              <Badge>{ROLE_LABEL[member.role]}</Badge>
            )}
          </li>
        );
      })}
    </ul>
  );
}
