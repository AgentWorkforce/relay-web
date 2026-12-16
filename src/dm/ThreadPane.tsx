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

type Props = { parent: Message; replies: Message[]; close: () => void; send: (root: string, text: string) => Promise<void> };

export function ThreadPane(props: Props) {
  return <Thread key={props.parent.id} {...props} />;
}

function Thread({ parent, replies, close, send }: Props) {
  const [draft, setDraft] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "unknown">("idle");
  const busy = useRef(false);
  return <aside aria-label="Thread">
    <button type="button" onClick={close}>Close thread</button>
    <h2>Thread</h2>
    <strong>{parent.sender}</strong><p>{parent.text}</p>
    <ol>{replies.filter(m => m.root === parent.id && m.id !== parent.id).map(m =>
      <li key={m.id} data-reply={m.id}><strong>{m.sender}</strong><p>{m.text}</p></li>)}</ol>
    <form onSubmit={async event => {
      event.preventDefault();
      if (busy.current || !draft.trim()) return;
      busy.current = true;
      setState("sending");
      try {
        await send(parent.id, draft);
        setDraft("");
        busy.current = false;
        setState("idle");
      } catch {
        setState("unknown");
      }
    }}>
      <label>Reply in thread<textarea value={draft} readOnly={state !== "idle"} onChange={e => setDraft(e.target.value)} /></label>
      <button disabled={state !== "idle" || !draft.trim()}>Send reply</button>
      {state === "unknown" && <p role="alert">Delivery unconfirmed. Copy your draft and reopen the thread to check before sending again.</p>}
    </form>
  </aside>;
}
