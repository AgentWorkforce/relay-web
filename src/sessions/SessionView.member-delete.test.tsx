// A member is offered Delete session only when the complete history shows the
// session is theirs alone. While later pages are still loading, the people
// recorded so far prove nothing, so no control is offered.
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionView } from "./SessionView";
import { ProductCapabilitiesProvider } from "../features/product-capabilities";
import { forgetReadApiAccess } from "./read-api";

const prompt = (id: string, userId: string, ts: string) => ({
  eventId: id, source: "codex", ts, kind: "prompt", content: `Prompt ${id}`, userId,
});
const whoami = {
  user: { id: "u1", email: "me@acme.test", name: "Me" },
  currentOrganization: { id: "org1", name: "Acme", role: "member" },
  currentWorkspace: { id: "w", name: "primary" },
};

function serve(
  events: (url: URL) => Promise<Response>,
  turns: (url: URL) => Promise<Response> = async () => Response.json({ turns: [], nextCursor: null }),
) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const url = new URL(input, "https://dashboard.test");
      if (url.pathname.endsWith("/capabilities"))
        return Response.json({ capabilities: { flows: false, chief: false, relayfile: false, session_delete: false, session_delete_own: true } });
      if (url.pathname.endsWith("/auth/whoami")) return Response.json(whoami);
      if (url.pathname.endsWith("/events")) return events(url);
      if (url.pathname.endsWith("/turns")) return turns(url);
      if (url.pathname.endsWith("/timing")) return Response.json({ timing: null });
      if (url.pathname.endsWith("/catalog")) return Response.json({ catalog: null, parents: [], children: [], commitLinks: [], truncated: false });
      if (url.pathname.endsWith("/summary")) return Response.json({ summary: null });
      return new Response("{}", { status: 404 });
    }),
  );
}
const view = () =>
  render(
    <ProductCapabilitiesProvider>
      <SessionView accountId="account-a" workspaceId="w" sessionId="s" source="codex" event={null} />
    </ProductCapabilitiesProvider>,
  );

beforeEach(() => forgetReadApiAccess());
afterEach(() => vi.unstubAllGlobals());

it("offers a member Delete session once the complete history shows only them", async () => {
  serve(async () => Response.json({ events: [prompt("e1", "u1", "2026-12-07T10:00:00Z")], members: [], nextCursor: null, error: false }));
  view();
  expect(await screen.findByRole("button", { name: "Delete session" })).toBeInTheDocument();
});

it("offers nothing while more history pages exist, even if the loaded ones show only them", async () => {
  serve(async () => Response.json({ events: [prompt("e1", "u1", "2026-12-07T10:00:00Z")], members: [], nextCursor: "c2", error: false }));
  view();
  expect((await screen.findAllByText("Prompt e1")).length).toBeGreaterThan(0);
  await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith("/auth/whoami"))).toBe(true));
  await act(async () => undefined);
  expect(screen.queryByRole("button", { name: "Delete session" })).toBeNull();
});

const whoamiSeen = () =>
  waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith("/auth/whoami"))).toBe(true));

it("offers nothing while the turns read is still in flight", async () => {
  let turnsAsked = false;
  serve(
    async () => Response.json({ events: [prompt("e1", "u1", "2026-12-07T10:00:00Z")], members: [], nextCursor: null, error: false }),
    () => {
      turnsAsked = true;
      return new Promise<Response>(() => undefined);
    },
  );
  view();
  expect((await screen.findAllByText("Prompt e1")).length).toBeGreaterThan(0);
  await waitFor(() => expect(turnsAsked).toBe(true));
  await whoamiSeen();
  await act(async () => undefined);
  expect(screen.queryByRole("button", { name: "Delete session" })).toBeNull();
});

it("offers nothing when a user turn has no recorded person", async () => {
  const anonymous = { ...prompt("e2", "", "2026-12-07T10:01:00Z"), userId: undefined };
  serve(async () => Response.json({
    events: [prompt("e1", "u1", "2026-12-07T10:00:00Z"), anonymous], members: [], nextCursor: null, error: false,
  }));
  view();
  expect((await screen.findAllByText("Prompt e1")).length).toBeGreaterThan(0);
  await whoamiSeen();
  await act(async () => undefined);
  expect(screen.queryByRole("button", { name: "Delete session" })).toBeNull();
});
