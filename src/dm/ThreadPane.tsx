import { useRef, useState } from "react";

export type Message = { id: string; sender: string; text: string; root: string | null; count: number };

export function Roots({ messages, open }: { messages: Message[]; open: (root: string) => void }) {
  return <ol>{messages.filter(m => m.root === null).map(m =>
    <li key={m.id} data-reply={m.id}><strong>{m.sender}</strong><p>{m.text}</p>
      <button type="button" onClick={() => open(m.id)}>
        {m.count === 0 ? "Reply in thread" : m.count === 1 ? "1 reply" : `${m.count} replies`}
      </button>
    </li>)}</ol>;
}

export type Attempt = { text: string; key: string; state: "sending" | "unknown" };
type Props = { attempt?: Attempt; dismiss?: () => void; parent: Message; replies: Message[]; close: () => void; send: (root: string, text: string) => Promise<void> };

export function ThreadPane(props: Props) {
  return <Thread key={props.parent.id} {...props} />;
}

function Thread({ attempt, dismiss, parent, replies, close, send }: Props) {
  const [draft, setDraft] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "unknown">("idle");
  const status = attempt?.state ?? state;
  const value = attempt?.text ?? draft;
  const busy = useRef(false);
  return <aside aria-label="Thread">
    <button type="button" onClick={close}>Close thread</button>
    <h2>Thread</h2>
    <strong>{parent.sender}</strong><p>{parent.text}</p>
    <ol>{replies.filter(m => m.root === parent.id && m.id !== parent.id).map(m =>
      <li key={m.id} data-reply={m.id}><strong>{m.sender}</strong><p>{m.text}</p></li>)}</ol>
    <form onSubmit={async event => {
      event.preventDefault();
      if (busy.current || !value.trim()) return;
      busy.current = true;
      setState("sending");
      try {
        await send(parent.id, value);
        setDraft("");
        busy.current = false;
        setState("idle");
      } catch {
        busy.current = false;
        setState(dismiss ? "idle" : "unknown");
      }
    }}>
      <label>Reply in thread<textarea value={value} readOnly={status !== "idle"} onChange={e => setDraft(e.target.value)} /></label>
      <button disabled={status === "sending" || (status === "unknown" && !dismiss) || !value.trim()}>{attempt?.state === "unknown" ? "Retry reply" : "Send reply"}</button>
      {status === "unknown" && <p role="alert">Delivery unconfirmed. Check the thread before retrying.</p>}
      {attempt?.state === "unknown" && <button type="button" onClick={() => { setDraft(""); dismiss?.(); }}>Dismiss draft</button>}
    </form>
  </aside>;
}
