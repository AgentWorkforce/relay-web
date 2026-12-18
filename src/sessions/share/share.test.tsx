// Relay Share in the dashboard: the owner's panel, the list marker and tab,
// the read-only view and every state it can be in. All data is synthetic, and
// every share request and answer is checked against relay-control's contract.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "../../admin/api";
import { Dashboard } from "../../dashboard";
import { ProductCapabilitiesProvider } from "../../features/product-capabilities";
import fixture from "../analysis/analysis.fixture.json";
import { citedEvidence, decodeAnalysis } from "../analysis/contract";
import { checkShareContract } from "./contract-check";
import { shortDate } from "../data";
import { parseRoute } from "../route";
import { externalHref } from "../Transcript";
import { createProblem } from "./share-api";
import { resetSharedLanding } from "./use-shares";

const URL_ONCE = "https://relay.example.test/cloud/shared/synthetic-token";
const row = {
  sessionId: "s1", source: "codex", title: "Move assets to the edge", shortSummary: null,
  firstTs: "2026-12-07T10:00:00Z", lastTs: "2026-12-07T11:00:00Z", userIds: ["u1"], eventCount: 2,
};
const [L1, L2, L9, SH1, SH2] = [1, 2, 9, 11, 12].map(
  (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
) as [string, string, string, string, string];
const MINE = "/v1/workspaces/w/session-shares";
const RECEIVED = "/v1/session-shares/received";
const L3 = L1.replace(/.$/, "7");
const link = (id: string, extra: object = {}) => ({
  id, sessionId: "s1", source: "codex", title: null,
  createdAt: "2026-12-10T10:00:00Z", expiresAt: "2026-12-20T10:00:00Z", revokedAt: null, status: "active",
  preview: false, openCount: 3, lastOpenedAt: "2026-12-11T10:00:00Z",
  savedBy: [{ userId: SH1, name: "Leo Martin", savedAt: "2026-12-11T10:00:00Z" }], ...extra,
});
const saved = (id: string, extra: object = {}) => ({
  id, title: null, source: "claude", sharedBy: { name: "Maya Chen" },
  sharedAt: "2026-12-10T10:00:00Z", savedAt: "2026-12-10T11:00:00Z", expiresAt: "2026-12-20T10:00:00Z", status: "active", ...extra,
});
const summary = (text: string) => ({ status: "ready", summary: text, model: "synthetic", builtAt: "2026-12-07T12:00:00Z" });
const page = (extra: object = {}) => ({ events, nextCursor: null, error: false, uploadState: "unknown", ...extra });
const events = [
  { eventId: "e1", source: "claude", ts: "2026-12-07T10:00:00Z", kind: "prompt", content: "Fix it <img src=x onerror=alert(1)>" },
  { eventId: "e2", source: "claude", ts: "2026-12-07T10:05:00Z", kind: "assistant", content: "Fixed." },
];
/** What a share with no title is called. */
const LABEL = `Claude Code session shared ${shortDate("2026-12-10T10:00:00Z")}`;
const NONE = { status: "not_available" };
const content = (extra: object = {}) => ({ received: saved(SH1), shortSummary: NONE, longSummary: NONE, analysis: NONE, ...extra });
/** A title, summaries and analysis: a later release's answer, not in the contract yet. */
const rich = () => ({
  unpublished: true as const,
  body: content({
    received: saved(SH1, { title: "Handle duplicate events" }),
    shortSummary: summary("Duplicates are ignored."),
    longSummary: summary("A longer account."),
    analysis: { status: "ready", result: fixture },
  }),
});

/** The list's marker, not the tab, whose phone label is the same word. */
const MARKER = { selector: ":not(nav *)" };
const UNAVAILABLE = { status: 503, body: { error: "session_shares_unavailable" } };
type Answer = { status?: number; body?: unknown; unpublished?: true; after?: Promise<void> };
const mismatches: string[] = [];
const calls: { method: string; path: string; body: unknown }[] = [];

type Reply = Answer | ((query: URLSearchParams) => Answer);
function serve(routes: Record<string, Reply> = {}, enabled = true) {
  const answers: Record<string, Reply> = {
    "GET /auth/session": { body: { authenticated: true, user: { id: "u1", name: "Ana" }, currentWorkspace: { id: "w", name: "Main" } } },
    "GET /v1/capabilities": { body: { capabilities: { flows: false, chief: false, relayfile: false, ...(enabled ? { session_shares: true } : {}) } } },
    "GET /v1/workspaces/w/sessions": { body: { items: [row], members: [{ id: "u1", name: "Ana" }], nextCursor: null, error: false } },
    "GET /v1/workspaces/w/sessions/activity": { body: { days: [] } },
    "GET /v1/workspaces/w/sessions/s1/events": { body: { events: [{ ...events[1], source: "codex" }], members: [], nextCursor: null } },
    "GET /v1/workspaces/w/sessions/s1/turns": { body: { turns: [], nextCursor: null } },
    [`GET ${MINE}`]: { body: { shares: [link(L1), link(L2, { status: "expired" }), link(SH2, { source: "claude" })] } },
    [`POST ${MINE}`]: { status: 201, body: { url: URL_ONCE, share: link(L9, { openCount: 0, lastOpenedAt: null, savedBy: [] }) } },
    [`DELETE ${MINE}/${L1}`]: { status: 204 },
    [`GET ${RECEIVED}`]: { body: { shares: [saved(SH1), saved(SH2, { status: "revoked" })] } },
    [`GET ${RECEIVED}/${SH1}`]: { body: content() },
    [`GET ${RECEIVED}/${SH1}/events`]: { body: page() },
    [`DELETE ${RECEIVED}/${SH1}`]: { status: 204 },
    ...routes,
  };
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, "https://dashboard.test");
    const path = url.pathname.replace("/cloud/api", "");
    const method = init?.method ?? "GET";
    const request = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body: request });
    const entry = answers[`${method} ${path}`];
    const answer = typeof entry === "function" ? entry(url.searchParams) : entry;
    // Lists are one page unless a test says otherwise.
    if (answer?.body && "shares" in (answer.body as object)) answer.body = { nextCursor: null, ...(answer.body as object) };
    if (!answer) return Response.json({ error: "not_found" }, { status: 404 });
    // An unanswered request ends when the dashboard gives up on it.
    if (answer.after)
      await Promise.race([
        answer.after,
        new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason as Error))),
      ]);
    try {
      // `unpublished`: not in the copied schemas (the 409 has its own), planned, or from an older server.
      if (!answer.unpublished) checkShareContract(method, path, { request, status: answer.status ?? 200, response: answer.body });
    } catch (error) {
      mismatches.push((error as Error).message);
    }
    return answer.status === 204 ? new Response(null, { status: 204 }) : Response.json(answer.body ?? {}, { status: answer.status ?? 200 });
  }));
}

function open(href: string) {
  window.history.replaceState(null, "", href);
  return render(<ProductCapabilitiesProvider><Dashboard /></ProductCapabilitiesProvider>);
}
const openPanel = async () => {
  open("/dashboard/?session=s1&source=codex");
  const share = await screen.findByRole("button", { name: "Share" });
  share.focus();
  fireEvent.click(share);
  return screen.findByRole("dialog", { name: "Share session" });
};
const sharesCalled = () => calls.filter((call) => call.path.includes("share"));

