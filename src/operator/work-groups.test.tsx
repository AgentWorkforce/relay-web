import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetReadApiAccess } from "../sessions/read-api";
import { OperatorPage } from "./operator-page";
import {
  VIEWER_SCOPE_UNAVAILABLE,
  workGroupsPage,
  workGroupsPageSchema,
  type WorkGroup,
  type WorkGroupsPage,
} from "./work-groups-api";
// relayhistory-pipeline src/shared/work-groups/fixtures at 60f8869f, unchanged.
import pageOneJson from "./work-groups-fixtures/page-one.json";
import pageTwoJson from "./work-groups-fixtures/page-two.json";
import {
  appendPage,
  compareGroupIds,
  dedupePullRequests,
  orderedGroups,
  flattenTree,
  relationships,
  type GroupTree,
  type TreeNode,
} from "./work-groups-model";
import { WorkGroupsTab } from "./work-groups-tab";

const WORKSPACE = "example-workspace";
const READ = "https://read.example.test";
const pageOne = workGroupsPageSchema.parse(pageOneJson);
const pageTwo = workGroupsPageSchema.parse(pageTwoJson);
const account = {
  authenticated: true,
  user: { id: "test-user", name: "Test" },
  currentWorkspace: { id: WORKSPACE, name: "Example workspace" },
};
const handoff = {
  baseUrl: READ,
  accessToken: "rth_at_read_fake",
  accessTokenExpiresAt: "2099-01-01T00:00:00.000Z",
  tokenType: "Bearer",
  scopes: ["rth:read"],
  workspaceId: WORKSPACE,
};
const attested = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "X-Relayhistory-Workspace-Id": WORKSPACE } });
const scopeUnavailable = () =>
  new Response(
    JSON.stringify({
      error: { code: "unsupported_by_backend", message: "not served", reason: VIEWER_SCOPE_UNAVAILABLE },
    }),
    { status: 501 },
  );

/** Stub every request; `groups` answers the work-groups route by its cursor. */
function transport(groups: (cursor: string | null) => Response | Promise<Response>) {
  const requests: URL[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const url = new URL(String(input), "https://example.test");
      requests.push(url);
      if (url.pathname === "/cloud/api/auth/session") return Response.json(account);
      if (url.pathname.endsWith("/session-read/session")) return Response.json(handoff);
      if (url.origin === READ && url.pathname === "/v1/session-intel/work-groups")
        return groups(url.searchParams.get("cursor"));
      if (url.pathname.endsWith("/sessions"))
        return Response.json({ items: [], members: [], nextCursor: null, error: false });
      if (url.pathname.endsWith("/sessions/activity")) return Response.json({ days: [] });
      return Response.json({}, { status: 404 });
    }),
  );
  return {
    requests,
    groupReads: () => requests.filter((url) => url.pathname === "/v1/session-intel/work-groups"),
  };
}
const bothPages = (cursor: string | null) =>
  cursor === null ? attested(pageOneJson) : cursor === pageOne.nextCursor ? attested(pageTwoJson) : Response.json({}, { status: 400 });
const signal = () => new AbortController().signal;
const tab = () => <WorkGroupsTab accountId="test-user" workspaceId={WORKSPACE} attempt={0} onReload={() => {}} />;

beforeEach(() => {
  forgetReadApiAccess();
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionReadApi: true, sessionWorkGroups: true };
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
});

