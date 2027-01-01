// Settings > Members: who is in the organization, and letting people in.
// Whoever manages access only ever handles a link, never a password: an invite
// link to join, or a reset link to choose a new password. Each is shown once
// and kept only in this component's state.
import { useRef, useState } from "react";
import { adminApi, ApiError, SignedOut } from "./api";
import { AutomaticSharing } from "./automatic-sharing";
import type { Invitation, InvitationLink, Member, Role, SignInMethods } from "./contracts";
import { DirectoryGroups } from "./directory-groups";
import { InviteDialog } from "./invite-dialog";
import { inviteError, resetLinkError } from "./member-errors";
import { MemberList } from "./member-list";
import { OneTimeLinkNotice, type OneTimeLink } from "./one-time-link-notice";
import { PendingInvitations } from "./pending-invitations";
import { message, useLoad } from "./use-load";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../shell/ui";

/** An emailed link stays hidden; one the viewer was to pass on never does. */
function inviteLink(result: InvitationLink, expectEmail: boolean): OneTimeLink {
  const { emailDelivery } = result;
  return {
    kind: "invite",
    email: result.invitation.email,
    url: result.inviteUrl,
    expiresAt: result.invitation.expiresAt,
    emailed: emailDelivery === "sent" || emailDelivery === "failed" ? emailDelivery : "none",
    share: !(expectEmail && emailDelivery === "sent"),
  };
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
  const { organizationId, organizationName, viewerRole, canManage } = props;
  const members = useLoad((signal) => adminApi.members(organizationId, signal));
  const invites = useLoad((signal) =>
    canManage
      ? adminApi.invitations(organizationId, signal)
      : Promise.resolve([] as Invitation[]),
  );
  const methods = useLoad<SignInMethods | null>((signal) =>
    adminApi.signInMethods(signal).catch(() => null),
  );
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [notice, setNotice] = useState<{ id: number; link: OneTimeLink } | null>(null);
  const noticeId = useRef(0);
  const show = (link: OneTimeLink) => setNotice({ id: ++noticeId.current, link });

  /** Anything the viewer starts next discards the last link and error. */
  function clear() {
    setFailure(null);
    setNotice(null);
  }

  function reload() {
    members.reload();
    if (canManage) invites.reload();
  }

  async function run(
    action: () => Promise<unknown>,
    options: { changesViewer?: boolean; describe?: (error: unknown) => string } = {},
  ) {
    setBusy(true);
    clear();
    try {
      await action();
      reload();
      if (options.changesViewer) props.onChanged();
    } catch (error) {
      setFailure((options.describe ?? message)(error));
      // A refusal often means the rows are out of date (a role changed
      // elsewhere), and a 403 that the viewer's own role did.
      if (!(error instanceof SignedOut)) reload();
      if (error instanceof ApiError && error.status === 403) props.onChanged();
    } finally {
      setBusy(false);
    }
  }

  function changeRole({ email, name }: Member, role: Role) {
    void run(() => adminApi.putMember(organizationId, { email, name, role }), {
      changesViewer: true,
    });
  }

  function remove(member: Member) {
    if (
      !window.confirm(
        `Remove ${member.name || member.email} (${member.email}) from ${organizationName}?`,
      )
    )
      return;
    void run(() => adminApi.removeMember(organizationId, member.userId), {
      changesViewer: true,
    });
  }

  function resetPassword(member: Member) {
    void run(
      async () => {
        const result = await adminApi.passwordResetLink(organizationId, member.userId);
        show({
          kind: "reset",
          email: result.email,
          url: result.resetUrl,
          expiresAt: result.expiresAt,
          emailed: "none",
          share: true,
        });
      },
      { describe: resetLinkError },
    );
  }

  function renewInvite(invite: Invitation, send: boolean) {
    void run(
      async () => {
        const result = await adminApi.inviteLink(organizationId, invite.id, send);
        show({ ...inviteLink(result, send), replaces: true });
      },
      { describe: inviteError },
    );
  }

  function cancelInvite(invite: Invitation) {
    void run(() => adminApi.revokeInvite(organizationId, invite.id), {
      describe: inviteError,
    });
  }

  const loadError = members.error ?? (canManage ? invites.error : null);

  return (
    <Card aria-labelledby="members-title">
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle id="members-title">Organization access</CardTitle>
            <CardDescription>
              Manage membership and roles in {organizationName}.
            </CardDescription>
            {!canManage && (
              <p className="mt-2 text-sm text-muted-foreground">
                Only an owner or admin of {organizationName} can invite people —
                ask one to invite your teammates.
              </p>
            )}
          </div>
          {canManage && (
            <Button
              onClick={() => {
                clear();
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
          <OneTimeLinkNotice
            key={notice.id}
            link={notice.link}
            methods={methods.data}
            onDismiss={() => setNotice(null)}
          />
        )}
        {!members.data && !members.error && (
          <p className="text-sm text-muted-foreground" role="status">
            Loading members…
          </p>
        )}
        {members.data?.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No active members found for this organization.
          </p>
        )}
        {canManage && props.workspaceId && members.data && !members.error && (
          <>
            <DirectoryGroups key={props.workspaceId} workspaceId={props.workspaceId} members={members.data} />
            <AutomaticSharing key={`sharing-${props.workspaceId}`} workspaceId={props.workspaceId} isOwner={viewerRole === "owner"} />
          </>
        )}
        {members.data && members.data.length > 0 && (
          <MemberList
            members={members.data}
            currentUserId={props.currentUserId}
            viewerRole={viewerRole}
            canManage={canManage}
            resetLinks={methods.data?.passwordResetLinks === true}
            busy={busy}
            onRole={changeRole}
            onReset={resetPassword}
            onRemove={remove}
          />
        )}
        {canManage && (
          <PendingInvitations
            invitations={invites.data}
            viewerRole={viewerRole}
            emails={methods.data?.inviteEmail === true}
            busy={busy}
            onCopyLink={(invite) => renewInvite(invite, false)}
            onResend={(invite) => renewInvite(invite, true)}
            onCancel={cancelInvite}
          />
        )}
      </CardContent>
      {dialogOpen && (
        <InviteDialog
          organizationId={organizationId}
          organizationName={organizationName}
          viewerRole={viewerRole}
          methods={methods.data}
          onClose={() => setDialogOpen(false)}
          onInvited={(result, promisedEmail) => {
            setDialogOpen(false);
            clear();
            show(inviteLink(result, promisedEmail));
            invites.reload();
          }}
          onUnseen={invites.reload}
        />
      )}
    </Card>
  );
}
