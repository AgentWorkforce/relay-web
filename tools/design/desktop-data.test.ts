// The desktop prototype's pages must tell one story: Chats is the source for its agents, and Sessions, Agents, the
// Inbox, "Running now" and the Orchestrator have to agree with it (Florian, 23.12.2026).
import { describe, expect, it } from "vitest";
import { ago } from "./operator/model";
import { fixtureClock } from "./scenarios";
import { transcriptOf } from "./operator2/transcripts";
import { agoOf, DONE_TASKS, openTasks, taskOf } from "./desktop/agents";
import { ARTIFACTS } from "./desktop/artifacts";
import { DIRECT_CHATS, GROUPS, SAMPLE_NOW, withChatSessions } from "./desktop/chats";
import { DEMO_REQUESTS } from "./desktop/demos/approvals-data";
import { DECIDED_EARLIER, REQUESTS } from "./desktop/inbox";
import { desktopData, ME, TASK_NAMES } from "./desktop/model";
import { workspaceOverview } from "./desktop/workspace";

const { data, sessions: sample } = desktopData();
const sessions = withChatSessions(sample);
const agents = [...GROUPS.flatMap((g) => g.chats), ...DIRECT_CHATS];
const overview = workspaceOverview(data, sessions, REQUESTS);
const minutes = (at: string) => Number(at.slice(0, 2)) * 60 + Number(at.slice(3));
const sinceNow = (at: string) => minutes(SAMPLE_NOW) - minutes(at);

describe("desktop data", () => {
  it.each(agents.map((c) => [c.agent, c] as const))("%s: its session says what its chat says", (_, c) => {
    const own = sessions.filter((s) => s.owner === ME && s.agentName === c.agent);
    expect(own).toHaveLength(1);
    const s = own[0]!;
    expect(s).toMatchObject({
      title: taskOf(c),
      harness: c.harness,
      project: c.repo,
      status: { working: "active", idle: "idle", ended: "finished" }[c.presence],
      spawnedBy: c.spawnedBy ? `@${c.spawnedBy}` : undefined,
      stuck: c.stuck,
      unread: c.unread > 0,
      hidden: false,
    });
    expect(s.item).toMatchObject({ title: s.title, agent: c.agent, source: c.harness, status: s.status, lastTs: s.updated });
    // The same age in the Sessions list and on the Agents page
    expect(ago(s.updated, fixtureClock)).toBe(agoOf(c) === "now" ? "Just now" : `${agoOf(c)} ago`);
    // The transcript ends with something from the chat, not another session's work
    const said = c.messages.flatMap((m) => [m, ...(m.replies ?? [])]).map((m) => m.text);
    expect(said).toContain(transcriptOf(s.item).at(-1)!.text);
    if (c.spawnedBy) expect(agents.some((x) => x.agent === c.spawnedBy)).toBe(true);
  });

  it("has no two sessions with the same id", () => {
    expect(new Set(sessions.map((s) => s.id)).size).toBe(sessions.length);
  });

  it("names a request's agent, time and branch as Chats does", () => {
    for (const r of [...REQUESTS, ...DECIDED_EARLIER.map((d) => d.request)]) expect(agents.map((c) => c.agent), r.id).toContain(r.agent);
    // The demos' requests keep the times of their script (the same on the phone), so only the sample's are checked
    for (const r of REQUESTS.filter((x) => !DEMO_REQUESTS.includes(x))) {
      const c = agents.find((x) => x.agent === r.agent)!;
      expect(r.ago, r.id).toBe(sinceNow(r.askedAt) < 1 ? "now" : sinceNow(r.askedAt) < 60 ? `${sinceNow(r.askedAt)}m` : `${Math.round(sinceNow(r.askedAt) / 60)}h`);
      if (r.kind === "approval") expect(r.expiresInMin, r.id).toBe(-sinceNow(r.expiresAt));
      // An idle agent went idle when it asked: not before
      if (c.presence === "idle") expect(sessions.find((s) => s.agentName === r.agent)!.updated >= new Date(Date.parse(fixtureClock) - (sinceNow(r.askedAt) + 6) * 60_000).toISOString(), r.id).toBe(true);
    }
  });

  it("lists tasks and artifacts of agents that exist", () => {
    const names = agents.map((c) => c.agent);
    for (const t of openTasks(names)) expect(names).toContain(t.lead);
    for (const t of DONE_TASKS) expect(names).toContain(t.agent);
    for (const a of ARTIFACTS) {
      const c = agents.find((x) => x.agent === a.by)!;
      expect(c, a.id).toBeDefined();
      expect(c.messages.map((m) => m.id), a.id).toContain(a.msg);
      expect(GROUPS.find((g) => g.id === a.team)!.chats, a.id).toContain(c);
    }
  });

  it("gives the Orchestrator the tasks and sessions the other pages show", () => {
    for (const g of GROUPS) expect(overview.initiatives.find((t) => t.id === g.id)?.name).toBe(g.name);
    expect(Object.values(TASK_NAMES)).toEqual(expect.arrayContaining(GROUPS.map((g) => g.name)));
    const shown = new Set(sessions.filter((s) => !s.hidden).map((s) => s.item.id));
    for (const s of overview.initiatives.flatMap((t) => t.sessions)) expect(shown.has(s.id), s.title).toBe(true);
    for (const o of overview.overlaps) for (const s of o.sides) expect(shown.has(s.id), o.title).toBe(true);
    expect(overview.sessions).toBe(shown.size);
  });

  it("holds a task up only while a request for it is open", () => {
    const waiting = new Set(REQUESTS.map((r) => GROUPS.find((g) => g.chats.some((c) => c.agent === r.agent))!.id));
    expect(new Set(overview.initiatives.filter((t) => t.blocker).map((t) => t.id))).toEqual(waiting);
    expect(workspaceOverview(data, sessions, []).initiatives.filter((t) => t.blocker)).toEqual([]);
  });
});
