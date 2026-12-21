// The Orchestrator's ask line (Khaliq, 30.11. and 07.12.: an agent that "sees and can control the app" – the
// Orchestrator page for longer conversations, plus this line above the session list and the session's transcript
// for quick questions about what you're looking at). Its answers act: they filter the list, open a session or
// prepare a message to an agent, and "Continue in Orchestrator" takes the question to the page.
// A prototype: the answers are written from the sessions by a few rules, not by a model.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ArrowUp, Filter, MessageSquare, Waypoints, X } from "lucide-react";
import { HarnessLogo } from "../operator/WeekPanel";
import { MACHINES, machineName, ME, STATUS_LABEL, TASK_NAMES, type DesktopSession } from "./model";
import { desktopDemo } from "../demo";
import { SENTENCE_TASK } from "./demos/todos-data";
import { TaskCard } from "./demos/TaskCard";

/** What the panel is looking at: the session list as filtered now, or one session */
export type OrchScope = { kind: "list"; label: string; query: string; rows: DesktopSession[] } | { kind: "session"; s: DesktopSession };

type Action =
  | { kind: "filter"; label: string; query: string }
  | { kind: "open"; s: DesktopSession }
  | { kind: "message"; s: DesktopSession; draft: string };
type Answer = { text: ReactNode; actions: Action[] };
type Turn = { id: number; question: string; scope: string; answer: Answer | null };

