import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionsGraph } from "./sessions-graph";
const empty = { items: [], members: [], nextCursor: null, error: false };
const partial = { reason: "session_partial", sessions: ["excluded-private-session"], count: 999 };
const notice = /Some session history is unavailable\. Results may be incomplete/;
beforeEach(() => { window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionReadApi: false }; });
afterEach(() => { vi.unstubAllGlobals(); delete window.__AGENT_RELAY_DASHBOARD_CONFIG__; });
const show = () => render(<SessionsGraph accountId="fake-account" workspaceId="fake-workspace" initialNow={Date.parse("2026-11-30T00:00:00Z")}
  loadDetail={async () => ({ catalog: null, replay: null, catalogError: false, pullRequests: [] })} />);
it("graph's partial empty list stays unknown and refresh can recover a complete empty list", async () => {
  let incomplete = true;
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...empty, ...(incomplete ? { incomplete: partial } : {}) })));
  show();
  expect(await screen.findByText(notice)).toBeVisible();
  expect(screen.getByText("No results in the available session history. Other sessions may be missing.")).toBeVisible();
  expect(screen.queryByText("No recorded sessions in this workspace.")).not.toBeInTheDocument();
  expect(document.body.textContent).not.toMatch(/session_partial|excluded-private-session|999/);
  incomplete = false; fireEvent.click(screen.getByRole("button", { name: "Refresh sessions" }));
  expect(await screen.findByText("No recorded sessions in this workspace.")).toBeVisible();
  expect(screen.queryByText(notice)).not.toBeInTheDocument();
});
it("a partial empty cursor page remains visible when graph pagination finishes", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => Response.json(String(input).includes("cursor=")
    ? { ...empty, incomplete: partial }
    : { ...empty, nextCursor: "next" })));
  show(); fireEvent.click(await screen.findByRole("button", { name: "Load more sessions" }));
  expect(await screen.findByText(notice)).toBeVisible();
  await waitFor(() => expect(screen.queryByRole("button", { name: "Loading…" })).not.toBeInTheDocument());
  expect(screen.queryByRole("button", { name: "Load more sessions" })).not.toBeInTheDocument();
  expect(screen.queryByText("No recorded sessions in this workspace.")).not.toBeInTheDocument();
});
