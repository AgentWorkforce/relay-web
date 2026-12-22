// The sharing label: who a session is shared with, in the session header, the
// sessions list and "Shared with me". All data is synthetic.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductCapabilitiesProvider } from "../features/product-capabilities";
import { audienceOf, audienceText, AUDIENCE_CONCURRENCY, resetAudienceCache, type GroupName } from "./audience";
import { SessionView } from "./SessionView";
import { SessionsPage } from "./SessionsPage";
import { SharedTab } from "./share/SharedWithMe";

const DESIGN = "11111111-1111-4111-8111-111111111111";
const RESEARCH = "22222222-2222-4222-8222-222222222222";

const policy = (extra: object = {}) => ({
  sessionId: "s1", runtime: true, reset: false, version: 1, mode: "600", gid: null,
  groups: [], members: [], label: null, updatedAt: null, ...extra,
});
const person = (userId: string, perm = "r") => ({ userId, email: `${userId}@example.test`, name: null, perm, member: true });
const share = (groupId: string, gid: number, name: string, state = "active") => ({
  groupId, group_id: groupId, display_name: name, gid, perm: "r", state,
});

describe("the label text", () => {
  const text = (value: Parameters<typeof audienceOf>[0], names?: Map<number, GroupName>) =>
    audienceText(audienceOf(value, names));
  const teams = new Map<number, GroupName>([
    [101, { kind: "team", name: "Design" }],
    [102, { kind: "team", name: "Research" }],
    [103, { kind: "team", name: "Ops" }],
    [104, { kind: "retired" }],
  ]);

  it("says Private with no one else on the policy", () => {
    expect(text(policy())).toEqual({ shared: false, text: "Private", full: "Private: not shared with any team or person" });
    // A working share link is not denied.
    expect(audienceText(audienceOf(policy()), { link: true }).full).toBe(
      "Private: not shared with any team or person. Its share link still works",
    );
    // Write-only grants, former members and retired groups read nothing.
    expect(text(policy({
      members: [person("u2", "w"), { userId: "u3", perm: "r", member: false }],
      groups: [{ gid: 104, perm: "r" }, { gid: 105, perm: "w" }],
    }), teams).text).toBe("Private");
  });

  it("names one team, and the first of several with +N more", () => {
    expect(text(policy({ groups: [{ gid: 101, perm: "r" }] }), teams)).toEqual({
      shared: true, text: "Shared with Design", full: "Shared with Design",
    });
    expect(text(policy({ groups: [101, 102, 103].map((gid) => ({ gid, perm: "r" })) }), teams)).toEqual({
      shared: true, text: "Shared with Design +2 more", full: "Shared with Design, Research and Ops",
    });
  });

  it("counts people, and says both", () => {
    expect(text(policy({ members: [person("u2"), person("u3", "rw")] })).text).toBe("Shared with 2 people");
    expect(text(policy({ members: [person("u2")] })).text).toBe("Shared with 1 person");
    expect(text(policy({ groups: [{ gid: 101, perm: "r" }, { gid: 102, perm: "r" }], members: [person("u2"), person("u3")] }), teams)).toEqual({
      shared: true, text: "Shared with Design +1 more and 2 people", full: "Shared with Design, Research and 2 people",
    });
  });

  it("counts groups it cannot name, including the owning group's mode digit, and says everyone", () => {
    expect(text(policy({ groups: [{ gid: 7, perm: "r" }] })).text).toBe("Shared with 1 group");
    expect(text(policy({ mode: "640", gid: 22 })).text).toBe("Shared with 1 group");
    // The owning group on the ACL too is one group.
    expect(text(policy({ mode: "640", gid: 22, groups: [{ gid: 22, perm: "r" }] })).text).toBe("Shared with 1 group");
    expect(text(policy({ mode: "604", members: [person("u2")] })).text).toBe("Shared with everyone");
  });
});

type Answer = Response | Promise<Response>;
type Routes = Record<string, (init?: RequestInit) => Answer>;
const calls: string[] = [];