beforeAll(() => {
  // jsdom has no modal dialogs; the browser supplies the rest.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
});
beforeEach(() => {
  calls.length = 0;
  resetSharedLanding();
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  expect(mismatches.splice(0)).toEqual([]);
});

it("offers nothing and asks nothing while the server has no session shares", async () => {
  serve({}, false);
  const { unmount } = open("/dashboard/");
  await screen.findByText("Move assets to the edge");
  expect(screen.queryByRole("link", { name: "Shared with me" })).toBeNull();
  expect(screen.queryByText("Shared", MARKER)).toBeNull();
  unmount();
  open("/dashboard/?session=s1&source=codex");
  await screen.findByText("Fixed.");
  await act(async () => undefined);
  expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
  expect(sharesCalled()).toEqual([]);
});

it("says who can see what, then shows the new link once and keeps it out of storage", async () => {
  serve();
  const panel = await openPanel();
  expect(within(panel).getByText(/Anyone with the link can sign in and read the full session/)).toBeInTheDocument();
  expect(within(panel).getByRole("button", { name: "7 days" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(within(panel).getByRole("button", { name: "30 days" }));
  fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
  expect(await within(panel).findByLabelText("Share link")).toHaveValue(URL_ONCE);
  expect(within(panel).getByText(/can’t be shown again/)).toBeInTheDocument();
  expect(calls.find((call) => call.method === "POST")!.body).toEqual({ sessionId: "s1", source: "codex", expiresInDays: 30 });
  expect(JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }])).not.toContain("synthetic-token");
  expect(window.location.href).not.toContain("synthetic-token");

  fireEvent.click(within(panel).getByRole("button", { name: "Close" }));
  expect(screen.getByRole("button", { name: "Share" })).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Share" }));
  await screen.findByRole("button", { name: "Create link" });
  expect(screen.queryByLabelText("Share link")).toBeNull();
});

const PREVIEWS = { body: { capabilities: { flows: false, chief: false, relayfile: false, session_shares: true, session_share_preview: true } } };

it("shows a preview before sign-in unless that is switched off, and says so on each link", async () => {
  serve({
    "GET /v1/capabilities": PREVIEWS,
    // L3 comes from a server older than previews, which leaves `preview` out.
    [`GET ${MINE}`]: { unpublished: true, body: { shares: [link(L1, { preview: true }), link(L2), { ...link(L3), preview: undefined }] } },
    [`POST ${MINE}`]: { status: 201, body: { url: URL_ONCE, share: link(L9, { openCount: 0, savedBy: [], preview: false }) } },
  });
  const panel = await openPanel();
  const choice = within(panel).getByRole("switch", { name: "Show a short preview before sign-in" });
  expect(choice).toBeChecked();
  expect(choice).toHaveAccessibleDescription(/can read your first messages without signing in: up to 3, about 1,500 characters\. The agent’s answers are never shown/);
  expect(choice).toHaveAccessibleDescription(/stays empty .* every agent except Claude Code/);
  const links = await within(panel).findByRole("region", { name: "Active links" });
  // Control says "false" for a link from before previews existed. Where it says nothing, neither does this.
  expect(within(links).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    expect.stringContaining("· Preview before sign-in"),
    expect.stringContaining("· No preview"),
    expect.not.stringMatching(/preview/i),
  ]);
  fireEvent.click(choice);
  expect(choice).toHaveAccessibleDescription("Nobody can read any of the session without signing in.");
  fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
  await within(panel).findByLabelText("Share link");
  expect(calls.find((call) => call.method === "POST")!.body).toMatchObject({ preview: false });
  expect(within(links).getAllByRole("listitem")[0]).toHaveTextContent("No preview");
});

it("asks for the preview by name when it is left on", async () => {
  serve({ "GET /v1/capabilities": PREVIEWS });
  const panel = await openPanel();
  fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
  await within(panel).findByLabelText("Share link");
  expect(calls.find((call) => call.method === "POST")!.body).toMatchObject({ preview: true });
});

it("offers no preview where the server doesn't", async () => {
  serve();
  const panel = await openPanel();
  await within(panel).findByRole("region", { name: "Active links" });
  expect(within(panel).queryByRole("switch")).toBeNull();
  expect(within(panel).queryByText(/preview/i)).toBeNull();
});

it("copies the link and a message for an agent, and says when copying fails", async () => {
  serve();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  const panel = await openPanel();
  fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
  fireEvent.click(await within(panel).findByRole("button", { name: "Copy link" }));
  await within(panel).findByText("Copied");
  expect(writeText).toHaveBeenLastCalledWith(URL_ONCE);
  writeText.mockRejectedValueOnce(new Error("denied"));
  fireEvent.click(within(panel).getByRole("button", { name: "Copy message for an agent" }));
  await within(panel).findByText("Couldn’t copy");
  expect(writeText.mock.lastCall![0]).toContain(URL_ONCE);
});

it("lists links with opens and who saved them, and revokes after a second click", async () => {
  serve();
  const panel = await openPanel();
  const active = await within(panel).findByRole("region", { name: "Active links" });
  expect(within(active).getByText("Opened by 3 people · Saved by Leo Martin")).toBeInTheDocument();
  expect(within(panel).getByText("1 ended link")).toBeInTheDocument();
  fireEvent.click(within(active).getByRole("button", { name: /^Revoke the link/ }));
  expect(calls.some((call) => call.method === "DELETE")).toBe(false);
  fireEvent.click(within(active).getByRole("button", { name: "Revoke" }));
  await waitFor(() => expect(within(panel).queryByRole("region", { name: "Active links" })).toBeNull());
  expect(within(panel).getByText("2 ended links")).toBeInTheDocument();
});

it("keeps the new link's URL when an older link is revoked, and drops it with its own", async () => {
  serve({ [`DELETE ${MINE}/${L9}`]: { status: 204 } });
  const panel = await openPanel();
  await within(panel).findByRole("region", { name: "Active links" });
  fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
  await within(panel).findByLabelText("Share link");
  const revoke = async (index: number) => {
    fireEvent.click(within(panel).getAllByRole("button", { name: /^Revoke the link/ })[index]!);
    fireEvent.click(within(panel).getByRole("button", { name: "Revoke" }));
  };
  await revoke(1);
  await waitFor(() => expect(within(panel).getAllByRole("button", { name: /^Revoke the link/ })).toHaveLength(1));
  expect(within(panel).getByLabelText("Share link")).toHaveValue(URL_ONCE);
  await revoke(0);
  await within(panel).findByRole("button", { name: "Create link" });
  expect(within(panel).queryByLabelText("Share link")).toBeNull();
});

