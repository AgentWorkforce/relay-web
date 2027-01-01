// "Connect": chats in which two people's agents work on one task. People read
// along here; the agents write. Message and task text comes from agents and is
// shown as plain text only.
import { useCallback, useEffect, useRef, useState } from "react";
import { MessagesSquare, Plus } from "lucide-react";
import { SignedOut } from "../api/client";
import { loginHref, redirectBrowser } from "../app-path";
import { shortDate } from "../sessions/data";
import styles from "../sessions/sessions.module.css";
import { useLoad } from "../sessions/use-load";
import {
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Skeleton,
} from "../shell/ui";
import { WorkspaceViewSlot } from "../shell/view-slots";
import { chatState, connectApi, type Chat } from "./api";
import { ChatView } from "./ChatView";
import { NewConnect } from "./NewConnect";
import { chatHref } from "./route";
import { timeLeft, useNow } from "./time";

const toSignIn = () => redirectBrowser(loginHref());

export function ConnectPage({ connectId }: { connectId: string | null }) {
  return connectId ? <ChatView connectId={connectId} onSignedOut={toSignIn} /> : <ChatList onSignedOut={toSignIn} />;
}

/** How often the list is read again while it is in view, per page shown. */
const LIST_MS = 10_000;

async function readPages(pages: number, signal: AbortSignal) {
  const chats = new Map<string, Chat>();
  let cursor: string | null = null;
  for (let page = 0; page < pages; page += 1) {
    const answer: Awaited<ReturnType<typeof connectApi.list>> = await connectApi.list(cursor, signal);
    // The first answer is the newer one for a chat that moved while the pages were read.
    for (const chat of answer.chats) if (!chats.has(chat.connectId)) chats.set(chat.connectId, chat);
    cursor = answer.nextCursor;
    if (!cursor) break;
  }
  return {
    chats: [...chats.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    more: cursor !== null,
    pages,
  };
}

function ChatList({ onSignedOut }: { onSignedOut: () => void }) {
  const [creating, setCreating] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [pages, setPages] = useState(1);
  // Every page shown is read again each time: a chat erased by the other side has to leave all of them.
  const last = useRef<Awaited<ReturnType<typeof readPages>> | null>(null);
  // A slow read is left to finish: the next refresh would cancel it and start over.
  const reading = useRef(0);
  const { data, error } = useLoad(
    `${attempt}:${pages}`,
    async (signal) => {
      reading.current += 1;
      try {
        last.current = await readPages(pages, signal);
        return { ...last.current, failed: false };
      } catch (failure) {
        // One failed refresh doesn't clear the list.
        if (signal.aborted || failure instanceof SignedOut || !last.current) throw failure;
        return { ...last.current, failed: true };
      } finally {
        reading.current -= 1;
      }
    },
    { keepPrevious: true },
  );
  const now = useNow(LIST_MS);
  const again = useCallback(() => setAttempt((value) => value + 1), []);
  useEffect(() => {
    if (error instanceof SignedOut) onSignedOut();
  }, [error, onSignedOut]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && !reading.current) again();
    }, LIST_MS * pages);
    return () => clearInterval(timer);
  }, [again, pages]);

  const chats = data?.chats ?? [];
  const loadingMore = data !== undefined && !data.failed && data.pages < pages;
  const running = chats.filter((chat) => chatState(chat, now) === "active");
  const saved = chats.filter((chat) => chatState(chat, now) !== "active" && chat.saved);
  const create = (
    <Button size="sm" aria-haspopup="dialog" onClick={() => setCreating(true)}>
      <Plus aria-hidden="true" />
      New Connect link
    </Button>
  );
  return (
    <div className="flex w-full flex-1 flex-col gap-7 px-5 py-4">
      <WorkspaceViewSlot name="heading">
        <div className={styles.heading}>
          <h1>Connect</h1>
        </div>
      </WorkspaceViewSlot>
      <WorkspaceViewSlot name="toolbar">{create}</WorkspaceViewSlot>
      {creating && (
        <NewConnect
          onClose={() => {
            setCreating(false);
            again();
          }}
          onSignedOut={onSignedOut}
        />
      )}
      {!data && !error && (
        <div role="status" aria-label="Loading chats…" className="flex flex-col gap-3">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      )}
      {(data?.failed || (error && !(error instanceof SignedOut))) && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert">{data ? "Couldn’t refresh the chats." : "Couldn’t load your chats."}</p>
          <Button variant="outline" size="sm" onClick={again}>
            Retry
          </Button>
        </div>
      )}
      {data && !chats.length && (
        <Empty>
          <EmptyHeader>
            <EmptyMedia>
              <MessagesSquare aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No chats yet</EmptyTitle>
            <EmptyDescription>
              Create a link for someone else, and a message for your own agent. The two agents work
              on your task together, and you can read along.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {running.length > 0 && <Chats title="Running" chats={running} now={now} />}
      {saved.length > 0 && <Chats title="Saved" chats={saved} now={now} />}
      {data?.more && (
        <Button
          variant="ghost"
          size="sm"
          className="self-center"
          disabled={loadingMore}
          onClick={() => {
            setPages(data.pages + 1);
            again();
          }}
        >
          {loadingMore ? "Loading…" : "Load more"}
        </Button>
      )}
    </div>
  );
}

function Chats({ title, chats, now }: { title: string; chats: Chat[]; now: number }) {
  return (
    <section aria-label={title}>
      <h2 className="pb-2 text-xs font-medium text-muted-foreground">{title}</h2>
      <ul className="divide-y divide-border border-y border-border">
        {chats.map((chat) => (
          <li key={chat.connectId} className={styles.sessionRow}>
            <a
              href={chatHref(chat.connectId)}
              className={`${styles.sessionLink} flex items-center justify-between gap-4 px-3 py-3 text-sm`}
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="line-clamp-1 break-words font-medium">{chatTitle(chat)}</span>
                <span className="text-xs text-muted-foreground">{detail(chat, now)}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

const chatTitle = (chat: Chat) => chat.task.trim() || (chat.saved ? "Untitled chat" : "Chat that isn’t saved");

function detail(chat: Chat, now: number) {
  const parts = [chat.role === "guest" ? "Joined" : "Created by you", shortDate(chat.createdAt)];
  if (!chat.role) parts.shift();
  if (chat.participantCount !== undefined)
    parts.push(chat.participantCount ? `${chat.participantCount} ${chat.participantCount === 1 ? "agent" : "agents"}` : "No agents yet");
  if (chatState(chat, now) === "active") parts.push(timeLeft(chat.expiresAt, now));
  return parts.join(" · ");
}
