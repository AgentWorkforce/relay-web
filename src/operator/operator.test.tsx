import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OperatorPage } from "./operator-page";
import { AskChat } from "./ask-chat";
import { askSkip, SkipUnavailable } from "./skip-api";
import { busiestProjects, coverage, groupByProject, periodRange, PERIODS, tokensByDay, hasAgentToken } from "./model";
import { sessionRow } from "../sessions/data";

const account = {
  authenticated: true,
  user: { id: "test-user", name: "Test" },
  currentWorkspace: { id: "test-workspace", name: "Test workspace" },
};
const first = {
  sessionId: "synthetic-1",
  source: "codex",
  taskTitle: "Fix the search filter",
  summary: "Inspect a search regression.",
  project: { name: "web" },
  lastTs: "2026-12-01T10:00:00Z",
  eventCount: 12,
  totalInputTokens: 1000,
  totalOutputTokens: 200,
};
const second = {
  sessionId: "synthetic-2",
  source: "claude",
  title: "Write release notes",
  project: { name: "docs" },
  lastTs: "2026-11-30T09:00:00Z",
  eventCount: null,
  totalInputTokens: null,
  totalOutputTokens: null,
};
const page = { items: [first, second], members: [], nextCursor: null, error: false, now: "2026-12-01T11:00:00Z" };

beforeEach(() => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionReadApi: false };
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
});

function transport(list: (url: URL) => Response | Promise<Response>) {
  const requests: URL[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const url = new URL(String(input), "https://example.test");
      requests.push(url);
      if (url.pathname === "/cloud/api/auth/session") return Response.json(account);
      if (url.pathname.endsWith("/sessions")) return list(url);
      if (url.pathname.endsWith("/sessions/activity")) return Response.json({ days: [] });
      if (url.pathname.endsWith("/summary")) return Response.json({ summary: { status: "unsupported" } });
      return Response.json({}, { status: 404 });
    }),
  );
  return requests;
}

describe("operator model", () => {
  const rows = [sessionRow(first), sessionRow(second)];
  it("groups recorded tasks by project and keeps missing counters unknown", () => {
    const groups = groupByProject(rows);
    expect(groups.map((g) => g.name)).toEqual(["web", "docs"]);
    expect(groups[1]!.events).toBeNull();
    const figures = coverage(rows);
    expect(figures).toMatchObject({ loaded: 2, titled: 2, tokens: 1, input: 1000, output: 200 });
  });
  it("puts whole-session tokens on the last active day as a lower bound", () => {
    expect(tokensByDay(rows)).toEqual([
      { date: "2026-11-30", sessions: 1, input: 0, output: 0, counted: 0 },
      { date: "2026-12-01", sessions: 1, input: 1000, output: 200, counted: 1 },
    ]);
  });
  it("keeps same-named projects with different IDs apart and ranks busiest by sessions", () => {
    const a = sessionRow({ ...first, sessionId: "a", projectId: "p1", project: { name: "app" } });
    const b = sessionRow({ ...first, sessionId: "b", projectId: "p2", project: { name: "app" } });
    const c = sessionRow({ ...second, sessionId: "c", projectId: "p2", project: { name: "app" } });
    const recent = sessionRow({ ...first, sessionId: "d", projectId: "p3", project: { name: "new" }, lastTs: "2026-12-02T00:00:00Z" });
    expect(groupByProject([a, b, c]).map((g) => [g.name, g.rows.length])).toEqual([["app", 2], ["app", 1]]);
    expect(busiestProjects([a, b, c, recent], 1)[0]!.key).toBe("id:p2");
  });
  it("detects agent (@name) searches", () => {
    expect(hasAgentToken("fix @builder now")).toBe(true);
    expect(hasAgentToken("email a@b.c")).toBe(false);
    for (const plain of ["@", "@foo,", "@a*b"]) expect(hasAgentToken(plain)).toBe(false);
    expect(hasAgentToken("@builder@node")).toBe(true);
  });
  it("derives UTC day windows", () => {
    expect(periodRange(PERIODS[0]!, Date.parse("2026-12-01T05:00:00Z"))).toEqual({ first: "2026-11-25", last: "2026-12-01" });
    expect(periodRange(PERIODS[3]!, Date.now())).toBeNull();
  });
});

