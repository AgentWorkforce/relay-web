// Ask (round 3): the orchestration chat, the first thing you see. Every tool has a chat page now (Linear's
// Agent, Plane AI, Intercom, Remote, Langdock on Mobbin, 1 Dec): a question up top, one composer, a few
// suggestions as plain rows. Ours is about the team's agents – what they did, where they're stuck, where
// they ran into each other, what it cost – and each answer points to the page that has the detail.
//
// A prototype: the answers are written from the scenario's own data by a few rules, not by a model.
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ArrowRight, ArrowUp, Bot, CalendarDays, Check, ChevronLeft, ChevronRight, CircleAlert, Coins, GitCompareArrows, ListChecks, ListTodo, Plus, SquareTerminal, User, type LucideIcon } from "lucide-react";
import type { Overview, SessionItem } from "../operator/model";
import type { Go, Route } from "./App";
import { costOfAll, formatUSD } from "./cost";
import { healthOf, overlapsOf } from "./TasksPage";
import { resolutionOf } from "./overlaps2";
import { LogoIcon } from "../../../src/shell/brand";
import { ThinkingState, type ThinkingStep } from "../../../src/affectui/registry/thinking-state/component.clean";
import { DoneVisual, OverlapsVisual, SpendVisual, StuckVisual, VisualBoundary } from "./AskVisuals";
import { RelayLoader } from "./RelayLoader";
import "./ask.css";

type Link = { label: string; to: Route };
type Visual = "spend" | "done" | "stuck" | "overlaps";
/** One sentence, then a picture that fits the question (the cards and charts replace the lists) */
type Answer = { lines: ReactNode[]; links: Link[]; visual?: Visual };
/** A demo's own start (operator2/demos): a suggestion on top of the others, and its answer – null leaves the question to the usual rules */
export type AskDemo = {
  suggestion: { icon: LucideIcon; text: string; label: string };
  answer: (question: string) => (Answer & { steps: ThinkingStep[]; done: string }) | null;
};
type Turn = {
  id: number;
  question: string;
  parts: Part[];
  context: Context[];
  data: Overview;
  answer: Answer;
  steps: ThinkingStep[];
  shown: boolean;
  /** What the thinking line says once it's done, when it didn't look through the sessions */
  done?: string;
  /** An answer already given elsewhere (carried over): shown as it is, without thinking again */
  given?: ReactNode;
};

/**
 * What a question is about: a tag in the sentence itself, put there with "@" or the composer's "+"
 * ("What did [Leo Martin] do this week?"). Tags of one kind add up (two people = both of them); Backspace
 * right after a tag removes it whole.
 */
type ContextKind = "task" | "person" | "agent" | "session" | "time";
type Context = { kind: ContextKind; id: string; label: string };
/** A sent question as written: text with its tags in place */
type Part = string | Context;
/** A question as it was asked – what a chat in Recent chats keeps, to open it again */
export type AskedQuestion = { question: string; parts: Part[]; context: Context[] };
const KIND_ICON: Record<ContextKind, LucideIcon> = { task: ListTodo, person: User, agent: Bot, session: SquareTerminal, time: CalendarDays };
type Group = { kind: ContextKind; label: string; hint: string; options: { id: string; label: string; hint?: string }[] };
type Match = { group: string; context: Context; hint?: string };
const GROUP_TITLE: Record<ContextKind, string> = { person: "People", agent: "Agents", task: "Tasks", session: "Sessions", time: "Time" };
const MENTION_ORDER: ContextKind[] = ["person", "agent", "task", "session", "time"];

/** Everything an @ can point at, matching the query, grouped – a few of each kind */
function mentionsOf(groups: Group[], query: string): Match[] {
  const q = query.toLowerCase();
  return MENTION_ORDER.flatMap((kind) => {
    const g = groups.find((x) => x.kind === kind);
    if (!g) return [];
    return g.options
      .filter((o) => o.label.toLowerCase().includes(q))
      .slice(0, q ? 6 : 3)
      .map((o) => ({ group: GROUP_TITLE[kind], context: { kind, id: o.id, label: o.label }, hint: o.hint }));
  });
}

