import { useEffect, useState } from "react";
import { copyText } from "./copy-text";
import type { SignInMethods } from "./contracts";
import { signInPath, signInSentence } from "./sign-in-path";
import { Button } from "../shell/ui";

/** A link just created for one person. Held in memory only, until dismissed. */
export type OneTimeLink = {
  kind: "invite" | "reset";
  email: string;
  url: string;
  expiresAt: string;
  /** What became of the email; "none" when no email was attempted. */
  emailed: "sent" | "failed" | "none";
  /** The viewer passes the link on: show and copy it. Otherwise it stays hidden. */
  share: boolean;
  /** It replaced earlier links for the same invite. */
  replaces?: boolean;
};

function headline({ kind, email, emailed }: OneTimeLink): string {
  if (kind === "reset")
    return `Reset link for ${email}. Share it with them yourself.`;
  if (emailed === "sent") return `Invitation emailed to ${email}.`;
  if (emailed === "failed")
    return `The invitation email to ${email} could not be sent. Share the invite link with them yourself.`;
  return `Invite link for ${email}. Share it with them yourself.`;
}

function details(link: OneTimeLink, methods: SignInMethods | null): string {
  const use =
    link.kind === "reset"
      ? "They open it and choose a new password, which signs them out everywhere."
      : methods && signInSentence(signInPath(methods));
  const expires = Number.isFinite(Date.parse(link.expiresAt))
    ? ` and expires ${new Date(link.expiresAt).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })}`
    : "";
  return [
    use,
    `The link works once${expires}.`,
    link.replaces && "Earlier links for this invite no longer work.",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Render with a key per link, so each starts with its own copy state. */
export function OneTimeLinkNotice({
  link,
  methods,
  onDismiss,
}: {
  link: OneTimeLink;
  methods: SignInMethods | null;
  onDismiss: () => void;
}) {
  const [shown, setShown] = useState(link.share);
  const [copied, setCopied] = useState<boolean | null>(null);
  const { share, url } = link;
  // The link is on screen before the clipboard answers, if it ever does.
  useEffect(() => {
    if (!share) return;
    let current = true;
    void copyText(url).then((ok) => {
      // A copy the viewer made meanwhile still counts if this one fails.
      if (current) setCopied((earlier) => earlier || ok);
    });
    return () => {
      current = false;
    };
  }, [share, url]);
  const tone =
    link.emailed === "failed"
      ? "border-[var(--status-warning)] bg-[var(--status-warning-soft)]"
      : "border-[var(--status-success)] bg-[var(--status-success-soft)]";
  return (
    <div role="status" className={`flex flex-col gap-2 rounded-md border p-3 text-sm ${tone}`}>
      <div className="flex items-start justify-between gap-3">
        <p>{headline(link)}</p>
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          Done
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{details(link, methods)}</p>
      {shown ? (
        <div className="flex flex-col items-start gap-2 rounded-md border border-[var(--border-default)] bg-[var(--surface-soft)] p-2">
          <p className="text-xs text-muted-foreground">
            {link.kind === "reset" ? "Reset link:" : "Invite link:"}
          </p>
          {copied === false && (
            <p className="text-xs text-muted-foreground">
              Clipboard unavailable — select and copy this link:
            </p>
          )}
          <code className="break-all font-mono text-xs">{url}</code>
          <Button size="sm" onClick={async () => setCopied(await copyText(url))}>
            {copied ? "Copied" : "Copy link"}
          </Button>
        </div>
      ) : (
        <div>
          <Button variant="outline" size="sm" onClick={() => setShown(true)}>
            Show link
          </Button>
        </div>
      )}
    </div>
  );
}
