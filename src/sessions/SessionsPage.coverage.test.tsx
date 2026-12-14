import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionsPage } from "./SessionsPage";

const empty = { items: [], members: [], nextCursor: null, error: false };
const row = { sessionId: "visible-session", source: "codex", title: "needle visible work",
  firstTs: "2026-11-10T10:00:00Z", lastTs: "2026-11-10T11:00:00Z", userIds: [], machineIds: [], eventCount: 1 };
const notice = "Some session history is unavailable. Results and filter options may be incomplete.";
const partial = { reason: "session_partial", sessions: ["excluded-private-session"], count: 999 };
function route(list: (url: URL) => Response | Promise<Response>) {
  const calls: URL[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const url = new URL(String(input), "https://example.test");
    if (url.pathname.endsWith("/sessions/activity")) return Response.json({ days: [] });
    if (url.pathname.endsWith("/sessions/output")) return Response.json({ output: null, unsupported: true });
    if (url.pathname.endsWith("/session-agent-names")) return Response.json({ names: [] });
    if (url.pathname.endsWith("/sessions")) { calls.push(url); return list(url); }
    return Response.json({}, { status: 404 });
  }));
  return calls;
}
const show = (query = "needle", workspaceId = "fake-workspace") =>
  <SessionsPage workspaceId={workspaceId} initialQuery={query} tab="sessions" onSignedOut={() => undefined} />;
beforeEach(() => { window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionReadApi: false }; window.history.replaceState(null, "", "/"); });
afterEach(() => { vi.unstubAllGlobals(); delete window.__AGENT_RELAY_DASHBOARD_CONFIG__; });

it("shows an understandable notice with loaded rows and retry keeps the active query", async () => {
  let incomplete = true;
  const calls = route(() => Response.json({ ...empty, items: [row], ...(incomplete ? { incomplete: partial } : {}) }));
  render(show());
  expect(await screen.findByText(notice)).toBeVisible();
  expect(screen.getByRole("link", { name: /needle visible work/ })).toBeVisible();
  expect(screen.getByText("1 session loaded")).toBeVisible();
  expect(document.body.textContent).not.toMatch(/session_partial|excluded-private-session|999/);
  incomplete = false;
  fireEvent.click(screen.getByRole("button", { name: "Retry results" }));
  await waitFor(() => expect(screen.queryByText(notice)).not.toBeInTheDocument());
  expect(calls.every(url => url.searchParams.get("q") === "needle")).toBe(true);
  expect(screen.getByText("1 session")).toBeVisible();
});

it.each(["", "needle", "@builder"])("empty partial results for %j do not claim a missing session or first run", async query => {
  route(() => Response.json({ ...empty, incomplete: { ...partial, reason: "session_partial_unbounded" } }));
  render(show(query));
  expect(await screen.findByText(notice)).toBeVisible();
  expect(screen.getByText("No results in the available session history. Other sessions may be missing.")).toBeVisible();
  expect(screen.queryByText(/No sessions yet|No sessions match|No sessions found/)).not.toBeInTheDocument();
  expect(screen.getByText("0 sessions loaded")).toBeVisible();
});

