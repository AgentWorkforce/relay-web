// What the Work groups view shows, derived only from loaded contract pages.
// Nothing here infers a relationship: a member is nested only when the page
// carries a spawn or fork edge with an event of that kind, and every other
// link is kept on the members it joins.
import {
  refKey,
  WorkGroupsInvalid,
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

/** The two edge kinds that record where a session came from. */
export type AncestryKind = "spawn" | "fork";

/** A recorded link shown on one member, worded from that member's side. */
export type MemberLink = {
  key: string;
  kind: WorkGroupEdge["kind"];
  /** `out`: this member is the edge's `from`. `in`: its `to`. Peer and unknown links read the same both ways. */
  side: "out" | "in";
  /** The other end when it is one of the group's members; null when it isn't shown to this viewer. */
  other: WorkGroupMember | null;
  /**
   * Why a spawn or fork link is listed here instead of nesting:
   * `second_parent` the session is already nested under another recorded parent;
   * `cycle` nesting it would put a session under itself;
   * `unevidenced` the edge has no event of its own kind;
   * `unresolved` the other end isn't a member shown here.
   */
  unnested: "second_parent" | "cycle" | "unevidenced" | "unresolved" | null;
};

export type TreeNode = {
  member: WorkGroupMember;
  /** How this member sits under its parent; null at the top level. */
  via: AncestryKind | null;
  /** 1 at the top level. */
  depth: number;
  children: TreeNode[];
  links: MemberLink[];
};

export type GroupTree = {
  roots: TreeNode[];
  /** Edges with no end among the group's members: counted, never described. */
  outside: number;
};

const isAncestry = (kind: WorkGroupEdge["kind"]): kind is AncestryKind => kind === "spawn" || kind === "fork";

/**
 * The group's members as a tree of recorded ancestry, to any depth, with every
 * other recorded link kept on the members it joins.
 *
 * A member nests under another only for a spawn or fork edge that names both
 * as members and carries an event of that same kind. A member with several
 * recorded parents nests under the first (spawn before fork, then page order)
 * and keeps the others as links. Where the parents form a cycle, the member
 * that comes first in the page stays at the top level and the edge that would
 * close the cycle is kept as a link. Every member appears exactly once and no
 * edge is dropped: one that doesn't nest is listed on each member it names,
 * and one that names no member is counted in `outside`.
 */
export function relationships(group: WorkGroup): GroupTree {
  const members = new Map(group.members.map((member) => [refKey(member.session), member]));
  const order = [...members.keys()];

  type Candidate = { parent: string; kind: AncestryKind; edge: number };
  const candidates = new Map<string, Candidate[]>();
  group.edges.forEach((edge, index) => {
    if (!isAncestry(edge.kind) || !edge.to) return;
    const from = refKey(edge.from);
    const to = refKey(edge.to);
    if (from === to || !members.has(from) || !members.has(to)) return;
    if (!edge.evidence.some((item) => item.kind === edge.kind)) return;
    candidates.set(to, [...(candidates.get(to) ?? []), { parent: from, kind: edge.kind, edge: index }]);
  });
  // Spawn before fork, then the order the page recorded them.
  for (const list of candidates.values())
    list.sort((a, b) => Number(a.kind === "fork") - Number(b.kind === "fork") || a.edge - b.edge);

  // Each member takes its first candidate; then every cycle among those
  // choices is opened at its earliest member, which becomes a top-level one.
  const chosen = new Map<string, Candidate>();
  for (const key of order) {
    const first = candidates.get(key)?.[0];
    if (first) chosen.set(key, first);
  }
  /** Whether `key` sits at or below `ancestor` in the choices made so far. */
  const under = (key: string, ancestor: string) => {
    const seen = new Set<string>();
    for (let at: string | undefined = key; at !== undefined && !seen.has(at); at = chosen.get(at)?.parent) {
      if (at === ancestor) return true;
      seen.add(at);
    }
    return false;
  };
  const state = new Map<string, "walking" | "done">();
  for (const start of order) {
    if (state.has(start)) continue;
    const path: string[] = [];
    let at: string | undefined = start;
    while (at !== undefined && !state.has(at)) {
      state.set(at, "walking");
      path.push(at);
      at = chosen.get(at)?.parent;
    }
    if (at !== undefined && state.get(at) === "walking") {
      const cycle = path.slice(path.indexOf(at));
      const opened = cycle.reduce((a, b) => (order.indexOf(a) <= order.indexOf(b) ? a : b));
      chosen.delete(opened);
      // Another recorded parent outside this cycle still nests it.
      const other = (candidates.get(opened) ?? []).find((candidate) => !under(candidate.parent, opened));
      if (other) chosen.set(opened, other);
    }
    for (const key of path) state.set(key, "done");
  }

  const nodes = new Map<string, TreeNode>(
    order.map((key) => [key, { member: members.get(key)!, via: chosen.get(key)?.kind ?? null, depth: 1, children: [], links: [] }]),
  );
  const nested = new Set<number>();
  const roots: TreeNode[] = [];
  for (const key of order) {
    const parent = chosen.get(key);
    if (parent) nested.add(parent.edge);
    else roots.push(nodes.get(key)!);
  }
  // Children in the order their edges were recorded.
  for (const [key, parent] of [...chosen.entries()].sort((a, b) => a[1].edge - b[1].edge))
    nodes.get(parent.parent)!.children.push(nodes.get(key)!);
  // Depths without recursion, so a long chain can't exhaust the stack.
  const queue = [...roots];
  for (let i = 0; i < queue.length; i += 1)
    for (const child of queue[i]!.children) {
      child.depth = queue[i]!.depth + 1;
      queue.push(child);
    }

  let outside = 0;
  group.edges.forEach((edge, index) => {
    if (nested.has(index)) return;
    const from = nodes.get(refKey(edge.from));
    const to = edge.to ? nodes.get(refKey(edge.to)) : undefined;
    if (!from && !to) {
      outside += 1;
      return;
    }
    const unnested: MemberLink["unnested"] = !isAncestry(edge.kind) ? null
      : !from || !to ? "unresolved"
      : !edge.evidence.some((item) => item.kind === edge.kind) ? "unevidenced"
      : under(refKey(edge.from), refKey(edge.to!)) ? "cycle"
      : "second_parent";
    if (from) from.links.push({ key: `${index}:out`, kind: edge.kind, side: "out", other: to?.member ?? null, unnested });
    if (to && to !== from) to.links.push({ key: `${index}:in`, kind: edge.kind, side: "in", other: from?.member ?? null, unnested });
  });
  return { roots, outside };
}

/** Every node of a tree, parents before children, without recursion. */
export function flattenTree(roots: TreeNode[]): TreeNode[] {
  const out: TreeNode[] = [];
  const stack = [...roots].reverse();
  while (stack.length) {
    const node = stack.pop()!;
    out.push(node);
    for (let i = node.children.length - 1; i >= 0; i -= 1) stack.push(node.children[i]!);
  }
  return out;
}

/** Names can repeat, so a member is always labelled with its harness-qualified session too. */
export const memberName = (member: WorkGroupMember | undefined) =>
  member?.displayName ?? "Name not recorded";
