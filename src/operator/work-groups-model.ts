// What the Work groups view shows, derived only from loaded contract pages.
// Nothing here infers a relationship: a link is nested only when the page
// carries a spawn edge with spawn evidence, and everything else stays flat.
import {
  refKey,
  WorkGroupsInvalid,
  type SessionRef,
  type WorkGroup,
  type WorkGroupEdge,
  type WorkGroupEvidence,
  type WorkGroupMember,
  type WorkGroupPullRequest,
  type WorkGroupsPage,
} from "./work-groups-api";

const utf8 = new TextEncoder();
/** Ascending bytewise UTF-8, the contract's group order. */
export function compareGroupIds(left: string, right: string) {
  const a = utf8.encode(left);
  const b = utf8.encode(right);
  for (let i = 0; i < Math.min(a.length, b.length); i += 1)
    if (a[i] !== b[i]) return a[i]! - b[i]!;
  return a.length - b.length;
}

/**
 * Add a continuation page to the loaded ones. Every page must belong to the
 * first page's workspace, snapshot and evaluation time, and a group appears
 * once per traversal; anything else refuses the page instead of mixing views.
 */
export function appendPage(loaded: WorkGroupsPage[], next: WorkGroupsPage): WorkGroupsPage[] {
  const first = loaded[0];
  if (!first) return [next];
  if (
    next.workspace !== first.workspace ||
    next.snapshotId !== first.snapshotId ||
    next.asOf !== first.asOf
  )
    throw new WorkGroupsInvalid("snapshot_changed");
  const seen = new Set(loaded.flatMap((page) => page.groups.map((group) => group.id)));
  if (next.groups.some((group) => seen.has(group.id))) throw new WorkGroupsInvalid("group_repeated");
  return [...loaded, next];
}

/** Loaded groups in ID order: a summary can change without moving its group. */
export const orderedGroups = (pages: WorkGroupsPage[]): WorkGroup[] =>
  pages.flatMap((page) => page.groups).sort((a, b) => compareGroupIds(a.id, b.id));

const evidenceKey = (item: WorkGroupEvidence) =>
  JSON.stringify([item.session.source, item.session.sessionId, item.eventId, item.kind]);

export function uniqueEvidence(items: WorkGroupEvidence[]): WorkGroupEvidence[] {
  return [...new Map(items.map((item) => [evidenceKey(item), item])).values()];
}

/** Repository identity for de-duplication: host-style names compare without case or a `.git` suffix. */
export const repositoryKey = (repository: string) =>
  repository.trim().replace(/\/+$/, "").replace(/\.git$/i, "").toLowerCase();

export type PullRequestView = {
  key: string;
  repository: string;
  number: number;
  relations: WorkGroupPullRequest["relations"];
};

/**
 * One entry per repository and number. Each distinct (session, relation) is
 * kept once with every distinct event reference recorded for it.
 */
export function dedupePullRequests(pullRequests: WorkGroupPullRequest[]): PullRequestView[] {
  const merged = new Map<string, PullRequestView & { byRelation: Map<string, WorkGroupPullRequest["relations"][number]> }>();
  for (const pr of pullRequests) {
    const key = `${repositoryKey(pr.repository)}#${pr.number}`;
    const entry = merged.get(key) ?? {
      key,
      repository: pr.repository.trim(),
      number: pr.number,
      relations: [],
      byRelation: new Map(),
    };
    for (const relation of pr.relations) {
      const relationKey = JSON.stringify([relation.session.source, relation.session.sessionId, relation.relation]);
      const known = entry.byRelation.get(relationKey);
      entry.byRelation.set(relationKey, {
        ...relation,
        evidence: uniqueEvidence([...(known?.evidence ?? []), ...relation.evidence]),
      });
    }
    merged.set(key, entry);
  }
  return [...merged.values()].map(({ byRelation, ...view }) => ({
    ...view,
    relations: [...byRelation.values()],
  }));
}

export type SpawnNode = {
  member: WorkGroupMember;
  /** The spawn evidence that puts this member under its parent; empty at the top level. */
  evidence: WorkGroupEvidence[];
  children: SpawnNode[];
};

export type FlatLink = {
  key: string;
  kind: WorkGroupEdge["kind"];
  from: SessionRef;
  /** null: the other session isn't resolved for this viewer. */
  to: SessionRef | null;
  evidence: WorkGroupEvidence[];
  /** A spawn edge shown flat: no spawn evidence, no resolved target, or it would repeat a session. */
  unnested: "no_spawn_evidence" | "unresolved" | "repeat" | null;
};

/**
 * A spawn edge is evidenced when it names both sessions among this group's
 * members and carries at least one spawn event. Only those nest.
 */
function evidencedSpawn(edge: WorkGroupEdge, members: Map<string, WorkGroupMember>) {
  if (edge.kind !== "spawn" || !edge.to) return null;
  const spawned = edge.evidence.filter((item) => item.kind === "spawn");
  if (!spawned.length || !members.has(refKey(edge.from)) || !members.has(refKey(edge.to))) return null;
  return spawned;
}

/**
 * The group's members as a spawn tree plus its flat links. Every member appears
 * exactly once in the tree; a member with no evidenced creator is at the top
 * level. A spawn edge that would repeat a session or close a cycle is not
 * nested again and is listed with the flat links instead, so no observed edge
 * is dropped. Peer, delegation, fork, reports-to and unknown links never nest.
 */
export function relationships(group: WorkGroup): { tree: SpawnNode[]; links: FlatLink[] } {
  const members = new Map(group.members.map((member) => [refKey(member.session), member]));
  const childrenOf = new Map<string, { to: string; edge: number; evidence: WorkGroupEvidence[] }[]>();
  const spawnedInto = new Set<string>();
  group.edges.forEach((edge, index) => {
    const spawned = evidencedSpawn(edge, members);
    if (!spawned) return;
    const from = refKey(edge.from);
    const to = refKey(edge.to!);
    if (from === to) return;
    childrenOf.set(from, [...(childrenOf.get(from) ?? []), { to, edge: index, evidence: uniqueEvidence(spawned) }]);
    spawnedInto.add(to);
  });

  const placed = new Set<string>();
  const nestedEdges = new Set<number>();
  const build = (key: string, evidence: WorkGroupEvidence[]): SpawnNode => {
    placed.add(key);
    const node: SpawnNode = { member: members.get(key)!, evidence, children: [] };
    for (const child of childrenOf.get(key) ?? []) {
      if (placed.has(child.to)) continue;
      nestedEdges.add(child.edge);
      node.children.push(build(child.to, child.evidence));
    }
    return node;
  };
  const tree: SpawnNode[] = [];
  for (const key of members.keys()) if (!spawnedInto.has(key)) tree.push(build(key, []));
  // Members only reachable through a cycle still appear once.
  for (const key of members.keys()) if (!placed.has(key)) tree.push(build(key, []));

  const links: FlatLink[] = [];
  group.edges.forEach((edge, index) => {
    if (nestedEdges.has(index)) return;
    const unnested =
      edge.kind !== "spawn" ? null
        : !edge.to ? "unresolved"
        : evidencedSpawn(edge, members) ? "repeat"
        : "no_spawn_evidence";
    links.push({
      key: `${index}`,
      kind: edge.kind,
      from: edge.from,
      to: edge.to,
      evidence: uniqueEvidence(edge.evidence),
      unnested,
    });
  });
  return { tree, links };
}

/** Names can repeat, so a member is always labelled with its harness-qualified session too. */
export const memberName = (member: WorkGroupMember | undefined) =>
  member?.displayName ?? "Name not recorded";