describe("work groups read", () => {
  it("requests nothing unless the dashboard enables the view and the read API", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const config of [
      {},
      { sessionReadApi: true },
      { sessionReadApi: true, sessionWorkGroups: "true" },
      { sessionReadApi: false, sessionWorkGroups: true },
      // The Session intelligence opt-in doesn't turn this view on.
      { sessionReadApi: true, sessionIntel: true },
    ]) {
      window.__AGENT_RELAY_DASHBOARD_CONFIG__ = config;
      await expect(workGroupsPage(WORKSPACE, null, signal())).resolves.toEqual({
        status: "unavailable",
        reason: "not_served",
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads the first page with no cursor and continues only with the returned one", async () => {
    const { groupReads } = transport(bothPages);
    const first = await workGroupsPage(WORKSPACE, null, signal());
    expect(first).toMatchObject({ status: "ready", page: { nextCursor: "synthetic-continuation" } });
    const second = await workGroupsPage(WORKSPACE, "synthetic-continuation", signal());
    expect(second).toMatchObject({ status: "ready", page: { nextCursor: null } });
    expect(groupReads().map((url) => Object.fromEntries(url.searchParams))).toEqual([
      { workspace: WORKSPACE },
      { workspace: WORKSPACE, cursor: "synthetic-continuation" },
    ]);
  });

  it.each([
    ["a structured reason", { error: { code: "unsupported_by_backend", reason: VIEWER_SCOPE_UNAVAILABLE } }],
    ["a structured code", { error: { code: VIEWER_SCOPE_UNAVAILABLE, message: "no" } }],
    ["a plain code", { error: VIEWER_SCOPE_UNAVAILABLE }],
    ["a sibling reason", { error: "unsupported_by_backend", reason: VIEWER_SCOPE_UNAVAILABLE }],
  ])("reports a 501 viewer-scope refusal sent as %s", async (_, body) => {
    const { requests } = transport(() => new Response(JSON.stringify(body), { status: 501 }));
    await expect(workGroupsPage(WORKSPACE, null, signal())).resolves.toEqual({
      status: "unavailable",
      reason: "viewer_scope",
    });
    // One handoff and one read: no other route or scope is tried.
    expect(requests.map((url) => url.pathname)).toEqual([
      `/cloud/api/v1/workspaces/${WORKSPACE}/session-read/session`,
      "/v1/session-intel/work-groups",
    ]);
  });

  it("treats any other 501 as not served and keeps other failures visible", async () => {
    transport(() => Response.json({ error: { code: "unsupported_by_backend", reason: "session_intel_disabled" } }, { status: 501 }));
    await expect(workGroupsPage(WORKSPACE, null, signal())).resolves.toEqual({ status: "unavailable", reason: "not_served" });
    transport(() => Response.json({ error: "forbidden" }, { status: 403 }));
    await expect(workGroupsPage(WORKSPACE, null, signal())).rejects.toMatchObject({ reason: "read_403" });
  });

  it("refuses another contract, unknown fields, another workspace and a wrong member count", async () => {
    const wrong: unknown[] = [
      // The workspace view's contract and its null cursor are not this view.
      { ...pageOneJson, contract: "session-intel-workspace/1", nextCursor: null },
      { ...pageOneJson, nextCursor: "" },
      { ...pageOneJson, extra: true },
      { ...pageOneJson, workspace: "another-workspace" },
      { ...pageOneJson, groups: [{ ...pageOneJson.groups[0]!, memberCount: 2 }] },
      { ...pageOneJson, groups: [{ ...pageOneJson.groups[0]!, members: [pageOneJson.groups[0]!.members[0], pageOneJson.groups[0]!.members[0], pageOneJson.groups[0]!.members[1]] }] },
    ];
    for (const body of wrong) {
      transport(() => attested(body));
      await expect(workGroupsPage(WORKSPACE, null, signal())).rejects.toThrow("unusable reply");
    }
    transport(() => new Response(JSON.stringify(pageOneJson), { headers: { "X-Relayhistory-Workspace-Id": "another-workspace" } }));
    await expect(workGroupsPage(WORKSPACE, null, signal())).rejects.toMatchObject({ reason: "workspace_not_attested" });
  });
});

describe("work groups model", () => {
  const group = pageOne.groups[0]!;
  const owner = group.members[0]!.session;

  it("orders groups by ID so a changed summary can't move one", () => {
    expect(orderedGroups([pageTwo, pageOne]).map((g) => g.id)).toEqual(["explicit.example-task", "suggested.example-anchor"]);
    const renamed: WorkGroupsPage[] = [
      { ...pageOne, groups: [{ ...group, summary: "Zebra" }] },
      { ...pageTwo, groups: [{ ...pageTwo.groups[0]!, summary: "Aardvark" }] },
    ];
    expect(orderedGroups(renamed).map((g) => g.id)).toEqual(["explicit.example-task", "suggested.example-anchor"]);
    // Bytewise UTF-8, not locale or UTF-16 order.
    expect(["b", "a", "Z", "é", "\u{1F600}", "～"].sort(compareGroupIds)).toEqual(["Z", "a", "b", "é", "～", "\u{1F600}"]);
  });

  it("joins pages only within one workspace, snapshot and time, with each group once", () => {
    expect(appendPage([pageOne], pageTwo)).toHaveLength(2);
    expect(() => appendPage([pageOne], { ...pageTwo, snapshotId: "another-snapshot" })).toThrow();
    expect(() => appendPage([pageOne], { ...pageTwo, asOf: "2000-01-01T00:02:00Z" })).toThrow();
    expect(() => appendPage([pageOne], { ...pageTwo, workspace: "another-workspace" })).toThrow();
    expect(() => appendPage([pageOne], { ...pageTwo, groups: pageOne.groups })).toThrow();
  });

  /** A tree as nested [sessionId, via, children] for comparison. */
  type Shape = [string, string | null, Shape[]];
  const shape = (nodes: TreeNode[]): Shape[] =>
    nodes.map((node) => [node.member.session.sessionId, node.via, shape(node.children)]);
  const linksOf = (tree: GroupTree) =>
    Object.fromEntries(
      flattenTree(tree.roots)
        .filter((node) => node.links.length)
        .map((node) => [
          node.member.session.sessionId,
          node.links.map((link) => [link.kind, link.side, link.other?.session.sessionId ?? null, link.unnested]),
        ]),
    );
  /** A group of the named sessions with the given edges; evidence matches each edge's kind unless told otherwise. */
  function groupOf(
    ids: string[],
    edges: [kind: WorkGroup["edges"][number]["kind"], from: string, to: string | null, evidenceKind?: WorkGroup["evidence"][number]["kind"]][],
    source = "synthetic",
  ): WorkGroup {
    const ref = (sessionId: string) => ({ source, sessionId });
    const built = {
      ...group,
      memberCount: ids.length,
      members: ids.map((sessionId) => ({ ...group.members[1]!, session: ref(sessionId), presence: null })),
      ownerSessions: [],
      pullRequests: [],
      edges: edges.map(([kind, from, to, evidenceKind], index) => ({
        kind,
        from: ref(from),
        to: to === null ? null : ref(to),
        evidence: [{ session: ref(from), eventId: `edge-${index}`, observedAt: "1999-12-01T00:00:00Z", kind: evidenceKind ?? kind }],
      })),
    };
    // Every constructed case is a valid contract group.
    return workGroupsPageSchema.parse({ ...pageOne, groups: [built] }).groups[0]!;
  }

  it("projects the first golden page: spawn nests, the fork is a second parent, other links sit on their members", () => {
    const tree = relationships(group);
    expect(shape(tree.roots)).toEqual([
      ["example-a", null, [["example-child", "spawn", []]]],
      ["example-b", null, []],
    ]);
    expect(linksOf(tree)).toEqual({
      "example-a": [
        ["delegation", "in", "example-b", null],
        ["peer", "out", "example-b", null],
        ["delegation", "out", null, null],
        ["unknown", "in", "example-child", null],
      ],
      "example-child": [
        ["fork", "in", "example-b", "second_parent"],
        ["unknown", "out", "example-a", null],
      ],
      "example-b": [
        ["delegation", "out", "example-a", null],
        ["peer", "in", "example-a", null],
        ["fork", "out", "example-child", "second_parent"],
      ],
    });
    expect(tree.outside).toBe(0);
    expect(relationships(pageTwo.groups[0]!)).toEqual({
      roots: [expect.objectContaining({ via: null, depth: 1, children: [], links: [] })],
      outside: 0,
    });
  });

  it("nests on fork evidence alone and prefers a spawn parent over a fork parent", () => {
    expect(shape(relationships(groupOf(["a", "b"], [["fork", "a", "b"]])).roots)).toEqual([["a", null, [["b", "fork", []]]]]);
    // The fork is recorded first, the spawn second: the spawn still decides the nesting.
    const both = relationships(groupOf(["a", "b", "c"], [["fork", "a", "c"], ["spawn", "b", "c"]]));
    expect(shape(both.roots)).toEqual([["a", null, []], ["b", null, [["c", "spawn", []]]]]);
    expect(linksOf(both)).toEqual({
      a: [["fork", "out", "c", "second_parent"]],
      c: [["fork", "in", "a", "second_parent"]],
    });
  });

  it("builds a tree of any depth with siblings in recorded order", () => {
    const tree = relationships(
      groupOf(
        ["root", "a", "b", "a1", "a2", "a1x", "b1"],
        [["spawn", "root", "a"], ["spawn", "root", "b"], ["fork", "a", "a1"], ["spawn", "a", "a2"], ["spawn", "a1", "a1x"], ["fork", "b", "b1"]],
      ),
    );
    expect(shape(tree.roots)).toEqual([
      ["root", null, [
        ["a", "spawn", [["a1", "fork", [["a1x", "spawn", []]]], ["a2", "spawn", []]]],
        ["b", "spawn", [["b1", "fork", []]]],
      ]],
    ]);
    expect(flattenTree(tree.roots).map((node) => [node.member.session.sessionId, node.depth])).toEqual([
      ["root", 1], ["a", 2], ["a1", 3], ["a1x", 4], ["a2", 3], ["b", 2], ["b1", 3],
    ]);

    // A long chain, recorded leaf-first and members listed out of order.
    const ids = Array.from({ length: 2500 }, (_, i) => `s${i}`);
    const chain = relationships(
      groupOf([...ids].reverse(), ids.slice(1).map((id, i) => ["spawn", `s${i}`, id] as [ "spawn", string, string ]).reverse()),
    );
    const flat = flattenTree(chain.roots);
    expect(chain.roots).toHaveLength(1);
    expect(flat.map((node) => node.member.session.sessionId)).toEqual(ids);
    expect(flat.at(-1)!.depth).toBe(2500);
    expect(flat.every((node) => node.links.length === 0)).toBe(true);
  });

  it("keeps every member and edge through cycles", () => {
    // a -> b -> c -> a: opened at the first member, the closing edge kept on both ends.
    const ring = relationships(groupOf(["a", "b", "c"], [["spawn", "a", "b"], ["spawn", "b", "c"], ["spawn", "c", "a"]]));
    expect(shape(ring.roots)).toEqual([["a", null, [["b", "spawn", [["c", "spawn", []]]]]]]);
    expect(linksOf(ring)).toEqual({ a: [["spawn", "in", "c", "cycle"]], c: [["spawn", "out", "a", "cycle"]] });

    // The same ring whichever member the page lists first.
    const rotated = relationships(groupOf(["c", "a", "b"], [["spawn", "a", "b"], ["spawn", "b", "c"], ["spawn", "c", "a"]]));
    expect(shape(rotated.roots)).toEqual([["c", null, [["a", "spawn", [["b", "spawn", []]]]]]]);

    // A two-session loop and a session recorded as its own parent.
    const pair = relationships(groupOf(["a", "b"], [["fork", "a", "b"], ["fork", "b", "a"], ["spawn", "a", "a"]]));
    expect(shape(pair.roots)).toEqual([["a", null, [["b", "fork", []]]]]);
    expect(linksOf(pair)).toEqual({
      a: [["fork", "in", "b", "cycle"], ["spawn", "out", "a", "cycle"]],
      b: [["fork", "out", "a", "cycle"]],
    });

    // A member of a cycle with another parent outside it nests there instead of floating.
    const anchored = relationships(groupOf(["a", "b", "x"], [["spawn", "a", "b"], ["spawn", "b", "a"], ["spawn", "x", "a"]]));
    expect(shape(anchored.roots)).toEqual([["x", null, [["a", "spawn", [["b", "spawn", []]]]]]]);
    expect(linksOf(anchored)).toEqual({ a: [["spawn", "in", "b", "cycle"]], b: [["spawn", "out", "a", "cycle"]] });

    for (const tree of [ring, rotated, pair, anchored]) {
      const placed = flattenTree(tree.roots).map((node) => node.member.session.sessionId);
      expect(new Set(placed).size).toBe(placed.length);
    }
  });

  it("keeps members whose parent is missing, unevidenced or outside the group, without naming the outsider", () => {
    const tree = relationships(
      groupOf(
        ["a", "b", "c"],
        [
          ["spawn", "gone", "a"], // the parent isn't a member shown here
          ["spawn", "a", null], // the child isn't resolved
          ["spawn", "a", "b", "unknown"], // no spawn event behind the spawn edge
          ["fork", "a", "c", "spawn"], // a fork edge backed only by a spawn event
          ["peer", "gone", "elsewhere"], // nobody in this group
          ["delegation", "gone", null],
        ],
      ),
    );
    expect(shape(tree.roots)).toEqual([["a", null, []], ["b", null, []], ["c", null, []]]);
    expect(linksOf(tree)).toEqual({
      a: [
        ["spawn", "in", null, "unresolved"],
        ["spawn", "out", null, "unresolved"],
        ["spawn", "out", "b", "unevidenced"],
        ["fork", "out", "c", "unevidenced"],
      ],
      b: [["spawn", "in", "a", "unevidenced"]],
      c: [["fork", "in", "a", "unevidenced"]],
    });
    expect(tree.outside).toBe(2);
    expect(JSON.stringify(tree)).not.toMatch(/gone|elsewhere/);
  });

  it("accounts for every edge exactly once per member it names", () => {
    const g = groupOf(
      ["a", "b", "c", "d"],
      [["spawn", "a", "b"], ["fork", "c", "b"], ["peer", "a", "c"], ["delegation", "a", "d"], ["reports_to", "d", "a"], ["unknown", "b", "d"], ["spawn", "b", "a"], ["peer", "x", "y"]],
    );
    const tree = relationships(g);
    const nodes = flattenTree(tree.roots);
    const nestedEdges = nodes.filter((node) => node.via).length;
    const linkEdges = new Set(nodes.flatMap((node) => node.links.map((link) => link.key.split(":")[0])));
    expect(nodes).toHaveLength(4);
    expect(nestedEdges + linkEdges.size + tree.outside).toBe(g.edges.length);
  });

  it("shows a pull request once with each distinct session relation and event", () => {
    const [seven] = group.pullRequests;
    const again = {
      repository: " Example/Demo.git ",
      number: 7,
      relations: [
        // Same owner relation, one known and one new event.
        { ...seven!.relations[0]!, evidence: [...seven!.relations[0]!.evidence, { ...seven!.relations[0]!.evidence[0]!, eventId: "example-ownership-2" }] },
        // The owner also mentioned it: a distinct relation for the same session.
        { ...seven!.relations[1]!, session: owner, evidence: [{ ...seven!.relations[1]!.evidence[0]!, session: owner }] },
      ],
    };
    const merged = dedupePullRequests([...group.pullRequests, again]);
    expect(merged.map((pr) => [pr.repository, pr.number])).toEqual([["example/demo", 7], ["example/demo", 11]]);
    expect(merged[0]!.relations.map((r) => [r.session.sessionId, r.relation, r.evidence.map((e) => e.eventId)])).toEqual([
      ["example-a", "owner", ["example-ownership", "example-ownership-2"]],
      ["example-b", "mention", ["example-mention"]],
      ["example-a", "mention", ["example-mention"]],
    ]);
    // A different number or repository is a different pull request.
    expect(dedupePullRequests([seven!, { ...seven!, repository: "example/other" }, { ...seven!, number: 8 }])).toHaveLength(3);
  });
});

describe("work groups view", () => {
  it("renders the first golden page: summary, distinct members, the spawn, flat links and each PR once", async () => {
    transport(bothPages);
    render(tab());
    const card = await screen.findByRole("article", { name: "Review the export changes" });
    expect(within(card).getByText(/Declared group · 3 members/)).toBeVisible();

    const members = within(card).getByRole("list", { name: "Members of Review the export changes" });
    // Three members share a display name and stay three sessions.
    expect(within(members).getAllByText("Example contributor", { selector: "strong" })).toHaveLength(3);
    const top = [...members.children] as HTMLElement[];
    expect(top.map((item) => item.dataset.session)).toEqual(["example-a", "example-b"]);
    const nested = top[0]!.querySelector<HTMLElement>(":scope > ul")!;
    expect(([...nested.children] as HTMLElement[]).map((item) => item.dataset.session)).toEqual(["example-child"]);
    expect(within(nested).getByText(/Spawned by Example contributor \(synthetic · example-a\)/)).toBeVisible();
    // The peer is beside the owner, not under it.
    expect(within(top[1]!).queryByText(/Spawned by/)).toBeNull();

    // Every other recorded link is listed on the members it joins, from that member's side.
    const linkTexts = (sessionId: string) =>
      ([...within(card).getByRole("list", { name: `Links for ${sessionId}` }).children] as HTMLElement[]).map((item) => item.textContent);
    expect(linkTexts("example-a")).toEqual([
      "Delegated work by Example contributor (synthetic · example-b)",
      "Peer of Example contributor (synthetic · example-b)",
      "Delegated to a session not shown here",
      "Linked to Example contributor (synthetic · example-child) (type not recorded)",
    ]);
    expect(linkTexts("example-child")).toEqual([
      "Forked from Example contributor (synthetic · example-b)Another recorded parent; the session is shown once, under the first.",
      "Linked to Example contributor (synthetic · example-a) (type not recorded)",
    ]);
    expect(linkTexts("example-b")).toEqual([
      "Delegated to Example contributor (synthetic · example-a)",
      "Peer of Example contributor (synthetic · example-a)",
      "Forked into Example contributor (synthetic · example-child)Another recorded parent; the session is shown once, under the first.",
    ]);
    expect(within(card).queryByText(/Other recorded links/)).toBeNull();
    // The fixture's source has no harness icon: the generic glyph and the recorded name.
    for (const item of members.querySelectorAll<HTMLElement>(".operator-harness")) {
      expect(item.dataset.harnessSource).toBe("synthetic");
      expect(item).toHaveTextContent(/^synthetic$/);
      expect(item.querySelector("img")).toBeNull();
      expect(item.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    }

    const prs = within(card).getByRole("list", { name: "Pull requests in Review the export changes" });
    expect(within(prs).getAllByText(/^example\/demo #\d+$/).map((el) => el.textContent)).toEqual(["example/demo #7", "example/demo #11"]);
    expect(within(prs).getByText(/Owned by/)).toBeVisible();
    expect(within(prs).getAllByText(/Mentioned by/)).toHaveLength(2);

    expect(screen.getByText(/1 group loaded · more available/)).toBeVisible();
    expect(screen.getByRole("list", { name: "Source coverage" })).toHaveTextContent("synthetic: partial through");
    // Milestone one shows membership and links only.
    expect(screen.queryByText(/Needs|Review proposed change|Outcome|Running/i)).toBeNull();
  });

  it("continues to the second golden page in ID order and stops at the null cursor", async () => {
    const { groupReads } = transport(bothPages);
    render(tab());
    await screen.findByRole("article", { name: "Review the export changes" });
    fireEvent.click(screen.getByRole("button", { name: "Load more groups" }));
    const second = await screen.findByRole("article", { name: "Document export behavior" });
    expect(within(second).getByText(/Suggested group · 1 member$/)).toBeVisible();
    expect(within(second).getByText("Role not recorded")).toBeVisible();
    expect(within(second).queryByRole("list", { name: /Links for|Pull requests in/ })).toBeNull();
    expect(screen.getAllByRole("article").map((card) => card.dataset.groupId)).toEqual([
      "explicit.example-task",
      "suggested.example-anchor",
    ]);
    expect(screen.queryByRole("button", { name: "Load more groups" })).toBeNull();
    expect(screen.getByText(/^2 groups loaded · as of/)).toBeVisible();
    expect(groupReads().map((url) => url.searchParams.get("cursor"))).toEqual([null, "synthetic-continuation"]);
  });

  it("shows nothing and asks nothing else when the first read is a 501 viewer-scope refusal", async () => {
    const { requests, groupReads } = transport(scopeUnavailable);
    render(tab());
    expect(await screen.findByRole("alert")).toHaveTextContent("can't be shown for your access");
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(groupReads()).toHaveLength(1);
    expect(requests.some((url) => url.pathname.includes("/sessions") || url.pathname.includes("session-intel/workspace"))).toBe(false);
  });

  it("clears the loaded groups when a later page is a 501 viewer-scope refusal", async () => {
    const { requests, groupReads } = transport((cursor) => (cursor === null ? attested(pageOneJson) : scopeUnavailable()));
    render(tab());
    await screen.findByRole("article", { name: "Review the export changes" });
    fireEvent.click(screen.getByRole("button", { name: "Load more groups" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("no wider view is used instead");
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.queryByText(/Example contributor|example\/demo|example-a/)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    // Exactly the first page and the refused continuation: no restart, no other route.
    expect(groupReads().map((url) => url.searchParams.get("cursor"))).toEqual([null, "synthetic-continuation"]);
    expect(requests.every((url) => url.pathname.endsWith("/session-read/session") || url.pathname === "/v1/session-intel/work-groups")).toBe(true);
  });

  it.each([
    ["a refused cursor", () => Response.json({ error: "invalid_cursor" }, { status: 400 })],
    ["another snapshot", () => attested({ ...pageTwoJson, snapshotId: "another-snapshot" })],
    ["a repeated group", () => attested({ ...pageOneJson, nextCursor: null })],
  ])("clears the list instead of restarting or mixing views on %s", async (_, reply) => {
    const { groupReads } = transport((cursor) => (cursor === null ? attested(pageOneJson) : reply()));
    const onReload = vi.fn();
    render(<WorkGroupsTab accountId="test-user" workspaceId={WORKSPACE} attempt={0} onReload={onReload} />);
    await screen.findByRole("article", { name: "Review the export changes" });
    fireEvent.click(screen.getByRole("button", { name: "Load more groups" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("no longer current");
    expect(screen.queryByRole("article")).toBeNull();
    expect(groupReads()).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Reload work groups" }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("keeps the loaded groups when a later page could not be reached", async () => {
    transport((cursor) => (cursor === null ? attested(pageOneJson) : Response.json({}, { status: 503 })));
    render(tab());
    await screen.findByRole("article", { name: "Review the export changes" });
    fireEvent.click(screen.getByRole("button", { name: "Load more groups" }));
    expect(await screen.findByText(/Could not load more groups/)).toBeVisible();
    expect(screen.getByRole("article", { name: "Review the export changes" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Load more groups" })).toBeEnabled();
  });

  it("labels a group without a recorded summary and keys it by ID", async () => {
    const unnamed = { ...pageTwoJson, groups: [{ ...pageTwoJson.groups[0]!, summary: null }] };
    transport(() => attested(unnamed));
    render(tab());
    const card = await screen.findByRole("article", { name: "Summary not recorded" });
    expect(card.dataset.groupId).toBe("suggested.example-anchor");
  });

  it("says so when the workspace has no visible groups", async () => {
    transport(() => attested({ ...pageTwoJson, groups: [] }));
    render(tab());
    expect(await screen.findByText(/No work groups are recorded for what you can see/)).toBeVisible();
  });
});

describe("work groups member tree and harness icons", () => {
  const base = pageOneJson.groups[0]!;
  const member = (source: string, sessionId: string, displayName: string | null = "Example contributor") => ({
    ...base.members[1]!,
    presence: null,
    session: { source, sessionId },
    displayName,
    membershipEvidence: [{ ...base.members[1]!.membershipEvidence[0]!, session: { source, sessionId } }],
  });
  const edge = (kind: string, from: { source: string; sessionId: string }, to: { source: string; sessionId: string } | null) => ({
    kind,
    from,
    to,
    evidence: [{ session: from, eventId: `edge-${kind}-${from.sessionId}`, kind, observedAt: "1999-12-01T00:00:00Z" }],
  });
  const onePage = (members: ReturnType<typeof member>[], edges: ReturnType<typeof edge>[]) => ({
    ...pageOneJson,
    nextCursor: null,
    groups: [{ ...base, memberCount: members.length, members, edges, ownerSessions: [], pullRequests: [] }],
  });

  it("shows each member's harness from its recorded source, never from its display name", async () => {
    // Session sources as the session directory records them, plus the recorded Claude variants.
    const cases: [source: string, label: string, icon: string | null][] = [
      ["claude", "Claude Code", "claude"],
      ["claude-code", "Claude Code", "claude"],
      ["codex", "Codex", "codex"],
      ["gemini", "Gemini CLI", "gemini"],
      ["grok", "Grok", "grok"],
      ["opencode", "OpenCode", "opencode"],
      ["devin", "Devin", "devin"],
      ["some-new-harness", "some-new-harness", null],
      // Not a recorded source: case and near-misses are not folded into a known harness.
      ["Claude", "Claude", null],
      ["gemini-cli", "gemini-cli", null],
    ];
    const members = cases.map(([source], i) =>
      // Display names that name a different harness, or none, must not change the icon.
      member(source, `session-${i}`, i % 2 ? "Codex helper" : i === 0 ? null : "claude gemini grok"),
    );
    transport(() => attested(onePage(members, [])));
    render(tab());
    const card = await screen.findByRole("article", { name: "Review the export changes" });
    const rows = [...within(card).getByRole("list", { name: "Members of Review the export changes" }).children] as HTMLElement[];
    expect(rows).toHaveLength(cases.length);
    cases.forEach(([source, label, icon], i) => {
      const harness = rows[i]!.querySelector<HTMLElement>(".operator-harness")!;
      expect(harness.dataset.harnessSource).toBe(source);
      // The harness is always named in text beside the icon, so the icon itself is decorative.
      expect(harness).toHaveTextContent(new RegExp(`^${label}$`));
      const img = harness.querySelector("img");
      if (icon) {
        expect(img).toHaveAttribute("src", expect.stringMatching(new RegExp(`onboarding-icons/${icon}\\.svg$`)));
        expect(img).toHaveAttribute("alt", "");
        expect(harness.querySelector("svg")).toBeNull();
      } else {
        expect(img).toBeNull();
        expect(harness.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
      }
    });
    expect(within(rows[0]!).getByText("Name not recorded")).toBeVisible();
  });

  it("renders a deep mixed-harness tree with siblings, a second parent, a cycle and a missing parent", async () => {
    const lead = { source: "claude", sessionId: "lead" };
    const build = { source: "codex", sessionId: "build" };
    const review = { source: "gemini", sessionId: "review" };
    const fix = { source: "grok", sessionId: "fix" };
    const docs = { source: "opencode", sessionId: "docs" };
    const deploy = { source: "devin", sessionId: "deploy" };
    const stray = { source: "codex", sessionId: "stray" };
    const hidden = { source: "claude", sessionId: "hidden-parent" };
    const page = onePage(
      [lead, build, review, fix, docs, deploy, stray].map((ref) => member(ref.source, ref.sessionId, `${ref.sessionId} agent`)),
      [
        edge("spawn", lead, build),
        edge("spawn", lead, review),
        edge("fork", build, fix),
        edge("spawn", fix, docs),
        edge("spawn", docs, deploy),
        edge("fork", review, fix), // a second recorded parent
        edge("spawn", deploy, lead), // closes a cycle back to the top
        edge("spawn", hidden, stray), // its parent isn't shown
        edge("peer", build, review),
        edge("delegation", lead, deploy),
      ],
    );
    transport(() => attested(page));
    const { container } = render(tab());
    const card = await screen.findByRole("article", { name: "Review the export changes" });
    const depths = Object.fromEntries(
      [...card.querySelectorAll<HTMLElement>("li[data-session]")].map((item) => [item.dataset.session, Number(item.dataset.depth)]),
    );
    expect(depths).toEqual({ lead: 1, build: 2, fix: 3, docs: 4, deploy: 5, review: 2, stray: 1 });
    const row = (id: string) => card.querySelector<HTMLElement>(`li[data-session="${id}"]`)!;
    const childrenOf = (id: string) =>
      [...(row(id).querySelector(":scope > ul")?.children ?? [])].map((item) => (item as HTMLElement).dataset.session);
    expect(childrenOf("lead")).toEqual(["build", "review"]);
    expect(childrenOf("build")).toEqual(["fix"]);
    expect(childrenOf("docs")).toEqual(["deploy"]);
    const own = (id: string) => row(id).querySelector<HTMLElement>(":scope > .operator-member")!;
    expect(own("fix")).toHaveTextContent("Forked from build agent (Codex · build)");
    expect(own("docs")).toHaveTextContent("Spawned by fix agent (Grok · fix)");
    expect(own("fix").querySelector("img")).toHaveAttribute("src", expect.stringMatching(/grok\.svg$/));
    const links = (id: string) =>
      [...within(own(id)).getByRole("list", { name: `Links for ${id}` }).children].map((item) => item.textContent);
    expect(links("fix")).toEqual(["Forked from review agent (Gemini CLI · review)Another recorded parent; the session is shown once, under the first."]);
    expect(links("lead")).toEqual([
      "Spawned by deploy agent (Devin · deploy)Not nested: it would place a session under itself.",
      "Delegated to deploy agent (Devin · deploy)",
    ]);
    expect(links("build")).toEqual(["Peer of review agent (Gemini CLI · review)"]);
    expect(links("stray")).toEqual(["Spawned by a session not shown here"]);
    // The parent outside the group is never named, and edge events stay withheld.
    expect(container.innerHTML).not.toMatch(/hidden-parent|edge-|event=|1999/);
    // Every member once.
    expect(card.querySelectorAll("li[data-session]")).toHaveLength(7);
  });

  it("renders a forty-level chain and counts links that name nobody shown", async () => {
    const refs = Array.from({ length: 40 }, (_, i) => ({ source: i % 2 ? "codex" : "claude", sessionId: `level-${i + 1}` }));
    const outsider = { source: "codex", sessionId: "outsider-1" };
    const page = onePage(
      refs.map((ref) => member(ref.source, ref.sessionId)),
      [...refs.slice(1).map((ref, i) => edge(i % 3 ? "spawn" : "fork", refs[i]!, ref)), edge("peer", outsider, { source: "codex", sessionId: "outsider-2" })],
    );
    transport(() => attested(page));
    const { container } = render(tab());
    const card = await screen.findByRole("article", { name: "Review the export changes" });
    const rows = [...card.querySelectorAll<HTMLElement>("li[data-session]")];
    expect(rows.map((item) => Number(item.dataset.depth))).toEqual(refs.map((_, i) => i + 1));
    expect(rows.at(-1)!.dataset.session).toBe("level-40");
    expect(within(card).getByText("1 recorded link involves only sessions not shown here.")).toBeVisible();
    expect(container.innerHTML).not.toMatch(/outsider/);
  });
});

describe("operator page", () => {
  it("has no Work groups tab and reads nothing from the route while the view is off", async () => {
    window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionReadApi: false };
    const { groupReads } = transport(bothPages);
    render(<OperatorPage />);
    await screen.findByRole("button", { name: "Tasks" });
    expect(screen.queryByRole("button", { name: "Work groups" })).toBeNull();
    expect(groupReads()).toHaveLength(0);
  });

  it("reads work groups only when its tab is opened, and starts over on Refresh", async () => {
    const { groupReads } = transport(bothPages);
    render(<OperatorPage />);
    const button = await screen.findByRole("button", { name: "Work groups" });
    expect(groupReads()).toHaveLength(0);
    fireEvent.click(button);
    await screen.findByRole("article", { name: "Review the export changes" });
    // The session search and period don't apply to this view.
    expect(screen.queryByPlaceholderText("Search recorded work")).toBeNull();
    expect(screen.queryByLabelText("Period")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Load more groups" }));
    await screen.findByRole("article", { name: "Document export behavior" });
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(groupReads()).toHaveLength(3));
    await screen.findByRole("article", { name: "Review the export changes" });
    expect(screen.queryByRole("article", { name: "Document export behavior" })).toBeNull();
    expect(groupReads().map((url) => url.searchParams.get("cursor"))).toEqual([null, "synthetic-continuation", null]);
  });
});

describe("operator page request isolation", () => {
  const broader = (requests: URL[]) =>
    requests.filter((url) => /\/sessions(\/activity)?$/.test(url.pathname) || url.pathname.endsWith("/summary")).length;
  const sessionRow = {
    sessionId: "synthetic-1",
    source: "codex",
    taskTitle: "Fix the search filter",
    project: { name: "web" },
    lastTs: "2026-12-01T10:00:00Z",
  };
  function page(groups: (cursor: string | null) => Response) {
    const stub = transport(groups);
    const inner = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = new URL(String(input), "https://example.test");
      if (url.pathname.endsWith("/sessions"))
        return Response.json({ items: [sessionRow], members: [], nextCursor: null, error: false, now: "2026-12-01T11:00:00Z" });
      return inner(input, init);
    });
    return stub;
  }

  // The refusal as a backend might word it, with detail that must never be shown.
  const refusedScope = () =>
    Response.json(
      {
        error: "unsupported_by_backend",
        reason: VIEWER_SCOPE_UNAVAILABLE,
        message: "Private backend detail: excluded-private-session",
        sessions: ["excluded-private-session"],
      },
      { status: 501 },
    );
  const scopedOnly = (urls: URL[]) =>
    urls.every((url) => url.pathname === "/v1/session-intel/work-groups" || url.pathname.endsWith("/session-read/session"));

  it("a 501 viewer-scope refusal and its retry send only the scoped read and show no session results", async () => {
    const { requests, groupReads } = page(scopeUnavailable);
    render(<OperatorPage />);
    await screen.findByRole("link", { name: "Fix the search filter" });
    const before = broader(requests);
    const mark = requests.length;
    fireEvent.click(screen.getByRole("button", { name: "Work groups" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("can't be shown for your access");
    // Nothing read for the session list stays on screen beside the refusal.
    expect(screen.queryByText(/Fix the search filter|sessions loaded|^Read /)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(groupReads()).toHaveLength(2));
    expect(await screen.findByRole("alert")).toHaveTextContent("can't be shown for your access");
    expect(groupReads().every((url) => url.searchParams.get("cursor") === null)).toBe(true);
    expect(broader(requests)).toBe(before);
    // Every request since the tab was chosen is the scoped read or its token.
    expect(requests.slice(mark).length).toBeGreaterThanOrEqual(2);
    expect(scopedOnly(requests.slice(mark))).toBe(true);
    expect(screen.queryByText(/Fix the search filter|sessions loaded|^Read /)).toBeNull();
  });

  it("shows a fixed message for a refusal, never the backend's code or detail", async () => {
    const { requests } = page(refusedScope);
    render(<OperatorPage />);
    await screen.findByRole("link", { name: "Fix the search filter" });
    const mark = requests.length;
    fireEvent.click(screen.getByRole("button", { name: "Work groups" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("can't be shown for your access");
    expect(document.body.textContent).not.toMatch(/work_group_viewer_scope_unavailable|unsupported_by_backend|excluded-private-session|Private backend detail/);
    expect(screen.queryByRole("article")).toBeNull();
    expect(scopedOnly(requests.slice(mark))).toBe(true);
  });

  it("reloading a cleared list reads work groups again and nothing broader", async () => {
    const { requests, groupReads } = page((cursor) =>
      cursor === null ? attested(pageOneJson) : Response.json({ error: "invalid_cursor" }, { status: 400 }),
    );
    render(<OperatorPage />);
    await screen.findByRole("link", { name: "Fix the search filter" });
    const before = broader(requests);
    const mark = requests.length;
    fireEvent.click(screen.getByRole("button", { name: "Work groups" }));
    await screen.findByRole("article", { name: "Review the export changes" });
    fireEvent.click(screen.getByRole("button", { name: "Load more groups" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reload work groups" }));
    await screen.findByRole("article", { name: "Review the export changes" });
    expect(groupReads().map((url) => url.searchParams.get("cursor"))).toEqual([null, "synthetic-continuation", null]);
    expect(broader(requests)).toBe(before);
    expect(scopedOnly(requests.slice(mark))).toBe(true);
  });

  it("refreshing the session tabs does not read work groups", async () => {
    const { requests, groupReads } = page(bothPages);
    render(<OperatorPage />);
    await screen.findByRole("link", { name: "Fix the search filter" });
    const before = broader(requests);
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(broader(requests)).toBeGreaterThan(before));
    await screen.findByRole("link", { name: "Fix the search filter" });
    expect(groupReads()).toHaveLength(0);
  });
});

describe("work groups evidence", () => {
  it("offers no event link and puts no evidence identifier in a URL, the DOM or accessible text", async () => {
    // Evidence recorded in a session outside the group: it must not surface either.
    const outside = { source: "synthetic", sessionId: "example-outsider" };
    const group = pageOneJson.groups[0]!;
    const body = {
      ...pageOneJson,
      nextCursor: null,
      groups: [{
        ...group,
        evidence: [...group.evidence, { session: outside, eventId: "example-outside-event", kind: "declaration", observedAt: "1999-12-01T00:00:00Z" }],
      }],
    };
    transport(() => attested(body));
    const { container } = render(tab());
    const card = await screen.findByRole("article", { name: "Review the export changes" });
    const eventIds = new Set<string>();
    JSON.stringify(body, (key, value: unknown) => {
      if (key === "eventId" && typeof value === "string") eventIds.add(value);
      return value;
    });
    expect(eventIds.size).toBeGreaterThan(5);
    const html = container.innerHTML;
    for (const eventId of eventIds) expect(html).not.toContain(eventId);
    expect(html).not.toContain("example-outsider");
    expect(html).not.toMatch(/event=/);
    // Event times and kinds are event-derived and stay out as well.
    expect(html).not.toMatch(/1999|Declared ·|Inferred|Ownership|Mention ·/);
    const hrefs = within(card).getAllByRole("link").map((link) => link.getAttribute("href")!);
    // Every remaining link opens a member's session, nothing else.
    const members = group.members.map((member) => member.session.sessionId);
    for (const href of hrefs) {
      const params = new URL(href, "https://example.test").searchParams;
      expect([...params.keys()].sort()).toEqual(["session", "source", "workspace"]);
      expect(members).toContain(params.get("session"));
    }
    expect(within(card).queryByRole("list", { name: /evidence/i })).toBeNull();
    // The facts themselves stay: nesting, flat links and pull requests.
    expect(within(card).getByText(/Spawned by Example contributor/)).toBeVisible();
    expect(within(card).getByRole("list", { name: "Links for example-a" })).toBeVisible();
    expect(within(card).getByText("example/demo #7")).toBeVisible();
  });
});

describe("work groups partial-read header", () => {
  const withHeader = (value: string) =>
    new Response(JSON.stringify(pageOneJson), {
      headers: { "X-Relayhistory-Workspace-Id": WORKSPACE, "X-Sessions-Read-Incomplete": value },
    });

  it.each(["session_partial", "session_partial_unbounded"])(
    "refuses a page marked %s instead of showing it as a whole view",
    async (reason) => {
      transport(() => withHeader(reason));
      await expect(workGroupsPage(WORKSPACE, null, signal())).rejects.toThrow("unusable reply");
      transport(() => attested({ ...pageOneJson, incomplete: { reason } }));
      await expect(workGroupsPage(WORKSPACE, null, signal())).rejects.toThrow("unusable reply");
    },
  );

  it("refuses an unrecognised or contradictory partial marker", async () => {
    transport(() => withHeader("something_else"));
    await expect(workGroupsPage(WORKSPACE, null, signal())).rejects.toThrow("temporarily unavailable");
    transport(() =>
      new Response(JSON.stringify({ ...pageOneJson, incomplete: { reason: "session_partial" } }), {
        headers: { "X-Relayhistory-Workspace-Id": WORKSPACE, "X-Sessions-Read-Incomplete": "session_partial_unbounded" },
      }),
    );
    await expect(workGroupsPage(WORKSPACE, null, signal())).rejects.toThrow("temporarily unavailable");
  });

  it("shows no group from a page that arrived with the partial header", async () => {
    transport(() => withHeader("session_partial"));
    render(tab());
    expect(await screen.findByRole("alert")).toHaveTextContent("nothing is displayed");
    expect(screen.queryByRole("article")).toBeNull();
  });

  it("clears loaded groups when a later page arrives with the partial header", async () => {
    transport((cursor) =>
      cursor === null
        ? attested(pageOneJson)
        : new Response(JSON.stringify(pageTwoJson), {
            headers: { "X-Relayhistory-Workspace-Id": WORKSPACE, "X-Sessions-Read-Incomplete": "session_partial" },
          }),
    );
    render(tab());
    await screen.findByRole("article", { name: "Review the export changes" });
    fireEvent.click(screen.getByRole("button", { name: "Load more groups" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("no longer current");
    expect(screen.queryByRole("article")).toBeNull();
  });
});

it.each([undefined, "false", "true"])("writes the Work groups view gate as a strict boolean, off by default (%s)", (value) => {
  const directory = mkdtempSync(join(tmpdir(), "dashboard-work-groups-"));
  try {
    const env: NodeJS.ProcessEnv = { ...process.env, DASHBOARD_HTML_ROOT: directory };
    if (value === undefined) delete env.DASHBOARD_SESSION_WORK_GROUPS_ENABLED;
    else env.DASHBOARD_SESSION_WORK_GROUPS_ENABLED = value;
    execFileSync("sh", [resolve("docker/40-runtime-config.sh")], { env, stdio: "pipe" });
    const context = { window: {} as { __AGENT_RELAY_DASHBOARD_CONFIG__?: { sessionWorkGroups: unknown } } };
    runInNewContext(readFileSync(join(directory, "runtime-config.js"), "utf8"), context);
    expect(context.window.__AGENT_RELAY_DASHBOARD_CONFIG__?.sessionWorkGroups).toBe(value === "true");
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

it("refuses a malformed Work groups view gate", () => {
  const directory = mkdtempSync(join(tmpdir(), "dashboard-work-groups-"));
  try {
    for (const value of ["", "yes", "TRUE", "1"])
      expect(() => execFileSync("sh", [resolve("docker/40-runtime-config.sh")], {
        env: { ...process.env, DASHBOARD_HTML_ROOT: directory, DASHBOARD_SESSION_WORK_GROUPS_ENABLED: value }, stdio: "pipe",
      })).toThrow();
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
