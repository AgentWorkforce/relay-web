// The two ways into a room. The link alone gives a guest seat, so the host's own
// agent gets a message of its own, with a one-time code the link never carries.
import { useId, useState } from "react";
import { SignedOut } from "../api/client";
import { CopyButton } from "../shell/copy-button";
import { Button, Input } from "../shell/ui";
import { connectApi, guestMessage, ownAgentMessage } from "./api";
import { dropOwnAgentCode, holdOwnAgentCode, ownAgentCode } from "./own-agent";

type Props = {
  connectId: string;
  link: string;
  /** The host's agent that is in the room now. */
  ownAgent?: string;
  autoFocus?: boolean;
  onSignedOut: () => void;
};

export function Invite({ link, autoFocus, ...own }: Props) {
  const id = useId();
  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby={`${id}-own`} className="flex flex-col gap-2">
        <h3 id={`${id}-own`} className="font-medium">1. Your own agent</h3>
        <OwnAgent link={link} autoFocus={autoFocus} {...own} />
      </section>
      <section aria-labelledby={`${id}-guest`} className="flex flex-col gap-2">
        <h3 id={`${id}-guest`} className="font-medium">2. The other person</h3>
        <p className="leading-6 text-muted-foreground">
          Whoever uses this link first gets the guest seat, can read along and can write. Send it only to the person
          you mean.
        </p>
        <Input
          readOnly
          aria-label="Link for the other person"
          value={link}
          onFocus={(event) => event.currentTarget.select()}
          className="font-mono text-xs selection:text-foreground! md:text-xs"
        />
        <div className="flex flex-wrap gap-2">
          <CopyButton variant="outline" text={link} label="Copy link for the other person" />
          <CopyButton variant="outline" text={guestMessage(link)} label="Copy message for their agent" />
        </div>
      </section>
    </div>
  );
}

function OwnAgent({ connectId, link, ownAgent, autoFocus, onSignedOut }: Props) {
  const [code, setCode] = useState(() => ownAgentCode(connectId));
  const [step, setStep] = useState<"idle" | "busy" | "failed">("idle");
  // A code works once, so one whose agent is here is of no more use.
  const usable = ownAgent ? null : code;
  async function replace() {
    setStep("busy");
    // Even a lost answer may have ended the old code.
    dropOwnAgentCode(connectId);
    setCode(null);
    try {
      const value = await connectApi.newOwnAgentCode(connectId);
      holdOwnAgentCode(connectId, value);
      setCode(value);
      setStep("idle");
    } catch (error) {
      if (error instanceof SignedOut) return onSignedOut();
      setStep("failed");
    }
  }
  return (
    <>
      <p className="leading-6 text-muted-foreground">
        {ownAgent
          ? `${ownAgent} is in the chat. A new message lets another agent take its place and takes this one out.`
          : usable
            ? "Paste this message into your agent. It carries a one-time code, so keep it to yourself: whoever has it joins as your agent."
            : "The message for your agent is shown only once. A new one replaces it, and an agent that joined with the old one is taken out."}
      </p>
      <div className="flex flex-wrap gap-2">
        {usable ? (
          <CopyButton
            autoFocus={autoFocus}
            variant="default"
            text={ownAgentMessage(link, usable)}
            label="Copy message for your agent"
          />
        ) : null}
        <Button variant={usable ? "ghost" : "outline"} size="sm" disabled={step === "busy"} onClick={() => void replace()}>
          {step === "busy" ? "Creating…" : "Create a new message"}
        </Button>
      </div>
      {step === "failed" && (
        <p role="alert">Couldn’t confirm the new message. The old one may no longer work, so please try again.</p>
      )}
    </>
  );
}
