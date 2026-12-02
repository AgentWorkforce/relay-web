// The Operator page's Work groups view. A group is the work item: its recorded
// summary labels it, its ID keys and orders it, and its members, links and pull
// requests are shown only as the loaded pages recorded them, each with the
// events that support it. All text is rendered as text; links are built only
// from session and event ids.
import { useEffect, useRef, useState } from "react";
import { Users } from "lucide-react";
import { harnessName, shortSessionId } from "../sessions/data";
import { ReadApiUnavailable } from "../sessions/read-api";
import { sessionHref } from "../sessions/route";
import { useLoad } from "../sessions/use-load";
import { Button } from "../shell/ui";
import {
  refKey,
  WorkGroupsInvalid,
  workGroupsPage,
  type SessionRef,
  type WorkGroup,
  type WorkGroupEvidence,
  type WorkGroupMember,
  type WorkGroupsPage,
} from "./work-groups-api";
import {
  appendPage,
  dedupePullRequests,
  memberName,
  orderedGroups,
  relationships,
  uniqueEvidence,
  type FlatLink,
  type SpawnNode,
} from "./work-groups-model";

const when = (value: string | null) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : "Not recorded";

const EVIDENCE_LABELS: Record<WorkGroupEvidence["kind"], string> = {
  declaration: "Declared",
  handoff: "Handoff",
  inference: "Inferred",
  spawn: "Spawn",
  delegation: "Delegation",
  peer: "Peer",
  fork: "Fork",
  reports_to: "Reports to",
  unknown: "Unclassified",
  ownership: "Ownership",
  mention: "Mention",
  terminal: "Ended",
  request: "Request",
  resolved: "Resolved",
  reopened: "Reopened",
  presence: "Presence",
};
const ROLE_LABELS = { owner: "Owner", contributor: "Contributor", unknown: "Role not recorded" } as const;
const KIND_LABELS = { explicit: "Declared group", suggested: "Suggested group" } as const;
const COVERAGE_LABELS = { complete: "complete", partial: "partial", stale: "out of date", missing: "missing" } as const;
const LINK_VERBS: Record<FlatLink["kind"], string> = {
  spawn: "spawned",
  delegation: "delegated to",
  peer: "worked as a peer of",
  fork: "forked into",
  reports_to: "reports to",
  unknown: "is linked to",
};
const LINK_LABELS: Record<FlatLink["kind"], string> = {
  spawn: "Spawn",
  delegation: "Delegation",
  peer: "Peer",
  fork: "Fork",
  reports_to: "Reports to",
  unknown: "Type not recorded",
};
const UNNESTED_NOTES = {
  no_spawn_evidence: "No spawn event is recorded for this link, so it is not nested.",
  unresolved: "The spawned session is not shown here.",
  repeat: "Already placed above, so it is not nested again.",
} as const;

/** A failed read that may leave earlier pages on screen: the request never got an answer. */
const transient = (error: unknown) =>
  error instanceof ReadApiUnavailable &&
  /^(read|handoff)_(unreachable|5\d\d)$/.test(error.reason);

const UNAVAILABLE_TEXT = {
  viewer_scope:
    "Work groups can't be shown for your access to this workspace. Nothing is displayed, and no wider view is used instead.",
  not_served: "Work groups are not available on this backend.",
  stale: "This list is no longer current, so it was cleared. Reload it to start again.",
} as const;
type Blocked = keyof typeof UNAVAILABLE_TEXT;

