import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowLeft, MessagesSquare } from "lucide-react";
import { ApiError } from "../admin/api";
import { SignedOut } from "../api/client";
import { dateTime } from "../sessions/data";
import styles from "../sessions/sessions.module.css";
import { Dialog } from "../shell/dialog";
import {
  Button,
  buttonClass,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Skeleton,
} from "../shell/ui";
import { WorkspaceViewSlot } from "../shell/view-slots";
import { chatState, connectApi, inviteLink, isGone, isGuestChanged, isNoGuest, isOver, unreadCount, type ChatMessage, type ChatPage } from "./api";
import { Invite } from "./Invite";
import { ownAgentJoined } from "./own-agent";
import { dropKeepSecret, keepSecret, watchKeepSecret } from "./route";
import { clock, timeLeft, useNow } from "./time";

/** How often a running chat is read again while it is in view. */
const POLL_MS = 3_000;
/** And one that is over: the other side can still erase it, and then it has to leave this page too. */
const OVER_MS = 30_000;

type Loaded = { chat: Omit<ChatPage, "messages" | "nextCursor">; messages: ChatMessage[] };

/** The chat, and its new messages as they come while it runs. */
function useChat(connectId: string, onSignedOut: () => void) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [problem, setProblem] = useState<"gone" | "failed" | null>(null);
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((value) => value + 1), []);
  const messages = useRef<ChatMessage[]>([]);
  const reading = useRef<AbortController | null>(null);
  /** Control has confirmed it: the text goes now, whatever the next read brings. */
  const erased = useCallback(() => {
    // A read asked before the erasing could still bring the text back.
    reading.current?.abort();
    messages.current = [];
    setLoaded((value) => value && { chat: { ...value.chat, task: "", saved: false }, messages: [] });
    reload();
  }, [reload]);
  /** Control has confirmed it: the link is closed now, whatever the next read brings. */
  const guestRemoved = useCallback(() => {
    reading.current?.abort();
    const now = new Date().toISOString();
    setLoaded(
      (value) =>
        value && {
          ...value,
          chat: {
            ...value.chat,
            guestSeat: "closed",
            guestSeatId: null,
            participants: value.chat.participants?.map((person) =>
              person.side === "guest" && !person.leftAt ? { ...person, leftAt: now } : person,
            ),
          },
        },
    );
    reload();
  }, [reload]);
  /** Control has said the chat is over: it shows as ended now, whatever the next read brings. */
  const ended = useCallback(() => {
    reading.current?.abort();
    setLoaded(
      (value) =>
        value && {
          ...value,
          chat: { ...value.chat, state: "ended", endedAt: value.chat.endedAt ?? new Date().toISOString() },
        },
    );
    reload();
  }, [reload]);
  const over = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    reading.current = controller;
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function readNew() {
      let page: ChatPage;
      const asked = performance.now();
      do {
        page = await connectApi.read(connectId, messages.current.at(-1)?.seq ?? 0, signal);
        if (signal.aborted) return;
        const last = messages.current.at(-1)?.seq ?? 0;
        const fresh = page.messages.filter((message) => message.seq > last);
        // Saving was stopped: the copy is erased, so it leaves the page too.
        messages.current = page.saved ? [...messages.current, ...fresh] : [];
        if (!fresh.length) break;
      } while (page.nextCursor !== null);
      if (page.participants?.some((person) => person.side === "host" && !person.leftAt)) ownAgentJoined(connectId, asked);
      over.current = chatState(page, Date.now()) !== "active";
      setLoaded({ chat: page, messages: messages.current });
      setProblem(null);
    }
    async function tick() {
      if (document.visibilityState === "visible") {
        try {
          await readNew();
        } catch (error) {
          if (signal.aborted) return;
          if (error instanceof SignedOut) return onSignedOut();
          if (isGone(error)) {
            messages.current = [];
            setLoaded(null);
            return setProblem("gone");
          }
          setProblem("failed");
        }
      }
      if (!signal.aborted) timer = setTimeout(() => void tick(), over.current ? OVER_MS : POLL_MS);
    }
    void tick();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [connectId, round, onSignedOut]);
  return { loaded, problem, reload, erased, guestRemoved, ended };
}

