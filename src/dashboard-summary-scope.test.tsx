import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Dashboard } from "./dashboard";

vi.mock("./sessions/SessionView", () => ({
  SessionView: ({ accountId, workspaceId }: { accountId: string; workspaceId: string }) =>
    <p>Summary scope: {accountId} / {workspaceId}</p>,
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("admits session summary scope only from Dashboard's validated account response", async () => {
  window.history.replaceState(null, "", "/?session=session-a&source=codex");
  let resolve!: (response: Response) => void;
  const fetcher = vi.fn<typeof fetch>(() => new Promise<Response>((done) => { resolve = done; }));
  vi.stubGlobal("fetch", fetcher);
  render(<Dashboard />);
  expect(screen.queryByText(/Summary scope:/)).toBeNull();
  expect(fetcher.mock.calls[0][0]).toBe("/cloud/api/auth/session?renew=0");
  await act(async () => resolve(Response.json({
    authenticated: true,
    user: { id: "validated-account", name: "Example" },
    currentWorkspace: { id: "validated-workspace", name: "Example workspace" },
  })));
  expect(await screen.findByText("Summary scope: validated-account / validated-workspace")).toBeVisible();
});

it("unmounts the session and its observer when navigation selects a different workspace", async () => {
  window.history.replaceState(null, "", "/?session=session-a&source=codex&workspace=workspace-a");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    authenticated: true,
    user: { id: "account-a", name: "Example" },
    currentWorkspace: { id: "workspace-a", name: "Example workspace" },
  })));
  render(<Dashboard />);
  expect(await screen.findByText("Summary scope: account-a / workspace-a")).toBeVisible();
  act(() => {
    window.history.pushState(null, "", "/?session=session-a&source=codex&workspace=workspace-b");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(screen.getByText("This link belongs to a different workspace.")).toBeVisible();
  expect(screen.queryByText(/Summary scope:/)).toBeNull();
});
