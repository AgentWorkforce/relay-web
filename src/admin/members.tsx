// Hosted Cloud's OrganizationMembersCard + InviteMemberDialog
// (packages/web/app/dashboard/_components/organization-members-card.tsx),
// on the self-host invitations API. Differences from hosted: an `admin` role
// (owners and admins invite; only owners manage owners) and links that are
// shown once, so "Copy link" issues a fresh one. Without a mailer the invite
// is a link the inviter shares, optionally with a temporary password; that
// password is returned once and lives only in this component's state.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { AutomaticSharing } from "./automatic-sharing";
import { DirectoryGroups } from "./directory-groups";
import { adminApi, ApiError, SignedOut } from "./api";
import type {
  EmailDelivery,
  Invitation,
  Member,
  PasswordResetLink,
  Role,
  SignInMethods,
} from "./contracts";
import { formatDate, message, useLoad } from "./use-load";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "../shell/ui";

const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
  guest: "Guest",
};

const selectClass =
  "rounded-full border border-[var(--border-default)] bg-[var(--surface-soft)] px-3 py-1.5 text-xs text-foreground disabled:opacity-50";

function initials(member: { name?: string | null; email: string }) {
  const source = (member.name || member.email).trim();
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

/** Roles the viewer may hand out: only owners grant owner. */
function assignable(viewer: Role): Role[] {
  return viewer === "owner"
    ? ["guest", "member", "admin", "owner"]
    : ["guest", "member", "admin"];
}

/** Owners set a temporary password for anyone; admins only for members and guests. */
function maySetPassword(viewer: Role, target: Role): boolean {
  return viewer === "owner" || target === "member" || target === "guest";
}

type Copied = boolean | "unavailable";

/**
 * The result of the last invite or temporary-password action. It is held in
 * memory only: dismissing it, or the next action, discards the secret.
 */
type Notice = {
  /** Distinguishes notices so each starts with its own reveal/copy state. */
  id: number;
  /** The invite it is about; absent for a member's temporary password. */
  inviteId?: string;
  email: string;
  link?: {
    url: string;
    delivery: EmailDelivery;
    rotated: boolean;
    /** Set when the link was copied for the viewer. */
    copied: Copied;
  };
  /** `expiresAt` is absent only if the server omitted it. */
  password?: { value: string; expiresAt?: string; member: boolean };
};

/** A clipboard write that never settles counts as unavailable after this. */
const COPY_TIMEOUT_MS = 5_000;

async function copyText(value: string): Promise<boolean> {
  if (!navigator.clipboard?.writeText) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      navigator.clipboard.writeText(value).then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), COPY_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Hours as "3 days" when whole days, otherwise "36 hours". */
function formatHours(hours: number) {
  return hours % 24 === 0
    ? `${hours / 24} day${hours === 24 ? "" : "s"}`
    : `${hours} hour${hours === 1 ? "" : "s"}`;
}

/**
 * relay-control's default temporary-password lifetime
 * (TEMPORARY_PASSWORD_TTL_MS); it never outlives the invite.
 */
const TEMPORARY_PASSWORD_TTL_HOURS = 72;

/** The invite dialog cannot be closed while it waits, so it gives up after this. */
const INVITE_TIMEOUT_MS = 30_000;

function formatDateTime(value: string) {
  if (!Number.isFinite(Date.parse(value))) return "—";
  return new Date(value).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Without a working email, the link itself lets the person choose a password. */
const SETS_PASSWORD = " They open it and choose their own password; no email is needed.";

function noticeText(notice: Notice, passwordSetup: boolean): string {
  const link = notice.link;
  if (!link) return `Temporary password set for ${notice.email}.`;
  // With a temporary password the person signs in with that instead.
  const extra =
    passwordSetup && link.delivery !== "sent" && !notice.password ? SETS_PASSWORD : "";
  return linkText(notice, link) + extra;
}

function linkText(notice: Notice, link: NonNullable<Notice["link"]>): string {
  const also = notice.password ? " A temporary password was set too." : "";
  if (link.rotated && link.delivery === "skipped") {
    return link.copied === true
      ? `A new invite link for ${notice.email} was copied. Earlier links for this invite no longer work.`
      : `New invite link for ${notice.email}. Earlier links for this invite no longer work.`;
  }
  switch (link.delivery) {
    case "sent":
      return `Invitation emailed to ${notice.email}.${also}`;
    case "failed":
      return `Invite created, but the email could not be sent. Copy the link below and share it yourself.${also}`;
    case "not_configured":
      return (
        (link.copied === true
          ? `Invite link for ${notice.email} created and copied. Share it with them yourself.`
          : `Invite link for ${notice.email} created. Copy it below and share it with them yourself.`) +
        also
      );
    default:
      return `Invite created, but delivery could not be confirmed. Copy the link below and share it yourself.${also}`;
  }
}

/** A link to share is the normal result without a mailer; only a failed send warns. */
function noticeWarns(notice: Notice): boolean {
  const delivery = notice.link?.delivery;
  return (
    delivery !== undefined &&
    delivery !== "sent" &&
    delivery !== "not_configured" &&
    delivery !== "skipped"
  );
}

const PASSWORD_ERRORS: Record<string, string> = {
  reauthentication_required:
    "Sign in to the dashboard again to set a temporary password.",
  member_of_other_organizations:
    "This person also belongs to another organization on this installation, so only they can change their password.",
  signin_method_disabled:
    "Password sign-in is not enabled on this installation.",
  rate_limited: "Too many requests. Wait a moment and try again.",
  invitation_expired:
    "This invite has expired. Copy a new link to renew it, then set a temporary password.",
  invitation_accepted: "This invite was already accepted.",
  invitation_revoked: "This invite was canceled.",
  invitation_not_found: "This invite no longer exists.",
};

/**
 * Readable text for the temporary-password refusals. `forbidden` is only
 * mapped where the request was about a temporary password and nothing else.
 */
function passwordError(error: unknown, forbiddenIsRole = true): string {
  if (error instanceof ApiError) {
    if (error.code === "forbidden" && forbiddenIsRole)
      return "Only an owner can set a temporary password for an owner or admin.";
    const known = PASSWORD_ERRORS[error.code];
    if (known) return known;
  }
  return message(error);
}

export function MembersSection(props: {
  workspaceId?: string;
  organizationId: string;
  organizationName: string;
  currentUserId: string;
  viewerRole: Role;
  canManage: boolean;
  /** Membership changes can change the viewer's own role and permissions. */
  onChanged: () => void;
}) {
  const members = useLoad((signal) =>
    adminApi.members(props.organizationId, signal),
  );
  const canInvite = props.canManage;
  const invites = useLoad((signal) =>
    canInvite
      ? adminApi.invitations(props.organizationId, signal)
      : Promise.resolve([] as Invitation[]),
  );
  const methods = useLoad<SignInMethods | null>((signal) =>
    adminApi.signInMethods(signal).catch(() => null),
  );
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeId = useRef(0);
  const show = (next: Omit<Notice, "id">) =>
    setNotice({ ...next, id: ++noticeId.current });
  const [resetLink, setResetLink] = useState<(PasswordResetLink & { copied: Copied }) | null>(null);

  async function run(
    action: () => Promise<unknown>,
    changesViewer = false,
    describe: (error: unknown) => string = message,
  ) {
    setBusy(true);
    setFailure(null);
    // The next action discards any secret still on screen, even if it fails.
    setNotice(null);
    setResetLink(null);
    try {
      await action();
      members.reload();
      if (canInvite) invites.reload();
      if (changesViewer) props.onChanged();
    } catch (error) {
      setFailure(describe(error));
      // A refusal often means the rows are out of date (a role changed
      // elsewhere): refresh them so the buttons match what is allowed now.
      if (!(error instanceof SignedOut)) {
        members.reload();
        if (canInvite) invites.reload();
        // A 403 can mean the viewer's own role changed: refresh it too.
        if (error instanceof ApiError && error.status === 403) props.onChanged();
      }
    } finally {
      setBusy(false);
    }
  }

  function changeRole(member: Member, role: Role) {
    void run(
      () =>
        adminApi.putMember(props.organizationId, {
          email: member.email,
          name: member.name,
          role,
        }),
      true,
    );
  }

  function remove(member: Member) {
    if (
      !window.confirm(
        `Remove ${member.name || member.email} (${member.email}) from ${props.organizationName}?`,
      )
    )
      return;
    void run(() => adminApi.removeMember(props.organizationId, member.userId), true);
  }

  function newLink(invite: Invitation, send: boolean) {
    void run(async () => {
      const result = await adminApi.inviteLink(props.organizationId, invite.id, send);
      const copied = send ? false : await copyText(result.inviteUrl);
      show({
        inviteId: invite.id,
        email: invite.email,
        link: {
          url: result.inviteUrl,
          delivery: result.emailDelivery,
          copied: send ? false : copied ? true : "unavailable",
          rotated: true,
        },
      });
    });
  }

  function invitePassword(invite: Invitation) {
    void run(
      async () => {
        const result = await adminApi.inviteTemporaryPassword(
          props.organizationId,
          invite.id,
        );
        show({
          inviteId: invite.id,
          email: result.email,
          password: {
            value: result.temporaryPassword,
            expiresAt: result.expiresAt,
            member: false,
          },
        });
      },
      false,
      passwordError,
    );
  }

  function memberPassword(member: Member) {
    if (
      !window.confirm(
        `Set a temporary password for ${member.name || member.email} (${member.email})?\n\n` +
          "Their current password keeps working until they sign in with the temporary one. " +
          "Using it replaces their password, and they are asked to choose a new one.",
      )
    )
      return;
    void run(
      async () => {
        const result = await adminApi.memberTemporaryPassword(
          props.organizationId,
          member.userId,
        );
        show({
          email: result.email,
          password: {
            value: result.temporaryPassword,
            expiresAt: result.expiresAt,
            member: true,
          },
        });
      },
      false,
      passwordError,
    );
  }

  function createResetLink(member: Member) {
    void run(async () => {
      const link = await adminApi.passwordResetLink(props.organizationId, member.userId);
      const copied = await copyText(link.resetUrl);
      setResetLink({ ...link, copied: copied ? true : "unavailable" });
    });
  }

  function cancel(invite: Invitation) {
    void run(async () => {
      await adminApi.revokeInvite(props.organizationId, invite.id);
    });
  }

  /** An admin may not change, or remove, an owner. */
  const mayManage = (member: Member) =>
    props.canManage && (props.viewerRole === "owner" || member.role !== "owner");
  /** Owners for anyone; admins only for members and guests (relaycontrol's rule). */
  const mayResetPassword = (member: Member) =>
    props.canManage &&
    methods.data?.passwordResetLinks === true &&
    (props.viewerRole === "owner" || member.role === "member" || member.role === "guest");

  // Open invites only (the API lists those); an expired one can be renewed.
  const pending = (invites.data ?? []).filter(
    (invite) => invite.status === "pending" || invite.status === "expired",
  );
  const loadError = members.error ?? (canInvite ? invites.error : null);
  const temporaryPasswords = methods.data?.temporaryPasswords === true;

  return (
    <Card aria-labelledby="members-title">
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle id="members-title">Organization access</CardTitle>
            <CardDescription>
              Manage membership and roles in {props.organizationName}.
            </CardDescription>
            {!canInvite && (
              <p className="mt-2 text-sm text-muted-foreground">
                Only an owner or admin of {props.organizationName} can invite
                people — ask one to invite your teammates.
              </p>
            )}
          </div>
          {canInvite && (
            <Button
              onClick={() => {
                setNotice(null);
                setResetLink(null);
                setFailure(null);
                setDialogOpen(true);
              }}
              disabled={busy}
            >
              Invite member
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {(failure || loadError) && (
          <p
            role="alert"
            className="rounded-md border border-[var(--status-danger)] bg-[var(--status-danger-soft)] p-3 text-sm text-[var(--status-danger)]"
          >
            {failure ?? message(loadError)}
          </p>
        )}
        {notice && (
          <InviteNotice
            key={notice.id}
            notice={notice}
            passwordSetup={methods.data?.invitePasswordSetup === true}
            onDismiss={() => setNotice(null)}
          />
        )}
        {!members.data && !members.error && (
          <p className="text-sm text-muted-foreground" role="status">
            Loading members…
          </p>
        )}
        {members.data && members.data.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No active members found for this organization.
          </p>
        )}
        {resetLink && (
          <ResetLinkNotice
            key={resetLink.resetUrl}
            link={resetLink}
            onDismiss={() => setResetLink(null)}
          />
        )}
        {props.canManage && props.workspaceId && members.data && !members.error && (
          <>
            <DirectoryGroups key={props.workspaceId} workspaceId={props.workspaceId} members={members.data} />
            <AutomaticSharing key={`sharing-${props.workspaceId}`} workspaceId={props.workspaceId} isOwner={props.viewerRole === "owner"} />
          </>
        )}
        {members.data && members.data.length > 0 && (
          <ul
            className="flex flex-col divide-y divide-[var(--border-default)]"
            aria-label="Members"
          >
            {members.data.map((member) => {
              const isMe = member.userId === props.currentUserId;
              const manageable = mayManage(member);
              return (
                <li
                  key={member.userId}
                  className="flex flex-col gap-2 py-3"
                  data-testid={`member-${member.email}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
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
                    {manageable ? (
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <select
                          aria-label={`Role for ${member.email}`}
                          className={selectClass}
                          value={member.role}
                          disabled={busy}
                          onChange={(event) =>
                            changeRole(member, event.target.value as Role)
                          }
                        >
                          {assignable(props.viewerRole).map((item) => (
                            <option key={item} value={item}>
                              {ROLE_LABEL[item]}
                            </option>
                          ))}
                        </select>
                        {!isMe &&
                          temporaryPasswords &&
                          maySetPassword(props.viewerRole, member.role) && (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busy}
                              onClick={() => memberPassword(member)}
                            >
                              Set temporary password
                            </Button>
                          )}
                        {mayResetPassword(member) && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            title="Creates a single-use link the person opens to choose a new password. It expires in 30 minutes; using it signs them out everywhere."
                            onClick={() => createResetLink(member)}
                          >
                            Reset link
                          </Button>
                        )}
                        {!isMe && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                            disabled={busy}
                            onClick={() => remove(member)}
                          >
                            Remove
                          </Button>
                        )}
                      </div>
                    ) : (
                      <Badge>{ROLE_LABEL[member.role]}</Badge>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {canInvite && (
          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium">Pending invitations</p>
            {invites.data && pending.length === 0 && (
              <p className="text-sm text-muted-foreground">No pending invitations.</p>
            )}
            {pending.length > 0 && (
              <ul
                className="flex flex-col divide-y divide-[var(--border-default)]"
                aria-label="Pending invitations"
              >
                {pending.map((invite) => {
                  const manageable =
                    props.viewerRole === "owner" || invite.role !== "owner";
                  return (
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
                          {invite.status === "expired"
                            ? `expired ${formatDate(invite.expiresAt)}`
                            : `expires ${formatDate(invite.expiresAt)}`}
                        </p>
                      </div>
                      {manageable && (
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            title="Creates a fresh link; earlier links for this invite stop working."
                            onClick={() => newLink(invite, false)}
                          >
                            {notice?.inviteId === invite.id && notice.link?.copied === true
                              ? "Copied"
                              : "Copy link"}
                          </Button>
                          {methods.data?.inviteEmail && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              onClick={() => newLink(invite, true)}
                            >
                              Resend
                            </Button>
                          )}
                          {invite.status === "pending" &&
                            temporaryPasswords &&
                            maySetPassword(props.viewerRole, invite.role) && (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={busy}
                                title="Replaces any earlier temporary password for this invite."
                                onClick={() => invitePassword(invite)}
                              >
                                Set temporary password
                              </Button>
                            )}
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                            disabled={busy}
                            onClick={() => cancel(invite)}
                          >
                            Cancel
                          </Button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </CardContent>
      {dialogOpen && (
        <InviteMemberDialog
          organizationId={props.organizationId}
          organizationName={props.organizationName}
          viewerRole={props.viewerRole}
          methods={methods.data ?? null}
          onClose={() => setDialogOpen(false)}
          // A failure (a timeout above all) may still have created the invite.
          onFailed={() => invites.reload()}
          onInvited={(result, copied) => {
            setDialogOpen(false);
            setFailure(null);
            show({
              inviteId: result.invitation.id,
              email: result.invitation.email,
              link: {
                url: result.inviteUrl,
                delivery: result.emailDelivery,
                copied,
                rotated: false,
              },
              // Shown even without an expiry: it cannot be fetched again.
              password:
                result.temporaryPassword
                  ? {
                      value: result.temporaryPassword,
                      expiresAt: result.temporaryPasswordExpiresAt,
                      member: false,
                    }
                  : undefined,
            });
            invites.reload();
          }}
        />
      )}
    </Card>
  );
}

/** One value to pass on, with a copy button and a select-it-yourself fallback. */
function CopyRow(props: {
  label: string;
  /** "link" or "password": names the value in the fallback and the button. */
  noun: string;
  value: string;
  initial?: Copied;
}) {
  const [copied, setCopied] = useState<Copied>(props.initial ?? false);
  return (
    <div className="flex flex-col gap-2 rounded-md border border-[var(--border-default)] bg-[var(--surface-soft)] p-2">
      <p className="text-xs text-muted-foreground">{props.label}</p>
      {copied === "unavailable" && (
        <p className="text-xs text-muted-foreground">
          {`Clipboard unavailable — select and copy this ${props.noun}:`}
        </p>
      )}
      <code className="break-all font-mono text-xs">{props.value}</code>
      <div>
        <Button
          size="sm"
          onClick={async () =>
            setCopied((await copyText(props.value)) ? true : "unavailable")
          }
        >
          {copied === true ? "Copied" : `Copy ${props.noun}`}
        </Button>
      </div>
    </div>
  );
}

/**
 * A member's password reset link, shown once: the person opens it and
 * chooses their own password. Nothing is emailed.
 */
function ResetLinkNotice(props: {
  link: PasswordResetLink & { copied: Copied };
  onDismiss: () => void;
}) {
  const [copied, setCopied] = useState<Copied>(props.link.copied);
  return (
    <div
      role="status"
      className="flex flex-col gap-2 rounded-md border border-[var(--status-warning)] bg-[var(--status-warning-soft)] p-3 text-sm"
    >
      <div className="flex items-start justify-between gap-3">
        <p>
          {`Password reset link for ${props.link.email}${copied === true ? " copied" : ""}. Send it to them; they open it and choose a new password. It works once, expires in 30 minutes, and using it signs them out everywhere.`}
        </p>
        <Button variant="ghost" size="sm" onClick={props.onDismiss}>
          Done
        </Button>
      </div>
      <div className="flex flex-col gap-2 rounded-md border border-[var(--border-default)] bg-[var(--surface-soft)] p-2">
        <p className="text-xs text-muted-foreground">
          {copied === "unavailable"
            ? "Clipboard unavailable — select and copy this link:"
            : "Reset link (works once):"}
        </p>
        <code className="break-all font-mono text-xs">{props.link.resetUrl}</code>
        <div>
          <Button
            variant="outline"
            size="sm"
            onClick={async () => setCopied((await copyText(props.link.resetUrl)) ? true : "unavailable")}
          >
            {copied === true ? "Copied" : "Copy link"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function InviteNotice({
  notice,
  passwordSetup,
  onDismiss,
}: {
  notice: Notice;
  passwordSetup: boolean;
  onDismiss: () => void;
}) {
  const link = notice.link;
  const password = notice.password;
  // An emailed link is not shown again: it is a working credential until used.
  // Only a link the viewer asked to share (and so was copied) is shown anyway.
  const [revealed, setRevealed] = useState(
    link?.delivery !== "sent" || link.copied !== false,
  );
  return (
    <div
      role="status"
      className={
        noticeWarns(notice)
          ? "flex flex-col gap-2 rounded-md border border-[var(--status-warning)] bg-[var(--status-warning-soft)] p-3 text-sm"
          : "flex flex-col gap-2 rounded-md border border-[var(--status-success)] bg-[var(--status-success-soft)] p-3 text-sm"
      }
    >
      <div className="flex items-start justify-between gap-3">
        <p>{noticeText(notice, passwordSetup)}</p>
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          Done
        </Button>
      </div>
      {link && !revealed && (
        <div>
          <Button variant="outline" size="sm" onClick={() => setRevealed(true)}>
            Show link
          </Button>
        </div>
      )}
      {link && revealed && (
        <CopyRow
          label="Invite link (works once):"
          noun="link"
          value={link.url}
          initial={link.copied}
        />
      )}
      {password && (
        <>
          <CopyRow
            label={
              password.expiresAt
                ? `Temporary password (expires ${formatDateTime(password.expiresAt)}):`
                : "Temporary password:"
            }
            noun="password"
            value={password.value}
          />
          <p className="text-xs text-muted-foreground">
            This password won&apos;t be shown again — copy it now and pass it
            on yourself. It works once: {notice.email} will be asked to choose
            their own password when they first sign in with it.
            {password.member &&
              " Their current password keeps working until then."}
          </p>
          {!password.member && !link && (
            <p className="text-xs text-muted-foreground">
              An earlier invite link still works. &ldquo;Copy
              link&rdquo; creates a new one, and the old one stops working; the
              temporary password keeps working either way.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function InviteMemberDialog(props: {
  organizationId: string;
  organizationName: string;
  viewerRole: Role;
  methods: SignInMethods | null;
  onClose: () => void;
  /** The request failed; the invite may exist anyway. */
  onFailed: () => void;
  /** `copied`: whether the new link was put on the clipboard for the viewer. */
  onInvited: (
    result: Awaited<ReturnType<typeof adminApi.invite>>,
    copied: Copied,
  ) => void;
}) {
  const methods = props.methods;
  // Without a mailer (or while that is unknown) the result is a link to share.
  const emails = methods?.inviteEmail === true;
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");
  // null: the viewer has not chosen, so the default for this install applies.
  const [passwordChoice, setPasswordChoice] = useState<boolean | null>(null);
  const passwordOffered = methods?.temporaryPasswords === true;
  const passwordAllowed = maySetPassword(props.viewerRole, role);
  // With no mailer and no other way in, the invitee could not sign in at all.
  const passwordDefault =
    methods !== null &&
    !methods.inviteEmail &&
    !methods.oidc &&
    !methods.microsoft &&
    !methods.emailLink &&
    !methods.invitePasswordSetup &&
    !(methods.password && methods.passwordSelfService);
  const withPassword =
    passwordOffered && passwordAllowed && (passwordChoice ?? passwordDefault);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  // While a request is in flight the dialog stays open: its result (perhaps a
  // one-time password) must land here, not replace a later action's notice.
  const close = () => {
    if (!sending) props.onClose();
  };
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  // ConnectAgentDialog's focus handling: focus the email field, keep Tab
  // inside the dialog, Escape closes, and focus returns to the opener.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    input.current?.focus();
    // The modal is portalled beside the app. Hide and disable every background
    // sibling for screen readers, pointer input and programmatic focus.
    const background = [...document.body.children]
      .filter((element): element is HTMLElement => element instanceof HTMLElement && element !== overlayRef.current)
      .map((element) => ({
        element,
        hidden: element.getAttribute("aria-hidden"),
        inert: element.hasAttribute("inert"),
      }));
    for (const { element } of background) {
      element.setAttribute("aria-hidden", "true");
      element.setAttribute("inert", "");
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      const dialog = dialogRef.current;
      if (event.key !== "Tab" || !dialog) return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )];
      if (!focusable.length) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      for (const { element, hidden, inert } of background) {
        if (hidden === null) element.removeAttribute("aria-hidden");
        else element.setAttribute("aria-hidden", hidden);
        if (!inert) element.removeAttribute("inert");
      }
      previous?.focus?.();
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!email.trim()) return;
    setSending(true);
    setError(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), INVITE_TIMEOUT_MS);
    try {
      const result = await adminApi.invite(
        props.organizationId,
        {
          email: email.trim(),
          role,
          ...(withPassword ? { temporaryPassword: true as const } : {}),
        },
        controller.signal,
      );
      // An emailed link stays out of the clipboard; a link to share goes in.
      // A dialog that promised a link (sign-in methods unknown) keeps that
      // promise even if the server emailed it too.
      const copied: Copied =
        emails && result.emailDelivery === "sent"
          ? false
          : (await copyText(result.inviteUrl))
            ? true
            : "unavailable";
      props.onInvited(result, copied);
    } catch (failure) {
      setError(
        controller.signal.aborted
          ? "The server didn't answer in time. Check Pending invitations before trying again: the invite may have been created."
          : passwordError(failure, false) ||
              (emails ? "Failed to send invite" : "Failed to create invite"),
      );
      props.onFailed();
    } finally {
      clearTimeout(timer);
      setSending(false);
    }
  }

  const ssoName = methods?.oidc?.displayName ?? methods?.microsoft?.displayName;
  return createPortal(
    <div ref={overlayRef} className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close invite dialog"
        aria-hidden="true"
        tabIndex={-1}
        className="absolute inset-0 bg-[var(--overlay)] backdrop-blur-sm"
        onClick={close}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-title"
        aria-describedby="invite-description"
        className="relative w-full max-w-lg"
      >
      <Card>
        <CardHeader className="bg-[var(--surface-strong)]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <CardTitle id="invite-title">
                {emails ? "Invite members" : "Create an invite link"}
              </CardTitle>
              <CardDescription id="invite-description">
                {emails
                  ? `Invite people to ${props.organizationName} by email.`
                  : `Create a link that lets one person join ${props.organizationName}, and share it with them yourself.`}
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" disabled={sending} onClick={close}>
              Close
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-3 pt-4" onSubmit={submit}>
            <label className="flex flex-col gap-1 text-sm">
              Email
              <Input
                ref={input}
                type="email"
                required
                placeholder="colleague@example.com"
                className="rounded-full"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Role
              <select
                aria-label="Role"
                className={selectClass}
                value={role}
                onChange={(event) => setRole(event.target.value as Role)}
              >
                {assignable(props.viewerRole).map((item) => (
                  <option key={item} value={item}>
                    {ROLE_LABEL[item]}
                  </option>
                ))}
              </select>
            </label>
            {passwordOffered && (
              <div className="flex flex-col gap-1">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={withPassword}
                    disabled={!passwordAllowed}
                    aria-describedby="invite-password-hint"
                    onChange={(event) => setPasswordChoice(event.target.checked)}
                  />
                  Also set a temporary password
                </label>
                <p id="invite-password-hint" className="text-xs text-muted-foreground">
                  {passwordAllowed
                    ? "Shown to you once, to pass on with the link. They choose their own password when they first sign in."
                    : passwordDefault
                      ? "Only an owner can set a temporary password for an admin or owner. With no other way to sign in here, they won't be able to sign in until an owner sets a temporary password for this invite."
                      : "Only an owner can set a temporary password for an admin or owner."}
                </p>
                {withPassword && methods && (
                  <p className="text-xs text-muted-foreground">
                    {`The temporary password expires in ${formatHours(
                      Math.min(TEMPORARY_PASSWORD_TTL_HOURS, methods.inviteTtlHours),
                    )}.`}
                  </p>
                )}
              </div>
            )}
            {methods && (
              <p className="text-xs text-muted-foreground">
                {methods.inviteEmail
                  ? "We'll email the invite link. "
                  : "Email isn't configured here, so you'll copy the link and share it yourself. "}
                {ssoName
                  ? `They sign in with ${ssoName} using the invited email.`
                  : methods.emailLink
                    ? "They sign in with an emailed link sent to the invited address."
                    : withPassword
                      ? "They sign in with the invited email and the temporary password."
                      : methods.invitePasswordSetup
                        ? "They open the link and choose their own password."
                        : methods.password && methods.passwordSelfService
                          ? "They sign in with the invited email and a password they set up themselves."
                          : passwordOffered
                            ? "No other sign-in method is set up here, so without a temporary password they may not be able to sign in."
                            : "No sign-in method is configured yet; ask your operator to set up single sign-on."}
                {` The link works once and expires in ${formatHours(methods.inviteTtlHours)}.`}
              </p>
            )}
            {!methods && (
              <p className="text-xs text-muted-foreground">
                You&apos;ll get a link to copy and share. It works once.
              </p>
            )}
            {error && (
              <p role="alert" className="text-sm text-[var(--status-danger)]">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={sending || !email.trim()}>
              {emails
                ? sending
                  ? "Sending..."
                  : "Send invitation"
                : sending
                  ? "Creating…"
                  : "Create invite link"}
            </Button>
          </form>
        </CardContent>
      </Card>
      </div>
    </div>,
    document.body,
  );
}
