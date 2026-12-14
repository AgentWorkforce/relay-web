// The Operator page's Work groups view. A group is the work item: its recorded
// summary labels it, its ID keys and orders it, and its members, links and pull
// requests are shown only as the loaded pages recorded them. Evidence events
// decide what nests but are never shown or linked: at the pinned contract an
// evidence item carries no viewer grant for its event, so no event id, event
// time or evidence session reaches a URL, the DOM or accessible text. All text
// is rendered as text; the only links open a member's own session.
// A member's harness icon comes from its recorded `session.source` alone, the
// same harness key the session list uses; a source with no icon gets the
// generic glyph and its recorded name, never a guess from a display name.
import { useEffect, useRef, useState } from "react";
import { Users } from "lucide-react";
import { harnessName, shortSessionId } from "../sessions/data";
import { HarnessIcon } from "../sessions/harness-icon";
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
  type WorkGroupMember,
  type WorkGroupsPage,
} from "./work-groups-api";
import {
  appendPage,
  dedupePullRequests,
  memberName,
  orderedGroups,
  relationships,
  type MemberLink,
  type TreeNode,
} from "./work-groups-model";

const when = (value: string | null) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : "Not recorded";

const ROLE_LABELS = { owner: "Owner", contributor: "Contributor", unknown: "Role not recorded" } as const;
const KIND_LABELS = { explicit: "Declared group", suggested: "Suggested group" } as const;
const COVERAGE_LABELS = { complete: "complete", partial: "partial", stale: "out of date", missing: "missing" } as const;
/** A link as read from the member it is listed on, before the other session's name. */
const LINK_PHRASES: Record<MemberLink["kind"], Record<MemberLink["side"], string>> = {
  spawn: { out: "Spawned", in: "Spawned by" },
  fork: { out: "Forked into", in: "Forked from" },
  delegation: { out: "Delegated to", in: "Delegated work by" },
  peer: { out: "Peer of", in: "Peer of" },
  reports_to: { out: "Reports to", in: "Reported to by" },
  unknown: { out: "Linked to", in: "Linked to" },
};
const VIA_PHRASES = { spawn: "Spawned by", fork: "Forked from" } as const;
const UNNESTED_NOTES: Record<NonNullable<MemberLink["unnested"]>, string | null> = {
  second_parent: "Another recorded parent; the session is shown once, under the first.",
  cycle: "Not nested: it would place a session under itself.",
  unevidenced: "No event of this kind is recorded for the link, so it is not nested.",
  unresolved: null,
};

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
        where a spawn or fork event is recorded; other links are listed on the members they join, without implying
        who created or manages whom.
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

function GroupCard({ group, workspaceId }: { group: WorkGroup; workspaceId: string }) {
  const { roots, outside } = relationships(group);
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
        <h4>Members</h4>
        <div className="operator-member-tree">
          <MemberList nodes={roots} parent={null} workspaceId={workspaceId} label={`Members of ${title}`} />
        </div>
        {outside > 0 && (
          <p className="operator-note">
            {outside} recorded {outside === 1 ? "link involves" : "links involve"} only sessions not shown here.
          </p>
        )}
      </div>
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
                        <Endpoint member={members.get(refKey(relation.session)) ?? null} workspaceId={workspaceId} />
                      </span>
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

/** The harness a session ran in, from its recorded source: icon plus the harness name as text. */
function Harness({ source }: { source: string }) {
  return (
    <span className="operator-harness" data-harness-source={source}>
      <HarnessIcon source={source} className="operator-harness-icon" />
      {harnessName(source)}
    </span>
  );
}

/** A member named in a link or pull request. A session outside the group's members is never named. */
function Endpoint({ member, workspaceId }: { member: WorkGroupMember | null; workspaceId: string }) {
  if (!member) return <em>a session not shown here</em>;
  return (
    <>
      {memberName(member)} (<SessionRefLink session={member.session} workspaceId={workspaceId} />)
    </>
  );
}

function MemberList({
  nodes,
  parent,
  workspaceId,
  label,
}: {
  nodes: TreeNode[];
  parent: WorkGroupMember | null;
  workspaceId: string;
  label?: string;
}) {
  return (
    <ul className="operator-members" aria-label={label}>
      {nodes.map(({ member, via, depth, children, links }) => (
        <li key={refKey(member.session)} data-session={member.session.sessionId} data-depth={depth}>
          <div className="operator-member">
            <span className="operator-member-name">
              <Harness source={member.session.source} />
              <strong>{memberName(member)}</strong>
              <a href={sessionHref(member.session.sessionId, member.session.source, null, null, workspaceId)}>
                {shortSessionId(member.session.sessionId)}
              </a>
            </span>
            <span className="operator-member-role">{ROLE_LABELS[member.role]}</span>
            {parent && via && (
              <span className="operator-member-spawn">
                {VIA_PHRASES[via]} {memberName(parent)} ({harnessName(parent.session.source)} ·{" "}
                {shortSessionId(parent.session.sessionId)})
              </span>
            )}
            {links.length > 0 && (
              <ul className="operator-member-links" aria-label={`Links for ${shortSessionId(member.session.sessionId)}`}>
                {links.map((link) => (
                  <li key={link.key} data-link-kind={link.kind}>
                    {LINK_PHRASES[link.kind][link.side]} <Endpoint member={link.other} workspaceId={workspaceId} />
                    {link.kind === "unknown" ? " (type not recorded)" : ""}
                    {link.unnested && UNNESTED_NOTES[link.unnested] ? <small>{UNNESTED_NOTES[link.unnested]}</small> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {children.length > 0 && <MemberList nodes={children} parent={member} workspaceId={workspaceId} />}
        </li>
      ))}
    </ul>
  );
}
