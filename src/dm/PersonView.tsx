import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { agentDmRoute } from "./AgentDm";
import { displayedThrough, personApi } from "./person";
import { Roots, ThreadPane, type Attempt, type Message } from "./ThreadPane";

type Scope = { account: string; workspace: string; peer: string };
type Attempts = Record<string, Attempt | undefined>;

type Refreshers = Map<string, (replyId: string) => void>;

export function PersonView({ account, hash }: { account: string; hash: string }) {
  const [byConversation, setByConversation] = useState<Record<string, Attempts>>({});
  const [refreshers] = useState<Refreshers>(() => new Map());
  const route = agentDmRoute(hash);
  if (!route) return null;
  // Late POST results belong to the scope captured at submit, even after navigation.
  const key = JSON.stringify([account, route.workspace, route.peer]);
  function save(root: string, attempt?: Attempt) {
    setByConversation(old => {
      const next = { ...old };
      const attempts = { ...old[key] };
      if (attempt) attempts[root] = attempt;
      else delete attempts[root];
      if (Object.keys(attempts).length) next[key] = attempts;
      else delete next[key];
      return next;
    });
  }
  return <History refreshers={refreshers} key={key} scope={{ account, ...route }} attempts={byConversation[key] ?? {}} save={save} />;
}

function History({ refreshers, scope, attempts, save }: {
  refreshers: Refreshers; scope: Scope; attempts: Attempts; save: (root: string, attempt?: Attempt) => void;
}) {
  const api = useMemo(() => personApi(scope.workspace, scope.peer), [scope.workspace, scope.peer]);
  const [retry, reload] = useState(0);
  const [roots, setRoots] = useState<Message[]>([]);
  const [before, setBefore] = useState<string | null>(null);
  const [earlier, setEarlier] = useState<string | null>(null);
  const [root, open] = useState<string | null>(null);
  const [failed, fail] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api.roots(before, controller.signal).then(page => {
      if (controller.signal.aborted) return;
      setRoots(old => [...old, ...page.messages]);
      setEarlier(page.earlier);
    }).catch(() => { if (!controller.signal.aborted) fail(true); });
    return () => controller.abort();
  }, [api, before, retry]);

  return <section aria-label={scope.peer}>
    <h1>{scope.peer}</h1>
    <Roots messages={roots} open={open} />
    {Object.entries(attempts).map(([id, attempt]) => id !== root && attempt?.state === "unknown" &&
      <p key={id} role="alert">Delivery unconfirmed. <button onClick={() => open(id)}>Recover reply</button></p>)}
    {failed ? <button onClick={() => { fail(false); reload(n => n + 1); }}>Retry messages</button> : earlier && <button onClick={() => setBefore(earlier)}>Older messages</button>}
    {root && <Pane refreshers={refreshers} attempt={attempts[root]} save={attempt => save(root, attempt)} key={root} scope={scope} api={api} root={root} close={() => open(null)}
      sent={() => setRoots(old => old.map(m => m.id === root ? {...m, count: m.count + 1} : m))} />}
  </section>;
}

function Pane({ refreshers, attempt, save, api, root, scope, close, sent }: {
  refreshers: Refreshers; attempt?: Attempt; save: (attempt?: Attempt) => void;
  api: ReturnType<typeof personApi>; scope: Scope; root: string; close: () => void; sent: () => void;
}) {
  const pane = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState<Message[]>([]);
  const [parent, setParent] = useState<Message>();
  const pendingReply = useRef<string | null>(null);
  const paging = useRef<{ next: string | null; tail: string | null }>({ next: null, tail: null });
  const [revision, refresh] = useState(0);
  const [after, setAfter] = useState<string | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failed, fail] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api.thread(root, after, controller.signal).then(page => {
      if (controller.signal.aborted) return;
      setParent(page.parent);
      setRows(old => [...new Map([...old, ...page.replies].map(m => [m.id, m])).values()]);
      setNext(page.next);
      const tail = page.replies.at(-1)?.id ?? after;
      paging.current = { next: page.next, tail };
      // If POST settled before a stale last page, reconcile from its tail.
      if (pendingReply.current && page.replies.some(m => m.id === pendingReply.current)) {
        pendingReply.current = null;
      }
      if (pendingReply.current && !page.next) {
        pendingReply.current = null;
        setAfter(tail);
        refresh(n => n + 1);
      }
    }).catch(() => { if (!controller.signal.aborted) fail(true); });
    return () => controller.abort();
  }, [api, root, after, revision]);
  // The submitting pane may have closed. Only its currently mounted replacement
  // can reconcile a confirmation against the latest page in this exact scope.
  const keyForPane = JSON.stringify([scope.account, scope.workspace, scope.peer, root]);
  useLayoutEffect(() => {
    refreshers.set(keyForPane, replyId => {
      const latest = paging.current;
      if (latest.next) pendingReply.current = replyId;
      else {
        setAfter(latest.tail);
        refresh(n => n + 1);
      }
    });
    return () => { refreshers.delete(keyForPane); };
  }, [refreshers, keyForPane]);
  const key = JSON.stringify(["dm-read", scope.account, scope.workspace, scope.peer, root]);
  useEffect(() => {
    if (!rows.length || typeof IntersectionObserver === "undefined") return;
    const seen = new Set<string>();
    const observer = new IntersectionObserver(entries => {
      if (document.visibilityState !== "visible") return;
      for (const e of entries) if (e.isIntersecting) seen.add(e.target.getAttribute("data-reply")!);
      try {
        const previous = localStorage.getItem(key);
        const start = previous === null ? 0 : rows.findIndex(m => m.id === previous) + 1;
        if (previous && !start) return;
        const cursor = displayedThrough(previous, previous, rows.slice(start).map(m => m.id), seen);
        if (cursor && cursor !== previous) localStorage.setItem(key, cursor);
      } catch { /* Storage unavailable leaves the cursor unknown. */ }
    });
    pane.current?.querySelectorAll("[data-reply]").forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, [key, rows]);
  if (failed && !parent) return <button onClick={close}>Thread unavailable. Close</button>;
  if (!parent) return <button onClick={close}>Cancel loading thread</button>;
  return <div ref={pane}>
    <ThreadPane attempt={attempt} dismiss={() => save()} parent={parent} replies={rows} close={close} send={async (_, text) => {
      const key = attempt?.key ?? crypto.randomUUID();
      save({ text, key, state: "sending" });
      const reply = await api.reply(root, root, text, key).catch(error => {
        save({ text, key, state: "unknown" });
        throw error;
      });
      save();
      refreshers.get(keyForPane)?.(reply.id);
      sent();
    }} />
    {failed ? <button onClick={() => { fail(false); refresh(n => n + 1); }}>Retry replies</button> : next && <button onClick={() => setAfter(next)}>More replies</button>}
  </div>;
}
