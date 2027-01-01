import type { Invitation, Role } from "./contracts";
import { mayManage, ROLE_LABEL } from "./member-roles";
import { formatDate } from "./use-load";
import { Button } from "../shell/ui";

export function PendingInvitations(props: {
  /** Null until loaded. */
  invitations: Invitation[] | null;
  viewerRole: Role;
  /** This installation emails invites. */
  emails: boolean;
  busy: boolean;
  onCopyLink: (invite: Invitation) => void;
  onResend: (invite: Invitation) => void;
  onCancel: (invite: Invitation) => void;
}) {
  const { busy } = props;
  // An expired invite can still be renewed with a fresh link.
  const open = props.invitations?.filter(
    (invite) => invite.status === "pending" || invite.status === "expired",
  );
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm font-medium">Pending invitations</p>
      {open?.length === 0 && (
        <p className="text-sm text-muted-foreground">No pending invitations.</p>
      )}
      {open && open.length > 0 && (
        <ul
          className="flex flex-col divide-y divide-[var(--border-default)]"
          aria-label="Pending invitations"
        >
          {open.map((invite) => (
            <li
              key={invite.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
              data-testid={`invite-${invite.email}`}
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{invite.email}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {ROLE_LABEL[invite.role].toLowerCase()} • invited by{" "}
                  {invite.invitedBy?.name || invite.invitedBy?.email || "an administrator"} •{" "}
                  {invite.status === "expired" ? "expired" : "expires"}{" "}
                  {formatDate(invite.expiresAt)}
                </p>
              </div>
              {mayManage(props.viewerRole, invite.role) && (
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    title="Creates a fresh link; earlier links for this invite stop working."
                    onClick={() => props.onCopyLink(invite)}
                  >
                    Copy link
                  </Button>
                  {props.emails && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => props.onResend(invite)}
                    >
                      Resend
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                    disabled={busy}
                    onClick={() => props.onCancel(invite)}
                  >
                    Cancel
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