const SPANS = [
  { id: "1", label: "Today" },
  { id: "7", label: "This week" },
  { id: "30", label: "This month" },
];

/** The data narrowed to the picked context: only those tasks, sessions and overlaps */
function scoped(data: Overview, context: Context[]): Overview {
  let initiatives = data.initiatives;
  let overlaps = data.overlaps;
  const ids = (kind: ContextKind) => new Set(context.filter((c) => c.kind === kind).map((c) => c.id));
  const keep = (test: (x: SessionItem) => boolean) => {
    initiatives = initiatives.map((t) => ({ ...t, sessions: t.sessions.filter(test) })).filter((t) => t.sessions.length);
    overlaps = overlaps.filter((o) => o.sides.some(test));
  };
  const tasks = ids("task");
  if (tasks.size) {
    initiatives = initiatives.filter((t) => tasks.has(t.id));
    overlaps = overlaps.filter((o) => initiatives.some((t) => overlapsOf({ ...data, overlaps: [o] }, t).length));
  }
  const people = ids("person");
  if (people.size) keep((x) => !!x.person && people.has(x.person.id));
  const agents = ids("agent");
  if (agents.size) keep((x) => agents.has(x.agent));
  const sessions = ids("session");
  if (sessions.size) keep((x) => sessions.has(x.id));
  const spans = [...ids("time")].map(Number);
  if (spans.length) {
    const now = data.initiatives.reduce((m, t) => t.sessions.reduce((n, x) => Math.max(n, Date.parse(x.lastTs)), m), 0);
    const from = now - Math.max(...spans) * 86_400_000;
    keep((x) => Date.parse(x.lastTs) >= from);
    overlaps = overlaps.filter((o) => Date.parse(o.detectedAt) >= from);
  }
  return { ...data, initiatives, overlaps };
}

/** `label`: what the row shows when the text it sends is too long for one line */
const SUGGESTIONS: { icon: LucideIcon; text: string; label?: string }[] = [
  { icon: ListChecks, text: "What did the agents get done this week?" },
  { icon: CircleAlert, text: "Where are agents stuck right now?" },
  { icon: GitCompareArrows, text: "Which agents ran into each other?" },
  { icon: Coins, text: "What did the agents cost this week?" },
];

/** What the title rotates through – the things you can ask about */
const TOPICS = ["agents", "sessions", "tasks", "overlaps", "team", "spend"];

/**
 * One word at a time, sliding up into place every few seconds. The slot's width follows the word, so the
 * centred title doesn't jump; with reduced motion the words just swap.
 */
function Rotating({ words }: { words: string[] }) {
  const [i, setI] = useState(0);
  const [width, setWidth] = useState<number | null>(null);
  const measure = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const t = setInterval(() => setI((n) => (n + 1) % words.length), 2600);
    return () => clearInterval(t);
  }, [words.length]);
  // Measured again whenever the words' size changes – e.g. when the web font arrives after the first paint,
  // which clipped "agents" when it was measured with the fallback font
  const [sizes, setSizes] = useState(0);
  useEffect(() => {
    const el = measure.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setSizes((n) => n + 1));
    for (const child of el.children) watch.observe(child);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = measure.current?.children[i] as HTMLElement | undefined;
    if (el) setWidth(Math.ceil(el.getBoundingClientRect().width) + 1);
  }, [i, sizes]);
  return (
    <span className="ask-rotate" style={width ? { width } : undefined}>
      {words.map((w, n) => (
        <span key={w} className="ask-rotate__word" data-state={n === i ? "in" : n === (i - 1 + words.length) % words.length ? "out" : "next"}>
          {w}
        </span>
      ))}
      <span ref={measure} className="ask-rotate__measure">
        {words.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </span>
    </span>
  );
}

/** The rules behind the prototype's answers: a few keywords pick what to look up */
function answerOf(data: Overview, question: string, narrowed = false): Answer {
  const a = answerFor(data, question);
  // Nothing left after narrowing: say so instead of "0 tasks"
  if (narrowed && !data.initiatives.length)
    return { lines: ["Nothing matches that context – no sessions of that task, person or time. Remove a chip to widen it."], links: [] };
  return a;
}

