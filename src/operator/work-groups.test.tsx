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
  relationships,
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
  const [owner, peer, child] = group.members.map((member) => member.session) as [
    WorkGroup["members"][number]["session"],
    WorkGroup["members"][number]["session"],
    WorkGroup["members"][number]["session"],
  ];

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

  it("nests only the evidenced spawn and keeps peer, delegation, fork and unknown links flat", () => {
    const { tree, links } = relationships(group);
    expect(tree.map((node) => node.member.session)).toEqual([owner, peer]);
    expect(tree[0]!.children.map((node) => node.member.session)).toEqual([child]);
    expect(tree[0]!.children[0]!.evidence.map((item) => item.eventId)).toEqual(["example-spawn"]);
    expect(tree[1]!.children).toEqual([]);
    expect(links.map((link) => [link.kind, link.from, link.to, link.unnested])).toEqual([
      ["delegation", peer, owner, null],
      ["peer", owner, peer, null],
      ["delegation", owner, null, null],
      ["fork", peer, child, null],
      ["unknown", child, owner, null],
    ]);
  });

  it("does not nest a spawn link without spawn evidence, an unresolved one, or one that closes a cycle", () => {
    const spawn = group.edges[0]!;
    const unevidenced = { ...spawn, evidence: [{ ...spawn.evidence[0]!, kind: "unknown" as const }] };
    const flat = relationships({ ...group, edges: [unevidenced, { ...spawn, to: null }] });
    expect(flat.tree.map((node) => node.children.length)).toEqual([0, 0, 0]);
    expect(flat.links.map((link) => link.unnested)).toEqual(["no_spawn_evidence", "unresolved"]);

    const back = { ...spawn, from: child, to: owner, evidence: [{ ...spawn.evidence[0]!, session: child, eventId: "example-back" }] };
    const cycle = relationships({ ...group, edges: [spawn, back, spawn] });
    const placed = (nodes: typeof cycle.tree): string[] =>
      nodes.flatMap((node) => [node.member.session.sessionId, ...placed(node.children)]);
    // Every member once, however the cycle is entered.
    expect(placed(cycle.tree).sort()).toEqual(["example-a", "example-b", "example-child"]);
    expect(cycle.links.map((link) => link.unnested)).toContain("repeat");
    expect(cycle.links.length + 1).toBe(3);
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

    const links = within(card).getByRole("list", { name: "Links in Review the export changes" });
    const kinds = ([...links.children] as HTMLElement[]).map((item) => item.querySelector(".operator-link-kind")!.textContent);
    expect(kinds).toEqual(["Delegation", "Peer", "Delegation", "Fork", "Type not recorded"]);
    expect(within(links).getByText("a session not shown here")).toBeVisible();
    expect(within(links).queryByText(/Spawn$/)).toBeNull();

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
    expect(within(second).queryByRole("list", { name: /Links in|Pull requests in/ })).toBeNull();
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
    expect(within(card).getByRole("list", { name: "Links in Review the export changes" })).toBeVisible();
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
