// Pieces the task and session pages share: the icon for an artifact, a session's result as a tag, and one
// session as a row that opens its page. (The one-column task page that lived here is gone – the task page
// is the split layout in TaskSplit.tsx.)
import {
  ArrowRight,
  CircleDot,
  ClipboardCheck,
  CirclePause,
  FileText,
  GitMerge,
  GitPullRequest,
  Sparkles,
} from "lucide-react";
import { formatTokens, type SessionItem } from "../operator/model";
import { PersonAgent } from "./Avatar";
import { HarnessLogo } from "../operator/WeekPanel";
import type { Go } from "./App";
import { costOf, formatUSD } from "./cost";
import { artifactOf, outcomeOf, shortName, STATE_LABEL, type Artifact } from "./outcomes";
import { SessionLink } from "./SessionLink";
import { SessionPills } from "./groups";

/** The icon for an artifact: merged or open PR, document, review, Claude artifact */
export function ArtifactIcon(a: Artifact) {
  if (a.kind === "pr") return a.state === "merged" ? GitMerge : GitPullRequest;
  if (a.kind === "doc") return FileText;
  if (a.kind === "review") return ClipboardCheck;
  return Sparkles;
}

/** A session's net result as a small tag: the PR it produced, that it's still working, or no result yet */
export function OutcomeTag({ s }: { s: SessionItem }) {
  const outcome = outcomeOf(s);
  const a = artifactOf(s);
  const [Icon, label] =
    outcome === "running"
      ? [CircleDot, "Working"]
      : a && outcome !== "none"
        ? [ArtifactIcon(a), `${shortName(a)} ${STATE_LABEL[a.state].toLowerCase()}`]
        : [CirclePause, a?.state === "closed" ? `${shortName(a)} closed` : "No result"];
  return (
    <span className="v2-state" data-outcome={outcome}>
      <Icon size={12} aria-hidden="true" />
      {label}
    </span>
  );
}

export function SessionItemRow({ s, go }: { s: SessionItem; go: Go }) {
  // One place for a session's details – its own page. In the list a session is one line: who, what,
  // what it worked on (the artifact tag), tokens and cost; the whole line opens the session.
  return (
    <li className="v2-session">
      <SessionLink id={s.id} go={go} slot="v2-session" className="v2-session__head" title="Open the session">
        <span className="v2-session__who">{s.person ? <PersonAgent name={s.person.name} source={s.source} /> : <HarnessLogo source={s.source} />}</span>
        <span className="v2-session__main">
          <span className="v2-session__title">{s.title}</span>
          <span className="v2-session__summary">{s.summary ?? "No summary yet"}</span>
          <SessionPills s={s} />
        </span>
        <OutcomeTag s={s} />
        <span className="v2-session__figure o2-num">{formatTokens(s.tokens)}</span>
        <span className="v2-session__figure o2-num">{formatUSD(costOf(s))}</span>
        <ArrowRight size={14} aria-hidden="true" className="v2-session__chev" />
      </SessionLink>
    </li>
  );
}