function answerFor(data: Overview, question: string): Answer {
  const q = question.toLowerCase();
  const tasks = data.initiatives;
  if (/stuck|block|risk|wait/.test(q)) {
    const stuck = tasks.filter((t) => healthOf(data, t) === "at-risk");
    if (!stuck.length) return { lines: ["Nothing is stuck right now – every task's agents are moving."], links: [{ label: "Open tasks", to: { page: "tasks" } }] };
    return {
      lines: [`${stuck.length} ${stuck.length === 1 ? "task is" : "tasks are"} held up. Here's what each is waiting on:`],
      links: [],
      visual: "stuck",
    };
  }
  if (/overlap|collid|same|each other|conflict/.test(q)) {
    if (!data.overlaps.length) return { lines: ["No agents ran into each other here."], links: [] };
    const open = data.overlaps.filter((o) => !resolutionOf(o).resolved);
    return {
      lines: [
        `${data.overlaps.length} overlaps – ${data.overlaps.length - open.length} settled, ${open.length} still open${open.length ? ":" : "."}`,
      ],
      links: [{ label: "Open overlaps", to: { page: "overlaps" } }],
      visual: "overlaps",
    };
  }
  if (/cost|spend|spent|\$|money|token/.test(q)) {
    const rows = tasks.map((t) => ({ t, cost: costOfAll(t.sessions) ?? 0 })).sort((a, b) => b.cost - a.cost);
    const total = rows.reduce((sum, r) => sum + r.cost, 0);
    return {
      lines: [
        `About ${formatUSD(total)} across ${tasks.length} tasks${rows[0] ? ` – most of it on ${rows[0].t.name} (${formatUSD(rows[0].cost)})` : ""}.`,
      ],
      links: [{ label: "Open the report", to: { page: "report" } }],
      visual: "spend",
    };
  }
  if (/done|did|work|progress|ship|happen|summar|week|today/.test(q)) {
    const sessions = tasks.reduce((sum, t) => sum + t.sessions.length, 0);
    return {
      lines: [`${sessions} agent sessions moved ${tasks.length} tasks forward. The latest:`],
      links: [
        { label: "Open tasks", to: { page: "tasks" } },
        { label: "See the timeline", to: { page: "timeline" } },
      ],
      visual: "done",
    };
  }
  return {
    lines: ["I can tell you what the team's agents did, where they're stuck, where they ran into each other and what it cost. Try asking about one of those."],
    links: [],
  };
}

/**
 * `carry`: a question asked somewhere else (the desktop's inline ask line) that continues here – asked once per id.
 * Optional; the operator prototype doesn't pass it.
 */