function serve(routes: Routes) {
  calls.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input), "https://example.test");
    const path = url.pathname.replace("/cloud/api", "");
    const method = init?.method ?? "GET";
    calls.push(`${method} ${path}`);
    const route = routes[`${method} ${path}`];
    if (route) return route(init);
    if (path === "/v1/capabilities")
      return Response.json({ capabilities: { flows: false, chief: false, relayfile: false, session_access: true, session_shares: true } });
    if (path.endsWith("/sessions/activity")) return Response.json({ days: [] });
    if (path.endsWith("/sessions/output")) return Response.json({ output: null, unsupported: true });
    if (path.endsWith("/turns")) return Response.json({ turns: [], nextCursor: null });
    if (path.endsWith("/timing")) return Response.json({ timing: null });
    if (path.endsWith("/summary")) return Response.json({ summary: { status: "unsupported" } });
    if (path.endsWith("/catalog")) return Response.json({ catalog: null, parents: [], children: [], commitLinks: [], truncated: false });
    if (path.endsWith("/session-shares")) return Response.json({ shares: [], nextCursor: null });
    if (/\/sessions\/[^/]+\/events$/.test(path)) return Response.json({ events: [], members: [], nextCursor: null, error: false });
    return Response.json({ error: "not_found" }, { status: 404 });
  }));
}

const access = (session: string) => `/v1/workspaces/w/sessions/${session}/access`;
const accessCalls = (session?: string) =>
  calls.filter((call) => call.startsWith("GET ") && call.includes("/access") && (!session || call.includes(`/sessions/${session}/`)));
const json = (body: unknown, status = 200) => () => Response.json(body, { status });
const denied = json({ error: "not_access_admin", message: "You are not a session access administrator." }, 403);

const withCapabilities = (ui: ReactNode) => render(<ProductCapabilitiesProvider>{ui}</ProductCapabilitiesProvider>);

beforeEach(() => {
  resetAudienceCache();
  window.__AGENT_RELAY_DASHBOARD_CONFIG__ = { sessionReadApi: false };
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete window.__AGENT_RELAY_DASHBOARD_CONFIG__;
});

