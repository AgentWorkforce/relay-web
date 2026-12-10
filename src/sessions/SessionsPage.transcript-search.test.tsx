import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionsPage } from "./SessionsPage";

const base = { members: [], nextCursor: null, error: false, now: "2026-12-10T12:00:00Z" };
const row = (sessionId: string, title: string, lastTs: string) => ({
  sessionId, source: "codex", title, firstTs: lastTs, lastTs, userIds: [], machineIds: [], eventCount: 3,
});

let search: () => Response;
function route() {
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const url = new URL(String(input), "https://example.test");
    if (url.pathname.endsWith("/sessions/search")) return search();
    if (url.pathname.endsWith("/sessions/activity")) return Response.json({ days: [] });
    if (url.pathname.endsWith("/sessions"))
      return Response.json({
        ...base,
        // Metadata matches the title only: the newest session.
        items: url.searchParams.get("q") ? [row("meta", "Sandbox E2E run notes", "2026-12-09T00:00:00Z")] : [],
      });
    return Response.json({ error: "not_found" }, { status: 404 });
  }));
}
const show = (query: string) =>
  render(<SessionsPage workspaceId="w1" initialQuery={query} tab="sessions" onSignedOut={() => undefined} />);
const titles = () =>
  within(screen.getByRole("table"))
    .getAllByRole("link")
    .map((link) => link.getAttribute("title"));

beforeEach(() => {
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionReadApi: false };
  window.history.replaceState(null, "", "/");
  search = () =>
    Response.json({
      matches: [
        { eventId: "e1", ts: "2026-12-01T00:00:00Z", sessionId: "older", source: "codex", content: "kicked off the sandbox E2E run", taskTitle: "Older transcript-only session" },
        { eventId: "e2", ts: "2026-12-01T01:00:00Z", sessionId: "older", source: "codex", content: "sandbox E2E run green" },
      ],
      members: [],
      nextCursor: null,
    });
});
afterEach(() => { vi.unstubAllGlobals(); delete window.__AGENT_RELAY_DASHBOARD_CONFIG__; });

it("finds a session by transcript text, ranked first with the matched excerpt, until a column is picked", async () => {
  route();
  show("sandbox E2E run");
  expect(await screen.findByText("kicked off the sandbox E2E run")).toBeVisible();
  // The transcript match ranks above a newer metadata-only match.
  await waitFor(() => expect(titles()).toEqual(["Older transcript-only session", "Sandbox E2E run notes"]));
  expect(screen.getByRole("columnheader", { name: /Updated/ })).not.toHaveAttribute("aria-sort");
  // Picking a column sorts as before.
  fireEvent.click(screen.getByRole("button", { name: "Sort by Updated" }));
  await waitFor(() => expect(titles()).toEqual(["Sandbox E2E run notes", "Older transcript-only session"]));
});

it("keeps the metadata matches, with no error, when transcript search is unavailable (501)", async () => {
  search = () => Response.json({ error: "unsupported_by_backend", reason: "search_not_configured" }, { status: 501 });
  route();
  show("sandbox E2E run");
  await waitFor(() => expect(titles()).toEqual(["Sandbox E2E run notes"]));
  expect(screen.queryByRole("alert")).toBeNull();
});