export function WorkGroupsTab({
  accountId,
  workspaceId,
  attempt,
  onReload,
}: {
  accountId: string;
  workspaceId: string;
  /** The page's Refresh counter: a new value starts a new traversal. */
  attempt: number;
  onReload: () => void;
}) {
  const scope = JSON.stringify([accountId, workspaceId, attempt]);
  const first = useLoad(scope, (signal) => workGroupsPage(workspaceId, null, signal));
  const [extra, setExtra] = useState<{ scope: string; pages: WorkGroupsPage[] } | null>(null);
  const [blocked, setBlocked] = useState<{ scope: string; kind: Blocked } | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => {
    controller.current?.abort();
    controller.current = null;
  }, [scope]);

  const stopped: Blocked | null =
    blocked?.scope === scope ? blocked.kind
      : first.data?.status === "unavailable" ? first.data.reason
      : null;
  // Once the view is stopped, no page loaded for this scope is rendered.
  const pages =
    !stopped && first.data?.status === "ready"
      ? [first.data.page, ...(extra?.scope === scope ? extra.pages : [])]
      : [];
  const cursor = pages.at(-1)?.nextCursor ?? null;

  async function loadMore() {
    if (!cursor || controller.current) return;
    const request = new AbortController();
    controller.current = request;
    setPending(scope);
    setMoreError(null);
    try {
      const result = await workGroupsPage(workspaceId, cursor, request.signal);
      if (request.signal.aborted) return;
      if (result.status === "unavailable") {
        setExtra(null);
        setBlocked({ scope, kind: result.reason });
        return;
      }
      // Throws when the page is from another snapshot or repeats a group.
      const all = appendPage(pages, result.page);
      setExtra({ scope, pages: all.slice(1) });
    } catch (error) {
      if (request.signal.aborted) return;
      if (transient(error)) setMoreError("Could not load more groups. The loaded groups remain available.");
      else {
        // A refused or mismatched continuation is never restarted or shown in part.
        setExtra(null);
        setBlocked({ scope, kind: "stale" });
      }
    } finally {
      if (controller.current === request) {
        controller.current = null;
        setPending(null);
      }
    }
  }

  if (first.loading) return <p role="status" className="operator-notice">Loading work groups…</p>;
  if (stopped)
    return (
      <section aria-label="Work groups">
        <div role="alert" className="operator-notice">
          <p>{UNAVAILABLE_TEXT[stopped]}</p>
          {stopped === "stale" && <Button variant="outline" onClick={onReload}>Reload work groups</Button>}
        </div>
      </section>
    );
  if (first.error || !pages.length)
    return (
      <section aria-label="Work groups">
        <div role="alert" className="operator-notice">
          <p>
            {first.error instanceof WorkGroupsInvalid
              ? "Work groups returned a reply this view can't show, so nothing is displayed."
              : "Could not load work groups. Try again."}
          </p>
          <Button variant="outline" onClick={onReload}>Retry</Button>
        </div>
      </section>
    );

  const head = pages[0]!;
  const groups = orderedGroups(pages);
  return (
    <section aria-label="Work groups">
      <div className="operator-section-heading">
        <h2>Work groups</h2>
        <p>
          {groups.length} {groups.length === 1 ? "group" : "groups"} loaded{cursor ? " · more available" : ""} · as of{" "}
          {when(head.asOf)}
        </p>
      </div>
      {head.sourceCoverage.length > 0 && (
        <ul className="operator-coverage" aria-label="Source coverage">
          {head.sourceCoverage.map((item) => (
            <li key={item.source}>
              {harnessName(item.source)}: {COVERAGE_LABELS[item.status]}
              {item.through ? ` through ${when(item.through)}` : ""}
            </li>
          ))}
        </ul>
      )}
      {!groups.length && (
        <p className="operator-empty">
          {cursor ? "No groups loaded yet." : "No work groups are recorded for what you can see in this workspace."}
        </p>
      )}
      {groups.map((group) => <GroupCard key={group.id} group={group} workspaceId={workspaceId} />)}
      {cursor && (
        <Button variant="outline" onClick={loadMore} disabled={pending === scope}>
          {pending === scope ? "Loading more…" : "Load more groups"}
        </Button>
      )}
      {moreError && <p role="alert">{moreError}</p>}
      <p className="operator-foot">
        Groups, members and links are shown as recorded, in group ID order. A member is nested under another only
        where a spawn event is recorded; other links are listed without implying who created or manages whom.
        {head.sourceCoverage.some((item) => item.status !== "complete")
          ? " Coverage is incomplete, so missing work or links may simply not be recorded."
          : ""}
      </p>
    </section>
  );
}

function SessionRefLink({ session, workspaceId }: { session: SessionRef; workspaceId: string }) {
  return (
    <a href={sessionHref(session.sessionId, session.source, null, null, workspaceId)}>
      {harnessName(session.source)} · {shortSessionId(session.sessionId)}
    </a>
  );
}

function Evidence({ items, label, workspaceId }: { items: WorkGroupEvidence[]; label: string; workspaceId: string }) {
  return (
    <ul className="operator-evidence-list" aria-label={label}>
      {uniqueEvidence(items).map((item) => (
        <li key={JSON.stringify([refKey(item.session), item.eventId, item.kind])}>
          <a href={sessionHref(item.session.sessionId, item.session.source, item.eventId, null, workspaceId)}>
            {EVIDENCE_LABELS[item.kind]} · {when(item.observedAt)}
          </a>
        </li>
      ))}
    </ul>
  );
}