it("reads the signed-in workspace and shows tasks grouped by project", async () => {
  const requests = transport(() => Response.json(page));
  render(<OperatorPage />);
  const link = await screen.findByRole("link", { name: "Fix the search filter" });
  expect(link).toHaveAttribute("href", expect.stringContaining("workspace=test-workspace"));
  const list = requests.find((url) => url.pathname === "/cloud/api/v1/workspaces/test-workspace/sessions");
  expect(list?.searchParams.get("since")).toMatch(/T00:00:00.000Z$/);
  expect(screen.getByRole("heading", { name: "web" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "docs" })).toBeVisible();
  expect(screen.getByText(/2\/2 sessions with a recorded task/)).toBeVisible();
});

it("shows a stale recorded active state as Idle", async () => {
  const stale = { ...first, workState: { status: "active", updatedAt: "2026-11-29T10:00:00Z" } };
  transport(() => Response.json({ ...page, items: [stale] }));
  render(<OperatorPage />);
  const link = await screen.findByRole("link", { name: "Fix the search filter" });
  const row = link.closest('[role="row"]') as HTMLElement;
  expect(within(row).getByText("Idle")).toBeVisible();
  expect(within(row).queryByText("Active")).toBeNull();
});

it("does not read daily activity for an agent search", async () => {
  const requests = transport(() => Response.json(page));
  render(<OperatorPage />);
  await screen.findByRole("link", { name: "Fix the search filter" });
  fireEvent.change(screen.getByPlaceholderText("Search recorded work"), { target: { value: "@builder" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  fireEvent.click(screen.getByRole("button", { name: "Report" }));
  expect(await screen.findByText(/isn.t available for agent \(@name\) searches/)).toBeVisible();
  const lists = requests.filter((url) => url.pathname.endsWith("/sessions"));
  expect(lists.at(-1)?.searchParams.get("q")).toBe("@builder");
  expect(requests.filter((url) => url.pathname.endsWith("/activity")).every((url) => !url.searchParams.get("q"))).toBe(true);
});

it("asks for a bounded period too when an agent search covers all history", async () => {
  transport(() => Response.json(page));
  render(<OperatorPage />);
  await screen.findByRole("link", { name: "Fix the search filter" });
  fireEvent.change(screen.getByLabelText("Period"), { target: { value: "all" } });
  fireEvent.change(screen.getByPlaceholderText("Search recorded work"), { target: { value: "@builder" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  fireEvent.click(screen.getByRole("button", { name: "Report" }));
  expect(await screen.findByText(/Clear the agent from the search and choose a bounded period to see it/)).toBeVisible();
});

it("labels usage as a lower bound and never shows a cost", async () => {
  transport(() => Response.json(page));
  render(<OperatorPage />);
  await screen.findByRole("link", { name: "Fix the search filter" });
  fireEvent.click(screen.getByRole("button", { name: "Usage" }));
  const usage = screen.getByRole("region", { name: "Usage" });
  expect(within(usage).getAllByText(/1\/2 sessions counted/).length).toBe(2);
  expect(within(usage).getByText("Not available")).toBeVisible();
  const chart = within(usage).getByRole("list", { name: /lower bound/ });
  expect(within(chart).getByText(/input 1K · output 200/)).toBeVisible();
});

it("opens the recorded summary without inventing one", async () => {
  transport(() => Response.json(page));
  render(<OperatorPage />);
  await screen.findByRole("link", { name: "Fix the search filter" });
  fireEvent.click(screen.getAllByRole("button", { name: "Inspect summary" })[0]!);
  expect(await screen.findByText("Recorded summaries are not supported by this backend.")).toBeVisible();
});

it("keeps Ask unavailable and sends nothing", async () => {
  const requests = transport(() => Response.json(page));
  render(<AskChat workspaceId="test-workspace" workspaceName="Test workspace" />);
  expect(screen.getByText(/Skip chat is not available on this backend yet/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Ask Skip" })).toBeDisabled();
  expect(requests.some((url) => url.pathname.endsWith("/skip/chat"))).toBe(false);
});

it("maps Skip refusals to fixed messages", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: 404 })));
  await expect(
    askSkip("test-workspace", [{ role: "user", content: "Hi" }], new AbortController().signal),
  ).rejects.toSatisfy(
    (error: unknown) =>
      error instanceof SkipUnavailable && error.status === 404 && error.message === "Skip chat is not available on this backend.",
  );
});