it.each([true, false])("partial metadata remains across subsequent complete/empty cursor pages (firstPartial=%s)", async firstPartial => {
  route(url => Response.json(url.searchParams.has("cursor")
    ? { ...empty, ...(firstPartial ? {} : { incomplete: partial }) }
    : { ...empty, items: [row], nextCursor: "next", ...(firstPartial ? { incomplete: partial } : {}) }));
  render(show());
  await screen.findByRole("link", { name: /needle visible work/ });
  fireEvent.click(screen.getByRole("button", { name: "Older sessions" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Older sessions" })).not.toBeInTheDocument());
  expect(screen.getByText(notice)).toBeVisible(); expect(screen.getByText("1 session loaded")).toBeVisible();
});

it("marks partial facet history even when the narrowed visible list is complete", async () => {
  route(url => Response.json({ ...empty, items: [row], ...(url.searchParams.has("source") ? {} : { incomplete: partial }) }));
  render(show("harness:codex"));
  expect(await screen.findByText(notice)).toBeVisible(); expect(screen.getByRole("link", { name: /needle visible work/ })).toBeVisible();
});

it("a late partial cursor page cannot mark another workspace's complete results partial", async () => {
  let finish: ((response: Response) => void) | undefined;
  route(url => url.searchParams.has("cursor") ? new Promise<Response>(resolve => { finish = resolve; })
    : Response.json({ ...empty, items: [row], ...(url.pathname.includes("fake-workspace") ? { nextCursor: "next" } : {}) }));
  const view = render(show()); await screen.findByRole("link", { name: /needle visible work/ });
  fireEvent.click(screen.getByRole("button", { name: "Older sessions" }));
  await waitFor(() => expect(finish).toBeDefined());
  view.rerender(show("needle", "other-workspace"));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Older sessions" })).not.toBeInTheDocument());
  await act(async () => finish!(Response.json({ ...empty, incomplete: partial })));
  expect(screen.queryByText(notice)).not.toBeInTheDocument();
});

it("a refused search remains an error with no zero-result or partial-success claim", async () => {
  route(() => Response.json({ error: "unsupported_by_backend", reason: "param_project" }, { status: 501 }));
  render(show("needle"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t load your sessions");
  expect(screen.queryByText(notice)).not.toBeInTheDocument(); expect(screen.queryByText("0 sessions loaded")).not.toBeInTheDocument();
});


it("malformed coverage shows a safe read error without claiming a complete empty search", async () => {
  route(() => Response.json({ ...empty, incomplete: { reason: "excluded-private-session" } }));
  render(show());
  expect(await screen.findByRole("alert")).toHaveTextContent("Session results are temporarily unavailable");
  expect(document.body.textContent).not.toContain("excluded-private-session");
  expect(screen.queryByText(notice)).not.toBeInTheDocument();
  expect(screen.queryByText(/No sessions yet|No sessions match|0 sessions/)).not.toBeInTheDocument();
});


it.each(["harness:codex", "project:repo"])("clearing %s retains partial facet-cursor coverage until a fresh retry", async filter => {
  let removed = false;
  const calls = route(url => {
    const narrowed = url.searchParams.has("source") || url.searchParams.has("project");
    if (url.searchParams.has("cursor")) return Response.json(narrowed ? empty : { ...empty,
      items: [{ ...row, sessionId: "facet-only-session", source: "claude", projectId: "other-repo" }], incomplete: partial });
    return Response.json({ ...empty, items: [{ ...row, projectId: "repo" }],
      nextCursor: removed ? null : narrowed ? "list-next" : "facet-next" });
  });
  render(show(`needle ${filter}`));
  fireEvent.click(await screen.findByRole("button", { name: "Older sessions" }));
  expect(await screen.findByText(notice)).toBeVisible();
  await waitFor(() => expect(screen.queryByRole("button", { name: "Older sessions" })).not.toBeInTheDocument());
  expect(calls.some(url => url.searchParams.get("q") === "needle"
    && (url.searchParams.has("source") || url.searchParams.has("project")))).toBe(true);
  const beforeClear = calls.length;
  removed = true;
  fireEvent.click(screen.getByRole("button", { name: `Remove filter ${filter}` }));
  await waitFor(() => expect(calls.length).toBeGreaterThan(beforeClear));
  expect(calls.slice(beforeClear).every(url => !url.searchParams.has("source")
    && !url.searchParams.has("project") && url.searchParams.get("q") === "needle")).toBe(true);
  await waitFor(() => expect(screen.getByRole("button", { name: "Retry results" })).toBeEnabled());
  expect(screen.getByText(notice)).toBeVisible();
  expect(screen.getByText("1 session loaded")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Retry results" }));
  await waitFor(() => expect(screen.queryByText(notice)).not.toBeInTheDocument());
  expect(screen.getByText("1 session")).toBeVisible();
});


it("replaces retained facet coverage on workspace change and ignores an old facet cursor response", async () => {
  let finishFacet: ((response: Response) => void) | undefined;
  route(url => {
    if (url.pathname.includes("other-workspace")) return Response.json({ ...empty, items: [row] });
    const narrowed = url.searchParams.has("source");
    if (url.searchParams.has("cursor")) return narrowed ? Response.json(empty)
      : new Promise<Response>(resolve => { finishFacet = resolve; });
    return Response.json({ ...empty, items: [row], nextCursor: narrowed ? "list-next" : "facet-next",
      ...(narrowed ? {} : { incomplete: partial }) });
  });
  const view = render(show("harness:codex"));
  expect(await screen.findByText(notice)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Older sessions" }));
  await waitFor(() => expect(finishFacet).toBeDefined());
  view.rerender(show("harness:codex", "other-workspace"));
  await waitFor(() => expect(screen.queryByText(notice)).not.toBeInTheDocument());
  await act(async () => finishFacet!(Response.json({ ...empty, incomplete: partial })));
  expect(screen.queryByText(notice)).not.toBeInTheDocument();
  expect(screen.getByText("1 session")).toBeVisible();
});


it.each([
  { filter: "harness:codex", field: "harness", option: "Gemini CLI", facetPartial: false },
  { filter: "project:repo", field: "project", option: "Other repo", facetPartial: false },
  { filter: "harness:codex", field: "harness", option: "Gemini CLI", facetPartial: true },
  { filter: "project:repo", field: "project", option: "Other repo", facetPartial: true },
])("changing $field pick scopes table coverage separately from facet coverage (facetPartial=$facetPartial)", async ({ filter, field, option, facetPartial }) => {
  const first = { ...row, projectId: "repo", project: { name: "Repo" } };
  const second = { ...row, sessionId: "second-session", title: "needle available second session", source: "gemini",
    projectId: "other-repo", project: { name: "Other repo" } };
  const parameter = field === "harness" ? "source" : "project";
  const otherParameter = field === "harness" ? "project" : "source";
  const firstPick = field === "harness" ? "codex" : "repo";
  const secondPick = field === "harness" ? "gemini" : "other-repo";
  let bootstrapReturned = false;
  let facetReturned = false;
  let finishFirst: ((response: Response) => void) | undefined;
  let finishSecond: ((response: Response) => void) | undefined;
  const calls = route(url => {
    const pick = url.searchParams.get(parameter);
    if (pick === firstPick) return new Promise<Response>(resolve => { finishFirst = resolve; });
    if (pick === secondPick) return new Promise<Response>(resolve => { finishSecond = resolve; });
    // Project IDs are first learned from an unfiltered table response. That
    // bootstrap is complete and distinct from the later unfiltered facet query.
    if (field === "project" && !bootstrapReturned) {
      bootstrapReturned = true;
      return Response.json({ ...empty, items: [first, second] });
    }
    facetReturned = true;
    return Response.json({ ...empty, items: [first, second], ...(facetPartial ? { incomplete: partial } : {}) });
  });
  render(show(`needle ${filter}`));
  await waitFor(() => { expect(finishFirst).toBeDefined(); expect(facetReturned).toBe(true); });
  expect(calls.some(url => url.searchParams.get(parameter) === firstPick
    && !url.searchParams.has(otherParameter) && url.searchParams.get("q") === "needle")).toBe(true);
  expect(screen.queryByRole("link", { name: /needle first response/ })).not.toBeInTheDocument();
  await act(async () => finishFirst!(Response.json({ ...empty,
    items: [{ ...first, title: "needle first response" }], incomplete: partial })));
  expect(await screen.findByRole("link", { name: /needle first response/ })).toBeVisible();
  expect(screen.getByText(notice)).toBeVisible();
  const beforePick = calls.length;
  fireEvent.click(await within(screen.getByRole("group", { name: `Filter by ${field}` })).findByRole("button", { name: option }));
  await waitFor(() => expect(finishSecond).toBeDefined());
  expect(calls.slice(beforePick).some(url => url.searchParams.get(parameter) === secondPick
    && !url.searchParams.has(otherParameter) && url.searchParams.get("q") === "needle")).toBe(true);
  expect(screen.queryByRole("link", { name: /needle second response/ })).not.toBeInTheDocument();
  await act(async () => finishSecond!(Response.json({ ...empty,
    items: [{ ...second, title: "needle second response" }] })));
  expect(await screen.findByRole("link", { name: /needle second response/ })).toBeVisible();
  if (facetPartial) expect(screen.getByText(notice)).toBeVisible();
  else await waitFor(() => expect(screen.queryByText(notice)).not.toBeInTheDocument());
});