it("keeps a new link listed when an older read of the links answers after it", async () => {
  let release = () => {};
  const after = new Promise<void>((resolve) => { release = resolve; });
  let reads = 0;
  const made = link(L9, { openCount: 0, lastOpenedAt: null, savedBy: [] });
  serve({ [`GET ${MINE}`]: () => ((reads += 1) === 1 ? { body: { shares: [link(L1)] }, after } : { body: { shares: [made, link(L1)] } }) });
  const panel = await openPanel();
  fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
  await within(panel).findByLabelText("Share link");
  await act(async () => release());
  await waitFor(() => expect(within(panel).getAllByRole("button", { name: /^Revoke the link/ })).toHaveLength(2));
  expect(within(panel).getByText("Not opened yet")).toBeInTheDocument();
});

it("shows that a link was opened while the panel stays open, and keeps its address", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    let answer: Answer = { body: { shares: [] } };
    serve({ [`GET ${MINE}`]: () => answer });
    const panel = await openPanel();
    fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
    expect(await within(panel).findByText("Not opened yet")).toBeInTheDocument();
    answer = UNAVAILABLE;
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(within(panel).getByText("Not opened yet")).toBeInTheDocument();
    expect(within(panel).queryByRole("alert")).toBeNull();
    answer = { body: { shares: [link(L9, { openCount: 1, savedBy: [] })] } };
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(await within(panel).findByText("Opened by 1 person")).toBeInTheDocument();
    expect(within(panel).getByLabelText("Share link")).toHaveValue(URL_ONCE);
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ["the older answer comes last", [1, 0]],
  ["they come in order", [0, 1]],
])("shows the newest read of the links when two overlap and %s", async (_, order) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const answers: (() => void)[] = [];
    let held = false;
    let made = false;
    serve({
      // What the server knew when it was asked, sent when the test says so.
      [`GET ${MINE}`]: () => ({
        body: { shares: [...(made ? [link(L9, { openCount: 0, savedBy: [], expiresAt: "2026-12-30T10:00:00Z" })] : []), link(L1, { openCount: made ? 4 : 3 })] },
        ...(held ? { after: new Promise<void>((resolve) => answers.push(resolve)) } : {}),
      }),
      // The link is made, but the answer is lost.
      [`POST ${MINE}`]: () => { made = true; return { status: 500, body: { error: "internal_error" }, unpublished: true }; },
    });
    const panel = await openPanel();
    const links = await within(panel).findByRole("region", { name: "Active links" });
    held = true;
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(answers).toHaveLength(1);
    fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
    await waitFor(() => expect(answers).toHaveLength(2));
    for (const at of order) await act(async () => { answers[at]!(); await vi.advanceTimersByTimeAsync(1); });
    expect(within(links).getAllByRole("listitem")).toHaveLength(2);
    expect(within(links).getByText(/Opened by 4 people/)).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

it("keeps a link listed when revoking it fails", async () => {
  serve({ [`DELETE ${MINE}/${L1}`]: UNAVAILABLE });
  const panel = await openPanel();
  fireEvent.click(await within(panel).findByRole("button", { name: /^Revoke the link/ }));
  fireEvent.click(within(panel).getByRole("button", { name: "Revoke" }));
  expect(await within(panel).findByRole("alert")).toHaveTextContent("Couldn’t revoke the link. It still works.");
  expect(within(panel).getByRole("region", { name: "Active links" })).toBeInTheDocument();
});

it.each([
  ["someone else's session", 403, "not_session_owner", "Only the person who ran this session can share it."],
  ["too many links", 429, "rate_limited", /Too many links in a short time/],
  ["sharing being down", 503, "session_shares_unavailable", /temporarily unavailable/],
])("explains a create refused for %s", async (_name, status, error, text) => {
  serve({ [`POST ${MINE}`]: { status, body: { error } } });
  const panel = await openPanel();
  fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
  expect(await within(panel).findByText(text)).toBeInTheDocument();
  expect(within(panel).queryByLabelText("Share link")).toBeNull();
});

it("offers a new sign-in, back to this session, when the current one can't share", async () => {
  serve({ [`POST ${MINE}`]: { status: 403, body: { error: "personal_sign_in_required", message: "Sign in yourself to share a session" } } });
  const panel = await openPanel();
  fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
  expect(await within(panel).findByRole("alert")).toHaveTextContent(
    "Your current sign-in can’t create links. Sign in again to share this session.",
  );
  const href = within(panel).getByRole("link", { name: "Sign in again" }).getAttribute("href")!;
  expect(new URLSearchParams(href.slice(href.indexOf("?"))).get("next")).toBe("/dashboard/?session=s1&source=codex");
  // Reading with this sign-in still works, so the person stays where they are.
  expect(within(panel).getByRole("region", { name: "Active links" })).toBeInTheDocument();
});

it("reads the links again when the create answer is lost, as a link may exist", async () => {
  serve({ [`POST ${MINE}`]: () => { throw new TypeError("network"); } });
  const panel = await openPanel();
  await within(panel).findByRole("region", { name: "Active links" });
  fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
  expect(await within(panel).findByText(/Couldn’t confirm the link/)).toBeInTheDocument();
  await waitFor(() => expect(calls.filter((call) => call.method === "GET" && call.path === MINE)).toHaveLength(2));
});

it("marks sessions with a working link, and lists without marks when that read fails", async () => {
  serve();
  const { unmount } = open("/dashboard/");
  expect(await screen.findByText("Shared", MARKER)).toBeInTheDocument();
  unmount();
  serve({ [`GET ${MINE}`]: UNAVAILABLE });
  open("/dashboard/");
  await screen.findByText("Move assets to the edge");
  expect(screen.queryByText("Shared", MARKER)).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("lists sessions shared with me inside Sessions, with who, agent, date and status", async () => {
  serve();
  open("/dashboard/?tab=shared");
  const rows = await screen.findAllByRole("row");
  expect(rows).toHaveLength(3);
  expect(rows[1]).toHaveTextContent("Claude Code");
  expect(rows[1]).toHaveTextContent("Maya Chen");
  expect(rows[1]).toHaveTextContent(`Shared ${shortDate("2026-12-10T10:00:00Z")} · `);
  expect(rows[2]).toHaveTextContent("Revoked");
  expect(within(rows[1]!).getByRole("link")).toHaveAttribute("href", `/shared/${SH1}`);
});

it("removes a saved session from the list after a second click", async () => {
  serve();
  open("/dashboard/?tab=shared");
  const row = (await screen.findAllByRole("row"))[1]!;
  fireEvent.click(within(row).getByRole("button", { name: `Remove ${LABEL}` }));
  expect(within(row).getByText("You’ll need the link to add it again.")).toBeInTheDocument();
  expect(calls.some((call) => call.method === "DELETE")).toBe(false);
  fireEvent.click(within(row).getByRole("button", { name: "Remove" }));
  await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(2));
  expect(calls.find((call) => call.method === "DELETE")!.path).toBe(`${RECEIVED}/${SH1}`);
});

it("keeps a saved session listed when removing it fails", async () => {
  serve({ [`DELETE ${RECEIVED}/${SH1}`]: UNAVAILABLE });
  open("/dashboard/?tab=shared");
  fireEvent.click((await screen.findAllByRole("button", { name: /^Remove/ }))[0]!);
  fireEvent.click(screen.getByRole("button", { name: "Remove" }));
  expect(await screen.findByText("Not removed")).toBeInTheDocument();
  expect(screen.getAllByRole("row")).toHaveLength(3);
});

it.each(["/shared/", "/dashboard/shared/"])("opens a share at %s<id>", async (base) => {
  serve();
  open(`${base}${SH1}`);
  expect(await screen.findByText("Shared by Maya Chen")).toBeInTheDocument();
});

it.each([
  ["empty", { body: { shares: [] } }, "No sessions are shared with you"],
  ["failed", UNAVAILABLE, "Couldn’t load the sessions shared with you"],
])("says so when the shared list is %s", async (_name, answer, text) => {
  serve({ [`GET ${RECEIVED}`]: answer });
  open("/dashboard/?tab=shared");
  expect(await screen.findByText(new RegExp(text))).toBeInTheDocument();
});

it("shows a shared session read only, with nothing that leads into the owner's workspace", async () => {
  serve({ [`GET ${RECEIVED}/${SH1}`]: rich() });
  const { container } = open(`/dashboard/shared/${SH1}`);
  expect(await screen.findByText("Handle duplicate events")).toBeInTheDocument();
  expect(screen.getByText("Shared by Maya Chen")).toBeInTheDocument();
  expect(screen.getByText(/Access ends/)).toBeInTheDocument();
  expect(screen.getByText("Duplicates are ignored.")).toBeInTheDocument();
  expect(await screen.findByText("Fixed.")).toBeInTheDocument();
  expect(container.querySelector("img[onerror]")).toBeNull();
  for (const name of [/delete/i, /access$/i, /resume/i, /generate/i, /^share$/i, /send/i])
    expect(screen.queryByRole("button", { name })).toBeNull();
  for (const anchor of container.querySelectorAll("a")) expect(anchor.getAttribute("href")).not.toMatch(/session=|workspace=/);
  expect(calls.some((call) => call.path.startsWith("/v1/workspaces/"))).toBe(false);
});

it("shows the saved analysis and the excerpts it cites", async () => {
  serve({ [`GET ${RECEIVED}/${SH1}`]: rich() });
  open(`/dashboard/shared/${SH1}`);
  fireEvent.click(await screen.findByRole("button", { name: "Analysis" }));
  const analysis = screen.getByRole("region", { name: "Analysis" });
  expect(within(analysis).getByRole("heading", { name: "Requested work" })).toBeInTheDocument();
  fireEvent.click(within(analysis).getAllByRole("button", { name: /Evidence/ })[0]!);
  expect(within(await screen.findByRole("dialog", { name: "Evidence" })).getByText("User message")).toBeInTheDocument();
});

it("never cites an excerpt that names another session", () => {
  const { analysis } = decodeAnalysis(fixture)!;
  const own = analysis.evidence.references[0]!;
  expect(citedEvidence(analysis, [own.id])).toHaveLength(1);
  own.sessionId = "someone-elses";
  expect(citedEvidence(analysis, [own.id])).toEqual([]);
});

it("is a complete page with the transcript alone", async () => {
  serve();
  open(`/dashboard/shared/${SH1}`);
  expect(await screen.findByText("Fixed.")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: LABEL })).toBeInTheDocument();
  expect(screen.getByText("Shared by Maya Chen")).toBeInTheDocument();
  expect(screen.getByText("This session may still be updating.")).toBeInTheDocument();
  expect(screen.queryByText(/summary|analysis|untitled|available/i)).toBeNull();
  expect(screen.queryByRole("group", { name: "Session view" })).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("names a listed session by its agent and date when the share has no title", async () => {
  serve();
  open("/dashboard/?tab=shared");
  expect(await screen.findAllByText(LABEL)).toHaveLength(2);
});

it("decodes the contract's analysis and refuses any other version", () => {
  expect(decodeAnalysis(fixture)?.analysis.understanding.outcomes).toHaveLength(1);
  expect(decodeAnalysis({ ...fixture, schemaVersion: 9 })).toBeNull();
  expect(decodeAnalysis({})).toBeNull();
});

it.each([
  ["share_expired", 410, "This link has expired"],
  ["share_revoked", 410, "This session is no longer shared"],
  ["not_found", 404, "Shared session not found"],
  ["share_not_available", 422, "This session can’t be shown"],
  ["share_unsupported", 503, "This site doesn’t offer session sharing."],
  ["session_shares_unavailable", 503, "Couldn’t load this session"],
])("explains %s", async (error, status, title) => {
  serve({ [`GET ${RECEIVED}/${SH1}`]: { status, body: { error } } });
  open(`/dashboard/shared/${SH1}`);
  expect(await screen.findByText(title)).toBeInTheDocument();
  expect(screen.queryByText("Conversation")).toBeNull();
  expect(screen.queryAllByRole("button", { name: "Retry" })).toHaveLength(error === "session_shares_unavailable" ? 1 : 0);
});

it("takes the session off screen when the share ends while it is open", async () => {
  serve({
    [`GET ${RECEIVED}/${SH1}/events`]: (query) =>
      query.get("cursor") === "c2"
        ? { status: 410, body: { error: "share_revoked" } }
        : { body: page({ nextCursor: "c2" }) },
  });
  open(`/dashboard/shared/${SH1}`);
  fireEvent.click(await screen.findByRole("button", { name: "Load later messages" }));
  expect(await screen.findByText("This session is no longer shared")).toBeInTheDocument();
  expect(screen.queryByText("Fixed.")).toBeNull();
  // The same answer covers a session that is gone and an owner who left, so it names nobody’s action.
  expect(screen.getByText("The link was turned off, or the session is no longer available.")).toBeInTheDocument();
});

it.each([
  ["partial", { body: page({ incomplete: { reason: "session_partial" } }) }, /still uploading/],
  ["empty", { body: page({ events: [] }) }, /No messages were recorded/],
  ["failed", UNAVAILABLE, /Couldn’t load the transcript/],
])("keeps the page when the transcript is %s", async (_name, answer, text) => {
  serve({ [`GET ${RECEIVED}/${SH1}/events`]: answer });
  open(`/dashboard/shared/${SH1}`);
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(screen.getByText("Shared by Maya Chen")).toBeInTheDocument();
});

const noSessions = { body: { items: [], members: [], nextCursor: null, error: false } };

it("opens the one session a new person was given, once, instead of the setup screen", async () => {
  serve({ "GET /v1/workspaces/w/sessions": noSessions });
  open("/dashboard/");
  expect(await screen.findByText("Shared by Maya Chen")).toBeInTheDocument();
  expect(window.location.pathname).toBe(`/shared/${SH1}`);
  act(() => {
    window.history.pushState(null, "", "/dashboard/");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(await screen.findByText(/No sessions yet/)).toBeInTheDocument();
});

it("opens a shared session for a person without a workspace", async () => {
  serve({ "GET /auth/session": { body: { authenticated: true, user: { id: "u1", name: "Ana" }, currentWorkspace: null } } });
  open("/dashboard/");
  expect(await screen.findByText("Shared by Maya Chen")).toBeInTheDocument();
});

it("opens the tab when several sessions were shared, and setup when none were", async () => {
  serve({
    "GET /v1/workspaces/w/sessions": noSessions,
    [`GET ${RECEIVED}`]: { body: { shares: [saved(SH1), saved(SH2)] } },
  });
  const { unmount } = open("/dashboard/");
  await waitFor(() => expect(window.location.search).toBe("?tab=shared"));
  unmount();
  resetSharedLanding();
  serve({
    "GET /v1/workspaces/w/sessions": noSessions,
    [`GET ${RECEIVED}`]: { body: { shares: [] } },
  });
  open("/dashboard/");
  expect(await screen.findByText(/No sessions yet/)).toBeInTheDocument();
});

const noWorkspace = { body: { authenticated: true, user: { id: "u1", name: "Ana" }, currentWorkspace: null } };

it("lists several shared sessions for a person without a workspace", async () => {
  serve({ "GET /auth/session": noWorkspace, [`GET ${RECEIVED}`]: { body: { shares: [saved(SH1), saved(SH2)] } } });
  open("/dashboard/");
  expect(await screen.findAllByRole("row")).toHaveLength(3);
  expect(window.location.search).toBe("?tab=shared");
  expect(screen.queryByText(/don’t have a workspace/)).toBeNull();
});

it("goes back from a shared session to the list without a workspace, and stays there", async () => {
  serve({ "GET /auth/session": noWorkspace });
  open(`/dashboard/shared/${SH1}`);
  await screen.findByText("Shared by Maya Chen");
  act(() => {
    window.history.pushState(null, "", "/dashboard/?tab=shared");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(await screen.findAllByRole("row")).toHaveLength(3);
  expect(window.location.search).toBe("?tab=shared");
});

it.each([
  ["the shared list", "/dashboard/?tab=shared", `GET ${RECEIVED}`],
  ["a shared session", `/dashboard/shared/${SH1}`, `GET ${RECEIVED}/${SH1}`],
])("asks to sign in again when the sign-in ended before reading %s", async (_name, href, route) => {
  serve({ [route]: { status: 401, body: { error: "unauthorized" } } });
  open(href);
  expect(await screen.findByText("Taking you to sign in…")).toBeInTheDocument();
  expect(screen.queryByText(/Couldn’t load/)).toBeNull();
});

it("asks to sign in again when the sign-in ended before creating or revoking a link", async () => {
  for (const route of [`POST ${MINE}`, `DELETE ${MINE}/${L1}`]) {
    serve({ [route]: { status: 401, body: { error: "unauthorized" } } });
    const panel = await openPanel();
    if (route.startsWith("POST")) fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
    else {
      fireEvent.click(await within(panel).findByRole("button", { name: /^Revoke the link/ }));
      fireEvent.click(within(panel).getByRole("button", { name: "Revoke" }));
    }
    expect(await screen.findByText("Taking you to sign in…")).toBeInTheDocument();
    cleanup();
  }
});

it("asks to sign in again when the sign-in ended before removing a shared session", async () => {
  serve({ [`DELETE ${RECEIVED}/${SH1}`]: { status: 401, body: { error: "unauthorized" } } });
  open("/dashboard/?tab=shared");
  fireEvent.click((await screen.findAllByRole("button", { name: /^Remove/ }))[0]!);
  fireEvent.click(screen.getByRole("button", { name: "Remove" }));
  expect(await screen.findByText("Taking you to sign in…")).toBeInTheDocument();
});

it("asks for nothing on a direct link while the server has no session shares", async () => {
  serve({}, false);
  open(`/dashboard/shared/${SH1}`);
  expect(await screen.findByText("Shared sessions aren’t available here.")).toBeInTheDocument();
  expect(sharesCalled()).toEqual([]);
});

it("offers a retry on a direct link when the capability check fails", async () => {
  let checks = 0;
  const enabled = { body: { capabilities: { flows: false, chief: false, relayfile: false, session_shares: true } } };
  serve({ "GET /v1/capabilities": () => ((checks += 1) === 1 ? { status: 503, body: { error: "unavailable" } } : enabled) });
  open(`/dashboard/shared/${SH1}`);
  expect(await screen.findByText(/Couldn’t check whether shared sessions/)).toBeInTheDocument();
  expect(sharesCalled()).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Shared by Maya Chen")).toBeInTheDocument();
});

it.each([["unverifiable_origin", /couldn’t verify/], ["too_large", /too large to share/], ["workspace_not_verified", /workspace isn’t verified/], ["share_unsupported", /doesn’t offer session sharing/]])(
  "says a session refused as %s can't be shared, whatever the status",
  (code, text) => {
    for (const status of [403, 409, 413, 422, 503]) {
      const problem = createProblem(new ApiError(status, code, ""));
      expect(problem).toEqual({ text: expect.stringMatching(text), unsure: false });
      expect(problem.text).not.toMatch(/try again/i);
    }
  },
);

it("reads an analysis whose evidence carries no session ids, and cites it", () => {
  const ids = ["sessionId", "snapshotId"];
  const narrowed = JSON.parse(JSON.stringify(fixture, (key, value) => (ids.includes(key) ? undefined : value)));
  const decoded = decodeAnalysis(narrowed)!;
  expect(citedEvidence(decoded.analysis, [fixture.analysis.evidence.references[0]!.id])).toHaveLength(1);
});

it("shows an error after a revoke as revoked when the list says it was", async () => {
  let revoked = false;
  serve({
    [`DELETE ${MINE}/${L1}`]: () => { revoked = true; throw new TypeError("network"); },
    [`GET ${MINE}`]: () => ({ body: { shares: [link(L1, revoked ? { status: "revoked" } : {})] } }),
  });
  const panel = await openPanel();
  fireEvent.click(await within(panel).findByRole("button", { name: /^Revoke the link/ }));
  fireEvent.click(within(panel).getByRole("button", { name: "Revoke" }));
  expect(await within(panel).findByText("1 ended link")).toBeInTheDocument();
  expect(within(panel).queryByRole("alert")).toBeNull();
});

it("says it can't tell when a revoke fails and the links can't be read again", async () => {
  let reads = 0;
  serve({
    [`DELETE ${MINE}/${L1}`]: UNAVAILABLE,
    [`GET ${MINE}`]: () => ((reads += 1) === 1 ? { body: { shares: [link(L1)] } } : UNAVAILABLE),
  });
  const panel = await openPanel();
  fireEvent.click(await within(panel).findByRole("button", { name: /^Revoke the link/ }));
  fireEvent.click(within(panel).getByRole("button", { name: "Revoke" }));
  expect(await within(panel).findByRole("alert")).toHaveTextContent("Couldn’t confirm that the link stopped working");
});

it("stays open while a link is being made, so its one-time URL is seen", async () => {
  let release = () => {};
  const after = new Promise<void>((resolve) => { release = resolve; });
  serve({ [`POST ${MINE}`]: { status: 201, body: { url: URL_ONCE, share: link(L9, { openCount: 0, lastOpenedAt: null, savedBy: [] }) }, after } });
  const panel = await openPanel();
  fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
  expect(within(panel).getByRole("button", { name: "Close" })).toBeDisabled();
  fireEvent(panel, new Event("cancel", { cancelable: true }));
  (panel as HTMLDialogElement).close();
  fireEvent(panel, new Event("close"));
  expect(panel).toHaveAttribute("open");
  await act(async () => release());
  expect(await within(panel).findByLabelText("Share link")).toHaveValue(URL_ONCE);
  fireEvent(panel, new Event("cancel", { cancelable: true }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("shows no setup message while it is still asking what the server offers", async () => {
  let release = () => {};
  const after = new Promise<void>((resolve) => { release = resolve; });
  serve({
    "GET /auth/session": noWorkspace,
    "GET /v1/capabilities": { body: { capabilities: { flows: false, chief: false, relayfile: false, session_shares: true } }, after },
  });
  open("/dashboard/");
  await waitFor(() => expect(calls.some((call) => call.path === "/auth/session")).toBe(true));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  expect(screen.queryByText(/don’t have a workspace/)).toBeNull();
  await act(async () => release());
  expect(await screen.findByText("Shared by Maya Chen")).toBeInTheDocument();
});

it("turns links into this dashboard into text, and keeps links to other sites", async () => {
  const here = window.location.origin;
  const text = [
    "[one](/dashboard/?session=x)", `[two](${here}/dashboard/)`, "[three](?session=x)", "[four](//example.com/a)",
    "[five](mailto:a@example.com)", "[six](#cell-1)", `[seven](${here.toUpperCase()}/x)`, "[out](https://example.com/a)",
  ].join(" ");
  serve({ [`GET ${RECEIVED}/${SH1}/events`]: { body: page({ events: [{ ...events[0], content: text }, { ...events[1], content: text }] }) } });
  open(`/dashboard/shared/${SH1}`);
  const transcript = await screen.findByRole("region", { name: "Conversation" });
  const out = await within(transcript).findAllByRole("link", { name: "out" });
  expect(out).toHaveLength(2);
  expect(out[0]).toHaveAttribute("href", "https://example.com/a");
  expect(out[0]).toHaveAttribute("rel", "noreferrer noopener nofollow");
  expect(within(transcript).getAllByText("one")).toHaveLength(2);
  expect(within(transcript).getAllByRole("link", { name: "four" })[0]).toHaveAttribute("href", "http://example.com/a");
  for (const name of ["one", "two", "three", "five", "six", "seven"])
    expect(within(transcript).queryByRole("link", { name })).toBeNull();
});

it.each([
  ["another port", "http://relay.example.test:8080/dashboard/?session=x"],
  ["another scheme", "http://relay.example.test/dashboard/"],
  ["a trailing dot", "https://relay.example.test./dashboard/"],
  ["several trailing dots", "http://relay.example.test../dashboard/?session=x"],
  ["encoded trailing dots", "http://relay.example.test%2e%2E/dashboard/?session=x"],
  ["only dots", "http://../dashboard/"],
  ["only encoded dots", "http://%2e%2e/dashboard/"],
  ["capitals", "HTTPS://RELAY.example.TEST/dashboard/"],
  ["a user name", "https://example.com@relay.example.test/dashboard/"],
  ["one slash", "https:/dashboard/?session=x"],
  ["no slash", "https:dashboard"],
  ["backslashes", "\\\\relay.example.test\\dashboard"],
  ["an absolute path", "/dashboard/?session=x"],
  ["a relative path", "x"],
  ["only a query", "?session=x"],
  ["only a fragment", "#cell-1"],
  ["another protocol", "mailto:a@example.com"],
  ["a script", "javascript:alert(1)"],
  ["no host", "https://"],
])("does not link to this host written with %s", (_name, href) => {
  expect(externalHref(href, "https://relay.example.test/dashboard/shared/1")).toBeNull();
});

it.each([
  ["https://example.com/a", "https://example.com/a"],
  ["//example.com/a", "https://example.com/a"],
  ["http://relay.example.test.example.com/", "http://relay.example.test.example.com/"],
])("links to another host: %s", (href, opened) => {
  expect(externalHref(href, "https://relay.example.test/dashboard/shared/1")).toBe(opened);
});

/** Opens the share, then answers every later check with `later`. */
async function openThen(later: Answer | (() => Answer), first: object = {}) {
  let asked = 0;
  serve({
    [`GET ${RECEIVED}/${SH1}`]: () =>
      (asked += 1) === 1 ? { body: content(first) } : typeof later === "function" ? later() : later,
  });
  open(`/dashboard/shared/${SH1}`);
  await screen.findByText("Fixed.");
  return () => asked;
}
const focus = () => act(async () => { window.dispatchEvent(new Event("focus")); });

it.each([
  ["revoked", 410, "share_revoked", "This session is no longer shared"],
  ["expired", 410, "share_expired", "This link has expired"],
  ["another account's", 404, "not_found", "Shared session not found"],
  ["no longer to be shown", 422, "share_not_available", "This session can’t be shown"],
])("clears the open session on coming back when it is %s", async (_name, status, error, title) => {
  await openThen({ status, body: { error } });
  await focus();
  expect(await screen.findByText(title)).toBeInTheDocument();
  expect(screen.queryByText("Fixed.")).toBeNull();
  expect(screen.queryByText("Shared by Maya Chen")).toBeNull();
});

it("clears the open session when the sign-in has ended", async () => {
  await openThen({ status: 401, body: { error: "unauthorized" } });
  await focus();
  expect(await screen.findByText("Taking you to sign in…")).toBeInTheDocument();
  expect(screen.queryByText("Fixed.")).toBeNull();
});

it("keeps the open session when a check fails for another reason", async () => {
  // Not ended by its own clock either, so the failure decides nothing.
  const asked = await openThen(UNAVAILABLE, { received: saved(SH1, { expiresAt: new Date(Date.now() + 86_400_000).toISOString() }) });
  await focus();
  await waitFor(() => expect(asked()).toBe(2));
  await act(async () => undefined);
  expect(screen.getByText("Fixed.")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each([
  ["every minute while in view", 86_400_000, 60_000],
  ["when the share is due to end", 5_000, 5_000],
])("checks access %s", async (_name, left, wait) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const asked = await openThen({ status: 410, body: { error: "share_expired" } }, {
      received: saved(SH1, { expiresAt: new Date(Date.now() + left).toISOString() }),
    });
    expect(asked()).toBe(1);
    await act(() => vi.advanceTimersByTimeAsync(wait));
    expect(await screen.findByText("This link has expired")).toBeInTheDocument();
    expect(screen.queryByText("Fixed.")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("shows the transcript when a summary or analysis has a status it does not know", async () => {
  const state = { status: "later" };
  serve({ [`GET ${RECEIVED}/${SH1}`]: { body: content({ shortSummary: state, longSummary: state, analysis: state }), unpublished: true } });
  open(`/dashboard/shared/${SH1}`);
  expect(await screen.findByText("Fixed.")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("clears the session at its end without waiting for an answer", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    await openThen({ ...UNAVAILABLE, after: new Promise(() => {}) }, {
      received: saved(SH1, { expiresAt: new Date(Date.now() + 5_000).toISOString() }),
    });
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(screen.getByText("This link has expired")).toBeInTheDocument();
    expect(screen.queryByText("Fixed.")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("starts again from the first page when the session grew while it was read", async () => {
  const cursors: (string | null)[] = [];
  serve({
    [`GET ${RECEIVED}/${SH1}/events`]: (query) => {
      cursors.push(query.get("cursor"));
      if (cursors.length === 1) return { body: page({ nextCursor: "c2" }) };
      if (query.get("cursor") === "c2") return { status: 409, body: { error: "share_generation_changed", message: "Changed" }, unpublished: true };
      return { body: page({ events: [...events, { ...events[1], eventId: "e3", ts: "2026-12-07T10:06:00Z", content: "And more." }] }) };
    },
  });
  open(`/dashboard/shared/${SH1}`);
  fireEvent.click(await screen.findByRole("button", { name: "Load later messages" }));
  expect(await screen.findByText("And more.")).toBeInTheDocument();
  expect(screen.getAllByText("Fixed.")).toHaveLength(1);
  expect(screen.getByText(/loaded again from the start/)).toBeInTheDocument();
  expect(cursors).toEqual([null, "c2", null]);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("keeps the messages already read when the rest can't be shown", async () => {
  serve({
    [`GET ${RECEIVED}/${SH1}/events`]: (query) =>
      query.get("cursor") ? { status: 422, body: { error: "share_not_available" } } : { body: page({ nextCursor: "c2" }) },
  });
  open(`/dashboard/shared/${SH1}`);
  fireEvent.click(await screen.findByRole("button", { name: "Load later messages" }));
  expect(await screen.findByText("The rest of this session can’t be shown.")).toBeInTheDocument();
  expect(screen.getByText("Fixed.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Retry|Load later/ })).toBeNull();
});

it.each([[422, "share_not_available"], [503, "share_unsupported"]])(
  "says so, with no retry, when the first messages answer %i %s",
  async (status, error) => {
    serve({ [`GET ${RECEIVED}/${SH1}/events`]: { status, body: { error } } });
    open(`/dashboard/shared/${SH1}`);
    expect(await screen.findByText("This session’s messages can’t be shown.")).toBeInTheDocument();
    expect(screen.getByText("Shared by Maya Chen")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  },
);

it("names who wrote a message when the share says so", async () => {
  serve({ [`GET ${RECEIVED}/${SH1}/events`]: { body: page({ events: [{ ...events[0], actorName: "Ana Ruiz" }, events[1]] }) } });
  open(`/dashboard/shared/${SH1}`);
  expect((await screen.findAllByText("Ana Ruiz")).length).toBeGreaterThan(0);
});

it("brings the selected tab into view, as a phone's bar can be narrower than the tabs", async () => {
  const seen: string[] = [];
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) { seen.push(this.getAttribute("aria-label") ?? this.textContent ?? ""); };
  try {
    serve();
    open("/dashboard/?tab=shared");
    await screen.findAllByRole("row");
    expect(seen.at(-1)).toBe("Shared with me");
  } finally {
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  }
});

const never = new Promise<void>(() => {});
/** Runs with a clock the test can move past a deadline. */
async function onFakeTime(run: (pass: (ms: number) => Promise<void>) => Promise<void>) {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    await run(async (ms) => { await act(() => vi.advanceTimersByTimeAsync(ms)); });
  } finally {
    vi.useRealTimers();
  }
}

it("stops waiting for shared sessions and shows the page a person would see without them", () =>
  onFakeTime(async (pass) => {
    serve({ "GET /auth/session": noWorkspace, [`GET ${RECEIVED}`]: { body: { shares: [saved(SH1)] }, after: never } });
    open("/dashboard/");
    await waitFor(() => expect(sharesCalled()).toHaveLength(1));
    expect(screen.queryByText(/don’t have a workspace/)).toBeNull();
    await pass(8_000);
    expect(screen.getByText(/don’t have a workspace/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Shared with me" })).toBeInTheDocument();
  }));

it("offers a retry when the links don't load in time", () =>
  onFakeTime(async (pass) => {
    serve({ [`GET ${MINE}`]: { body: { shares: [] }, after: never } });
    const panel = await openPanel();
    await pass(20_000);
    expect(within(panel).getByText("Couldn’t load this session’s links.")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Retry" })).toBeEnabled();
  }));

it("says it can't tell when neither a revoke nor the list after it is answered", () =>
  onFakeTime(async (pass) => {
    let reads = 0;
    serve({
      [`DELETE ${MINE}/${L1}`]: { status: 204, after: never },
      [`GET ${MINE}`]: () => ({ body: { shares: [link(L1)] }, ...((reads += 1) > 1 ? { after: never } : {}) }),
    });
    const panel = await openPanel();
    fireEvent.click(await within(panel).findByRole("button", { name: /^Revoke the link/ }));
    fireEvent.click(within(panel).getByRole("button", { name: "Revoke" }));
    await pass(20_000);
    await pass(20_000);
    expect(within(panel).getByRole("alert")).toHaveTextContent("Couldn’t confirm that the link stopped working");
    expect(within(panel).getByRole("button", { name: "Revoke" })).toBeEnabled();
  }));

it("lets a removal that is not answered be tried again", () =>
  onFakeTime(async (pass) => {
    serve({ [`DELETE ${RECEIVED}/${SH1}`]: { status: 204, after: never } });
    open("/dashboard/?tab=shared");
    fireEvent.click((await screen.findAllByRole("button", { name: /^Remove/ }))[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await pass(20_000);
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  }));

it("drops a later page still on its way when the transcript is reloaded", async () => {
  serve({
    [`GET ${RECEIVED}/${SH1}/events`]: (query) => ({
      body: page({ nextCursor: "c2", incomplete: { reason: "session_partial" } }),
      ...(query.get("cursor") ? { after: never } : {}),
    }),
  });
  open(`/dashboard/shared/${SH1}`);
  fireEvent.click(await screen.findByRole("button", { name: "Load later messages" }));
  expect(screen.getByRole("button", { name: "Loading…" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Reload" }));
  expect(await screen.findByRole("button", { name: "Load later messages" })).toBeEnabled();
});

it("lists a new link once when the list had it before the create was answered", async () => {
  let release = () => {};
  const after = new Promise<void>((resolve) => { release = resolve; });
  const made = link(L9, { openCount: 0, lastOpenedAt: null, savedBy: [] });
  serve({
    [`GET ${MINE}`]: { body: { shares: [made, link(L1)] } },
    [`POST ${MINE}`]: { status: 201, body: { url: URL_ONCE, share: made }, after },
  });
  const panel = await openPanel();
  fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
  await within(panel).findByRole("region", { name: "Active links" });
  await act(async () => release());
  await within(panel).findByLabelText("Share link");
  expect(within(panel).getAllByRole("button", { name: /^Revoke the link/ })).toHaveLength(2);
});

it("keeps a link revoked when its create answer arrives after the revoke", async () => {
  let release = () => {};
  const after = new Promise<void>((resolve) => { release = resolve; });
  const made = link(L9, { openCount: 0, lastOpenedAt: null, savedBy: [] });
  serve({
    [`GET ${MINE}`]: { body: { shares: [made] } },
    [`POST ${MINE}`]: { status: 201, body: { url: URL_ONCE, share: made }, after },
    [`DELETE ${MINE}/${L9}`]: { status: 204 },
  });
  const panel = await openPanel();
  fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
  fireEvent.click(await within(panel).findByRole("button", { name: /^Revoke the link/ }));
  fireEvent.click(within(panel).getByRole("button", { name: "Revoke" }));
  await within(panel).findByText("1 ended link");
  await act(async () => release());
  expect(await within(panel).findByRole("button", { name: "Create link" })).toBeEnabled();
  expect(within(panel).queryByLabelText("Share link")).toBeNull();
  expect(within(panel).queryByRole("region", { name: "Active links" })).toBeNull();
  expect(within(panel).getByText("1 ended link")).toBeInTheDocument();
});

it("stops offering the new URL when the list says that link ended elsewhere", async () => {
  let reads = 0;
  serve({
    [`DELETE ${MINE}/${L1}`]: UNAVAILABLE,
    [`GET ${MINE}`]: () => ({ body: { shares: (reads += 1) === 1 ? [link(L1)] : [link(L9, { status: "revoked" }), link(L1)] } }),
  });
  const panel = await openPanel();
  await within(panel).findByRole("region", { name: "Active links" });
  fireEvent.click(within(panel).getByRole("button", { name: "Create link" }));
  await within(panel).findByLabelText("Share link");
  fireEvent.click(within(panel).getAllByRole("button", { name: /^Revoke the link/ })[1]!);
  fireEvent.click(within(panel).getByRole("button", { name: "Revoke" }));
  await waitFor(() => expect(within(panel).queryByLabelText("Share link")).toBeNull());
});

it("says to try a session again that is still uploading, and stays calm about unknown refusals", () => {
  expect(createProblem(new ApiError(409, "session_not_uploaded", ""))).toEqual({ text: expect.stringMatching(/Try again shortly/), unsure: false });
  expect(createProblem(new ApiError(422, "something_new", ""))).toEqual({ text: "The link wasn’t created.", unsure: false });
  expect(createProblem(new ApiError(500, { odd: true } as unknown as string, "")).unsure).toBe(true);
});

it.each([["/cloud/shared/continue"], ["/cloud/shared/continue/"], ["/cloud/shared/a-token"]])(
  "does not take Control's own page %s for a saved share",
  (pathname) => expect(parseRoute({ pathname, search: "" }).view).toBe("list"),
);

it("pages through the sessions shared with me", async () => {
  let failing = true;
  serve({
    [`GET ${RECEIVED}`]: (query) => {
      if (query.get("cursor") !== "p2") return { body: { shares: [saved(SH1)], nextCursor: "p2" } };
      return failing ? UNAVAILABLE : { body: { shares: [saved(SH1), saved(SH2)] } };
    },
  });
  open("/dashboard/?tab=shared");
  fireEvent.click(await screen.findByRole("button", { name: "Load more" }));
  const retry = await screen.findByRole("button", { name: "Couldn’t load more. Retry" });
  expect(screen.getAllByRole("row")).toHaveLength(2);
  failing = false;
  fireEvent.click(retry);
  await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(3));
  expect(screen.queryByRole("button", { name: /more/ })).toBeNull();
});

it("reads every page of a session's links, so each can be revoked", async () => {
  const queries: string[] = [];
  serve({
    [`GET ${MINE}`]: (query) => {
      queries.push(query.toString());
      return query.get("cursor") ? { body: { shares: [link(L9)] } } : { body: { shares: [link(L1)], nextCursor: "p2" } };
    },
  });
  const panel = await openPanel();
  expect(await within(panel).findAllByRole("button", { name: /^Revoke the link/ })).toHaveLength(2);
  expect(queries).toEqual(["sessionId=s1&limit=100", "sessionId=s1&limit=100&cursor=p2"]);
});

it.each([
  ["one working share is", "active"],
  ["only an ended share is", "revoked"],
])("opens the tab when %s on the first page and more pages follow", async (_name, status) => {
  serve({ "GET /auth/session": noWorkspace, [`GET ${RECEIVED}`]: { body: { shares: [saved(SH1, { status })], nextCursor: "p2" } } });
  open("/dashboard/");
  await screen.findByRole("button", { name: "Load more" });
  expect(window.location.search).toBe("?tab=shared");
});

it.each([[1, "Fixed."], [3, "This session is changing right now. Please try again shortly."]])(
  "reads a first page again that changed while it was read (%i times)",
  (times, text) =>
    onFakeTime(async (pass) => {
      let asked = 0;
      serve({
        [`GET ${RECEIVED}/${SH1}/events`]: () =>
          (asked += 1) <= times ? { status: 409, body: { error: "share_generation_changed", message: "Changed" }, unpublished: true } : { body: page() },
      });
      open(`/dashboard/shared/${SH1}`);
      await waitFor(() => expect(asked).toBe(1));
      await pass(2_500);
      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(asked).toBe(times === 1 ? 2 : 3);
    }),
);

it.each([
  ["repeats itself", ["p2", "p2"], 2],
  ["goes round in a circle", ["p2", "p3", "p2"], 3],
])("fails rather than reading links on and on when the cursor %s", async (_name, cursors, reads) => {
  let asked = 0;
  serve({ [`GET ${MINE}`]: () => ({ body: { shares: [link(L1)], nextCursor: cursors[asked++] ?? "more" } }) });
  const panel = await openPanel();
  expect(await within(panel).findByText("Couldn’t load this session’s links.")).toBeInTheDocument();
  expect(asked).toBe(reads);
});

it("gives all pages of the links one deadline together", () =>
  onFakeTime(async (pass) => {
    let asked = 0;
    serve({
      [`GET ${MINE}`]: () => ({
        body: { shares: [link(L1)], nextCursor: `p${(asked += 1)}` },
        after: new Promise((resolve) => setTimeout(resolve, 8_000)),
      }),
    });
    const panel = await openPanel();
    await pass(20_000);
    expect(within(panel).getByText("Couldn’t load this session’s links.")).toBeInTheDocument();
    await pass(20_000);
    expect(asked).toBe(3);
  }));

it("ends Load more when the cursor comes back", async () => {
  serve({
    [`GET ${RECEIVED}`]: (query) => ({ body: { shares: [saved(query.get("cursor") ? SH2 : SH1)], nextCursor: query.get("cursor") === "p2" ? "p3" : "p2" } }),
  });
  open("/dashboard/?tab=shared");
  fireEvent.click(await screen.findByRole("button", { name: "Load more" }));
  await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(3));
  fireEvent.click(screen.getByRole("button", { name: "Load more" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: /more|Loading/ })).toBeNull());
  expect(screen.getAllByRole("row")).toHaveLength(3);
});
