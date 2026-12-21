import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { workGroupsPageSchema, type WorkGroup, type WorkGroupsRead } from "../operator/work-groups-api";

const api = vi.hoisted(() => ({ enabled: true, pages: [] as WorkGroupsRead[], calls: [] as Array<string | null> }));
vi.mock("../operator/work-groups-api", async (original) => ({
  ...(await original<typeof import("../operator/work-groups-api")>()),
  workGroupsViewEnabled: () => api.enabled,
  workGroupsPage: async (_workspace: string, cursor: string | null) => {
    api.calls.push(cursor);
    return api.pages.shift() ?? { status: "unavailable", reason: "not_served" };
  },
}));

const { WorkstreamRail, workstreamsFor, WORKSTREAM_RAIL_MAX_PAGES } = await import("./WorkstreamRail");

const BOT = { source: "grok-bot", sessionId: "bot-7@2026-W52" };
const CODER = { source: "claude", sessionId: "coder-1" };
const at = "2026-12-21T10:00:00.000Z";
const evidence = (session: { source: string; sessionId: string }, eventId: string, observedAt = at) =>
  ({ session, eventId, observedAt, kind: "mention" as const });
const member = (session: { source: string; sessionId: string }, cites: ReturnType<typeof evidence>[]) => ({
  session, displayName: null, registrationRef: null, membershipEvidence: cites, role: "unknown" as const,
  presence: null, lifecycle: "unknown" as const, outcome: "unknown" as const, humanDecision: "unknown" as const,
});
function group(id: string, summary: string | null, members: ReturnType<typeof member>[], kind: "explicit" | "suggested" = "suggested"): WorkGroup {
  return {
    id, kind, evidence: members.flatMap((m) => m.membershipEvidence), summary,
    outcome: { state: "unknown", reason: null, evidence: [] }, decisions: [], ownerSessions: [], state: "unknown",
    memberCount: members.length, members, edges: [], pullRequests: [],
  } as WorkGroup;
}
function page(groups: WorkGroup[], nextCursor: string | null, snapshotId = "s"): WorkGroupsRead {
  return {
    status: "ready",
    page: workGroupsPageSchema.parse({
      contract: "session-intel-work-groups/1", workspace: "ws", snapshotId, asOf: at,
      sourceCoverage: [], groups, nextCursor,
    }),
  };
}

beforeEach(() => {
  api.enabled = true;
  api.pages = [];
  api.calls = [];
});

describe("workstreamsFor", () => {
  it("collects every group that includes the session across pages, citing its own earliest evidence", async () => {
    api.pages = [
      page([
        group("wg_a", "Pull request example-org/widget#42", [
          member(BOT, [evidence(BOT, "late", "2026-12-21T12:00:00.000Z"), evidence(BOT, "early", "2026-12-21T09:00:00.000Z")]),
          member(CODER, [evidence(CODER, "c1")]),
        ]),
        group("wg_b", "Unrelated", [member(CODER, [evidence(CODER, "c2")]), member({ source: "codex", sessionId: "x" }, [evidence({ source: "codex", sessionId: "x" }, "x1")])]),
      ], "next"),
      page([group("wg_c", null, [member(BOT, [evidence(CODER, "cited-elsewhere")]), member(CODER, [evidence(CODER, "c3")])])], null),
    ];
    const found = await workstreamsFor("ws", BOT, new AbortController().signal);
    expect(api.calls).toEqual([null, "next"]);
    expect(found?.map((g) => g.id)).toEqual(["wg_a", "wg_c"]);
  });

  it("stops at the page bound and reports nothing when work groups are not served", async () => {
    api.pages = Array.from({ length: WORKSTREAM_RAIL_MAX_PAGES + 2 }, () => page([], "more"));
    await workstreamsFor("ws", BOT, new AbortController().signal);
    expect(WORKSTREAM_RAIL_MAX_PAGES).toBe(10);
    expect(api.calls).toHaveLength(10);
    api.pages = [{ status: "unavailable", reason: "not_served" }];
    expect(await workstreamsFor("ws", BOT, new AbortController().signal)).toBeNull();
  });
});

describe("WorkstreamRail", () => {
  it("lists the session's workstreams by name, kind and size, and shows no evidence", async () => {
    api.pages = [page([group("wg_a", "Pull request example-org/widget#42", [member(BOT, [evidence(BOT, "e1-evidence")]), member(CODER, [evidence(CODER, "c1-evidence")])])], null)];
    const { container } = render(<WorkstreamRail workspaceId="ws" sessionId={BOT.sessionId} source={BOT.source} active />);
    expect(await screen.findByText("Pull request example-org/widget#42")).toBeTruthy();
    expect(screen.getByText(/suggested · 2 sessions/)).toBeTruthy();
    // Like the Work groups tab: no evidence event id, time or link reaches the DOM.
    expect(container.innerHTML).not.toMatch(/evidence|event=|2026-12-21/);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("renders nothing when the flag is off or no group includes the session", async () => {
    api.enabled = false;
    const { container, unmount } = render(<WorkstreamRail workspaceId="ws" sessionId="s" source="claude" active />);
    expect(container.innerHTML).toBe("");
    expect(api.calls).toEqual([]);
    unmount();
    api.enabled = true;
    api.pages = [page([], null)];
    const second = render(<WorkstreamRail workspaceId="ws" sessionId="s" source="claude" active />);
    await waitFor(() => expect(api.calls).toEqual([null]));
    expect(second.container.innerHTML).toBe("");
  });
});

describe("review repairs", () => {
  const both = () => [member(BOT, [evidence(BOT, "e")]), member(CODER, [evidence(CODER, "c")])];

  it("never mixes snapshots or repeats a group: a mismatched continuation shows nothing", async () => {
    api.pages = [page([group("wg_a", "A", both())], "next"), page([group("wg_b", "B", both())], null, "another")];
    expect(await workstreamsFor("ws", BOT, new AbortController().signal)).toBeNull();
    api.pages = [page([group("wg_a", "A", both())], "next"), page([group("wg_a", "A", both())], null)];
    expect(await workstreamsFor("ws", BOT, new AbortController().signal)).toBeNull();
  });

  it("reads nothing while the overview is closed", async () => {
    api.pages = [page([group("wg_a", "A", both())], null)];
    const { container } = render(<WorkstreamRail workspaceId="ws" sessionId={BOT.sessionId} source={BOT.source} active={false} />);
    expect(container.innerHTML).toBe("");
    expect(api.calls).toEqual([]);
  });

  it("says session for a one-member group", async () => {
    api.pages = [page([group("wg_one", "Solo", [member(BOT, [evidence(BOT, "e")])])], null)];
    render(<WorkstreamRail workspaceId="ws" sessionId={BOT.sessionId} source={BOT.source} active />);
    expect(await screen.findByText(/^suggested · 1 session$/)).toBeTruthy();
  });
});