export function AskPage({
  data,
  go,
  carry,
  history,
  onAsk,
  demo,
}: {
  data: Overview;
  go: Go;
  carry?: { id: number; question: string; answer?: ReactNode };
  /** An earlier chat, opened again from Recent chats: its answers show as they are, without thinking again */
  history?: AskedQuestion[];
  /** Each question asked here – so the chat can be kept and opened again */
  onAsk?: (q: AskedQuestion) => void;
  /** The web's Demo mode only */
  demo?: AskDemo;
}) {
  const [turns, setTurns] = useState<Turn[]>(() =>
    (history ?? []).map((q, i) => {
      const narrowed = scoped(data, q.context);
      return { id: i + 1, question: q.question, parts: q.parts, context: q.context, data: narrowed, answer: demo?.answer(q.question) ?? answerOf(narrowed, q.question, q.context.length > 0), steps: [], shown: true };
    }),
  );
  const [draft, setDraft] = useState("");
  // The composer is an editor: text with tags in it. Its text and tags are read back after every change
  const [context, setContext] = useState<Context[]>([]);
  const editor = useRef<HTMLDivElement>(null);
  const caret = useRef<Range | null>(null);
  const picked = (kind: ContextKind, id: string) => context.some((x) => x.kind === kind && x.id === id);
  const keepCaret = () => {
    const sel = getSelection();
    if (sel?.rangeCount && editor.current?.contains(sel.anchorNode)) caret.current = sel.getRangeAt(0).cloneRange();
  };
  const sync = () => {
    const el = editor.current;
    if (!el) return;
    const { text, tags } = readEditor(el);
    setDraft(text);
    setContext(tags);
    keepCaret();
    // "@" right before the caret opens the search; the text after it is the query
    const sel = getSelection();
    const node = sel?.anchorNode;
    const before = node?.nodeType === Node.TEXT_NODE && el.contains(node) ? (node.textContent ?? "").slice(0, sel!.anchorOffset) : "";
    const m = /(^|\s)@([^\s@]*)$/.exec(before);
    setMention(m ? m[2] : null);
    setActive(0);
  };
  /** Puts a tag where the caret was – over the "@query" when it comes from the search */
  const insertTag = (c: Context, overQuery: boolean) => {
    const el = editor.current;
    if (!el) return;
    el.focus();
    let range = caret.current && el.contains(caret.current.startContainer) ? caret.current : null;
    if (!range) {
      range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
    }
    if (overQuery && range.startContainer.nodeType === Node.TEXT_NODE) {
      const text = range.startContainer.textContent ?? "";
      const at = text.slice(0, range.startOffset).lastIndexOf("@");
      if (at >= 0) range.setStart(range.startContainer, at);
    }
    range.deleteContents();
    const tag = tagElement(c);
    const space = document.createTextNode("\u00a0");
    range.insertNode(space);
    range.insertNode(tag);
    const after = document.createRange();
    after.setStartAfter(space);
    after.collapse(true);
    const sel = getSelection();
    sel?.removeAllRanges();
    sel?.addRange(after);
    sync();
  };

  // The "+" menu: what there is to point a question at
  const people = new Map<string, string>();
  for (const t of data.initiatives) for (const x of t.sessions) if (x.person) people.set(x.person.id, x.person.name);
  const agents = new Map<string, string>();
  for (const t of data.initiatives) for (const x of t.sessions) agents.set(x.agent, x.source);
  const recent = data.initiatives
    .flatMap((t) => t.sessions)
    .sort((a, b) => b.lastTs.localeCompare(a.lastTs))
    .slice(0, 8);
  const groups: Group[] = [
    {
      kind: "task",
      label: "Task",
      hint: "One task and its agents",
      options: data.initiatives.map((t) => ({ id: t.id, label: t.name })),
    },
    {
      kind: "person",
      label: "Person",
      hint: "Only one person's agents",
      options: [...people].map(([id, name]) => ({ id, label: name })),
    },
    {
      kind: "agent",
      label: "Agent",
      hint: "One agent's sessions",
      options: [...agents].map(([name, source]) => ({ id: name, label: name, hint: source })),
    },
    {
      kind: "session",
      label: "Session",
      hint: "One of the latest sessions",
      options: recent.map((x) => ({ id: x.id, label: x.title, hint: [x.person?.name, x.agent && `@${x.agent}`].filter(Boolean).join(" · ") })),
    },
    { kind: "time", label: "Time", hint: "Today, this week or this month", options: SPANS },
  ];
  const [tray, setTray] = useState(false);
  // "@" in the text opens the tray as a search across everything – the text after it is the query
  const [mention, setMention] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const matches = mention === null ? [] : mentionsOf(groups, mention);
  const pickMention = (c: Context) => insertTag(c, true);
  const end = useRef<HTMLDivElement>(null);

  const ask = (question: string, parts: Part[] = [question], asked: Context[] = []) => {
    const text = question.trim();
    if (!text) return;
    const id = Date.now();
    const narrowed = scoped(data, asked);
    // The answer is ready at once; the thinking steps play first, then it shows
    const own = demo?.answer(text);
    const answer = own ?? answerOf(narrowed, text, asked.length > 0);
    // The steps are made once: a new array on every render would start the thinking over
    setTurns((t) => [...t, { id, question: text, parts, context: asked, data: narrowed, answer, steps: own?.steps ?? stepsOf(narrowed, answer), done: own?.done, shown: false }]);
    setDraft("");
    onAsk?.({ question: text, parts, context: asked });
  };
  const carried = useRef(0);
  useEffect(() => {
    if (!carry || carried.current === carry.id) return;
    carried.current = carry.id;
    if (!carry.answer) return ask(carry.question);
    // Already answered where it was asked: that answer moves over as the conversation's first turn
    const text = carry.question.trim();
    setTurns((t) => [
      ...t,
      { id: carry.id, question: text, parts: [text], context: [], data, answer: answerOf(data, text, false), steps: [], shown: true, given: carry.answer },
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asks once per carried question
  }, [carry]);
  /** Sends what's in the editor – its text, and its tags as the question's context – then empties it */
  const send = () => {
    const el = editor.current;
    if (!el) return;
    const { text, tags, parts } = readEditor(el);
    if (!text.trim()) return;
    ask(text, parts, tags);
    el.innerHTML = "";
    sync();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send();
  };
  // braces, not an arrow's value: scrollIntoView returns a promise in newer browsers, and an effect must not
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [turns]);
  // The composer moves to the bottom after the first question – keep typing there
  const started = turns.length > 0;
  useEffect(() => {
    editor.current?.focus();
  }, [started]);

  const composer = (
    <div className="ask-composer">
      <Tray
        open={tray || mention !== null}
        up={turns.length > 0}
        groups={groups}
        picked={picked}
        search={mention === null ? null : { query: mention, matches, active, onPick: pickMention, onHover: setActive }}
        onPick={(c) => {
          setTray(false);
          insertTag(c, false);
        }}
        onClose={() => {
          setTray(false);
          setMention(null);
        }}
      />
    <form className="ask-box" onSubmit={submit}>
      <div
        ref={editor}
        className="ask-input"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Ask Agent Relay"
        data-placeholder="Ask anything, or type @ to point at a person, agent or session…"
        data-empty={!draft && !context.length ? "" : undefined}
        data-start={turns.length ? undefined : ""}
        onInput={sync}
        onKeyUp={keepCaret}
        onMouseUp={keepCaret}
        onPaste={(e) => {
          // Plain text only – no markup from elsewhere in the editor
          e.preventDefault();
          document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
        }}
        onKeyDown={(e) => {
          // While the @ search is open, the arrows move through it and Enter or Tab picks
          if (mention !== null && matches.length) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (a + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              pickMention(matches[active].context);
              return;
            }
          }
          if (e.key === "Escape" && mention !== null) {
            setMention(null);
            return;
          }
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
      />
      <div className="ask-box__bar">
        <button
          type="button"
          className="v2-icon-btn ask-plus"
          aria-label="Add context"
          title="Add context"
          aria-expanded={tray}
          onClick={(e) => {
            // Closing with the same button ends the composer's focus too – nothing is being written
            if (tray) e.currentTarget.blur();
            setTray((o) => !o);
          }}
        >
          <Plus size={16} aria-hidden="true" />
        </button>
        <button type="submit" className="ask-send" aria-label="Send" disabled={!draft.trim()}>
          <ArrowUp size={16} aria-hidden="true" />
        </button>
      </div>
    </form>
    </div>
  );

  // Before the first question: the question, the composer, the suggestions – nothing else
  if (!turns.length)
    return (
      <div className="ask ask--start">
        <div className="ask-start">
          <h2 className="ask-title" aria-label="Ask about your agents">
            <span aria-hidden="true">
              <LogoIcon className="ask-logo" />
              Ask about your <Rotating words={TOPICS} />
            </span>
          </h2>
          {composer}
          <div className="ask-suggest">
            <span className="ask-suggest__head">Suggestions</span>
            {[...(demo ? [demo.suggestion] : []), ...SUGGESTIONS].map(({ icon: Icon, text, label }) => (
              <button key={text} type="button" className="ask-suggest__row" onClick={() => ask(text)}>
                <Icon size={16} aria-hidden="true" />
                <span>{label ?? text}</span>
                <ArrowRight size={14} aria-hidden="true" className="ask-suggest__go" />
              </button>
            ))}
          </div>
        </div>
      </div>
    );

  return (
    <div className="ask ask--thread">
      <div className="ask-thread">
        {turns.map((t) => (
          <div key={t.id} className="ask-turn">
            <div className="ask-q">
              {t.parts.map((part, i) => (typeof part === "string" ? <Fragment key={i}>{part}</Fragment> : <Chip key={i} c={part} />))}
            </div>
            <div className="ask-a">
              <div className="ask-a__body">
              {t.given ? (
                <div className="ask-a__answer">{t.given}</div>
              ) : (
                <>
                {t.steps.length > 0 && (
                <ThinkingState
                  steps={t.steps}
                  stepMs={550}
                  collapseOnDone
                  mark={<RelayLoader />}
                  doneLabel={t.done ?? `Looked through ${t.data.initiatives.reduce((n, x) => n + x.sessions.length, 0)} sessions`}
                  onDone={() => setTurns((list) => list.map((x) => (x.id === t.id ? { ...x, shown: true } : x)))}
                />
                )}
              {t.shown && (
                <div className="ask-a__answer">
                  {t.answer.lines.map((line, i) => (typeof line === "string" ? <p key={i}>{line}</p> : line))}
                  <VisualBoundary>
                    {t.answer.visual === "spend" && <SpendVisual data={t.data} />}
                    {t.answer.visual === "done" && <DoneVisual data={t.data} go={go} />}
                    {t.answer.visual === "stuck" && <StuckVisual data={t.data} go={go} />}
                    {t.answer.visual === "overlaps" && <OverlapsVisual data={t.data} go={go} />}
                  </VisualBoundary>
                  {t.answer.links.length > 0 && (
                    <div className="ask-links">
                      {t.answer.links.map((l) => (
                        <button key={l.label} type="button" className="ask-link" onClick={() => go(l.to)}>
                          {l.label}
                          <ArrowRight size={12} aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
                </>
              )}
              </div>
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="ask-dock">{composer}</div>
    </div>
  );
}

/** A picked context: its kind's icon and its name, with an × while it's still in the composer */
function Chip({ c }: { c: Context }) {
  const Icon = KIND_ICON[c.kind];
  return (
    <span className="ask-chip">
      <Icon size={12} aria-hidden="true" />
      <span className="ask-chip__label" title={c.label}>
        {c.label}
      </span>
    </span>
  );
}

/** A tag in the editor: the same chip, as one piece the caret can't enter – Backspace takes it whole */
function tagElement(c: Context) {
  const tag = document.createElement("span");
  tag.className = "ask-chip";
  tag.contentEditable = "false";
  tag.title = c.label;
  tag.dataset.kind = c.kind;
  tag.dataset.id = c.id;
  tag.dataset.label = c.label;
  const Icon = KIND_ICON[c.kind];
  tag.innerHTML = renderToStaticMarkup(<Icon size={12} aria-hidden="true" />);
  const label = document.createElement("span");
  label.className = "ask-chip__label";
  label.textContent = c.label;
  tag.append(label);
  return tag;
}

/** The editor read back: its text (tags as their names), its tags, and both in order */
function readEditor(el: HTMLElement) {
  const parts: Part[] = [];
  const tags: Context[] = [];
  const push = (text: string) => {
    if (!text) return;
    if (typeof parts.at(-1) === "string") parts[parts.length - 1] += text;
    else parts.push(text);
  };
  const walk = (node: Node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) push((child.textContent ?? "").replace(/\u00a0/g, " "));
      else if (child instanceof HTMLElement && child.dataset.kind) {
        const c = { kind: child.dataset.kind as ContextKind, id: child.dataset.id ?? "", label: child.dataset.label ?? "" };
        tags.push(c);
        parts.push(c);
      } else if (child instanceof HTMLElement && child.tagName === "BR") push("\n");
      else if (child instanceof HTMLElement) {
        if (child.tagName === "DIV" && parts.length) push("\n");
        walk(child);
      }
    }
  };
  walk(el);
  const text = parts.map((p) => (typeof p === "string" ? p : p.label)).join("");
  return { text, tags, parts };
}

/**
 * The "+" tray, after the composer in affectUI's Chat Composer and ChatGPT: a panel as wide and as round as
 * the composer that unfolds out of it – above it once a chat is under way, below the start page's composer
 * (where the title would be in the way). First what to point the question at, then the choices of that kind.
 */
function Tray({
  open,
  up,
  groups,
  picked,
  search,
  onPick,
  onClose,
}: {
  open: boolean;
  up: boolean;
  groups: Group[];
  picked: (kind: ContextKind, id: string) => boolean;
  search: { query: string; matches: Match[]; active: number; onPick: (c: Context) => void; onHover: (i: number) => void } | null;
  onPick: (c: Context) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<ContextKind | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  // Every opening starts at the top level
  useEffect(() => {
    if (open) setKind(null);
  }, [open]);
  // Escape or a click outside the composer closes it
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const down = (e: PointerEvent) => {
      const root = panel.current?.closest(".ask-composer");
      if (root && !root.contains(e.target as Node)) onClose();
    };
    addEventListener("keydown", key);
    addEventListener("pointerdown", down);
    return () => {
      removeEventListener("keydown", key);
      removeEventListener("pointerdown", down);
    };
  }, [open, onClose]);
  const group = groups.find((g) => g.kind === kind);
  return (
    <div ref={panel} className="ask-tray" data-open={open} data-up={up} inert={!open} role="dialog" aria-label="Ask about">
      <div className="ask-tray__inner" key={search ? "search" : (kind ?? "top")}>
        {search ? (
          search.matches.length ? (
            search.matches.map((m, i) => {
              const Icon = KIND_ICON[m.context.kind];
              const first = i === 0 || search.matches[i - 1].context.kind !== m.context.kind;
              return (
                <Fragment key={`${m.context.kind}-${m.context.id}`}>
                  {first && <span className="ask-tray__title">{m.group}</span>}
                  <button
                    type="button"
                    className="ask-tray__row"
                    data-active={i === search.active || undefined}
                    onPointerEnter={() => search.onHover(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => search.onPick(m.context)}
                  >
                    <Icon size={16} aria-hidden="true" className="ask-tray__icon" />
                    <span className="ask-tray__name" title={m.context.label}>
                      {m.context.label}
                    </span>
                    {m.hint && <span className="ask-tray__hint">{m.hint}</span>}
                  </button>
                </Fragment>
              );
            })
          ) : (
            <span className="ask-tray__empty">Nothing called “{search.query}”</span>
          )
        ) : group ? (
          <>
            <button type="button" className="ask-tray__back" onClick={() => setKind(null)}>
              <ChevronLeft size={14} aria-hidden="true" />
              {group.label}
            </button>
            {group.options.map((o) => {
              const on = picked(group.kind, o.id);
              return (
                <button key={o.id} type="button" className="ask-tray__row" aria-pressed={on} onClick={() => onPick({ kind: group.kind, id: o.id, label: o.label })}>
                  <span className="ask-tray__name">{o.label}</span>
                  {o.hint && <span className="ask-tray__hint">{o.hint}</span>}
                  {on && <Check size={14} aria-hidden="true" className="ask-tray__check" />}
                </button>
              );
            })}
          </>
        ) : (
          <>
            <span className="ask-tray__title">Ask about</span>
            {groups.map((g) => {
              const Icon = KIND_ICON[g.kind];
              return (
                <button key={g.kind} type="button" className="ask-tray__row" onClick={() => setKind(g.kind)}>
                  <Icon size={16} aria-hidden="true" className="ask-tray__icon" />
                  <span className="ask-tray__name">{g.label}</span>
                  <span className="ask-tray__hint">{g.hint}</span>
                  <ChevronRight size={14} aria-hidden="true" className="ask-tray__more" />
                </button>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}

/** What the Orchestrator shows while it "works": where it looked, then what it does with it */
function stepsOf(data: Overview, answer: Answer): ThinkingStep[] {
  const tasks = data.initiatives;
  const sessions = tasks.reduce((n, x) => n + x.sessions.length, 0);
  return [
    {
      kind: "search",
      label: "Searched",
      activeLabel: "Searching the sessions",
      sources: tasks.slice(0, 3).map((x) => ({ label: x.name })),
      moreSources: tasks.slice(3).map((x) => ({ label: x.name })),
    },
    { kind: "step", label: `Reading ${sessions} session summaries` },
    { kind: "step", label: answer.visual === "spend" ? "Adding up the cost" : answer.visual ? "Putting it together" : "Writing the answer" },
  ];
}