describe("the session header", () => {
  const view = () => withCapabilities(<SessionView workspaceId="w" sessionId="s1" source="codex" event={null} />);
  const identity = () => screen.findByRole("group", { name: "Session identity" });

  it("says Private for an owner's unshared session", async () => {
    serve({ [`GET ${access("s1")}`]: json({ access: policy() }) });
    view();
    const label = await within(await identity()).findByLabelText("Sharing: Private: not shared with any team or person");
    expect(label).toHaveTextContent("Private");
    // Nothing to name: the directory share answer is never asked for.
    expect(calls).not.toContain(`GET ${access("s1")}/groups`);
  });

  it("names the teams from the share answer and counts people", async () => {
    const shared = policy({ groups: [{ gid: 101, perm: "r" }, { gid: 102, perm: "r" }], members: [person("u2"), person("u3")] });
    serve({
      [`GET ${access("s1")}`]: json({ access: shared }),
      [`GET ${access("s1")}/groups`]: json({ access: shared, groups: [share(DESIGN, 101, "Design"), share(RESEARCH, 102, "Research")] }),
    });
    view();
    const label = await within(await identity()).findByLabelText("Sharing: Shared with Design, Research and 2 people");
    expect(label).toHaveTextContent("Shared with Design +1 more and 2 people");
    expect(label).toHaveAttribute("title", "Shared with Design, Research and 2 people");
  });

  it("counts groups when the share answer is unavailable", async () => {
    const shared = policy({ groups: [{ gid: 101, perm: "r" }] });
    serve({
      [`GET ${access("s1")}`]: json({ access: shared }),
      [`GET ${access("s1")}/groups`]: json({ error: "directory_unavailable" }, 503),
    });
    view();
    expect(await within(await identity()).findByLabelText("Sharing: Shared with 1 group")).toHaveTextContent("Shared with 1 group");
  });

  it("leaves out a removed team from a real share answer", async () => {
    const shared = policy({ groups: [{ gid: 101, perm: "r" }, { gid: 104, perm: "r" }] });
    serve({
      [`GET ${access("s1")}`]: json({ access: shared }),
      [`GET ${access("s1")}/groups`]: json({
        access: shared,
        groups: [share(DESIGN, 101, "Design"), share(RESEARCH, 104, "Research", "tombstoned")],
      }),
    });
    view();
    expect(await within(await identity()).findByLabelText("Sharing: Shared with Design")).toHaveTextContent("Shared with Design");
    expect(screen.queryByText(/Research/)).not.toBeInTheDocument();
  });

  it.each([
    ["403", denied],
    ["404", json({ error: "session_access_not_configured", message: "Off." }, 404)],
  ])("is hidden when the viewer can't read access (%s)", async (_, answer) => {
    serve({ [`GET ${access("s1")}`]: answer });
    view();
    await identity();
    await waitFor(() => expect(accessCalls("s1")).toHaveLength(1));
    // The card's own button may still show; the label does not.
    await act(async () => {});
    expect(screen.queryByLabelText(/^Sharing:/)).not.toBeInTheDocument();
  });

  it("is never asked for without the session access capability", async () => {
    serve({
      "GET /v1/capabilities": json({ capabilities: { flows: false, chief: false, relayfile: false } }),
      [`GET ${access("s1")}`]: json({ access: policy() }),
    });
    view();
    await identity();
    await act(async () => {});
    expect(accessCalls()).toEqual([]);
    expect(screen.queryByLabelText(/^Sharing:/)).not.toBeInTheDocument();
  });

  it("reads the access again after a change in the Session access card", async () => {
    let current = policy();
    let shares: ReturnType<typeof share>[] = [];
    serve({
      [`GET ${access("s1")}`]: () => Response.json({ access: current }),
      [`GET ${access("s1")}/groups`]: () => Response.json({ access: current, groups: shares }),
      [`POST ${access("s1")}/groups`]: () => {
        current = policy({ version: 2, groups: [{ gid: 101, perm: "r" }] });
        shares = [share(DESIGN, 101, "Design")];
        return Response.json({ access: current, groups: shares });
      },
      "GET /v1/workspaces/w/directory/groups": json({
        groups: [{ id: DESIGN, display_name: "Design", state: "active", member_count: 3, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z" }],
      }),
    });
    view();
    const header = await identity();
    await within(header).findByLabelText(/^Sharing: Private/);
    fireEvent.click(await screen.findByRole("button", { name: "Session access" }));
    const dialog = await screen.findByRole("dialog", { name: "Session access" });
    fireEvent.change(await within(dialog).findByLabelText("Workspace group"), { target: { value: DESIGN } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Share read access" }));
    await within(dialog).findByText("Session shared with the group.");
    expect(await within(header).findByLabelText("Sharing: Shared with Design")).toHaveTextContent("Shared with Design");
  });
});

describe("the sessions list", () => {
  const row = (sessionId: string) => ({
    sessionId, source: "codex", firstTs: "2026-11-10T10:00:00Z", lastTs: "2026-11-10T11:00:00Z",
    userIds: [], machineIds: [], eventCount: 1,
  });
  const list = (ids: string[]) => json({ items: ids.map(row), members: [], nextCursor: null, error: false });
  const page = () => withCapabilities(<SessionsPage workspaceId="w" initialQuery="" tab="sessions" onSignedOut={() => undefined} />);
  const rowOf = async (id: string) => (await screen.findByRole("link", { name: new RegExp(id) })).closest("tr")!;

  it("labels each row it may read and hides the rest", async () => {
    const team = policy({ groups: [{ gid: 101, perm: "r" }] });
    serve({
      "GET /v1/workspaces/w/sessions": list(["mine-private", "mine-team", "mine-also-team", "theirs"]),
      [`GET ${access("mine-private")}`]: json({ access: policy() }),
      [`GET ${access("mine-team")}`]: json({ access: team }),
      [`GET ${access("mine-team")}/groups`]: json({ access: team, groups: [share(DESIGN, 101, "Design")] }),
      [`GET ${access("mine-also-team")}`]: json({ access: team }),
      [`GET ${access("mine-also-team")}/groups`]: json({ access: team, groups: [share(DESIGN, 101, "Design")] }),
      [`GET ${access("theirs")}`]: denied,
    });
    page();
    expect(await within(await rowOf("mine-private")).findByLabelText(/^Sharing: Private/)).toHaveTextContent("Private");
    expect(await within(await rowOf("mine-team")).findByLabelText("Sharing: Shared with Design")).toBeVisible();
    expect(await within(await rowOf("mine-also-team")).findByLabelText("Sharing: Shared with Design")).toBeVisible();
    await waitFor(() => expect(accessCalls("theirs")).toHaveLength(1));
    await act(async () => {});
    expect(within(await rowOf("theirs")).queryByLabelText(/^Sharing:/)).not.toBeInTheDocument();
    // A team's name, once learned, is not asked for again for another row.
    expect(calls.filter((call) => call.endsWith("/access/groups"))).toHaveLength(1);
  });

  it("takes no room in a row while loading or once hidden", async () => {
    let release!: () => void;
    serve({
      "GET /v1/workspaces/w/sessions": list(["theirs"]),
      [`GET ${access("theirs")}`]: () => new Promise<Response>((resolve) => (release = () => resolve(denied()))),
    });
    page();
    const row = await rowOf("theirs");
    // Loading: only a zero-size, absolutely placed sentinel, on the title's line.
    const sentinel = await waitFor(() => {
      const found = row.querySelector("[data-audience-sentinel]");
      expect(found).not.toBeNull();
      return found!;
    });
    expect(sentinel).toHaveClass("absolute", "size-0");
    expect(sentinel).toHaveAttribute("aria-hidden", "true");
    // The row's link names no label that doesn't exist.
    const link = within(row).getByRole("link");
    expect(link.getAttribute("aria-describedby") ?? "").not.toMatch(/session-sharing-/);
    // No meta line is added for it.
    expect(row.querySelectorAll("td:nth-child(3) > span")).toHaveLength(0);
    await act(async () => release());
    await waitFor(() => expect(row.querySelector("[data-audience-sentinel]")).toBeNull());
    expect(row.querySelectorAll("td:nth-child(3) > span")).toHaveLength(0);
    expect(within(row).queryByLabelText(/^Sharing:/)).not.toBeInTheDocument();
    expect(link.getAttribute("aria-describedby") ?? "").not.toMatch(/session-sharing-/);
  });

  it("caps a long label at half the title's line", async () => {
    const many = policy({ groups: [{ gid: 101, perm: "r" }, { gid: 102, perm: "r" }] });
    serve({
      "GET /v1/workspaces/w/sessions": list(["mine"]),
      [`GET ${access("mine")}`]: json({ access: many }),
      [`GET ${access("mine")}/groups`]: json({
        access: many,
        groups: [share(DESIGN, 101, "A very long design team name"), share(RESEARCH, 102, "Research")],
      }),
    });
    page();
    const label = await within(await rowOf("mine")).findByLabelText(/^Sharing: Shared with A very long design team name/);
    const wrapper = label.parentElement!;
    expect(wrapper).toHaveClass("max-w-[50%]", "shrink-0", "min-w-0");
    // The default cap would win over the row's (same specificity, later in the CSS).
    expect(wrapper).not.toHaveClass("max-w-full");
    expect(label).toHaveClass("max-w-full");
  });

  it("says Private next to a working link share without denying the link", async () => {
    serve({
      "GET /v1/workspaces/w/sessions": list(["mine"]),
      "GET /v1/workspaces/w/session-shares": json({
        shares: [{
          id: "55555555-5555-4555-8555-555555555555", sessionId: "mine", source: "codex", title: null,
          createdAt: "2026-11-10T10:00:00Z", expiresAt: "2099-01-01T00:00:00Z", revokedAt: null, status: "active",
          openCount: 0, lastOpenedAt: null, savedBy: [],
        }],
        nextCursor: null,
      }),
      [`GET ${access("mine")}`]: json({ access: policy() }),
    });
    page();
    const row = await rowOf("mine");
    await within(row).findByTitle("Has a working share link");
    const label = await within(row).findByLabelText(
      "Sharing: Private: not shared with any team or person. Its share link still works",
    );
    expect(label).toHaveTextContent("Private");
    expect(label).not.toHaveAttribute("title", expect.stringMatching(/only the owner/));
    // The row's link names the label as its description.
    const rowLink = screen.getByRole("link", { name: /mine/ });
    expect(rowLink.getAttribute("aria-describedby")!.split(" ")).toContain(label.id);
  });

  it("counts groups for good when the share answer is a lasting 4xx", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout", "Date"] });
    const ids = ["team-a", "team-b", "team-c"];
    const team = policy({ groups: [{ gid: 101, perm: "r" }] });
    const routes: Routes = { "GET /v1/workspaces/w/sessions": list(ids) };
    for (const id of ids) {
      routes[`GET ${access(id)}`] = json({ access: team });
      routes[`GET ${access(id)}/groups`] = json({ error: "group_directory_unavailable", message: "No directory." }, 404);
    }
    serve(routes);
    page();
    await waitFor(() => expect(screen.getAllByLabelText("Sharing: Shared with 1 group")).toHaveLength(ids.length));
    const settled = calls.length;
    expect(calls.filter((call) => call.endsWith("/access/groups"))).toHaveLength(1);
    // No polling: neither the access nor the share answer is asked again.
    await act(async () => { await vi.advanceTimersByTimeAsync(95_000); });
    expect(calls.slice(settled).filter((call) => call.includes("/access"))).toEqual([]);
  });

  it.each([
    [429, "rate_limited"],
    [408, "request_timeout"],
    [409, "directory_stale"],
  ])("backs off and retries names after a temporary %s", async (status, error) => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout", "Date"] });
    const team = policy({ groups: [{ gid: 101, perm: "r" }] });
    let recovered = false;
    serve({
      "GET /v1/workspaces/w/sessions": list(["mine"]),
      [`GET ${access("mine")}`]: json({ access: team }),
      [`GET ${access("mine")}/groups`]: () => recovered
        ? Response.json({ access: team, groups: [share(DESIGN, 101, "Design")] })
        : Response.json({ error, message: "Not now." }, { status }),
    });
    page();
    const row = await rowOf("mine");
    await within(row).findByLabelText("Sharing: Shared with 1 group");
    recovered = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(31_000); });
    expect(await within(row).findByLabelText("Sharing: Shared with Design")).toBeVisible();
  });

  it("asks a failing share answer once across rows, then names them after the back-off", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout", "Date"] });
    const ids = ["team-a", "team-b", "team-c", "team-d", "team-e"];
    const team = policy({ groups: [{ gid: 101, perm: "r" }] });
    let directory = false;
    const routes: Routes = { "GET /v1/workspaces/w/sessions": list(ids) };
    for (const id of ids) {
      routes[`GET ${access(id)}`] = json({ access: team });
      routes[`GET ${access(id)}/groups`] = () => directory
        ? Response.json({ access: team, groups: [share(DESIGN, 101, "Design")] })
        : Response.json({ error: "directory_unavailable", message: "Down." }, { status: 503 });
    }
    serve(routes);
    page();
    await waitFor(() => expect(screen.getAllByLabelText("Sharing: Shared with 1 group")).toHaveLength(ids.length));
    const groupCalls = () => calls.filter((call) => call.endsWith("/access/groups"));
    expect(groupCalls()).toHaveLength(1);
    directory = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(31_000); });
    await waitFor(() => expect(screen.getAllByLabelText("Sharing: Shared with Design")).toHaveLength(ids.length));
    expect(groupCalls()).toHaveLength(2);
    vi.useRealTimers();
  });

  it("asks for at most a few rows at a time and never blocks the list", async () => {
    const ids = Array.from({ length: 10 }, (_, index) => `session-${index}`);
    const waiting: Array<() => void> = [];
    let open = 0;
    let most = 0;
    const routes: Routes = { "GET /v1/workspaces/w/sessions": list(ids) };
    for (const id of ids) {
      routes[`GET ${access(id)}`] = () => {
        open += 1;
        most = Math.max(most, open);
        return new Promise<Response>((resolve) => waiting.push(() => {
          open -= 1;
          resolve(Response.json({ access: policy({ sessionId: id }) }));
        }));
      };
    }
    serve(routes);
    page();
    // Every row is on screen before any access answer arrives.
    for (const id of ids) await rowOf(id);
    await waitFor(() => expect(open).toBe(AUDIENCE_CONCURRENCY));
    while (waiting.length) {
      await act(async () => waiting.shift()!());
    }
    await waitFor(() => expect(screen.getAllByLabelText(/^Sharing: Private/)).toHaveLength(ids.length));
    expect(most).toBe(AUDIENCE_CONCURRENCY);
  });

  /** A stand-in IntersectionObserver: `show` and `hide` move a row in and out of view. */
  function viewport(initially: (element: Element) => boolean = () => false) {
    const live = new Set<{ element: Element; callback: IntersectionObserverCallback }>();
    vi.stubGlobal("IntersectionObserver", class {
      private watched: { element: Element; callback: IntersectionObserverCallback } | null = null;
      constructor(private callback: IntersectionObserverCallback) {}
      observe(element: Element) {
        this.watched = { element, callback: this.callback };
        live.add(this.watched);
        if (initially(element)) queueMicrotask(() => this.watched && this.callback([{ isIntersecting: true, target: element } as IntersectionObserverEntry], this as unknown as IntersectionObserver));
      }
      disconnect() { if (this.watched) live.delete(this.watched); this.watched = null; }
      unobserve() { this.disconnect(); }
      takeRecords() { return []; }
    });
    const move = (row: Element, isIntersecting: boolean) =>
      act(() => {
        for (const { element, callback } of [...live]) {
          if (row.contains(element)) callback([{ isIntersecting, target: element } as IntersectionObserverEntry], {} as IntersectionObserver);
        }
      });
    return { live, show: (row: Element) => move(row, true), hide: (row: Element) => move(row, false) };
  }

  it("asks only for rows near the viewport", async () => {
    const screenful = viewport();
    serve({
      "GET /v1/workspaces/w/sessions": list(["near", "far"]),
      [`GET ${access("near")}`]: json({ access: policy() }),
      [`GET ${access("far")}`]: json({ access: policy() }),
    });
    page();
    const near = await rowOf("near");
    await waitFor(() => expect(screenful.live.size).toBe(2));
    await act(async () => {});
    expect(accessCalls()).toEqual([]);
    await screenful.show(near);
    expect(await within(near).findByLabelText(/^Sharing: Private/)).toBeVisible();
    expect(accessCalls()).toEqual([`GET ${access("near")}`]);
  });

  it("drops a queued row that scrolls away before its turn", async () => {
    const ids = Array.from({ length: AUDIENCE_CONCURRENCY + 2 }, (_, index) => `row-${index}`);
    const screenful = viewport(() => true);
    const waiting: Array<() => void> = [];
    const routes: Routes = { "GET /v1/workspaces/w/sessions": list(ids) };
    for (const id of ids) {
      routes[`GET ${access(id)}`] = () =>
        new Promise<Response>((resolve) => waiting.push(() => resolve(Response.json({ access: policy({ sessionId: id }) }))));
    }
    serve(routes);
    page();
    await waitFor(() => expect(accessCalls()).toHaveLength(AUDIENCE_CONCURRENCY));
    const [first, second] = ids.slice(AUDIENCE_CONCURRENCY);
    await screenful.hide(await rowOf(first!));
    while (waiting.length) await act(async () => waiting.shift()!());
    await waitFor(() => expect(accessCalls(second)).toHaveLength(1));
    await act(async () => {});
    expect(accessCalls(first)).toEqual([]);
    expect(within(await rowOf(first!)).queryByLabelText(/^Sharing:/)).not.toBeInTheDocument();
  });

  it("labels rows that rendered before the capability answer", async () => {
    viewport(() => true);
    let capable!: () => void;
    const answered = new Promise<void>((resolve) => (capable = resolve));
    serve({
      "GET /v1/capabilities": async () => {
        await answered;
        return Response.json({ capabilities: { flows: false, chief: false, relayfile: false, session_access: true } });
      },
      "GET /v1/workspaces/w/sessions": list(["early"]),
      [`GET ${access("early")}`]: json({ access: policy() }),
    });
    page();
    const early = await rowOf("early");
    expect(accessCalls()).toEqual([]);
    await act(async () => capable());
    expect(await within(early).findByLabelText(/^Sharing: Private/)).toBeVisible();
  });

  it("stops asking once the workspace refuses every session", async () => {
    const ids = Array.from({ length: AUDIENCE_CONCURRENCY + 2 }, (_, index) => `row-${index}`);
    const waiting: Array<() => void> = [];
    const routes: Routes = { "GET /v1/workspaces/w/sessions": list(ids) };
    for (const id of ids) {
      routes[`GET ${access(id)}`] = () =>
        new Promise<Response>((resolve) => waiting.push(() =>
          resolve(Response.json({ error: "session_access_not_configured", message: "Off." }, { status: 404 }))));
    }
    serve(routes);
    page();
    await waitFor(() => expect(accessCalls()).toHaveLength(AUDIENCE_CONCURRENCY));
    while (waiting.length) await act(async () => waiting.shift()!());
    await act(async () => {});
    expect(accessCalls()).toHaveLength(AUDIENCE_CONCURRENCY);
    expect(screen.queryByLabelText(/^Sharing:/)).not.toBeInTheDocument();
  });

  it("reads labels and team names again on Refresh", async () => {
    let name = "Design";
    const team = policy({ groups: [{ gid: 101, perm: "r" }] });
    serve({
      "GET /v1/workspaces/w/sessions": list(["mine"]),
      [`GET ${access("mine")}`]: json({ access: team }),
      [`GET ${access("mine")}/groups`]: () => Response.json({ access: team, groups: [share(DESIGN, 101, name)] }),
    });
    page();
    const mine = await rowOf("mine");
    await within(mine).findByLabelText("Sharing: Shared with Design");
    name = "Design Systems";
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await within(await rowOf("mine")).findByLabelText("Sharing: Shared with Design Systems")).toBeVisible();
  });
  it("reads again after Refresh when the first read was still running", async () => {
    let release!: () => void;
    let reads = 0;
    serve({
      "GET /v1/workspaces/w/sessions": list(["mine"]),
      [`GET ${access("mine")}`]: () => {
        reads += 1;
        if (reads > 1) return Response.json({ access: policy({ members: [person("u2")] }) });
        return new Promise<Response>((resolve) => (release = () => resolve(Response.json({ access: policy() }))));
      },
    });
    page();
    await rowOf("mine");
    await waitFor(() => expect(reads).toBe(1));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await act(async () => release());
    expect(await within(await rowOf("mine")).findByLabelText("Sharing: Shared with 1 person")).toBeVisible();
    expect(reads).toBe(2);
  });
});

