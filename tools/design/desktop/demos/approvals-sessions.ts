// Demo 1: the sessions behind the demo's requests. infra-staging (Claude Code on the MacBook Pro, in the
// AWS migration) takes the place of Ana's first running session; fix-tests runs in Codex. Only in Demo mode.
import { MACHINES, ME, TASK_NAMES, type DesktopSession } from "../model";
import { fixtureClock } from "../../scenarios";
import { DEMO_AGENT, DEMO_SESSION_TITLE, DEMO_TASK } from "./approvals-data";

export function demoSessions(sessions: DesktopSession[]) {
  TASK_NAMES[DEMO_TASK.id] = DEMO_TASK.name;
  const mine = sessions.filter((s) => s.owner === ME && !s.hidden);
  const infra = mine.find((s) => s.status === "active") ?? mine[0];
  if (infra) {
    const mac = MACHINES.find((m) => m.here)!;
    Object.assign(infra, { title: DEMO_SESSION_TITLE, agentName: DEMO_AGENT, harness: "claude", machine: mac.id, task: DEMO_TASK.id, status: "active" });
    // Its chat tells the EKS story and it is running right now, so Ana can write to it
    infra.item = {
      ...infra.item,
      title: DEMO_SESSION_TITLE,
      agent: DEMO_AGENT,
      source: "claude",
      machine: mac.name,
      // Online, but its turn is over: it waits for Ana's approval, so the chat doesn't say "working…"
      status: "idle",
      lastTs: fixtureClock,
      prompt: "Bring up the staging cluster on EKS in the staging account. Production stays as it is.",
      result: "I wrote the cluster in modules/eks and ran terraform plan against the staging account. Nothing touches production. Next I need your approval to apply the plan.",
    };
  }
  // fix-tests asks the demo's question: make sure there is a Codex session for it
  if (!sessions.some((s) => s.agentName === "fix-tests")) {
    const other = mine.find((s) => s !== infra && s.status !== "archived");
    if (other) {
      Object.assign(other, { agentName: "fix-tests", harness: "codex" });
      other.item = { ...other.item, agent: "fix-tests", source: "codex" };
    }
  } else {
    const ft = sessions.find((s) => s.agentName === "fix-tests")!;
    Object.assign(ft, { harness: "codex" });
    ft.item = { ...ft.item, source: "codex" };
  }
}
