import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SessionView } from "./SessionView";
import { SessionModelSummary, sessionModelSummary } from "./model-summary";

const ready = {
  status: "ready",
  kind: "short",
  summary: "Restored the session loader.",
  model: "recorded-model",
  builtAt: "2026-11-05T05:01:00Z",
  state: { state: "done", classifiedAt: "2026-11-05T05:00:00Z" },
} as const;
afterEach(() => { vi.unstubAllGlobals(); delete window.__AGENT_RELAY_DASHBOARD_CONFIG__; });

it("reads the fixed summary route with the browser cookie and validates the projection", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ summary: ready }));
  vi.stubGlobal("fetch", fetch);
  await expect(
    sessionModelSummary(
      "w/1",
      { sessionId: "s/1", source: "codex" },
      new AbortController().signal,
    ),
  ).resolves.toEqual({ summary: ready, title: null });
  expect(fetch.mock.calls[0][0]).toBe(
    "/cloud/api/v1/workspaces/w%2F1/sessions/s%2F1/summary?source=codex&kind=short",
  );
  expect(fetch.mock.calls[0][1].credentials).toBe("same-origin");
  for (const summary of [
    { ...ready, summary: "" },
    { ...ready, builtAt: "invalid" },
    { ...ready, kind: "long" },
    { status: "invented" },
  ]) {
    fetch.mockResolvedValue(Response.json({ summary }));
    await expect(
      sessionModelSummary(
        "w",
        { sessionId: "s", source: "codex" },
        new AbortController().signal,
      ),
    ).rejects.toThrow();
  }
});

it("accepts Control's brief title as present, null or absent, beside ready and empty summaries", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const read = () =>
    sessionModelSummary(
      "w",
      { sessionId: "s", source: "codex" },
      new AbortController().signal,
    );
  const empty = { status: "empty", kind: "short", state: null } as const;
  for (const summary of [ready, empty]) {
    fetch.mockResolvedValue(Response.json({ summary, title: "Fix the loader" }));
    await expect(read()).resolves.toEqual({ summary, title: "Fix the loader" });
    fetch.mockResolvedValue(Response.json({ summary, title: null }));
    await expect(read()).resolves.toEqual({ summary, title: null });
    // A Control before the title field omits it.
    fetch.mockResolvedValue(Response.json({ summary }));
    await expect(read()).resolves.toEqual({ summary, title: null });
    fetch.mockResolvedValue(Response.json({ summary, title: "   " }));
    await expect(read()).resolves.toEqual({ summary, title: null });
  }
  fetch.mockResolvedValue(
    Response.json({ summary: { status: "unsupported" }, title: null }),
  );
  await expect(read()).resolves.toEqual({
    summary: { status: "unsupported" },
    title: null,
  });
  for (const body of [
    { summary: ready, title: 7 },
    { summary: { ...empty, title: "inside" }, title: "outer" },
  ]) {
    fetch.mockResolvedValue(Response.json(body));
    await expect(read()).rejects.toThrow();
  }
});

it("shows a brief title it is given above the summary or its empty state", () => {
  const { rerender } = render(
    <SessionModelSummary
      summary={{ status: "empty", kind: "short", state: null }}
      title="Fix the loader"
    />,
  );
  const region = screen.getByRole("region", { name: "Session summary" });
  expect(region).toHaveTextContent("Fix the loader");
  expect(screen.getByText("No summary yet")).toBeInTheDocument();
  rerender(<SessionModelSummary summary={ready} title="Fix the loader" />);
  expect(screen.getByText("Fix the loader")).toBeInTheDocument();
  expect(screen.getByText(ready.summary)).toBeInTheDocument();
  rerender(<SessionModelSummary summary={{ status: "unavailable" }} title="Fix the loader" />);
  expect(screen.queryByText("Fix the loader")).toBeNull();
});

it("shows only recorded summaries, with honest empty and unsupported states", () => {
  const { rerender } = render(<SessionModelSummary summary={undefined} />);
  expect(screen.queryByRole("region", { name: "Session summary" })).toBeNull();
  rerender(<SessionModelSummary summary={{ status: "unsupported" }} />);
  expect(screen.queryByRole("region", { name: "Session summary" })).toBeNull();
  rerender(
    <SessionModelSummary
      summary={{ status: "empty", kind: "short", state: null }}
    />,
  );
  expect(screen.getByText("No summary yet")).toBeInTheDocument();
  rerender(<SessionModelSummary summary={ready} />);
  expect(screen.getByText(ready.summary)).toBeInTheDocument();
  expect(document.querySelector("time")).toHaveAttribute(
    "datetime",
    ready.builtAt,
  );
});

function history(
  summary: () => Promise<Response>,
  catalog: Record<string, unknown> | null = null,
) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const path = new URL(input, "https://dashboard.test").pathname;
      if (path.endsWith("/summary")) return summary();
      if (path.endsWith("/turns"))
        return Response.json({ turns: [], nextCursor: null });
      if (path.endsWith("/timing")) return Response.json({ timing: null });
      if (path.endsWith("/catalog"))
        return Response.json({
          catalog,
          parents: [],
          children: [],
          commitLinks: [],
          truncated: false,
        });
      return Response.json({
        events: [
          {
            eventId: "e1",
            source: "codex",
            ts: "2026-11-05T05:00:00Z",
            kind: "assistant",
            content: "Transcript remains usable",
          },
        ],
        members: [],
        nextCursor: null,
        error: false,
      });
    }),
  );
}