function GroupCard({ group, workspaceId }: { group: WorkGroup; workspaceId: string }) {
  const { tree, links } = relationships(group);
  const members = new Map(group.members.map((member) => [refKey(member.session), member]));
  const pullRequests = dedupePullRequests(group.pullRequests);
  const title = group.summary ?? "Summary not recorded";
  return (
    <article className="operator-work-group" aria-label={title} data-group-id={group.id}>
      <div className="operator-group-head">
        <Users size={15} aria-hidden="true" />
        <h3>{title}</h3>
        <span>
          {KIND_LABELS[group.kind]} · {group.memberCount} {group.memberCount === 1 ? "member" : "members"}
        </span>
      </div>
      <div className="operator-work-group-part">
        <h4>Why this is a group</h4>
        <Evidence items={group.evidence} label={`Evidence for ${title}`} workspaceId={workspaceId} />
      </div>
      <div className="operator-work-group-part">
        <h4>Members</h4>
        <MemberList nodes={tree} parent={null} workspaceId={workspaceId} label={`Members of ${title}`} />
      </div>
      {links.length > 0 && (
        <div className="operator-work-group-part">
          <h4>Other recorded links</h4>
          <ul className="operator-links" aria-label={`Links in ${title}`}>
            {links.map((link) => (
              <li key={link.key}>
                <span className="operator-link-kind">{LINK_LABELS[link.kind]}</span>
                <span>
                  <Endpoint session={link.from} members={members} workspaceId={workspaceId} />{" "}
                  {LINK_VERBS[link.kind]}{" "}
                  <Endpoint session={link.to} members={members} workspaceId={workspaceId} />
                  {link.unnested ? <small>{UNNESTED_NOTES[link.unnested]}</small> : null}
                </span>
                <Evidence items={link.evidence} label={`Evidence for ${LINK_LABELS[link.kind]} link`} workspaceId={workspaceId} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {pullRequests.length > 0 && (
        <div className="operator-work-group-part">
          <h4>Pull requests</h4>
          <ul className="operator-links" aria-label={`Pull requests in ${title}`}>
            {pullRequests.map((pr) => (
              <li key={pr.key}>
                <span className="operator-link-kind">{pr.repository} #{pr.number}</span>
                <ul className="operator-relations">
                  {pr.relations.map((relation) => (
                    <li key={JSON.stringify([refKey(relation.session), relation.relation])}>
                      <span>
                        {relation.relation === "owner" ? "Owned by" : "Mentioned by"}{" "}
                        <Endpoint session={relation.session} members={members} workspaceId={workspaceId} />
                      </span>
                      <Evidence
                        items={relation.evidence}
                        label={`Evidence for ${pr.repository} #${pr.number} ${relation.relation}`}
                        workspaceId={workspaceId}
                      />
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

/** One end of a link. A session outside the group's members is never named. */
function Endpoint({
  session,
  members,
  workspaceId,
}: {
  session: SessionRef | null;
  members: Map<string, WorkGroupMember>;
  workspaceId: string;
}) {
  const member = session ? members.get(refKey(session)) : undefined;
  if (!session || !member) return <em>a session not shown here</em>;
  return (
    <>
      {memberName(member)} (<SessionRefLink session={session} workspaceId={workspaceId} />)
    </>
  );
}

function MemberList({
  nodes,
  parent,
  workspaceId,
  label,
}: {
  nodes: SpawnNode[];
  parent: WorkGroupMember | null;
  workspaceId: string;
  label?: string;
}) {
  return (
    <ul className="operator-members" aria-label={label}>
      {nodes.map(({ member, evidence, children }) => (
        <li key={refKey(member.session)} data-session={member.session.sessionId}>
          <div className="operator-member">
            <span>
              <strong>{memberName(member)}</strong>{" "}
              <SessionRefLink session={member.session} workspaceId={workspaceId} />
            </span>
            <span className="operator-member-role">{ROLE_LABELS[member.role]}</span>
            <Evidence
              items={member.membershipEvidence}
              label={`Membership evidence for ${member.session.sessionId}`}
              workspaceId={workspaceId}
            />
            {parent && (
              <span className="operator-member-spawn">
                Spawned by {memberName(parent)} ({harnessName(parent.session.source)} ·{" "}
                {shortSessionId(parent.session.sessionId)})
                <Evidence
                  items={evidence}
                  label={`Spawn evidence for ${member.session.sessionId}`}
                  workspaceId={workspaceId}
                />
              </span>
            )}
          </div>
          {children.length > 0 && <MemberList nodes={children} parent={member} workspaceId={workspaceId} />}
        </li>
      ))}
    </ul>
  );
}
