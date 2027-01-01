import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OperatorPage } from "./operator-page";
import { AskChat } from "./ask-chat";
import { askSkip, SkipUnavailable } from "./skip-api";
import { busiestProjects, coverage, groupByProject, periodRange, PERIODS, tokensByDay, hasAgentToken } from "./model";
import { sessionRow } from "../sessions/data";
import { matchesBrowserFilters } from "./list-fallback";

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

describe("a list that refuses unsupported filters", () => {
  const recent = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
  const rows = [
    { ...first, lastTs: recent(1) },
    { ...second, lastTs: recent(2) },
    { ...first, sessionId: "synthetic-old", taskTitle: "Old migration work", lastTs: "2020-01-01T00:00:00Z" },
  ];
  const refusal = (reason: string) => Response.json({ error: reason, reason }, { status: 501 });

  it("reads again without since/until after 501 param_since, and filters the range in the browser", async () => {
    const requests = transport((url) =>
      url.searchParams.has("since") ? refusal("param_since") : Response.json({ ...page, items: rows }),
    );
    render(<OperatorPage />);
    expect(await screen.findByRole("link", { name: "Fix the search filter" }, { timeout: 5_000 })).toBeVisible();
    expect(screen.getByRole("link", { name: "Write release notes" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Old migration work" })).toBeNull();
    expect(screen.getByText("Date filter applied in the browser; results limited to the loaded pages.")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
    const lists = requests.filter((url) => url.pathname.endsWith("/sessions"));
    expect(lists).toHaveLength(2);
    expect(lists[0]!.searchParams.get("since")).toMatch(/T00:00:00.000Z$/);
    expect(lists[1]!.searchParams.has("since")).toBe(false);
    expect(lists[1]!.searchParams.has("until")).toBe(false);
  });

  it("reads again without q after 501 param_q, and searches the loaded rows in the browser", async () => {
    const requests = transport((url) =>
      url.searchParams.has("q") ? refusal("param_q") : Response.json({ ...page, items: rows }),
    );
    render(<OperatorPage />);
    await screen.findByRole("link", { name: "Fix the search filter" }, { timeout: 5_000 });
    fireEvent.change(screen.getByPlaceholderText("Search recorded work"), { target: { value: "release" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByText("Search applied in the browser; results limited to the loaded pages.", {}, { timeout: 5_000 })).toBeVisible();
    expect(screen.getByRole("link", { name: "Write release notes" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Fix the search filter" })).toBeNull();
    const retry = requests.filter((url) => url.pathname.endsWith("/sessions")).at(-1)!;
    expect(retry.searchParams.has("q")).toBe(false);
    expect(retry.searchParams.get("since")).toMatch(/T00:00:00.000Z$/);
  });

  it("reads again without since/until after 501 param_until", async () => {
    const requests = transport((url) =>
      url.searchParams.has("until") ? refusal("param_until") : Response.json({ ...page, items: rows }),
    );
    render(<OperatorPage />);
    expect(await screen.findByRole("link", { name: "Fix the search filter" }, { timeout: 5_000 })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Old migration work" })).toBeNull();
    const lists = requests.filter((url) => url.pathname.endsWith("/sessions"));
    expect(lists).toHaveLength(2);
    expect(lists[1]!.searchParams.has("since")).toBe(false);
    expect(lists[1]!.searchParams.has("until")).toBe(false);
  });

  it("recovers when both the dates and the search are refused, one retry per filter group", async () => {
    const requests = transport((url) =>
      url.searchParams.has("since") ? refusal("param_since")
        : url.searchParams.has("q") ? refusal("param_q")
        : Response.json({ ...page, items: rows }),
    );
    render(<OperatorPage />);
    await screen.findByRole("link", { name: "Fix the search filter" }, { timeout: 5_000 });
    fireEvent.change(screen.getByPlaceholderText("Search recorded work"), { target: { value: "release" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(
      await screen.findByText("Date filter and search applied in the browser; results limited to the loaded pages.", {}, { timeout: 5_000 }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Write release notes" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Fix the search filter" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    // First view: refused dates, then read without them. The search: refused
    // dates, refused q, then read without both; never more than one retry per group.
    const lists = requests.filter((url) => url.pathname.endsWith("/sessions"));
    expect(lists).toHaveLength(5);
    expect(lists[2]!.searchParams.get("q")).toBe("release");
    expect(lists[3]!.searchParams.get("q")).toBe("release");
    expect(lists[3]!.searchParams.has("since")).toBe(false);
    expect(lists[4]!.searchParams.has("q")).toBe(false);
    expect(lists[4]!.searchParams.has("since")).toBe(false);
  });

  it("does not report more sessions to load once every browser-filtered page is loaded", async () => {
    transport((url) => (url.searchParams.has("since") ? refusal("param_since") : Response.json({ ...page, items: rows })));
    render(<OperatorPage />);
    await screen.findByRole("link", { name: "Fix the search filter" }, { timeout: 5_000 });
    fireEvent.click(screen.getByRole("button", { name: "Usage" }));
    const usage = screen.getByRole("region", { name: "Usage" });
    const note = within(usage).getByText(/Cache tokens and billed spend are not included/);
    expect(note).not.toHaveTextContent("more sessions remain to load");
  });

  it("keeps the error for a refused @agent search when rows carry no agent names", async () => {
    transport((url) =>
      url.searchParams.has("q") ? refusal("param_q") : Response.json({ ...page, items: rows }),
    );
    render(<OperatorPage />);
    await screen.findByRole("link", { name: "Fix the search filter" }, { timeout: 5_000 });
    fireEvent.change(screen.getByPlaceholderText("Search recorded work"), { target: { value: "@builder" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByRole("alert", {}, { timeout: 5_000 })).toHaveTextContent("Could not load recorded work");
  });

  it("keeps the error for a 501 with another reason, without reading again", async () => {
    const requests = transport(() => refusal("unsupported_by_backend"));
    render(<OperatorPage />);
    expect(await screen.findByRole("alert", {}, { timeout: 5_000 })).toHaveTextContent("Could not load recorded work. Try refreshing the view.");
    expect(requests.filter((url) => url.pathname.endsWith("/sessions"))).toHaveLength(1);
    expect(screen.queryByText(/applied in the browser/)).toBeNull();
  });
});

describe("Ask on the Operator page", () => {
  const answer = { message: "Two sessions moved the search fix forward.", actions: [], references: [], toolCalls: [] };
  function withSkip(reply: () => Response) {
    const requests = transport(() => Response.json(page));
    const base = vi.mocked(fetch);
    const chats: RequestInit[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL, init: RequestInit = {}) => {
        if (String(input).endsWith("/skip/chat")) {
          chats.push(init);
          return reply();
        }
        return base(input, init);
      }),
    );
    return { requests, chats };
  }
  async function ask(question: string) {
    render(<OperatorPage />);
    await screen.findByRole("link", { name: "Fix the search filter" }, { timeout: 5_000 });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    fireEvent.change(screen.getByLabelText("Question"), { target: { value: question } });
    fireEvent.click(screen.getByRole("button", { name: "Ask Skip" }));
  }

  it("is enabled and sends the question to Control's skip chat", async () => {
    const { chats } = withSkip(() => Response.json(answer));
    await ask("What moved forward?");
    expect(await screen.findByText(answer.message, {}, { timeout: 5_000 })).toBeVisible();
    expect(screen.queryByText(/not available on this backend yet/)).toBeNull();
    expect(chats).toHaveLength(1);
    expect(JSON.parse(String(chats[0]!.body)).messages).toEqual([{ role: "user", content: "What moved forward?" }]);
  });

  it("explains a backend that refuses skip chat", async () => {
    withSkip(() => Response.json({}, { status: 501 }));
    await ask("What moved forward?");
    expect(await screen.findByRole("alert", {}, { timeout: 5_000 })).toHaveTextContent("Skip chat is not available on this backend.");
  });
});

it("matches browser-side searches with the shared query grammar", () => {
  const named = sessionRow({ ...first, agentName: "builder-1" });
  const unnamed = sessionRow(first);
  expect(matchesBrowserFilters(named, { q: "@builder-1" })).toBe(true);
  expect(matchesBrowserFilters(named, { q: "@BUILDER*" })).toBe(true);
  expect(matchesBrowserFilters(unnamed, { q: "@builder-1" })).toBe(false);
  expect(matchesBrowserFilters(named, { q: "@builder-1 search" })).toBe(true);
  expect(matchesBrowserFilters(named, { q: "@builder-1 deploy" })).toBe(false);
  // A lone or malformed `@` is a plain word, never a match-everything.
  expect(matchesBrowserFilters(named, { q: "@" })).toBe(false);
  expect(matchesBrowserFilters(named, { q: "@foo," })).toBe(false);
  expect(matchesBrowserFilters(unnamed, { q: "Search FILTER" })).toBe(true);
  // A recorded name with its display `@` still matches.
  const displayed = sessionRow({ ...first, agentName: "@yo-1" });
  expect(matchesBrowserFilters(displayed, { q: "@yo-1" })).toBe(true);
  expect(matchesBrowserFilters(displayed, { q: "@yo*" })).toBe(true);
});