it("reveals the transcript and overview while an optional summary is pending", async () => {
  let finish!: (response: Response) => void;
  history(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
  );
  render(
    <SessionView accountId="account-a" workspaceId="w" sessionId="s" source="codex" event={null} />,
  );
  await screen.findByText("Transcript remains usable");
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  expect(
    screen.getByRole("complementary", { name: "Session overview" }),
  ).toBeVisible();
  expect(screen.queryByRole("region", { name: "Session summary" })).toBeNull();
  await act(async () => {
    finish(Response.json({ summary: ready }));
  });
  expect(await screen.findByText(ready.summary)).toBeVisible();
});

it("keeps a summary failure separate from the transcript", async () => {
  history(async () => new Response("unavailable", { status: 502 }));
  render(
    <SessionView accountId="account-a" workspaceId="w" sessionId="s" source="codex" event={null} />,
  );
  await screen.findByText("Transcript remains usable");
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  expect(await screen.findByText("Summary unavailable")).toBeVisible();
});

it("discards an old workspace's pending summary after navigation", async () => {
  let old!: (response: Response) => void;
  let calls = 0;
  history(() =>
    ++calls === 1
      ? new Promise<Response>((resolve) => {
          old = resolve;
        })
      : Promise.resolve(
          Response.json({
            summary: { status: "empty", kind: "short", state: null },
          }),
        ),
  );
  const { rerender } = render(
    <SessionView
      accountId="account-a"
      workspaceId="old-workspace"
      sessionId="s"
      source="codex"
      event={null}
    />,
  );
  await screen.findByText("Transcript remains usable");
  rerender(
    <SessionView
      accountId="account-a"
      workspaceId="new-workspace"
      sessionId="s"
      source="codex"
      event={null}
    />,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Details" }));
  expect(await screen.findByText("No summary yet")).toBeVisible();
  await act(async () => {
    old(Response.json({ summary: ready }));
  });
  expect(screen.queryByText(ready.summary)).toBeNull();
});

it("keeps visualizations and conversation usable while the independently loaded summary settles", async () => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionVisualizations: true };
  let finish!: (response: Response) => void;
  history(() => new Promise<Response>((resolve) => { finish = resolve; }));
  render(<SessionView accountId="account-a" workspaceId="w" sessionId="s" source="codex" event={null} />);
  expect(await screen.findByRole("button", { name: "Timeline", pressed: true })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  expect(screen.getByRole("heading", { name: "Session overview" })).toBeVisible();
  expect(screen.queryByText(ready.summary)).not.toBeInTheDocument();
  await act(async () => { finish(Response.json({ summary: ready })); });
  expect(await screen.findByText(ready.summary)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Decision tree" }));
  expect(screen.getByRole("button", { name: "Decision tree", pressed: true })).toBeInTheDocument();
  expect(screen.getByText(ready.summary)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Conversation" }));
  expect(await screen.findByText("Transcript remains usable")).toBeVisible();
  expect(screen.getByText(ready.summary)).toBeVisible();
});

it("names an untitled session by its brief title, even with no summary yet", async () => {
  history(async () =>
    Response.json({
      summary: { status: "empty", kind: "short", state: null },
      title: "Fix the session loader",
    }),
  );
  render(<SessionView accountId="account-a" workspaceId="w" sessionId="s" source="codex" event={null} />);
  expect(
    await screen.findByRole("heading", { level: 1, name: "Fix the session loader" }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  const region = await screen.findByRole("region", { name: "Session summary" });
  expect(region).toHaveTextContent("No summary yet");
  // The heading already shows it; the summary block does not repeat it.
  expect(region).not.toHaveTextContent("Fix the session loader");
});

it("keeps a recorded catalog title and shows a different brief title in the summary block", async () => {
  history(
    async () => Response.json({ summary: ready, title: "Fix the session loader" }),
    { title: "Loader work" },
  );
  render(<SessionView accountId="account-a" workspaceId="w" sessionId="s" source="codex" event={null} />);
  expect(await screen.findByRole("heading", { level: 1, name: "Loader work" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  const region = await screen.findByRole("region", { name: "Session summary" });
  expect(region).toHaveTextContent("Fix the session loader");
  expect(region).toHaveTextContent(ready.summary);
});

it("falls back to the existing heading against a Control without titles", async () => {
  history(async () => Response.json({ summary: ready }));
  render(<SessionView accountId="account-a" workspaceId="w" sessionId="s" source="codex" event={null} />);
  fireEvent.click(await screen.findByRole("button", { name: "Details" }));
  expect(await screen.findByText(ready.summary)).toBeVisible();
  expect(screen.getByRole("heading", { level: 1, name: /^Session · / })).toBeVisible();
});

it("shows an asynchronously recorded summary after a completed empty read without reloading the transcript", async () => {
  vi.useFakeTimers();
  const visibility = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  let reads = 0;
  history(async () => Response.json({ summary: ++reads === 1
    ? { status: "empty", kind: "short", state: null }
    : ready }));
  try {
    render(<SessionView accountId="account-a" workspaceId="w" sessionId="s" source="codex" event={null} />);
    await act(async () => {});
    expect(screen.getByText("Transcript remains usable")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(screen.getByText("No summary yet")).toBeVisible();
    const fetcher = vi.mocked(fetch);
    const eventReads = () => fetcher.mock.calls.filter(([url]) => String(url).includes("/events?")).length;
    expect(eventReads()).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    expect(screen.getByText(ready.summary)).toBeVisible();
    expect(reads).toBe(2);
    expect(eventReads()).toBe(1);
    expect(document.querySelector("time[datetime='2026-11-05T05:01:00Z']")).toBeInTheDocument();
  } finally {
    cleanup();
    visibility.mockRestore();
    vi.useRealTimers();
  }
});
