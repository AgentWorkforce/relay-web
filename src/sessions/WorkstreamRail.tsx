// The work groups that include one session, in its overview: a long coordinator session (a Grok Bot's) touches
// many workstreams. Off unless the runtime config sets `sessionWorkGroups: true` (work-groups-api.ts), like the
// work-groups tab. Like that tab, it shows no evidence: no event id, event time or event link reaches a URL, the
// DOM or accessible text (docs/repository-guide.md, Work groups view); only each group's name, kind and size.
import {
  refKey,
  WorkGroupsInvalid,
  workGroupsPage,
  workGroupsViewEnabled,
  type SessionRef,
  type WorkGroup,
} from "../operator/work-groups-api";
import { appendPage } from "../operator/work-groups-model";
import { useLoad } from "./use-load";

/** Pages read per session view; a workspace with more groups than this shows the ones found. */
export const WORKSTREAM_RAIL_MAX_PAGES = 10;


/**
 * The groups whose members include `session`, in the order the read API returns them. Pages join only within one
 * snapshot, each group once (appendPage, as the Work groups tab does); a mismatched continuation shows nothing
 * rather than mixing snapshots.
 */
export async function workstreamsFor(
  workspaceId: string,
  session: SessionRef,
  signal: AbortSignal,
): Promise<WorkGroup[] | null> {
  const key = refKey(session);
  let loaded: Parameters<typeof appendPage>[0] = [];
  let cursor: string | null = null;
  for (let page = 0; page < WORKSTREAM_RAIL_MAX_PAGES; page++) {
    const read = await workGroupsPage(workspaceId, cursor, signal);
    if (read.status !== "ready") return null;
    try {
      loaded = appendPage(loaded, read.page);
    } catch (error) {
      if (error instanceof WorkGroupsInvalid) return null;
      throw error;
    }
    cursor = read.page.nextCursor;
    if (!cursor) break;
  }
  return loaded.flatMap((page) =>
    page.groups.filter((group) => group.members.some((item) => refKey(item.session) === key)),
  );
}

const groupLabel = (group: WorkGroup) =>
  group.summary ?? (group.kind === "suggested" ? "Suggested work group" : "Work group");

export function WorkstreamRail({
  workspaceId,
  sessionId,
  source,
  active,
}: {
  workspaceId: string;
  sessionId: string;
  source: string;
  /** Whether the overview is open: nothing is read for a closed one. */
  active: boolean;
}) {
  const enabled = workGroupsViewEnabled();
  const load = useLoad(
    enabled && active ? JSON.stringify(["workstreams", workspaceId, source, sessionId]) : null,
    (signal) => workstreamsFor(workspaceId, { source, sessionId }, signal),
  );
  // Nothing to show is shown as nothing: the overview already says what the session is.
  if (!enabled || !active || !load.data?.length) return null;
  return (
    <section className="subagents" aria-label="Workstreams">
      <h2>Workstreams</h2>
      <ul>
        {load.data.map((group) => (
          <li key={group.id}>
            <span>{groupLabel(group)}</span>
            <span className="dim">
              {[
                group.kind === "suggested" ? "suggested" : null,
                `${group.memberCount} ${group.memberCount === 1 ? "session" : "sessions"}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