describe("a read that failed for now", () => {
  afterEach(() => vi.useRealTimers());

  it("is hidden, then tried again by itself", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout", "Date"] });
    let up = false;
    serve({
      [`GET ${access("s1")}`]: () => up
        ? Response.json({ access: policy() })
        : Response.json({ error: "session_access_unavailable", message: "Down." }, { status: 503 }),
    });
    withCapabilities(<SessionView workspaceId="w" sessionId="s1" source="codex" event={null} />);
    const header = await screen.findByRole("group", { name: "Session identity" });
    await waitFor(() => expect(accessCalls("s1")).toHaveLength(1));
    await act(async () => {});
    expect(within(header).queryByLabelText(/^Sharing:/)).not.toBeInTheDocument();
    up = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(31_000); });
    expect(await within(header).findByLabelText(/^Sharing: Private/)).toBeVisible();
    expect(accessCalls("s1")).toHaveLength(2);
  });
});

describe("Shared with me", () => {
  it("says Shared with you on every row, naming who shared it", async () => {
    serve({
      "GET /v1/session-shares/received": json({
        shares: [{
          id: "44444444-4444-4444-8444-444444444444", title: "Fix the cache", source: "claude", sharedBy: { name: "Maya Chen" },
          sharedAt: "2026-12-10T10:00:00Z", savedAt: "2026-12-10T11:00:00Z", expiresAt: "2026-12-20T10:00:00Z", status: "active",
        }],
        nextCursor: null,
      }),
    });
    withCapabilities(<SharedTab onSignedOut={() => undefined} />);
    const label = await screen.findByLabelText("Sharing: Shared with you by Maya Chen");
    expect(label).toHaveTextContent("Shared with you");
    // A link share carries no access policy to read.
    expect(accessCalls()).toEqual([]);
  });
});
