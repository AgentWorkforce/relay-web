// What the Orchestrator reads, written from the same sessions, agents and requests as every other page, so its
// answers name the tasks, counts and blockers you see in Chats, Agents, Sessions and the Inbox (Florian, 23.12.:
// all data in the desktop app belongs together). The texts of the sample's own tasks stay where nothing else says more.
import type { Initiative, Overview, SessionItem } from "../operator/model";
import type { Overlap } from "../operator/overlaps";
import type { InboxRequest } from "./inbox";
import { ME, TASK_NAMES, type DesktopSession } from "./model";

type TaskText = Pick<Initiative, "goal" | "progress" | "nextStep">;
/** What each piece of work is for and where it stands, in line with its agents' messages in Chats */
const TEXT: Record<string, TaskText> = {
  "upload-reliability": {
    goal: "Stop the upload tests from failing on CI and make reconnects gentler on the broker.",
    progress: "The upload tests pass 20 of 20 runs; the sync tests are being changed the same way",
    nextStep: "Mark the pull request ready once the retry question is answered.",
  },
  "edge-cache": {
    goal: "Serve assets from the new edge cache, on staging first.",
    progress: "The asset workers build and pass their tests; staging is still to come",
    nextStep: "Check the cache headers on staging.",
  },
  "settings-search": {
    goal: "Find any setting by its name or by what it does.",
    progress: "Search is done and reviewed; the new GTK folders are documented",
    nextStep: "Merge the search into main.",
  },
  // Demo mode's own story (demos/approvals-data.ts)
  "aws-migration": {
    goal: "Move staging to a new cluster on EKS.",
    progress: "The staging cluster is written and planned; nothing is applied yet",
    nextStep: "Apply the plan to staging.",
  },
  // The settings entry itself is Settings search's work: what's left here is the first-run setup
  "initiative-3": {
    goal: "Make the first-run setup clear without help.",
    progress: "First-run setup reviewed; two labels still need clearer wording",
    nextStep: "Review the setup labels.",
  },
};

const itemOf = (s: DesktopSession): SessionItem => ({ ...s.item, title: s.title, agent: s.agentName, source: s.harness });
const latest = (list: SessionItem[]) => list.map((s) => s.lastTs).sort().at(-1) ?? null;
const sum = (list: (number | null)[]) => (list.some((n) => n !== null) ? list.reduce<number>((a, n) => a + (n ?? 0), 0) : null);

/** The requests a task waits on, in one sentence: "Approve: Deploy the edge workers to staging (+1 more)" */
const blockerOf = (open: InboxRequest[]) => {
  const r = open.find((x) => x.urgent) ?? open[0];
  if (!r) return null;
  const more = open.length > 1 ? `, and ${open.length - 1} more in the Inbox` : "";
  return `${r.agent} waits for your ${r.kind === "approval" ? "approval" : "answer"}: ${r.title.replace(/[.?]$/, "")}${more}.`;
};

/** One piece of work as the Orchestrator knows it: its sessions, who is in it and what holds it up */
function initiativeOf(id: string, list: DesktopSession[], open: InboxRequest[], base?: Initiative): Initiative {
  const sessions = list.map(itemOf);
  const mine = new Set(list.filter((s) => s.owner === ME).map((s) => s.agentName));
  const blocker = blockerOf(open.filter((r) => mine.has(r.agent)));
  const text: TaskText = TEXT[id] ?? base ?? { goal: null, progress: sessions[0]!.result, nextStep: "Continue with the next step." };
  const progress = text.progress.replace(/\.$/, "");
  return {
    id,
    name: TASK_NAMES[id] ?? base?.name ?? id,
    goal: text.goal,
    tone: blocker ? "blocked" : (base?.tone ?? "progress"),
    status: blocker ? "Waiting for you" : (base?.status ?? "In progress"),
    health: blocker ? "at-risk" : "on-track",
    update: [blocker, `${progress}.`, `Next: ${text.nextStep.charAt(0).toLowerCase()}${text.nextStep.slice(1)}`].filter(Boolean).join(" "),
    progress,
    blocker,
    nextStep: text.nextStep,
    sessions,
    people: [...new Map(sessions.flatMap((s) => (s.person ? [[s.person.id, s.person] as const] : []))).values()],
    tokens: sum(sessions.map((s) => s.tokens)),
    tokenSessions: sessions.filter((s) => s.tokens !== null).length,
    lastTs: latest(sessions),
  };
}

/** An overlap's two sides as sessions of this app: same agent and person, never the same session twice. None: no overlap */
function overlapHere(o: Overlap, sessions: DesktopSession[]): Overlap | null {
  const used = new Set<string>();
  const side = (x: SessionItem) => {
    const free = sessions.filter((s) => !used.has(s.id));
    // The sample's own agent name; the desktop's sessions carry the same names and people
    const found = free.find((s) => s.item.id === x.id && s.agentName === x.agent) ?? free.find((s) => s.agentName === x.agent && s.owner === x.person?.name);
    if (found) used.add(found.id);
    return found;
  };
  const a = side(o.sides[0]);
  const b = side(o.sides[1]);
  if (!a || !b) return null;
  const sides: [SessionItem, SessionItem] = [itemOf(a), itemOf(b)];
  return {
    ...o,
    sides,
    initiative: a.task ? (TASK_NAMES[a.task] ?? null) : null,
    evidence: o.evidence.map((e, i) => ({ ...e, sessionId: sides[i]!.id, ts: sides[i]!.lastTs })),
    detectedAt: latest(sides)!,
  };
}

/** The Orchestrator's data for the sessions and requests as they are now; hidden sessions stay out, as in the list */
export function workspaceOverview(base: Overview, all: DesktopSession[], open: InboxRequest[]): Overview {
  const sessions = all.filter((s) => !s.hidden);
  const tasks = new Map<string, DesktopSession[]>();
  for (const s of sessions) if (s.task) tasks.set(s.task, [...(tasks.get(s.task) ?? []), s]);
  return {
    ...base,
    sessions: sessions.length,
    people: new Set(sessions.map((s) => s.owner)).size,
    initiatives: [...tasks].map(([id, list]) => initiativeOf(id, list, open, base.initiatives.find((t) => t.id === id))),
    overlaps: base.overlaps.flatMap((o) => overlapHere(o, sessions) ?? []),
  };
}