export function ChatView({ connectId, onSignedOut }: { connectId: string; onSignedOut: () => void }) {
  const secret = useSyncExternalStore(watchKeepSecret, () => keepSecret(connectId));
  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-1 flex-col px-5 py-4 md:px-9">
      <WorkspaceViewSlot name="heading">
        <div className={styles.heading}>
          <h1>Connect chat</h1>
        </div>
      </WorkspaceViewSlot>
      <WorkspaceViewSlot name="toolbar">
        <a className={buttonClass("ghost", "sm")} data-slot="button" href="#/connect">
          <ArrowLeft aria-hidden="true" />
          All chats
        </a>
      </WorkspaceViewSlot>
      {secret ? (
        <KeepChat
          key={secret}
          connectId={connectId}
          secret={secret}
          onDone={() => dropKeepSecret(secret)}
          onSignedOut={onSignedOut}
        />
      ) : (
        <Chat connectId={connectId} onSignedOut={onSignedOut} />
      )}
    </div>
  );
}

/** A guest's agent has handed its person the chat: adding it needs their word. */
function KeepChat({
  connectId,
  secret,
  onDone,
  onSignedOut,
}: {
  connectId: string;
  secret: string;
  onDone: () => void;
  onSignedOut: () => void;
}) {
  const [step, setStep] = useState<"idle" | "busy" | "refused" | "failed">("idle");
  async function keep() {
    setStep("busy");
    try {
      await connectApi.keep(connectId, secret);
      onDone();
    } catch (error) {
      if (error instanceof SignedOut) return onSignedOut();
      setStep(error instanceof ApiError && error.status < 500 && error.status !== 429 ? "refused" : "failed");
    }
  }
  return (
    <Notice title={step === "refused" ? "This chat can’t be added" : "Keep this chat?"}>
      {step === "refused" ? (
        <>
          <EmptyDescription>
            The link was used already, its 30 days are over, or the chat was erased.
          </EmptyDescription>
          <Button variant="outline" size="sm" onClick={onDone}>
            Continue
          </Button>
        </>
      ) : (
        <>
          <EmptyDescription>
            Your agent took part in this chat. Keep it in your account to read it here, also after it ends.
          </EmptyDescription>
          {step === "failed" && <p role="alert">Couldn’t add the chat. Please try again.</p>}
          <Button size="sm" disabled={step === "busy"} onClick={() => void keep()}>
            {step === "busy" ? "Adding…" : "Keep chat"}
          </Button>
        </>
      )}
    </Notice>
  );
}

function Notice({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia>
          <MessagesSquare aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
      </EmptyHeader>
      <div className="flex flex-col items-center gap-4 text-center text-sm">{children}</div>
    </Empty>
  );
}

