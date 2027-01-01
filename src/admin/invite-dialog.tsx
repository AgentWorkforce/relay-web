import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { adminApi } from "./api";
import type { InvitationLink, Role, SignInMethods } from "./contracts";
import { inviteError } from "./member-errors";
import { assignableRoles, ROLE_LABEL, roleSelectClass } from "./member-roles";
import { signInPath, signInSentence } from "./sign-in-path";
import { useModal } from "./use-modal";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "../shell/ui";

/** Hours as "3 days" when whole days, otherwise "36 hours". */
function formatHours(hours: number) {
  const [count, unit] = hours % 24 === 0 ? [hours / 24, "day"] : [hours, "hour"];
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

export function InviteDialog(props: {
  organizationId: string;
  organizationName: string;
  viewerRole: Role;
  /** Null while unknown: then only a link is promised. */
  methods: SignInMethods | null;
  onClose: () => void;
  /** `promisedEmail`: the dialog offered to email the invite, not a link. */
  onInvited: (result: InvitationLink, promisedEmail: boolean) => void;
  /** The request failed, or finished after the dialog closed: an invite may exist. */
  onUnseen: () => void;
}) {
  const { methods } = props;
  const emails = methods?.inviteEmail === true;
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  function close() {
    // The answer may never come, but the invite may already exist.
    if (busy) props.onUnseen();
    props.onClose();
  }
  useModal({ onClose: close, dialog, initialFocus: input });
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const result = await adminApi.invite(props.organizationId, {
        email: email.trim(),
        role,
      });
      // Closed meanwhile: the viewer has moved on, so don't put a link over
      // what they are doing now. "Copy link" on the pending invite makes one.
      if (open.current) props.onInvited(result, emails);
      else props.onUnseen();
    } catch (failure) {
      if (open.current) setError(inviteError(failure));
      props.onUnseen();
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close invite dialog"
        aria-hidden="true"
        tabIndex={-1}
        className="absolute inset-0 bg-[var(--overlay)] backdrop-blur-sm"
        onClick={close}
      />
      <div
        ref={dialog}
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
                  {emails ? "Invite a member" : "Create an invite link"}
                </CardTitle>
                <CardDescription id="invite-description">
                  {emails
                    ? `Email someone a link to join ${props.organizationName}.`
                    : `Create a link for one person to join ${props.organizationName}, and share it with them yourself.`}
                </CardDescription>
              </div>
              <Button variant="ghost" size="sm" onClick={close}>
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
                  className={roleSelectClass}
                  value={role}
                  onChange={(event) => setRole(event.target.value as Role)}
                >
                  {assignableRoles(props.viewerRole).map((item) => (
                    <option key={item} value={item}>
                      {ROLE_LABEL[item]}
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-xs text-muted-foreground">
                {methods
                  ? `${signInSentence(signInPath(methods))} The link works once and expires in ${formatHours(methods.inviteTtlHours)}.`
                  : "The link works once."}
              </p>
              {error && (
                <p role="alert" className="text-sm text-[var(--status-danger)]">
                  {error}
                </p>
              )}
              <Button type="submit" className="w-full" disabled={busy || !email.trim()}>
                {emails
                  ? busy
                    ? "Sending…"
                    : "Send invitation"
                  : busy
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