export type OrchActions = {
  filter: (query: string) => void;
  open: (id: string) => void;
  message: (sessionId: string, draft: string) => void;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const where = (s: DesktopSession) => (s.owner === ME ? machineName(String(s.machine)) : s.owner);
const STATUS_DRAFT = "Quick status update, please: what's done, what's left, and is anything blocking you?";

function suggestionsFor(scope: OrchScope): string[] {
  if (scope.kind === "session")
    return [`Summarise this session`, `Ask @${scope.s.agentName} for a status update`, `What else is related to this?`];
  return [
    scope.rows.length === 1 ? "Summarise this session" : `Summarise these ${plural(scope.rows.length, "session")}`,
    "Which ones need me?",
    "What's running on my other machines?",
  ];
}

/** The rules behind the answers: a few keywords pick what to look up, always within what you are looking at */
function answer(question: string, scope: OrchScope, all: DesktopSession[]): Answer {
  const q = question.toLowerCase();
  const has = (...w: string[]) => w.some((x) => q.includes(x));
  // Demo 3, step 1: a sentence about work still to do becomes a task (no preset suggestion for it)
  if (desktopDemo() && SENTENCE_TASK.match.test(question)) return { text: <TaskCard />, actions: [] };

  if (scope.kind === "session") {
    const s = scope.s;
    if (has("status", "update", "ask @", "message", "tell"))
      return {
        text: (
          <p>
            I wrote a message to <b>@{s.agentName}</b>. Check it and send it – the answer lands in this session.
          </p>
        ),
        actions: s.messages ? [{ kind: "message", s, draft: STATUS_DRAFT }] : [],
      };
    if (has("related", "similar", "else", "same"))
      return related(s, all);
    // Summarise (the default for one session)
    return {
      text: (
        <>
          <p>
            <b>{s.title}</b> – {STATUS_LABEL[s.status].toLowerCase()}, {s.harness === "codex" ? "Codex" : "Claude Code"} on {where(s)}
            {s.spawnedBy ? `, started by ${s.spawnedBy}` : ""}.
          </p>
          {s.item.prompt && <p className="dk-orch__quote">Asked: {s.item.prompt}</p>}
          {s.item.result && <p>{s.item.result}</p>}
        </>
      ),
      actions: [
        ...(s.messages ? [{ kind: "message" as const, s, draft: STATUS_DRAFT }] : []),
        ...(s.task ? [{ kind: "filter" as const, label: `Show the ${TASK_NAMES[s.task] ?? "task"} sessions`, query: `task:${s.task} ` }] : []),
      ],
    };
  }

  const rows = scope.rows;
  if (!rows.length)
    return { text: <p>There's nothing in this list to look at. Clear the filters and ask again.</p>, actions: scope.query ? [{ kind: "filter", label: "Show all sessions", query: "" }] : [] };

  if (has("machine", "other", "where"))
    return {
      text: (
        <>
          <p>Your sessions by machine:</p>
          <ul>
            {MACHINES.map((m) => {
              const on = all.filter((s) => s.owner === ME && s.machine === m.id && !s.hidden);
              const running = on.filter((s) => s.status === "active").length;
              return (
                <li key={m.id}>
                  <b>{m.name}</b>
                  {m.here ? " (this Mac)" : ""}: {plural(on.length, "session")}
                  {running ? `, ${running} running now` : ""}
                </li>
              );
            })}
          </ul>
        </>
      ),
      actions: MACHINES.filter((m) => !m.here).map((m) => ({ kind: "filter" as const, label: `Show ${m.name}`, query: `machine:${m.id}` })),
    };

  if (has("need", "stuck", "block", "waiting", "attention"))
    return needsMe(rows);

  if (has("running", "active", " now"))
    return running(rows);

  // Summarise (the default for a list)
  const by = (st: string) => rows.filter((s) => s.status === st).length;
  const active = by("active");
  const idle = by("idle");
  const finished = by("finished");
  const archived = by("archived");
  const people = new Set(rows.filter((s) => s.owner !== ME).map((s) => s.owner));
  const tasks = new Map<string, number>();
  rows.forEach((s) => s.task && tasks.set(s.task, (tasks.get(s.task) ?? 0) + 1));
  const top = [...tasks].sort((a, b) => b[1] - a[1])[0];
  return {
    text: (
      <>
        <p>
          {plural(rows.length, "session")}: {[active && `${active} running`, idle && `${idle} waiting for a reply`, finished && `${finished} finished`, archived && `${archived} archived`].filter(Boolean).join(", ") || "none running"}.
          {people.size > 0 && ` ${plural(people.size, "teammate")} ${people.size === 1 ? "is" : "are"} in here too.`}
        </p>
        {top && (
          <p>
            Most of it is <b>{TASK_NAMES[top[0]] ?? top[0]}</b> ({plural(top[1], "session")}).
          </p>
        )}
      </>
    ),
    actions: [
      ...(active ? [{ kind: "filter" as const, label: `Show the ${active} running`, query: "is:active" }] : []),
      ...(idle ? [{ kind: "filter" as const, label: `Show the ${idle} waiting`, query: "is:idle" }] : []),
      ...(top ? [{ kind: "filter" as const, label: `Show ${TASK_NAMES[top[0]] ?? "that task"}`, query: `task:${top[0]} ` }] : []),
    ],
  };
}

function needsMe(rows: DesktopSession[]): Answer {
  const waiting = rows.filter((s) => s.status === "idle" && s.owner === ME).slice(0, 3);
  const retry = rows.filter((s) => s.upload === "retry" && s.owner === ME);
  if (!waiting.length && !retry.length) return { text: <p>Nothing here is waiting on you.</p>, actions: [] };
  return {
    text: (
      <>
        {waiting.length > 0 && <p>{plural(waiting.length, "session")} stopped and {waiting.length === 1 ? "waits" : "wait"} for your reply:</p>}
        {retry.length > 0 && <p>{plural(retry.length, "upload")} keeps failing – {retry.map((s) => s.title).join(", ")}.</p>}
      </>
    ),
    actions: [...waiting.map((s) => ({ kind: "open" as const, s })), ...retry.slice(0, 1).map((s) => ({ kind: "open" as const, s }))],
  };
}

function running(rows: DesktopSession[]): Answer {
  const on = rows.filter((s) => s.status === "active");
  if (!on.length) return { text: <p>Nothing in this list is running right now.</p>, actions: [] };
  return {
    text: <p>{plural(on.length, "session")} {on.length === 1 ? "is" : "are"} running now:</p>,
    actions: [...on.slice(0, 4).map((s) => ({ kind: "open" as const, s })), ...(on.length > 4 ? [{ kind: "filter" as const, label: `Show all ${on.length}`, query: "is:active" }] : [])],
  };
}

function related(s: DesktopSession, all: DesktopSession[]): Answer {
  const same = all.filter((x) => x.id !== s.id && !x.hidden && ((s.task && x.task === s.task) || x.project === s.project));
  if (!same.length) return { text: <p>Nothing else touches this work right now.</p>, actions: [] };
  const team = same.filter((x) => x.owner !== ME);
  return {
    text: (
      <p>
        {plural(same.length, "other session")} {s.task ? <>belong to <b>{TASK_NAMES[s.task] ?? "the same task"}</b> or </> : ""}work in <b>{s.project}</b>
        {team.length ? ` – ${team.length} of them ${team.length === 1 ? "is" : "are"} a teammate's, worth a look before you overlap.` : "."}
      </p>
    ),
    actions: [
      ...same.slice(0, 3).map((x) => ({ kind: "open" as const, s: x })),
      ...(s.task ? [{ kind: "filter" as const, label: "Show them all", query: `task:${s.task} ` }] : [{ kind: "filter" as const, label: "Show them all", query: `project:${s.project}` }]),
    ],
  };
}

const scopeLabel = (scope: OrchScope) =>
  scope.kind === "session" ? scope.s.title : scope.label;

/** The buttons under an answer: each one acts on the app – filter the list, open a session, prepare a message */
function Acts({ actions, run }: { actions: Action[]; run: (a: Action) => void }) {
  if (!actions.length) return null;
  return (
    <div className="dk-orch__acts">
      {actions.map((a, i) => (
        <button key={i} type="button" className={`dk-orch__act dk-orch__act--${a.kind}`} onClick={() => run(a)}>
          {a.kind === "filter" ? (
            <>
              <Filter size={14} aria-hidden="true" />
              <span>{a.label}</span>
            </>
          ) : a.kind === "open" ? (
            <>
              <HarnessLogo source={a.s.harness} />
              <span title={a.s.title}>{a.s.title}</span>
              <small>{where(a.s)}</small>
            </>
          ) : (
            <>
              <MessageSquare size={14} aria-hidden="true" />
              <span>Message @{a.s.agentName}</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}

/**
 * One line to ask, right above what it is about – the session list or the session's transcript – and the answer
 * appears in place, between the question and the list. One answer at a time: a new question replaces it,
 * × puts it away, "Continue in Orchestrator" carries it on to the page. (Mobbin: Featurebase's "Ask AI".)
 */
export function OrchestratorInline({
  scope,
  all,
  act,
  onContinue,
}: {
  scope: OrchScope;
  all: DesktopSession[];
  act: OrchActions;
  /** Takes the question and its answer to the Orchestrator page, where the conversation goes on */
  onContinue: (question: string, answer: ReactNode) => void;
}) {
  const [draft, setDraft] = useState("");
  const [focus, setFocus] = useState(false);
  // Focus anywhere in the ask area (field or a suggestion), so Tab can move from the field onto the suggestions
  const [inside, setInside] = useState(false);
  const [turn, setTurn] = useState<Turn | null>(null);
  const next = useRef(1);
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(pending.current), []);

  const ask = (text: string) => {
    const question = text.trim();
    if (!question) return;
    const id = next.current++;
    const a = answer(question, scope, all);
    setTurn({ id, question, scope: scopeLabel(scope), answer: null });
    setDraft("");
    clearTimeout(pending.current);
    pending.current = setTimeout(() => setTurn((t) => (t && t.id === id ? { ...t, answer: a } : t)), 450);
  };
  const run = (a: Action) => {
    if (a.kind === "filter") act.filter(a.query);
    else if (a.kind === "open") act.open(a.s.id);
    else act.message(a.s.id, a.draft);
  };
  const count = scope.kind === "list" ? plural(scope.rows.length, "session") : "";

  return (
    <div
      className="dk-inask"
      data-scope={scope.kind}
      onFocus={() => setInside(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setInside(false)}
    >
      <form
        className="dk-inask__bar"
        data-focus={focus || undefined}
        onSubmit={(e) => {
          e.preventDefault();
          ask(draft);
        }}
      >
        <Waypoints size={16} aria-hidden="true" className="dk-inask__mark" />
        <input
          className="dk-inask__field"
          value={draft}
          aria-label="Ask the Orchestrator"
          placeholder={scope.kind === "session" ? "Ask the Orchestrator about this session…" : `Ask the Orchestrator about these ${count}…`}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          onKeyDown={(e) => e.key === "Escape" && (setDraft(""), e.currentTarget.blur())}
        />
        <kbd className="dk-inask__key" aria-hidden="true">
          ⌘J
        </kbd>
        <button type="submit" className="dk-orch__send" aria-label="Ask" disabled={!draft.trim()}>
          <ArrowUp size={14} />
        </button>
      </form>

      {/* Suggestions while the field is focused and empty – mousedown keeps the focus, so a click lands */}
      {inside && !draft && !turn && (
        <div className="dk-inask__suggest">
          {suggestionsFor(scope).map((s) => (
            <button key={s} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => ask(s)}>
              {s}
            </button>
          ))}
        </div>
      )}

      {turn && (
        <section className="dk-inask__card" aria-label="Orchestrator answer" aria-live="polite">
          <header className="dk-inask__head">
            <p className="dk-inask__q">
              <span dir="auto">{turn.question}</span>
              {/* What it answered about – the list may have changed since (an action filters it) */}
              {/* On its own line under the question, instead of after a dot */}
              <span className="dk-inask__about" title={turn.scope}>
                {turn.scope}
              </span>
            </p>
            <button type="button" className="dk-iconbtn" aria-label="Dismiss answer" title="Dismiss" onClick={() => setTurn(null)}>
              <X size={14} />
            </button>
          </header>
          {turn.answer ? (
            <div className="dk-orch__a">
              {turn.answer.text}
              <Acts actions={turn.answer.actions} run={run} />
              <button type="button" className="dk-inask__more" onClick={() =>
                  turn.answer &&
                  onContinue(
                    turn.question,
                    <div className="dk-orch__a dk-orch__a--carried">
                      {turn.answer.text}
                      <Acts actions={turn.answer.actions} run={run} />
                    </div>,
                  )
                }>
                Continue in Orchestrator <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <p className="dk-orch__thinking" role="status">
              Looking at {scope.kind === "session" ? "the session" : count}…
            </p>
          )}
        </section>
      )}
    </div>
  );
}