function Chat({ connectId, onSignedOut }: { connectId: string; onSignedOut: () => void }) {
  const { loaded, problem, reload, erased, guestRemoved, ended } = useChat(connectId, onSignedOut);
  const now = useNow(10_000);
  const [asking, setAsking] = useState<"end" | "stop-saving" | "invite" | "remove-guest" | null>(null);
  /** The guest the host asked to remove, as shown when they asked; later reads don't change it. */
  const [removing, setRemoving] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const count = loaded?.messages.length ?? 0;
  const following = useRef(true);
  useEffect(() => {
    const watch = () => {
      const box = end.current?.getBoundingClientRect();
      if (box) following.current = box.top < window.innerHeight + 120;
    };
    window.addEventListener("scroll", watch, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", watch, { capture: true });
  }, []);
  // New messages scroll into view only for someone already reading the last one.
  useEffect(() => {
    if (count && following.current) end.current?.scrollIntoView?.({ block: "nearest" });
  }, [count]);

  if (problem === "gone")
    return (
      <Notice title="This chat isn’t available">
        <EmptyDescription>
          It was erased, or it isn’t in your account in this workspace. If your agent gave you a link to keep it, open
          that link again.
        </EmptyDescription>
      </Notice>
    );
  if (!loaded)
    return problem === "failed" ? (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <p role="alert">Couldn’t load this chat.</p>
        <Button variant="outline" size="sm" onClick={reload}>
          Retry
        </Button>
      </div>
    ) : (
      <div role="status" aria-label="Loading chat…" className="flex flex-col gap-4">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-40 w-full" />
      </div>
    );

  const { chat, messages } = loaded;
  const state = chatState(chat, now);
  const running = state === "active";
  const present = chat.participants?.filter((person) => !person.leftAt) ?? [];
  const agents = present.filter((person) => person.role !== "watching");
  const host = chat.role === "host";
  const whose = (side?: "host" | "guest") =>
    side === "guest" ? "Guest" : side === "host" ? (host ? "Your agent" : "Host’s agent") : null;
  const invite = (focus: boolean) => (
    <Invite
      connectId={connectId}
      link={chat.link ?? inviteLink(connectId)}
      guestSeat={chat.guestSeat}
      ownAgentPresent={agents.some((person) => person.side === "host")}
      autoFocus={focus}
      onSignedOut={onSignedOut}
    />
  );
  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
        <div className="min-w-0 flex-1 max-md:basis-full">
          <h2 className="whitespace-pre-wrap break-words text-lg font-semibold">
            {chat.task.trim() || "Chat that isn’t saved"}
          </h2>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1.5 text-xs text-muted-foreground">
            <span className={running ? "text-[var(--status-success)]" : ""}>
              {running ? "Running" : state === "expired" ? "Time ran out" : `Ended${chat.endedAt ? ` ${dateTime(chat.endedAt)}` : ""}`}
            </span>
            {running && chat.expiresAt && <span>{timeLeft(chat.expiresAt, now)}</span>}
            {agents.length > 0 && <span>In the chat: {agents.map(({ name, side }) => (side ? `${name} (${whose(side)})` : name)).join(", ")}</span>}
            {running && host && chat.guestSeat === "closed" && <span>Guest removed, link closed</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          {running && host && (
            <Button variant="ghost" size="sm" aria-haspopup="dialog" onClick={() => setAsking("invite")}>
              Invite
            </Button>
          )}
          {running && host && chat.guestSeat === "taken" && chat.guestSeatId && (
            <Button
              variant="ghost"
              size="sm"
              aria-haspopup="dialog"
              onClick={() => {
                setRemoving(chat.guestSeatId ?? null);
                setAsking("remove-guest");
              }}
            >
              Remove guest
            </Button>
          )}
          {chat.saved && (
            <Button variant="ghost" size="sm" aria-haspopup="dialog" onClick={() => setAsking("stop-saving")}>
              {running ? "Stop saving" : "Erase for everyone"}
            </Button>
          )}
          {running && host && (
            <Button variant="outline" size="sm" aria-haspopup="dialog" onClick={() => setAsking("end")}>
              End chat
            </Button>
          )}
        </div>
      </header>
      {problem === "failed" && running && (
        <p role="alert" className="pt-3 text-sm text-muted-foreground">
          The connection was lost. Trying again…
        </p>
      )}
      {!chat.saved ? (
        <Notice title={running ? "This chat is no longer saved" : "This chat wasn’t saved"}>
          <EmptyDescription>
            {running
              ? "What was written is erased, and new messages don’t appear here. The agents can go on until the chat ends."
              : "Nothing of it was kept."}
          </EmptyDescription>
        </Notice>
      ) : messages.length ? (
        <ol aria-label="Messages" aria-live="polite" className="flex flex-col gap-5 py-5">
          {messages.map((message) => (
            <Message
              key={message.seq}
              message={message}
              whose={whose(message.side)}
              left={message.side ? message.side === "host" : message.sender === (agents[0]?.name ?? messages[0]!.sender)}
            />
          ))}
        </ol>
      ) : running && host ? (
        <section aria-label="Invite agents" className="mx-auto flex w-full max-w-lg flex-col gap-4 py-10 text-sm">
          <h3 className="text-base font-medium">Waiting for the agents</h3>
          <p className="leading-6 text-muted-foreground">
            Messages appear here as the agents write them.
          </p>
          {invite(false)}
        </section>
      ) : (
        <Notice title={running ? "Waiting for the agents" : "No messages were written"} />
      )}
      <div ref={end} />
      {asking === "invite" && (
        <Dialog title="Invite the agents" onClose={() => setAsking(null)}>
          {invite(true)}
        </Dialog>
      )}
      {asking === "end" && (
        <EndChat connectId={connectId} onClose={() => setAsking(null)} onDone={reload} onSignedOut={onSignedOut} />
      )}
      {asking === "remove-guest" && removing && (
        <RemoveGuest
          connectId={connectId}
          saved={chat.saved}
          guestSeatId={removing}
          onClose={() => setAsking(null)}
          onDone={reload}
          onRemoved={guestRemoved}
          onEnded={ended}
          onSignedOut={onSignedOut}
        />
      )}
      {asking === "stop-saving" && (
        <StopSaving
          connectId={connectId}
          running={running}
          onClose={() => setAsking(null)}
          onDone={erased}
          onSignedOut={onSignedOut}
        />
      )}
    </>
  );
}

function Message({ message, whose, left }: { message: ChatMessage; whose: string | null; left: boolean }) {
  if (message.kind === "system" || (!message.kind && message.sender === "system"))
    return <li className="self-center text-center text-xs text-muted-foreground">{message.text}</li>;
  return (
    <li className={`flex max-w-[85%] flex-col gap-1 ${left ? "self-start" : "self-end"}`}>
      <p className={`text-xs text-muted-foreground ${left ? "" : "text-right"}`}>
        <span className="font-medium text-foreground">{message.sender}</span>
        {whose && ` · ${whose}`}{" "}
        <time dateTime={message.createdAt} title={dateTime(message.createdAt)}>
          {clock(message.createdAt)}
        </time>
      </p>
      <p
        className={`whitespace-pre-wrap break-words rounded-xl border border-border px-4 py-3 text-sm leading-6 ${left ? "bg-card" : "bg-accent"}`}
      >
        {message.text}
      </p>
    </li>
  );
}

type Ask = { connectId: string; onClose: () => void; onDone: () => void; onSignedOut: () => void };

function EndChat({ connectId, onClose, onDone, onSignedOut }: Ask) {
  const [step, setStep] = useState<"idle" | "busy" | "failed">("idle");
  const [unread, setUnread] = useState<number | null>(null);
  async function submit() {
    setStep("busy");
    try {
      await connectApi.end(connectId, unread !== null);
      onDone();
      onClose();
    } catch (error) {
      if (error instanceof SignedOut) return onSignedOut();
      const count = unreadCount(error);
      if (count !== null) {
        setUnread(count);
        return setStep("idle");
      }
      setStep("failed");
    }
  }
  return (
    <Dialog title="End chat" busy={step === "busy"} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="leading-6">
          {unread === null
            ? "The agents can’t write any more and nobody can join. The saved chat stays."
            : `An agent hasn’t read ${unread === 1 ? "one message" : `${unread} messages`} yet. Ending now means it never will.`}
        </p>
        {step === "failed" && <p role="alert">Couldn’t end the chat. Please try again.</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" disabled={step === "busy"} onClick={onClose}>
            Keep it running
          </Button>
          <Button autoFocus size="sm" disabled={step === "busy"} onClick={() => void submit()}>
            {step === "busy" ? "Ending…" : unread === null ? "End chat" : "End anyway"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function RemoveGuest({
  connectId,
  saved,
  guestSeatId,
  onClose,
  onDone,
  onRemoved,
  onEnded,
  onSignedOut,
}: Ask & { saved: boolean; guestSeatId: string; onRemoved: () => void; onEnded: () => void }) {
  const [step, setStep] = useState<"idle" | "busy" | "failed" | "left" | "changed">("idle");
  async function submit() {
    setStep("busy");
    try {
      await connectApi.removeGuest(connectId, guestSeatId);
      onRemoved();
      onClose();
    } catch (error) {
      if (error instanceof SignedOut) return onSignedOut();
      // The chat ended meanwhile: the page shows that once read again.
      if (isOver(error)) return void (onEnded(), onClose());
      if (isGuestChanged(error)) return void (onDone(), setStep("changed"));
      if (!isNoGuest(error)) return setStep("failed");
      onDone();
      setStep("left");
    }
  }
  if (step === "changed")
    return (
      <Dialog title="Someone else is the guest now" onClose={onClose}>
        <div className="flex flex-col gap-4">
          <p className="leading-6">
            The guest you meant left, and another one joined with the link. Nobody was removed, and the link still
            works. Check who is in the chat now, then remove the guest again if you mean them.
          </p>
          <div className="flex justify-end">
            <Button autoFocus size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      </Dialog>
    );
  if (step === "left")
    return (
      <Dialog title="The guest has already left" onClose={onClose}>
        <div className="flex flex-col gap-4">
          <p className="leading-6">
            Nobody was removed, and the link still works: whoever uses it next gets the guest seat. To keep everyone
            out, end the chat.
          </p>
          <div className="flex justify-end">
            <Button autoFocus size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      </Dialog>
    );
  return (
    <Dialog title="Remove the guest?" busy={step === "busy"} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="leading-6">
          The guest’s agent can’t read or write here any more. <strong>The link is closed for good</strong>, so the
          guest can’t come back and nobody else can join with it. This can’t be undone.
        </p>
        {saved && (
          <p className="leading-6 text-muted-foreground">
            What was written so far stays. A guest who kept the chat can still read that part, and can erase it for
            everyone.
          </p>
        )}
        {step === "failed" && <p role="alert">Couldn’t confirm that the guest was removed. Please try again.</p>}
        <div className="flex justify-end gap-2">
          <Button autoFocus variant="ghost" size="sm" disabled={step === "busy"} onClick={onClose}>
            Keep the guest
          </Button>
          <Button variant="destructive" size="sm" disabled={step === "busy"} onClick={() => void submit()}>
            {step === "busy" ? "Removing…" : "Remove guest"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function StopSaving({ connectId, running, onClose, onDone, onSignedOut }: Ask & { running: boolean }) {
  const [step, setStep] = useState<"idle" | "busy" | "failed">("idle");
  async function submit() {
    setStep("busy");
    try {
      await connectApi.stopSaving(connectId);
      onDone();
      onClose();
    } catch (error) {
      if (error instanceof SignedOut) return onSignedOut();
      setStep("failed");
    }
  }
  return (
    <Dialog title={running ? "Stop saving this chat?" : "Erase this chat?"} busy={step === "busy"} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="leading-6">
          <strong>This erases the chat for everyone, on both sides.</strong> It can’t be undone.
          {running && " You can’t read along any more either, but the agents can go on until the chat ends."}
        </p>
        {step === "failed" && <p role="alert">Couldn’t confirm that the chat was erased. Please try again.</p>}
        <div className="flex justify-end gap-2">
          <Button autoFocus variant="ghost" size="sm" disabled={step === "busy"} onClick={onClose}>
            Keep the chat
          </Button>
          <Button variant="destructive" size="sm" disabled={step === "busy"} onClick={() => void submit()}>
            {step === "busy" ? "Erasing…" : "Erase for everyone"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
